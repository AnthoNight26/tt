const CACHE_NAME = 'namib-p2p-cache-v7';
const ROOT = new URL('../', import.meta.url);

const ASSETS_TO_DOWNLOAD = [
  './',
  './index.html',
  './GPS/gps.html',
  './style.css',
  './styles.css',
  './img.png',
  './p2p/p2p.js',
  './p2p/p2p-widget.js',
  './p2p/offline.js',
  './p2p/debug-p2p.html'
].map((path) => new URL(path, ROOT).href);

export async function downloadForOffline(extraUrls = []) {
  if (!('caches' in window)) {
    throw new Error('Cache hors-ligne non supporté (il faut être en HTTPS ou localhost)');
  }

  const cache = await caches.open(CACHE_NAME);
  const urls = [...new Set([...ASSETS_TO_DOWNLOAD, ...extraUrls])];

  // Promise.allSettled évite que tout plante si un seul fichier n'existe pas encore
  const results = await Promise.allSettled(urls.map((url) => cache.add(url)));
  const ok = results.filter((r) => r.status === 'fulfilled').length;

  return { ok, total: urls.length };
}