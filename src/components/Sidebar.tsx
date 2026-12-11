'use client';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useRef } from 'react';
import { Icon, Leaf, type IconName } from './Icon';
import { Avatar } from './Avatar';
import type { Profile } from '@/lib/types';

const NAV: { href: string; label: string; icon: IconName; keys: string; soon?: boolean }[] = [
  { href: '/painel', label: 'Pacientes', icon: 'users', keys: 'P' },
  { href: '/agenda', label: 'Agenda', icon: 'calendar', keys: 'A' },
  { href: '/mensagens', label: 'Mensagens', icon: 'chat', keys: 'M' },
  { href: '/modelos', label: 'Modelos de dieta', icon: 'utensils', keys: 'D', soon: true },
  { href: '/aparencia', label: 'Aparência do app', icon: 'palette', keys: 'T' },
];

function Kbd({ children }: { children: string }) {
  return <kbd className="rounded-sm border border-b-2 border-border bg-bg px-1.5 font-sans text-[11px] font-semibold leading-4 text-ink-muted">{children}</kbd>;
}

export function Sidebar({ profile, appName, logo, signOut, pushSetup }: { profile: Profile; appName: string; logo?: string | null; signOut: () => void; pushSetup?: React.ReactNode }) {
  const path = usePathname();
  const router = useRouter();
  const gPressed = useRef(0);

  // Atalhos: G + letra navega, N novo paciente, / ou ⌘K busca.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t.closest('input, textarea, select, [contenteditable]')) return;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); document.getElementById('busca')?.focus(); return; }
      if (e.key === '/') { e.preventDefault(); document.getElementById('busca')?.focus(); return; }
      const k = e.key.toUpperCase();
      if (Date.now() - gPressed.current < 900) {
        const item = NAV.find((n) => n.keys === k && !n.soon);
        if (item) { router.push(item.href); gPressed.current = 0; return; }
      }
      if (k === 'G') { gPressed.current = Date.now(); return; }
      if (k === 'N') router.push('/pacientes/novo');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [router]);

  return (
    <aside className="flex w-full flex-col gap-5 border-b border-surface-muted bg-surface px-3.5 py-5 md:sticky md:top-0 md:h-screen md:w-[264px] md:flex-none md:border-b-0 md:border-r">
      <div className="flex items-center gap-2.5 px-1">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {logo ? <span className="flex h-10 w-10 items-center justify-center overflow-hidden rounded-md bg-white shadow-card"><img src={logo} alt="" className="h-8 w-8 object-contain" /></span>
          : <span className="flex h-10 w-10 items-center justify-center rounded-md bg-primary text-on-primary shadow-card"><Leaf size={22} /></span>}
        <div className="min-w-0"><div className="truncate text-[15px] font-bold">{appName}</div><div className="text-xs text-ink-muted">Painel do nutricionista</div></div>
      </div>
      <nav className="flex flex-col gap-0.5" aria-label="Menu principal">
        {NAV.map((n) => {
          const on = path.startsWith(n.href) || (n.href === '/painel' && path.startsWith('/pacientes'));
          return (
            <Link key={n.href} href={n.soon ? '#' : n.href} aria-disabled={n.soon}
              className={`group flex min-h-[44px] items-center gap-3 rounded-md px-3 text-[15px] font-semibold transition-colors ${on ? 'bg-primary-soft text-primary-ink' : 'text-ink-muted hover:bg-bg hover:text-ink'} ${n.soon ? 'cursor-not-allowed opacity-60' : ''}`}>
              <Icon name={n.icon} />
              <span className="flex-1">{n.label}</span>
              {n.soon ? <span className="text-[11px]">em breve</span>
                : <span className="flex gap-0.5 opacity-0 transition-opacity group-hover:opacity-100"><Kbd>G</Kbd><Kbd>{n.keys}</Kbd></span>}
            </Link>
          );
        })}
      </nav>
      <div className="card-inner flex flex-col gap-2 p-3">
        <div className="eyebrow">Ações rápidas</div>
        <Link href="/pacientes/novo" className="tap flex min-h-[40px] items-center gap-2 rounded-md border border-primary bg-primary px-2.5 text-sm font-semibold text-on-primary">
          <Icon name="plus" size={18} /><span className="flex-1">Novo paciente</span><Kbd>N</Kbd>
        </Link>
      </div>
      {pushSetup}
      <div className="mt-auto flex items-center gap-2.5 border-t border-surface-muted px-1 pt-3">
        <Avatar size={36} palette={profile.avatar?.palette} hair={profile.avatar?.hair} label={`Seu perfil, ${profile.full_name}`} badge />
        <div className="min-w-0 flex-1"><div className="truncate text-sm font-semibold">{profile.full_name}</div><div className="text-xs text-ink-muted">{profile.professional_id ?? 'CRN não informado'}</div></div>
        <form action={signOut}><button aria-label="Sair" className="tap flex h-9 w-9 items-center justify-center rounded-md text-ink-muted hover:text-ink"><Icon name="logout" size={18} /></button></form>
      </div>
    </aside>
  );
}
