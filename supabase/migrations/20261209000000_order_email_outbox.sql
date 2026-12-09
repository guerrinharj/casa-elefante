begin;

create table public.order_email_outbox (
    order_id uuid not null references public.orders(id) on delete cascade,
    event text not null check (event in ('received', 'paid', 'declined', 'expired', 'cancelled', 'refunded', 'shipped')),
    created_at timestamptz not null default now(),
    next_attempt_at timestamptz not null default now(),
    claim_token uuid,
    payload jsonb,
    send_started_at timestamptz,
    provider_id text,
    sent_at timestamptz,
    primary key (order_id, event)
);

create index order_email_outbox_pending on public.order_email_outbox (next_attempt_at, created_at)
    where sent_at is null;

alter table public.order_email_outbox enable row level security;
revoke all on public.order_email_outbox from public, anon, authenticated;
grant select, update on public.order_email_outbox to service_role;

create function public.enqueue_order_emails()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
    order_status text := new.status::text;
    old_status text;
    old_payment_id text;
    was_shipped boolean;
begin
    if tg_op = 'UPDATE' then
        old_status := old.status::text;
        old_payment_id := old.payment_id;
        was_shipped := old.shipped;
    end if;

    if order_status = 'pending' and new.payment_id is not null and old_payment_id is null then
        insert into public.order_email_outbox (order_id, event) values (new.id, 'received')
        on conflict do nothing;
    end if;

    if order_status is distinct from old_status
        and order_status in ('paid', 'declined', 'expired', 'canceled', 'cancelled', 'refunded') then
        insert into public.order_email_outbox (order_id, event)
        values (new.id, case when order_status = 'canceled' then 'cancelled' else order_status end)
        on conflict do nothing;
    end if;

    if new.shipped is true and was_shipped is distinct from true then
        insert into public.order_email_outbox (order_id, event) values (new.id, 'shipped')
        on conflict do nothing;
    end if;

    return new;
end;
$$;

revoke all on function public.enqueue_order_emails() from public, anon, authenticated;

create trigger enqueue_order_emails
after insert or update of status, payment_id, shipped on public.orders
for each row execute function public.enqueue_order_emails();

create function public.claim_order_emails(p_order_id uuid default null)
returns setof public.order_email_outbox
language sql
set search_path = ''
as $$
    with pending as (
        select order_id, event
        from public.order_email_outbox
        where sent_at is null and next_attempt_at <= now()
            and (p_order_id is null or order_id = p_order_id)
        order by next_attempt_at, created_at, order_id, event
        for update skip locked
        limit 12
    )
    update public.order_email_outbox as outbox
    set claim_token = gen_random_uuid(), next_attempt_at = now() + interval '5 minutes'
    from pending
    where outbox.order_id = pending.order_id and outbox.event = pending.event
    returning outbox.*;
$$;

revoke all on function public.claim_order_emails(uuid) from public, anon, authenticated;
grant execute on function public.claim_order_emails(uuid) to service_role;

commit;
