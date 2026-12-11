'use client';
import { useState } from 'react';

type Row = { date: string; weight: number | null; fat: number | null; muscle: number | null; waist: number | null };
const SERIES = [
  { key: 'weight', label: 'Peso', unit: 'kg' },
  { key: 'fat', label: 'Gordura', unit: '%' },
  { key: 'muscle', label: 'Músculo', unit: 'kg' },
  { key: 'waist', label: 'Cintura', unit: 'cm' },
] as const;
const f1 = (v: number) => v.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const dm = (d: string) => new Date(d + 'T12:00').toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });

export function EvolutionChart({ rows }: { rows: Row[] }) {
  const available = SERIES.filter((s) => rows.some((r) => r[s.key] != null));
  const [key, setKey] = useState<(typeof SERIES)[number]['key']>(available[0]?.key ?? 'weight');
  const s = SERIES.find((x) => x.key === key)!;
  const pts = rows.filter((r) => r[key] != null).map((r) => ({ d: r.date, v: r[key] as number }));
  const lo = Math.min(...pts.map((p) => p.v)), hi = Math.max(...pts.map((p) => p.v));
  const pad = (hi - lo) * 0.2 || 1;
  const W = 340, H = 160;
  const x = (i: number) => (pts.length === 1 ? W / 2 : 12 + (i * (W - 24)) / (pts.length - 1));
  const y = (v: number) => 12 + (1 - (v - (lo - pad)) / (hi + pad - (lo - pad))) * (H - 24);
  const first = pts[0], last = pts.at(-1);
  const delta = first && last ? last.v - first.v : 0;

  return (
    <>
      <div role="tablist" className="grid grid-cols-4 gap-1 rounded-md bg-surface-muted p-1">
        {available.map((t) => (
          <button key={t.key} role="tab" aria-selected={key === t.key} onClick={() => setKey(t.key)}
            className={`min-h-[40px] rounded-[8px] text-[13px] font-semibold transition-colors ${key === t.key ? 'bg-surface text-ink shadow-card' : 'text-ink-muted'}`}>{t.label}</button>
        ))}
      </div>
      <section className="card animate-rise">
        <div className="eyebrow">{s.label}</div>
        {last && <div className="mt-1 text-[28px] font-bold tabular-nums">{f1(last.v)}<span className="text-[15px] font-semibold text-ink-muted"> {s.unit}</span></div>}
        {pts.length > 1 && <div className="text-[13px] font-semibold text-ink-muted">{delta > 0 ? '+' : ''}{f1(delta)} {s.unit} desde {dm(first!.d)}</div>}
        <svg viewBox={`0 0 ${W} ${H}`} className="mt-3 w-full" role="img" aria-label={`${s.label} de ${dm(first!.d)} a ${dm(last!.d)}`}>
          <polyline points={pts.map((p, i) => `${x(i)},${y(p.v)}`).join(' ')} fill="none" stroke="var(--primary)" strokeWidth={2.5} strokeLinejoin="round" strokeLinecap="round" />
          {pts.map((p, i) => <circle key={p.d} cx={x(i)} cy={y(p.v)} r={i === pts.length - 1 ? 5 : 3} fill="var(--primary)" stroke="var(--surface)" strokeWidth={2} />)}
        </svg>
        <div className="mt-1 flex justify-between text-xs tabular-nums text-ink-muted">{pts.map((p) => <span key={p.d}>{dm(p.d)}</span>)}</div>
      </section>
      <section className="card">
        <div className="eyebrow mb-2">Avaliações</div>
        <ul>
          {[...rows].reverse().map((r) => (
            <li key={r.date} className="flex justify-between gap-4 border-t border-surface-muted py-2 text-sm tabular-nums first:border-t-0">
              <span className="font-semibold">{dm(r.date)}</span>
              <span className="text-right text-ink-muted">{[r.weight != null && `${f1(r.weight)} kg`, r.fat != null && `${f1(r.fat)} % gordura`, r.muscle != null && `${f1(r.muscle)} kg músculo`].filter(Boolean).join(' · ')}</span>
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}
