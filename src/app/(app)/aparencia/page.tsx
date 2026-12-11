import { getContext } from '@/lib/context';
import { AppearanceForm } from './form';
import { saveAppearance } from './actions';

export const dynamic = 'force-dynamic';

export default async function Aparencia({ searchParams }: { searchParams: Promise<{ ok?: string; erro?: string }> }) {
  const sp = await searchParams;
  const { tenant, profile } = await getContext();
  return (
    <div className="flex flex-col gap-5">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Aparência do app</h1>
        <p className="text-[13px] text-ink-muted">O que você mudar aqui aparece no app de todos os seus pacientes.</p>
      </div>
      {sp.ok && <p role="status" className="text-sm font-semibold text-success">Alterações publicadas.</p>}
      {sp.erro === 'contraste' && <p role="alert" className="text-sm font-semibold text-danger">Cor recusada: o contraste com texto branco precisa ser de pelo menos 4,5:1.</p>}
      {profile.role !== 'nutri' && <p className="text-sm text-ink-muted">Só o nutricionista responsável pode alterar a aparência.</p>}
      <AppearanceForm action={saveAppearance} theme={tenant.theme} modules={tenant.modules} fallbackName={tenant.name} tenantId={tenant.id} />
    </div>
  );
}
