'use client';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';
import { Icon } from '@/components/Icon';

/** Verificação em duas etapas (TOTP). Na primeira vez, cadastra o app autenticador. */
export default function MfaPage() {
  const router = useRouter();
  const [factorId, setFactorId] = useState<string | null>(null);
  const [qr, setQr] = useState<string | null>(null);
  const [secret, setSecret] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    (async () => {
      const supabase = createClient();
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return router.replace('/login');
      const { data: aal } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
      if (aal?.currentLevel === 'aal2') return router.replace('/painel');
      const { data } = await supabase.auth.mfa.listFactors();
      const verified = data?.totp.find((f) => f.status === 'verified');
      if (verified) { setFactorId(verified.id); return; }
      // Limpa cadastros pela metade e começa um novo.
      for (const f of data?.all ?? []) if (f.status !== 'verified') await supabase.auth.mfa.unenroll({ factorId: f.id });
      const { data: en, error } = await supabase.auth.mfa.enroll({ factorType: 'totp', friendlyName: 'App autenticador' });
      if (error || !en) return setErr('Não foi possível iniciar a verificação. Tente de novo.');
      setFactorId(en.id); setQr(en.totp.qr_code); setSecret(en.totp.secret);
    })();
  }, [router]);

  async function verify(e: React.FormEvent) {
    e.preventDefault();
    if (!factorId) return;
    setBusy(true); setErr('');
    const supabase = createClient();
    const { data: ch, error: e1 } = await supabase.auth.mfa.challenge({ factorId });
    if (e1 || !ch) { setBusy(false); return setErr('Erro ao gerar o desafio. Tente de novo.'); }
    const { error } = await supabase.auth.mfa.verify({ factorId, challengeId: ch.id, code });
    setBusy(false);
    if (error) return setErr('Código inválido ou expirado.');
    router.replace('/painel');
    router.refresh();
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-bg px-6">
      <form onSubmit={verify} className="card animate-rise flex w-full max-w-[420px] flex-col gap-4 p-7">
        <span className="flex h-12 w-12 items-center justify-center rounded-md bg-primary-soft text-primary-ink"><Icon name="lock" size={24} /></span>
        <div>
          <h1 className="text-2xl font-bold">Verificação em duas etapas</h1>
          <p className="text-[15px] leading-[22px] text-ink-muted">
            {qr ? 'Escaneie o QR code no seu app autenticador (Google Authenticator, Authy, 1Password) e digite o código de 6 dígitos.' : 'Digite o código de 6 dígitos do seu app autenticador.'}
          </p>
        </div>
        {qr && (
          <div className="card-inner flex flex-col items-center gap-2 p-4">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={qr} alt="QR code para o app autenticador" width={180} height={180} className="rounded-md bg-white p-2" />
            {secret && <code className="break-all text-center text-xs text-ink-muted">{secret}</code>}
          </div>
        )}
        <input aria-label="Código de verificação" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code}
          onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} placeholder="000000"
          className="field text-center text-[28px] font-bold tracking-[.4em] tabular-nums" />
        {err && <p role="alert" className="text-sm font-semibold text-danger">{err}</p>}
        <button disabled={busy || code.length !== 6 || !factorId} className="tap min-h-[48px] rounded-md border border-primary bg-primary text-base font-bold text-on-primary disabled:border-border disabled:bg-surface-muted disabled:text-ink-muted">
          {busy ? 'Verificando…' : 'Verificar e entrar'}
        </button>
      </form>
    </div>
  );
}
