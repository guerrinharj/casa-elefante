import type { AudioTrack } from "@/lib/performances";
import type { createClient } from "@/lib/supabase/client";

export type DraftTrack = AudioTrack & { file?: File };
type Client = ReturnType<typeof createClient>;

export async function uploadTracks(client: Client, drafts: DraftTrack[], uploaded: string[]) {
    const bucket = client.storage.from("musicas");
    const tracks: AudioTrack[] = [];
    for (const draft of drafts) {
        let url = draft.url;
        if (draft.file) {
            const { file } = draft;
            const extension = file.name.match(/\.[a-z0-9]+$/i)?.[0] ?? "";
            const path = `audio/${crypto.randomUUID()}${extension.toLowerCase()}`;
            const { error } = await bucket.upload(path, file, {
                contentType: file.type || (extension.toLowerCase() === ".mp3" ? "audio/mpeg" : "application/octet-stream"),
            });
            if (error) throw new Error(`Falha ao enviar ${file.name}. ${error.message}`);
            uploaded.push(path);
            url = bucket.getPublicUrl(path).data.publicUrl;
        }
        tracks.push({ title: draft.title.trim() || `Faixa ${tracks.length + 1}`, url });
    }
    return tracks;
}
