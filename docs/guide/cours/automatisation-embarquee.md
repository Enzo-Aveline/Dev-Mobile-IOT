# Automatisation embarquée : la décision se prend sur la carte

Retour au guide : [../README.md](../README.md)

## 1. En général : pourquoi décider « au bord » ?

Dans un système IoT, on peut placer l'intelligence à deux endroits : dans le cloud (ou une application) ou **sur l'objet lui-même** (edge, « embarqué »). Si les lumières ne s'allument que quand le téléphone, le Wi-Fi, le broker et un serveur fonctionnent, la moindre panne les rend inutilisables. Une décision locale reste disponible même sans réseau.

Quelques notions classiques :

- **Moteur de règles** : un petit programme qui lit des entrées (présence, lumière, heure, température) et calcule des sorties (lampes, chauffage) selon des règles explicites.
- **Hystérésis** : deux seuils différents pour s'allumer et s'éteindre, afin d'éviter le clignotement quand une valeur oscille autour d'un seuil.
- **Temporisation** : on attend une durée avant de conclure (ici, avant de dire « la pièce est vide »).
- **Priorité manuelle (override)** : une commande humaine l'emporte temporairement sur l'automatique.
- **Sûreté par défaut (fail-safe)** : si une donnée est inconnue ou trop vieille, on choisit l'état sûr, ici « éteint ».
- **Persistance** : conserver les réglages après redémarrage dans une mémoire non volatile.

## 2. Dans SmartRoom

### Où est le code ?

Un seul moteur, partagé par les deux cartes : `shared/SmartRoomAutomation/src/`.

- `AutomationCore.h` : les règles (`AutomationCore::evaluate`), les réglages (`Settings`), le calcul de l'heure de Paris.
- `AutomationProtocol.h` : le contrat MQTT (commandes `get`, `mode/set`, `config/set`, accusés, états JSON).

Le firmware ESP32 (`firmware/src/main.cpp`) et l'UNO R4 (`hardware/uno-r4-smartroom/`) incluent la même bibliothèque ; la logique n'est pas dupliquée. Le collecteur et l'API **observent** les décisions, ils ne les calculent pas. Voir [esp32-arduino.md](esp32-arduino.md).

### Les règles

```mermaid
flowchart TD
    A{"Présence connue ?"} -- non --> O1["Lampes OFF, chauffage OFF (presence_unknown)"]
    A -- oui --> B{"Occupée ?"}
    B -- "non, absence confirmée" --> O2["Lampes OFF, consigne éco (absence)"]
    B -- oui --> C{"Heure valide ?"}
    C -- non --> O3["Lampes OFF (clock_invalid)"]
    C -- oui --> D{"Lumière suffisante ?"}
    D -- oui --> O4["Lampes OFF (bright)"]
    D -- non --> E{"Nuit ?"}
    E -- oui --> O5["Petite ON, grande OFF (presence_night)"]
    E -- non --> O6["Grande ON, petite OFF (presence_day)"]
```

Valeurs par défaut (`Settings` dans `AutomationCore.h`) :

| Réglage | Défaut | Limites validées |
| --- | --- | --- |
| `absenceSeconds` | 300 (5 min) | 5 à 3600 |
| `manualSeconds` | 300 | 5 à 3600 |
| `nightStart` / `nightEnd` | 1200 / 420 (20:00 / 07:00) | 0 à 1439, différents |
| `lightThreshold` | 200 lux | 1 à 100000 |
| `lightHysteresis` | 20 lux | 0 et inférieur au seuil |
| `comfort` / `eco` | 20 / 16 °C | 5 à 30, éco au plus égal à confort |
| `heatHysteresis` | 0,5 °C | 0,1 à 5 |
| `useLightSensor` | true | booléen |

### Hystérésis de la lumière : 180 / 200 lux

Avec le seuil 200 et la marge 20 :

- il devient **sombre** quand la mesure passe **strictement sous 180** (200 - 20) ;
- il redevient **clair** quand elle atteint **200 ou plus** ;
- entre 180 et 200, l'état précédent est conservé ; au démarrage, il est « pas sombre ».

C'est le code `if (light >= threshold) dark = false; else if (light < threshold - hysteresis) dark = true;`. Les tests C++ (`firmware/test/automation.cpp`) vérifient 200, 180, 179,9 et 199,9.

