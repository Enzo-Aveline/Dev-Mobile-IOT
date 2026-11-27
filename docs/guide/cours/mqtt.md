# MQTT : le système nerveux de SmartRoom

Retour au guide : [../README.md](../README.md)

## 1. MQTT en général

### Pourquoi MQTT ?

Un objet connecté (une carte avec un capteur de température, par exemple) a peu de mémoire, une connexion Wi-Fi parfois capricieuse et doit parler à plusieurs clients : une application mobile, une base de données, un script de test. HTTP, avec son modèle « je demande, tu réponds », est mal adapté : il faudrait interroger la carte en permanence, et chaque client devrait connaître son adresse.

MQTT résout cela avec le modèle **publication / abonnement** (publish/subscribe) :

- Personne ne parle directement à personne.
- Tout le monde parle à un intermédiaire, le **broker**.
- Un client **publie** un message sur un **topic** ; tous les clients **abonnés** à ce topic le reçoivent.

Le protocole est léger (en-têtes de quelques octets) et garde une connexion TCP ouverte, ce qui convient aux microcontrôleurs.

```mermaid
flowchart LR
    C["Carte (capteurs)"] -- "publie sensors/room" --> B(("Broker"))
    M["Application mobile"] -- "s'abonne sensors/room" --> B
    K["Collecteur"] -- "s'abonne sensors/room" --> B
    B --> M
    B --> K
```

### Vocabulaire

- **Broker** : le serveur qui reçoit les messages et les redistribue (Mosquitto, EMQX...).
- **Topic** : une chaîne hiérarchique séparée par des `/`, par exemple `smartroom/demo-7e4c918b/sensors/room`. Ce n'est pas une file d'attente : c'est une étiquette.
- **Payload** : le contenu du message, ici toujours du JSON.
- **QoS** (qualité de service) : 0 = « au plus une fois » (sans accusé), 1 = « au moins une fois » (accusé de réception, doublons possibles), 2 = « exactement une fois ».
- **Retained** (retenu) : le broker garde le dernier message d'un topic et le renvoie à tout nouvel abonné. Pratique pour connaître un état sans attendre la prochaine publication.
- **Clean session** : à la connexion, le broker oublie les abonnements précédents du client.
- **Keepalive** : le client signale régulièrement qu'il est vivant.
- **Transports** : MQTT sur TCP (port 1883 non chiffré, 8883 en TLS) ou sur **WebSocket** (WS, WSS en chiffré). WebSocket existe parce que les navigateurs et certains environnements mobiles ne savent pas ouvrir un socket TCP brut.

## 2. MQTT dans SmartRoom

### Qui se connecte comment ?

| Client | Bibliothèque | Transport | Fichier |
| --- | --- | --- | --- |
| Carte ESP32 (Wokwi) | PubSubClient | TLS, `broker.emqx.io:8883` | `firmware/src/main.cpp` |
| UNO R4 WiFi | PubSubClient + `WiFiSSLClient` | TLS, port 8883 (imposé par un `static_assert`) | `hardware/uno-r4-smartroom/uno-r4-smartroom.ino` |
| Application mobile | `mqtt` (MQTT.js) | `wss://broker.emqx.io:8084/mqtt` | `mobile/src/useRoom.ts` |
| Collecteur | `mqtt` | idem (variable `MQTT_URL`) | `collector/index.js` |
| API (passerelle des réglages) | `mqtt` | idem | `api/automation.js` |

La carte utilise TLS sur TCP, alors que le mobile utilise WebSocket sécurisé : le broker EMQX offre les deux sur des ports différents.

### EMQX public contre Mosquitto local

- **EMQX public** (`broker.emqx.io`) : utilisé en développement parce qu'il ne demande rien à installer et que la carte simulée dans le navigateur (Wokwi) peut l'atteindre. Inconvénient : tout le monde voit les messages, il n'y a pas de contrôle d'accès. Le préfixe `smartroom/demo-7e4c918b` évite les collisions mais **n'est pas un secret**.
- **Mosquitto local** : défini dans `infra/compose.yaml` (image `eclipse-mosquitto:2.0.22`) avec la configuration `infra/mosquitto/local.conf` (TCP 1883 sur `127.0.0.1`, WebSocket 9001, `allow_anonymous true`). Il sert aux diagnostics (`scripts/check-mqtt.cjs`). Un Mosquitto privé avec authentification est prévu pour la production, pas encore réalisé.

