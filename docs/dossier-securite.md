> État historique de la tâche 14. L’installation Arduino actuelle est décrite dans [la tâche 18](securite-18.md), qui remplace les anciennes hypothèses de broker public.

# SmartRoom — dossier de sécurité

État du 26 novembre 2026. Source : [tâche 14](https://app.notion.com/p/410d8ec18af481baa415cbc00d4595fc) et [architecture du projet](https://app.notion.com/p/410d8ec18af4813fb4a6cf9a809b6f2a). Ce dossier décrit les contrôles observés dans le code et l'installation de démonstration. Le déroulé oral et les sept chapitres du module sont dans [la préparation de l'oral](preparation-oral.md).

## 1. Périmètre et données

Le démonstrateur commande deux LED d'un ESP32 simulé dans Wokwi et reçoit température et humidité d'un DHT22 simulé. Le téléphone utilise Expo Go ; le collecteur, l'API, InfluxDB, Expo/Metro et Mosquitto de diagnostic tournent dans Docker sur le PC. La liaison active avec Wokwi utilise EMQX public.

| Donnée | État actuel | Stockage et limites |
| --- | --- | --- |
| Température et humidité | Publiées environ toutes les 5 secondes simulées | Bucket InfluxDB `smartroom`, horodatage de réception du collecteur |
| Deux lampes | Commandes booléennes et états GPIO | États stockés ; pas de preuve optique d'allumage |
| Pièce et objet | Tags configurés `room` et `device` | Identifiants techniques, pas une identité authentifiée de l'ESP32 |
| Mouvement PIR et lux | Circuit et télémétrie ajoutés en tâche 15, simulation à valider | Séries `room_presence` et `room_light` ; l'occupation temporisée reste à développer |
| Chauffage et réglages | Non implémentés | Consignes simulées prévues, pas un chauffage physique |

## 2. Flux et frontières de confiance

```mermaid
flowchart LR
    W["ESP32 simulé / Wokwi"] <-->|"MQTT TLS 8883"| B["EMQX public"]
    M["Mobile / Expo Go"] <-->|"MQTT WSS 8084"| B
    B -->|"Abonnement WSS 8084"| C["Collecteur Docker"]
    C -->|"HTTP réseau Docker"| D[("InfluxDB")]
    M <-->|"HTTP LAN 3001"| A["API Docker"]
    A -->|"Lecture HTTP réseau Docker"| D
    E["Expo / Metro Docker"] -->|"Bundle de développement LAN 8081"| M
```

| Liaison / accès | Protection actuelle | Limite |
| --- | --- | --- |
| ESP32 → EMQX | `WiFiClientSecure`, CA DigiCert embarquée, attente d'une horloge NTP | Le certificat authentifie le serveur TLS ; il n'authentifie pas l'ESP32 auprès des autres clients |
| Mobile / collecteur → EMQX | URL WSS, contrôle TLS de la plateforme | Messages et topics publics ; pas d'ACL propre à la pièce |
| Téléphone → API | Port 3001 publié sur l'IPv4 choisie du PC | HTTP et absence d'authentification ; tout client pouvant joindre le service peut consulter l'historique |
| API / collecteur → InfluxDB | Réseau Docker, jeton exigé par InfluxDB | HTTP interne ; accès possible depuis un composant compromis ou le contrôle du daemon Docker |
| Interface InfluxDB | Publication sur `127.0.0.1:8086`, connexion utilisateur | Le PC et son compte utilisateur restent une frontière de sécurité |
| Expo / Metro | Publication LAN sur 8081, compte Expo requis par Expo Go sur iPhone | Serveur de développement et code client ; ne pas y placer de secret serveur |
| Mosquitto de diagnostic | TCP limité à `127.0.0.1:1883`, WS sur l'IP choisie:9001 | `allow_anonymous true`, sans TLS ; uniquement pour essais locaux |

La documentation [EMQX du broker public](https://www.emqx.com/en/mqtt/public-mqtt5-broker) précise que les messages sont visibles des autres utilisateurs. Le chiffrement TLS/WSS protège le transport jusqu'au broker, pas la confidentialité face aux autres abonnés. Le préfixe du projet réduit les collisions mais ne constitue ni un secret ni une autorisation.

Dans le firmware, la CA est un certificat public ; aucune clé privée n'est embarquée. Son expiration a été vérifiée au 10 novembre 2031, sans que cela garantisse la compatibilité permanente avec les futurs certificats du broker. Le code n'utilise pas `setInsecure`.

## 3. Secrets, comptes et permissions

| Élément | Emplacement | Précaution / dette actuelle |
| --- | --- | --- |
| Mot de passe et jeton InfluxDB | `infra/.env`, permissions 600 | Fichier ignoré par Git ; renouveler les valeurs si elles ont été partagées dans un support ou une capture |
| Jeton fourni à l'API et au collecteur | Variables d'environnement de leurs conteneurs | Même jeton initial administrateur, donc permissions trop larges |
| Variables `EXPO_PUBLIC_*` | Environnement Expo et bundle mobile | Seulement des adresses et le préfixe MQTT ; ces valeurs sont lisibles par le client |
| Session Expo | Volume Docker `expo-session`, sous `/home/node/.expo` | Contient une authentification ; ne pas inclure dans un export partagé |
| Données InfluxDB | Volumes Docker `influx-data` / `influx-config` du projet `smartroom-data` | Contiennent les données et la configuration ; protéger les sauvegardes et le poste |

Les images applicatives ne reçoivent pas les fichiers `.env` : ils sont exclus par `.dockerignore`. Les conteneurs Node utilisent l'utilisateur `node`. Le jeton n'est pas transmis à l'environnement Expo ; ce contrôle ne dispense pas de vérifier les exports et captures avant partage. Les personnes ayant accès au daemon Docker peuvent inspecter les variables des conteneurs.

Avant un déploiement durable, remplacer le jeton partagé par un jeton de lecture pour l'API et un jeton d'écriture pour le collecteur, limités au bucket. InfluxDB permet ces [permissions par bucket](https://docs.influxdata.com/influxdb/v2/reference/cli/influx/auth/create/). Conserver séparément le jeton d'administration. Modifier les variables d'initialisation d'un volume existant ne fait pas tourner les identifiants déjà créés : leur rotation nécessite une opération explicite dans InfluxDB puis une mise à jour des services.

## 4. Validation des messages et des états

- Le firmware exige un JSON avec un booléen `on` et limite la taille des commandes à 100 octets. Une commande fixe un état, ce qui évite de basculer deux fois une lampe en cas de doublon. Elle n'a cependant pas d'identifiant corrélé au retour d'état ni de date d'expiration.
- Le collecteur accepte seulement les topics et formats connus. Les lectures non finies ou hors plage DHT22 sont rejetées : température de −40 à 80 °C, humidité de 0 à 100 %. Les messages retained reçus à l'abonnement ne sont pas enregistrés comme de nouveaux événements.
- Le mobile attend un état correspondant pour une commande ; une publication MQTT seule n'affiche pas un succès. Le retour décrit la lecture GPIO et peut être imité sur le broker public. Les snapshots retained sont présentés comme des états mémorisés.
- Après environ 20 secondes sans mesure récente, le mobile affiche des données anciennes et une alerte température d'état inconnu. Une commande sans retour expire après 10 secondes. L'état « broker connecté » ne prouve pas que Wokwi fonctionne.
- L'API utilise des listes de métriques autorisées, restreint le format du nom de pièce et contrôle la plage de dates. La réponse d'historique est limitée aux 5 000 points les plus récents, avec un indicateur de limitation. Les erreurs InfluxDB deviennent une erreur HTTP 503 sans renvoyer leur détail au téléphone.
- Il n'existe pas encore d'authentification API, de contrôle par utilisateur, de limitation de débit, de signature des données MQTT ni d'autorisation de commande par objet. Le filtrage de format ne remplace aucun de ces contrôles.

Pour les futurs réglages, le contrat de la tâche 16 devra définir plages autorisées, version, origine et identifiant de commande. Il faudra conserver séparément l'état « enregistré » et « appliqué par l'objet », refuser les valeurs invalides et tester le redémarrage. Le mode manuel, sa durée, l'hystérésis et le repli sur capteur/horloge invalide restent à définir avant l'automatisation.

## 5. Risques résiduels et priorités

| Risque | Conséquence | Mesure prévue / état |
| --- | --- | --- |
| Broker public sans ACL privées | Lecture, falsification des mesures et commandes par un tiers | Priorité haute : Mosquitto privé joignable, TLS, identifiants distincts et ACL par objet ; non réalisé |
| API HTTP sans authentification sur le LAN | Lecture de l'historique et interception réseau | Priorité haute : authentification, autorisations par pièce et HTTPS avant exposition élargie |
| Jeton InfluxDB administrateur commun | Compromission d'un service donnant un accès trop large à la base | Séparer et limiter les jetons ; non réalisé |
| Futurs événements de présence | Déduction d'habitudes d'occupation | Minimisation, accès restreint et rétention distincte avant collecte réelle |
| Perte de messages ou de réseau | Trous dans l'historique, états périmés | Affichage de fraîcheur et reconnexion présents ; aucune récupération des mesures perdues pendant une coupure MQTT |
| Retours d'état sans corrélation de commande | Une mise à jour identique peut être prise pour le retour attendu | Versionner le contrat et corréler les réponses ; pas de garantie actuelle d'authenticité |
| Dépendances vulnérables | Surface d'attaque de l'outillage et du développement | Audit ci-dessous ; mises à jour Expo compatibles à vérifier et tester |
| Panne ou suppression du disque / volume | Perte de données et d'accès | Volumes persistants présents ; sauvegarde et restauration non encore validées |

Audit npm du 26 novembre 2026 sur les dépendances installées : API 0 alerte, collecteur 0, mobile 4 alertes modérées (`@expo/cli`, `@expo/fingerprint`, `glob`, `minimatch`). Des corrections sont annoncées par npm ; aucune mise à jour forcée du SDK n'a été appliquée dans cette tâche documentaire. Ce résultat est un instantané des avis connus, pas une garantie d'absence de vulnérabilité.

## 6. Présence, minimisation et conservation

La rétention du bucket actuel a été lue dans InfluxDB : `2592000` secondes, soit 30 jours. Elle concerne les mesures et états actuellement stockés. Le code de la tâche 15 raccorde désormais le mouvement brut et les lux à ce bucket pour des essais simulés ; voir [les nouveaux capteurs](capteurs-15.md). Cela ne vaut pas validation d'une collecte de présence réelle.

Proposition à valider pour l'extension : collecter un état d'occupation de la pièce plutôt qu'une identité de personne, ne pas ajouter de nom, d'image ou d'identifiant de téléphone et ne pas publier ces données sur un broker public. Préférer les changements d'état utiles au moteur à une trace détaillée des mouvements. Une absence de mouvement ne prouve pas une absence de personne : le délai de cinq minutes est une règle de démonstration, avec une limite pour une personne immobile.

Proposition de conservation : utiliser un stockage séparé pour les événements d'occupation, avec une durée courte à valider (par exemple 24 heures pour la recette), au lieu d'hériter automatiquement des 30 jours. Définir qui consulte ces événements, comment les supprimer et combien de temps les sauvegardes les conservent. Cette politique n'est pas encore appliquée ; aucun constat de conformité réglementaire n'est revendiqué.

## 7. Preuves, continuité et sortie de démonstration

Contrôles effectués le 26 novembre, sans afficher les secrets :

| Contrôle | Résultat |
| --- | --- |
| `git ls-files` ciblé sur `.env` / `.expo` | Aucun de ces fichiers sensibles suivi par Git |
| `git check-ignore` sur `infra/.env` et `mobile/.env` | Les deux fichiers sont ignorés |
| Permissions de `infra/.env` | 600 |
| Variable `INFLUX_TOKEN` dans le conteneur mobile | Absente |
| Requêtes d'historique valides / métrique ou pièce invalide | HTTP 200 / HTTP 400 |
| Rétention lue dans InfluxDB | 30 jours pour `smartroom` |
| Persistance et pipeline Docker | Voir [les preuves Docker](docker.md#vérification-du-26-novembre-2026) et [la recette](recette-13.md) |

`task down` conserve les volumes ; une suppression de volumes avec `down --volumes` est une opération distincte. Le comportement est documenté par [Docker](https://docs.docker.com/reference/cli/docker/compose/down). La persistance après un arrêt/reprise a été vérifiée, mais elle ne remplace pas une sauvegarde hors du PC.

Le moteur autonome sur ESP32 est l'architecture prévue : il doit continuer avec sa configuration valide lorsque l'application ou l'API est arrêtée. Ce moteur n'est pas encore implémenté ; ses politiques de repli et de démarrage ne sont pas validées. L'API et InfluxDB servent à l'historique et aux réglages, pas à décider de chaque commande automatique. Une consigne de 16 ou 20 °C ne doit jamais être présentée comme une variation instantanée de la température mesurée ; le chauffage reste simulé.

Avant une démonstration : utiliser des données simulées, vérifier le réseau, lancer `task up`, tester les commandes et préparer un relevé de preuve sans identifiants. Après : `task down` et retirer les accès temporaires éventuellement créés. Pour un usage réel, les priorités précédentes et la recette des tâches 15–17 restent nécessaires.
