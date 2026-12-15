# Tâche 18 — Installation physique sécurisée

Périmètre demandé : Arduino UNO R4 WiFi, Mosquitto, collecteur, InfluxDB, API et mobile. Hébergement sur le PC, configuration déplaçable vers un VPS. Wokwi ne fait pas partie de cette installation.

## Chaîne et droits

```mermaid
flowchart LR
  A[Arduino] -->|MQTT TLS + accès appareil| G[Passerelle TLS]
  M[Mobile] -->|WSS + accès mobile| G
  G -->|TLS interne + ACL| B[Mosquitto]
  B -->|TLS via passerelle| C[Collecteur]
  C -->|HTTPS · écriture seule| I[InfluxDB]
  M -->|HTTPS + jeton| P[API]
  P -->|HTTPS · lecture seule| I
  E[Enrôlement HTTPS] -->|CA MQTT + identifiants temporaires| A
  E -->|Identifiants temporaires| M
```

L’enrôlement remet une CA publique et des identifiants MQTT individuels. L’authentification client MQTT utilise un nom et un mot de passe sous TLS. Ce n’est pas un certificat client mTLS. Le mobile reçoit aussi un jeton HTTP. Les identifiants sont valables 15 minutes, renouvelés avant expiration. Le jeton de renouvellement tourne à chaque utilisation et expire après 90 jours sans renouvellement. L’ancien reste accepté jusqu’à la confirmation du client (`/v1/confirm`), pour résister à une coupure réseau. Une association par identité est autorisée ; réassocier remplace l’ancienne.

Mosquitto Dynamic Security sépare appareil, mobile, API et collecteur. L’appareil publie les capteurs/états et reçoit les commandes ; le mobile reçoit les états et publie les commandes ; l’API gère les réglages ; le collecteur reçoit les mesures sans droit de commande. Pas d’abonnement global `#` pour ces rôles.

La passerelle TLS/WSS contrôle l’expiration et la révocation à partir d’un registre de condensats, y compris si le serveur d’enrôlement est arrêté. Le broker interne n’a aucun port publié. L’API vérifie le jeton, le rôle mobile et la pièce à chaque requête. Les erreurs d’authentification ne déclenchent aucun repli vers EMQX ou un accès anonyme.

Les clés des deux autorités restent dans `.security/ca/`, hors des montages des conteneurs. Chaque serveur ne monte que sa propre clé TLS. Les jetons InfluxDB sont montés séparément dans l’API et le collecteur. Le mot de passe administrateur et le jeton administrateur restent dans `infra/.env` pour l’installation et l’administration locale.

## Lancement et association

Prérequis : Docker, Compose récent avec `include`, Task, Node 22, OpenSSL et Python 3 sur le poste pour les outils d’installation. Les services tournent dans Docker. Arduino CLI est requis pour compiler et téléverser.

```bash
task up
task status
task restart
```

L’adresse du PC est détectée à chaque lancement. Pour choisir un hôte : `SECURITY_HOST=192.168.1.10 task up`. `SECURITY_HOST` est l’adresse annoncée dans les certificats et les réponses d’enrôlement ; `SECURITY_BIND` est l’IP d’écoute (par défaut l’IP de l’hôte, ou `0.0.0.0` pour un domaine). Après un changement d’adresse, recompiler l’Arduino et mettre à jour l’adresse d’association du téléphone.

La première migration sauvegarde InfluxDB dans `.security/backups/before-tls` et conserve les volumes `smartroom-data_influx-data` et `smartroom-data_influx-config`. Les conteneurs API/collecteur et le broker de diagnostic précédents sont arrêtés. Ne pas utiliser `compose.yaml up` pour l’installation courante : ce fichier conserve l’ancienne configuration pour l’amorçage et la consultation historique.

### Arduino

```bash
task arduino:smartroom:upload
task security:code -- arduino-1
task security:arduino:pair
```

