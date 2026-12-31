/* INET Business Management System â€” service worker.
   Caches the application shell so the app can open offline after the
   first online visit. API requests (/api/) are never cached and always
   go to the network; offline mutations are queued by the page in
   IndexedDB and synced when connectivity returns. */
const CACHE_NAME = 'inet-shell-v78';
const SHELL = [
  '/',
  '/index.html',
  '/dashboard.html',
  '/manifest.json',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/icons/icon-maskable-512.png'
];

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE_NAME).then(async cache => {
      for (const url of SHELL) {
        try { await cache.add(url); } catch (e) { /* individual shell files may 404 on some deploys */ }
      }
    }).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys().then(keys => Promise.all(
      keys.filter(key => key !== CACHE_NAME).map(key => caches.delete(key))
    )).then(() => self.clients.claim())
  );
});

self.addEventListener('message', event => {
  if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/')) return; // network only

  if (event.request.mode === 'navigate') {
    event.respondWith(
      fetch(event.request).then(response => {
        const copy = response.clone();
        caches.open(CACHE_NAME).then(cache => cache.put('/index.html', copy)).catch(() => {});
        return response;
      }).catch(() => caches.match('/index.html').then(r => r || caches.match('/dashboard.html')))
    );
    return;
  }

  const isStatic = ['style', 'script', 'image', 'font', 'manifest'].includes(event.request.destination) ||
    /\.(css|js|png|jpg|jpeg|svg|ico|woff2?|json)(\?|$)/.test(url.pathname);
  if (isStatic) {
    event.respondWith(
      caches.match(event.request).then(cached => {
        const network = fetch(event.request).then(response => {
          if (response.ok) {
            const copy = response.clone();
            caches.open(CACHE_NAME).then(cache => cache.put(event.request, copy)).catch(() => {});
          }
          return response;
        }).catch(() => cached);
        return cached || network;
      })
    );
  }
});
