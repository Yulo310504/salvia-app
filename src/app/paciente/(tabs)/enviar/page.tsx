import Link from 'next/link';
import { getPatientContext } from '@/lib/patient';
import { Icon } from '@/components/Icon';
import { Uploader } from './uploader';

export const dynamic = 'force-dynamic';

export default async function Enviar() {
  const { supabase, patient, user } = await getPatientContext();
  const { data: docs } = await supabase.from('documents').select('id, category, file_name, size_bytes, created_at, uploaded_by')
    .is('deleted_at', null).order('created_at', { ascending: false }).limit(30);
  return (
    <>
      <header className="flex items-center gap-3">
        <Link href="/paciente" aria-label="Voltar" className="tap flex h-11 w-11 items-center justify-center rounded-md border border-border bg-surface"><Icon name="back" /></Link>
        <h1 className="text-2xl font-bold tracking-tight">Enviar exame</h1>
      </header>
      <Uploader patientId={patient.id} tenantId={patient.tenant_id} />
      <section className="card flex flex-col">
        <h2 className="eyebrow mb-1">Seus documentos</h2>
        {(docs ?? []).map((d) => (
          <div key={d.id} className="flex items-center gap-3 border-t border-surface-muted py-2.5 first:border-t-0">
            <span className="flex h-9 w-9 items-center justify-center rounded-[10px] bg-primary-soft text-primary-ink"><Icon name="file" size={18} /></span>
            <div className="min-w-0 flex-1"><div className="truncate text-sm font-semibold">{d.file_name}</div>
              <div className="text-xs text-ink-muted">{d.category} · {new Date(d.created_at).toLocaleDateString('pt-BR')} · {d.uploaded_by === user.id ? 'enviado por você' : 'do seu nutricionista'}</div></div>
          </div>
        ))}
        {!docs?.length && <p className="text-sm text-ink-muted">Nenhum documento ainda.</p>}
      </section>
    </>
  );
}
