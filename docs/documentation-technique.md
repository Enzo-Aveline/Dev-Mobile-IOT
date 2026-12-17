# Documentation technique SmartRoom

**Dépôt Git du projet :** <https://github.com/Enzo-Aveline/Dev-Mobile-IOT> (branche main)

- Documentation : dossier `docs/`
- Preuves des essais : dossier `docs/preuves/`
- Captures de l’application : dossier `docs/images/`

Version documentaire du 17 décembre 2026. Le document décrit le code du dépôt à cette date, l’installation physique Arduino UNO R4 WiFi, les services Docker et l’application Expo. Les services sont au nombre de huit en développement, neuf en mode local avec le relais `local-http`, et huit en production, où Caddy remplace Expo.

Il s’adresse aux développeurs, à la personne qui exploite l’installation et aux lecteurs du projet pédagogique. Les exemples JSON illustrent des formats avec des valeurs fictives. Les adresses `HOTE_PC` et les identifiants entre chevrons doivent être remplacés dans l’environnement concerné.

## Fonctions et périmètre

SmartRoom pilote une pièce à partir d’une température, d’une humidité, d’un détecteur de mouvement et d’une luminosité estimée. Deux lampes et une demande de chauffage sont représentées par les voyants de la matrice de l’Arduino. L’utilisateur consulte les mesures en direct, commande les équipements, modifie les règles locales et consulte un historique.

| Fonction | Réalisation actuelle |
| --- | --- |
| Acquisition physique | DHT11, PIR et pont diviseur avec LDR |
| Commandes manuelles | Grande lampe, petite lampe et demande de chauffage |
| Automatisation | Présence, horaires, luminosité et thermostat avec hystérésis |
| Autonomie | Moteur de décision exécuté sur la carte |
| Historique | Collecteur MQTT vers InfluxDB |
| Résilience | Tampon de mesures sur la carte et acquittement après écriture |
| Application | Expo, React Native et TypeScript |
| Sécurité | Association HTTPS, MQTT TLS/WSS, autorisations par rôle et par pièce, mises à jour signées de la carte |
| Vie privée | Notice, suspension, export et effacement confirmé |
| Exploitation | Docker Compose, Task et Castor |

L’installation physique actuelle utilise l’UNO R4 WiFi. L’identifiant logique historique `esp32-1` permet de rattacher ses mesures aux séries existantes. Le répertoire `firmware/` conserve l’implémentation ESP32 et les fichiers de simulation. Le déploiement sécurisé courant repose sur `hardware/uno-r4-smartroom/` et `compose.secure.yaml`, complété par `compose.prod.yaml` en production.

## Architecture du système

### Vue fonctionnelle

```mermaid
flowchart LR
  Sensors[Capteurs physiques] --> Board[Arduino UNO R4 WiFi]
  Board --> Matrix[Matrice G P C]
  Board -->|MQTT TLS 8883| Gateway[Passerelle secure-mqtt]
  Phone[Application mobile] -->|WSS 8884| Gateway
  Gateway -->|MQTT TLS interne| Broker[Mosquitto privé]
  Broker -->|Télémétrie via passerelle| Collector[Collecteur]
  Collector -->|HTTPS écriture| Database[InfluxDB]
  Phone -->|HTTPS 3443| API[API]
  API -->|HTTPS lecture| Database
  API -->|HTTPS interne 3003| Collector
  Enrollment[Association HTTPS 8443] --> Board
  Enrollment --> Phone
  Enrollment --> API
  Enrollment --> Collector
  Retention[Expiration des sauvegardes] --> Snapshots[Sauvegardes locales]
```

Ce schéma montre l’installation de développement, sur le PC. En production, Caddy reçoit les connexions du téléphone sur le port 443 et les transmet à l’API, à la passerelle et à l’enrôlement. La carte garde ses accès directs : 8443 pour l’association et 8883 pour MQTT.

Le chemin de commande des lampes passe directement du téléphone au broker. Les modifications des règles passent par l’API, qui attend les confirmations MQTT de la carte. Les consultations historiques passent par l’API et InfluxDB.

### Services Docker

| Service | Responsabilité | Accès publié sur le poste |
| --- | --- | --- |
| `secure-broker` | Mosquitto et autorisations Dynamic Security | Réseau Docker interne |
| `enrollment` | Codes uniques, accès temporaires, renouvellement et révocation | HTTPS 8443 |
| `secure-mqtt` | Entrée MQTT TLS et WSS, contrôle des accès et de leur expiration | 8883 et 8884 |
| `influxdb` | Stockage des séries temporelles | HTTPS 8086 sur `127.0.0.1` |
| `collector` | Validation, archivage et application des choix de confidentialité | Ports internes 3002 et 3003 |
| `api` | Historique, états, réglages et opérations de confidentialité | HTTPS 3443 vers le port interne 3001 |
| `mobile` | Serveur de développement Expo/Metro | HTTP 8081 |
| `backup-retention` | Expiration des répertoires de sauvegarde gérés | Réseau désactivé |

En développement, les ports 8443, 8883, 8884, 3443 et 8081 sont liés à `SECURITY_BIND`. InfluxDB est publié sur la boucle locale du poste. Le service de confidentialité du collecteur utilise HTTPS sur le port interne 3003. Son contrôle de disponibilité utilise HTTP sur le port interne 3002.

En production, `compose.prod.yaml` ajoute Caddy et retire Expo. Seuls les ports 80, 443, 8443, 8883 et 8086 sont publiés. Le port 80 redirige vers HTTPS. Le port 8086 donne accès à InfluxDB à travers Caddy, avec le certificat public et l’authentification d’InfluxDB. Il est joignable depuis Internet ; la variable `INFLUX_ALLOWED_IPS` permet de le limiter à certaines adresses.

### Réseaux Docker

| Réseau | Services principaux | Fonction |
| --- | --- | --- |
| `mqtt-backbone` | Broker, passerelle et enrôlement | Accès interne au broker |
| `app` | Passerelle, enrôlement, API, collecteur, Expo en développement et Caddy en production | Communications applicatives et accès réseau nécessaires |
| `database` | InfluxDB, API et collecteur | Accès interne aux données |
| `administration` | InfluxDB, et Caddy en production | Publication de son interface d’administration |

`mqtt-backbone` et `database` sont déclarés internes. La configuration limite les montages de secrets selon le service qui en a besoin.

## Organisation du dépôt

```text
Dev-Mobile-IOT/
├── mobile/
│   ├── App.tsx
│   ├── metro.config.js
│   └── src/
│       ├── security.tsx
│       ├── useRoom.ts
│       ├── api.ts
│       ├── RoomScreen.tsx
│       ├── History.tsx
│       ├── SettingsScreen.tsx
│       └── Privacy.tsx
├── hardware/uno-r4-smartroom/
│   ├── uno-r4-smartroom.ino
│   ├── enrollment_client.h
│   ├── ota_update.h
│   ├── automation_storage.h
│   ├── ldr_sensor.h
│   └── config.example.h
├── shared/
│   ├── SmartRoomAutomation/src/
│   │   ├── AutomationCore.h
│   │   ├── AutomationProtocol.h
│   │   └── SensorHistory.h
│   ├── security-node/
│   └── privacy/
│       ├── notice.json
│       └── policy.js
├── collector/
│   ├── index.js
│   ├── parse.js
│   ├── history.js
│   └── privacy.js
├── api/
│   ├── server.js
│   ├── automation.js
│   └── privacy.js
├── enrollment/
│   ├── server.js
│   ├── state.js
│   ├── broker.js
│   ├── policy.js
│   ├── gateway.js
│   ├── firmware.js
│   ├── pki.js
│   ├── setup.js
│   └── backup-retention.js
├── scripts/
│   ├── ota.cjs
│   └── server/
├── infra/
├── docs/
├── compose.secure.yaml
├── compose.security-base.yaml
├── compose.prod.yaml
├── castor.php
└── Taskfile.yml
```

Les fichiers de configuration propres à l’installation sont générés ou renseignés sur le poste. Les chemins principaux sont `infra/.env`, `.security/`, `hardware/uno-r4-smartroom/config.local.h` et `hardware/uno-r4-smartroom/security.local.h`. Git ignore ces emplacements privés.

## Technologies et versions

Les versions ci-dessous proviennent des fichiers de construction et des déclarations du projet. Les fichiers `package-lock.json` déterminent les dépendances effectivement installées par `npm ci`.

