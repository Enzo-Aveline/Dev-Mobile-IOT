# SmartRoom — choix techniques et mesures

Version du 17 décembre 2026. Ce document sépare **ce que nous avons mesuré** de **ce qui vient d’une source**. Les fichiers de résultats sont dans `docs/preuves/`, les scripts dans `scripts/preuves/`.

## 1. L’essentiel

| Besoin | Choix | Résultat mesuré |
| --- | --- | --- |
| Une commande ne doit pas se perdre | QoS 1 pour les commandes | 100 commandes reçues sur 100 pendant une coupure, contre 74 en QoS 0 |
| L’historique ne doit pas avoir de trou | File sur la carte avec accusé de réception | Broker coupé 60 s : 10 mesures sur 10 récupérées |
| L’utilisateur doit savoir ce qui est en panne | Message de dernière volonté (LWT) | Carte débranchée : perte déclarée en 14,5 s |
| La réponse doit paraître immédiate | MQTT direct entre l’app et la carte | 81 ms de médiane aller-retour sur iPhone |

## 2. QoS 0 ou QoS 1 pour les commandes

**Mesuré.** Broker isolé, 100 commandes par essai, perte de 500 ms suivie d’une coupure, trois essais.

| | Reçues sur 100 | Doublons | Latence médiane sans coupure |
| --- | --- | --- | --- |
| QoS 0 | 74, 74, 74 | 0 | 0,34 ms |
| QoS 1 | 100, 100, 100 | 0 | 0,36 ms |

La latence est mesurée en boucle locale sur le PC : elle compare les deux niveaux, elle ne décrit pas le Wi-Fi.

**Décision.** Les commandes partent en QoS 1. Un doublon serait sans effet : le message dit « allumée », pas « change d’état ». La bibliothèque de la carte ne sait publier qu’en QoS 0 ; c’est pourquoi l’historique a son propre accusé de réception.

