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
