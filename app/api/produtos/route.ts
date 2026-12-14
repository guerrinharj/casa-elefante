import { logger } from "@/lib/logger";

import {
    NextRequest,
    NextResponse,
} from "next/server";

import {
    getUserAccess,
} from "@/lib/auth";

import {
    createClient,
} from "@/lib/supabase/server";

import { catalogQuery, PRODUCTS_PER_PAGE } from "@/lib/catalog";

export async function GET(
    request: NextRequest,
) {
    try {
        const supabase = await createClient();

        const {
            isWholesale,
            isAdmin,
            wholesaleStatus,
        } = await getUserAccess();

        /*
         * Quem pode receber produtos
         * exclusivos na listagem:
         *
         * admin     -> sim
         * approved  -> sim
         * pending   -> sim
         * rejected  -> não
         * comum     -> não
         *
         * Pending recebe o produto porque
         * o ProductCard irá mostrá-lo
         * bloqueado.
         */

        const canSeeWholesaleOnly =
            isAdmin ||
            isWholesale ||
            wholesaleStatus === "pending";

        const searchParams =
            request.nextUrl.searchParams;

        /*
         * Paginação
         *
         * Página 0: produtos 0–23
         * Página 1: produtos 24–47
         * Página 2: produtos 48–71
         */

        const rawPage = Number(
            searchParams.get("page") ?? "1",
        );

        if (
            !Number.isSafeInteger(rawPage) ||
            rawPage < 0 || rawPage > Math.floor(2147483647 / PRODUCTS_PER_PAGE) - 1
        ) {
            return NextResponse.json(
                {
                    error: "Número de página inválido.",
                },
                {
                    status: 400,
                },
            );
        }

        const page = rawPage;

        const from =
            page * PRODUCTS_PER_PAGE;

        const to =
            from + PRODUCTS_PER_PAGE - 1;

        /*
         * Filtros
         */

        const filters = Object.fromEntries(searchParams);
        const { data, error } = await catalogQuery(
            supabase, filters, canSeeWholesaleOnly, page, false, request.signal,
        );
        if (request.signal.aborted) return new NextResponse(null, { status: 499 });

        /*
         * Tratamento de erros
         */

        if (error) {
            logger.error(
                "[API PRODUCTS] Erro no Supabase:",
                {
                    code: error.code,
                    message: error.message,
                    details: error.details,
                    hint: error.hint,
                    page,
                    from,
                    to,
                },
            );

            return NextResponse.json(
                {
                    error: "Erro ao carregar produtos.",
                    code: error.code,
                    details:
                        process.env.NODE_ENV === "development"
                            ? error.message
                            : undefined,
                },
                {
                    status: 500,
                },
            );
        }

        /*
         * Resposta
         */

        return NextResponse.json(
            (data ?? []).map(row => ({ ...row, images: row.images?.slice(0, 1) })),
            {
                headers: {
                    "Cache-Control": "no-store",
                },
            },
        );
    } catch (error) {
        logger.error(
            "[API PRODUCTS] Erro inesperado:",
            error,
        );

        return NextResponse.json(
            {
                error: "Erro interno ao carregar produtos.",
                details:
                    process.env.NODE_ENV === "development" &&
                    error instanceof Error
                        ? error.message
                        : undefined,
            },
            {
                status: 500,
            },
        );
    }
}
