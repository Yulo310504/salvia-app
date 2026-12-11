export type Role = 'admin' | 'nutri' | 'staff' | 'patient';
export type Palette = 'sage' | 'blue' | 'peach' | 'lilac' | 'sand';
export type Hair = 'bun' | 'long' | 'short' | 'cap';

export interface Theme { primary: string; accent: string; font: FontKey; appName: string | null; logoPath: string | null }
export type FontKey = 'manrope' | 'inter' | 'nunito' | 'dm';
export interface Modules { ranking: boolean; bio: boolean; compras: boolean; dicas: boolean; ia: boolean }

export interface Tenant { id: string; slug: string; name: string; theme: Theme; modules: Modules; plan: string }
export interface Profile { id: string; tenant_id: string | null; role: Role; full_name: string; professional_id: string | null; avatar: { palette: Palette; hair: Hair } }

export interface Patient {
  id: string; tenant_id: string; user_id: string | null; full_name: string; birth_date: string | null; sex: string | null;
  phone: string | null; email: string | null; occupation: string | null; goal: string | null; city: string | null;
  avatar: { palette: Palette; hair: Hair }; archived_at: string | null; created_at: string;
}

export interface Assessment {
  id: string; patient_id: string; assessed_on: string; weight_kg: number | null; height_cm: number | null;
  waist_cm: number | null; hip_cm: number | null; body_fat_pct: number | null; muscle_mass_kg: number | null;
  water_pct: number | null; notes: string | null;
}

export type Tone = 'leve' | 'firme' | 'sem_filtro';
export interface Esporro { id: string; tone: Tone; body: string; push: boolean; created_at: string; read_at: string | null }
