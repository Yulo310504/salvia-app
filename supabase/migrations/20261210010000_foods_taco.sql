-- Campos extras da TACO na tabela de alimentos.
alter table public.foods
  alter column kcal drop not null,
  alter column protein_g drop not null,
  alter column carbs_g drop not null,
  alter column fat_g drop not null,
  add column if not exists taco_number    int,
  add column if not exists food_group     text,
  add column if not exists cholesterol_mg numeric(7,2),
  add column if not exists fiber_g        numeric(6,2),
  add column if not exists calcium_mg     numeric(8,2),
  add column if not exists magnesium_mg   numeric(8,2),
  add column if not exists iron_mg        numeric(7,2),
  add column if not exists sodium_mg      numeric(8,2),
  add column if not exists potassium_mg   numeric(8,2),
  add column if not exists vitamin_c_mg   numeric(7,2);

alter table public.foods
  alter column protein_g type numeric(6,2), alter column carbs_g type numeric(6,2), alter column fat_g type numeric(6,2),
  alter column kcal type numeric(7,2);

-- Permite reimportar a TACO sem duplicar (upsert por número do alimento).
create unique index if not exists foods_source_taco_number on public.foods (source, taco_number) where taco_number is not null;
