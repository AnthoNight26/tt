// p2p.js — Couche réseau P2P sans serveur (WebRTC via PeerJS + heartbeat + reconnexion auto)
import * as PeerMod from 'https://esm.sh/peerjs@1.5.4';
const Peer = PeerMod.Peer || PeerMod.default;

const PEER_CONFIG = {
  debug: 0,
  config: {
    iceServers: [
      { urls: 'stun:stun.l.google.com:19302' },
      { urls: 'stun:stun1.l.google.com:19302' },
      { urls: 'stun:stun.cloudflare.com:3478' }
    ]
  }
};

const HEARTBEAT_MS = 2500;
const TIMEOUT_MS = 7000;

let peer = null;
let currentRoomId = null;
let isHost = false;
let sessionSeq = 0;
let reconnectTimer = null;
let heartbeatStarted = false;
let roomPeers = [];

const connections = new Map();    // peerId -> { conn, lastSeen, drop }
const peerListeners = new Set();
const eventListeners = new Map(); // type -> Set<fn>
const stores = new Map();         // key -> { data, updatedAt, listeners: Set<fn> }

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

let lastNotifiedKey = null;

function notifyPeers() {
  const list = getPeerList();
  const key = list.join(',');
  if (key !== lastNotifiedKey) {
    lastNotifiedKey = key;
    peerListeners.forEach((fn) => fn(list));
  }
  if (isHost && peer?.id) {
    broadcast({ kind: 'peers', peers: [peer.id, ...connections.keys()] });
  }
}

function broadcast(msg, excludePeerId = null) {
  for (const [id, entry] of connections.entries()) {
    if (id !== excludePeerId && entry.conn.open) {
      try { entry.conn.send(msg); } catch {}
    }
  }
}

function pushAllStates(conn) {
  if (!conn || !conn.open) return;
  for (const [key, store] of stores.entries()) {
    if (store.updatedAt > 0) {
      try {
        conn.send({ kind: 'state', key, data: store.data, updatedAt: store.updatedAt });
      } catch {}
    }
  }
}

function scheduleReconnect(seq, delay = 3000) {
  if (seq !== sessionSeq || !navigator.onLine || !currentRoomId) return;
  clearTimeout(reconnectTimer);
  reconnectTimer = setTimeout(() => {
    if (seq === sessionSeq && navigator.onLine && currentRoomId) {
      initP2P(currentRoomId);
    }
  }, delay);
}

function startHeartbeatLoop() {
  if (heartbeatStarted) return;
  heartbeatStarted = true;
  setInterval(() => {
    const now = Date.now();
    for (const entry of [...connections.values()]) {
      if (now - entry.lastSeen > TIMEOUT_MS) {
        entry.drop();
      } else if (entry.conn.open) {
        try { entry.conn.send({ kind: 'ping' }); } catch {}
      }
    }
  }, HEARTBEAT_MS);
}

function handleMessage(msg, fromPeerId) {
  if (!msg || typeof msg !== 'object') return;
  const entry = connections.get(fromPeerId);
  if (entry) entry.lastSeen = Date.now();

  if (msg.kind === 'ping') {
    if (entry?.conn.open) {
      try { entry.conn.send({ kind: 'pong' }); } catch {}
    }
    return;
  }

  if (msg.kind === 'pong') return;

  if (msg.kind === 'bye') {
    if (entry) entry.drop();
    return;
  }

  if (msg.kind === 'peers' && Array.isArray(msg.peers)) {
    roomPeers = msg.peers;
    notifyPeers();
    return;
  }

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
    return;
  }

  if (msg.kind === 'evt') {
    const cbs = eventListeners.get(msg.type);
    if (cbs) cbs.forEach((fn) => fn(msg.payload, fromPeerId));
    if (isHost) broadcast(msg, fromPeerId);
  }
}

