import Link from "next/link";
import { notFound } from "next/navigation";

import { OrderShippingLabel } from "@/components/admin/order-shipping-label";
import { requireStoreStaff } from "@/lib/auth";
import { shipmentUuid } from "@/lib/shipping/melhor-envio-api";
import { createAdminClient } from "@/lib/supabase/admin";

export default async function OrderDetailsPage({ params }: { params: Promise<{ id: string }> }) {
    const { profile } = await requireStoreStaff();
    const { id } = await params;
    if (!shipmentUuid.test(id)) notFound();

    const { data: order, error } = await createAdminClient().from("orders")
        .select("id, customer_name, status, total, created_at").eq("id", id).maybeSingle();
    if (error) throw new Error("Não foi possível consultar o pedido.");
    if (!order) notFound();

    return (
        <div className="mx-auto max-w-4xl space-y-6 px-4 py-8 text-black">
            <Link href="/admin/pedidos" className="underline">Voltar aos pedidos</Link>
            <section className="rounded-xl border border-black bg-white p-5 shadow-[-5px_5px_0_0_#000]">
                <h1 className="font-october text-5xl uppercase leading-none">Pedido</h1>
                <p className="mt-2 break-all text-sm">{order.id}</p>
                <p className="mt-3">{order.customer_name}</p>
                <p>{Number(order.total).toLocaleString("pt-BR", { style: "currency", currency: "BRL" })}</p>
            </section>
            <OrderShippingLabel orderId={order.id} disabled={order.status !== "paid"} canManageInvoice={profile.role === "admin"} defaultOpen />
        </div>
    );
}
