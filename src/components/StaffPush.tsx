'use client';
import { useEffect, useState } from 'react';
import { createClient } from '@/lib/supabase/client';

const b64 = (s: string) => Uint8Array.from(atob((s + '='.repeat((4 - (s.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

/** Ativa avisos neste navegador para o nutricionista: mensagem nova, pré-consulta respondida, consulta confirmada. */
export function StaffPush({ tenantId }: { tenantId: string }) {
  const [state, setState] = useState<'hidden' | 'ask' | 'on' | 'denied' | 'busy'>('hidden');
  const key = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;

  useEffect(() => {
    if (!key || !('serviceWorker' in navigator) || !('PushManager' in window)) return;
    navigator.serviceWorker.register('/sw.js', { scope: '/' })
      .then((r) => r.pushManager.getSubscription())
      .then((sub) => setState(sub ? 'on' : Notification.permission === 'denied' ? 'denied' : 'ask'))
      .catch(() => {});
  }, [key]);

  async function enable() {
    setState('busy');
    try {
      if ((await Notification.requestPermission()) !== 'granted') return setState('denied');
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64(key!) });
      const j = sub.toJSON() as { endpoint: string; keys: { p256dh: string; auth: string } };
      const { error } = await createClient().from('staff_push_subscriptions')
        .upsert({ tenant_id: tenantId, endpoint: j.endpoint, p256dh: j.keys.p256dh, auth: j.keys.auth }, { onConflict: 'endpoint' });
      setState(error ? 'ask' : 'on');
    } catch { setState('ask'); }
  }

  if (state === 'hidden') return null;
  return (
    <div className="card-inner flex items-center gap-2 px-3 py-2.5 text-[13px]">
      <span className="flex-1 text-ink-muted">{state === 'on' ? 'Avisos ativos neste computador' : state === 'denied' ? 'Avisos bloqueados no navegador' : 'Receber avisos de mensagens e consultas'}</span>
      {(state === 'ask' || state === 'busy') && <button onClick={enable} disabled={state === 'busy'} className="tap rounded-[8px] border border-primary px-2.5 py-1.5 font-semibold text-primary">Ativar</button>}
    </div>
  );
}
