'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { getContext } from '@/lib/context';
import { parseNum } from '@/lib/format';
import type { Tone } from '@/lib/types';
import { sendPush } from '@/lib/push';

const str = (fd: FormData, k: string) => {
  const v = fd.get(k);
  const s = typeof v === 'string' ? v.trim() : '';
  return s.length ? s : null;
};
const back = (id: string, aba: string, extra = '') => redirect(`/pacientes/${id}?aba=${aba}${extra}`);

// Mesma regra do banco: o esporro cobra hábitos, nunca peso ou corpo.
const BANNED = /(peso|gord[ao]|\bkg\b|quilo|barriga|corpo|obes|magr)/i;

const PATIENT_FIELDS = ['full_name', 'birth_date', 'sex', 'phone', 'email', 'occupation', 'goal', 'city'] as const;

export async function createPatient(fd: FormData) {
  const { supabase, tenant } = await getContext();
  const row: Record<string, string | null> = { tenant_id: tenant.id };
  PATIENT_FIELDS.forEach((k) => { row[k] = str(fd, k); });
  if (!row.full_name) redirect('/pacientes/novo?erro=nome');
  const { data, error } = await supabase.from('patients').insert(row).select('id').single();
  if (error || !data) redirect('/pacientes/novo?erro=salvar');
  // Checklist inicial (pode ser editado depois).
  await supabase.from('checklist_items').insert(
    [['Café da manhã', 20], ['Almoço', 20], ['Jantar', 20], ['2 litros de água', 30], ['Atividade física', 40]]
      .map(([label, xp]) => ({ tenant_id: tenant.id, patient_id: data.id, label, xp })),
  );
  redirect(`/pacientes/${data.id}?aba=dados`);
}

export async function updatePatient(fd: FormData) {
  const { supabase } = await getContext();
  const id = String(fd.get('id'));
  const row: Record<string, string | null> = {};
  PATIENT_FIELDS.forEach((k) => { row[k] = str(fd, k); });
  if (!row.full_name) back(id, 'dados', '&erro=nome');
  await supabase.from('patients').update(row).eq('id', id);
  revalidatePath(`/pacientes/${id}`);
  back(id, 'dados', '&ok=1');
}

/** "Excluir prontuário": arquiva e revoga o acesso do paciente. O registro fica guardado pelo prazo legal. */
export async function archivePatient(fd: FormData) {
  const { supabase } = await getContext();
  const id = String(fd.get('id'));
  await supabase.from('patients').update({ archived_at: new Date().toISOString() }).eq('id', id);
  revalidatePath('/painel');
  redirect('/painel');
}

export async function saveAnamnesis(fd: FormData) {
  const { supabase, tenant } = await getContext();
  const id = String(fd.get('id'));
  const data: Record<string, string> = {};
  ['queixa', 'historico', 'medicamentos', 'alergias', 'habitos', 'sono'].forEach((k) => { data[k] = str(fd, k) ?? ''; });
  await supabase.from('anamneses').insert({ tenant_id: tenant.id, patient_id: id, data });
  back(id, 'anamnese', '&ok=1');
}

export async function addDiagnosis(fd: FormData) {
  const { supabase, tenant } = await getContext();
  const id = String(fd.get('id'));
  const problem = str(fd, 'problem'), etiology = str(fd, 'etiology'), signs = str(fd, 'signs');
  if (problem && etiology && signs) {
    await supabase.from('diagnoses').insert({ tenant_id: tenant.id, patient_id: id, problem, etiology, signs });
  }
  back(id, 'anamnese');
}

export async function deleteDiagnosis(fd: FormData) {
  const { supabase } = await getContext();
  await supabase.from('diagnoses').update({ deleted_at: new Date().toISOString() }).eq('id', String(fd.get('diag')));
  back(String(fd.get('id')), 'anamnese');
}

export async function saveAssessment(fd: FormData) {
  const { supabase, tenant } = await getContext();
  const id = String(fd.get('id'));
  const evalId = str(fd, 'eval');
  const row = {
    assessed_on: str(fd, 'assessed_on') ?? new Date().toISOString().slice(0, 10),
    weight_kg: parseNum(fd.get('weight_kg')), height_cm: parseNum(fd.get('height_cm')),
    waist_cm: parseNum(fd.get('waist_cm')), hip_cm: parseNum(fd.get('hip_cm')),
    body_fat_pct: parseNum(fd.get('body_fat_pct')), muscle_mass_kg: parseNum(fd.get('muscle_mass_kg')),
    water_pct: parseNum(fd.get('water_pct')), notes: str(fd, 'notes'),
  };
  if (evalId) await supabase.from('assessments').update(row).eq('id', evalId);
  else await supabase.from('assessments').insert({ ...row, tenant_id: tenant.id, patient_id: id });
  back(id, 'avaliacoes', '&ok=1');
}

export async function deleteAssessment(fd: FormData) {
  const { supabase } = await getContext();
  await supabase.from('assessments').update({ deleted_at: new Date().toISOString() }).eq('id', String(fd.get('eval')));
  back(String(fd.get('id')), 'avaliacoes');
}

const MAX_BYTES = 20 * 1024 * 1024;
const OK_TYPES = /^(application\/pdf|image\/(jpeg|png|webp|heic))$/;

