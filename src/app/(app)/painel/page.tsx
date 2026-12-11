import Link from 'next/link';
import { getContext } from '@/lib/context';
import { Avatar } from '@/components/Avatar';
import { Icon } from '@/components/Icon';
import { Bar } from '@/components/ui';
import { date, dateLong } from '@/lib/format';
import type { Patient } from '@/lib/types';

export const dynamic = 'force-dynamic';

export default async function Painel({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const { q } = await searchParams;
  const { supabase, profile } = await getContext();
  const since = new Date(Date.now() - 6 * 864e5).toISOString().slice(0, 10);
  const monthStart = new Date(new Date().getFullYear(), new Date().getMonth(), 1).toISOString();

  let pq = supabase.from('patients').select('id, full_name, goal, avatar, created_at').is('archived_at', null).order('full_name');
  if (q) pq = pq.ilike('full_name', `%${q}%`);
  const [{ data: patients }, { data: evals }, { data: items }, { data: logs }, { count: espCount }, { data: forms }] = await Promise.all([
    pq.returns<Pick<Patient, 'id' | 'full_name' | 'goal' | 'avatar' | 'created_at'>[]>(),
    supabase.from('assessments').select('patient_id, assessed_on').is('deleted_at', null).order('assessed_on', { ascending: false }),
    supabase.from('checklist_items').select('patient_id').eq('active', true),
    supabase.from('checklist_logs').select('patient_id').gte('day', since),
    supabase.from('esporros').select('id', { count: 'exact', head: true }).is('deleted_at', null).gte('created_at', monthStart),
    supabase.from('form_requests').select('patient_id, answered_at, sent_at').order('sent_at', { ascending: false }),
  ]);

  const lastEval = new Map<string, string>();
  (evals ?? []).forEach((e) => { if (!lastEval.has(e.patient_id)) lastEval.set(e.patient_id, e.assessed_on); });
  const itemCount = new Map<string, number>();
  (items ?? []).forEach((i) => itemCount.set(i.patient_id, (itemCount.get(i.patient_id) ?? 0) + 1));
  const logCount = new Map<string, number>();
  (logs ?? []).forEach((l) => logCount.set(l.patient_id, (logCount.get(l.patient_id) ?? 0) + 1));
  const adherence = (id: string) => { const n = itemCount.get(id); return n ? ((logCount.get(id) ?? 0) / (n * 7)) * 100 : null; };
  const rows = (patients ?? []).map((p) => ({ ...p, last: lastEval.get(p.id) ?? null, adh: adherence(p.id) }));
  const withAdh = rows.filter((r) => r.adh != null);
  const avgAdh = withAdh.length ? withAdh.reduce((s, r) => s + (r.adh ?? 0), 0) / withAdh.length : null;
  const pendingForms = (forms ?? []).filter((f) => !f.answered_at).length;
  const answeredForms = (forms ?? []).filter((f) => f.answered_at && new Date(f.answered_at) > new Date(Date.now() - 7 * 864e5)).length;
  const stale = rows.filter((r) => !r.last || new Date(r.last) < new Date(Date.now() - 45 * 864e5));

  const kpis = [
    { label: 'Pacientes ativos', value: rows.length, sub: q ? `filtrados por "${q}"` : 'no consultório' },
    { label: 'Adesão média (7 dias)', value: avgAdh == null ? '—' : `${Math.round(avgAdh)} %`, sub: 'checklist dos pacientes' },
    { label: 'Pré-consultas', value: answeredForms, sub: `${pendingForms} aguardando resposta` },
    { label: 'Esporros no mês', value: espCount ?? 0, sub: 'cobranças enviadas' },
  ];

  return (
    <div className="flex flex-col gap-5">
      <div className="animate-rise flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Bom dia, {profile.full_name.split(' ')[0]}</h1>
          <p className="text-[13px] first-letter:uppercase text-ink-muted">{dateLong(new Date().toISOString())}</p>
        </div>
        <form className="flex min-h-[44px] min-w-[260px] items-center gap-2 rounded-md border border-border-strong bg-surface px-3 text-ink-muted">
          <Icon name="search" size={18} />
          <input id="busca" name="q" defaultValue={q} aria-label="Buscar paciente" placeholder="Buscar paciente" className="flex-1 bg-transparent text-[15px] text-ink outline-none" />
          <kbd className="rounded-sm border border-b-2 border-border bg-bg px-1.5 text-[11px] font-semibold">/</kbd>
        </form>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {kpis.map((k, i) => (
          <div key={k.label} className="card lift animate-rise flex flex-col gap-2" style={{ animationDelay: `${60 + i * 40}ms` }}>
            <div className="eyebrow">{k.label}</div>
            <div className="text-[28px] font-bold leading-8 tabular-nums">{k.value}</div>
            <div className="text-[13px] text-ink-muted">{k.sub}</div>
          </div>
        ))}
      </div>

      {stale.length > 0 && (
        <div className="card animate-rise flex flex-col gap-2.5">
          <div className="eyebrow">Precisa de atenção · sem avaliação há mais de 45 dias</div>
          <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
            {stale.slice(0, 4).map((p) => (
              <Link key={p.id} href={`/pacientes/${p.id}`} className="card-inner flex items-center gap-2.5 p-2.5 transition hover:translate-x-0.5 hover:bg-surface-muted">
                <Avatar size={36} seed={p.id} palette={p.avatar?.palette} hair={p.avatar?.hair} label={`Avatar de ${p.full_name}`} />
                <div className="min-w-0 flex-1"><div className="text-sm font-semibold">{p.full_name}</div><div className="text-[13px] text-ink-muted">Última avaliação: {date(p.last)}</div></div>
                <span className="text-[13px] font-semibold text-primary">Abrir</span>
              </Link>
            ))}
          </div>
        </div>
      )}

      <div className="card animate-rise overflow-x-auto p-0">
        <table className="w-full min-w-[720px] border-separate border-spacing-0 text-[15px]">
          <thead>
            <tr className="text-left text-xs font-semibold uppercase tracking-[.04em] text-ink-muted">
              <th scope="col" className="w-[34%] border-b border-surface-muted bg-bg px-4 py-3">Paciente</th>
              <th scope="col" className="w-[24%] border-b border-surface-muted bg-bg px-4 py-3">Objetivo</th>
              <th scope="col" className="w-[16%] border-b border-surface-muted bg-bg px-4 py-3">Última avaliação</th>
              <th scope="col" className="w-[26%] border-b border-surface-muted bg-bg px-4 py-3">Adesão 7 dias</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((p) => (
              <tr key={p.id} className="group">
                <th scope="row" className="border-b border-surface-muted px-4 py-2.5 text-left font-semibold group-hover:bg-bg">
                  <Link href={`/pacientes/${p.id}`} className="flex items-center gap-3">
                    <Avatar size={34} seed={p.id} palette={p.avatar?.palette} hair={p.avatar?.hair} label={`Avatar de ${p.full_name}`} />{p.full_name}
                  </Link>
                </th>
                <td className="border-b border-surface-muted px-4 py-2.5 group-hover:bg-bg">{p.goal ?? '—'}</td>
                <td className="border-b border-surface-muted px-4 py-2.5 tabular-nums group-hover:bg-bg">{date(p.last)}</td>
                <td className="border-b border-surface-muted px-4 py-2.5 group-hover:bg-bg">
                  {p.adh == null ? <span className="text-ink-muted">sem checklist</span> : <Bar pct={p.adh} color={p.adh < 50 ? 'var(--warning)' : 'var(--primary)'} />}
                </td>
              </tr>
            ))}
            {rows.length === 0 && (
              <tr><td colSpan={4} className="px-4 py-10 text-center text-ink-muted">
                {q ? 'Nenhum paciente com esse nome.' : <>Nenhum paciente ainda. <Link href="/pacientes/novo" className="font-semibold text-primary">Cadastre o primeiro</Link>.</>}
              </td></tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
