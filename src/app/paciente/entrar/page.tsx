'use client';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';
import { Leaf } from '@/components/Icon';

const ERRORS: Record<string, string> = {
  'sem-cadastro': 'Não encontramos um cadastro com este e-mail. Use o mesmo e-mail que você passou para o seu nutricionista.',
  link: 'O link expirou ou já foi usado. Peça um novo código.',
};

export default function Entrar() {
  const router = useRouter();
  const [step, setStep] = useState<'email' | 'code'>('email');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const e = new URLSearchParams(window.location.search).get('erro');
    if (e && ERRORS[e]) setMsg(ERRORS[e]);
  }, []);

  async function send(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setMsg('');
    const { error } = await createClient().auth.signInWithOtp({
      email, options: { shouldCreateUser: true, emailRedirectTo: `${window.location.origin}/paciente/auth/callback` },
    });
    setBusy(false);
    if (error) return setMsg('Não foi possível enviar o código. Confira o e-mail e tente de novo.');
    setStep('code');
  }

  async function verify(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setMsg('');
    const { error } = await createClient().auth.verifyOtp({ email, token: code, type: 'email' });
    setBusy(false);
    if (error) return setMsg('Código inválido ou expirado.');
    router.replace('/paciente');
    router.refresh();
  }

  return (
    <main className="mx-auto flex min-h-screen max-w-[440px] flex-col justify-center gap-6 bg-bg px-5 py-10">
      <div className="flex flex-col items-center gap-4 text-center">
        <span className="flex h-20 w-20 items-center justify-center rounded-[24px] bg-primary text-on-primary shadow-lift"><Leaf size={40} /></span>
        <h1 className="text-[28px] font-bold leading-9 tracking-tight">Seu acompanhamento nutricional</h1>
        <p className="text-[15px] text-ink-muted">{step === 'email' ? 'Entre com o e-mail que você passou para o seu nutricionista. Enviamos um código, sem senha.' : `Enviamos um código de 6 dígitos para ${email}. Você também pode tocar no link do e-mail.`}</p>
      </div>
      <form onSubmit={step === 'email' ? send : verify} className="card animate-rise flex flex-col gap-4 p-6">
        {step === 'email' ? (
          <label className="flex flex-col gap-1"><span className="text-[13px] font-semibold text-ink-muted">E-mail</span>
            <input className="field min-h-[48px] text-base" type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} /></label>
        ) : (
          <input aria-label="Código recebido por e-mail" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} placeholder="000000"
            className="field min-h-[56px] text-center text-[28px] font-bold tracking-[.4em]" />
        )}
        {msg && <p role="alert" className="text-sm font-semibold text-danger">{msg}</p>}
        <button disabled={busy || (step === 'code' && code.length !== 6)} className="tap min-h-[48px] rounded-md border border-primary bg-primary text-base font-bold text-on-primary disabled:opacity-60">
          {busy ? 'Aguarde…' : step === 'email' ? 'Receber código' : 'Entrar'}
        </button>
        {step === 'code' && <button type="button" onClick={() => { setStep('email'); setCode(''); }} className="text-sm font-semibold text-primary">Usar outro e-mail</button>}
      </form>
    </main>
  );
}
