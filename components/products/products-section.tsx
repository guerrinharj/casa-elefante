import { logger } from "@/lib/logger";

import Link from "next/link";
import { InfiniteProductList } from "@/components/products/infinite-product-list";
import { getUserAccess } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

import { catalogQuery, values, type Filters } from "@/lib/catalog";
import { publicStore } from "@/lib/public-store";

type ProductsSectionProps = {
    searchParams: Promise<Filters>;
};

export async function ProductsSection({
    searchParams,
}: ProductsSectionProps) {
    const filters = await searchParams;


    const {
        isLoggedIn,
        isWholesale,
        isAdmin,
        wholesaleStatus,
    } = await getUserAccess();

    const canSeeWholesaleOnly =
        isAdmin ||
        isWholesale ||
        wholesaleStatus === "pending";

    const hasActiveFilters = Object.values(filters).some(Boolean);
    const supabase = !isLoggedIn && !hasActiveFilters
        ? publicStore("catalog", 300)
        : await createClient();
    const selectedAvailability = values(filters.pre_order).filter(
        value => value === "true" || value === "false",
    );
    const { data: products, error, count } = await catalogQuery(
        supabase, filters, canSeeWholesaleOnly, 0, hasActiveFilters,
    );

    if (error) {
        logger.error(
            "Erro ao carregar produtos:",
            error,
        );

        return (
            <p>Erro ao carregar produtos.</p>
        );
    }

    const titleFilters = [
        ...values(filters.search),
        ...values(filters.genre),
        ...values(filters.format),
        ...values(filters.year),
        ...values(filters.artist),
        ...values(filters.label),
        ...values(filters.condition),
        ...values(filters.country),
        ...(selectedAvailability.length
            ? selectedAvailability.map((value) =>
                value === "true"
                    ? "Pré-venda"
                    : "Pronta entrega",
            )
            : filters.availability === "pre_order"
                ? ["Pré-venda"]
                : filters.availability === "ready"
                    ? ["Pronta entrega"]
                    : []),
    ];

    const title = [
        ...new Set(titleFilters),
    ].join(" / ");

    const productCount =
        count ?? products.length;

    return (
        <div className="flex flex-col gap-8">
            {hasActiveFilters && (
                <section className="flex max-w-full flex-col items-start gap-3 text-black">
                    <p className="text-xs font-medium uppercase tracking-wide">
                        Resultados da busca
                    </p>

                    <h2 className="max-w-full break-words font-october text-4xl uppercase leading-[0.9] [-webkit-text-stroke:1px_#000] md:text-6xl">
                        {title}
                    </h2>

                    <p className="text-sm">
                        {productCount}{" "}
                        {productCount === 1
                            ? "produto encontrado"
                            : "produtos encontrados"}
                    </p>

                    <Link
                        href="/"
                        scroll={false}
                        className="inline-flex items-center gap-2 rounded-xl border border-black bg-white px-5 py-3 text-xs font-semibold uppercase text-black shadow-[-4px_4px_0_0_#000] transition-all duration-200 ease-out hover:-translate-x-1 hover:-translate-y-1 hover:shadow-[-7px_7px_0_0_#000]"
                    >
                        ← Voltar à loja
                    </Link>
                </section>
            )}

            {products.length === 0 ? (
                <p className="text-sm">
                    Nenhum produto encontrado.
                </p>
            ) : (
                <InfiniteProductList
                    initialProducts={products.map(row => ({ ...row, images: row.images?.slice(0, 1) }))}
                    filters={filters}
                    isWholesale={isWholesale || isAdmin}
                    wholesaleStatus={wholesaleStatus}
                />
            )}
        </div>
    );
}
