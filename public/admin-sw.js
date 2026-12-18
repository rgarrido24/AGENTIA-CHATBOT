/** Service worker del admin (alcance /admin/). Solo hace instalable la app: no guarda nada en caché. */
self.addEventListener('install', (e) => e.waitUntil(self.skipWaiting()));
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', () => {});
