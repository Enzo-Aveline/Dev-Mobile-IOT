# Séries temporelles, InfluxDB et collecteur

Retour au guide : [../README.md](../README.md)

## 1. Les séries temporelles en général

Une température mesurée toutes les 5 secondes, ce n'est pas une ligne qu'on modifie : c'est une **suite de valeurs datées** qu'on ajoute sans jamais les réécrire. On l'interroge presque toujours par période (« la dernière heure », « les 24 dernières heures ») et on veut vite des min/max ou une courbe.

Une base de **séries temporelles** est optimisée pour cela : écritures massives en ajout, requêtes par plage de temps, suppression automatique des vieilles données (**rétention**).

### Vocabulaire InfluxDB 2

- **Organisation (org)** : espace de travail. Ici `smartroom`.
- **Bucket** : « bac » de données avec sa durée de rétention. Ici `smartroom`, rétention `30d`.
- **Measurement (mesure)** : le type de donnée, comme une table. Ex. `room_sensors`.
- **Field (champ)** : la valeur mesurée (`temperature`), de type nombre, booléen ou texte. Non indexée.
- **Tag** : une étiquette texte indexée qui décrit la source (`room`, `device`). Sert à filtrer vite.
- **Point** : un enregistrement = mesure + tags + champs + horodatage.
- **Token** : la clé d'API. Elle reste côté serveur (voir [sécurité](securite-et-tests.md)).
- **Flux** : le langage de requête d'InfluxDB 2, qui enchaîne des étapes avec `|>`.

```mermaid
flowchart LR
    P["Point"] --> M["measurement : room_sensors"]
    P --> T["tags : room=room-1, device=esp32-1"]
    P --> F["fields : temperature=24.5, humidity=48"]
    P --> H["timestamp"]
```

## 2. InfluxDB dans SmartRoom

### Déploiement

Service `influxdb` de `infra/influx-compose.yaml` : image `influxdb:2.7.12`, port publié uniquement sur `127.0.0.1:8086`, volumes `influx-data` et `influx-config`. L'initialisation (utilisateur, org, bucket, rétention, token administrateur) se fait au **premier démarrage seulement** via les variables `DOCKER_INFLUXDB_INIT_*`, alimentées par `infra/.env`. Modifier `.env` ensuite ne change pas une base déjà créée. Détails Docker : [docker-compose.md](docker-compose.md).

### Les mesures réellement écrites

Le collecteur ajoute toujours les tags `room` (`room-1`) et `device` (`esp32-1`) ; ce sont des étiquettes de configuration, pas une authentification de la carte.

| Mesure | Origine (topic) | Champs |
| --- | --- | --- |
| `room_sensors` | `sensors/room` | `temperature`, `humidity` (nombres) |
| `lamp_state` | `led/state`, `lamp/small/state` | `on` (booléen) + tag `lamp` = `large` ou `small` |
| `room_presence` | `sensors/presence` | `motion` (booléen) |
| `room_light` | `sensors/light` | `lux`, `valid` |
| `room_automation` | `automation/state` | `large`, `small`, `heating`, `occupied`, `occupied_valid`, `setpoint`, `setpoint_valid`, `mode`, `lighting_mode`, `heating_mode`, `lighting_reason`, `heating_reason`, `clock_valid`, `temperature_valid`, `light_valid`, `light_mode`, `config_revision` |
| `heating_state` | `heating/state` | `on`, `setpoint_valid`, `setpoint` |

Un détail important : quand une valeur est **inconnue**, le champ est **omis** et un champ `_valid` passe à `false` (par exemple `occupied_valid=false`). On n'écrit jamais un zéro inventé. Pour lire l'occupation, il faut donc lire `occupied_valid` avec `occupied`.

## 3. Le collecteur MQTT vers InfluxDB

Fichiers : `collector/index.js` (connexion, écriture) et `collector/parse.js` (validation). Il s'abonne en QoS 1 à sept topics : `sensors/room`, `sensors/presence`, `sensors/light`, `led/state`, `lamp/small/state`, `automation/state`, `heating/state`.