**Source.** La norme MQTT garantit une livraison « au plus une fois » en QoS 0 et « au moins une fois » en QoS 1 ([OASIS, MQTT 3.1.1](https://docs.oasis-open.org/mqtt/mqtt/v3.1.1/os/mqtt-v3.1.1-os.html)).

## 3. MQTT ou HTTP

**Mesuré.** 200 relevés identiques de 60 octets, en boucle locale. Octets comptés dans les deux sens, hors TCP/IP et TLS.

| | Octets par relevé | Temps médian |
| --- | --- | --- |
| MQTT QoS 1, connexion gardée | 82 (+ 33 à la connexion) | 1,71 ms |
| HTTP, connexion gardée | 368 | 0,79 ms |
| HTTP, connexion rouverte | 368 | 1,58 ms |

MQTT transporte environ 4,5 fois moins d’octets. **Il n’est pas plus rapide dans ce test.** Nous ne l’avons donc pas choisi pour la vitesse, mais parce que la carte et l’app reçoivent un message sans le demander sans cesse, et parce que le broker signale la perte d’un appareil.

**Décision.** MQTT pour le direct et les commandes. HTTPS pour l’historique, les réglages et l’association, où l’on pose une question et attend une réponse.

**Source.** Une étude de 2023 sur une autre carte (NodeMCU) mesure une puissance plus faible qu’en HTTP de 6,03 % en QoS 0 et 8,33 % en QoS 1 ([Sensors, 2023](https://pmc.ncbi.nlm.nih.gov/articles/PMC10224120/)). Nous n’avons pas mesuré la consommation de notre Arduino.

## 4. Résistance aux pannes

| Panne provoquée | Ce qui a été observé |
| --- | --- |
| Broker arrêté 60,1 s | Aucune mesure en base pendant la panne, 10 récupérées ensuite, la dernière environ 8 s après la relance. Écart maximal entre deux mesures : 7,8 s, pour 5 s en temps normal |
| Carte débranchée | Perte déclarée en 14,5 s, « Carte hors ligne » sur l’iPhone |
| Carte rebranchée | Reconnexion sans nouvelle association. Durée non mesurée |

La file contient 128 relevés, soit environ 10 minutes. Au-delà, les plus anciens sont perdus. Elle est en mémoire vive : une coupure de courant de la carte la vide.

**Réglage du keepalive.** La norme impose au broker de couper après 1,5 fois le délai annoncé. Avec 10 s, la limite est de 15 s. Un délai plus court signalerait les pannes plus vite, avec plus de messages et plus de risques de fausse alerte sur un Wi-Fi instable.

## 5. Temps de réponse ressenti

**Mesuré sur l’iPhone**, réseau local, mode lab, trajet complet app → broker → carte → broker → app.

| Mesure | Résultat |
| --- | --- |
| 20 échanges en QoS 1 | Médiane 81 ms, minimum 52 ms, maximum 229 ms |
| Lampe allumée et confirmée par la carte | 0,26 s, sur un seul essai |
| 20 échanges en QoS 0 | Médiane 109 ms, minimum 60 ms, maximum 312 ms |

Ces temps ne valent pas pour le serveur de production, en service depuis le 15 décembre : ils restent à mesurer avec lui.

QoS 0 n’a pas été plus rapide ici. Avec une seule série par niveau, à 20 minutes d’écart, l’écart peut venir du réseau : nous n’en tirons pas de classement.

**Batterie : estimation, pas une mesure.** Apple annonce 22 h de vidéo en streaming sur [iPhone 16 Pro](https://support.apple.com/en-us/121031) et 27 h sur [iPhone 17](https://www.apple.com/iphone-17/specs/), soit 3,7 à 4,5 % par heure. Nous supposons que l’app ouverte consomme entre une et deux fois autant. Le partage de connexion, qui consomme aussi, n’est pas compris. Ces valeurs restent à vérifier par un relevé réel de l’app seule. Observé sur nos captures du 15 décembre, partage de connexion actif : 71 % à 11 h 53, 69 % à 12 h 00, 64 % à 12 h 19 avec le téléphone en charge. Soit 7 points en 26 minutes. Ce n’est pas la consommation de l’app : le partage de connexion et les autres usages sont compris, et l’heure de début de la charge n’est pas connue.

| Usage | Par heure | En 30 min | Statut |
| --- | --- | --- | --- |
| Vidéo en streaming (repère) | 3,7 à 4,5 % | Environ 2 % | Calculé depuis Apple |
| App ouverte, écran allumé | 4 à 9 % | 2 à 5 % | Estimé |
| App en arrière-plan | Moins de 1 % | Moins de 0,5 % | Estimé : iOS suspend l’app |

| ![Mesure de latence](preuves/2026-12-15-latence-qos1.png) | ![Carte hors ligne](preuves/2026-12-15-app-carte-hors-ligne.png) |
| --- | --- |
| Mesure de latence sur l’iPhone, 15 décembre 2026 | Carte débranchée : l’app le signale |

## 6. Expo, Flutter ou natif

Nous n’avons pas écrit la même application trois fois. La colonne Expo vient de notre expérience. Les deux autres viennent de connaissances générales, sauf la performance, qui vient de la source citée.

| | Expo / React Native | Flutter | Natif iOS |
| --- | --- | --- | --- |
| Code iOS et Android | Un seul | Un seul | Deux |
| Langage | TypeScript, comme notre API | Dart, à apprendre | Swift, puis Kotlin |
| Essai sur iPhone depuis Linux | Oui, avec Expo Go | Mac nécessaire pour compiler | Mac nécessaire |
| Performance | Suffisante ici : 81 ms de médiane | Non mesurée par nous | Meilleure selon la source |

**Mesuré.** Le code JavaScript exporté pour iOS pèse 2,5 Mo. Ce n’est pas la taille de l’app installée.

**Source.** Un essai de thoughtbot conclut que le natif fait mieux que les deux autres, sans vainqueur net entre Flutter et React Native. Il date de 2018 : il donne une tendance, pas une valeur actuelle ([thoughtbot](https://thoughtbot.com/blog/examining-performance-differences-between-native-flutter-and-react-native-mobile-development)).

**Décision.** Expo, car notre app affiche des valeurs et envoie des commandes : son temps de réponse dépend surtout du réseau. Le natif deviendrait préférable pour du Bluetooth en arrière-plan ou un widget. **Limite :** Expo Go est un outil de développement, pas une distribution.

## 7. InfluxDB pour l’historique

| Critère | InfluxDB (choisi) | Base relationnelle |
| --- | --- | --- |
| Données datées toutes les 5 s | Prévu pour cela | Possible, avec index à gérer |
| Suppression après 30 jours | Réglage de la base | Tâche à écrire |
| Même mesure reçue deux fois | Remplacée si la date et l’identité sont les mêmes | Contrainte d’unicité à ajouter |
| Relations entre utilisateurs et pièces | Peu adapté | Meilleur choix |

Ce choix n’a pas fait l’objet d’un test comparatif. Avec plusieurs logements et comptes, une base relationnelle serait ajoutée pour les utilisateurs.

## 8. Accessibilité et usage hors ligne

**Contrastes.** Le niveau AA des règles WCAG demande au moins 4,5 pour un texte courant. Dans la première version, six couleurs sur huit ne l’atteignaient pas. Elles ont été corrigées. Dans l’interface refaite le 15 décembre, les 17 couples vérifiés passent, avec un minimum de 4,68. Le tableau montre la correction de la première version.

L’interface refaite suit quatre constats. L’état se voit tout de suite et se change en un geste ([Nielsen Norman Group](https://www.nngroup.com/articles/smart-device-best-practices/)) : une grande tuile par lampe. La couleur ne suffit pas seule ([Nielsen Norman Group](https://www.nngroup.com/articles/smart-device-best-practices/)) : nous ajoutons une icône et un texte. Les appareils sont regroupés par pièce ([Apple](https://www.apple.com/au/ios/home)) : l’écran principal dessine la pièce selon les capteurs. Des utilisateurs se plaignent d’automatismes inexpliqués ([Unstar](https://unstar.app/blog/apple-home-google-home-alexa-smartthings-home-assistant-smart-home-apps-ranked-2026), avis de 1 à 3 étoiles) : la raison de la décision est affichée. Limite : aucun utilisateur extérieur n’a testé cette interface.

| Texte | Avant | Après |
| --- | --- | --- |
| Secondaire sur le fond | 3,66 | 5,41 |
| Secondaire sur une carte | 4,03 | 5,96 |
| Badge d’avertissement | 3,61 | 5,34 |
| Message de connexion | 4,49 | 6,22 |
| Onglet inactif | 2,87 | 5,54 |
| Sous-titre de la pièce | 3,80 | 5,64 |

**Permission.** L’app demande une seule permission, la caméra, et seulement pour scanner le QR code. Un refus laisse la saisie manuelle.

**Hors ligne.** L’app garde le dernier état connu avec son heure et bloque les commandes. « Carte hors ligne » et « Service injoignable » sont deux messages différents. Le premier est validé sur iPhone ; l’affichage du dernier état sans réseau est codé mais **pas encore validé sur l’iPhone**.

## 9. Ce que nous n’avons pas testé

- Le temps de réponse et le partage de fichier sur l’iPhone avec le serveur de production.
- La consommation de batterie du téléphone seule (estimée en section 5 ; nos relevés comprennent le partage de connexion) et celle de la carte.
- VoiceOver et l’agrandissement du texte. Le plus petit texte fait 12 points.
- L’installation complète d’une mise à jour à distance de la carte : la fonction est en place, mais ce parcours n’a pas encore été constaté.
- La précision des lux : le capteur n’est pas étalonné.
