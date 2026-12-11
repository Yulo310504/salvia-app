'use server';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { getContext } from '@/lib/context';
import { sendPush } from '@/lib/push';

const KINDS = ['primeira', 'retorno', 'online', 'bioimpedancia'];
const s = (fd: FormData, k: string) => String(fd.get(k) ?? '').trim();

export async function createAppointment(fd: FormData) {
  const { supabase, tenant } = await getContext();
  const patient = s(fd, 'patient'), date = s(fd, 'date'), time = s(fd, 'time');
  if (!/^[0-9a-f-]{36}$/i.test(patient) || !/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}$/.test(time)) redirect('/agenda?erro=campos');
  // Horário de Brasília (sem horário de verão desde 2019).
  const starts_at = new Date(`${date}T${time}:00-03:00`).toISOString();
  const { error } = await supabase.from('appointments').insert({
    tenant_id: tenant.id, patient_id: patient, starts_at,
    duration_min: Math.min(240, Math.max(10, Number(s(fd, 'duration')) || 60)),
    kind: KINDS.includes(s(fd, 'kind')) ? s(fd, 'kind') : 'retorno',
    location: s(fd, 'location').slice(0, 120) || null, notes: s(fd, 'notes').slice(0, 500) || null,
  });
  if (error) redirect('/agenda?erro=salvar');
  await sendPush(supabase, patient, { title: 'Consulta marcada', body: 'Você tem uma nova consulta. Toque para ver e confirmar.', url: '/paciente', tag: 'agenda' });
  redirect('/agenda?ok=1');
}

export async function setAppointmentStatus(fd: FormData) {
  const { supabase } = await getContext();
  const status = s(fd, 'status');
  if (!['realizada', 'cancelada', 'agendada'].includes(status)) return;
  await supabase.from('appointments').update({ status }).eq('id', s(fd, 'id'));
  revalidatePath('/agenda');
}

export async function deleteAppointment(fd: FormData) {
  const { supabase } = await getContext();
  await supabase.from('appointments').delete().eq('id', s(fd, 'id'));
  revalidatePath('/agenda');
}