| Composant | Version déclarée ou utilisée dans la construction |
| --- | --- |
| Node.js des conteneurs | Branche 22, image Debian Bookworm slim |
| InfluxDB | `2.7.12` |
| Mosquitto | `2.0.22` |
| Expo | `~58.0.23` |
| React Native | `0.88.1` |
| React | `19.3.0` |
| TypeScript | `~6.0.3` |
| MQTT.js | `5.16.1`, plage `^5.16.1` dans plusieurs clients |
| Client InfluxDB JavaScript | `^1.35.0` |
| Expo SecureStore | `~58.0.3` |
| Expo FileSystem | `~58.0.15` |
| Expo Sharing | `~58.0.24` |
| PubSubClient Arduino | `2.8` |
| ArduinoJson | `7.4.2` |
| Bibliothèque DHT | `1.4.6` |
| Adafruit Unified Sensor | `1.1.15` |

La bibliothèque Arduino Crypto `0.4.0` vérifie la signature des mises à jour de la carte. En production, Caddy utilise l’image `caddy:2`. Le firmware physique cible le FQBN `arduino:renesas_uno:unor4wifi`. Arduino CLI et le cœur Renesas UNO doivent être disponibles sur le poste qui téléverse la carte.

## Matériel et acquisition

### Connexions de l’installation physique

| Élément | Signal | Raccordement documenté |
| --- | --- | --- |
| DHT11 | DATA | D2 |
| DHT11 | Alimentation | IOREF, utilisé à 5 V sur cette carte |
| DHT11 | Masse | GND |
| PIR | OUT | A0 |
| PIR | Alimentation et masse | 5 V et GND |
| LDR | Point milieu du pont | A5 |
| Pont LDR | Branche haute | LDR vers 5 V |
| Pont LDR | Branche basse | Résistance fixe vers GND |
| Sorties | G, P et C | Matrice LED intégrée |

Le modèle générique `config.example.h` démarre avec les capteurs optionnels désactivés. Le matériel identifié et les broches de la carte sont renseignés dans `config.local.h`. Ce fichier contient aussi le Wi-Fi de l’installation.

Les lettres de la matrice indiquent les états appliqués par le logiciel.

| Lettre | Équipement représenté |
| --- | --- |
| G | Grande lampe |
| P | Petite lampe |
| C | Demande de chauffage |

La validation de la commande porte sur l’état logiciel appliqué à cette matrice. Le montage actuel représente les équipements domestiques par ces indicateurs.

### Température et humidité

Le firmware échantillonne le DHT à un intervalle visé de cinq secondes. Il vérifie que la température est finie et comprise entre −40 et 80 °C, et que l’humidité est finie et comprise entre 0 et 100 %. Ces bornes sont les contrôles du contrat logiciel. La plage et la précision physique dépendent du capteur utilisé.

Un échec de lecture produit un diagnostic USB. Le relevé correspondant omet les valeurs DHT invalides. L’acquisition indépendante de luminosité peut continuer.

### Présence

Le PIR est lu en analogique avec une résolution de 12 bits et une référence de 5 V. Cette adaptation reconnaît sa sortie de l’ordre de 3,3 V.

| Paramètre | Valeur du modèle de configuration |
| --- | --- |
| Stabilisation au démarrage | 60 secondes |
| Intervalle visé de lecture | 100 ms |
| Niveau bas | Valeur ADC inférieure ou égale à 655 |
| Niveau haut | Valeur ADC supérieure ou égale à 1638 |
| Zone intermédiaire | Lecture indéterminée |

Une lecture indéterminée suspend l’actualisation de la présence. Le moteur traite ensuite son ancienneté avec sa règle de fraîcheur de 20 secondes.

`motion` décrit le niveau de mouvement lu. `occupied` représente la conclusion temporisée du moteur. Un signal haut renouvelle l’instant du dernier mouvement. Un état occupé peut ainsi durer pendant la temporisation matérielle du PIR, puis pendant la temporisation d’absence configurée dans SmartRoom.

### Luminosité

Pour le pont câblé avec la LDR vers l’alimentation et la résistance fixe vers la masse, le calcul est effectué à partir de l’ADC.

```text
Rldr = Rfixe × (4095 − ADC) / ADC
lux = (RL10 × 10^gamma / Rldr)^(1 / gamma)
```

Les constantes du modèle fourni sont une résistance fixe de 10 kΩ, `RL10 = 50 kΩ` et `gamma = 0,7`. Elles doivent correspondre au composant et au montage réels. Les lux sont présentés comme estimés et la calibration physique reste à réaliser.

Les extrêmes ADC 0 et 4095 rendent le calcul invalide. Le firmware accepte une estimation finie entre 0,1 et 100 000 lux. Le message direct contient la valeur brute, le nom de conversion `uno-r4-divider-v2`, `estimated`, `valid` et `lux`.

## Automatisation locale

### Propriété des décisions

`AutomationCore` s’exécute sur la carte. L’application transmet des commandes et des réglages. Les décisions continuent à être évaluées sur l’Arduino pendant une coupure du téléphone, de l’API ou du broker, dans les limites du temps passé dans les appels réseau bloquants.

Les sorties sont initialisées éteintes au démarrage. Le moteur évalue ensuite les informations disponibles et les priorités manuelles.

### Réglages et valeurs initiales

La configuration EEPROM restaurée remplace les valeurs initiales du constructeur. Les paramètres réellement actifs se lisent dans l’application ou par `GET /api/v1/automation`.

| Champ | Valeur initiale | Contraintes |
| --- | --- | --- |
| `absenceSeconds` | 300 s | Entier de 5 à 3 600 |
| `manualSeconds` | 300 s | Entier de 5 à 3 600 |
| `nightStart` | 1 200, soit 20 h | Minute de 0 à 1 439 |
| `nightEnd` | 420, soit 7 h | Minute distincte de `nightStart` |
| `lightThreshold` | 200 lux | De 1 à 100 000 |
| `lightHysteresis` | 20 lux | Positive ou nulle et inférieure au seuil |
| `comfort` | 20 °C | De 5 à 30 |
| `eco` | 16 °C | De 5 jusqu’à la consigne confort |
| `heatHysteresis` | 0,5 °C | De 0,1 à 5 |
| `useLightSensor` | Selon le constructeur de l’adaptation | Booléen |

### Occupation et fraîcheur

Le moteur utilise trois états d’occupation.

| Valeur interne | JSON | Interprétation |
| --- | --- | --- |
| −1 | `null` | Présence inconnue |
| 0 | `false` | Délai d’absence écoulé |
| 1 | `true` | Dernier mouvement encore dans la période d’occupation |

Au premier signal valide, l’absence peut demander l’écoulement complet du délai configuré. Un mouvement renouvelle ce délai. Les échantillons de présence, de température et de luminosité ont une fraîcheur maximale de 20 secondes pour la décision automatique.

### Éclairage automatique

L’éclairage automatique exige une présence connue et active ainsi qu’une heure valide. Avec le capteur lumineux activé, il exige aussi une luminosité valide et la condition d’obscurité.

Avec les valeurs initiales, une luminosité supérieure ou égale à 200 lux éteint l’éclairage automatique. Un passage strictement sous 180 lux réactive la condition d’obscurité. Entre ces seuils, l’état mémorisé de cette condition est conservé. Son état initial est désactivé.

La plage de nuit va de `nightStart` inclus à `nightEnd` exclu, y compris lorsqu’elle traverse minuit. La petite lampe est choisie pendant la nuit et la grande pendant le jour. Une absence confirmée entraîne l’extinction de l’éclairage automatique.

Lorsque `useLightSensor` est désactivé, la décision utilise la présence et l’heure.

### Chauffage automatique

L’occupation choisit une consigne confort ou éco. Le chauffage démarre sous `consigne − heatHysteresis` et s’arrête à partir de la consigne. Dans l’intervalle intermédiaire, il conserve son état automatique précédent.

Avec une consigne de 20 °C et une hystérésis de 0,5 °C, le démarrage intervient strictement sous 19,5 °C et l’arrêt à partir de 20 °C. Une pièce inoccupée peut demander du chauffage pour atteindre la consigne éco. Une présence inconnue ou une température invalide désactive la demande automatique.

### Priorités manuelles

Une commande de lampe crée ou renouvelle une priorité manuelle sur le groupe éclairage. L’état de l’autre lampe est conservé au moment de la prise de priorité. Une commande de chauffage possède sa priorité indépendante.

