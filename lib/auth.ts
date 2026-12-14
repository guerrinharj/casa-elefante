import { cache } from "react";
import {
    redirect,
} from "next/navigation";

import {
    createClient,
} from "@/lib/supabase/server";

export async function requireAdmin() {
    const supabase =
        await createClient();

    const {
        data: {
            user,
        },
    } =
        await supabase.auth.getUser();

    if (!user) {
        redirect("/login");
    }

    const {
        data: profile,
        error,
    } = await supabase
        .from("profiles")
        .select(
            "name, role",
        )
        .eq(
            "id",
            user.id,
        )
        .single();

    if (
        error ||
        !profile ||
        profile.role !== "admin"
    ) {
        redirect("/");
    }

    return {
        user,
        profile,
    };
}

export async function getStoreStaff() {
    const supabase = await createClient();
    const { data: { user }, error: authError } = await supabase.auth.getUser();

    if (authError || !user) {
        return { user: null, profile: null };
    }

    const { data: profile, error } = await supabase
        .from("profiles")
        .select("name, role")
        .eq("id", user.id)
        .single();

    if (error || (profile?.role !== "admin" && profile?.role !== "collaborator")) {
        return { user, profile: null };
    }

    return { user, profile };
}

export async function requireStoreStaff() {
    const { user, profile } = await getStoreStaff();
    if (!user) redirect("/login");
    if (!profile) redirect("/");
    return { user, profile };
}

export const requireProductManager = requireStoreStaff;

export const getUserAccess = cache(async function getUserAccess() {
    const supabase =
        await createClient();

    const {
        data: {
            user,
        },
    } =
        await supabase.auth.getUser();

    if (!user) {
        return {
            user: null,
            name: null,
            isLoggedIn: false,
            isAdmin: false,
            isCollaborator: false,
            isWholesale: false,
            wholesaleStatus: null,
            canSeeWholesalePrice: false,
        };
    }

    const [
        profileResult,
        wholesaleResult,
    ] = await Promise.all([
        supabase
            .from("profiles")
            .select(
                "name, role",
            )
            .eq(
                "id",
                user.id,
            )
            .single(),

        supabase
            .from(
                "wholesale_applications",
            )
            .select(
                "status",
            )
            .eq(
                "user_id",
                user.id,
            )
            .maybeSingle(),
    ]);

    const name =
        profileResult.data?.name ??
        null;

    const role =
        profileResult.data?.role ??
        null;

    const isAdmin =
        role === "admin";

    const isCollaborator =
        role === "collaborator";

    const wholesaleStatus =
        wholesaleResult.data?.status ??
        null;

    const isWholesale =
        wholesaleStatus ===
        "approved";

    return {
        user,
        name,
        isLoggedIn: true,
        isAdmin,
        isCollaborator,
        isWholesale,
        wholesaleStatus,
        canSeeWholesalePrice:
            isAdmin ||
            isWholesale,
    };
});
