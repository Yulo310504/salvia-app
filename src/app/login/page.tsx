'use client';
import { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';
import { Icon, Leaf } from '@/components/Icon';

const ERRORS: Record<string, string> = {
  'sem-perfil': 'Sua conta ainda não está ligada a um consultório. Fale com o suporte.',
  acesso: 'Esta área é do nutricionista. Pacientes usam o app.',
};

export default function LoginPage() {
  const router = useRouter();
  const [mode, setMode] = useState<'login' | 'reset'>('login');
  const [email, setEmail] = useState('');
  const [pw, setPw] = useState('');
  const [show, setShow] = useState(false);
  const [msg, setMsg] = useState<{ kind: 'err' | 'ok'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const e = new URLSearchParams(window.location.search).get('erro');
    if (e && ERRORS[e]) setMsg({ kind: 'err', text: ERRORS[e] });
  }, []);

  async function login(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setMsg(null);
    const { error } = await createClient().auth.signInWithPassword({ email, password: pw });
    setBusy(false);
    if (error) {
      const text =
        error.code === 'invalid_credentials' ? 'E-mail ou senha incorretos.'
        : error.code === 'email_not_confirmed' ? 'E-mail ainda não confirmado. Confirme o usuário no Supabase (Authentication > Users).'
        : /api key/i.test(error.message) ? 'Chave do Supabase inválida. Confira NEXT_PUBLIC_SUPABASE_ANON_KEY na Vercel.'
        : `Não foi possível entrar: ${error.message}`;
      return setMsg({ kind: 'err', text });
    }
    router.replace('/login/mfa');
  }

  async function reset(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    await createClient().auth.resetPasswordForEmail(email, { redirectTo: `${window.location.origin}/login` });
    setBusy(false);
    setMsg({ kind: 'ok', text: 'Se o e-mail estiver cadastrado, enviamos um link para redefinir a senha.' });
  }

  return (
    <div className="flex min-h-screen flex-wrap bg-bg">
      <section className="flex flex-[1_1_420px] flex-col justify-between gap-7 bg-primary p-10 text-on-primary">
        <div className="flex items-center gap-3"><span className="flex h-11 w-11 items-center justify-center rounded-md bg-white/15"><Leaf size={24} /></span><span className="text-[17px] font-bold">Painel do nutricionista</span></div>
        <h1 className="animate-rise max-w-[460px] text-[40px] font-bold leading-[48px] tracking-tight">Seus pacientes, dietas e prontuários em um só lugar.</h1>
        <p className="flex items-center gap-2 text-[13px] opacity-90"><Icon name="shield" size={16} />Dados de saúde criptografados e acesso com verificação em duas etapas.</p>
      </section>
      <section className="flex flex-[1_1_420px] items-center justify-center px-6 py-10">
        <form onSubmit={mode === 'login' ? login : reset} className="card animate-rise flex w-full max-w-[400px] flex-col gap-4 p-7">
          <div>
            <h2 className="text-[26px] font-bold leading-[34px]">{mode === 'login' ? 'Entrar' : 'Redefinir senha'}</h2>
            <p className="text-[15px] text-ink-muted">{mode === 'login' ? 'Área do nutricionista' : 'Enviaremos um link para o seu e-mail.'}</p>
          </div>
          <label className="flex flex-col gap-1"><span className="text-[13px] font-semibold text-ink-muted">E-mail</span>
            <input className="field" type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} /></label>
          {mode === 'login' && (
            <label className="flex flex-col gap-1"><span className="text-[13px] font-semibold text-ink-muted">Senha</span>
              <span className="relative flex">
                <input className="field pr-12" type={show ? 'text' : 'password'} required autoComplete="current-password" value={pw} onChange={(e) => setPw(e.target.value)} />
                <button type="button" onClick={() => setShow(!show)} aria-label={show ? 'Ocultar senha' : 'Mostrar senha'} className="absolute right-1 top-1 h-9 w-10 rounded-md text-[13px] font-semibold text-ink-muted">{show ? 'Ocultar' : 'Ver'}</button>
              </span></label>
          )}
          {msg && <p role="status" className={`text-sm font-semibold ${msg.kind === 'err' ? 'text-danger' : 'text-success'}`}>{msg.text}</p>}
          <button disabled={busy} className="tap min-h-[48px] rounded-md border border-primary bg-primary text-base font-bold text-on-primary disabled:opacity-60">
            {busy ? 'Aguarde…' : mode === 'login' ? 'Entrar' : 'Enviar link'}
          </button>
          <button type="button" onClick={() => { setMode(mode === 'login' ? 'reset' : 'login'); setMsg(null); }} className="text-sm font-semibold text-primary">
            {mode === 'login' ? 'Esqueci a senha' : 'Voltar para o login'}
          </button>
        </form>
      </section>
    </div>
  );
}
