
import {
    Suspense,
} from "react";

import {
    PerformanceList,
} from "@/components/toda-terca-tem/performance-list";

import {
    UpcomingPerformances,
} from "@/components/toda-terca-tem/upcoming-performances";

import {
    ProductSearch,
} from "@/components/products/product-search";

import {
    createClient,
} from "@/lib/supabase/server";

import {
    PageHeader,
} from "@/components/layout/page-header";

export type Performance = {
    id: string;
    name: string;
    slug: string;
    description: string | null;
    performance_date: string | null;
    video_url: string | null;
    audio_url: string | null;
    cover_image: string | null;
    location: string | null;
};

export default async function TodaTercaTemPage() {
    const supabase = await createClient();

    const {
        data: performances,
        error,
    } = await supabase
        .from("performances")
        .select(`
            id,
            name,
            slug,
            description,
            performance_date,
            video_url,
            audio_url,
            cover_image,
            location
        `)
        .eq(
            "published",
            true,
        )
        .order(
            "performance_date",
            {
                ascending: false,
                nullsFirst: false,
            },
        );

    if (error) {
        console.error(
            "Toda Terça Tem Supabase error:",
            {
                message: error.message,
                details: error.details,
                hint: error.hint,
                code: error.code,
            },
        );
    }

    const today = new Date()
        .toISOString()
        .split("T")[0];

    const upcomingPerformances = (performances ?? [])
        .filter(
            (performance) =>
                performance.performance_date &&
                performance.performance_date >= today,
        )
        .sort(
            (a, b) =>
                (a.performance_date ?? "").localeCompare(
                    b.performance_date ?? "",
                ),
        );

    const pastPerformances = (performances ?? []).filter(
        (performance) =>
            performance.performance_date &&
            performance.performance_date < today,
    );

    return (
        <main className="w-full overflow-hidden">
            <PageHeader
                title="Toda Terça Tem"
                variant="ttt"
                about={
                    <section aria-labelledby="ttt-about-title" className="mx-auto max-w-[1440px] px-4 py-6 md:px-6 md:py-8">
                        <h2 id="ttt-about-title" className="mb-3 font-october text-3xl uppercase leading-none">
                            Sobre
                        </h2>
                        <p className="max-w-3xl text-base md:text-lg">
                            Toda Terça Tem é uma programação de shows e performances
                            organizados pela Casa Elefante que acontecem toda terça-feira.
                        </p>
                    </section>
                }
            />

            <div className="px-4 md:px-6">
                <UpcomingPerformances
                    performances={upcomingPerformances}
                />

                <div
                    className="
                        relative
                        my-6
                        flex
                        w-full
                        min-w-0
                        items-center
                    "
                >
                    <Suspense fallback={null}>
                        <ProductSearch
                            alwaysExpanded
                            placeholder="Pesquisar apresentações..."
                        />
                    </Suspense>
                </div>

                <PerformanceList
                    performances={pastPerformances}
                />
            </div>
        </main>
    );
}
