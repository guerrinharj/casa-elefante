"use server";

import type {
    CheckoutPayment,
} from "@/lib/payment-types";

import {
    createAdminClient,
} from "@/lib/supabase/admin";

import {
    createClient,
} from "@/lib/supabase/server";

import { getPagBankConfig, getPagBankWebhookUrl } from "@/lib/pagbank";
import {
    type CheckoutPagBankOrder,
    updateOrderFromPagBank,
} from "@/lib/pagbank-checkout";

import { calculateShipping } from "@/app/checkout/shipping-actions";
import { getShipmentEnvironment, isAutomaticShipmentEnabled } from "@/lib/shipping/melhor-envio-shipment";

type CreateOrderInput = {
    attemptId: string;
    customerName: string;
    customerEmail: string;
    customerTaxId: string;
    customerPhone?: string;
    paymentMethod: "pix" | "card";
    card?: {
        encrypted: string;
        holderName: string;
        holderTaxId: string;
    };
    couponCode: string | null;
    shippingAddress: {
        postalCode: string;
        street: string;
        number: string;
        complement: string;
        neighborhood: string;
        city: string;
        state: string;
    };
    shipping: {
        id: string | number;
        company: string;
        name: string;
        price: number;
        deliveryTime: number;
    };
    items: {
        productId: string;
        quantity: number;
    }[];
};

type ActionResult<T> =
    | ({
            success: true;
        } & T)
    | {
            success: false;
            error: string;
        };

// Executa requisições HTTP ao PagBank e trata erros.
async function pagBankRequest<T>(
    path: string,
    init: RequestInit = {},
): Promise<T> {
    const { baseUrl, token } = getPagBankConfig();
    const response = await fetch(
        `${baseUrl}${path}`,
        {
            ...init,
            cache: "no-store",
            headers: {
                Authorization: `Bearer ${token}`,
                Accept: "application/json",
                "Content-Type": "application/json",
                ...init.headers,
            },
        },
    );

    const responseText = await response.text();

    let data: unknown = {};

    if (responseText) {
        try {
            data = JSON.parse(responseText);
        } catch {
            data = {
                message: responseText,
            };
        }
    }

    if (!response.ok) {
        const errorData = data as {
            message?: string;
            error_messages?: {
                description?: string;
            }[];
        };

        const message =
            errorData.error_messages?.[0]?.description ??
            errorData.message ??
            `O PagBank respondeu com status ${response.status}.`;

        throw new Error(message);
    }

    return data as T;
}

// Retorna chave pública e ambiente.
export async function getPaymentConfig() {
    return {
        publicKey:
            process.env.PAGBANK_PUBLIC_KEY ?? "",
        environment:
            process.env.PAGBANK_ENV ?? "production",
    };
}

