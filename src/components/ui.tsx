'use client';
import { useFormStatus } from 'react-dom';
import { useState, type ReactNode } from 'react';

export function Submit({ children, variant = 'primary', className = '' }: { children: ReactNode; variant?: 'primary' | 'secondary' | 'danger' | 'accent'; className?: string }) {
  const { pending } = useFormStatus();
  const styles = {
    primary: 'border-primary bg-primary text-on-primary',
    secondary: 'border-border bg-surface text-ink',
    danger: 'border-danger bg-surface text-danger',
    accent: 'border-accent bg-accent text-white',
  }[variant];
  return (
    <button type="submit" disabled={pending}
      className={`tap min-h-[44px] rounded-md border px-4 text-[15px] font-semibold disabled:opacity-60 ${styles} ${className}`}>
      {pending ? 'Salvando…' : children}
    </button>
  );
}

/** Exclusão que exige digitar EXCLUIR. */
export function ConfirmDelete({ action, label, title, text, hidden }: {
  action: (fd: FormData) => void; label: string; title: string; text: string; hidden?: Record<string, string>;
}) {
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState('');
  const ok = typed.trim().toUpperCase() === 'EXCLUIR';
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}
        className="tap min-h-[44px] rounded-md border border-danger bg-surface px-4 text-[15px] font-semibold text-danger">{label}</button>
      {open && (
        <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/40 pt-40" onClick={() => setOpen(false)}>
          <form action={action} role="dialog" aria-modal="true" aria-label={title} onClick={(e) => e.stopPropagation()}
            className="animate-rise flex w-[480px] max-w-[calc(100%-32px)] flex-col gap-3 rounded-lg bg-surface p-6 shadow-lift">
            {hidden && Object.entries(hidden).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
            <h2 className="text-xl font-bold">{title}</h2>
            <p className="text-[15px] leading-[22px] text-ink-muted">{text}</p>
            <label className="flex flex-col gap-1">
              <span className="text-[13px] font-semibold text-ink-muted">Digite EXCLUIR para confirmar</span>
              <input className="field" value={typed} onChange={(e) => setTyped(e.target.value)} autoFocus />
            </label>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setOpen(false)} className="tap min-h-[44px] rounded-md border border-border bg-surface px-4 font-semibold">Cancelar</button>
              <button type="submit" disabled={!ok} className="tap min-h-[44px] rounded-md border border-danger bg-danger px-4 font-bold text-white disabled:border-border disabled:bg-surface-muted disabled:text-ink-muted">Excluir</button>
            </div>
          </form>
        </div>
      )}
    </>
  );
}

export function Bar({ pct, color = 'var(--primary)' }: { pct: number; color?: string }) {
  return (
    <div className="flex items-center gap-2">
      <div className="h-2 flex-1 overflow-hidden rounded-sm bg-surface-muted">
        <div className="animate-grow h-full rounded-sm" style={{ width: `${Math.max(0, Math.min(100, pct))}%`, background: color, transformOrigin: 'left' }} />
      </div>
      <span className="w-10 text-right text-[13px] tabular-nums">{Math.round(pct)} %</span>
    </div>
  );
}
