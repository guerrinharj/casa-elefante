"use client";
import { logger } from "@/lib/logger";

import { createClient } from "@/lib/supabase/client";

type LogoutButtonProps = {
    onLogout?: () => void;
};

export function LogoutButton({
    onLogout,
}: LogoutButtonProps) {
    async function handleLogout() {
        const supabase = createClient();

        const { error } = await supabase.auth.signOut();

        if (error) {
            logger.error("Erro ao fazer logout:", error);
            return;
        }

        onLogout?.();

        window.location.replace("/");
    }

    return (
        <button
            type="button"
            onClick={handleLogout}
            className="text-red-400"
        >
            Logout
        </button>
    );
}