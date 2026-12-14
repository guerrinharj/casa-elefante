import { logger } from "@/lib/logger";
import "server-only";

import { after } from "next/server";

import { orderPaidEmail } from "@/lib/emails/order-paid";
import { getResend, getTransactionalSender, sendTransactionalEmail } from "@/lib/resend";
import { createAdminClient } from "@/lib/supabase/admin";

const notifications = {
    received: ["Recebemos seu pedido Casa Elefante", "Recebemos seu pedido e estamos aguardando a confirmação do pagamento."],
    paid: ["Seu pedido Casa Elefante foi confirmado", ""],
    declined: ["Pagamento não aprovado | Casa Elefante", "O pagamento do seu pedido não foi aprovado."],
    expired: ["Pagamento expirado | Casa Elefante", "O prazo para pagamento do seu pedido expirou."],
    cancelled: ["Pedido cancelado | Casa Elefante", "Seu pedido foi cancelado."],
    refunded: ["Reembolso confirmado | Casa Elefante", "O reembolso integral do seu pedido foi confirmado."],
    refund_completed: ["Reembolso confirmado | Casa Elefante", ""],
    shipped: ["Seu pedido Casa Elefante foi enviado", "Seu pedido foi enviado."],
} as const;

type OrderEmailEvent = keyof typeof notifications;
type Message = { from: string; to: string; subject: string; html: string };
type QueuedEmail = {
    refund_id?: string | null;
    order_id: string;
    event: OrderEmailEvent;
    claim_token: string;
    payload: Message | null;
    send_started_at: string | null;
    created_at: string;
};

function escapeHtml(value: string) {
    return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}

async function buildMessage(
    db: ReturnType<typeof createAdminClient>,
    { order_id: orderId, event, refund_id: refundId }: QueuedEmail,
): Promise<Message> {
    const { data: order, error } = await db
        .from("orders")
        .select("customer_email, customer_name, subtotal, coupon_code, discount_amount, shipping, total")
        .eq("id", orderId)
        .single();

    if (error || !order?.customer_email?.trim()) {
        throw new Error("Pedido ou destinatário indisponível.");
    }

    const [subject, defaultBody] = notifications[event];
    let body: string = defaultBody;
    const customerName = escapeHtml(order.customer_name ?? "");
    if (event === "refund_completed") {
        if (!refundId) throw new Error("Referência do reembolso indisponível.");

        const { data: refund, error: refundError } = await db
            .from("pagbank_refunds")
            .select("amount")
            .eq("id", refundId)
            .eq("order_id", orderId)
            .eq("status", "completed")
            .maybeSingle();

        if (refundError || !refund) throw new Error("Reembolso confirmado indisponível.");

        const amount = (refund.amount / 100).toLocaleString("pt-BR", {
            style: "currency",
            currency: "BRL",
        });
        body = `O reembolso de <strong>${amount}</strong> referente ao seu pedido foi confirmado.`;
    }

    let details = "";
    if (event === "shipped") {
        const { data: shipping, error: shippingError } = await db
            .from("orders")
            .select("shipping_tracking_code, shipping_customer_message")
            .eq("id", orderId)
            .single();

        if (shippingError || !shipping) throw new Error("Dados de envio indisponíveis.");

        if (shipping.shipping_tracking_code) {
            details += `<p><strong>Código de rastreio:</strong> ${escapeHtml(shipping.shipping_tracking_code)}</p>`;
        }

        if (shipping.shipping_customer_message) {
            details += `<p>${escapeHtml(shipping.shipping_customer_message).replace(/\r?\n/g, "<br>")}</p>`;
        }
    }

    let html = `<p>Olá, ${customerName}.</p><p>${body}</p>${details}<p>Pedido ${orderId}</p><p>Casa Elefante</p>`;

    if (event === "paid") {
        const { data: items, error: itemsError } = await db
            .from("order_items")
            .select("product_name, unit_price, quantity")
            .eq("order_id", orderId)
            .order("product_name")
            .order("unit_price")
            .order("quantity");

        if (itemsError || !items?.length) throw new Error("Itens indisponíveis para o e-mail.");

        html = orderPaidEmail({
            customerName,
            orderId,
            subtotal: Number(order.subtotal),
            couponCode: order.coupon_code ? escapeHtml(order.coupon_code) : null,
            discountAmount: Number(order.discount_amount ?? 0),
            shipping: Number(order.shipping),
            total: Number(order.total),
            items: items.map((item) => ({
                ...item,
                product_name: escapeHtml(item.product_name),
                unit_price: Number(item.unit_price),
            })),
        });
    }

    return { from: getTransactionalSender(), to: order.customer_email.trim(), subject, html };
}

