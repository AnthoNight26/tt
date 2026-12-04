// sw.js — Cache automatique (Network-First : toujours à jour en ligne, fonctionne hors-ligne)
const CACHE_NAME = 'namib-p2p-cache-v6';

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin && url.hostname !== 'esm.sh') return;

  event.respondWith(
    fetch(event.request)
      .then((res) => {
        const clone = res.clone();
        if (url.origin !== self.location.origin && url.hostname !== 'esm.sh' && url.hostname !== 'unpkg.com') return;
        caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone));
        return res;
      })
    .catch(() => caches.match(event.request).then((r) => r || caches.match(event.request, { ignoreSearch: true })))
  );
});