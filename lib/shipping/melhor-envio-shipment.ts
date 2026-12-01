import "server-only";

import { createAdminClient } from "@/lib/supabase/admin";

type Environment = "sandbox" | "production";

export function getShipmentEnvironment(): Environment {
    const environment = process.env.MELHOR_ENVIO_ENV?.trim().toLowerCase() || "sandbox";
    if (environment !== "production" && environment !== "sandbox") {
        throw new Error("Ambiente do Melhor Envio inválido.");
    }
    return environment;
}

export function isAutomaticShipmentEnabled() {
    return Boolean(process.env.MELHOR_ENVIO_SENDER?.trim());
}

function getSender() {
    const sender = JSON.parse(process.env.MELHOR_ENVIO_SENDER ?? "{}");
    const required = ["name", "email", "phone", "address", "number", "district", "city", "state_abbr"];
    if (
        !sender ||
        !required.every((key) => typeof sender[key] === "string" && sender[key].trim()) ||
        !/^(\d{11}|\d{14})$/.test(sender.tax_id ?? "") ||
        !["invoice", "non_commercial"].includes(sender.fiscal_mode)
    ) {
        throw new Error("Configure os dados e o regime fiscal do remetente no Melhor Envio.");
    }

    return sender as {
        name: string; email: string; phone: string; address: string; number: string;
        complement?: string; district: string; city: string; state_abbr: string;
        tax_id: string; state_register?: string; fiscal_mode: "invoice" | "non_commercial";
        economic_activity_code?: string; agencies?: Record<string, number>;
    };
}

function taxDocument(taxId: string) {
    return taxId.length === 14 ? { company_document: taxId } : { document: taxId };
}

export async function prepareMelhorEnvioShipment(orderId: string): Promise<{ shipmentId?: string; error?: string }> {
    if (!isAutomaticShipmentEnabled()) {
        return { error: "A criação automática de envios ainda não está configurada." };
    }

    const db = createAdminClient();
    try {
        const [requestResult, labelResult] = await Promise.all([
            db.from("order_shipping_requests").select("*").eq("order_id", orderId).maybeSingle(),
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

        async function linkShipment(shipmentId: string) {
            const { error } = await db.from("order_shipping_labels").upsert(
                { order_id: orderId, shipment_id: shipmentId, environment: request.environment },
                { onConflict: "order_id", ignoreDuplicates: true },
            );
            if (error) throw new Error("Vínculo do envio ao pedido.");
            const { data, error: readError } = await db.from("order_shipping_labels")
                .select("shipment_id").eq("order_id", orderId).single();
            if (readError || data?.shipment_id !== shipmentId) throw new Error("Vínculo de envio divergente.");
            return { shipmentId };
        }

        if (request.shipment_id) return await linkShipment(request.shipment_id);
        if (request.creating) {
            return { error: "O envio está sendo criado ou aguarda conferência. Confira o carrinho do Melhor Envio pelo ID do pedido antes de repetir." };
        }

        const sender = getSender();
        const environment = getShipmentEnvironment();
        const token = process.env.MELHOR_ENVIO_ACCESS_TOKEN?.trim();
        if (!token || environment !== request.environment ||
            process.env.MELHOR_ENVIO_ORIGIN_CEP?.replace(/\D/g, "") !== request.origin_postal_code) {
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
                console.error("Falha ao consultar a chave da NF-e.", { orderId, code: error.code });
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

        const { data: claimed, error: claimError } = await db.from("order_shipping_requests")
            .update({ creating: true }).eq("order_id", orderId).eq("creating", false)
            .is("shipment_id", null).select("order_id").maybeSingle();
        if (claimError) throw new Error("Reserva da criação do envio.");
        if (!claimed) return { error: "A criação do envio já foi iniciada. Atualize o pedido em instantes." };

        const host = environment === "sandbox" ? "https://sandbox.melhorenvio.com.br" : "https://melhorenvio.com.br";
        const address = order.shipping_address;
        const agency = sender.agencies?.[request.service_id];
        const response = await fetch(`${host}/api/v2/me/cart`, {
            method: "POST",
            headers: {
                Accept: "application/json",
                "Content-Type": "application/json",
                Authorization: `Bearer ${token}`,
                "User-Agent": "Casa Elefante (contato@casaelefante.com.br)",
            },
            cache: "no-store",
            redirect: "error",
            signal: AbortSignal.timeout(8000),
            body: JSON.stringify({
                service: request.service_id,
                ...(agency ? { agency } : {}),
                from: {
                    name: sender.name, email: sender.email, phone: sender.phone,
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
                    state_abbr: address.state, postal_code: address.postalCode,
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
            }),
        });

        if (!response.ok) {
            // Rejeições definitivas permitem nova tentativa. Em caso de resposta incerta, preserva a reserva.
            if ([400, 401, 403, 404, 422, 429].includes(response.status)) {
                const { error } = await db.from("order_shipping_requests")
                    .update({ creating: false }).eq("order_id", orderId).is("shipment_id", null);
                if (error) throw new Error("Liberação da reserva do envio.");
            }
            console.error("Melhor Envio recusou a inclusão no carrinho.", { orderId, status: response.status });
            return { error: "O Melhor Envio recusou a criação do envio. Confira as permissões e os dados de postagem." };
        }

        const result = await response.json();
        if (typeof result.id !== "string" || !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(result.id)) {
            throw new Error("Identificador do envio ausente.");
        }

        const shipmentId = result.id.toLowerCase();
        const { error: saveError } = await db.from("order_shipping_requests")
            .update({ shipment_id: shipmentId, creating: false }).eq("order_id", orderId);
        if (saveError) {
            console.error("Melhor Envio criou um envio que precisa de reconciliação.", { orderId, shipmentId });
            throw new Error("Registro do ID do envio.");
        }
        return await linkShipment(shipmentId);
    } catch (error) {
        console.error("Falha ao preparar envio do Melhor Envio.", { orderId, type: error instanceof Error ? error.name : typeof error });
        return { error: "Não foi possível preparar o envio. Confira o pedido e o carrinho do Melhor Envio." };
    }
}
