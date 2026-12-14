import { logger } from "@/lib/logger";
import { NextRequest, NextResponse } from "next/server";

import { getStoreStaff } from "@/lib/auth";
import { scheduleOrderEmails } from "@/lib/emails/order-notifications";
import { SHIPPING_MESSAGE_MAX_LENGTH, TRACKING_CODE_MAX_LENGTH } from "@/lib/shipment-notice";
import { createAdminClient } from "@/lib/supabase/admin";

type RouteContext = {
    params: Promise<{ id: string }>;
};

export async function PATCH(request: NextRequest, context: RouteContext) {
    const { user, profile } = await getStoreStaff();

    if (!user) {
        return NextResponse.json({ error: "Não autorizado." }, { status: 401 });
    }

    if (!profile) {
        return NextResponse.json({ error: "Acesso não autorizado." }, { status: 403 });
    }

    const { id } = await context.params;
    const body = await request.json().catch(() => null);

    if (typeof body?.shipped !== "boolean") {
        return NextResponse.json({ error: "Informe o status de envio." }, { status: 400 });
    }

    const { shipped } = body;
    const trackingCode = typeof body.trackingCode === "string" ? body.trackingCode.trim() : "";
    const message = typeof body.message === "string" ? body.message.trim() : "";

    if (shipped && (!trackingCode || trackingCode.length > TRACKING_CODE_MAX_LENGTH || /[\r\n]/.test(trackingCode))) {
        return NextResponse.json({ error: "Informe um código de rastreio válido." }, { status: 400 });
    }

    if (shipped && ((body.message != null && typeof body.message !== "string") || message.length > SHIPPING_MESSAGE_MAX_LENGTH)) {
        return NextResponse.json({ error: `A mensagem deve ter até ${SHIPPING_MESSAGE_MAX_LENGTH} caracteres.` }, { status: 400 });
    }

    const db = createAdminClient();
    const fields = "id, shipped, status, shipping_tracking_code, shipping_customer_message";
    const update = db.from("orders").update(shipped
        ? { shipped, shipping_tracking_code: trackingCode, shipping_customer_message: message || null }
        : { shipped },
    ).eq("id", id);

    if (shipped) {
        // Concurrent confirmations must not replace the first submitted notice.
        update.or("shipped.is.null,shipped.eq.false");
    }

    const result = await update.select(fields).maybeSingle();
    const { data: order, error } = shipped && !result.error && !result.data
        ? await db.from("orders").select(fields).eq("id", id).maybeSingle()
        : result;

    if (error) {
        logger.error("[Pedidos] Falha ao atualizar envio", { orderId: id, code: error.code });
        return NextResponse.json({ error: "Não foi possível atualizar o envio." }, { status: 500 });
    }

    if (!order) {
        return NextResponse.json({ error: "Pedido não encontrado." }, { status: 404 });
    }

    if (order.shipped) scheduleOrderEmails(id);

    return NextResponse.json({ order });
}
