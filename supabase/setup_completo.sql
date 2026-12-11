-- =====================================================================
-- Sálvia · instalação completa do banco (gerado a partir de supabase/migrations + seed.sql + demo.sql)
-- Cole tudo no SQL Editor do Supabase e clique em Run. Rode uma única vez, num projeto novo.
-- =====================================================================

-- >>> supabase/migrations/20261210000000_init.sql
-- =====================================================================
-- Sálvia · esquema inicial (multi-tenant white-label para nutricionistas)
-- Cada nutricionista é um "tenant". Toda tabela clínica tem tenant_id e
-- Row Level Security: nenhum nutricionista vê dados de outro.
-- Dados clínicos não são apagados de verdade: usam deleted_at/archived_at
-- (guarda obrigatória do prontuário). O audit_log registra cada alteração.
-- =====================================================================

create extension if not exists pgcrypto;

create schema if not exists private;
grant usage on schema private to authenticated;

-- ---------------------------------------------------------------------
-- Tenants e perfis
-- ---------------------------------------------------------------------
create table public.tenants (
  id          uuid primary key default gen_random_uuid(),
  slug        text not null unique check (slug ~ '^[a-z0-9-]{3,40}$'),
  name        text not null,
  theme       jsonb not null default '{"primary":"#3b6a50","accent":"#c2560f","font":"manrope","appName":null,"logoPath":null}',
  modules     jsonb not null default '{"ranking":true,"bio":true,"compras":true,"dicas":true,"ia":false}',
  plan        text not null default 'essencial' check (plan in ('essencial','profissional','premium')),
  status      text not null default 'active' check (status in ('active','suspended')),
  created_at  timestamptz not null default now()
);

create table public.profiles (
  id          uuid primary key references auth.users (id) on delete cascade,
  tenant_id   uuid references public.tenants (id) on delete restrict,
  role        text not null check (role in ('admin','nutri','staff','patient')),
  full_name   text not null,
  professional_id text,                 -- CRN
  avatar      jsonb not null default '{"palette":"sage","hair":"long"}',
  created_at  timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- Funções auxiliares (schema privado, usadas pelas políticas)
-- ---------------------------------------------------------------------
create or replace function private.current_tenant() returns uuid
language sql stable security definer set search_path = '' as $$
  select tenant_id from public.profiles where id = auth.uid()
$$;

create or replace function private.is_clinician() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles where id = auth.uid() and role in ('nutri','staff'))
$$;


-- ---------------------------------------------------------------------
-- Pacientes e prontuário
-- ---------------------------------------------------------------------
create table public.patients (
  id            uuid primary key default gen_random_uuid(),
  tenant_id     uuid not null references public.tenants (id),
  user_id       uuid references auth.users (id) on delete set null,
  full_name     text not null,
  birth_date    date,
  sex           text,
  phone         text,
  email         text,
  occupation    text,
  goal          text,
  city          text,
  avatar        jsonb not null default '{"palette":"peach","hair":"bun"}',
  consent_at    timestamptz,
  consent_version text,
  archived_at   timestamptz,          -- "excluir prontuário" = arquivar + revogar acesso
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index on public.patients (tenant_id, archived_at);
create unique index patients_user_unique on public.patients (tenant_id, user_id) where user_id is not null;

create or replace function private.my_patient_ids() returns setof uuid
language sql stable security definer set search_path = '' as $$
  select id from public.patients where user_id = auth.uid() and archived_at is null
$$;

-- Anamnese: só INSERT (cada salvamento vira uma versão; a última é a vigente)
create table public.anamneses (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references public.tenants (id),
  patient_id  uuid not null references public.patients (id),
  data        jsonb not null,
  created_by  uuid references auth.users (id) default auth.uid(),
  created_at  timestamptz not null default now()
);
create index on public.anamneses (patient_id, created_at desc);

-- Diagnóstico nutricional (formato PES)
create table public.diagnoses (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references public.tenants (id),
  patient_id  uuid not null references public.patients (id),
  problem     text not null,
  etiology    text not null,
  signs       text not null,
  created_by  uuid references auth.users (id) default auth.uid(),
  created_at  timestamptz not null default now(),
  deleted_at  timestamptz
);

create table public.assessments (
  id              uuid primary key default gen_random_uuid(),
  tenant_id       uuid not null references public.tenants (id),
  patient_id      uuid not null references public.patients (id),
  assessed_on     date not null default current_date,
  weight_kg       numeric(5,2) check (weight_kg between 1 and 400),
  height_cm       numeric(5,1) check (height_cm between 30 and 250),
  waist_cm        numeric(5,1),
  hip_cm          numeric(5,1),
  body_fat_pct    numeric(4,1) check (body_fat_pct between 0 and 80),
  muscle_mass_kg  numeric(5,2),
  water_pct       numeric(4,1),
  notes           text,
  created_by      uuid references auth.users (id) default auth.uid(),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  deleted_at      timestamptz
);
create index on public.assessments (patient_id, assessed_on desc);

-- ---------------------------------------------------------------------
-- Alimentos e dietas
-- ---------------------------------------------------------------------
create table public.foods (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid references public.tenants (id),  -- null = base global (TACO/TBCA)
  name        text not null,
  source      text not null default 'proprio' check (source in ('TACO','TBCA','proprio')),
  household   text,
  kcal        numeric(6,1) not null,
  protein_g   numeric(5,1) not null default 0,
  carbs_g     numeric(5,1) not null default 0,
  fat_g       numeric(5,1) not null default 0
);
create index foods_name_idx on public.foods using gin (to_tsvector('portuguese', name));

create table public.meal_plans (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references public.tenants (id),
  patient_id  uuid references public.patients (id),   -- null = modelo reutilizável
  name        text not null,
  status      text not null default 'draft' check (status in ('draft','active','archived')),
  starts_on   date,
  ends_on     date,
  kcal_target numeric(6,0),
  protein_target_g numeric(5,0),
  carbs_target_g   numeric(5,0),
  fat_target_g     numeric(5,0),
  created_at  timestamptz not null default now(),
  deleted_at  timestamptz
);
create unique index one_active_plan on public.meal_plans (patient_id) where status = 'active' and deleted_at is null;

create table public.meals (
  id         uuid primary key default gen_random_uuid(),
  tenant_id  uuid not null references public.tenants (id),
  plan_id    uuid not null references public.meal_plans (id) on delete cascade,
  name       text not null,
  time_label text,
  position   int not null default 0
);

create table public.meal_items (
  id         uuid primary key default gen_random_uuid(),
  tenant_id  uuid not null references public.tenants (id),
  meal_id    uuid not null references public.meals (id) on delete cascade,
  food_id    uuid not null references public.foods (id),
  grams      numeric(6,1) not null check (grams > 0),
  position   int not null default 0
);

-- ---------------------------------------------------------------------
-- Engajamento: checklist, pontos, pré-consulta, documentos, chat, esporro
-- ---------------------------------------------------------------------
create table public.checklist_items (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references public.tenants (id),
  patient_id  uuid not null references public.patients (id),
  label       text not null,
  xp          int not null default 20,
  active      boolean not null default true
);

create table public.checklist_logs (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references public.tenants (id),
  item_id     uuid not null references public.checklist_items (id) on delete cascade,
  patient_id  uuid not null references public.patients (id),
  day         date not null default current_date,
  unique (item_id, day)
);

-- Pontos só por hábitos: o tipo de evento é limitado.
create table public.points (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references public.tenants (id),
  patient_id  uuid not null references public.patients (id),
  event       text not null check (event in ('checklist','agua','registro','consulta','pre_consulta')),
  points      int not null check (points between 0 and 500),
  created_at  timestamptz not null default now()
);

create table public.form_templates (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references public.tenants (id),
  title       text not null,
  questions   jsonb not null,  -- [{id, type: chips|scale|text, text, options?}]
  created_at  timestamptz not null default now()
);

create table public.form_requests (
  id           uuid primary key default gen_random_uuid(),
  tenant_id    uuid not null references public.tenants (id),
  patient_id   uuid not null references public.patients (id),
  template_id  uuid not null references public.form_templates (id),
  title        text not null,
  sent_at      timestamptz not null default now(),
  answered_at  timestamptz,
  answers      jsonb          -- [{q, a}] gravado como foi perguntado
);

create table public.documents (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references public.tenants (id),
  patient_id  uuid not null references public.patients (id),
  category    text not null check (category in ('Exame','Laudo','Receita','Outro')),
  file_path   text not null,
  file_name   text not null,
  size_bytes  bigint not null,
  uploaded_by uuid references auth.users (id) default auth.uid(),
  created_at  timestamptz not null default now(),
  deleted_at  timestamptz
);

create table public.messages (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references public.tenants (id),
  patient_id  uuid not null references public.patients (id),
  sender_id   uuid not null references auth.users (id) default auth.uid(),
  body        text,
  attachment_path text,
  read_at     timestamptz,
  created_at  timestamptz not null default now()
);
create index on public.messages (patient_id, created_at);

-- Esporro do nutri: cobra hábitos, nunca peso ou corpo (bloqueado no banco também).
create table public.esporros (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references public.tenants (id),
  patient_id  uuid not null references public.patients (id),
  tone        text not null check (tone in ('leve','firme','sem_filtro')),
  body        text not null check (char_length(body) between 4 and 500
                                   and body !~* '(peso|gord[ao]|\mkg\M|quilo|barriga|corpo|obes|magr)'),
  push        boolean not null default true,
  created_by  uuid references auth.users (id) default auth.uid(),
  created_at  timestamptz not null default now(),
  read_at     timestamptz,
  deleted_at  timestamptz
);

-- ---------------------------------------------------------------------
-- Auditoria
-- ---------------------------------------------------------------------
create table public.audit_log (
  id          bigint generated always as identity primary key,
  tenant_id   uuid,
  actor_id    uuid default auth.uid(),
  action      text not null,          -- INSERT | UPDATE | DELETE | VIEW
  table_name  text not null,
  record_id   uuid,
  at          timestamptz not null default now(),
  meta        jsonb
);
create index on public.audit_log (tenant_id, at desc);

create or replace function private.audit() returns trigger
language plpgsql security definer set search_path = '' as $$
declare r record;
begin
  r := coalesce(new, old);
  insert into public.audit_log (tenant_id, action, table_name, record_id)
  values (r.tenant_id, tg_op, tg_table_name, r.id);
  return coalesce(new, old);
end $$;

do $$
declare t text;
begin
  foreach t in array array['patients','anamneses','diagnoses','assessments','meal_plans','documents','esporros','form_requests']
  loop
    execute format('create trigger audit_%1$s after insert or update or delete on public.%1$I for each row execute function private.audit()', t);
  end loop;
end $$;

-- Registro de leitura do prontuário (chamado pela tela do prontuário).
create or replace function public.log_record_view(p_patient uuid) returns void
language sql security definer set search_path = '' as $$
  insert into public.audit_log (tenant_id, action, table_name, record_id)
  select tenant_id, 'VIEW', 'patients', id from public.patients
  where id = p_patient and tenant_id = private.current_tenant();
$$;

create or replace function private.touch() returns trigger language plpgsql as $$
begin new.updated_at := now(); return new; end $$;
create trigger touch_patients before update on public.patients for each row execute function private.touch();
create trigger touch_assessments before update on public.assessments for each row execute function private.touch();

-- ---------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------
alter table public.tenants         enable row level security;
alter table public.profiles        enable row level security;
alter table public.patients        enable row level security;
alter table public.anamneses       enable row level security;
alter table public.diagnoses       enable row level security;
alter table public.assessments     enable row level security;
alter table public.foods           enable row level security;
alter table public.meal_plans      enable row level security;
alter table public.meals           enable row level security;
alter table public.meal_items      enable row level security;
alter table public.checklist_items enable row level security;
alter table public.checklist_logs  enable row level security;
alter table public.points          enable row level security;
alter table public.form_templates  enable row level security;
alter table public.form_requests   enable row level security;
alter table public.documents       enable row level security;
alter table public.messages        enable row level security;
alter table public.esporros        enable row level security;
alter table public.audit_log       enable row level security;

-- Tenant: todos do tenant leem (o app do paciente precisa do tema); só o nutri altera.
create policy tenant_read on public.tenants for select to authenticated
  using (id = private.current_tenant());
create policy tenant_update on public.tenants for update to authenticated
  using (id = private.current_tenant() and exists (select 1 from public.profiles where id = auth.uid() and role = 'nutri'))
  with check (id = private.current_tenant());

-- Perfis: cada um lê o próprio; clínicos leem os do seu tenant.
create policy profile_self on public.profiles for select to authenticated
  using (id = auth.uid() or (tenant_id = private.current_tenant() and private.is_clinician()));
create policy profile_self_update on public.profiles for update to authenticated
  using (id = auth.uid()) with check (id = auth.uid() and role = (select role from public.profiles where id = auth.uid()));

-- Clínicos: leitura e escrita em tudo do próprio tenant (sem DELETE nas tabelas clínicas).
do $$
declare t text;
begin
  foreach t in array array['patients','anamneses','diagnoses','assessments','meal_plans','meals','meal_items',
                           'checklist_items','checklist_logs','points','form_templates','form_requests',
                           'documents','messages','esporros']
  loop
    execute format('create policy clin_select on public.%I for select to authenticated using (tenant_id = private.current_tenant() and private.is_clinician())', t);
    execute format('create policy clin_insert on public.%I for insert to authenticated with check (tenant_id = private.current_tenant() and private.is_clinician())', t);
    if t <> 'anamneses' then  -- anamnese é só inserção (versionada)
      execute format('create policy clin_update on public.%I for update to authenticated using (tenant_id = private.current_tenant() and private.is_clinician()) with check (tenant_id = private.current_tenant())', t);
    end if;
  end loop;
end $$;
-- Itens de dieta podem ser removidos de verdade (não são registro clínico).
create policy clin_delete on public.meal_items for delete to authenticated using (tenant_id = private.current_tenant() and private.is_clinician());
create policy clin_delete on public.meals for delete to authenticated using (tenant_id = private.current_tenant() and private.is_clinician());

-- Paciente: lê só o que é dele (e não arquivado).
create policy pat_self on public.patients for select to authenticated using (id in (select private.my_patient_ids()));
do $$
declare t text;
begin
  foreach t in array array['assessments','meal_plans','checklist_items','checklist_logs','points','form_requests','documents','messages','esporros']
  loop
    execute format('create policy pat_select on public.%I for select to authenticated using (patient_id in (select private.my_patient_ids()) %s)',
      t, case when t in ('assessments','meal_plans','documents','esporros') then 'and deleted_at is null' else '' end);
  end loop;
end $$;
create policy pat_meals on public.meals for select to authenticated
  using (plan_id in (select id from public.meal_plans where patient_id in (select private.my_patient_ids()) and status = 'active' and deleted_at is null));
create policy pat_meal_items on public.meal_items for select to authenticated
  using (meal_id in (select m.id from public.meals m join public.meal_plans p on p.id = m.plan_id
                     where p.patient_id in (select private.my_patient_ids()) and p.status = 'active' and p.deleted_at is null));

-- Paciente: o que ele pode escrever.
create policy pat_checklist on public.checklist_logs for insert to authenticated with check (patient_id in (select private.my_patient_ids()));
create policy pat_uncheck on public.checklist_logs for delete to authenticated using (patient_id in (select private.my_patient_ids()));
create policy pat_msg on public.messages for insert to authenticated with check (patient_id in (select private.my_patient_ids()) and sender_id = auth.uid());
create policy pat_doc on public.documents for insert to authenticated with check (patient_id in (select private.my_patient_ids()));
create policy pat_answer on public.form_requests for update to authenticated
  using (patient_id in (select private.my_patient_ids()) and answered_at is null)
  with check (patient_id in (select private.my_patient_ids()));
create policy pat_esporro_read on public.esporros for update to authenticated
  using (patient_id in (select private.my_patient_ids()))
  with check (patient_id in (select private.my_patient_ids()));

-- Alimentos: base global para todos; alimentos próprios só do tenant.
create policy foods_read on public.foods for select to authenticated using (tenant_id is null or tenant_id = private.current_tenant());
create policy foods_write on public.foods for insert to authenticated with check (tenant_id = private.current_tenant() and private.is_clinician());

-- Auditoria: só o nutri do tenant lê; ninguém altera pela API.
create policy audit_read on public.audit_log for select to authenticated
  using (tenant_id = private.current_tenant() and exists (select 1 from public.profiles where id = auth.uid() and role = 'nutri'));

-- Paciente só altera o read_at do esporro e as respostas do formulário (colunas limitadas).
revoke update on public.esporros from authenticated;
grant update (read_at, deleted_at) on public.esporros to authenticated;
revoke update on public.form_requests from authenticated;
grant update (answered_at, answers) on public.form_requests to authenticated;

-- ---------------------------------------------------------------------
-- Storage: bucket privado de documentos. Caminho: <tenant_id>/<patient_id>/<arquivo>
-- ---------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit)
values ('documents', 'documents', false, 20971520)
on conflict (id) do nothing;

create policy docs_clin on storage.objects for all to authenticated
  using (bucket_id = 'documents' and (storage.foldername(name))[1] = private.current_tenant()::text and private.is_clinician())
  with check (bucket_id = 'documents' and (storage.foldername(name))[1] = private.current_tenant()::text and private.is_clinician());
create policy docs_patient_read on storage.objects for select to authenticated
  using (bucket_id = 'documents' and ((storage.foldername(name))[2])::uuid in (select private.my_patient_ids()));
create policy docs_patient_upload on storage.objects for insert to authenticated
  with check (bucket_id = 'documents' and ((storage.foldername(name))[2])::uuid in (select private.my_patient_ids()));

-- ---------------------------------------------------------------------
-- Criação de um novo nutricionista-cliente (rodar como service role / SQL editor)
-- ---------------------------------------------------------------------
create or replace function private.bootstrap_tenant(p_slug text, p_name text, p_user uuid, p_full_name text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare t uuid;
begin
  insert into public.tenants (slug, name) values (p_slug, p_name) returning id into t;
  insert into public.profiles (id, tenant_id, role, full_name) values (p_user, t, 'nutri', p_full_name);
  return t;
end $$;
revoke all on function private.bootstrap_tenant(text, text, uuid, text) from public, authenticated;

-- >>> supabase/migrations/20261210010000_foods_taco.sql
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

-- >>> supabase/migrations/20261210020000_food_search.sql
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

-- >>> supabase/migrations/20261210030000_measures_substitutions.sql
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

-- >>> supabase/migrations/20261210040000_patient_app.sql
-- App do paciente: vínculo da conta, consentimento LGPD, leitura de formulários e chat em tempo real.

-- O paciente entra com o mesmo e-mail que o nutricionista cadastrou. Na primeira vez,
-- esta função liga a conta ao cadastro e cria o perfil de paciente.
-- Segurança: só vincula ao e-mail confirmado da própria sessão, e só cadastros ainda sem conta.
create or replace function public.claim_patient() returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_email text;
  v_patient public.patients%rowtype;
begin
  if v_uid is null then return null; end if;
  select id into v_patient.id from public.patients where user_id = v_uid and archived_at is null limit 1;
  if found then return v_patient.id; end if;
  if exists (select 1 from public.profiles where id = v_uid and role <> 'patient') then return null; end if;

  select email into v_email from auth.users where id = v_uid;
  if v_email is null then return null; end if;

  select * into v_patient from public.patients
  where lower(email) = lower(v_email) and user_id is null and archived_at is null
  order by created_at limit 1;
  if not found then return null; end if;

  update public.patients set user_id = v_uid where id = v_patient.id;
  insert into public.profiles (id, tenant_id, role, full_name, avatar)
  values (v_uid, v_patient.tenant_id, 'patient', v_patient.full_name, v_patient.avatar)
  on conflict (id) do nothing;
  return v_patient.id;
end $$;
revoke all on function public.claim_patient() from public, anon;
grant execute on function public.claim_patient() to authenticated;

-- Consentimento LGPD (registra data e versão do termo).
create or replace function public.accept_consent(p_version text) returns void
language sql security definer set search_path = '' as $$
  update public.patients set consent_at = now(), consent_version = left(p_version, 20)
  where user_id = auth.uid() and archived_at is null;
$$;
revoke all on function public.accept_consent(text) from public, anon;
grant execute on function public.accept_consent(text) to authenticated;

-- Paciente lê as perguntas dos formulários que recebeu.
create policy pat_templates on public.form_templates for select to authenticated
  using (id in (select template_id from public.form_requests where patient_id in (select private.my_patient_ids())));

-- Paciente vê o perfil do nutricionista do consultório (nome e avatar no chat).
create policy profile_my_nutri on public.profiles for select to authenticated
  using (role in ('nutri','staff') and tenant_id = private.current_tenant());

-- Chat em tempo real (o Realtime respeita o RLS).
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.messages;
  end if;
end $$;

-- >>> supabase/migrations/20261210050000_push_uploads.sql
-- Notificações push (Web Push) e anexos do paciente.

create table public.push_subscriptions (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references public.tenants (id),
  patient_id  uuid not null references public.patients (id) on delete cascade,
  user_id     uuid not null references auth.users (id) on delete cascade default auth.uid(),
  endpoint    text not null unique check (endpoint ~ '^https://'),
  p256dh      text not null,
  auth        text not null,
  created_at  timestamptz not null default now(),
  last_sent_at timestamptz
);
alter table public.push_subscriptions enable row level security;

-- Paciente cadastra e remove os próprios aparelhos.
create policy push_own_insert on public.push_subscriptions for insert to authenticated
  with check (user_id = auth.uid() and patient_id in (select private.my_patient_ids()));
create policy push_own_select on public.push_subscriptions for select to authenticated using (user_id = auth.uid());
create policy push_own_update on public.push_subscriptions for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid() and patient_id in (select private.my_patient_ids()));
create policy push_own_delete on public.push_subscriptions for delete to authenticated using (user_id = auth.uid());
-- O consultório lê as assinaturas dos seus pacientes para enviar avisos (esporro, mensagem).
create policy push_clin_select on public.push_subscriptions for select to authenticated
  using (tenant_id = private.current_tenant() and private.is_clinician());
-- Assinatura que expirou no navegador é apagada no envio.
create policy push_clin_delete on public.push_subscriptions for delete to authenticated
  using (tenant_id = private.current_tenant() and private.is_clinician());

-- Mensagem pode ser só uma foto.
alter table public.messages drop constraint if exists messages_has_content;
alter table public.messages add constraint messages_has_content check (coalesce(char_length(body), 0) > 0 or attachment_path is not null);

-- >>> supabase/migrations/20261210060000_diary_agenda_logo.sql
-- Diário alimentar, água, agenda de consultas, logo do consultório e avisos para a equipe.

-- ---------- Diário alimentar ----------
create table public.food_diary (
  id            uuid primary key default gen_random_uuid(),
  tenant_id     uuid not null references public.tenants (id),
  patient_id    uuid not null references public.patients (id),
  day           date not null,
  meal_name     text check (char_length(meal_name) <= 40),
  photo_path    text,
  note          text check (char_length(note) <= 500),
  nutri_comment text check (char_length(nutri_comment) <= 500),
  commented_at  timestamptz,
  created_at    timestamptz not null default now(),
  check (photo_path is not null or coalesce(char_length(note), 0) > 0)
);
create index on public.food_diary (patient_id, day desc);

create table public.water_logs (
  id         uuid primary key default gen_random_uuid(),
  tenant_id  uuid not null references public.tenants (id),
  patient_id uuid not null references public.patients (id),
  day        date not null,
  ml         int not null check (ml between 50 and 2000),
  created_at timestamptz not null default now()
);
create index on public.water_logs (patient_id, day);

alter table public.patients add column if not exists water_goal_ml int not null default 2000 check (water_goal_ml between 500 and 6000);

alter table public.food_diary enable row level security;
alter table public.water_logs enable row level security;

