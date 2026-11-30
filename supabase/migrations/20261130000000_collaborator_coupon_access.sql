begin;

create policy "Collaborators can manage coupons"
    on public.coupons
    for all
    to authenticated
    using (
        exists (
            select 1 from public.profiles
            where id = (select auth.uid()) and role = 'collaborator'
        )
    )
    with check (
        exists (
            select 1 from public.profiles
            where id = (select auth.uid()) and role = 'collaborator'
        )
    );

commit;
