'use client';
import { useState } from 'react';
import { imc, num } from '@/lib/format';
import { Submit } from '@/components/ui';
import type { Assessment } from '@/lib/types';

const toNum = (s: string) => { const n = Number(s.replace(',', '.')); return s.trim() && isFinite(n) ? n : null; };

export function AssessmentForm({ action, patientId, editing }: { action: (fd: FormData) => void; patientId: string; editing?: Assessment | null }) {
  const init = (v: number | null | undefined) => (v == null ? '' : String(v).replace('.', ','));
  const [w, setW] = useState(init(editing?.weight_kg));
  const [h, setH] = useState(init(editing?.height_cm));
  const [waist, setWaist] = useState(init(editing?.waist_cm));
  const [hip, setHip] = useState(init(editing?.hip_cm));
  const i = imc(toNum(w), toNum(h));
  const rcq = toNum(waist) && toNum(hip) ? toNum(waist)! / toNum(hip)! : null;
  const color = !i ? 'var(--ink-muted)' : i.cls === 'Eutrofia' ? 'var(--success)' : i.cls === 'Obesidade' ? 'var(--danger)' : 'var(--warning)';
  const F = (name: string, label: string, value?: string, set?: (v: string) => void, dflt?: number | null) => (
    <label className="flex flex-col gap-1">
      <span className="text-[13px] font-semibold text-ink-muted">{label}</span>
      {set ? <input className="field" name={name} inputMode="decimal" value={value} onChange={(e) => set(e.target.value)} />
        : <input className="field" name={name} inputMode="decimal" defaultValue={init(dflt)} />}
    </label>
  );
  return (
    <form action={action} className="flex flex-col gap-4">
      <input type="hidden" name="id" value={patientId} />
      {editing && <input type="hidden" name="eval" value={editing.id} />}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <label className="flex flex-col gap-1"><span className="text-[13px] font-semibold text-ink-muted">Data</span>
          <input className="field" type="date" name="assessed_on" defaultValue={editing?.assessed_on ?? new Date().toISOString().slice(0, 10)} /></label>
        {F('weight_kg', 'Peso (kg)', w, setW)}
        {F('height_cm', 'Altura (cm)', h, setH)}
        {F('waist_cm', 'Cintura (cm)', waist, setWaist)}
        {F('hip_cm', 'Quadril (cm)', hip, setHip)}
        {F('body_fat_pct', 'Gordura (%)', undefined, undefined, editing?.body_fat_pct)}
        {F('muscle_mass_kg', 'Massa muscular (kg)', undefined, undefined, editing?.muscle_mass_kg)}
        {F('water_pct', 'Água corporal (%)', undefined, undefined, editing?.water_pct)}
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div className="card-inner px-3 py-2.5"><div className="eyebrow">IMC calculado</div><div className="text-[22px] font-bold tabular-nums">{i ? num(i.value) : '—'}</div><div className="text-xs font-semibold" style={{ color }}>{i?.cls ?? 'Preencha peso e altura'}</div></div>
        <div className="card-inner px-3 py-2.5"><div className="eyebrow">Relação cintura-quadril</div><div className="text-[22px] font-bold tabular-nums">{rcq ? num(rcq, 2) : '—'}</div></div>
      </div>
      <label className="flex flex-col gap-1"><span className="text-[13px] font-semibold text-ink-muted">Evolução da consulta</span>
        <textarea className="field min-h-[88px] py-2.5" name="notes" defaultValue={editing?.notes ?? ''} placeholder="Como o paciente chegou, o que mudou no plano, próximos passos" /></label>
      <div className="flex justify-end gap-2">
        {editing && <a href={`?aba=avaliacoes`} className="tap flex min-h-[44px] items-center rounded-md border border-border px-4 font-semibold">Cancelar edição</a>}
        <Submit>{editing ? 'Salvar alterações' : 'Salvar avaliação'}</Submit>
      </div>
    </form>
  );
}

const TONES = [
  { id: 'leve', label: 'Leve', desc: 'Lembrete gentil' },
  { id: 'firme', label: 'Firme', desc: 'Cobrança direta' },
  { id: 'sem_filtro', label: 'Sem filtro', desc: 'Para quem pediu' },
];
const BANNED = /(peso|gord[ao]|\bkg\b|quilo|barriga|corpo|obes|magr)/i;

export function EsporroForm({ action, patientId, firstName }: { action: (fd: FormData) => void; patientId: string; firstName: string }) {
  const [tone, setTone] = useState('firme');
  const [text, setText] = useState('');
  const TPL: [string, string][] = [
    ['Cadê o checklist?', `${firstName}, o checklist está mais vazio que geladeira de estudante. Bora marcar o de hoje?`],
    ['Sumiu do app', `${firstName}, faz dias que você não aparece por aqui. Tá tudo bem? Me conta como está a rotina.`],
    ['Fim de semana liberou geral?', `Sábado e domingo viraram feriado da dieta, né, ${firstName}? Segunda a gente recomeça, combinado?`],
    ['Água, por favor', `${firstName}, 2 litros de água não se bebem sozinhos. Enche a garrafa agora.`],
    ['Esqueceu o exame', `${firstName}, ainda estou esperando o exame que combinamos. Manda pelo app quando puder.`],
  ];
  const warn = BANNED.test(text);
  const ok = text.trim().length >= 4 && !warn;
  return (
    <form action={action} className="flex flex-col gap-4">
      <input type="hidden" name="id" value={patientId} />
      <input type="hidden" name="tone" value={tone} />
      <fieldset>
        <legend className="eyebrow mb-1.5">Tom</legend>
        <div className="grid grid-cols-3 gap-2">
          {TONES.map((t) => (
            <button type="button" key={t.id} onClick={() => setTone(t.id)} aria-pressed={tone === t.id}
              className={`tap rounded-md px-3 py-2.5 text-left ${tone === t.id ? 'border-2 border-accent bg-accent-soft' : 'border border-surface-muted bg-surface'}`}>
              <div className="text-sm font-bold">{t.label}</div><div className="text-xs text-ink-muted">{t.desc}</div>
            </button>
          ))}
        </div>
      </fieldset>
      <div>
        <div className="eyebrow mb-1.5">Modelos prontos</div>
        <div className="flex flex-wrap gap-1.5">
          {TPL.map(([label, body]) => (
            <button type="button" key={label} onClick={() => setText(body)} className="tap min-h-[34px] rounded-full border border-border bg-surface px-3 text-[13px] font-semibold">{label}</button>
          ))}
        </div>
      </div>
      <label className="flex flex-col gap-1"><span className="text-[13px] font-semibold text-ink-muted">Mensagem</span>
        <textarea className="field min-h-[110px] py-2.5" name="body" value={text} onChange={(e) => setText(e.target.value)} maxLength={500} placeholder="Escreva o esporro…" /></label>
      {warn && <p role="alert" className="text-[13px] font-semibold text-danger">Tira o peso e o corpo da conversa: foca no hábito que ficou para trás.</p>}
      <div className="flex flex-wrap items-center gap-3">
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="push" defaultChecked className="h-[18px] w-[18px] accent-[var(--primary)]" />Enviar também como notificação</label>
        <button type="submit" disabled={!ok} className="tap ml-auto min-h-[44px] rounded-md border border-accent bg-accent px-5 text-[15px] font-bold text-white disabled:border-border disabled:bg-surface-muted disabled:text-ink-muted">Mandar o esporro</button>
      </div>
      <p className="text-xs text-ink-muted">Cobre hábitos, nunca peso ou corpo. Mensagens com essas palavras são bloqueadas.</p>
    </form>
  );
}
