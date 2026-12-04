// p2p-widget.js — Barre P2P autonome à importer sur les pages du site
import { onPeersChange } from './p2p.js';
import { downloadForOffline } from './offline.js';

export function mountP2PWidget(session) {
  if (document.getElementById('p2p-widget')) return;

  const box = document.createElement('div');
  box.id = 'p2p-widget';
  box.style.cssText = `
    position: fixed; bottom: 12px; right: 12px; z-index: 9999;
    max-width: calc(100vw - 24px);
    display: flex; align-items: center; gap: 8px; flex-wrap: wrap;
    background: #141a22; color: #f1f5f9; border: 1px solid #334155;
    border-radius: 10px; padding: 8px 12px; font: 13px/1.2 system-ui, sans-serif;
    box-shadow: 0 6px 20px rgba(0,0,0,.45);
  `;

  box.innerHTML = `
    <span id="p2p-net" style="font-weight:700;"></span>
    <span id="p2p-peers" style="color:#94a3b8;">0 pair</span>
    <input id="p2p-room" type="text" value="${session.roomId}"
      style="width:110px; background:#0b0f14; color:#fff; border:1px solid #334155; border-radius:6px; padding:4px 6px;" />
    <button id="p2p-go" style="background:#f59e0b; color:#111; border:none; border-radius:6px; padding:4px 8px; font-weight:700; cursor:pointer;">OK</button>
    <button id="p2p-copy" style="background:#24303e; color:#fff; border:1px solid #334155; border-radius:6px; padding:4px 8px; cursor:pointer;">Lien</button>
    <button id="p2p-dl" style="background:#1e3a5f; color:#fff; border:1px solid #3b82f6; border-radius:6px; padding:4px 8px; cursor:pointer;">⬇ Hors-ligne</button>
  `;

  document.body.appendChild(box);

  const netEl = box.querySelector('#p2p-net');
  const peersEl = box.querySelector('#p2p-peers');
  const roomInput = box.querySelector('#p2p-room');
  const goBtn = box.querySelector('#p2p-go');
  const copyBtn = box.querySelector('#p2p-copy');
  const dlBtn = box.querySelector('#p2p-dl');

  const updateNet = () => {
    const ok = navigator.onLine;
    netEl.textContent = ok ? '● P2P' : '● Hors-ligne';
    netEl.style.color = ok ? '#22c55e' : '#ef4444';
  };
  updateNet();
  window.addEventListener('online', updateNet);
  window.addEventListener('offline', updateNet);

  onPeersChange((peers) => {
    const n = peers.length;
    peersEl.textContent = n > 1 ? `${n} pairs` : `${n} pair`;
  });

  goBtn.onclick = () => {
    const next = roomInput.value.trim();
    if (!next || next === session.roomId) return;
    const url = new URL(window.location.href);
    url.searchParams.set('room', next);
    window.location.href = url.toString();
  };

  copyBtn.onclick = async () => {
    const url = session.getShareUrl();
    if (navigator.share) {
      try {
        await navigator.share({ title: 'Mission Namib P2P', url });
        return;
      } catch (err) {
        if (err?.name === 'AbortError') return;
      }
    }
    try {
      await navigator.clipboard.writeText(url);
      copyBtn.textContent = 'Copié !';
      setTimeout(() => (copyBtn.textContent = 'Lien'), 1500);
    } catch {
      prompt('Copie ce lien :', url);
    }
  };

  dlBtn.onclick = async () => {
    dlBtn.textContent = 'Téléchargement...';
    try {
      const { ok, total } = await downloadForOffline();
      dlBtn.textContent = `Prêt (${ok}/${total}) ✓`;
    } catch (e) {
      dlBtn.textContent = 'HTTPS requis';
      console.error(e);
    }
  };
}