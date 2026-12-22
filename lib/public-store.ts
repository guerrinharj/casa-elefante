import { logger } from "@/lib/logger";
import "server-only";
import { createClient } from "@supabase/supabase-js";
import { revalidateTag } from "next/cache";

// Only for fixed, public projections. Never use the session or admin clients here.
export function publicStore(tag: "catalog" | "performances", seconds: number) {
    return createClient(
        process.env.NEXT_PUBLIC_SUPABASE_URL!,
        process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
        {
            auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
            global: {
                fetch: (url, init) => fetch(url, {
                    ...init,
                    // Local previews should reflect cover changes made directly in Storage/DB.
                    ...(tag === "performances" && process.env.NODE_ENV === "development"
                        ? { cache: "no-store" as const }
                        : { next: { revalidate: seconds, tags: [tag] } }),
                }),
            },
        },
    );
}

export function expireCatalog() {
    try {
        revalidateTag("catalog", { expire: 0 });
    } catch {
        logger.error("Falha ao invalidar catálogo.");
    }
}