create policy clin_select on public.food_diary for select to authenticated using (tenant_id = private.current_tenant() and private.is_clinician());
create policy clin_update on public.food_diary for update to authenticated using (tenant_id = private.current_tenant() and private.is_clinician()) with check (tenant_id = private.current_tenant());
create policy pat_select on public.food_diary for select to authenticated using (patient_id in (select private.my_patient_ids()));
create policy pat_insert on public.food_diary for insert to authenticated
  with check (patient_id in (select private.my_patient_ids()) and nutri_comment is null and commented_at is null);
create policy pat_delete on public.food_diary for delete to authenticated using (patient_id in (select private.my_patient_ids()));

create policy clin_select on public.water_logs for select to authenticated using (tenant_id = private.current_tenant() and private.is_clinician());
create policy pat_select on public.water_logs for select to authenticated using (patient_id in (select private.my_patient_ids()));
create policy pat_insert on public.water_logs for insert to authenticated with check (patient_id in (select private.my_patient_ids()));
create policy pat_delete on public.water_logs for delete to authenticated using (patient_id in (select private.my_patient_ids()));

-- ---------- Agenda ----------
create table public.appointments (
  id           uuid primary key default gen_random_uuid(),
  tenant_id    uuid not null references public.tenants (id),
  patient_id   uuid not null references public.patients (id),
  starts_at    timestamptz not null,
  duration_min int not null default 60 check (duration_min between 10 and 240),
  kind         text not null default 'retorno' check (kind in ('primeira','retorno','online','bioimpedancia')),
  location     text check (char_length(location) <= 120),
  notes        text check (char_length(notes) <= 500),
  status       text not null default 'agendada' check (status in ('agendada','confirmada','cancelada','realizada')),
  reminded_at  timestamptz,
  created_at   timestamptz not null default now()
);
create index on public.appointments (tenant_id, starts_at);
alter table public.appointments enable row level security;
create policy clin_all on public.appointments for all to authenticated
  using (tenant_id = private.current_tenant() and private.is_clinician())
  with check (tenant_id = private.current_tenant() and private.is_clinician());
create policy pat_select on public.appointments for select to authenticated using (patient_id in (select private.my_patient_ids()));

-- Paciente só confirma ou avisa que não vai (e só consultas futuras ainda abertas).
create or replace function public.respond_appointment(p_id uuid, p_confirm boolean) returns text
language sql security definer set search_path = '' as $$
  update public.appointments set status = case when p_confirm then 'confirmada' else 'cancelada' end
  where id = p_id and patient_id in (select private.my_patient_ids())
    and status in ('agendada','confirmada') and starts_at > now()
  returning status;
$$;
revoke all on function public.respond_appointment(uuid, boolean) from public, anon;
grant execute on function public.respond_appointment(uuid, boolean) to authenticated;

-- ---------- Logo (bucket público: o logo aparece no ícone do app) ----------
insert into storage.buckets (id, name, public, file_size_limit)
values ('branding', 'branding', true, 2097152)
on conflict (id) do nothing;
create policy branding_write on storage.objects for insert to authenticated
  with check (bucket_id = 'branding' and (storage.foldername(name))[1] = private.current_tenant()::text
              and exists (select 1 from public.profiles where id = auth.uid() and role = 'nutri'));
create policy branding_delete on storage.objects for delete to authenticated
  using (bucket_id = 'branding' and (storage.foldername(name))[1] = private.current_tenant()::text
         and exists (select 1 from public.profiles where id = auth.uid() and role = 'nutri'));

-- ---------- Avisos para a equipe (nutricionista) ----------
create table public.staff_push_subscriptions (
  id         uuid primary key default gen_random_uuid(),
  tenant_id  uuid not null references public.tenants (id),
  user_id    uuid not null references auth.users (id) on delete cascade default auth.uid(),
  endpoint   text not null unique check (endpoint ~ '^https://'),
  p256dh     text not null,
  auth       text not null,
  created_at timestamptz not null default now()
);
alter table public.staff_push_subscriptions enable row level security;
-- Só o próprio usuário vê e gerencia; o envio usa a chave de serviço no servidor.
create policy staff_push_own on public.staff_push_subscriptions for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid() and tenant_id = private.current_tenant() and private.is_clinician());

-- >>> supabase/seed.sql
-- Tabela Brasileira de Composição de Alimentos (TACO), 4ª edição revisada e ampliada.
-- NEPA/UNICAMP, Campinas, 2011. Reprodução permitida com citação da fonte. Valores por 100 g.
-- 597 alimentos. Gerado por scripts/taco_to_sql.py. "Tr" e "NA" = 0; "*" e vazio = NULL.
-- AVISO: 75 Agrião, cru: energia 16.58 kcal x 22 pela soma dos macros (conferir)
-- AVISO: 78 Alface, crespa, crua: energia 10.68 kcal x 14 pela soma dos macros (conferir)
-- AVISO: 79 Alface, lisa, crua: energia 13.82 kcal x 18 pela soma dos macros (conferir)
-- AVISO: 101 Brócolis, cru: energia 25.5 kcal x 33 pela soma dos macros (conferir)
-- AVISO: 119 Espinafre, Nova Zelândia, cru: energia 16.1 kcal x 20 pela soma dos macros (conferir)
-- AVISO: 125 Feijão, broto, cru: energia 38.72 kcal x 49 pela soma dos macros (conferir)
-- AVISO: 135 Mostarda, folha, crua: energia 18.11 kcal x 23 pela soma dos macros (conferir)
-- AVISO: 152 Rúcula, crua: energia 13.13 kcal x 17 pela soma dos macros (conferir)
-- AVISO: 218 Limão, cravo, suco: energia 14.1 kcal x 22 pela soma dos macros (conferir)
-- AVISO: 219 Limão, galego, suco: energia 22.23 kcal x 32 pela soma dos macros (conferir)
-- AVISO: 220 Limão, tahiti, cru: energia 31.82 kcal x 49 pela soma dos macros (conferir)
-- AVISO: 450 Iogurte, sabor abacaxi: sem kcal, protein_g, carbs_g, fat_g (importado com NULL)
-- AVISO: 457 Leite, de vaca, desnatado, UHT: sem kcal, protein_g, carbs_g, fat_g (importado com NULL)
-- AVISO: 458 Leite, de vaca, integral: sem kcal, protein_g, carbs_g, fat_g (importado com NULL)
-- AVISO: 472 Cana, aguardente: sem protein_g, carbs_g, fat_g (importado com NULL)
-- AVISO: 474 Cerveja, pilsen: energia 40.72 kcal x 16 pela soma dos macros (conferir)
-- AVISO: 513 Fermento em pó, químico: energia 89.72 kcal x 178 pela soma dos macros (conferir)
-- AVISO: 514 Fermento, biológico, levedura, tablete: energia 89.79 kcal x 112 pela soma dos macros (conferir)
-- AVISO: 591 Coco, verde, cru: sem kcal, protein_g, carbs_g, fat_g (importado com NULL)

-- Remove a amostra antiga (só o que não está em nenhuma dieta).
delete from public.foods f where f.tenant_id is null and f.taco_number is null
  and not exists (select 1 from public.meal_items m where m.food_id = f.id);

