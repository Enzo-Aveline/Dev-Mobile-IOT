# Tâche 13 — Recette SmartRoom

> **Archive.** Cette page décrit une étape antérieure du projet. L’installation actuelle est décrite dans la [documentation technique](documentation-technique.md).

Source : [tâche 13](https://app.notion.com/p/410d8ec18af481cb9a7df9d9e168d392) et [règles validées](automation-spec.md). Cette recette distingue les preuves de compilation et tests isolés des essais réellement réalisés sur téléphone et Wokwi. Statut global : **en cours** ; les tâches 15–17 et leurs contrats restent nécessaires pour terminer la recette.

## Résultats du 26 novembre 2026

| Vérification | Résultat et portée |
| --- | --- |
| `npm --prefix api test` | Réussi : filtres, fraîcheur et erreur InfluxDB simulée. |
| `npm --prefix collector test` | Réussi : validation de mesures et états MQTT, rejet de messages invalides et retained. |
| `npm --prefix mobile run typecheck` | Réussi : compilation TypeScript, sans exécution sur téléphone. |
| `npx expo export --platform android` dans `mobile/` | Réussi : export Android ; ne prouve pas l'interface sur appareil. |
| `.venv/bin/pio run -d firmware` | Réussi : compilation ESP32 ; ne prouve pas la simulation. |
| API vers la base InfluxDB existante | Réussi en lecture locale après redémarrage Docker : 30 points température, 30 humidité, 10 grande lampe, 11 petite lampe depuis le 1er novembre. Ces données sont historiques, pas une preuve de réception en direct ce jour. |
| Commandes téléphone ↔ Wokwi, et mesures en direct | À vérifier de nouveau sur les versions actuelles. |
| Automatisation, réglages, pertes et reprise | Non validés ; circuit PIR/LDR et télémétrie ajoutés en tâche 15, à valider dans Wokwi ; moteur automatique encore à développer. |

Preuves historiques distinctes : le 23 novembre, un test isolé MQTT → collecteur → InfluxDB a enregistré température, humidité et les deux états, puis les données ont été retrouvées après redémarrage d'InfluxDB. Le 23 novembre, des valeurs issues de Wokwi avaient également été retrouvées dans la base. Cela ne remplace pas une nouvelle recette complète.

## Correction issue de la recette de reconnexion

Le 26 novembre, l’utilisateur a signalé « Abonnement refusé » et des données anciennes après relance de Wokwi. La double gestion des abonnements MQTT.js a été reproduite avec un broker de test local : la seconde connexion renvoyait une liste vide au second abonnement. Après correction, les cinq abonnements et la réception après interruption du transport sont vérifiés par `scripts/check-mobile-reconnect.cjs`, avec Mosquitto local puis EMQX en WSS. Le même réglage est appliqué au collecteur. La reprise au premier plan du mobile renouvelle aussi la session.

Le nouveau cycle de test sur téléphone physique reste à exécuter ; cette correction ne valide pas les scénarios d’automatisation.

## Préparation de la recette manuelle

1. Démarrer Docker et InfluxDB, puis le collecteur et l'API selon [la procédure InfluxDB](influxdb.md) et [la procédure API](api.md). Utiliser un réseau de test connu ; l'API de démonstration n'est pas authentifiée.
2. Vérifier que téléphone et PC peuvent communiquer sur ce réseau et que `mobile/.env` pointe vers la bonne adresse de l'API. Lancer `cd mobile && npx expo start --clear` et ouvrir l'application sur téléphone.
3. Dans Wokwi, copier les versions actuelles de `firmware/src/main.cpp`, `firmware/diagram.json` et `firmware/libraries.txt` dans `sketch.ino`, `diagram.json` et `libraries.txt`. Démarrer et attendre `MQTT connected`, puis `Sensors published`.
4. Noter date/heure, versions de code, paramètres normaux et éventuels paramètres de test. Conserver les logs Wokwi et les captures du mobile et de la base. Ne jamais inclure les identifiants ou le jeton dans les preuves.

## Scénarios à exécuter

| Scénario | Manipulation et résultat attendu |
| --- | --- |
| Deux lampes | Allumer puis éteindre chacune depuis le mobile ; observer uniquement la LED choisie, son état dans l'application et sa publication. Couper Wokwi avant une commande : le mobile doit signaler l'absence de retour. L'état reçu ne constitue pas une preuve optique ni une réponse corrélée à une commande. |
| DHT22 et historique | Changer température et humidité dans Wokwi ; comparer logs, mobile, InfluxDB et API. Vérifier les horaires, les valeurs précédentes et la mise à jour de l'historique mobile. Les horodatages de l'API sont ceux de réception du collecteur. |
| Alerte température | Avec une mesure récente, tester plus de 28 °C puis moins de 28 °C ; vérifier l'alerte puis le retour normal. Couper les mesures plus de 20 secondes : l'état doit devenir inconnu. |
| Présence et luminosité | Après tâche 15, manipuler les capteurs et vérifier les valeurs, unités et états inconnus/périmés sur le mobile et dans la collecte. |
| Automatisme | Après tâche 16, vérifier : présence et au moins 200 lux → deux lampes éteintes ; présence et moins de 200 lux → petite lampe de 20 h inclus à 7 h exclu, grande lampe le reste du temps. Tester les frontières et le fuseau Europe/Paris ; les deux lampes ne s'allument jamais ensemble en automatique. |
| Absence et chauffage | Détection → consigne simulée 20 °C ; après cinq minutes sans détection → deux lampes éteintes et consigne 16 °C. Vérifier qu'une nouvelle détection réinitialise le délai et qu'un changement de consigne ne modifie pas instantanément la température mesurée. |
| Manuel et réglages | Après tâches 16–17, vérifier priorité/durée validées du manuel, validation des réglages, stockage durable, transmission et confirmation de leur application par l'objet. Un réglage enregistré ne suffit pas à prouver son application. |
| Application fermée | Après tâche 16, fermer l'application puis changer les capteurs ; les règles doivent continuer sur l'ESP32. |
| Coupures et reprise | Arrêter Wokwi, le broker, le collecteur, l'API ou InfluxDB un par un, puis les relancer ; vérifier messages d'erreur, reprise et conservation des données. Ne pas supprimer les volumes. Les mesures perdues pendant une coupure MQTT ne sont pas reconstituées. Après tâche 16, vérifier aussi l'automatisme pendant l'indisponibilité de l'API/BDD. |
| Valeurs invalides | Vérifier le rejet des messages malformés ou hors plage ; après tâche 16, tester également horloge et capteurs invalides selon la politique de repli validée. |

Pour accélérer les tests temporels, documenter toute valeur de test et la distinguer des paramètres normaux : 5 minutes, 200 lux, 20 h–7 h, 20/16 °C. Rétablir ensuite les paramètres normaux et revérifier. Aucune politique de repli, d'hystérésis ou de priorité manuelle ne doit être inventée dans la recette.
