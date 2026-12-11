'use client';

import { useEffect, useState } from 'react';
import { Icon } from '@/components/Icon';
import { num } from '@/lib/format';
import { BASIS_LABEL, equivalentGrams, type Basis, type Food, type Item, type Measure, type Sub } from '@/lib/diet';
import * as act from './actions';

const fmt0 = (v: number) => Math.round(v).toLocaleString('pt-BR');
const qtyStr = (q: number) => (Number.isInteger(q) ? String(q) : q.toLocaleString('pt-BR'));

/** Escolha de medida caseira: "2 × concha (172 g)". As gramas continuam sendo a referência do cálculo. */
export function MeasurePanel({ item, cached, onApply, onCached }: {
  item: Item; cached: Measure[] | undefined;
  onApply: (grams: number, label: string | null) => void; onCached: (foodId: string, list: Measure[]) => void;
}) {
  const [list, setList] = useState<Measure[]>(cached ?? []);
  const [sel, setSel] = useState<string | null>(null);
  const [qty, setQty] = useState(1);
  const [newLabel, setNewLabel] = useState('');
  const [newGrams, setNewGrams] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    act.getMeasures(item.food.id).then((r) => { if (alive) { setList(r); onCached(item.food.id, r); if (r[0]) setSel((s) => s ?? r[0].id); } });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [item.food.id]);

  const m = list.find((x) => x.id === sel);
  const grams = m ? Math.round(m.grams * qty * 10) / 10 : null;

  async function create() {
    const g = Number(newGrams.replace(',', '.'));
    if (!newLabel.trim() || !isFinite(g) || g <= 0) return;
    setBusy(true);
    const row = await act.createMeasure(item.food.id, newLabel, g);
    setBusy(false);
    if (row) { const next = [...list, row].sort((a, b) => a.grams - b.grams); setList(next); onCached(item.food.id, next); setSel(row.id); setNewLabel(''); setNewGrams(''); }
  }

  return (
    <div className="flex flex-col gap-3 rounded-md border border-surface-muted bg-surface p-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-[13px] font-semibold">Medida caseira de {item.food.name}</span>
        {item.household_label && <span className="rounded-sm bg-primary-soft px-1.5 py-0.5 text-xs font-semibold text-primary-ink">Atual: {item.household_label}</span>}
      </div>
      {list.length > 0 ? (
        <div className="flex flex-wrap items-center gap-2">
          {list.map((x) => (
            <button type="button" key={x.id} onClick={() => setSel(x.id)} aria-pressed={sel === x.id}
              className={`tap min-h-[36px] rounded-full px-3 text-[13px] font-semibold ${sel === x.id ? 'border-2 border-primary bg-primary-soft text-primary-ink' : 'border border-border bg-surface'}`}>
              {x.label} · {num(x.grams, 0)} g
            </button>
          ))}
        </div>
      ) : <p className="text-[13px] text-ink-muted">Nenhuma medida cadastrada para este alimento. Crie a primeira abaixo.</p>}
      {m && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[13px] text-ink-muted">Quantidade</span>
          <button type="button" onClick={() => setQty((q) => Math.max(0.5, q - 0.5))} aria-label="Menos meia medida" className="tap h-9 w-9 rounded-[10px] border border-border bg-surface">−</button>
          <span className="w-10 text-center font-bold tabular-nums">{qtyStr(qty)}</span>
          <button type="button" onClick={() => setQty((q) => Math.min(20, q + 0.5))} aria-label="Mais meia medida" className="tap h-9 w-9 rounded-[10px] border border-border bg-surface">+</button>
          <span className="text-[13px] tabular-nums">= <b>{num(grams, 0)} g</b></span>
          <button type="button" onClick={() => grams && onApply(grams, `${qtyStr(qty)} × ${m.label}`)} className="tap ml-auto min-h-[38px] rounded-md border border-primary bg-primary px-3 text-sm font-semibold text-on-primary">Aplicar</button>
        </div>
      )}
      <div className="flex flex-wrap items-end gap-2 border-t border-surface-muted pt-3">
        <label className="flex min-w-[140px] flex-1 flex-col gap-1"><span className="text-xs font-semibold text-ink-muted">Nova medida</span>
          <input className="field min-h-[38px]" placeholder="concha, colher de sopa, unidade média" value={newLabel} onChange={(e) => setNewLabel(e.target.value)} maxLength={40} /></label>
        <label className="flex w-24 flex-col gap-1"><span className="text-xs font-semibold text-ink-muted">Gramas</span>
          <input className="field min-h-[38px]" inputMode="decimal" value={newGrams} onChange={(e) => setNewGrams(e.target.value)} /></label>
        <button type="button" disabled={busy} onClick={create} className="tap min-h-[38px] rounded-md border border-border bg-surface px-3 text-sm font-semibold text-primary">Salvar medida</button>
        {item.household_label && <button type="button" onClick={() => onApply(item.grams, null)} className="tap min-h-[38px] px-2 text-sm font-semibold text-ink-muted">Usar só gramas</button>}
      </div>
      <p className="text-xs text-ink-muted">As medidas ficam salvas no seu consultório e aparecem para qualquer paciente.</p>
    </div>
  );
}