insert into public.foods (tenant_id, source, taco_number, food_group, name, kcal, protein_g, fat_g, cholesterol_mg, carbs_g, fiber_g, calcium_mg, magnesium_mg, iron_mg, sodium_mg, potassium_mg, vitamin_c_mg) values
(null, 'TACO', 1, 'Cereais e derivados', 'Arroz, integral, cozido', 123.53, 2.59, 1.0, 0.0, 25.81, 2.75, 5.2, 58.7, 0.26, 1.24, 75.15, null),
(null, 'TACO', 2, 'Cereais e derivados', 'Arroz, integral, cru', 359.68, 7.32, 1.86, 0.0, 77.45, 4.82, 7.82, 109.71, 0.95, 1.65, 173.34, null),
(null, 'TACO', 3, 'Cereais e derivados', 'Arroz, tipo 1, cozido', 128.26, 2.52, 0.23, 0.0, 28.06, 1.56, 3.54, 2.25, 0.08, 1.2, 14.67, null),
(null, 'TACO', 4, 'Cereais e derivados', 'Arroz, tipo 1, cru', 357.79, 7.16, 0.34, 0.0, 78.76, 1.64, 4.41, 30.38, 0.68, 1.02, 62.5, null),
(null, 'TACO', 5, 'Cereais e derivados', 'Arroz, tipo 2, cozido', 130.12, 2.57, 0.36, 0.0, 28.19, 1.07, 3.33, 6.05, 0.05, 1.96, 20.2, null),
(null, 'TACO', 6, 'Cereais e derivados', 'Arroz, tipo 2, cru', 358.12, 7.24, 0.28, 0.0, 78.88, 1.72, 4.83, 29.24, 0.6, 0.57, 57.28, null),
(null, 'TACO', 7, 'Cereais e derivados', 'Aveia, flocos, crua', 393.82, 13.92, 8.5, 0.0, 66.64, 9.13, 47.89, 118.76, 4.45, 4.63, 336.33, 1.35),
(null, 'TACO', 8, 'Cereais e derivados', 'Biscoito, doce, maisena', 442.82, 8.07, 11.97, 0.0, 75.23, 2.1, 54.45, 37.14, 1.76, 352.03, 141.64, 6.22),
(null, 'TACO', 9, 'Cereais e derivados', 'Biscoito, doce, recheado com chocolate', 471.82, 6.4, 19.58, 0.0, 70.55, 2.96, 27.23, 47.98, 2.27, 239.2, 232.4, 3.53),
(null, 'TACO', 10, 'Cereais e derivados', 'Biscoito, doce, recheado com morango', 471.17, 5.72, 19.57, 0.0, 71.01, 1.53, 35.78, 27.1, 1.48, 229.82, 113.01, 0.0),
(null, 'TACO', 11, 'Cereais e derivados', 'Biscoito, doce, wafer, recheado de chocolate', 502.46, 5.56, 24.67, 0.0, 67.54, 1.8, 23.34, 47.85, 2.44, 137.24, 240.45, 0.0),
(null, 'TACO', 12, 'Cereais e derivados', 'Biscoito, doce, wafer, recheado de morango', 513.45, 4.52, 26.4, 1.27, 67.35, 0.82, 13.71, 18.54, 1.09, 119.9, 74.84, null),
(null, 'TACO', 13, 'Cereais e derivados', 'Biscoito, salgado, cream cracker', 431.73, 10.06, 14.44, 0.0, 68.73, 2.51, 20.0, 39.75, 2.2, 854.36, 180.61, null),
(null, 'TACO', 14, 'Cereais e derivados', 'Bolo, mistura para', 418.63, 6.16, 6.13, 0.0, 84.71, 1.7, 58.88, 27.92, 1.21, 462.88, 75.36, 0.0),
(null, 'TACO', 15, 'Cereais e derivados', 'Bolo, pronto, aipim', 323.85, 4.42, 12.75, 73.2, 47.86, 0.69, 85.02, 10.34, 0.49, 111.01, 134.82, 0.0),
(null, 'TACO', 16, 'Cereais e derivados', 'Bolo, pronto, chocolate', 410.01, 6.22, 18.47, 76.8, 54.72, 1.43, 74.58, 27.69, 2.13, 283.3, 211.76, 0.0),
(null, 'TACO', 17, 'Cereais e derivados', 'Bolo, pronto, coco', 333.44, 5.67, 11.3, 63.21, 52.28, 1.05, 57.11, 16.25, 0.85, 190.34, 143.29, 0.0),
(null, 'TACO', 18, 'Cereais e derivados', 'Bolo, pronto, milho', 311.39, 4.8, 12.41, 81.69, 45.11, 0.71, 82.58, 10.25, 0.65, 133.81, 118.43, 0.0),
(null, 'TACO', 19, 'Cereais e derivados', 'Canjica, branca, crua', 357.6, 7.2, 0.97, 0.0, 78.06, 5.5, 1.96, 12.32, 0.32, 0.79, 92.95, 0.0),
(null, 'TACO', 20, 'Cereais e derivados', 'Canjica, com leite integral', 112.46, 2.36, 1.24, 1.35, 23.63, 1.22, 42.56, 5.84, 0.06, 27.59, 69.81, 0.0),
(null, 'TACO', 21, 'Cereais e derivados', 'Cereais, milho, flocos, com sal', 369.6, 7.29, 1.6, 0.0, 80.83, 5.29, 1.81, 20.1, 0.52, 271.74, 68.66, 0.0),
(null, 'TACO', 22, 'Cereais e derivados', 'Cereais, milho, flocos, sem sal', 363.34, 6.88, 1.18, 0.0, 80.45, 1.84, 1.97, 16.55, 1.69, 30.97, 28.7, 0.0),
(null, 'TACO', 23, 'Cereais e derivados', 'Cereais, mingau, milho, infantil', 394.43, 6.43, 1.09, 0.0, 87.27, 3.21, 218.81, 16.03, 3.03, 399.4, 82.02, 109.37),
(null, 'TACO', 24, 'Cereais e derivados', 'Cereais, mistura para vitamina, trigo, cevada e aveia', 381.13, 8.9, 2.12, 0.0, 81.62, 4.98, 584.25, 72.27, 12.64, 1163.26, 244.36, 13.11),
(null, 'TACO', 25, 'Cereais e derivados', 'Cereal matinal, milho', 365.35, 7.16, 0.96, 0.0, 83.82, 4.12, 142.92, 10.93, 3.05, 654.54, 83.09, 17.29),
(null, 'TACO', 26, 'Cereais e derivados', 'Cereal matinal, milho, açúcar', 376.56, 4.74, 0.67, 0.0, 88.84, 2.11, 56.42, 7.94, 3.9, 405.31, 51.6, 14.55),
(null, 'TACO', 27, 'Cereais e derivados', 'Creme de arroz, pó', 386.0, 7.03, 1.23, 0.0, 83.87, 1.07, 7.09, 50.5, 0.63, 1.03, 114.68, 0.0),
(null, 'TACO', 28, 'Cereais e derivados', 'Creme de milho, pó', 333.03, 4.82, 1.64, 0.0, 86.15, 3.72, 323.16, 30.06, 4.26, 593.79, 165.72, 96.34),
(null, 'TACO', 29, 'Cereais e derivados', 'Curau, milho verde', 78.43, 2.36, 1.64, 4.74, 13.94, 0.46, 52.6, 15.96, 0.45, 20.51, 161.84, 0.0),
(null, 'TACO', 30, 'Cereais e derivados', 'Curau, milho verde, mistura para', 402.29, 2.22, 13.37, 0.0, 79.82, 2.52, 30.88, 8.5, 0.86, 222.93, 55.34, 0.0),
(null, 'TACO', 31, 'Cereais e derivados', 'Farinha, de arroz, enriquecida', 363.06, 1.27, 0.3, 0.0, 85.5, 0.58, 1.12, 4.3, 31.38, 17.1, 12.54, 173.59),
(null, 'TACO', 32, 'Cereais e derivados', 'Farinha, de centeio, integral', 335.78, 12.52, 1.75, 0.0, 73.3, 15.48, 33.92, 120.23, 4.73, 41.38, 333.62, 0.0),
(null, 'TACO', 33, 'Cereais e derivados', 'Farinha, de milho, amarela', 350.59, 7.19, 1.47, 0.0, 79.08, 5.49, 1.28, 30.95, 2.25, 44.93, 57.85, 0.0),
(null, 'TACO', 34, 'Cereais e derivados', 'Farinha, de rosca', 370.58, 11.38, 1.46, 0.0, 75.79, 4.82, 35.3, 56.88, 6.73, 332.5, 212.14, 0.0),
(null, 'TACO', 35, 'Cereais e derivados', 'Farinha, de trigo', 360.47, 9.79, 1.37, 0.0, 75.09, 2.35, 17.86, 31.0, 0.95, 0.74, 151.37, 0.0),
(null, 'TACO', 36, 'Cereais e derivados', 'Farinha, láctea, de cereais', 414.85, 11.88, 5.79, 11.27, 77.77, 1.94, 196.06, 57.69, 8.72, 125.07, 365.6, 24.31),
(null, 'TACO', 37, 'Cereais e derivados', 'Lasanha, massa fresca, cozida', 163.76, 5.81, 1.16, 0.0, 32.52, 1.64, 9.97, 3.54, 1.19, 206.77, 53.91, null),
(null, 'TACO', 38, 'Cereais e derivados', 'Lasanha, massa fresca, crua', 220.31, 7.01, 1.34, 0.0, 45.06, 1.61, 16.55, 12.59, 1.87, 666.71, 136.61, null),
(null, 'TACO', 39, 'Cereais e derivados', 'Macarrão, instantâneo', 435.86, 8.79, 17.24, 0.0, 62.43, 5.61, 17.63, 19.37, 0.8, 1515.53, 147.92, 0.0),
(null, 'TACO', 40, 'Cereais e derivados', 'Macarrão, trigo, cru', 371.12, 10.0, 1.3, 0.0, 77.94, 2.93, 17.3, 27.69, 0.88, 7.17, 147.06, 0.0),
(null, 'TACO', 41, 'Cereais e derivados', 'Macarrão, trigo, cru, com ovos', 370.57, 10.32, 1.97, 17.57, 76.62, 2.3, 19.45, 0.0, 0.92, 14.74, 134.1, 0.0),
(null, 'TACO', 42, 'Cereais e derivados', 'Milho, amido, cru', 361.37, 0.6, 0.0, 0.0, 87.15, 0.74, 1.06, 3.03, 0.13, 8.08, 8.54, 0.0),
(null, 'TACO', 43, 'Cereais e derivados', 'Milho, fubá, cru', 353.48, 7.21, 1.9, 0.0, 78.87, 4.71, 2.67, 41.23, 0.85, 0.0, 168.33, 0.0),
(null, 'TACO', 44, 'Cereais e derivados', 'Milho, verde, cru', 138.17, 6.59, 0.61, 0.0, 28.56, 3.92, 1.61, 32.58, 0.41, 1.12, 184.82, 0.0),
(null, 'TACO', 45, 'Cereais e derivados', 'Milho, verde, enlatado, drenado', 97.56, 3.23, 2.35, 0.0, 17.14, 4.64, 2.17, 20.38, 0.59, 260.35, 162.02, 1.74),
(null, 'TACO', 46, 'Cereais e derivados', 'Mingau tradicional, pó', 373.42, 0.58, 0.37, 0.0, 89.34, 0.88, 522.05, 4.28, 41.99, 14.86, 0.0, 0.0),
(null, 'TACO', 47, 'Cereais e derivados', 'Pamonha, barra para cozimento, pré-cozida', 171.22, 2.55, 4.85, 0.0, 30.68, 2.37, 4.16, 15.35, 0.36, 131.99, 125.35, 0.0),
(null, 'TACO', 48, 'Cereais e derivados', 'Pão, aveia, forma', 343.09, 12.35, 5.69, 0.0, 59.57, 5.98, 108.69, 56.68, 4.73, 605.76, 210.08, 0.0),
(null, 'TACO', 49, 'Cereais e derivados', 'Pão, de soja', 308.73, 11.34, 3.58, 0.0, 56.51, 5.71, 90.24, 48.32, 3.33, 662.54, 296.35, 0.0),
(null, 'TACO', 50, 'Cereais e derivados', 'Pão, glúten, forma', 252.99, 11.95, 2.73, 0.0, 44.12, 2.48, 155.72, 24.24, 5.71, 22.05, 64.73, 0.0),
(null, 'TACO', 51, 'Cereais e derivados', 'Pão, milho, forma', 292.01, 8.3, 3.11, 5.68, 56.4, 4.3, 77.85, 29.42, 3.04, 506.64, 89.02, 0.0),
(null, 'TACO', 52, 'Cereais e derivados', 'Pão, trigo, forma, integral', 253.19, 9.43, 3.65, 0.0, 49.94, 6.88, 131.76, 60.43, 2.99, 506.1, 162.87, 0.0),
(null, 'TACO', 53, 'Cereais e derivados', 'Pão, trigo, francês', 299.81, 7.95, 3.1, 0.0, 58.65, 2.31, 15.75, 25.46, 1.0, 647.67, 142.2, null),
(null, 'TACO', 54, 'Cereais e derivados', 'Pão, trigo, sovado', 310.96, 8.4, 2.84, 16.56, 61.45, 2.43, 51.62, 22.22, 2.27, 430.79, 91.17, 0.0),
(null, 'TACO', 55, 'Cereais e derivados', 'Pastel, de carne, cru', 288.7, 10.74, 8.79, 18.2, 42.02, 1.04, 16.69, 17.7, 1.99, 1309.27, 165.61, 0.0),
(null, 'TACO', 56, 'Cereais e derivados', 'Pastel, de carne, frito', 388.37, 10.1, 20.14, 25.34, 43.77, 0.99, 12.55, 14.44, 2.51, 1039.89, 155.64, null),
(null, 'TACO', 57, 'Cereais e derivados', 'Pastel, de queijo, cru', 308.47, 9.85, 9.63, 14.35, 45.95, 1.11, 154.7, 15.81, 0.99, 984.57, 102.58, 0.0),
(null, 'TACO', 58, 'Cereais e derivados', 'Pastel, de queijo, frito', 422.11, 8.71, 22.67, 15.38, 48.13, 0.94, 126.13, 14.74, 1.34, 821.38, 123.75, 0.0),
(null, 'TACO', 59, 'Cereais e derivados', 'Pastel, massa, crua', 310.2, 6.9, 5.48, 0.0, 57.38, 1.41, 12.61, 14.43, 1.06, 1344.2, 166.68, null),
(null, 'TACO', 60, 'Cereais e derivados', 'Pastel, massa, frita', 569.67, 6.02, 40.86, 0.0, 49.34, 1.31, 11.27, 12.74, 1.45, 1174.67, 142.55, null),
(null, 'TACO', 61, 'Cereais e derivados', 'Pipoca, com óleo de soja, sem sal', 448.33, 9.93, 15.94, 0.0, 70.31, 14.34, 2.83, 90.76, 1.16, 4.32, 255.96, 0.0),
(null, 'TACO', 62, 'Cereais e derivados', 'Polenta, pré-cozida', 102.74, 2.29, 0.3, 0.0, 23.31, 2.4, 1.09, 4.43, 0.0, 441.89, 99.64, 0.0),
(null, 'TACO', 63, 'Cereais e derivados', 'Torrada, pão francês', 377.42, 10.52, 3.3, 0.0, 74.56, 3.4, 18.74, 31.6, 1.24, 829.49, 189.49, 0.0),
(null, 'TACO', 64, 'Verduras, hortaliças e derivados', 'Abóbora, cabotian, cozida', 48.04, 1.44, 0.73, 0.0, 10.76, 2.46, 7.63, 9.11, 0.35, 1.45, 199.1, 7.46),
(null, 'TACO', 65, 'Verduras, hortaliças e derivados', 'Abóbora, cabotian, crua', 38.6, 1.75, 0.54, 0.0, 8.36, 2.17, 17.96, 8.82, 0.37, 0.0, 350.56, 5.09),
(null, 'TACO', 66, 'Verduras, hortaliças e derivados', 'Abóbora, menina brasileira, crua', 13.61, 0.61, 0.0, 0.0, 3.3, 1.17, 8.74, 4.09, 0.15, 0.0, 164.6, 1.5),
(null, 'TACO', 67, 'Verduras, hortaliças e derivados', 'Abóbora, moranga, crua', 12.36, 0.96, 0.06, 0.0, 2.67, 1.7, 3.05, 1.85, 0.0, 0.0, 124.87, 9.65),
(null, 'TACO', 68, 'Verduras, hortaliças e derivados', 'Abóbora, moranga, refogada', 29.0, 0.39, 0.8, 0.0, 5.98, 1.55, 19.08, 7.49, 0.11, 3.03, 183.19, 6.73),
(null, 'TACO', 69, 'Verduras, hortaliças e derivados', 'Abóbora, pescoço, crua', 24.47, 0.67, 0.12, 0.0, 6.12, 2.3, 8.81, 7.42, 0.28, 0.74, 263.88, 2.09),
(null, 'TACO', 70, 'Verduras, hortaliças e derivados', 'Abobrinha, italiana, cozida', 15.04, 1.12, 0.2, 0.0, 2.98, 1.59, 16.73, 16.86, 0.16, 0.83, 125.88, 2.13),
(null, 'TACO', 71, 'Verduras, hortaliças e derivados', 'Abobrinha, italiana, crua', 19.28, 1.14, 0.14, 0.0, 4.29, 1.35, 15.13, 19.95, 0.24, 0.0, 253.38, 6.87),
(null, 'TACO', 72, 'Verduras, hortaliças e derivados', 'Abobrinha, italiana, refogada', 24.43, 1.07, 0.82, 0.0, 4.19, 1.38, 20.67, 12.67, 0.36, 2.21, 193.63, 7.53),
(null, 'TACO', 73, 'Verduras, hortaliças e derivados', 'Abobrinha, paulista, crua', 30.81, 0.64, 0.14, 0.0, 7.87, 2.6, 18.67, 9.39, 0.17, 0.5, 212.87, 17.55),
(null, 'TACO', 74, 'Verduras, hortaliças e derivados', 'Acelga, crua', 20.94, 1.44, 0.11, 0.0, 4.63, 1.12, 42.98, 10.4, 0.27, 1.18, 239.82, 22.55),
(null, 'TACO', 75, 'Verduras, hortaliças e derivados', 'Agrião, cru', 16.58, 2.69, 0.24, 0.0, 2.25, 2.14, 132.53, 18.16, 3.11, 7.46, 217.66, 60.1),
(null, 'TACO', 76, 'Verduras, hortaliças e derivados', 'Aipo, cru', 19.09, 0.76, 0.07, 0.0, 4.27, 0.96, 65.22, 8.86, 0.72, 9.52, 273.6, 5.88),
(null, 'TACO', 77, 'Verduras, hortaliças e derivados', 'Alface, americana, crua', 8.79, 0.61, 0.13, 0.0, 1.75, 1.02, 14.44, 5.74, 0.27, 7.31, 136.0, 10.96),
(null, 'TACO', 78, 'Verduras, hortaliças e derivados', 'Alface, crespa, crua', 10.68, 1.35, 0.16, 0.0, 1.7, 1.83, 37.98, 10.97, 0.4, 3.38, 267.13, 15.58),
(null, 'TACO', 79, 'Verduras, hortaliças e derivados', 'Alface, lisa, crua', 13.82, 1.69, 0.12, 0.0, 2.43, 2.33, 27.51, 9.11, 0.61, 4.23, 348.71, 21.39),
(null, 'TACO', 80, 'Verduras, hortaliças e derivados', 'Alface, roxa, crua', 12.72, 0.91, 0.19, 0.0, 2.49, 2.01, 33.83, 9.31, 2.48, 7.12, 308.44, 13.47),
(null, 'TACO', 81, 'Verduras, hortaliças e derivados', 'Alfavaca, crua', 29.18, 2.66, 0.48, 0.0, 5.24, 4.14, 258.5, 84.24, 1.26, 4.55, 260.72, 0.0),
(null, 'TACO', 82, 'Verduras, hortaliças e derivados', 'Alho, cru', 113.13, 7.01, 0.22, 0.0, 23.91, 4.32, 13.56, 21.29, 0.8, 5.36, 534.89, null),
(null, 'TACO', 83, 'Verduras, hortaliças e derivados', 'Alho-poró, cru', 31.51, 1.41, 0.14, 0.0, 6.88, 2.51, 33.62, 10.69, 0.64, 1.76, 224.47, 14.15),
(null, 'TACO', 84, 'Verduras, hortaliças e derivados', 'Almeirão, cru', 18.03, 1.77, 0.22, 0.0, 3.34, 2.59, 19.5, 21.11, 0.74, 2.35, 369.12, 1.69),
(null, 'TACO', 85, 'Verduras, hortaliças e derivados', 'Almeirão, refogado', 65.08, 1.7, 4.85, 0.0, 5.7, 3.43, 63.4, 17.28, 1.55, 14.52, 315.36, 1.47),
(null, 'TACO', 86, 'Verduras, hortaliças e derivados', 'Batata, baroa, cozida', 80.12, 0.85, 0.17, 0.0, 18.95, 1.76, 11.85, 7.58, 0.42, 2.1, 258.33, 17.1),
(null, 'TACO', 87, 'Verduras, hortaliças e derivados', 'Batata, baroa, crua', 100.98, 1.05, 0.17, 0.0, 23.98, 2.06, 17.13, 11.99, 0.3, 0.0, 505.18, 7.55),
(null, 'TACO', 88, 'Verduras, hortaliças e derivados', 'Batata, doce, cozida', 76.76, 0.64, 0.09, 0.0, 18.42, 2.21, 17.15, 11.16, 0.19, 2.7, 148.44, 23.79),
(null, 'TACO', 89, 'Verduras, hortaliças e derivados', 'Batata, doce, crua', 118.24, 1.26, 0.13, 0.0, 28.2, 2.57, 21.11, 16.89, 0.39, 8.77, 340.2, 16.48),
(null, 'TACO', 90, 'Verduras, hortaliças e derivados', 'Batata, frita, tipo chips, industrializada', 542.73, 5.58, 36.62, 0.0, 51.22, 2.46, 11.6, 24.24, 0.7, 607.4, 1014.33, 0.0),
(null, 'TACO', 91, 'Verduras, hortaliças e derivados', 'Batata, inglesa, cozida', 51.59, 1.16, 0.0, 0.0, 11.94, 1.34, 3.52, 5.42, 0.19, 2.29, 161.33, 3.76),
(null, 'TACO', 92, 'Verduras, hortaliças e derivados', 'Batata, inglesa, crua', 64.37, 1.77, 0.0, 0.0, 14.69, 1.16, 3.55, 14.58, 0.36, 0.0, 302.05, 31.08),
(null, 'TACO', 93, 'Verduras, hortaliças e derivados', 'Batata, inglesa, frita', 267.16, 4.97, 13.11, 0.0, 35.64, 8.06, 6.28, 14.11, 0.44, 1.91, 488.94, 16.34),
(null, 'TACO', 94, 'Verduras, hortaliças e derivados', 'Batata, inglesa, sauté', 67.89, 1.29, 0.9, 0.0, 14.09, 1.38, 4.18, 6.46, 0.25, 8.18, 199.48, 0.0),
(null, 'TACO', 95, 'Verduras, hortaliças e derivados', 'Berinjela, cozida', 18.85, 0.68, 0.15, 0.0, 4.47, 2.52, 10.77, 8.82, 0.22, 1.32, 105.48, 0.0),
(null, 'TACO', 96, 'Verduras, hortaliças e derivados', 'Berinjela, crua', 19.63, 1.22, 0.1, 0.0, 4.43, 2.87, 9.22, 12.91, 0.25, 0.0, 204.55, 3.01),
(null, 'TACO', 97, 'Verduras, hortaliças e derivados', 'Beterraba, cozida', 32.15, 1.29, 0.09, 0.0, 7.23, 1.88, 15.26, 16.54, 0.24, 22.76, 245.48, 1.24),
(null, 'TACO', 98, 'Verduras, hortaliças e derivados', 'Beterraba, crua', 48.83, 1.95, 0.09, 0.0, 11.11, 3.37, 18.11, 24.43, 0.32, 9.72, 375.07, 3.12),
(null, 'TACO', 99, 'Verduras, hortaliças e derivados', 'Biscoito, polvilho doce', 437.55, 1.29, 12.25, 9.38, 80.54, 1.16, 30.45, 5.84, 1.77, 97.8, 53.58, 0.0),
(null, 'TACO', 100, 'Verduras, hortaliças e derivados', 'Brócolis, cozido', 24.64, 2.13, 0.46, 0.0, 4.37, 3.42, 50.75, 14.55, 0.54, 2.12, 118.54, 42.0),
(null, 'TACO', 101, 'Verduras, hortaliças e derivados', 'Brócolis, cru', 25.5, 3.64, 0.27, 0.0, 4.03, 2.88, 85.87, 29.57, 0.61, 3.33, 322.11, 34.28),
(null, 'TACO', 102, 'Verduras, hortaliças e derivados', 'Cará, cozido', 77.58, 1.53, 0.11, 0.0, 18.85, 2.63, 5.17, 14.84, 0.31, 1.01, 203.25, 0.0),
(null, 'TACO', 103, 'Verduras, hortaliças e derivados', 'Cará, cru', 95.63, 2.28, 0.14, 0.0, 22.95, 7.27, 3.91, 11.47, 0.21, 0.0, 211.67, 8.79),
(null, 'TACO', 104, 'Verduras, hortaliças e derivados', 'Caruru, cru', 34.03, 3.2, 0.58, 0.0, 5.97, 4.47, 455.3, 197.44, 4.46, 13.66, 278.98, 5.36),
(null, 'TACO', 105, 'Verduras, hortaliças e derivados', 'Catalonha, crua', 23.89, 1.87, 0.28, 0.0, 4.75, 2.05, 56.8, 17.3, 3.08, 9.39, 411.79, 7.33),
(null, 'TACO', 106, 'Verduras, hortaliças e derivados', 'Catalonha, refogada', 63.45, 1.95, 4.81, 0.0, 4.81, 3.65, 63.22, 16.35, 1.18, 24.72, 452.28, 0.0),
(null, 'TACO', 107, 'Verduras, hortaliças e derivados', 'Cebola, crua', 39.42, 1.71, 0.08, 0.0, 8.85, 2.19, 14.0, 11.92, 0.2, 0.6, 176.12, 4.67),
(null, 'TACO', 108, 'Verduras, hortaliças e derivados', 'Cebolinha, crua', 19.52, 1.87, 0.35, 0.0, 3.37, 3.55, 79.85, 24.59, 0.65, 1.6, 206.44, 31.78),
(null, 'TACO', 109, 'Verduras, hortaliças e derivados', 'Cenoura, cozida', 29.86, 0.85, 0.22, 0.0, 6.69, 2.63, 25.62, 14.48, 0.09, 7.88, 175.51, 0.0),
(null, 'TACO', 110, 'Verduras, hortaliças e derivados', 'Cenoura, crua', 34.14, 1.32, 0.17, 0.0, 7.66, 3.18, 22.54, 11.23, 0.18, 3.33, 314.81, 5.12),
(null, 'TACO', 111, 'Verduras, hortaliças e derivados', 'Chicória, crua', 13.84, 1.14, 0.14, 0.0, 2.85, 2.2, 44.83, 14.14, 0.45, 13.52, 424.9, 6.54),
(null, 'TACO', 112, 'Verduras, hortaliças e derivados', 'Chuchu, cozido', 18.54, 0.41, 0.0, 0.0, 4.79, 1.04, 7.83, 6.93, 0.06, 1.81, 54.35, 5.57),
(null, 'TACO', 113, 'Verduras, hortaliças e derivados', 'Chuchu, cru', 16.98, 0.7, 0.06, 0.0, 4.14, 1.28, 11.51, 7.23, 0.17, 0.0, 125.99, 10.61),
(null, 'TACO', 114, 'Verduras, hortaliças e derivados', 'Coentro, folhas desidratadas', 309.07, 20.88, 10.39, 0.0, 47.95, 37.29, 783.81, 392.79, 81.43, 18.26, 3222.77, 40.77),
(null, 'TACO', 115, 'Verduras, hortaliças e derivados', 'Couve, manteiga, crua', 27.06, 2.87, 0.55, 0.0, 4.33, 3.12, 130.87, 34.66, 0.45, 6.17, 403.45, 96.68),
(null, 'TACO', 116, 'Verduras, hortaliças e derivados', 'Couve, manteiga, refogada', 90.34, 1.67, 6.59, 0.0, 8.71, 5.74, 177.33, 26.2, 0.5, 11.45, 314.89, 76.94),
(null, 'TACO', 117, 'Verduras, hortaliças e derivados', 'Couve-flor, crua', 22.56, 1.91, 0.21, 0.0, 4.52, 2.35, 17.82, 11.99, 0.53, 3.44, 256.01, 36.05),
(null, 'TACO', 118, 'Verduras, hortaliças e derivados', 'Couve-flor, cozida', 19.11, 1.24, 0.27, 0.0, 3.88, 2.13, 16.14, 5.44, 0.13, 1.79, 80.49, 23.7),
(null, 'TACO', 119, 'Verduras, hortaliças e derivados', 'Espinafre, Nova Zelândia, cru', 16.1, 2.0, 0.24, 0.0, 2.57, 2.1, 97.51, 81.64, 0.36, 17.09, 336.01, 2.42),
(null, 'TACO', 120, 'Verduras, hortaliças e derivados', 'Espinafre, Nova Zelândia, refogado', 67.25, 2.72, 5.43, 0.0, 4.24, 2.52, 112.38, 122.71, 0.65, 47.02, 149.23, 5.27),
(null, 'TACO', 121, 'Verduras, hortaliças e derivados', 'Farinha, de mandioca, crua', 360.87, 1.55, 0.28, 0.0, 87.9, 6.39, 64.87, 37.0, 1.09, 1.02, 340.13, 0.0),
(null, 'TACO', 122, 'Verduras, hortaliças e derivados', 'Farinha, de mandioca, torrada', 365.27, 1.23, 0.29, 0.0, 89.19, 6.54, 75.53, 40.01, 1.19, 10.31, 327.74, 0.0),
(null, 'TACO', 123, 'Verduras, hortaliças e derivados', 'Farinha, de puba', 360.18, 1.62, 0.47, 0.0, 87.29, 4.24, 41.4, 27.49, 1.43, 3.61, 337.76, 0.0),
(null, 'TACO', 124, 'Verduras, hortaliças e derivados', 'Fécula, de mandioca', 330.85, 0.52, 0.28, 0.0, 81.15, 0.65, 11.89, 3.02, 0.11, 2.45, 48.13, 0.0),
(null, 'TACO', 125, 'Verduras, hortaliças e derivados', 'Feijão, broto, cru', 38.72, 4.17, 0.1, 0.0, 7.76, 1.97, 14.48, 25.13, 0.82, 1.79, 189.22, 12.0),
(null, 'TACO', 126, 'Verduras, hortaliças e derivados', 'Inhame, cru', 96.7, 2.05, 0.21, 0.0, 23.23, 1.65, 11.8, 28.76, 0.36, 0.0, 567.74, 5.62),
(null, 'TACO', 127, 'Verduras, hortaliças e derivados', 'Jiló, cru', 27.37, 1.4, 0.22, 0.0, 6.19, 4.83, 19.97, 20.63, 0.34, 0.0, 212.95, 6.79),
(null, 'TACO', 128, 'Verduras, hortaliças e derivados', 'Jurubeba, crua', 125.81, 4.41, 3.91, 0.0, 23.06, 23.92, 151.02, 65.32, 0.95, 0.77, 619.4, 13.83),
(null, 'TACO', 129, 'Verduras, hortaliças e derivados', 'Mandioca, cozida', 125.36, 0.57, 0.3, 0.0, 30.09, 1.56, 18.63, 26.82, 0.07, 0.91, 100.36, 11.07),
(null, 'TACO', 130, 'Verduras, hortaliças e derivados', 'Mandioca, crua', 151.42, 1.13, 0.3, 0.0, 36.17, 1.88, 15.19, 44.5, 0.27, 2.15, 208.06, 16.53),
(null, 'TACO', 131, 'Verduras, hortaliças e derivados', 'Mandioca, farofa, temperada', 405.69, 2.06, 9.12, 0.0, 80.3, 7.82, 65.69, 34.34, 1.36, 574.51, 201.38, 0.0),
(null, 'TACO', 132, 'Verduras, hortaliças e derivados', 'Mandioca, frita', 300.06, 1.38, 11.2, 0.0, 50.25, 1.87, 23.05, 94.87, 0.32, 8.94, 176.06, 0.0),
(null, 'TACO', 133, 'Verduras, hortaliças e derivados', 'Manjericão, cru', 21.15, 1.99, 0.39, 0.0, 3.64, 3.31, 210.92, 57.81, 0.97, 3.89, 251.55, 2.34),
(null, 'TACO', 134, 'Verduras, hortaliças e derivados', 'Maxixe, cru', 13.75, 1.39, 0.07, 0.0, 2.73, 2.19, 20.87, 9.61, 0.35, 10.99, 327.7, 9.63),
(null, 'TACO', 135, 'Verduras, hortaliças e derivados', 'Mostarda, folha, crua', 18.11, 2.11, 0.17, 0.0, 3.24, 1.89, 68.18, 15.62, 1.1, 2.88, 363.57, 38.55),
(null, 'TACO', 136, 'Verduras, hortaliças e derivados', 'Nhoque, batata, cozido', 180.78, 5.86, 1.94, 15.08, 36.78, 1.78, 11.42, 17.9, 1.65, 7.07, 163.7, 0.0),
(null, 'TACO', 137, 'Verduras, hortaliças e derivados', 'Nabo, cru', 18.19, 1.2, 0.05, 0.0, 4.15, 2.64, 42.39, 14.6, 0.22, 2.46, 279.65, 9.55),
(null, 'TACO', 138, 'Verduras, hortaliças e derivados', 'Palmito, juçara, em conserva', 23.2, 1.79, 0.4, 0.0, 4.33, 3.15, 58.29, 33.7, 0.3, 513.82, 243.97, 1.98),
(null, 'TACO', 139, 'Verduras, hortaliças e derivados', 'Palmito, pupunha, em conserva', 29.43, 2.46, 0.45, 0.0, 5.51, 2.55, 32.44, 25.49, 0.18, 562.69, 206.42, 8.66),
(null, 'TACO', 140, 'Verduras, hortaliças e derivados', 'Pão, de queijo, assado', 363.08, 5.12, 24.57, 67.73, 34.24, 0.56, 102.49, 8.24, 0.28, 773.49, 93.09, null),
(null, 'TACO', 141, 'Verduras, hortaliças e derivados', 'Pão, de queijo, cru', 294.54, 3.65, 13.99, 63.05, 38.51, 0.98, 87.56, 6.83, 0.29, 404.99, 58.08, null),
(null, 'TACO', 142, 'Verduras, hortaliças e derivados', 'Pepino, cru', 9.53, 0.87, 0.0, 0.0, 2.04, 1.12, 9.62, 9.34, 0.15, 0.0, 153.69, 4.99),
(null, 'TACO', 143, 'Verduras, hortaliças e derivados', 'Pimentão, amarelo, cru', 27.93, 1.22, 0.44, 0.0, 5.96, 1.92, 9.61, 10.9, 0.41, 0.0, 221.33, 201.36),
(null, 'TACO', 144, 'Verduras, hortaliças e derivados', 'Pimentão, verde, cru', 21.29, 1.05, 0.15, 0.0, 4.89, 2.56, 8.76, 7.79, 0.41, 0.0, 174.33, 100.21),
(null, 'TACO', 145, 'Verduras, hortaliças e derivados', 'Pimentão, vermelho, cru', 23.28, 1.04, 0.15, 0.0, 5.47, 1.59, 6.37, 11.13, 0.33, 0.0, 210.92, 158.21),
(null, 'TACO', 146, 'Verduras, hortaliças e derivados', 'Polvilho, doce', 351.23, 0.43, 0.0, 0.0, 86.77, 0.24, 27.41, 4.1, 0.51, 1.58, 37.63, 0.0),
(null, 'TACO', 147, 'Verduras, hortaliças e derivados', 'Quiabo, cru', 29.94, 1.92, 0.3, 0.0, 6.37, 4.55, 112.16, 49.97, 0.37, 0.89, 248.8, 5.6),
(null, 'TACO', 148, 'Verduras, hortaliças e derivados', 'Rabanete, cru', 13.74, 1.39, 0.07, 0.0, 2.73, 2.19, 20.87, 9.61, 0.35, 10.99, 327.7, 9.63),
(null, 'TACO', 149, 'Verduras, hortaliças e derivados', 'Repolho, branco, cru', 17.12, 0.88, 0.14, 0.0, 3.86, 1.89, 34.55, 8.51, 0.15, 3.64, 150.09, 18.72),
(null, 'TACO', 150, 'Verduras, hortaliças e derivados', 'Repolho, roxo, cru', 30.91, 1.91, 0.06, 0.0, 7.2, 1.97, 43.67, 18.02, 0.52, 2.34, 328.07, 43.2),
(null, 'TACO', 151, 'Verduras, hortaliças e derivados', 'Repolho, roxo, refogado', 41.77, 1.8, 1.24, 0.0, 7.56, 1.75, 42.59, 17.25, 0.47, 3.42, 321.45, 40.52),
(null, 'TACO', 152, 'Verduras, hortaliças e derivados', 'Rúcula, crua', 13.13, 1.77, 0.11, 0.0, 2.22, 1.74, 116.56, 17.79, 0.94, 9.42, 233.4, 46.29),
(null, 'TACO', 153, 'Verduras, hortaliças e derivados', 'Salsa, crua', 33.42, 3.26, 0.61, 0.0, 5.71, 1.85, 179.41, 20.9, 3.18, 2.3, 711.3, 51.69),
(null, 'TACO', 154, 'Verduras, hortaliças e derivados', 'Seleta de legumes, enlatada', 56.53, 3.42, 0.35, 0.0, 12.67, 3.09, 16.16, 15.61, 1.06, 398.14, 122.21, 0.0),
(null, 'TACO', 155, 'Verduras, hortaliças e derivados', 'Serralha, crua', 30.4, 2.67, 0.74, 0.0, 4.95, 3.52, 126.02, 29.55, 1.27, 19.35, 265.27, 1.51),
(null, 'TACO', 156, 'Verduras, hortaliças e derivados', 'Taioba, crua', 34.21, 2.9, 0.93, 0.0, 5.43, 4.45, 141.09, 37.92, 1.91, 1.16, 290.32, 17.94),
(null, 'TACO', 157, 'Verduras, hortaliças e derivados', 'Tomate, com semente, cru', 15.34, 1.1, 0.17, 0.0, 3.14, 1.17, 6.94, 10.54, 0.24, 1.02, 222.39, 21.21),
(null, 'TACO', 158, 'Verduras, hortaliças e derivados', 'Tomate, extrato', 60.93, 2.43, 0.19, 0.0, 14.96, 2.8, 29.08, 29.33, 2.09, 497.93, 679.91, 18.01),
(null, 'TACO', 159, 'Verduras, hortaliças e derivados', 'Tomate, molho industrializado', 38.45, 1.38, 0.9, 0.0, 7.71, 3.12, 11.73, 16.79, 1.58, 418.28, 388.19, 2.71),
(null, 'TACO', 160, 'Verduras, hortaliças e derivados', 'Tomate, purê', 27.94, 1.36, 0.0, 0.0, 6.89, 1.03, 13.24, 15.44, 1.25, 103.93, 308.24, 5.38),
(null, 'TACO', 161, 'Verduras, hortaliças e derivados', 'Tomate, salada', 20.55, 0.81, 0.0, 0.0, 5.12, 2.27, 6.95, 9.5, 0.29, 5.24, 161.16, 12.8),
(null, 'TACO', 162, 'Verduras, hortaliças e derivados', 'Vagem, crua', 24.9, 1.79, 0.17, 0.0, 5.35, 2.38, 41.1, 17.83, 0.43, 0.0, 208.2, 1.15),
(null, 'TACO', 163, 'Frutas e derivados', 'Abacate, cru', 96.15, 1.24, 8.4, 0.0, 6.03, 6.31, 7.92, 14.68, 0.21, 0.0, 206.26, 8.66),
(null, 'TACO', 164, 'Frutas e derivados', 'Abacaxi, cru', 48.32, 0.86, 0.12, 0.0, 12.33, 0.99, 22.43, 18.44, 0.26, 0.0, 131.34, 34.62),
(null, 'TACO', 165, 'Frutas e derivados', 'Abacaxi, polpa, congelada', 30.59, 0.47, 0.11, 0.0, 7.8, 0.33, 13.54, 10.07, 0.36, 1.24, 106.68, 1.25),
(null, 'TACO', 166, 'Frutas e derivados', 'Abiu, cru', 62.42, 0.83, 0.7, 0.0, 14.93, 1.7, 5.78, 9.3, 0.16, 0.0, 128.34, 10.28),
(null, 'TACO', 167, 'Frutas e derivados', 'Açaí, polpa, com xarope de guaraná e glucose', 110.3, 0.72, 3.66, 0.0, 21.46, 1.72, 22.16, 12.73, 0.27, 15.1, 75.49, 10.27),
(null, 'TACO', 168, 'Frutas e derivados', 'Açaí, polpa, congelada', 58.05, 0.8, 3.94, 0.0, 6.21, 2.55, 35.18, 17.04, 0.43, 5.18, 123.62, 0.0),
(null, 'TACO', 169, 'Frutas e derivados', 'Acerola, crua', 33.46, 0.91, 0.21, 0.0, 7.97, 1.51, 12.55, 13.13, 0.22, 0.0, 164.99, 941.37),
(null, 'TACO', 170, 'Frutas e derivados', 'Acerola, polpa, congelada', 21.94, 0.59, 0.0, 0.0, 5.54, 0.7, 7.59, 8.66, 0.17, 1.28, 111.99, 623.24),
(null, 'TACO', 171, 'Frutas e derivados', 'Ameixa, calda, enlatada', 182.85, 0.41, 0.0, 0.0, 46.89, 0.52, 13.15, 9.96, 2.15, 2.7, 221.19, 4.27),
(null, 'TACO', 172, 'Frutas e derivados', 'Ameixa, crua', 52.54, 0.77, 0.0, 0.0, 13.85, 2.43, 5.72, 5.48, 0.1, 0.0, 134.05, 7.63),
(null, 'TACO', 173, 'Frutas e derivados', 'Ameixa, em calda, enlatada, drenada', 177.36, 1.02, 0.28, 0.0, 47.66, 4.55, 39.24, 14.49, 2.7, 2.79, 263.26, 5.15),
(null, 'TACO', 174, 'Frutas e derivados', 'Atemóia, crua', 96.97, 0.97, 0.3, 0.0, 25.33, 2.14, 22.77, 24.84, 0.16, 0.79, 300.01, 10.15),
(null, 'TACO', 175, 'Frutas e derivados', 'Banana, da terra, crua', 128.02, 1.43, 0.24, 0.0, 33.67, 1.53, 4.15, 23.79, 0.29, 0.0, 328.03, 15.75),
(null, 'TACO', 176, 'Frutas e derivados', 'Banana, doce em barra', 280.11, 2.17, 0.05, 0.0, 75.67, 3.83, 11.95, 49.19, 0.61, 9.88, 518.25, 0.0),
(null, 'TACO', 177, 'Frutas e derivados', 'Banana, figo, crua', 105.08, 1.13, 0.14, 0.0, 27.8, 2.8, 6.36, 30.16, 0.2, 0.0, 386.59, 17.5),
(null, 'TACO', 178, 'Frutas e derivados', 'Banana, maçã, crua', 86.81, 1.75, 0.06, 0.0, 22.34, 2.59, 3.22, 23.69, 0.2, 0.0, 264.39, 10.47),
(null, 'TACO', 179, 'Frutas e derivados', 'Banana, nanica, crua', 91.53, 1.4, 0.12, 0.0, 23.85, 1.95, 3.42, 27.8, 0.35, 0.0, 376.47, 5.86),
(null, 'TACO', 180, 'Frutas e derivados', 'Banana, ouro, crua', 112.37, 1.48, 0.21, 0.0, 29.34, 1.95, 3.19, 28.38, 0.34, 0.0, 354.81, 7.56),
(null, 'TACO', 181, 'Frutas e derivados', 'Banana, pacova, crua', 77.91, 1.23, 0.08, 0.0, 20.31, 2.03, 5.49, 30.41, 0.37, 0.94, 267.35, 0.0),
(null, 'TACO', 182, 'Frutas e derivados', 'Banana, prata, crua', 98.25, 1.27, 0.07, 0.0, 25.96, 2.04, 7.56, 26.29, 0.38, 0.0, 357.68, 21.59),
(null, 'TACO', 183, 'Frutas e derivados', 'Cacau, cru', 74.29, 0.95, 0.14, 0.0, 19.41, 2.19, 12.1, 24.62, 0.26, 0.7, 71.64, 13.56),
(null, 'TACO', 184, 'Frutas e derivados', 'Cajá-Manga, cru', 45.58, 1.28, 0.0, 0.0, 11.43, 2.58, 12.74, 11.28, 0.15, 1.44, 119.4, 26.7),
(null, 'TACO', 185, 'Frutas e derivados', 'Cajá, polpa, congelada', 26.33, 0.59, 0.17, 0.0, 6.37, 1.36, 9.16, 7.17, 0.32, 6.95, 148.07, 0.0),
(null, 'TACO', 186, 'Frutas e derivados', 'Caju, cru', 43.07, 0.97, 0.33, 0.0, 10.29, 1.68, 1.42, 10.11, 0.15, 2.97, 123.86, 219.33),
(null, 'TACO', 187, 'Frutas e derivados', 'Caju, polpa, congelada', 36.57, 0.48, 0.15, 0.0, 9.35, 0.81, 0.84, 7.07, 0.15, 4.16, 87.66, 119.72),
(null, 'TACO', 188, 'Frutas e derivados', 'Caju, suco concentrado, envasado', 45.11, 0.4, 0.2, 0.0, 10.73, 0.63, 0.98, 8.45, 0.15, 45.04, 106.99, 138.7),
(null, 'TACO', 189, 'Frutas e derivados', 'Caqui, chocolate, cru', 71.35, 0.36, 0.07, 0.0, 19.33, 6.52, 17.85, 8.55, 0.1, 2.18, 163.55, 29.61),
(null, 'TACO', 190, 'Frutas e derivados', 'Carambola, crua', 45.74, 0.87, 0.18, 0.0, 11.48, 2.03, 4.79, 7.36, 0.2, 4.09, 132.58, 60.87),
(null, 'TACO', 191, 'Frutas e derivados', 'Ciriguela, crua', 75.59, 1.4, 0.36, 0.0, 18.86, 3.9, 27.41, 17.96, 0.36, 1.68, 248.01, 27.03),
(null, 'TACO', 192, 'Frutas e derivados', 'Cupuaçu, cru', 49.42, 1.16, 0.95, 0.0, 10.43, 3.12, 13.12, 18.17, 0.49, 3.2, 331.03, 24.51),
(null, 'TACO', 193, 'Frutas e derivados', 'Cupuaçu, polpa, congelada', 48.8, 0.84, 0.59, 0.0, 11.39, 1.59, 5.49, 13.91, 0.26, 0.69, 291.09, 10.49),
(null, 'TACO', 194, 'Frutas e derivados', 'Figo, cru', 41.45, 0.97, 0.16, 0.0, 10.25, 1.79, 27.39, 11.31, 0.2, 0.0, 174.42, 0.79),
(null, 'TACO', 195, 'Frutas e derivados', 'Figo, enlatado, em calda', 184.36, 0.56, 0.15, 0.0, 50.34, 1.98, 32.62, 6.85, 0.5, 6.87, 39.35, 5.24),
(null, 'TACO', 196, 'Frutas e derivados', 'Fruta-pão, crua', 67.05, 1.08, 0.19, 0.0, 17.17, 5.55, 33.68, 24.03, 0.23, 0.8, 188.13, 9.87),
(null, 'TACO', 197, 'Frutas e derivados', 'Goiaba, branca, com casca, crua', 51.74, 0.9, 0.49, 0.0, 12.4, 6.33, 5.01, 7.04, 0.17, 0.0, 219.77, 99.19),
(null, 'TACO', 198, 'Frutas e derivados', 'Goiaba, doce em pasta', 268.96, 0.58, 0.0, 0.0, 74.12, 3.73, 10.06, 6.49, 0.4, 3.7, 164.81, 23.06),
(null, 'TACO', 199, 'Frutas e derivados', 'Goiaba, doce, cascão', 285.59, 0.41, 0.1, 0.0, 78.7, 4.37, 14.7, 9.67, 0.4, 11.03, 250.72, 34.33),
(null, 'TACO', 200, 'Frutas e derivados', 'Goiaba, vermelha, com casca, crua', 54.17, 1.09, 0.44, 0.0, 13.01, 6.22, 4.45, 6.89, 0.17, 0.0, 197.58, 80.6),
(null, 'TACO', 201, 'Frutas e derivados', 'Graviola, crua', 61.62, 0.85, 0.21, 0.0, 15.84, 1.91, 40.12, 23.5, 0.17, 4.16, 249.67, 19.14),
(null, 'TACO', 202, 'Frutas e derivados', 'Graviola, polpa, congelada', 38.27, 0.57, 0.14, 0.0, 9.78, 1.19, 5.98, 9.76, 0.1, 3.05, 169.96, 10.48),
(null, 'TACO', 203, 'Frutas e derivados', 'Jabuticaba, crua', 58.05, 0.61, 0.13, 0.0, 15.26, 2.3, 8.35, 17.78, 0.09, 0.0, 129.72, 16.17),
(null, 'TACO', 204, 'Frutas e derivados', 'Jaca, crua', 87.92, 1.4, 0.27, 0.0, 22.5, 2.39, 11.24, 40.05, 0.38, 1.8, 233.75, 14.82),
(null, 'TACO', 205, 'Frutas e derivados', 'Jambo, cru', 26.91, 0.89, 0.07, 0.0, 6.49, 5.07, 13.8, 14.18, 0.14, 21.66, 134.87, 3.77),
(null, 'TACO', 206, 'Frutas e derivados', 'Jamelão, cru', 41.01, 0.55, 0.11, 0.0, 10.63, 1.78, 3.09, 2.16, 0.05, 1.37, 394.34, 27.07),
(null, 'TACO', 207, 'Frutas e derivados', 'Kiwi, cru', 51.14, 1.34, 0.63, 0.0, 11.5, 2.65, 23.91, 10.58, 0.25, 0.0, 268.92, 70.78),
(null, 'TACO', 208, 'Frutas e derivados', 'Laranja, baía, crua', 45.44, 0.98, 0.1, 0.0, 11.47, 1.12, 35.41, 9.22, 0.14, 0.0, 174.15, 56.87),
(null, 'TACO', 209, 'Frutas e derivados', 'Laranja, baía, suco', 36.65, 0.65, 0.0, 0.0, 8.7, 0.0, 5.93, 7.8, 0.06, 0.0, 172.56, 94.48),
(null, 'TACO', 210, 'Frutas e derivados', 'Laranja, da terra, crua', 51.47, 1.08, 0.19, 0.0, 12.86, 3.98, 51.08, 14.06, 0.15, 0.83, 172.52, 34.68),
(null, 'TACO', 211, 'Frutas e derivados', 'Laranja, da terra, suco', 40.96, 0.67, 0.14, 0.0, 9.57, 1.03, 13.39, 10.11, 0.09, 0.0, 145.24, 44.32),
(null, 'TACO', 212, 'Frutas e derivados', 'Laranja, lima, crua', 45.7, 1.06, 0.08, 0.0, 11.53, 1.78, 31.47, 10.16, 0.12, 1.11, 129.87, 43.46),
(null, 'TACO', 213, 'Frutas e derivados', 'Laranja, lima, suco', 39.34, 0.71, 0.12, 0.0, 9.17, 0.42, 7.74, 10.89, 0.0, 0.0, 128.74, 41.3),
(null, 'TACO', 214, 'Frutas e derivados', 'Laranja, pêra, crua', 36.77, 1.04, 0.13, 0.0, 8.95, 0.77, 21.89, 8.61, 0.09, 0.0, 162.82, 53.73),
(null, 'TACO', 215, 'Frutas e derivados', 'Laranja, pêra, suco', 32.71, 0.74, 0.07, 0.0, 7.55, 0.0, 7.37, 7.59, 0.0, 0.0, 148.76, 73.34),
(null, 'TACO', 216, 'Frutas e derivados', 'Laranja, valência, crua', 46.11, 0.77, 0.16, 0.0, 11.72, 1.73, 33.74, 14.4, 0.09, 0.63, 157.9, 47.85),
(null, 'TACO', 217, 'Frutas e derivados', 'Laranja, valência, suco', 36.2, 0.48, 0.12, 0.0, 8.55, 0.42, 9.08, 9.59, 0.0, 0.0, 143.42, null),
(null, 'TACO', 218, 'Frutas e derivados', 'Limão, cravo, suco', 14.1, 0.33, 0.0, 0.0, 5.25, 0.0, 10.18, 8.86, 0.08, 0.0, 119.88, 32.78),
(null, 'TACO', 219, 'Frutas e derivados', 'Limão, galego, suco', 22.23, 0.57, 0.07, 0.0, 7.32, 0.0, 5.26, 5.92, 0.05, 0.0, 112.51, 34.5),
(null, 'TACO', 220, 'Frutas e derivados', 'Limão, tahiti, cru', 31.82, 0.94, 0.14, 0.0, 11.08, 1.18, 50.98, 9.7, 0.18, 1.25, 128.29, 38.24),
(null, 'TACO', 221, 'Frutas e derivados', 'Maçã, Argentina, com casca, crua', 62.53, 0.23, 0.25, 0.0, 16.59, 2.03, 3.39, 4.86, 0.05, 1.32, 117.48, 1.49),
(null, 'TACO', 222, 'Frutas e derivados', 'Maçã, Fuji, com casca, crua', 55.52, 0.29, 0.0, 0.0, 15.15, 1.35, 1.92, 2.04, 0.09, 0.0, 74.71, 2.41),
(null, 'TACO', 223, 'Frutas e derivados', 'Macaúba, crua', 404.28, 2.08, 40.66, 0.0, 13.95, 13.44, 66.53, 66.05, 0.81, 0.65, 305.81, 13.44),
(null, 'TACO', 224, 'Frutas e derivados', 'Mamão, doce em calda, drenado', 195.63, 0.19, 0.07, 0.0, 54.0, 1.31, 20.01, 5.81, 0.11, 2.91, 68.24, 3.9),
(null, 'TACO', 225, 'Frutas e derivados', 'Mamão, Formosa, cru', 45.34, 0.82, 0.12, 0.0, 11.55, 1.81, 24.87, 17.32, 0.23, 3.26, 221.8, 78.53),
(null, 'TACO', 226, 'Frutas e derivados', 'Mamão, Papaia, cru', 40.16, 0.46, 0.12, 0.0, 10.44, 1.04, 22.42, 22.18, 0.19, 1.63, 126.15, 82.21),
(null, 'TACO', 227, 'Frutas e derivados', 'Mamão verde, doce em calda, drenado', 209.38, 0.32, 0.1, 0.0, 57.64, 1.23, 12.44, 4.54, 0.15, 4.74, 8.67, 0.0),
(null, 'TACO', 228, 'Frutas e derivados', 'Manga, Haden, crua', 63.5, 0.41, 0.26, 0.0, 16.66, 1.58, 11.66, 7.82, 0.1, 0.55, 147.88, 17.41),
(null, 'TACO', 229, 'Frutas e derivados', 'Manga, Palmer, crua', 72.49, 0.41, 0.17, 0.0, 19.35, 1.63, 11.64, 8.72, 0.09, 1.86, 156.53, 65.52),
(null, 'TACO', 230, 'Frutas e derivados', 'Manga, polpa, congelada', 48.31, 0.38, 0.23, 0.0, 12.52, 1.07, 7.12, 9.49, 0.09, 6.73, 131.37, 24.9),
(null, 'TACO', 231, 'Frutas e derivados', 'Manga, Tommy Atkins, crua', 50.69, 0.86, 0.22, 0.0, 12.77, 2.07, 7.64, 7.4, 0.08, 0.0, 138.37, 7.94),
(null, 'TACO', 232, 'Frutas e derivados', 'Maracujá, cru', 68.44, 1.99, 2.1, 0.0, 12.26, 1.14, 5.39, 27.97, 0.56, 1.58, 338.42, 19.84),
(null, 'TACO', 233, 'Frutas e derivados', 'Maracujá, polpa, congelada', 38.76, 0.81, 0.18, 0.0, 9.6, 0.51, 4.61, 9.7, 0.29, 8.1, 227.91, 7.26),
(null, 'TACO', 234, 'Frutas e derivados', 'Maracujá, suco concentrado, envasado', 41.97, 0.77, 0.19, 0.0, 9.64, 0.35, 4.16, 4.16, 0.34, 21.69, 200.7, 13.68),
(null, 'TACO', 235, 'Frutas e derivados', 'Melancia, crua', 32.61, 0.88, 0.0, 0.0, 8.14, 0.12, 7.72, 9.63, 0.23, 0.0, 104.03, 6.15),
(null, 'TACO', 236, 'Frutas e derivados', 'Melão, cru', 29.37, 0.68, 0.0, 0.0, 7.53, 0.25, 2.86, 5.95, 0.23, 11.17, 216.0, 8.68),
(null, 'TACO', 237, 'Frutas e derivados', 'Mexerica, Murcote, crua', 57.59, 0.88, 0.13, 0.0, 14.86, 3.07, 33.07, 12.3, 0.07, 1.17, 158.54, 21.8),
(null, 'TACO', 238, 'Frutas e derivados', 'Mexerica, Rio, crua', 36.87, 0.65, 0.13, 0.0, 9.34, 2.73, 17.18, 8.21, 0.09, 1.82, 124.99, 111.97),
(null, 'TACO', 239, 'Frutas e derivados', 'Morango, cru', 30.15, 0.89, 0.31, 0.0, 6.82, 1.72, 10.9, 9.67, 0.32, 0.0, 184.4, 63.6),
(null, 'TACO', 240, 'Frutas e derivados', 'Nêspera, crua', 42.54, 0.31, 0.0, 0.0, 11.53, 2.96, 19.69, 9.72, 0.15, 0.0, 112.85, 3.16),
(null, 'TACO', 241, 'Frutas e derivados', 'Pequi, cru', 204.97, 2.34, 17.97, 0.0, 12.97, 19.04, 32.44, 29.77, 0.27, 0.0, 297.79, 8.28),
(null, 'TACO', 242, 'Frutas e derivados', 'Pêra, Park, crua', 60.59, 0.24, 0.23, 0.0, 16.07, 2.98, 8.71, 6.12, 0.32, 0.98, 102.22, 2.36),
(null, 'TACO', 243, 'Frutas e derivados', 'Pêra, Williams, crua', 53.31, 0.57, 0.11, 0.0, 14.02, 3.01, 8.28, 5.78, 0.09, 0.0, 115.87, 2.83),
(null, 'TACO', 244, 'Frutas e derivados', 'Pêssego, Aurora, cru', 36.33, 0.82, 0.0, 0.0, 9.32, 1.42, 3.23, 4.44, 0.22, 0.0, 123.79, 3.25),
(null, 'TACO', 245, 'Frutas e derivados', 'Pêssego, enlatado, em calda', 63.14, 0.71, 0.0, 0.0, 16.88, 1.02, 4.1, 4.04, 0.6, 3.2, 94.72, 0.0),
(null, 'TACO', 246, 'Frutas e derivados', 'Pinha, crua', 88.47, 1.49, 0.32, 0.0, 22.45, 3.36, 20.88, 30.54, 0.21, 1.34, 283.05, 35.9),
(null, 'TACO', 247, 'Frutas e derivados', 'Pitanga, crua', 41.42, 0.93, 0.17, 0.0, 10.24, 3.24, 17.88, 12.23, 0.4, 1.7, 113.44, 24.87),
(null, 'TACO', 248, 'Frutas e derivados', 'Pitanga, polpa, congelada', 19.11, 0.29, 0.12, 0.0, 4.76, 0.74, 7.79, 6.2, 0.37, 5.03, 87.31, 0.0),
(null, 'TACO', 249, 'Frutas e derivados', 'Romã, crua', 55.74, 0.4, 0.0, 0.0, 15.11, 0.44, 4.75, 12.7, 0.26, 0.59, 484.57, 8.12),
(null, 'TACO', 250, 'Frutas e derivados', 'Tamarindo, cru', 275.7, 3.21, 0.46, 0.0, 72.53, 6.45, 37.1, 59.11, 0.55, 0.36, 722.99, 7.25),
(null, 'TACO', 251, 'Frutas e derivados', 'Tangerina, Poncã, crua', 37.83, 0.85, 0.07, 0.0, 9.61, 0.94, 12.89, 7.73, 0.11, 0.0, 131.44, 48.82),
(null, 'TACO', 252, 'Frutas e derivados', 'Tangerina, Poncã, suco', 36.11, 0.52, 0.0, 0.0, 8.8, 0.0, 4.28, 6.46, 0.0, 0.0, 119.0, 41.75),
(null, 'TACO', 253, 'Frutas e derivados', 'Tucumã, cru', 262.02, 2.09, 19.08, 0.0, 26.47, 12.65, 46.34, 121.01, 0.57, 3.89, 401.17, 17.99),
(null, 'TACO', 254, 'Frutas e derivados', 'Umbu, cru', 37.02, 0.84, 0.0, 0.0, 9.4, 1.98, 11.56, 11.35, 0.09, 0.0, 151.83, 24.06),
(null, 'TACO', 255, 'Frutas e derivados', 'Umbu, polpa, congelada', 33.94, 0.51, 0.07, 0.0, 8.79, 1.34, 10.71, 8.12, 0.21, 5.77, 153.88, 3.95),
(null, 'TACO', 256, 'Frutas e derivados', 'Uva, Itália, crua', 52.87, 0.75, 0.2, 0.0, 13.57, 0.92, 6.66, 4.98, 0.14, 0.0, 161.94, 3.29),
(null, 'TACO', 257, 'Frutas e derivados', 'Uva, Rubi, crua', 49.06, 0.61, 0.16, 0.0, 12.7, 0.93, 7.62, 5.83, 0.17, 7.92, 158.89, 1.86),
(null, 'TACO', 258, 'Frutas e derivados', 'Uva, suco concentrado, envasado', 57.66, 0.0, 0.0, 0.0, 14.71, 0.23, 9.32, 7.06, 0.12, 9.58, 53.73, 20.97),
(null, 'TACO', 259, 'Gorduras e óleos', 'Azeite, de dendê', 884.0, 0.0, 100.0, 0.0, 0.0, 0.0, null, null, null, null, null, null),
(null, 'TACO', 260, 'Gorduras e óleos', 'Azeite, de oliva, extra virgem', 884.0, 0.0, 100.0, 0.0, 0.0, 0.0, null, null, null, null, null, null),
(null, 'TACO', 261, 'Gorduras e óleos', 'Manteiga, com sal', 725.97, 0.41, 82.36, 200.55, 0.06, 0.0, 9.42, 1.47, 0.15, 578.69, 14.78, 0.0),
(null, 'TACO', 262, 'Gorduras e óleos', 'Manteiga, sem sal', 757.54, 0.4, 86.04, 213.95, 0.0, 0.0, 3.61, 1.43, 0.0, 3.85, 5.2, 0.0),
(null, 'TACO', 263, 'Gorduras e óleos', 'Margarina, com óleo hidrogenado, com sal (65% de lipídeos)', 596.12, 0.0, 67.43, 0.0, 0.0, 0.0, 5.56, 1.13, 0.09, 894.04, 21.42, 0.0),
(null, 'TACO', 264, 'Gorduras e óleos', 'Margarina, com óleo hidrogenado, sem sal (80% de lipídeos)', 722.53, 0.0, 81.73, 0.0, 0.0, 0.0, 2.6, 0.54, 0.05, 77.89, 1.77, 0.0),
(null, 'TACO', 265, 'Gorduras e óleos', 'Margarina, com óleo interesterificado, com sal (65%de lipídeos)', 594.45, 0.0, 67.25, 0.0, 0.0, 0.0, 4.54, 1.23, 0.0, 560.8, 14.71, 0.0),
(null, 'TACO', 266, 'Gorduras e óleos', 'Margarina, com óleo interesterificado, sem sal (65% de lipídeos)', 593.14, 0.0, 67.1, 0.0, 0.0, 0.0, 4.96, 1.15, 0.08, 33.19, 4.73, 0.0),
(null, 'TACO', 267, 'Gorduras e óleos', 'Óleo, de babaçu', 884.0, 0.0, 100.0, 0.0, 0.0, 0.0, null, null, null, null, null, null),
(null, 'TACO', 268, 'Gorduras e óleos', 'Óleo, de canola', 884.0, 0.0, 100.0, 0.0, 0.0, 0.0, null, null, null, null, null, null),
(null, 'TACO', 269, 'Gorduras e óleos', 'Óleo, de girassol', 884.0, 0.0, 100.0, 0.0, 0.0, 0.0, null, null, null, null, null, null),
(null, 'TACO', 270, 'Gorduras e óleos', 'Óleo, de milho', 884.0, 0.0, 100.0, 0.0, 0.0, 0.0, null, null, null, null, null, null),
(null, 'TACO', 271, 'Gorduras e óleos', 'Óleo, de pequi', 884.0, 0.0, 100.0, 0.0, 0.0, 0.0, null, null, null, null, null, null),
(null, 'TACO', 272, 'Gorduras e óleos', 'Óleo, de soja', 884.0, 0.0, 100.0, 0.0, 0.0, 0.0, null, null, null, null, null, null),
(null, 'TACO', 273, 'Pescados e frutos do mar', 'Abadejo, filé, congelado, assado', 111.62, 23.52, 1.24, 102.8, 0.0, 0.0, 22.61, 20.25, 0.53, 334.39, 155.64, null),
(null, 'TACO', 274, 'Pescados e frutos do mar', 'Abadejo, filé, congelado,cozido', 91.1, 19.35, 0.94, 86.86, 0.0, 0.0, 16.73, 15.74, 0.33, 189.34, 145.67, null),
(null, 'TACO', 275, 'Pescados e frutos do mar', 'Abadejo, filé, congelado, cru', 59.11, 13.08, 0.36, 31.41, 0.0, 0.0, 10.17, 14.5, 0.11, 78.52, 148.35, null),
(null, 'TACO', 276, 'Pescados e frutos do mar', 'Abadejo, filé, congelado, grelhado', 129.64, 27.61, 1.3, 135.85, 0.0, 0.0, 20.17, 22.11, 0.33, 305.09, 278.64, null),
(null, 'TACO', 277, 'Pescados e frutos do mar', 'Atum, conserva em óleo', 165.91, 26.19, 6.0, 52.94, 0.0, 0.0, 6.52, 29.48, 1.23, 362.15, 279.86, null),
(null, 'TACO', 278, 'Pescados e frutos do mar', 'Atum, fresco, cru', 117.5, 25.68, 0.87, 47.8, 0.0, 0.0, 6.69, 32.23, 1.27, 30.3, 307.76, null),
(null, 'TACO', 279, 'Pescados e frutos do mar', 'Bacalhau, salgado, cru', 135.89, 29.04, 1.32, 138.88, 0.0, 0.0, 156.97, 49.47, 0.85, 13585.06, 433.9, null),
(null, 'TACO', 280, 'Pescados e frutos do mar', 'Bacalhau, salgado, refogado', 139.66, 23.98, 3.61, 111.97, 1.22, null, 59.12, 15.06, 0.15, 1256.28, 50.22, 0.0),
(null, 'TACO', 281, 'Pescados e frutos do mar', 'Cação, posta, com farinha de trigo, frita', 208.33, 24.95, 9.95, 74.91, 3.1, 0.54, 30.44, 25.51, 1.0, 160.03, 419.89, null),
(null, 'TACO', 282, 'Pescados e frutos do mar', 'Cação, posta, cozida', 116.01, 25.59, 0.75, 83.25, 0.0, 0.0, 10.32, 21.12, 0.32, 114.91, 248.64, null),
(null, 'TACO', 283, 'Pescados e frutos do mar', 'Cação, posta, crua', 83.33, 17.85, 0.79, 36.13, 0.0, 0.0, 8.7, 19.3, 0.2, 176.02, 299.02, null),
(null, 'TACO', 284, 'Pescados e frutos do mar', 'Camarão, Rio Grande, grande, cozido', 90.01, 18.97, 1.0, 240.85, 0.0, 0.0, 89.74, 18.91, 1.28, 366.55, 101.73, null),
(null, 'TACO', 285, 'Pescados e frutos do mar', 'Camarão, Rio Grande, grande, cru', 47.18, 9.99, 0.5, 123.99, 0.0, 0.0, 51.12, 27.37, 0.67, 201.13, 72.01, null),
(null, 'TACO', 286, 'Pescados e frutos do mar', 'Camarão, Sete Barbas, sem cabeça, com casca, frito', 231.25, 18.39, 15.62, 283.14, 2.88, 0.0, 959.7, 73.97, 2.44, 99.06, 106.77, null),
(null, 'TACO', 287, 'Pescados e frutos do mar', 'Caranguejo, cozido', 82.72, 18.48, 0.42, 84.61, 0.0, 0.0, 357.15, 52.23, 2.86, 360.11, 185.83, 0.0),
(null, 'TACO', 288, 'Pescados e frutos do mar', 'Corimba, cru', 128.16, 17.37, 5.99, 40.23, -0.03, 0.0, 40.05, 22.77, 0.5, 47.01, 316.74, null),
(null, 'TACO', 289, 'Pescados e frutos do mar', 'Corimbatá, assado', 261.45, 19.9, 19.57, 80.09, 0.0, 0.0, 22.3, 24.21, 0.97, 40.43, 326.5, null),
(null, 'TACO', 290, 'Pescados e frutos do mar', 'Corimbatá, cozido', 238.7, 20.13, 16.93, 74.62, 0.0, 0.0, 64.69, 22.83, 0.62, 37.17, 253.99, null),
(null, 'TACO', 291, 'Pescados e frutos do mar', 'Corvina de água doce, crua', 101.01, 18.92, 2.24, 73.11, 0.0, 0.0, 39.43, 24.5, 0.26, 45.09, 293.02, null),
(null, 'TACO', 292, 'Pescados e frutos do mar', 'Corvina do mar, crua', 94.0, 18.57, 1.58, 67.07, 0.0, 0.0, null, 23.75, 0.38, 67.97, 338.7, null),
(null, 'TACO', 293, 'Pescados e frutos do mar', 'Corvina grande, assada', 146.53, 26.77, 3.57, 117.05, 0.0, 0.0, 60.23, 24.1, 0.54, 85.35, 291.46, null),
(null, 'TACO', 294, 'Pescados e frutos do mar', 'Corvina grande, cozida', 100.08, 23.44, 2.56, 122.56, 0.0, 0.0, 69.37, 22.22, 0.58, 68.39, 194.04, null),
(null, 'TACO', 295, 'Pescados e frutos do mar', 'Dourada de água doce, fresca', 131.21, 18.81, 5.64, 51.99, 0.0, 0.0, 12.13, 26.26, 0.15, 40.3, 392.51, null),
(null, 'TACO', 296, 'Pescados e frutos do mar', 'Lambari, congelado, cru', 130.84, 16.81, 6.55, 158.66, 0.0, 0.0, 1181.28, 44.69, 0.91, 47.92, 244.4, null),
(null, 'TACO', 297, 'Pescados e frutos do mar', 'Lambari, congelado, frito', 326.87, 28.43, 22.78, 246.32, 0.0, 0.0, 1881.04, 66.29, 0.81, 64.55, 331.17, null),
(null, 'TACO', 298, 'Pescados e frutos do mar', 'Lambari, fresco, cru', 151.6, 15.65, 9.4, 144.25, 0.0, 0.0, 590.27, 31.61, 0.63, 41.11, 207.36, null),
(null, 'TACO', 299, 'Pescados e frutos do mar', 'Manjuba, com farinha de trigo, frita', 343.55, 23.45, 22.59, 281.75, 10.24, 0.36, 763.31, 46.9, 3.04, 36.52, 319.26, null),
(null, 'TACO', 300, 'Pescados e frutos do mar', 'Manjuba, frita', 349.33, 30.14, 24.46, 270.34, 0.0, 0.0, 575.03, 31.66, 0.92, 40.61, 318.18, null),
(null, 'TACO', 301, 'Pescados e frutos do mar', 'Merluza, filé, assado', 121.91, 26.6, 0.92, 90.97, 0.0, 0.0, 35.91, 20.27, 0.37, 119.95, 363.57, null),
(null, 'TACO', 302, 'Pescados e frutos do mar', 'Merluza, filé, cru', 89.13, 16.61, 2.02, 57.18, 0.0, 0.0, 20.4, 27.02, 0.19, 79.5, 339.53, null),
(null, 'TACO', 303, 'Pescados e frutos do mar', 'Merluza, filé, frito', 191.63, 26.93, 8.5, 109.1, 0.0, 0.0, 35.63, 38.14, 0.38, 89.96, 446.62, null),
(null, 'TACO', 304, 'Pescados e frutos do mar', 'Pescada, branca, crua', 110.88, 16.26, 4.59, 50.77, 0.0, 0.0, 15.74, 19.2, 0.16, 76.17, 261.4, null),
(null, 'TACO', 305, 'Pescados e frutos do mar', 'Pescada, branca, frita', 223.04, 27.36, 11.78, 165.44, 0.0, 0.0, 378.27, 30.08, 0.51, 107.23, 355.15, null),
(null, 'TACO', 306, 'Pescados e frutos do mar', 'Pescada, filé, com farinha de trigo, frito', 283.43, 21.44, 19.11, 72.97, 5.03, 0.0, 26.43, 28.4, 0.94, 90.51, 216.37, null),
(null, 'TACO', 307, 'Pescados e frutos do mar', 'Pescada, filé, cru', 107.21, 16.65, 4.0, 64.84, 0.0, 0.0, 13.55, 22.8, 0.17, 77.5, 253.06, null),
(null, 'TACO', 308, 'Pescados e frutos do mar', 'Pescada, filé, frito', 154.27, 28.59, 3.57, 80.81, 0.0, 0.0, 10.32, 21.12, 0.32, 114.91, 248.64, null),
(null, 'TACO', 309, 'Pescados e frutos do mar', 'Pescada, filé, molho escabeche', 141.96, 11.75, 8.02, 43.4, 5.02, 0.78, 20.12, 18.06, 1.47, 51.29, 208.24, 6.89),
(null, 'TACO', 310, 'Pescados e frutos do mar', 'Pescadinha, crua', 76.41, 15.48, 1.14, 83.61, 0.0, 0.0, 331.6, 33.77, 0.55, 120.34, 303.83, null),
(null, 'TACO', 311, 'Pescados e frutos do mar', 'Pintado, assado', 191.56, 36.45, 3.98, 125.96, 0.0, 0.0, 113.54, 42.36, 0.78, 80.95, 527.15, null),
(null, 'TACO', 312, 'Pescados e frutos do mar', 'Pintado, cru', 91.08, 18.56, 1.31, 50.3, 0.0, 0.0, 12.0, 23.7, 0.22, 43.34, 293.65, null),
(null, 'TACO', 313, 'Pescados e frutos do mar', 'Pintado, grelhado', 152.19, 30.8, 2.29, 99.3, 0.0, 0.0, 68.98, 26.74, 0.48, 53.09, 360.15, null),
(null, 'TACO', 314, 'Pescados e frutos do mar', 'Porquinho, cru', 93.02, 20.49, 0.61, 48.61, 0.0, 0.0, 25.88, 24.35, 0.39, 66.73, 313.42, null),
(null, 'TACO', 315, 'Pescados e frutos do mar', 'Salmão, filé, com pele, fresco, grelhado', 228.73, 23.92, 14.04, 85.31, 0.0, 0.0, 28.76, 27.79, 0.54, 85.14, 383.94, null),
(null, 'TACO', 316, 'Pescados e frutos do mar', 'Salmão, sem pele, fresco, cru', 169.78, 19.25, 9.71, 53.03, 0.0, 0.0, 8.75, 27.42, 0.24, 64.24, 376.5, null),
(null, 'TACO', 317, 'Pescados e frutos do mar', 'Salmão, sem pele, fresco, grelhado', 242.71, 26.14, 14.53, 72.82, 0.0, 0.0, 15.09, 37.86, 0.37, 95.81, 517.9, null),
(null, 'TACO', 318, 'Pescados e frutos do mar', 'Sardinha, assada', 164.35, 32.18, 2.99, 108.99, 0.0, 0.0, 437.73, 51.36, 1.25, 74.47, 574.34, null),
(null, 'TACO', 319, 'Pescados e frutos do mar', 'Sardinha, conserva em óleo', 284.98, 15.94, 24.05, 72.57, 0.0, 0.0, 550.24, 35.27, 3.54, 665.84, 367.13, null),
(null, 'TACO', 320, 'Pescados e frutos do mar', 'Sardinha, frita', 257.04, 33.38, 12.69, 102.87, 0.0, 0.0, 482.07, 38.83, 1.12, 60.1, 459.94, null),
(null, 'TACO', 321, 'Pescados e frutos do mar', 'Sardinha, inteira, crua', 113.9, 21.08, 2.65, 60.5, 0.0, 0.0, 167.33, 28.53, 1.34, 60.39, 312.37, null),
(null, 'TACO', 322, 'Pescados e frutos do mar', 'Tucunaré, filé, congelado, cru', 87.69, 17.96, 1.22, 46.9, -0.05, 0.0, 19.22, 25.64, 0.27, 56.55, 288.06, null),
(null, 'TACO', 323, 'Carnes e derivados', 'Apresuntado', 128.86, 13.45, 6.69, 37.67, 2.86, 0.0, 22.58, 15.26, 0.88, 942.93, 270.07, 0.0),
(null, 'TACO', 324, 'Carnes e derivados', 'Caldo de carne, tablete', 240.62, 7.82, 16.57, 0.0, 15.05, 0.58, 129.03, 22.06, 0.0, 22179.67, 218.15, null),
(null, 'TACO', 325, 'Carnes e derivados', 'Caldo de galinha, tablete', 251.45, 6.28, 20.42, 2.11, 10.65, 11.81, 16.36, 12.79, 0.69, 22299.9, 68.03, null),
(null, 'TACO', 326, 'Carnes e derivados', 'Carne, bovina, acém, moído, cozido', 212.42, 26.69, 10.92, 103.13, 0.0, 0.0, 4.03, 17.07, 2.65, 52.36, 255.71, null),
(null, 'TACO', 327, 'Carnes e derivados', 'Carne, bovina, acém, moído, cru', 136.56, 19.42, 5.95, 57.94, 0.0, 0.0, 2.61, 14.14, 1.76, 48.61, 237.3, null),
(null, 'TACO', 328, 'Carnes e derivados', 'Carne, bovina, acém, sem gordura, cozido', 214.61, 27.27, 10.88, 106.75, 0.0, 0.0, 7.11, 14.44, 2.37, 56.17, 254.42, null),
(null, 'TACO', 329, 'Carnes e derivados', 'Carne, bovina, acém, sem gordura, cru', 144.03, 20.82, 6.11, 53.37, 0.0, 0.0, 4.72, 13.28, 1.51, 49.85, 233.65, null),
(null, 'TACO', 330, 'Carnes e derivados', 'Carne, bovina, almôndegas, cruas', 189.26, 12.31, 11.2, 33.6, 9.79, null, 22.23, 23.75, 1.56, 621.25, 328.24, null),
(null, 'TACO', 331, 'Carnes e derivados', 'Carne, bovina, almôndegas, fritas', 271.81, 18.16, 15.78, 36.38, 14.29, null, 26.76, 48.12, 1.91, 1030.26, 536.1, null),
(null, 'TACO', 332, 'Carnes e derivados', 'Carne, bovina, bucho, cozido', 133.02, 21.64, 4.5, 245.47, 0.0, 0.0, 13.21, 7.41, 0.58, 38.2, 69.81, null),
(null, 'TACO', 333, 'Carnes e derivados', 'Carne, bovina, bucho, cru', 137.3, 20.53, 5.5, 144.9, 0.0, 0.0, 9.07, 6.4, 0.47, 45.0, 84.57, null),
(null, 'TACO', 334, 'Carnes e derivados', 'Carne, bovina, capa de contra-filé, com gordura, crua', 216.91, 19.2, 14.96, 62.81, 0.0, 0.0, 5.86, 17.45, 1.51, 57.54, 266.89, null),
(null, 'TACO', 335, 'Carnes e derivados', 'Carne, bovina, capa de contra-filé, com gordura, grelhada', 311.7, 30.69, 20.03, 120.43, 0.0, 0.0, 7.26, 18.38, 2.59, 80.51, 323.45, null),
(null, 'TACO', 336, 'Carnes e derivados', 'Carne, bovina, capa de contra-filé, sem gordura, crua', 131.06, 21.54, 4.33, 58.35, 0.0, 0.0, 6.5, 19.59, 2.04, 79.17, 325.43, null),
(null, 'TACO', 337, 'Carnes e derivados', 'Carne, bovina, capa de contra-filé, sem gordura, grelhada', 239.44, 35.06, 9.95, 80.29, -0.01, 0.0, 8.84, 25.61, 2.84, 82.75, 384.84, null),
(null, 'TACO', 338, 'Carnes e derivados', 'Carne, bovina, charque, cozido', 262.78, 36.36, 11.92, 113.43, 0.0, 0.0, 14.85, 12.81, 3.45, 1442.7, 89.57, null),
(null, 'TACO', 339, 'Carnes e derivados', 'Carne, bovina, charque, cru', 248.86, 22.71, 16.84, 80.69, 0.0, 0.0, 15.18, 13.36, 1.53, 5875.03, 236.26, null),
(null, 'TACO', 340, 'Carnes e derivados', 'Carne, bovina, contra-filé, à milanesa', 351.59, 20.61, 24.0, 99.36, 12.17, 0.37, 14.67, 27.04, 2.9, 77.09, 270.96, null),
(null, 'TACO', 341, 'Carnes e derivados', 'Carne, bovina, contra-filé de costela, cru', 202.44, 19.8, 13.07, 52.31, 0.0, 0.0, 3.16, 14.0, 1.56, 38.52, 245.07, null),
(null, 'TACO', 342, 'Carnes e derivados', 'Carne, bovina, contra-filé de costela, grelhado', 274.91, 29.88, 16.33, 97.87, 0.0, 0.0, 4.29, 23.57, 2.79, 50.88, 382.74, null),
(null, 'TACO', 343, 'Carnes e derivados', 'Carne, bovina, contra-filé, com gordura, cru', 205.86, 21.15, 12.81, 72.65, 0.0, 0.0, 3.67, 18.16, 1.31, 44.13, 284.65, null),
(null, 'TACO', 344, 'Carnes e derivados', 'Carne, bovina, contra-filé, com gordura, grelhado', 278.05, 32.4, 15.49, 143.86, 0.0, 0.0, 4.46, 18.66, 2.35, 57.07, 351.86, null),
(null, 'TACO', 345, 'Carnes e derivados', 'Carne, bovina, contra-filé, sem gordura, cru', 156.62, 24.0, 6.0, 59.46, 0.0, 0.0, 4.2, 20.63, 1.68, 52.89, 334.62, null),
(null, 'TACO', 346, 'Carnes e derivados', 'Carne, bovina, contra-filé, sem gordura, grelhado', 193.69, 35.88, 4.49, 101.9, 0.0, 0.0, 5.0, 21.06, 2.35, 57.51, 386.47, null),
(null, 'TACO', 347, 'Carnes e derivados', 'Carne, bovina, costela, assada', 373.04, 28.81, 27.72, 94.59, 0.0, 0.0, 28.01, 19.55, 2.18, 91.86, 270.01, null),
(null, 'TACO', 348, 'Carnes e derivados', 'Carne, bovina, costela, crua', 357.72, 16.71, 31.75, 44.19, 0.0, 0.0, null, 11.68, 1.2, 70.0, 151.16, null),
(null, 'TACO', 349, 'Carnes e derivados', 'Carne, bovina, coxão duro, sem gordura, cozido', 216.62, 31.88, 8.92, 71.1, 0.0, 0.0, 3.98, 13.79, 1.7, 41.1, 251.66, null),
(null, 'TACO', 350, 'Carnes e derivados', 'Carne, bovina, coxão duro, sem gordura, cru', 147.97, 21.51, 6.22, 59.98, 0.0, 0.0, 2.95, 21.11, 1.89, 48.55, 357.88, null),
(null, 'TACO', 351, 'Carnes e derivados', 'Carne, bovina, coxão mole, sem gordura, cozido', 218.68, 32.38, 8.91, 84.15, 0.0, 0.0, 3.73, 13.47, 2.56, 43.5, 238.51, null),
(null, 'TACO', 352, 'Carnes e derivados', 'Carne, bovina, coxão mole, sem gordura, cru', 169.07, 21.23, 8.69, 83.82, 0.0, 0.0, 2.99, 20.72, 1.89, 60.53, 334.9, null),
(null, 'TACO', 353, 'Carnes e derivados', 'Carne, bovina, cupim, assado', 330.1, 28.63, 23.04, 90.8, 0.0, 0.0, 7.62, 18.21, 2.7, 71.59, 321.07, null),
(null, 'TACO', 354, 'Carnes e derivados', 'Carne, bovina, cupim, cru', 221.4, 19.54, 15.3, 50.95, 0.0, 0.0, 3.57, 12.76, 1.13, 46.86, 150.58, null),
(null, 'TACO', 355, 'Carnes e derivados', 'Carne, bovina, fígado, cru', 141.05, 20.71, 5.36, 392.88, 1.11, 0.0, 4.16, 12.42, 5.63, 75.92, 264.5, null),
(null, 'TACO', 356, 'Carnes e derivados', 'Carne, bovina, fígado, grelhado', 225.03, 29.86, 9.01, 601.47, 4.2, 0.0, 5.56, 9.7, 5.79, 82.19, 309.37, null),
(null, 'TACO', 357, 'Carnes e derivados', 'Carne, bovina, filé mingnon, sem gordura, cru', 142.86, 21.6, 5.61, 54.76, 0.0, 0.0, 2.93, 21.39, 1.92, 48.86, 321.53, null),
(null, 'TACO', 358, 'Carnes e derivados', 'Carne, bovina, filé mingnon, sem gordura, grelhado', 219.7, 32.8, 8.83, 102.88, 0.0, 0.0, 4.31, 28.26, 2.87, 57.91, 325.98, null),
(null, 'TACO', 359, 'Carnes e derivados', 'Carne, bovina, flanco, sem gordura, cozido', 195.58, 29.38, 7.77, 62.0, 0.0, 0.0, 3.53, 13.61, 2.77, 41.68, 248.8, null),
(null, 'TACO', 360, 'Carnes e derivados', 'Carne, bovina, flanco, sem gordura, cru', 141.46, 20.0, 6.22, 50.3, 0.0, 0.0, 2.81, 17.85, 1.58, 54.22, 324.11, null),
(null, 'TACO', 361, 'Carnes e derivados', 'Carne, bovina, fraldinha, com gordura, cozida', 338.45, 24.24, 26.05, 64.87, 0.0, 0.0, 3.21, 14.48, 2.03, 38.78, 206.76, null),
(null, 'TACO', 362, 'Carnes e derivados', 'Carne, bovina, fraldinha, com gordura, crua', 220.72, 17.58, 16.15, 54.34, 0.0, 0.0, 3.11, 16.12, 1.54, 51.2, 274.12, null),
(null, 'TACO', 363, 'Carnes e derivados', 'Carne, bovina, lagarto, cozido', 222.47, 32.86, 9.11, 55.7, 0.0, 0.0, 3.53, 12.96, 1.85, 47.54, 254.44, null),
(null, 'TACO', 364, 'Carnes e derivados', 'Carne, bovina, lagarto, cru', 134.86, 20.54, 5.23, 55.79, 0.0, 0.0, 2.59, 19.67, 1.32, 53.56, 361.84, null),
(null, 'TACO', 365, 'Carnes e derivados', 'Carne, bovina, língua, cozida', 314.9, 21.37, 24.8, 105.07, 0.0, 0.0, 5.93, 11.54, 2.07, 59.06, 175.29, null),
(null, 'TACO', 366, 'Carnes e derivados', 'Carne, bovina, língua, crua', 215.25, 17.09, 15.77, 117.85, 0.0, 0.0, 5.04, 15.3, 1.7, 73.05, 250.71, null),
(null, 'TACO', 367, 'Carnes e derivados', 'Carne, bovina, maminha, crua', 152.77, 20.93, 7.03, 50.8, 0.0, 0.0, 2.83, 15.66, 1.15, 37.42, 273.66, null),
(null, 'TACO', 368, 'Carnes e derivados', 'Carne, bovina, maminha, grelhada', 153.09, 30.74, 2.42, 87.7, 0.0, 0.0, 4.17, 20.89, 2.43, 58.12, 386.42, null),
(null, 'TACO', 369, 'Carnes e derivados', 'Carne, bovina, miolo de alcatra, sem gordura, cru', 162.87, 21.61, 7.83, 60.37, 0.0, 0.0, 3.19, 20.02, 1.97, 43.05, 298.74, null),
(null, 'TACO', 370, 'Carnes e derivados', 'Carne, bovina, miolo de alcatra, sem gordura, grelhado', 241.36, 31.93, 11.64, 92.2, 0.0, 0.0, 4.51, 25.97, 3.17, 51.62, 385.11, null),
(null, 'TACO', 371, 'Carnes e derivados', 'Carne, bovina, músculo, sem gordura, cozido', 193.8, 31.23, 6.7, 56.15, 0.0, 0.0, 4.98, 13.42, 2.36, 61.79, 252.56, null),
(null, 'TACO', 372, 'Carnes e derivados', 'Carne, bovina, músculo, sem gordura, cru', 141.58, 21.56, 5.49, 50.94, 0.0, 0.0, 3.64, 17.45, 1.86, 66.08, 295.84, null),
(null, 'TACO', 373, 'Carnes e derivados', 'Carne, bovina, paleta, com gordura, crua', 158.71, 21.41, 7.46, 58.26, 0.0, 0.0, 4.36, 14.15, 1.76, 64.9, 249.68, null),
(null, 'TACO', 374, 'Carnes e derivados', 'Carne, bovina, paleta, sem gordura, cozida', 193.65, 29.72, 7.4, 55.61, 0.0, 0.0, 5.64, 17.66, 2.17, 57.62, 249.81, null),
(null, 'TACO', 375, 'Carnes e derivados', 'Carne, bovina, paleta, sem gordura, crua', 140.94, 21.03, 5.67, 42.25, 0.0, 0.0, 3.62, 17.51, 1.93, 65.86, 319.43, null),
(null, 'TACO', 376, 'Carnes e derivados', 'Carne, bovina, patinho, sem gordura, cru', 133.47, 21.72, 4.51, 55.61, 0.0, 0.0, 3.3, 20.1, 1.78, 49.13, 317.61, null),
(null, 'TACO', 377, 'Carnes e derivados', 'Carne, bovina, patinho, sem gordura, grelhado', 219.26, 35.9, 7.31, 125.68, 0.0, 0.0, 4.8, 27.26, 3.03, 60.29, 420.96, null),
(null, 'TACO', 378, 'Carnes e derivados', 'Carne, bovina, peito, sem gordura, cozido', 338.47, 22.25, 26.99, 99.54, 0.0, 0.0, 4.03, 13.87, 1.6, 55.71, 204.49, null),
(null, 'TACO', 379, 'Carnes e derivados', 'Carne, bovina, peito, sem gordura, cru', 259.28, 17.56, 20.43, 59.3, 0.0, 0.0, 3.94, 15.32, 1.31, 63.76, 241.4, null),
(null, 'TACO', 380, 'Carnes e derivados', 'Carne, bovina, picanha, com gordura, crua', 212.88, 18.82, 14.69, 59.55, 0.0, 0.0, 2.42, 14.22, 1.71, 37.62, 231.65, null),
(null, 'TACO', 381, 'Carnes e derivados', 'Carne, bovina, picanha, com gordura, grelhada', 288.77, 26.42, 19.51, 91.76, 0.0, 0.0, 4.0, 24.0, 3.2, 60.0, 355.0, null),
(null, 'TACO', 382, 'Carnes e derivados', 'Carne, bovina, picanha, sem gordura, crua', 133.52, 21.25, 4.74, 75.23, 0.0, 0.0, 3.39, 20.25, 2.13, 61.15, 322.5, null),
(null, 'TACO', 383, 'Carnes e derivados', 'Carne, bovina, picanha, sem gordura, grelhada', 238.47, 31.91, 11.33, 99.71, 0.0, 0.0, 4.43, 25.42, 3.55, 60.66, 376.6, null),
(null, 'TACO', 384, 'Carnes e derivados', 'Carne, bovina, seca, cozida', 312.8, 26.93, 21.93, 100.14, 0.0, 0.0, 12.76, 11.9, 1.88, 1943.18, 86.03, null),
(null, 'TACO', 385, 'Carnes e derivados', 'Carne, bovina, seca, crua', 312.75, 19.66, 25.37, 91.55, 0.0, 0.0, 14.11, 12.22, 1.33, 4439.55, 190.15, null),
(null, 'TACO', 386, 'Carnes e derivados', 'Coxinha de frango, frita', 283.05, 9.61, 11.84, 14.81, 34.52, 4.97, 18.33, 16.78, 1.26, 532.13, 166.21, 0.0),
(null, 'TACO', 387, 'Carnes e derivados', 'Croquete, de carne, cru', 245.77, 12.04, 15.56, 29.85, 13.95, null, 15.5, 23.64, 2.51, 710.64, 221.4, 0.0),
(null, 'TACO', 388, 'Carnes e derivados', 'Croquete, de carne, frito', 346.74, 16.86, 22.67, 38.1, 18.15, null, 18.09, 29.52, 2.31, 916.41, 313.02, 0.0),
(null, 'TACO', 389, 'Carnes e derivados', 'Empada de frango, pré-cozida, assada', 358.19, 6.94, 15.61, 22.72, 47.49, 2.16, 15.61, 18.3, 1.19, 524.93, 137.66, null),
(null, 'TACO', 390, 'Carnes e derivados', 'Empada, de frango, pré-cozida', 377.48, 7.34, 22.89, 23.28, 35.53, 2.22, 13.56, 17.33, 0.75, 770.73, 156.36, null),
(null, 'TACO', 391, 'Carnes e derivados', 'Frango, asa, com pele, crua', 213.19, 18.1, 15.07, 113.45, 0.0, 0.0, 10.92, 23.22, 0.57, 96.3, 211.16, null),
(null, 'TACO', 392, 'Carnes e derivados', 'Frango, caipira, inteiro, com pele, cozido', 242.89, 23.88, 15.62, 109.55, 0.0, 0.0, 16.76, 18.35, 1.66, 56.09, 210.01, null),
(null, 'TACO', 393, 'Carnes e derivados', 'Frango, caipira, inteiro, sem pele, cozido', 195.76, 29.57, 7.7, 105.52, 0.0, 0.0, 66.14, 23.17, 2.12, 53.24, 223.59, null),
(null, 'TACO', 394, 'Carnes e derivados', 'Frango, coração, cru', 221.5, 12.58, 18.6, 159.24, 0.0, 0.0, 5.51, 19.83, 4.09, 95.06, 220.07, null),
(null, 'TACO', 395, 'Carnes e derivados', 'Frango, coração, grelhado', 207.27, 22.44, 12.1, 280.36, 0.61, 0.0, 8.35, 20.12, 6.53, 128.24, 242.69, null),
(null, 'TACO', 396, 'Carnes e derivados', 'Frango, coxa, com pele, assada', 215.12, 28.49, 10.36, 145.48, 0.06, 0.0, 8.34, 13.93, 1.22, 94.84, 318.11, null),
(null, 'TACO', 397, 'Carnes e derivados', 'Frango, coxa, com pele, crua', 161.47, 17.09, 9.81, 97.4, 0.0, 0.0, 8.0, 25.81, 0.7, 94.96, 274.73, null),
(null, 'TACO', 398, 'Carnes e derivados', 'Frango, coxa, sem pele, cozida', 167.43, 26.86, 5.85, 132.92, 0.0, 0.0, 11.78, 11.14, 0.83, 64.34, 191.14, null),
(null, 'TACO', 399, 'Carnes e derivados', 'Frango, coxa, sem pele, crua', 119.95, 17.81, 4.86, 90.56, 0.02, 0.0, 7.97, 27.23, 0.78, 98.37, 291.19, null),
(null, 'TACO', 400, 'Carnes e derivados', 'Frango, fígado, cru', 106.48, 17.59, 3.49, 340.58, -0.02, 0.0, 5.61, 27.83, 9.54, 82.43, 280.5, null),
(null, 'TACO', 401, 'Carnes e derivados', 'Frango, filé, à milanesa', 220.87, 28.46, 7.79, 84.32, 7.51, 1.13, 8.91, 34.83, 1.08, 122.33, 407.56, null),
(null, 'TACO', 402, 'Carnes e derivados', 'Frango, inteiro, com pele, cru', 226.32, 16.44, 17.31, 84.84, 0.0, 0.0, 6.3, 24.3, 0.62, 62.88, 217.24, null),
(null, 'TACO', 403, 'Carnes e derivados', 'Frango, inteiro, sem pele, assado', 187.34, 28.02, 7.5, 110.94, 0.0, 0.0, 9.06, 13.88, 0.55, 70.27, 283.27, null),
(null, 'TACO', 404, 'Carnes e derivados', 'Frango, inteiro, sem pele, cozido', 170.39, 24.99, 7.06, 98.93, 0.0, 0.0, 8.18, 12.35, 0.46, 50.89, 216.53, null),
(null, 'TACO', 405, 'Carnes e derivados', 'Frango, inteiro, sem pele, cru', 129.1, 20.59, 4.57, 78.24, 0.0, 0.0, 6.52, 27.04, 0.54, 72.96, 237.68, null),
(null, 'TACO', 406, 'Carnes e derivados', 'Frango, peito, com pele, assado', 211.68, 33.42, 7.65, 109.03, 0.0, 0.0, 8.26, 18.14, 0.48, 55.7, 380.31, null),
(null, 'TACO', 407, 'Carnes e derivados', 'Frango, peito, com pele, cru', 149.47, 20.78, 6.73, 79.93, 0.0, 0.0, 8.42, 28.29, 0.44, 62.31, 251.82, null),
(null, 'TACO', 408, 'Carnes e derivados', 'Frango, peito, sem pele, cozido', 162.87, 31.47, 3.16, 88.51, 0.0, 0.0, 6.44, 13.76, 0.34, 36.17, 231.05, null),
(null, 'TACO', 409, 'Carnes e derivados', 'Frango, peito, sem pele, cru', 119.16, 21.53, 3.02, 58.68, 0.0, 0.0, 7.36, 31.26, 0.43, 56.14, 267.09, null),
(null, 'TACO', 410, 'Carnes e derivados', 'Frango, peito, sem pele, grelhado', 159.19, 32.03, 2.48, 89.12, 0.0, 0.0, 5.34, 18.27, 0.33, 50.25, 387.37, null),
(null, 'TACO', 411, 'Carnes e derivados', 'Frango, sobrecoxa, com pele, assada', 259.6, 28.7, 15.19, 158.26, 0.0, 0.0, 10.68, 14.6, 1.21, 95.94, 323.07, null),
(null, 'TACO', 412, 'Carnes e derivados', 'Frango, sobrecoxa, com pele, crua', 254.53, 15.46, 20.9, 87.63, 0.0, 0.0, 7.09, 21.5, 0.71, 68.27, 190.19, null),
(null, 'TACO', 413, 'Carnes e derivados', 'Frango, sobrecoxa, sem pele, assada', 232.88, 29.18, 12.01, 145.11, 0.0, 0.0, 12.25, 17.23, 1.17, 106.08, 382.21, null),
(null, 'TACO', 414, 'Carnes e derivados', 'Frango, sobrecoxa, sem pele, crua', 161.8, 17.57, 9.62, 84.09, 0.0, 0.0, 6.29, 26.33, 0.9, 79.75, 241.09, null),
(null, 'TACO', 415, 'Carnes e derivados', 'Hambúrguer, bovino, cru', 214.84, 13.16, 16.18, 70.01, 4.15, null, 34.06, 24.52, 1.89, 869.46, 382.59, null),
(null, 'TACO', 416, 'Carnes e derivados', 'Hambúrguer, bovino, frito', 258.28, 19.97, 17.01, 48.9, 6.32, null, 62.39, 59.7, 3.02, 1251.8, 660.09, null),
(null, 'TACO', 417, 'Carnes e derivados', 'Hambúrguer, bovino, grelhado', 209.83, 13.16, 12.43, 58.53, 11.33, null, 56.21, 47.57, 2.64, 1090.33, 537.56, null),
(null, 'TACO', 418, 'Carnes e derivados', 'Lingüiça, frango, crua', 218.11, 14.24, 17.44, 64.13, 0.0, 0.0, 10.84, 18.97, 0.47, 1125.81, 279.73, null),
(null, 'TACO', 419, 'Carnes e derivados', 'Lingüiça, frango, frita', 245.46, 18.32, 18.54, 75.79, 0.0, 0.0, 15.48, 29.19, 0.79, 1373.89, 363.79, null),
(null, 'TACO', 420, 'Carnes e derivados', 'Lingüiça, frango, grelhada', 243.66, 18.19, 18.4, 80.48, 0.0, 0.0, 13.93, 21.1, 0.72, 1351.49, 356.0, null),
(null, 'TACO', 421, 'Carnes e derivados', 'Lingüiça, porco, crua', 227.2, 16.06, 17.58, 52.93, 0.0, 0.0, 6.13, 14.05, 0.44, 1175.72, 316.33, null),
(null, 'TACO', 422, 'Carnes e derivados', 'Lingüiça, porco, frita', 279.54, 20.45, 21.31, 74.71, 0.0, 0.0, 8.48, 18.22, 0.87, 1431.59, 408.94, null),
(null, 'TACO', 423, 'Carnes e derivados', 'Lingüiça, porco, grelhada', 296.49, 23.17, 21.9, 81.7, 0.0, 0.0, 8.14, 18.79, 1.01, 1455.86, 426.6, null),
(null, 'TACO', 424, 'Carnes e derivados', 'Mortadela', 268.82, 11.95, 21.65, 82.76, 5.82, 0.0, 66.55, 19.14, 1.47, 1212.17, 247.28, null),
(null, 'TACO', 425, 'Carnes e derivados', 'Peru, congelado, assado', 163.07, 26.2, 5.67, 91.24, 0.0, 0.0, 13.84, 11.54, 0.59, 627.88, 175.12, null),
(null, 'TACO', 426, 'Carnes e derivados', 'Peru, congelado, cru', 93.72, 18.08, 1.83, 68.16, 0.0, 0.0, 9.88, 18.84, 0.87, 710.68, 281.35, null),
(null, 'TACO', 427, 'Carnes e derivados', 'Porco, bisteca, crua', 164.12, 21.5, 8.02, 56.38, 0.0, 0.0, 6.11, 24.07, 0.53, 54.29, 334.99, null),
(null, 'TACO', 428, 'Carnes e derivados', 'Porco, bisteca, frita', 311.17, 33.75, 18.52, 126.3, 0.0, 0.0, 69.15, 29.12, 0.82, 63.03, 403.51, null),
(null, 'TACO', 429, 'Carnes e derivados', 'Porco, bisteca, grelhada', 280.08, 28.89, 17.38, 81.68, 0.0, 0.0, 34.31, 24.74, 0.86, 51.45, 366.42, null),
(null, 'TACO', 430, 'Carnes e derivados', 'Porco, costela, assada', 402.17, 30.22, 30.28, 112.86, 0.0, 0.0, 16.77, 14.04, 1.04, 62.68, 245.97, null),
(null, 'TACO', 431, 'Carnes e derivados', 'Porco, costela, crua', 255.61, 18.0, 19.82, 68.83, 0.0, 0.0, 14.53, 17.97, 0.9, 87.98, 248.23, null),
(null, 'TACO', 432, 'Carnes e derivados', 'Porco, lombo, assado', 210.23, 35.73, 6.4, 103.08, 0.0, 0.0, 19.51, 18.14, 0.46, 38.92, 311.14, null),
(null, 'TACO', 433, 'Carnes e derivados', 'Porco, lombo, cru', 175.63, 22.6, 8.77, 55.39, 0.0, 0.0, 4.16, 23.91, 0.47, 53.07, 334.38, null),
(null, 'TACO', 434, 'Carnes e derivados', 'Porco, orelha, salgada, crua', 258.49, 18.52, 19.89, 83.01, 0.0, 0.0, 5.44, 2.07, 1.41, 615.6, 228.46, null),
(null, 'TACO', 435, 'Carnes e derivados', 'Porco, pernil, assado', 262.26, 32.13, 13.86, 109.8, 0.0, 0.0, 17.59, 27.35, 1.25, 62.41, 395.19, null),
(null, 'TACO', 436, 'Carnes e derivados', 'Porco, pernil, cru', 186.06, 20.12, 11.1, 58.69, 0.0, 0.0, 12.94, 22.88, 0.89, 101.89, 255.58, null),
(null, 'TACO', 437, 'Carnes e derivados', 'Porco, rabo, salgado, cru', 377.42, 15.58, 34.47, 89.09, 0.0, 0.0, 21.63, 3.6, 0.62, 1157.67, 23.76, null),
(null, 'TACO', 438, 'Carnes e derivados', 'Presunto, com capa de gordura', 127.85, 14.37, 6.77, 39.51, 1.4, 0.0, 12.48, 17.04, 0.68, 1020.77, 294.58, null),
(null, 'TACO', 439, 'Carnes e derivados', 'Presunto, sem capa de gordura', 93.74, 14.29, 2.71, 35.77, 2.15, 0.0, 23.27, 17.51, 0.83, 1039.18, 307.3, null),
(null, 'TACO', 440, 'Carnes e derivados', 'Quibe, assado', 136.23, 14.59, 2.68, 33.73, 12.86, 1.9, 15.62, 36.08, 2.15, 39.89, 287.78, 0.0),
(null, 'TACO', 441, 'Carnes e derivados', 'Quibe, cru', 109.49, 12.35, 1.67, 26.93, 10.77, 1.65, 12.09, 25.69, 1.65, 38.77, 241.74, 0.0),
(null, 'TACO', 442, 'Carnes e derivados', 'Quibe, frito', 253.83, 14.89, 15.8, 37.77, 12.34, null, 21.73, 38.77, 1.95, 835.83, 322.47, 0.0),
(null, 'TACO', 443, 'Carnes e derivados', 'Salame', 397.84, 25.81, 30.64, 85.09, 2.91, 0.0, 87.02, 29.91, 1.25, 1574.17, 548.0, null),
(null, 'TACO', 444, 'Carnes e derivados', 'Toucinho, cru', 592.53, 11.48, 60.26, 73.08, 0.0, 0.0, 2.39, 3.57, 0.44, 49.59, 57.57, null),
(null, 'TACO', 445, 'Carnes e derivados', 'Toucinho, frito', 696.56, 27.28, 64.31, 89.46, 0.0, 0.0, 9.44, 9.46, 0.86, 124.85, 170.86, null),
(null, 'TACO', 446, 'Leite e derivados', 'Bebida láctea, pêssego', 55.16, 2.13, 1.91, 5.37, 7.57, 0.29, 88.63, 8.59, 0.0, 46.26, 62.26, 2.05),
(null, 'TACO', 447, 'Leite e derivados', 'Creme de Leite', 221.48, 1.51, 22.48, 66.48, 4.51, 0.0, 82.73, 7.54, 0.3, 51.72, 118.65, 0.0),
(null, 'TACO', 448, 'Leite e derivados', 'Iogurte, natural', 51.49, 4.06, 3.04, 13.78, 1.92, 0.0, 143.1, 11.25, 0.0, 51.62, 71.28, 0.93),
(null, 'TACO', 449, 'Leite e derivados', 'Iogurte, natural, desnatado', 41.49, 3.83, 0.32, 3.33, 5.77, 0.0, 156.96, 11.98, 0.0, 59.64, 182.13, 0.35),
(null, 'TACO', 450, 'Leite e derivados', 'Iogurte, sabor abacaxi', null, null, null, 5.63, null, null, null, null, null, null, null, null),
(null, 'TACO', 451, 'Leite e derivados', 'Iogurte, sabor morango', 69.57, 2.71, 2.33, 7.49, 9.69, 0.22, 101.03, 8.04, 0.0, 37.66, 52.35, 0.0),
(null, 'TACO', 452, 'Leite e derivados', 'Iogurte, sabor pêssego', 67.85, 2.53, 2.34, 8.4, 9.43, 0.72, 95.05, 7.96, 0.05, 36.96, 52.09, 0.0),
(null, 'TACO', 453, 'Leite e derivados', 'Leite, condensado', 312.57, 7.67, 6.74, 27.64, 57.0, 0.0, 246.27, 21.98, 0.13, 93.8, 328.93, 2.14),
(null, 'TACO', 454, 'Leite e derivados', 'Leite, de cabra', 66.42, 3.07, 3.75, 13.99, 5.25, 0.0, 112.25, 9.8, 0.1, 73.95, 139.99, 0.0),
(null, 'TACO', 455, 'Leite e derivados', 'Leite, de vaca, achocolatado', 82.82, 2.1, 2.17, 6.08, 14.16, 0.65, 69.79, 12.88, 0.46, 71.74, 155.24, 3.26),
(null, 'TACO', 456, 'Leite e derivados', 'Leite, de vaca, desnatado, pó', 361.61, 34.69, 0.93, 24.79, 53.04, 0.0, 1363.17, 108.71, 0.93, 431.67, 1555.66, null),
(null, 'TACO', 457, 'Leite e derivados', 'Leite, de vaca, desnatado, UHT', null, null, null, 3.75, null, 0.0, 133.81, 10.23, 0.0, 51.14, 140.03, 0.0),
(null, 'TACO', 458, 'Leite e derivados', 'Leite, de vaca, integral', null, null, null, 10.49, null, 0.0, 122.58, 9.64, 0.0, 63.76, 133.19, 0.0),
(null, 'TACO', 459, 'Leite e derivados', 'Leite, de vaca, integral, pó', 496.65, 25.42, 26.9, 85.26, 39.18, 0.0, 890.27, 77.43, 0.52, 323.2, 1131.66, null),
(null, 'TACO', 460, 'Leite e derivados', 'Leite, fermentado', 69.62, 1.89, 0.1, 1.85, 15.67, 0.0, 71.53, 6.23, 0.0, 33.43, 94.48, 0.49),
(null, 'TACO', 461, 'Leite e derivados', 'Queijo, minas, frescal', 264.27, 17.41, 20.18, 62.0, 3.24, 0.0, 579.25, 6.88, 0.93, 31.23, 104.85, 0.0),
(null, 'TACO', 462, 'Leite e derivados', 'Queijo, minas, meia cura', 320.72, 21.21, 24.61, 76.3, 3.57, 0.0, 695.92, 27.07, 0.22, 501.17, 119.98, null),
(null, 'TACO', 463, 'Leite e derivados', 'Queijo, mozarela', 329.87, 22.65, 25.18, 79.58, 3.05, 0.0, 875.04, 23.57, 0.31, 581.36, 61.89, null),
(null, 'TACO', 464, 'Leite e derivados', 'Queijo, parmesão', 452.96, 35.55, 33.53, 105.84, 1.66, 0.0, 991.97, 33.37, 0.53, 1844.08, 96.24, 0.0),
(null, 'TACO', 465, 'Leite e derivados', 'Queijo, pasteurizado', 303.08, 9.36, 27.44, 82.16, 5.68, 0.0, 323.3, 16.0, 0.27, 780.43, 193.72, 0.0),
(null, 'TACO', 466, 'Leite e derivados', 'Queijo, petit suisse, morango', 121.11, 5.79, 2.84, 12.07, 18.46, 0.0, 730.93, 26.51, 0.14, 412.47, 121.46, 0.0),
(null, 'TACO', 467, 'Leite e derivados', 'Queijo, prato', 359.88, 22.66, 29.11, 90.9, 1.88, 0.0, 939.99, 28.27, 0.28, 579.77, 73.47, null),
(null, 'TACO', 468, 'Leite e derivados', 'Queijo, requeijão, cremoso', 256.58, 9.63, 23.44, 73.67, 2.43, 0.0, 259.47, 11.63, 0.12, 557.92, 93.06, 0.0),
(null, 'TACO', 469, 'Leite e derivados', 'Queijo, ricota', 139.73, 12.6, 8.11, 48.7, 3.79, 0.0, 253.24, 11.81, 0.14, 282.58, 112.38, 0.0),
(null, 'TACO', 470, 'Bebidas (alcoólicas e não alcoólicas)', 'Bebida isotônica, sabores variados', 25.61, 0.0, 0.0, 0.0, 6.4, 0.0, 1.23, 0.0, 0.67, 44.08, 13.03, null),
(null, 'TACO', 471, 'Bebidas (alcoólicas e não alcoólicas)', 'Café, infusão 10%', 9.07, 0.71, 0.07, 0.0, 1.48, 0.0, 3.16, 9.66, 0.0, 1.03, 155.7, null),
(null, 'TACO', 472, 'Bebidas (alcoólicas e não alcoólicas)', 'Cana, aguardente', 215.66, null, null, 0.0, null, 0.0, 0.0, 0.0, 0.0, 3.15, 0.0, null),
(null, 'TACO', 473, 'Bebidas (alcoólicas e não alcoólicas)', 'Cana, caldo de', 65.34, 0.0, 0.0, 0.0, 18.15, 0.14, 9.08, 11.97, 0.75, 0.0, 17.97, 2.78),
(null, 'TACO', 474, 'Bebidas (alcoólicas e não alcoólicas)', 'Cerveja, pilsen', 40.72, 0.56, 0.0, 0.0, 3.32, 0.0, 4.99, 6.74, 0.0, 4.23, 29.47, 0.0),
(null, 'TACO', 475, 'Bebidas (alcoólicas e não alcoólicas)', 'Chá, erva-doce, infusão 5%', 1.4, 0.0, 0.0, 0.0, 0.39, 0.0, 1.93, 0.88, 0.0, 0.63, 9.93, null),
(null, 'TACO', 476, 'Bebidas (alcoólicas e não alcoólicas)', 'Chá, mate, infusão 5%', 2.73, 0.0, 0.05, 0.0, 0.64, 0.0, 0.64, 2.04, 0.0, 0.0, 5.34, null),
(null, 'TACO', 477, 'Bebidas (alcoólicas e não alcoólicas)', 'Chá, preto, infusão 5%', 2.25, 0.0, 0.0, 0.0, 0.63, 0.0, 0.25, 0.96, 0.0, 0.0, 13.44, null),
(null, 'TACO', 478, 'Bebidas (alcoólicas e não alcoólicas)', 'Coco, água de', 21.51, 0.0, 0.0, 0.0, 5.28, 0.13, 18.84, 5.16, 0.0, 1.78, 161.65, 2.41),
(null, 'TACO', 479, 'Bebidas (alcoólicas e não alcoólicas)', 'Refrigerante, tipo água tônica', 30.78, 0.0, 0.0, 0.0, 7.95, 0.0, 1.08, 0.0, 0.0, 8.29, 1.51, null),
(null, 'TACO', 480, 'Bebidas (alcoólicas e não alcoólicas)', 'Refrigerante, tipo cola', 33.51, 0.0, 0.0, 0.0, 8.66, 0.0, 1.37, 0.0, 0.0, 7.12, 0.91, null),
(null, 'TACO', 481, 'Bebidas (alcoólicas e não alcoólicas)', 'Refrigerante, tipo guaraná', 38.7, 0.0, 0.0, 0.0, 10.0, 0.0, 1.41, 0.0, 0.0, 9.01, 1.38, null),
(null, 'TACO', 482, 'Bebidas (alcoólicas e não alcoólicas)', 'Refrigerante, tipo laranja', 45.63, 0.0, 0.0, 0.0, 11.79, 0.0, 2.34, 1.21, 0.0, 9.27, 15.5, null),
(null, 'TACO', 483, 'Bebidas (alcoólicas e não alcoólicas)', 'Refrigerante, tipo limão', 39.72, 0.0, 0.0, 0.0, 10.26, 0.0, 1.75, 0.53, 0.0, 8.8, 4.27, null),
(null, 'TACO', 484, 'Ovos e derivados', 'Omelete, de queijo', 268.01, 15.57, 22.01, 383.83, 0.44, 0.0, 165.73, 14.27, 1.37, 216.05, 126.93, 0.0),
(null, 'TACO', 485, 'Ovos e derivados', 'Ovo, de codorna, inteiro, cru', 176.89, 13.69, 12.68, 568.0, 0.77, 0.0, 78.73, 11.06, 3.35, 128.99, 78.73, null),
(null, 'TACO', 486, 'Ovos e derivados', 'Ovo, de galinha, clara, cozida/10minutos', 59.44, 13.45, 0.09, 0.0, 0.0, 0.0, 6.23, 11.01, 0.08, 180.54, 145.87, null),
(null, 'TACO', 487, 'Ovos e derivados', 'Ovo, de galinha, gema, cozida/10minutos', 352.67, 15.9, 30.78, 1272.37, 1.56, 0.0, 114.43, 9.37, 2.92, 44.91, 87.38, null),
(null, 'TACO', 488, 'Ovos e derivados', 'Ovo, de galinha, inteiro, cozido/10minutos', 145.7, 13.29, 9.48, 396.57, 0.61, 0.0, 49.22, 11.24, 1.52, 145.9, 138.9, null),
(null, 'TACO', 489, 'Ovos e derivados', 'Ovo, de galinha, inteiro, cru', 143.11, 13.03, 8.9, 355.94, 1.64, 0.0, 42.02, 12.66, 1.56, 167.91, 150.0, null),
(null, 'TACO', 490, 'Ovos e derivados', 'Ovo, de galinha, inteiro, frito', 240.19, 15.62, 18.59, 516.26, 1.19, 0.0, 72.89, 16.25, 2.1, 166.11, 184.01, 0.0),
(null, 'TACO', 491, 'Produtos açucarados', 'Achocolatado, pó', 401.02, 4.2, 2.17, 0.0, 91.18, 3.89, 44.4, 76.74, 5.36, 64.79, 496.45, 0.0),
(null, 'TACO', 492, 'Produtos açucarados', 'Açúcar, cristal', 386.85, 0.32, 0.0, 0.0, 99.61, 0.0, 7.59, 1.01, 0.16, 0.0, 2.56, null),
(null, 'TACO', 493, 'Produtos açucarados', 'Açúcar, mascavo', 368.55, 0.76, 0.09, 0.0, 94.45, 0.0, 126.53, 79.95, 8.3, 25.2, 521.63, 0.0),
(null, 'TACO', 494, 'Produtos açucarados', 'Açúcar, refinado', 386.57, 0.32, 0.0, 0.0, 99.54, 0.0, 3.5, 0.55, 0.11, 12.16, 6.35, null),
(null, 'TACO', 495, 'Produtos açucarados', 'Chocolate, ao leite', 539.59, 7.22, 30.27, 16.52, 59.58, 2.17, 191.19, 57.1, 1.58, 77.1, 354.51, 0.0),
(null, 'TACO', 496, 'Produtos açucarados', 'Chocolate, ao leite, com castanha do Pará', 558.88, 7.41, 34.19, 15.5, 55.38, 2.46, 171.23, 79.57, 1.47, 64.05, 430.92, 1.42),
(null, 'TACO', 497, 'Produtos açucarados', 'Chocolate, ao leite, dietético', 556.82, 6.9, 33.77, 12.96, 56.32, 2.85, 187.89, 67.21, 3.31, 84.71, 458.4, 2.05),
(null, 'TACO', 498, 'Produtos açucarados', 'Chocolate, meio amargo', 474.92, 4.86, 29.86, 2.22, 62.42, 4.94, 44.67, 107.36, 3.61, 8.87, 431.7, 2.1),
(null, 'TACO', 499, 'Produtos açucarados', 'Cocada branca', 448.85, 1.12, 13.59, 0.0, 81.38, 3.57, 7.06, 17.41, 1.24, 28.99, 183.07, 0.0),
(null, 'TACO', 500, 'Produtos açucarados', 'Doce, de abóbora, cremoso', 198.94, 0.92, 0.21, 0.0, 54.61, 2.28, 12.99, 5.52, 0.85, 0.0, 136.75, 0.11),
(null, 'TACO', 501, 'Produtos açucarados', 'Doce, de leite, cremoso', 306.31, 5.48, 5.99, 20.06, 59.49, 0.0, 195.1, 16.26, 0.07, 120.09, 259.46, 0.0),
(null, 'TACO', 502, 'Produtos açucarados', 'Geléia, mocotó, natural', 106.09, 2.12, 0.07, 0.0, 24.23, 0.0, 3.52, 0.75, 0.12, 42.68, 2.0, 0.0),
(null, 'TACO', 503, 'Produtos açucarados', 'Glicose de milho', 292.12, 0.0, 0.0, 0.0, 79.38, 0.0, 5.67, 1.9, 0.05, 58.93, 5.06, null),
(null, 'TACO', 504, 'Produtos açucarados', 'Maria mole', 301.24, 3.81, 0.19, 0.0, 73.55, 0.67, 13.36, 6.89, 0.39, 15.31, 23.56, 0.0),
(null, 'TACO', 505, 'Produtos açucarados', 'Maria mole, coco queimado', 306.63, 3.93, 0.09, 0.0, 75.06, 0.64, 19.46, 5.99, 0.47, 14.29, 35.96, 0.0),
(null, 'TACO', 506, 'Produtos açucarados', 'Marmelada', 257.24, 0.4, 0.14, 0.0, 70.76, 4.07, 11.32, 5.8, 0.73, 10.88, 83.15, 0.0),
(null, 'TACO', 507, 'Produtos açucarados', 'Mel, de abelha', 309.24, 0.0, 0.0, 0.0, 84.03, 0.0, 10.2, 5.51, 0.25, 6.04, 99.32, 0.74),
(null, 'TACO', 508, 'Produtos açucarados', 'Melado', 296.51, 0.0, 0.0, 0.0, 76.62, 0.0, 102.06, 115.14, 5.39, 4.01, 395.06, 0.0),
(null, 'TACO', 509, 'Produtos açucarados', 'Quindim', 411.35, 4.74, 24.43, 271.02, 46.3, 3.22, 37.18, 14.9, 1.38, 27.37, 111.0, 0.0),
(null, 'TACO', 510, 'Produtos açucarados', 'Rapadura', 351.96, 0.99, 0.07, 0.0, 90.79, 0.0, 30.49, 47.18, 4.44, 21.71, 458.87, 0.0),
(null, 'TACO', 511, 'Miscelâneas', 'Café, pó, torrado', 418.62, 14.7, 11.95, 0.0, 65.75, 51.23, 106.89, 165.12, 8.13, 1.13, 1608.58, 0.0),
(null, 'TACO', 512, 'Miscelâneas', 'Capuccino, pó', 417.41, 11.31, 8.63, 28.9, 73.61, 2.44, 466.59, 70.85, 2.28, 382.29, 885.8, 0.0),
(null, 'TACO', 513, 'Miscelâneas', 'Fermento em pó, químico', 89.72, 0.48, 0.07, 0.0, 43.91, 0.0, null, null, null, 10052.41, null, null),
(null, 'TACO', 514, 'Miscelâneas', 'Fermento, biológico, levedura, tablete', 89.79, 16.96, 1.52, 0.0, 7.7, 4.17, 18.01, 38.45, 2.62, 39.61, 576.24, 0.0),
(null, 'TACO', 515, 'Miscelâneas', 'Gelatina, sabores variados, pó', 380.22, 8.89, 0.0, 0.0, 89.22, 0.0, 26.84, 2.31, 0.33, 234.92, 7.25, 40.0),
(null, 'TACO', 516, 'Miscelâneas', 'Sal, dietético', 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, null, null, null, 23431.52, 20467.64, null),
(null, 'TACO', 517, 'Miscelâneas', 'Sal, grosso', 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, null, null, null, 39943.2, null, null),
(null, 'TACO', 518, 'Miscelâneas', 'Shoyu', 60.93, 3.31, 0.33, 0.0, 11.65, 0.0, 14.53, 23.63, 0.5, 5024.21, 165.18, 0.0),
(null, 'TACO', 519, 'Miscelâneas', 'Tempero a base de sal', 21.33, 2.67, 0.26, 0.0, 2.07, 0.56, null, null, null, 32560.0, null, null),
(null, 'TACO', 520, 'Outros alimentos industrializados', 'Azeitona, preta, conserva', 194.15, 1.16, 20.34, 0.0, 5.54, 4.55, 58.75, 4.76, 5.45, 1566.66, 78.57, 0.0),
(null, 'TACO', 521, 'Outros alimentos industrializados', 'Azeitona, verde, conserva', 136.94, 0.95, 14.22, 0.0, 4.1, 3.85, 45.64, 3.94, 0.18, 1347.18, 19.81, 0.0),
(null, 'TACO', 522, 'Outros alimentos industrializados', 'Chantilly, spray, com gordura vegetal', 314.96, 0.53, 27.27, 0.0, 16.86, 0.0, 2.27, 0.85, 0.0, 109.7, 5.11, null),
(null, 'TACO', 523, 'Outros alimentos industrializados', 'Leite, de coco', 166.16, 1.01, 18.36, 0.0, 2.19, 0.68, 5.85, 16.83, 0.46, 44.29, 143.67, 0.0),
(null, 'TACO', 524, 'Outros alimentos industrializados', 'Maionese, tradicional com ovos', 302.15, 0.58, 30.5, 42.47, 7.9, 0.0, 3.48, 0.86, 0.1, 786.83, 16.09, 0.0),
(null, 'TACO', 525, 'Alimentos preparados', 'Acarajé', 289.21, 8.35, 19.93, 25.46, 19.11, 9.36, 124.42, 51.12, 1.93, 304.89, 353.66, null),
(null, 'TACO', 526, 'Alimentos preparados', 'Arroz carreteiro', 153.77, 10.83, 7.12, 36.09, 11.58, 1.5, 13.26, 9.29, 0.95, 1621.73, 87.15, null),
(null, 'TACO', 527, 'Alimentos preparados', 'Baião de dois, arroz e feijão-de-corda', 135.68, 6.24, 3.23, 4.1, 20.42, 5.07, 33.3, 18.68, 0.56, 93.3, 157.31, 0.0),
(null, 'TACO', 528, 'Alimentos preparados', 'Barreado', 164.98, 18.27, 9.53, 60.11, 0.24, 0.15, 14.51, 21.37, 2.44, 47.63, 294.56, 0.0),
(null, 'TACO', 529, 'Alimentos preparados', 'Bife à cavalo, com contra filé', 291.23, 23.66, 21.15, 256.63, 0.0, 0.0, 25.98, 19.49, 2.1, 82.87, 272.23, null),
(null, 'TACO', 530, 'Alimentos preparados', 'Bolinho de arroz', 273.51, 8.04, 8.29, 70.3, 41.68, 2.74, 23.57, 13.45, 2.12, 58.86, 96.45, 0.0),
(null, 'TACO', 531, 'Alimentos preparados', 'Camarão à baiana', 100.78, 7.94, 5.97, 116.78, 3.17, 0.39, 42.68, 14.86, 1.42, 84.79, 139.14, 4.07),
(null, 'TACO', 532, 'Alimentos preparados', 'Charuto, de repolho', 78.23, 6.78, 1.12, 21.34, 10.13, 1.46, 22.89, 13.46, 0.86, 12.1, 184.03, 4.77),
(null, 'TACO', 533, 'Alimentos preparados', 'Cuscuz, de milho, cozido com sal', 113.46, 2.16, 0.68, 0.0, 25.28, 2.05, 1.54, 2.72, 0.17, 247.67, 10.85, 0.0),
(null, 'TACO', 534, 'Alimentos preparados', 'Cuscuz, paulista', 142.12, 2.56, 4.65, 15.05, 22.51, 2.43, 14.16, 5.1, 0.33, 235.71, 52.93, 0.0),
(null, 'TACO', 535, 'Alimentos preparados', 'Cuxá, molho', 80.09, 5.64, 3.59, 58.39, 5.74, 3.02, 105.48, 33.58, 0.94, 1344.29, 124.06, 10.28),
(null, 'TACO', 536, 'Alimentos preparados', 'Dobradinha', 124.5, 19.77, 4.44, 144.02, 0.0, 0.0, 11.34, 8.25, 1.01, 28.77, 57.58, null),
(null, 'TACO', 537, 'Alimentos preparados', 'Estrogonofe de carne', 173.14, 15.03, 10.8, 66.22, 2.98, null, 28.32, 21.51, 2.7, 122.85, 322.31, 0.0),
(null, 'TACO', 538, 'Alimentos preparados', 'Estrogonofe de frango', 156.81, 17.55, 7.96, 79.96, 2.59, null, 26.05, 24.76, 1.52, 99.45, 307.09, 0.0),
(null, 'TACO', 539, 'Alimentos preparados', 'Feijão tropeiro mineiro', 151.56, 10.17, 6.79, 67.88, 19.58, 3.57, 41.2, 36.11, 2.16, 365.07, 348.93, 0.0),
(null, 'TACO', 540, 'Alimentos preparados', 'L', 116.93, 8.67, 6.48, 21.96, 11.64, 5.09, 32.38, 31.85, 1.35, 278.22, 303.49, 0.0),
(null, 'TACO', 541, 'Alimentos preparados', 'Frango, com açafrão', 112.78, 9.7, 6.17, 50.42, 4.06, 0.22, 12.99, 16.09, 0.84, 28.81, 256.37, 5.28),
(null, 'TACO', 542, 'Alimentos preparados', 'Macarrão, molho bolognesa', 119.53, 4.93, 0.89, 6.93, 22.52, 0.78, 10.55, 9.98, 1.39, 8.94, 83.57, 0.0),
(null, 'TACO', 543, 'Alimentos preparados', 'Maniçoba', 134.22, 9.96, 8.7, 42.77, 3.42, 2.16, 65.98, 23.65, 3.22, 406.7, 147.71, 0.0),
(null, 'TACO', 544, 'Alimentos preparados', 'Quibebe', 86.35, 8.56, 2.67, 0.0, 6.64, 1.67, 7.68, 10.39, 0.78, 246.61, 152.81, 0.0),
(null, 'TACO', 545, 'Alimentos preparados', 'Salada, de legumes, com maionese', 96.1, 1.05, 7.04, 7.2, 8.92, 2.22, 12.13, 8.71, 0.23, 228.43, 141.29, 0.0),
(null, 'TACO', 546, 'Alimentos preparados', 'Salada, de legumes, cozida no vapor', 35.41, 2.01, 0.31, 0.0, 7.09, 2.51, 32.9, 18.58, 0.44, 2.51, 244.3, 29.35),
(null, 'TACO', 547, 'Alimentos preparados', 'Salpicão, de frango', 147.86, 13.93, 7.84, 52.52, 4.57, 0.41, 9.41, 13.25, 0.32, 248.35, 148.97, 9.26),
(null, 'TACO', 548, 'Alimentos preparados', 'Sarapatel', 122.98, 18.47, 4.42, 315.36, 1.09, null, 12.23, 12.8, 7.18, 215.62, 198.76, 0.0),
(null, 'TACO', 549, 'Alimentos preparados', 'Tabule', 57.45, 2.05, 1.21, 0.0, 10.58, 2.08, 18.85, 17.98, 0.55, 1.19, 187.63, 16.22),
(null, 'TACO', 550, 'Alimentos preparados', 'Tacacá', 46.89, 6.96, 0.36, 70.56, 3.39, 0.21, 44.82, 29.9, 0.95, 1349.06, 240.18, 0.0),
(null, 'TACO', 551, 'Alimentos preparados', 'Tapioca, com manteiga', 347.83, 0.09, 10.91, 31.19, 63.59, 0.0, 30.03, 3.22, 0.24, 157.52, 19.3, 0.0),
(null, 'TACO', 552, 'Alimentos preparados', 'Tucupi, com pimenta-de-cheiro', 27.18, 2.06, 0.28, 0.0, 4.74, 0.23, 28.26, 42.49, 1.15, 5.13, 390.84, 46.4),
(null, 'TACO', 553, 'Alimentos preparados', 'Vaca atolada', 144.9, 5.12, 9.32, 18.59, 10.06, 2.34, 62.66, 15.75, 0.73, 25.63, 219.81, 0.0),
(null, 'TACO', 554, 'Alimentos preparados', 'Vatapá', 254.89, 6.0, 23.23, 44.45, 9.75, 1.7, 46.82, 39.32, 1.44, 879.85, 209.41, 0.0),
(null, 'TACO', 555, 'Alimentos preparados', 'Virado à paulista', 306.95, 10.18, 25.59, 65.84, 14.11, 2.16, 40.71, 21.81, 1.05, 345.53, 237.26, 0.0),
(null, 'TACO', 556, 'Alimentos preparados', 'Yakisoba', 112.8, 7.52, 2.61, 0.0, 18.25, 1.06, 13.95, 13.34, 0.62, 793.76, 158.57, 0.0),
(null, 'TACO', 557, 'Leguminosas e derivados', 'Amendoim, grão, cru', 544.05, 27.19, 43.85, 0.0, 20.31, 8.04, 0.0, 170.51, 2.53, 0.0, 580.44, 0.0),
(null, 'TACO', 558, 'Leguminosas e derivados', 'Amendoim, torrado, salgado', 605.78, 22.48, 53.96, 0.0, 18.7, 7.76, 39.43, 159.34, 1.33, 375.73, 495.67, 0.0),
(null, 'TACO', 559, 'Leguminosas e derivados', 'Ervilha, em vagem', 88.09, 7.45, 0.47, 0.0, 14.23, 9.72, 24.44, 41.76, 1.44, 0.0, 310.98, 12.44),
(null, 'TACO', 560, 'Leguminosas e derivados', 'Ervilha, enlatada, drenada', 73.84, 4.6, 0.38, 0.0, 13.44, 5.08, 22.21, 23.19, 1.39, 372.11, 147.12, null),
(null, 'TACO', 561, 'Leguminosas e derivados', 'Feijão, carioca, cozido', 76.42, 4.78, 0.54, 0.0, 13.59, 8.51, 26.59, 42.34, 1.29, 1.76, 254.62, 0.0),
(null, 'TACO', 562, 'Leguminosas e derivados', 'Feijão, carioca, cru', 329.03, 19.98, 1.26, 0.0, 61.22, 18.42, 122.57, 209.95, 7.99, 0.0, 1352.46, null),
(null, 'TACO', 563, 'Leguminosas e derivados', 'Feijão, fradinho, cozido', 78.01, 5.09, 0.64, 0.0, 13.5, 7.47, 17.45, 38.12, 1.06, 0.98, 252.98, 0.0),
(null, 'TACO', 564, 'Leguminosas e derivados', 'Feijão, fradinho, cru', 339.16, 20.21, 2.37, 0.0, 61.24, 23.59, 77.52, 178.39, 5.13, 10.31, 1082.74, 0.0),
(null, 'TACO', 565, 'Leguminosas e derivados', 'Feijão, jalo, cozido', 92.74, 6.14, 0.51, 0.0, 16.5, 13.87, 29.4, 44.1, 1.92, 0.52, 347.72, 0.0),
(null, 'TACO', 566, 'Leguminosas e derivados', 'Feijão, jalo, cru', 327.91, 20.1, 0.95, 0.0, 61.48, 30.32, 97.97, 169.9, 7.03, 24.58, 1275.95, 0.0),
(null, 'TACO', 567, 'Leguminosas e derivados', 'Feijão, preto, cozido', 77.03, 4.48, 0.54, 0.0, 14.01, 8.4, 29.0, 40.37, 1.47, 1.85, 256.37, 0.0),
(null, 'TACO', 568, 'Leguminosas e derivados', 'Feijão, preto, cru', 323.57, 21.34, 1.24, 0.0, 58.75, 21.83, 110.9, 188.11, 6.46, 0.0, 1415.68, null),
(null, 'TACO', 569, 'Leguminosas e derivados', 'Feijão, rajado, cozido', 84.7, 5.54, 0.4, 0.0, 15.27, 9.32, 29.19, 41.71, 1.36, 0.69, 314.58, 0.0),
(null, 'TACO', 570, 'Leguminosas e derivados', 'Feijão, rajado, cru', 325.84, 17.27, 1.17, 0.0, 62.93, 24.01, 111.43, 169.9, 18.58, 13.65, 1134.54, 0.0),
(null, 'TACO', 571, 'Leguminosas e derivados', 'Feijão, rosinha, cozido', 67.87, 4.54, 0.48, 0.0, 11.82, 4.76, 19.24, 42.96, 1.18, 2.08, 240.57, 0.0),
(null, 'TACO', 572, 'Leguminosas e derivados', 'Feijão, rosinha, cru', 336.96, 20.92, 1.33, 0.0, 62.22, 20.63, 67.66, 184.5, 5.32, 24.11, 1108.66, 0.0),
(null, 'TACO', 573, 'Leguminosas e derivados', 'Feijão, roxo, cozido', 76.89, 5.72, 0.54, 0.0, 12.91, 11.51, 22.53, 34.39, 1.41, 1.46, 268.09, 0.0),
(null, 'TACO', 574, 'Leguminosas e derivados', 'Feijão, roxo, cru', 331.41, 22.17, 1.24, 0.0, 59.99, 33.84, 120.46, 161.94, 6.92, 9.76, 1221.4, 0.0),
(null, 'TACO', 575, 'Leguminosas e derivados', 'Grão-de-bico, cru', 354.7, 21.23, 5.43, 0.0, 57.88, 12.36, 114.36, 146.39, 5.38, 5.19, 1115.7, 0.0),
(null, 'TACO', 576, 'Leguminosas e derivados', 'Guandu, cru', 344.13, 18.96, 2.13, 0.0, 64.0, 21.31, 129.34, 166.0, 1.94, 1.62, 1214.8, 1.47),
(null, 'TACO', 577, 'Leguminosas e derivados', 'Lentilha, cozida', 92.64, 6.31, 0.52, 0.0, 16.3, 7.86, 16.1, 21.65, 1.48, 1.18, 219.9, 0.0),
(null, 'TACO', 578, 'Leguminosas e derivados', 'Lentilha, crua', 339.14, 23.15, 0.77, 0.0, 62.0, 16.94, 53.52, 93.53, 7.05, 0.0, 886.88, null),
(null, 'TACO', 579, 'Leguminosas e derivados', 'Paçoca, amendoim', 486.93, 16.0, 26.08, 0.0, 52.38, 7.32, 22.48, 100.67, 1.13, 166.84, 347.6, 0.0),
(null, 'TACO', 580, 'Leguminosas e derivados', 'Pé-de-moleque, amendoim', 503.19, 13.16, 28.05, 0.0, 54.73, 3.39, 27.11, 107.9, 1.26, 16.35, 355.41, 0.0),
(null, 'TACO', 581, 'Leguminosas e derivados', 'Soja, farinha', 403.96, 36.03, 14.63, 0.0, 38.44, 20.18, 206.02, 241.9, 13.06, 5.75, 1922.39, 0.0),
(null, 'TACO', 582, 'Leguminosas e derivados', 'Soja, extrato solúvel, natural, fluido', 39.1, 2.38, 1.61, 0.0, 4.28, 0.37, 16.52, 15.45, 0.43, 56.53, 121.04, 0.0),
(null, 'TACO', 583, 'Leguminosas e derivados', 'Soja, extrato solúvel, pó', 458.9, 35.69, 26.18, 0.0, 28.48, 7.31, 359.04, 215.62, 7.01, 83.47, 1606.8, 9.21),
(null, 'TACO', 584, 'Leguminosas e derivados', 'Soja, queijo (tofu)', 64.49, 6.55, 3.95, 0.0, 2.13, 0.75, 80.76, 38.2, 1.43, 1.21, 181.69, 0.0),
(null, 'TACO', 585, 'Leguminosas e derivados', 'Tremoço, cru', 381.28, 33.58, 10.34, 0.0, 43.79, 32.31, 176.75, 121.43, 2.79, 3.29, 708.32, 24.97),
(null, 'TACO', 586, 'Leguminosas e derivados', 'Tremoço, em conserva', 120.64, 11.11, 3.78, 0.0, 12.39, 14.44, 15.54, 3.52, 0.34, 1808.76, 5.2, 0.0),
(null, 'TACO', 587, 'Nozes e sementes', 'Amêndoa, torrada, salgada', 580.75, 18.55, 47.32, 0.0, 29.55, 11.64, 236.7, 222.1, 3.06, 278.52, 639.6, 0.0),
(null, 'TACO', 588, 'Nozes e sementes', 'Castanha-de-caju, torrada, salgada', 570.17, 18.51, 46.28, 0.0, 29.13, 3.66, 32.59, 236.61, 5.22, 125.0, 671.46, 0.0),
(null, 'TACO', 589, 'Nozes e sementes', 'Castanha-do-Brasil, crua', 642.96, 14.54, 63.46, 0.0, 15.08, 7.93, 146.34, 365.12, 2.31, 0.65, 650.99, 0.0),
(null, 'TACO', 590, 'Nozes e sementes', 'Coco, cru', 406.49, 3.69, 41.98, 0.0, 10.4, 5.38, 6.48, 51.46, 1.76, 15.32, 354.15, 2.49),
(null, 'TACO', 591, 'Nozes e sementes', 'Coco, verde, cru', null, null, null, null, null, null, null, null, null, null, null, null),
(null, 'TACO', 592, 'Nozes e sementes', 'Farinha, de mesocarpo de babaçu, crua', 328.77, 1.41, 0.2, 0.0, 79.17, 17.86, 60.95, 39.35, 18.33, 12.46, 362.07, 0.0),
(null, 'TACO', 593, 'Nozes e sementes', 'Gergelim, semente', 583.55, 21.16, 50.43, 0.0, 21.62, 11.87, 825.45, 360.69, 5.45, 2.57, 546.29, 0.0),
(null, 'TACO', 594, 'Nozes e sementes', 'Linhaça, semente', 495.1, 14.08, 32.25, 0.0, 43.31, 33.5, 211.5, 346.92, 4.7, 8.67, 869.29, 0.0),
(null, 'TACO', 595, 'Nozes e sementes', 'Pinhão, cozido', 174.37, 2.98, 0.75, 0.0, 43.92, 15.6, 15.77, 52.97, 0.76, 0.86, 727.01, 27.69),
(null, 'TACO', 596, 'Nozes e sementes', 'Pupunha, cozida', 218.53, 2.52, 12.76, 0.0, 29.57, 4.25, 27.59, 25.29, 0.52, 0.91, 303.36, 2.18),
(null, 'TACO', 597, 'Nozes e sementes', 'Noz, crua', 620.06, 13.97, 59.36, 0.0, 18.36, 7.25, 105.31, 152.89, 2.04, 4.57, 533.25, 0.0)
on conflict (source, taco_number) where taco_number is not null do update set
  food_group = excluded.food_group, name = excluded.name, kcal = excluded.kcal, protein_g = excluded.protein_g, fat_g = excluded.fat_g, cholesterol_mg = excluded.cholesterol_mg, carbs_g = excluded.carbs_g, fiber_g = excluded.fiber_g, calcium_mg = excluded.calcium_mg, magnesium_mg = excluded.magnesium_mg, iron_mg = excluded.iron_mg, sodium_mg = excluded.sodium_mg, potassium_mg = excluded.potassium_mg, vitamin_c_mg = excluded.vitamin_c_mg;

