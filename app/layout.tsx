import { headers } from "next/headers";
import type {
    Metadata,
} from "next";

import {
    Suspense,
} from "react";

import localFont from "next/font/local";

import "./globals.css";

import {
    CartProvider,
} from "@/components/cart/cart-provider";

import {
    AudioPlayerProvider,
} from "@/components/toda-terca-tem/audio-player-provider";

import {
    Navbar,
} from "@/components/layout/navbar";

import {
    OrderConfirmedBanner,
} from "@/components/orders/order-confirmed-banner";

import {
    ScrollBackground,
} from "@/components/layout/scroll-background";

import {
    PageTransitionProvider,
} from "@/components/layout/page-transition-provider";

import {
    RouteBackground,
} from "@/components/layout/route-background";

import { CookieConsentProvider } from "@/components/layout/cookie-consent";

const grotesque = localFont({
    src: "./fonts/Grotesque.woff2",
    variable: "--font-grotesque",
    display: "swap",
});

const gillSans = localFont({
    src: "./fonts/GillSans.woff2",
    variable: "--font-gill-sans",
    display: "swap",
});

const questrial = localFont({
    src: "./fonts/Questrial-Regular.woff2",
    variable: "--font-questrial",
    display: "swap",
});

const anton = localFont({
    src: "./fonts/Anton-Regular.woff2",
    variable: "--font-anton",
    display: "swap",
});

const windsor = localFont({
    src: "./fonts/WindsorProX.woff2",
    variable: "--font-windsor",
    display: "swap",
});

const october = localFont({
    src: "./fonts/OctoberCompressedDevanagari.woff2",
    variable: "--font-october",
    display: "swap",
});

export const metadata: Metadata = {
    metadataBase: new URL("https://www.casaelefante.com.br"),
    title: "Casa Elefante",
    description: "Loja de discos, música e Toda Terça Tem.",
};

export default async function RootLayout({
    children,
}: Readonly<{
    children: React.ReactNode;
}>) {
    const prelaunch = (await headers()).has("x-prelaunch");
    return (
        <html
            lang="pt-BR"
            className={`
                ${grotesque.variable}
                ${gillSans.variable}
                ${questrial.variable}
                ${anton.variable}
                ${windsor.variable}
                ${october.variable}
            `}
        >
            <body>
                {prelaunch ? children : <StoreLayout>{children}</StoreLayout>}
            </body>
        </html>
    );
}

function StoreLayout({ children }: { children: React.ReactNode }) {
    return (
        <>
            <RouteBackground />

            <ScrollBackground />

            <CartProvider>
                <AudioPlayerProvider>
                    <PageTransitionProvider>
                        <Suspense fallback={null}>
                            <Navbar />
                        </Suspense>

                        <Suspense fallback={null}>
                            <OrderConfirmedBanner />
                        </Suspense>

                        <CookieConsentProvider>
                            <main>
                                {children}
                            </main>
                        </CookieConsentProvider>
                    </PageTransitionProvider>
                </AudioPlayerProvider>
            </CartProvider>
        </>
    );
}
