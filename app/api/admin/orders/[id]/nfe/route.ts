import { logger } from "@/lib/logger";
import { NextRequest, NextResponse } from "next/server";
import { getFocusNfeEnvironment } from "@/lib/nfe/focus";
import { consultOrderInvoice, ensureOrderInvoice, invoiceAutomationConfigured, InvoiceError } from "@/lib/nfe/order-invoice";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";

type Context = {
    params: Promise<{ id: string }>;
};

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function getAuthorizedOrder(id: string) {
    if (!UUID_PATTERN.test(id)) {
        return { error: "ID de pedido inválido.", status: 400 } as const;
    }

    const auth = await createClient();
    const { data: { user }, error: authError } = await auth.auth.getUser();
    if (authError || !user) {
        return { error: "Não autenticado.", status: 401 } as const;
    }

    const db = createAdminClient();
    const { data: profile, error: profileError } = await db
        .from("profiles")
        .select("role")
        .eq("id", user.id)
        .single();

    if (profileError || profile?.role !== "admin") {
        return { error: "Apenas administradores podem gerenciar NF-e.", status: 403 } as const;
    }

    const { data: order, error: orderError } = await db
        .from("orders")
        .select("id, status, nfe_access_key")
        .eq("id", id)
        .maybeSingle();

    if (orderError) {
        return { error: "Erro ao consultar pedido.", status: 500 } as const;
    }
    if (!order) {
        return { error: "Pedido não encontrado.", status: 404 } as const;
    }
    return { db, order };
}

function invoiceFailure(error: unknown) {
    if (error instanceof InvoiceError) return NextResponse.json({ error: error.message }, { status: error.status });
    logger.error("[NF-e] Falha na operação com a Focus", { type: error instanceof Error ? error.name : typeof error });
    return NextResponse.json({ error: "Não foi possível consultar ou emitir a NF-e na Focus." }, { status: 502 });
}

export async function GET(_request: NextRequest, context: Context) {
    const { id } = await context.params;
    const result = await getAuthorizedOrder(id);
    if ("error" in result) return NextResponse.json({ error: result.error }, { status: result.status });

    try {
        const invoice = await consultOrderInvoice(id);
        return NextResponse.json(invoice ?? {
            status: result.order.nfe_access_key ? "chave_cadastrada" : "nao_emitida",
            danfeUrl: null,
            xmlUrl: null,
        }, { headers: { "Cache-Control": "private, no-store" } });
    } catch (error) {
        return invoiceFailure(error);
    }
}

// Permite testar o contrato fiscal em homologação, sem registrar chave fiscal no pedido.
export async function POST(request: NextRequest, context: Context) {
    const origin = request.headers.get("origin");
    if (origin && origin !== new URL(request.url).origin) {
        return NextResponse.json({ error: "Origem da solicitação inválida." }, { status: 403 });
    }

    const { id } = await context.params;
    const result = await getAuthorizedOrder(id);
    if ("error" in result) return NextResponse.json({ error: result.error }, { status: result.status });

    try {
        if (process.env.VERCEL_ENV === "production" || getFocusNfeEnvironment() !== "homologacao") {
            throw new InvoiceError("Em produção, a emissão começa em Etiqueta Melhor Envio.", 403);
        }
        if (result.order.status !== "paid" || !invoiceAutomationConfigured()) {
            throw new InvoiceError("É preciso um pedido pago e a Focus configurada em homologação.");
        }
        const invoice = await ensureOrderInvoice(id);
        return NextResponse.json(invoice, { status: invoice.authorized ? 200 : 202 });
    } catch (error) {
        return invoiceFailure(error);
    }
}

export async function PATCH(request: NextRequest, context: Context) {
    const origin = request.headers.get("origin");
    if (origin && origin !== new URL(request.url).origin) {
        return NextResponse.json({ error: "Origem da solicitação inválida." }, { status: 403 });
    }

    const { id } = await context.params;
    const result = await getAuthorizedOrder(id);
    if ("error" in result) {
        return NextResponse.json({ error: result.error }, { status: result.status });
    }

    if (result.order.status !== "paid") {
        return NextResponse.json({ error: "Somente pedidos pagos podem receber uma chave de NF-e." }, { status: 409 });
    }

    const body = await request.json().catch(() => null);
    const key = typeof body?.accessKey === "string" ? body.accessKey.replace(/\s/g, "") : "";
    if (!/^\d{44}$/.test(key)) {
        return NextResponse.json({ error: "Informe a chave de 44 dígitos da NF-e." }, { status: 400 });
    }

    if (result.order.nfe_access_key === key) return NextResponse.json({ saved: true });
    if (result.order.nfe_access_key) {
        return NextResponse.json({ error: "Este pedido já tem uma chave de NF-e cadastrada." }, { status: 409 });
    }

    const { data: saved, error } = await result.db.from("orders")
        .update({ nfe_access_key: key })
        .eq("id", id)
        .eq("status", "paid")
        .is("nfe_access_key", null)
        .select("id")
        .maybeSingle();

    if (error) {
        logger.error("[NF-e] Falha ao salvar chave existente", { orderId: id, code: error.code });
        return NextResponse.json({ error: "Não foi possível salvar a chave da NF-e." }, { status: 500 });
    }
    if (!saved) {
        return NextResponse.json({ error: "O pedido foi atualizado. Recarregue o painel antes de tentar novamente." }, { status: 409 });
    }

    return NextResponse.json({ saved: true });
}
