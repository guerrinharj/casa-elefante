import { createClient } from "@/lib/supabase/client";
import { logger } from "@/lib/logger";

const folder = "covers/ai-4x-v1";
export function enhancedCover(url: string) {
    return url.includes(`/musicas/${folder}/`) || url.includes("/musicas/covers/ai-2x-v1/");
}

export async function upscaleCover(blob: Blob) {
    if (!["image/jpeg", "image/png", "image/webp"].includes(blob.type) ||
        blob.size > 15 * 1024 * 1024) return null;
    if (blob.type !== "image/jpeg") {
        const header = new TextDecoder().decode(await blob.slice(0, 65536).arrayBuffer());
        if (header.includes("ANIM") || header.includes("acTL")) return null;
    }
    const bitmap = await createImageBitmap(blob);
    const canvas = document.createElement("canvas");
    try {
        const { width, height } = bitmap;
        if (Math.max(width, height) > 2048 || width * height > 2_100_000) return null;
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext("2d")!;
        ctx.drawImage(bitmap, 0, 0);
        // The model has RGB channels only. Preserve transparent artwork intact.
        if (blob.type !== "image/jpeg") {
            const pixels = ctx.getImageData(0, 0, width, height).data;
            for (let i = 3; i < pixels.length; i += 4) {
                if (pixels[i] !== 255) return null;
            }
        }
    } finally {
        bitmap.close();
    }
    const { enlarge } = await import("./realesrgan");
    const result = await enlarge(canvas);
    if (result.width !== canvas.width * 4 || result.height !== canvas.height * 4) {
        throw new Error("Dimensões inesperadas na ampliação.");
    }
    return new Promise<Blob>((resolve, reject) => result.toBlob(
        file => file?.type === "image/webp" ? resolve(file) : reject(new Error("Falha ao gerar WebP.")),
        "image/webp", 0.95,
    ));
}

async function upload(path: string, file: Blob, paths: string[]) {
    const bucket = createClient().storage.from("musicas");
    const { error } = await bucket.upload(path, file, {
        contentType: file.type || "application/octet-stream", upsert: false, cacheControl: "3600",
    });
    if (error) throw error;
    paths.push(path);
    return bucket.getPublicUrl(path).data.publicUrl;
}

export async function saveCover(source: File | string, paths: string[]) {
    const id = crypto.randomUUID();
    const original = typeof source === "string" ? source :
        await upload(`covers/${id}.${source.name.split(".").pop()?.toLowerCase() || "bin"}`, source, paths);
    if (enhancedCover(original)) return original;
    try {
        let blob: Blob;
        if (typeof source === "string") {
            const url = new URL(source);
            if (url.protocol !== "https:") return original;
            const response = await fetch(url, {
                credentials: "omit", referrerPolicy: "no-referrer", signal: AbortSignal.timeout(20000),
            });
            if (!response.ok) throw new Error("Imagem indisponível.");
            blob = await response.blob();
        } else {
            blob = source;
        }
        const improved = await upscaleCover(blob);
        if (improved) return await upload(`${folder}/${id}.webp`, improved, paths);
    } catch {
        logger.warn("Falha ao ampliar capa. Original mantido.");
    }
    return original;
}
