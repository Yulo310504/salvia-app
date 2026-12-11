-- Busca de alimentos sem diferenciar acento ("feijao" encontra "Feijão").
create schema if not exists extensions;
create extension if not exists unaccent with schema extensions;
grant usage on schema extensions to authenticated;

alter table public.foods add column if not exists search_name text;

create or replace function private.foods_search_name() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.search_name := lower(extensions.unaccent(new.name));
  return new;
end $$;

drop trigger if exists foods_search_name on public.foods;
create trigger foods_search_name before insert or update of name on public.foods
  for each row execute function private.foods_search_name();

update public.foods set search_name = lower(extensions.unaccent(name)) where search_name is null;
create index if not exists foods_search_name_idx on public.foods (search_name text_pattern_ops);

-- Todas as palavras precisam aparecer, em qualquer ordem. Quem começa com a 1ª palavra vem antes.
-- security invoker: respeita o RLS (base global + alimentos próprios do consultório).
create or replace function public.search_foods(q text, lim int default 20)
returns setof public.foods
language sql stable security invoker set search_path = '' as $$
  with words as (
    select w from unnest(string_to_array(lower(extensions.unaccent(coalesce(q, ''))), ' ')) as w where w <> ''
  )
  select f.* from public.foods f
  where not exists (select 1 from words where f.search_name not like '%' || words.w || '%')
  order by (f.search_name like (select w from words limit 1) || '%') desc, length(f.name), f.name
  limit least(greatest(lim, 1), 50)
$$;
grant execute on function public.search_foods(text, int) to authenticated;
