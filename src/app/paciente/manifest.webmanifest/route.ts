import { currentPatientBrand } from '@/lib/tenant-public';
import { isHex } from '@/lib/theme';

export const dynamic = 'force-dynamic';

// Manifesto por consultório: nome e cor do nutricionista na tela inicial do celular.
export async function GET() {
  const { name, theme } = await currentPatientBrand();
  const color = theme.primary && isHex(theme.primary) ? theme.primary : '#3b6a50';
  const manifest = {
    name, short_name: name.length > 12 ? name.split(' ')[0] : name,
    start_url: '/paciente', scope: '/paciente', display: 'standalone', orientation: 'portrait',
    background_color: '#f6f7f5', theme_color: color, lang: 'pt-BR',
    icons: [
      { src: '/paciente/icone/192', sizes: '192x192', type: 'image/png' },
      { src: '/paciente/icone/512', sizes: '512x512', type: 'image/png' },
      { src: '/paciente/icone/512?maskable=1', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  };
  return new Response(JSON.stringify(manifest), { headers: { 'Content-Type': 'application/manifest+json', 'Cache-Control': 'private, max-age=300' } });
}
