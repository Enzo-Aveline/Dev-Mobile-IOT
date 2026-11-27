# Docker, Compose et les commandes du projet

Retour au guide : [../README.md](../README.md)

## 1. En général

### Le problème

« Chez moi ça marche » : chaque développeur a une version de Node, des dépendances et une configuration différentes. Un **conteneur** emballe une application avec tout ce dont elle a besoin et l'exécute de façon isolée, avec le noyau de la machine hôte (plus léger qu'une machine virtuelle).

### Vocabulaire

- **Image** : modèle figé, en lecture seule, décrit par un `Dockerfile` (ex. `node:22-bookworm-slim`).
- **Conteneur** : une image en cours d'exécution.
- **Volume** : stockage qui survit à la destruction du conteneur (bases de données, caches).
- **Réseau Docker** : les conteneurs d'un même projet se joignent par le **nom du service** (`influxdb`), comme un DNS interne.
- **Port publié** : `hôte:conteneur`, rend un service accessible depuis l'extérieur du conteneur.
- **Docker Compose** : un fichier YAML décrit plusieurs services, leurs dépendances, volumes et variables ; une commande les gère.
- **Healthcheck** : une commande qui dit si le service est réellement prêt, pas seulement démarré.

## 2. Dans SmartRoom

### Les services

`compose.yaml` (projet `smartroom-data`) inclut `infra/influx-compose.yaml` et `infra/compose.yaml`.

```mermaid
flowchart LR
    T["Téléphone (Expo Go)"] -- "8081 Metro" --> M["mobile"]
    T -- "3001 HTTP" --> A["api"]
    A --> I[("influxdb :8086")]
    C["collector"] --> I
    A -. "MQTT" .-> B(("Broker EMQX public"))
    C -. "MQTT" .-> B
    D["mosquitto (diagnostic)"]
```

| Service | Image / construction | Port publié | Santé |
| --- | --- | --- | --- |
| `influxdb` | `influxdb:2.7.12` | `127.0.0.1:8086` | `influx ping` |
| `api` | `infra/node.Dockerfile`, `APP_DIR=api` | `IP_DU_PC:3001` | `GET /health` sur 3001 |
| `collector` | `infra/node.Dockerfile`, `APP_DIR=collector` | aucun | `GET /health` sur 3002 (interne) |
| `mobile` | `infra/mobile.Dockerfile` | `IP_DU_PC:8081` | `GET /status` sur 8081 |
| `mosquitto` | `eclipse-mosquitto:2.0.22` | `127.0.0.1:1883`, `IP_DU_PC:9001` | aucune |

Points à remarquer :

- **Dépendances** : `api` et `collector` attendent `influxdb: condition: service_healthy` ; `mobile` attend que `api` soit sain. `up --wait` bloque jusqu'à ce que tout soit sain (timeout de 180 s dans le Taskfile).
- **Healthchecks** : ce sont de petites commandes `node -e "fetch(...)"`. Le collecteur n'est « sain » que lorsque son abonnement MQTT est confirmé.
- **Volumes** : `influx-data` et `influx-config` (base), `mobile-node-modules` (dépendances du mobile, séparées du code monté), `expo-session` (connexion Expo). `task down` les conserve ; seul `down --volumes` les supprimerait.
- **Code monté** : `./mobile:/app` pour le rechargement à chaud. `infra/mobile-entrypoint.sh` réinstalle les dépendances si `package-lock.json` a changé (comparaison d'empreinte SHA-256).
- **`node.Dockerfile`** : une image commune à l'API et au collecteur ; `npm ci --omit=dev`, `NODE_ENV=production`, utilisateur `node` (non root).
- **DNS explicites** (`1.1.1.1`, `8.8.8.8`) sur `api` et `collector` : le relais DNS de Docker Desktop a déjà échoué (`EAI_AGAIN`) sur un partage de connexion mobile ; les noms internes comme `influxdb` restent résolus par Docker.
- **Variables** : `x-influx-env` (ancre YAML) évite de répéter `INFLUX_URL`, `INFLUX_TOKEN`... ; `${VAR:-défaut}` donne une valeur par défaut, `${VAR:?message}` rend la variable obligatoire.
- **`restart: unless-stopped`** : les services reviennent après un redémarrage de Docker.
- **`.dockerignore`** exclut `.env`, `node_modules`, `.expo`, `config.local.h` des images : les secrets n'y entrent pas.

### Les secrets et l'adresse du PC : `scripts/dev.sh`

`bash scripts/dev.sh setup` (appelé par `task up`) :

1. vérifie que Docker répond ;
2. crée `infra/.env` (droits 600) et **ajoute seulement les valeurs manquantes** (`ensure_setting`) : mot de passe et jeton InfluxDB générés avec 32 octets aléatoires (`/dev/urandom`), organisation, bucket, rétention `30d`, URL MQTT, préfixe, `ROOM_ID`, `DEVICE_ID` ;
3. détecte l'IPv4 du PC (`ip route get`) ou prend `SMARTROOM_LAN_IP`, et l'écrit dans `.env`.

Pourquoi l'IP ? Le téléphone doit joindre `API` et `Metro` par l'adresse du PC. D'où `EXPO_PUBLIC_API_URL: http://${SMARTROOM_LAN_IP}:3001` dans Compose. Les autres sous-commandes : `info` (adresses) et `qr` (extrait le QR code des logs Expo).

### Task et Castor

Deux lanceurs exposent les mêmes tâches : `Taskfile.yml` (Task) et `castor.php` (Castor, en PHP). Règle du projet : toute modification de l'un est répliquée dans l'autre (mêmes noms, descriptions, préconditions). `:` dans Task devient un espace de noms dans Castor (`api:stop`).

| Commande | Effet |
| --- | --- |
| `task up` | `setup`, puis `docker compose ... up -d --build --wait`, affiche les adresses et le QR code |
| `task down` / `restart` | arrête (volumes conservés) / arrête puis relance |
| `task status`, `logs`, `qr` | état, journaux, QR code |
| `task api:stop` / `api:start`, `collector:stop` / `collector:start` | couper un service pour tester la panne |
| `task test` | `npm test` de l'API et du collecteur, `npm run typecheck` du mobile, dans des conteneurs |
| `task expo:login`, `expo:whoami` | compte Expo (nécessaire pour Expo Go sur iPhone) |
| `task automation:test` / `status` / `auto` | tests C++, lecture et retour automatique (voir [automatisation-embarquee.md](automatisation-embarquee.md)) |
| `task arduino:smartroom:setup` / `build` / `upload` | carte UNO R4 physique |

Chaque appel Compose utilise `--env-file infra/.env -f compose.yaml`.

## À retenir

- Image = modèle, conteneur = exécution, volume = données durables, Compose = plusieurs services d'un coup.
- Un healthcheck rend `depends_on` fiable : « démarré » n'est pas « prêt ».
- `.env` est généré sans écraser l'existant ; il n'est jamais versionné ni copié dans les images.
- Le PC doit être joignable du téléphone : d'où la détection de `SMARTROOM_LAN_IP`.
- Task et Castor restent synchronisés.

## Glossaire

- **Ancre YAML** (`&influx-env`, `<<:`) : réutiliser un bloc de configuration.
- **Bind mount** : dossier de l'hôte monté dans le conteneur (`./mobile:/app`).
- **LAN** : réseau local partagé par le PC et le téléphone.

Voir aussi : [InfluxDB et collecteur](influxdb-collecteur.md), [API HTTP](api-http.md), [sécurité et tests](securite-et-tests.md).
