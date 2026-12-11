import "server-only";

const FOCUS_NFE_URLS = {
    homologacao: "https://homologacao.focusnfe.com.br",
    producao: "https://api.focusnfe.com.br",
} as const;

export type FocusEnvironment = keyof typeof FOCUS_NFE_URLS;

export class FocusNfeError extends Error {
    constructor(readonly status: number) {
        super(`Erro na Focus NFe: ${status}`);
    }
}

export function getFocusNfeEnvironment(): FocusEnvironment {
    const environment = process.env.FOCUS_NFE_ENV?.trim() || "homologacao";
    if (environment !== "homologacao" && environment !== "producao") {
        throw new Error("Ambiente Focus NFe inválido.");
    }
    return environment;
}

export function focusNfeUrl(path: string) {
    return new URL(path, FOCUS_NFE_URLS[getFocusNfeEnvironment()]);
}

export async function focusNfeRequest<T>(
    path: string,
    options: RequestInit = {},
): Promise<T> {
    const token = process.env.FOCUS_NFE_TOKEN;

    if (!token?.trim()) throw new Error("FOCUS_NFE_TOKEN não configurado.");
    const url = focusNfeUrl(path);

    const authorization = Buffer.from(
        `${token.trim()}:`,
    ).toString("base64");

    const response = await fetch(
        url,
        {
            ...options,
            headers: {
                Accept: "application/json",
                "Content-Type": "application/json",
                Authorization: `Basic ${authorization}`,
                ...options.headers,
            },
            cache: "no-store",
            redirect: "error",
            signal: AbortSignal.timeout(8000),
        },
    );

    if (!response.ok) throw new FocusNfeError(response.status);
    return await response.json() as T;
}