La durée est `manualSeconds`, initialement cinq minutes. L’expiration rend la décision à l’automatisme. Une demande de mode `auto` supprime les priorités. Une demande de mode `manual` prend les états courants comme priorités temporaires. Ces priorités sont réinitialisées au redémarrage.

Les raisons de décision sont exposées par les champs `lightingReason` et `heatingReason`. Les valeurs comprennent notamment `manual`, `absence`, `presence_unknown`, `clock_invalid`, `light_invalid`, `bright`, `presence_day`, `presence_night`, `temperature_invalid` et `thermostat`.

### Persistance des réglages

L’UNO utilise deux enregistrements dans des blocs EEPROM distincts, aux offsets 0 et 1 024. Chaque enregistrement porte une signature, une révision, un JSON et un CRC32. La carte choisit la révision valide la plus élevée au démarrage.

Une modification vérifie `expectedRevision`, valide le réglage complet, écrit le nouvel enregistrement, le relit et confirme ensuite la commande. La révision augmente d’une unité. Un conflit produit `revision_conflict`, et une erreur de persistance produit `storage_failed`.

Les accès d’association utilisent d’autres blocs, aux offsets 2 048 et 3 072.

## Démarrage et fonctionnement du firmware

Le démarrage initialise le port USB à 115 200 bauds, la RTC, les réglages sauvegardés, la matrice, les capteurs, l’ADC et le client d’association. La boucle principale traite les éléments suivants.

1. Lire les commandes d’association reçues par USB.
2. Lire le PIR et réévaluer l’automatisation locale.
3. Vérifier le Wi-Fi et maintenir l’association sécurisée.
4. Reconnecter MQTT et reprendre les abonnements.
5. Publier les états et confirmations nécessaires.
6. Prélever les capteurs à l’intervalle visé de cinq secondes.
7. Envoyer l’entrée en tête du tampon historique.

| Mécanisme | Temporisation ou limite |
| --- | --- |
| Nouvelle tentative Wi-Fi | 15 s |
| Nouvelle tentative MQTT | 5 s |
| Nouvelle tentative d’association Arduino | 15 s |
| Acquisition périodique | 5 s visées |
| Réévaluation locale | 100 ms visées |
| MQTT keepalive de la carte | 10 s |
| MQTT socket timeout | 5 s |
| Connexion TLS MQTT | 6 s |
| Tampon MQTT alloué | 2 048 octets |

La carte synchronise la RTC avec l’heure réseau lorsque celle-ci est disponible. L’association fournit également une référence UTC pour l’horodatage des mesures. Les horaires locaux sont calculés pour Europe/Paris avec les changements d’heure implémentés dans `parisMinute()`.

Les tentatives réseau et les lectures de capteurs peuvent bloquer la boucle pendant plusieurs secondes. Les périodes indiquées sont des objectifs d’exécution.

## Contrats MQTT

### Espace de topics

Les topics sont placés sous un préfixe propre à l’installation. Le modèle de dépôt utilise `smartroom/demo-7e4c918b`. Dans les tableaux suivants, `P` représente ce préfixe.

| Topic | Émetteur | Contenu principal | Retained |
| --- | --- | --- | --- |
| `P/sensors/room` | Carte | Température et humidité | Non |
| `P/sensors/presence` | Carte | Mouvement brut et métadonnées | Non |
| `P/sensors/light` | Carte | Lux estimés, validité et ADC | Non |
| `P/led/set` | Mobile | Commande grande lampe | Non |
| `P/led/state` | Carte | État grande lampe | Oui |
| `P/lamp/small/set` | Mobile | Commande petite lampe | Non |
| `P/lamp/small/state` | Carte | État petite lampe | Oui |
| `P/heating/set` | Mobile | Commande chauffage | Non |
| `P/heating/state` | Carte | État, consigne et raison | Oui |
| `P/automation/state` | Carte | Décision complète et fraîcheur | Non |
| `P/automation/get` | API | Lecture de l’état et de la configuration | Non |
| `P/automation/config/set` | API | Modification avec révision attendue | Non |
| `P/automation/config/state` | Carte | Configuration persistante | Oui |
| `P/automation/mode/set` | API | Demande `auto` ou `manual` | Non |
| `P/automation/ack` | Carte | Résultat corrélé d’une commande | Non |
| `P/history/sample` | Carte | Relevé historique horodaté | Non |
| `P/history/ack` | Collecteur | Horodatage de l’entrée traitée | Non |
| `P/device/status` | Carte, ou broker à sa place (LWT) | `online` ou `offline` | Oui |
| `P/probe/ping` | Mobile | Identifiant de test de la carte | Non |
| `P/probe/ack` | Carte | Retour de cet identifiant | Non |

Le mobile et l’API publient leurs commandes en QoS 1. La bibliothèque PubSubClient utilisée par la carte publie les messages en QoS 0. Le tampon historique possède son propre acquittement applicatif. Les mesures qui justifient ces choix sont dans [choix et mesures](choix-et-mesures.md).

La carte déclare un message de dernière volonté (LWT) à sa connexion. Si elle disparaît, le broker publie `offline` sur `P/device/status`. À une coupure électrique réelle, la perte a été déclarée en 14,5 s, pour une limite théorique de 15 s (1,5 fois le keepalive).

### Mesure directe

```json
{
  "bufferedHistory": true,
  "temperature": 22.5,
  "humidity": 45
}
```

Le marqueur `bufferedHistory` indique au collecteur que cette série de capteurs sera archivée par le chemin horodaté. L’application peut afficher la mesure directe immédiatement.

La présence et la luminosité ajoutent des métadonnées de version, pièce, appareil et temps écoulé depuis le démarrage.

```json
{
  "version": 1,
  "room": "room-1",
  "device": "esp32-1",
  "uptimeMs": 125000,
  "bufferedHistory": true,
  "motion": false,
  "adcRaw": 10
}
```

### Commande manuelle

```json
{"on": true}
```

Le téléphone attend un état `automation/state` frais et cohérent avec la demande. Son délai de confirmation est de dix secondes.

### Modification d’un réglage

```json
{
  "version": 1,
  "requestId": "api-exemple-001",
  "expectedRevision": 12,
  "settings": {
    "absenceSeconds": 60,
    "manualSeconds": 300
  }
}
```

La carte fusionne le patch avec ses réglages, contrôle les dix champs du résultat et sauvegarde la nouvelle révision. Son ACK porte le même `requestId`, le résultat `ok`, la révision, le mode et une erreur éventuelle.

L’API confirme seulement après réception d’un ACK, d’un état frais et, selon l’opération, d’une configuration de même révision. Un timeout laisse l’application réelle de la commande à vérifier par une nouvelle lecture.

## Résilience et horodatage

### Tampon de la carte

`SensorHistory` conserve 128 entrées en RAM. Une entrée contient un relevé périodique ou une transition de mouvement entre deux relevés. Les entrées périodiques portent les mesures valides et les états des trois sorties.

À raison d’une entrée toutes les cinq secondes, la capacité théorique est d’environ dix minutes et quarante secondes. Les transitions PIR réduisent cette durée. À saturation, la carte écarte l’entrée la plus ancienne et écrit un diagnostic USB. Une extinction ou un redémarrage efface les entrées encore en RAM.

Les modes, raisons et configurations d’automatisation sont publiés par leur chemin courant. La résolution historique des sorties repose sur leurs relevés périodiques.

### Relevé horodaté

```json
{
  "time": "1795789000123",
  "temperature": 22.5,
  "humidity": 45,
  "lux": 125,
  "motion": false,
  "large": true,
  "small": false,
  "heating": false
}
```

`time` est une chaîne de 13 chiffres représentant les millisecondes UTC depuis l’époque Unix. La chaîne sert également d’identifiant d’acquittement. La carte reconstruit l’instant d’acquisition à partir du temps écoulé et d’une référence UTC, puis le conserve pendant les nouvelles tentatives de cette entrée.

### Écriture et acquittement

```mermaid
sequenceDiagram
  participant A as Arduino
  participant B as Broker
  participant C as Collecteur
  participant I as InfluxDB
  A->>A: Ajouter le relevé en RAM
  A->>B: history/sample
  B->>C: Transmettre le relevé
  C->>C: Vérifier format et politique de conservation
  C->>I: POST write avec heure de mesure
  I-->>C: HTTP 204
  C->>B: history/ack avec time
  B-->>A: Acquittement
  A->>A: Retirer la tête du tampon
```

