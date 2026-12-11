import { getPatientContext } from '@/lib/patient';
import { todaySP } from '@/lib/time';
import { DiaryForm, DeleteEntry, Water } from './client';

export const dynamic = 'force-dynamic';

export default async function Diario() {
  const { supabase, patient, nutri } = await getPatientContext();
  const today = todaySP();
  const since = new Date(Date.now() - 6 * 864e5).toISOString().slice(0, 10);
  const [{ data: entries }, { data: water }, { data: plan }] = await Promise.all([
    supabase.from('food_diary').select('id, day, meal_name, photo_path, note, nutri_comment, created_at').gte('day', since).order('created_at', { ascending: false }),
    supabase.from('water_logs').select('id, ml, created_at').eq('day', today).order('created_at'),
    supabase.from('meal_plans').select('meals(name, position)').eq('status', 'active').is('deleted_at', null).maybeSingle(),
  ]);
  const paths = (entries ?? []).map((e) => e.photo_path).filter(Boolean) as string[];
  const urls = new Map<string, string>();
  if (paths.length) {
    const { data } = await supabase.storage.from('documents').createSignedUrls(paths, 3600);
    data?.forEach((d, i) => d.signedUrl && urls.set(paths[i], d.signedUrl));
  }
  const meals = ((plan?.meals ?? []) as { name: string; position: number }[]).sort((a, b) => a.position - b.position).map((m) => m.name);
  const byDay = new Map<string, NonNullable<typeof entries>>();
  (entries ?? []).forEach((e) => byDay.set(e.day, [...(byDay.get(e.day) ?? []), e]));
  const fmtDay = (d: string) => d === today ? 'Hoje' : new Date(d + 'T12:00').toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: '2-digit' });

  return (
    <>
      <header className="animate-rise">
        <h1 className="text-2xl font-bold tracking-tight">Diário alimentar</h1>
        <p className="text-[13px] text-ink-muted">Registre o que comeu, com foto se quiser. {nutri?.full_name?.split(' ')[0] ?? 'Seu nutricionista'} acompanha e comenta.</p>
      </header>
      <Water patientId={patient.id} tenantId={patient.tenant_id} day={today} goal={(patient as unknown as { water_goal_ml: number }).water_goal_ml ?? 2000} logs={water ?? []} />
      <DiaryForm patientId={patient.id} tenantId={patient.tenant_id} day={today} meals={meals} />
      {[...byDay.entries()].map(([day, list]) => (
        <section key={day} className="flex flex-col gap-2">
          <h2 className="eyebrow first-letter:uppercase">{fmtDay(day)}</h2>
          {list.map((e) => (
            <article key={e.id} className="card lift flex flex-col gap-2 p-3">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold">{e.meal_name ?? 'Registro'}</span>
                <span className="flex items-center gap-1 text-xs text-ink-muted">{new Date(e.created_at).toLocaleTimeString('pt-BR', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit' })}<DeleteEntry id={e.id} /></span>
              </div>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {e.photo_path && urls.get(e.photo_path) && <img src={urls.get(e.photo_path)} alt={`Foto do ${e.meal_name ?? 'prato'}`} className="max-h-72 w-full rounded-md object-cover" />}
              {e.note && <p className="text-[15px] leading-[22px]">{e.note}</p>}
              {e.nutri_comment && (
                <p className="rounded-[4px_14px_14px_14px] bg-primary-soft px-3 py-2 text-sm text-primary-ink"><b>{nutri?.full_name?.split(' ')[0] ?? 'Nutri'}:</b> {e.nutri_comment}</p>
              )}
            </article>
          ))}
        </section>
      ))}
      {!entries?.length && <p className="card text-ink-muted">Nenhum registro nos últimos 7 dias.</p>}
    </>
  );
}
