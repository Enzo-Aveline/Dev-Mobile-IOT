> Cette procédure décrit la configuration antérieure à la tâche 18. Pour l’installation Arduino actuelle, utiliser [la procédure sécurisée](securite-18.md) et `compose.secure.yaml`.

> **Archive.** Cette page décrit une étape antérieure du projet. L’installation actuelle est décrite dans la [documentation technique](documentation-technique.md).

# Automatisation locale — tâche 16

Les deux firmwares incluent maintenant le moteur de présence/lumière/heure. Voir [règles, réglages persistants, ACK et recette](automatisation-16.md). Les commandes des lampes conservent leurs topics et passent en priorité manuelle cinq minutes. `automation/get`, `automation/mode/set` et `automation/config/set` ajoutent lecture, retour automatique et réglages confirmés. `task automation:status` et `task automation:auto` utilisent ces contrats.

Pour Wokwi, charger **tous les sept fichiers actuels** de [la procédure des capteurs](capteurs-15.md), dont les deux en-têtes du moteur commun et `automation_storage.h`. Les recettes historiques ci-dessous ne listent pas toutes ces dépendances ajoutées depuis.

# Test public actuel — EMQX

Le serveur public Mosquitto n’ayant pas permis la connexion, le diagnostic utilise temporairement **EMQX**. Ce serveur n’est pas Mosquitto : il ne valide pas l’exigence de déploiement Mosquitto. Le broker Docker local reste disponible séparément et la liaison téléphone ↔ Mosquitto local est validée par l’utilisateur.

## À faire maintenant

1. Dans Wokwi, remplacer entièrement `sketch.ino` par `firmware/src/main.cpp`, y compris le certificat DigiCert. Conserver `libraries.txt` avec `PubSubClient@2.8`.
2. Démarrer Wokwi et attendre `MQTT connected; subscribe ...`.
3. Redémarrer Expo avec `cd mobile` puis `npx expo start --clear`. L’écran doit afficher `wss://broker.emqx.io:8084/mqtt`.
4. Appuyer sur **Tester l’échange avec Wokwi**, attendre la confirmation ; vérifier `MQTT RX ping` et `MQTT TX ack` dans Wokwi.
5. Arrêter Wokwi et refaire le test : absence de réponse attendue après 10 secondes. Redémarrer et retester.

Configuration : ESP32 sur `broker.emqx.io:8883` avec validation TLS et CA DigiCert fournie par EMQX ; mobile sur `wss://broker.emqx.io:8084/mqtt`. Préfixe commun inchangé : `smartroom/demo-7e4c918b`. Le serveur public est destiné aux tests ; aucun message sensible, aucune garantie d’authenticité de l’objet sur ces topics publics.

## Preuve obtenue

Test réel depuis le PC, TLS ↔ WSS, réussi :

```bash
node scripts/check-mqtt.cjs mqtts://broker.emqx.io:8883 wss://broker.emqx.io:8084/mqtt
```

Résultat : `TCP RX ping`, `WS RX ack`, `PASS: WS → TCP → WS`. Le 6 novembre 2026, l’utilisateur confirme également que le test d’échange depuis le téléphone avec Wokwi fonctionne via EMQX. Les essais de coupure/reprise ne sont pas encore confirmés. Le trajet public Mosquitto reste non validé.

Sources : https://www.emqx.com/en/mqtt/public-mqtt5-broker ; https://github.com/emqx/MQTT-Client-Examples ; CA : https://assets.emqx.com/data/broker.emqx.io-ca.crt .

---

## Historique des configurations précédentes

# Tâche 03 — Connexion MQTT

## Recette téléphone + Wokwi en ligne

1. Dans le projet Wokwi existant, remplacer `sketch.ino` par **tout** le contenu de `firmware/src/main.cpp` (certificat TLS inclus). Garder le circuit.
2. Remplacer le contenu de `libraries.txt` dans Wokwi par celui de `firmware/libraries.txt`. Le firmware utilise **PubSubClient 2.8 de Nick O’Leary (knolleary)**. Supprimer toute autre bibliothèque MQTT fournissant `PubSubClient.h` (notamment la variante Imroy qui utilise `set_server` / `set_callback`).
3. Démarrer Wokwi. Attendre le log `MQTT connected; subscribe smartroom/demo-7e4c918b/probe/ping`. La connexion nécessite le Wi-Fi Wokwi-GUEST et une horloge NTP synchronisée pour vérifier le certificat TLS.
4. Dans un terminal, lancer `cd mobile`, puis `npm install` et `npx expo start --clear`. Ouvrir/recharger l'application sur téléphone.
5. Attendre **Broker connecté via WSS**, puis appuyer sur **Tester l’échange avec Wokwi**.
6. Attendu dans Wokwi : `MQTT RX ping: probe-...`, puis `MQTT TX ack`. Attendu sur téléphone : **Échange confirmé : téléphone → ESP32 → téléphone**.
7. Arrêter Wokwi puis relancer le test : l'application doit afficher une absence de réponse après 10 secondes, même si le broker reste connecté. Redémarrer Wokwi et refaire le test.

