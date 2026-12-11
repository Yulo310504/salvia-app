import Link from 'next/link';
import { getContext } from '@/lib/context';
import { Avatar } from '@/components/Avatar';
import type { Patient } from '@/lib/types';

export const dynamic = 'force-dynamic';

export default async function Mensagens() {
  const { supabase, user } = await getContext();
  const [{ data: msgs }, { data: patients }] = await Promise.all([
    supabase.from('messages').select('patient_id, sender_id, body, created_at, read_at').order('created_at', { ascending: false }).limit(1000),
    supabase.from('patients').select('id, full_name, avatar, user_id').is('archived_at', null).returns<Pick<Patient, 'id' | 'full_name' | 'avatar' | 'user_id'>[]>(),
  ]);
  const byPatient = new Map<string, { last: NonNullable<typeof msgs>[number]; unread: number }>();
  (msgs ?? []).forEach((m) => {
    const e = byPatient.get(m.patient_id) ?? { last: m, unread: 0 };
    if (m.sender_id !== user.id && !m.read_at) e.unread++;
    byPatient.set(m.patient_id, e);
  });
  const rows = (patients ?? []).filter((p) => byPatient.has(p.id))
    .sort((a, b) => byPatient.get(b.id)!.last.created_at.localeCompare(byPatient.get(a.id)!.last.created_at));
  const without = (patients ?? []).filter((p) => !byPatient.has(p.id) && p.user_id);

  return (
    <div className="flex max-w-[860px] flex-col gap-5">
      <h1 className="text-2xl font-bold tracking-tight">Mensagens</h1>
      <section className="card flex flex-col p-0">
        {rows.map((p) => {
          const e = byPatient.get(p.id)!;
          return (
            <Link key={p.id} href={`/mensagens/${p.id}`} className="flex items-center gap-3 border-b border-surface-muted px-4 py-3 last:border-b-0 hover:bg-bg">
              <Avatar size={40} seed={p.id} palette={p.avatar?.palette} hair={p.avatar?.hair} label={`Avatar de ${p.full_name}`} />
              <div className="min-w-0 flex-1">
                <div className="font-semibold">{p.full_name}</div>
                <div className={`truncate text-sm ${e.unread ? 'font-semibold text-ink' : 'text-ink-muted'}`}>{e.last.sender_id === user.id ? 'Você: ' : ''}{e.last.body}</div>
              </div>
              {e.unread > 0 && <span className="rounded-full bg-primary px-2 py-0.5 text-xs font-bold text-on-primary">{e.unread}</span>}
            </Link>
          );
        })}
        {rows.length === 0 && <p className="px-4 py-8 text-center text-ink-muted">Nenhuma conversa ainda.</p>}
      </section>
      {without.length > 0 && (
        <section className="card flex flex-col gap-2">
          <div className="eyebrow">Iniciar conversa</div>
          <div className="flex flex-wrap gap-2">
            {without.map((p) => <Link key={p.id} href={`/mensagens/${p.id}`} className="tap rounded-full border border-border px-3 py-1.5 text-sm font-semibold">{p.full_name}</Link>)}
          </div>
        </section>
      )}
    </div>
  );
}
