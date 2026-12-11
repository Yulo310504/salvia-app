-- Medidas caseiras (cadastradas pelo consultório) e substituições por equivalência.

-- Medidas caseiras: "1 concha" = 86 g. tenant_id null = medida compartilhada (base global).
create table public.household_measures (
  id         uuid primary key default gen_random_uuid(),
  tenant_id  uuid references public.tenants (id),
  food_id    uuid not null references public.foods (id) on delete cascade,
  label      text not null check (char_length(label) between 1 and 40),
  grams      numeric(6,1) not null check (grams > 0 and grams <= 2000),
  created_at timestamptz not null default now()
);
create unique index household_measures_unique on public.household_measures (coalesce(tenant_id, '00000000-0000-0000-0000-000000000000'::uuid), food_id, lower(label));

-- Como o item aparece para o paciente ("2 conchas"); gramas continuam sendo a referência.
alter table public.meal_items add column if not exists household_label text check (char_length(household_label) <= 60);

-- Substituições de um item da dieta.
create table public.item_substitutions (
  id         uuid primary key default gen_random_uuid(),
  tenant_id  uuid not null references public.tenants (id),
  item_id    uuid not null references public.meal_items (id) on delete cascade,
  food_id    uuid not null references public.foods (id),
  grams      numeric(6,1) not null check (grams > 0 and grams <= 5000),
  basis      text not null default 'kcal' check (basis in ('kcal','carbs','protein','fat')),
  position   int not null default 0,
  unique (item_id, food_id)
);

alter table public.household_measures enable row level security;
alter table public.item_substitutions enable row level security;

create policy hm_read on public.household_measures for select to authenticated
  using (tenant_id is null or tenant_id = private.current_tenant());
create policy hm_write on public.household_measures for insert to authenticated
  with check (tenant_id = private.current_tenant() and private.is_clinician());
create policy hm_delete on public.household_measures for delete to authenticated
  using (tenant_id = private.current_tenant() and private.is_clinician());

create policy clin_select on public.item_substitutions for select to authenticated using (tenant_id = private.current_tenant() and private.is_clinician());
create policy clin_insert on public.item_substitutions for insert to authenticated with check (tenant_id = private.current_tenant() and private.is_clinician());
create policy clin_update on public.item_substitutions for update to authenticated using (tenant_id = private.current_tenant() and private.is_clinician()) with check (tenant_id = private.current_tenant());
create policy clin_delete on public.item_substitutions for delete to authenticated using (tenant_id = private.current_tenant() and private.is_clinician());
-- Paciente vê as substituições do plano ativo.
create policy pat_subs on public.item_substitutions for select to authenticated
  using (item_id in (select i.id from public.meal_items i join public.meals m on m.id = i.meal_id join public.meal_plans p on p.id = m.plan_id
                     where p.patient_id in (select private.my_patient_ids()) and p.status = 'active' and p.deleted_at is null));

-- Sugestões de substitutos: mesmo grupo da TACO, perfil de macros mais parecido
-- (proporção de calorias vindas de proteína, carboidrato e gordura), mesmo preparo (cozido x cru) primeiro.
create or replace function public.suggest_substitutes(p_food uuid, lim int default 6)
returns setof public.foods
language sql stable security invoker set search_path = '' as $$
  with base as (
    select food_group, search_name ~ '(cozid|grelhad|assad|refogad|frit)' as cooked, protein_g * 4 / nullif(protein_g * 4 + carbs_g * 4 + fat_g * 9, 0) as pp,
           carbs_g * 4 / nullif(protein_g * 4 + carbs_g * 4 + fat_g * 9, 0) as pc
    from public.foods where id = p_food
  )
  select f.* from public.foods f, base b
  where f.id <> p_food and f.kcal is not null and f.kcal > 0 and f.food_group is not distinct from b.food_group
  order by case when (f.search_name ~ '(cozid|grelhad|assad|refogad|frit)') = b.cooked then 0 else 1 end,
           abs(coalesce(f.protein_g * 4 / nullif(f.protein_g * 4 + f.carbs_g * 4 + f.fat_g * 9, 0), 0) - coalesce(b.pp, 0))
         + abs(coalesce(f.carbs_g * 4 / nullif(f.protein_g * 4 + f.carbs_g * 4 + f.fat_g * 9, 0), 0) - coalesce(b.pc, 0)),
           f.name
  limit least(greatest(lim, 1), 20)
$$;
grant execute on function public.suggest_substitutes(uuid, int) to authenticated;
