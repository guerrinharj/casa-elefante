"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { LogOut, ShoppingCart, UserPlus, UserRound } from "lucide-react";

import { useCart } from "@/components/cart/cart-provider";
import { usePageTransition } from "@/components/layout/page-transition-provider";
import { AudioPlayer } from "@/components/toda-terca-tem/audio-player";
import { createClient } from "@/lib/supabase/client";

type NavbarClientProps = {
    name: string | null;
    isLoggedIn: boolean;
    accountHref: string;
};

const sections = [
    { href: "/", label: "CASA ELEFANTE" },
    { href: "/toda-terca-tem", label: "TODA TERÇA TEM" },
] as const;

const focusStyle = "focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--color-red)]";
const interactionStyle = "transition-colors hover:bg-black/5 active:bg-black/10 [&>*]:transition-transform active:[&>*]:translate-x-px active:[&>*]:translate-y-px motion-reduce:[&>*]:transition-none";
const actionStyle = `site-dock__action relative grid place-items-center border-l border-black hover:text-[var(--color-red)] ${interactionStyle} ${focusStyle}`;

export function NavbarClient({ name, isLoggedIn, accountHref }: NavbarClientProps) {
    const pathname = usePathname();
    const router = useRouter();
    const { totalItems } = useCart();
    const { navigate, isTransitioning } = usePageTransition();
    const [keyboardOpen, setKeyboardOpen] = useState(false);
    const [loggingOut, setLoggingOut] = useState(false);

    const tttHref = sections[1].href;
    const isTTT = pathname === tttHref || pathname.startsWith(`${tttHref}/`);
    const activeSection = isTTT ? tttHref : "/";
    const accountLabel = isLoggedIn ? name?.trim() || "Minha conta" : "Entrar";

    useEffect(() => {
        const viewport = window.visualViewport;
        if (!viewport) return;

        let focusFrame = 0;

        function updateKeyboardState() {
            const focused = document.activeElement;
            const editing = focused instanceof HTMLElement && (
                focused.isContentEditable ||
                focused.matches('textarea, input:not([type]), input:is([type="text"], [type="search"], [type="email"], [type="password"], [type="tel"], [type="url"], [type="number"])')
            );

            setKeyboardOpen(Boolean(editing && viewport && viewport.scale === 1 && window.innerHeight - viewport.height > 120));
        }

        function afterFocusChange() {
            cancelAnimationFrame(focusFrame);
            focusFrame = requestAnimationFrame(updateKeyboardState);
        }

        viewport.addEventListener("resize", updateKeyboardState);
        document.addEventListener("focusin", afterFocusChange);
        document.addEventListener("focusout", afterFocusChange);
        updateKeyboardState();

        return () => {
            cancelAnimationFrame(focusFrame);
            viewport.removeEventListener("resize", updateKeyboardState);
            document.removeEventListener("focusin", afterFocusChange);
            document.removeEventListener("focusout", afterFocusChange);
        };
    }, []);

    async function handleLogout() {
        setLoggingOut(true);

        try {
            const supabase = createClient();
            const { error } = await supabase.auth.signOut();

            if (error) {
                throw error;
            }

            router.replace("/");
            router.refresh();
        } catch (error) {
            console.error("Erro ao fazer logout:", error);
            setLoggingOut(false);
        }
    }

    return (
        <header className="site-dock" data-keyboard-open={keyboardOpen}>
            <AudioPlayer />

            <nav aria-label="Navegação principal" className="site-dock__nav flex shrink-0 first:flex-1">
                <div data-page-transition-origin className="grid min-w-0 flex-1 grid-cols-2 md:flex">
                    {sections.map(({ href, label }) => (
                        <Link
                            key={href}
                            href={href}
                            aria-label={label}
                            aria-current={pathname === href ? "page" : activeSection === href ? "true" : undefined}
                            onNavigate={(event) => {
                                event.preventDefault();

                                if (!isTransitioning) {
                                    void navigate(href);
                                }
                            }}
                            className={`site-dock__section flex min-w-0 items-center justify-center whitespace-nowrap text-center leading-none tracking-tight border-l border-black first:border-l-0 ${interactionStyle} ${focusStyle}`}
                        >
                            <span className={activeSection === href ? "underline decoration-[var(--color-red)] decoration-2 underline-offset-4" : undefined}>
                                {label}
                            </span>
                        </Link>
                    ))}
                </div>

                <div className="flex shrink-0">
                    <Link
                        href="/carrinho"
                        aria-label={`Carrinho, ${totalItems} ${totalItems === 1 ? "item" : "itens"}`}
                        title="Carrinho"
                        className={actionStyle}
                    >
                        <ShoppingCart size={20} aria-hidden="true" />
                        <span
                            aria-hidden="true"
                            className="absolute right-0.5 top-0.5 min-w-4 rounded-sm bg-[var(--color-red)] px-0.5 text-center text-[10px] font-bold leading-4 tracking-normal text-white"
                        >
                            {totalItems > 99 ? "99+" : totalItems}
                        </span>
                    </Link>

                    <Link
                        href={isLoggedIn ? accountHref : "/login"}
                        aria-label={accountLabel}
                        title={accountLabel}
                        className={actionStyle}
                    >
                        <UserRound size={20} aria-hidden="true" />
                    </Link>

                    {isLoggedIn ? (
                        <button
                            type="button"
                            onClick={() => void handleLogout()}
                            disabled={loggingOut}
                            aria-label="Sair"
                            title="Sair"
                            className={`${actionStyle} disabled:opacity-50`}
                        >
                            <LogOut size={20} aria-hidden="true" />
                        </button>
                    ) : (
                        <Link href="/cadastro" aria-label="Criar conta" title="Criar conta" className={actionStyle}>
                            <UserPlus size={20} aria-hidden="true" />
                        </Link>
                    )}
                </div>
            </nav>
        </header>
    );
}
