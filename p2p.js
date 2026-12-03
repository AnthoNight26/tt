// p2p.js — Couche réseau P2P sans serveur (WebRTC via Trystero)
// Si le réseau bloque MQTT, remplace /mqtt par /nostr sur la ligne ci-dessous
import { joinRoom, getRelaySockets } from 'https://esm.sh/trystero@0.20.1/nostr';

const APP_ID = 'ndi2018-namib-p2p-v1';

let room = null;
let currentRoomId = null;
let sendStateMsg = null;
let sendEventMsg = null;

const peers = new Set();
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

function notifyPeers() {
  const list = [...peers];
  peerListeners.forEach((fn) => fn(list));
}

function pushAllStates(targetPeerId) {
  if (!sendStateMsg) return;
  for (const [key, store] of stores.entries()) {
    if (store.updatedAt > 0) {
      sendStateMsg({ key, data: store.data, updatedAt: store.updatedAt }, targetPeerId);
    }
  }
}

/**
 * 1. Initialise la connexion P2P dans une room (ex: code mission).
 * Si aucun roomId n'est passé, lit ?room=... dans l'URL ou utilise 'namib-default'.
 */
export function initP2P(roomId) {
  const urlRoom = new URLSearchParams(window.location.search).get('room');
  const cleanId = (roomId || urlRoom || 'namib-default').trim();

  if (room) {
    room.leave();
    peers.clear();
  }

  currentRoomId = cleanId;
  room = joinRoom({
    appId: APP_ID,
    relayUrls: [
      'wss://relay.damus.io',
      'wss://nos.lol',
      'wss://relay.primal.net',
      'wss://relay.snort.social'
    ]
  }, cleanId);

  // Diagnostic : affiche au bout de 3s quels relais sont réellement ouverts (1 = OPEN)
  setTimeout(() => {
    const status = Object.entries(getRelaySockets()).map(([u, ws]) => `${u}: ${ws.readyState}`);
    console.log('[P2P Relais]', status);
  }, 3000);

  // Noms d'actions <= 12 caractères (contrainte interne de Trystero)
  const [sendState, getState] = room.makeAction('state');
  const [sendEvt, getEvt] = room.makeAction('evt');

  sendStateMsg = sendState;
  sendEventMsg = sendEvt;

  // Réception d'un état synchronisé (résolution Last-Write-Wins)
  getState(({ key, data, updatedAt }) => {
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
  });

  // Réception d'un événement ponctuel (alerte, chat, ping)
  getEvt(({ type, payload }, peerId) => {
    const cbs = eventListeners.get(type);
    if (cbs) cbs.forEach((fn) => fn(payload, peerId));
  });

  // Quand un pair arrive, on lui pousse nos données locales
  room.onPeerJoin((peerId) => {
    peers.add(peerId);
    notifyPeers();
    pushAllStates(peerId);
  });

  room.onPeerLeave((peerId) => {
    peers.delete(peerId);
    notifyPeers();
  });

  // Si on revient en ligne, on renvoie nos modifs faites hors-ligne
  // Au retour du réseau, on relance la room après 1,5s pour recréer la connexion WebRTC
  window.ononline = () => {
    setTimeout(() => initP2P(currentRoomId), 1500);
  };
  
  return {
    roomId: cleanId,
    leave: () => room.leave(),
    getShareUrl: () => {
      const url = new URL(window.location.href);
      url.searchParams.set('room', cleanId);
      return url.toString();
    }
  };
}

/**
 * 2. Crée une donnée partagée en P2P + sauvegardée hors-ligne.
 * Retourne { get(), set(newData) }.
 */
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
      if (sendStateMsg && navigator.onLine) {
        sendStateMsg({ key, data: store.data, updatedAt: store.updatedAt });
      }
    }
  };
}

/**
 * 3. Envoie un événement instantané à tous les pairs (ex: alerte SOS, serpent).
 */
export function sendEvent(type, payload) {
  if (sendEventMsg && navigator.onLine) {
    sendEventMsg({ type, payload });
  }
}

export function onEvent(type, callback) {
  if (!eventListeners.has(type)) eventListeners.set(type, new Set());
  eventListeners.get(type).add(callback);
  return () => eventListeners.get(type)?.delete(callback);
}

/**
 * 4. Suivi du nombre de pairs connectés (pour l'indicateur dans la navbar).
 */
export function onPeersChange(callback) {
  peerListeners.add(callback);
  callback([...peers]);
  return () => peerListeners.delete(callback);
}