Une entrée sans confirmation est répétée après trois secondes. Un acquittement perdu provoque la réécriture des mêmes séries, tags, champs et horodatages InfluxDB. Ce choix rend le rejeu idempotent à cette granularité.

Un relevé que la politique de confidentialité demande d’écarter est également acquitté. Cela libère le tampon après une suspension, un effacement ou une expiration de conservation.

### Tampon du collecteur

Le collecteur possède une seconde file RAM pour les événements reçus par le chemin courant. Elle est bornée à 512 événements, traite jusqu’à 20 événements par lot et est reprise par une maintenance toutes les cinq secondes. À saturation, l’événement le plus ancien est écarté.

Les écritures, suspensions et effacements passent par une file séquentielle commune. Le collecteur traite au plus 32 opérations en attente. L’écriture native InfluxDB possède un timeout de huit secondes.

| Incident | Comportement |
| --- | --- |
| Application fermée | Acquisition, automatisation et archivage continuent |
| Broker indisponible | La carte conserve les relevés dans sa capacité RAM et tente la reconnexion |
| Collecteur indisponible | Les relevés historiques restent sur la carte jusqu’à acquittement |
| InfluxDB indisponible | Le relevé historique attend une nouvelle tentative, la file courante reste bornée |
| Coupure électrique de la carte | Réglages et association sauvegardés, tampon RAM perdu |
| Redémarrage du collecteur | File courante RAM perdue, politique privée relue et effacement réappliqué |
| Suspension d’historique | Les mesures restent utilisables en direct et les données historiques concernées sont écartées |

## Collecteur et modèle InfluxDB

### Validation des messages

`collector/parse.js` valide les messages courants et `collector/history.js` valide les relevés horodatés. Les contrôles portent sur les types JSON, les plages physiques, les identifiants attendus, la version, le temps depuis le démarrage et les valeurs d’état autorisées.

Les messages retained sont traités comme des états conservés par le broker. Le chemin historique du collecteur utilise les événements reçus frais et les relevés horodatés. Pour les messages de capteurs marqués `bufferedHistory`, l’archivage passe par `history/sample`.

Un relevé historique est limité à 512 caractères et exige une date à partir de 2024 et au plus une minute dans le futur. La politique de conservation impose ensuite sa borne de 30 jours et les bornes de suspension ou d’effacement.

### Séries et champs

Les tags communs sont `room` et `device`. `lamp_state` porte aussi `lamp`, avec `large` ou `small`.

| Measurement | Champs principaux | Types |
| --- | --- | --- |
| `room_sensors` | `temperature`, `humidity` | Nombres |
| `room_presence` | `motion` | Booléen |
| `room_light` | `lux`, `valid` | Nombre et booléen |
| `lamp_state` | `on` | Booléen |
| `heating_state` | `on`, et selon le chemin `setpoint`, `setpoint_valid` | Booléens et nombre |
| `room_automation` | `large`, `small`, `heating`, `occupied`, validités, consigne, modes, raisons, révision | Booléens, nombres et chaînes |

Une valeur absente et une valeur `false` ont des significations différentes. Les séries de validité servent à exprimer un état connu ou inconnu. L’API fournit la métrique `heating` à partir de `room_automation.heating`. L’export brut peut également contenir `heating_state.on`.

Le collecteur écrit avec une précision à la milliseconde. Les relevés du tampon utilisent l’heure d’acquisition. Les événements du chemin courant utilisent leur heure de réception.

### Conservation

Le bucket courant `smartroom` a une rétention de 2 592 000 secondes, soit 30 jours. Le choix s’applique à toutes les mesures, dont la présence. L’API filtre également les données selon cette durée et la borne d’effacement.

Le réglage `INFLUX_RETENTION` sert à l’initialisation du bucket. Une modification de cette variable demande une mise à jour et une vérification explicites du bucket déjà créé.

### Visualiser les lampes

Les états des lampes sont booléens. Pour un graphe numérique, sélectionner une valeur représentative par fenêtre, puis convertir `true` en 1 et `false` en 0.

```flux
from(bucket: "smartroom")
  |> range(start: -1h)
  |> filter(fn: (r) =>
    r._measurement == "lamp_state" and
    r._field == "on" and
    r.room == "room-1")
  |> aggregateWindow(every: 10s, fn: last, createEmpty: false)
  |> map(fn: (r) => ({ r with _value: if r._value then 1.0 else 0.0 }))
```

La fonction `last` préserve l’état choisi pour chaque fenêtre. La moyenne convient aux mesures numériques comme la température et l’humidité.

## API HTTPS

### Contrôle des accès

L’adresse publiée est `https://HOTE_PC:3443` en développement et `https://smartroom.frize.xyz` en production. Les routes applicatives demandent l’en-tête `Authorization: Bearer <jeton>`. L’API vérifie le condensat du jeton, le rôle `mobile`, l’expiration et la pièce autorisée. Les réponses utilisent `Cache-Control: no-store`.

`GET /health` et `GET /api/v1/privacy/notice` sont publics. Les autres routes décrites ci-dessous sont authentifiées dans le profil sécurisé.

### Routes

| Méthode | Route | Fonction |
| --- | --- | --- |
| GET | `/health` | Disponibilité du processus API |
| GET | `/api/v1/history` | Série historique d’une métrique |
| GET | `/api/v1/state` | Dernier point et fraîcheur |
| GET | `/api/v1/automation` | Lecture confirmée sur la carte |
| PATCH | `/api/v1/automation/settings` | Modification validée et confirmée |
| POST | `/api/v1/automation/mode` | Passage temporaire en manuel ou retour automatique |
| GET | `/api/v1/privacy/notice` | Notice publique |
| GET | `/api/v1/privacy` | Politique d’enregistrement et état d’effacement |
| PATCH | `/api/v1/privacy/recording` | Suspension ou reprise de l’enregistrement |
| DELETE | `/api/v1/privacy/history` | Effacement de l’historique de la pièce |
| GET | `/api/v1/privacy/export` | Export brut paginé |

### Historique et fraîcheur

Les paramètres principaux sont `metric`, `room`, `start` et `end`. Les dates utilisent le format ISO UTC terminé par `Z`, avec une précision maximale à la milliseconde. La période par défaut est de 24 heures, la période maximale de 30 jours et la fin peut dépasser l’heure serveur d’une minute au maximum.

Les métriques disponibles sont `temperature`, `humidity`, `large`, `small`, `lux`, `light_valid`, `motion`, `heating`, `setpoint`, `setpoint_valid`, `occupied`, `occupied_valid`, `mode`, `lighting_reason`, `heating_reason`, `clock_valid` et `config_revision`.

L’historique retourne jusqu’à 5 000 points récents, remis dans l’ordre chronologique. `truncated` signale la présence de points supplémentaires.

```json
{
  "metric": "temperature",
  "room": "room-1",
  "start": "2026-11-27T09:00:00.000Z",
  "end": "2026-11-27T10:00:00.000Z",
  "truncated": false,
  "points": [
    {"time": "2026-11-27T09:59:55.000Z", "value": 22.5, "device": "esp32-1"}
  ]
}
```

`/state` fournit `latest`, `ageMs` et `freshness`. Une mesure récente a au plus 20 secondes. Les autres états sont `stale`, `unknown` et, pour les états historiques de lampe, `unverified`.

### Commandes d’automatisation

Le corps de `PATCH /api/v1/automation/settings` contient `expectedRevision` et un patch `settings`. Le corps de `POST /api/v1/automation/mode` contient `mode`, égal à `auto` ou `manual`.

La passerelle de commande sérialise les opérations, avec au plus huit demandes en file. Une modification relit d’abord la carte, compare sa révision et envoie le patch validé. Le timeout de transaction est de douze secondes.

Une réponse confirmée contient `validated`, `confirmed`, `requestId`, `confirmedAt`, `state` et, selon l’opération, `configuration`.

### Confidentialité et export

La suspension utilise le corps suivant.

```json
{"enabled": false}
```

L’effacement exige une confirmation de la pièce et un identifiant d’opération de 16 à 64 caractères alphanumériques, tirets ou underscores.

```json
{
  "confirmRoom": "room-1",
  "requestId": "erase-exemple-20261127"
}
```

Le collecteur conserve l’identifiant du dernier effacement. Une répétition de cette dernière demande conserve sa borne initiale. Une opération encore en attente est poursuivie avec sa borne enregistrée.

