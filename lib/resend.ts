import { logger } from "@/lib/logger";
import "server-only";

import { Resend } from "resend";

let resend: Resend | undefined;

export function getResend() {
    const apiKey = process.env.RESEND_API_KEY;
    if (!apiKey) throw new Error("RESEND_API_KEY não configurada.");

    return resend ??= new Resend(apiKey);
}

type TransactionalEmail = {
    to: string;
    subject: string;
    html: string;
    idempotencyKey: string;
    from?: string;
};

export function getTransactionalSender() {
    const from = process.env.RESEND_FROM_EMAIL?.trim();
    if (!from) throw new Error("RESEND_FROM_EMAIL não configurado.");
    return from;
}

export async function sendTransactionalEmail({ idempotencyKey, from, ...message }: TransactionalEmail) {
    try {
        const { data, error } = await getResend().emails.send(
            { ...message, from: from ?? getTransactionalSender() },
            { idempotencyKey },
        );

        if (error || !data?.id) {
            logger.error("[Resend] Envio sem confirmação", {
                idempotencyKey,
                code: error?.name,
                status: error?.statusCode,
            });
            const status = error?.statusCode;
            const rejected = status && status >= 400 && status < 500 && status !== 408 && status !== 409;
            return { outcome: rejected ? "rejected" : "unknown" } as const;
        }

        logger.info("[Resend] Envio aceito", { idempotencyKey, emailId: data.id });
        return { outcome: "accepted", emailId: data.id } as const;
    } catch (error) {
        logger.error("[Resend] Falha no envio", {
            idempotencyKey,
            code: error instanceof Error ? error.name : undefined,
        });
        return { outcome: "unknown" } as const;
    }
}
