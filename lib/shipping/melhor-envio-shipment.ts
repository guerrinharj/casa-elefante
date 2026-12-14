import { logger } from "@/lib/logger";
import "server-only";

import { createAdminClient } from "@/lib/supabase/admin";

import { getMelhorEnvioApi, getShipmentEnvironment, shipmentUuid } from "@/lib/shipping/melhor-envio-api";

export { getShipmentEnvironment };

export function isAutomaticShipmentEnabled() {
    return Boolean(process.env.MELHOR_ENVIO_SENDER?.trim());
}

class ShipmentConfigurationError extends Error {}

function getSender() {
    const raw = process.env.MELHOR_ENVIO_SENDER?.trim() ?? "";
    let sender;

    try {
        const json = raw.startsWith("'") && raw.endsWith("'") ? raw.slice(1, -1) : raw;
        const parsed = JSON.parse(json);
        sender = typeof parsed === "string" ? JSON.parse(parsed) : parsed;
    } catch {
        throw new ShipmentConfigurationError("MELHOR_ENVIO_SENDER está com JSON inválido. Confira a configuração do remetente na Vercel.");
    }
    const required = ["name", "email", "phone", "address", "number", "district", "city", "state_abbr"];
    if (
        !sender ||
        !required.every((key) => typeof sender[key] === "string" && sender[key].trim()) ||
        !/^(\d{11}|\d{14})$/.test(sender.tax_id ?? "") ||
        !["invoice", "non_commercial"].includes(sender.fiscal_mode)
    ) {
        throw new ShipmentConfigurationError("MELHOR_ENVIO_SENDER está incompleto. Confira os dados e o regime fiscal do remetente na Vercel.");
    }

    return sender as {
        name: string; email: string; phone: string; address: string; number: string;
        complement?: string; district: string; city: string; state_abbr: string;
        tax_id: string; state_register?: string; fiscal_mode: "invoice" | "non_commercial";
        economic_activity_code?: string; agencies?: Record<string, number>;
    };
}

export function shipmentRequiresInvoice() {
    return isAutomaticShipmentEnabled() && getSender().fiscal_mode === "invoice";
}

export function shipmentTaxId() {
    return getSender().tax_id;
}

function taxDocument(taxId: string) {
    return taxId.length === 14 ? { company_document: taxId } : { document: taxId };
}

function validVolume(volume: unknown) {
    if (!volume || typeof volume !== "object") return false;
    const dimensions = volume as Record<string, unknown>;
    return ["width", "height", "length", "weight"].every((key) => {
        const value = dimensions[key];
        return typeof value === "number" && Number.isFinite(value) && value > 0;
    });
}

