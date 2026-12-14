-- Optional. Review first, then enable NEXT_PUBLIC_CATALOG_FACETS=true at build time.
-- Use the caller's grants and RLS. No dynamic SQL, elevated privileges or user state.
create function public.catalog_facets(p_filters jsonb)
returns jsonb
language sql stable security invoker
set search_path = ''
as $$
with catalog as (
    select p.genre, p.format, p.condition, p.year, p.country, p.pre_order,
        p.stock > 0
        and (coalesce(p_filters->>'availability', '') <> 'ready' or p.pre_order is false)
        and (coalesce(p_filters->>'availability', '') <> 'pre_order' or p.pre_order is true)
        and (coalesce(p_filters->>'genre', '') = '' or p.genre::text = any(string_to_array(p_filters->>'genre', ',')))
        and (coalesce(p_filters->>'format', '') = '' or p.format::text = any(string_to_array(p_filters->>'format', ',')))
        and (coalesce(p_filters->>'country', '') = '' or p.country::text = any(string_to_array(p_filters->>'country', ',')))
        and (coalesce(p_filters->>'condition', '') = '' or p.condition::text = any(string_to_array(p_filters->>'condition', ',')))
        and (coalesce(p_filters->>'year', '') = '' or p.year::text = any(string_to_array(p_filters->>'year', ',')))
        and (coalesce(p_filters->>'pre_order', '') = '' or p.pre_order::text = any(string_to_array(p_filters->>'pre_order', ',')))
        and strpos(lower(coalesce(p.artist, '')), lower(trim(coalesce(p_filters->>'artist', '')))) > 0
        and strpos(lower(coalesce(p.label, '')), lower(trim(coalesce(p_filters->>'label', '')))) > 0
        and (strpos(lower(coalesce(p.name, '')), lower(trim(coalesce(p_filters->>'search', '')))) > 0
          or strpos(lower(coalesce(p.artist, '')), lower(trim(coalesce(p_filters->>'search', '')))) > 0)
        as matches
    from public.products as p
), counts as (
    select f.facet, f.value, count(*) filter (where c.matches) as n
    from catalog c cross join lateral (values
        ('genre', c.genre::text), ('format', c.format::text),
        ('country', c.country::text), ('condition', c.condition::text),
        ('year', c.year::text), ('pre_order', c.pre_order::text)
    ) f(facet,value)
    where nullif(f.value,'') is not null
    group by f.facet, f.value
), facets as (
    select facet, jsonb_object_agg(value, n) as values_by_key from counts group by facet
)
select coalesce(jsonb_object_agg(facet, values_by_key), '{}'::jsonb) from facets;
$$;

revoke all on function public.catalog_facets(jsonb) from public;
grant execute on function public.catalog_facets(jsonb) to anon, authenticated;
