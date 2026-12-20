import { connection } from "next/server";
import { logger } from "@/lib/logger";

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
    publicStore,
} from "@/lib/public-store";

import {
    PageHeader,
} from "@/components/layout/page-header";

export type { Performance } from "@/lib/performances";

export default async function TodaTercaTemPage() {
    await connection();
    const supabase = publicStore("performances", 3600);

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
            audio_tracks,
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
        logger.error(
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
                    <section aria-label="Sobre o Toda Terça Tem" className="mx-auto max-w-[1440px] px-4 py-6 md:px-6 md:py-8">
                        <div className="max-w-3xl space-y-4 text-base md:text-lg">
                            <p>
                                O Toda Terça Tem é um projeto dedicado à música autoral e independente,
                                realizado desde o início de 2025 na Casa Elefante, na Barra Funda, em São Paulo.
                            </p>
                            <p>
                                Ao longo de sua trajetória, reuniu artistas, bandas, músicos e projetos de
                                diferentes linguagens e gerações, criando um espaço de encontro, experimentação
                                e circulação da música independente. O projeto também realizou edições no
                                Memorial da América Latina.
                            </p>
                            <ul aria-label="Créditos" className="space-y-1 pt-2">
                                <li><strong>Organização:</strong> Carlos Costa, Sérgio Ugeda e Renata Palladini</li>
                                <li><strong>Gravação de áudio:</strong> Sérgio Ugeda</li>
                                <li><strong>Vídeo:</strong> Léo Tomás</li>
                                <li><strong>Arte:</strong> Guilherme Pacola</li>
                                <li><strong>Site:</strong> Gabriel Guerra</li>
                            </ul>
                        </div>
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
