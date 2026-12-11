'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { getContext } from '@/lib/context';
import type { Food } from '@/lib/diet';

// Ações chamadas pelo editor de dieta. O RLS garante que só o consultório dono altera.
// Todas validam a entrada: os argumentos chegam do navegador.

const isId = (s: unknown): s is string => typeof s === 'string' && /^[0-9a-f-]{36}$/i.test(s);
const clampGrams = (g: unknown) => Math.min(5000, Math.max(1, Math.round(Number(g) * 10) / 10 || 0));

const DEFAULT_MEALS: [string, string][] = [
  ['Café da manhã', '7h30'], ['Lanche da manhã', '10h'], ['Almoço', '12h30'], ['Lanche da tarde', '16h'], ['Jantar', '19h30'],
];

export async function createPlan(patientId: string) {
  if (!isId(patientId)) return;
  const { supabase, tenant } = await getContext();
  const { data: plan } = await supabase.from('meal_plans')
    .insert({ tenant_id: tenant.id, patient_id: patientId, name: 'Novo plano', status: 'draft', kcal_target: 1800 })
    .select('id').single();
  if (!plan) return;
  await supabase.from('meals').insert(DEFAULT_MEALS.map(([name, time_label], position) => ({ tenant_id: tenant.id, plan_id: plan.id, name, time_label, position })));
  redirect(`/pacientes/${patientId}/dieta?plano=${plan.id}`);
}

export async function duplicatePlan(patientId: string, planId: string) {
  if (!isId(patientId) || !isId(planId)) return;
  const { supabase, tenant } = await getContext();
  const { data: src } = await supabase.from('meal_plans').select('*, meals(*, meal_items(*, item_substitutions(*)))').eq('id', planId).single();
  if (!src) return;
  const { data: plan } = await supabase.from('meal_plans').insert({
    tenant_id: tenant.id, patient_id: patientId, name: `Cópia de ${src.name}`.slice(0, 80), status: 'draft',
    kcal_target: src.kcal_target, protein_target_g: src.protein_target_g, carbs_target_g: src.carbs_target_g, fat_target_g: src.fat_target_g,
  }).select('id').single();
  if (!plan) return;
  type SrcItem = { food_id: string; grams: number; position: number; household_label: string | null; item_substitutions: { food_id: string; grams: number; basis: string; position: number }[] };
  for (const m of (src.meals ?? []) as { name: string; time_label: string | null; position: number; meal_items: SrcItem[] }[]) {
    const { data: meal } = await supabase.from('meals').insert({ tenant_id: tenant.id, plan_id: plan.id, name: m.name, time_label: m.time_label, position: m.position }).select('id').single();
    if (!meal) continue;
    for (const i of m.meal_items ?? []) {
      const { data: item } = await supabase.from('meal_items')
        .insert({ tenant_id: tenant.id, meal_id: meal.id, food_id: i.food_id, grams: i.grams, position: i.position, household_label: i.household_label })
        .select('id').single();
      if (item && i.item_substitutions?.length) {
        await supabase.from('item_substitutions').insert(i.item_substitutions.map((s) => ({ tenant_id: tenant.id, item_id: item.id, food_id: s.food_id, grams: s.grams, basis: s.basis, position: s.position })));
      }
    }
  }
  redirect(`/pacientes/${patientId}/dieta?plano=${plan.id}`);
}

/** Exclusão lógica: o plano sai da lista e do app do paciente, mas o histórico fica guardado. */
export async function deletePlan(patientId: string, planId: string) {
  if (!isId(patientId) || !isId(planId)) return;
  const { supabase } = await getContext();
  await supabase.from('meal_plans').update({ deleted_at: new Date().toISOString(), status: 'archived' }).eq('id', planId);
  redirect(`/pacientes/${patientId}/dieta`);
}

/** Publica para o paciente: o plano ativo anterior vira arquivado. */
export async function activatePlan(patientId: string, planId: string) {
  if (!isId(patientId) || !isId(planId)) return { ok: false };
  const { supabase } = await getContext();
  const today = new Date().toISOString().slice(0, 10);
  await supabase.from('meal_plans').update({ status: 'archived', ends_on: today })
    .eq('patient_id', patientId).eq('status', 'active').neq('id', planId);
  const { error } = await supabase.from('meal_plans').update({ status: 'active', starts_on: today, ends_on: null }).eq('id', planId);
  revalidatePath(`/pacientes/${patientId}/dieta`);
  return { ok: !error };
}

export async function updatePlan(planId: string, patch: { name?: string; kcal_target?: number | null; protein_target_g?: number | null; carbs_target_g?: number | null; fat_target_g?: number | null }) {
  if (!isId(planId)) return { ok: false };
  const row: Record<string, unknown> = {};
  if (typeof patch.name === 'string' && patch.name.trim()) row.name = patch.name.trim().slice(0, 80);
  for (const k of ['kcal_target', 'protein_target_g', 'carbs_target_g', 'fat_target_g'] as const) {
    if (k in patch) { const v = patch[k]; row[k] = v == null || !isFinite(Number(v)) ? null : Math.min(9999, Math.max(0, Math.round(Number(v)))); }
  }
  const { supabase } = await getContext();
  const { error } = await supabase.from('meal_plans').update(row).eq('id', planId);
  return { ok: !error };
}

