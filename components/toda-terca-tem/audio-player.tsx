"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Pause, Play, SkipBack, SkipForward, Volume2, VolumeX, X } from "lucide-react";

import { useAudioPlayer, useAudioProgress } from "@/components/toda-terca-tem/audio-player-provider";

function formatTime(seconds: number) {
    const total = Number.isFinite(seconds) ? Math.max(0, Math.floor(seconds)) : 0;
    const minutes = Math.floor(total / 60);

    return `${minutes}:${String(total % 60).padStart(2, "0")}`;
}

export function AudioPlayer() {
    const currentTime = useAudioProgress();
    const {
        currentPerformance, tracks, trackIndex, playPerformance,
        isPlaying,
        duration,
        volume,
        togglePlay,
        seekTo,
        changeVolume,
        toggleMute,
        clearPerformance,
    } = useAudioPlayer();

    const playerRef = useRef<HTMLElement>(null);
    const volumeRef = useRef<HTMLDivElement>(null);
    const volumeTriggerRef = useRef<HTMLButtonElement>(null);
    const volumeId = useId();
    const [volumeOpen, setVolumeOpen] = useState(false);

    const playlist = tracks.length > 1;
    const title = currentPerformance?.name || "APRESENTAÇÃO";
    const elapsed = formatTime(currentTime);
    const total = formatTime(duration);

    useEffect(() => {
        if (!volumeOpen) return;

        function closeVolume(event: PointerEvent) {
            const volumePanel = volumeRef.current;
            if (volumePanel && event.target instanceof Node && !volumePanel.contains(event.target)) {
                setVolumeOpen(false);
            }
        }

        document.addEventListener("pointerdown", closeVolume);
        return () => document.removeEventListener("pointerdown", closeVolume);
    }, [volumeOpen]);

    if (!currentPerformance || !tracks[trackIndex]) return null;

    return (
        <section
            ref={playerRef}
            data-playlist={playlist}
            aria-label="Player do Toda Terça Tem"
            className="site-dock__player flex min-w-0 flex-1 items-center"
        >
            <div className={playlist
                ? "grid min-w-0 flex-1"
                : "grid min-w-0 flex-1 grid-cols-[minmax(0,1.2fr)_minmax(3rem,1fr)] items-center gap-2"}>
                {playlist ? (
                    <select aria-label={`Faixas de ${title}`} value={trackIndex}
                        title={`${title} · ${tracks[trackIndex].title}`}
                        onChange={event => playPerformance(currentPerformance, Number(event.target.value))}
                        className="w-full min-w-0 cursor-pointer truncate bg-transparent text-xs font-semibold md:text-sm">
                        {tracks.map((track, index) => (
                            <option key={index} value={index}>{index + 1}. {track.title}</option>
                        ))}
                    </select>
                ) : (
                    <h2 className="truncate text-center font-gillsans text-sm font-semibold uppercase leading-tight tracking-normal md:text-base" title={title}>
                        {title}
                    </h2>
                )}

                <div className="flex min-w-0 items-center gap-1.5">
                    <input
                        type="range"
                        min={0}
                        max={duration || 1}
                        step={0.1}
                        value={Math.min(currentTime, duration || 1)}
                        onChange={(event) => seekTo(Number(event.target.value))}
                        disabled={duration <= 0}
                        aria-label="Progresso da apresentação"
                        aria-valuetext={`${elapsed} de ${total}`}
                        title={`${elapsed} / ${total}`}
                        className="h-6 min-w-0 flex-1 cursor-pointer accent-black disabled:cursor-default"
                    />
                    <span aria-hidden="true" className="hidden shrink-0 whitespace-nowrap text-[10px] leading-none tracking-normal tabular-nums lg:block">
                        {elapsed} / {total}
                    </span>
                </div>
            </div>

            {playlist && (
                <button type="button" aria-label="Faixa anterior" disabled={trackIndex === 0}
                    onClick={() => playPerformance(currentPerformance, trackIndex - 1)}
                    className="site-dock__control disabled:opacity-30">
                    <SkipBack size={17} fill="currentColor" />
                </button>
            )}

            <button
                type="button"
                onClick={togglePlay}
                aria-label={isPlaying ? "Pausar" : "Reproduzir"}
                className="site-dock__control"
            >
                {isPlaying ? <Pause size={20} fill="currentColor" /> : <Play size={20} fill="currentColor" />}
            </button>

            {playlist && (
                <button type="button" aria-label="Faixa seguinte" disabled={trackIndex === tracks.length - 1}
                    onClick={() => playPerformance(currentPerformance, trackIndex + 1)}
                    className="site-dock__control disabled:opacity-30">
                    <SkipForward size={17} fill="currentColor" />
                </button>
            )}

            <div
                ref={volumeRef}
                className="relative shrink-0"
                onBlur={(event) => {
                    if (!event.currentTarget.contains(event.relatedTarget)) {
                        setVolumeOpen(false);
                    }
                }}
                onKeyDown={(event) => {
                    if (event.key === "Escape" && volumeOpen) {
                        event.stopPropagation();
                        setVolumeOpen(false);
                        volumeTriggerRef.current?.focus();
                    }
                }}
            >
                <button
                    ref={volumeTriggerRef}
                    type="button"
                    aria-expanded={volumeOpen}
                    aria-controls={volumeOpen ? volumeId : undefined}
                    onClick={() => setVolumeOpen((open) => !open)}
                    aria-label="Ajustar volume"
                    className="site-dock__control"
                >
                    {volume === 0 ? <VolumeX size={19} /> : <Volume2 size={19} />}
                </button>

                {volumeOpen && (
                    <div id={volumeId} className="site-dock__volume flex items-center gap-2 px-2">
                        <button
                            type="button"
                            onClick={toggleMute}
                            aria-label={volume === 0 ? "Ativar som" : "Silenciar"}
                            className="site-dock__control"
                        >
                            {volume === 0 ? <VolumeX size={18} /> : <Volume2 size={18} />}
                        </button>
                        <input
                            type="range"
                            min={0}
                            max={1}
                            step={0.01}
                            value={volume}
                            onChange={(event) => changeVolume(Number(event.target.value))}
                            aria-label="Volume"
                            aria-valuetext={`${Math.round(volume * 100)}%`}
                            className="h-10 min-w-0 flex-1 cursor-pointer accent-black"
                        />
                    </div>
                )}
            </div>

            <button
                type="button"
                onClick={() => {
                    setVolumeOpen(false);
                    clearPerformance();
                    playerRef.current?.parentElement?.querySelector<HTMLAnchorElement>(".site-dock__nav a")?.focus();
                }}
                aria-label="Fechar player"
                className="site-dock__control"
            >
                <X size={18} />
            </button>
        </section>
    );
}
