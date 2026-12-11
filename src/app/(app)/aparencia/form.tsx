'use client';
import { useState } from 'react';
import { contrast, FONTS, isHex, logoUrl, mix } from '@/lib/theme';
import { createClient } from '@/lib/supabase/client';
import { Leaf } from '@/components/Icon';
import { Submit } from '@/components/ui';
import type { FontKey, Modules, Theme } from '@/lib/types';

const SWATCHES = ['#3b6a50', '#2f6b6b', '#2c628c', '#3f4f8f', '#7a4b8f', '#9a3f63', '#b4533a', '#5b5f2a'];
const ACCENTS = ['#c2560f', '#b3570e', '#2c628c', '#9a3f63'];
const MODS: [keyof Modules, string, string][] = [
  ['ranking', 'Ranking de pacientes', 'Opcional, por apelido e pontos de hábitos'],
  ['bio', 'Bioimpedância', 'Fichas e gráficos de composição corporal'],
  ['compras', 'Lista de compras', 'Gerada a partir da dieta'],
  ['dicas', 'Dicas diárias', 'Uma dica por dia por notificação'],
];

export function AppearanceForm({ action, theme, modules, fallbackName, tenantId }: { action: (fd: FormData) => void; theme: Theme; modules: Modules; fallbackName: string; tenantId: string }) {
  const [logo, setLogo] = useState<string | null>(theme.logoPath ?? null);
  const [logoMsg, setLogoMsg] = useState('');
  const [primary, setPrimary] = useState(theme.primary);
  const [accent, setAccent] = useState(theme.accent);
  const [font, setFont] = useState<FontKey>(theme.font ?? 'manrope');
  const [name, setName] = useState(theme.appName ?? fallbackName);
  const [mods, setMods] = useState(modules);
  const valid = isHex(primary);
  const cr = valid ? contrast(primary, '#ffffff') : 0;
  const pass = valid && cr >= 4.5;
  const c = valid ? primary : '#3b6a50';

  return (
    <form action={action} className="flex flex-wrap items-start gap-5">
      <input type="hidden" name="primary" value={primary} />
      <input type="hidden" name="accent" value={accent} />
      <input type="hidden" name="font" value={font} />
      <input type="hidden" name="logoPath" value={logo ?? ''} />
      <div className="flex min-w-0 flex-[999_1_560px] flex-col gap-4">
        <section className="card lift flex flex-col gap-3">
          <h2 className="font-bold">Marca</h2>
          <label className="flex flex-col gap-1"><span className="text-[13px] font-semibold text-ink-muted">Nome do app</span>
            <input className="field" name="appName" value={name} onChange={(e) => setName(e.target.value)} maxLength={40} /></label>
          <div className="flex flex-wrap items-end gap-3">
            {[56, 36, 20].map((s) => (
              <span key={s} className="flex items-center justify-center overflow-hidden shadow-card" style={{ width: s, height: s, borderRadius: s / 4, background: logo ? '#ffffff' : c }}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {logo ? <img src={logoUrl(logo)!} alt="" style={{ width: s * 0.8, height: s * 0.8, objectFit: 'contain' }} /> : <Leaf size={s / 2} color="#fff" />}
              </span>
            ))}
            <label className="tap flex min-h-[40px] cursor-pointer items-center rounded-md border border-border bg-surface px-3 text-sm font-semibold">
              {logo ? 'Trocar logo' : 'Enviar logo'}
              <input type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" className="sr-only" onChange={async (e) => {
                const f = e.target.files?.[0]; if (!f) return;
                if (f.size > 2 * 1024 * 1024) return setLogoMsg('Use uma imagem de até 2 MB.');
                setLogoMsg('Enviando…');
                const ext = f.type === 'image/svg+xml' ? 'svg' : (f.type.split('/')[1] || 'png').replace('jpeg', 'jpg');
                const path = `${tenantId}/logo-${Date.now()}.${ext}`;
                const { error } = await createClient().storage.from('branding').upload(path, f, { contentType: f.type });
                if (error) return setLogoMsg('Não foi possível enviar o logo.');
                setLogo(path); setLogoMsg('Logo pronto. Publique as alterações para aplicar.');
              }} />
            </label>
            {logo && <button type="button" onClick={() => { setLogo(null); setLogoMsg('O ícone volta a ser a folha ao publicar.'); }} className="text-sm font-semibold text-ink-muted">Remover</button>}
          </div>
          <p className="text-xs text-ink-muted">{logoMsg || 'PNG ou SVG quadrado, fundo transparente, até 2 MB. Vira o ícone do app e o favicon.'}</p>
        </section>
        <section className="card lift flex flex-col gap-3">
          <h2 className="font-bold">Cor principal</h2>
          <div className="flex flex-wrap items-center gap-2.5">
            {SWATCHES.map((h) => (
              <button type="button" key={h} aria-label={`Cor ${h}`} aria-pressed={primary === h} onClick={() => setPrimary(h)}
                className="h-10 w-10 rounded-md transition-transform hover:scale-110" style={{ background: h, boxShadow: primary === h ? `0 0 0 2px #fff, 0 0 0 4px ${h}` : 'none' }} />
            ))}
            <label className="flex min-h-[40px] items-center gap-1.5 rounded-md border border-border-strong bg-surface px-2.5">
              <span className="text-[13px] text-ink-muted">Hex</span>
              <input aria-label="Cor em hexadecimal" value={primary} onChange={(e) => setPrimary(e.target.value.trim())} className="w-[84px] bg-transparent font-mono text-sm outline-none" />
            </label>
          </div>
          <p role="status" className={`card-inner px-3 py-2.5 text-sm font-semibold ${pass ? 'text-success' : 'text-danger'}`}>
            {!valid ? 'Cor inválida' : `Contraste ${num1(cr)}:1 com texto branco · ${pass ? 'aprovado' : 'clara demais (mínimo 4,5:1)'}`}
          </p>
        </section>
        <section className="card lift flex flex-col gap-3">
          <h2 className="font-bold">Cor da gamificação</h2>
          <div className="flex gap-2.5">
            {ACCENTS.map((h) => (
              <button type="button" key={h} aria-label={`Destaque ${h}`} aria-pressed={accent === h} onClick={() => setAccent(h)}
                className="h-10 w-10 rounded-md transition-transform hover:scale-110" style={{ background: h, boxShadow: accent === h ? `0 0 0 2px #fff, 0 0 0 4px ${h}` : 'none' }} />
            ))}
          </div>
        </section>
        <section className="card lift flex flex-col gap-3">
          <h2 className="font-bold">Fonte</h2>
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            {(Object.keys(FONTS) as FontKey[]).map((k) => (
              <button type="button" key={k} onClick={() => setFont(k)} aria-pressed={font === k}
                className={`tap rounded-md p-3 text-left ${font === k ? 'border-2 border-primary bg-bg' : 'border border-surface-muted bg-surface'}`}>
                <div style={{ fontFamily: FONTS[k].stack }} className="text-[26px] font-bold leading-8">Aa</div>
                <div style={{ fontFamily: FONTS[k].stack }} className="text-sm">Bom dia, Marina</div>
                <div className="mt-1 text-xs text-ink-muted">{FONTS[k].name}</div>
              </button>
            ))}
          </div>
        </section>
        <section className="card lift flex flex-col">
          <h2 className="mb-1 font-bold">Módulos do app</h2>
          {MODS.map(([k, label, desc]) => (
            <label key={k} className="flex cursor-pointer items-center gap-3 border-t border-surface-muted py-2.5">
              <span className="flex-1"><span className="block text-[15px] font-semibold">{label}</span><span className="block text-[13px] text-ink-muted">{desc}</span></span>
              <input type="checkbox" name={k} checked={mods[k]} onChange={() => setMods({ ...mods, [k]: !mods[k] })} className="peer sr-only" />
              <span aria-hidden="true" className={`flex h-7 w-12 flex-none rounded-full p-[3px] transition-colors ${mods[k] ? 'justify-end bg-primary' : 'justify-start bg-border'} peer-focus-visible:ring-2 peer-focus-visible:ring-offset-2`}>
                <span className="h-[22px] w-[22px] rounded-full bg-white shadow" />
              </span>
            </label>
          ))}
        </section>
        <div className="flex justify-end">{pass ? <Submit>Publicar alterações</Submit> : <button disabled className="min-h-[44px] rounded-md border border-border bg-surface-muted px-4 font-semibold text-ink-muted">Publicar alterações</button>}</div>
      </div>

      <aside className="flex min-w-0 flex-[1_1_320px] flex-col items-center gap-2 md:sticky md:top-6 md:max-w-[360px]" aria-label="Prévia do app do paciente">
        <div className="flex h-[600px] w-[300px] flex-col overflow-hidden rounded-[36px] border-8 border-[#1b2420] bg-[#f6f7f5] text-[#1b2420] shadow-lift" style={{ fontFamily: FONTS[font].stack }}>
          <div className="flex flex-1 flex-col gap-3 px-3.5 py-5">
            <div className="flex items-center gap-2.5"><span className="flex h-8 w-8 items-center justify-center overflow-hidden rounded-[10px]" style={{ background: logo ? '#fff' : c }}>{/* eslint-disable-next-line @next/next/no-img-element */}{logo ? <img src={logoUrl(logo)!} alt="" className="h-6 w-6 object-contain" /> : <Leaf size={16} color="#fff" />}</span><span className="text-[13px] font-bold">{name}</span></div>
            <div className="text-2xl font-bold tracking-tight">Bom dia, Marina</div>
            <div className="rounded-[14px] border border-[#e3e9e4] bg-white p-3">
              <div className="flex justify-between text-[11px] font-bold uppercase text-[#55615a]"><span>Nível <b className="text-xl" style={{ color: accent }}>7</b></span><span className="normal-case">1.240 / 1.500 XP</span></div>
              <div className="mt-1.5 h-2 overflow-hidden rounded-sm bg-[#edf1ee]"><div className="h-full w-[83%] rounded-sm" style={{ background: accent }} /></div>
            </div>
            <div className="flex flex-col gap-1.5 rounded-[14px] border border-[#e3e9e4] bg-white p-3">
              <div className="text-[11px] font-bold uppercase" style={{ color: c }}>Agora · Almoço</div>
              <div className="text-sm font-semibold">Arroz integral, feijão, frango e salada</div>
              <div className="mt-1 flex min-h-[38px] items-center justify-center rounded-[10px] text-[13px] font-bold text-white" style={{ background: c }}>Marcar como feito</div>
            </div>
            <div className="rounded-[14px] p-3" style={{ background: mix(c, '#ffffff', 0.85), color: mix(c, '#000000', 0.25) }}>
              <div className="text-[11px] font-bold uppercase">Dica do dia</div><div className="text-sm font-semibold">Água antes do almoço</div>
            </div>
          </div>
        </div>
        <p className="text-xs text-ink-muted">Prévia ao vivo do app do paciente</p>
      </aside>
    </form>
  );
}

function num1(v: number) { return v.toFixed(1).replace('.', ','); }