Le chauffage suit la même logique : il s'enclenche strictement sous `consigne - 0,5` et s'arrête à la consigne. Le « chauffage » n'est qu'un voyant (GPIO 26 sur l'ESP32, lettre C sur la matrice de l'UNO) : il ne chauffe rien.

### Temporisation d'absence : 5 minutes

Le capteur PIR dit seulement « mouvement » ou « pas de mouvement ». Chaque détection relance un compteur. La pièce est déclarée **inoccupée** seulement quand `absenceSeconds` (300 s) se sont écoulées sans mouvement. Au démarrage, sans mouvement vu, il faut aussi 5 minutes de sortie basse continue avant de conclure à l'absence ; avant cela l'occupation est **inconnue** (`occupied = null`). Limite connue : une personne immobile peut ne plus être vue.

### Priorité manuelle

`overrideLamp` et `overrideHeating` (commandes `led/set`, `lamp/small/set`, `heating/set`) figent la sortie pendant `manualSeconds`. Les deux lampes partagent une temporisation, le chauffage a la sienne. À l'expiration, retour aux règles. `automation/mode/set` avec `{"mode":"auto"}` annule tout de suite ; `manual` fige l'état courant. Le mode manuel **ne survit pas** à un redémarrage.

### Donnée inconnue ou périmée : OFF

`FRESH_MS = 20000` : une mesure (présence, température, lumière) de plus de 20 secondes est invalide. Conséquences dans `evaluate` :

- présence inconnue : lampes et chauffage OFF, consigne `null` ;
- température invalide : chauffage OFF (`temperature_invalid`) ;
- lumière invalide avec capteur activé : lampes OFF (`light_invalid`) ;
- heure non synchronisée : lampes OFF (`clock_invalid`) ; l'heure vient de NTP (ESP32) ou du RTC synchronisé par `WiFi.getTime()` (UNO), avec règles Europe/Paris codées dans `parisMinute`.

Les replis concernent l'automatisme : une commande manuelle garde sa priorité jusqu'à expiration.

### Réglages persistants avec révision et confirmation

```mermaid
sequenceDiagram
    participant A as API
    participant B as Broker
    participant C as Carte
    A->>B: automation/config/set (expectedRevision=4, settings)
    B->>C: message
    C->>C: révision égale ? valeurs valides ?
    C->>C: enregistre en mémoire et relit
    C->>B: automation/ack (ok, revision=5)
    C->>B: automation/config/state (retenu, revision 5)
    B->>A: ack + état + config
```

- **Révision** : un compteur qui augmente à chaque écriture. La commande doit porter `expectedRevision` ; sinon la carte répond `revision_conflict` (deux personnes ne s'écrasent pas à l'aveugle).
- **Validation** : clés inconnues, types incorrects ou valeurs hors limites donnent `invalid_settings` ; `requestId` de 1 à 64 caractères `[A-Za-z0-9_-]`.
- **Persistance** : ESP32 : `Preferences` (NVS), espace `smartroom-auto`, clé `config` ; écriture relue pour vérifier (`firmware/src/automation_storage.h`). UNO : EEPROM, deux emplacements de 1 Kio alternés selon la parité de la révision, contrôle CRC (`hardware/uno-r4-smartroom/automation_storage.h`) ; si l'écriture est interrompue, l'ancien emplacement reste valide.
- **Confirmation** : l'accusé n'est envoyé qu'après enregistrement vérifié. Erreurs possibles : `invalid_command`, `invalid_settings`, `revision_conflict`, `settings_too_large`, `storage_failed`.

Les écritures n'ont lieu que lors d'un changement de réglage, pas à chaque mesure : la mémoire flash s'use.

## À retenir

- Les règles tournent sur la carte, sans mobile, API ni collecteur.
- Hystérésis : 180 lux pour passer en sombre, 200 pour en sortir ; thermostat 0,5 °C.
- Absence = 5 minutes sans mouvement ; priorité manuelle = 5 minutes par défaut.
- Donnée absente ou de plus de 20 s : sorties automatiques OFF.
- Réglage = version attendue + validation + écriture relue + accusé.

## Glossaire

- **NVS / EEPROM** : mémoires non volatiles de l'ESP32 / de l'UNO.
- **CRC** : somme de contrôle détectant une donnée corrompue.
- **Setpoint (consigne)** : température visée.

Voir aussi : [MQTT](mqtt.md), [ESP32 et Arduino](esp32-arduino.md), [sécurité et tests](securite-et-tests.md). Spécification validée : [../../automation-spec.md](../../automation-spec.md).
