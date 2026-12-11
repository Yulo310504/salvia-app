'use server';
import { revalidatePath } from 'next/cache';
import { getPatientContext } from '@/lib/patient';
import { sendStaffPush } from '@/lib/push';

/** Avisos para o consultório disparados por ações do paciente. Textos sem dado de saúde. */
export async function notifyStaffMessage() {
  const { patient } = await getPatientContext();
  await sendStaffPush(patient.tenant_id, { title: 'Nova mensagem', body: `${patient.full_name} mandou uma mensagem.`, url: `/mensagens/${patient.id}`, tag: `chat-${patient.id}` });
}

export async function respondAppointment(id: string, confirm: boolean) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return { status: null };
  const { supabase, patient } = await getPatientContext();
  const { data } = await supabase.rpc('respond_appointment', { p_id: id, p_confirm: confirm });
  if (data) {
    await sendStaffPush(patient.tenant_id, {
      title: confirm ? 'Consulta confirmada' : 'Consulta desmarcada',
      body: `${patient.full_name} ${confirm ? 'confirmou' : 'avisou que não vai à'} consulta.`, url: '/agenda', tag: `agenda-${id}`,
    });
  }
  revalidatePath('/paciente');
  return { status: data as string | null };
}
