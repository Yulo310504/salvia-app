import { notFound, redirect } from 'next/navigation';
import { getPatientContext } from '@/lib/patient';
import { createClient } from '@/lib/supabase/server';
import { FormStepper, type Q } from './stepper';
import { sendStaffPush } from '@/lib/push';

export const dynamic = 'force-dynamic';

async function submit(requestId: string, answers: { q: string; a: string }[]) {
  'use server';
  const clean = answers.slice(0, 40).map((x) => ({ q: String(x.q).slice(0, 300), a: String(x.a ?? '').slice(0, 1000) }));
  const supabase = await createClient();
  const { data } = await supabase.from('form_requests').update({ answers: clean, answered_at: new Date().toISOString() })
    .eq('id', requestId).is('answered_at', null).select('tenant_id, patient_id, patients(full_name)').maybeSingle();
  if (data) {
    const name = (data.patients as unknown as { full_name: string } | null)?.full_name ?? 'Um paciente';
    await sendStaffPush(data.tenant_id, { title: 'Pré-consulta respondida', body: `${name} respondeu a pré-consulta.`, url: `/pacientes/${data.patient_id}?aba=pre-consulta`, tag: `pre-${requestId}` });
  }
  redirect('/paciente?pre=ok');
}

export default async function PreConsulta({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { supabase, nutri } = await getPatientContext();
  const { data: req } = await supabase.from('form_requests').select('id, title, answered_at, template_id').eq('id', id).maybeSingle();
  if (!req) notFound();
  if (req.answered_at) redirect('/paciente');
  const { data: tpl } = await supabase.from('form_templates').select('questions').eq('id', req.template_id).single();
  return <FormStepper title={req.title} from={nutri?.full_name ?? 'Seu nutricionista'} questions={(tpl?.questions ?? []) as Q[]} onSubmit={submit.bind(null, req.id)} />;
}
