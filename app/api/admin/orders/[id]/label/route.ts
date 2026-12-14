import { logger } from "@/lib/logger";
import { NextResponse } from "next/server";

import { InvoiceError } from "@/lib/nfe/order-invoice";
import { getStoreStaff } from "@/lib/auth";
import { getLabelContext, LabelError, operateLabel, readLabel } from "@/lib/shipping/melhor-envio-label";

export const runtime = "nodejs";

type RouteContext = { params: Promise<{ id: string }> };

function failure(error: unknown) {
    if (error instanceof LabelError || error instanceof InvoiceError) return NextResponse.json({ error: error.message }, { status: error.status });

    logger.error("[Melhor Envio] Falha na operação de etiqueta", { reason: error instanceof Error ? error.message : undefined });
    return NextResponse.json({ error: "Não foi possível consultar ou emitir a etiqueta. Confira a configuração e atualize o status." }, { status: 502 });
}

export async function GET(_request: Request, { params }: RouteContext) {
    const { user, profile } = await getStoreStaff();
    if (!profile) return NextResponse.json({ error: "Acesso não autorizado." }, { status: user ? 403 : 401 });

    try {
        const { id } = await params;
        const context = await getLabelContext(id);
        const label = await readLabel(context, profile.role === "admin");
        return NextResponse.json(label, { headers: { "Cache-Control": "private, no-store" } });
    } catch (error) {
        return failure(error);
    }
}

export async function POST(request: Request, { params }: RouteContext) {
    const { user, profile } = await getStoreStaff();
    if (!profile) return NextResponse.json({ error: "Acesso não autorizado." }, { status: user ? 403 : 401 });

    const origin = request.headers.get("origin");
    if (origin && origin !== new URL(request.url).origin) {
        return NextResponse.json({ error: "Origem da solicitação inválida." }, { status: 403 });
    }
    if (!request.headers.get("content-type")?.startsWith("application/json")) {
        return NextResponse.json({ error: "Envie uma solicitação em JSON." }, { status: 415 });
    }

    const body = await request.json().catch(() => null);
    const intent = body?.intent;
    if (intent !== "prepare" && intent !== "buy" && intent !== "resume") {
        return NextResponse.json({ error: "Selecione uma operação de etiqueta." }, { status: 400 });
    }

    if (intent === "buy") {
        if (profile.role !== "admin") return NextResponse.json({ error: "Somente administradores podem comprar frete." }, { status: 403 });
        if (!Number.isSafeInteger(body.expectedCents) || body.expectedCents < 0) {
            return NextResponse.json({ error: "Confirme o valor da compra." }, { status: 400 });
        }
    }

    try {
        const { id } = await params;
        const context = await getLabelContext(id);
        const result = await operateLabel(context, intent, body.expectedCents, profile.role === "admin", body.consultInvoiceOnly === true);
        return NextResponse.json(typeof result === "string" ? { message: result } : result, { headers: { "Cache-Control": "private, no-store" } });
    } catch (error) {
        return failure(error);
    }
}
