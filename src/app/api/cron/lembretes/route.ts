import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { sendPush } from '@/lib/push';
import { todaySP } from '@/lib/time';

export const dynamic = 'force-dynamic';

/**
 * Lembretes diários (19h de Brasília pelo vercel.json): consulta de amanhã e checklist pendente.
 * Protegido por CRON_SECRET; usa a chave de serviço só aqui, no servidor.
 * Texto sem dado de saúde: aparece na tela bloqueada.
 */
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get('authorization') !== `Bearer ${secret}`) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) return NextResponse.json({ error: 'SUPABASE_SERVICE_ROLE_KEY ausente' }, { status: 500 });

  const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, key, { auth: { persistSession: false } });
  const today = todaySP();
  // 1) Lembrete de consulta na véspera (uma vez por consulta).
  const tomorrow = new Date(new Date(today + 'T12:00:00-03:00').getTime() + 864e5).toISOString().slice(0, 10);
  const { data: appts } = await admin.from('appointments').select('id, patient_id, starts_at')
    .in('status', ['agendada', 'confirmada']).is('reminded_at', null)
    .gte('starts_at', new Date(`${tomorrow}T00:00:00-03:00`).toISOString()).lt('starts_at', new Date(`${tomorrow}T23:59:59-03:00`).toISOString());
  let apptSent = 0;
  for (const a of appts ?? []) {
    const hm = new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit' }).format(new Date(a.starts_at));
    const r = await sendPush(admin, a.patient_id, { title: 'Consulta amanhã', body: `Sua consulta é amanhã às ${hm}. Toque para confirmar.`, url: '/paciente', tag: `consulta-${a.id}` });
    apptSent += r.sent;
    await admin.from('appointments').update({ reminded_at: new Date().toISOString() }).eq('id', a.id);
  }

  // 2) Lembrete do checklist para quem ainda tem itens pendentes hoje.
  const { data: subs } = await admin.from('push_subscriptions').select('patient_id, patients!inner(archived_at)').is('patients.archived_at', null);
  const patientIds = [...new Set((subs ?? []).map((s) => s.patient_id))];
  if (!patientIds.length) return NextResponse.json({ patients: 0, sent: 0, appointments: apptSent });

  const [{ data: items }, { data: logs }] = await Promise.all([
    admin.from('checklist_items').select('patient_id').eq('active', true).in('patient_id', patientIds),
    admin.from('checklist_logs').select('patient_id').eq('day', today).in('patient_id', patientIds),
  ]);
  const total = new Map<string, number>(), done = new Map<string, number>();
  (items ?? []).forEach((i) => total.set(i.patient_id, (total.get(i.patient_id) ?? 0) + 1));
  (logs ?? []).forEach((l) => done.set(l.patient_id, (done.get(l.patient_id) ?? 0) + 1));

  let sent = 0;
  for (const id of patientIds) {
    const missing = (total.get(id) ?? 0) - (done.get(id) ?? 0);
    if (missing <= 0) continue;
    const r = await sendPush(admin, id, {
      title: 'Checklist de hoje',
      body: missing === 1 ? 'Falta 1 item para fechar o dia. Bora?' : `Faltam ${missing} itens para fechar o dia. Bora?`,
      url: '/paciente', tag: 'lembrete-checklist',
    });
    sent += r.sent;
  }
  return NextResponse.json({ patients: patientIds.length, sent, appointments: apptSent });
}
