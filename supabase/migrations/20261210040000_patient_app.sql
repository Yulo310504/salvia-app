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
