export type AudioTrack = { title: string; url: string };

export type PerformanceAudio = {
    audio_url: string | null;
    audio_tracks?: AudioTrack[] | null;
};

export function getTracks(performance: PerformanceAudio & { name: string }): AudioTrack[] {
    if (performance.audio_tracks?.length) return performance.audio_tracks;
    return performance.audio_url ? [{ title: performance.name, url: performance.audio_url }] : [];
}

export type Performance = PerformanceAudio & {
    id: string;
    name: string;
    slug: string;
    location: string | null;
    description: string | null;
    performance_date: string | null;
    video_url: string | null;
    cover_image: string | null;
};