export async function uploadDocuments(fd: FormData) {
  const { supabase, tenant } = await getContext();
  const id = String(fd.get('id'));
  const category = ['Exame', 'Laudo', 'Receita', 'Outro'].includes(String(fd.get('category'))) ? String(fd.get('category')) : 'Outro';
  const files = fd.getAll('files').filter((f): f is File => f instanceof File && f.size > 0);
  let rejected = 0;
  for (const file of files) {
    if (file.size > MAX_BYTES || !OK_TYPES.test(file.type)) { rejected++; continue; }
    const safe = file.name.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\w.-]+/g, '_').slice(-80);
    const path = `${tenant.id}/${id}/${crypto.randomUUID()}-${safe}`;
    const { error } = await supabase.storage.from('documents').upload(path, file, { contentType: file.type });
    if (error) { rejected++; continue; }
    await supabase.from('documents').insert({ tenant_id: tenant.id, patient_id: id, category, file_path: path, file_name: file.name, size_bytes: file.size });
  }
  back(id, 'documentos', rejected ? `&rejeitados=${rejected}` : '');
}

export async function deleteDocument(fd: FormData) {
  const { supabase } = await getContext();
  await supabase.from('documents').update({ deleted_at: new Date().toISOString() }).eq('id', String(fd.get('doc')));
  back(String(fd.get('id')), 'documentos');
}

export async function sendPreConsult(fd: FormData) {
  const { supabase, tenant } = await getContext();
  const id = String(fd.get('id'));
  let { data: tpl } = await supabase.from('form_templates').select('id, title').order('created_at').limit(1).maybeSingle();
  if (!tpl) {
    const { data } = await supabase.from('form_templates').insert({
      tenant_id: tenant.id, title: 'Pré-consulta de retorno',
      questions: [
        { id: 'adesao', type: 'chips', text: 'Como foi sua adesão ao plano nas últimas semanas?', options: ['Ótima', 'Boa', 'Regular', 'Difícil'] },
        { id: 'agua', type: 'chips', text: 'Quanta água você bebe por dia, em média?', options: ['Menos de 1 L', '1 a 1,5 L', '1,5 a 2 L', 'Mais de 2 L'] },
        { id: 'intestino', type: 'chips', text: 'Como está o funcionamento do intestino?', options: ['Regular, todo dia', 'Preso', 'Solto', 'Varia muito'] },
        { id: 'energia', type: 'scale', text: 'De 1 a 5, como está sua energia no dia a dia?' },
        { id: 'fome', type: 'text', text: 'Sentiu fome em algum horário? Conte como foi.' },
        { id: 'mudar', type: 'text', text: 'Algo que você gostaria de mudar na dieta?' },
      ],
    }).select('id, title').single();
    tpl = data;
  }
  if (tpl) await supabase.from('form_requests').insert({ tenant_id: tenant.id, patient_id: id, template_id: tpl.id, title: tpl.title });
  back(id, 'pre-consulta', '&ok=1');
}

export async function sendEsporro(fd: FormData) {
  const { supabase, tenant } = await getContext();
  const id = String(fd.get('id'));
  const body = str(fd, 'body');
  const tone = (['leve', 'firme', 'sem_filtro'].includes(String(fd.get('tone'))) ? fd.get('tone') : 'firme') as Tone;
  if (!body || body.length < 4) back(id, 'esporro', '&erro=vazio');
  if (BANNED.test(body!)) back(id, 'esporro', '&erro=corpo');
  const push = fd.get('push') === 'on';
  await supabase.from('esporros').insert({ tenant_id: tenant.id, patient_id: id, tone, body, push });
  if (push) await sendPush(supabase, id, { title: 'Esporro do nutri', body: 'Seu nutricionista mandou um recado. Toque para ver.', url: '/paciente', tag: 'esporro' });
  back(id, 'esporro', '&ok=1');
}

export async function deleteEsporro(fd: FormData) {
  const { supabase } = await getContext();
  await supabase.from('esporros').update({ deleted_at: new Date().toISOString() }).eq('id', String(fd.get('esp')));
  back(String(fd.get('id')), 'esporro');
}

export async function commentDiary(fd: FormData) {
  const { supabase } = await getContext();
  const comment = str(fd, 'comment');
  await supabase.from('food_diary').update({ nutri_comment: comment ? comment.slice(0, 500) : null, commented_at: comment ? new Date().toISOString() : null }).eq('id', String(fd.get('entry')));
  const id = String(fd.get('id'));
  const { data: p } = await supabase.from('patients').select('id').eq('id', id).single();
  if (p && comment) await sendPush(supabase, id, { title: 'Comentário no seu diário', body: 'Seu nutricionista comentou um registro. Toque para ver.', url: '/paciente/diario', tag: 'diario' });
  back(id, 'diario');
}

export async function setWaterGoal(fd: FormData) {
  const { supabase } = await getContext();
  const id = String(fd.get('id'));
  const ml = Math.round((parseNum(fd.get('liters')) ?? 2) * 1000);
  await supabase.from('patients').update({ water_goal_ml: Math.min(6000, Math.max(500, ml)) }).eq('id', id);
  back(id, 'diario');
}
