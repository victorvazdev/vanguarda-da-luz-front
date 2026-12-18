// Service worker das notificações de novas candidaturas (administradores). Não guarda páginas
// nem intercepta requisições: só mostra o aviso recebido e abre a fila de candidaturas.
const PAGE = '/admin/candidaturas';

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

self.addEventListener('push', (event) => {
  let data = {};
  try {
    data = event.data?.json().data ?? {};
  } catch {
    // Aviso sem conteúdo legível: mostra só o título (o navegador exige uma notificação).
  }
  event.waitUntil(
    self.registration.showNotification(data.title || 'Nova candidatura', {
      body: data.body || '',
      tag: data.tag || 'candidatura',
      icon: '/images/icone-192.png',
    }),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(openPage());
});

async function openPage() {
  const tabs = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
  const open = tabs.find((tab) => new URL(tab.url).pathname === PAGE);
  if (open) return open.focus();
  return self.clients.openWindow(PAGE);
}
