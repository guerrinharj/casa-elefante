"use client";
import { logger } from "@/lib/logger";

import { invalidateStore } from "@/app/admin/cache-actions";

import {
    ChangeEvent,
    FormEvent,
    useState,
} from "react";

import Image from "next/image";
import { useRouter } from "next/navigation";

import { createClient } from "@/lib/supabase/client";

import { ProductPackageFields } from "@/components/products/product-package-fields";
import {
    PRODUCT_FORMATS,
    PRODUCT_GENRES,
} from "@/lib/products";

const cardClassName = "rounded-xl border border-black bg-white p-5 text-black shadow-[-5px_5px_0_0_#000]";
const fieldClassName = "w-full rounded-xl border border-black bg-white px-3 py-2 text-black outline-none focus:ring-2 focus:ring-black/15";
const removeImageClassName = "absolute right-2 top-2 z-10 flex h-7 w-7 items-center justify-center rounded-md border border-black bg-white text-lg leading-none text-black shadow-[-2px_2px_0_0_#000] hover:bg-neutral-100";

type Product = {
    id: string;
    name: string;
    slug: string;
    artist: string | null;
    price: number;
    wholesale_price: number | null;
    wholesale_only: boolean;
    format: string | null;
    year: number | null;
    stock: number;
    description: string | null;
    genre: string | null;
    label: string | null;
    catalog_number: string | null;
    country: string | null;
    images: string[] | null;
    width: number | null;
    height: number | null;
    length: number | null;
    weight: number | null;
    pre_order: boolean;
    is_featured: boolean;
};

type EditProductFormProps = {
    product: Product;
};

