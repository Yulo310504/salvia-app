import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getContext } from '@/lib/context';
import { Avatar } from '@/components/Avatar';
import { Icon } from '@/components/Icon';
import { ConfirmDelete, Submit } from '@/components/ui';
import { PatientFields } from '@/components/PatientFields';
import { age, date, imc, num } from '@/lib/format';
import type { Assessment, Esporro, Patient } from '@/lib/types';
import * as A from '../actions';
import { AssessmentForm, EsporroForm } from './client';

export const dynamic = 'force-dynamic';

const TABS = [
  ['resumo', 'Resumo'], ['dados', 'Dados'], ['anamnese', 'Anamnese e diagnóstico'], ['pre-consulta', 'Pré-consulta'],
  ['avaliacoes', 'Avaliações'], ['documentos', 'Documentos'], ['diario', 'Diário e água'], ['esporro', 'Esporro do nutri'],
] as const;
type Tab = (typeof TABS)[number][0];

const ANAM: [string, string][] = [
  ['queixa', 'Queixa principal e objetivo'], ['historico', 'Histórico clínico'], ['medicamentos', 'Medicamentos em uso (informados)'],
  ['alergias', 'Alergias e intolerâncias'], ['habitos', 'Hábitos e rotina'], ['sono', 'Sono e intestino'],
];
const TONE_LABEL = { leve: 'Leve', firme: 'Firme', sem_filtro: 'Sem filtro' } as const;
const kb = (b: number) => (b > 1048576 ? `${num(b / 1048576)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);

function Hidden({ id }: { id: string }) { return <input type="hidden" name="id" value={id} />; }
function TrashButton({ label }: { label: string }) {
  return <button aria-label={label} className="tap flex h-9 w-9 flex-none items-center justify-center rounded-md text-danger hover:bg-surface"><Icon name="trash" size={18} /></button>;
}

export default async function Prontuario({ params, searchParams }: {
  params: Promise<{ id: string }>; searchParams: Promise<{ aba?: string; editar?: string; ok?: string; erro?: string; rejeitados?: string; form?: string }>;
}) {
  const { id } = await params;
  const sp = await searchParams;
  const tab: Tab = (TABS.find(([t]) => t === sp.aba)?.[0] ?? 'resumo') as Tab;
  const { supabase } = await getContext();

  const { data: p } = await supabase.from('patients').select('*').eq('id', id).is('archived_at', null).maybeSingle<Patient>();
  if (!p) notFound();
  await supabase.rpc('log_record_view', { p_patient: id });

  const [{ data: anam }, { data: diags }, { data: evals }, { data: docs }, { data: forms }, { data: esps }] = await Promise.all([
    supabase.from('anamneses').select('data, created_at').eq('patient_id', id).order('created_at', { ascending: false }).limit(1).maybeSingle(),
    supabase.from('diagnoses').select('id, problem, etiology, signs, created_at').eq('patient_id', id).is('deleted_at', null).order('created_at'),
    supabase.from('assessments').select('*').eq('patient_id', id).is('deleted_at', null).order('assessed_on', { ascending: false }).returns<Assessment[]>(),
    supabase.from('documents').select('id, category, file_name, file_path, size_bytes, created_at, uploaded_by').eq('patient_id', id).is('deleted_at', null).order('created_at', { ascending: false }),
    supabase.from('form_requests').select('id, title, sent_at, answered_at, answers').eq('patient_id', id).order('sent_at', { ascending: false }),
    supabase.from('esporros').select('id, tone, body, push, created_at, read_at').eq('patient_id', id).is('deleted_at', null).order('created_at', { ascending: false }).returns<Esporro[]>(),
  ]);

  const last = evals?.[0];
  const first = p.full_name.split(' ')[0];
  const a = (anam?.data ?? {}) as Record<string, string>;
  const editing = sp.editar ? evals?.find((e) => e.id === sp.editar) ?? null : null;
  const answered = (forms ?? []).filter((f) => f.answered_at);
  const selForm = answered.find((f) => f.id === sp.form) ?? answered[0];

  // Diário e água (últimos 14 e 7 dias).
  const since14 = new Date(Date.now() - 13 * 864e5).toISOString().slice(0, 10);
  const since7 = new Date(Date.now() - 6 * 864e5).toISOString().slice(0, 10);
  const [{ data: diary }, { data: water }] = tab === 'diario' ? await Promise.all([
    supabase.from('food_diary').select('id, day, meal_name, photo_path, note, nutri_comment, created_at').eq('patient_id', id).gte('day', since14).order('created_at', { ascending: false }),
    supabase.from('water_logs').select('day, ml').eq('patient_id', id).gte('day', since7),
  ]) : [{ data: null }, { data: null }];
  const diaryUrls = new Map<string, string>();
  const dPaths = (diary ?? []).map((e) => e.photo_path).filter(Boolean) as string[];
  if (dPaths.length) {
    const { data } = await supabase.storage.from('documents').createSignedUrls(dPaths, 600);
    data?.forEach((d, i) => d.signedUrl && diaryUrls.set(dPaths[i], d.signedUrl));
  }
  const waterGoal = (p as unknown as { water_goal_ml?: number }).water_goal_ml ?? 2000;
  const waterDays = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(Date.now() - (6 - i) * 864e5).toISOString().slice(0, 10);
    return { d, ml: (water ?? []).filter((w) => w.day === d).reduce((s2, w) => s2 + w.ml, 0) };
  });

  // Links temporários para os documentos (bucket privado).
  const signed = new Map<string, string>();
  if (tab === 'documentos' && docs?.length) {
    const { data } = await supabase.storage.from('documents').createSignedUrls(docs.map((d) => d.file_path), 600);
    data?.forEach((s, i) => s.signedUrl && signed.set(docs[i].id, s.signedUrl));
  }

  return (
    <div className="flex flex-col gap-5">
      <header className="card animate-rise flex flex-wrap items-center gap-4">
        <Link href="/painel" aria-label="Voltar para pacientes" className="tap flex h-10 w-10 items-center justify-center rounded-md border border-border"><Icon name="back" /></Link>
        <Avatar size={56} seed={p.id} palette={p.avatar?.palette} hair={p.avatar?.hair} label={`Avatar de ${p.full_name}`} />
        <div className="min-w-0 flex-[1_1_260px]">
          <h1 className="text-2xl font-bold tracking-tight">{p.full_name}</h1>
          <p className="text-[13px] text-ink-muted">{[age(p.birth_date) != null && `${age(p.birth_date)} anos`, p.goal, `Paciente desde ${date(p.created_at)}`].filter(Boolean).join(' · ')}</p>
        </div>
        <Link href={`/pacientes/${p.id}/dieta`} className="tap flex min-h-[44px] items-center gap-2 rounded-md border border-primary bg-primary px-4 text-[15px] font-semibold text-on-primary"><Icon name="utensils" size={18} />Plano alimentar</Link>
        <ConfirmDelete action={A.archivePatient} hidden={{ id: p.id }} label="Excluir prontuário"
          title={`Excluir o prontuário de ${p.full_name}?`}
          text="O paciente perde o acesso ao app na hora. Por exigência de guarda legal, o prontuário fica arquivado e só é apagado de vez ao fim do prazo obrigatório." />
      </header>

      <nav role="tablist" aria-label="Seções do prontuário" className="flex flex-wrap gap-1 self-start rounded-md bg-surface-muted p-1">
        {TABS.map(([t, label]) => (
          <Link key={t} href={`?aba=${t}`} role="tab" aria-selected={tab === t}
            className={`min-h-[40px] rounded-[8px] px-3.5 py-2.5 text-sm font-semibold transition-colors ${tab === t ? 'bg-surface shadow-card' : ''} ${t === 'esporro' ? (tab === t ? 'text-accent' : 'text-accent-ink') : tab === t ? 'text-ink' : 'text-ink-muted hover:text-ink'}`}>
            {label}
          </Link>
        ))}
      </nav>

      {sp.ok && <p role="status" className="animate-rise text-sm font-semibold text-success">Salvo.</p>}

      {tab === 'resumo' && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          <section className="card lift flex flex-col gap-2.5 lg:col-span-2">
            <div className="flex items-center justify-between"><h2 className="eyebrow">Diagnóstico nutricional</h2><Link href="?aba=anamnese" className="text-[13px] font-semibold text-primary">Editar</Link></div>
            {diags?.length ? diags.map((d) => (
              <p key={d.id} className="card-inner p-3 text-[15px] leading-[22px]"><b>{d.problem}</b> relacionado a {d.etiology}, evidenciado por {d.signs}.</p>
            )) : <p className="text-sm text-ink-muted">Nenhum diagnóstico registrado.</p>}
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
              {[['Peso', last?.weight_kg, 'kg'], ['IMC', imc(last?.weight_kg, last?.height_cm)?.value, 'kg/m²'], ['Gordura', last?.body_fat_pct, '%'], ['Massa musc.', last?.muscle_mass_kg, 'kg']].map(([l, v, u]) => (
                <div key={l as string} className="card-inner px-3 py-2.5"><div className="eyebrow">{l}</div><div className="text-xl font-bold tabular-nums">{num(v as number)} <span className="text-[13px] font-semibold text-ink-muted">{u}</span></div></div>
              ))}
            </div>
          </section>
          <section className="card lift flex flex-col gap-2.5">
            <h2 className="eyebrow">Situação</h2>
            <p className="card-inner p-3 text-sm">Última avaliação: <b>{date(last?.assessed_on)}</b></p>
            <p className="card-inner p-3 text-sm">{forms?.some((f) => !f.answered_at) ? 'Pré-consulta enviada, aguardando resposta' : answered.length ? `Pré-consulta respondida em ${date(answered[0].answered_at)}` : 'Nenhuma pré-consulta'}</p>
            <p className="card-inner p-3 text-sm">{docs?.length ?? 0} documentos no prontuário</p>
            <p className="card-inner p-3 text-sm">{esps?.length ? `${esps.length} esporro(s) ativo(s)` : 'Nenhum esporro'}</p>
          </section>
        </div>
      )}

      {tab === 'dados' && (
        <form action={A.updatePatient} className="card animate-rise flex max-w-[900px] flex-col gap-4">
          <h2 className="text-lg font-bold">Dados do paciente</h2>
          <Hidden id={p.id} />
          <PatientFields v={p as unknown as Record<string, string | null>} />
          {sp.erro === 'nome' && <p role="alert" className="text-sm font-semibold text-danger">Informe o nome completo.</p>}
          <div className="flex justify-end"><Submit>Salvar dados</Submit></div>
        </form>
      )}

      {tab === 'anamnese' && (
        <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-2">
          <form action={A.saveAnamnesis} className="card animate-rise flex flex-col gap-3">
            <div className="flex items-center justify-between"><h2 className="text-lg font-bold">Anamnese</h2><span className="text-xs text-ink-muted">{anam ? `Versão de ${date(anam.created_at)}` : 'Ainda não preenchida'}</span></div>
            <Hidden id={p.id} />
            {ANAM.map(([k, label]) => (
              <label key={k} className="flex flex-col gap-1"><span className="text-[13px] font-semibold text-ink-muted">{label}</span>
                <textarea className="field min-h-[66px] py-2.5" name={k} defaultValue={a[k] ?? ''} /></label>
            ))}
            <p className="text-xs text-ink-muted">Cada salvamento cria uma nova versão; as anteriores ficam no histórico.</p>
            <div className="flex justify-end"><Submit>Salvar anamnese</Submit></div>
          </form>
          <section className="card animate-rise flex flex-col gap-3">
            <h2 className="text-lg font-bold">Diagnóstico nutricional</h2>
            <p className="text-[13px] text-ink-muted">Formato PES: problema, etiologia e sinais ou sintomas.</p>
            {diags?.map((d) => (
              <form key={d.id} action={A.deleteDiagnosis} className="card-inner flex items-start gap-2.5 p-3">
                <Hidden id={p.id} /><input type="hidden" name="diag" value={d.id} />
                <p className="flex-1 text-sm leading-5"><b>{d.problem}</b> relacionado a {d.etiology}, evidenciado por {d.signs}.<span className="mt-0.5 block text-xs text-ink-muted">Registrado em {date(d.created_at)}</span></p>
                <TrashButton label="Excluir diagnóstico" />
              </form>
            ))}
            <form action={A.addDiagnosis} className="card-inner flex flex-col gap-2 p-3">
              <Hidden id={p.id} />
              <div className="eyebrow">Novo diagnóstico</div>
              <input className="field" name="problem" placeholder="Problema (ex.: ingestão proteica inadequada)" required />
              <input className="field" name="etiology" placeholder="Relacionado a…" required />
              <input className="field" name="signs" placeholder="Evidenciado por…" required />
              <Submit variant="secondary">+ Adicionar diagnóstico</Submit>
            </form>
          </section>
        </div>
      )}

      {tab === 'pre-consulta' && (
        <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-3">
          <section className="card animate-rise flex flex-col gap-2.5">
            <h2 className="eyebrow">Respostas do paciente</h2>
            {answered.map((f) => (
              <Link key={f.id} href={`?aba=pre-consulta&form=${f.id}`} className={`card-inner p-3 ${selForm?.id === f.id ? 'border-2 border-primary' : ''}`}>
                <div className="text-sm font-semibold">{f.title}</div><div className="text-xs text-ink-muted">Respondido em {date(f.answered_at)}</div>
              </Link>
            ))}
            {forms?.filter((f) => !f.answered_at).map((f) => (
              <div key={f.id} className="card-inner p-3 text-sm text-ink-muted">{f.title} · enviado em {date(f.sent_at)}, aguardando</div>
            ))}
            <form action={A.sendPreConsult} className="card-inner flex flex-col gap-2 p-3">
              <Hidden id={p.id} />
              <div className="eyebrow">Enviar formulário</div>
              <p className="text-sm">Pré-consulta de retorno · 6 perguntas</p>
              <Submit>Enviar para o paciente</Submit>
            </form>
          </section>
          <section className="card animate-rise flex flex-col gap-2.5 lg:col-span-2">
            {selForm ? (
              <>
                <div className="flex items-center justify-between"><h2 className="text-lg font-bold">{selForm.title}</h2><span className="text-[13px] text-ink-muted">{date(selForm.answered_at)}</span></div>
                {((selForm.answers ?? []) as { q: string; a: string }[]).map((x, i) => (
                  <div key={i} className="card-inner px-3 py-2.5"><div className="text-[13px] font-semibold text-ink-muted">{x.q}</div><div className="mt-0.5 text-[15px]">{x.a}</div></div>
                ))}
              </>
            ) : <p className="text-sm text-ink-muted">As respostas aparecem aqui quando o paciente responder pelo app.</p>}
          </section>
        </div>
      )}

      {tab === 'avaliacoes' && (
        <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-3">
          <section className="card animate-rise lg:col-span-2">
            <h2 className="mb-3 text-lg font-bold">{editing ? `Editar avaliação de ${date(editing.assessed_on)}` : 'Nova avaliação'}</h2>
            <AssessmentForm key={editing?.id ?? 'nova'} action={A.saveAssessment} patientId={p.id} editing={editing} />
          </section>
          <section className="card animate-rise flex flex-col gap-2.5">
            <h2 className="eyebrow">Histórico de avaliações</h2>
            {evals?.length ? evals.map((v) => (
              <form key={v.id} action={A.deleteAssessment} className="card-inner flex items-center gap-2 px-3 py-2.5">
                <Hidden id={p.id} /><input type="hidden" name="eval" value={v.id} />
                <div className="flex-1"><div className="text-sm font-bold">{date(v.assessed_on)}</div><div className="text-xs text-ink-muted">{num(v.weight_kg)} kg · {num(v.body_fat_pct)} % gordura</div></div>
                <Link href={`?aba=avaliacoes&editar=${v.id}`} className="tap flex min-h-[34px] items-center rounded-[8px] border border-border bg-surface px-2.5 text-[13px] font-semibold text-primary">Editar</Link>
                <TrashButton label={`Excluir avaliação de ${date(v.assessed_on)}`} />
              </form>
            )) : <p className="text-sm text-ink-muted">Nenhuma avaliação ainda.</p>}
          </section>
        </div>
      )}

      {tab === 'documentos' && (
        <section className="card animate-rise flex flex-col gap-3">
          <h2 className="text-lg font-bold">Exames e documentos</h2>
          <form action={A.uploadDocuments} className="card-inner flex flex-wrap items-center gap-3 border-[1.5px] border-dashed border-border-strong p-5">
            <Hidden id={p.id} />
            <Icon name="upload" size={24} className="text-ink-muted" />
            <input type="file" name="files" multiple required accept="application/pdf,image/jpeg,image/png,image/webp,image/heic" className="min-w-0 flex-1 text-sm" />
            <select name="category" aria-label="Categoria" className="min-h-[40px] rounded-[8px] border border-border-strong bg-surface px-2 text-sm">
              <option>Exame</option><option>Laudo</option><option>Receita</option><option>Outro</option>
            </select>
            <Submit>Enviar</Submit>
          </form>
          {sp.rejeitados && <p role="alert" className="text-sm font-semibold text-warning">{sp.rejeitados} arquivo(s) recusado(s): use PDF ou imagem de até 20 MB.</p>}
          <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
            {docs?.map((d) => (
              <form key={d.id} action={A.deleteDocument} className="card-inner flex items-center gap-2.5 p-2.5">
                <Hidden id={p.id} /><input type="hidden" name="doc" value={d.id} />
                <span className="flex h-9 w-9 flex-none items-center justify-center rounded-[10px] bg-primary-soft text-primary-ink"><Icon name="file" size={18} /></span>
                <div className="min-w-0 flex-1">
                  {signed.get(d.id) ? <a href={signed.get(d.id)} target="_blank" rel="noopener noreferrer" className="block truncate text-sm font-semibold hover:underline">{d.file_name}</a>
                    : <span className="block truncate text-sm font-semibold">{d.file_name}</span>}
                  <span className="text-xs text-ink-muted">{d.category} · {date(d.created_at)} · {kb(d.size_bytes)}</span>
                </div>
                <TrashButton label={`Excluir ${d.file_name}`} />
              </form>
            ))}
          </div>
          {!docs?.length && <p className="text-sm text-ink-muted">Nenhum documento ainda.</p>}
        </section>
      )}

      {tab === 'diario' && (
        <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-3">
          <section className="card animate-rise flex flex-col gap-3 lg:col-span-2">
            <h2 className="text-lg font-bold">Diário alimentar · últimos 14 dias</h2>
            {(diary ?? []).map((e) => (
              <article key={e.id} className="card-inner flex flex-col gap-2 p-3 sm:flex-row">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {e.photo_path && diaryUrls.get(e.photo_path) && <a href={diaryUrls.get(e.photo_path)} target="_blank" rel="noopener noreferrer" className="flex-none"><img src={diaryUrls.get(e.photo_path)} alt={`Foto do ${e.meal_name ?? 'prato'}`} className="h-32 w-full rounded-md object-cover sm:w-44" /></a>}
                <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                  <div className="flex justify-between text-sm"><b>{e.meal_name ?? 'Registro'}</b><span className="text-xs text-ink-muted">{date(e.day)} · {new Date(e.created_at).toLocaleTimeString('pt-BR', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit' })}</span></div>
                  {e.note && <p className="text-sm leading-5">{e.note}</p>}
                  <form action={A.commentDiary} className="mt-auto flex gap-2">
                    <Hidden id={p.id} /><input type="hidden" name="entry" value={e.id} />
                    <input name="comment" defaultValue={e.nutri_comment ?? ''} maxLength={500} placeholder="Comentar (o paciente vê no app)" className="field min-h-[38px] text-sm" />
                    <Submit variant="secondary" className="min-h-[38px] px-3 text-sm">{e.nutri_comment ? 'Atualizar' : 'Comentar'}</Submit>
                  </form>
                </div>
              </article>
            ))}
            {!diary?.length && <p className="text-sm text-ink-muted">Nenhum registro no diário nas últimas duas semanas.</p>}
          </section>
          <section className="card animate-rise flex flex-col gap-3">
            <h2 className="eyebrow">Água · 7 dias</h2>
            <div className="flex h-32 items-end gap-2">
              {waterDays.map((w) => (
                <div key={w.d} className="flex flex-1 flex-col items-center gap-1" title={`${(w.ml / 1000).toLocaleString('pt-BR')} L`}>
                  <div className="flex w-full flex-1 items-end"><div className="w-full rounded-t-[6px] rounded-b-[3px]" style={{ height: `${Math.min(100, (w.ml / waterGoal) * 100)}%`, background: w.ml >= waterGoal ? 'var(--success)' : 'var(--info)', minHeight: w.ml ? 4 : 0 }} /></div>
                  <span className="text-[11px] tabular-nums text-ink-muted">{date(w.d)}</span>
                </div>
              ))}
            </div>
            <p className="text-[13px] text-ink-muted">{waterDays.filter((w) => w.ml >= waterGoal).length} de 7 dias na meta</p>
            <form action={A.setWaterGoal} className="flex items-end gap-2 border-t border-surface-muted pt-3">
              <Hidden id={p.id} />
              <label className="flex flex-1 flex-col gap-1"><span className="text-[13px] font-semibold text-ink-muted">Meta diária (litros)</span>
                <input name="liters" inputMode="decimal" defaultValue={String(waterGoal / 1000).replace('.', ',')} className="field" /></label>
              <Submit variant="secondary">Salvar</Submit>
            </form>
          </section>
        </div>
      )}

      {tab === 'esporro' && (
        <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-5">
          <section className="card animate-rise flex flex-col gap-4 lg:col-span-3">
            <div className="flex items-center gap-2.5">
              <span className="flex h-10 w-10 items-center justify-center rounded-md bg-accent-soft text-accent"><Icon name="megaphone" /></span>
              <div><h2 className="text-lg font-bold">Esporro do nutri</h2><p className="text-[13px] text-ink-muted">Aquela cobrança carinhosa (ou nem tanto) para {first}.</p></div>
            </div>
            {sp.erro === 'corpo' && <p role="alert" className="text-sm font-semibold text-danger">Esporro bloqueado: cobre hábitos, não peso ou corpo.</p>}
            <EsporroForm action={A.sendEsporro} patientId={p.id} firstName={first} />
          </section>
          <section className="card animate-rise flex flex-col gap-2.5 lg:col-span-2">
            <div className="flex items-center justify-between"><h2 className="eyebrow">Esporros enviados</h2><span className="text-[13px] font-bold text-accent">{esps?.length ?? 0}</span></div>
            {esps?.map((e) => (
              <form key={e.id} action={A.deleteEsporro} className="card-inner flex items-start gap-2.5 p-3">
                <Hidden id={p.id} /><input type="hidden" name="esp" value={e.id} />
                <span className="flex-none rounded-sm bg-accent-soft px-1.5 py-0.5 text-[11px] font-bold uppercase tracking-[.04em] text-accent-ink">{TONE_LABEL[e.tone]}</span>
                <div className="min-w-0 flex-1"><p className="text-sm leading-5">{e.body}</p><p className="mt-0.5 text-xs text-ink-muted">{date(e.created_at)} · {e.read_at ? 'lido' : e.push ? 'enviado com notificação' : 'enviado'}</p></div>
                <TrashButton label="Apagar esporro" />
              </form>
            ))}
            {!esps?.length && <p className="text-sm text-ink-muted">Nenhum esporro por aqui. {first} está se comportando.</p>}
          </section>
        </div>
      )}

      <p className="flex items-center gap-2 text-xs text-ink-muted"><Icon name="shield" size={14} />Dados de saúde protegidos. Cada acesso e cada alteração neste prontuário ficam registrados.</p>
    </div>
  );
}
