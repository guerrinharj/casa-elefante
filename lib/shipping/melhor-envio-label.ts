import { logger } from "@/lib/logger";
import "server-only";

import { getFocusNfeEnvironment } from "@/lib/nfe/focus";
import { ensureOrderInvoice, invoiceAutomationConfigured, InvoiceError } from "@/lib/nfe/order-invoice";

import { getMelhorEnvioApi, moneyInCents, printableStatuses, shipmentUuid, type MelhorEnvioOrder } from "@/lib/shipping/melhor-envio-api";
import { isAutomaticShipmentEnabled, prepareMelhorEnvioShipment, shipmentRequiresInvoice, shipmentTaxId } from "@/lib/shipping/melhor-envio-shipment";
import { createAdminClient } from "@/lib/supabase/admin";

type Intent = "prepare" | "buy" | "resume";

export class LabelError extends Error {
    constructor(message: string, readonly status = 409) {
        super(message);
    }
}

export async function getLabelContext(id: string) {
    if (!shipmentUuid.test(id)) throw new LabelError("Pedido inválido.", 400);

    const db = createAdminClient();
    const [order, label, request] = await Promise.all([
        db.from("orders").select("status, shipping, nfe_access_key").eq("id", id).maybeSingle(),
        db.from("order_shipping_labels").select("shipment_id, environment, provider_status, tracking_code, carrier_name, service_name, quoted_cost_cents, purchased_cost_cents, purchase_requested_at, generation_requested_at").eq("order_id", id).maybeSingle(),
        db.from("order_shipping_requests").select("order_id, environment, service_id, creating").eq("order_id", id).maybeSingle(),
    ]);

    const error = order.error ?? label.error ?? request.error;
    if (error) {
        if (["42703", "PGRST204", "PGRST205"].includes(error.code)) {
            throw new LabelError("Aplique a migration de etiquetas do Melhor Envio no Supabase.", 503);
        }
        throw new Error(`Consulta do envio: ${error.code}`);
    }

    if (!order.data) throw new LabelError("Pedido não encontrado.", 404);
    return { db, id, order: order.data, label: label.data, request: request.data };
}

type Context = Awaited<ReturnType<typeof getLabelContext>>;

function labelApi(expectedEnvironment?: string) {
    try {
        return getMelhorEnvioApi(expectedEnvironment);
    } catch (error) {
        throw new LabelError(error instanceof Error ? error.message : "Melhor Envio indisponível.", 503);
    }
}

async function readProviderOrder(shipmentId: string, api: ReturnType<typeof getMelhorEnvioApi>) {
    if (!shipmentUuid.test(shipmentId)) throw new Error("Identificador de envio inválido.");
    const response = await api.request(`orders/${shipmentId}`);
    if (response.status === 404) {
        const cart = await api.request(`cart/${shipmentId}`);
        if (!cart.ok) throw new LabelError("Envio indisponível na conta do Melhor Envio.", 502);
        return parseShippingOrder(await cart.json(), shipmentId);
    }
    if (!response.ok) throw new LabelError(`O Melhor Envio recusou a consulta do envio (HTTP ${response.status}).`, 502);
    return parseShippingOrder(await response.json(), shipmentId);
}

function parseShippingOrder(data: MelhorEnvioOrder, shipmentId: string) {
    if (typeof data?.id !== "string" || data.id.toLowerCase() !== shipmentId.toLowerCase() || typeof data.status !== "string") {
        throw new LabelError("O Melhor Envio retornou dados divergentes do envio vinculado.", 502);
    }
    return data;
}

async function walletCents(api: ReturnType<typeof getMelhorEnvioApi>) {
    const response = await api.request("balance");
    if (!response.ok) throw new LabelError(`Saldo indisponível no Melhor Envio (HTTP ${response.status}).`, 502);
    const data = await response.json();
    const balance = Number(data.balance);
    if (data.balance == null || data.balance === "" || !Number.isFinite(balance)) {
        throw new LabelError("O Melhor Envio não informou o saldo da carteira.", 502);
    }
    return Math.round(balance * 100);
}

function normalizeDate(value?: string | null) {
    return value && Number.isFinite(Date.parse(value)) ? new Date(value).toISOString() : undefined;
}

function withLabel(context: Context) {
    if (!context.label) throw new LabelError("Prepare o envio antes de continuar.");
    return { ...context, label: context.label };
}