Conserver les logs Wokwi et le résultat du téléphone, ou confirmer ces deux observations dans la conversation. Aucun succès n'est affiché sur la seule publication : la réponse doit contenir l'identifiant du test courant.

## Configuration retenue pour le diagnostic

- Broker public : `test.mosquitto.org`.
- Mobile : `wss://test.mosquitto.org:8081/mqtt`.
- ESP32 : MQTT TLS sur port `8886`, certificat vérifié avec ISRG Root X1, sans `setInsecure`.
- Préfixe de test : `smartroom/demo-7e4c918b`.
- Envoi téléphone : `/probe/ping`, identifiant unique ; retour ESP32 : `/probe/ack`, même identifiant. Messages non retained. Le téléphone ignore les réponses retained et les identifiants d'autres tests.
- MQTT.js côté mobile, PubSubClient côté firmware. Abonnement QoS 1 ; réponse firmware QoS 0 (limitation PubSubClient). Les topics métier LED/capteurs seront intégrés dans les tâches suivantes.

Le broker public n'offre aucun contrôle d'accès sur ces topics. Le préfixe limite les collisions mais n'est pas un secret ni une authentification. Envoyer seulement des messages de test. Ce service ne remplace pas un déploiement Mosquitto privé avec authentification/ACL pour la suite.

Pour changer de serveur : copier `mobile/.env.example` en `mobile/.env`, adapter l'URL et le préfixe, redémarrer Expo. Adapter aussi `MQTT_HOST`, `MQTT_PORT`, `TOPIC_PREFIX` et l'autorité TLS dans `firmware/src/main.cpp`. Les variables EXPO_PUBLIC sont visibles par les utilisateurs ; ne pas y placer de secret serveur.

## Diagnostic local reproductible

Avec Docker et les dépendances mobile installées :

```bash
docker compose -f infra/compose.yaml -p smartroom-diagnostic up -d
node scripts/check-mqtt.cjs
docker compose -f infra/compose.yaml -p smartroom-diagnostic down
```

Attendu : `TCP RX ping`, `WS RX ack`, `PASS: WS → TCP → WS`. Les ports du broker de diagnostic sont liés à 127.0.0.1 ; il n'est pas accessible directement depuis le téléphone ni Wokwi en ligne.

Pour tester le broker public depuis le PC :

```bash
node scripts/check-mqtt.cjs mqtts://test.mosquitto.org:8886 wss://test.mosquitto.org:8081/mqtt
```

## Résultats obtenus le 6 novembre 2026

- TypeScript : réussi.
- Export Android : réussi, 623 modules, bundle Hermes 2,2 Mo.
- Compilation ESP32 : réussie, RAM 46 168 octets, flash 904 105 octets.
- Mosquitto 2.0.22 local (Docker), échange TCP ↔ WebSocket réel : réussi.
- Serveur public depuis l'environnement de développement : échec `socket hang up`. Cause non déterminée (réseau ou service distant).
- Téléphone ↔ Wokwi sur broker public : **à vérifier par l'utilisateur**. Aucune validation de bout en bout revendiquée.

Si Wokwi ne se connecte pas, relever le code `MQTT connect failed`, vérifier l'accès réseau et l'horloge ; si l'application ne se connecte pas, relever le statut affiché. Ne pas désactiver la vérification TLS pour contourner un problème de certificat.

## Sources

- https://test.mosquitto.org/ — ports et limites du serveur public.
- https://docs.wokwi.com/guides/esp32-wifi — accès Internet Wokwi-GUEST.
- https://github.com/mqttjs/MQTT.js — client WebSocket React Native.

## Incident de connexion rapporté

L’utilisateur constate une reconnexion permanente côté mobile ; la capture Wokwi montre `MQTT connect failed: -4` (timeout MQTT). Les nouveaux essais depuis l’environnement de développement échouent avant CONNACK sur les points d’accès publics TCP/TLS et WebSocket. La cause précise reste indéterminée ; le service public ou son accès réseau est suspecté, sans preuve de panne générale. L’application affiche désormais la dernière erreur MQTT au lieu de la masquer derrière le statut de reconnexion. La tâche reste En cours.

## Test téléphone sur Mosquitto Docker local

Le port TCP reste limité à 127.0.0.1. Pour rendre uniquement le port WebSocket accessible sur l’IP Wi-Fi du PC :

```bash
SMARTROOM_LAN_IP=172.20.10.2 docker compose -f infra/compose.yaml -p smartroom-diagnostic up -d
node scripts/check-mqtt.cjs mqtt://127.0.0.1:1883 ws://172.20.10.2:9001
```