// Consulta dados do pedido e envia a confirmação pelo Resend.
export async function createOrder(
    input: CreateOrderInput,
): Promise<ActionResult<{ payment: CheckoutPayment }>> {
    try {
        const notificationUrl = input.paymentMethod === "card"
            ? getPagBankWebhookUrl()
            : undefined;
        const attemptId =
            input.attemptId.trim();

        if (
            !/^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(attemptId)
        ) {
            return {
                success: false,
                error: "A tentativa de pagamento é inválida.",
            };
        }

        const supabase = createAdminClient();

        const {
            data: existingOrder,
            error: existingOrderError,
        } = await supabase
            .from("orders")
            .select("id, payment_id, total, status")
            .eq("id", attemptId)
            .maybeSingle();

        if (existingOrderError) {
            console.error(
                "Erro ao verificar tentativa anterior:",
                existingOrderError,
            );

            return {
                success: false,
                error:
                    "Não foi possível recuperar a tentativa de pagamento.",
            };
        }

        if (existingOrder) {
            if (!existingOrder.payment_id) {
                console.error("[PAGBANK] Pedido bloqueado:", {
                    attemptId,
                    orderId: existingOrder.id,
                    paymentId: existingOrder.payment_id,
                    status: existingOrder.status,
                });
                return {
                    success: false,
                    error:
                        "Esta tentativa ainda está sendo processada. Aguarde alguns instantes e tente verificar o pagamento.",
                };
            }

            const pagBankOrder =
                await pagBankRequest<CheckoutPagBankOrder>(
                    `/orders/${encodeURIComponent(
                        existingOrder.payment_id,
                    )}`,
                );

            const payment =
                await updateOrderFromPagBank(
                    attemptId,
                    pagBankOrder,
                    Number(existingOrder.total),
                );

            return {
                success: true,
                payment,
            };
        }

        const authSupabase = await createClient();

        const {
            data: { user },
            error: authError,
        } = await authSupabase.auth.getUser();

        if (
            authError &&
            authError.name !== "AuthSessionMissingError"
        ) {
            console.error(
                "Erro ao verificar usuário:",
                authError,
            );
        }

const userId = user?.id ?? null;

        let isWholesale = false;
        let wholesaleApplicationId: string | null =
            null;

        if (userId) {
            const {
                data: wholesaleApplication,
                error: wholesaleError,
            } = await supabase
                .from("wholesale_applications")
                .select("id, status")
                .eq("user_id", userId)
                .maybeSingle();

            if (wholesaleError) {
                console.error(
                    "Erro ao verificar atacadista:",
                    wholesaleError,
                );

                return {
                    success: false,
                    error:
                        "Não foi possível validar sua conta.",
                };
            }

            isWholesale =
                wholesaleApplication?.status === "approved";

            wholesaleApplicationId =
                isWholesale
                    ? wholesaleApplication?.id ?? null
                    : null;
        }

        const customerName =
            input.customerName.trim();

        const customerEmail =
            input.customerEmail.trim().toLowerCase();

        const customerTaxId =
            input.customerTaxId.replace(/\D/g, "");

        const shippingAddress = {
            postalCode:
                input.shippingAddress.postalCode.replace(
                    /\D/g,
                    "",
                ),
            street: input.shippingAddress.street.trim(),
            number: input.shippingAddress.number.trim(),
            complement:
                input.shippingAddress.complement.trim(),
            neighborhood:
                input.shippingAddress.neighborhood.trim(),
            city: input.shippingAddress.city.trim(),
            state:
                input.shippingAddress.state
                    .trim()
                    .toUpperCase(),
        };

        if (!customerName) {
            return {
                success: false,
                error: "Informe seu nome.",
            };
        }

        if (!customerEmail) {
            return {
                success: false,
                error: "Informe seu e-mail.",
            };
        }

        if (
            customerTaxId.length !== 11 &&
            customerTaxId.length !== 14
        ) {
            return {
                success: false,
                error: "Informe um CPF ou CNPJ válido.",
            };
        }

        if (shippingAddress.postalCode.length !== 8) {
            return {
                success: false,
                error: "Informe um CEP válido.",
            };
        }

        if (
            !shippingAddress.street ||
            !shippingAddress.number ||
            !shippingAddress.neighborhood ||
            !shippingAddress.city ||
            shippingAddress.state.length !== 2
        ) {
            return {
                success: false,
                error:
                    "Confira os dados do endereço de entrega.",
            };
        }

        if (!input.items.length) {
            return {
                success: false,
                error: "Seu carrinho está vazio.",
            };
        }

        const validItems =
            input.items.filter(
                (item) =>
                    item.productId &&
                    Number.isInteger(item.quantity) &&
                    item.quantity > 0,
            );

        if (
            validItems.length !== input.items.length
        ) {
            return {
                success: false,
                error:
                    "Existem itens inválidos no carrinho.",
            };
        }

        if (
            input.paymentMethod === "card" &&
            !input.card?.encrypted
        ) {
            return {
                success: false,
                error:
                    "Não foi possível validar os dados do cartão.",
            };
        }

        const productIds = [
            ...new Set(
                validItems.map((item) => item.productId),
            ),
        ];

        const {
            data: products,
            error: productsError,
        } = await supabase
            .from("products")
            .select(`
                id,
                name,
                price,
                wholesale_price,
                wholesale_only,
                stock
            `)
            .in("id", productIds);

        if (productsError) {
            console.error(
                "Erro ao carregar produtos:",
                productsError,
            );

            return {
                success: false,
                error:
                    "Não foi possível validar os produtos.",
            };
        }

        if (
            !products ||
            products.length !== productIds.length
        ) {
            return {
                success: false,
                error:
                    "Um ou mais produtos não estão mais disponíveis.",
            };
        }

        const productsMap = new Map(
            products.map((product) => [
                product.id,
                product,
            ]),
        );

        let subtotal = 0;

        const orderItems: {
            product_id: string;
            product_name: string;
            unit_price: number;
            quantity: number;
        }[] = [];

        for (const item of validItems) {
            const product =
                productsMap.get(item.productId);

            if (!product) {
                return {
                    success: false,
                    error: "Produto não encontrado.",
                };
            }

            if (product.stock < item.quantity) {
                return {
                    success: false,
                    error:
                        `Só existem ${product.stock} unidade(s) de ${product.name} disponíveis.`,
                };
            }

            if (
                product.wholesale_only &&
                !isWholesale
            ) {
                return {
                    success: false,
                    error:
                        `${product.name} é exclusivo para clientes atacadistas.`,
                };
            }

            const hasWholesalePrice =
                product.wholesale_price !== null;

            const unitPrice =
                isWholesale && hasWholesalePrice
                    ? Number(product.wholesale_price)
                    : Number(product.price);

            if (
                !Number.isFinite(unitPrice) ||
                unitPrice < 0
            ) {
                return {
                    success: false,
                    error:
                        `O preço de ${product.name} é inválido.`,
                };
            }

            subtotal += unitPrice * item.quantity;

            orderItems.push({
                product_id: product.id,
                product_name: product.name,
                unit_price: unitPrice,
                quantity: item.quantity,
            });
        }

        const couponCode =
            input.couponCode
                ?.trim()
                .toUpperCase() || null;

        let couponId: string | null = null;
        let appliedCouponCode: string | null = null;
        let discountAmount = 0;
        let couponUsageCount: number | null = null;

        if (couponCode) {
            const {
                data: coupon,
                error: couponError,
            } = await supabase
                .from("coupons")
                .select(`
                    id,
                    code,
                    discount_type,
                    discount_value,
                    minimum_order_value,
                    starts_at,
                    expires_at,
                    max_uses,
                    usage_count,
                    wholesale_only,
                    active
                `)
                .eq("code", couponCode)
                .maybeSingle();

            if (couponError) {
                console.error(
                    "Erro ao validar cupom:",
                    couponError,
                );

                return {
                    success: false,
                    error:
                        "Não foi possível validar o cupom.",
                };
            }

            if (!coupon || !coupon.active) {
                return {
                    success: false,
                    error: "Cupom inválido ou inativo.",
                };
            }

            const now = new Date();

            if (
                coupon.starts_at &&
                new Date(coupon.starts_at) > now
            ) {
                return {
                    success: false,
                    error:
                        "Este cupom ainda não está disponível.",
                };
            }

            if (
                coupon.expires_at &&
                new Date(coupon.expires_at) < now
            ) {
                return {
                    success: false,
                    error: "Este cupom expirou.",
                };
            }

            const usageCount =
                Number(coupon.usage_count) || 0;

            if (
                coupon.max_uses !== null &&
                usageCount >= coupon.max_uses
            ) {
                return {
                    success: false,
                    error:
                        "Este cupom atingiu o limite de usos.",
                };
            }

            const minimumOrderValue =
                Number(coupon.minimum_order_value) || 0;

            if (subtotal < minimumOrderValue) {
                return {
                    success: false,
                    error:
                        `Este cupom exige um pedido mínimo de ${minimumOrderValue.toLocaleString(
                            "pt-BR",
                            {
                                style: "currency",
                                currency: "BRL",
                            },
                        )}.`,
                };
            }

            if (
                coupon.wholesale_only &&
                !isWholesale
            ) {
                return {
                    success: false,
                    error:
                        "Este cupom é exclusivo para clientes atacadistas.",
                };
            }

            const discountValue =
                Number(coupon.discount_value);

            if (
                !Number.isFinite(discountValue) ||
                discountValue <= 0
            ) {
                return {
                    success: false,
                    error:
                        "Este cupom possui um desconto inválido.",
                };
            }

            if (
                coupon.discount_type === "percentage"
            ) {
                discountAmount =
                    subtotal * (discountValue / 100);
            } else if (
                coupon.discount_type === "fixed"
            ) {
                discountAmount = discountValue;
            } else {
                return {
                    success: false,
                    error:
                        "Este cupom possui um tipo de desconto inválido.",
                };
            }

            discountAmount = Math.round(
                Math.min(discountAmount, subtotal) * 100,
            ) / 100;

            couponId = coupon.id;
            appliedCouponCode = coupon.code;
            couponUsageCount = usageCount;
        }

        const shipping = Number(input.shipping.price);

        if (
            !Number.isFinite(shipping) ||
            shipping < 0
        ) {
            return {
                success: false,
                error: "Frete inválido.",
            };
        }

        let shipmentRequest;
        if (isAutomaticShipmentEnabled()) {
            const phone = input.customerPhone?.replace(/\D/g, "") ?? "";
            if (!/^\d{10,11}$/.test(phone)) {
                return { success: false, error: "Informe um telefone com DDD para a entrega." };
            }

            const quote = await calculateShipping({
                postalCode: shippingAddress.postalCode,
                items: validItems,
            });
            const selected = quote.success
                ? quote.options.find((option) => option.id === Number(input.shipping.id))
                : undefined;

            if (!selected || Math.round(selected.price * 100) !== Math.round(shipping * 100)) {
                return { success: false, error: "A cotação de frete mudou. Calcule e selecione o frete novamente." };
            }
            if (!selected.volumes.length || selected.volumes.some((volume) =>
                Object.values(volume).some((value) => !Number.isFinite(value) || value <= 0),
            )) {
                return { success: false, error: "O serviço selecionado não retornou os volumes do envio. Escolha outro frete." };
            }

            shipmentRequest = {
                environment: getShipmentEnvironment(),
                service_id: selected.id,
                origin_postal_code: process.env.MELHOR_ENVIO_ORIGIN_CEP?.replace(/\D/g, ""),
                customer_document: customerTaxId,
                customer_phone: phone,
                volumes: selected.volumes,
            };
        }

        const discountedSubtotal =
            Math.max(0, subtotal - discountAmount);

        const total =
            discountedSubtotal + shipping;

        if (!Number.isFinite(total) || total <= 0) {
            return {
                success: false,
                error:
                    "O valor total do pedido é inválido.",
            };
        }

        const {
            data: order,
            error: orderError,
        } = await supabase
            .from("orders")
            .insert({
                id: attemptId,
                user_id: userId,
                wholesale_application_id:
                    wholesaleApplicationId,
                customer_name: customerName,
                customer_email: customerEmail,
                shipping_address: shippingAddress,
                shipping,
                shipping_service: input.shipping.name,
                shipping_company: input.shipping.company,
                shipping_delivery_time:
                    input.shipping.deliveryTime,
                subtotal,
                coupon_id: couponId,
                coupon_code: appliedCouponCode,
                discount_amount: discountAmount,
                total,
                status: "pending",
                payment_provider: "pagbank",
            })
            .select("id")
            .single();

        if (orderError || !order) {
            console.error(
                "Erro ao criar pedido:",
                orderError,
            );

            return {
                success: false,
                error:
                    "Não foi possível criar o pedido.",
            };
        }

        const {
            error: itemsError,
        } = await supabase
            .from("order_items")
            .insert(
                orderItems.map((item) => ({
                    ...item,
                    order_id: order.id,
                })),
            );

        if (itemsError) {
            console.error(
                "Erro ao criar itens do pedido:",
                itemsError,
            );

            await supabase
                .from("orders")
                .delete()
                .eq("id", order.id);

            return {
                success: false,
                error:
                    "Não foi possível salvar os itens do pedido.",
            };
        }

        if (shipmentRequest) {
            const { error } = await supabase.from("order_shipping_requests")
                .insert({ order_id: order.id, ...shipmentRequest });
            if (error) {
                console.error("Falha ao salvar os dados de envio.", { code: error.code });
                await supabase.from("order_items").delete().eq("order_id", order.id);
                await supabase.from("orders").delete().eq("id", order.id);
                return { success: false, error: "Não foi possível salvar os dados de entrega." };
            }
        }

        const chargeValue =
            Math.round(total * 100);

        const paymentMethod =
            input.paymentMethod === "pix"
                ? {
                        type: "PIX",
                        pix: {
                            expiration_date:
                                new Date(
                                    Date.now() +
                                        24 * 60 * 60 * 1000,
                                ).toISOString(),
                        },
                    }
                : {
                        type: "CREDIT_CARD",
                        installments: 1,
                        capture: true,
                        card: {
                            encrypted:
                                input.card!.encrypted,
                            store: false,
                            holder: {
                                name:
                                    input.card!.holderName,
                                tax_id:
                                    input.card!.holderTaxId
                                        .replace(/\D/g, ""),
                            },
                        },
                    };

        const pagBankPayload = {
            reference_id: attemptId,
            ...(notificationUrl ? { notification_urls: [notificationUrl] } : {}),
            customer: {
                name: customerName,
                email: customerEmail,
                tax_id: customerTaxId,
            },
            items: orderItems.map((item) => ({
                reference_id: item.product_id,
                name: item.product_name,
                quantity: item.quantity,
                unit_amount: Math.round(item.unit_price * 100),
            })),
            ...(input.paymentMethod === "pix"
                ? {
                    qr_codes: [
                        {
                            amount: {
                                value: chargeValue,
                            },
                            expiration_date: new Date(
                                Date.now() + 24 * 60 * 60 * 1000,
                            ).toISOString(),
                        },
                    ],
                }
                : {
                    shipping: {
                        address: {
                            street: shippingAddress.street,
                            number: shippingAddress.number,
                            complement: shippingAddress.complement || undefined,
                            locality: shippingAddress.neighborhood,
                            city: shippingAddress.city,
                            region_code: shippingAddress.state,
                            country: "BRA",
                            postal_code: shippingAddress.postalCode,
                        },
                    },
                    charges: [
                        {
                            reference_id: attemptId,
                            description: "Pedido Casa Elefante",
                            amount: {
                                value: chargeValue,
                                currency: "BRL",
                            },
                            payment_method: paymentMethod,
                        },
                    ],
                }),
        };

        const pagBankOrder =
            await pagBankRequest<CheckoutPagBankOrder>(
                "/orders",
                {
                    method: "POST",
                    headers: {
                        "x-idempotency-key": attemptId,
                    },
                    body: JSON.stringify(pagBankPayload),
                },
            );

        if (!pagBankOrder.id) {
            throw new Error(
                "O PagBank não retornou o identificador do pedido.",
            );
        }

        const { error: providerUpdateError } =
            await supabase
                .from("orders")
                .update({
                    payment_id: pagBankOrder.id,
                })
                .eq("id", order.id);

        if (providerUpdateError) {
            console.error(
                "Erro ao salvar o ID do pedido PagBank:",
                providerUpdateError,
            );

            throw new Error(
                "O pagamento foi criado, mas não foi possível salvar sua referência. Entre em contato com a loja.",
            );
        }

        const payment =
            await updateOrderFromPagBank(
                order.id,
                pagBankOrder,
                total,
            );

        return {
            success: true,
            payment,
        };
    } catch (error) {
        console.error(
            "Erro ao criar pedido ou pagamento:",
            error,
        );

        return {
            success: false,
            error:
                error instanceof Error
                    ? error.message
                    : "Não foi possível iniciar o pagamento.",
        };
    }
}

