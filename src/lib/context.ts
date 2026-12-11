import 'server-only';
import { cache } from 'react';
import { redirect } from 'next/navigation';
import { createClient } from './supabase/server';
import type { Profile, Tenant } from './types';

/** Usuário logado + perfil + tenant. Redireciona se não for clínico. */
export const getContext = cache(async () => {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect('/login');

  const { data: profile } = await supabase.from('profiles').select('*').eq('id', user.id).single<Profile>();
  if (!profile || !profile.tenant_id) redirect('/login?erro=sem-perfil');
  if (profile.role !== 'nutri' && profile.role !== 'staff') redirect('/login?erro=acesso');

  const { data: tenant } = await supabase.from('tenants').select('*').eq('id', profile.tenant_id).single<Tenant>();
  if (!tenant) redirect('/login?erro=sem-perfil');

  return { supabase, user, profile, tenant };
});
