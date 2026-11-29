import type { ReactNode } from "react";

import { HeaderLogo } from "@/components/layout/header-logo";

type PageHeaderProps = {
    title: string;
    variant?: "default" | "ttt";
    className?: string;
    about?: ReactNode;
};

const ROW_COUNT = 12;
const REPEAT_COUNT = 6;

export function PageHeader({
    title,
    variant = "default",
    className = "",
    about,
}: PageHeaderProps) {
    const isTTT = variant === "ttt";

    const textColor = isTTT
        ? "text-[#D2232A]"
        : "text-[#FFFDE9]";

    const panelClassName = isTTT
        ? "bg-[#FFFDE9]"
        : "bg-[#D2232A]";

    const panelStyle = `
        relative isolate h-[160px] w-full overflow-hidden border border-black
        md:h-[220px] lg:h-[260px] ${panelClassName}
    `;

    const logo = (
        <span
            aria-hidden="true"
            className="
                pointer-events-none
                absolute
                left-1/2
                top-1/2
                flex
                w-[200%]
                -translate-x-1/2
                -translate-y-1/2
                -rotate-[17deg]
                flex-col
                items-start
                justify-center
            "
        >
            {Array.from(
                { length: ROW_COUNT },
                (_, rowIndex) => {
                    const isReverse =
                        rowIndex % 2 !== 0;

                    return (
                        <span
                            key={rowIndex}
                            className="
                                page-header-marquee
                                flex
                                w-max
                                shrink-0
                                items-center
                                whitespace-nowrap
                                motion-reduce:animate-none
                            "
                            style={{
                                animationDirection:
                                    isReverse
                                        ? "reverse"
                                        : "normal",

                                animationDuration:
                                    isReverse
                                        ? "30s"
                                        : "24s",

                                animationDelay:
                                    `-${rowIndex * 2.5}s`,
                            }}
                        >
                            {Array.from(
                                { length: 2 },
                                (_, groupIndex) => (
                                    <span
                                        key={groupIndex}
                                        className="
                                            flex
                                            shrink-0
                                            items-center
                                        "
                                    >
                                        {Array.from(
                                            {
                                                length: REPEAT_COUNT,
                                            },
                                            (_, index) => (
                                                <span
                                                    key={index}
                                                    className={`
                                                        flex
                                                        shrink-0
                                                        items-center
                                                        font-october
                                                        text-[42px]
                                                        uppercase
                                                        leading-[0.95]
                                                        tracking-tight
                                                        sm:text-[56px]
                                                        md:text-[72px]
                                                        lg:text-[90px]
                                                        xl:text-[110px]
                                                        ${textColor}
                                                    `}
                                                >
                                                    <span
                                                        className="
                                                            shrink-0
                                                            px-3
                                                            md:px-5
                                                        "
                                                    >
                                                        {title}
                                                    </span>

                                                    <span
                                                        className="
                                                            shrink-0
                                                            px-1
                                                            text-[0.45em]
                                                            leading-none
                                                            md:px-2
                                                        "
                                                    >
                                                        ✳
                                                    </span>
                                                </span>
                                            )
                                        )}
                                    </span>
                                )
                            )}
                        </span>
                    );
                }
            )}
        </span>
    );

    return (
        <header
            className={`
                mb-8
                w-full
                min-w-0
                px-4
                pt-8
                md:px-6
                md:pt-12
                ${className}
            `}
        >
            <h1 className="sr-only">{title}</h1>

            {about ? (
                <HeaderLogo
                    label={isTTT ? `Sobre o ${title}` : `Sobre a ${title}`}
                    panelClassName={panelStyle}
                    aboutClassName={`${panelClassName} ${textColor}`}
                    logo={logo}
                    about={about}
                />
            ) : (
                <div className={`${panelStyle} rounded-xl shadow-[-5px_5px_0_0_#000]`}>
                    {logo}
                </div>
            )}
        </header>
    );
}
