"use client";

import { ArrowDown, ArrowUp, Trash2 } from "lucide-react";
import type { Dispatch, SetStateAction } from "react";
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
            const { error } = await bucket.upload(path, file, { contentType: file.type });
            if (error) throw new Error(`Falha ao enviar ${file.name}. ${error.message}`);
            uploaded.push(path);
            url = bucket.getPublicUrl(path).data.publicUrl;
        }
        tracks.push({ title: draft.title.trim() || `Faixa ${tracks.length + 1}`, url });
    }
    return tracks;
}

export function AudioTracks({ tracks, setTracks, disabled, inputClassName }: {
    tracks: DraftTrack[];
    setTracks: Dispatch<SetStateAction<DraftTrack[]>>;
    disabled: boolean;
    inputClassName: string;
}) {
    function move(index: number, target: number) {
        const next = [...tracks];
        next.splice(target, 0, ...next.splice(index, 1));
        setTracks(next);
    }

    return (
        <fieldset disabled={disabled} className="min-w-0 space-y-3">
            <legend className="font-october text-xl uppercase">Faixas de áudio</legend>
            <label htmlFor="audio" className="block text-sm">
                Opcional. Selecione um ou mais arquivos na ordem de reprodução.
            </label>
            <input id="audio" type="file" accept="audio/*" multiple className={inputClassName}
                onChange={event => {
                    const additions = Array.from(event.target.files ?? [], file => ({
                        title: file.name.replace(/\.[^.]+$/, ""), url: "", file,
                    }));
                    setTracks(previous => [...previous, ...additions]);
                    event.target.value = "";
                }}
            />
            <ol className="space-y-3">
                {tracks.map(({ title, url, file }, index) => (
                    <li key={url || index} className="rounded-xl border border-black bg-[#FFFDE9] p-3 text-black">
                        <div className="flex items-center gap-2">
                            <span>{index + 1}.</span>
                            <input aria-label={`Título da faixa ${index + 1}`} value={title}
                                className="min-w-0 flex-1 rounded border border-black bg-white p-2"
                                onChange={event => setTracks(tracks.map((track, i) =>
                                    i === index ? { ...track, title: event.target.value } : track))}
                            />
                            <button type="button" className="p-1 disabled:opacity-30" disabled={!index}
                                aria-label={`Subir faixa ${index + 1}`} onClick={() => move(index, index - 1)}>
                                <ArrowUp size={18} />
                            </button>
                            <button type="button" className="p-1 disabled:opacity-30" disabled={index === tracks.length - 1}
                                aria-label={`Descer faixa ${index + 1}`} onClick={() => move(index, index + 1)}>
                                <ArrowDown size={18} />
                            </button>
                            <button type="button" className="p-1" aria-label={`Remover faixa ${index + 1}`}
                                onClick={() => setTracks(tracks.filter((_, i) => i !== index))}>
                                <Trash2 size={18} />
                            </button>
                        </div>
                        {file ? <p className="mt-2 break-all text-xs">{file.name} · {(file.size / 1048576).toFixed(1)} MB</p>
                            : <audio controls preload="none" src={url} className="mt-2 w-full" />}
                    </li>
                ))}
            </ol>
        </fieldset>
    );
}
