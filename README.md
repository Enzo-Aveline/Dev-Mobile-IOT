# SmartRoom

Application domotique Expo pour une pièce équipée d’une Arduino UNO R4 WiFi : température, présence, luminosité, deux lampes et chauffage représentés par la matrice intégrée. Le moteur local et les réglages persistants sont décrits dans [l’automatisation](docs/automatisation-16.md), l’interface dans [la tâche 17](docs/mobile-17.md).

**Installation courante sécurisée : [tâche 18](docs/securite-18.md).** Arduino → Mosquitto privé → collecteur → InfluxDB ; l’app utilise l’enrôlement, WSS et une API HTTPS authentifiée. Les anciens fichiers ESP32/Wokwi restent des archives du projet et ne sont plus utilisés par ce déploiement.

Projet pédagogique React Native / IoT.

La [documentation technique détaillée](docs/documentation-technique.md) décrit l’architecture, le matériel, les contrats MQTT et API, la résilience, la sécurité, la confidentialité et les procédures d’exploitation.

Pour le test de la tâche 03, suivre [la recette MQTT](docs/mqtt.md).

## Structure

- `mobile/` : application Expo et TypeScript.
- `firmware/` : firmware Arduino ESP32, circuit et configuration Wokwi.
- `shared/SmartRoomAutomation/` : moteur autonome commun, réglages et contrats MQTT.
- `hardware/uno-r4-smartroom/` : adaptation pour l'UNO R4 WiFi physique, réseau et capteurs configurables.
- `api/` et `collector/` : historique HTTPS et collecte MQTT vers InfluxDB.
- `compose.secure.yaml`, `enrollment/`, `infra/` et `Taskfile.yml` : services locaux dans Docker.
- `docs/validation.md` : preuves et vérifications restantes.

## Tout démarrer avec Docker

Prérequis : Docker Desktop démarré (ou Docker Engine avec Compose 2.20+), Bash et [Task](https://taskfile.dev/docs/installation). Task est déjà installé sur le poste actuel. Depuis la racine :

```bash
task up
```

Cette commande prépare les certificats et accès privés, détecte l’adresse du PC, sauvegarde la base avant sa première migration et démarre les huit services Docker sécurisés. Les volumes InfluxDB existants sont conservés. Le QR Expo et les adresses s’affichent à la fin.

Connecter le PC et l’Arduino au même réseau. Associer la carte par USB et le téléphone avec un code à usage unique selon [la procédure de sécurité](docs/securite-18.md). Le mobile requiert une connexion HTTPS de confiance : certificat local installé explicitement, ou certificat reconnu sur le futur VPS. La validation du téléphone est reportée au VPS à la demande de l’utilisateur. La configuration ne bascule pas automatiquement vers un broker public.

Sur iPhone, connecter aussi Expo dans Docker au même compte qu'Expo Go avec `task expo:login` (une seule fois ; la session est conservée après redémarrage).

```bash
task status          # État et adresses
task logs            # Journaux (Ctrl+C quitte l'affichage)
task qr              # Retrouver le QR code Expo
task down            # Tout arrêter, conserver l'historique
task restart         # Reprendre après un changement de réseau/configuration
task test            # Tests API/collecteur et TypeScript dans Docker
```

L’interface InfluxDB est sur `https://localhost:8086`, uniquement sur le PC ; les identifiants administrateur sont dans `infra/.env`. L’API et le collecteur utilisent chacun un jeton limité. Pour choisir l’adresse annoncée : `SECURITY_HOST=192.168.1.10 task up`. Après un changement d’adresse, recompiler l’Arduino et actualiser l’association mobile.

## Application sans Docker (alternative)

Prérequis : Node.js 22 LTS et npm. Installer Expo Go compatible avec le SDK indiqué dans `mobile/package.json` sur le téléphone.

```bash
cd mobile
npm ci
npm start
```

Scanner le QR code avec Expo Go, téléphone et ordinateur sur le même réseau. Si le réseau bloque la connexion, essayer `npx expo start --tunnel` (installation du tunnel proposée par Expo). Si Expo Go ne prend pas en charge le SDK installé, utiliser un development build compatible.

Attendu : les onglets Pièce, Activité et Réglages, avec deux lampes, chauffage, capteurs et automatisation. Les réglages sont validés par l’API puis confirmés par la carte. Le diagnostic, dans Réglages → Connexion, permet un test d’échange avec la carte. L’enrôlement sécurisé et le certificat de confiance restent nécessaires pour cette méthode de lancement.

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

Le [dossier de sécurité](docs/dossier-securite.md) décrit l’installation actuelle, la comparaison lab / production, les tests d’intrusion et la position RGPD et ETSI. Le [plan oral](docs/preparation-oral.md) décrit encore l’ancienne version et reste à mettre à jour.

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

## Confidentialité et historique

Dans Réglages, « Confidentialité » permet de lire la notice, suspendre l’enregistrement, exporter les 30 derniers jours dans un fichier NDJSON et demander l’effacement de l’historique de toute la pièce. Une confirmation « EFFACER » est requise. La notice est également accessible avant l’association du téléphone.

Enzo Aveline a choisi 30 jours pour toutes les mesures et a indiqué `enzo.aveline72@gmail.com` comme contact. Les sauvegardes gérées expirent après 7 jours. Le service `backup-retention` vérifie leur âge chaque heure. Le [fonctionnement, la restauration et les limites du cadre personnel et pédagogique](docs/securite-18.md#confidentialité-et-exercice-des-droits) sont documentés.
