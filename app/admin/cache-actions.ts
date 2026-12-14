"use server";

import { getStoreStaff } from "@/lib/auth";
import { revalidateTag } from "next/cache";
import { expireCatalog } from "@/lib/public-store";

export async function invalidateStore(section: "catalog" | "performances") {
    const { profile } = await getStoreStaff();
    if (!profile) return;
    if (section === "catalog") expireCatalog();
    if (section === "performances" && profile.role === "admin") {
        revalidateTag("performances", { expire: 0 });
    }
}