-- >>> supabase/demo.sql
-- =====================================================================
-- Dados de demonstração para o piloto (pacientes fictícios).
-- Uso, no SQL Editor, depois de criar o consultório com bootstrap_tenant:
--   select private.seed_demo('SEU-SLUG');      -- ex.: 'ana-silva'
-- Para apagar depois: select private.clear_demo('SEU-SLUG');
-- Os pacientes fictícios têm e-mail @exemplo.com e não têm conta no app.
-- =====================================================================

create or replace function private.seed_demo(p_slug text) returns text
language plpgsql security definer set search_path = '' as $$
declare
  t uuid; nutri uuid; p uuid; plan uuid; meal uuid; item uuid; tpl uuid; ck uuid;
  pats jsonb := '[
    {"name":"Marina Costa (demo)","birth":"1992-03-14","sex":"Feminino","goal":"Recomposição corporal","palette":"peach","hair":"bun","w":[72.1,70.3,69.6,68.4],"f":[27.0,25.6,25.0,24.1],"m":[26.8,27.2,27.3,27.9],"h":166},
    {"name":"Rafael Almeida (demo)","birth":"1988-07-02","sex":"Masculino","goal":"Ganho de massa","palette":"blue","hair":"short","w":[74.0,75.2,76.1],"f":[16.0,15.8,15.5],"m":[34.1,35.0,35.8],"h":178},
    {"name":"Juliana Prado (demo)","birth":"1979-11-20","sex":"Feminino","goal":"Controle glicêmico","palette":"lilac","hair":"long","w":[81.3,80.6],"f":[34.2,33.8],"m":[25.0,25.1],"h":162},
    {"name":"Tiago Souza (demo)","birth":"1995-01-09","sex":"Masculino","goal":"Performance esportiva","palette":"sand","hair":"cap","w":[70.4,70.9,71.2],"f":[12.4,12.1,11.8],"m":[33.0,33.6,34.0],"h":175}
  ]';
  x jsonb; i int; n int; today date := (now() at time zone 'America/Sao_Paulo')::date;
  f_arroz uuid; f_feijao uuid; f_frango uuid; f_brocolis uuid; f_aveia uuid; f_banana uuid; f_ovo uuid; f_batata uuid; f_iogurte uuid; f_maca uuid; f_lentilha uuid; f_tilapia uuid; f_pao uuid; f_queijo uuid; f_azeite uuid;
