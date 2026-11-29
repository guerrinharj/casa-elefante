"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";

type HeaderLogoProps = {
    title: string;
    panelClassName: string;
    logo: ReactNode;
    about: ReactNode;
};

export function HeaderLogo({ title, panelClassName, logo, about }: HeaderLogoProps) {
    const [expanded, setExpanded] = useState(false);
    const contentId = useId();
    const buttonRef = useRef<HTMLButtonElement>(null);
    const contentRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        if (!expanded) return;

        function handleEscape(event: KeyboardEvent) {
            if (event.key !== "Escape" || event.defaultPrevented) return;

            if (contentRef.current?.contains(document.activeElement)) {
                buttonRef.current?.focus();
            }

            setExpanded(false);
        }

        document.addEventListener("keydown", handleEscape);
        return () => document.removeEventListener("keydown", handleEscape);
    }, [expanded]);

    return (
        <div className="rounded-xl shadow-[-5px_5px_0_0_#000]">
            <button
                ref={buttonRef}
                type="button"
                aria-label={`Sobre a ${title}`}
                aria-expanded={expanded}
                aria-controls={contentId}
                onClick={() => setExpanded((current) => !current)}
                className={`${panelClassName} block focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 ${expanded ? "rounded-t-xl" : "rounded-xl"}`}
            >
                {logo}
                <span
                    aria-hidden="true"
                    className="absolute bottom-2 right-2 inline-flex h-7 w-7 items-center justify-center rounded-full border border-current bg-[#D2232A] text-lg leading-none text-[#FFFDE9] md:bottom-3 md:right-3"
                >
                    <span
                        className={`transition-transform duration-[650ms] motion-reduce:transition-none ${expanded ? "rotate-45" : ""}`}
                    >
                        +
                    </span>
                </span>
            </button>

            <div
                id={contentId}
                ref={contentRef}
                aria-hidden={!expanded}
                inert={!expanded}
                className={`grid transition-[grid-template-rows] duration-[650ms] ease-in-out motion-reduce:transition-none ${expanded ? "grid-rows-[1fr]" : "grid-rows-[0fr]"}`}
            >
                <div className="min-h-0 overflow-hidden rounded-b-xl">
                    <div className="rounded-b-xl border-x border-b border-black bg-[#D2232A] text-[#FFFDE9]">
                        <div
                            className={`transition-[opacity,transform] duration-[650ms] ease-in-out motion-reduce:transform-none motion-reduce:transition-none ${expanded ? "translate-y-0 opacity-100" : "-translate-y-3 opacity-0"}`}
                        >
                            {about}
                        </div>
                    </div>
                </div>
            </div>
        </div>
    );
}
