# SmartRoom — dossier de sécurité

Version du 15 décembre 2026. Ce dossier remplace la version du 26 novembre, qui décrivait l’ancienne installation (Wokwi et broker public). Les commandes d’exploitation sont dans [la procédure de sécurité](securite-18.md).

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

Seuls la passerelle, l’API et l’enrôlement sont joignables depuis le réseau, ainsi qu’Expo pendant le développement. Mosquitto n’a aucun port publié. InfluxDB n’est ouvert que sur le PC.

## 2. Quatre identités, quatre jeux de droits

| Identité | Peut publier | Peut recevoir |
| --- | --- | --- |
| `arduino-1` (objet) | Mesures, états, relevés | Commandes et réglages |
| `mobile-1` (app) | Commandes des équipements | Mesures et états |
| `api-1` | Réglages de l’automatisation | État et confirmation des réglages |
| `collector-1` | Accusés de réception de l’historique | Mesures et relevés |

**L’app et l’objet n’ont pas les mêmes droits.** L’Arduino ne peut pas se faire passer pour le téléphone et envoyer une commande : le test automatisé le vérifie. Aucun rôle ne peut s’abonner à tous les topics avec `#`.

Chaque appareil s’associe avec un code aléatoire de 32 octets, valable 10 minutes et une seule fois. Il reçoit ensuite des accès de 15 minutes, renouvelés automatiquement. Un accès révoqué ferme la connexion : la passerelle relit le registre toutes les 500 ms.

**Secrets.** Ils restent dans `infra/.env`, `.security/` et `config.local.h`, ignorés par Git. Le 15 décembre, les mots de passe et jetons actuels (InfluxDB, broker, Wi-Fi) ont été recherchés dans tout l’historique Git : aucun n’y figure. Sur l’iPhone, le jeton de renouvellement est dans le stockage sécurisé du système.

## 3. Transit : lab et production

Le mode lab (`task up:local`) évite d’installer un certificat sur le téléphone pendant les tests. Le mode sécurisé (`task up`) impose TLS partout.

| | Lab | Sécurisé, sur le PC | Production visée |
| --- | --- | --- | --- |
| Téléphone → services | HTTP et WS, en clair | HTTPS et WSS | HTTPS et WSS |
| Arduino → broker | MQTT TLS | MQTT TLS | MQTT TLS |
| Certificat | Aucun côté téléphone | Autorité privée à installer | Autorité publique |
| Code et jetons exigés | Oui | Oui | Oui |
| Hébergement | PC, réseau privé | PC | VPS avec domaine |
| État | En service | Services testés, iPhone à valider | À réaliser |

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

La suite `task security:test` complète ces essais dans une installation isolée : 8 tests unitaires et 4 scénarios réussis. Elle couvre les droits par topic, la rotation des accès, la révocation et l’expiration lorsque l’enrôlement est arrêté.

**Faiblesses trouvées**

| Constat | Gravité pour le projet | Suite prévue |
| --- | --- | --- |
| Le mode lab expose les jetons sur le Wi-Fi | Forte sur un réseau partagé | Réseau de confiance seulement, HTTPS public en production |
| `npm audit` de l’app : 1 alerte critique, 1 élevée, 8 modérées, 1 faible | À traiter : la critique (`cross-spawn`) concerne Windows et les outils Expo ; l’élevée (`ws`) touche aussi une dépendance de `mqtt` | Mettre à jour puis retester |
| Un accès physique à l’Arduino peut permettre d’extraire son jeton | Moyenne | Révocation ; composant sécurisé sur un produit réel |

API, collecteur et enrôlement : aucune alerte connue ce même jour. Ces essais ne remplacent pas un audit externe.

## 5. RGPD

L’occupation d’une pièce peut être une donnée personnelle dès qu’elle se rapporte à une personne identifiable. Un usage strictement domestique peut relever de l’exception de l’article 2, mais une démonstration impliquant d’autres personnes demande une analyse et leur information.

| Principe | Application dans SmartRoom | Preuve |
| --- | --- | --- |
| Information | Notice lisible avant l’association | Écran « Confidentialité et données » |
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
| Mises à jour logicielles | **Non couvert** | Mise à jour de l’Arduino par câble USB, pas d’OTA |
| Stockage sûr des secrets | Partiel | Stockage sécurisé sur iPhone, pas sur l’Arduino |
| Communications sûres | Partiel | TLS en mode sécurisé, HTTP côté téléphone en lab |
| Surface d’attaque réduite | Fait | Broker et base non exposés, conteneurs sans privilèges |
| Protection des données personnelles | Fait en mode sécurisé | Section 5 |
| Résistance aux pannes | Fait, à mesurer | Règles locales, file de 128 relevés, reconnexion |
| Suppression simple des données | Fait | Effacement depuis l’app |
| Validation des entrées | Fait | Formats, tailles et plages contrôlés |

## 7. Limites et priorités

1. **Passer sur un VPS** avec un domaine et un certificat public, puis valider le parcours HTTPS complet sur iPhone.
2. **Traiter les alertes de dépendances** et lancer l’audit à chaque modification du code.
3. **Prévoir des mises à jour à distance signées** pour l’objet : c’est l’écart le plus net avec la norme.
4. **Annoncer la déconnexion de l’objet** avec un message LWT, aujourd’hui absent ; l’app la déduit après 20 secondes sans mesure.

Le choix principal est assumé : des accès courts, révocables et séparés par rôle demandent plus de travail qu’un mot de passe partagé, mais un appareil compromis ne donne pas le contrôle de toute l’installation.
