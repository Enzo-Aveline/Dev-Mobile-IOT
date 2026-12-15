# Tâche 15 — circuit et télémétrie étendus

> **Archive.** Cette page décrit une étape antérieure du projet. L’installation actuelle est décrite dans la [documentation technique](documentation-technique.md).

Source : [tâche Notion 15](https://app.notion.com/p/410d8ec18af4818b9026faa20746ce8a). Le code du circuit, du firmware et de la chaîne mobile/collecte est étendu. La validation du circuit dans Wokwi et sur téléphone reste à réaliser. La logique d'occupation et les automatismes relèvent de la tâche 16.

## Charger les fichiers dans Wokwi

Arrêter la simulation puis remplacer / créer ces sept fichiers (incluant le moteur de la tâche 16) :

| Fichier Wokwi | Contenu local à copier |
| --- | --- |
| `sketch.ino` | `firmware/src/main.cpp` |
| `light_sensor.h` (nouvel onglet) | `firmware/src/light_sensor.h` |
| `automation_storage.h` | `firmware/src/automation_storage.h` |
| `AutomationCore.h` | `shared/SmartRoomAutomation/src/AutomationCore.h` |
| `AutomationProtocol.h` | `shared/SmartRoomAutomation/src/AutomationProtocol.h` |
| `diagram.json` | `firmware/diagram.json` |
| `libraries.txt` | `firmware/libraries.txt` |

Le fichier d'en-tête doit s'appeler exactement `light_sensor.h`. Les bibliothèques ne changent pas. Lancer `task up` pour reconstruire API/collecteur et Expo, puis recharger l'application. Le firmware actuel inclut les [automatismes de la tâche 16](automatisation-16.md).

## Câblage

| Composant | Signal ESP32 | Alimentation / remarque |
| --- | --- | --- |
| Grande lampe verte, label « Grande lampe » | GPIO18 → résistance 220 Ω → anode | Cathode à GND ; topic historique conservé |
| Petite lampe jaune, label « Petite lampe » | GPIO19 → résistance 220 Ω → anode | Cathode à GND ; commande indépendante |
| DHT22 | DATA GPIO15 | 3,3 V, GND |
| PIR | OUT GPIO27 | 3,3 V et GND dans ce circuit simulé ; entrée avec pull-down |
| Module LDR | AO GPIO34 | 3,3 V et GND ; DO inutilisé ; ADC1 utilisable avec le Wi-Fi |
| Indicateur de chauffage rouge | GPIO26 → résistance 220 Ω → anode | Cathode à GND ; demande du thermostat de la tâche 16 |

Les identifiants des deux lampes et leurs GPIO historiques sont conservés. Les nouveaux composants sont séparés dans le schéma et les LED portent des labels. Ce montage est destiné à Wokwi ; le passage sur matériel réel exige de vérifier les tensions, le type de PIR et la calibration du capteur lumineux.

## Utilisation des capteurs

Pour le PIR, démarrer la simulation, sélectionner le composant et cliquer sur **Simulate Motion**. Sa sortie reste haute cinq secondes avec les paramètres du circuit puis revient à zéro ; un nouveau mouvement peut prolonger le signal. Voir la [référence PIR Wokwi](https://docs.wokwi.com/parts/wokwi-pir-motion-sensor).

Le firmware publie le booléen brut `motion` au changement et environ toutes les cinq secondes pour la fraîcheur. `false` signifie absence de mouvement détecté ; cela ne confirme pas une pièce vide. Le PIR ne garantit pas la détection d'une personne immobile. Les connexions Wi-Fi/TLS/MQTT peuvent bloquer temporairement la boucle ; la capture sans perte des événements courts n'est pas garantie à cette étape.

Pour la lumière, sélectionner le module LDR et modifier son niveau en lux. Le modèle utilise une résistance fixe de 10 kΩ, `rl10=50` kΩ et `gamma=0.7`. La conversion est dans `light_sensor.h`, dérivée du [modèle Wokwi](https://docs.wokwi.com/parts/wokwi-photoresistor-sensor). Le mode `LIGHT_WOKWI_MODEL=true` calcule la résistance directement à partir d'`analogRead` en 12 bits : `R = 10000 × raw / (4095 − raw)`. Il correspond au modèle idéal du diviseur et de l'ADC, avec la même référence de 3,3 V. La vérification de cette hypothèse dans la simulation reste nécessaire.

Les codes saturés 0 et 4095 sont rejetés et les lux doivent rester entre 0,1 et 100 000. Sinon, le firmware publie `valid=false` et `lux=null`. `analogReadMilliVolts` est conservé comme diagnostic `calibratedMillivolts`, sans servir à la conversion Wokwi : cette API applique une calibration matérielle, selon la [référence ESP32 ADC](https://docs.espressif.com/projects/arduino-esp32/en/latest/api/adc.html). Le chemin calibré séparé du fichier d'en-tête conserve sa plage 150–3 100 mV et exige une validation sur matériel réel avant utilisation.

Une capture du 26 novembre montrait 3 020 lux au curseur et 431 mV convertis en 1 494,875 lux par l'ancienne méthode. La correction supprime la calibration matérielle de la conversion du simulateur ; aucun multiplicateur arbitraire fondé sur cette seule capture n'est ajouté. Les logs montrent désormais `raw`, les mV reconstruits, les mV calibrés et les lux. Les tests mathématiques vérifient notamment qu'un code idéal de 344 donne environ 3 026 lux. Ce code brut n'était pas présent sur la capture initiale : vérifier le résultat réel à 100, 200, 500, 1 000 et 3 020 lux, en maintenant le curseur fixe au moins cinq secondes avant le relevé.

## Contrat MQTT ajouté — version 1

Préfixe inchangé : `smartroom/demo-7e4c918b`. Les nouveaux topics sont distincts des messages DHT22 existants. Publications QoS 0, non retained. `room` et `device` sont des labels techniques ; ils ne sont pas une authentification sur le broker public. Le collecteur et le mobile rejettent les versions, labels ou types inattendus.

`sensors/presence` :

```json
{"version":1,"room":"room-1","device":"esp32-1","uptimeMs":12000,"motion":true}
```

`sensors/light` :

```json
{"version":1,"room":"room-1","device":"esp32-1","uptimeMs":12000,"adcRaw":1558,"millivolts":1255.5,"calibratedMillivolts":1453,"conversion":"wokwi-raw-v1","valid":true,"lux":200}
```

Exemple de mesure lumineuse invalide : mêmes métadonnées, `valid=false` et `lux=null`. L'uptime en millisecondes est relatif au démarrage et peut reboucler ; il ne remplace pas un horodatage UTC. InfluxDB conserve la date de réception par le collecteur.

L'exemple illustre le format ; `calibratedMillivolts` est une mesure diagnostique distincte, pas une valeur de référence imposée. Les points déjà enregistrés avec l'ancienne conversion restent dans l'historique ; la correction s'applique aux nouvelles mesures après chargement du firmware.

Si les labels sont modifiés, aligner `telemetryMetadata` dans le firmware, `ROOM_ID` / `DEVICE_ID` dans `infra/.env` et les valeurs Expo fournies par Compose. Les champs température/humidité et les topics des lampes restent compatibles avec le socle précédent.

## Collecte, API et mobile

- `room_presence` : champ booléen `motion`. Le collecteur ne transforme jamais un zéro en absence confirmée.
- `room_light` : champ booléen `valid` et, seulement si valide, champ numérique `lux`. Une invalidité ne crée pas de point de luminosité zéro.
- L'API accepte `metric=motion`, `metric=lux` et `metric=light_valid`, en plus des métriques historiques. Une dernière valeur `lux` peut précéder une invalidité ; consulter aussi `light_valid` et la fraîcheur pour connaître la validité récente.
- Le mobile affiche « Mouvement détecté », « Aucun mouvement » ou « Inconnue », avec heure de réception. Chaque nouveau capteur possède son propre contrôle de fraîcheur (20 secondes) et attend une nouvelle mesure après reconnexion.
- Le graphique ajoute la luminosité. Les automatismes et le délai d'absence ne sont pas présentés comme actifs.

Le bucket actuel conserve 30 jours. Ne tester sur le broker public qu'avec des événements simulés ; avant une présence réelle, appliquer la politique d'accès et de rétention du [dossier de sécurité](dossier-securite.md).

## Recette et preuves

1. Vérifier que les trois LED et les deux nouveaux capteurs apparaissent dans Wokwi, sans erreur de composant ou de câblage. La LED chauffage doit rester éteinte à cette étape.
2. Attendre `MQTT connected`, `Presence published` et `Light published`. Déclencher le PIR ; observer `PIR motion=true`, puis le retour à `false`, et comparer au mobile. Ne pas attendre une confirmation d'absence de cinq minutes : elle n'est pas encore implémentée.
3. Régler le LDR successivement à 50, 100, 200, 500, 1 000 et 3 020 lux. Maintenir chaque valeur au moins cinq secondes. Relever `raw`, les tensions, les lux estimés et l'écart au curseur. À des niveaux extrêmes, vérifier que l'invalidité est signalée. La compilation seule ne valide pas la précision de l'ADC simulé.
4. Vérifier les séries `room_light` et `room_presence` dans InfluxDB et les routes d'historique correspondantes. Utiliser les données brutes ou `last` pour les booléens.
5. Vérifier température/humidité et commander les deux lampes séparément pour contrôler la non-régression.
6. Arrêter Wokwi plus de 20 secondes : les capteurs doivent devenir anciens/inconnus. Redémarrer et vérifier la reprise de chacun.

Contrôles locaux : compilation ESP32 réussie ; tests C++ de conversion pour des tensions de référence, monotonie et entrées invalides ; tests de validation du collecteur ; tests des nouvelles routes API ; TypeScript. Les essais Wokwi et téléphone restent à confirmer, sans date de validation inventée.

Le 26 novembre 2026, `task test` a réussi dans Docker (3 tests API, 4 tests collecteur, TypeScript). Un essai isolé a ensuite transmis via Mosquitto des données de mouvement, de luminosité et de DHT22 à un collecteur conteneurisé, puis les a relues par une API conteneurisée depuis InfluxDB. Les booléens faux/vrai et la validité lumineuse sont conservés, la version erronée est rejetée et une luminosité invalide ne devient pas zéro. Le bucket temporaire et les conteneurs de test ont été supprimés ; aucun point synthétique n'a été ajouté à l'historique utilisateur. Le test de reconnexion MQTT confirme les sept abonnements après reprise.

Pour relancer le test mathématique sur le poste :

```bash
g++ -std=c++11 -Wall -Wextra -Werror -Ifirmware/src firmware/test/light_sensor.cpp -o /tmp/smartroom-light-test
/tmp/smartroom-light-test
```
