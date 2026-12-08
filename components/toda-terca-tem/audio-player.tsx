"use client";

import Image from "next/image";
import { useEffect, useId, useRef, useState } from "react";
import { Pause, Play, Volume2, VolumeX, X } from "lucide-react";

import tttPlaceholder from "@/app/images/ttt-2.png";
import { useAudioPlayer } from "@/components/toda-terca-tem/audio-player-provider";

function formatTime(seconds: number) {
    const total = Number.isFinite(seconds) ? Math.max(0, Math.floor(seconds)) : 0;
    const minutes = Math.floor(total / 60);

    return `${minutes}:${String(total % 60).padStart(2, "0")}`;
}

export function AudioPlayer() {
    const {
        currentPerformance,
        isPlaying,
        currentTime,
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
    const [failedImage, setFailedImage] = useState<string | null>(null);

    const hasTrack = Boolean(currentPerformance?.audio_url);
    const cover = currentPerformance?.cover_image;
    const imageSrc = cover && cover !== failedImage ? cover : tttPlaceholder;
    const title = currentPerformance?.name || "APRESENTAÇÃO";
    const date = currentPerformance?.performance_date;
    const dateLabel = date && Number.isFinite(Date.parse(date))
        ? new Date(date).toLocaleDateString("pt-BR", { timeZone: "UTC" })
        : null;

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

    if (!hasTrack) return null;

    return (
        <section
            ref={playerRef}
            aria-label="Player do Toda Terça Tem"
            className="site-dock__player flex min-w-0 flex-1 items-center"
        >
            <div className="relative grid size-[34px] shrink-0 place-items-center overflow-hidden rounded border border-black md:size-11">
                <Image
                    src={imageSrc}
                    alt=""
                    fill
                    sizes="(min-width: 768px) 44px, 34px"
                    className="object-cover"
                    unoptimized={typeof imageSrc === "string"}
                    onError={() => setFailedImage(cover ?? null)}
                />
            </div>

            <div className="grid min-w-0 flex-1 gap-x-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:items-center">
                <div className="min-w-0">
                    <h2 className="truncate font-anton text-sm uppercase leading-tight md:text-base" title={title}>
                        {title}
                    </h2>
                    {dateLabel && <p className="hidden text-xs leading-tight lg:block">{dateLabel}</p>}
                </div>

                <div className="flex min-w-0 items-center gap-1.5 lg:flex-col lg:items-stretch lg:gap-0">
                    <input
                        type="range"
                        min={0}
                        max={duration || 1}
                        step={0.1}
                        value={Math.min(currentTime, duration || 1)}
                        onChange={(event) => seekTo(Number(event.target.value))}
                        disabled={duration <= 0}
                        aria-label="Progresso da apresentação"
                        aria-valuetext={`${formatTime(currentTime)} de ${formatTime(duration)}`}
                        className="h-6 min-w-0 flex-1 cursor-pointer accent-black disabled:cursor-default"
                    />
                    <span aria-hidden="true" className="hidden shrink-0 whitespace-nowrap text-[10px] leading-none tracking-normal tabular-nums min-[375px]:block">
                        {formatTime(currentTime)} / {formatTime(duration)}
                    </span>
                </div>
            </div>

            <button
                type="button"
                onClick={togglePlay}
                aria-label={isPlaying ? "Pausar" : "Reproduzir"}
                className="site-dock__control"
            >
                {isPlaying ? <Pause size={20} fill="currentColor" /> : <Play size={20} fill="currentColor" />}
            </button>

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
