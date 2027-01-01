/* Reçoit les rappels, même application fermée. */
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('push', e => {
  const m = e.data.json();
  e.waitUntil(self.registration.showNotification(m.titre, { body: m.auteur ? `« ${m.texte} »\n${m.auteur}` : m.texte, icon: 'icone-192.png', badge: 'badge.png', tag: m.genre, renotify: true, lang: 'fr' }));
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window' }).then(l => l.length ? l[0].focus() : self.clients.openWindow('/')));
});
