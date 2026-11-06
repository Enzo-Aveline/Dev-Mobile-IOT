# Validation — tâche 02

Réalisée le 6 novembre 2026.

## Vérifications réussies

- Application générée depuis le template officiel Expo `blank-typescript` ; SDK 58.0.23, React Native 0.88.1, TypeScript 6.0.3.
- `cd mobile && npx tsc --noEmit` : code retour 0.
- `cd mobile && npx expo export --platform android` : code retour 0, 616 modules, bundle Hermes 1,6 Mo.
- Serveur Metro démarré avec `CI=1 npx expo start --localhost --port 8081` ; `GET /status` retourne `packager-status:running`.
- Firmware compilé avec PlatformIO 6.2.0 et espressif32 6.12.0 : SUCCESS. RAM 21 488 octets ; flash 270 929 octets. Fichiers `firmware.bin` et `firmware.elf` générés dans `firmware/.pio/build/esp32dev/`.
- `expo install --check` hors ligne : dépendances déclarées à jour (contrôle limité sans accès au service Expo ; tentative en ligne expirée).

## Validation manuelle rapportée par l’utilisateur

Le 6 novembre 2026, l’utilisateur confirme dans la conversation :

- Expo fonctionne localement sur le PC et l’application est accessible sur son téléphone.
- Le projet Wokwi fonctionne en ligne avec la LED qui clignote.

Ces observations complètent les vérifications techniques et valident le critère de démarrage de la tâche 02. La simulation a été exécutée par l’utilisateur ; aucune capture ni vérification DHT22 ou MQTT de bout en bout n’est attestée par ce retour. Ces validations fonctionnelles appartiennent aux tâches suivantes.

## Limites du socle

Pas de broker ni de réseau MQTT à cette étape. Pas de dépôt distant configuré. Aucun secret nécessaire au test local. npm a signalé cinq vulnérabilités modérées dans l'arbre initial du template ; aucune correction forcée changeant les versions du SDK n'a été appliquée.
