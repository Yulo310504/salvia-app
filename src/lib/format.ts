export const num = (v: number | null | undefined, d = 1) =>
  v == null || !isFinite(Number(v)) ? '—' : Number(v).toLocaleString('pt-BR', { minimumFractionDigits: d, maximumFractionDigits: d });

export const date = (iso: string | null | undefined) =>
  iso ? new Date(iso.length === 10 ? iso + 'T12:00:00' : iso).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' }) : '—';

export const dateLong = (iso: string) =>
  new Date(iso).toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' });

export function age(birth: string | null): number | null {
  if (!birth) return null;
  const b = new Date(birth + 'T12:00:00');
  const n = new Date();
  let a = n.getFullYear() - b.getFullYear();
  if (n.getMonth() < b.getMonth() || (n.getMonth() === b.getMonth() && n.getDate() < b.getDate())) a--;
  return a;
}

export function imc(weight?: number | null, heightCm?: number | null) {
  if (!weight || !heightCm) return null;
  const v = weight / Math.pow(heightCm / 100, 2);
  const cls = v < 18.5 ? 'Baixo peso' : v < 25 ? 'Eutrofia' : v < 30 ? 'Sobrepeso' : 'Obesidade';
  return { value: v, cls };
}

/** Aceita "68,4" ou "68.4". Vazio vira null. */
export function parseNum(v: FormDataEntryValue | null): number | null {
  if (v == null) return null;
  const s = String(v).trim().replace(',', '.');
  if (!s) return null;
  const n = Number(s);
  return isFinite(n) ? n : null;
}
