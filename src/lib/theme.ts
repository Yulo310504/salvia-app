import type { FontKey, Theme } from './types';

const hex = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const toHex = (c: number[]) => '#' + c.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('');
export const mix = (a: string, b: string, w: number) => { const x = hex(a), y = hex(b); return toHex(x.map((v, i) => v * (1 - w) + y[i] * w)); };
export const isHex = (h: string) => /^#[0-9a-fA-F]{6}$/.test(h);

function lum(h: string) {
  const c = hex(h).map((v) => v / 255).map((v) => (v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}
export function contrast(a: string, b: string) {
  const x = lum(a), y = lum(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

export const FONTS: Record<FontKey, { name: string; stack: string }> = {
  manrope: { name: 'Manrope', stack: "'Manrope'" },
  inter: { name: 'Inter', stack: "'Inter'" },
  nunito: { name: 'Nunito Sans', stack: "'Nunito Sans'" },
  dm: { name: 'DM Sans', stack: "'DM Sans'" },
};

/** Variáveis CSS que o tema do nutricionista sobrescreve (claro e escuro). */
export function themeVars(t: Partial<Theme> | null | undefined): Record<string, string> {
  const primary = t?.primary && isHex(t.primary) ? t.primary : '#3b6a50';
  const accent = t?.accent && isHex(t.accent) ? t.accent : '#c2560f';
  const font = FONTS[(t?.font as FontKey) ?? 'manrope'] ?? FONTS.manrope;
  return {
    '--primary': primary,
    '--primary-soft': mix(primary, '#ffffff', 0.85),
    '--primary-ink': mix(primary, '#000000', 0.25),
    '--primary-dark': mix(primary, '#ffffff', 0.45),
    '--primary-soft-dark': mix(primary, '#111613', 0.7),
    '--primary-ink-dark': mix(primary, '#ffffff', 0.6),
    '--accent': accent,
    '--accent-soft': mix(accent, '#ffffff', 0.85),
    '--accent-ink': mix(accent, '#000000', 0.25),
    '--font-sans': font.stack,
  };
}

/** CSS do tema do tenant, aplicado em :root (claro) e no modo escuro. */
export function themeCss(t: Partial<Theme> | null | undefined): string {
  const v = themeVars(t);
  const light = `--primary:${v['--primary']};--primary-soft:${v['--primary-soft']};--primary-ink:${v['--primary-ink']};--accent:${v['--accent']};--accent-soft:${v['--accent-soft']};--accent-ink:${v['--accent-ink']};--font-sans:${v['--font-sans']};`;
  const dark = `--primary:${v['--primary-dark']};--primary-soft:${v['--primary-soft-dark']};--primary-ink:${v['--primary-ink-dark']};--accent:${mix(v['--accent'], '#ffffff', 0.3)};--accent-soft:${mix(v['--accent'], '#111613', 0.78)};--accent-ink:${mix(v['--accent'], '#ffffff', 0.45)};`;
  return `:root{${light}}@media (prefers-color-scheme: dark){:root:not([data-theme='light']){${dark}}}`;
}

/** URL pública do logo do consultório (bucket "branding"). */
export const logoUrl = (path: string | null | undefined) =>
  path ? `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/branding/${path}` : null;