La commande transmet le code privé par USB sans l’afficher. L’identifiant logique `esp32-1` est conservé pour relier les mesures physiques à l’historique existant ; il ne désigne plus un simulateur dans ce déploiement. Le code expire après 10 minutes et ne sert qu’une fois. `security.local.h` contient uniquement l’hôte HTTPS et sa CA publique ; le Wi-Fi reste dans `config.local.h`, ignoré par Git.

Le renouvellement est enregistré dans deux blocs EEPROM distincts de ceux des réglages d’automatisation. Un redémarrage réutilise l’association. Le secret EEPROM n’est pas protégé contre une extraction avec accès physique à la carte. Les sorties et les règles locales continuent sans connexion au serveur. Une révocation ou une réponse perdue pendant une rotation peut nécessiter une nouvelle association USB.

### iPhone

À la demande de l’utilisateur, la mise en service HTTPS et la validation du téléphone sont reportées au VPS. La procédure locale ci-dessous reste disponible si ce choix change. Le profil sécurisé n’autorise pas de repli HTTP/WS.

1. Depuis Safari, ouvrir `http://ADRESSE_PC:8081/smartroom.mobileconfig`. Ce téléchargement ne contient que la CA publique, aucun accès à la pièce.
2. Installer le profil « SmartRoom — HTTPS local » dans Réglages → Profil téléchargé. Vérifier son empreinte avec celle affichée par `task status` sur le PC.
3. Dans Général → Informations → Réglages des certificats, activer la confiance pour « SmartRoom HTTPS Root » ([procédure Apple](https://support.apple.com/en-ie/102390)).
4. Recharger l’app dans Expo Go. L’adresse est `https://ADRESSE_PC:8443`.
5. Exécuter `task pair`, puis scanner le QR code dans l’app. À défaut, copier le contenu de `.security/outbox/mobile-1-code.txt` dans l’écran d’association. Ce fichier est privé, ne pas le mettre dans un dépôt ou une capture.

Le mobile conserve seulement l’hôte et le renouvellement dans Expo SecureStore. Le mot de passe MQTT et le jeton API restent en mémoire. Aucun secret n’est fourni dans une variable `EXPO_PUBLIC_*`. Une déconnexion/révocation rend les commandes indisponibles et invite à associer à nouveau le téléphone. « Dissocier ce téléphone » efface son stockage local ; pour supprimer aussi les accès serveur, utiliser la révocation ci-dessous.

### Tests locaux sans certificat

`task up:local` remplace `task up` pour tester dans Expo Go sans installer la CA sur le téléphone. Un relais (`compose.local.yaml`, ports 9080 à 9082) reçoit l’app en HTTP/WS et transmet aux services en TLS vérifié. Le code à usage unique, les jetons et les droits restent exigés ; l’Arduino garde sa connexion TLS.

**Le trafic entre le téléphone et le PC n’est pas chiffré : à réserver à un réseau de confiance.** Trois protections évitent son usage en production : commande séparée, refus si l’adresse du PC n’est pas privée, et code mobile actif uniquement en développement (`__DEV__`). `task up` ferme ces ports et rétablit HTTPS. Changer de mode demande une nouvelle association du téléphone.

## Exploitation

```bash
task security:revoke -- mobile-1
task security:revoke -- arduino-1
task security:code -- mobile-1
task logs
task down
```

Pour réassocier un backend révoqué : arrêter ce service, créer un nouveau code `api-1` ou `collector-1`, supprimer uniquement son fichier `.security/clients/SERVICE/session.json`, puis redémarrer le service. Son jeton InfluxDB reste conservé. Une simple relance ne doit pas annuler une révocation.

InfluxDB est accessible uniquement sur le PC à `https://localhost:8086`. Installer la CA publique dans le navigateur utilisé ou l’importer explicitement ; ne pas désactiver la validation TLS. Ses identifiants administrateur restent dans `infra/.env`.

Ports publiés : 8443 (enrôlement HTTPS), 8883 (MQTT TLS), 8884 (WSS), 3443 (API HTTPS), 8081 (Expo de développement), et 8086 uniquement sur loopback. Aucun MQTT en clair ni API HTTP publiés dans le profil sécurisé.

## Vérification

```bash
task test
task security:test
```

Les tests isolés couvrent code unique/expiration/rejeu, rotation, révocation, vérification de CA, mots de passe erronés, ACL, WSS et expiration avec l’enrôlement arrêté. Les tests API vérifient HTTPS, absence de jeton, rôle incorrect, expiration, autre pièce et révocation.

`node enrollment/test/live-services.cjs` vérifie les services réels : historique existant, accès anonyme refusé et droits InfluxDB lecture/écriture séparés. **Cette recette réassocie puis révoque `mobile-1`** ; ne pas la lancer sur un téléphone déjà associé sans prévoir un nouveau code. Elle n’écrit aucune fausse mesure de capteur. Les mesures récentes de la carte constituent la validation finale du chemin physique.

### Résultats observés sur le PC

- Sept services Docker sains après `restart` ; la carte reprend ses publications automatiquement.
- Arduino réel → MQTT TLS → collecteur → InfluxDB HTTPS → API HTTPS validé pour température, humidité, luminosité, présence et mode ; mesures âgées de moins de 20 secondes.
- Configuration locale restaurée à la révision 12, sans effacement des réglages ; présence libre observée après la stabilisation du PIR.
- Renouvellement réel contrôlé avec une durée temporaire de 120 secondes : la carte renouvelle seule, reconnecte MQTT, puis reçoit la durée normale de 900 secondes. Le réglage normal du serveur est restauré.
- 7 tests unitaires d’enrôlement, 10 tests API et 6 tests collecteur réussis ; TypeScript et export Android réussis. Intégration TLS/WSS, ACL, rotation, révocation et expiration avec l’enrôlement arrêté réussie dans une pile Docker isolée.
- Mise en service du téléphone avec un certificat de confiance laissée en attente du VPS, conformément au choix utilisateur.

## Passage sur VPS

Déployer le dépôt et les volumes sauvegardés, puis renseigner un domaine stable avec `SECURITY_HOST` et l’adresse d’écoute avec `SECURITY_BIND`. Conserver et protéger les autorités existantes pour éviter une réinstallation de confiance ; transférer les secrets hors Git. Réémettre les certificats des services pour le domaine, recompiler le bootstrap Arduino et réassocier le téléphone au nouvel hôte. `task up` réutilise les autorités et renouvelle les certificats arrivant à moins de 7 jours de leur fin de validité ; prévoir cette commande dans l’exploitation.

Sur un VPS, utiliser un certificat HTTPS reconnu publiquement pour éviter le profil local iPhone, puis adapter le bootstrap Arduino à sa CA. Conserver le broker derrière sa passerelle et InfluxDB sur un accès privé/loopback. Déployer une application signée : Metro/Expo sur HTTP est un outil de développement, pas un hébergement de production. L’application et son code de développement ne sont pas protégés contre un attaquant contrôlant le PC ou le canal Metro. Aucun durcissement du système du VPS ni pare-feu du système hôte n’est réalisé par ces fichiers.

Sauvegarder les volumes InfluxDB ainsi que `.security/private`, `.security/broker`, les autorités et les associations clientes avec des permissions privées. La sauvegarde de migration est ponctuelle, ce n’est pas un plan de sauvegardes récurrentes.

Références : [Mosquitto Dynamic Security](https://mosquitto.org/documentation/dynamic-security/), [TLS InfluxDB](https://docs.influxdata.com/influxdb/v2/admin/security/enable-tls/), [WiFiS3](https://github.com/arduino/ArduinoCore-renesas/blob/main/libraries/WiFiS3/docs/api.md), [Expo SecureStore](https://docs.expo.dev/versions/latest/sdk/securestore/).

## Confidentialité et exercice des droits

Le 27 novembre 2026, le responsable a confirmé un usage personnel et une démonstration pour les cours. Il a choisi de conserver toutes les mesures pendant 30 jours, y compris la présence. La notice est maintenue dans `shared/privacy/notice.json`. Elle affiche Enzo Aveline et `enzo.aveline72@gmail.com` comme contact. Elle présente la finalité de pilotage et de vérification du projet, les catégories de données, leurs destinataires, leur hébergement, la conservation et les moyens d’exercer ses droits. Le téléphone peut la consulter avant son association, à partir de la copie intégrée à l’application. L’enrôlement et l’API exposent également la notice en HTTPS public.

Le caractère strictement personnel ou domestique peut relever de l’exception de l’article 2 du RGPD. Une présentation pédagogique comportant des données concernant d’autres personnes nécessite une analyse distincte. Avant une utilisation collective, le responsable doit préciser le cadre juridique approprié, informer les occupants et mettre à jour la notice. Une installation sur VPS demande aussi de renseigner l’hébergeur, sa localisation, les destinataires et les transferts éventuels. La conformité des usages futurs nécessite une validation du contexte, des responsabilités et des modalités de déploiement. [Cadre RGPD](https://www.cnil.fr/fr/reglement-europeen-protection-donnees), [information des personnes](https://www.cnil.fr/fr/informer-les-personnes).

### Contrôles dans l’application

La rubrique Confidentialité des réglages propose les actions suivantes.

- Suspendre l’enregistrement de l’historique de toute la pièce. Le direct et les automatismes locaux continuent. Les mesures reçues pendant la suspension sont écartées. À la reprise, le tampon antérieur de la carte est écarté afin de préserver ce choix. L’historique déjà enregistré reste consultable.
- Exporter l’historique disponible des 30 derniers jours dans un fichier NDJSON. La première ligne décrit le format, la notice, la pièce, la période et les réglages de confidentialité. Les lignes suivantes contiennent les dates, séries, champs, valeurs et identifiants techniques. Les valeurs sont encodées en chaînes pour préserver les types Flux hétérogènes. Le téléchargement parcourt des pages de 1 000 valeurs, sans la limitation à 5 000 points du graphique. La feuille de partage du téléphone permet d’enregistrer le fichier. Le fichier temporaire est supprimé au retour de cette feuille. Les copies sauvegardées ou partagées relèvent ensuite de leur détenteur.
- Effacer l’historique de toute la pièce jusqu’à l’heure de la demande. L’utilisateur saisit « EFFACER », puis confirme avec le bouton. Les nouvelles mesures sont conservées si l’enregistrement reste actif. Le bouton de dissociation reste une opération sur les accès locaux du téléphone.

Le PIR mesure le mouvement et l’occupation est une estimation. L’historique peut révéler des habitudes lorsqu’il est relié à un occupant. Les demandes d’accès, de copie complémentaire, de rectification d’une information erronée, de limitation ou d’opposition peuvent être adressées au contact indiqué. Le responsable vérifie l’identité par le canal associé, évalue la demande et répond dans le délai applicable. Pour une pièce partagée, l’effacement doit prendre en compte les droits des autres occupants. Un lien vers la CNIL figure dans la notice. [Exercice des droits](https://www.cnil.fr/fr/preparer-lexercice-des-droits-des-personnes).

### Écriture, suppression et reprise après panne

Les routes `/api/v1/privacy`, `/recording`, `/history` et `/export` exigent le rôle mobile et l’accès à la pièce. La notice publique est disponible sur `/api/v1/privacy/notice` et `/v1/privacy` pour l’enrôlement. L’API conserve son jeton InfluxDB de lecture seule. Elle transmet les demandes de suspension et d’effacement au collecteur par HTTPS interne, avec le jeton mobile qui est revérifié par le collecteur. Le port 3003 du collecteur est interne à Docker.

Les écritures et les changements de confidentialité utilisent une file séquentielle. L’effacement attend la fin d’une écriture déjà engagée. Le fichier privé `.security/privacy/state.json` enregistre la borne d’effacement avant la suppression InfluxDB. Un identifiant de demande empêche qu’une nouvelle tentative du même effacement supprime les données collectées depuis la première demande. Les relevés anciens de l’Arduino sont ensuite acquittés et écartés. Cela évite de recréer les données effacées lors d’un rejeu. En cas de panne de la base, la demande reste en attente, les anciennes mesures sont masquées par l’API et la suppression est réessayée. Le collecteur réapplique la borne d’effacement à son démarrage, ce qui couvre une restauration ancienne accompagnée de l’état de confidentialité courant.

Le journal de confidentialité conserve pendant 30 jours les dates et types d’opérations de suspension, reprise et effacement. Il reste dans le fichier privé, avec un maximum de 1 000 entrées. Les secrets d’association sont gérés séparément par l’enrôlement et leur expiration. Les journaux Docker sont bornés à deux fichiers de 5 Mo par service. Une capture manuelle du moniteur série ou un export partagé constitue une copie supplémentaire à gérer par son détenteur.

### Conservation et sauvegardes

La rétention effective du bucket `smartroom` a été relue dans InfluxDB et vaut 2 592 000 secondes, soit 30 jours. L’API masque aussi les données hors de cette période et le collecteur rejette les relectures trop anciennes. La suppression physique suit le cycle de maintenance d’InfluxDB. Les 30 jours correspondent au choix du responsable pour comparer un mois de mesures et diagnostiquer le projet. Cette justification devra être revue si les finalités changent. [Durées de conservation](https://www.cnil.fr/fr/passer-laction/les-durees-de-conservation-des-donnees).

La durée des sauvegardes gérées est fixée à 7 jours. Le huitième service Docker, `backup-retention`, contrôle chaque heure `.security/backups/` et supprime les répertoires de sauvegarde expirés. Il fonctionne sans réseau. Les copies restent privées et séparées de l’API. Une demande d’effacement est appliquée à la base active immédiatement après confirmation InfluxDB et à une restauration grâce à la borne persistante. Les snapshots expirent ensuite selon leur propre cycle. Les sauvegardes externes créées manuellement doivent suivre la même procédure et la même expiration.

Pour restaurer, arrêter l’API et le collecteur, conserver le fichier `.security/privacy/state.json` courant à part de la sauvegarde restaurée, restaurer InfluxDB, puis exécuter `task privacy:reconcile` avec InfluxDB démarré. Cette commande réapplique les effacements et la limite de conservation avant de remettre les accès en service. Relancer ensuite l’installation avec `task up`. Le fichier de confidentialité courant doit accompagner toute migration vers le VPS.

### Validation

La recette `NODE_PATH="$PWD/collector/node_modules" node scripts/test-privacy.cjs` crée un bucket temporaire et des jetons temporaires, puis les supprime dans son bloc de nettoyage. Elle vérifie par HTTPS l’authentification, l’export de valeurs réelles, la suspension, la reprise, le rejet d’un rejeu pendant la suspension, la confirmation d’effacement, la suppression effective dans InfluxDB avec le jeton d’écriture du collecteur, le rejet d’un rejeu après effacement et la reprise des nouvelles mesures. Elle conserve les associations et l’historique de la pièce utilisée normalement.

Les tests unitaires couvrent les écritures concurrentes avec un effacement, la persistance d’une demande interrompue, les bornes de conservation, les curseurs d’export, les droits API et l’expiration des sauvegardes. Le contrôle TypeScript et la compilation Android vérifient l’intégration de l’écran et du partage de fichier. Le fonctionnement natif de la feuille de partage sur l’iPhone reste à vérifier une fois sa connexion HTTPS mise en service.
