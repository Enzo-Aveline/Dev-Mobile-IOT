# SmartRoom

Application mobile, ESP32 simulé ou Arduino UNO R4 WiFi physique, et historique MQTT/InfluxDB. La version physique utilise DHT11, PIR et la matrice intégrée pour les trois indicateurs **G** (grande lampe), **P** (petite lampe) et **C** (chauffage) : voir [le branchement et les commandes Arduino](hardware/uno-r4-smartroom/README.md). Le circuit simulé inclut PIR, LDR, deux lampes et un voyant de chauffage : voir [les nouveaux capteurs](docs/capteurs-15.md). Le moteur automatique présence/lumière/heure et les réglages MQTT persistants sont disponibles sur les deux cartes : [automatisation et commandes](docs/automatisation-16.md). L’application a été entièrement repensée pour gérer une pièce, avec commandes, activité et réglages confirmés : [tâche 17](docs/mobile-17.md).

Projet pédagogique React Native / IoT.

Pour le test de la tâche 03, suivre [la recette MQTT](docs/mqtt.md).

## Structure

- `mobile/` : application Expo et TypeScript.
- `firmware/` : firmware Arduino ESP32, circuit et configuration Wokwi.
- `shared/SmartRoomAutomation/` : moteur autonome commun, réglages et contrats MQTT.
- `hardware/uno-r4-smartroom/` : adaptation pour l'UNO R4 WiFi physique, réseau et capteurs configurables.
- `api/` et `collector/` : historique HTTP et collecte MQTT vers InfluxDB.
- `compose.yaml`, `infra/` et `Taskfile.yml` : services locaux dans Docker.
- `docs/validation.md` : preuves et vérifications restantes.

## Tout démarrer avec Docker

Prérequis : Docker Desktop démarré (ou Docker Engine avec Compose 2.20+), Bash et [Task](https://taskfile.dev/docs/installation). Task est déjà installé sur le poste actuel. Depuis la racine :

```bash
task up
```

Cette commande prépare `infra/.env` sans écraser les identifiants existants, détecte l'adresse IPv4 du PC, construit les images et démarre InfluxDB, l'API, le collecteur MQTT, Expo et le broker Mosquitto de diagnostic. Le QR code Expo et les adresses s'affichent à la fin. Les dépendances Node sont installées dans Docker ; pas besoin de lancer `npm start` dans un autre terminal.

Installer Expo Go compatible sur le téléphone, le connecter au même réseau que le PC et scanner le QR code. Wokwi reste à démarrer dans le navigateur ; le broker public EMQX reste utilisé pour la liaison téléphone ↔ ESP32. Mosquitto local sert aux diagnostics et ne remplace pas EMQX dans cette configuration.

Sur iPhone, connecter aussi Expo dans Docker au même compte qu'Expo Go avec `task expo:login` (une seule fois ; la session est conservée après redémarrage).

```bash
task status          # État et adresses
task logs            # Journaux (Ctrl+C quitte l'affichage)
task qr              # Retrouver le QR code Expo
task down            # Tout arrêter, conserver l'historique
task restart         # Reprendre après un changement de réseau/configuration
task test            # Tests API/collecteur et TypeScript dans Docker
```

L'interface InfluxDB reste sur `http://127.0.0.1:8086` ; ses identifiants sont dans `infra/.env`. Les volumes existants `smartroom-data_influx-data` et `smartroom-data_influx-config` sont réutilisés. Sur un nouvel ordinateur, les secrets et les volumes sont créés au premier lancement.

Pour choisir une interface réseau : `SMARTROOM_LAN_IP=192.168.1.10 task up`. Expo reçoit automatiquement la bonne adresse de l'API par son environnement Docker. Une application déjà ouverte doit être rechargée après un changement d'adresse. Détails : [services Docker et commandes](docs/docker.md).

## Application sans Docker (alternative)

Prérequis : Node.js 22 LTS et npm. Installer Expo Go compatible avec le SDK indiqué dans `mobile/package.json` sur le téléphone.

```bash
cd mobile
npm ci
npm start
```

Scanner le QR code avec Expo Go, téléphone et ordinateur sur le même réseau. Si le réseau bloque la connexion, essayer `npx expo start --tunnel` (installation du tunnel proposée par Expo). Si Expo Go ne prend pas en charge le SDK installé, utiliser un development build compatible.

Attendu : les onglets Pièce, Activité et Réglages, avec deux lampes, chauffage, capteurs et automatisation. Les réglages sont validés par l’API puis confirmés par la carte. Le diagnostic, dans Réglages → Connexion, permet un test d’échange avec la carte. En mode manuel, l'API et le collecteur doivent être lancés séparément pour l'historique.

Vérifications :

```bash
npm run typecheck
npx expo export --platform android
```

## Collecte des données

Pour installer InfluxDB et lancer le collecteur MQTT, suivre [la procédure de collecte](docs/influxdb.md).

## API et historique mobile

Voir [la procédure API](docs/api.md) pour démarrer le serveur et afficher l’historique sur téléphone.

## Recette complète

Suivre [la recette de la tâche 13](docs/recette-13.md) et relever les preuves des scénarios.

## Sécurité et oral

La tâche 14 est préparée dans le [dossier de sécurité](docs/dossier-securite.md) et le [plan oral en sept chapitres](docs/preparation-oral.md). La démonstration finale reste à compléter après l'extension présence/automatisation et sa recette.

## Firmware et simulation

Pour l'Arduino UNO R4 WiFi physique, suivre [l'adaptation SmartRoom et sa configuration](hardware/uno-r4-smartroom/README.md) : `task arduino:smartroom:setup`, puis configuration du Wi-Fi et des capteurs, `task arduino:smartroom:upload`. Le [premier test USB](hardware/uno-r4-first-test/README.md) reste disponible séparément. La simulation ESP32 ci-dessous est conservée.

Prérequis : Python 3, PlatformIO Core, VS Code avec extension Wokwi et licence Wokwi valide pour la simulation locale.

```bash
python3 -m venv .venv
. .venv/bin/activate
pip install platformio==6.2.0
cd firmware
pio run
```

Dans VS Code, ouvrir `firmware/` puis lancer **Wokwi: Start Simulator**. `wokwi.toml` pointe vers le binaire construit. Attendu : message série `SmartRoom: firmware ready`, LED initialement éteinte, commandable par MQTT, température et humidité affichées dans le moniteur série. Modifier le DHT22 pour contrôler les mesures.

Alternative navigateur : créer un projet ESP32 sur https://wokwi.com/projects/new/esp32 et remplir les fichiers indiqués dans [la procédure des capteurs](docs/capteurs-15.md) : `sketch.ino`, `light_sensor.h`, `automation_storage.h`, `AutomationCore.h`, `AutomationProtocol.h`, `diagram.json` et `libraries.txt`. Démarrer la simulation.

Câblage : grande lampe GPIO18, petite GPIO19, voyant chauffage GPIO26 (chaque LED avec 220 Ω) ; DHT22 DATA GPIO15, PIR OUT GPIO27, LDR AO GPIO34 ; alimentation 3,3 V et masse commune. Les sorties suivent les règles de la tâche 16 et restent OFF tant que leurs données nécessaires manquent.

Le firmware pilote la LED par MQTT et conserve le test de connexion. Voir [le test LED](docs/led.md) et [la recette MQTT](docs/mqtt.md).

## Références

- https://docs.expo.dev/more/create-expo/
- https://docs.wokwi.com/vscode/platformio
- https://docs.wokwi.com/vscode/project-config
