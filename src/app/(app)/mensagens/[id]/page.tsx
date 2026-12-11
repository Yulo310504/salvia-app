import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getContext } from '@/lib/context';
import { Avatar } from '@/components/Avatar';
import { Icon } from '@/components/Icon';
import { ChatBox, type Msg } from '@/components/ChatBox';
import type { Patient } from '@/lib/types';
import { notifyPatientMessage } from '../actions';

export const dynamic = 'force-dynamic';

export default async function Conversa({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { supabase, user, tenant } = await getContext();
  const { data: p } = await supabase.from('patients').select('id, full_name, avatar, user_id').eq('id', id).is('archived_at', null).maybeSingle<Pick<Patient, 'id' | 'full_name' | 'avatar' | 'user_id'>>();
  if (!p) notFound();
  // Marca como lidas as mensagens do paciente.
  await supabase.from('messages').update({ read_at: new Date().toISOString() }).eq('patient_id', id).neq('sender_id', user.id).is('read_at', null);
  const { data } = await supabase.from('messages').select('id, sender_id, body, attachment_path, created_at, read_at').eq('patient_id', id).order('created_at').limit(300);
  return (
    <div className="flex max-w-[860px] flex-col gap-4">
      <header className="flex items-center gap-3">
        <Link href="/mensagens" aria-label="Voltar" className="tap flex h-10 w-10 items-center justify-center rounded-md border border-border"><Icon name="back" /></Link>
        <Avatar size={44} seed={p.id} palette={p.avatar?.palette} hair={p.avatar?.hair} label={`Avatar de ${p.full_name}`} />
        <div className="flex-1"><h1 className="text-lg font-bold">{p.full_name}</h1><Link href={`/pacientes/${p.id}`} className="text-[13px] font-semibold text-primary">Abrir prontuário</Link></div>
      </header>
      {!p.user_id && <p className="rounded-md bg-accent-soft px-3 py-2.5 text-sm text-accent-ink">Este paciente ainda não entrou no app. As mensagens aparecem para ele no primeiro acesso.</p>}
      <ChatBox patientId={p.id} tenantId={tenant.id} meId={user.id} initial={(data ?? []) as Msg[]} onSent={notifyPatientMessage.bind(null, p.id)} />
    </div>
  );
}
