# Extension SmartRoom — règles validées

Spécification Notion : https://app.notion.com/p/410d8ec18af481c3b9c3c2d5784200a3

## Périmètre

Une pièce, deux lampes (grande/petite), température/humidité, détection de présence et mesure de luminosité, consigne chauffage simulée. Les tâches 02–08 restent les preuves du socle historique. Le circuit et la télémétrie brute de la tâche 15 sont désormais [implémentés, à valider dans Wokwi](capteurs-15.md) ; le moteur autonome, l'occupation temporisée et les réglages restent à réaliser.

| Occupation | Luminosité | Heure Europe/Paris | Grande | Petite | Chauffage |
| --- | --- | --- | --- | --- | --- |
| Absence confirmée | Toute | Toute | OFF | OFF | Consigne 16 °C |
| Présence | ≥200 lux | Toute | OFF | OFF | Consigne 20 °C |
| Présence | <200 lux | 20 h inclus à 7 h exclu | OFF | ON | Consigne 20 °C |
| Présence | <200 lux | 7 h inclus à 20 h exclu | ON | OFF | Consigne 20 °C |

Absence confirmée après 5 minutes sans détection ; nouvelle détection réinitialise ce délai. Une consigne réduite ne signifie pas un refroidissement immédiat. Ces valeurs ont été approuvées et doivent être réglables.

## Architecture du plan

Automatisation dans le firmware ESP32, active application fermée et indépendante de l’API/InfluxDB. Service back-end Node.js abonné à MQTT pour collecter mesures/états et les écrire dans InfluxDB. API pour état avec fraîcheur, historique et réglages validés. Les réglages sont transmis à l’objet et leur application est confirmée ; stockage durable à définir. Aucun accès direct du mobile à InfluxDB ni jeton serveur dans l’application.

Développement EMQX ; Mosquitto privé prévu en production. Préserver les anciens topics pendant la migration. Définir les nouveaux contrats pour les capteurs, deux lampes, consignes et configuration versionnée.

## Points à définir avant implémentation

Hystérésis autour de 200 lux, arbitrage et durée des commandes manuelles, repli sur horloge/capteur invalide, comportement au démarrage, limites de la détection (notamment personne immobile), version InfluxDB et persistance des réglages. L’alerte température à 28 °C reste obligatoire.

## Plan

- 15 : étendre circuit et télémétrie.
- 16 : moteur autonome, contrats MQTT et réglages confirmés.
- 09/10 : commandes des deux lampes et affichage des capteurs/alerte.
- 11/12 : InfluxDB, collecteur et API historique/états/réglages.
- 17 : tableau de bord étendu et réglages automatiques mobiles.
- 13/14 : recette complète, sécurité et démonstration.
- Mise en production : Mosquitto privé, API et InfluxDB durables.

Tester notamment les limites 20 h/7 h et 200 lux, les 5 minutes d’absence, nouvelle détection, fermeture de l’application, pannes/reprises et données invalides. Estimations à refaire ; pas de nouvelle date ou attribution fixée.
