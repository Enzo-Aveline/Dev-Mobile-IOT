# SmartRoom — instructions du projet

Projet pédagogique React Native / IoT : une pièce connectée (lampes, chauffage, capteurs, automatisation) pilotée par une application mobile, via MQTT, avec historique dans InfluxDB.

## Structure

- `mobile/` : application Expo + TypeScript (`src/useRoom.ts` pour MQTT, `src/api.ts` pour l'API HTTP, écrans `RoomScreen`, `SettingsScreen`, `History`).
- `firmware/` : firmware ESP32 (PlatformIO, simulation Wokwi) et tests C++ dans `firmware/test/`.
- `hardware/uno-r4-smartroom/` : adaptation pour l'UNO R4 WiFi physique (`config.local.h` privé, jamais versionné).
- `shared/SmartRoomAutomation/` : moteur d'automatisation et contrats MQTT communs aux deux cartes.
- `api/` : API HTTP de lecture (états, historique) et passerelle des réglages, Node.js.
- `collector/` : abonné MQTT qui écrit dans InfluxDB, Node.js.
- `compose.yaml`, `infra/` : services Docker (InfluxDB, API, collecteur, Expo, Mosquitto).
- `scripts/` : scripts shell et `.cjs` de recette et de diagnostic.
- `docs/` : documentation et preuves de validation.

## Commandes

Tout passe par [Taskfile.yml](Taskfile.yml) et [castor.php](castor.php), qui exposent les mêmes tâches (`task up` / `castor up`).

- `up`, `down`, `restart`, `status`, `logs`, `qr` : cycle de vie des services Docker.
- `test` : tests API, collecteur et typecheck mobile, dans Docker.
- `automation:test` : tests C++ du moteur d'automatisation (nécessite `arduino-cli` et la bibliothèque ArduinoJson).
- `arduino:smartroom:setup|build|upload` : carte UNO R4 WiFi physique.
- `api:stop|start`, `collector:stop|start` : couper un service pour la recette.

Les tests Node utilisent `node --test` (fichiers `*.test.js` à côté du code). Le typecheck mobile est `npm run typecheck` dans `mobile/`.

### Règle Taskfile ↔ Castor

Toute modification du Taskfile (ajout, suppression, renommage ou changement de commande d'une tâche) doit être répliquée dans `castor.php`, et inversement. Garder les mêmes noms (les `:` du Taskfile deviennent des namespaces Castor), les mêmes descriptions et le même comportement, y compris les préconditions. Vérifier ensuite avec `castor list`.

## Conventions de code

- Identifiants du code, noms de fichiers et commits en anglais ; textes affichés, documentation, descriptions de tâches et messages d'erreur destinés à l'utilisateur en français.
- Node : CommonJS (`'use strict'`, `require`), tests avec `node:test`, sans framework externe.
- Mobile : TypeScript, hooks React, aucune clé ou jeton serveur dans l'application. Le mobile n'accède jamais directement à InfluxDB, uniquement à l'API.
- Firmware : C++ Arduino ; la logique d'automatisation reste dans `shared/SmartRoomAutomation/` pour rester identique sur ESP32 et UNO R4. Ne pas la dupliquer dans un firmware.
- Les contrats MQTT (topics, charges JSON, révisions de réglages) sont versionnés et décrits dans `docs/automatisation-16.md` ; préserver les anciens topics lors d'un changement.
- Au démarrage ou si une donnée nécessaire est inconnue ou périmée, les sorties automatiques restent OFF.

## Secrets et configuration

- Les secrets vivent dans `infra/.env` (généré par `task setup`, ignoré par git) ; seul `.env.example` est versionné. Ne jamais écraser des identifiants existants.
- `hardware/uno-r4-smartroom/config.local.h` (Wi-Fi) est privé et ignoré par git ; modifier `config.example.h` pour le modèle.
- Ne pas committer `.env*`, `.arduino-build/`, `.venv/`, `node_modules/`.
- Environnement de développement : broker public EMQX, topics préfixés par `smartroom/demo-7e4c918b`. Mosquitto privé prévu pour la production.

## Documentation et validation

- Le [README](README.md) est le point d'entrée ; chaque tâche a sa page dans `docs/` (`automatisation-16.md`, `mobile-17.md`, etc.) et les règles d'automatisation validées sont dans `docs/automation-spec.md`.
- Quand un comportement, une commande ou un contrat change, mettre à jour la page `docs/` concernée et le README si nécessaire.
- Les preuves de validation vont dans `docs/validation.md` : distinguer ce qui a été vérifié techniquement de ce que l'utilisateur a rapporté manuellement. Ne jamais affirmer qu'une vérification a eu lieu si elle n'a pas été exécutée.

## Avant de terminer une modification

1. Lancer les vérifications pertinentes : `task test` (API, collecteur, mobile), `task automation:test` (moteur C++).
2. Si le Taskfile a changé, répliquer dans `castor.php`.
3. Mettre à jour la documentation concernée.

## Git

Messages de commit courts, à l'impératif et en anglais (ex. : `Control ESP32 LED over MQTT and publish GPIO state`). Ne committer que sur demande.
