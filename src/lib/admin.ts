import 'server-only';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

/** Cliente com a chave de serviço (ignora RLS). Só para tarefas de servidor que precisam disso. */
export function adminClient(): SupabaseClient | null {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) return null;
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, key, { auth: { persistSession: false } });
}
