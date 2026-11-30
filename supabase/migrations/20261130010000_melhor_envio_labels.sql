begin;

create table public.order_shipping_labels (
    order_id uuid primary key references public.orders(id) on delete cascade,
    shipment_id uuid not null,
    environment text not null check (environment in ('sandbox', 'production')),
    generation_requested_at timestamptz,
    unique (environment, shipment_id)
);

alter table public.order_shipping_labels enable row level security;
revoke all on table public.order_shipping_labels from public, anon, authenticated;
grant select, insert, update on table public.order_shipping_labels to service_role;

commit;
