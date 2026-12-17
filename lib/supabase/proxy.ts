import { createServerClient } from "@supabase/ssr";
import {
    NextResponse,
    type NextRequest,
} from "next/server";

import { hasEnvVars } from "../utils";

function guestResponse(request: NextRequest) {
    const { pathname } = request.nextUrl;
    const headers = { "Cache-Control": "private, no-store" };
    if (pathname.startsWith("/api/") || !["GET", "HEAD"].includes(request.method)) {
        return new NextResponse(null, { status: 401, headers });
    }

    if (pathname === "/em-breve") {
        return NextResponse.next({ request, headers });
    }

    const url = request.nextUrl.clone();
    url.pathname = "/em-breve";
    url.search = "";
    return NextResponse.rewrite(url, { request, headers });
}

export async function updateSession(
    request: NextRequest,
) {
    const login = request.nextUrl.pathname === "/login";
    request.headers.delete("x-prelaunch");
    if (login || !hasEnvVars || !request.cookies.getAll().some(
        ({ name }) => /^sb-.+-auth-token(?:\.\d+)?$/.test(name),
    )) {
        request.headers.set("x-prelaunch", "1");
        return login && ["GET", "HEAD"].includes(request.method)
            ? NextResponse.next({ request })
            : guestResponse(request);
    }

    let supabaseResponse = NextResponse.next({
        request,
    });

    const supabase = createServerClient(
        process.env.NEXT_PUBLIC_SUPABASE_URL!,
        process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
        {
            cookies: {
                getAll() {
                    return request.cookies.getAll();
                },

                setAll(cookiesToSet) {
                    cookiesToSet.forEach(
                        ({
                            name,
                            value,
                        }) => {
                            request.cookies.set(
                                name,
                                value,
                            );
                        },
                    );

                    supabaseResponse =
                        NextResponse.next({
                            request,
                        });

                    cookiesToSet.forEach(
                        ({
                            name,
                            value,
                            options,
                        }) => {
                            supabaseResponse.cookies.set(
                                name,
                                value,
                                options,
                            );
                        },
                    );
                },
            },
        },
    );

    const { data } =
        await supabase.auth.getClaims();

    if (data?.claims?.sub && !data.claims.is_anonymous) {
        supabaseResponse.headers.set("Cache-Control", "private, no-store");
        return supabaseResponse;
    }

    request.headers.set("x-prelaunch", "1");
    const response = guestResponse(request);
    for (const cookie of supabaseResponse.cookies.getAll()) {
        response.cookies.set(cookie);
    }
    return response;
}
