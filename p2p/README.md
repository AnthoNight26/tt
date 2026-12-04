# Mission Namib — Architecture P2P & Hors-ligne (Défi « Débranchez le serveur ! »)

## Architecture technique

- **Hébergement 100 % statique :** les fonctionnalités collaboratives et hors-ligne fonctionnent entièrement côté client, sans serveur back-end applicatif ni base de données centrale.
- **Synchronisation Pair-à-Pair (WebRTC via PeerJS) :** toutes les données partagées (états synchronisés et alertes en temps réel) transitent directement de navigateur à navigateur via des DataChannels WebRTC (`p2p.js`).
- **Signalisation uniquement :** le serveur de signalisation public fourni par l'écosystème PeerJS (`0.peerjs.com`) et les serveurs STUN publics (Google / Cloudflare) servent exclusivement à la découverte initiale des pairs et à l'établissement de la connexion WebRTC. Aucune donnée applicative n'est stockée ni traitée côté serveur.
- **Mode hors-ligne & résilience :**
  - Mise en cache des ressources statiques via un Service Worker (`sw.js`) en stratégie *Network-First* et un pré-chargement manuel déclenchable par l'utilisateur (`offline.js`).
  - Persistance locale des données dans `localStorage`.
  - Re-synchronisation automatique en P2P dès le retour de la connexion réseau.

## Guide de test rapide

1. Ouvrir le site sur **Chrome** (PC ou mobile) sur deux onglets ou deux appareils connectés au même réseau local.
2. Cliquer sur **Lien** dans la barre P2P en bas à droite pour ouvrir la même room (`?room=...`) sur le second appareil et vérifier que le compteur de pairs s'incrémente.
3. Cliquer sur **⬇ Hors-ligne** pour mettre le site en cache, activer le **mode avion** (ou *Offline* dans DevTools), recharger la page et modifier une donnée : elle reste accessible hors-ligne puis se re-synchronise automatiquement dès le retour du réseau.