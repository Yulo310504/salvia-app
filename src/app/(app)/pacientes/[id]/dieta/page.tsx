import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getContext } from '@/lib/context';
import { Icon } from '@/components/Icon';
import { Avatar } from '@/components/Avatar';
import type { Basis, Food, Meal, Measure, Plan } from '@/lib/diet';
import type { Patient } from '@/lib/types';
import { createPlan } from './actions';
import { DietEditor } from './editor';

export const dynamic = 'force-dynamic';

const FOOD_COLS = 'id, name, source, food_group, household, kcal, protein_g, carbs_g, fat_g, fiber_g, sodium_mg';

export default async function DietaPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ plano?: string }> }) {
  const { id } = await params;
  const { plano } = await searchParams;
  const { supabase } = await getContext();

  const [{ data: patient }, { data: plans }, { data: lastEval }] = await Promise.all([
    supabase.from('patients').select('id, full_name, avatar, goal').eq('id', id).is('archived_at', null).maybeSingle<Pick<Patient, 'id' | 'full_name' | 'avatar' | 'goal'>>(),
    supabase.from('meal_plans').select('id, name, status, starts_on, ends_on, kcal_target, protein_target_g, carbs_target_g, fat_target_g')
      .eq('patient_id', id).is('deleted_at', null).order('created_at', { ascending: false }).returns<Plan[]>(),
    supabase.from('assessments').select('weight_kg').eq('patient_id', id).is('deleted_at', null).order('assessed_on', { ascending: false }).limit(1).maybeSingle(),
  ]);
  if (!patient) notFound();

  const header = (
    <div className="flex flex-wrap items-center gap-3">
      <Link href={`/pacientes/${id}`} aria-label="Voltar ao prontuário" className="tap flex h-10 w-10 items-center justify-center rounded-md border border-border"><Icon name="back" /></Link>
      <Avatar size={44} seed={patient.id} palette={patient.avatar?.palette} hair={patient.avatar?.hair} label={`Avatar de ${patient.full_name}`} />
      <div>
        <p className="text-[13px] text-ink-muted"><Link href="/painel" className="hover:underline">Pacientes</Link> / <Link href={`/pacientes/${id}`} className="hover:underline">{patient.full_name}</Link> / Plano alimentar</p>
        <h1 className="text-2xl font-bold tracking-tight">Plano alimentar</h1>
      </div>
    </div>
  );

  if (!plans?.length) {
    return (
      <div className="flex flex-col gap-5">
        {header}
        <form action={createPlan.bind(null, id)} className="card animate-rise flex max-w-[560px] flex-col items-start gap-3">
          <span className="flex h-12 w-12 items-center justify-center rounded-md bg-primary-soft text-primary-ink"><Icon name="utensils" size={24} /></span>
          <h2 className="text-lg font-bold">{patient.full_name.split(' ')[0]} ainda não tem plano alimentar</h2>
          <p className="text-[15px] text-ink-muted">O plano começa com cinco refeições (café, lanches, almoço e jantar). Você edita tudo depois.</p>
          <button className="tap min-h-[44px] rounded-md border border-primary bg-primary px-4 font-semibold text-on-primary">Criar primeiro plano</button>
        </form>
      </div>
    );
  }

  const current = plans.find((p) => p.id === plano) ?? plans.find((p) => p.status === 'active') ?? plans[0];
  const { data: mealRows } = await supabase.from('meals')
    .select(`id, name, time_label, position, meal_items(id, grams, position, household_label, food:foods(${FOOD_COLS}), item_substitutions(id, grams, basis, position, food:foods(${FOOD_COLS})))`)
    .eq('plan_id', current.id).order('position');

  type SubRow = { id: string; grams: number; basis: Basis; position: number; food: Food };
  type Row = { id: string; name: string; time_label: string | null; position: number; meal_items: { id: string; grams: number; position: number; household_label: string | null; food: Food; item_substitutions: SubRow[] }[] };
  const meals: Meal[] = ((mealRows ?? []) as unknown as Row[]).map((m) => ({
    id: m.id, name: m.name, time_label: m.time_label, position: m.position,
    items: [...(m.meal_items ?? [])].sort((a, b) => a.position - b.position).map((i) => ({
      id: i.id, grams: Number(i.grams), position: i.position, household_label: i.household_label, food: i.food,
      subs: [...(i.item_substitutions ?? [])].sort((a, b) => a.position - b.position).map((x) => ({ ...x, grams: Number(x.grams) })),
    })),
  }));

  // Medidas caseiras dos alimentos que aparecem no plano (base global + do consultório).
  const foodIds = [...new Set(meals.flatMap((m) => m.items.flatMap((i) => [i.food.id, ...i.subs.map((x) => x.food.id)])))];
  const { data: measureRows } = foodIds.length
    ? await supabase.from('household_measures').select('id, food_id, label, grams, tenant_id').in('food_id', foodIds).order('grams')
    : { data: [] as { id: string; food_id: string; label: string; grams: number; tenant_id: string | null }[] };
  const measures: Measure[] = (measureRows ?? []).map((r) => ({ id: r.id, food_id: r.food_id, label: r.label, grams: Number(r.grams), shared: r.tenant_id == null }));

  return (
    <div className="flex flex-col gap-5">
      {header}
      <DietEditor initialMeasures={measures} key={current.id} patientId={id} patientName={patient.full_name} weight={lastEval?.weight_kg ?? null}
        plan={current} plans={plans} initialMeals={meals} />
    </div>
  );
}
