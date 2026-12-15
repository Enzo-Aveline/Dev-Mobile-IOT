# SmartRoom — dossier de mise en production

Version du 15 décembre 2026. Responsable : Kevin Voisine. Application et carte : Enzo Aveline.

**État : le VPS existe, SmartRoom n’y est pas encore déployé.** Ce dossier dit quoi faire, dans quel ordre, et comment vérifier chaque étape. Il sépare ce qui est testé de ce qui reste à faire.

## 1. But

Une personne installe l’app, scanne un QR code, et pilote sa pièce depuis n’importe où. Elle n’installe ni certificat ni outil de développement.

| | Aujourd’hui | En production |
| --- | --- | --- |
| Application | Expo Go | App signée, par TestFlight |
| Services | Docker sur un PC allumé | Docker sur le VPS |
| Téléphone → services | En clair en mode lab | HTTPS et WSS, certificat public |
| Accès | Même réseau que le PC | Depuis Internet |
| Sauvegarde | Ponctuelle | Chaque jour, copiée ailleurs |

Si Internet ou le VPS tombe, la carte continue à décider seule. Elle garde environ 10 minutes de mesures.

## 2. Où nous en sommes

| Élément | État | Preuve ou manque |
| --- | --- | --- |
| Huit services en conteneurs | Fait | En service sur le PC |
| Comptes séparés, accès de 15 minutes, révocation | Fait | 10 tests et 7 scénarios réussis |
| Sauvegarde et restauration de la base | Testé sur le PC | 138 417 valeurs avant et après |
| Configuration de production (annexe) | Écrite | Syntaxe validée, jamais déployée |
| VPS | Disponible | Caractéristiques à relever, section 3 |
| Domaine | À confirmer | Nécessaire au certificat public |
| HTTPS sur l’iPhone | Non testé | Premier contrôle après le déploiement |
| App signée | À faire | Compte Apple et identifiant d’app manquants |
| Mise à jour de la carte à distance | Absente | Câble USB obligatoire |

## 3. Le VPS : à relever avant de commencer

**À remplir : toutes les lignes « À REMPLIR », ici et dans la section 12.** Lancer ces commandes sur le VPS, puis écrire la réponse après les deux-points. Ne jamais écrire de mot de passe ni de clé.

```bash
cat /etc/os-release                      # système et version
id -u; nproc; free -h; df -h /           # compte, processeur, mémoire, disque
docker --version; docker compose version
sudo ss -tlnp                            # ports déjà utilisés
```

| Point | Attendu | Relevé |
| --- | --- | --- |
| Hébergeur et pays | Union européenne de préférence | **À REMPLIR (espace client de l’hébergeur) :** |
| Système | Linux 64 bits encore maintenu | **À REMPLIR (ligne PRETTY_NAME) :** |
| Mémoire | 2 Go conseillés | **À REMPLIR (free -h, ligne Mem, colonne total) :** |
| Disque libre | 20 Go conseillés | **À REMPLIR (df -h, colonne Avail ou Dispo) :** |
| Ports 80, 443, 8443 et 8883 | Libres | **À REMPLIR (ss -tlnp : libres ou déjà pris) :** |
| Autres sites sur ce VPS | Aucun, ou un proxy à partager | **À REMPLIR (oui ou non, lesquels) :** |
| Compte de déploiement | Identifiant 1000, comme dans les conteneurs | **À REMPLIR (résultat de id -u) :** |

**D’où viennent ces tailles ?** Sur le PC, les services utiles en production occupent environ 300 Mo de mémoire au repos, sans Expo. La base occupe environ 35 Mo. Les valeurs conseillées sont une marge choisie par nous : elle sert surtout à construire les images.

## 4. Architecture cible

