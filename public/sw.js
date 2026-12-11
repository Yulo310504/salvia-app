// Service worker do app do paciente: recebe notificações push e abre a tela certa ao tocar.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

self.addEventListener('push', (event) => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch { data = { body: event.data && event.data.text() }; }
  const title = data.title || 'Nova notificação';
  event.waitUntil(self.registration.showNotification(title, {
    body: data.body || '',
    tag: data.tag,
    icon: data.icon || '/paciente/icone/192',
    badge: '/paciente/icone/96',
    data: { url: data.url || '/paciente' },
  }));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = new URL(event.notification.data?.url || '/paciente', self.location.origin).href;
  event.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const area = url.includes('/paciente') ? '/paciente' : '/';
    const open = all.find((c) => c.url.startsWith(self.location.origin + area) && (area !== '/' || !c.url.includes('/paciente')));
    if (open) { await open.focus(); return open.navigate(url); }
    return self.clients.openWindow(url);
  })());
});

// Necessário para o navegador oferecer a instalação; sem cache offline nesta versão.
self.addEventListener('fetch', () => {});