export async function prepareMelhorEnvioShipment(orderId: string): Promise<{ shipmentId?: string; error?: string }> {
    if (!isAutomaticShipmentEnabled()) {
        return { error: "A criação automática de envios ainda não está configurada." };
    }

    const db = createAdminClient();
    try {
        const [requestResult, labelResult] = await Promise.all([
            db.from("order_shipping_requests").select("creating, customer_document, customer_phone, environment, origin_postal_code, service_id, shipment_id, volumes").eq("order_id", orderId).maybeSingle(),
            db.from("order_shipping_labels").select("shipment_id").eq("order_id", orderId).maybeSingle(),
        ]);
        if (requestResult.error || labelResult.error) throw new Error("Consulta do envio local.");
        if (labelResult.data) return { shipmentId: labelResult.data.shipment_id };
        const request = requestResult.data;
        if (!request) return { error: "Este pedido não tem os dados de frete necessários para a criação automática." };

        const { data: order, error: orderError } = await db.from("orders")
            .select("status, customer_name, customer_email, shipping_address")
            .eq("id", orderId).maybeSingle();
        if (orderError) throw new Error("Consulta dos dados do pedido.");
        if (order?.status !== "paid") return { error: "O pedido ainda não está pago." };

        const environment = request.environment;
        async function linkShipment(shipmentId: string) {
            const { error } = await db.from("order_shipping_labels").upsert(
                { order_id: orderId, shipment_id: shipmentId, environment },
                { onConflict: "order_id", ignoreDuplicates: true },
            );
            if (error) throw new Error("Vínculo do envio ao pedido.");
            const { data, error: readError } = await db.from("order_shipping_labels")
                .select("shipment_id").eq("order_id", orderId).single();
            if (readError || data?.shipment_id !== shipmentId) throw new Error("Vínculo de envio divergente.");
            return { shipmentId };
        }

        if (request.shipment_id) return await linkShipment(request.shipment_id);
        const api = getMelhorEnvioApi(request.environment);
        if (request.creating) {
            for (let page = 1; page <= 5; page += 1) {
                const response = await api.request(`cart?page=${page}`);
                if (!response.ok) break;
                const result = await response.json();
                const shipments: { id?: string; tags?: { tag?: string }[] }[] =
                    Array.isArray(result) ? result : Array.isArray(result.data) ? result.data : [];
                const found = shipments.find((entry) =>
                    typeof entry.id === "string" && shipmentUuid.test(entry.id) && entry.tags?.some(({ tag }) => tag === orderId));
                if (found?.id) {
                    const recoveredId = found.id.toLowerCase();
                    const { error } = await db.from("order_shipping_requests")
                        .update({ shipment_id: recoveredId, creating: false })
                        .eq("order_id", orderId).eq("creating", true).is("shipment_id", null);
                    if (error) throw new Error("Não foi possível reconciliar o envio existente.");
                    return await linkShipment(recoveredId);
                }
                if (!result.next_page_url) break;
            }
            return { error: "A criação aguarda confirmação do Melhor Envio. Atualize o pedido para buscar o envio existente." };
        }

        const sender = getSender();
        if (process.env.MELHOR_ENVIO_ORIGIN_CEP?.replace(/\D/g, "") !== request.origin_postal_code) {
            return { error: "A configuração do Melhor Envio diverge da cotação salva." };
        }

        let invoiceKey: string | undefined;
        if (sender.fiscal_mode === "invoice") {
            const { data: invoice, error } = await db.from("orders")
                .select("nfe_access_key").eq("id", orderId).maybeSingle();
            if (error?.code === "42703" || error?.code === "PGRST204") {
                return { error: "O banco ainda não tem o campo da chave da NF-e. Aplique a migration fiscal antes de preparar o envio." };
            }
            if (error) {
                logger.error("Falha ao consultar a chave da NF-e.", { orderId, code: error.code });
                return { error: "Não foi possível consultar a chave da NF-e deste pedido." };
            }
            invoiceKey = invoice?.nfe_access_key?.replace(/\D/g, "");
            if (sender.tax_id.length !== 14 || !sender.state_register?.trim()) {
                return { error: "Informe o CNPJ e a inscrição estadual do remetente para envios com NF-e." };
            }
            if (!invoiceKey || !/^\d{44}$/.test(invoiceKey)) {
                return { error: "O envio aguarda a chave de 44 dígitos da NF-e deste pedido." };
            }
        }

        const { data: items, error: itemsError } = await db.from("order_items")
            .select("product_name, quantity, unit_price").eq("order_id", orderId);
        if (itemsError || !items?.length) throw new Error("Consulta dos itens do envio.");

        const address = order.shipping_address;
        const validText = (value: unknown) => typeof value === "string" && Boolean(value.trim());
        const validEmail = (value: unknown) => typeof value === "string" && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
        const validState = (value: unknown) => typeof value === "string" && /^[A-Z]{2}$/.test(value);
        const agency = sender.agencies?.[request.service_id];
        if (!validText(order.customer_name) || !validEmail(order.customer_email) ||
            !address || ![address.street, address.number, address.neighborhood, address.city].every(validText) ||
            !validState(address.state) || !/^\d{8}$/.test(String(address.postalCode).replace(/\D/g, "")) ||
            !validEmail(sender.email) || !validState(sender.state_abbr) ||
            !/^\d{10,11}$/.test(sender.phone.replace(/\D/g, "")) ||
            !/^\d{8}$/.test(request.origin_postal_code) || !/^\d{10,11}$/.test(request.customer_phone) ||
            !/^(\d{11}|\d{14})$/.test(request.customer_document) ||
            !Number.isSafeInteger(request.service_id) || request.service_id <= 0 ||
            (agency !== undefined && (!Number.isSafeInteger(agency) || agency <= 0)) ||
            !Array.isArray(request.volumes) || !request.volumes.length ||
            request.volumes.some((volume: unknown) => !validVolume(volume)) ||
            items.some((item) => !validText(item.product_name) || !Number.isSafeInteger(item.quantity) ||
                item.quantity <= 0 || item.unit_price == null || !Number.isFinite(Number(item.unit_price)) || Number(item.unit_price) < 0)) {
            return { error: "Revise endereço, documentos, produtos e volumes do pedido antes de criar o envio." };
        }

        const { data: claimed, error: claimError } = await db.from("order_shipping_requests")
            .update({ creating: true }).eq("order_id", orderId).eq("creating", false)
            .is("shipment_id", null).select("order_id").maybeSingle();
        if (claimError) throw new Error("Reserva da criação do envio.");
        if (!claimed) return { error: "A criação do envio já foi iniciada. Atualize o pedido em instantes." };

        const response = await api.request("cart", {
            service: request.service_id,
            ...(agency ? { agency } : {}),
            from: {
                name: sender.name, email: sender.email, phone: sender.phone.replace(/\D/g, ""),
                address: sender.address, number: sender.number, complement: sender.complement,
                district: sender.district, city: sender.city, state_abbr: sender.state_abbr,
                postal_code: request.origin_postal_code, ...taxDocument(sender.tax_id),
                state_register: invoiceKey ? sender.state_register : "",
                economic_activity_code: sender.economic_activity_code,
            },
            to: {
                name: order.customer_name, email: order.customer_email, phone: request.customer_phone,
                ...taxDocument(request.customer_document), address: address.street, number: address.number,
                complement: address.complement, district: address.neighborhood, city: address.city,
                state_abbr: address.state, postal_code: address.postalCode.replace(/\D/g, ""),
            },
            products: items.map((item) => ({
                name: item.product_name, quantity: item.quantity, unitary_value: Number(item.unit_price),
            })),
            volumes: request.volumes,
            options: {
                insurance_value: items.reduce((sum, item) => sum + Math.round(Number(item.unit_price) * 100) * item.quantity, 0) / 100,
                non_commercial: !invoiceKey,
                ...(invoiceKey ? { invoice: { key: invoiceKey } } : {}),
                tags: [{ tag: orderId, url: null }],
            },
        });

        if (!response.ok) {
            // Rejeições definitivas permitem nova tentativa. Em caso de resposta incerta, preserva a reserva.
            if ([400, 401, 403, 404, 422, 429].includes(response.status)) {
                const { error } = await db.from("order_shipping_requests")
                    .update({ creating: false }).eq("order_id", orderId).is("shipment_id", null);
                if (error) throw new Error("Liberação da reserva do envio.");
            }
            logger.error("Melhor Envio recusou a inclusão no carrinho.", { orderId, status: response.status });
            return { error: "O Melhor Envio recusou a criação do envio. Confira as permissões e os dados de postagem." };
        }

        const result = await response.json();
        if (typeof result.id !== "string" || !shipmentUuid.test(result.id)) {
            throw new Error("Identificador do envio ausente.");
        }

        const shipmentId = result.id.toLowerCase();
        const { error: saveError } = await db.from("order_shipping_requests")
            .update({ shipment_id: shipmentId, creating: false }).eq("order_id", orderId);
        if (saveError) {
            logger.error("Melhor Envio criou um envio que precisa de reconciliação.", { orderId, shipmentId });
            throw new Error("Registro do ID do envio.");
        }
        return await linkShipment(shipmentId);
    } catch (error) {
        if (error instanceof ShipmentConfigurationError) {
            logger.error("[Melhor Envio] Configuração do remetente inválida.", { orderId, reason: error.message });
            return { error: error.message };
        }
        logger.error("Falha ao preparar envio do Melhor Envio.", { orderId, type: error instanceof Error ? error.name : typeof error });
        return { error: "Não foi possível preparar o envio. Confira o pedido e o carrinho do Melhor Envio." };
    }
}
