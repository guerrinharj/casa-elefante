"use client";
import { logger } from "@/lib/logger";

import { invalidateStore } from "@/app/admin/cache-actions";

import {
    useState,
} from "react";

import {
    useRouter,
} from "next/navigation";

import {
    createClient,
} from "@/lib/supabase/client";

type DeletePerformanceButtonProps = {
    id: string;
    name: string;
    audioUrls: string[];
};

function getStoragePathFromUrl(
    url: string | null,
) {
    if (!url) {
        return null;
    }

    const marker =
        "/storage/v1/object/public/musicas/";

    const index =
        url.indexOf(
            marker,
        );

    if (index === -1) {
        return null;
    }

    return decodeURIComponent(
        url.slice(
            index +
                marker.length,
        ),
    );
}

export function DeletePerformanceButton({
    id,
    name,
    audioUrls,
}: DeletePerformanceButtonProps) {
    const router =
        useRouter();

    const supabase =
        createClient();

    const [
        deleting,
        setDeleting,
    ] = useState(false);

    async function handleDelete() {
        const confirmed =
            window.confirm(
                `Tem certeza que deseja excluir "${name}"?`,
            );

        if (!confirmed) {
            return;
        }

        setDeleting(true);

        try {
            const {
                error:
                    deleteError,
            } =
                await supabase
                    .from(
                        "performances",
                    )
                    .delete()
                    .eq(
                        "id",
                        id,
                    );

            if (deleteError) {
                throw deleteError;
            }

            const paths = audioUrls.map(getStoragePathFromUrl).filter((path): path is string => !!path);
            if (paths.length) {
                const {
                    error:
                        storageError,
                } =
                    await supabase.storage
                        .from(
                            "musicas",
                        )
                        .remove(paths);

                if (
                    storageError
                ) {
                    logger.error(
                        "Delete audio error:",
                        storageError,
                    );
                }
            }

            await invalidateStore("performances").catch(() => logger.warn("Falha ao invalidar cache."));
            router.refresh();
        } catch (
            error
        ) {
            logger.error(
                "Delete performance error:",
                error,
            );

            window.alert(
                error instanceof Error
                    ? error.message
                    : "Não foi possível excluir a apresentação.",
            );
        } finally {
            setDeleting(
                false,
            );
        }
    }

    return (
        <button
            type="button"
            onClick={
                handleDelete
            }
            disabled={
                deleting
            }
            className="rounded-md border border-black bg-white px-4 py-2 text-sm text-black shadow-[-3px_3px_0_#000000] transition-transform hover:-translate-x-0.5 hover:-translate-y-0.5 disabled:cursor-not-allowed disabled:opacity-50"
        >
            {deleting
                ? "Excluindo..."
                : "Excluir"}
        </button>
    );
}