import type { Hair, Palette } from '@/lib/types';

const PAL: Record<Palette, [string, string, string]> = {
  sage: ['#e2ece5', '#3b6a50', '#2b4f3b'],
  blue: ['#dde8f2', '#2c628c', '#1f4766'],
  peach: ['#fbe8da', '#c2560f', '#8f3e08'],
  lilac: ['#ebe4f1', '#7a4b8f', '#55306a'],
  sand: ['#efe9dc', '#8a6a2f', '#5e4720'],
};

function HairShape({ hair, color }: { hair: Hair; color: string }) {
  switch (hair) {
    case 'bun': return <><circle cx="20" cy="7.5" r="3.8" fill={color} /><path d="M13 15a7 7 0 0 1 14 0z" fill={color} /></>;
    case 'long': return <path d="M12.5 17a7.5 7.5 0 0 1 15 0v7h-2.2v-7a5.3 5.3 0 0 0-10.6 0v7h-2.2z" fill={color} />;
    case 'short': return <path d="M13 14.5a7 7 0 0 1 14 0c-3-2-6-2.5-9-1.2-2 .8-3.5 1-5 1.2z" fill={color} />;
    case 'cap': return <><path d="M12.6 14a7.4 7.4 0 0 1 14.8 0z" fill={color} /><rect x="11" y="13" width="18" height="2.4" rx="1.2" fill={color} /></>;
  }
}

/** Avatar ilustrado (sem iniciais). Variante estável a partir de um id quando não há escolha salva. */
export function Avatar({ size = 36, palette, hair, seed, label, badge }: {
  size?: number; palette?: Palette; hair?: Hair; seed?: string; label: string; badge?: boolean;
}) {
  const pals = Object.keys(PAL) as Palette[];
  const hairs: Hair[] = ['bun', 'long', 'short', 'cap'];
  const h = seed ? [...seed].reduce((a, c) => a + c.charCodeAt(0), 0) : 0;
  const p = palette ?? pals[h % pals.length];
  const hr = hair ?? hairs[h % hairs.length];
  const [bg, fg, dk] = PAL[p];
  return (
    <span role="img" aria-label={label} className="relative inline-flex flex-none" style={{ width: size, height: size }}>
      <span className="block overflow-hidden rounded-full" style={{ width: size, height: size }}>
        <svg width={size} height={size} viewBox="0 0 40 40" aria-hidden="true" className="block">
          <rect width="40" height="40" fill={bg} />
          <circle cx="20" cy="17" r="7" fill={fg} />
          <path d="M6 40c1.5-8.5 7-13 14-13s12.5 4.5 14 13z" fill={fg} />
          <HairShape hair={hr} color={dk} />
        </svg>
      </span>
      {badge && (
        <span className="absolute -bottom-0.5 -right-0.5 flex items-center justify-center rounded-full border-2 border-surface bg-primary text-on-primary"
          style={{ width: size * 0.42, height: size * 0.42 }}>
          <svg width={size * 0.24} height={size * 0.24} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.4} strokeLinecap="round" aria-hidden="true">
            <path d="M11 20A7 7 0 0 1 9.8 6.1C15.5 5 17 4.5 19 2c1 2 2 4.2 1 8-1.6 6-6 10-9 10z" />
          </svg>
        </span>
      )}
    </span>
  );
}