async function saveStatus(context: ReturnType<typeof withLabel>, shipment: MelhorEnvioOrder) {
    const { db, id, label } = context;
    const price = moneyInCents(shipment.price);
    const { error } = await db.from("order_shipping_labels").update({
        provider_status: shipment.status,
        provider_checked_at: new Date().toISOString(),
        tracking_code: shipment.tracking || undefined,
        carrier_name: shipment.service?.company?.name || shipment.company?.name || undefined,
        service_name: shipment.service?.name || undefined,
        quoted_cost_cents: shipment.status === "pending" ? price : undefined,
        provider_paid_at: normalizeDate(shipment.paid_at),
        provider_generated_at: normalizeDate(shipment.generated_at),
    }).eq("order_id", id).eq("shipment_id", label.shipment_id);
    if (error) throw new Error(`Registro do status do envio: ${error.code}`);

    const paid = Boolean(shipment.paid_at) || shipment.status === "released" || printableStatuses.has(shipment.status);
    if (paid && price !== null && label.purchased_cost_cents == null) {
        const { error: costError } = await db.from("order_shipping_labels")
            .update({ purchased_cost_cents: price })
            .eq("order_id", id).eq("shipment_id", label.shipment_id).is("purchased_cost_cents", null);
        if (costError) throw new Error(`Registro do custo confirmado: ${costError.code}`);
    }
}

export async function readLabel(context: Context, includeWallet: boolean) {
    const { db, id, label, request, order } = context;
    const api = labelApi(label?.environment ?? request?.environment);
    const [shipment, balance] = await Promise.allSettled([
        label ? readProviderOrder(label.shipment_id, api) : Promise.resolve(null),
        includeWallet ? walletCents(api) : Promise.resolve(null),
    ]);

    if (label && shipment.status === "fulfilled" && shipment.value) await saveStatus(withLabel(context), shipment.value);
    if (shipment.status === "rejected" && !label?.provider_status) throw shipment.reason;

    const current = shipment.status === "fulfilled" ? shipment.value : null;
    const status = current?.status ?? label?.provider_status ?? (request?.creating ? "preparing" : null);
    let serviceName = current?.service?.name ?? label?.service_name;
    let carrierName = current?.service?.company?.name ?? current?.company?.name ?? label?.carrier_name;
    if ((!serviceName || !carrierName) && request?.service_id) {
        try {
            const response = await api.request(`shipment/services/${request.service_id}`);
            if (response.ok) {
                const service = await response.json();
                serviceName ||= typeof service.name === "string" ? service.name : null;
                carrierName ||= typeof service.company?.name === "string" ? service.company.name : null;
                if (label && (serviceName || carrierName)) {
                    const { error } = await db.from("order_shipping_labels")
                        .update({ service_name: serviceName, carrier_name: carrierName })
                        .eq("order_id", id).eq("shipment_id", label.shipment_id);
                    if (error) logger.error("[Melhor Envio] Modalidade não persistida", { code: error.code });
                }
            }
        } catch {
            // The status and checkout remain usable when carrier metadata is unavailable.
        }
    }

    const price = current ? moneyInCents(current.price) : null;
    const isPaid = status === "released" || Boolean(status && printableStatuses.has(status));
    const quotedCostCents = status === "pending" ? price ?? label?.quoted_cost_cents ?? null : label?.quoted_cost_cents ?? null;
    const wallet = balance.status === "fulfilled" ? balance.value : null;

    const canPrepareShipment = order.status === "paid" && Boolean(request && !label && isAutomaticShipmentEnabled());
    let preparationError: string | null = null;
    if (canPrepareShipment && !request?.creating) {
        try {
            const needsInvoiceKey = shipmentRequiresInvoice() && !/^\d{44}$/.test(order.nfe_access_key ?? "");
            if (needsInvoiceKey) {
                if (!includeWallet) {
                    preparationError = "Um administrador pode preparar o frete e consultar a NF-e.";
                } else if (!invoiceAutomationConfigured() || getFocusNfeEnvironment() !== "producao" || api.environment !== "production") {
                    preparationError = "A consulta automática da NF-e aguarda a configuração da Focus e do Melhor Envio em produção.";
                }
            }
        } catch (error) {
            preparationError = error instanceof Error ? error.message : "Configuração do remetente indisponível.";
        }
    }

    return {
        shipmentId: label?.shipment_id ?? null,
        status,
        carrierName: carrierName ?? null,
        serviceName: serviceName ?? (request?.service_id ? `Serviço ${request.service_id}` : null),
        customerCostCents: moneyInCents(order.shipping),
        quotedCostCents,
        purchasedCostCents: label?.purchased_cost_cents ?? (isPaid ? price : null),
        balanceCents: wallet,
        trackingCode: current?.tracking || label?.tracking_code || null,
        canPrepare: canPrepareShipment && !preparationError,
        canBuy: includeWallet && order.status === "paid" && status === "pending" && Boolean(current) &&
            !label?.purchase_requested_at && quotedCostCents !== null && wallet !== null && wallet >= quotedCostCents,
        canResume: order.status === "paid" && status === "released" && Boolean(current),
        canPrint: Boolean(status && printableStatuses.has(status)),
        awaitingPurchase: status === "pending" && Boolean(label?.purchase_requested_at),
        awaitingGeneration: status === "released" && Boolean(label?.generation_requested_at),
        warning: preparationError ?? (shipment.status === "rejected" ? "Status salvo. O Melhor Envio está indisponível para atualização."
            : includeWallet && balance.status === "rejected" ? "Saldo indisponível no momento."
                : !request && !label ? "Pedido anterior ao registro dos dados da cotação. A emissão automática não está disponível."
                    : status === "pending" && wallet !== null && quotedCostCents !== null && wallet < quotedCostCents
                        ? "Saldo insuficiente na carteira do Melhor Envio." : null),
    };
}

