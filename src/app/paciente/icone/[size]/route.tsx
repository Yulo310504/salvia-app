import { ImageResponse } from 'next/og';
import { currentPatientBrand } from '@/lib/tenant-public';
import { isHex, logoUrl } from '@/lib/theme';

export const dynamic = 'force-dynamic';

// Ícone do app: logo do consultório sobre fundo branco; sem logo, folha branca na cor do nutricionista.
export async function GET(req: Request, { params }: { params: Promise<{ size: string }> }) {
  const { size: s } = await params;
  const size = [96, 180, 192, 512].includes(Number(s)) ? Number(s) : 192;
  const maskable = new URL(req.url).searchParams.has('maskable');
  const { theme } = await currentPatientBrand();
  const color = theme.primary && isHex(theme.primary) ? theme.primary : '#3b6a50';
  const leaf = size * (maskable ? 0.42 : 0.56);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M11 20A7 7 0 0 1 9.8 6.1C15.5 5 17 4.5 19 2c1 2 2 4.2 1 8-1.6 6-6 10-9 10z"/><path d="M2 21c0-3 1.9-5.4 5.1-6"/></svg>`;
  const logo = logoUrl(theme.logoPath);
  if (logo) {
    const inner = size * (maskable ? 0.6 : 0.78);
    return new ImageResponse(
      (
        <div style={{ width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#ffffff' }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img width={inner} height={inner} alt="" src={logo} style={{ objectFit: 'contain' }} />
        </div>
      ),
      { width: size, height: size, headers: { 'Cache-Control': 'private, max-age=300' } },
    );
  }
  return new ImageResponse(
    (
      <div style={{ width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', background: color }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img width={leaf} height={leaf} alt="" src={`data:image/svg+xml;utf8,${encodeURIComponent(svg)}`} />
      </div>
    ),
    { width: size, height: size, headers: { 'Cache-Control': 'private, max-age=300' } },
  );
}
