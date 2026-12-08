import { NavbarClient } from "@/components/layout/navbar-client";
import { getUserAccess } from "@/lib/auth";

export async function Navbar() {
    const { name, isLoggedIn, isAdmin, isCollaborator } = await getUserAccess();

    const accountHref = isAdmin
        ? "/admin"
        : isCollaborator
          ? "/admin/produtos"
          : "/minha-conta";

    return (
        <NavbarClient
            name={name}
            isLoggedIn={isLoggedIn}
            accountHref={accountHref}
        />
    );
}
