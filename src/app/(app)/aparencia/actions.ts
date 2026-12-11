'use server';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { getContext } from '@/lib/context';
import { contrast, isHex } from '@/lib/theme';

export async function saveAppearance(fd: FormData) {
  const { supabase, tenant, profile } = await getContext();
  if (profile.role !== 'nutri') redirect('/aparencia?erro=permissao');
  const primary = String(fd.get('primary') ?? '');
  const accent = String(fd.get('accent') ?? '');
  // Mesma regra da tela: texto branco precisa de contraste mínimo de 4,5:1.
  if (!isHex(primary) || contrast(primary, '#ffffff') < 4.5) redirect('/aparencia?erro=contraste');
  if (!isHex(accent) || contrast(accent, '#ffffff') < 4.5) redirect('/aparencia?erro=contraste');
  const font = ['manrope', 'inter', 'nunito', 'dm'].includes(String(fd.get('font'))) ? String(fd.get('font')) : 'manrope';
  const appName = String(fd.get('appName') ?? '').trim().slice(0, 40) || null;
  const logoRaw = String(fd.get('logoPath') ?? '');
  const logoPath = logoRaw && logoRaw.startsWith(`${tenant.id}/`) && /^[\w./-]+$/.test(logoRaw) ? logoRaw : null;
  const modules = Object.fromEntries(['ranking', 'bio', 'compras', 'dicas'].map((k) => [k, fd.get(k) === 'on']));
  await supabase.from('tenants').update({
    theme: { ...tenant.theme, primary, accent, font, appName, logoPath },
    modules: { ...tenant.modules, ...modules, ia: false },
  }).eq('id', tenant.id);
  revalidatePath('/', 'layout');
  redirect('/aparencia?ok=1');
}
