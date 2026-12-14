import { logger } from "@/lib/logger";
import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";

import { dispatchOrderEmails } from "@/lib/emails/order-notifications";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function GET(request: Request) {
    const secret = process.env.CRON_SECRET;
    const actual = Buffer.from(request.headers.get("authorization") ?? "");
    const expected = Buffer.from(`Bearer ${secret ?? ""}`);

    if (!secret || actual.length !== expected.length || !timingSafeEqual(actual, expected)) {
        return NextResponse.json({ error: "Não autorizado." }, { status: 401 });
    }

    try {
        return NextResponse.json(await dispatchOrderEmails());
    } catch (error) {
        logger.error("[Pedidos] Falha na fila de e-mails", {
            reason: error instanceof Error ? error.message : undefined,
        });
        return NextResponse.json({ error: "Falha ao processar a fila." }, { status: 503 });
    }
}
