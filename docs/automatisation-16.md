# Tâche 16 — automatisation locale

Source : [tâche 16 dans Notion](https://app.notion.com/p/410d8ec18af481b5abc2fc5888634349). Le même moteur C++ est utilisé par l'ESP32/Wokwi et l'Arduino UNO R4 WiFi. Le collecteur et l'API observent ses décisions ; ils ne les calculent pas.

## Règles appliquées

| Condition | Éclairage automatique | Consigne chauffage |
| --- | --- | --- |
| Présence encore inconnue | Deux lampes OFF | Inconnue, chauffage OFF |
| Absence confirmée depuis 5 minutes sans mouvement | Deux lampes OFF | 16 °C |
| Occupation et luminosité ≥200 lux | Deux lampes OFF | 20 °C |
| Occupation et obscurité, 07:00 inclus à 20:00 exclu | Grande ON, petite OFF | 20 °C |
| Occupation et obscurité, 20:00 inclus à 07:00 exclu | Grande OFF, petite ON | 20 °C |

L'obscurité devient active **strictement sous 180 lux** et reste active jusqu'à 200 lux inclus. Au démarrage et entre 180 et 200 sans état antérieur, elle est inactive. Le chauffage s'enclenche strictement sous la consigne moins 0,5 °C et s'arrête à la consigne. Le voyant C représente la demande de chauffage ; il ne chauffe pas la pièce et ne simule pas une baisse de température.

Chaque détection prolonge l'occupation pendant cinq minutes. Une sortie PIR basse signifie absence de mouvement, pas immédiatement absence de personne. Au démarrage, une sortie basse continue doit durer cinq minutes pour confirmer l'absence. Une personne immobile peut ne plus être détectée par le PIR.

La priorité manuelle dure cinq minutes après la dernière commande de son groupe : les deux lampes partagent leur temporisation, le chauffage a une temporisation indépendante. Les deux lampes peuvent être ON en manuel. Les sorties reviennent ensuite aux règles automatiques. Le mode manuel ne survit pas au redémarrage ; les réglages, eux, sont conservés.

## Horloge, erreurs et fonctionnement autonome

Le moteur est évalué dans la boucle du firmware, avant les opérations réseau, environ toutes les 100 ms lorsque celles-ci ne bloquent pas. Il continue sans application, API ni collecteur. Les appels réseau synchrones peuvent retarder la boucle : cette démonstration n'est pas un contrôleur temps réel.

L'ESP32 utilise NTP ; l'UNO synchronise son RTC avec `WiFi.getTime()`, puis le consulte localement, y compris après une coupure réseau tant qu'il reste alimenté. L'heure locale suit les règles actuelles Europe/Paris, avec changements d'heure le dernier dimanche de mars/octobre à 01:00 UTC. Un démarrage sans heure synchronisée laisse l'éclairage automatique OFF. Le chauffage n'a pas besoin de l'heure.

Les mesures nécessaires doivent dater de moins de 20 secondes. Présence inconnue/périmée : sorties automatiques OFF et consigne inconnue. Température invalide : chauffage OFF. Lumière invalide : éclairage OFF si le mode avec LDR est actif. Ces replis concernent l'automatisme ; une commande manuelle explicite conserve sa priorité jusqu'à expiration. Les erreurs ne deviennent pas des mesures zéro. L'alerte mobile de température à 28 °C est conservée.

## Carte physique et lumière

Configuration confirmée sur ce poste : DHT11 DATA D2, PIR OUT A0, signal du pont LDR A5. La matrice intégrée affiche G/P/C. DHT11 alimenté par IOREF (5 V sur cette carte), PIR par 5 V, masses communes. Voir [le câblage Arduino](../hardware/uno-r4-smartroom/README.md).

Le pont attendu est : **5 V → LDR → nœud A5 → résistance fixe → GND**. Le calcul `R_LDR = R_fixe × (4095 − raw) / raw` correspond à cette orientation ; il diffère du module LDR Wokwi. La publication physique porte `conversion=uno-r4-divider-v2` et `estimated=true`. Les anciennes valeurs calculées dans l'autre sens restent dans InfluxDB ; elles ne sont pas corrigées rétroactivement.

La résistance fixe est configurée à 10 kΩ, `R10=50 kΩ` et `gamma=0,7`. **La valeur réelle de la résistance et la calibration de la LDR restent à confirmer.** Les lux sont une estimation ; le seuil physique de 200 lux n'est pas une mesure étalonnée. Les codes ADC saturés sont invalides. Vérifier que masquer la LDR diminue la mesure et l'éclairer l'augmente, puis étalonner avec une référence connue. Ne pas appliquer la conversion Wokwi au pont physique.

Sans LDR, `useLightSensor=false` autorise explicitement présence + heure ; aucune fausse mesure lumineuse n'est créée. Le modèle de configuration générique désactive les capteurs jusqu'à leur branchement. Sur le poste actuel, la LDR est activée et `useLightSensor=true`.

## Lire l'état et revenir en automatique

Après `task up`, avec la carte connectée :

```bash
task automation:status
task automation:auto
task automation:test
```

`status` demande une réponse actuelle avec identifiant unique, puis affiche les décisions et la configuration. Un snapshot retenu ne suffit pas à valider la connexion. `auto` annule immédiatement les priorités manuelles des lampes et du chauffage. L'interface mobile des réglages et de ces décisions est décrite dans [la documentation technique](documentation-technique.md#application-mobile) ; les boutons existants des lampes restent utilisables.

## Contrats MQTT version 1

Préfixe habituel : `smartroom/demo-7e4c918b`. Envoyer les commandes **sans rétention**. Conserver un seul appareil sur le préfixe. Les labels de pièce/appareil ne constituent pas une authentification sur le broker public de développement.

| Suffixe | Sens | Contenu / rétention |
| --- | --- | --- |
| `automation/get` | Client → objet | Demande de configuration/état actuels ; non retained |
| `automation/mode/set` | Client → objet | Mode `auto` ou `manual` ; non retained |
| `automation/config/set` | Client → objet | Patch validé avec révision attendue ; non retained |
| `automation/config/state` | Objet → clients | Configuration appliquée et révision ; retained |
| `automation/state` | Objet → clients | Décisions, validités, raisons ; non retained, changement et toutes les 5 s |
| `automation/ack` | Objet → client | Identifiant, succès/erreur, révision, mode ; non retained |
| `heating/state` | Objet → clients | `on`, `setpoint` ou null, `reason`, métadonnées ; retained |

Les topics historiques `led/set`, `lamp/small/set` et `heating/set` acceptent toujours `{"on":true}` / `{"on":false}` et activent la priorité manuelle temporaire. Les états des deux lampes conservent leur format booléen.

Exemples de commandes :

```json
{"version":1,"requestId":"lecture-1"}
```

Sur `automation/get`, puis utiliser la révision reçue dans la commande sur `automation/config/set` :

```json
{"version":1,"requestId":"reglage-1","expectedRevision":4,"settings":{"comfort":21,"eco":16,"manualSeconds":300}}
```

La valeur `4` est un exemple, pas une constante. Retour automatique sur `automation/mode/set` :

```json
{"version":1,"requestId":"retour-auto-1","mode":"auto"}
```

Chaque identifiant doit contenir 1 à 64 lettres/chiffres ASCII, tirets ou underscores. L'objet refuse les clés inconnues, types incorrects, réglages hors limites et révisions concurrentes. Il enregistre et relit la configuration avant de confirmer son application. Une répétition avec l'ancienne révision est refusée ; après un timeout, relire la configuration avant de réessayer.

| Réglage | Défaut | Limites |
| --- | --- | --- |
| `absenceSeconds` | 300 | Entier 5–3600 |
| `manualSeconds` | 300 | Entier 5–3600 |
| `nightStart` / `nightEnd` | 1200 / 420 | Minutes locales 0–1439, différentes |
| `lightThreshold` | 200 | Nombre fini 1–100000 lux estimés |
| `lightHysteresis` | 20 | ≥0 et strictement inférieur au seuil |
| `comfort` | 20 | 5–30 °C |
| `eco` | 16 | 5 °C à la consigne confort |
| `heatHysteresis` | 0,5 | 0,1–5 °C |
| `useLightSensor` | true avec LDR | Booléen |

Erreurs d'ACK : `invalid_command`, `invalid_settings`, `revision_conflict`, `settings_too_large`, `storage_failed`. L'ACK confirme l'état logiciel appliqué, pas une mesure optique des LED.

L'ESP32 conserve le document complet en NVS (`Preferences`). L'UNO utilise deux enregistrements EEPROM vérifiés par CRC dans deux blocs de 1 Kio. Au démarrage, le dernier enregistrement valide est rechargé ; sinon les défauts sont utilisés. Les écritures sont faites lors des réglages, pas à chaque lecture de capteur. L'endurance mémoire n'est pas prévue pour modifier ces réglages en continu.

## États, collecte et historique

`automation/state` contient les métadonnées `version`, `room`, `device`, `uptimeMs`, puis :

- `configRevision`, `mode`, `lightingMode`, `heatingMode` ;
- `occupied` booléen ou null, `large`, `small`, `heating`, `setpoint` nombre ou null ;
- `clockValid`, `localMinute` (null sans horloge), `temperatureValid`, `lightValid`, `lightMode` ;
- `lightingReason`, `heatingReason`, `lightingRemainingSeconds`, `heatingRemainingSeconds`.

Raisons d'éclairage : `manual`, `presence_unknown`, `absence`, `clock_invalid`, `light_invalid`, `bright`, `presence_day`, `presence_night`. Raisons chauffage : `manual`, `presence_unknown`, `temperature_invalid`, `thermostat`.

InfluxDB reçoit `room_automation` avec états, consigne, occupation, validités, modes, raisons et révision ; `heating_state` conserve aussi les changements du voyant. Pour une valeur inconnue, le champ numérique/booléen est omis et son champ `_valid` est faux. Les chaînes utilisent `stringField`, les booléens `booleanField` : aucune moyenne de booléens.

L'API de lecture expose notamment `heating`, `setpoint`, `setpoint_valid`, `occupied`, `occupied_valid`, `mode`, `lighting_reason`, `heating_reason`, `clock_valid`, `config_revision`. Lire `occupied_valid`/`setpoint_valid` avec la valeur correspondante pour ne pas interpréter une ancienne valeur comme connue. Les décisions sont rafraîchies toutes les cinq secondes et périmées après vingt secondes. L’[application mobile](documentation-technique.md#application-mobile) raccorde maintenant les réglages à l’API et aux écrans mobiles.

## Vérifications reproductibles

```bash
task automation:test
task test
.venv/bin/pio run -d firmware
task arduino:smartroom:build
task arduino:smartroom:upload
```

Les tests C++ couvrent les bornes 07:00/20:00, 180/200 lux, 300 s d'absence, nouvelles détections, manuel/expiration, rebouclage du compteur pour la priorité manuelle, données manquantes, thermostat, changements d'heure Paris, types/révisions et échec d'enregistrement. Ils vérifient aussi le sens du pont LDR et la saturation ADC. Les tests Node couvrent le parsing des décisions et les requêtes API ; TypeScript vérifie la compatibilité du mobile.

Recette physique du 26 novembre 2026 : réglages provisoires appliqués avec ACK frais, scénarios jour/nuit, extinction selon seuil, chauffage, commande historique de lampe, priorité raccourcie à 5 s puis retour automatique. Les mesures des capteurs n'ont pas été inventées : seuls les réglages ont été modifiés pour rendre les scénarios observables. Les réglages 300 s, 200/20 lux, 20/16 °C et 20 h–7 h ont été restaurés. La révision 4 a été relue après un vrai redémarrage consécutif au téléversement. Les publications USB et MQTT prouvent les états logiciels ; l'observation optique reste du côté utilisateur. La calibration physique et la recette de l'interface mobile restent distinctes de ces essais.


Recette réelle sans interface mobile, avec une carte occupée, horloge et capteurs valides :

```bash
docker compose --env-file infra/.env -f compose.yaml run --rm --no-deps -T collector node - < scripts/check-automation-live.cjs
```

Ce test modifie temporairement les réglages et les trois indicateurs, puis restaure la configuration initiale en automatique, même si un scénario échoue. Il exige une connexion MQTT stable pour confirmer la restauration ; en cas de coupure prolongée, relire les réglages avec `task automation:status`. Il utilise les vraies mesures et change uniquement les seuils/horaires pour provoquer les scénarios.

Le même test a réussi avec **API et collecteur arrêtés** : G/C de jour, P/C de nuit, lampes OFF selon le seuil, commande manuelle et expiration locale, commandes de mode et restauration à la révision 8. Les deux services ont été redémarrés et leur santé vérifiée. Les événements pendant cet arrêt ne sont pas reconstruits dans InfluxDB. Après reprise, température/humidité/PIR/lux et toutes les nouvelles métriques automatiques sont revenues `recent` dans l'API, avec un âge inférieur à six secondes lors du contrôle.


Incident en fin de recette : relais DNS Docker Desktop en échec (`EAI_AGAIN`) ; les DNS explicites du collecteur ont rétabli MQTT, puis `task automation:status`. Le DHT11 a aussi renvoyé temporairement des lectures invalides : après vérification des connecteurs par l'utilisateur, des mesures réelles sont revenues sur USB puis dans l'API (29,5 °C / 45 %, âge ~2 s lors du contrôle). La cause matérielle précise de cet épisode n'est pas établie ; aucune valeur de remplacement n'a été publiée.

Vérification finale de la collecte après correction DNS : commande de chauffage manuel ON, puis lecture API `heating=true`, `mode=manual`, `heating_reason=manual`, tous `recent`. Retour explicite en automatique confirmé ensuite (`heating=false`, consigne 20 °C, révision 8). Les données temporaires de ce scénario restent de vrais événements de démonstration dans l'historique.
