import type { SupabaseClient } from "@supabase/supabase-js";

export const PRODUCTS_PER_PAGE = 24;

export type Filters = {
    genre?: string;
    format?: string;
    year?: string;
    artist?: string;
    label?: string;
    search?: string;
    condition?: string;
    availability?: string;
    pre_order?: string;
    country?: string;
};

export function values(value?: string) {
    return [
        ...new Set(
            (value ?? "")
                .split(",")
                .map((item) => item.trim())
                .filter(Boolean),
        ),
    ];
}

export function catalogQuery(
    supabase: SupabaseClient, filters: Filters, canSeeWholesaleOnly: boolean,
    page: number, count: boolean, signal?: AbortSignal,
) {
    let query = supabase
        .from("products")
        .select(
            `
                id,
                name,
                slug,
                artist,
                price,
                year,
                format,
                images,
                stock,
                condition,
                pre_order,
                wholesale_only
            `,
            count ? { count: "exact" } : {},
        )
        .gt("stock", 0)
        .order("created_at", {
            ascending: false,
        })
        .order("id", { ascending: false });

    if (!canSeeWholesaleOnly) {
        query = query.eq("wholesale_only", false);
    }

    for (const key of [
        "genre",
        "format",
        "condition",
        "country",
    ] as const) {
        const selected = values(filters[key]);

        if (selected.length) {
            query = query.in(key, selected);
        }
    }

    const selectedYears = values(filters.year)
        .map(Number)
        .filter(
            (year) =>
                Number.isInteger(year) &&
                year > 0,
        );

    if (selectedYears.length) {
        query = query.in("year", selectedYears);
    }

    if (filters.artist) {
        query = query.ilike(
            "artist",
            `%${filters.artist}%`,
        );
    }

    if (filters.label) {
        query = query.ilike(
            "label",
            `%${filters.label}%`,
        );
    }

    const selectedAvailability = values(
        filters.pre_order,
    ).filter(
        (value) =>
            value === "true" ||
            value === "false",
    );

    if (selectedAvailability.length === 1) {
        query = query.eq(
            "pre_order",
            selectedAvailability[0] === "true",
        );
    } else if (selectedAvailability.length === 0) {
        if (filters.availability === "pre_order") {
            query = query.eq("pre_order", true);
        }

        if (filters.availability === "ready") {
            query = query.eq("pre_order", false);
        }
    }

    const search = filters.search?.trim();
    if (search) {
        const pattern = JSON.stringify(`%${search.replace(/[\\%_]/g, "\\$&")}%`);
        query = query.or(`name.ilike.${pattern},artist.ilike.${pattern}`);
    }

    const from = page * PRODUCTS_PER_PAGE;
    const range = query.range(from, from + PRODUCTS_PER_PAGE - 1);
    return signal ? range.abortSignal(signal) : range;
}
