'use client';
import { useState, useTransition } from 'react';
import { Icon } from '@/components/Icon';
import { respondAppointment } from '../actions';

const KIND = { primeira: 'Primeira consulta', retorno: 'Retorno', online: 'Consulta online', bioimpedancia: 'Bioimpedância' } as const;

export function NextAppointment({ id, when, kind, location, status: initial }: { id: string; when: string; kind: keyof typeof KIND; location: string | null; status: string }) {
  const [status, setStatus] = useState(initial);
  const [pending, start] = useTransition();
  const act = (confirm: boolean) => start(async () => { const r = await respondAppointment(id, confirm); if (r.status) setStatus(r.status); });
  return (
    <section className="card lift animate-rise flex flex-col gap-2.5">
      <div className="flex items-center gap-3">
        <span className="flex h-10 w-10 flex-none items-center justify-center rounded-md bg-primary-soft text-primary-ink"><Icon name="calendar" /></span>
        <div className="flex-1">
          <div className="eyebrow">Próxima consulta</div>
          <div className="font-bold first-letter:uppercase">{when}</div>
          <div className="text-[13px] text-ink-muted">{KIND[kind]}{location ? ` · ${location}` : ''}</div>
        </div>
      </div>
      {status === 'agendada' && (
        <div className="flex gap-2">
          <button disabled={pending} onClick={() => act(true)} className="tap min-h-[44px] flex-1 rounded-md border border-primary bg-primary font-semibold text-on-primary">Confirmar presença</button>
          <button disabled={pending} onClick={() => act(false)} className="tap min-h-[44px] rounded-md border border-border bg-surface px-3 font-semibold">Não poderei ir</button>
        </div>
      )}
      {status === 'confirmada' && <p className="text-sm font-semibold text-success">Presença confirmada. <button onClick={() => act(false)} className="ml-1 font-semibold text-ink-muted underline">Não poderei ir</button></p>}
      {status === 'cancelada' && <p className="text-sm font-semibold text-warning">Você avisou que não vai. Combine uma nova data pelo chat.</p>}
    </section>
  );
}