L’export retourne jusqu’à 1 000 enregistrements par page et un `nextCursor`. Le client conserve les mêmes `start` et `end` et fournit ce curseur opaque à l’appel suivant. Le tri utilise le temps et une clé composée de la série, du champ, de l’appareil et de la lampe.

Les enregistrements portent `time`, `measurement`, `field`, `value`, `device` et `lamp`. Les valeurs exportées sont des chaînes. La dernière page contient `nextCursor: null`.

### Statuts utiles

| Statut | Interprétation usuelle |
| --- | --- |
| 200 | Lecture ou opération confirmée |
| 400 | Filtre, corps JSON ou confirmation invalide selon la route |
| 401 | Association requise, expirée ou révoquée |
| 403 | Origine ou pièce refusée |
| 409 | Conflit de révision des réglages |
| 413 | Corps de requête trop volumineux |
| 415 | Type de contenu incorrect |
| 422 | Réglages ou persistance refusés par la carte |
| 429 | File ou fréquence de demandes saturée |
| 503 | Service, base, connexion de commande ou gestion des données indisponible |
| 504 | Confirmation de commande attendue au-delà du délai |

## Application mobile

### Écrans

| Écran | Responsabilité |
| --- | --- |
| Association | QR code (ou saisie du code), notice de confidentialité ; la caméra n’est demandée qu’au moment du scan |
| Pièce | Dessin de la pièce selon les capteurs, mesures, raison de l’automatisme et commandes des équipements |
| Activité | Mesures graphiques et événements historiques |
| Réglages | Consignes, horaires, délais, diagnostics et confidentialité |

`App.tsx` gère les onglets. `useRoom.ts` gère les échanges MQTT et les échantillons reçus. `api.ts` ajoute le jeton HTTP et la pièce à chaque requête. `security.tsx` gère le cycle d’association. `components/RoomScene.tsx` dessine la pièce et `components/ui.tsx` regroupe les couleurs et les composants communs.

Le dessin suit l’état confirmé : une lampe n’y est allumée qu’après la réponse de la carte. Il devient gris quand l’état est inconnu. La dissociation du téléphone demande une confirmation.

### État de connexion

Le téléphone utilise MQTT 3.1.1 sur WSS. Le client tente une reconnexion toutes les trois secondes lorsqu’il est déconnecté, avec un timeout de dix secondes et un keepalive de quinze secondes. À chaque connexion, il se réabonne explicitement et attend le résultat des abonnements.

Les échantillons portent un instant de réception et un numéro de session. Une information est fraîche si la session correspond à la connexion courante, si les abonnements sont prêts et si son âge est inférieur ou égal à vingt secondes. La disponibilité de la pièce repose sur un état d’automatisation frais.

Une interruption annule les commandes en attente. Le retour au premier plan relance le contrôle de l’association et la session MQTT. Le diagnostic propose un échange avec la carte, un test limité au service MQTT et une mesure de latence sur 20 échanges, en QoS 0 ou 1.

L’écran Pièce distingue deux pannes différentes :

| Affichage | Signification |
| --- | --- |
| Pièce connectée | Service joint et état récent de la carte |
| Connexion… | Connexion en cours |
| Service injoignable | Le broker ne répond pas, l’état de la carte est inconnu |
| Carte hors ligne | Le broker répond et signale la perte de la carte |

Sans connexion, l’app affiche le dernier état connu avec son heure. Les commandes restent bloquées : aucune n’est mise en attente pour être envoyée plus tard, car allumer un chauffage avec une heure de retard serait une erreur.

### Stockage et export sur le téléphone

