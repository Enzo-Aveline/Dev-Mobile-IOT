# SmartRoom

Évolution planifiée : [présence, luminosité, deux lampes et chauffage](docs/automation-spec.md). Le code actuel reste celui du socle validé ; voir cette spécification pour le nouveau périmètre.

Projet pédagogique React Native / ESP32 simulé.

Pour le test de la tâche 03, suivre [la recette MQTT](docs/mqtt.md).

## Structure

- `mobile/` : application Expo et TypeScript.
- `firmware/` : firmware Arduino ESP32, circuit et configuration Wokwi.
- `docs/validation.md` : preuves et vérifications restantes.

## Application

Prérequis : Node.js 22 LTS et npm. Installer Expo Go compatible avec le SDK indiqué dans `mobile/package.json` sur le téléphone.

```bash
cd mobile
npm ci
npm start
```

Scanner le QR code avec Expo Go, téléphone et ordinateur sur le même réseau. Si le réseau bloque la connexion, essayer `npx expo start --tunnel` (installation du tunnel proposée par Expo). Si Expo Go ne prend pas en charge le SDK installé, utiliser un development build compatible.

Attendu : écran SmartRoom avec état de connexion MQTT et bouton de test. Les mesures ne sont pas encore intégrées. Le nouvel écran MQTT de la tâche 03 permet un test d’échange avec Wokwi.

Vérifications :

```bash
npm run typecheck
npx expo export --platform android
```

## Firmware et simulation

Prérequis : Python 3, PlatformIO Core, VS Code avec extension Wokwi et licence Wokwi valide pour la simulation locale.

```bash
python3 -m venv .venv
. .venv/bin/activate
pip install platformio==6.2.0
cd firmware
pio run
```

Dans VS Code, ouvrir `firmware/` puis lancer **Wokwi: Start Simulator**. `wokwi.toml` pointe vers le binaire construit. Attendu : message série `SmartRoom: firmware ready`, LED initialement éteinte, commandable par MQTT, température et humidité affichées dans le moniteur série. Modifier le DHT22 pour contrôler les mesures.

Alternative navigateur : créer un projet ESP32 sur https://wokwi.com/projects/new/esp32, copier `firmware/src/main.cpp` dans `sketch.ino`, remplacer `diagram.json` par le fichier fourni et ajouter **DHT sensor library** et **Adafruit Unified Sensor** et **PubSubClient** via Library Manager. Démarrer la simulation.

Câblage : LED GPIO18 avec résistance 220 Ω ; DHT22 DATA GPIO15, alimentation 3,3 V et masse commune.

Le firmware pilote la LED par MQTT et conserve le test de connexion. Voir [le test LED](docs/led.md) et [la recette MQTT](docs/mqtt.md).

## Références

- https://docs.expo.dev/more/create-expo/
- https://docs.wokwi.com/vscode/platformio
- https://docs.wokwi.com/vscode/project-config
