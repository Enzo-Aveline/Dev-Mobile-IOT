# SmartRoom sur Arduino UNO R4 WiFi

Cette version porte les échanges MQTT de la simulation ESP32 sur le microcontrôleur RA4M1 de l'UNO R4 WiFi. Elle utilise `WiFiS3` et `WiFiSSLClient`, inclus dans le cœur Arduino Renesas, pour joindre le même broker EMQX en TLS sur le port 8883. L'application mobile, le collecteur et l'API conservent leurs topics et formats de données.

## Situation actuelle

La carte physique est programmée et transmet des mesures réelles de **DHT11** (température et humidité) et de **PIR de type HC-SR501**. L'identification du PIR repose sur son aspect sur les photos du 26 novembre 2026, sa référence n'étant pas lisible. La configuration locale utilise DHT11 sur **D2**, PIR sur **A0** et le signal du pont LDR sur **A5** (broches A0/A5 confirmées par l’utilisateur). L'utilisateur a confirmé le déplacement de l'alimentation du DHT11 sur IOREF (5V sur cette carte), le PIR restant alimenté par 5V. Le réseau a été configuré dans le fichier privé et la liaison MQTT, les mesures via USB et leur historique InfluxDB/API ont été vérifiés. Le modèle générique `config.example.h` garde les capteurs désactivés afin de ne pas supposer le matériel d'une autre installation. Aucune température, humidité ou présence de remplacement n'est publiée.

Les **trois LED du simulateur sont remplacées par trois lettres indépendantes sur la matrice intégrée** : **G** à gauche pour la grande lampe, **P** au milieu pour la petite lampe, **C** à droite pour le chauffage. Une lettre allumée signifie ON ; son absence signifie OFF. Les boutons des deux lampes de l'application conservent leurs commandes. La [tâche 16](../../docs/automatisation-16.md) pilote maintenant les trois sorties selon présence, lumière et heure. Les commandes manuelles sont prioritaires cinq minutes, puis retour automatique. La LDR physique est activée ; ses lux restent estimés tant que sa résistance et sa calibration ne sont pas confirmées.

## Installation et configuration

Arduino CLI 1.6.0 et le cœur `arduino:renesas_uno@1.6.0` sont déjà installés sur le poste. Sur un autre poste, installer Arduino CLI puis ce cœur. Depuis la racine du projet :

```bash
task arduino:smartroom:setup
```

Cela installe DHT sensor library 1.4.6, Adafruit Unified Sensor 1.1.15, PubSubClient 2.8 et ArduinoJson 7.4.2. Le fichier `config.local.h` est créé avec des permissions privées, sans écraser une configuration existante. Il est exclu de Git et du contexte Docker.

Sous Linux, si le port USB est inaccessible après un branchement, exécuter une fois `task arduino:permissions` dans le terminal. Le script installe une règle udev limitée au numéro de série de l'Arduino connectée et au compte utilisateur courant ; le mot de passe administrateur reste dans le terminal. L'accès est appliqué immédiatement et conservé aux prochains branchements. La règle est enregistrée dans `/etc/udev/rules.d/99-smartroom-arduino.rules` ; supprimer ce fichier et recharger les règles udev permet de retirer cet accès.

Ouvrir [config.local.h](config.local.h) sur le PC et remplir :

```cpp
#define SMARTROOM_WIFI_SSID "nom du Wi-Fi"
#define SMARTROOM_WIFI_PASSWORD "mot de passe du Wi-Fi"
```

Utiliser un réseau Wi-Fi 2,4 GHz personnel accessible à la carte, par exemple un partage de connexion compatible. Ce programme gère les connexions ouvertes ou avec mot de passe personnel ; il ne gère pas l'authentification dans une page web ni les comptes d'un réseau d'entreprise. Ne pas partager le mot de passe dans le chat.

