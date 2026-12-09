import {
    NextRequest,
    NextResponse,
} from "next/server";

import { scheduleOrderEmails } from "@/lib/emails/order-notifications";
import { getStoreStaff } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";

type RouteContext = {
    params: Promise<{
        id: string;
    }>;
};

export async function PATCH(
    request: NextRequest,
    context: RouteContext,
) {
    const { user, profile } = await getStoreStaff();

    if (!user) {
        return NextResponse.json(
            {
                error: "Não autorizado.",
            },
            {
                status: 401,
            },
        );
    }

    if (!profile) {
        return NextResponse.json({ error: "Acesso não autorizado." }, { status: 403 });
    }

    /*
     * Pega o ID do pedido pela URL.
     */

    const {
        id,
    } = await context.params;

    /*
     * Lê o novo valor de shipped
     * enviado pelo frontend.
     */

    const body =
        await request.json();

    const shipped =
        body.shipped === true;

    /*
     * Usa o client admin para atualizar
     * sem problemas com RLS.
     */

    const supabase =
        createAdminClient();

    const {
        data: order,
        error,
    } = await supabase
        .from("orders")
        .update({
            shipped,
        })
        .eq(
            "id",
            id,
        )
        .select(`
            id,
            shipped,
            status
        `)
        .single();

    if (error) {
        console.error(
            "Erro ao atualizar pedido:",
            error,
        );

        return NextResponse.json(
            {
                error:
                    error.message,
            },
            {
                status: 500,
            },
        );
    }

    scheduleOrderEmails(id);

    return NextResponse.json({
        order,
    });
}