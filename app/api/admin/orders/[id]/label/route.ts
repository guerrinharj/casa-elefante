import { NextResponse } from "next/server";

import { getStoreStaff } from "@/lib/auth";
import { prepareMelhorEnvioShipment } from "@/lib/shipping/melhor-envio-shipment";
import { createAdminClient } from "@/lib/supabase/admin";

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const printableStatuses = ["generated", "received", "posted", "delivered"];

function errorResponse(error: string, status: number) {
    return NextResponse.json({ error }, { status });
}

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
    const { user, profile } = await getStoreStaff();
    if (!user || !profile) return errorResponse("Acesso não autorizado.", user ? 403 : 401);

    const { id } = await params;
    if (!uuidPattern.test(id)) return errorResponse("Pedido inválido.", 400);

    const db = createAdminClient();
    const [label, shipping] = await Promise.all([
        db.from("order_shipping_labels").select("shipment_id").eq("order_id", id).maybeSingle(),
        db.from("order_shipping_requests").select("order_id").eq("order_id", id).maybeSingle(),
    ]);

    if (label.error || shipping.error) return errorResponse("Não foi possível consultar a etiqueta do pedido.", 500);
    return NextResponse.json({
        shipmentId: label.data?.shipment_id ?? null,
        automatic: Boolean(shipping.data),
    }, { headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
    const { user, profile } = await getStoreStaff();
    if (!user || !profile) return errorResponse("Acesso não autorizado.", user ? 403 : 401);

    const { id } = await params;
    if (!uuidPattern.test(id)) return errorResponse("Pedido inválido.", 400);

    const body = await request.json().catch(() => null);
    const suppliedId = typeof body?.shipmentId === "string" ? body.shipmentId.trim().toLowerCase() : "";
    if (!body || (suppliedId && !uuidPattern.test(suppliedId))) {
        return errorResponse("Informe o ID de envio válido do Melhor Envio.", 400);
    }

    const environment = process.env.MELHOR_ENVIO_ENV?.trim().toLowerCase() || "sandbox";
    const token = process.env.MELHOR_ENVIO_ACCESS_TOKEN?.trim();
    if (!token || (environment !== "sandbox" && environment !== "production")) {
        return errorResponse("Configure as credenciais do Melhor Envio para gerar etiquetas.", 503);
    }

    const host = environment === "sandbox"
        ? "https://sandbox.melhorenvio.com.br"
        : "https://melhorenvio.com.br";

    function requestMelhorEnvio(path: string, payload?: object) {
        return fetch(`${host}/api/v2/me/${path}`, {
            method: payload ? "POST" : "GET",
            headers: {
                Accept: "application/json",
                "Content-Type": "application/json",
                Authorization: `Bearer ${token}`,
                "User-Agent": "Casa Elefante (contato@casaelefante.com.br)",
            },
            body: payload ? JSON.stringify(payload) : undefined,
            cache: "no-store",
            redirect: "error",
            signal: AbortSignal.timeout(8000),
        });
    }

    const db = createAdminClient();
    const [orderResult, labelResult] = await Promise.all([
        db.from("orders").select("status").eq("id", id).maybeSingle(),
        db.from("order_shipping_labels").select("shipment_id, environment").eq("order_id", id).maybeSingle(),
    ]);
    const { data: order, error: orderError } = orderResult;
    const { data: label, error: labelError } = labelResult;

    if (orderError || labelError) {
        console.error("Falha ao consultar vínculo de etiqueta.", { code: orderError?.code ?? labelError?.code });
        return errorResponse("Não foi possível consultar a etiqueta do pedido.", 500);
    }
    if (!order) return errorResponse("Pedido não encontrado.", 404);
    if (order.status !== "paid") return errorResponse("Somente pedidos pagos podem gerar etiquetas.", 409);
    if (label && label.environment !== environment) {
        return errorResponse("O envio está vinculado a outro ambiente do Melhor Envio.", 409);
    }
    if (label && suppliedId && label.shipment_id !== suppliedId) {
        return errorResponse("Já existe um envio vinculado a este pedido. Recarregue a página.", 409);
    }

    if (!label && !suppliedId) {
        const prepared = await prepareMelhorEnvioShipment(id);
        if (!prepared.shipmentId) {
            return errorResponse(prepared.error ?? "Não foi possível preparar o envio.", 409);
        }
        return NextResponse.json({
            shipmentId: prepared.shipmentId,
            message: "Envio criado. Após confirmar a compra do frete no Melhor Envio, clique em Gerar etiqueta.",
        }, { status: 202 });
    }

    const shipmentId = label?.shipment_id ?? suppliedId;
    if (!shipmentId) return errorResponse("Informe o ID de um envio comprado no Melhor Envio.", 400);

    try {
        const details = await requestMelhorEnvio(`orders/${shipmentId}`);
        if (details.status === 404) return errorResponse("Envio não encontrado na conta do Melhor Envio.", 404);
        if (details.status === 401 || details.status === 403) {
            return errorResponse("Verifique o token e as permissões de etiquetas no Melhor Envio.", 502);
        }
        if (!details.ok) throw new Error(`Consulta de envio: HTTP ${details.status}`);

        const shipment = await details.json();
        const canPrint = printableStatuses.includes(shipment.status);
        if (!canPrint && shipment.status !== "released") {
            return NextResponse.json({
                shipmentId: label ? shipmentId : undefined,
                error: shipment.status === "pending"
                    ? "Confirme a compra do frete no Melhor Envio e tente gerar a etiqueta novamente."
                    : "O envio precisa estar pago e disponível para geração no Melhor Envio.",
            }, { status: 409 });
        }

        if (!label) {
            const { error: linkError } = await db
                .from("order_shipping_labels")
                .insert({ order_id: id, shipment_id: shipmentId, environment });
            if (linkError?.code === "23505") {
                return errorResponse("Já existe um vínculo para este pedido ou envio. Recarregue a página.", 409);
            }
            if (linkError) throw new Error(`Vínculo de etiqueta: ${linkError.code}`);
        }

        if (!canPrint) {
            // O Melhor Envio gera a etiqueta de forma assíncrona.
            const pending = () => NextResponse.json({
                shipmentId,
                message: "Geração solicitada. Aguarde alguns instantes e clique em Gerar etiqueta para abrir a impressão.",
            }, { status: 202 });

            const now = new Date();
            const retryBefore = new Date(now.getTime() - 30_000).toISOString();
            const { data: claimed, error: claimError } = await db
                .from("order_shipping_labels")
                .update({ generation_requested_at: now.toISOString() })
                .eq("order_id", id)
                .or(`generation_requested_at.is.null,generation_requested_at.lt.${retryBefore}`)
                .select("order_id")
                .maybeSingle();
            if (claimError) throw new Error(`Controle de geração: ${claimError.code}`);
            if (!claimed) return pending();

            const generation = await requestMelhorEnvio("shipment/generate", { orders: [shipmentId] });
            if (!generation.ok) {
                console.error("Melhor Envio recusou a geração.", { status: generation.status });
                return NextResponse.json({
                    shipmentId,
                    error: "O Melhor Envio não aceitou a geração. Confira o status do envio antes de tentar novamente.",
                }, { status: 502 });
            }
            return pending();
        }

        const print = await requestMelhorEnvio("shipment/print", { mode: "private", orders: [shipmentId] });
        if (!print.ok) throw new Error(`Impressão de etiqueta: HTTP ${print.status}`);

        const { url } = await print.json();
        const printUrl = typeof url === "string" ? new URL(url, host) : null;
        if (!printUrl || (printUrl.origin !== host &&
            !(environment === "production" && printUrl.origin === "https://www.melhorenvio.com.br"))) {
            throw new Error("Link de impressão inválido.");
        }

        return NextResponse.json({ shipmentId, url: printUrl.href }, {
            headers: { "Cache-Control": "no-store" },
        });
    } catch (error) {
        console.error("Falha ao obter etiqueta do Melhor Envio.", {
            type: error instanceof Error ? error.name : typeof error,
        });
        return errorResponse("Não foi possível obter a etiqueta oficial. Confira o envio no Melhor Envio e tente novamente.", 502);
    }
}
