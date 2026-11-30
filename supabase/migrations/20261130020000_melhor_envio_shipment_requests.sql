begin;

create table public.order_shipping_requests (
    order_id uuid primary key references public.orders(id) on delete cascade,
    environment text not null check (environment in ('sandbox', 'production')),
    service_id integer not null check (service_id > 0),
    origin_postal_code text not null check (origin_postal_code ~ '^[0-9]{8}$'),
    customer_document text not null check (customer_document ~ '^([0-9]{11}|[0-9]{14})$'),
    customer_phone text not null check (customer_phone ~ '^[0-9]{10,11}$'),
    volumes jsonb not null check (jsonb_typeof(volumes) = 'array'),
    creating boolean not null default false,
    shipment_id uuid
);

alter table public.order_shipping_requests enable row level security;
revoke all on table public.order_shipping_requests from public, anon, authenticated;
grant select, insert, update on table public.order_shipping_requests to service_role;

commit;