/** Substituições do item: equivalência automática por calorias, carboidrato, proteína ou gordura. */
export function SubsPanel({ item, onAdd, onChange, onRemove }: {
  item: Item;
  onAdd: (food: Food, grams: number, basis: Basis) => void;
  onChange: (sub: Sub, grams: number, basis?: Basis) => void;
  onRemove: (sub: Sub) => void;
}) {
  const [basis, setBasis] = useState<Basis>(item.subs[0]?.basis ?? (item.food.carbs_g && item.food.carbs_g > (item.food.protein_g ?? 0) ? 'carbs' : 'kcal'));
  const [suggest, setSuggest] = useState<Food[]>([]);
  const [q, setQ] = useState('');
  const [results, setResults] = useState<Food[]>([]);
  const orig = item.food;
  const origKcal = orig.kcal == null ? null : (orig.kcal * item.grams) / 100;

  useEffect(() => { act.suggestSubstitutes(orig.id).then(setSuggest); }, [orig.id]);
  useEffect(() => {
    if (q.trim().length < 2) { setResults([]); return; }
    const t = setTimeout(() => act.searchFoods(q).then(setResults), 250);
    return () => clearTimeout(t);
  }, [q]);

  const already = new Set([orig.id, ...item.subs.map((s) => s.food.id)]);
  const add = (f: Food) => {
    const g = equivalentGrams(orig, item.grams, f, basis) ?? equivalentGrams(orig, item.grams, f, 'kcal') ?? 100;
    onAdd(f, g, basis);
    setQ('');
  };
  const changeBasis = (b: Basis) => {
    setBasis(b);
    item.subs.forEach((s) => { const g = equivalentGrams(orig, item.grams, s.food, b); if (g) onChange(s, g, b); });
  };

  return (
    <div className="flex flex-col gap-3 rounded-md border border-surface-muted bg-surface p-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-[13px] font-semibold">Substituições de {item.grams.toLocaleString('pt-BR')} g de {orig.name}</span>
        <label className="ml-auto flex items-center gap-1.5 text-[13px] text-ink-muted">Equivaler por
          <select value={basis} onChange={(e) => changeBasis(e.target.value as Basis)} className="min-h-[34px] rounded-[8px] border border-border-strong bg-surface px-2 text-[13px] text-ink">
            {(Object.keys(BASIS_LABEL) as Basis[]).map((b) => <option key={b} value={b}>{BASIS_LABEL[b]}</option>)}
          </select>
        </label>
      </div>

      {item.subs.map((s) => {
        const k = s.grams / 100;
        const kcal = s.food.kcal == null ? null : s.food.kcal * k;
        const d = kcal != null && origKcal != null ? kcal - origKcal : null;
        return (
          <div key={s.id} className="card-inner flex flex-wrap items-center gap-2 px-3 py-2">
            <Icon name="check" size={16} className="text-primary" />
            <span className="min-w-[160px] flex-1 text-sm font-semibold">{s.food.name}</span>
            <label className="flex items-center gap-1 text-sm font-bold tabular-nums">
              <input aria-label={`Gramas de ${s.food.name}`} inputMode="decimal" defaultValue={String(s.grams).replace('.', ',')} key={s.grams}
                onBlur={(e) => { const v = Number(e.target.value.replace(',', '.')); if (isFinite(v) && v > 0 && v !== s.grams) onChange(s, v); }}
                className="w-14 rounded-sm border border-border bg-surface px-1 text-center" />g
            </label>
            <span className="w-[210px] text-right text-xs tabular-nums text-ink-muted">
              {kcal == null ? 'sem kcal na TACO' : `${fmt0(kcal)} kcal`} · P {num((s.food.protein_g ?? 0) * k)} · C {num((s.food.carbs_g ?? 0) * k)} · G {num((s.food.fat_g ?? 0) * k)}
              {d != null && Math.abs(d) >= 15 && <b className="ml-1 text-warning">({d > 0 ? '+' : ''}{fmt0(d)} kcal)</b>}
            </span>
            <button type="button" onClick={() => onRemove(s)} aria-label={`Remover substituição ${s.food.name}`} className="tap flex h-8 w-8 items-center justify-center rounded-[8px] text-danger"><Icon name="trash" size={16} /></button>
          </div>
        );
      })}
      {item.subs.length === 0 && <p className="text-[13px] text-ink-muted">Nenhuma substituição ainda. O paciente verá as opções no app.</p>}

      {suggest.filter((f) => !already.has(f.id)).length > 0 && (
        <div className="flex flex-col gap-1.5">
          <span className="text-xs font-semibold text-ink-muted">Sugestões do mesmo grupo, com macros parecidos</span>
          <div className="flex flex-wrap gap-1.5">
            {suggest.filter((f) => !already.has(f.id)).map((f) => (
              <button type="button" key={f.id} onClick={() => add(f)} className="tap min-h-[34px] rounded-full border border-border bg-surface px-3 text-[13px] font-semibold">+ {f.name}</button>
            ))}
          </div>
        </div>
      )}
      <label className="flex min-h-[40px] items-center gap-2 rounded-md border border-border-strong bg-surface px-3 text-ink-muted">
        <Icon name="search" size={16} />
        <input aria-label="Buscar substituto" placeholder="Buscar outro substituto" value={q} onChange={(e) => setQ(e.target.value)} className="flex-1 bg-transparent text-sm text-ink outline-none" />
      </label>
      {results.filter((f) => !already.has(f.id)).slice(0, 6).map((f) => (
        <button type="button" key={f.id} onClick={() => add(f)} className="card-inner flex items-center justify-between px-3 py-2 text-left text-sm transition hover:translate-x-0.5">
          <span className="font-semibold">{f.name}</span>
          <span className="text-xs text-ink-muted">{(() => { const g = equivalentGrams(orig, item.grams, f, basis); return g ? `≈ ${g} g` : 'sem dado para equivaler'; })()}</span>
        </button>
      ))}
    </div>
  );
}