// Consulta novamente o pagamento existente no PagBank.
export async function checkPayment(
    attemptId: string,
): Promise<ActionResult<{ payment: CheckoutPayment }>> {
    try {
        const supabase = createAdminClient();

        const {
            data: order,
            error: orderError,
        } = await supabase
            .from("orders")
            .select("id, payment_id, total")
            .eq("id", attemptId)
            .maybeSingle();

        if (orderError) {
            console.error(
                "Erro ao localizar pedido:",
                orderError,
            );

            return {
                success: false,
                error:
                    "Não foi possível localizar o pedido.",
            };
        }

        if (!order?.payment_id) {
            return {
                success: false,
                error:
                    "Pagamento não encontrado.",
            };
        }

        const pagBankOrder =
            await pagBankRequest<CheckoutPagBankOrder>(
                `/orders/${encodeURIComponent(
                    order.payment_id,
                )}`,
            );

        const payment =
            await updateOrderFromPagBank(
                order.id,
                pagBankOrder,
                Number(order.total),
            );

        return {
            success: true,
            payment,
        };
    } catch (error) {
        console.error(
            "Erro ao consultar pagamento:",
            error,
        );

        return {
            success: false,
            error:
                error instanceof Error
                    ? error.message
                    : "Não foi possível consultar o pagamento.",
        };
    }
}

// Chama checkPayment() sem criar nova cobrança.
export async function retryPayment(
    attemptId: string,
): Promise<ActionResult<{ payment: CheckoutPayment }>> {
    // A retentativa consulta a mesma cobrança; não cria outra cobrança.
    return checkPayment(attemptId);
}