### Les topics

Tous sont préfixés par `smartroom/demo-7e4c918b` (variable `MQTT_TOPIC_PREFIX`, `EXPO_PUBLIC_MQTT_TOPIC_PREFIX` côté mobile).

| Suffixe | Sens | Retenu ? | Contenu |
| --- | --- | --- | --- |
| `sensors/room` | carte vers clients | non | `{"temperature":..,"humidity":..}` |
| `sensors/presence` | carte vers clients | non | `motion` (booléen) et métadonnées |
| `sensors/light` | carte vers clients | non | `lux`, `valid`, `conversion`... |
| `led/state`, `lamp/small/state` | carte vers clients | oui | `{"on":true}` (grande / petite lampe) |
| `heating/state` | carte vers clients | oui | `on`, `setpoint`, `reason` |
| `automation/state` | carte vers clients | non | décisions, raisons, modes (toutes les 5 s) |
| `automation/config/state` | carte vers clients | oui | réglages et `revision` |
| `automation/ack` | carte vers client | non | accusé d'une commande |
| `led/set`, `lamp/small/set`, `heating/set` | client vers carte | non | `{"on":true}` |
| `automation/get`, `automation/mode/set`, `automation/config/set` | client vers carte | non | commande avec `version` et `requestId` |
| `probe/ping`, `probe/ack` | test de liaison | non | identifiant unique |

Règles observables dans le code :

- Les **commandes ne sont jamais retenues** (`retain: false`) : sinon un redémarrage de la carte rejouerait une vieille commande.
- Les **états** des lampes et du chauffage sont retenus : un mobile qui se connecte voit tout de suite le dernier état connu. Mais `useRoom.ts` ignore les messages retenus (`if (packet.retain) return`) : un snapshot n'est pas la preuve que la carte répond maintenant. De même `collector/parse.js` renvoie `null` pour un message retenu.
- Les messages « de télémétrie » portent `version: 1`, `room`, `device` et `uptimeMs` ; chaque client rejette un message dont ces champs ne correspondent pas.

### Les QoS réellement utilisés

- Abonnements du mobile, du collecteur et de l'API : QoS 1.
- Publications du mobile et de l'API : `{ qos: 1, retain: false }`.
- Publications de la carte : `mqtt.publish(topic, payload, retained)` de PubSubClient, qui ne sait publier qu'en QoS 0.

### Cycle d'une commande (exemple : allumer la grande lampe)

```mermaid
sequenceDiagram
    participant M as Mobile
    participant B as Broker
    participant C as Carte
    M->>B: publie led/set {"on":true} (QoS 1)
    B->>C: livre le message
    C->>C: priorité manuelle, GPIO, évaluation
    C->>B: publie automation/state (large=true)
    B->>M: livre automation/state
    M->>M: large=true reçu, commande confirmée
```

Le mobile n'affiche pas « succès » à la publication : il attend un `automation/state` dont le champ correspond à l'état désiré, sinon il abandonne après 10 s (`useRoom.ts`).

### Options de connexion (mobile)

`mobile/src/mqttOptions.ts` : `clean: true`, `keepalive: 15`, `reconnectPeriod: 3000`, `connectTimeout: 10000`, `protocolVersion: 4` (MQTT 3.1.1) et `resubscribe: false` : l'application s'abonne explicitement à chaque connexion et vérifie l'accusé d'abonnement (SUBACK), plutôt que de laisser la bibliothèque le faire. Le script `scripts/check-mobile-reconnect.cjs` teste ce comportement.

## À retenir

- MQTT = broker + topics + publish/subscribe ; les clients ne se connaissent pas.
- Commandes non retenues, états retenus ; un retenu n'est pas une preuve de vie.
- La carte parle TLS/TCP (8883), le mobile WSS (8084) : même broker, mêmes topics.
- Le broker public est pratique mais ouvert à tous : pas de données sensibles.

## Glossaire

- **ACK** : accusé de réception applicatif (`automation/ack`).
- **SUBACK** : accusé d'abonnement du broker ; QoS 128 = refus.
- **Préfixe** : début commun des topics du projet.

Pour la suite : [InfluxDB et collecteur](influxdb-collecteur.md), [automatisation embarquée](automatisation-embarquee.md).