export function EditProductForm({
    product,
}: EditProductFormProps) {
    const router = useRouter();
    const supabase = createClient();

    const [loading, setLoading] =
        useState(false);

    const [error, setError] =
        useState<string | null>(null);

    const [images, setImages] =
        useState<string[]>(
            product.images ?? [],
        );

    const [newImages, setNewImages] =
        useState<File[]>([]);

    function handleImagesChange(
        event: ChangeEvent<HTMLInputElement>,
    ) {
        const files = Array.from(
            event.target.files ?? [],
        );

        setNewImages((current) => [
            ...current,
            ...files,
        ]);

        event.target.value = "";
    }

    function removeExistingImage(
        image: string,
    ) {
        setImages((current) =>
            current.filter(
                (item) =>
                    item !== image,
            ),
        );
    }

    function removeNewImage(
        index: number,
    ) {
        setNewImages((current) =>
            current.filter(
                (_, currentIndex) =>
                    currentIndex !==
                    index,
            ),
        );
    }

    async function uploadImages() {
        const uploadedUrls: string[] =
            [];

        for (const file of newImages) {
            const extension =
                file.name
                    .split(".")
                    .pop()
                    ?.toLowerCase() ??
                "jpg";

            const fileName =
                `${crypto.randomUUID()}.${extension}`;

            const path =
                `${product.id}/${fileName}`;

            const {
                error: uploadError,
            } = await supabase.storage
                .from("products")
                .upload(
                    path,
                    file,
                    {
                        cacheControl:
                            "3600",
                        upsert: false,
                    },
                );

            if (uploadError) {
                throw uploadError;
            }

            const { data } =
                supabase.storage
                    .from("products")
                    .getPublicUrl(
                        path,
                    );

            uploadedUrls.push(
                data.publicUrl,
            );
        }

        return uploadedUrls;
    }

    async function handleSubmit(
        event: FormEvent<HTMLFormElement>,
    ) {
        event.preventDefault();

        setLoading(true);
        setError(null);

        const form =
            event.currentTarget;

        try {
            const formData =
                new FormData(form);

            const uploadedImages =
                await uploadImages();

            const finalImages = [
                ...images,
                ...uploadedImages,
            ];

            const year =
                formData.get("year");

            const wholesalePrice =
                formData.get(
                    "wholesale_price",
                );

            const width =
                formData.get("width");

            const height =
                formData.get("height");

            const length =
                formData.get("length");

            const weight =
                formData.get("weight");

            const preOrder =
                formData.get(
                    "pre_order",
                ) === "on";

            const isFeatured =
                formData.get(
                    "is_featured",
                ) === "on";

            const wholesaleOnly =
                formData.get(
                    "wholesale_only",
                ) === "on";

            const {
                error: updateError,
            } = await supabase
                .from("products")
                .update({
                    name: String(
                        formData.get(
                            "name",
                        ),
                    ).trim(),

                    slug: String(
                        formData.get(
                            "slug",
                        ),
                    ).trim(),

                    artist:
                        String(
                            formData.get(
                                "artist",
                            ) ?? "",
                        ).trim() ||
                        null,

                    label:
                        String(
                            formData.get(
                                "label",
                            ) ?? "",
                        ).trim() ||
                        null,

                    country:
                        String(
                            formData.get(
                                "country",
                            ) ?? "",
                        ).trim() ||
                        null,

                    description:
                        String(
                            formData.get(
                                "description",
                            ) ?? "",
                        ).trim() ||
                        null,

                    catalog_number:
                        String(
                            formData.get(
                                "catalog_number",
                            ) ?? "",
                        ).trim() ||
                        null,

                    genre:
                        String(
                            formData.get(
                                "genre",
                            ) ?? "",
                        ).trim() ||
                        null,

                    format:
                        String(
                            formData.get(
                                "format",
                            ) ?? "",
                        ).trim() ||
                        null,

                    year: year
                        ? Number(year)
                        : null,

                    price: Number(
                        formData.get(
                            "price",
                        ),
                    ),

                    wholesale_price:
                        wholesalePrice
                            ? Number(
                                  wholesalePrice,
                              )
                            : null,

                    wholesale_only:
                        wholesaleOnly,

                    stock: Number(
                        formData.get(
                            "stock",
                        ),
                    ),

                    width: width
                        ? Number(width)
                        : null,

                    height: height
                        ? Number(height)
                        : null,

                    length: length
                        ? Number(length)
                        : null,

                    weight: weight
                        ? Number(weight)
                        : null,

                    pre_order:
                        preOrder,

                    is_featured:
                        isFeatured,

                    images:
                        finalImages,
                })
                .eq(
                    "id",
                    product.id,
                );

            if (updateError) {
                throw updateError;
            }

            await invalidateStore("catalog").catch(() => logger.warn("Falha ao invalidar cache."));
            router.push(
                "/admin/produtos",
            );

            router.refresh();
        } catch (error) {
            logger.error("Falha ao editar produto", error);

            setError(
                error instanceof Error
                    ? error.message
                    : "Erro ao atualizar produto.",
            );
        } finally {
            setLoading(false);
        }
    }

    return (
        <form
            onSubmit={handleSubmit}
            className="flex flex-col gap-8 text-black"
        >
            <div className={`${cardClassName} grid gap-6 md:grid-cols-2`}>
                <Field
                    label="Nome"
                    name="name"
                    defaultValue={
                        product.name
                    }
                    required
                />

                <Field
                    label="Artista"
                    name="artist"
                    defaultValue={
                        product.artist ??
                        ""
                    }
                />

                <Field
                    label="Slug"
                    name="slug"
                    defaultValue={
                        product.slug
                    }
                    required
                />

                <Field
                    label="Gravadora"
                    name="label"
                    defaultValue={
                        product.label ??
                        ""
                    }
                />

                <SelectField
                    label="Gênero"
                    name="genre"
                    defaultValue={
                        product.genre ??
                        ""
                    }
                    options={
                        PRODUCT_GENRES
                    }
                />

                <Field
                    label="Número de catálogo"
                    name="catalog_number"
                    defaultValue={
                        product.catalog_number ??
                        ""
                    }
                />

                <SelectField
                    label="Formato"
                    name="format"
                    defaultValue={
                        product.format ??
                        ""
                    }
                    options={
                        PRODUCT_FORMATS
                    }
                />

                <Field
                    label="País"
                    name="country"
                    defaultValue={
                        product.country ??
                        ""
                    }
                />

                <Field
                    label="Ano"
                    name="year"
                    type="number"
                    defaultValue={
                        product.year ??
                        ""
                    }
                />

                <Field
                    label="Estoque"
                    name="stock"
                    type="number"
                    min="0"
                    defaultValue={
                        product.stock
                    }
                />

                <Field
                    label="Preço"
                    name="price"
                    type="number"
                    min="0"
                    step="0.01"
                    defaultValue={
                        product.price
                    }
                    required
                />

                <Field
                    label="Preço de atacado"
                    name="wholesale_price"
                    type="number"
                    min="0"
                    step="0.01"
                    defaultValue={
                        product.wholesale_price ??
                        ""
                    }
                />
            </div>

            <div className={`${cardClassName} flex flex-col gap-4`}>
                <div>
                    <h2 className="font-october text-4xl uppercase leading-none md:text-5xl">
                        Dimensões e peso
                    </h2>

                    <p className="mt-1 text-sm">
                        Informações utilizadas
                        para cálculo de frete.
                    </p>
                </div>

                <ProductPackageFields key={product.id} initialValues={product} />

                <div className="flex flex-col gap-3">
                    <label className="flex w-fit cursor-pointer items-center gap-3">
                        <input
                            name="pre_order"
                            type="checkbox"
                            defaultChecked={
                                product.pre_order
                            }
                            className="h-4 w-4"
                        />

                        <span className="text-sm">
                            Produto em pré-venda
                        </span>
                    </label>

                    <label className="flex w-fit cursor-pointer items-center gap-3">
                        <input
                            name="is_featured"
                            type="checkbox"
                            defaultChecked={
                                product.is_featured
                            }
                            className="h-4 w-4"
                        />

                        <span className="text-sm">
                            Produto destacado
                        </span>
                    </label>

                    <label className="flex w-fit cursor-pointer items-center gap-3">
                        <input
                            name="wholesale_only"
                            type="checkbox"
                            defaultChecked={
                                product.wholesale_only
                            }
                            className="h-4 w-4"
                        />

                        <span className="text-sm">
                            Exclusivo para atacadistas
                        </span>
                    </label>
                </div>
            </div>

            <div className={`${cardClassName} flex flex-col gap-4`}>
                <div>
                    <h2 className="font-october text-4xl uppercase leading-none md:text-5xl">
                        Imagens
                    </h2>

                    <p className="mt-1 text-sm">
                        A primeira imagem será
                        usada como capa do
                        produto.
                    </p>
                </div>

                {images.length > 0 && (
                    <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
                        {images.map(
                            (
                                image,
                                index,
                            ) => (
                                <div
                                    key={
                                        image
                                    }
                                    className="relative aspect-square overflow-hidden rounded-lg border border-black bg-white"
                                >
                                    <Image
                                        src={
                                            image
                                        }
                                        alt={`Imagem ${index + 1}`}
                                        fill
                                        sizes="(max-width: 768px) 50vw, 25vw"
                                        className="object-cover"
                                    />

                                    <button
                                        type="button"
                                        onClick={() =>
                                            removeExistingImage(
                                                image,
                                            )
                                        }
                                        className={removeImageClassName}
                                    >
                                        ×
                                    </button>
                                </div>
                            ),
                        )}
                    </div>
                )}

                {newImages.length >
                    0 && (
                    <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
                        {newImages.map(
                            (
                                file,
                                index,
                            ) => {
                                const preview =
                                    URL.createObjectURL(
                                        file,
                                    );

                                return (
                                    <div
                                        key={`${file.name}-${index}`}
                                        className="relative aspect-square overflow-hidden rounded-lg border border-black bg-white"
                                    >
                                        <Image
                                            src={
                                                preview
                                            }
                                            alt={
                                                file.name
                                            }
                                            fill
                                            unoptimized
                                            sizes="(max-width: 768px) 50vw, 25vw"
                                            className="object-cover"
                                        />

                                        <button
                                            type="button"
                                            onClick={() =>
                                                removeNewImage(
                                                    index,
                                                )
                                            }
                                            className={removeImageClassName}
                                        >
                                            ×
                                        </button>

                                        <span className="absolute bottom-0 left-0 rounded-tr-md border-r border-t border-black bg-white px-2 py-1 text-xs text-black">
                                            Nova
                                        </span>
                                    </div>
                                );
                            },
                        )}
                    </div>
                )}

                <label className="flex cursor-pointer items-center justify-center rounded-xl border border-dashed border-black bg-white px-6 py-10 text-sm text-black transition-colors hover:bg-neutral-100 focus-within:ring-2 focus-within:ring-black/20">
                    Adicionar imagens

                    <input
                        type="file"
                        accept="image/*"
                        multiple
                        onChange={
                            handleImagesChange
                        }
                        className="sr-only"
                    />
                </label>

                <label className="flex flex-col gap-2">
                    <span className="text-sm">
                        Descrição
                    </span>

                    <textarea
                        name="description"
                        defaultValue={
                            product.description ??
                            ""
                        }
                        rows={8}
                        className={`${fieldClassName} resize-y`}
                    />
                </label>
            </div>

            {error && (
                <p className="text-sm text-red-600">
                    {error}
                </p>
            )}

            <div className="flex justify-end">
                <button
                    type="submit"
                    disabled={loading}
                    className="rounded-xl border border-black bg-white px-6 py-3 text-sm font-medium text-black shadow-[-5px_5px_0_0_#000] transition-all hover:-translate-y-1 hover:shadow-[-5px_9px_0_0_#000] disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:translate-y-0 disabled:hover:shadow-[-5px_5px_0_0_#000]"
                >
                    {loading
                        ? "Salvando..."
                        : "Salvar alterações"}
                </button>
            </div>
        </form>
    );
}

