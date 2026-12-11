'use client';
import { useEffect, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { Icon } from '@/components/Icon';

type BIP = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> };

const b64ToUint8 = (b64: string) => {
  const pad = '='.repeat((4 - (b64.length % 4)) % 4);
  const raw = atob((b64 + pad).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
};

/** Registra o service worker e oferece: instalar o app e ativar avisos no celular. */
export function AppSetup({ patientId, tenantId, appName }: { patientId: string; tenantId: string; appName: string }) {
  const [install, setInstall] = useState<BIP | null>(null);
  const [push, setPush] = useState<'unsupported' | 'ios-install' | 'ask' | 'on' | 'denied' | 'loading'>('loading');
  const [dismissed, setDismissed] = useState(false);
  const vapid = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;

  useEffect(() => {
    try { if (localStorage.getItem('app-setup-dismissed') === '1') setDismissed(true); } catch {}
    const onBIP = (e: Event) => { e.preventDefault(); setInstall(e as BIP); };
    window.addEventListener('beforeinstallprompt', onBIP);
    (async () => {
      const standalone = window.matchMedia('(display-mode: standalone)').matches || (navigator as unknown as { standalone?: boolean }).standalone;
      const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
      if (!('serviceWorker' in navigator) || !('PushManager' in window) || !vapid) {
        setPush(ios && !standalone ? 'ios-install' : 'unsupported'); return;
      }
      const reg = await navigator.serviceWorker.register('/sw.js', { scope: '/paciente' });
      const sub = await reg.pushManager.getSubscription();
      setPush(sub ? 'on' : Notification.permission === 'denied' ? 'denied' : 'ask');
    })().catch(() => setPush('unsupported'));
    return () => window.removeEventListener('beforeinstallprompt', onBIP);
  }, [vapid]);

  async function enable() {
    setPush('loading');
    try {
      const perm = await Notification.requestPermission();
      if (perm !== 'granted') return setPush('denied');
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToUint8(vapid!) });
      const j = sub.toJSON() as { endpoint: string; keys: { p256dh: string; auth: string } };
      const { error } = await createClient().from('push_subscriptions')
        .upsert({ tenant_id: tenantId, patient_id: patientId, endpoint: j.endpoint, p256dh: j.keys.p256dh, auth: j.keys.auth }, { onConflict: 'endpoint' });
      setPush(error ? 'ask' : 'on');
    } catch { setPush('ask'); }
  }

  const showPush = push === 'ask' || push === 'ios-install';
  if (dismissed || (!install && !showPush)) return null;
  return (
    <section className="card animate-rise flex flex-col gap-2.5">
      <div className="flex items-start gap-3">
        <span className="flex h-10 w-10 flex-none items-center justify-center rounded-md bg-primary-soft text-primary-ink"><Icon name="megaphone" /></span>
        <div className="flex-1">
          <div className="font-bold">Leve {appName} na tela inicial</div>
          <p className="text-[13px] leading-[18px] text-ink-muted">
            {push === 'ios-install'
              ? 'No iPhone: toque em Compartilhar e depois em "Adicionar à Tela de Início". Depois abra pelo ícone para ativar os avisos.'
              : 'Receba lembretes do checklist, respostas do chat e os esporros do seu nutricionista.'}
          </p>
        </div>
        <button onClick={() => { setDismissed(true); try { localStorage.setItem('app-setup-dismissed', '1'); } catch {} }} aria-label="Dispensar" className="h-8 w-8 text-lg text-ink-muted">×</button>
      </div>
      <div className="flex flex-wrap gap-2">
        {install && <button onClick={async () => { await install.prompt(); setInstall(null); }} className="tap min-h-[44px] flex-1 rounded-md border border-border bg-surface px-4 font-semibold">Instalar app</button>}
        {push === 'ask' && <button onClick={enable} className="tap min-h-[44px] flex-1 rounded-md border border-primary bg-primary px-4 font-semibold text-on-primary">Ativar avisos</button>}
      </div>
    </section>
  );
}
