import 'server-only';
import webpush from 'web-push';
import type { SupabaseClient } from '@supabase/supabase-js';
import { adminClient } from './admin';

export interface PushPayload { title: string; body: string; url?: string; tag?: string }

let configured: boolean | null = null;
function configure() {
  if (configured !== null) return configured;
  const pub = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY, priv = process.env.VAPID_PRIVATE_KEY;
  configured = !!(pub && priv);
  if (configured) webpush.setVapidDetails(process.env.VAPID_SUBJECT || 'mailto:contato@exemplo.com.br', pub!, priv!);
  return configured;
}

/**
 * Envia um aviso para todos os aparelhos do paciente. Sem chaves VAPID configuradas, não faz nada.
 * O texto vai curto e sem dados de saúde: a notificação aparece na tela bloqueada.
 */
export async function sendPush(supabase: SupabaseClient, patientId: string, payload: PushPayload) {
  if (!configure()) return { sent: 0 };
  const { data: subs } = await supabase.from('push_subscriptions').select('id, endpoint, p256dh, auth').eq('patient_id', patientId);
  let sent = 0;
  await Promise.all((subs ?? []).map(async (s) => {
    try {
      await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, JSON.stringify(payload), { TTL: 60 * 60 * 12 });
      sent++;
      await supabase.from('push_subscriptions').update({ last_sent_at: new Date().toISOString() }).eq('id', s.id);
    } catch (e) {
      const code = (e as { statusCode?: number }).statusCode;
      if (code === 404 || code === 410) await supabase.from('push_subscriptions').delete().eq('id', s.id);
    }
  }));
  return { sent };
}

/** Aviso para a equipe do consultório (painel do nutricionista). Precisa da chave de serviço. */
export async function sendStaffPush(tenantId: string, payload: PushPayload) {
  const admin = adminClient();
  if (!admin || !configure()) return { sent: 0 };
  const { data: subs } = await admin.from('staff_push_subscriptions').select('id, endpoint, p256dh, auth').eq('tenant_id', tenantId);
  let sent = 0;
  await Promise.all((subs ?? []).map(async (s) => {
    try {
      await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, JSON.stringify(payload), { TTL: 60 * 60 * 12 });
      sent++;
    } catch (e) {
      const code = (e as { statusCode?: number }).statusCode;
      if (code === 404 || code === 410) await admin.from('staff_push_subscriptions').delete().eq('id', s.id);
    }
  }));
  return { sent };
}
