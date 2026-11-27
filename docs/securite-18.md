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

L’enrôlement remet une CA publique et des identifiants MQTT individuels. L’authentification client MQTT utilise un nom et un mot de passe sous TLS. Ce n’est pas un certificat client mTLS. Le mobile reçoit aussi un jeton HTTP. Les identifiants sont valables 15 minutes, renouvelés avant expiration. Le jeton de renouvellement tourne à chaque utilisation et expire après 7 jours sans renouvellement. Une association par identité est autorisée ; réassocier remplace l’ancienne.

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
5. Exécuter `task security:code -- mobile-1`, puis copier le contenu de `.security/outbox/mobile-1-code.txt` dans l’écran d’association. Ce fichier est privé, ne pas le mettre dans un dépôt ou une capture.

Le mobile conserve seulement l’hôte et le renouvellement dans Expo SecureStore. Le mot de passe MQTT et le jeton API restent en mémoire. Aucun secret n’est fourni dans une variable `EXPO_PUBLIC_*`. Une déconnexion/révocation rend les commandes indisponibles et invite à associer à nouveau le téléphone. « Dissocier ce téléphone » efface son stockage local ; pour supprimer aussi les accès serveur, utiliser la révocation ci-dessous.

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
