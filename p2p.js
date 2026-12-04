// p2p.js — Couche réseau P2P sans serveur (WebRTC via PeerJS)
import * as PeerMod from 'https://esm.sh/peerjs@1.5.4';
const Peer = PeerMod.Peer || PeerMod.default;

const PEER_CONFIG = {
  debug: 1,
  config: {
    iceServers: [
      { urls: 'stun:stun.l.google.com:19302' },
      { urls: 'stun:stun1.l.google.com:19302' },
      { urls: 'stun:stun.cloudflare.com:3478' }
    ]
  }
};

let peer = null;
let currentRoomId = null;
let isHost = false;
let sessionSeq = 0;

const connections = new Map();    // peerId -> DataConnection
const peerListeners = new Set();
const eventListeners = new Map(); // type -> Set<fn>
const stores = new Map();         // key -> { data, updatedAt, listeners: Set<fn> }
let roomPeers = [];

const storageKey = (key) => `p2p_${currentRoomId}_${key}`;

function loadLocal(key) {
  try {
    const raw = localStorage.getItem(storageKey(key));
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function saveLocal(key, record) {
  try {
    localStorage.setItem(storageKey(key), JSON.stringify(record));
  } catch {}
}

function getPeerList() {
  if (isHost) return [...connections.keys()];
  if (connections.size === 0) return [];
  return roomPeers.length
    ? roomPeers.filter((id) => id !== peer?.id)
    : [...connections.keys()];
}

function notifyPeers() {
  const list = getPeerList();
  peerListeners.forEach((fn) => fn(list));
  if (isHost && peer?.id) {
    broadcast({ kind: 'peers', peers: [peer.id, ...connections.keys()] });
  }
}

function broadcast(msg, excludePeerId = null) {
  for (const [id, conn] of connections.entries()) {
    if (id !== excludePeerId && conn.open) {
      conn.send(msg);
    }
  }
}

function pushAllStates(conn) {
  if (!conn || !conn.open) return;
  for (const [key, store] of stores.entries()) {
    if (store.updatedAt > 0) {
      conn.send({ kind: 'state', key, data: store.data, updatedAt: store.updatedAt });
    }
  }
}

function handleMessage(msg, fromPeerId) {
  if (!msg || typeof msg !== 'object') return;

  if (msg.kind === 'state') {
    const { key, data, updatedAt } = msg;
    let store = stores.get(key);
    if (!store) {
      store = { data, updatedAt: 0, listeners: new Set() };
      stores.set(key, store);
    }
    if (updatedAt > store.updatedAt) {
      store.data = data;
      store.updatedAt = updatedAt;
      saveLocal(key, { data, updatedAt });
      store.listeners.forEach((fn) => fn(data, { fromRemote: true }));
    }
    if (isHost) broadcast(msg, fromPeerId);
  }

  if (msg.kind === 'evt') {
    const cbs = eventListeners.get(msg.type);
    if (cbs) cbs.forEach((fn) => fn(msg.payload, fromPeerId));
    if (isHost) broadcast(msg, fromPeerId);
  }

  if (msg.kind === 'peers' && Array.isArray(msg.peers)) {
    roomPeers = msg.peers;
    notifyPeers();
  }
}

function setupConnection(conn, seq) {
  conn.on('open', () => {
    if (seq !== sessionSeq) return;
    connections.set(conn.peer, conn);
    console.log('[P2P] Connecté au pair :', conn.peer);
    notifyPeers();
    pushAllStates(conn);
  });

  conn.on('data', (msg) => {
    if (seq !== sessionSeq) return;
    handleMessage(msg, conn.peer);
  });

  // Dans setupConnection(conn, seq) — remplace les 3 premières lignes par :
  conn.on('iceStateChanged', (state) => {
    console.log('[P2P ICE]', state);
  });

  const onDrop = () => {
    if (seq !== sessionSeq) return;
    connections.delete(conn.peer);
    if (!isHost) roomPeers = [];
    notifyPeers();
    if (!isHost && navigator.onLine) {
      setTimeout(() => {
        if (seq === sessionSeq) initP2P(currentRoomId);
      }, 2000);
    }
  };

  conn.on('close', onDrop);
  conn.on('error', (err) => {
    console.warn('[P2P] Erreur connexion :', err);
    onDrop();
  });
}

// Remplace toute la fonction startPeer par :
function startPeer(hostId, asHost, seq) {
  const p = asHost ? new Peer(hostId, PEER_CONFIG) : new Peer(undefined, PEER_CONFIG);
  peer = p;
  isHost = asHost;

  p.on('open', (id) => {
    if (seq !== sessionSeq) return;
    console.log(`[P2P] Prêt (${asHost ? 'HÔTE' : 'CLIENT'}) — ID: ${id}`);
    if (!asHost) {
      console.log('[P2P] Connexion vers hôte :', hostId);
      const conn = p.connect(hostId, { reliable: true, serialization: 'json' });
      setupConnection(conn, seq);
    }
  });

  p.on('connection', (conn) => {
    if (seq !== sessionSeq) return;
    console.log('[P2P] Connexion entrante de :', conn.peer);
    setupConnection(conn, seq);
  });

  p.on('error', (err) => {
    if (seq !== sessionSeq) return;
    if (asHost && err.type === 'unavailable-id') {
      p.destroy();
      startPeer(hostId, false, seq);
      return;
    }
    if (!asHost && err.type === 'peer-unavailable') {
      console.warn('[P2P] Hôte introuvable :', hostId);
      setTimeout(() => {
        if (seq === sessionSeq) initP2P(currentRoomId);
      }, 2000);
      return;
    }
    console.warn('[P2P] Erreur PeerJS :', err.type, err);
  });
}

export function initP2P(roomId) {
  const urlRoom = new URLSearchParams(window.location.search).get('room');
  const cleanId = (roomId || urlRoom || 'namib-default').trim();
  const safeRoom = cleanId.replace(/[^a-zA-Z0-9_-]/g, '-');
  const hostId = `ndi2018-namib-${safeRoom}`;

  sessionSeq++;
  const seq = sessionSeq;

  if (peer) {
    try { peer.destroy(); } catch {}
    peer = null;
  }
  connections.clear();
  roomPeers = [];
  notifyPeers();

  currentRoomId = cleanId;
  startPeer(hostId, true, seq);

  window.ononline = () => {
    setTimeout(() => initP2P(currentRoomId), 1500);
  };

  window.onbeforeunload = () => {
    try { peer?.destroy(); } catch {}
  };

  return {
    roomId: cleanId,
    leave: () => {
      sessionSeq++;
      if (peer) peer.destroy();
      connections.clear();
      notifyPeers();
    },
    getShareUrl: () => {
      const url = new URL(window.location.href);
      url.searchParams.set('room', cleanId);
      return url.toString();
    }
  };
}

export function syncState(key, initialValue, onChange) {
  let store = stores.get(key);
  if (!store) {
    const saved = loadLocal(key);
    store = {
      data: saved ? saved.data : initialValue,
      updatedAt: saved ? saved.updatedAt : 0,
      listeners: new Set()
    };
    stores.set(key, store);
  }

  if (onChange) {
    store.listeners.add(onChange);
    onChange(store.data, { fromRemote: false });
  }

  return {
    get: () => store.data,
    set: (newData) => {
      store.data = newData;
      store.updatedAt = Date.now();
      saveLocal(key, { data: store.data, updatedAt: store.updatedAt });
      store.listeners.forEach((fn) => fn(store.data, { fromRemote: false }));
      if (navigator.onLine) {
        broadcast({ kind: 'state', key, data: store.data, updatedAt: store.updatedAt });
      }
    }
  };
}

export function sendEvent(type, payload) {
  if (navigator.onLine) {
    broadcast({ kind: 'evt', type, payload });
  }
}

export function onEvent(type, callback) {
  if (!eventListeners.has(type)) eventListeners.set(type, new Set());
  eventListeners.get(type).add(callback);
  return () => eventListeners.get(type)?.delete(callback);
}

export function onPeersChange(callback) {
  peerListeners.add(callback);
  callback(getPeerList());
  return () => peerListeners.delete(callback);
}