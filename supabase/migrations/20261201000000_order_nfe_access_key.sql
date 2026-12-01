begin;

alter table public.orders
    add column if not exists nfe_access_key text;

commit;