SecureStore conserve l’adresse de l’association, le jeton de renouvellement et le dernier état connu de la pièce. Ce dernier état est effacé à la dissociation. Les accès API et MQTT temporaires restent dans l’état mémoire de l’application. Sur iOS, l’option choisie est `WHEN_UNLOCKED_THIS_DEVICE_ONLY`. [Documentation Expo SecureStore](https://docs.expo.dev/versions/v58.0.0/sdk/securestore/).

L’export écrit un fichier temporaire NDJSON dans le cache, par pages. Sa première ligne contient les métadonnées, la période, la notice et l’état public de confidentialité. La feuille de partage native permet de choisir une destination. Le fichier temporaire est supprimé au retour de cette feuille, sous réserve de l’exécution normale du processus.

Le partage de fichier de ce parcours cible le téléphone. Une copie déjà enregistrée ou partagée conserve son propre cycle de vie chez son détenteur.

## Sécurité et association

### Identités et droits

| Identité | Rôle | Publication MQTT | Réception MQTT |
| --- | --- | --- | --- |
| `arduino-1` | `device` | Capteurs, états, ACK et relevés historiques | Commandes, réglages et ACK historiques |
| `mobile-1` | `mobile` | Commandes des équipements et ping | États autorisés, capteurs, présence de la carte et réponse de test |
| `api-1` | `api` | Lecture et modification de l’automatisation | État, configuration et ACK d’automatisation |
| `collector-1` | `collector` | ACK historiques | Capteurs, états et relevés historiques |

Les autorisations portent sur les topics précis définis dans `enrollment/policy.js`. Dynamic Security applique les autorisations sur le broker, et l’enrôlement synchronise les définitions de rôle. [Documentation Mosquitto](https://mosquitto.org/documentation/dynamic-security/).

L’API possède un jeton InfluxDB de lecture sur le bucket. Le collecteur possède un jeton d’écriture sur ce bucket, utilisé également pour les demandes d’effacement. L’API transmet ces dernières au collecteur par HTTPS interne, en conservant la vérification du jeton mobile.

### Cycle d’association

```mermaid
sequenceDiagram
  participant O as Responsable
  participant E as Enrôlement
  participant C as Client
  participant G as Passerelle
  O->>E: Créer un code pour une identité
  O->>C: Transmettre le code par USB ou saisie
  C->>E: POST v1/enroll sur HTTPS
  E->>E: Consommer le code et créer les accès
  E-->>C: Accès temporaires, renouvellement et CA MQTT
  C->>G: CONNECT MQTT authentifié sous TLS
  G->>G: Vérifier identité, condensat et expiration
  C->>E: POST v1/refresh avant expiration
  E-->>C: Rotation des secrets et nouvelle échéance
  C->>E: POST v1/confirm après enregistrement
  E->>E: Oublier l’ancien jeton
```

| Élément | Valeur du déploiement standard |
| --- | --- |
| Code initial | 32 octets aléatoires, encodés sur 43 caractères Base64URL |
| Durée du code | 10 minutes et une utilisation |
| Accès temporaires | 15 minutes |
| Renouvellement | Rotation à chaque utilisation, expiration après 90 jours sans renouvellement |
| Anticipation du renouvellement | Environ 60 secondes |
| Sessions | Une association active par identité |

L’ancien jeton de renouvellement reste accepté jusqu’à la confirmation du client. Une coupure au milieu d’un renouvellement ne casse donc plus l’association. Une réassociation remplace la session précédente. Le registre d’autorisation contient des condensats de jetons et de mots de passe temporaires. Des fichiers clients privés conservent les jetons de renouvellement nécessaires aux services. L’EEPROM de l’Arduino conserve son renouvellement dans deux blocs alternés avec CRC.

### Transport et révocation

Les échanges applicatifs sécurisés utilisent TLS 1.2 au minimum. L’authentification MQTT repose sur un nom et un mot de passe individuels transportés sous TLS. La carte embarque la CA HTTPS publique d’amorçage et reçoit sa CA MQTT par l’association vérifiée.

La passerelle contrôle le premier paquet CONNECT, l’identité, le mot de passe et l’expiration. Elle revérifie le registre toutes les 500 ms et ferme une connexion révoquée ou expirée. Le broker complète ces contrôles par ses ACL.

La comparaison des condensats de jetons utilise `timingSafeEqual`. Les accès expirés et les registres invalides sont refusés. L’enrôlement borne les corps à 4 096 octets et les tentatives à 30 par minute et par adresse, dans une table bornée.

### Mise à jour à distance de la carte (OTA)

Le programme de la carte peut être remplacé sans câble. Le PC compile la nouvelle version et la signe avec une clé privée Ed25519, qui reste dans `.ota/` sur ce PC. Le fichier signé est déposé sur le serveur, dans `.security/firmware/`.

Au renouvellement de ses accès, la carte annonce son numéro de version. Si une version plus récente existe, l’enrôlement répond avec un lien HTTPS valable 10 minutes et utilisable une seule fois. La carte vérifie la signature, télécharge le fichier, compare son empreinte SHA-256, puis l’installe et redémarre. Elle refuse un numéro égal ou inférieur au sien. Après trois échecs, elle n’essaie plus cette version avant son prochain redémarrage.

État au 17 décembre : la fonction est active dans le firmware téléversé par USB (version 1) et sur le serveur de production. La version 2 est compilée et signée, mais son installation complète à distance n’a pas encore été constatée. Il n’y a pas de retour arrière automatique : une coupure de courant pendant l’installation demande un câble USB.

### Organisation des secrets

| Emplacement | Contenu et accès attendu |
| --- | --- |
| `infra/.env` | Identifiants d’administration et configuration initiale |
| `.security/ca/` | Clés privées des autorités, conservées sur l’hôte |
| `.security/public/` | Certificats publics de confiance |
| `.security/api/`, `collector/`, `tls/`, `gateway/`, `broker/` | Clés et certificats propres aux services |
| `.security/private/` | Configuration privée, administration et état d’association |
| `.security/registry/` | Registre consulté par les services d’autorisation |
| `.security/clients/api/` | Jeton InfluxDB de lecture et renouvellement de l’API |
| `.security/clients/collector/` | Jeton InfluxDB d’écriture et renouvellement du collecteur |
| `.security/outbox/` | Codes uniques prêts à transmettre |
| `.security/privacy/` | Politique de conservation, journal et bornes d’effacement |
| `config.local.h` | Réseau Wi-Fi et configuration physique |
| `security.local.h` | Hôte d’association et CA publique d’amorçage |

Les clés des autorités restent hors des montages des conteneurs. Les serveurs montent leurs propres feuilles TLS. Les répertoires privés utilisent des permissions restrictives. L’accès physique à l’Arduino permet potentiellement d’extraire son secret EEPROM.

### Durcissement Docker et état des services

Les services utilisent des comptes non privilégiés. Plusieurs racines de conteneur sont en lecture seule, les capacités Linux sont supprimées et `no-new-privileges` est appliqué. Les journaux sont bornés à deux fichiers de 5 Mo par service.

Les probes ont un périmètre précis. La santé de l’API indique la réponse de son processus. Celle du collecteur indique l’établissement des abonnements MQTT. Celle de la passerelle contrôle son registre. La lecture d’une mesure récente et une confirmation de la carte complètent la validation de la chaîne fonctionnelle.

## Confidentialité et RGPD

### Responsable, finalité et contexte

La notice `shared/privacy/notice.json` indique Enzo Aveline et `enzo.aveline72@gmail.com` comme contact. L’usage déclaré est personnel et pédagogique. La finalité est le pilotage de la pièce et la consultation des mesures pour vérifier les automatismes du projet.

Le caractère strictement personnel ou domestique peut relever de l’exception prévue à l’article 2 du RGPD. Une démonstration ou une utilisation concernant d’autres personnes demande une analyse du cadre juridique et une information adaptée aux occupants. La notice de l’application décrit encore l’installation sur le PC : elle doit être complétée avec l’hébergeur et les conditions du VPS. [Champ d’application du RGPD](https://www.cnil.fr/fr/reglement-europeen-protection-donnees), [information des personnes](https://www.cnil.fr/fr/informer-les-personnes).

### Données et durées

| Catégorie | Traitement et conservation |
| --- | --- |
| Mesures et états de la pièce | Historique limité à 30 jours |
| Mouvement et occupation | Même durée de 30 jours choisie par le responsable |
| Tampon Arduino | 128 entrées RAM, selon capacité et alimentation |
| Journal de confidentialité | 30 jours et au plus 1 000 entrées |
| Accès temporaires | Expiration à 15 minutes dans le profil standard |
| Renouvellement d’association | Expiration après 90 jours sans renouvellement |
| Sauvegardes gérées | Expiration à 7 jours, contrôlée chaque heure |
| Copies d’export | Gestion par le destinataire de la copie |

La durée de 30 jours est justifiée dans la notice par la comparaison d’un mois de mesures et le diagnostic du projet. Sa pertinence doit être réévaluée si l’usage change. La conservation et la suppression physique d’InfluxDB suivent aussi ses mécanismes de rétention et de compaction. [Conservation selon la CNIL](https://www.cnil.fr/fr/passer-laction/les-durees-de-conservation-des-donnees), [suppression InfluxDB](https://docs.influxdata.com/influxdb/v2/write-data/delete-data/).

### Suspension et effacement

La politique persistante contient notamment `enabled`, `discardBefore`, `deletedBefore`, `deletionPending` et un journal minimal d’opérations.

La suspension désactive l’archivage. La reprise avance la borne d’acceptation des relevés afin d’écarter le tampon antérieur. L’historique déjà enregistré reste accessible pendant une suspension.

L’effacement fonctionne selon cette séquence.

1. Authentifier le téléphone et vérifier sa pièce.
2. Confirmer l’intention avec la saisie « EFFACER » dans l’application.
3. Sérialiser l’opération après les écritures déjà engagées.
4. Écrire la borne et l’identifiant de l’effacement dans le fichier persistant.
5. Supprimer dans InfluxDB les données de la pièce antérieures à cette borne.
6. Confirmer l’opération ou conserver `deletionPending` pour reprise.
7. Écarter les relevés anciens renvoyés par la carte.

L’API applique la borne aux lectures pendant une interruption de la suppression. Au redémarrage, le collecteur réapplique l’effacement enregistré. L’identifiant de la dernière opération protège les données reçues après cette demande lorsqu’elle est répétée.

### Droits et responsabilités d’exploitation

L’application fournit une notice, l’export de l’historique, sa suspension et son effacement. Le contact du responsable permet de demander une copie complémentaire, une rectification, une limitation ou une opposition selon le cadre applicable.

Le responsable vérifie l’identité du demandeur, tient compte des autres occupants d’une pièce partagée, traite la demande et contrôle les copies de sauvegarde ou d’export.

## Installation et commandes

### Prérequis sur le poste

Le lancement utilise Docker et Compose avec la prise en charge d’`include`, Task, Node.js 22, npm, Bash, OpenSSL et Python 3. Les outils réseau du script de préparation sont ceux d’un poste Linux. Arduino CLI et le cœur Renesas UNO servent à la partie physique.

Les services applicatifs s’exécutent dans Docker. La compilation et le téléversement Arduino utilisent les outils installés sur le poste.

### Première mise en route

Depuis la racine du dépôt, démarrer Docker puis lancer les services.

```bash
task up
```

La commande prépare la configuration privée si nécessaire, détecte l’adresse de sortie du PC, génère ou réutilise les autorités, prépare les certificats et démarre les services. Lors de la première migration de la base existante, elle crée une sauvegarde et provisionne les jetons InfluxDB limités.

Les volumes de données sont réutilisés. Le fichier `compose.yaml` participe à l’amorçage historique de cette migration. Les commandes courantes de l’installation passent par `compose.secure.yaml`.

### Configuration de la carte

```bash
task arduino:smartroom:setup
task security:setup
```

Renseigner le Wi-Fi et les capteurs dans `hardware/uno-r4-smartroom/config.local.h`. Les broches doivent correspondre au montage. `task security:setup` prépare `security.local.h` avec l’hôte HTTPS et sa CA publique.

```bash
task arduino:smartroom:build
task arduino:smartroom:upload
task security:code -- arduino-1
task security:arduino:pair
```

Le port par défaut est `/dev/ttyACM0`. Le paramètre `ARDUINO_PORT` permet d’en choisir un autre. `task arduino:permissions` traite les permissions USB si nécessaire. La commande d’association lit le code dans son fichier privé et le transmet par USB.

### Association du téléphone

Le téléphone doit pouvoir joindre le serveur d’association, le WSS, l’API et le serveur Expo du poste. L’adresse du service d’association est `https://HOTE_PC:8443` en développement et `https://smartroom.frize.xyz` en production.

```bash
task pair
```

La commande affiche un QR code dans le terminal. Dans l’app, toucher « Scanner le QR code ». Il est valable dix minutes et une seule fois : ne pas le photographier ni le projeter. La saisie manuelle du code reste possible. Associer un téléphone déconnecte le précédent.

Avec l’autorité locale, l’iPhone exige l’installation du profil public et l’activation de la confiance de cette autorité. L’empreinte à vérifier est affichée par `task status`. En production, cette étape disparaît : le certificat public de Let’s Encrypt est déjà reconnu par le téléphone.

### Commandes d’exploitation

| Commande | Résultat |
| --- | --- |
| `task up` | Construire et démarrer la pile |
| `task status` | Afficher états, adresses et empreinte HTTPS |
| `task up:local` | Démarrer en mode lab, sans certificat sur le téléphone |
| `task pair` | Afficher le QR code d’association du téléphone |
| `task qr` | Afficher le QR Expo |
| `task broker:logs` | Lire les connexions et déconnexions du broker, sans mot de passe |
| `task logs` | Suivre les journaux |
| `task restart` | Arrêter puis reconstruire et relancer les services |
| `task down` | Arrêter les services en conservant les volumes |
| `task api:stop` / `task api:start` | Interrompre ou reprendre l’API |
| `task collector:stop` / `task collector:start` | Interrompre ou reprendre le collecteur |
| `task arduino:monitor` | Lire les diagnostics USB |
| `task security:revoke -- mobile-1` | Révoquer l’accès du téléphone |
| `task security:revoke -- arduino-1` | Révoquer l’accès de la carte |
| `task expo:whoami` | Lire la session Expo |
| `task expo:login` | Authentifier Expo en terminal |

Les mêmes commandes existent avec Castor. Celles du serveur commencent par `castor prod:`, par exemple `castor prod:up`, `castor prod:pair`, `castor prod:check` et `castor prod:backups`. Les mises à jour de la carte utilisent `task ota:init`, `task ota:release` et `task ota:publish`.

Une révocation peut demander une nouvelle association. Pour un backend révoqué, arrêter le service, créer son code `api-1` ou `collector-1`, retirer uniquement son fichier client `session.json`, puis le relancer.

### Réseau et configuration

| Paramètre | Rôle |
| --- | --- |
| `SECURITY_HOST` | Adresse ou domaine annoncé aux clients et utilisé dans les certificats |
| `SECURITY_BIND` | Interface d’écoute des ports publiés |
| `ROOM_ID` | Identité logique de la pièce |
| `DEVICE_ID` | Identité logique de la carte |
| `MQTT_TOPIC_PREFIX` | Préfixe des échanges de l’installation |
| `INFLUX_ORG`, `INFLUX_BUCKET` | Cible des écritures et lectures |
| `INFLUX_RETENTION` | Rétention à l’initialisation du bucket |

Pour choisir explicitement l’adresse annoncée, utiliser la forme suivante.

```bash
SECURITY_HOST=192.168.1.10 task up
```

Après un changement d’adresse, régénérer la configuration et recompiler le firmware pour actualiser son hôte d’amorçage. Le téléphone doit utiliser la nouvelle adresse. Les paramètres stables doivent être conservés par le mode de lancement retenu sur le poste ou le VPS.

## Sauvegarde et restauration

### Éléments à préserver

| Élément | Utilité lors de la reprise |
| --- | --- |
| Volumes InfluxDB `influx-data` et `influx-config` | Mesures et configuration de la base |
| `infra/.env` | Paramètres et administration |
| `.security/ca/` et `.security/public/` | Autorités et confiance des clients |
| `.security/private/`, `broker/`, `registry/` | Associations et autorisations |
| `.security/clients/` | Renouvellements des services et jetons limités |
| `.security/privacy/state.json` courant | Effacements, suspension et journal à conserver |
| Configurations locales Arduino | Réseau, matériel et amorçage TLS |

La première migration crée un snapshot dans `.security/backups/before-tls`. Le service `backup-retention` expire les répertoires gérés après sept jours, selon la date du marqueur `complete` ou celle du répertoire. Il vérifie leur âge chaque heure et fonctionne sans accès réseau.

En production, le script de déploiement installe une tâche cron qui lance `scripts/server/backup.sh` toutes les trois heures. Chaque sauvegarde contient un export InfluxDB et les secrets, et expire après sept jours. Elle reste sur le même serveur : son chiffrement et sa copie ailleurs restent à organiser.

### Ordre de restauration

1. Arrêter l’API et le collecteur pour isoler la reprise.
2. Préserver séparément le fichier de confidentialité courant et les secrets actuels.
3. Restaurer InfluxDB depuis le snapshot choisi avec les outils adaptés à sa version.
4. Remettre à disposition les autorités et les paramètres nécessaires.
5. Exécuter `task privacy:reconcile` lorsque l’InfluxDB HTTPS local répond.
6. Relancer la pile puis vérifier les dates et les autorisations des données accessibles.

`privacy:reconcile` supprime les données antérieures à la plus récente des bornes de conservation et d’effacement. Cette commande requiert le fichier de confidentialité courant. Le collecteur réapplique aussi les effacements à son démarrage. Les copies externes et les exports nécessitent le même suivi de conservation chez leur détenteur.

## Production sur un VPS

SmartRoom est en production depuis le 15 décembre 2026 sur `smartroom.frize.xyz`. Le déploiement est lancé à la main avec `scripts/server/deploy.sh`. L’installation comprend les éléments suivants.

- Un domaine dont l’enregistrement DNS pointe vers le serveur.
- Un certificat public Let’s Encrypt, obtenu et renouvelé par Caddy.
- Une carte configurée pour ce domaine, qui fait confiance à l’autorité privée du projet sur les ports 8443 et 8883.
- Des secrets et des certificats privés créés sur le serveur, hors de Git.
- `SECURITY_HOST` fixé au domaine, pour les services, les certificats et les adresses annoncées.
- Un broker interne sans port publié. InfluxDB reste joignable sur le port 8086, à travers Caddy.
- Une application encore ouverte avec Expo Go. Un build signé reste à faire pour un usage durable.
- Un contrôle automatique prévu toutes les heures, qui écrit un journal mais n’envoie pas d’alerte.
- Une sauvegarde prévue toutes les trois heures, conservée sept jours sur le même serveur.
- Une notice à compléter avec l’hébergeur, la localisation et les destinataires des données.

Le serveur Expo/Metro sur HTTP sert au développement et n’est pas lancé en production. Le renouvellement des certificats privés préparés par `pki.js` est repris lors du lancement si leur validité restante passe sous sept jours. Le contrôle horaire signale un certificat public qui expire dans 20 jours ou moins.

Le 17 décembre, le contrôle lancé depuis Internet a réussi : API et enrôlement joignables, WebSocket du téléphone accepté, redirection vers HTTPS, API sans jeton et connexion MQTT sans identifiants refusées.

## Tests et validation

### Vérifications disponibles

| Commande ou recette | Périmètre et effets |
| --- | --- |
| `task test` | Tests API, collecteur et enrôlement, puis TypeScript dans Docker. La préparation relit la configuration réseau |
| `task automation:test` | Moteur local, contrats et cas limites d’automatisation |
| `task security:test` | Tests d’association et pile TLS/WSS isolée |
| `node enrollment/test/live-services.cjs` | Services réels, avec réassociation puis révocation de `mobile-1` |
| `node enrollment/test/live-services.cjs --arduino` | Même recette, avec fraîcheur des mesures physiques |
| `scripts/test-privacy.cjs` | Tests HTTPS de confidentialité dans un bucket temporaire, nettoyé à la fin |
| Export Expo | Construction des bundles pour les plateformes retenues |

La recette de confidentialité requiert les dépendances Node du collecteur et les paramètres locaux d’administration de la pile de test. Dans l’environnement de développement préparé, elle s’exécute avec la commande suivante.

```bash
NODE_PATH="$PWD/collector/node_modules" node scripts/test-privacy.cjs
```

Les tests `live-services.cjs` modifient l’association mobile réelle. Leur exécution demande de prévoir le code de réassociation du téléphone. La recette de confidentialité utilise ses propres ressources temporaires.

### Intégration continue

Le fichier `.github/workflows/ci.yml` décrit trois travaux : tests et audit des services, vérification et export de l’app, test d’intégration de la sécurité. Le déploiement automatique n’existe pas. **Le 17 décembre, elle a réussi sur les branches `develop` et `main`, en une minute environ.**

### Preuves du 15 décembre 2026

| Essai | Résultat | Preuve |
| --- | --- | --- |
| Tests unitaires | Enrôlement 16/16, collecteur 13/13, API 12/12, relancés le 17 décembre | `task test` |
| Coupure du broker, 60,1 s | 10 mesures sur 10 récupérées | `docs/preuves/2026-12-15-coupure-broker-file.txt` |
| Coupure électrique de la carte | Perte déclarée en 14,5 s, reconnexion sans nouvelle association | `docs/preuves/2026-12-15-coupure-carte-lwt.txt` |
| QoS 0 et QoS 1 pendant une coupure | 74 et 100 commandes reçues sur 100 | `docs/preuves/2026-12-15-qos0-qos1.txt` |
| Aller-retour iPhone → carte → iPhone | 81 ms de médiane sur 20 essais | `docs/preuves/2026-12-15-latence-qos1.png` |

### Preuves du 27 novembre 2026

Au 27 novembre 2026, les validations du projet comprennent les éléments suivants.

- Acquisition réelle DHT, PIR et LDR et stockage de mesures sur la chaîne sécurisée.
- Reconnexion de la carte et renouvellement automatique des accès.
- Récupération de mesures prises pendant une coupure réseau de 25 secondes.
- Tests TLS/WSS, contrôle des rôles, mauvais mots de passe, expiration et révocation dans une pile isolée.
- 33 tests unitaires API, collecteur, confidentialité et enrôlement réussis lors de la validation de la partie RGPD.
- Export de deux pages consécutives de l’historique réel, sans chevauchement entre ces pages.
- Recette d’export, suspension, reprise, effacement InfluxDB et rejet des rejeux sur un bucket temporaire.
- Contrôle TypeScript et exports Expo pour Android, iOS et web réussis.

L’iPhone a été utilisé avec le serveur de production le 16 décembre, en HTTPS et WSS : un réglage envoyé depuis l’app a bien été reçu par la carte. La feuille de partage de l’export n’a pas encore été validée dans ce mode.

## Diagnostic et maintenance

### Démarche de diagnostic

| Symptôme | Vérifications utiles |
| --- | --- |
| Certificat refusé sur iPhone | Hôte saisi, validité du certificat, CA de confiance et procédure HTTPS retenue |
| Code d’association refusé | Code récent, identité visée, utilisation précédente et disponibilité de l’enrôlement |
| API accessible sur PC mais téléphone bloqué | Routage du téléphone vers le PC, adresse publiée, certificat et ports nécessaires |
| Service MQTT connecté et mesures anciennes | Fraîcheur de `automation/state`, connexion de la carte et diagnostics USB |
| Abonnement refusé | Rôle, identité MQTT et résultat SUBACK |
| Historique vide | Période UTC, pièce, métrique, suspension, borne d’effacement et disponibilité du collecteur |
| Erreur de moyenne sur les lampes | Type booléen, sélection de `last`, puis conversion 0/1 pour le graphe |
| PIR toujours occupé | Niveau ADC, durée haute du module, délai logiciel d’absence et stabilité de son installation |
| Luminosité incohérente | Sens du pont, résistance fixe, ADC et calibration des paramètres LDR |
| Réglages refusés avec 409 | Relecture de la révision avant un nouvel envoi |
| Timeout après une commande | Nouvelle lecture de l’état et de la révision sur la carte |
| Effacement en attente | Connexion InfluxDB, état `deletionPending` et reprise de maintenance du collecteur |
| Tampon plein | Durée de coupure, transitions PIR, disponibilité du collecteur et acquittements historiques |

### Journaux et indicateurs

`task status` affiche les services et les adresses. `task logs` suit leurs journaux et `task arduino:monitor` expose les diagnostics de la carte.

Les indicateurs les plus utiles sont l’âge du dernier état d’automatisation, les dates d’acquisition dans InfluxDB, les confirmations de commandes, les révisions de configuration et les acquittements du tampon.

Les logs USB peuvent contenir des mesures et de la présence. Le partage de diagnostics doit suivre les règles de confidentialité de l’installation. Les fichiers privés restent dans leurs emplacements protégés.

### Maintenance courante

Conserver les lockfiles, vérifier les versions et les avis de sécurité avant une mise à jour, puis exécuter la recette adaptée. Contrôler également l’espace des volumes, la disponibilité des sauvegardes et les échéances des certificats.

Une sauvegarde utile doit pouvoir être restaurée avec les règles d’effacement courantes. Le 15 décembre, une copie de la base a été restaurée sur le PC avec le même nombre de valeurs. La restauration complète du serveur, avec ses secrets, reste à tester.

## Limites et travaux restants

| Sujet | Limite actuelle ou validation attendue |
| --- | --- |
| Sorties physiques | Lampes et demande de chauffage représentées par la matrice |
| Présence | Occupation estimée à partir du mouvement et d’un délai |
| Luminosité | Calibration physique des lux à réaliser |
| Continuité des mesures | Périodes d’acquisition espacées par les appels bloquants et capacité des files RAM |
| Persistance du tampon | Entrées en attente perdues lors d’un redémarrage de la carte |
| Granularité d’historique | États d’équipements relevés périodiquement, modes et raisons via le chemin connecté |
| Secrets de la carte | Extraction possible avec accès physique à l’EEPROM |
| Mise à jour de la carte | OTA signée en place, installation complète à distance à constater, pas de retour arrière automatique |
| Batterie | Consommation de l’app seule estimée, non mesurée |
| Autorisations | Une pièce et une identité mobile actives dans la configuration standard |
| Sauvegardes | Création et expiration automatisées, chiffrement et copie externe à organiser |
| Confidentialité | Exports et copies externes à suivre, cadre à réévaluer pour des tiers |
| iPhone | HTTPS utilisé avec la production, partage natif à valider |
| VPS | En service. Port 8086 d’InfluxDB joignable depuis Internet, à fermer ou à restreindre |

## Glossaire

| Terme | Signification dans SmartRoom |
| --- | --- |
| API | Interface HTTPS utilisée par l’application pour lire les données et demander des opérations |
| Broker MQTT | Service qui reçoit des publications et les distribue aux clients abonnés |
| Topic | Adresse logique d’un message MQTT, telle que `P/sensors/room` |
| QoS | Niveau de livraison demandé à MQTT |
| Retained | Dernier message conservé par le broker sur un topic pour de futurs abonnements |
| ACK | Acquittement d’un relevé ou résultat d’une commande |
| SUBACK | Réponse MQTT qui indique le résultat d’un abonnement |
| TLS | Protection chiffrée d’une connexion et vérification du certificat du serveur |
| HTTPS | HTTP transporté sur une connexion TLS |
| WSS | WebSocket sécurisé, utilisé pour MQTT dans l’application |
| CA | Autorité de certification servant de référence de confiance |
| ACL | Règle qui autorise une identité à publier ou recevoir sur un topic |
| Jeton Bearer | Secret présenté à l’API dans l’en-tête d’autorisation |
| TTL | Durée de validité d’un accès ou d’un enregistrement |
| PIR | Détecteur de mouvement infrarouge passif |
| LDR | Résistance dont la valeur varie avec la lumière |
| ADC | Conversion d’une tension analogique en valeur numérique |
| Hystérésis | Écart entre les seuils d’activation et d’arrêt pour limiter les basculements |
| EEPROM | Mémoire persistante utilisée pour les réglages et l’association de la carte |
| CRC32 | Contrôle d’intégrité utilisé pour détecter un enregistrement altéré |
| FQBN | Identifiant de la cible matérielle utilisé par Arduino CLI |
| Measurement | Nom d’une série logique InfluxDB, tel que `room_sensors` |
| Field | Valeur mesurée ou état, tel que `temperature` ou `on` |
| Tag | Attribut qui identifie une série, tel que la pièce, l’appareil ou la lampe |
| Flux | Langage de requête utilisé pour lire InfluxDB 2 dans ce projet |
| NDJSON | Format où chaque ligne contient un objet JSON indépendant |

Dans le navigateur InfluxDB, `_measurement` est le nom de la série, `_field` le nom de la valeur, `_value` son contenu et `_time` sa date. Les tags comme `room`, `device` et `lamp` apparaissent dans leurs propres colonnes.

## Références du dépôt

- [Adaptation matérielle UNO R4 WiFi](../hardware/uno-r4-smartroom/README.md)
- [Dossier de sécurité](dossier-securite.md)
- [Choix techniques et mesures](choix-et-mesures.md)
- [Notice intégrée à l’application](../shared/privacy/notice.json)

Les contrats décrits dans ce document sont vérifiables dans le firmware physique, `shared/SmartRoomAutomation`, `collector/`, `api/`, `enrollment/` et les fichiers Compose. Les guides des étapes précédentes ont été retirés ; ils restent dans l’historique Git.
