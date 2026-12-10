import "server-only";

type Environment = "sandbox" | "production";

export const shipmentUuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
export const printableStatuses = new Set(["generated", "received", "posted", "delivered"]);

export function getShipmentEnvironment(): Environment {
    const environment = process.env.MELHOR_ENVIO_ENV?.trim().toLowerCase() || "sandbox";
    if (environment !== "production" && environment !== "sandbox") {
        throw new Error("Ambiente do Melhor Envio inválido.");
    }
    return environment;
}

export function getMelhorEnvioApi(expectedEnvironment?: string) {
    const environment = getShipmentEnvironment();
    if (process.env.VERCEL_ENV === "production" && environment !== "production") {
        throw new Error("Configure MELHOR_ENVIO_ENV=production para operar etiquetas na loja publicada.");
    }
    const token = process.env.MELHOR_ENVIO_ACCESS_TOKEN?.trim();
    if (!token) throw new Error("Token do Melhor Envio indisponível.");
    if (expectedEnvironment && expectedEnvironment !== environment) {
        throw new Error("O envio está vinculado a outro ambiente do Melhor Envio.");
    }
    const origin = environment === "production" ? "https://melhorenvio.com.br" : "https://sandbox.melhorenvio.com.br";

    function request(path: string, payload?: object, accept = "application/json") {
        return fetch(`${origin}/api/v2/me/${path}`, {
            method: payload ? "POST" : "GET",
            headers: {
                Accept: accept,
                "Content-Type": "application/json",
                Authorization: `Bearer ${token}`,
                "User-Agent": "Casa Elefante (contato@casaelefante.com.br)",
            },
            body: payload ? JSON.stringify(payload) : undefined,
            cache: "no-store",
            redirect: "manual",
            signal: AbortSignal.timeout(8000),
        });
    }

    return { environment, origin, request };
}

export type MelhorEnvioOrder = {
    id: string;
    status: string;
    price?: number | string | null;
    discount?: number | string | null;
    tracking?: string | null;
    paid_at?: string | null;
    generated_at?: string | null;
    service?: { name?: string; company?: { name?: string } };
    company?: { name?: string };
};

export function moneyInCents(value: unknown) {
    if (typeof value !== "number" && (typeof value !== "string" || !/^\d+(\.\d+)?$/.test(value.trim()))) return null;
    const cents = Math.round(Number(value) * 100);
    return Number.isSafeInteger(cents) && cents >= 0 ? cents : null;
}