function setupConnection(conn, seq) {
  let dropped = false;
  let openTimer = null;

  const drop = () => {
    if (dropped) return;
    dropped = true;
    clearTimeout(openTimer);
    try { conn.close(); } catch {}
    if (seq !== sessionSeq) return;

    const existed = connections.delete(conn.peer);
    if (!isHost) roomPeers = [];
    if (existed) notifyPeers();

    if (!isHost && navigator.onLine) {
      scheduleReconnect(seq, 600);
    }
  };

  if (!isHost) {
    openTimer = setTimeout(() => {
      if (!conn.open && seq === sessionSeq) drop();
    }, 6000);
  }

  conn.on('open', () => {
    clearTimeout(openTimer);
    if (seq !== sessionSeq || dropped) return;
    connections.set(conn.peer, { conn, lastSeen: Date.now(), drop });
    notifyPeers();
    pushAllStates(conn);
  });

  conn.on('data', (msg) => {
    if (seq !== sessionSeq) return;
    handleMessage(msg, conn.peer);
  });

  conn.on('iceStateChanged', (state) => {
    if (state === 'failed' || state === 'closed') drop();
  });

  conn.on('close', drop);
  conn.on('error', drop);
}

function startPeer(hostId, asHost, seq) {
  if (!navigator.onLine) return;

  const p = asHost ? new Peer(hostId, PEER_CONFIG) : new Peer(undefined, PEER_CONFIG);
  peer = p;
  isHost = asHost;

  p.on('open', () => {
    if (seq !== sessionSeq) return;
    if (!asHost) {
      const conn = p.connect(hostId, { reliable: true, serialization: 'json' });
      setupConnection(conn, seq);
    }
  });

  p.on('connection', (conn) => {
    if (seq !== sessionSeq) return;
    setupConnection(conn, seq);
  });

  p.on('disconnected', () => {
    if (seq !== sessionSeq || !navigator.onLine || p.destroyed) return;
    // Reconnecte uniquement à la signalisation SANS couper les pairs déjà connectés
    setTimeout(() => {
      if (seq === sessionSeq && navigator.onLine && !p.destroyed && p.disconnected) {
        try { p.reconnect(); } catch {}
      }
    }, 2000);
  });

  p.on('error', (err) => {
    if (seq !== sessionSeq) return;
    if (asHost && err.type === 'unavailable-id') {
      try { p.destroy(); } catch {}
      startPeer(hostId, false, seq);
      return;
    }
    // Si on a déjà des pairs P2P actifs, on ne coupe rien
    if (connections.size > 0) return;
    scheduleReconnect(seq, 2000);
  });
}

function teardownCurrent() {
  clearTimeout(reconnectTimer);
  for (const entry of connections.values()) {
    try { entry.conn.close(); } catch {}
  }
  connections.clear();
  roomPeers = [];
  if (peer) {
    try { peer.destroy(); } catch {}
    peer = null;
  }
  notifyPeers();
}

export function initP2P(roomId) {
  const urlRoom = new URLSearchParams(window.location.search).get('room');
  const cleanId = (roomId || urlRoom || 'namib-default').trim();
  const safeRoom = cleanId.replace(/[^a-zA-Z0-9_-]/g, '-');
  const hostId = `ndi2018-namib-${safeRoom}`;

  startHeartbeatLoop();
  sessionSeq++;
  const seq = sessionSeq;

  teardownCurrent();
  currentRoomId = cleanId;
  startPeer(hostId, true, seq);

  window.ononline = () => {
    scheduleReconnect(sessionSeq, 1500);
  };

  window.onoffline = () => {
    sessionSeq++;
    teardownCurrent();
  };

  document.onvisibilitychange = () => {
    if (!document.hidden && navigator.onLine && currentRoomId) {
      if (!peer || peer.destroyed || (!isHost && connections.size === 0)) {
        scheduleReconnect(sessionSeq, 500);
      } else if (peer.disconnected) {
        try { peer.reconnect(); } catch {}
      }
    }
  };

  const onExit = () => {
    broadcast({ kind: 'bye' });
    try { peer?.destroy(); } catch {}
  };
  window.onpagehide = onExit;
  window.onbeforeunload = onExit;

  return {
    roomId: cleanId,
    leave: () => {
      sessionSeq++;
      broadcast({ kind: 'bye' });
      teardownCurrent();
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