type FieldProps = {
    label: string;
    name: string;
    type?: string;
    defaultValue?:
        | string
        | number;
    required?: boolean;
    min?: string;
    step?: string;
};

function Field({
    label,
    name,
    type = "text",
    defaultValue,
    required,
    min,
    step,
}: FieldProps) {
    return (
        <label className="flex flex-col gap-2">
            <span className="text-sm">
                {label}
            </span>

            <input
                name={name}
                type={type}
                defaultValue={
                    defaultValue
                }
                required={required}
                min={min}
                step={step}
                className={fieldClassName}
            />
        </label>
    );
}

type SelectFieldProps = {
    label: string;
    name: string;
    defaultValue?: string;
    options: readonly string[];
    required?: boolean;
};

function SelectField({
    label,
    name,
    defaultValue,
    options,
    required,
}: SelectFieldProps) {
    return (
        <label className="flex flex-col gap-2">
            <span className="text-sm">
                {label}
            </span>

            <select
                name={name}
                defaultValue={
                    defaultValue
                }
                required={required}
                className={fieldClassName}
            >
                <option value="">
                    Selecione
                </option>

                {options.map(
                    (option) => (
                        <option
                            key={option}
                            value={option}
                        >
                            {option}
                        </option>
                    ),
                )}
            </select>
        </label>
    );
}