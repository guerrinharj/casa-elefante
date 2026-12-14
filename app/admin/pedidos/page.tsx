
"use client";
import { logger } from "@/lib/logger";

import Link from "next/link";

import {
    useEffect, useCallback,
    useRef,
    useState,
} from "react";

import {
    OrderCard,
    type Order,
} from "@/components/admin/order-card";

const ORDERS_PER_PAGE = 20;

export default function AdminOrdersPage() {
    const [orders, setOrders] =
        useState<Order[]>([]);

    const [isAdmin, setIsAdmin] = useState(false);

    const [page, setPage] =
        useState(0);

    const [loading, setLoading] =
        useState(true);

    const [hasMore, setHasMore] =
        useState(true);

    const loaderRef =
        useRef<HTMLDivElement | null>(
            null,
        );

    const request = useRef<AbortController | null>(null);
    const loadOrders = useCallback(async (
        pageToLoad: number,
    ) => {
        if (request.current) return;
        const controller = new AbortController();
        request.current = controller;
        setLoading(true);

        try {
            const response =
                await fetch(
                    `/api/admin/orders?page=${pageToLoad}`,
                    { signal: controller.signal },
                );

            if (!response.ok) {
                throw new Error(
                    "Erro ao carregar pedidos.",
                );
            }

            const data =
                await response.json();

            setIsAdmin(data.isAdmin === true);

            const newOrders: Order[] =
                data.orders ?? [];

            setOrders(
                (currentOrders) => {
                    if (
                        pageToLoad === 0
                    ) {
                        return newOrders;
                    }

                    const existingIds =
                        new Set(
                            currentOrders.map(
                                (order) =>
                                    order.id,
                            ),
                        );

                    const uniqueOrders =
                        newOrders.filter(
                            (order) =>
                                !existingIds.has(
                                    order.id,
                                ),
                        );

                    return [
                        ...currentOrders,
                        ...uniqueOrders,
                    ];
                },
            );

            setHasMore(
                newOrders.length ===
                    ORDERS_PER_PAGE,
            );
        } catch (error) {
            if (controller.signal.aborted) return;
            setHasMore(false);
            logger.error(
                "Erro ao carregar pedidos:",
                error,
            );
        } finally {
            if (request.current === controller) {
                request.current = null;
                setLoading(false);
            }
        }
    }, []);

    function handleShippedChange(
        orderId: string,
        shipment: Pick<Order, "shipped" | "shipping_tracking_code" | "shipping_customer_message">,
    ) {
        setOrders((orders) => orders.map((order) =>
            order.id === orderId ? { ...order, ...shipment } : order,
        ));
    }

    useEffect(() => {
        void loadOrders(0);
        return () => {
            request.current?.abort();
            request.current = null;
        };
    }, [loadOrders]);

    useEffect(() => {
        const loader =
            loaderRef.current;

        if (!loader) {
            return;
        }

        const observer =
            new IntersectionObserver(
                (entries) => {
                    const entry =
                        entries[0];

                    if (
                        entry.isIntersecting &&
                        !loading &&
                        hasMore
                    ) {
                        const nextPage =
                            page + 1;

                        setPage(
                            nextPage,
                        );

                        loadOrders(
                            nextPage,
                        );
                    }
                },
                {
                    rootMargin:
                        "300px",
                },
            );

        observer.observe(loader);

        return () => {
            observer.disconnect();
        };
    }, [
        page,
        loading,
        hasMore,
        loadOrders,
    ]);

    return (
        <main className="min-h-screen p-6 md:p-10">
            <div className="mx-auto flex max-w-5xl flex-col gap-8">
                <div className="flex flex-col gap-6 sm:flex-row sm:items-start sm:justify-between">
                    <div>
                        <h1 className="font-october text-5xl uppercase leading-none text-black md:text-6xl">
                            Pedidos
                        </h1>

                        <p className="mt-3 text-sm text-black/70 md:text-base">
                            Gerencie os pedidos da loja.
                        </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-4">
                        <Link
                            href="/admin"
                            className="inline-flex w-fit shrink-0 items-center justify-center rounded-xl border border-black bg-white px-6 py-3 text-xl  leading-none text-black shadow-[-5px_5px_0_0_#000] transition-all duration-200 hover:-translate-y-1 hover:shadow-[-5px_9px_0_0_#000]"
                        >
                            ← Admin
                        </Link>

                        <Link
                            href="/admin/pedidos/enviados"
                            className="inline-flex w-fit shrink-0 items-center justify-center rounded-xl border border-black bg-white px-6 py-3 text-xl  leading-none text-black shadow-[-5px_5px_0_0_#000] transition-all duration-200 hover:-translate-y-1 hover:shadow-[-5px_9px_0_0_#000]"
                        >
                            Ver pedidos enviados
                        </Link>
                    </div>
                </div>

                <div className="border-t border-black/20" />

                {orders.length === 0 &&
                    !loading && (
                        <div className="rounded-xl border border-black bg-white p-6 shadow-[-5px_5px_0_0_#000]">
                            <p className="font-october text-2xl uppercase leading-none text-black">
                                Nenhum pedido encontrado.
                            </p>
                        </div>
                    )}

                <div className="grid gap-6">
                    {orders.map(
                        (order) => (
                            <OrderCard
                                key={order.id}
                                order={order}
                                isAdmin={isAdmin}
                                onShippedChange={
                                    handleShippedChange
                                }
                            />
                        ),
                    )}
                </div>

                {loading && (
                    <div className="py-8 text-center font-october text-xl uppercase leading-none text-black/70">
                        Carregando pedidos...
                    </div>
                )}

                {hasMore && (
                    <div
                        ref={loaderRef}
                        className="h-10"
                    />
                )}

                {!hasMore &&
                    orders.length > 0 && (
                        <div className="py-8 text-center font-october text-xl uppercase leading-none text-black/70">
                            Todos os pedidos foram carregados.
                        </div>
                    )}
            </div>
        </main>
    );
}