export async function addMeal(planId: string, name: string, time: string, position: number) {
  if (!isId(planId)) return null;
  const { supabase, tenant } = await getContext();
  const { data } = await supabase.from('meals')
    .insert({ tenant_id: tenant.id, plan_id: planId, name: (name || 'Refeição').slice(0, 40), time_label: (time || '').slice(0, 10) || null, position })
    .select('id, name, time_label, position').single();
  return data;
}

export async function updateMeal(mealId: string, name: string, time: string) {
  if (!isId(mealId)) return { ok: false };
  const { supabase } = await getContext();
  const { error } = await supabase.from('meals').update({ name: (name || 'Refeição').slice(0, 40), time_label: (time || '').slice(0, 10) || null }).eq('id', mealId);
  return { ok: !error };
}

export async function deleteMeal(mealId: string) {
  if (!isId(mealId)) return { ok: false };
  const { supabase } = await getContext();
  const { error } = await supabase.from('meals').delete().eq('id', mealId);
  return { ok: !error };
}

export async function addItem(mealId: string, foodId: string, grams: number, position: number) {
  if (!isId(mealId) || !isId(foodId)) return null;
  const { supabase, tenant } = await getContext();
  const { data } = await supabase.from('meal_items')
    .insert({ tenant_id: tenant.id, meal_id: mealId, food_id: foodId, grams: clampGrams(grams), position })
    .select('id, grams, position').single();
  return data;
}

export async function setItemGrams(itemId: string, grams: number) {
  if (!isId(itemId)) return { ok: false };
  const { supabase } = await getContext();
  const { error } = await supabase.from('meal_items').update({ grams: clampGrams(grams) }).eq('id', itemId);
  return { ok: !error };
}

export async function deleteItem(itemId: string) {
  if (!isId(itemId)) return { ok: false };
  const { supabase } = await getContext();
  const { error } = await supabase.from('meal_items').delete().eq('id', itemId);
  return { ok: !error };
}

export async function searchFoods(q: string): Promise<Food[]> {
  const term = String(q ?? '').slice(0, 60).trim();
  if (term.length < 2) return [];
  const { supabase } = await getContext();
  const { data } = await supabase.rpc('search_foods', { q: term, lim: 12 });
  return (data ?? []) as Food[];
}

// ---------- Medidas caseiras ----------

export async function setItemMeasure(itemId: string, grams: number, label: string | null) {
  if (!isId(itemId)) return { ok: false };
  const { supabase } = await getContext();
  const { error } = await supabase.from('meal_items')
    .update({ grams: clampGrams(grams), household_label: label ? String(label).slice(0, 60) : null }).eq('id', itemId);
  return { ok: !error };
}

export async function createMeasure(foodId: string, label: string, grams: number) {
  const l = String(label ?? '').trim().slice(0, 40);
  if (!isId(foodId) || !l) return null;
  const { supabase, tenant } = await getContext();
  const { data } = await supabase.from('household_measures')
    .insert({ tenant_id: tenant.id, food_id: foodId, label: l, grams: clampGrams(grams) })
    .select('id, food_id, label, grams, tenant_id').single();
  return data ? { id: data.id, food_id: data.food_id, label: data.label, grams: Number(data.grams), shared: data.tenant_id == null } : null;
}

export async function deleteMeasure(measureId: string) {
  if (!isId(measureId)) return { ok: false };
  const { supabase } = await getContext();
  const { error } = await supabase.from('household_measures').delete().eq('id', measureId);
  return { ok: !error };
}

// ---------- Substituições ----------

const BASES = ['kcal', 'carbs', 'protein', 'fat'] as const;

export async function addSubstitution(itemId: string, foodId: string, grams: number, basis: string, position: number) {
  if (!isId(itemId) || !isId(foodId)) return null;
  const { supabase, tenant } = await getContext();
  const { data } = await supabase.from('item_substitutions')
    .insert({ tenant_id: tenant.id, item_id: itemId, food_id: foodId, grams: clampGrams(grams), basis: (BASES as readonly string[]).includes(basis) ? basis : 'kcal', position })
    .select('id').single();
  return data;
}

export async function setSubstitution(subId: string, grams: number, basis?: string) {
  if (!isId(subId)) return { ok: false };
  const { supabase } = await getContext();
  const row: Record<string, unknown> = { grams: clampGrams(grams) };
  if (basis && (BASES as readonly string[]).includes(basis)) row.basis = basis;
  const { error } = await supabase.from('item_substitutions').update(row).eq('id', subId);
  return { ok: !error };
}

export async function deleteSubstitution(subId: string) {
  if (!isId(subId)) return { ok: false };
  const { supabase } = await getContext();
  const { error } = await supabase.from('item_substitutions').delete().eq('id', subId);
  return { ok: !error };
}

export async function suggestSubstitutes(foodId: string): Promise<Food[]> {
  if (!isId(foodId)) return [];
  const { supabase } = await getContext();
  const { data } = await supabase.rpc('suggest_substitutes', { p_food: foodId, lim: 6 });
  return (data ?? []) as Food[];
}

export async function getMeasures(foodId: string) {
  if (!isId(foodId)) return [];
  const { supabase } = await getContext();
  const { data } = await supabase.from('household_measures').select('id, food_id, label, grams, tenant_id').eq('food_id', foodId).order('grams');
  return (data ?? []).map((r) => ({ id: r.id, food_id: r.food_id, label: r.label, grams: Number(r.grams), shared: r.tenant_id == null }));
}
