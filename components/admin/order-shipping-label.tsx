"use client";

import { useCallback, useEffect, useRef, useState } from "react";

type Label = {
    status: string | null;
    carrierName: string | null;
    serviceName: string | null;
    customerCostCents: number | null;
    quotedCostCents: number | null;
    purchasedCostCents: number | null;
    balanceCents: number | null;
    trackingCode: string | null;
    canPrepare: boolean;
    needsInvoiceKey: boolean;
    canBuy: boolean;
    canResume: boolean;
    canPrint: boolean;
    awaitingPurchase: boolean;
    awaitingGeneration: boolean;
    warning: string | null;
};

const statuses: Record<string, string> = {
    preparing: "Preparação em conferência", pending: "No carrinho",
    released: "Frete pago", generated: "Etiqueta gerada", received: "Recebido pela transportadora",
    posted: "Postado", delivered: "Entregue", canceled: "Cancelado", cancelled: "Cancelado",
    suspended: "Suspenso", undelivered: "Entrega não concluída",
};

const button = "inline-flex items-center rounded-lg border border-black bg-white px-3 py-2 font-medium text-black shadow-[-3px_3px_0_0_#000] disabled:opacity-50";
const currency = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });

function formatMoney(cents: number | null) {
    return cents === null ? "—" : currency.format(cents / 100);
}