```mermaid
sequenceDiagram
    participant B as Broker MQTT
    participant C as Collecteur
    participant I as InfluxDB
    B->>C: message (topic, payload)
    C->>C: parseMessage : retenu ? JSON ? plages ?
    alt message valide
        C->>I: point (mesure, tags, champs, horodatage)
    else invalide ou retenu
        C->>C: ignoré
    end
```

### Ce que `parseMessage` vérifie

- Message **retenu** : ignoré (un snapshot n'est pas un nouvel événement).
- JSON invalide ou non objet : ignoré.
- Pour présence, lumière et automatisation : `version === 1`, `room` et `device` identiques à la configuration, `uptimeMs` entier entre 0 et 2^32-1.
- `sensors/room` : température entre -40 et 80, humidité entre 0 et 100, nombres finis.
- `sensors/light` : si `valid` est vrai, `lux` entre 0,1 et 100000 ; si faux, `lux` doit être `null`.
- `setpoint` entre 5 et 30 ou `null` ; raisons dans des listes fermées (`presence_unknown`, `absence`, `bright`...).

Les tests sont dans `collector/parse.test.js` (voir [sécurité et tests](securite-et-tests.md)).

### Limites assumées (et pourquoi)

- **Horodatage de réception** : le point est daté `new Date()` au moment où le collecteur reçoit le message, pas au moment de la mesure sur la carte (la carte n'envoie qu'un `uptimeMs`).
- **Pas de rattrapage** : si le collecteur ou le Wi-Fi tombe, les messages perdus ne sont pas récupérés (`'MQTT offline; messages during the outage are not recovered'`). Le broker ne les conserve pas pour un client en `clean: true`.
- **Écriture par lots** : `flushInterval: 1000` ms, tentatives de renvoi en mémoire seulement.
- **Santé** : si `COLLECTOR_HEALTH_PORT` est défini (3002 dans Compose), `/health` répond 200 seulement quand l'abonnement est confirmé. Cela ne prouve pas que la carte publie.
- Un refus d'abonnement (QoS 128) arrête le processus : Docker le relance (`restart: unless-stopped`).

### Types de champs

Dans `collector/index.js` : booléen vers `booleanField`, texte vers `stringField`, nombre vers `floatField`. Conséquence : on ne fait pas de moyenne sur un booléen ; pour `mode` ou `lighting_reason` on prend la dernière valeur (`last`).

## 4. Interroger avec Flux

L'API (`api/server.js`) construit une requête de ce type, avec une métrique choisie dans une liste blanche :

```text
from(bucket: "smartroom")
  |> range(start: time(v: "..."), stop: time(v: "..."))
  |> filter(fn: (r) => r._measurement == "room_sensors" and r._field == "temperature" and r.room == "room-1")
  |> group()
  |> sort(columns: ["_time"], desc: true)
  |> limit(n: 5001)
```

Chaque étape lit comme une phrase : prendre le bucket, restreindre à la période, filtrer mesure/champ/pièce, regrouper en une seule table, trier du plus récent, limiter. Pour les lampes, un filtre `r.lamp == "large"` s'ajoute. Voir [api-http.md](api-http.md).

## À retenir

- Mesure = type de donnée ; tags = qui (indexés) ; champs = valeurs ; point = tout ça + heure.
- Le collecteur est un traducteur filtrant MQTT vers InfluxDB : il valide, ne décide rien.
- Valeur inconnue = champ absent + `_valid=false`, jamais zéro.
- L'historique reflète ce qui a été reçu ; les trous ne sont pas reconstitués.

## Glossaire

- **Rétention** : durée après laquelle les points sont supprimés (30 jours ici).
- **Flux** : langage de requête InfluxDB 2.
- **Flush** : envoi groupé des points en attente.

Voir aussi : [MQTT](mqtt.md), [docker-compose.md](docker-compose.md).
