import Link from 'next/link';
import { createPatient } from '../actions';
import { Submit } from '@/components/ui';
import { Icon } from '@/components/Icon';
import { PatientFields } from '@/components/PatientFields';

export default async function NovoPaciente({ searchParams }: { searchParams: Promise<{ erro?: string }> }) {
  const { erro } = await searchParams;
  return (
    <div className="flex max-w-[860px] flex-col gap-5">
      <div className="flex items-center gap-3">
        <Link href="/painel" aria-label="Voltar" className="tap flex h-10 w-10 items-center justify-center rounded-md border border-border"><Icon name="back" /></Link>
        <h1 className="text-2xl font-bold">Novo paciente</h1>
      </div>
      <form action={createPatient} className="card animate-rise flex flex-col gap-4">
        <PatientFields />
        {erro && <p role="alert" className="text-sm font-semibold text-danger">{erro === 'nome' ? 'Informe o nome completo.' : 'Não foi possível salvar. Tente de novo.'}</p>}
        <div className="flex justify-end"><Submit>Cadastrar paciente</Submit></div>
      </form>
    </div>
  );
}

