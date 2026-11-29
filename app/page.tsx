import {
    Suspense,
} from "react";

import {
    MobileFilters,
} from "@/components/layout/mobile-filters";

import {
    Sidebar,
} from "@/components/layout/sidebar";

import {
    ProductSearch,
} from "@/components/products/product-search";

import {
    ProductsSection,
} from "@/components/products/products-section";

import {
    FeaturedProductsCarousel,
} from "@/components/products/featured-products-carousel";

import {
    AboutSection,
} from "@/components/home/about-section";

import {
    NewsletterSection,
} from "@/components/home/newsletter-section";

import {
    createClient,
} from "@/lib/supabase/server";

import {
    getUserAccess,
} from "@/lib/auth";

import {
    PageHeader,
} from "@/components/layout/page-header";

type HomePageProps = {
    searchParams: Promise<{
        genre?: string;
        format?: string;
        year?: string;
        artist?: string;
        label?: string;
        condition?: string;
        availability?: string;
        pre_order?: string;
        country?: string;
        search?: string;
    }>;
};

export default async function HomePage({
    searchParams,
}: HomePageProps) {
    const filters = await searchParams;

    const hasActiveFilters = Object.values(
        filters,
    ).some((value) => {
        return (
            typeof value === "string" &&
            value.trim() !== ""
        );
    });

    const supabase = await createClient();

    const {
        isWholesale,
        isAdmin,
        wholesaleStatus,
    } = await getUserAccess();

    /*
     * WHOLESALE ACCESS
     */

    const canSeeWholesaleOnly =
        isAdmin ||
        isWholesale ||
        wholesaleStatus === "pending";

    /*
     * FEATURED PRODUCTS
     * RECORD OF THE WEEK
     */

    let featuredQuery = supabase
        .from("products")
        .select(`
            id,
            name,
            slug,
            artist,
            price,
            format,
            year,
            images,
            stock,
            wholesale_only,
            is_featured,
            is_record_of_the_week,
            editorial_comment
        `)
        .or(
            "is_featured.eq.true,is_record_of_the_week.eq.true",
        )
        .gt(
            "stock",
            0,
        );

    if (!canSeeWholesaleOnly) {
        featuredQuery = featuredQuery.eq(
            "wholesale_only",
            false,
        );
    }

    const today = new Date().toISOString().slice(0, 10);

    const [
        { data: featuredProducts, error: featuredError },
        { data: featuredPerformances, error: performancesError },
    ] = await Promise.all([
        featuredQuery.order("created_at", { ascending: false }),
        supabase
            .from("performances")
            .select("id, name, slug, cover_image, location")
            .eq("published", true)
            .gte("performance_date", today)
            .order("performance_date", { ascending: true })
            .order("id")
            .limit(6),
    ]);

    if (performancesError) {
        console.error("Erro ao buscar apresentações para os destaques:", performancesError);
    }

    if (featuredError) {
        console.error(
            "Erro ao buscar produtos destacados:",
            featuredError,
        );
    }

    const hasFeaturedContent =
        (featuredProducts?.length ?? 0) > 0 ||
        (featuredPerformances?.length ?? 0) > 0;

    return (
        <div
            className="
                w-full
                min-w-0
                max-w-full
                overflow-x-clip
            "
        >
            {/* FULL WIDTH HERO */}

            <section
                className="
                    w-full
                    min-w-0
                    overflow-hidden
                "
            >
                <PageHeader
                    title="Casa Elefante"
                    about={
                        <section aria-labelledby="about-title" className="mx-auto max-w-[1440px] px-4 py-6 md:px-6 md:py-8">
                            <h2 id="about-title" className="mb-3 font-october text-3xl uppercase leading-none">
                                Sobre
                            </h2>
                            <AboutSection
                                leadClassName="max-w-3xl text-lg leading-snug md:text-2xl"
                                bodyClassName="mt-4 grid max-w-4xl gap-3 text-sm leading-relaxed md:grid-cols-2 md:gap-6 md:text-base"
                            />
                        </section>
                    }
                />
            </section>

            {/* STORE CONTAINER */}

            <div
                className="
                    mx-auto
                    flex
                    w-full
                    min-w-0
                    max-w-[1440px]
                    items-start
                    gap-6
                    px-4
                    py-8
                    md:px-6
                    lg:gap-8
                "
            >
                {/* DESKTOP LEFT COLUMN */}

                <aside
                    className="
                        hidden
                        w-72
                        shrink-0
                        flex-col
                        items-start
                        gap-6
                        md:flex
                    "
                >
                    {/* DESKTOP FILTERS */}

                    <Suspense fallback={null}>
                        <Sidebar />
                    </Suspense>

                    {/* DESKTOP NEWSLETTER */}

                    <div className="w-full min-w-0">
                        <NewsletterSection />
                    </div>

                </aside>

                {/* MAIN CONTENT */}

                <main
                    className="
                        min-w-0
                        flex-1
                    "
                >
                    {/* SEARCH AND MOBILE FILTERS */}

                    <div
                        className="
                            relative
                            z-30
                            mb-6
                            flex
                            w-full
                            min-w-0
                            flex-col
                            items-start
                            gap-4
                            md:flex-row
                            md:items-center
                            md:justify-between
                        "
                    >
                        {/* PRODUCT SEARCH */}

                        <div
                            className="
                                flex
                                w-full
                                min-w-0
                                flex-1
                            "
                        >
                            <Suspense fallback={null}>
                                <ProductSearch />
                            </Suspense>
                        </div>

                        {/* MOBILE FILTERS */}

                        <div
                            className="
                                w-full
                                min-w-0
                                md:hidden
                            "
                        >
                            <Suspense fallback={null}>
                                <MobileFilters>
                                    <Sidebar mobile />
                                </MobileFilters>
                            </Suspense>
                        </div>

                    </div>

                    {/* FEATURED PRODUCTS */}

                    {!hasActiveFilters &&
                        hasFeaturedContent && (
                            <div
                                className="
                                    relative
                                    mb-8
                                    w-full
                                    min-w-0
                                "
                            >
                                <FeaturedProductsCarousel
                                    products={featuredProducts ?? []}
                                    performances={featuredPerformances ?? []}
                                    isWholesale={isWholesale || isAdmin}
                                    wholesaleStatus={wholesaleStatus}
                                />
                            </div>
                        )}

                    {/* PRODUCTS */}

                    <Suspense fallback={null}>
                        <ProductsSection
                            searchParams={
                                Promise.resolve(filters)
                            }
                        />
                    </Suspense>

                    {/* MOBILE HOME SECTIONS */}

                    {!hasActiveFilters && (
                        <div
                            className="
                                mt-12
                                flex
                                w-full
                                flex-col
                                items-start
                                gap-6
                                md:hidden
                            "
                        >
                            {/* MOBILE NEWSLETTER */}

                            <div className="w-full max-w-[420px]">
                                <NewsletterSection />
                            </div>

                        </div>
                    )}

                </main>
            </div>
        </div>
    );
}
