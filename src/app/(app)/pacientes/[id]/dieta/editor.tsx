'use client';

import Link from 'next/link';
import { Fragment, useEffect, useMemo, useRef, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Icon } from '@/components/Icon';
import { num } from '@/lib/format';
import { macroSplit, mealTotals, planTotals, type Basis, type Food, type Item, type Meal, type Measure, type Plan, type Sub } from '@/lib/diet';
import { MeasurePanel, SubsPanel } from './panels';
import * as act from './actions';

const fmt0 = (v: number) => Math.round(v).toLocaleString('pt-BR');
const STATUS = { active: ['Ativo', 'bg-primary-soft text-primary-ink'], draft: ['Rascunho', 'bg-surface-muted text-ink-muted'], archived: ['Arquivado', 'bg-surface-muted text-ink-muted'] } as const;

export function DietEditor({ patientId, patientName, weight, plan, plans, initialMeals, initialMeasures }: {
  patientId: string; patientName: string; weight: number | null; plan: Plan; plans: Plan[]; initialMeals: Meal[]; initialMeasures: Measure[];
}) {
  const router = useRouter();
  const [meals, setMeals] = useState(initialMeals);
  const [open, setOpen] = useState<string | null>(initialMeals.find((m) => m.items.length)?.id ?? initialMeals[0]?.id ?? null);
  const [name, setName] = useState(plan.name);
  const [targets, setTargets] = useState({ kcal: plan.kcal_target, p: plan.protein_target_g, c: plan.carbs_target_g, g: plan.fat_target_g });
  const [status, setStatus] = useState(plan.status);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(0);
  const [confirmDel, setConfirmDel] = useState(false);
  const [pending, startTransition] = useTransition();
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const [panel, setPanel] = useState<{ item: string; kind: 'measure' | 'subs' } | null>(null);
  const [measures, setMeasures] = useState<Record<string, Measure[]>>(() =>
    initialMeasures.reduce<Record<string, Measure[]>>((acc, m) => { (acc[m.food_id] ??= []).push(m); return acc; }, {}));

  // Toda gravação passa por aqui: contador de "salvando" e mensagem se falhar.
  async function save<T>(p: Promise<T>, ok: (r: T) => boolean = (r) => !!r) {
    setSaving((n) => n + 1);
    try {
      const r = await p;
      if (!ok(r)) throw new Error();
      setError('');
      return r;
    } catch {
      setError('Não foi possível salvar a última alteração. Recarregando o plano…');
      router.refresh();
      return null;
    } finally {
      setSaving((n) => n - 1);
    }
  }
  const okFlag = (r: { ok: boolean }) => r.ok;

  const totals = useMemo(() => planTotals(meals), [meals]);
  const split = macroSplit(totals);
  const openMeal = meals.find((m) => m.id === open) ?? null;

  function patchMeal(id: string, fn: (m: Meal) => Meal) { setMeals((ms) => ms.map((m) => (m.id === id ? fn(m) : m))); }

  function debounced(key: string, fn: () => void) {
    clearTimeout(timers.current.get(key));
    timers.current.set(key, setTimeout(fn, 400));
  }

  /** Muda as gramas do item. As substituições acompanham na mesma proporção (continuam equivalentes). */
  function changeGrams(mealId: string, itemId: string, grams: number, label: string | null = null) {
    const g = Math.min(5000, Math.max(1, Math.round(grams * 10) / 10));
    const item = meals.find((m) => m.id === mealId)?.items.find((i) => i.id === itemId);
    if (!item) return;
    const ratio = g / item.grams;
    const subs = item.subs.map((x) => ({ ...x, grams: Math.min(5000, Math.max(1, Math.round((x.grams * ratio) / 5) * 5)) }));
    patchMeal(mealId, (m) => ({ ...m, items: m.items.map((i) => (i.id === itemId ? { ...i, grams: g, household_label: label, subs } : i)) }));
    if (itemId.startsWith('tmp-')) return;
    debounced(itemId, () => { save(act.setItemMeasure(itemId, g, label), okFlag); });
    subs.forEach((x) => { if (!x.id.startsWith('tmp-')) debounced(x.id, () => { save(act.setSubstitution(x.id, x.grams), okFlag); }); });
  }

  function patchItem(mealId: string, itemId: string, fn: (i: Item) => Item) {
    patchMeal(mealId, (m) => ({ ...m, items: m.items.map((i) => (i.id === itemId ? fn(i) : i)) }));
  }

  async function addSub(mealId: string, item: Item, food: Food, grams: number, basis: Basis) {
    const tmp: Sub = { id: `tmp-${Date.now()}`, grams, basis, position: item.subs.length, food };
    patchItem(mealId, item.id, (i) => ({ ...i, subs: [...i.subs, tmp] }));
    const row = await save(act.addSubstitution(item.id, food.id, grams, basis, tmp.position));
    if (row) patchItem(mealId, item.id, (i) => ({ ...i, subs: i.subs.map((x) => (x.id === tmp.id ? { ...x, id: row.id } : x)) }));
  }
  function changeSub(mealId: string, item: Item, sub: Sub, grams: number, basis?: Basis) {
    const g = Math.min(5000, Math.max(1, Math.round(grams * 10) / 10));
    patchItem(mealId, item.id, (i) => ({ ...i, subs: i.subs.map((x) => (x.id === sub.id ? { ...x, grams: g, basis: basis ?? x.basis } : x)) }));
    if (!sub.id.startsWith('tmp-')) debounced(sub.id, () => { save(act.setSubstitution(sub.id, g, basis), okFlag); });
  }
  function removeSub(mealId: string, item: Item, sub: Sub) {
    patchItem(mealId, item.id, (i) => ({ ...i, subs: i.subs.filter((x) => x.id !== sub.id) }));
    if (!sub.id.startsWith('tmp-')) save(act.deleteSubstitution(sub.id), okFlag);
  }

  async function addFood(food: Food) {
    if (!openMeal) return setError('Abra uma refeição para adicionar o alimento.');
    const existing = openMeal.items.find((i) => i.food.id === food.id);
    if (existing) return changeGrams(openMeal.id, existing.id, existing.grams + 50);
    const tmp: Item = { id: `tmp-${Date.now()}`, grams: 100, position: openMeal.items.length, household_label: null, food, subs: [] };
    patchMeal(openMeal.id, (m) => ({ ...m, items: [...m.items, tmp] }));
    const row = await save(act.addItem(openMeal.id, food.id, 100, tmp.position));
    if (row) patchMeal(openMeal.id, (m) => ({ ...m, items: m.items.map((i) => (i.id === tmp.id ? { ...i, id: row.id } : i)) }));
  }

  function removeItem(mealId: string, itemId: string) {
    patchMeal(mealId, (m) => ({ ...m, items: m.items.filter((i) => i.id !== itemId) }));
    if (!itemId.startsWith('tmp-')) save(act.deleteItem(itemId), okFlag);
  }

  async function newMeal() {
    const row = await save(act.addMeal(plan.id, 'Ceia', '21h30', meals.length));
    if (row) { setMeals((ms) => [...ms, { ...row, items: [] }]); setOpen(row.id); }
  }

  function removeMeal(id: string) {
    setMeals((ms) => ms.filter((m) => m.id !== id));
    save(act.deleteMeal(id), okFlag);
  }

  function saveTargets(next: typeof targets) {
    setTargets(next);
    save(act.updatePlan(plan.id, { kcal_target: next.kcal, protein_target_g: next.p, carbs_target_g: next.c, fat_target_g: next.g }), okFlag);
  }

  const missingFoods = meals.flatMap((m) => m.items).filter((i) => i.food.kcal == null);
  const kcalTarget = targets.kcal ?? 0;
  const ratio = kcalTarget ? totals.kcal / kcalTarget : 0;
  const diff = kcalTarget - totals.kcal;

  return (
    <div className="flex flex-col gap-4">
      {/* Barra do plano */}
      <div className="card animate-rise flex flex-wrap items-center gap-3">
        <label className="flex min-w-[220px] flex-1 flex-col gap-1">
          <span className="eyebrow">Nome do plano</span>
          <input className="field text-lg font-bold" value={name} onChange={(e) => setName(e.target.value)} maxLength={80}
            onBlur={() => name.trim() && name !== plan.name && save(act.updatePlan(plan.id, { name }), okFlag)} />
        </label>
        <span className={`rounded-sm px-2 py-1 text-xs font-bold uppercase tracking-[.04em] ${STATUS[status][1]}`}>{STATUS[status][0]}</span>
        <div className="flex flex-wrap gap-2">
          <button onClick={() => startTransition(() => act.duplicatePlan(patientId, plan.id))} className="tap min-h-[44px] rounded-md border border-border bg-surface px-4 font-semibold">Duplicar</button>
          <button onClick={() => setConfirmDel(true)} className="tap flex min-h-[44px] items-center gap-1.5 rounded-md border border-danger bg-surface px-4 font-semibold text-danger"><Icon name="trash" size={18} />Excluir plano</button>
          <button disabled={status === 'active' || pending}
            onClick={async () => { const r = await save(act.activatePlan(patientId, plan.id), okFlag); if (r) { setStatus('active'); router.refresh(); } }}
            className="tap min-h-[44px] rounded-md border border-primary bg-primary px-4 font-semibold text-on-primary disabled:opacity-70">
            {status === 'active' ? `Publicado para ${patientName.split(' ')[0]}` : 'Publicar para o paciente'}
          </button>
        </div>
        <p className="w-full text-xs text-ink-muted" aria-live="polite">{saving > 0 ? 'Salvando…' : 'Todas as alterações foram salvas.'}</p>
        {error && <p role="alert" className="w-full text-sm font-semibold text-danger">{error}</p>}
      </div>

      <div className="flex flex-wrap items-start gap-5">
        {/* Refeições */}
        <div className="flex min-w-0 flex-[999_1_560px] flex-col gap-3">
          {missingFoods.length > 0 && (
            <p role="status" className="rounded-md border border-accent bg-accent-soft px-3 py-2.5 text-sm font-semibold text-accent-ink">
              {missingFoods.map((i) => i.food.name).join('; ')}: sem energia na TACO (análise em reavaliação). Os totais não incluem esse alimento.
            </p>
          )}
          {meals.map((m) => {
            const t = mealTotals(m);
            const isOpen = m.id === open;
            return (
              <section key={m.id} className={`lift overflow-hidden rounded-lg bg-surface shadow-card ${isOpen ? 'border-2 border-primary' : 'border border-surface-muted'}`}>
                <button onClick={() => setOpen(isOpen ? null : m.id)} aria-expanded={isOpen} className="flex w-full items-center gap-3 px-4 py-3.5 text-left">
                  <span className={`flex h-9 w-9 flex-none items-center justify-center rounded-[10px] ${isOpen ? 'bg-primary text-on-primary' : 'bg-primary-soft text-primary-ink'}`}><Icon name="utensils" size={18} /></span>
                  <span className="min-w-0 flex-1">
                    <span className="block font-semibold">{m.name}</span>
                    <span className="block text-[13px] text-ink-muted">{m.time_label ?? 'sem horário'} · {m.items.length} {m.items.length === 1 ? 'alimento' : 'alimentos'}</span>
                  </span>
                  <span className="font-bold tabular-nums">{fmt0(t.kcal)} kcal</span>
                  <span className="hidden min-w-[150px] text-right text-[13px] tabular-nums text-ink-muted sm:block">P {fmt0(t.p)} · C {fmt0(t.c)} · G {fmt0(t.g)}</span>
                </button>
                {isOpen && (
                  <div className="flex flex-col gap-2.5 px-4 pb-4">
                    <div className="flex flex-wrap items-end gap-2">
                      <label className="flex flex-1 flex-col gap-1"><span className="text-xs font-semibold text-ink-muted">Refeição</span>
                        <input className="field min-h-[38px]" defaultValue={m.name} maxLength={40} onBlur={(e) => { const v = e.target.value; patchMeal(m.id, (x) => ({ ...x, name: v })); save(act.updateMeal(m.id, v, m.time_label ?? ''), okFlag); }} /></label>
                      <label className="flex w-28 flex-col gap-1"><span className="text-xs font-semibold text-ink-muted">Horário</span>
                        <input className="field min-h-[38px]" defaultValue={m.time_label ?? ''} maxLength={10} onBlur={(e) => { const v = e.target.value; patchMeal(m.id, (x) => ({ ...x, time_label: v })); save(act.updateMeal(m.id, m.name, v), okFlag); }} /></label>
                      <button onClick={() => removeMeal(m.id)} className="tap min-h-[38px] rounded-md px-3 text-sm font-semibold text-danger">Remover refeição</button>
                    </div>
                    <div className="card-inner overflow-x-auto">
                      <table className="w-full min-w-[580px] border-separate border-spacing-0 text-sm tabular-nums">
                        <thead>
                          <tr className="text-[11px] font-semibold uppercase tracking-[.04em] text-ink-muted">
                            <th scope="col" className="w-[36%] px-2 py-2 text-left">Alimento</th>
                            <th scope="col" className="w-[24%] px-2 py-2 text-center">Quantidade</th>
                            <th scope="col" className="w-[9%] px-2 py-2 text-right">kcal</th>
                            <th scope="col" className="w-[9%] px-2 py-2 text-right">P (g)</th>
                            <th scope="col" className="w-[9%] px-2 py-2 text-right">C (g)</th>
                            <th scope="col" className="w-[9%] px-2 py-2 text-right">G (g)</th>
                            <th scope="col" className="w-[4%] px-2 py-2"><span className="sr-only">Remover</span></th>
                          </tr>
                        </thead>
                        <tbody>
                          {m.items.map((i) => {
                            const k = i.grams / 100, f = i.food;
                            return (
                              <Fragment key={i.id}>
                              <tr className="hover:bg-surface-muted">
                                <th scope="row" className="border-t border-surface-muted px-2 py-1.5 text-left font-semibold">
                                  {f.name}
                                  {i.household_label && <span className="block text-xs font-semibold text-primary">{i.household_label}</span>}
                                  <span className="mt-0.5 flex flex-wrap gap-x-3 text-xs font-semibold">
                                    <button type="button" disabled={i.id.startsWith('tmp-')} onClick={() => setPanel(panel?.item === i.id && panel.kind === 'measure' ? null : { item: i.id, kind: 'measure' })}
                                      aria-expanded={panel?.item === i.id && panel.kind === 'measure'} className="text-ink-muted hover:text-primary">Medida caseira</button>
                                    <button type="button" disabled={i.id.startsWith('tmp-')} onClick={() => setPanel(panel?.item === i.id && panel.kind === 'subs' ? null : { item: i.id, kind: 'subs' })}
                                      aria-expanded={panel?.item === i.id && panel.kind === 'subs'} className={i.subs.length ? 'text-primary' : 'text-ink-muted hover:text-primary'}>
                                      Substituições{i.subs.length ? ` (${i.subs.length})` : ''}
                                    </button>
                                  </span>
                                </th>
                                <td className="border-t border-surface-muted px-2 py-1.5">
                                  <div className="flex items-center justify-center gap-1.5">
                                    <button onClick={() => changeGrams(m.id, i.id, i.grams - 10)} aria-label={`Diminuir 10 g de ${f.name}`} className="tap h-9 w-9 rounded-[10px] border border-border bg-surface text-lg">−</button>
                                    <label className="flex items-center gap-0.5 font-bold">
                                      <input aria-label={`Gramas de ${f.name}`} inputMode="decimal" value={String(i.grams).replace('.', ',')}
                                        onChange={(e) => { const v = Number(e.target.value.replace(',', '.')); if (isFinite(v) && v > 0) changeGrams(m.id, i.id, v); }}
                                        className="w-14 rounded-sm bg-transparent text-center outline-none focus:bg-surface" />g
                                    </label>
                                    <button onClick={() => changeGrams(m.id, i.id, i.grams + 10)} aria-label={`Aumentar 10 g de ${f.name}`} className="tap h-9 w-9 rounded-[10px] border border-border bg-surface text-lg">+</button>
                                  </div>
                                </td>
                                <td className="border-t border-surface-muted px-2 py-1.5 text-right font-semibold">{f.kcal == null ? '—' : fmt0(f.kcal * k)}</td>
                                <td className="border-t border-surface-muted px-2 py-1.5 text-right">{f.protein_g == null ? '—' : num(f.protein_g * k)}</td>
                                <td className="border-t border-surface-muted px-2 py-1.5 text-right">{f.carbs_g == null ? '—' : num(f.carbs_g * k)}</td>
                                <td className="border-t border-surface-muted px-2 py-1.5 text-right">{f.fat_g == null ? '—' : num(f.fat_g * k)}</td>
                                <td className="border-t border-surface-muted px-2 py-1.5">
                                  <button onClick={() => removeItem(m.id, i.id)} aria-label={`Remover ${f.name}`} className="tap flex h-9 w-9 items-center justify-center rounded-[10px] text-danger"><Icon name="trash" size={18} /></button>
                                </td>
                              </tr>
                              {panel?.item === i.id && (
                                <tr><td colSpan={7} className="px-2 pb-3">
                                  {panel.kind === 'measure'
                                    ? <MeasurePanel item={i} cached={measures[f.id]} onCached={(fid, list) => setMeasures((ms) => ({ ...ms, [fid]: list }))}
                                        onApply={(g, label) => { changeGrams(m.id, i.id, g, label); setPanel(null); }} />
                                    : <SubsPanel item={i} onAdd={(food, g, b) => addSub(m.id, i, food, g, b)} onChange={(sub, g, b) => changeSub(m.id, i, sub, g, b)} onRemove={(sub) => removeSub(m.id, i, sub)} />}
                                </td></tr>
                              )}
                              </Fragment>
                            );
                          })}
                          {m.items.length === 0 && (
                            <tr><td colSpan={7} className="border-t border-surface-muted px-2 py-4 text-center text-ink-muted">Busque um alimento ao lado e toque em + para adicionar.</td></tr>
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
              </section>
            );
          })}
          <button onClick={newMeal} className="tap min-h-[48px] rounded-lg border-[1.5px] border-dashed border-border-strong font-semibold text-primary">+ Adicionar refeição</button>
        </div>

        {/* Coluna lateral */}
        <div className="flex min-w-0 flex-[1_1_320px] flex-col gap-4 md:sticky md:top-6 md:max-w-[400px]">
          <section className="card lift flex flex-col gap-3.5">
            <h2 className="eyebrow">Total do dia</h2>
            <div className="flex items-center gap-4">
              <svg width="104" height="104" viewBox="0 0 104 104" role="img" aria-label={`${fmt0(totals.kcal)} de ${fmt0(kcalTarget)} kcal`}>
                <circle cx="52" cy="52" r="44" fill="none" stroke="var(--surface-muted)" strokeWidth="10" />
                <circle cx="52" cy="52" r="44" fill="none" stroke={ratio > 1.05 ? 'var(--warning)' : 'var(--primary)'} strokeWidth="10" strokeLinecap="round"
                  strokeDasharray="276.46" strokeDashoffset={276.46 * (1 - Math.min(ratio, 1))} transform="rotate(-90 52 52)" style={{ transition: 'stroke-dashoffset .5s cubic-bezier(.2,.8,.2,1)' }} />
              </svg>
              <div>
                <div className="text-[28px] font-bold leading-8 tabular-nums">{fmt0(totals.kcal)}<span className="text-[15px] font-semibold text-ink-muted"> kcal</span></div>
                <div className={`text-[13px] font-semibold ${!kcalTarget ? 'text-ink-muted' : Math.abs(diff) < 30 ? 'text-success' : diff > 0 ? 'text-ink-muted' : 'text-warning'}`}>
                  {!kcalTarget ? 'Defina a meta abaixo' : Math.abs(diff) < 30 ? 'Dentro da meta' : diff > 0 ? `Faltam ${fmt0(diff)} kcal` : `${fmt0(-diff)} kcal acima da meta`}
                </div>
              </div>
            </div>
            {([['Proteína', totals.p, targets.p, 'var(--primary)', split.p], ['Carboidrato', totals.c, targets.c, 'var(--info)', split.c], ['Gordura', totals.g, targets.g, 'var(--accent)', split.g]] as const).map(([label, v, t, color, pct]) => {
              const over = t ? v / t > 1.08 : false;
              return (
                <div key={label} className="card-inner px-3 py-2.5">
                  <div className="flex justify-between text-[13px]"><span className="font-semibold">{label} <span className="font-normal text-ink-muted">· {Math.round(pct)} % das kcal</span></span>
                    <span className={`font-semibold tabular-nums ${over ? 'text-warning' : ''}`}>{fmt0(v)}{t ? ` / ${t}` : ''} g</span></div>
                  <div className="mt-1.5 h-2 overflow-hidden rounded-sm bg-surface-muted">
                    <div className="h-full rounded-sm" style={{ width: `${t ? Math.min(100, (v / t) * 100) : 0}%`, background: over ? 'var(--warning)' : color, transition: 'width .45s cubic-bezier(.2,.8,.2,1)' }} />
                  </div>
                </div>
              );
            })}
            <div className="grid grid-cols-3 gap-2 text-center">
              <div className="card-inner px-2 py-2"><div className="text-[11px] font-semibold uppercase text-ink-muted">Proteína</div><div className="font-bold tabular-nums">{weight ? `${num(totals.p / weight)} g/kg` : '—'}</div></div>
              <div className="card-inner px-2 py-2"><div className="text-[11px] font-semibold uppercase text-ink-muted">Fibra</div><div className="font-bold tabular-nums">{fmt0(totals.fiber)} g</div></div>
              <div className="card-inner px-2 py-2"><div className="text-[11px] font-semibold uppercase text-ink-muted">Sódio</div><div className="font-bold tabular-nums">{fmt0(totals.sodium)} mg</div></div>
            </div>
            <details className="card-inner px-3 py-2.5">
              <summary className="cursor-pointer text-sm font-semibold">Metas do plano</summary>
              <div className="mt-2 grid grid-cols-2 gap-2">
                {([['kcal', 'Energia (kcal)'], ['p', 'Proteína (g)'], ['c', 'Carboidrato (g)'], ['g', 'Gordura (g)']] as const).map(([k, label]) => (
                  <label key={k} className="flex flex-col gap-1"><span className="text-xs font-semibold text-ink-muted">{label}</span>
                    <input className="field min-h-[38px]" inputMode="numeric" defaultValue={targets[k] ?? ''}
                      onBlur={(e) => { const v = e.target.value.trim() ? Number(e.target.value) : null; if (v !== targets[k]) saveTargets({ ...targets, [k]: v }); }} /></label>
                ))}
              </div>
              {weight && <p className="mt-2 text-xs text-ink-muted">Peso da última avaliação: {num(weight)} kg</p>}
            </details>
          </section>

          <FoodSearch target={openMeal?.name ?? null} onAdd={addFood} />

          <section className="card flex flex-col gap-2">
            <h2 className="eyebrow">Planos de {patientName.split(' ')[0]}</h2>
            {plans.map((p) => (
              <Link key={p.id} href={`?plano=${p.id}`} className={`card-inner flex items-center gap-2 px-3 py-2.5 transition hover:translate-x-0.5 ${p.id === plan.id ? 'border-2 border-primary' : ''}`}>
                <span className="min-w-0 flex-1"><span className="block truncate text-sm font-bold">{p.id === plan.id ? name : p.name}</span>
                  <span className="text-xs text-ink-muted">{STATUS[p.id === plan.id ? status : p.status][0]}{p.starts_on ? ` · desde ${new Date(p.starts_on + 'T12:00').toLocaleDateString('pt-BR')}` : ''}</span></span>
              </Link>
            ))}
            <button onClick={() => startTransition(() => act.createPlan(patientId))} className="tap min-h-[40px] rounded-md border border-border bg-surface text-sm font-semibold text-primary">+ Novo plano</button>
          </section>
        </div>
      </div>

      {confirmDel && (
        <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/40 pt-40" onClick={() => setConfirmDel(false)}>
          <div role="dialog" aria-modal="true" aria-label="Excluir plano" onClick={(e) => e.stopPropagation()} className="animate-rise flex w-[460px] max-w-[calc(100%-32px)] flex-col gap-3 rounded-lg bg-surface p-6 shadow-lift">
            <h2 className="text-xl font-bold">Excluir “{name}”?</h2>
            <p className="text-[15px] leading-[22px] text-ink-muted">
              {status === 'active' ? `Este é o plano ativo: ${patientName.split(' ')[0]} ficará sem dieta no app até você publicar outro. ` : 'O plano sai da lista. '}
              O registro continua guardado no prontuário.
            </p>
            <div className="flex justify-end gap-2">
              <button onClick={() => setConfirmDel(false)} className="tap min-h-[44px] rounded-md border border-border px-4 font-semibold">Cancelar</button>
              <button onClick={() => startTransition(() => act.deletePlan(patientId, plan.id))} className="tap min-h-[44px] rounded-md border border-danger bg-danger px-4 font-bold text-white">Excluir plano</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function FoodSearch({ target, onAdd }: { target: string | null; onAdd: (f: Food) => void }) {
  const [q, setQ] = useState('');
  const [results, setResults] = useState<Food[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (q.trim().length < 2) { setResults([]); return; }
    let alive = true;
    setLoading(true);
    const t = setTimeout(async () => {
      const r = await act.searchFoods(q);
      if (alive) { setResults(r); setLoading(false); }
    }, 250);
    return () => { alive = false; clearTimeout(t); };
  }, [q]);

  return (
    <section className="card flex flex-col gap-2.5">
      <h2 className="eyebrow">{target ? `Adicionar ao ${target.charAt(0).toLowerCase() + target.slice(1)}` : 'Abra uma refeição para adicionar'}</h2>
      <label className="flex min-h-[44px] items-center gap-2 rounded-md border border-border-strong bg-surface px-3 text-ink-muted">
        <Icon name="search" size={18} />
        <input aria-label="Buscar alimento na TACO" placeholder="Buscar alimento (ex.: feijao cozido)" value={q} onChange={(e) => setQ(e.target.value)}
          className="flex-1 bg-transparent text-[15px] text-ink outline-none" />
      </label>
      {loading && <p className="text-xs text-ink-muted">Buscando…</p>}
      {results.map((f) => (
        <div key={f.id} className="card-inner flex items-center gap-2.5 py-2 pl-3 pr-2 transition hover:translate-x-0.5">
          <div className="min-w-0 flex-1">
            <div className="text-sm font-semibold">{f.name}</div>
            <div className="text-xs tabular-nums text-ink-muted">
              100 g · {f.kcal == null ? 'sem kcal na TACO' : `${fmt0(f.kcal)} kcal`} · P {num(f.protein_g)} · C {num(f.carbs_g)} · G {num(f.fat_g)}
            </div>
          </div>
          <button onClick={() => onAdd(f)} disabled={!target} aria-label={`Adicionar ${f.name}`}
            className="tap h-10 w-10 flex-none rounded-[10px] border border-primary bg-surface text-xl font-semibold text-primary disabled:opacity-40">+</button>
        </div>
      ))}
      {q.trim().length >= 2 && !loading && results.length === 0 && <p className="text-sm text-ink-muted">Nenhum alimento encontrado.</p>}
      <p className="text-xs text-ink-muted">Valores por 100 g. Fonte: TACO, NEPA/UNICAMP.</p>
    </section>
  );
}
