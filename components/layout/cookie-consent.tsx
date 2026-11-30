"use client";

import {
    createContext,
    useContext,
    useEffect,
    useState,
    type ReactNode,
} from "react";

const storageKey = "casa-elefante-cookie-consent";
type Choice = "accepted" | "rejected";

const CookieConsentContext = createContext<{
    accepted: boolean;
    askAgain: () => void;
} | null>(null);

export function useCookieConsent() {
    const consent = useContext(CookieConsentContext);

    if (!consent) {
        throw new Error("CookieConsentProvider ausente.");
    }

    return consent;
}

const buttonClass = "rounded-lg border border-black bg-white px-3 py-1.5 text-sm font-semibold text-black shadow-[-3px_3px_0_0_#000] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4";
const fixedPosition = "fixed bottom-[max(1.25rem,env(safe-area-inset-bottom))] left-5 z-[90]";

export function CookieConsentProvider({ children }: { children: ReactNode }) {
    const [choice, setChoice] = useState<Choice | null>(null);
    const [ready, setReady] = useState(false);
    const [reviewing, setReviewing] = useState(false);

    useEffect(() => {
        try {
            const saved = window.localStorage.getItem(storageKey);
            if (saved === "accepted" || saved === "rejected") {
                setChoice(saved);
            }
        } catch {
            // A escolha continua disponível nesta visita se o armazenamento estiver bloqueado.
        }
        setReady(true);
    }, []);

    function choose(nextChoice: Choice) {
        setChoice(nextChoice);
        setReviewing(false);

        try {
            window.localStorage.setItem(storageKey, nextChoice);
        } catch {
            // A escolha já foi aplicada ao estado desta página.
        }
    }

    return (
        <CookieConsentContext.Provider
            value={{ accepted: choice === "accepted", askAgain: () => setReviewing(true) }}
        >
            {children}
            {ready && choice !== null && !reviewing && (
                <button
                    type="button"
                    className={`${fixedPosition} ${buttonClass} hidden md:block`}
                    onClick={() => setReviewing(true)}
                >
                    Preferências de cookies
                </button>
            )}
            {ready && (choice === null || reviewing) && (
                <section
                    aria-labelledby="cookie-consent-title"
                    className={`${fixedPosition} right-5 max-w-[22rem] rounded-xl border border-black bg-white p-4 text-black shadow-[-5px_5px_0_0_#000] sm:right-auto sm:w-[22rem] ${reviewing ? "" : "hidden md:block"}`}
                >
                    <h2 id="cookie-consent-title" className="font-october text-2xl font-bold">
                        Cookies
                    </h2>
                    <p className="mt-2 text-sm leading-relaxed">
                        Usamos cookies essenciais para manter sua sessão. Você pode
                        aceitar ou rejeitar os cookies opcionais de vídeos externos.
                    </p>
                    <div className="mt-3 flex flex-wrap gap-2.5">
                        <button
                            type="button"
                            className={buttonClass}
                            onClick={() => choose("accepted")}
                        >
                            Aceitar opcionais
                        </button>
                        <button
                            type="button"
                            className={buttonClass}
                            onClick={() => choose("rejected")}
                        >
                            Rejeitar opcionais
                        </button>
                    </div>
                </section>
            )}
        </CookieConsentContext.Provider>
    );
}
