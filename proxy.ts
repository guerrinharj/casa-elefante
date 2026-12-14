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
    if (!pathname.startsWith("/admin") &&
        !request.cookies.getAll().some(({ name }) => /^sb-.+-auth-token(?:\.\d+)?$/.test(name))) {
        return NextResponse.next();
    }
    return updateSession(request);
}

export const config = {
    matcher: [
        "/admin/:path*",
        {
            source: "/",
            has: [{ type: "header", key: "user-agent", value: ".*(?:ClaudeBot|GPTBot|Amazonbot).*" }],
        },
        {
            source: "/((?!_next/static|_next/image|favicon.ico|robots.txt|.*\\.(?:svg|png|jpg|jpeg|gif|webp|avif|ico|woff2?|ttf|otf|css|js|mp3|wav|ogg|m4a)$).*)",
            has: [{ type: "header", key: "cookie" }],
        },
    ],
};
