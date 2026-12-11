import { redirect } from 'next/navigation';
import { getPatientContext } from '@/lib/patient';
import { createClient } from '@/lib/supabase/server';
import { themeCss } from '@/lib/theme';
import { Icon, Leaf } from '@/components/Icon';
import { Submit } from '@/components/ui';

export const dynamic = 'force-dynamic';
const TERMS_VERSION = '2026-12';

async function accept(fd: FormData) {
  'use server';
  if (fd.get('dados') !== 'on' || fd.get('termos') !== 'on') redirect('/paciente/boas-vindas?erro=1');
  const supabase = await createClient();
  await supabase.rpc('accept_consent', { p_version: TERMS_VERSION });
  redirect('/paciente');
}

export default async function BoasVindas({ searchParams }: { searchParams: Promise<{ erro?: string }> }) {
  const { erro } = await searchParams;
  const { patient, tenant, nutri } = await getPatientContext({ allowNoConsent: true });
  if (patient.consent_at) redirect('/paciente');
  const appName = tenant.theme.appName || tenant.name;
  return (
    <main className="mx-auto flex min-h-screen max-w-[440px] flex-col gap-5 bg-bg px-5 py-8">
      <style>{themeCss(tenant.theme)}</style>
      <div className="flex items-center gap-2.5"><span className="flex h-10 w-10 items-center justify-center rounded-md bg-primary text-on-primary"><Leaf size={20} /></span><span className="font-bold">{appName}</span></div>
      <h1 className="text-[26px] font-bold leading-[34px]">Olá, {patient.full_name.split(' ')[0]}! Antes de começar, seus dados de saúde</h1>
      <p className="text-[15px] leading-[22px] text-ink-muted">
        Só {nutri?.full_name ? `${nutri.full_name} e quem ${nutri.full_name.split(' ')[0]} autorizar` : 'seu nutricionista e quem ele autorizar'} veem suas medidas, exames e conversas. Cada acesso fica registrado.
      </p>
      <form action={accept} className="flex flex-col gap-3">
        {[
          ['dados', 'Tratamento dos meus dados de saúde', 'Obrigatório para o acompanhamento nutricional.', true],
          ['termos', 'Termos de uso e política de privacidade', 'Obrigatório.', true],
          ['avisos', 'Lembretes e dicas por notificação', 'Opcional. Você pode mudar depois.', false],
        ].map(([k, title, text, req]) => (
          <label key={k as string} className="card-inner flex cursor-pointer items-start gap-3 bg-surface p-3">
            <input type="checkbox" name={k as string} required={req as boolean} defaultChecked={!req} className="mt-0.5 h-5 w-5 accent-[var(--primary)]" />
            <span><span className="block font-semibold">{title}</span><span className="block text-[13px] text-ink-muted">{text}</span></span>
          </label>
        ))}
        {erro && <p role="alert" className="text-sm font-semibold text-danger">Marque os dois itens obrigatórios para continuar.</p>}
        <p className="flex items-center gap-2 text-xs text-ink-muted"><Icon name="shield" size={14} />Versão do termo: {TERMS_VERSION}</p>
        <Submit className="min-h-[48px]">Concordar e continuar</Submit>
      </form>
    </main>
  );
}
