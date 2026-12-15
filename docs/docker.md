> Cette procédure décrit la configuration antérieure à la tâche 18. Pour l’installation Arduino actuelle, utiliser [la procédure sécurisée](securite-18.md) et `compose.secure.yaml`.

> **Archive.** Cette page décrit une étape antérieure du projet. L’installation actuelle est décrite dans la [documentation technique](documentation-technique.md).

# Services locaux avec Docker et Task

## Démarrage quotidien

Depuis la racine du projet, Docker démarré :

```bash
task up
```

`task` sans argument lance aussi `up`. La première construction télécharge les images et dépendances ; les suivantes utilisent le cache. Les services redémarrent avec Docker sauf si arrêtés explicitement par `task down`. Il n'est plus nécessaire de garder des terminaux Node ouverts.

| Service | Exécution et accès |
| --- | --- |
| InfluxDB | Conteneur `influxdb`, interface locale `http://127.0.0.1:8086` |
| API | Conteneur `api`, `http://IP_DU_PC:3001` accessible sur le réseau de test |
| Collecteur | Conteneur `collector`, abonné à EMQX, écrit vers `http://influxdb:8086` |
| Expo / Metro | Conteneur `mobile`, QR code / `exp://IP_DU_PC:8081` pour Expo Go |
| Mosquitto | Conteneur `mosquitto` pour diagnostics : TCP `127.0.0.1:1883`, WebSocket `IP_DU_PC:9001` |

Wokwi et le broker EMQX sont en ligne. Le téléphone exécute l'application avec Expo Go. Leur démarrage reste extérieur à Docker. Le test physique du téléphone reste nécessaire même si les conteneurs sont sains.

### Compte Expo sur iPhone

Sur un iPhone physique, Expo Go et Expo CLI doivent utiliser le même compte Expo. Le conteneur ne reprend pas automatiquement la session du PC. Après `task up`, se connecter une fois depuis son terminal :

```bash
task expo:login
```

Cette tâche utilise `expo login --no-browser` : la saisie se fait dans le terminal, car le conteneur n'a pas de navigateur ni de callback OAuth publié sur le PC. Saisir les identifiants du même compte que celui d'Expo Go, puis appuyer sur « Try Again » sur le téléphone. Pour vérifier : `task expo:whoami`. La session est conservée dans le volume Docker `expo-session`, y compris après `task down` et `task restart`. Ne pas partager ce volume, qui contient des informations d'authentification. Voir [l'explication officielle Expo](https://docs.expo.dev/troubleshooting/expo-go-sign-in-required/).

## Configuration

`scripts/dev.sh setup`, appelé automatiquement par `task up`, génère les secrets manquants et conserve les valeurs existantes dans `infra/.env` (ignoré par Git, permissions 600). Ne pas remplacer ce fichier par l'exemple lorsque la base est déjà initialisée : cela désynchroniserait les identifiants. Les secrets InfluxDB sont fournis uniquement à InfluxDB, l'API et au collecteur ; ni l'image ni l'environnement Expo ne reçoivent le jeton.

L'adresse réseau est redétectée à chaque lancement. Pour choisir explicitement une autre interface :

```bash
SMARTROOM_LAN_IP=192.168.1.10 task up
```

Les variables MQTT, la pièce et l'objet se règlent dans `infra/.env`. L'API utilise `influxdb` comme nom DNS à l'intérieur de Docker. Expo reçoit l'adresse du PC, accessible depuis le téléphone ; `localhost` dans le téléphone désignerait le téléphone lui-même. L'API et Metro sont publiés uniquement sur l'IPv4 choisie, InfluxDB reste sur la boucle locale. Une application déjà ouverte doit être rechargée après changement de réseau. Les API de développement restent sur un réseau de confiance, sans exposition Internet.

Le code mobile est monté dans le conteneur pour Fast Refresh. Les dépendances sont dans un volume distinct, automatiquement synchronisé avec `package-lock.json`. Les fichiers `.env`, dépendances locales et sorties de compilation sont exclus des contextes de construction Docker.

## Gestion et tests de coupure

```bash
task status
task logs
task qr
task api:stop
task api:start
task collector:stop
task collector:start
task down
task up
```

`Ctrl+C` pendant `task logs` quitte les journaux sans arrêter les services. Utiliser `task down` pour les arrêter. Cette commande conserve les volumes et l'historique. Les volumes InfluxDB historiques du projet `smartroom-data` sont réutilisés ; aucune migration de données n'est nécessaire. Éviter de lancer en parallèle les anciennes commandes Node ou les fichiers Compose d'`infra/` : ils utilisent les mêmes ports/services.

`task test` lance les tests API, validation des messages MQTT et TypeScript dans les images. Le démarrage attend les contrôles de santé d'InfluxDB, de l'API, du collecteur et d'Expo. Le collecteur est sain lorsque son abonnement MQTT est confirmé ; cela ne prouve pas que Wokwi publie actuellement. En cas d'échec : `task status` et `task logs` pour voir le service concerné.

Sans Task, après `bash scripts/dev.sh setup`, les commandes équivalentes sont :

```bash
docker compose --env-file infra/.env -f compose.yaml up -d --build --wait
docker compose --env-file infra/.env -f compose.yaml down
```

Task s'installe selon la [documentation officielle](https://taskfile.dev/docs/installation). Prérequis : Compose 2.20+ pour `include`, Bash, outils Unix et commande `ip` pour la détection automatique sous Linux. Avec une autre configuration, fournir `SMARTROOM_LAN_IP` explicitement.

## Vérification du 26 novembre 2026

`task up`, `task test`, `task qr`, puis `task down` suivi de `task up` ont réussi sur le poste. L'API et le manifeste Expo sont joignables sur l'adresse LAN ; le bundle Android servi par Metro contient la bonne adresse de l'API. Les 67 points de température déjà présents dans la base ont été retrouvés après la migration et après l'arrêt/reprise.

Un collecteur conteneurisé a également persisté des messages MQTT de test (température, humidité et deux lampes) dans un bucket temporaire, supprimé après vérification. Ce test n'a pas ajouté de données synthétiques à l'historique utilisateur. Le jeton InfluxDB est absent de l'environnement du conteneur mobile. L'accès depuis le téléphone physique reste à vérifier sur le réseau utilisé.


## Résolution DNS sur le partage iPhone

Le 26 novembre 2026, le relais DNS de Docker Desktop a renvoyé `EAI_AGAIN broker.emqx.io` alors que la résolution fonctionnait sur le PC. Les requêtes directes vers 1.1.1.1 et 8.8.8.8 ont réussi depuis le conteneur. Le service `collector` utilise maintenant ces résolveurs explicitement ; les noms internes comme `influxdb` restent résolus par Docker. Pour un réseau nécessitant ses propres DNS, définir `SMARTROOM_DNS_PRIMARY` et `SMARTROOM_DNS_SECONDARY` dans `infra/.env`, puis `task restart`.

`task automation:status` vérifie une réponse fraîche de la carte et affiche ses raisons de décision ; `task automation:auto` rétablit le mode automatique. Le capteur et les automatismes continuent localement si la collecte est interrompue ; l'historique ne récupère pas les points perdus.
