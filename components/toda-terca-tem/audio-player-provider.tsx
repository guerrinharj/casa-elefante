
"use client";

import {
    createContext,
    useContext,
    useEffect,
    useRef,
    useMemo,
    useState,
} from "react";

import type {
    ReactNode,
} from "react";

import {
    getTracks, type AudioTrack, type Performance,
} from "@/lib/performances";

type AudioPlayerContextType = {
    currentPerformance: Performance | null;
    isPlaying: boolean;

    duration: number;
    volume: number;
    tracks: AudioTrack[];
    trackIndex: number;
    playPerformance: (performance: Performance, index?: number) => void;
    clearPerformance: () => void;
    togglePlay: () => void;
    seekTo: (seconds: number) => void;
    changeVolume: (value: number) => void;
    toggleMute: () => void;
};

const ProgressContext = createContext(0);

export function useAudioProgress() {
    return useContext(ProgressContext);
}

const AudioPlayerContext =
    createContext<AudioPlayerContextType | undefined>(
        undefined,
    );

export function AudioPlayerProvider({
    children,
}: {
    children: ReactNode;
}) {
    const audioRef = useRef<HTMLAudioElement>(null);

    const [
        currentPerformance,
        setCurrentPerformance,
    ] = useState<Performance | null>(null);

    const [trackIndex, setTrackIndex] = useState(0);
    const tracks = useMemo(() => currentPerformance ? getTracks(currentPerformance) : [], [currentPerformance]);
    const [isPlaying, setIsPlaying] = useState(false);
    const [currentTime, setCurrentTime] = useState(0);
    const [duration, setDuration] = useState(0);
    const [volume, setVolume] = useState(1);

    const previousVolume = useRef(1);

    useEffect(() => {
        const audio = audioRef.current;

        if (!audio) {
            return;
        }

        const onTime = () => {
            setCurrentTime(audio.currentTime);
        };

        const onMetadata = () => {
            setDuration(
                Number.isFinite(audio.duration)
                    ? audio.duration
                    : 0,
            );
        };

        const onPlay = () => {
            setIsPlaying(true);
        };

        const onPause = () => {
            setIsPlaying(false);
        };

        audio.addEventListener("timeupdate", onTime);
        audio.addEventListener("loadedmetadata", onMetadata);
        audio.addEventListener("durationchange", onMetadata);
        audio.addEventListener("play", onPlay);
        audio.addEventListener("pause", onPause);

        return () => {
            audio.removeEventListener("timeupdate", onTime);
            audio.removeEventListener(
                "loadedmetadata",
                onMetadata,
            );
            audio.removeEventListener(
                "durationchange",
                onMetadata,
            );
            audio.removeEventListener("play", onPlay);
            audio.removeEventListener("pause", onPause);
        };
    }, []);

    useEffect(() => {
        const audio = audioRef.current;

        if (!audio) {
            return;
        }

        audio.pause();

        setCurrentTime(0);
        setDuration(0);

        if (!tracks[trackIndex]) {
            audio.removeAttribute("src");
            audio.load();
            return;
        }

        audio.src = tracks[trackIndex].url;
        audio.load();

        void audio.play().catch(() => {
            setIsPlaying(false);
        });
    }, [tracks, trackIndex]);

    const controls = useMemo(() => {
        function playPerformance(performance: Performance, index?: number) {
            const same = currentPerformance?.id === performance.id;
            const next = index ?? (same ? trackIndex : 0);
            if (!getTracks(performance)[next]) {
                return;
            }

            if (same && next === trackIndex) {
                const audio = audioRef.current;

                if (audio?.paused) {
                    void audio.play().catch(() => {
                        setIsPlaying(false);
                    });
                }

                return;
            }

            setTrackIndex(next);
            setCurrentPerformance(performance);
        }

        function clearPerformance() {
            audioRef.current?.pause();
            setIsPlaying(false);
            setTrackIndex(0);
            setCurrentPerformance(null);
        }

        function togglePlay() {
            const audio = audioRef.current;

            if (!audio || !tracks[trackIndex]) {
                return;
            }

            if (audio.paused) {
                void audio.play().catch(() => {
                    setIsPlaying(false);
                });
            } else {
                audio.pause();
            }
        }

        function seekTo(seconds: number) {
            const audio = audioRef.current;

            if (!audio || !Number.isFinite(audio.duration)) {
                return;
            }

            const next = Math.max(
                0,
                Math.min(seconds, audio.duration),
            );

            audio.currentTime = next;
            setCurrentTime(next);
        }

        function changeVolume(value: number) {
            const next = Math.max(
                0,
                Math.min(1, value),
            );

            if (next > 0) {
                previousVolume.current = next;
            }

            if (audioRef.current) {
                audioRef.current.volume = next;
            }

            setVolume(next);
        }

        function toggleMute() {
            changeVolume(
                volume === 0
                    ? previousVolume.current || 1
                    : 0,
            );
        }

        return {
            currentPerformance, tracks, trackIndex, isPlaying, duration, volume, playPerformance,
            clearPerformance, togglePlay, seekTo, changeVolume, toggleMute,
        };
    }, [currentPerformance, tracks, trackIndex, isPlaying, duration, volume]);

    return (
        <AudioPlayerContext.Provider value={controls}>
            <ProgressContext.Provider value={currentTime}>
                {children}
            </ProgressContext.Provider>

            <audio
                ref={audioRef}
                onEnded={() => {
                    if (trackIndex + 1 < tracks.length) setTrackIndex(trackIndex + 1);
                    else setIsPlaying(false);
                }}
                preload="metadata"
                className="hidden"
            />
        </AudioPlayerContext.Provider>
    );
}

export function useAudioPlayer() {
    const context = useContext(AudioPlayerContext);

    if (!context) {
        throw new Error(
            "useAudioPlayer deve ser usado dentro de AudioPlayerProvider",
        );
    }

    return context;
}
