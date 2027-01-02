// Shows notices while the site is closed. Nothing is kept for use without the internet.
self.addEventListener('push', (e) => {
  let n = {};
  try { n = e.data.json(); } catch {}
  e.waitUntil(self.registration.showNotification(n.title || 'ჩემი OBD', { body: n.body || '', icon: '/icon-192.png', data: n.url || '/' }));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = new URL(e.notification.data, self.location.origin).href;
  e.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(async (all) => {
      const open = all[0];
      if (!open) return self.clients.openWindow(url);
      await open.focus();
      open.postMessage({ open: new URL(url).hash });
    }),
  );
});
