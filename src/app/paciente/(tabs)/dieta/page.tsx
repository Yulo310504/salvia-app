import { getPatientContext } from '@/lib/patient';
import { mealTotals, planTotals, type Food, type Meal } from '@/lib/diet';
import { nowMinutesSP, parseTimeLabel } from '@/lib/time';
import { Icon } from '@/components/Icon';

export const dynamic = 'force-dynamic';
const FOOD = 'id, name, source, food_group, household, kcal, protein_g, carbs_g, fat_g, fiber_g, sodium_mg';
const g0 = (v: number) => Math.round(v).toLocaleString('pt-BR');

export default async function DietaPaciente() {
  const { supabase, nutri } = await getPatientContext();
  const { data: plan } = await supabase.from('meal_plans')
    .select(`id, name, starts_on, kcal_target, meals(id, name, time_label, position, meal_items(id, grams, position, household_label, food:foods(${FOOD}), item_substitutions(id, grams, basis, position, food:foods(${FOOD}))))`)
    .eq('status', 'active').is('deleted_at', null).maybeSingle();

  if (!plan) return (
    <div className="card mt-6 flex flex-col items-start gap-2">
      <h1 className="text-2xl font-bold">Dieta</h1>
      <p className="text-ink-muted">Seu plano alimentar aparece aqui assim que {nutri?.full_name?.split(' ')[0] ?? 'seu nutricionista'} publicar.</p>
    </div>
  );

  type Raw = { id: string; name: string; time_label: string | null; position: number; meal_items: { id: string; grams: number; position: number; household_label: string | null; food: Food; item_substitutions: { id: string; grams: number; basis: 'kcal'; position: number; food: Food }[] }[] };
  const meals: Meal[] = ((plan.meals ?? []) as unknown as Raw[]).sort((a, b) => a.position - b.position).map((m) => ({
    id: m.id, name: m.name, time_label: m.time_label, position: m.position,
    items: m.meal_items.sort((a, b) => a.position - b.position).map((i) => ({
      id: i.id, grams: Number(i.grams), position: i.position, household_label: i.household_label, food: i.food,
      subs: i.item_substitutions.sort((a, b) => a.position - b.position).map((s) => ({ ...s, grams: Number(s.grams) })),
    })),
  }));
  const total = planTotals(meals);
  const now = nowMinutesSP();
  const current = meals.find((m) => (parseTimeLabel(m.time_label) ?? 0) + 60 >= now)?.id;

  return (
    <>
      <header className="animate-rise">
        <h1 className="text-2xl font-bold tracking-tight">Dieta de hoje</h1>
        <p className="text-[13px] text-ink-muted">{plan.name}{plan.starts_on ? ` · desde ${new Date(plan.starts_on + 'T12:00').toLocaleDateString('pt-BR')}` : ''}</p>
      </header>
      <section className="card animate-rise flex items-baseline justify-between">
        <div className="text-[28px] font-bold tabular-nums">{g0(total.kcal)}<span className="text-[15px] font-semibold text-ink-muted"> kcal no dia</span></div>
        <div className="text-[13px] tabular-nums text-ink-muted">P {g0(total.p)} · C {g0(total.c)} · G {g0(total.g)}</div>
      </section>
      {meals.map((m, idx) => {
        const t = mealTotals(m);
        const isNow = m.id === current;
        return (
          <section key={m.id} className={`lift animate-rise rounded-lg bg-surface p-3.5 shadow-card ${isNow ? 'border-2 border-primary' : 'border border-surface-muted'}`} style={{ animationDelay: `${60 + idx * 40}ms` }}>
            <div className="flex items-center gap-3">
              <span className={`flex h-10 w-10 flex-none items-center justify-center rounded-md ${isNow ? 'bg-primary text-on-primary' : 'bg-primary-soft text-primary-ink'}`}><Icon name="utensils" /></span>
              <div className="flex-1">
                <div className={`eyebrow ${isNow ? '!text-primary' : ''}`}>{isNow ? 'Agora · ' : ''}{m.name}{m.time_label ? ` · ${m.time_label}` : ''}</div>
                <div className="font-semibold tabular-nums">{g0(t.kcal)} kcal</div>
              </div>
            </div>
            <ul className="mt-2.5 flex flex-col">
              {m.items.map((i) => (
                <li key={i.id} className="border-t border-surface-muted py-2">
                  <div className="flex justify-between gap-3 text-[15px]">
                    <span>{i.food.name}</span>
                    <span className="whitespace-nowrap text-ink-muted">{i.household_label ? `${i.household_label} (${g0(i.grams)} g)` : `${g0(i.grams)} g`}</span>
                  </div>
                  {i.subs.length > 0 && (
                    <details className="mt-1 text-[13px]">
                      <summary className="cursor-pointer font-semibold text-primary">Pode trocar por ({i.subs.length})</summary>
                      <ul className="mt-1.5 flex flex-col gap-1">
                        {i.subs.map((s) => (
                          <li key={s.id} className="card-inner flex justify-between gap-3 px-2.5 py-1.5"><span>{s.food.name}</span><span className="whitespace-nowrap text-ink-muted">{g0(s.grams)} g</span></li>
                        ))}
                      </ul>
                    </details>
                  )}
                </li>
              ))}
              {m.items.length === 0 && <li className="border-t border-surface-muted py-2 text-sm text-ink-muted">Sem alimentos nesta refeição.</li>}
            </ul>
          </section>
        );
      })}
    </>
  );
}