L’IP détectée lors de la configuration est 172.20.10.2. Si le PC change de réseau, adapter cette IP (commande `ip -4 route get 1.1.1.1`), relancer Docker avec la nouvelle IP et adapter `mobile/.env` :

```text
EXPO_PUBLIC_MQTT_URL=ws://172.20.10.2:9001
```

Le fichier `.env` local est ignoré par Git. Redémarrer Expo avec `npx expo start --clear`. Téléphone et PC doivent pouvoir communiquer sur le même réseau local. Appuyer sur **Tester le broker seul** : le message **Téléphone ↔ broker confirmé (sans Wokwi)** valide un aller-retour du téléphone via le broker, sur un topic propre à cette session mobile.

Cette recette utilise WS sans TLS et sans identifiants sur le réseau de test local. Aucun port n’est ouvert sur le routeur. Ne pas utiliser cette configuration pour un déploiement Internet.

Le bouton **Tester l’échange avec Wokwi** attend toujours un vrai ESP32 ; Wokwi en ligne n’accède pas directement à cette IP privée. Un test broker seul réussi ne valide pas la chaîne Wokwi.

Arrêt : `docker compose -f infra/compose.yaml -p smartroom-diagnostic down`.

## Décision de poursuite

Le 6 novembre 2026, l’utilisateur choisit de poursuivre l’application avec EMQX. La tâche 03 est clôturée avec cette adaptation explicite. L’installation d’un Mosquitto privé, la migration et les essais de déploiement sont reportés dans la tâche Notion « Mise en production — Installer Mosquitto et migrer depuis EMQX » : https://app.notion.com/p/410d8ec18af4810cae4de28d1aa6fc49 . Les réserves historiques de statut ci-dessus sont remplacées par cette décision ; le trajet public Mosquitto n’est toujours pas attesté.

## Tâche 07 — Client MQTT React Native validé

Le critère « souscription et publication via WebSocket sur téléphone » a déjà été validé pendant la tâche 03 : Expo Go, MQTT.js, WSS sur EMQX, publication ping et réception de la réponse Wokwi avec identifiant vérifié. L’utilisateur avait confirmé le succès. La tâche 07 est clôturée en réutilisant cette preuve, sans nouveau test revendiqué. Tableau de bord, commandes LED mobiles et mesures mobiles restent à réaliser dans les tâches 08 à 10.

## Diagnostic de démarrage Wi-Fi / NTP

Si les mesures série apparaissent mais qu’aucune ligne `MQTT TLS connecting` n’apparaît, le démarrage est bloqué avant MQTT : Wi-Fi ou horloge NTP. Le firmware affiche désormais la phase exacte, démarre NTP après obtention de l’IP et relance Wi-Fi/NTP après 30 secondes d’attente. TLS reste vérifié.

Séquence attendue : `WiFi connected; IP=...`, `NTP synchronization started`, `Clock synchronized; TLS ready`, puis `MQTT connected` et `Sensors published`. Si `Waiting for WiFi` ou `waiting for NTP reply` persiste, arrêter la simulation, recharger la page Wokwi et relancer. La passerelle publique peut être temporairement indisponible ; ces diagnostics n’affirment pas la cause réseau et ne constituent pas une validation du correctif dans Wokwi.

## Reconnexion mobile — correction du 26 novembre 2026

Le message « Abonnement refusé » pouvait provenir d'un faux diagnostic après une reconnexion au broker : MQTT.js réabonnait automatiquement les topics, puis le gestionnaire `connect` les demandait une seconde fois. Les abonnements déjà connus étaient ignorés et le callback renvoyait `[]`, interprété par l'application comme un refus.

La configuration `mobile/src/mqttOptions.ts` désactive cette réinscription automatique (`resubscribe: false`) : chaque `connect` déclenche l'abonnement explicite, validé avec un nouveau SUBACK. Le collecteur suit la même politique. Les refus réels restent des erreurs. Les tentatives après un refus de connexion sont activées, et le keepalive mobile est de 15 secondes.

Le retour au premier plan de l'application recrée une session ; les anciennes mesures restent périmées jusqu'à réception d'une mesure de cette session. Un bouton « Relancer la connexion MQTT » est disponible dans le diagnostic. Un redémarrage de Wokwi seul ne nécessite pas de réabonner le mobile si sa connexion au broker est restée ouverte.

Test de régression isolé, sans modifier les topics des lampes :

```bash
node scripts/check-mobile-reconnect.cjs mqtt://127.0.0.1:1883
```

Il publie des mesures depuis deux connexions successives, interrompt ensuite la connexion de l'abonné et vérifie les cinq confirmations d'abonnement et la réception après reprise. Le délai de reconnexion du test est raccourci à 100 ms (application : 3 s). `--legacy` permet de reproduire l'échec avec la configuration précédente. Il faut un broker local accessible ou fournir une URL WSS.

Ces essais avec MQTT.js ne remplacent pas la validation du cycle arrêt/reprise sur le téléphone physique et Wokwi.
