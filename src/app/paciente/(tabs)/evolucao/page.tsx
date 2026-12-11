import { getPatientContext } from '@/lib/patient';
import { EvolutionChart } from './chart';

export const dynamic = 'force-dynamic';

export default async function Evolucao() {
  const { supabase } = await getPatientContext();
  const { data } = await supabase.from('assessments').select('assessed_on, weight_kg, body_fat_pct, muscle_mass_kg, waist_cm')
    .is('deleted_at', null).order('assessed_on');
  const rows = (data ?? []).map((r) => ({ date: r.assessed_on as string, weight: num(r.weight_kg), fat: num(r.body_fat_pct), muscle: num(r.muscle_mass_kg), waist: num(r.waist_cm) }));
  return (
    <>
      <header className="animate-rise">
        <h1 className="text-2xl font-bold tracking-tight">Sua evolução</h1>
        <p className="text-[13px] text-ink-muted">{rows.length ? `${rows.length} avaliações · última em ${new Date(rows.at(-1)!.date + 'T12:00').toLocaleDateString('pt-BR')}` : 'Ainda sem avaliações'}</p>
      </header>
      {rows.length ? <EvolutionChart rows={rows} /> : <div className="card text-ink-muted">Os gráficos aparecem depois da sua primeira avaliação.</div>}
    </>
  );
}
const num = (v: unknown) => (v == null ? null : Number(v));
