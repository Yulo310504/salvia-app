const TZ = 'America/Sao_Paulo';

/** Data de hoje em São Paulo, no formato AAAA-MM-DD (o servidor roda em UTC). */
export const todaySP = () => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date());

export function nowMinutesSP() {
  const [h, m] = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date()).split(':').map(Number);
  return h * 60 + m;
}

export const greetingSP = () => { const m = nowMinutesSP(); return m < 720 ? 'Bom dia' : m < 1080 ? 'Boa tarde' : 'Boa noite'; };

/** "12h30", "12:30", "7h" -> minutos desde a meia-noite. */
export function parseTimeLabel(t: string | null): number | null {
  const m = t?.match(/(\d{1,2})\s*[h:]\s*(\d{2})?/i);
  return m ? Number(m[1]) * 60 + Number(m[2] ?? 0) : null;
}

export const relDay = (iso: string) => {
  const d = new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date(iso));
  const t = new Date(new Date().toLocaleString('en-US', { timeZone: TZ }));
  const time = new Intl.DateTimeFormat('pt-BR', { timeZone: TZ, hour: '2-digit', minute: '2-digit' }).format(new Date(iso));
  if (d === todaySP()) return `hoje, ${time}`;
  t.setDate(t.getDate() - 1);
  if (d === new Intl.DateTimeFormat('en-CA').format(t)) return `ontem, ${time}`;
  return new Intl.DateTimeFormat('pt-BR', { timeZone: TZ, day: '2-digit', month: '2-digit' }).format(new Date(iso));
};
