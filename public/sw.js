// Master Planner: recibe los avisos con la app cerrada. No guarda páginas en caché.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('push', (e) => {
  const d = e.data ? e.data.json() : {};
  const tag = d.title || 'Master Planner';
  // Mismo `tag` que la app abierta: no sale doble. Pero si el de ayer sigue sin tocar, el de hoy vuelve a sonar.
  e.waitUntil(self.registration.getNotifications({ tag }).then((old) =>
    self.registration.showNotification(tag, { body: d.body || '', icon: '/icon-192.png', badge: '/icon-192.png', requireInteraction: !!d.alarm, tag, renotify: old.some((n) => Date.now() - n.timestamp > 120000) })));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window' }).then((l) => (l[0] ? l[0].focus() : self.clients.openWindow('/#checklist'))));
});
