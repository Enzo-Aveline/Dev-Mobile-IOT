> Cette procédure décrit la configuration antérieure à la tâche 18. Pour l’installation Arduino actuelle, utiliser [la procédure sécurisée](securite-18.md) et `compose.secure.yaml`.

# Tâche 12 — API et historique mobile

L'API Node.js lit InfluxDB OSS 2 ; le jeton reste côté serveur. Les dates retournées sont les dates de réception par le collecteur. Version des routes : `/api/v1`. Les routes historiques restent en lecture ; la [tâche 17](mobile-17.md) ajoute lecture et écriture des réglages via MQTT, avec confirmation par l’objet.

## Démarrer

Le démarrage recommandé est maintenant `task up` depuis la racine : l'API, le collecteur, Expo et InfluxDB tournent dans Docker. Voir [les commandes Docker](docker.md). Les instructions ci-dessous restent une alternative sans conteneur pour les services Node ; ne pas les lancer en même temps que `task up`.

Lancer d'abord InfluxDB et le collecteur (voir [InfluxDB](influxdb.md)), puis dans un autre terminal depuis la racine :

```bash
npm --prefix api ci
set -a
. infra/.env
set +a
API_HOST=127.0.0.1 npm --prefix api start
```

Pour un téléphone, remplacer `127.0.0.1` par l'adresse Wi-Fi du PC (`ip -4 route get 1.1.1.1`) et ajouter dans `mobile/.env` :

```text
EXPO_PUBLIC_API_URL=http://ADRESSE_IP_DU_PC:3001
```

Redémarrer Expo avec `npx expo start --clear`. Le téléphone doit pouvoir accéder au PC sur le même réseau. Cette API de démonstration est sans authentification et utilise HTTP : l'exposer uniquement sur un réseau de test de confiance ; un réseau isolé ou une politique de sécurité du téléphone peut bloquer l'accès. Ne pas exposer sur Internet. Un déploiement durable exige authentification, TLS et contrôle d'accès.

## Contrat

- `GET /api/v1/history?metric=temperature&room=room-1&start=2026-11-23T00:00:00Z&end=2026-11-24T00:00:00Z` : historique horodaté ; `metric` accepte `temperature`, `humidity`, `large`, `small`, `lux`, `light_valid` et `motion`, ainsi que les métriques automatiques ci-dessous. Dates UTC explicites, 24 h par défaut, maximum 30 jours. Les 5 000 points les plus récents sont retournés par ordre chronologique ; `truncated` indique une limitation. `motion=false` n'est pas une absence confirmée et la dernière valeur `lux` doit être rapprochée de `light_valid`.
- `GET /api/v1/state?metric=temperature&room=room-1` : dernière valeur dans la période, âge en millisecondes et fraîcheur `recent`, `stale`, `unknown` ou `unverified`. Pour une lampe, l'absence de publication périodique empêche de conclure qu'elle est joignable ; sa fraîcheur est toujours `unverified`.
- `GET /health` indique que le serveur HTTP répond, sans vérifier InfluxDB. Erreurs de requête : 400 ; InfluxDB indisponible : 503.

Le graphique du mobile affiche une courbe de température ou d'humidité sur une période de 1, 6 ou 24 heures, avec échelle temporelle, minimum/maximum et les trois dernières valeurs reçues. La courbe est échantillonnée pour le rendu si nécessaire ; l'API limite sa réponse aux 5 000 points les plus récents. L'application charge les données avec les boutons ; il ne s'agit pas d'une mise à jour continue.

## Reste à faire

Les réglages sont validés, persistés et confirmés par MQTT dans la [tâche 16](automatisation-16.md). Leur passerelle HTTP et les écrans de réglage sont [implémentés dans la tâche 17](mobile-17.md). Tester l'historique sur un téléphone physique ; les tests automatisés se lancent avec `npm --prefix api test`.

## Métriques de l’automatisation (tâche 16)

Les routes de lecture acceptent aussi `heating`, `setpoint`, `setpoint_valid`, `occupied`, `occupied_valid`, `mode`, `lighting_reason`, `heating_reason`, `clock_valid` et `config_revision`, issus de `room_automation`. Les décisions sont publiées toutes les cinq secondes ; leur fraîcheur devient `stale` après vingt secondes. `occupied_valid` et `setpoint_valid` doivent être lus avec leur valeur : une valeur devenue inconnue ne produit pas de faux zéro et une ancienne valeur peut rester dans la base. La [nouvelle application](mobile-17.md) reçoit aussi directement les décisions fraîches par MQTT et présente mode, chauffage, occupation et causes.

## Réglages et modes

`GET /api/v1/automation`, `PATCH /api/v1/automation/settings` et `POST /api/v1/automation/mode` effectuent un échange MQTT avec la carte, indépendamment d’InfluxDB. Un succès attend un ACK corrélé et une configuration/un état cohérent. Voir [contrats, limites et erreurs de la tâche 17](mobile-17.md). L’API accepte uniquement les réglages de la pièce configurée et des corps JSON limités à 4 Kio.
