'use client';
import { useState, useTransition } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';
import { Icon } from '@/components/Icon';

const TONE = { leve: 'Leve', firme: 'Firme', sem_filtro: 'Sem filtro' } as const;

export function EsporroCard({ id, tone, body, when, nutriName, avatar }: {
  id: string; tone: keyof typeof TONE; body: string; when: string; nutriName: string; avatar: React.ReactNode;
}) {
  const [state, setState] = useState<'new' | 'ack' | 'hidden'>('new');
  if (state === 'hidden') return null;
  if (state === 'ack') return (
    <div role="status" className="animate-rise flex items-center gap-2.5 rounded-md bg-primary-soft px-3 py-2.5 text-sm font-semibold text-primary-ink">
      <Icon name="check" size={18} /><span className="flex-1">Esporro recebido. {nutriName.split(' ')[0]} vai ver que você leu.</span>
      <button onClick={() => setState('hidden')} aria-label="Fechar aviso" className="h-8 w-8 text-lg">×</button>
    </div>
  );
  return (
    <section role="status" className="animate-rise flex flex-col gap-2.5 rounded-lg border-[1.5px] border-accent bg-surface p-3.5 shadow-card">
      <div className="flex items-center gap-2.5">
        <span className="flex h-9 w-9 flex-none items-center justify-center rounded-[10px] bg-accent-soft text-accent"><Icon name="megaphone" /></span>
        <div className="flex-1"><div className="font-bold">Esporro do nutri</div><div className="text-xs text-ink-muted">{nutriName} · {when}</div></div>
        <span className="rounded-sm bg-accent-soft px-1.5 py-0.5 text-[11px] font-bold uppercase tracking-[.04em] text-accent-ink">{TONE[tone]}</span>
      </div>
      <div className="flex items-start gap-2.5">{avatar}<p className="flex-1 rounded-[4px_14px_14px_14px] bg-accent-soft px-3 py-2.5 text-[15px] leading-[22px]">{body}</p></div>
      <div className="flex gap-2">
        <button onClick={async () => { setState('ack'); await createClient().from('esporros').update({ read_at: new Date().toISOString() }).eq('id', id); }}
          className="tap min-h-[44px] flex-1 rounded-md border border-accent bg-accent font-bold text-white">Bora, entendi!</button>
        <Link href="/paciente/chat" className="tap flex min-h-[44px] items-center rounded-md border border-border bg-surface px-4 font-semibold">Responder</Link>
      </div>
    </section>
  );
}

export function Checklist({ items, day, patientId, tenantId }: {
  items: { id: string; label: string; xp: number; done: boolean }[]; day: string; patientId: string; tenantId: string;
}) {
  const router = useRouter();
  const [done, setDone] = useState(() => new Set(items.filter((i) => i.done).map((i) => i.id)));
  const [, start] = useTransition();
  async function toggle(id: string) {
    const supabase = createClient();
    const next = new Set(done);
    if (done.has(id)) {
      next.delete(id); setDone(next);
      await supabase.from('checklist_logs').delete().eq('item_id', id).eq('day', day);
    } else {
      next.add(id); setDone(next);
      await supabase.from('checklist_logs').insert({ tenant_id: tenantId, item_id: id, patient_id: patientId, day });
    }
    start(() => router.refresh());
  }
  return (
    <section className="flex flex-col gap-2">
      <div className="flex items-baseline justify-between"><h2 className="text-xl font-semibold">Checklist de hoje</h2><span className="text-[13px] tabular-nums text-ink-muted">{done.size} de {items.length}</span></div>
      <div className="overflow-hidden rounded-lg border border-surface-muted bg-surface">
        {items.map((i, idx) => {
          const on = done.has(i.id);
          return (
            <button key={i.id} onClick={() => toggle(i.id)} role="checkbox" aria-checked={on}
              className={`flex min-h-[52px] w-full items-center gap-3 px-4 text-left transition-colors hover:bg-bg ${idx ? 'border-t border-surface-muted' : ''}`}>
              <span className={`flex h-6 w-6 flex-none items-center justify-center rounded-full transition-colors ${on ? 'bg-primary text-on-primary' : 'border-[1.5px] border-border-strong'}`}>
                {on && <Icon name="check" size={14} stroke={3} />}
              </span>
              <span className={`flex-1 text-[15px] ${on ? 'text-ink-muted line-through' : ''}`}>{i.label}</span>
              <span className="rounded-sm bg-accent-soft px-2 py-0.5 text-[13px] font-semibold text-accent-ink">+{i.xp} XP</span>
            </button>
          );
        })}
        {items.length === 0 && <p className="px-4 py-4 text-sm text-ink-muted">Seu nutricionista ainda não montou o checklist.</p>}
      </div>
    </section>
  );
}
