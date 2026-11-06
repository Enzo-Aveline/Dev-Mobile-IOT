# SmartRoom

Initialisation du projet pédagogique React Native / ESP32 simulé.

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

Attendu : écran SmartRoom, « Application initialisée » et « Broker non configuré · déconnecté ». Aucune mesure ni connexion MQTT n'est simulée dans l'application.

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

Dans VS Code, ouvrir `firmware/` puis lancer **Wokwi: Start Simulator**. `wokwi.toml` pointe vers le binaire construit. Attendu : message série `SmartRoom: firmware ready`, LED qui alterne toutes les 2 secondes, température et humidité affichées dans le moniteur série. Modifier le DHT22 pour contrôler les mesures.

Alternative navigateur : créer un projet ESP32 sur https://wokwi.com/projects/new/esp32, copier `firmware/src/main.cpp` dans `sketch.ino`, remplacer `diagram.json` par le fichier fourni et ajouter **DHT sensor library** et **Adafruit Unified Sensor** via Library Manager. Démarrer la simulation.

Câblage : LED GPIO18 avec résistance 220 Ω ; DHT22 DATA GPIO15, alimentation 3,3 V et masse commune.

Ce firmware est un test de démarrage local. L'intégration Wi-Fi/MQTT et le pilotage distant relèvent des tâches suivantes ; le clignotement automatique sera remplacé à cette étape.

## Références

- https://docs.expo.dev/more/create-expo/
- https://docs.wokwi.com/vscode/platformio
- https://docs.wokwi.com/vscode/project-config