begin
  select id into t from public.tenants where slug = p_slug;
  if t is null then raise exception 'Consultório % não encontrado', p_slug; end if;
  select id into nutri from public.profiles where tenant_id = t and role = 'nutri' limit 1;

  select id into f_arroz from public.foods where tenant_id is null and name = 'Arroz, integral, cozido';
  select id into f_feijao from public.foods where tenant_id is null and name = 'Feijão, carioca, cozido';
  select id into f_frango from public.foods where tenant_id is null and name = 'Frango, peito, sem pele, grelhado';
  select id into f_brocolis from public.foods where tenant_id is null and name = 'Brócolis, cozido';
  select id into f_aveia from public.foods where tenant_id is null and name = 'Aveia, flocos, crua';
  select id into f_banana from public.foods where tenant_id is null and name = 'Banana, prata, crua';
  select id into f_ovo from public.foods where tenant_id is null and name = 'Ovo, de galinha, inteiro, cozido/10minutos';
  select id into f_batata from public.foods where tenant_id is null and name = 'Batata, doce, cozida';
  select id into f_iogurte from public.foods where tenant_id is null and name = 'Iogurte, natural';
  select id into f_maca from public.foods where tenant_id is null and name = 'Maçã, Fuji, com casca, crua';
  select id into f_lentilha from public.foods where tenant_id is null and name = 'Lentilha, cozida';
  select id into f_tilapia from public.foods where tenant_id is null and name = 'Merluza, filé, assado';
  select id into f_pao from public.foods where tenant_id is null and name = 'Pão, trigo, forma, integral';
  select id into f_queijo from public.foods where tenant_id is null and name = 'Queijo, minas, frescal';
  select id into f_azeite from public.foods where tenant_id is null and name = 'Azeite, de oliva, extra virgem';
  if f_arroz is null or f_feijao is null or f_frango is null then
    raise exception 'Importe a TACO (seed.sql) antes dos dados de demonstração';
  end if;

  insert into public.household_measures (tenant_id, food_id, label, grams) values
    (t, f_feijao, 'concha', 86), (t, f_arroz, 'colher de sopa cheia', 25), (t, f_aveia, 'colher de sopa', 10)
  on conflict do nothing;

  insert into public.form_templates (tenant_id, title, questions) values (t, 'Pré-consulta de retorno',
    '[{"id":"adesao","type":"chips","text":"Como foi sua adesão ao plano nas últimas semanas?","options":["Ótima","Boa","Regular","Difícil"]},
      {"id":"agua","type":"chips","text":"Quanta água você bebe por dia, em média?","options":["Menos de 1 L","1 a 1,5 L","1,5 a 2 L","Mais de 2 L"]},
      {"id":"energia","type":"scale","text":"De 1 a 5, como está sua energia no dia a dia?"},
      {"id":"fome","type":"text","text":"Sentiu fome em algum horário? Conte como foi."}]') returning id into tpl;

  for x in select * from jsonb_array_elements(pats) loop
    insert into public.patients (tenant_id, full_name, birth_date, sex, email, goal, city, avatar, consent_at, consent_version)
    values (t, x->>'name', (x->>'birth')::date, x->>'sex', lower(replace(split_part(x->>'name', ' ', 1), 'ú', 'u')) || '.demo@exemplo.com',
            x->>'goal', 'São Paulo, SP', jsonb_build_object('palette', x->>'palette', 'hair', x->>'hair'), now(), 'demo')
    returning id into p;

    n := jsonb_array_length(x->'w');
    for i in 0 .. n - 1 loop
      insert into public.assessments (tenant_id, patient_id, assessed_on, weight_kg, height_cm, body_fat_pct, muscle_mass_kg, notes)
      values (t, p, today - ((n - 1 - i) * 28), (x->'w'->>i)::numeric, (x->>'h')::numeric, (x->'f'->>i)::numeric, (x->'m'->>i)::numeric,
              case when i = n - 1 then 'Boa adesão. Manter o plano e reforçar proteína no café da manhã.' end);
    end loop;

    insert into public.anamneses (tenant_id, patient_id, data) values (t, p, jsonb_build_object(
      'queixa', 'Objetivo: ' || lower(x->>'goal') || '.', 'historico', 'Sem doenças relatadas (dado fictício).',
      'medicamentos', 'Nenhum.', 'alergias', 'Nenhuma.', 'habitos', 'Treino 3 a 4 vezes por semana.', 'sono', '7 horas por noite.'));

    -- Plano ativo com refeições
    insert into public.meal_plans (tenant_id, patient_id, name, status, starts_on, kcal_target, protein_target_g, carbs_target_g, fat_target_g)
    values (t, p, 'Plano de ' || to_char(today, 'MM/YYYY'), 'active', today - 14, 1850, 116, 231, 51) returning id into plan;
    insert into public.meals (tenant_id, plan_id, name, time_label, position) values (t, plan, 'Café da manhã', '7h30', 0) returning id into meal;
    insert into public.meal_items (tenant_id, meal_id, food_id, grams, position) values
      (t, meal, coalesce(f_iogurte, f_banana), 170, 0), (t, meal, f_aveia, 40, 1), (t, meal, f_banana, 90, 2);
    insert into public.meals (tenant_id, plan_id, name, time_label, position) values (t, plan, 'Almoço', '12h30', 1) returning id into meal;
    insert into public.meal_items (tenant_id, meal_id, food_id, grams, position, household_label) values (t, meal, f_arroz, 150, 0, '6 × colher de sopa cheia') returning id into item;
    if f_batata is not null then insert into public.item_substitutions (tenant_id, item_id, food_id, grams, basis) values (t, item, f_batata, 210, 'carbs'); end if;
    insert into public.meal_items (tenant_id, meal_id, food_id, grams, position, household_label) values (t, meal, f_feijao, 172, 1, '2 × concha') returning id into item;
    if f_lentilha is not null then insert into public.item_substitutions (tenant_id, item_id, food_id, grams, basis) values (t, item, f_lentilha, 140, 'kcal'); end if;
    insert into public.meal_items (tenant_id, meal_id, food_id, grams, position) values (t, meal, f_frango, 150, 2) returning id into item;
    if f_tilapia is not null then insert into public.item_substitutions (tenant_id, item_id, food_id, grams, basis) values (t, item, f_tilapia, 180, 'protein'); end if;
    insert into public.meal_items (tenant_id, meal_id, food_id, grams, position) values (t, meal, f_brocolis, 80, 3);
    if f_azeite is not null then insert into public.meal_items (tenant_id, meal_id, food_id, grams, position) values (t, meal, f_azeite, 8, 4); end if;
    insert into public.meals (tenant_id, plan_id, name, time_label, position) values (t, plan, 'Lanche da tarde', '16h', 2) returning id into meal;
    if f_maca is not null then insert into public.meal_items (tenant_id, meal_id, food_id, grams, position) values (t, meal, f_maca, 130, 0); end if;
    if f_pao is not null then insert into public.meal_items (tenant_id, meal_id, food_id, grams, position) values (t, meal, f_pao, 50, 1); end if;
    if f_queijo is not null then insert into public.meal_items (tenant_id, meal_id, food_id, grams, position) values (t, meal, f_queijo, 30, 2); end if;
    insert into public.meals (tenant_id, plan_id, name, time_label, position) values (t, plan, 'Jantar', '19h30', 3) returning id into meal;
    if f_ovo is not null then insert into public.meal_items (tenant_id, meal_id, food_id, grams, position) values (t, meal, f_ovo, 100, 0); end if;
    if f_batata is not null then insert into public.meal_items (tenant_id, meal_id, food_id, grams, position) values (t, meal, f_batata, 200, 1); end if;

    -- Metas do plano iguais ao que foi montado (a tela mostra "Dentro da meta").
    update public.meal_plans mp set
      kcal_target = sub.k, protein_target_g = sub.pr, carbs_target_g = sub.c, fat_target_g = sub.g
    from (select round(sum(f.kcal * i.grams / 100) / 10) * 10 k, round(sum(f.protein_g * i.grams / 100)) pr,
                 round(sum(f.carbs_g * i.grams / 100)) c, round(sum(f.fat_g * i.grams / 100)) g
          from public.meals m join public.meal_items i on i.meal_id = m.id join public.foods f on f.id = i.food_id
          where m.plan_id = plan) sub
    where mp.id = plan;

    -- Checklist com histórico de 10 dias
    for i in 0 .. 4 loop
      insert into public.checklist_items (tenant_id, patient_id, label, xp)
      values (t, p, (array['Café da manhã','Almoço','Jantar','2 litros de água','Atividade física'])[i + 1], (array[20,20,20,30,40])[i + 1]) returning id into ck;
      insert into public.checklist_logs (tenant_id, item_id, patient_id, day)
      select t, ck, p, today - d from generate_series(1, 10) d where random() < 0.75;
    end loop;

    insert into public.water_logs (tenant_id, patient_id, day, ml)
    select t, p, today - d, 250 from generate_series(0, 6) d, generate_series(1, 6) k where random() < 0.8;

    insert into public.food_diary (tenant_id, patient_id, day, meal_name, note)
    values (t, p, today - 1, 'Almoço', 'Segui o prato do plano, só troquei o frango por peixe.'),
           (t, p, today, 'Café da manhã', 'Iogurte com aveia e banana. Fiquei satisfeita até o almoço.');

    insert into public.form_requests (tenant_id, patient_id, template_id, title, sent_at, answered_at, answers)
    values (t, p, tpl, 'Pré-consulta de retorno', now() - interval '3 days', now() - interval '2 days',
      '[{"q":"Como foi sua adesão ao plano nas últimas semanas?","a":"Boa"},{"q":"Quanta água você bebe por dia, em média?","a":"1,5 a 2 L"},{"q":"De 1 a 5, como está sua energia no dia a dia?","a":"4"},{"q":"Sentiu fome em algum horário? Conte como foi.","a":"Um pouco no fim da tarde."}]');

    insert into public.appointments (tenant_id, patient_id, starts_at, kind, location, status)
    values (t, p, ((today + 7 + (random() * 14)::int)::timestamp + time '09:00' + ((random() * 8)::int * interval '1 hour')) at time zone 'America/Sao_Paulo',
            'retorno', 'Consultório', 'agendada');

    insert into public.messages (tenant_id, patient_id, sender_id, body, created_at, read_at)
    select t, p, nutri, 'Olá! Seu plano novo já está no app. Qualquer dúvida, me chama por aqui.', now() - interval '5 days', now() - interval '5 days'
    where nutri is not null;
  end loop;

  -- Um esporro de exemplo para a Marina
  insert into public.esporros (tenant_id, patient_id, tone, body, created_by)
  select t, id, 'firme', 'O checklist do fim de semana ficou em branco. Bora retomar hoje?', nutri
  from public.patients where tenant_id = t and full_name = 'Marina Costa (demo)';

  return 'Dados de demonstração criados: 4 pacientes fictícios.';
