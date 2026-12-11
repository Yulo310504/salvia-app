import Link from 'next/link';
import { getPatientContext, level } from '@/lib/patient';
import { greetingSP, nowMinutesSP, parseTimeLabel, relDay, todaySP } from '@/lib/time';
import { Avatar } from '@/components/Avatar';
import { Icon, Leaf } from '@/components/Icon';
import { itemTotals, add, ZERO, type Food } from '@/lib/diet';
import { logoUrl } from '@/lib/theme';
import { Checklist, EsporroCard } from './widgets';
import { AppSetup } from './app-setup';
import { NextAppointment } from './appointment';

export const dynamic = 'force-dynamic';

export default async function Inicio({ searchParams }: { searchParams: Promise<{ pre?: string }> }) {
  const { pre } = await searchParams;
  const { supabase, patient, tenant, nutri } = await getPatientContext();
  const today = todaySP();

  const [{ data: logs }, { data: items }, { data: esp }, { data: plan }, { count: pendingForms }, { data: firstForm }, { data: appt }, { data: water }] = await Promise.all([
    supabase.from('checklist_logs').select('day, item_id, item:checklist_items(xp)'),
    supabase.from('checklist_items').select('id, label, xp').eq('active', true).order('xp'),
    supabase.from('esporros').select('id, tone, body, created_at').is('read_at', null).is('deleted_at', null).order('created_at', { ascending: false }).limit(1).maybeSingle(),
    supabase.from('meal_plans').select('id, meals(id, name, time_label, position, meal_items(grams, food:foods(kcal, protein_g, carbs_g, fat_g)))').eq('status', 'active').is('deleted_at', null).maybeSingle(),
    supabase.from('form_requests').select('id', { count: 'exact', head: true }).is('answered_at', null),
    supabase.from('form_requests').select('id').is('answered_at', null).order('sent_at').limit(1).maybeSingle(),
    supabase.from('appointments').select('id, starts_at, kind, location, status').gt('starts_at', new Date().toISOString()).in('status', ['agendada', 'confirmada', 'cancelada']).order('starts_at').limit(1).maybeSingle(),
    supabase.from('water_logs').select('ml').eq('day', today),
  ]);
  const waterMl = (water ?? []).reduce((s2, w) => s2 + w.ml, 0);
  const waterGoal = (patient as unknown as { water_goal_ml?: number }).water_goal_ml ?? 2000;

  const xp = (logs ?? []).reduce((s, l) => s + ((l.item as unknown as { xp: number } | null)?.xp ?? 0), 0);
  const lv = level(xp);
  const doneToday = new Set((logs ?? []).filter((l) => l.day === today).map((l) => l.item_id));
  // Sequência: dias seguidos (até ontem ou hoje) com pelo menos um item marcado.
  const days = new Set((logs ?? []).map((l) => l.day));
  let streak = 0;
  for (let d = new Date(today + 'T12:00:00'); ; d.setDate(d.getDate() - 1)) {
    const key = d.toISOString().slice(0, 10);
    if (days.has(key)) streak++;
    else if (key !== today) break;
  }

  type M = { id: string; name: string; time_label: string | null; position: number; meal_items: { grams: number; food: Food }[] };
  const meals = ((plan?.meals ?? []) as unknown as M[]).sort((a, b) => a.position - b.position);
  const now = nowMinutesSP();
  const nextMeal = meals.find((m) => (parseTimeLabel(m.time_label) ?? 0) + 60 >= now) ?? meals[0];
  const nextTotals = nextMeal ? nextMeal.meal_items.map((i) => itemTotals({ id: '', position: 0, household_label: null, subs: [], grams: Number(i.grams), food: i.food })).reduce(add, ZERO) : null;
  const nutriName = nutri?.full_name ?? 'Seu nutricionista';

  return (
    <>
      <header className="animate-rise flex items-center justify-between">
        <div className="flex items-center gap-3">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {tenant.theme.logoPath ? <span className="flex h-11 w-11 items-center justify-center overflow-hidden rounded-md bg-white shadow-card"><img src={logoUrl(tenant.theme.logoPath)!} alt="" className="h-9 w-9 object-contain" /></span>
            : <Avatar size={44} seed={nutri?.id} palette={nutri?.avatar?.palette} hair={nutri?.avatar?.hair} label={`Avatar de ${nutriName}`} badge />}
          <div><div className="text-[13px] font-semibold">{tenant.theme.appName || tenant.name}</div><div className="text-[13px] text-ink-muted">{nutriName}</div></div>
        </div>
        <Avatar size={40} seed={patient.id} palette={patient.avatar?.palette} hair={patient.avatar?.hair} label={`Seu perfil, ${patient.full_name}`} />
      </header>

      <h1 className="animate-rise text-[32px] font-bold leading-10 tracking-tight" style={{ animationDelay: '60ms' }}>{greetingSP()}, {patient.full_name.split(' ')[0]}</h1>

      {pre === 'ok' && <p role="status" className="animate-rise flex items-center gap-2 rounded-md bg-primary-soft px-3 py-2.5 text-sm font-semibold text-primary-ink"><Icon name="check" size={18} />Respostas enviadas. {nutriName.split(' ')[0]} vai ler antes da consulta.</p>}

      {esp && (
        <EsporroCard id={esp.id} tone={esp.tone} body={esp.body} when={relDay(esp.created_at)} nutriName={nutriName}
          avatar={<Avatar size={28} seed={nutri?.id} palette={nutri?.avatar?.palette} hair={nutri?.avatar?.hair} label={nutriName} />} />
      )}

      {appt && (
        <NextAppointment id={appt.id} kind={appt.kind} location={appt.location} status={appt.status}
          when={new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', weekday: 'long', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }).format(new Date(appt.starts_at))} />
      )}

      <div className="grid grid-cols-2 gap-3">
        <section className="card lift animate-rise col-span-2" style={{ animationDelay: '100ms' }}>
          <div className="flex items-baseline justify-between">
            <div className="eyebrow">Nível <span className="ml-1 text-[28px] font-bold normal-case leading-8 tracking-tight text-accent">{lv.level}</span></div>
            <div className="text-[13px] tabular-nums text-ink-muted">{lv.into} / {lv.next} XP</div>
          </div>
          <div className="mt-2 h-2.5 overflow-hidden rounded-sm bg-surface-muted"><div className="animate-grow h-full rounded-sm bg-accent" style={{ width: `${(lv.into / lv.next) * 100}%` }} /></div>
          <div className="mt-3 grid grid-cols-2 gap-2">
            <div className="card-inner flex items-center gap-2 px-2.5 py-2"><span className="flex h-8 w-8 items-center justify-center rounded-[10px] bg-accent-soft text-accent"><Icon name="check" size={18} /></span><div><div className="font-bold leading-5">{streak} {streak === 1 ? 'dia' : 'dias'}</div><div className="text-xs text-ink-muted">sequência</div></div></div>
            <div className="card-inner flex items-center gap-2 px-2.5 py-2"><span className="flex h-8 w-8 items-center justify-center rounded-[10px] bg-accent-soft text-accent"><Leaf size={18} /></span><div><div className="font-bold leading-5">{xp.toLocaleString('pt-BR')} XP</div><div className="text-xs text-ink-muted">no total</div></div></div>
          </div>
        </section>

        {nextMeal ? (
          <section className="card lift animate-rise col-span-2 flex flex-col gap-1" style={{ animationDelay: '160ms' }}>
            <div className="eyebrow !text-primary">Próxima refeição · {nextMeal.name}{nextMeal.time_label ? ` · ${nextMeal.time_label}` : ''}</div>
            <div className="mt-2 grid grid-cols-3 gap-2">
              <div className="card-inner px-2.5 py-2"><div className="font-bold tabular-nums">{Math.round(nextTotals!.kcal)}</div><div className="text-xs text-ink-muted">kcal</div></div>
              <div className="card-inner px-2.5 py-2"><div className="font-bold tabular-nums">{Math.round(nextTotals!.p)} g</div><div className="text-xs text-ink-muted">proteína</div></div>
              <div className="card-inner px-2.5 py-2"><div className="font-bold">{nextMeal.meal_items.length}</div><div className="text-xs text-ink-muted">alimentos</div></div>
            </div>
            <Link href="/paciente/dieta" className="tap mt-3 flex min-h-[44px] items-center justify-center rounded-md border border-primary bg-primary font-semibold text-on-primary">Ver dieta de hoje</Link>
          </section>
        ) : (
          <section className="card col-span-2 text-[15px] text-ink-muted">Sua dieta aparece aqui assim que {nutriName.split(' ')[0]} publicar o plano.</section>
        )}

        <Link href="/paciente/diario" className="card lift animate-rise flex flex-col gap-1.5" style={{ animationDelay: '180ms' }}>
          <div className="eyebrow">Água</div>
          <div className="text-xl font-bold tabular-nums">{(waterMl / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 2 })}<span className="text-[13px] font-semibold text-ink-muted"> / {(waterGoal / 1000).toLocaleString('pt-BR')} L</span></div>
          <div className="h-2 overflow-hidden rounded-sm bg-surface-muted"><div className="h-full rounded-sm bg-info" style={{ width: `${Math.min(100, (waterMl / waterGoal) * 100)}%` }} /></div>
          <span className="text-[13px] font-semibold text-info">+ Registrar</span>
        </Link>
        <Link href="/paciente/diario" className="card lift animate-rise flex flex-col gap-1.5" style={{ animationDelay: '200ms' }}>
          <div className="eyebrow">Diário</div>
          <div className="text-[15px] font-bold leading-5">Foto do prato</div>
          <span className="text-[13px] text-ink-muted">Mostre o que comeu hoje</span>
          <span className="mt-auto text-[13px] font-semibold text-primary">+ Registrar</span>
        </Link>

        {(pendingForms ?? 0) > 0 && firstForm && (
          <Link href={`/paciente/pre-consulta/${firstForm.id}`} className="card lift animate-rise col-span-2 flex items-center gap-3" style={{ animationDelay: '200ms' }}>
            <span className="flex h-10 w-10 items-center justify-center rounded-md bg-primary-soft text-primary-ink"><Icon name="file" /></span>
            <span className="flex-1"><span className="block font-bold">Pré-consulta pendente</span><span className="block text-[13px] text-ink-muted">Cerca de 2 minutos</span></span>
            <span className="font-semibold text-primary">Responder</span>
          </Link>
        )}
      </div>

      <Link href="/paciente/enviar" className="card lift flex items-center gap-3">
        <span className="flex h-10 w-10 items-center justify-center rounded-md bg-surface-muted text-ink"><Icon name="upload" /></span>
        <span className="flex-1"><span className="block font-bold">Enviar exame ou documento</span><span className="block text-[13px] text-ink-muted">PDF ou foto, direto para o seu prontuário</span></span>
      </Link>

      <AppSetup patientId={patient.id} tenantId={patient.tenant_id} appName={tenant.theme.appName || tenant.name} />

      <Checklist items={(items ?? []).map((i) => ({ ...i, done: doneToday.has(i.id) }))} day={today} patientId={patient.id} tenantId={patient.tenant_id} />
    </>
  );
}
