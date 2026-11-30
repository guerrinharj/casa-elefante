"use client";

import { useState, type FormEvent } from "react";

export function OrderShippingLabel({
    orderId,
    disabled,
}: {
    orderId: string;
    disabled: boolean;
}) {
    const [open, setOpen] = useState(false);
    const [shipmentId, setShipmentId] = useState("");
    const [linked, setLinked] = useState(false);
    const [automatic, setAutomatic] = useState(false);
    const [loading, setLoading] = useState(false);
    const [result, setResult] = useState<{ message?: string; error?: string; url?: string } | null>(null);

    async function toggleLabel() {
        setOpen(!open);
        if (open || linked) return;

        setLoading(true);
        setResult(null);
        try {
            const response = await fetch(`/api/admin/orders/${orderId}/label`);
            const data = await response.json();
            if (!response.ok) throw new Error(data.error);
            setAutomatic(data.automatic === true);
            if (data.shipmentId) {
                setShipmentId(data.shipmentId);
                setLinked(true);
            }
        } catch (error) {
            setResult({ error: error instanceof Error ? error.message : "Não foi possível consultar a etiqueta." });
        } finally {
            setLoading(false);
        }
    }

    async function requestLabel(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        if (loading || disabled) return;

        setLoading(true);
        setResult(null);
        try {
            const response = await fetch(`/api/admin/orders/${orderId}/label`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ shipmentId: linked || automatic ? undefined : shipmentId }),
            });
            const data = await response.json();
            if (data.shipmentId) {
                setShipmentId(data.shipmentId);
                setLinked(true);
            }
            setResult(response.ok ? data : { error: data.error ?? "Não foi possível obter a etiqueta." });
        } catch {
            setResult({ error: "Não foi possível obter a etiqueta. Tente novamente." });
        } finally {
            setLoading(false);
        }
    }

    return (
        <div className="flex w-full flex-col items-start gap-3">
            <button
                type="button"
                disabled={disabled || loading}
                aria-expanded={open}
                onClick={toggleLabel}
                className="rounded-xl border border-black bg-white px-4 py-3 text-xl leading-none text-black shadow-[-4px_4px_0_0_#000] disabled:cursor-not-allowed disabled:opacity-40"
            >
                Etiqueta Melhor Envio
            </button>
            {open && !disabled && (
                <form onSubmit={requestLabel} className="flex w-full max-w-lg flex-col items-start gap-3 rounded-xl border border-black bg-white p-4 text-sm text-black">
                    {linked ? (
                        <p className="break-all">Envio vinculado {shipmentId}</p>
                    ) : automatic ? (
                        <p>O ID do envio será vinculado automaticamente ao pedido.</p>
                    ) : (
                        <label className="flex w-full flex-col gap-2">
                            <span>ID do envio no Melhor Envio</span>
                            <input
                                value={shipmentId}
                                onChange={(event) => setShipmentId(event.currentTarget.value)}
                                required
                                maxLength={36}
                                disabled={loading}
                                className="rounded-lg border border-black bg-white px-3 py-2"
                            />
                            <span>Use o ID de um envio já comprado para este destinatário.</span>
                        </label>
                    )}
                    <button
                        type="submit"
                        disabled={loading}
                        className="rounded-lg border border-black bg-white px-3 py-2 font-medium shadow-[-3px_3px_0_0_#000] disabled:opacity-50"
                    >
                        {loading ? "Consultando..." : automatic && !linked ? "Preparar envio" : "Gerar etiqueta"}
                    </button>
                    {result?.message && <p role="status">{result.message}</p>}
                    {result?.error && <p role="alert" className="text-red-700">{result.error}</p>}
                    {result?.url && (
                        <a href={result.url} target="_blank" rel="noopener noreferrer" className="font-medium underline">
                            Abrir impressão no Melhor Envio
                        </a>
                    )}
                </form>
            )}
        </div>
    );
}
