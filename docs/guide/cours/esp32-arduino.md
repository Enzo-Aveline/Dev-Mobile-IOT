# Microcontrôleurs : ESP32 simulé et UNO R4 WiFi

Retour au guide : [../README.md](../README.md)

## 1. En général

### Qu'est-ce qu'un microcontrôleur ?

Un **microcontrôleur** (MCU) est un petit ordinateur sur une puce : processeur, mémoire, et des **broches** (pins) pour parler au monde physique. Pas de système d'exploitation, un seul programme (le **firmware**) qui tourne en boucle. Le modèle Arduino se résume à deux fonctions :

- `setup()` : exécutée une fois au démarrage ;
- `loop()` : exécutée sans fin.

### Vocabulaire

- **GPIO** (General Purpose Input/Output) : broche numérique configurable en entrée (`INPUT`) ou sortie (`OUTPUT`). `digitalWrite` / `digitalRead` lisent ou écrivent HIGH/LOW.
- **ADC** : convertisseur analogique vers numérique. Mesure une tension et rend un nombre (ici 12 bits : 0 à 4095).
- **Pont diviseur** : deux résistances en série dont le point milieu donne une tension qui dépend du rapport des résistances ; c'est ainsi qu'on lit une LDR.
- **Pull-up / pull-down** : résistance qui tire une entrée vers HIGH/LOW quand rien ne la pilote.
- **Flash / NVS / EEPROM** : mémoire non volatile du programme et des données.
- **RTC** : horloge matérielle.
- **Simulateur** : environnement logiciel qui imite la carte (Wokwi).

### Les capteurs du projet

- **DHT** (DHT22 simulé, DHT11 physique) : température et humidité sur un seul fil de données.
- **PIR** (détecteur infrarouge de mouvement) : sortie haute quand un mouvement est détecté. Il détecte le **mouvement**, pas la présence : une personne immobile peut ne plus être vue.
- **LDR** (photorésistance) : sa résistance baisse avec la lumière ; on la convertit en lux par un calcul.

## 2. Dans SmartRoom : deux cartes, un cerveau

```mermaid
flowchart TD
    subgraph partage ["shared/SmartRoomAutomation"]
        K["AutomationCore.h (règles)"]
        P["AutomationProtocol.h (contrat MQTT)"]
    end
    E["ESP32 simulé : firmware/src/main.cpp"] --> partage
    U["UNO R4 WiFi : hardware/uno-r4-smartroom/*.ino"] --> partage
    E --> NVS["automation_storage.h : NVS"]
    U --> EE["automation_storage.h : EEPROM"]
```

La bibliothèque Arduino `SmartRoomAutomation` (`library.properties` : architectures `renesas_uno` et `esp32`, dépend de `ArduinoJson`) contient les règles et le protocole. Chaque firmware n'ajoute que ce qui dépend du matériel : lecture des capteurs, sorties, réseau, stockage. Résultat : un comportement identique sur les deux cartes. Les règles sont décrites dans [automatisation-embarquee.md](automatisation-embarquee.md).

### ESP32 simulé (Wokwi + PlatformIO)

- **PlatformIO** (`firmware/platformio.ini`) : carte `esp32dev`, framework Arduino, plateforme `espressif32@6.12.0`, `lib_extra_dirs = ../shared` pour trouver la bibliothèque commune. Bibliothèques : DHT 1.4.6, Adafruit Unified Sensor 1.1.15, PubSubClient 2.8, ArduinoJson 7.4.2. Compilation : `pio run` dans `firmware/`.
- **Wokwi** (`firmware/wokwi.toml`, `diagram.json`) : simule une `wokwi-esp32-devkit-v1` avec `wokwi-dht22`, `wokwi-pir-motion-sensor`, `wokwi-photoresistor-sensor`, trois LED et leurs résistances. Wi-Fi simulé `Wokwi-GUEST`.

Brochage dans `main.cpp` :

| Fonction | Broche |
| --- | --- |
| Grande lampe | GPIO 18 |
| Petite lampe | GPIO 19 |
| Voyant de chauffage | GPIO 26 |
| DHT22 (données) | GPIO 15 |
| PIR (sortie) | GPIO 27 |
| LDR (analogique) | GPIO 34 (ADC1, utilisable avec le Wi-Fi actif) |

Comportements notables de `main.cpp` :

