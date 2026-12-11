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
