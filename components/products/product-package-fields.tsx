"use client";

import { useState } from "react";
import { ChevronDown } from "lucide-react";

import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

const presets = [
    { label: "LP 150g", width: 33, height: 1, length: 33, weight: 450 },
    { label: "LP 180g", width: 33, height: 1, length: 33, weight: 480 },
    { label: "2x LP", width: 33, height: 2, length: 33, weight: 650 },
    { label: "Compacto 7''", width: 20, height: 1, length: 20, weight: 150 },
    { label: "CD", width: 15, height: 2, length: 15, weight: 120 },
    { label: "2x CD", width: 15, height: 4, length: 15, weight: 240 },
    { label: "Cassette", width: 12, height: 3, length: 8, weight: 100 },
    { label: "Livro", width: 17, height: 3, length: 24, weight: 500 },
];

const fields = [
    { name: "width", label: "Largura (cm)", step: "0.1" },
    { name: "height", label: "Altura (cm)", step: "0.1" },
    { name: "length", label: "Comprimento (cm)", step: "0.1" },
    { name: "weight", label: "Peso (g)", step: "1" },
] as const;

type Measurements = Record<(typeof fields)[number]["name"], number | null>;

export function ProductPackageFields({ initialValues }: { initialValues?: Measurements }) {
    const [values, setValues] = useState(() => ({
        width: String(initialValues?.width ?? ""),
        height: String(initialValues?.height ?? ""),
        length: String(initialValues?.length ?? ""),
        weight: String(initialValues?.weight ?? ""),
    }));

    return (
        <>
            <DropdownMenu>
                <DropdownMenuTrigger asChild>
                    <button
                        type="button"
                        className="flex w-full max-w-xs items-center justify-between gap-3 rounded-xl border border-black bg-white px-4 py-3 text-left text-sm font-semibold text-black shadow-[-3px_3px_0_0_#000] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4"
                    >
                        Aplicar modelo de embalagem
                        <ChevronDown aria-hidden="true" size={18} />
                    </button>
                </DropdownMenuTrigger>

                <DropdownMenuContent
                    align="start"
                    sideOffset={8}
                    className="w-[var(--radix-dropdown-menu-trigger-width)] rounded-xl border-black bg-white text-black shadow-[-3px_3px_0_0_#000]"
                >
                    {presets.map(({ label, width, height, length, weight }) => (
                        <DropdownMenuItem
                            key={label}
                            className="cursor-pointer rounded-lg px-3 py-2 focus:bg-black/10 focus:text-black"
                            onSelect={() => setValues({
                                width: String(width),
                                height: String(height),
                                length: String(length),
                                weight: String(weight),
                            })}
                        >
                            {label}
                        </DropdownMenuItem>
                    ))}
                </DropdownMenuContent>
            </DropdownMenu>

            <div className="grid gap-6 md:grid-cols-4">
                {fields.map(({ name, label, step }) => (
                    <label key={name} className="flex flex-col gap-2">
                        <span className="text-sm">{label}</span>
                        <input
                            name={name}
                            type="number"
                            min="0"
                            step={step}
                            value={values[name]}
                            onChange={(event) => {
                                const value = event.currentTarget.value;
                                setValues((current) => ({ ...current, [name]: value }));
                            }}
                            className="w-full rounded-xl border border-black bg-white px-3 py-2 text-black outline-none focus:ring-2 focus:ring-black/15"
                        />
                    </label>
                ))}
            </div>
        </>
    );
}
