// sw.js — Cache App (Network-First) + Cache Tuiles Carte (Cache-First)
const CACHE_NAME = 'namib-p2p-cache-v7';
const TILE_CACHE = 'namib-tiles-cache-v1';

const APP_HOSTS = new Set([self.location.hostname, 'esm.sh', 'unpkg.com']);
const TILE_HOSTS = new Set(['tiles.maps.eox.at', 'tiles.openfreemap.org']);

self.addEventListener('install', () => self.skipWaiting());

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k !== CACHE_NAME && k !== TILE_CACHE)
            .map((k) => caches.delete(k))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);

  // 1. Tuiles / styles de la carte -> Cache-First (instantané et 100% hors-ligne)
  if (TILE_HOSTS.has(url.hostname)) {
    event.respondWith(
      caches.open(TILE_CACHE).then((cache) =>
        cache.match(event.request).then((cached) => {
          if (cached) return cached;
          return fetch(event.request).then((res) => {
            if (res.ok || res.type === 'opaque') {
              cache.put(event.request, res.clone());
            }
            return res;
          });
        })
      )
    );
    return;
  }

  // 2. Fichiers de l'application + PeerJS / MapLibre -> Network-First
  if (APP_HOSTS.has(url.hostname)) {
    event.respondWith(
      fetch(event.request)
        .then((res) => {
          if (res.ok || res.type === 'opaque') {
            const clone = res.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone));
          }
          return res;
        })
        .catch(() =>
          caches
            .match(event.request)
            .then((r) => r || caches.match(event.request, { ignoreSearch: true }))
        )
    );
  }
});