end $$;

-- Remove só os dados de demonstração (pacientes com "(demo)" no nome).
create or replace function private.clear_demo(p_slug text) returns text
language plpgsql security definer set search_path = '' as $$
declare t uuid; ids uuid[];
begin
  select id into t from public.tenants where slug = p_slug;
  select array_agg(id) into ids from public.patients where tenant_id = t and full_name like '%(demo)';
  if ids is null then return 'Nenhum dado de demonstração.'; end if;
  delete from public.item_substitutions where item_id in (select i.id from public.meal_items i join public.meals m on m.id = i.meal_id join public.meal_plans p on p.id = m.plan_id where p.patient_id = any(ids));
  delete from public.meal_plans where patient_id = any(ids);  -- refeições e itens saem em cascata
  delete from public.checklist_logs where patient_id = any(ids);
  delete from public.checklist_items where patient_id = any(ids);
  delete from public.water_logs where patient_id = any(ids);
  delete from public.food_diary where patient_id = any(ids);
  delete from public.form_requests where patient_id = any(ids);
  delete from public.appointments where patient_id = any(ids);
  delete from public.messages where patient_id = any(ids);
  delete from public.esporros where patient_id = any(ids);
  delete from public.assessments where patient_id = any(ids);
  delete from public.anamneses where patient_id = any(ids);
  delete from public.diagnoses where patient_id = any(ids);
  delete from public.documents where patient_id = any(ids);
  delete from public.points where patient_id = any(ids);
  delete from public.patients where id = any(ids);
  return 'Dados de demonstração removidos.';
end $$;

revoke all on function private.seed_demo(text) from public, authenticated;
revoke all on function private.clear_demo(text) from public, authenticated;
