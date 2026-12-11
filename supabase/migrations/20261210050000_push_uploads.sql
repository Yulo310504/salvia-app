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
