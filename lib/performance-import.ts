import type { DraftTrack } from "@/lib/performance-audio";

export function normalizeFileName(value: string) {
    return value.trim().normalize("NFC").toLowerCase();
}

export function indexAudioFiles(files: File[]) {
    const index = new Map<string, File | null>();
    for (const file of files) {
        const key = normalizeFileName(file.name);
        index.set(key, index.has(key) ? null : file);
    }
    return index;
}

export function isValidUrl(value: string) {
    if (!value) return true;
    try {
        return ["http:", "https:"].includes(new URL(value).protocol);
    } catch {
        return false;
    }
}

function splitTracks(value: string) {
    return value ? value.split("|").map(part => part.trim()) : [];
}

export function prepareTracks(
    row: { audio_file: string; audio_url: string; audio_title: string },
    files: ReadonlyMap<string, File | null>,
) {
    const names = splitTracks(row.audio_file);
    const urls = splitTracks(row.audio_url);
    const titles = splitTracks(row.audio_title);
    const count = Math.max(names.length, urls.length);
    const tracks: DraftTrack[] = [];
    const errors: string[] = [];

    if (titles.length && titles.length !== count) {
        errors.push(`Quantidade de títulos (${titles.length}) diferente da quantidade de faixas (${count}).`);
    }

    for (let i = 0; i < count; i++) {
        const name = names[i];
        const url = urls[i] || "";
        const file = name ? files.get(normalizeFileName(name)) : undefined;
        const label = `Faixa ${i + 1}`;
        if (file === null) {
            errors.push(`${label} — mais de um MP3 selecionado com o nome ${name}.`);
        } else if (!isValidUrl(url)) {
            errors.push(`${label} — URL inválida.`);
        } else if (!file && !url) {
            errors.push(name ? `${label} — MP3 não encontrado: ${name}` : `${label} — informe um arquivo ou URL.`);
        }
        tracks.push({
            title: titles[i] || file?.name.replace(/\.mp3$/i, "") || label,
            file: file ?? undefined,
            url,
        });
    }
    return { tracks, errors };
}
