import { updateSession } from "@/lib/supabase/proxy";
import { NextRequest, NextResponse } from "next/server";

export async function proxy(request: NextRequest) {
    const { pathname, searchParams } = request.nextUrl;
    // Limit training crawlers to the canonical storefront. Never intercept actions.
    if (pathname === "/" && ["GET", "HEAD"].includes(request.method) &&
        /\b(?:ClaudeBot|GPTBot|Amazonbot)\b/i.test(request.headers.get("user-agent") ?? "") &&
        ["genre", "format", "year", "artist", "label", "condition", "availability",
            "pre_order", "country", "search"].some(key => searchParams.has(key))) {
        return new NextResponse(null, {
            status: 403,
            headers: { "Cache-Control": "private, no-store", Vary: "User-Agent" },
        });
    }
    // Callbacks and scheduled jobs authenticate independently of browser sessions.
    if ((pathname === "/api/pagbank/webhook" && request.method === "POST") ||
        (request.method === "GET" && [
            "/api/orders/email-reconcile",
            "/api/pagbank/webhook/reconcile",
        ].includes(pathname))) {
        return NextResponse.next();
    }

    return updateSession(request);
}

export const config = {
    matcher: [
        "/((?!_next/static/|_next/image$|_next/webpack-hmr$|favicon[.]ico$|robots[.]txt$|opengraph-image[.]png$|twitter-image[.]png$).*)",
    ],
};
