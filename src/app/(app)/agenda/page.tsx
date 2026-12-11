import Link from 'next/link';
import { getContext } from '@/lib/context';
import { Avatar } from '@/components/Avatar';
import { Icon } from '@/components/Icon';
import { Submit } from '@/components/ui';
import { todaySP } from '@/lib/time';
import type { Patient } from '@/lib/types';
import { createAppointment, deleteAppointment, setAppointmentStatus } from './actions';

export const dynamic = 'force-dynamic';

const TZ = 'America/Sao_Paulo';
const KIND = { primeira: 'Primeira consulta', retorno: 'Retorno', online: 'Online', bioimpedancia: 'Bioimpedância' } as const;
const STATUS = {
  agendada: ['Aguardando confirmação', 'bg-surface-muted text-ink-muted'],
  confirmada: ['Confirmada', 'bg-primary-soft text-primary-ink'],
  cancelada: ['Paciente não vai', 'bg-accent-soft text-accent-ink'],
  realizada: ['Realizada', 'bg-surface-muted text-ink-muted'],
} as const;
type Appt = { id: string; starts_at: string; duration_min: number; kind: keyof typeof KIND; location: string | null; status: keyof typeof STATUS; patient: Pick<Patient, 'id' | 'full_name' | 'avatar'> };

export default async function Agenda({ searchParams }: { searchParams: Promise<{ ok?: string; erro?: string; paciente?: string }> }) {
  const sp = await searchParams;
  const { supabase } = await getContext();
  const from = new Date(Date.now() - 7 * 864e5).toISOString(), to = new Date(Date.now() + 60 * 864e5).toISOString();
  const [{ data: appts }, { data: patients }] = await Promise.all([
    supabase.from('appointments').select('id, starts_at, duration_min, kind, location, status, patient:patients(id, full_name, avatar)')
      .gte('starts_at', from).lte('starts_at', to).order('starts_at').returns<Appt[]>(),
    supabase.from('patients').select('id, full_name').is('archived_at', null).order('full_name'),
  ]);
  const dayKey = (iso: string) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date(iso));
  const groups = new Map<string, Appt[]>();
  (appts ?? []).forEach((a) => groups.set(dayKey(a.starts_at), [...(groups.get(dayKey(a.starts_at)) ?? []), a]));
  const today = todaySP();
  const label = (d: string) => (d === today ? 'Hoje · ' : '') + new Date(d + 'T12:00').toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: 'long' });
  const hm = (iso: string) => new Intl.DateTimeFormat('pt-BR', { timeZone: TZ, hour: '2-digit', minute: '2-digit' }).format(new Date(iso));

  return (
    <div className="flex flex-wrap items-start gap-5">
      <div className="flex min-w-0 flex-[999_1_560px] flex-col gap-4">
        <h1 className="text-2xl font-bold tracking-tight">Agenda</h1>
        {sp.ok && <p role="status" className="text-sm font-semibold text-success">Consulta marcada. O paciente recebe um aviso para confirmar.</p>}
        {[...groups.entries()].map(([d, list]) => (
          <section key={d} className={`flex flex-col gap-2 ${d < today ? 'opacity-70' : ''}`}>
            <h2 className={`eyebrow first-letter:uppercase ${d === today ? '!text-primary' : ''}`}>{label(d)}</h2>
            {list.map((a) => (
              <article key={a.id} className="card lift flex flex-wrap items-center gap-3 p-3">
                <div className="w-14 text-center"><div className="text-lg font-bold tabular-nums text-primary">{hm(a.starts_at)}</div><div className="text-xs text-ink-muted">{a.duration_min} min</div></div>
                <Avatar size={40} seed={a.patient.id} palette={a.patient.avatar?.palette} hair={a.patient.avatar?.hair} label={`Avatar de ${a.patient.full_name}`} />
                <div className="min-w-0 flex-1">
                  <Link href={`/pacientes/${a.patient.id}`} className="font-semibold hover:underline">{a.patient.full_name}</Link>
                  <div className="text-[13px] text-ink-muted">{KIND[a.kind]}{a.location ? ` · ${a.location}` : ''}</div>
                </div>
                <span className={`rounded-sm px-2 py-0.5 text-xs font-bold ${STATUS[a.status][1]}`}>{STATUS[a.status][0]}</span>
                <div className="flex gap-1">
                  {a.status !== 'realizada' && <form action={setAppointmentStatus}><input type="hidden" name="id" value={a.id} /><input type="hidden" name="status" value="realizada" /><button className="tap min-h-[36px] rounded-[8px] border border-border px-2.5 text-[13px] font-semibold">Realizada</button></form>}
                  <form action={deleteAppointment}><input type="hidden" name="id" value={a.id} /><button aria-label={`Excluir consulta de ${a.patient.full_name}`} className="tap flex h-9 w-9 items-center justify-center rounded-[8px] text-danger"><Icon name="trash" size={18} /></button></form>
                </div>
              </article>
            ))}
          </section>
        ))}
        {!appts?.length && <p className="card text-ink-muted">Nenhuma consulta nos próximos 60 dias.</p>}
      </div>

      <form action={createAppointment} className="card flex min-w-0 flex-[1_1_320px] flex-col gap-3 md:sticky md:top-6 md:max-w-[380px]">
        <h2 className="text-lg font-bold">Nova consulta</h2>
        <label className="flex flex-col gap-1"><span className="text-[13px] font-semibold text-ink-muted">Paciente</span>
          <select name="patient" required defaultValue={sp.paciente ?? ''} className="field">
            <option value="" disabled>Escolha</option>
            {(patients ?? []).map((p) => <option key={p.id} value={p.id}>{p.full_name}</option>)}
          </select></label>
        <div className="grid grid-cols-2 gap-2">
          <label className="flex flex-col gap-1"><span className="text-[13px] font-semibold text-ink-muted">Data</span><input type="date" name="date" required min={today} className="field" /></label>
          <label className="flex flex-col gap-1"><span className="text-[13px] font-semibold text-ink-muted">Horário</span><input type="time" name="time" required step={900} className="field" /></label>
          <label className="flex flex-col gap-1"><span className="text-[13px] font-semibold text-ink-muted">Duração</span>
            <select name="duration" defaultValue="60" className="field"><option value="30">30 min</option><option value="45">45 min</option><option value="60">1 hora</option><option value="90">1h30</option></select></label>
          <label className="flex flex-col gap-1"><span className="text-[13px] font-semibold text-ink-muted">Tipo</span>
            <select name="kind" defaultValue="retorno" className="field">{Object.entries(KIND).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
        </div>
        <label className="flex flex-col gap-1"><span className="text-[13px] font-semibold text-ink-muted">Local ou link</span><input name="location" maxLength={120} placeholder="Consultório ou link da chamada" className="field" /></label>
        <label className="flex flex-col gap-1"><span className="text-[13px] font-semibold text-ink-muted">Observações</span><textarea name="notes" maxLength={500} rows={2} className="field py-2.5" /></label>
        {sp.erro && <p role="alert" className="text-sm font-semibold text-danger">Preencha paciente, data e horário.</p>}
        <Submit>Marcar consulta</Submit>
        <p className="text-xs text-ink-muted">Horário de Brasília. O paciente recebe um aviso e um lembrete na véspera.</p>
      </form>
    </div>
  );
}