export async function dispatchOrderEmails(orderId?: string) {
    const db = createAdminClient();
    const { data, error } = await db.rpc("claim_order_emails", { p_order_id: orderId ?? null });

    if (error) throw new Error(`Falha ao consultar fila de e-mails (${error.code}).`);

    const emails = (data as QueuedEmail[]).sort((a, b) => a.created_at.localeCompare(b.created_at));
    let failed = 0;

    for (const email of emails) {
        const { order_id: orderId, event, refund_id: refundId, claim_token: token } = email;
        const updateClaim = (values: Record<string, unknown>) => db
            .from("order_email_outbox")
            .update(values)
            .eq("order_id", orderId)
            .eq("event", event)
            // The claim RPC assigns a separate token to each row, even for two refunds of one order.
            .eq("claim_token", token)
            .select("order_id")
            .maybeSingle();

        try {
            // Resend retains keys for 24 hours. An ambiguous send outside that
            // window needs review before it is safe to send again.
            if (email.send_started_at && Date.now() - Date.parse(email.send_started_at) >= 23 * 60 * 60_000) {
                const { data: parked, error: parkError } = await updateClaim({
                    next_attempt_at: "infinity",
                    claim_token: null,
                });
                if (parkError || !parked) throw new Error("Falha ao sinalizar revisão manual.");
                failed += 1;
                logger.error("[Pedidos] Revisão manual de envio ambíguo", { orderId, event, refundId });
                continue;
            }

            const message = email.payload ?? await buildMessage(db, email);
            getResend();
            const { data: saved, error: saveError } = await updateClaim({
                payload: message,
                send_started_at: email.send_started_at ?? new Date().toISOString(),
            });
            if (saveError || !saved) {
                throw new Error(`Falha ao reservar o envio (${saveError?.code ?? "reserva não encontrada"}).`);
            }

            const delivery = await sendTransactionalEmail({
                ...message,
                idempotencyKey: refundId ? `order-refund/${refundId}` : `order-${event}/${orderId}`,
            });

            if (delivery.outcome !== "accepted") {
                if (delivery.outcome === "rejected" && !email.send_started_at) {
                    const { error: resetError } = await updateClaim({
                        send_started_at: null,
                        payload: null,
                        claim_token: null,
                    });
                    if (resetError) throw new Error("Falha ao liberar envio recusado.");
                }

                throw new Error("O Resend não confirmou o envio.");
            }

            const { data: marked, error: updateError } = await updateClaim({
                provider_id: delivery.emailId,
                sent_at: new Date().toISOString(),
                claim_token: null,
                payload: null,
            });

            if (updateError || !marked) throw new Error("Falha ao registrar envio.");
        } catch (error) {
            failed += 1;
            logger.error("[Pedidos] E-mail pendente para nova tentativa", {
                orderId,
                event,
                refundId,
                reason: error instanceof Error ? error.message : undefined,
            });
        }
    }

    return { checked: emails.length, failed };
}

export function scheduleOrderEmails(orderId: string) {
    after(async () => {
        try {
            await dispatchOrderEmails(orderId);
        } catch (error) {
            logger.error("[Pedidos] Falha ao processar fila de e-mails", {
                orderId,
                reason: error instanceof Error ? error.message : undefined,
            });
        }
    });
}
