export interface Food {
  id: string; name: string; source: string; food_group: string | null; household: string | null;
  kcal: number | null; protein_g: number | null; carbs_g: number | null; fat_g: number | null;
  fiber_g: number | null; sodium_mg: number | null;
}
export type Basis = 'kcal' | 'carbs' | 'protein' | 'fat';
export interface Sub { id: string; grams: number; basis: Basis; position: number; food: Food }
export interface Measure { id: string; food_id: string; label: string; grams: number; shared: boolean }
export interface Item { id: string; grams: number; position: number; household_label: string | null; food: Food; subs: Sub[] }
export interface Meal { id: string; name: string; time_label: string | null; position: number; items: Item[] }
export interface Plan {
  id: string; name: string; status: 'draft' | 'active' | 'archived'; starts_on: string | null; ends_on: string | null;
  kcal_target: number | null; protein_target_g: number | null; carbs_target_g: number | null; fat_target_g: number | null;
}

export interface Totals { kcal: number; p: number; c: number; g: number; fiber: number; sodium: number; missing: number }
export const ZERO: Totals = { kcal: 0, p: 0, c: 0, g: 0, fiber: 0, sodium: 0, missing: 0 };

export function itemTotals(i: Item): Totals {
  const k = i.grams / 100, f = i.food;
  return {
    kcal: (f.kcal ?? 0) * k, p: (f.protein_g ?? 0) * k, c: (f.carbs_g ?? 0) * k, g: (f.fat_g ?? 0) * k,
    fiber: (f.fiber_g ?? 0) * k, sodium: (f.sodium_mg ?? 0) * k, missing: f.kcal == null ? 1 : 0,
  };
}
export const add = (a: Totals, b: Totals): Totals => ({
  kcal: a.kcal + b.kcal, p: a.p + b.p, c: a.c + b.c, g: a.g + b.g, fiber: a.fiber + b.fiber, sodium: a.sodium + b.sodium, missing: a.missing + b.missing,
});
export const mealTotals = (m: Meal) => m.items.map(itemTotals).reduce(add, ZERO);
export const planTotals = (meals: Meal[]) => meals.map(mealTotals).reduce(add, ZERO);

/** Distribuição calórica dos macros (4/4/9 kcal por grama). */
export function macroSplit(t: Totals) {
  const kp = t.p * 4, kc = t.c * 4, kg = t.g * 9, sum = kp + kc + kg || 1;
  return { p: (kp / sum) * 100, c: (kc / sum) * 100, g: (kg / sum) * 100 };
}

const BASIS_FIELD: Record<Basis, keyof Food> = { kcal: 'kcal', carbs: 'carbs_g', protein: 'protein_g', fat: 'fat_g' };
export const BASIS_LABEL: Record<Basis, string> = { kcal: 'calorias', carbs: 'carboidrato', protein: 'proteína', fat: 'gordura' };

/** Gramas do substituto que equivalem ao item original no critério escolhido. null se não der para calcular. */
export function equivalentGrams(original: Food, grams: number, sub: Food, basis: Basis): number | null {
  const f = BASIS_FIELD[basis];
  const a = original[f] as number | null, b = sub[f] as number | null;
  if (a == null || b == null || b <= 0 || a <= 0) return null;
  const g = (grams * a) / b;
  return Math.min(5000, Math.max(1, Math.round(g / 5) * 5)); // arredonda para 5 g
}
