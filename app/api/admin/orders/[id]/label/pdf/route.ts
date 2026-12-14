import { logger } from "@/lib/logger";
import { NextResponse } from "next/server";

import { getStoreStaff } from "@/lib/auth";
import { getLabelContext, getOfficialPdf, LabelError } from "@/lib/shipping/melhor-envio-label";

export const runtime = "nodejs";

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
    const { user, profile } = await getStoreStaff();
    if (!profile) return NextResponse.json({ error: "Acesso não autorizado." }, { status: user ? 403 : 401 });

    try {
        const { id } = await params;
        const pdf = await getOfficialPdf(await getLabelContext(id));
        const disposition = new URL(request.url).searchParams.has("download") ? "attachment" : "inline";

        return new Response(pdf, {
            headers: {
                "Content-Type": "application/pdf",
                "Content-Disposition": `${disposition}; filename="etiqueta-${id}.pdf"`,
                "Cache-Control": "private, no-store",
                "X-Content-Type-Options": "nosniff",
                "X-Frame-Options": "SAMEORIGIN",
                "Referrer-Policy": "no-referrer",
            },
        });
    } catch (error) {
        if (error instanceof LabelError) return NextResponse.json({ error: error.message }, { status: error.status });

        logger.error("[Melhor Envio] Falha ao carregar PDF oficial", { type: error instanceof Error ? error.name : typeof error });
        return NextResponse.json({ error: "Não foi possível carregar o PDF oficial da etiqueta." }, { status: 502 });
    }
}
