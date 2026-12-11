import 'server-only';
import { cache } from 'react';
import { redirect } from 'next/navigation';
import { createClient } from './supabase/server';
import type { Patient, Tenant } from './types';

/** Sessão do paciente: vincula a conta no primeiro acesso e exige o consentimento LGPD. */
export const getPatientContext = cache(async (opts: { allowNoConsent?: boolean } = {}) => {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect('/paciente/entrar');

  const { data: claimed } = await supabase.rpc('claim_patient');
  if (!claimed) redirect('/paciente/entrar?erro=sem-cadastro');

  const { data: patient } = await supabase.from('patients').select('*').eq('id', claimed).single<Patient & { consent_at: string | null }>();
  if (!patient) redirect('/paciente/entrar?erro=sem-cadastro');
  if (!patient.consent_at && !opts.allowNoConsent) redirect('/paciente/boas-vindas');

  const { data: tenant } = await supabase.from('tenants').select('*').eq('id', patient.tenant_id).single<Tenant>();
  const { data: nutri } = await supabase.from('profiles').select('id, full_name, avatar').eq('role', 'nutri').limit(1).maybeSingle();
  return { supabase, user, patient, tenant: tenant!, nutri };
});

export const XP_PER_LEVEL = 250;
export function level(xp: number) {
  const lvl = Math.floor(xp / XP_PER_LEVEL) + 1;
  return { level: lvl, into: xp % XP_PER_LEVEL, next: XP_PER_LEVEL };
}
