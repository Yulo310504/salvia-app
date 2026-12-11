'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';

const TABS = [
  { href: '/paciente', label: 'Início', d: 'M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z' },
  { href: '/paciente/dieta', label: 'Dieta', d: 'M4 3v8a3 3 0 0 0 3 3v7M10 3v8M7 3v8M17 21V3c-2 1-3 4-3 7s1 4 3 4' },
  { href: '/paciente/diario', label: 'Diário', d: 'M4 4h16v16H4zM8 9h8M8 13h8M8 17h5' },
  { href: '/paciente/evolucao', label: 'Evolução', d: 'M3 3v18h18M7 15l4-4 3 3 6-6' },
  { href: '/paciente/chat', label: 'Chat', d: 'M21 12a8 8 0 0 1-11.6 7.1L4 21l1.9-5.4A8 8 0 1 1 21 12z' },
];

export function BottomNav() {
  const path = usePathname();
  return (
    <nav aria-label="Navegação" className="fixed inset-x-0 bottom-0 z-40 mx-auto flex h-[72px] max-w-[480px] border-t border-surface-muted bg-surface pb-[env(safe-area-inset-bottom)]">
      {TABS.map((t) => {
        const on = t.href === '/paciente' ? path === '/paciente' : path.startsWith(t.href);
        return (
          <Link key={t.href} href={t.href} aria-current={on ? 'page' : undefined}
            className={`flex flex-1 flex-col items-center justify-center gap-0.5 text-xs font-semibold transition-colors ${on ? 'text-primary' : 'text-ink-muted hover:text-primary'}`}>
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={t.d} /></svg>
            {t.label}
          </Link>
        );
      })}
    </nav>
  );
}
