import 'server-only';
import { createClient } from './supabase/server';
import type { Theme } from './types';

/** Tema e nome do consultório do paciente logado (para manifesto e ícone). Sem sessão, usa o padrão. */
export async function currentPatientBrand(): Promise<{ name: string; theme: Partial<Theme> }> {
  try {
    const supabase = await createClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return { name: 'Acompanhamento nutricional', theme: {} };
    const { data: p } = await supabase.from('profiles').select('tenant_id').eq('id', user.id).maybeSingle();
    if (!p?.tenant_id) return { name: 'Acompanhamento nutricional', theme: {} };
    const { data: t } = await supabase.from('tenants').select('name, theme').eq('id', p.tenant_id).maybeSingle();
    return { name: (t?.theme as Theme | undefined)?.appName || t?.name || 'Acompanhamento nutricional', theme: (t?.theme ?? {}) as Theme };
  } catch {
    return { name: 'Acompanhamento nutricional', theme: {} };
  }
}
