"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";

import styles from "./header-logo.module.css";

type HeaderLogoProps = {
    label: string;
    panelClassName: string;
    aboutClassName: string;
    logo: ReactNode;
    about: ReactNode;
};

export function HeaderLogo({ label, panelClassName, aboutClassName, logo, about }: HeaderLogoProps) {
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
                aria-label={label}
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
                    <span className={styles.indicator} data-expanded={expanded}>
                        +
                    </span>
                </span>
            </button>

            <div
                id={contentId}
                ref={contentRef}
                aria-hidden={!expanded}
                inert={!expanded}
                className={styles.panel}
                data-expanded={expanded}
            >
                <div className="min-h-0 overflow-hidden rounded-b-xl">
                    <div className={`rounded-b-xl border-x border-b border-black ${aboutClassName}`}>
                        <div className={styles.content}>
                            {about}
                        </div>
                    </div>
                </div>
            </div>
        </div>
    );
}
