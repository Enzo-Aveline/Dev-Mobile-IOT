# SmartRoom — dossier de sécurité

Version du 17 décembre 2026. Ce dossier remplace la version du 26 novembre, qui décrivait l’ancienne installation (Wokwi et broker public). Les commandes d’exploitation sont dans [la documentation technique](documentation-technique.md#installation-et-commandes).

## 1. Ce que l’on protège

SmartRoom pilote deux lampes et un chauffage, représentés par la matrice d’une Arduino UNO R4 WiFi, et mesure température, humidité, luminosité et mouvement. Trois éléments ont de la valeur :

- **les données de présence**, qui révèlent les habitudes des occupants ;
- **les commandes**, qui ne doivent venir que d’un appareil autorisé ;
- **les secrets** : Wi-Fi, jetons, clés des certificats.

```mermaid
flowchart LR
  A["Arduino"] -->|"MQTT TLS"| G["Passerelle TLS"]
  M["iPhone"] -->|"WSS"| G
  G -->|"TLS + droits par topic"| B["Mosquitto"]
  B --> C["Collecteur"]
  C -->|"HTTPS, écriture"| I[("InfluxDB")]
  M -->|"HTTPS + jeton"| P["API"]
  P -->|"HTTPS, lecture"| I
  E["Enrôlement HTTPS"] -.->|"accès temporaires"| A
  E -.->|"accès temporaires"| M
```

Seuls la passerelle, l’API et l’enrôlement sont joignables depuis le réseau, ainsi qu’Expo pendant le développement. Mosquitto n’a aucun port publié. En développement, InfluxDB n’est ouvert que sur le PC. En production, le téléphone passe par Caddy, sur le port 443, et InfluxDB est joignable depuis Internet sur le port 8086, en HTTPS et avec authentification. Ce port est à fermer ou à restreindre.

## 2. Quatre identités, quatre jeux de droits

| Identité | Peut publier | Peut recevoir |
| --- | --- | --- |
| `arduino-1` (objet) | Mesures, états, relevés | Commandes et réglages |
| `mobile-1` (app) | Commandes des équipements | Mesures et états |
| `api-1` | Réglages de l’automatisation | État et confirmation des réglages |
| `collector-1` | Accusés de réception de l’historique | Mesures et relevés |

**L’app et l’objet n’ont pas les mêmes droits.** L’Arduino ne peut pas se faire passer pour le téléphone et envoyer une commande : le test automatisé le vérifie. Aucun rôle ne peut s’abonner à tous les topics avec `#`.

Chaque appareil s’associe avec un code aléatoire de 32 octets, valable 10 minutes et une seule fois. Le téléphone lit ce code dans un QR code. Il reçoit ensuite des accès de 15 minutes, renouvelés automatiquement ; sans renouvellement pendant 90 jours, l’association expire. Un accès révoqué ferme la connexion : la passerelle relit le registre toutes les 500 ms.

**Secrets.** Ils restent dans `infra/.env`, `.security/` et `config.local.h`, ignorés par Git. Le 15 décembre, les mots de passe et jetons actuels (InfluxDB, broker, Wi-Fi) ont été recherchés dans tout l’historique Git : aucun n’y figure. Sur l’iPhone, le jeton de renouvellement est dans le stockage sécurisé du système.

## 3. Transit : lab et production

Le mode lab (`task up:local`) évite d’installer un certificat sur le téléphone pendant les tests. Le mode sécurisé (`task up`) impose TLS partout.

| | Lab | Sécurisé, sur le PC | Production |
| --- | --- | --- | --- |
| Téléphone → services | HTTP et WS, en clair | HTTPS et WSS | HTTPS et WSS |
| Arduino → broker | MQTT TLS | MQTT TLS | MQTT TLS |
| Certificat | Aucun côté téléphone | Autorité privée à installer | Autorité publique (Let’s Encrypt) pour le téléphone, privée pour la carte |
| Code et jetons exigés | Oui | Oui | Oui |
| Hébergement | PC, réseau privé | PC | VPS avec domaine |
| État | Réservé aux tests | Services testés | En service depuis le 15 décembre |

**Démonstration.** La même requête, avec un jeton fictif, a été enregistrée au niveau du réseau dans les deux modes :

| Ce que voit un observateur | Lab (port 9081) | Sécurisé (port 3443) |
| --- | --- | --- |
| Jeton d’accès | **Visible** | Illisible |
| Adresse demandée | **Visible** | Illisible |
| Premiers octets | `GET /api` | `16 03 01` (négociation TLS) |

En lab, une personne sur le même Wi-Fi pourrait donc voler un jeton et agir pendant sa validité. Trois protections empêchent ce mode d’arriver en production : une commande séparée, un refus de démarrer sur une adresse non privée et un code désactivé dans l’app compilée.

## 4. Tests d’intrusion

Tests réalisés le 15 décembre 2026 sur notre propre installation, depuis le PC, en visant son adresse Wi-Fi.

| Attaque tentée | Résultat |
| --- | --- |
| Lire l’API sans jeton, puis avec un faux | Refusé (401) |
| Appeler l’API depuis un site web inconnu | Refusé (403) |
| Se connecter au broker en anonyme ou avec un faux mot de passe | Refusé (`Not authorized`) |
| Parler MQTT en clair sur le port sécurisé | Connexion fermée |
| Imposer l’ancien protocole TLS 1.1 | Connexion refusée |
| Deviner un code d’association en boucle | Bloqué (429) après 30 demandes par minute |
| Réutiliser un code déjà consommé | Refusé (401) |
| Envoyer 5 Ko à l’enrôlement | Refusé (413) |
| Joindre InfluxDB ou Mosquitto (1883) depuis le Wi-Fi | Ports fermés |

Le 17 décembre, le serveur de production a été contrôlé depuis Internet : API sans jeton refusée (401), broker sans identifiants refusé, ports 1883, 3443, 8081 et 8884 fermés, port 8086 d’InfluxDB ouvert.

La suite `task security:test` complète ces essais dans une installation isolée : 16 tests unitaires et 7 scénarios réussis. Elle couvre les droits par topic, l’origine de l’app, la perte de l’objet, la rotation des accès, la révocation et l’expiration lorsque l’enrôlement est arrêté.

Le broker journalise chaque connexion, déconnexion et abonnement avec l’identité et l’heure, sans mot de passe (`task broker:logs`).

**Faiblesses trouvées**

| Constat | Gravité pour le projet | Suite prévue |
| --- | --- | --- |
| Le mode lab expose les jetons sur le Wi-Fi | Forte sur un réseau partagé | Réseau de confiance seulement, HTTPS public en production |
| `npm audit` de l’app : 11 alertes, dont 1 critique et 1 élevée | Corrigée : il reste 6 alertes modérées, sans correctif compatible avec notre version d’Expo | Suivre les mises à jour d’Expo |
| La passerelle refusait l’app en HTTPS : son origine n’était pas autorisée | Corrigée et testée en installation isolée | Connexion utilisée avec l’iPhone en production le 16 décembre |
| Un accès physique à l’Arduino peut permettre d’extraire son jeton | Moyenne | Révocation ; composant sécurisé sur un produit réel |

API, collecteur et enrôlement : aucune alerte connue ce même jour. Ces essais ne remplacent pas un audit externe.

## 5. RGPD

L’occupation d’une pièce peut être une donnée personnelle dès qu’elle se rapporte à une personne identifiable. Un usage strictement domestique peut relever de l’exception de l’article 2, mais une démonstration impliquant d’autres personnes demande une analyse et leur information.

| Principe | Application dans SmartRoom | Preuve |
| --- | --- | --- |
| Information | Notice lisible avant l’association ; caméra demandée au moment du scan seulement | Écran « Confidentialité et données » |
| Minimisation | Ni nom, ni image, ni son ; mouvement seulement | Contrat des topics |
| Conservation limitée | Mesures 30 jours, sauvegardes 7 jours | Durée relue dans InfluxDB, service `backup-retention` |
| Accès et copie | Export des 30 derniers jours | Testé sur deux pages du bucket réel |
| Effacement | Suppression confirmée, anciens relevés bloqués ensuite | `scripts/test-privacy.cjs` |
| Opposition | Enregistrement suspendu, pilotage conservé | Même recette |

Les recettes de confidentialité datent du 27 novembre. Les 30 jours servent à comparer un mois de mesures ; cette durée serait à réduire pour la présence dans un produit réel. Références : [information des personnes](https://www.cnil.fr/fr/informer-les-personnes), [durées de conservation](https://www.cnil.fr/fr/passer-laction/les-durees-de-conservation-des-donnees).

## 6. Position par rapport à ETSI EN 303 645

Cette norme définit des exigences de base pour les objets connectés grand public. Il s’agit ici d’une auto-évaluation, pas d’une certification.

| Exigence | État | Justification |
| --- | --- | --- |
| Pas de mot de passe universel | Fait | Accès aléatoires, propres à chaque identité |
| Signalement des vulnérabilités | À faire | Contact existant, sans procédure publiée |
| Mises à jour logicielles | Partiel | OTA signée en place sur la carte et le serveur, installation complète à distance à constater |
| Stockage sûr des secrets | Partiel | Stockage sécurisé sur iPhone, pas sur l’Arduino |
| Communications sûres | Fait en production | TLS partout, HTTP côté téléphone seulement en lab |
| Surface d’attaque réduite | Partiel | Broker non exposé, conteneurs sans privilèges, mais InfluxDB joignable sur le port 8086 |
| Protection des données personnelles | Fait en mode sécurisé | Section 5 |
| Résistance aux pannes | Fait et mesuré | Broker coupé 60 s : 10 mesures sur 10 récupérées |
| Suppression simple des données | Fait | Effacement depuis l’app |
| Validation des entrées | Fait | Formats, tailles et plages contrôlés |

## 7. Limites et priorités

1. **Fermer ou restreindre le port 8086** d’InfluxDB sur le serveur de production.
2. **Garder l’intégration continue au vert** : tests et audit ont réussi sur GitHub le 17 décembre, avec `.github/workflows/ci.yml`. Le déploiement reste manuel.
3. **Prouver la mise à jour à distance signée** : elle est en place, mais l’installation complète d’une nouvelle version reste à constater sur la carte.
4. **Exploiter les journaux** : ils existent, mais personne n’est alerté en cas d’échec d’un contrôle ou de connexions refusées répétées.

Le choix principal est assumé : des accès courts, révocables et séparés par rôle demandent plus de travail qu’un mot de passe partagé, mais un appareil compromis ne donne pas le contrôle de toute l’installation.