Pour un partage iPhone, recopier exactement le nom du réseau (majuscules et apostrophes comprises), puis activer **Réglages → Partage de connexion → Maximiser la compatibilité** et laisser cet écran ouvert pendant la première connexion. Le poste a confirmé un passage du partage de 5 GHz à 2,4 GHz pendant la recette. Voir [l'aide Apple](https://support.apple.com/fr-fr/guide/iphone/iph45447ca6/ios). Si le PC change aussi de réseau, relancer `task up` pour actualiser les adresses API et Expo, puis rouvrir l'application avec le nouveau QR code.

Après identification des capteurs et vérification du câblage, modifier les valeurs correspondantes :

```cpp
#define SMARTROOM_DHT_TYPE 11  // module bleu photographié ; 22 pour un DHT22
#define SMARTROOM_HAS_PIR 1    // seulement pour un PIR numérique identifié et branché
```

Les broches et les options supplémentaires sont décrites dans [config.example.h](config.example.h). Les options sont indépendantes : un capteur absent reste désactivé sans bloquer l'autre.

## Broches prévues

Ce tableau décrit les signaux logiciels, **après identification des composants**. Les anciennes broches ESP32 GPIO15/27/34 ne s'appliquent pas à l'UNO. Vérifier la tension d'alimentation et les étiquettes des modules avant branchement, carte débranchée.

| Fonction | Broche UNO R4 | Activation |
| --- | --- | --- |
| DATA d'un DHT11 ou DHT22 | D2 | `SMARTROOM_DHT_TYPE` = 11 ou 22 |
| OUT d'un PIR type HC-SR501 | A0, lecture analogique | `SMARTROOM_HAS_PIR` = 1 |
| Grande lampe de démonstration | Matrice intégrée, lettre G | Aucune LED externe |
| Petite lampe de démonstration | Matrice intégrée, lettre P | Aucune LED externe |
| Voyant chauffage | Matrice intégrée, lettre C | OFF au démarrage ; commande MQTT disponible |
| LDR optionnelle | A5 | `SMARTROOM_HAS_LDR` = 1 |

Les modules partagent GND avec l'Arduino. Pour un DHT nu, prévoir la résistance de rappel DATA–VCC recommandée par sa documentation (souvent 10 kΩ) ; certains modules l'intègrent déjà. Le code attend une sortie PIR activement pilotée, sans pull-up interne. Il attend 60 secondes après démarrage avant de publier la présence afin de laisser le PIR se stabiliser ; adapter cette durée au modèle identifié.

Le HC-SR501 fournit un niveau haut proche de 3,3 V, alors que l'entrée numérique standard du RA4M1 demande au minimum 0,8 × VCC pour garantir HIGH (tableau 2.4 de la [fiche Renesas](https://www.renesas.com/en/document/dst/ra4m1-group-datasheet?r=1820401)). La lecture par **A0 en ADC 12 bits**, référence 5 V, évite de supposer que 3,3 V sera reconnu sur D3. Un échantillon inférieur ou égal à 655 correspond à l'état bas, supérieur ou égal à 1638 à l'état haut ; un niveau intermédiaire ne produit pas de publication. Les seuils représentent environ 0,8 V et 2 V à la référence nominale 5 V. Ce signal reste un mouvement binaire dans MQTT. Ne pas déplacer simplement le fil vers D3 sans adapter la configuration et les niveaux électriques.

### Branchement des deux modules photographiés

Effectuer le branchement carte débranchée de l'USB, en suivant les **étiquettes des broches**, pas les couleurs des fils ni leur position sur une autre variante de module.

| Module | Broche du module | Arduino UNO R4 WiFi |
| --- | --- | --- |
| DHT11 bleu | `+` | 5V |
| DHT11 bleu | `−` | GND |
| DHT11 bleu | `OUT` | D2 |
| PIR type HC-SR501 | VCC / `+` | 5V |
| PIR type HC-SR501 | GND / `−` | GND |
| PIR type HC-SR501 | OUT | A0 |

La photo du module DHT permet de lire `+`, `OUT`, `−`. La photo du PIR montre des connecteurs qui masquent ses repères : les dégager, hors tension, pour identifier VCC et GND avant de raccorder l'alimentation. Les deux modules peuvent utiliser les mêmes rails 5V/GND d'une breadboard ; conserver les signaux D2 et A0 séparés. Les documentations [DHT11/KY-015](https://joy-it.net/files/files/Produkte/SEN-KY015TF/SEN-KY015TF_Manual_2024-03-22.pdf) et [HC-SR501](https://joy-it.net/files/files/Produkte/SEN-HC-SR501/SEN-HC-SR501_Anleitung_2024-04-16.pdf) confirment l'alimentation 5V et les fonctions des signaux, mais l'ordre des broches d'un module différent ne doit pas être repris.

Les photos côté Arduino montrent le fil bleu du PIR sur **A0** : la configuration a été alignée sur ce branchement (l'ancienne proposition A1 est remplacée). Le signal gris du DHT11 arrive sur D2. Son alimentation blanche était initialement sur **3.3V** ; elle a ensuite été déplacée sur **IOREF**, selon la confirmation de l'utilisateur. Cela fournit au DHT11 et à sa résistance de rappel des niveaux cohérents avec l'entrée numérique 5V du RA4M1. Les fils vert et violet arrivent sur les deux GND. Les lectures réelles DHT et les transitions PIR ont ensuite été observées par USB et retrouvées dans l'historique.

**Sans breadboard sur cette UNO R4 WiFi** : la broche libre **IOREF** du connecteur POWER est directement reliée au 5V, d'après la section 12.1 de la [fiche officielle Arduino](https://docs-content.arduino.cc/resources/datasheets/ABX00087-datasheet.pdf). Pour ce petit module DHT11, déplacer le fil blanc de `3.3V` vers **IOREF**, USB débranché ; garder l'orange du PIR sur `5V`. IOREF est ici un accès au même rail 5V, pas une sortie GPIO programmable. Ce raccordement dépend de cette carte : ne pas supposer qu'IOREF vaut 5V sur un autre modèle. L'autre accès documenté au 5V est la broche 2 du connecteur SPI/ICSP, mais IOREF évite l'ambiguïté d'orientation du connecteur à six broches.

Les indicateurs utilisent exclusivement la matrice intégrée et sa bibliothèque `Arduino_LED_Matrix`, incluse dans le cœur Arduino installé. Les anciennes options de LED externes (`SMARTROOM_*_LAMP_PIN`, `SMARTROOM_HAS_SMALL_LAMP`, `SMARTROOM_HAS_HEATING_LED`) ne sont plus utilisées. La LED « L » ne représente plus une lampe dans cette version.

### Lire les trois indicateurs

La matrice affiche les lettres dans trois zones séparées de trois colonnes, de gauche à droite. Exemple avec les trois sorties ON :

```text
............
###.###.###.
#...#.#.#...
#.#.###.#...
#.#.#...#...
###.#...###.
............
............
 G   P   C
```

Les sorties démarrent toutes sur OFF, puis le moteur automatique décide lorsque les données nécessaires sont connues. Une coupure réseau ne suspend pas ce moteur ; les états sont republiés après reconnexion. Les réglages sont conservés en EEPROM, les priorités manuelles sont abandonnées au redémarrage. Chaque commande actualise la matrice avant de publier l'état appliqué. Une panne d'initialisation de la matrice rejette les commandes et ne publie pas de faux état de lampe. Les publications confirment le tampon d'affichage, sans capteur optique.

| Indicateur | Topic de commande, sous le préfixe habituel | Topic d'état |
| --- | --- | --- |
| G | `led/set` | `led/state` |
| P | `lamp/small/set` | `lamp/small/state` |
| C | `heating/set` | `heating/state` |

Les trois commandes attendent `{"on":true}` ou `{"on":false}` et activent une priorité manuelle de cinq minutes. Les états des lampes conservent ce format ; `heating/state` ajoute version, métadonnées, consigne et raison. Les états sont retenus sur le broker ; envoyer les commandes sans rétention. Le collecteur/API enregistrent maintenant la demande de chauffage et les décisions, mais l’application actuelle n’a pas encore de bouton chauffage ni d’écran de réglages automatiques (tâche 17). C représente une demande du thermostat simulé, sans action sur la température réelle. Voir [la documentation officielle de la matrice](https://docs.arduino.cc/tutorials/uno-r4-wifi/led-matrix/).

Pour la LDR optionnelle : LDR entre 5 V et A5, résistance fixe 10 kΩ entre A5 et GND ; référence ADC par défaut, résolution 12 bits. Le calcul utilise `R_LDR = R_fixe × (4095 − raw) / raw`, pour cette orientation précise du pont (`uno-r4-divider-v2`). La valeur réelle de la résistance fixe reste à confirmer sur le montage photographié. Les constantes de résistance/gamma de Wokwi sont un point de départ à **calibrer pour la vraie LDR**, pas une mesure de lux certifiée. Ne pas appliquer ce câblage à un module analogique non identifié.

## Compilation et téléversement

```bash
task arduino:smartroom:build
task arduino:smartroom:upload
task arduino:monitor
```

Le téléversement remplace le test de clignotement sur la carte. `task arduino:upload` remet ce premier test USB si besoin. Arrêter le moniteur série avec Ctrl+C avant tout téléversement.

Par défaut le port est `/dev/ttyACM0`. Pour un autre port : `ARDUINO_PORT=/dev/ttyACM1 task arduino:smartroom:upload`. Si l'accès Linux est refusé, voir [l'autorisation USB temporaire](../uno-r4-first-test/README.md). L'accès à l'USB et Arduino CLI restent sur le PC ; les services historiques continuent de tourner dans Docker.

## Application et historique

1. Arrêter Wokwi : la carte physique reprend le préfixe `smartroom/demo-7e4c918b` et les identifiants logiques `room-1` / `esp32-1`. Ce dernier est conservé comme alias de compatibilité. Ne pas faire publier deux appareils sur cette même installation ; sinon leurs mesures et commandes se mélangent.
2. Démarrer les services avec `task up`, puis ouvrir l'application mobile comme auparavant.
3. Téléverser une fois le Wi-Fi et les capteurs configurés.
4. Dans `task arduino:monitor`, attendre `WiFi connecte`, puis `MQTT connecte ; abonnements retablis`.
5. Les boutons grande et petite lampe doivent commander respectivement G et P sur la matrice. Les journaux `TX .../sensors/room` contiennent les vraies mesures DHT ; `TX .../sensors/presence` apparaît après stabilisation du PIR. Vérifier leurs heures de réception dans l'application et InfluxDB.

Les mesures DHT et de lumière sont publiées toutes les 5 secondes lorsqu'elles sont valides et que MQTT est connecté. Le PIR est lu environ toutes les 100 ms, transmet les changements et un état toutes les 5 secondes ; les opérations réseau peuvent retarder ces lectures. `motion=false` signifie absence de mouvement sur la sortie, pas preuve qu'une pièce est vide. Un DHT invalide ne produit aucune fausse valeur zéro. Les états des deux lampes et du voyant chauffage sont publiés après changement et reconnexion. `automation/state` transmet aussi décisions, consigne et causes toutes les cinq secondes.

La reconnexion Wi-Fi est réessayée toutes les 15 secondes et MQTT toutes les 5 secondes, avec réabonnement et republication des états courants. Les valeurs pendant une coupure ne sont pas mises en file pour un historique différé. Les autorités de confiance TLS viennent du firmware de connectivité de l'UNO ; en cas d'échec TLS persistant, vérifier son firmware et ses certificats avec les outils Arduino officiels.

Les anciennes données Wokwi restent dans l'historique ; un composant désactivé ne crée pas de nouvelles mesures et peut laisser apparaître une dernière valeur ancienne. La nouvelle carte n'efface aucune donnée InfluxDB.

## Validation

Contrôles exécutés le 26 novembre 2026, avec Arduino CLI 1.6.0 et le cœur Renesas 1.6.0. Premières compilations avant ajustement de la lecture PIR sur A0 :

| Variante compilée | Programme | Mémoire dynamique |
| --- | --- | --- |
| Configuration initiale : LED intégrée, capteurs désactivés | 75 792 octets (28 %) | 7 820 octets (23 %) |
| DHT11 et PIR activés | 78 056 octets (29 %) | 7 852 octets (23 %) |
| DHT22, PIR, LDR, petite lampe et voyant chauffage activés | 80 416 octets (30 %) | 7 852 octets (23 %) |

`task arduino:smartroom:setup`, le chargement du Taskfile et `git diff --check` passent également ; `config.local.h` est bien ignoré par Git et créé en mode 600. Les variantes ont d'abord été compilées avec des options de compilation. Après réception des photos, la configuration locale a été activée pour DHT11 et PIR, puis le réseau privé a été renseigné et le programme téléversé.

La configuration locale finale **DHT11 sur D2 + PIR sur A0** a également été compilée avec succès par `task arduino:smartroom:build` : 78 128 octets de programme (29 %) et 7 852 octets de mémoire dynamique (23 %). La variante complète DHT22/PIR analogique/LDR/deux lampes/voyant compile aussi : 80 464 octets de programme (30 %) et 7 852 octets de mémoire dynamique (23 %).

### Recette sur la carte physique, 26 novembre 2026

- `task arduino:smartroom:upload` a terminé avec succès : compilation avec Wi-Fi renseigné, 79 040 octets de programme (30 %), 7 856 octets de mémoire dynamique (23 %), écriture USB effectuée sur `/dev/ttyACM0`.
- Lecture série réelle à 115200 bauds : températures autour de 26 °C et humidité autour de 50 %, publications `sensors/room`, changements `motion=true/false` et publications `sensors/presence` après la minute de stabilisation.
- Diagnostic depuis un client MQTT indépendant : écho d'un message de sonde unique, commandes grande lampe ON puis OFF et réception des deux états. Les deux états `TX .../led/state` ont aussi été observés sur le port USB de la carte ; état final OFF. L'allumage optique n'a pas été observé directement.
- Collecteur et InfluxDB actifs. L'API a retourné des états `recent` pour température, humidité et mouvement, âgés d'environ 3 à 6 secondes. Vers 13h44 (Europe/Paris), la fenêtre des cinq dernières minutes contenait 51 points de température, 51 d'humidité et 82 de mouvement.
- Le PC ayant rejoint le partage de connexion, `task up` a actualisé les publications Docker et l'environnement Expo vers l'adresse **172.20.10.2**. API HTTP 200 vérifiée sur `http://172.20.10.2:3001/health` ; Expo annoncé sur `exp://172.20.10.2:8081`. Cette adresse dépend du réseau ; utiliser `task qr` pour retrouver celle du prochain démarrage.

Cette première recette concernait la LED « L », avant son remplacement par la matrice. L'affichage sur le téléphone reste à constater après ouverture du nouveau QR code. La LDR et le moteur automatique de chauffage ne font pas partie du matériel validé ici. Conserver Wokwi arrêté pendant l'utilisation de la carte physique avec ce même préfixe MQTT.

### Remplacement des trois LED par la matrice, 26 novembre 2026

- Compilation et téléversement USB réussis : 81 512 octets de programme (31 %), 8 004 octets de mémoire dynamique (24 %). La bibliothèque de matrice vient du cœur Renesas 1.6.0 ; aucune dépendance supplémentaire à installer.
- Un client MQTT indépendant a commandé les huit combinaisons `G/P/C` : `000`, `100`, `010`, `001`, `110`, `101`, `011`, `111`, puis `100` comme état de démonstration final. Les trois topics d'état ont confirmé chaque combinaison sans utiliser les messages retenus comme preuve de réponse.
- Le moniteur série de la carte a confirmé les lignes `MATRIX G=... P=... C=...` après rendu et les publications correspondantes, y compris C seul et les trois indicateurs ensemble. L'observation optique des lettres sur la carte reste du côté utilisateur.
- Après cette mise à jour, l'API retourne encore température, humidité et mouvement avec fraîcheur `recent`. Les derniers états historiques des deux lampes correspondent à G ON et P OFF. Le chauffage reste hors historique/API mobile jusqu'à son intégration dédiée.

Le test se termine avec **G allumé, P et C éteints**. L'application peut ensuite commander G et P normalement. Aucune règle automatique de présence, d'heure ou de chauffage n'a été ajoutée par cette modification d'affichage.

## Automatisation et LDR physique — tâche 16

Le moteur commun, les contrats MQTT, la persistance EEPROM et la recette sont décrits dans [automatisation-16.md](../../docs/automatisation-16.md). Cette étape remplace les mentions « automatisation à réaliser » et « chauffage hors historique » des comptes rendus historiques ci-dessus.

```bash
task automation:status  # Réponse actuelle de la carte, configuration et causes
task automation:auto    # Annule les priorités manuelles immédiatement
```

Le firmware avec DHT11/PIR/LDR et automatisation compile et a été chargé sur la carte : 110 464 octets de programme, 8 872 octets de mémoire dynamique. Les scénarios jour, nuit, lumière suffisante, thermostat et priorité manuelle expirante ont été vérifiés par MQTT, sans fabriquer de mesures capteurs. Les réglages normaux sont restaurés à la fin des essais ; la révision 4 a été retrouvée après un redémarrage réel. L'API/InfluxDB exposent les décisions et consignes ; leur affichage et réglage dans le mobile restent dans la tâche 17. La vérification optique des lettres et l'étalonnage des lux restent à confirmer.

## Références

- [Exemples réseau UNO R4 WiFi](https://docs.arduino.cc/tutorials/uno-r4-wifi/wifi-examples/)
- [Client TLS officiel et certificats du firmware](https://github.com/arduino/ArduinoCore-renesas/blob/main/libraries/WiFiS3/examples/WiFiWebClientSSL/WiFiWebClientSSL.ino)
- [Manuel UNO R4 WiFi : broches, ADC et limites électriques](https://docs.arduino.cc/tutorials/uno-r4-wifi/cheat-sheet/)
- [Bibliothèque DHT Adafruit](https://github.com/adafruit/DHT-sensor-library)

## Diagnostic de détections PIR répétées — 27 novembre 2026

**État actuel : non résolu.** Le repos et le retour en absence ont été observés sur un test limité, mais les impulsions ont ensuite repris et un état frais `occupied=true` est confirmé par l’API. Ne pas considérer le réglage antihoraire comme une correction validée dans la durée.

Les messages USB et MQTT montrent des impulsions `motion=true` répétées. Chacune relance le délai d'absence, réglé par l'utilisateur à **60 secondes** : l'état « occupé » persiste donc tant que ces détections reviennent avant ce délai. La cause des déclenchements reste à identifier ; le délai d'absence n'a pas été raccourci pour les masquer.

Le firmware publie maintenant `adcRaw` dans `sensors/presence` et écrit `PIR transition raw=… uptimeMs=…` sur USB. Après la stabilisation initiale, il écrit également toutes les 5 s `PIR sample raw=… motion=… occupied=… uptimeMs=…`, même sans connexion Wi-Fi. Cela permet de distinguer un signal stable d'une absence de transmission. Pour `occupied`, −1 signifie inconnu, 0 libre, 1 occupé. La lecture ADC est signée ; les codes négatifs, supérieurs à 4095 ou entre les deux seuils sont ignorés. Une entrée invalide n'est pas convertie en absence. Les règles de péremption existantes continuent à s'appliquer.

### Essais matériels

- Le câble USB de remplacement a rétabli le port `/dev/ttyACM0`. L'accès Linux a été rétabli par ACL et le diagnostic a été téléversé avec succès. Les erreurs antérieures `broken pipe` / `No device found` ne bloquent plus ce relevé.
- La disposition visible sur la photo correspond à la [notice HC-SR501 Joy-IT](https://joy-it.net/files/files/Produkte/SEN-HC-SR501/SEN-HC-SR501_Anleitung_2024-04-16.pdf) : dans cette orientation, sensibilité près du cavalier jaune (vis du haut), durée de maintien sur la vis du bas. L'utilisateur a confirmé TIME au minimum et une réduction progressive de sensibilité, puis un redémarrage. Vérifier l'orientation et le sens pour une autre variante du module.
- Après stabilisation, le niveau bas mesuré est de 6 à 11 points ADC et le niveau haut d'environ 2 920 à 2 950 points sur 4 095. Le signal revient généralement au niveau bas après environ une seconde. Il s'agit donc de niveaux électriques hauts répétés, pas seulement d'un ancien état affiché par l'app.
- Un essai de qualification continue du niveau haut pendant 200 ms confirme que les impulsions persistent plus longtemps. Il n'a pas supprimé le phénomène ; ce délai bloquant expérimental a été retiré du programme normal.
- Pendant un essai local de 85 secondes avec les reconnexions réseau suspendues et un appel à `WiFi.end()`, 11 transitions hautes ont encore été observées. Cet essai n'a pas éliminé les déclenchements et ne suffit pas à établir une cause radio.

La version normale conserve la connexion Wi-Fi/MQTT et les automatismes. Les commandes USB expérimentales de coupure radio ont été retirées. La compilation avec le relevé périodique USB utilise 110 824 octets de programme et 8 880 octets de RAM. `task automation:test` valide notamment le retour en absence après une minute sans mouvement et la reprise d'occupation à une nouvelle détection.

Les réglages persistants de l'utilisateur sont préservés : révision 12, absence 60 s, priorité manuelle 300 s, confort 30 °C, éco 16 °C, LDR activée. La validation physique « mouvement volontaire puis absence » reste en attente tant que les impulsions répétées ne sont pas expliquées.

### Reprise avec dôme couvert

Les premiers relevés étaient inexploitables : aucun octet USB reçu et téléversement bloqué au reset (`broken pipe`). Le double RESET seul n'a pas suffi. Une coupure complète de l'alimentation USB a rétabli la communication. Le port recréé avait perdu l'ACL temporaire ; l'utilisateur a exécuté `task arduino:permissions`. La règle installée dans `/etc/udev/rules.d/99-smartroom-arduino.rules` attribue désormais l'accès uniquement à cette Arduino et à cet utilisateur. Le retour des mesures DHT/LDR et les téléversements ont été constatés après cette opération.

L'utilisateur a confirmé que le dôme restait entièrement couvert et immobile pendant les deux relevés suivants :

| Programme chargé | Observation pendant environ 125 s | Résultat |
| --- | --- | --- |
| SmartRoom normal, Wi-Fi en recherche de réseau | 6 transitions hautes, retours bas après environ 1–2 s ; ADC haut 2 947–2 949, bas 9–10 | Les détections répétées relancent les 60 s d'absence. |
| Diagnostic minimal, lecture A0 seule ; `WiFi.disconnect()` / `WiFi.end()` au démarrage, aucune reconnexion ; aucune lecture DHT/LDR, matrice non initialisée | 3 impulsions hautes d'environ 1,1 s ; ADC haut 2 934–2 938, bas 0–3 | Le phénomène persiste sans les autres fonctions de SmartRoom. |

Ces essais ne permettent pas d'attribuer une panne au module : il reste à vérifier visuellement l'occultation, le placement et le câblage, puis le réglage matériel de sensibilité. Aucun état « libre » n'a été forcé pour masquer les signaux.

Le diagnostic minimal a été retiré et **le programme SmartRoom normal a été rechargé avec succès** (110 672 octets envoyés). La dernière liaison Wi-Fi cherche toujours le partage de connexion ; le PC a aussi changé de réseau, alors que ses conteneurs utilisent encore l'ancienne IP LAN. La validation physique « mouvement volontaire puis absence », ainsi que la reprise complète de la liaison mobile, restent à réaliser.

### Comparaison des extrémités du réglage de sensibilité

Avec la vis près du cavalier jaune en butée dans le sens horaire, vue de face (réglage confirmé par l'utilisateur) et le dôme toujours couvert, le programme normal a enregistré **8 impulsions hautes en 130 s**, avec des retours bas après environ 1,1 s (une impulsion proche de 2 s pendant une tentative Wi-Fi). Aucun intervalle d'une minute sans nouveau signal haut n'a été observé. Ce réglage ne résout donc pas l'occupation persistante. Un essai de la même vis en butée dans le sens antihoraire a été demandé pour comparer les deux extrémités sur ce module, sans supposer le sens de sensibilité à partir d'une autre variante.

En butée **antihoraire**, vue de face, un relevé de 140 s du programme normal avec le dôme couvert n'a montré **aucune transition haute**. Les 21 relevés périodiques valides indiquent `motion=0`, ADC 9–11 ; après la stabilisation du démarrage et une minute sans mouvement, `occupied=0` a été confirmé sur 9 relevés. Ce résultat valide le repos dans ces conditions, sans encore valider la détection d'une main ni le fonctionnement dôme découvert avec Wi-Fi/MQTT reconnecté. Un test « découvrir, passer la main, recouvrir, attendre une minute » est prêt avec enregistrement USB continu.

### Validation locale après réglage antihoraire

Le test physique demandé a été enregistré sans interruption : l'utilisateur a découvert le dôme, passé la main pendant cinq secondes, puis recouvert le capteur. Avant ce geste, le signal est resté bas et la pièce libre pendant plus de trois minutes. Des impulsions hautes ont été enregistrées pendant la manipulation (`motion=true`, ADC proche de 2 950), avec passage en `occupied=1` et allumage du C de chauffage. Après le dernier retour bas, aucun nouveau mouvement n'a été relevé : le C s'est éteint après environ 60 s et le premier relevé périodique `occupied=0` est arrivé 60,6 s après le retour bas. L'état libre s'est maintenu sur les relevés suivants. Le réglage antihoraire, vu face à la tête de la vis près du cavalier jaune, est conservé ; le délai logiciel d'absence reste 60 s.

La détection et le retour en absence sont donc validés **localement, avec le dôme recouvert après le passage de la main**. L'essai avec dôme découvert dans la zone d'installation et la reconnexion Wi-Fi/MQTT restent à vérifier avant une validation complète dans l'application.

### Reprise des détections après le test local

L'utilisateur signale de nouveau une occupation continue, dôme toujours couvert. Une lecture fraîche de `/api/v1/automation` répond 200 avec `confirmed=true`, `occupied=true`, révision 12 et délai d'absence 60 s : il ne s'agit donc pas seulement d'un affichage ancien. Le relevé USB continu montre des détections après le retour libre (deux impulsions, nouveau retour libre, puis une série d'impulsions), puis la reconnexion Wi-Fi et MQTT. Les détections avaient repris avant la connexion effective ; cette chronologie ne suffit pas à attribuer leur cause au Wi-Fi. Un nouveau relevé USB confirme encore des impulsions d'environ une seconde avec ADC haut proche de 2 950 et bas proche de 10. La validation locale précédente ne prouve donc pas une correction durable.

Le programme normal reste chargé, sans forcer l'absence ni modifier les réglages de l'utilisateur. La prochaine vérification doit montrer le montage et la manière dont le dôme est occulté avant de poursuivre les réglages ou de conclure à un défaut du module.

L'utilisateur précise ensuite que le capteur est actuellement découvert. L'instant où il a retiré la couverture n'est pas connu : les impulsions ultérieures ne peuvent donc pas être qualifiées de faux déclenchements uniquement d'après ces relevés. L'état frais occupé reste confirmé et cohérent avec des mouvements détectés. Une nouvelle mesure contrôlée est préparée, avec consigne explicite de garder le dôme couvert jusqu'au signal de fin ; aucune nouvelle modification des potentiomètres ou des règles logicielles n'est effectuée.
