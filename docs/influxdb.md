> Cette procédure décrit la configuration antérieure à la tâche 18. Pour l’installation Arduino actuelle, utiliser [la procédure sécurisée](securite-18.md) et `compose.secure.yaml`.

# Tâche 11 — Collecte MQTT vers InfluxDB

Configuration de développement : InfluxDB OSS 2.7.12, bucket `smartroom`, rétention initiale de 30 jours et volume Docker persistant. Le collecteur Node.js s'abonne au broker EMQX. Le jeton reste côté serveur : ne jamais le placer dans le code mobile ni le committer. Le jeton initial est administrateur ; créer un jeton limité au bucket pour un déploiement durable.

## Démarrage

Le démarrage recommandé est maintenant `task up`, qui lance tous les services locaux dans Docker et réutilise l'historique existant. Voir [les commandes Docker](docker.md). Les instructions manuelles ci-dessous restent une alternative ; ne pas les lancer en parallèle.

Prérequis : Docker et son daemon démarrés, Node.js 22 et npm. Depuis la racine :

```bash
cp infra/.env.example infra/.env
```

Modifier `infra/.env` : remplacer le mot de passe et le jeton par des valeurs privées et aléatoires. Puis :

```bash
docker compose --env-file infra/.env -f infra/influx-compose.yaml -p smartroom-data up -d
npm --prefix collector ci
set -a
. infra/.env
set +a
npm --prefix collector start
```

La configuration est utilisée lors de la première initialisation du volume uniquement. Modifier ensuite `.env` ne change pas les identifiants ni la rétention déjà créés. L'interface est accessible localement sur `http://127.0.0.1:8086`. Arrêter le collecteur avec Ctrl+C puis `docker compose --env-file infra/.env -f infra/influx-compose.yaml -p smartroom-data down` ; les données restent dans le volume.

Les variables facultatives `MQTT_URL`, `MQTT_TOPIC_PREFIX`, `ROOM_ID`, `DEVICE_ID` et `INFLUX_URL` permettent d'adapter l'installation. `ROOM_ID` et `DEVICE_ID` sont des étiquettes de configuration, non une identité authentifiée par l'ESP32.

## Données et limites

- `room_sensors` : champs numériques `temperature` (°C) et `humidity` (%), valeurs finies dans les plages du DHT22.
- `lamp_state` : champ booléen `on`, tag `lamp=large` ou `lamp=small`.
- Tags `room` et `device` configurés sur le collecteur. Horodatage : réception par le collecteur, pas instant de mesure de l'objet.
- Les messages MQTT invalides et les snapshots retained reçus à l'abonnement sont ignorés. Le collecteur ne peut donc pas reconstruire les événements perdus pendant une coupure ; la reconnexion reprend avec les nouveaux messages. Les écritures InfluxDB bénéficient de tentatives temporaires en mémoire, sans garantie de persistance en cas d'arrêt ou de panne prolongée.
- La tâche 15 ajoute `room_presence.motion` (mouvement brut) et `room_light.lux` / `valid`, selon [le contrat des capteurs](capteurs-15.md). La [tâche 16](automatisation-16.md) ajoute `room_automation` (états, occupation confirmée, consigne, validités, modes, causes et révision) et `heating_state` (`on`, `setpoint_valid`, consigne si connue). Les causes et modes sont des chaînes, les états des booléens ; utiliser `last`, pas `mean`, pour ces champs. La collecte ne pilote pas les automatismes.

## Recette

Lancer Wokwi et le collecteur, puis modifier le DHT22 et commander chaque lampe depuis le mobile. Dans l'interface InfluxDB, interroger les mesures `room_sensors` et `lamp_state`, vérifier les valeurs et leurs tags. Arrêter puis relancer InfluxDB et vérifier que les données subsistent. Arrêter le collecteur pendant une modification, le relancer et vérifier que les nouveaux messages sont collectés sans prétendre récupérer la période perdue. Vérifier également le rejet d'un message invalide et l'expiration suivant la rétention configurée. Les tests de validation de messages se lancent avec `npm --prefix collector test`.

Le broker public ne garantit ni l'identité ni l'authenticité des messages ; cette configuration est une démonstration, pas une infrastructure de production.
