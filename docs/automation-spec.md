# Extension SmartRoom — règles validées

Spécification Notion : https://app.notion.com/p/410d8ec18af481c3b9c3c2d5784200a3

## Périmètre

Une pièce, deux lampes (grande/petite), température/humidité, détection de présence et mesure de luminosité, consigne chauffage simulée. Les tâches 02–08 restent les preuves du socle historique. Le circuit et la télémétrie brute de la tâche 15 sont désormais [implémentés, à valider dans Wokwi](capteurs-15.md) ; le moteur autonome, l'occupation temporisée et les réglages MQTT persistants sont [implémentés dans la tâche 16](automatisation-16.md), sur ESP32 et UNO R4 WiFi.

| Occupation | Luminosité | Heure Europe/Paris | Grande | Petite | Chauffage |
| --- | --- | --- | --- | --- | --- |
| Absence confirmée | Toute | Toute | OFF | OFF | Consigne 16 °C |
| Présence | ≥200 lux | Toute | OFF | OFF | Consigne 20 °C |
| Présence | Obscurité active (hystérésis 180/200) | 20 h inclus à 7 h exclu | OFF | ON | Consigne 20 °C |
| Présence | Obscurité active (hystérésis 180/200) | 7 h inclus à 20 h exclu | ON | OFF | Consigne 20 °C |

Absence confirmée après 5 minutes sans détection ; nouvelle détection réinitialise ce délai. Une consigne réduite ne signifie pas un refroidissement immédiat. Ces valeurs ont été approuvées et doivent être réglables.

## Architecture implémentée

Automatisation dans un moteur commun aux firmwares ESP32 et UNO R4 WiFi, active application fermée et indépendante de l’API/InfluxDB. Service back-end Node.js abonné à MQTT pour collecter mesures/états et les écrire dans InfluxDB. API de lecture pour états avec fraîcheur et historique. Les réglages MQTT sont validés, enregistrés en NVS/EEPROM puis confirmés par l'objet avec une révision. Leur passerelle HTTP et l'interface mobile restent dans la tâche 17. Aucun accès direct du mobile à InfluxDB ni jeton serveur dans l’application.

Développement EMQX ; Mosquitto privé prévu en production. Préserver les anciens topics pendant la migration. Les contrats versionnés sont décrits dans [la tâche 16](automatisation-16.md).

## Décisions validées et limites

Extinction à 200 lux, rallumage strictement sous 180 lux ; priorité manuelle cinq minutes puis retour automatique. Au démarrage ou si une donnée nécessaire est inconnue/périmée, les sorties automatiques concernées restent OFF. Chauffage ON sous la consigne −0,5 °C, OFF à la consigne. Une personne immobile peut ne plus être détectée. InfluxDB OSS 2.7.12 ; NVS ESP32 et EEPROM UNO pour les réglages. L’alerte température à 28 °C est conservée.

L’utilisateur a ajouté une LDR physique sur A5 après le choix initial présence + heure sans LDR. Le mode avec capteur est maintenant actif sur sa carte ; les lux physiques restent estimés tant que résistance et calibration ne sont pas confirmées. Le mode sans LDR reste un réglage explicite, sans création de lux fictifs.

## Plan

- 15 : étendre circuit et télémétrie.
- 16 : moteur autonome, contrats MQTT et réglages confirmés.
- 09/10 : commandes des deux lampes et affichage des capteurs/alerte.
- 11/12 : InfluxDB, collecteur et API historique/états/réglages.
- 17 : tableau de bord étendu et réglages automatiques mobiles.
- 13/14 : recette complète, sécurité et démonstration.
- Mise en production : Mosquitto privé, API et InfluxDB durables.

Tester notamment les limites 20 h/7 h et 200 lux, les 5 minutes d’absence, nouvelle détection, fermeture de l’application, pannes/reprises et données invalides. Estimations à refaire ; pas de nouvelle date ou attribution fixée.
