// offline.js — Pré-télécharge le site sur le téléphone pour l'usage hors-ligne
const CACHE_NAME = 'namib-p2p-cache-v6';

// Mets ici la liste des fichiers du site de tes potes dès que tu as leurs noms
const ASSETS_TO_DOWNLOAD = [
  './',
  './index.html',
  './gps.html',
  './style.css',
  './styles.css',
  './img.png',
  './p2p.js',
  './p2p-widget.js',
  './offline.js'
];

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