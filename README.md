Hébergement 100 % statique (aucun serveur back-end, aucune base de données centrale).

Synchronisation P2P en WebRTC via la bibliothèque Trystero : toutes les données applicatives (états partagés et alertes) transitent directement de navigateur à navigateur.

Signalisation uniquement : les relais publics MQTT fournis par l'écosystème de Trystero servent exclusivement à la découverte initiale des pairs pour ouvrir le canal WebRTC (aucune donnée stockée côté serveur).

Mode hors-ligne : Service Worker + persistance localStorage avec re-synchronisation automatique au retour du réseau.