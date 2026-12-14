"use server";
import { logger } from "@/lib/logger";

import { createAdminClient } from "@/lib/supabase/admin";

import { getProductPackage } from "@/lib/shipping/product-package";

type ShippingItem = {
    productId: string;
    quantity: number;
};

type CalculateShippingInput = {
    postalCode: string;
    items: ShippingItem[];
};

export type ShippingOption = {
    id: number;
    name: string;
    price: number;
    deliveryTime: number;
    company: string;
    volumes: { width: number; height: number; length: number; weight: number }[];
};

type CalculateShippingResult =
    | {
          success: true;
          options: ShippingOption[];
      }
    | {
          success: false;
          error: string;
      };

type MelhorEnvioResponse = {
    id?: number;
    name?: string;
    price?: string;
    custom_price?: string;
    delivery_time?: number;
    custom_delivery_time?: number;
    packages?: {
        dimensions?: { width?: number; height?: number; length?: number };
        weight?: number | string;
    }[];
    error?: string;
    company?: {
        name?: string;
    };
};

const melhorEnvioHosts = {
    sandbox: "https://sandbox.melhorenvio.com.br",
    production: "https://melhorenvio.com.br",
} as const;

const unavailableQuote = {
    success: false,
    error: "O serviço de frete está indisponível no momento. Tente novamente em instantes.",
} as const;

async function requestQuote(host: string, token: string, body: string) {
    const request = () =>
        fetch(`${host}/api/v2/me/shipment/calculate`, {
            method: "POST",
            headers: {
                Accept: "application/json",
                "Content-Type": "application/json",
                Authorization: `Bearer ${token}`,
                "User-Agent": "Casa Elefante (contato@casaelefante.com.br)",
            },
            body,
            cache: "no-store",
            signal: AbortSignal.timeout(8000),
        });

    const response = await request().catch(() => null);
    if (response && ![408, 500, 502, 503, 504].includes(response.status)) {
        return response;
    }

    await response?.body?.cancel().catch(() => undefined);
    await new Promise((resolve) => setTimeout(resolve, 350));
    return request();
}

export async function calculateShipping(
    input: CalculateShippingInput,
): Promise<CalculateShippingResult> {
    const postalCode = input.postalCode.replace(
        /\D/g,
        "",
    );

    if (postalCode.length !== 8) {
        return {
            success: false,
            error: "Informe um CEP válido.",
        };
    }

    if (!input.items.length) {
        return {
            success: false,
            error: "Seu carrinho está vazio.",
        };
    }

    const validItems = input.items.filter(
        (item) =>
            item.productId &&
            Number.isInteger(item.quantity) &&
            item.quantity > 0,
    );

    if (validItems.length !== input.items.length) {
        return {
            success: false,
            error: "Existem itens inválidos no carrinho.",
        };
    }

    const productIds = [
        ...new Set(
            validItems.map(
                (item) => item.productId,
            ),
        ),
    ];

    const supabase = createAdminClient();

    const {
        data: products,
        error: productsError,
    } = await supabase
        .from("products")
        .select(`
            id,
            price,
            format
        `)
        .in("id", productIds);

    if (productsError || !products) {
        return {
            success: false,
            error: "Não foi possível carregar os produtos.",
        };
    }

    if (products.length !== productIds.length) {
        return {
            success: false,
            error: "Um ou mais produtos não foram encontrados.",
        };
    }

    const productsMap = new Map(
        products.map(
            (product) => [
                product.id,
                product,
            ],
        ),
    );

    const shippingProducts = validItems.map(
        (item) => {
            const product = productsMap.get(
                item.productId,
            );

            if (!product) {
                throw new Error(
                    "Produto não encontrado.",
                );
            }

            const packageData = getProductPackage(
                product.format ?? "",
            );

            return {
                id: product.id,
                width: packageData.width,
                height: packageData.height,
                length: packageData.length,
                weight: packageData.weight,
                insurance_value: Number(
                    product.price,
                ),
                quantity: item.quantity,
            };
        },
    );

    const token =
        process.env.MELHOR_ENVIO_ACCESS_TOKEN?.trim();

    const environment = process.env.MELHOR_ENVIO_ENV?.trim().toLowerCase() || "sandbox";
    if (environment !== "sandbox" && environment !== "production") {
        logger.error("Melhor Envio: MELHOR_ENVIO_ENV inválido.");
        return unavailableQuote;
    }

    const originPostalCode =
        process.env.MELHOR_ENVIO_ORIGIN_CEP?.replace(/\D/g, "");

    if (!token || originPostalCode?.length !== 8) {
        logger.error("Melhor Envio: token ausente ou CEP de origem inválido.");
        return {
            success: false,
            error: "O cálculo de frete ainda não está configurado.",
        };
    }

    try {
        const payload = {
            from: {
                postal_code: originPostalCode,
            },
            to: {
                postal_code: postalCode,
            },
            products: shippingProducts,
            options: {
                receipt: false,
                own_hand: false,
            },
        };

        const response = await requestQuote(
            melhorEnvioHosts[environment],
            token,
            JSON.stringify(payload),
        );

        if (!response.ok) {
            logger.error("Melhor Envio: cotação recusada.", {
                environment,
                status: response.status,
            });
            return unavailableQuote;
        }

        const data: MelhorEnvioResponse[] =
            await response.json();

        if (!Array.isArray(data)) {
            logger.error("Melhor Envio: formato inesperado na resposta de cotação.");
            return unavailableQuote;
        }

        const options = data
            .filter(
                (service) =>
                    !service.error &&
                    service.id &&
                    (
                        service.custom_price ??
                        service.price
                    ),
            )
            .map(
                (service) => ({
                    id: service.id!,
                    name: service.name ?? "Entrega",
                    price: Number(
                        service.custom_price ??
                        service.price,
                    ),
                    deliveryTime:
                        service.custom_delivery_time ??
                        service.delivery_time ??
                        0,
                    company:
                        service.company?.name ?? "",
                    volumes: (service.packages ?? []).map((volume) => ({
                        width: Number(volume.dimensions?.width),
                        height: Number(volume.dimensions?.height),
                        length: Number(volume.dimensions?.length),
                        weight: Number(volume.weight),
                    })),
                }),
            )
            .filter((option) => Number.isFinite(option.price) && option.price >= 0)
            .sort(
                (a, b) => a.price - b.price,
            );

        if (!options.length) {
            return {
                success: false,
                error: "Nenhuma opção de frete encontrada para este CEP.",
            };
        }

        return {
            success: true,
            options,
        };
    } catch (error) {
        logger.error("Melhor Envio: falha ao consultar a cotação.", {
            type: error instanceof Error ? error.name : typeof error,
        });
        return unavailableQuote;
    }
}
