begin;

alter table public.order_email_outbox
    drop constraint order_email_outbox_pkey,
    drop constraint order_email_outbox_event_check,
    add column id uuid not null default gen_random_uuid(),
    add column refund_id uuid references public.pagbank_refunds(id) on delete cascade,
    add primary key (id),
    add check (event in ('received', 'paid', 'declined', 'expired', 'cancelled', 'refunded', 'shipped', 'refund_completed')),
    add check ((event = 'refund_completed') = (refund_id is not null));

create unique index order_email_outbox_order_event
    on public.order_email_outbox (order_id, event)
    where refund_id is null;

create unique index order_email_outbox_refund
    on public.order_email_outbox (refund_id)
    where refund_id is not null;

create or replace function public.enqueue_order_emails()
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
        and order_status in ('paid', 'declined', 'expired', 'canceled', 'cancelled', 'refunded')
        -- PagBank confirms the refund in the same transaction after updating the order.
        -- The refund trigger sends the individual amount instead of a second email.
        and (order_status <> 'refunded' or not exists (
            select 1 from public.pagbank_refunds
            where order_id = new.id and status = 'processing'
        )) then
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

create function public.enqueue_refund_email()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
    if new.status = 'completed' and old.status is distinct from 'completed' then
        insert into public.order_email_outbox (order_id, event, refund_id)
        values (new.order_id, 'refund_completed', new.id)
        on conflict do nothing;
    end if;

    return new;
end;
$$;

revoke all on function public.enqueue_refund_email() from public, anon, authenticated;

create trigger enqueue_refund_email
after update of status on public.pagbank_refunds
for each row execute function public.enqueue_refund_email();

create or replace function public.claim_order_emails(p_order_id uuid default null)
returns setof public.order_email_outbox
language sql
set search_path = ''
as $$
    with pending as (
        select id
        from public.order_email_outbox
        where sent_at is null and next_attempt_at <= now()
            and (p_order_id is null or order_id = p_order_id)
        order by next_attempt_at, created_at, id
        for update skip locked
        limit 12
    )
    update public.order_email_outbox as outbox
    set claim_token = gen_random_uuid(), next_attempt_at = now() + interval '5 minutes'
    from pending
    where outbox.id = pending.id
    returning outbox.*;
$$;

commit;
