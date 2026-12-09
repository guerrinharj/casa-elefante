begin;

alter table public.orders
    add column shipping_tracking_code text
        check (
            shipping_tracking_code is null
            or (char_length(shipping_tracking_code) between 1 and 80
                and strpos(shipping_tracking_code, chr(10)) = 0
                and strpos(shipping_tracking_code, chr(13)) = 0)
        ),
    add column shipping_customer_message text
        check (char_length(shipping_customer_message) <= 2000);

commit;