- La `loop()` lit le PIR et évalue le moteur d'abord (`applyAutomation`), **avant** le réseau : la décision ne dépend pas du Wi-Fi.
- La connexion MQTT n'est tentée qu'après synchronisation de l'heure par NTP : la vérification TLS a besoin d'une horloge valide. Le certificat racine (DigiCert) est embarqué ; `setInsecure` n'est pas utilisé.
- Toutes les 5 s (`SAMPLE_INTERVAL_MS`) : lecture du DHT et de la LDR ; une lecture DHT invalide n'est **pas** publiée (pas de zéro inventé) et n'empêche pas la mesure de lumière.
- La conversion de la LDR simulée (`LIGHT_WOKWI_MODEL = true`, `light_sensor.h`) suit le modèle idéal de Wokwi : résistance fixe 10 kΩ, `rl10 = 50 kΩ`, `gamma = 0,7`. La publication porte `"conversion": "wokwi-raw-v1"`.
- Identifiants fixes : `room-1`, `esp32-1`.

### UNO R4 WiFi (physique)

Dans `hardware/uno-r4-smartroom/` : `WiFiS3` et `WiFiSSLClient` du cœur Arduino Renesas, port 8883 imposé par un `static_assert`. Le Wi-Fi est dans `config.local.h`, **privé et ignoré par Git** ; `config.example.h` sert de modèle et désactive par défaut tous les capteurs (`SMARTROOM_DHT_TYPE 0`, `SMARTROOM_HAS_PIR 0`, `SMARTROOM_HAS_LDR 0`) pour ne pas supposer un matériel.

| Fonction | Broche / sortie |
| --- | --- |
| DHT11 | D2 |
| PIR HC-SR501 | A0, lu en ADC (seuils 655 et 1638 sur 4095) |
| LDR (pont 5 V, LDR, A5, résistance 10 kΩ, GND) | A5 |
| Grande lampe, petite lampe, chauffage | lettres G, P, C de la matrice LED intégrée |

Différences à retenir avec l'ESP32 :

- **Pas de LED externes** : trois lettres sur la matrice. Une lettre allumée = ON.
- **PIR en analogique** : le HC-SR501 délivre environ 3,3 V alors que l'entrée numérique de la puce attend un niveau plus haut ; la lecture ADC avec deux seuils évite l'ambiguïté. Un niveau intermédiaire n'est pas publié. Le PIR a 60 s de chauffe (`SMARTROOM_PIR_WARMUP_MS`).
- **LDR** : le pont est inversé par rapport à Wokwi, donc la formule `R_LDR = R_fixe x (4095 - raw) / raw` est différente (`conversion = uno-r4-divider-v2`). Les lux physiques sont **estimés** : la résistance réelle et la calibration restent à confirmer.
- **Heure** : un RTC, synchronisé via `WiFi.getTime()` (pas NTP direct), puis lu localement.
- **Stockage** : EEPROM à deux emplacements avec CRC (voir [automatisation-embarquee.md](automatisation-embarquee.md)).

Commandes : `task arduino:smartroom:setup`, `build`, `upload`, `task arduino:monitor` (USB 115200 bauds). Une seule source (Wokwi **ou** UNO) doit publier sur un préfixe donné, sinon les messages se mélangent.

### Tests sans carte

Le moteur est du C++ pur : `task automation:test` (`scripts/test-automation.sh`) le compile avec `g++ -std=c++11 -Wall -Wextra -Werror` et lance `firmware/test/automation.cpp` sur le PC, sans matériel. Voir [sécurité et tests](securite-et-tests.md).

## À retenir

- Un firmware = `setup()` une fois, `loop()` en boucle ; ici la décision précède le réseau.
- GPIO = broche numérique ; ADC = mesure analogique ; pont diviseur pour la LDR ; PIR = mouvement, pas présence.
- Une bibliothèque partagée garantit que l'ESP32 et l'UNO appliquent les mêmes règles.
- Wokwi est un modèle idéal : ne pas réutiliser ses formules telles quelles sur le matériel réel.

## Glossaire

- **FQBN** : identifiant de carte pour Arduino CLI (`arduino:renesas_uno:unor4wifi`).
- **NTP** : protocole de synchronisation de l'heure sur Internet.
- **PlatformIO** : outil de compilation pour microcontrôleurs.

Voir aussi : [MQTT](mqtt.md).
