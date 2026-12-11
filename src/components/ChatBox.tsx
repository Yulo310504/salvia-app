'use client';
import { useEffect, useRef, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { Icon } from './Icon';

export interface Msg { id: string; sender_id: string; body: string | null; attachment_path?: string | null; created_at: string; read_at: string | null }

const TZ = 'America/Sao_Paulo';
const time = (iso: string) => new Intl.DateTimeFormat('pt-BR', { timeZone: TZ, hour: '2-digit', minute: '2-digit' }).format(new Date(iso));
const day = (iso: string) => new Intl.DateTimeFormat('pt-BR', { timeZone: TZ, day: '2-digit', month: 'long' }).format(new Date(iso));

/** Conversa entre paciente e nutricionista. Novas mensagens chegam em tempo real (Supabase Realtime, com RLS). */
export function ChatBox({ patientId, tenantId, meId, initial, quick = [], height = 'calc(100vh - 290px)', onSent }: {
  patientId: string; tenantId: string; meId: string; initial: Msg[]; quick?: string[]; height?: string; onSent?: () => Promise<void>;
}) {
  const [uploading, setUploading] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const [msgs, setMsgs] = useState(initial);
  const [text, setText] = useState('');
  const [err, setErr] = useState('');
  const end = useRef<HTMLDivElement>(null);

  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }); }, [msgs.length]);

  useEffect(() => {
    const supabase = createClient();
    const ch = supabase.channel(`chat-${patientId}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages', filter: `patient_id=eq.${patientId}` },
        (p) => { const m = p.new as Msg; setMsgs((list) => (list.some((x) => x.id === m.id) ? list : [...list, m])); })
      .subscribe();
    return () => { supabase.removeChannel(ch); };
  }, [patientId]);

  async function send(body: string, attachment: string | null = null) {
    const b = body.trim();
    if (!b && !attachment) return;
    setText(''); setErr('');
    const { data, error } = await createClient().from('messages')
      .insert({ tenant_id: tenantId, patient_id: patientId, sender_id: meId, body: b ? b.slice(0, 2000) : null, attachment_path: attachment })
      .select('id, sender_id, body, attachment_path, created_at, read_at').single();
    if (error || !data) { setErr('Não foi possível enviar. Tente de novo.'); setText(b); return; }
    setMsgs((list) => (list.some((x) => x.id === data.id) ? list : [...list, data as Msg]));
    onSent?.().catch(() => {});
  }

  async function attach(file: File | undefined) {
    if (!file) return;
    if (file.size > 10 * 1024 * 1024 || !/^(image\/(jpeg|png|webp|heic)|application\/pdf)$/.test(file.type)) {
      setErr('Envie uma foto ou PDF de até 10 MB.'); return;
    }
    setUploading(true); setErr('');
    const safe = file.name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\w.-]+/g, '_').slice(-60);
    const path = `${tenantId}/${patientId}/chat/${crypto.randomUUID()}-${safe}`;
    const { error } = await createClient().storage.from('documents').upload(path, file, { contentType: file.type });
    setUploading(false);
    if (fileRef.current) fileRef.current.value = '';
    if (error) { setErr('Não foi possível enviar o arquivo.'); return; }
    await send(text, path);
  }

  let lastDay = '';
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-col gap-3 overflow-y-auto rounded-lg border border-surface-muted bg-bg p-3" style={{ height }} aria-live="polite">
        {msgs.length === 0 && <p className="m-auto text-sm text-ink-muted">Nenhuma mensagem ainda.</p>}
        {msgs.map((m) => {
          const mine = m.sender_id === meId;
          const d = day(m.created_at);
          const sep = d !== lastDay; lastDay = d;
          return (
            <div key={m.id} className="flex flex-col">
              {sep && <span className="mb-2 self-center rounded-full bg-surface-muted px-2.5 py-1 text-xs font-semibold text-ink-muted">{d}</span>}
              <div className={`animate-rise flex max-w-[80%] flex-col ${mine ? 'items-end self-end' : 'items-start self-start'}`}>
                <div className={`whitespace-pre-wrap px-3 py-2.5 text-[15px] leading-[22px] ${mine ? 'rounded-[16px_16px_4px_16px] bg-primary text-on-primary' : 'rounded-[16px_16px_16px_4px] border border-surface-muted bg-surface shadow-card'}`}>
                  {m.attachment_path && <Attachment path={m.attachment_path} />}
                  {m.body}
                </div>
                <span className="mx-1 mt-0.5 text-[11px] text-ink-muted">{time(m.created_at)}{mine && m.read_at ? ' · lida' : ''}</span>
              </div>
            </div>
          );
        })}
        <div ref={end} />
      </div>
      {quick.length > 0 && (
        <div className="flex gap-2 overflow-x-auto pb-1">
          {quick.map((q) => <button key={q} onClick={() => setText(q)} className="tap min-h-[36px] flex-none whitespace-nowrap rounded-full border border-border bg-surface px-3 text-[13px] font-semibold">{q}</button>)}
        </div>
      )}
      {err && <p role="alert" className="text-sm font-semibold text-danger">{err}</p>}
      <form onSubmit={(e) => { e.preventDefault(); send(text); }} className="flex items-center gap-2">
        <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp,image/heic,application/pdf" className="sr-only" id={`anexo-${patientId}`} onChange={(e) => attach(e.target.files?.[0])} />
        <label htmlFor={`anexo-${patientId}`} aria-label="Anexar foto ou exame" className={`tap flex h-11 w-11 flex-none cursor-pointer items-center justify-center rounded-md border border-border bg-surface text-ink-muted ${uploading ? 'animate-pulse' : ''}`}>
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m21.4 11.1-9.2 9.2a6 6 0 0 1-8.5-8.5l9.2-9.2a4 4 0 0 1 5.7 5.7l-9.2 9.2a2 2 0 0 1-2.8-2.8l8.5-8.5" /></svg>
        </label>
        <label className="flex min-h-[44px] flex-1 items-center rounded-md border border-border-strong bg-surface px-3">
          <input aria-label="Mensagem" placeholder="Escreva sua mensagem" value={text} onChange={(e) => setText(e.target.value)} maxLength={2000} className="min-w-0 flex-1 bg-transparent text-[15px] outline-none" />
        </label>
        <button aria-label="Enviar" disabled={!text.trim()} className="tap flex h-11 w-11 flex-none items-center justify-center rounded-md border border-primary bg-primary text-on-primary disabled:opacity-50">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m22 2-7 20-4-9-9-4zM22 2 11 13" /></svg>
        </button>
      </form>
    </div>
  );
}

export function ChatNotice() {
  return (
    <p className="flex items-start gap-2 rounded-md bg-primary-soft px-3 py-2.5 text-[13px] leading-[18px] text-primary-ink">
      <Icon name="calendar" size={18} />Respostas em horário de atendimento. Em caso de urgência, procure um serviço de saúde.
    </p>
  );
}

/** Foto ou PDF do chat: link temporário do bucket privado. */
function Attachment({ path }: { path: string }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    createClient().storage.from('documents').createSignedUrl(path, 3600).then(({ data }) => setUrl(data?.signedUrl ?? null));
  }, [path]);
  const isPdf = path.toLowerCase().endsWith('.pdf');
  if (!url) return <span className="mb-1 block h-10 w-40 animate-pulse rounded-md bg-surface-muted" />;
  return isPdf
    ? <a href={url} target="_blank" rel="noopener noreferrer" className="mb-1 flex items-center gap-2 rounded-md bg-black/10 px-3 py-2 text-sm font-semibold underline">Abrir PDF</a>
    // eslint-disable-next-line @next/next/no-img-element
    : <a href={url} target="_blank" rel="noopener noreferrer"><img src={url} alt="Foto enviada no chat" className="mb-1 max-h-60 rounded-[12px] object-cover" /></a>;
}