export async function operateLabel(context: Context, intent: Intent, expectedCents?: number, canIssueInvoice = false, consultInvoiceOnly = false) {
    if (context.order.status !== "paid") throw new LabelError("Somente pedidos pagos podem emitir etiquetas.");

    if (intent === "prepare") {
        if (context.label) return "O envio já está vinculado a este pedido.";
        if (!context.request) throw new LabelError("O pedido precisa de uma cotação de frete registrada.");
        const api = labelApi(context.request.environment);

        if (!context.request.creating && shipmentRequiresInvoice() && !/^\d{44}$/.test(context.order.nfe_access_key ?? "")) {
            if (!canIssueInvoice) throw new LabelError("Somente administradores podem solicitar a NF-e.", 403);
            if (!invoiceAutomationConfigured() || getFocusNfeEnvironment() !== "producao" || api.environment !== "production") {
                throw new InvoiceError("A emissão automática aguarda a configuração da Focus em produção.", 503);
            }
            const invoice = await ensureOrderInvoice(context.id, consultInvoiceOnly, shipmentTaxId());
            if (!invoice.authorized) return { message: "Aguardando autorização da NF-e.", invoicePending: true };
        }

        const result = await prepareMelhorEnvioShipment(context.id);
        if (!result.shipmentId) throw new LabelError(result.error ?? "Não foi possível preparar o envio.");
        return "Envio preparado. Confira o valor antes de confirmar a compra.";
    }

    const linked = withLabel(context);
    const { db, id, label } = linked;
    const shipmentId = label.shipment_id;
    const api = labelApi(label.environment);
    let shipment = await readProviderOrder(shipmentId, api);
    await saveStatus(linked, shipment);
    if (printableStatuses.has(shipment.status)) return "Etiqueta disponível.";

    if (intent === "buy" && shipment.status === "pending") {
        if (label.purchase_requested_at) return "Compra em conferência. Atualize o status antes de qualquer nova tentativa.";
        const cost = moneyInCents(shipment.price);
        if (cost === null || cost !== expectedCents) throw new LabelError("O valor mudou ou está indisponível. Atualize e confirme o novo valor.");
        if (await walletCents(api) < cost) throw new LabelError("Saldo insuficiente na carteira do Melhor Envio.");

        const { data: claimed, error } = await db.from("order_shipping_labels")
            .update({ purchase_requested_at: new Date().toISOString() })
            .eq("order_id", id).eq("shipment_id", shipmentId).is("purchase_requested_at", null)
            .select("purchase_requested_at").maybeSingle();
        if (error) throw new Error(`Reserva da compra: ${error.code}`);
        if (!claimed) return "A compra já está em processamento. Atualize o status.";

        try {
            const purchase = await api.request("shipment/checkout", { orders: [shipmentId] });
            if (!purchase.ok) {
                // These statuses reject the request without charging. Keep the hold after timeouts or conflicts.
                if ([400, 401, 403, 404, 422, 429].includes(purchase.status)) {
                    const verified = await readProviderOrder(shipmentId, api);
                    if (verified.status === "pending" && !verified.paid_at) {
                        const { error: releaseError } = await db.from("order_shipping_labels")
                            .update({ purchase_requested_at: null })
                            .eq("order_id", id).eq("purchase_requested_at", claimed.purchase_requested_at);
                        if (releaseError) throw new Error(`Liberação da compra: ${releaseError.code}`);
                        throw new LabelError(`Compra recusada pelo Melhor Envio (HTTP ${purchase.status}). Confira saldo e permissões.`, 502);
                    }
                }
                return "Resposta da compra inconclusiva. Atualize o status para retomar sem pagar novamente.";
            }
            const purchaseData = await purchase.json();
            const total = moneyInCents(purchaseData.purchase?.total);
            if (purchaseData.purchase?.status === "paid" && total !== null) {
                const { error: costError } = await db.from("order_shipping_labels")
                    .update({ purchased_cost_cents: total }).eq("order_id", id).eq("shipment_id", shipmentId);
                if (costError) throw new Error(`Registro do custo: ${costError.code}`);
                linked.label.purchased_cost_cents = total;
            }
            shipment = await readProviderOrder(shipmentId, api);
            await saveStatus(linked, shipment);
        } catch (error) {
            if (error instanceof LabelError && error.message.startsWith("Compra recusada")) throw error;
            logger.error("[Melhor Envio] Compra em conferência", { orderId: id });
            return "Compra em conferência. Atualize o status para retomar sem pagar novamente.";
        }
    }

    if (printableStatuses.has(shipment.status)) return "Etiqueta disponível.";
    if (shipment.status !== "released") {
        if (shipment.status === "pending" && (intent === "buy" || label.purchase_requested_at)) {
            return "Aguardando confirmação do pagamento pelo Melhor Envio.";
        }
        throw new LabelError("O envio precisa estar pago no Melhor Envio para gerar a etiqueta.");
    }

    const now = new Date();
    const retryBefore = new Date(now.getTime() - 30_000).toISOString();
    const { data: claimed, error } = await db.from("order_shipping_labels")
        .update({ generation_requested_at: now.toISOString() }).eq("order_id", id).eq("shipment_id", shipmentId)
        .or(`generation_requested_at.is.null,generation_requested_at.lt.${retryBefore}`)
        .select("shipment_id").maybeSingle();
    if (error) throw new Error(`Reserva da geração: ${error.code}`);
    if (!claimed) return "A geração da etiqueta já foi solicitada.";

    const generated = await api.request("shipment/generate", { orders: [shipmentId] });
    if (!generated.ok) throw new LabelError(`O Melhor Envio não confirmou a geração (HTTP ${generated.status}). Atualize o status antes de tentar novamente.`, 502);
    const result = await generated.json();
    if (result?.[shipmentId]?.status === false || result?.status === false) {
        throw new LabelError("O Melhor Envio recusou a geração da etiqueta. Confira os dados do envio.", 502);
    }
    return "Geração solicitada. O painel vai consultar o status da etiqueta.";
}

