import { getPatientContext } from '@/lib/patient';
import { Avatar } from '@/components/Avatar';
import { ChatBox, ChatNotice, type Msg } from '@/components/ChatBox';
import { notifyStaffMessage } from '../../actions';

export const dynamic = 'force-dynamic';

export default async function ChatPaciente() {
  const { supabase, user, patient, nutri } = await getPatientContext();
  const { data } = await supabase.from('messages').select('id, sender_id, body, attachment_path, created_at, read_at').eq('patient_id', patient.id).order('created_at').limit(300);
  const name = nutri?.full_name ?? 'Seu nutricionista';
  return (
    <>
      <header className="flex items-center gap-3">
        <Avatar size={44} seed={nutri?.id} palette={nutri?.avatar?.palette} hair={nutri?.avatar?.hair} label={`Avatar de ${name}`} badge />
        <div><h1 className="text-lg font-bold">{name}</h1><p className="text-[13px] text-ink-muted">Nutricionista</p></div>
      </header>
      <ChatNotice />
      <ChatBox patientId={patient.id} tenantId={patient.tenant_id} meId={user.id} initial={(data ?? []) as Msg[]}
        quick={['Posso substituir um alimento?', 'Preciso remarcar a consulta', 'Dúvida sobre a dieta']} height="calc(100vh - 360px)" onSent={notifyStaffMessage} />
    </>
  );
}
