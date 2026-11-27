# Guide du projet SmartRoom

SmartRoom est une **pièce connectée** : une carte électronique lit la température, l'humidité, la présence et la luminosité, allume deux lampes et un chauffage selon des règles, et une application mobile permet de tout voir et commander. L'historique est conservé dans une base de données.

Ce guide explique **comment le projet est construit** et **comment il fonctionne**. Les notions techniques sont détaillées dans des [mini-cours](#mini-cours) séparés, à lire au besoin.

> Ce guide se lit sans connaître l'historique du projet. L'installation pas à pas est dans le [README](../../README.md).

## Sommaire

1. [Vue d'ensemble](#vue-densemble)
2. [Les composants](#les-composants)
3. [Trois parcours de données](#trois-parcours-de-données)
4. [L'automatisation sur la carte](#lautomatisation-sur-la-carte)
5. [Le déploiement local avec Docker](#le-déploiement-local-avec-docker)
6. [Organisation du dépôt](#organisation-du-dépôt)
7. [Mini-cours](#mini-cours)
8. [Par où commencer](#par-où-commencer)

## Vue d'ensemble

Il y a quatre grands acteurs. La **carte** (ESP32 simulé ou Arduino UNO R4 WiFi) mesure et décide. Le **broker MQTT** transporte les messages. Le **mobile** affiche et commande. Le **back-end** (collecteur, base, API) garde l'historique.

```mermaid
flowchart LR
    subgraph Piece["La pièce"]
        Capteurs["Capteurs<br/>DHT, PIR, LDR"]
        Carte["Carte<br/>ESP32 ou UNO R4 WiFi<br/>moteur d'automatisation"]
        Sorties["Sorties<br/>2 lampes + voyant chauffage"]
        Capteurs --> Carte
        Carte --> Sorties
    end

    Broker(["Broker MQTT<br/>EMQX public en développement"])

    subgraph PC["Le PC, dans Docker"]
        Collecteur["Collecteur"]
        Influx[("InfluxDB")]
        API["API HTTP"]
        Expo["Serveur Expo"]
        Collecteur --> Influx
        API --> Influx
    end

    Mobile["Application mobile<br/>Expo Go"]

    Carte <-->|"MQTT"| Broker
    Broker -->|"MQTT"| Collecteur
    Broker <-->|"MQTT sur WebSocket"| Mobile
    Mobile -->|"HTTP : historique et réglages"| API
    API -->|"MQTT : réglages"| Broker
    Expo -.->|"charge l'application"| Mobile
```

Deux idées structurent tout le projet :

- **La carte décide seule.** Les règles tournent sur la carte, application fermée, sans API ni base. Le back-end *observe* ses décisions, il ne les calcule pas.
- **Le mobile ne parle jamais à InfluxDB.** Il passe par l'API, qui garde le jeton de la base côté serveur.

## Les composants

| Composant | Rôle | Dossier | Cours |
| --- | --- | --- | --- |
| Carte ESP32 (simulée) | Lit les capteurs, applique les règles, publie en MQTT | `firmware/` | [Microcontrôleurs](cours/esp32-arduino.md) |
| Carte UNO R4 WiFi (physique) | Même rôle, avec des capteurs réels | `hardware/uno-r4-smartroom/` | [Microcontrôleurs](cours/esp32-arduino.md) |
| Moteur d'automatisation | Règles communes aux deux cartes | `shared/SmartRoomAutomation/` | [Automatisation](cours/automatisation-embarquee.md) |
| Broker MQTT | Distribue les messages entre les acteurs | EMQX public ; Mosquitto local de diagnostic | [MQTT](cours/mqtt.md) |
| Collecteur | Écoute MQTT, écrit dans InfluxDB | `collector/` | [InfluxDB et collecteur](cours/influxdb-collecteur.md) |
| InfluxDB | Base de séries temporelles | `infra/influx-compose.yaml` | [InfluxDB et collecteur](cours/influxdb-collecteur.md) |
| API HTTP | Sert l'historique et relaie les réglages | `api/` | [API HTTP](cours/api-http.md) |
| Application mobile | Affiche et commande la pièce | `mobile/` | [Expo et React Native](cours/expo-react-native.md) |
| Docker Compose | Lance tous les services du PC | `compose.yaml`, `infra/` | [Docker](cours/docker-compose.md) |

## Trois parcours de données

### 1. Télémétrie : de la mesure à l'écran

La carte publie ses mesures toutes les quelques secondes. Le mobile les reçoit en direct ; le collecteur les enregistre pour l'historique.

```mermaid
sequenceDiagram
    participant C as Carte
    participant B as Broker MQTT
    participant M as Mobile
    participant K as Collecteur
    participant I as InfluxDB
    participant A as API HTTP

    C->>B: publie sensors/room, sensors/presence, sensors/light
    B-->>M: reçoit en direct (abonné)
    B-->>K: reçoit (abonné, QoS 1)
    K->>I: écrit le point (mesure, champ, horodatage)
    M->>A: GET /api/v1/history
    A->>I: requête Flux
    I-->>A: points
    A-->>M: JSON de l'historique
```

Les topics écoutés par le collecteur : `sensors/room`, `sensors/presence`, `sensors/light`, `led/state`, `lamp/small/state`, `automation/state`, `heating/state`, tous préfixés par `smartroom/demo-7e4c918b`. Détails dans le [cours MQTT](cours/mqtt.md).

### 2. Commande : allumer une lampe depuis le mobile

```mermaid
sequenceDiagram
    participant M as Mobile
    participant B as Broker MQTT
    participant C as Carte

    M->>B: publie led/set {"on": true}
    B-->>C: transmet la commande
    Note over C: priorité manuelle pendant 5 minutes
    C->>C: allume la lampe
    C->>B: publie led/state (retained)
    B-->>M: confirmation de l'état réel
    Note over M: l'écran suit l'état confirmé,<br/>pas l'ordre envoyé
```

Le mobile n'affiche l'état qu'une fois **confirmé par la carte**. Au bout de cinq minutes sans nouvelle commande, la carte revient aux règles automatiques.

### 3. Réglages : changer la consigne de chauffage

Les réglages sont **validés deux fois**, puis **confirmés** par la carte. Chaque réglage porte une *révision* pour éviter que deux clients ne s'écrasent.

```mermaid
sequenceDiagram
    participant M as Mobile
    participant A as API HTTP
    participant B as Broker MQTT
    participant C as Carte

    M->>A: PATCH /api/v1/automation/settings
    Note over A: validation des valeurs et des limites
    A->>B: automation/config/set (révision attendue)
    B-->>C: transmet
    Note over C: valide, enregistre en mémoire<br/>persistante, relit
    C->>B: automation/ack (succès, nouvelle révision)
    C->>B: automation/config/state (retained)
    B-->>A: ack
    A-->>M: réponse : réglage confirmé
```

Si la révision est périmée ou une valeur hors limites, la carte refuse et le mobile affiche l'erreur. Voir le [cours sur l'automatisation](cours/automatisation-embarquee.md) et le [cours sur l'API](cours/api-http.md).

## L'automatisation sur la carte

Les décisions dépendent de trois entrées : **occupation**, **luminosité** et **heure**. Le schéma résume la logique ; les valeurs détaillées sont dans le [cours sur l'automatisation](cours/automatisation-embarquee.md).

```mermaid
flowchart TD
    Debut(["Évaluation environ toutes les 100 ms"]) --> Donnees{"Mesures nécessaires<br/>connues et récentes ?<br/>moins de 20 s"}
    Donnees -->|"Non"| Off["Sorties automatiques OFF"]
    Donnees -->|"Oui"| Occ{"Pièce occupée ?<br/>mouvement dans les 5 dernières minutes"}
    Occ -->|"Non"| Absence["Lampes OFF<br/>consigne chauffage 16 °C"]
    Occ -->|"Oui"| Lux{"Obscurité ?<br/>active sous 180 lux<br/>inactive à partir de 200 lux"}
    Lux -->|"Non"| Jour["Lampes OFF<br/>consigne 20 °C"]
    Lux -->|"Oui"| Heure{"Heure Europe/Paris"}
    Heure -->|"07:00 à 20:00"| Grande["Grande lampe ON<br/>consigne 20 °C"]
    Heure -->|"20:00 à 07:00"| Petite["Petite lampe ON<br/>consigne 20 °C"]
```

Le chauffage suit sa propre règle : il s'enclenche sous la consigne moins 0,5 °C et s'arrête à la consigne. Une commande manuelle prend le dessus pendant cinq minutes, puis la carte revient à l'automatique.

États du mode de chaque groupe (lampes, chauffage) :

```mermaid
stateDiagram-v2
    [*] --> Automatique
    Automatique --> Manuel: commande reçue
    Manuel --> Manuel: nouvelle commande<br/>(le délai repart)
    Manuel --> Automatique: 5 minutes écoulées
    Manuel --> Automatique: mode auto demandé
```

Le mode manuel ne survit pas à un redémarrage ; les réglages, eux, sont conservés.

## Le déploiement local avec Docker

`task up` (ou `castor up`) prépare les secrets puis démarre tous les services du PC.

```mermaid
flowchart LR
    Dev["task up"] --> Setup["scripts/dev.sh setup<br/>crée infra/.env,<br/>détecte l'IP du PC"]
    Setup --> Compose["docker compose up"]
    Compose --> Influx[("influxdb<br/>port 8086")]
    Compose --> API["api<br/>port 3001"]
    Compose --> Col["collector"]
    Compose --> Expo["mobile (Expo)<br/>port 8081"]
    Compose --> Mos["mosquitto<br/>ports 1883 et 9001"]
    Influx -.->|"healthcheck OK avant"| API
    Influx -.->|"healthcheck OK avant"| Col
    Compose --> QR["affiche le QR code Expo"]
```

L'API et le collecteur attendent qu'InfluxDB soit en bonne santé avant de démarrer. Les données persistent dans des volumes Docker, y compris après `task down`. Détails dans le [cours Docker](cours/docker-compose.md).

## Organisation du dépôt

```mermaid
flowchart TD
    Racine["Dev-Mobile-IOT"] --> mobile["mobile/<br/>application Expo + TypeScript"]
    Racine --> firmware["firmware/<br/>ESP32, PlatformIO, Wokwi"]
    Racine --> hardware["hardware/<br/>UNO R4 WiFi physique"]
    Racine --> shared["shared/SmartRoomAutomation/<br/>moteur commun"]
    Racine --> api["api/<br/>API HTTP Node.js"]
    Racine --> collector["collector/<br/>MQTT vers InfluxDB"]
    Racine --> infra["compose.yaml + infra/<br/>services Docker"]
    Racine --> scripts["scripts/<br/>recette et diagnostic"]
    Racine --> docs["docs/<br/>documentation et preuves"]
    firmware -.->|"utilise"| shared
    hardware -.->|"utilise"| shared
```

## Mini-cours

Chaque cours explique la notion de façon générale, puis montre comment SmartRoom l'utilise.

| Cours | Contenu |
| --- | --- |
| [MQTT](cours/mqtt.md) | Broker, topics, publication et abonnement, QoS, messages retenus, sécurité du transport |
| [InfluxDB et collecteur](cours/influxdb-collecteur.md) | Séries temporelles, mesures et champs, requêtes Flux, rôle du collecteur |
| [Automatisation embarquée](cours/automatisation-embarquee.md) | Règles, hystérésis, temporisations, priorité manuelle, réglages persistants |
| [Expo et React Native](cours/expo-react-native.md) | Application mobile, hooks, gestion de la connexion MQTT |
| [Docker et Compose](cours/docker-compose.md) | Conteneurs, volumes, healthchecks, services du projet, Taskfile et Castor |
| [API HTTP](cours/api-http.md) | Endpoints, validation, passerelle des réglages, pourquoi pas d'accès direct à la base |
| [Microcontrôleurs](cours/esp32-arduino.md) | ESP32, UNO R4 WiFi, capteurs, simulation Wokwi, code partagé |
| [Sécurité et tests](cours/securite-et-tests.md) | Secrets, TLS, validation, stratégie de tests |

## Par où commencer

- **Comprendre le projet en 15 minutes** : lire cette page, puis le cours [MQTT](cours/mqtt.md).
- **Faire tourner le projet** : [README](../../README.md), section « Tout démarrer avec Docker ».
- **Modifier l'application** : cours [Expo et React Native](cours/expo-react-native.md), puis `mobile/src/`.
- **Modifier les règles** : cours [Automatisation](cours/automatisation-embarquee.md), puis `shared/SmartRoomAutomation/`.