export function OrderShippingLabel({ orderId, disabled, canManageInvoice, defaultOpen = false }: {
    orderId: string;
    disabled: boolean;
    canManageInvoice: boolean;
    defaultOpen?: boolean;
}) {
    const [open, setOpen] = useState(defaultOpen);
    const [label, setLabel] = useState<Label | null>(null);
    const [busy, setBusy] = useState(false);
    const [savingInvoice, setSavingInvoice] = useState(false);
    const [invoiceKey, setInvoiceKey] = useState("");
    const [error, setError] = useState<string | null>(null);
    const [message, setMessage] = useState<string | null>(null);
    const [confirmCost, setConfirmCost] = useState<number | null>(null);
    const [preview, setPreview] = useState(false);
    const [pdfReady, setPdfReady] = useState(false);
    const frame = useRef<HTMLIFrameElement>(null);
    const printRequested = useRef(false);
    const endpoint = `/api/admin/orders/${orderId}/label`;

    const refresh = useCallback(async (signal?: AbortSignal) => {
        const response = await fetch(endpoint, { cache: "no-store", signal });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error ?? "Não foi possível consultar a etiqueta.");
        if (!signal?.aborted) setLabel(data);
        return data as Label;
    }, [endpoint]);

    useEffect(() => {
        if (!defaultOpen) return;
        const controller = new AbortController();
        setBusy(true);
        void refresh(controller.signal)
            .catch((err) => { if (!controller.signal.aborted) setError(err.message); })
            .finally(() => { if (!controller.signal.aborted) setBusy(false); });

        return () => controller.abort();
    }, [defaultOpen, refresh]);

    const waiting = Boolean(label && (label.awaitingPurchase || label.awaitingGeneration));
    useEffect(() => {
        if (!open || !waiting) return;
        const controller = new AbortController();
        let timer: ReturnType<typeof setTimeout>;
        let remaining = 8;

        const poll = async () => {
            try {
                const next = await refresh(controller.signal);
                if (!controller.signal.aborted && --remaining > 0 && (next.awaitingPurchase || next.awaitingGeneration)) {
                    timer = setTimeout(poll, 5000);
                }
            } catch {
                if (!controller.signal.aborted) setError("Não foi possível atualizar automaticamente. Use Atualizar status.");
            }
        };

        timer = setTimeout(poll, 5000);
        return () => {
            clearTimeout(timer);
            controller.abort();
        };
    }, [open, refresh, waiting]);

    async function run(intent?: "open" | "prepare" | "buy" | "resume", expectedCents?: number) {
        setBusy(true);
        setError(null);
        setMessage(null);
        let operation = intent === "open" ? undefined : intent;
        try {
            if (intent === "open") {
                const current = await refresh();
                if (disabled || !current.canPrepare) return;
                operation = "prepare";
            }

            if (operation) {
                for (let attempt = 0; attempt < 8; attempt += 1) {
                    const response = await fetch(endpoint, {
                        method: "POST", headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({ intent: operation, expectedCents, consultInvoiceOnly: attempt > 0 }),
                    });
                    const result = await response.json();
                    if (!response.ok) throw new Error(result.error ?? "Não foi possível emitir a etiqueta.");
                    setMessage(result.message);
                    if (operation !== "prepare" || !result.invoicePending) break;
                    if (attempt === 7) {
                        setMessage("A NF-e ainda aguarda autorização. Use Preparar frete para consultar novamente.");
                        break;
                    }
                    await new Promise(resolve => setTimeout(resolve, 5000));
                }
            }
            await refresh();
        } catch (err) {
            setError(err instanceof Error ? err.message : "Falha ao consultar etiqueta.");
            if (operation) await refresh().catch(() => undefined);
        } finally {
            setBusy(false);
            setConfirmCost(null);
        }
    }

    async function saveInvoice() {
        if (busy || savingInvoice || !/^\d{44}$/.test(invoiceKey)) return;

        setSavingInvoice(true);
        setError(null);
        setMessage(null);
        try {
            const response = await fetch(`/api/admin/orders/${orderId}/nfe`, {
                method: "PATCH",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ accessKey: invoiceKey }),
            });
            const result = await response.json();
            if (!response.ok) throw new Error(result.error ?? "Não foi possível salvar a chave da NF-e.");

            setInvoiceKey("");
            await run("prepare");
        } catch (err) {
            setError(err instanceof Error ? err.message : "Não foi possível salvar a chave da NF-e.");
        } finally {
            setSavingInvoice(false);
        }
    }

    function printLabel() {
        const viewer = frame.current?.contentWindow;
        if (!viewer) return;

        try {
            viewer.focus();
            viewer.print();
        } catch {
            setMessage("Use o botão de impressão do visualizador da etiqueta.");
        }
    }

    return (
        <div className="flex w-full flex-col items-start gap-3">
            {!defaultOpen && (
                <button
                    type="button"
                    aria-expanded={open}
                    disabled={busy || savingInvoice}
                    onClick={() => {
                        setOpen(!open);
                        if (!open) void run("open");
                    }}
                    className={button}
                >
                    Etiqueta Melhor Envio
                </button>
            )}
            {open && (
                <section aria-label="Melhor Envio" className="flex w-full flex-col items-start gap-4 rounded-xl border border-black bg-white p-4 text-sm text-black shadow-[-4px_4px_0_0_#000]">
                    <h2 className="font-october text-3xl uppercase leading-none">Melhor Envio</h2>
                    {label && (
                        <dl className="grid w-full grid-cols-2 gap-3 sm:grid-cols-3">
                            {[
                                ["Transportadora", label.carrierName ?? "—"],
                                ["Modalidade", label.serviceName ?? "—"],
                                ["Frete pago pelo cliente", formatMoney(label.customerCostCents)],
                                ["Valor para compra", formatMoney(label.quotedCostCents)],
                                ["Valor efetivo da compra", formatMoney(label.purchasedCostCents)],
                                ["Saldo disponível", formatMoney(label.balanceCents)],
                                ["Status da etiqueta", label.status ? statuses[label.status] ?? label.status : "Não preparada"],
                                ["Código de rastreamento", label.trackingCode ?? "—"],
                            ].map(([key, value]) => (
                                <div key={key} className="min-w-0">
                                    <dt className="font-medium">{key}</dt>
                                    <dd className="break-words">{value}</dd>
                                </div>
                            ))}
                        </dl>
                    )}
                    {busy && <p role="status">Consultando o Melhor Envio…</p>}
                    {message && <p role="status">{message}</p>}
                    {label?.warning && <p role="status">{label.warning}</p>}
                    {label?.awaitingPurchase && <p role="status">Compra em conferência. Atualize o status para continuar.</p>}
                    {label?.awaitingGeneration && <p role="status">Aguardando geração da etiqueta.</p>}
                    {error && <p role="alert" className="text-red-700">{error}</p>}

                    {label?.needsInvoiceKey && canManageInvoice && !disabled && (
                        <form
                            className="grid w-full gap-3 rounded-lg border border-black bg-[#FFFDE9] p-3"
                            onSubmit={(event) => { event.preventDefault(); void saveInvoice(); }}
                        >
                            <label className="grid gap-1 font-medium">
                                Chave da NF-e já emitida
                                <input
                                    className="w-full rounded-lg border border-black bg-white px-3 py-2 font-mono"
                                    inputMode="numeric"
                                    value={invoiceKey}
                                    onChange={(event) => setInvoiceKey(event.target.value.replace(/\D/g, "").slice(0, 44))}
                                    disabled={busy || savingInvoice}
                                    required
                                />
                            </label>
                            <button type="submit" className={`${button} justify-self-start`} disabled={invoiceKey.length !== 44 || busy || savingInvoice}>
                                {savingInvoice ? "Salvando…" : "Salvar chave e preparar frete"}
                            </button>
                        </form>
                    )}
                    {label?.needsInvoiceKey && !canManageInvoice && (
                        <p role="status">O envio aguarda a chave da NF-e. Um administrador pode cadastrá-la.</p>
                    )}

                    <div className="flex flex-wrap gap-3">
                        {label?.canPrepare && <button type="button" className={button} disabled={busy || disabled} onClick={() => void run("prepare")}>{label.status === "preparing" ? "Retomar preparação" : "Preparar frete"}</button>}
                        {label?.canBuy && <button type="button" className={button} disabled={busy || disabled} onClick={() => setConfirmCost(label.quotedCostCents)}>Comprar frete e gerar etiqueta</button>}
                        {label?.canResume && <button type="button" className={button} disabled={busy || disabled} onClick={() => void run("resume")}>Retomar geração</button>}
                        <button type="button" className={button} disabled={busy || savingInvoice} onClick={() => void run()}>Atualizar status</button>
                        {label?.canPrint && (
                            <>
                                <button type="button" className={button} onClick={() => { printRequested.current = false; setPdfReady(false); setPreview(!preview); }}>{preview ? "Ocultar etiqueta" : "Visualizar etiqueta"}</button>
                                <a className={button} href={`${endpoint}/pdf?download`}>Baixar PDF</a>
                                <button type="button" className={button} onClick={() => {
                                    if (preview && pdfReady) {
                                        printLabel();
                                    } else {
                                        printRequested.current = true;
                                        setPreview(true);
                                    }
                                }}>Imprimir etiqueta</button>
                            </>
                        )}
                    </div>

                    {confirmCost !== null && (
                        <div className="w-full rounded-lg border border-black bg-[#FFFDE9] p-3">
                            <p>Confirmar compra de {formatMoney(confirmCost)} com o saldo do Melhor Envio?</p>
                            <div className="mt-3 flex flex-wrap gap-3">
                                <button type="button" className={button} disabled={busy} onClick={() => void run("buy", confirmCost)}>Confirmar compra</button>
                                <button type="button" className={button} disabled={busy} onClick={() => setConfirmCost(null)}>Cancelar</button>
                            </div>
                        </div>
                    )}

                    {preview && label?.canPrint && (
                        <iframe ref={frame} onLoad={() => {
                            setPdfReady(true);
                            if (printRequested.current) {
                                printRequested.current = false;
                                printLabel();
                            }
                        }} src={`${endpoint}/pdf`} title="Etiqueta oficial do Melhor Envio" className="h-[65vh] w-full rounded-lg border border-black" />
                    )}
                </section>
            )}
        </div>
    );
}