export async function getOfficialPdf(context: Context) {
    const { label } = withLabel(context);
    const api = labelApi(label.environment);
    const shipment = await readProviderOrder(label.shipment_id, api);
    if (!printableStatuses.has(shipment.status)) throw new LabelError("A etiqueta ainda não está disponível para impressão.");

    const print = await api.request("shipment/print", { mode: "private", orders: [label.shipment_id] });
    if (!print.ok) throw new LabelError(`A impressão não foi disponibilizada pelo Melhor Envio (HTTP ${print.status}).`, 502);

    const file = await api.request(`imprimir/pdf/${label.shipment_id}`, undefined, "application/pdf, application/json");
    let response = file;
    const location = file.status >= 300 && file.status < 400 ? file.headers.get("location") : null;
    const type = file.headers.get("content-type") ?? "";
    let fileUrl = location;
    if (file.ok && type.includes("application/json")) {
        const result = await file.json();
        fileUrl = typeof result === "string" ? result : result.url ?? result.pdf;
    }
    if (fileUrl) {
        const url = new URL(fileUrl, api.origin);
        const origins = api.environment === "production" ? [api.origin, "https://www.melhorenvio.com.br"] : [api.origin];
        if (!origins.includes(url.origin) || url.username || url.password) {
            throw new LabelError("O Melhor Envio retornou um endereço de PDF fora da origem permitida.", 502);
        }
        response = await fetch(url, { cache: "no-store", redirect: "error", signal: AbortSignal.timeout(8000) });
    }
    if (!response.ok || !response.body) throw new LabelError("PDF oficial indisponível no Melhor Envio.", 502);

    const reader = response.body.getReader();
    const maxBytes = 4 * 1024 * 1024;
    let size = 0;
    const chunks: Uint8Array<ArrayBufferLike>[] = [];
    try {
        for (;;) {
            const { value, done } = await reader.read();
            if (done) break;
            size += value.byteLength;
            if (size > maxBytes) throw new LabelError("O PDF oficial excede o tamanho suportado pelo painel.", 502);
            chunks.push(value);
        }
    } finally {
        await reader.cancel();
    }
    const pdf = Buffer.concat(chunks, size);
    if (pdf.subarray(0, 5).toString("ascii") !== "%PDF-") {
        throw new LabelError("O Melhor Envio não retornou um arquivo PDF oficial.", 502);
    }
    return new Uint8Array(pdf);
}