```mermaid
flowchart TB
  P[App iPhone] -->|HTTPS et WSS, port 443| C[Caddy<br/>certificat public]
  A[Arduino] -->|HTTPS 8443| E[Enrôlement]
  A -->|MQTT TLS 8883| G[Passerelle MQTT]
  C -->|/v1| E
  C -->|/mqtt| G
  C -->|/api| I[API]
  G --> B[Mosquitto]
  B --> G
  G --> K[Collecteur]
  K --> D[(InfluxDB)]
  I --> D
```

Le téléphone et la carte n’utilisent pas le même certificat :

| Client | Entrée | Certificat | Pourquoi |
| --- | --- | --- | --- |
| iPhone | Port 443, un seul domaine | Public, Let’s Encrypt | Rien à installer |
| Arduino | Ports 8443 et 8883 | Notre autorité privée | La carte la connaît déjà et ne dépend pas d’un changement d’autorité publique |

Caddy obtient et renouvelle le certificat seul, si le domaine pointe vers le VPS et si les ports 80 et 443 sont ouverts ([Caddy](https://caddyserver.com/docs/automatic-https)). Un certificat Let’s Encrypt classique dure 90 jours ([Let’s Encrypt](https://letsencrypt.org/docs/faq/)).

### Ports

| Port | Usage | Ouvert à Internet |
| --- | --- | --- |
| 22 | Administration SSH, par clé | Oui, limité à nos adresses si possible |
| 80 | Obtention du certificat, puis redirection | Oui |
| 443 | Application | Oui |
| 8443 | Association de la carte | Oui |
| 8883 | Mesures et commandes de la carte | Oui |
| 8086 | InfluxDB | **Non**, tunnel SSH seulement |
| 1883, 3443, 8081, 8884 | Broker, accès directs, Expo | **Non** |

**Piège Docker.** Un port publié par Docker passe avant les règles du pare-feu ufw ([Docker](https://docs.docker.com/engine/network/packet-filtering-firewalls/)). La protection est donc de ne pas publier les ports privés. Le pare-feu de l’hébergeur sert de deuxième barrière.

## 5. Adaptations du code avant le déploiement

Lancer la version actuelle telle quelle sur le VPS ouvrirait aussi Expo sur Internet. Ces points sont bloquants :

| # | Adaptation | Pourquoi | Qui |
| --- | --- | --- | --- |
| 1 | Ajouter Caddy et le fichier de production de l’annexe | Certificat public, ports privés fermés, Expo absent | Kevin |
| 2 | Annoncer au téléphone `https://DOMAINE` et `wss://DOMAINE/mqtt` | L’association donne aujourd’hui les ports 3443 et 8884 | Enzo |
| 3 | Mettre `https://DOMAINE` dans le QR code | Il contient aujourd’hui le port 8443 | Enzo |
| 4 | Transmettre la vraie adresse du client à l’enrôlement | Derrière Caddy, tous les téléphones partageraient la limite de 30 demandes par minute | Kevin |
| 5 | Ajouter une commande de lancement « production » | Éviter de démarrer le mauvais profil | Kevin |
| 6 | Relancer les services après un renouvellement des certificats privés | Ils lisent leur certificat au démarrage | Kevin |
| 7 | Ajouter l’identifiant d’app iOS et l’adresse du service | Nécessaires à la compilation signée | Enzo |

Terminé quand : les tests existants passent, et un essai sur le PC montre que seuls les ports prévus sont ouverts.

## 6. Déploiement pas à pas

### Étape 1 — Préparer le VPS

1. Mettre le système à jour et activer les mises à jour de sécurité automatiques.
2. Créer un compte de déploiement et installer nos deux clés SSH.
3. Garder une session ouverte, vérifier la connexion par clé dans une seconde, puis interdire le mot de passe et la connexion directe de `root`.
4. Régler le pare-feu de l’hébergeur selon le tableau des ports.
5. Installer Docker, Docker Compose, Git, Node.js 22, Python 3, OpenSSL et qrencode.

Terminé quand : la connexion par mot de passe est refusée.

### Étape 2 — Domaine

1. Créer un enregistrement A vers l’adresse du VPS. N’ajouter un enregistrement AAAA que si l’IPv6 fonctionne.
2. Vérifier avec `dig +short DOMAINE`.

Terminé quand : la réponse est l’adresse du VPS.

### Étape 3 — Installer le code

Utiliser une clé de dépôt GitHub en lecture seule, et une version étiquetée :

```bash
git clone --branch v1.0.0 ADRESSE_DU_DEPOT /opt/smartroom
```

Les secrets ne passent jamais par Git.

### Étape 4 — Sauvegarder et arrêter le PC

1. Sauvegarder la base avec la commande de la section 7.
2. Arrêter le PC avec `task down`. Les volumes sont conservés.
3. Copier les secrets par SSH :

```bash
tar -czf - .security infra/.env | \
  ssh deploy@DOMAINE 'umask 077; tar -xzf - -C /opt/smartroom'
```

**Ne jamais faire tourner le PC et le VPS en même temps.** Ils partagent les mêmes associations. Chaque renouvellement change le jeton : l’un des deux perdrait son accès.

### Étape 5 — Restaurer et démarrer

1. Régler `SECURITY_HOST` sur le domaine et régénérer les certificats privés.
2. Démarrer InfluxDB seul, l’initialiser avec un compte temporaire, puis lancer `influx restore --full`. Cette option remplace toutes les données et les jetons ([InfluxData](https://docs.influxdata.com/influxdb/v2/admin/backup-restore/restore/)).
3. Exécuter `task privacy:reconcile`, pour ne pas faire revenir des données effacées.
4. Démarrer les autres services avec le profil de production.

Terminé quand : tous les services sont sains et l’historique a le même nombre de valeurs.

### Étape 6 — Carte

1. Recompiler avec le domaine et le réseau Wi-Fi du lieu, puis téléverser par USB.
2. Créer un code `arduino-1` et l’envoyer par USB.

Terminé quand : une mesure arrive alors que la carte est sur un autre réseau que le VPS.

### Étape 7 — Application

| Action | À savoir |
| --- | --- |
| Compte développeur Apple | 99 dollars par an ([Apple](https://developer.apple.com/programs/)) |
| Compiler avec Expo | Les compilations iOS tournent sur des Mac hébergés : notre PC Linux suffit ([Expo](https://docs.expo.dev/build/introduction/)) |
| Envoyer à Apple | Possible depuis Linux ([Expo](https://docs.expo.dev/submit/ios/)) |
| Testeurs internes | Jusqu’à 100 membres de l’équipe |
| Testeurs externes | Jusqu’à 10 000, après une première validation par Apple ([Apple](https://developer.apple.com/testflight/)) |

Commencer par l’équipe. Associer ensuite le téléphone avec un nouveau QR code : cela déconnecte l’ancien.

Terminé quand : une personne installe l’app et allume une lampe en 4G ou 5G.

## 7. Sauvegardes

| Quoi | Fréquence | Conservation |
| --- | --- | --- |
| Base InfluxDB | Chaque nuit | 7 jours |
| `.security` et `infra/.env` | Chaque nuit et après une association | 7 jours |
| Code | À chaque version | Git |

Les 7 jours suivent notre règle de confidentialité. Une copie chiffrée part hors du VPS. La clé de chiffrement est gardée ailleurs, par deux personnes.

Commande de sauvegarde essayée sur notre installation, avec `INFLUX_TOKEN` déjà chargé depuis `infra/.env` :

```bash
docker exec -e INFLUX_TOKEN -e SSL_CERT_FILE=/trust/https-ca.pem \
  smartroom-data-influxdb-1 sh -c '
  influx backup --host https://localhost:8086 /tmp/b >/dev/null 2>&1 || exit 1
  tar -C /tmp/b -cf - .; rm -rf /tmp/b' > smartroom.tar
```

**Mesuré le 15 décembre.** Archive de 143 ko, restaurée dans un conteneur vide et sans réseau : 138 417 valeurs des deux côtés. L’essai ne couvre ni les secrets ni le VPS.

**Attention à la taille.** L’archive passe par un espace temporaire de 64 Mo. C’est large aujourd’hui, à surveiller ensuite.

Objectifs, pas encore vérifiés : perdre au plus 24 heures d’historique, et repartir en moins de 2 heures. Refaire une restauration complète chaque trimestre.

## 8. Mises à jour et retour arrière

1. Les tests passent sur GitHub.
2. Sauvegarder la base et les secrets.
3. Installer la nouvelle version étiquetée et relancer.
4. Faire les contrôles de la section 10.
5. En cas d’échec, revenir à l’étiquette précédente et relancer. Restaurer la base seulement si ses données sont abîmées.

Le déploiement reste manuel : un test réussi ne doit pas modifier seul une pièce réelle.

**Retour au PC.** Arrêter le VPS, reprendre sa dernière sauvegarde et ses secrets, relancer le PC, puis recompiler la carte avec l’adresse du PC. Les anciens secrets du PC ne suffisent plus, car les jetons ont changé.

## 9. Surveillance et pannes

| À surveiller | Alerte proposée | Premier geste |
| --- | --- | --- |
| `https://DOMAINE/health` depuis l’extérieur | 2 échecs de suite | État des services, puis journaux |
| Dernière mesure reçue | Plus de 5 minutes | Alimentation et Wi-Fi de la carte |
| Certificat public | Moins de 20 jours | Journaux de Caddy, port 80, domaine |
| Certificats privés | Moins de 20 jours | Régénérer et relancer les services |
| Disque | Plus de 80 % | Journaux, images Docker, sauvegardes |
| Sauvegarde | Aucune depuis 26 heures | Relancer et lire l’erreur |
| Connexions refusées | Hausse inhabituelle | Révoquer l’accès concerné |

Les certificats privés durent un an et ne sont renouvelés qu’à moins de 7 jours de la fin. Le contrôle doit donc tourner chaque jour, pas chaque mois.

**En cas d’accès volé :** révoquer l’appareil (`task security:revoke`), vérifier les journaux, changer les secrets touchés, réassocier, noter l’incident. Si des données personnelles ont fuité, évaluer l’obligation de prévenir la CNIL.

## 10. Recette de mise en service

Aucune ligne n’est encore validée sur le VPS.

| # | Contrôle | Résultat attendu |
| --- | --- | --- |
| 1 | Ouvrir `https://DOMAINE/health` sur l’iPhone, en 4G ou 5G | Réponse sans alerte de certificat |
| 2 | Scanner les ports depuis l’extérieur | Seuls 22, 80, 443, 8443 et 8883 répondent |
| 3 | Lire l’API sans jeton | Refus 401 |
| 4 | Se connecter au broker sans compte | Refus |
| 5 | Associer le téléphone, puis rejouer le QR code | Réussite, puis refus |
| 6 | Allumer une lampe depuis l’app | État confirmé par la carte |
| 7 | Mesurer 20 échanges | Médiane notée : les 81 ms actuelles sont locales |
| 8 | Débrancher la carte | « Carte hors ligne » en 15 secondes environ |
| 9 | Arrêter le broker 60 secondes | Aucun trou dans l’historique après reprise |
| 10 | Redémarrer le VPS | Tout repart seul |
| 11 | Restaurer une sauvegarde ailleurs | Même nombre de valeurs |
| 12 | Révoquer le téléphone | Commandes refusées |

## 11. Données personnelles

La présence dans une pièce révèle des habitudes. Avant d’ouvrir le service à d’autres personnes :

- ajouter l’hébergeur, le pays et les sauvegardes à la notice ;
- vérifier le contrat de sous-traitance de l’hébergeur ;
- réduire la conservation de la présence, aujourd’hui 30 jours ;
- vérifier que l’adresse de contact est bien lue ;
- fixer la durée des journaux, car ils contiennent des adresses IP.

## 12. Répartition et décisions

| Ordre | Lot | Responsable | Dépend de |
| --- | --- | --- | --- |
| 1 | Relevé et sécurité du VPS | Kevin | Accès au VPS |
| 2 | Domaine | Kevin | Choix du nom |
| 3 | Adaptations du code | Enzo et Kevin | Rien |
| 4 | Déploiement et restauration | Kevin | Lots 1 à 3 |
| 5 | Carte | Enzo | Lot 4 |
| 6 | App signée | Enzo | Lot 4 et compte Apple |
| 7 | Sauvegardes et alertes | Kevin | Lot 4 |
| 8 | Recette complète | Les deux | Tous |

**À décider :** nom du domaine, titulaire du compte Apple, lieu de la copie de sauvegarde, personne prévenue en cas de panne.

- **À REMPLIR** — nom du domaine, à mettre à la place de `DOMAINE` partout :
- **À REMPLIR** — titulaire du compte Apple :
- **À REMPLIR** — lieu de la copie de sauvegarde :
- **À REMPLIR** — personne prévenue en cas de panne :

| Coût | Montant connu |
| --- | --- |
| VPS | Déjà disponible. **À REMPLIR (prix par mois) :** |
| Domaine | **À REMPLIR (nom et prix par an) :** |
| Certificat | Gratuit |
| Compte Apple | 99 dollars par an |
| Copie de sauvegarde | **À REMPLIR (lieu et prix) :** |

## 13. Risques restants

| Risque | Effet | Réponse |
| --- | --- | --- |
| Pas de mise à jour à distance de la carte | Déplacement pour chaque correction | Mise à jour signée, avec retour à la version précédente |
| Un seul serveur | App et historique indisponibles pendant une panne | Accepté : la pièce reste autonome |
| Une pièce et un téléphone | Pas de service pour plusieurs foyers | Comptes et séparation des données avant d’ouvrir |
| Secrets de la carte accessibles avec un accès physique | Copie possible de son identité | Révocation, puis composant sécurisé |
| Autorité privée perdue | Carte à reprogrammer | Sauvegarde chiffrée de l’autorité |

## Annexe — configuration proposée

Syntaxe acceptée par Caddy 2.11.9 et Docker Compose. **Jamais déployée, et pas encore intégrée au projet.**

Fichier `infra/Caddyfile` :

```text
{$SMARTROOM_DOMAIN} {
  @mobile path /v1/*
  handle @mobile {
    reverse_proxy https://enrollment:8443 {
      transport http {
        tls_trust_pool file /trust/https-ca.pem
      }
    }
  }
  handle /mqtt {
    reverse_proxy https://secure-mqtt:8884 {
      transport http {
        tls_trust_pool file /trust/https-ca.pem
      }
    }
  }
  handle {
    reverse_proxy https://api:3001 {
      transport http {
        tls_trust_pool file /trust/https-ca.pem
      }
    }
  }
}
```

Fichier `compose.prod.yaml`, à ajouter après `compose.secure.yaml` :

```yaml
services:
  caddy:
    image: caddy:2
    restart: unless-stopped
    ports: ['80:80', '443:443']
    environment:
      SMARTROOM_DOMAIN: ${SECURITY_HOST}
    volumes:
      - ./infra/Caddyfile:/etc/caddy/Caddyfile:ro
      - ${SECURITY_DIR}/public:/trust:ro
      - caddy-data:/data
    networks: [app]
  api:
    ports: !reset []
  secure-mqtt:
    ports: !override ['8883:8883']
    environment:
      SECURITY_ALLOWED_ORIGINS: https://${SECURITY_HOST}
  mobile:
    profiles: [dev]
volumes:
  caddy-data:
```
