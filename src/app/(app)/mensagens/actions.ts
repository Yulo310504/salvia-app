'use server';
import { getContext } from '@/lib/context';
import { sendPush } from '@/lib/push';

/** Aviso no celular do paciente quando o nutricionista responde no chat. */
export async function notifyPatientMessage(patientId: string) {
  if (!/^[0-9a-f-]{36}$/i.test(patientId)) return;
  const { supabase, tenant } = await getContext();
  await sendPush(supabase, patientId, { title: tenant.theme.appName || tenant.name, body: 'Nova mensagem do seu nutricionista.', url: '/paciente/chat', tag: 'chat' });
}
