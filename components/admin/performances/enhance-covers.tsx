"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { invalidateStore } from "@/app/admin/cache-actions";
import { createClient } from "@/lib/supabase/client";
import { enhancedCover, saveCover } from "@/lib/performance-cover";

type Cover = { id: string; name: string; cover_image: string };

export function EnhanceCovers({ covers, className }: { covers: Cover[]; className: string }) {
    const router = useRouter();
    const [running, setRunning] = useState(false);
    const [message, setMessage] = useState("");
    const pending = covers.filter(item => !enhancedCover(item.cover_image));

    async function run() {
        if (!confirm(`Ampliar até ${pending.length} capas publicadas com IA? Os arquivos originais serão preservados. Mantenha esta aba aberta até terminar.`)) return;
        setRunning(true);
        const client = createClient();
        let saved = 0;
        let skipped = 0;
        let failed = 0;
        try {
            for (const { id, name, cover_image } of pending) {
                setMessage(`Processando ${saved + skipped + failed + 1} de ${pending.length} — ${name}`);
                const paths: string[] = [];
                try {
                    const url = await saveCover(cover_image, paths);
                    if (url === cover_image) {
                        skipped++;
                        continue;
                    }
                    // Don't overwrite a concurrent edit or republish an archived cover.
                    const { data, error } = await client.from("performances")
                        .update({ cover_image: url })
                        .eq("id", id).eq("published", true).eq("cover_image", cover_image)
                        .select("id").maybeSingle();
                    if (error) throw error;
                    if (!data) {
                        await client.storage.from("musicas").remove(paths);
                        skipped++;
                        continue;
                    }
                    saved++;
                } catch {
                    failed++;
                }
            }
            setMessage(`Capas ampliadas: ${saved}. Mantidas sem alteração: ${skipped}. Erros ao salvar: ${failed}.`);
            if (saved) {
                await invalidateStore("performances").catch(() =>
                    setMessage(previous => previous + " A atualização da vitrine pode demorar."));
                router.refresh();
            }
        } finally {
            setRunning(false);
        }
    }

    if (!pending.length && !message) return null;
    return (
        <div className="flex flex-col items-start gap-2">
            {pending.length > 0 && (
                <button type="button" className={className} disabled={running} onClick={run}>
                    {running ? "Ampliando capas…" : "Melhorar capas publicadas com IA"}
                </button>
            )}
            <p className="text-sm" role="status">{message ||
                "Ampliação 4× para JPEG, PNG e WebP sem transparência, até 2,1 MP e 2048 px por lado. Capas já ampliadas serão ignoradas."}</p>
        </div>
    );
}
