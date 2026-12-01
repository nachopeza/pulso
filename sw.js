// Service worker de pulso: SOLO para los avisos push. No guarda nada en caché (la web no funciona sin conexión).
// Lo registra js/app.js. Tiene que estar en la raíz para poder recibir avisos de todo el sitio.

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

// Llega un aviso: { titulo, cuerpo, url, etiqueta }
self.addEventListener('push', (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch (err) { d = { cuerpo: e.data ? e.data.text() : '' }; }
  e.waitUntil(self.registration.showNotification(d.titulo || 'pulso', {
    body: d.cuerpo || '',
    icon: '/img/aviso-192.png',
    badge: '/img/aviso-192.png',
    tag: d.etiqueta || undefined,
    lang: 'es',
    data: { url: d.url || '/' }
  }));
});

// Al tocar el aviso: si pulso ya está abierta, se usa esa ventana; si no, se abre una nueva
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const destino = new URL(e.notification.data?.url || '/', self.location.origin).href;
  e.waitUntil((async () => {
    const ventanas = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const v of ventanas) {
      if (new URL(v.url).origin === self.location.origin && 'navigate' in v) {
        await v.focus();
        return v.navigate(destino);
      }
    }
    return self.clients.openWindow(destino);
  })());
});
