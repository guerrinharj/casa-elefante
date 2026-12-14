import Link from "next/link";
import { notFound } from "next/navigation";

import { EditProductForm } from "@/components/admin/edit-product-form";
import { createClient } from "@/lib/supabase/server";

import {
    requireProductManager,
} from "@/lib/auth";

type EditProductPageProps = {
    params: Promise<{
        id: string;
    }>;
};

export default async function EditProductPage({
    params,
}: EditProductPageProps) {
    const { id } = await params;
    await requireProductManager();

    const supabase = await createClient();

    const { data: product, error } = await supabase
        .from("products")
        .select("id, name, slug, artist, price, wholesale_price, wholesale_only, format, year, stock, description, genre, label, catalog_number, country, images, width, height, length, weight, pre_order, is_featured")
        .eq("id", id)
        .single();

    if (error || !product) {
        notFound();
    }

    return (
        <main className="p-6 text-black">
            <div className="mx-auto flex max-w-3xl flex-col gap-8">
                <div className="flex flex-wrap items-center justify-between gap-4">
                    <div>
                        <h1 className="font-october text-5xl uppercase leading-none md:text-6xl">
                            Editar produto
                        </h1>

                        <p className="mt-2 text-sm">
                            {product.artist} — {product.name}
                        </p>
                    </div>

                    <Link
                        href="/admin/produtos"
                        className="rounded-xl border border-black bg-white px-4 py-2 text-sm font-medium text-black shadow-[-3px_3px_0_0_#000] transition-transform hover:-translate-y-0.5"
                    >
                        Voltar
                    </Link>
                </div>

                <EditProductForm product={product} />
            </div>
        </main>
    );
}