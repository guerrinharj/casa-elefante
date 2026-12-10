begin;

alter table public.order_shipping_labels
    add column provider_status text,
    add column tracking_code text,
    add column carrier_name text,
    add column service_name text,
    add column quoted_cost_cents integer check (quoted_cost_cents >= 0),
    add column purchased_cost_cents integer check (purchased_cost_cents >= 0),
    add column purchase_requested_at timestamptz,
    add column provider_paid_at timestamptz,
    add column provider_generated_at timestamptz,
    add column provider_checked_at timestamptz;

commit;
