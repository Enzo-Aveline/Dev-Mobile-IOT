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


## Tâche 18 — chaîne physique sécurisée

Voir [la procédure et les preuves de sécurité](securite-18.md). Sur le PC : sept services sains, historique conservé, ACL et droits InfluxDB séparés, API authentifiée, Arduino enrôlé par HTTPS et données récentes sur le chemin complet. Reconnexion après redémarrage et renouvellement des accès sur la carte vérifiés. La validation HTTPS du téléphone est reportée au VPS à la demande de l’utilisateur ; tâche 18 maintenue en cours.

## Confidentialité et données du 27 novembre 2026

La notice de confidentialité, l’export paginé NDJSON, la suspension d’historique et l’effacement confirmé de toute la pièce sont intégrés dans l’application. La conservation reste à 30 jours selon le choix explicite du responsable. Une borne persistante bloque les rejeux après effacement. Les sauvegardes gérées expirent après 7 jours par un service Docker sans réseau. Voir le [fonctionnement et la recette](securite-18.md#confidentialité-et-exercice-des-droits).

L’export a été vérifié sur deux pages consécutives du bucket réel, sans chevauchement. La recette complète de suspension, effacement InfluxDB et rejeu utilise un bucket temporaire supprimé après le test. L’historique de la pièce réelle est conservé. La vérification de l’interface native sur iPhone reste liée à la configuration HTTPS reportée au VPS.

## Vérifications du 15 décembre 2026

Les résultats datés sont dans [docs/preuves](preuves/) et expliqués dans [choix et mesures](choix-et-mesures.md).

Restent non validés : le mode HTTPS sur iPhone, la mise à jour à distance de la carte, la consommation de batterie (estimée seulement), VoiceOver et le déploiement sur un VPS. La CI a réussi sur GitHub le 15 décembre (branche `develop`).
