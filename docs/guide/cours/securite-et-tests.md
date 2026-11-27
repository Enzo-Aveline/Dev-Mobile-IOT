# Sécurité et tests

Retour au guide : [../README.md](../README.md)

## 1. En général

### Penser « sécurité » dans l'IoT

Un projet IoT multiplie les points d'entrée : la carte, le réseau Wi-Fi, le broker, l'API, la base, le téléphone. Quelques principes aident à raisonner :

- **Secret** : une information qui donne un accès (mot de passe, jeton). Ne jamais la mettre dans le code versionné, dans une image publique, ni dans une application distribuée.
- **Authentification** : prouver qui l'on est. **Autorisation** : ce qu'on a le droit de faire. Ce sont deux choses distinctes.
- **Chiffrement du transport (TLS)** : empêche d'écouter ou de modifier la communication en route. Il vérifie aussi l'identité du **serveur** grâce à un certificat signé par une autorité (CA). Il ne dit rien sur l'identité du **client**.
- **Validation des entrées** : ne jamais faire confiance à un message reçu ; vérifier type, plage, taille.
- **Moindre privilège** : chaque composant n'a que les droits nécessaires.
- **Défaut sûr** : en cas de doute, l'état le plus prudent.

### Pourquoi tester ?

Un test automatique rejoue une vérification en quelques secondes. Pour du matériel, c'est précieux : on ne peut pas toujours brancher la carte, et un bug dans une règle de chauffage coûte cher à découvrir en conditions réelles. Les tests protègent aussi contre les régressions lors d'une modification.

## 2. Sécurité dans SmartRoom

### Secrets

| Secret | Où il vit | Protection |
| --- | --- | --- |
| Mot de passe et jeton InfluxDB | `infra/.env` | généré par `scripts/dev.sh` (32 octets aléatoires), droits 600, ignoré par Git, exclu des images par `.dockerignore`, jamais envoyé au conteneur `mobile` |
| Wi-Fi de l'UNO | `hardware/uno-r4-smartroom/config.local.h` | ignoré par Git et par Docker ; `config.example.h` est le modèle |
| Session Expo | volume `expo-session` | à ne pas partager |

`mobile/.env.example` et les variables `EXPO_PUBLIC_*` ne contiennent que des adresses et un préfixe : tout ce qui est dans l'application est lisible. `.env.example` sert de modèle sans valeur réelle. `scripts/dev.sh` ne remplace jamais un identifiant déjà présent (sinon la base existante ne se déverrouillerait plus).

### Les frontières de confiance

```mermaid
flowchart LR
    Carte["Carte"] -- "TLS 8883" --> B(("EMQX public"))
    Mobile["Mobile"] -- "WSS 8084" --> B
    Coll["Collecteur"] -- "WSS" --> B
    Mobile -- "HTTP LAN, sans authentification" --> API["API"]
    API -- "HTTP interne + jeton" --> DB[("InfluxDB 127.0.0.1")]
    Coll -- "HTTP interne + jeton" --> DB
```

- **TLS** : la carte vérifie le certificat du broker avec une CA embarquée (pas de `setInsecure`) et attend l'heure NTP, nécessaire pour valider un certificat. Le mobile et le collecteur utilisent `wss://`. TLS protège le trajet jusqu'au broker, **pas** face aux autres abonnés du broker public.
- **Broker public EMQX** : tout le monde peut lire les topics et publier dessus. Les champs `room`/`device` sont des étiquettes, pas une identité. Le projet est donc une démonstration ; la cible prévue est un Mosquitto privé avec TLS, identifiants distincts et ACL, non réalisé.
- **API HTTP** : en clair et sans authentification, pour un réseau local de confiance. À corriger avant tout usage élargi.
- **Jeton InfluxDB** : actuellement le jeton administrateur est partagé par l'API et le collecteur. À remplacer par un jeton de lecture et un jeton d'écriture limités au bucket.
- **Mosquitto local** : `allow_anonymous true`, TCP limité à `127.0.0.1`, pour essais uniquement.

### Validation des entrées, couche par couche

| Couche | Ce qui est vérifié |
| --- | --- |
| Carte | commande de lampe : JSON avec `on` booléen, 100 octets maximum ; commandes d'automatisation : `version`, `requestId` (1 à 64 caractères sûrs), clés connues, 1024 octets maximum, réglages dans leurs bornes, révision |
| Collecteur | topic connu, pas de message retenu, version/pièce/appareil, plages (température -40 à 80, humidité 0 à 100, lux 0,1 à 100000) |
| API | métrique en liste blanche, pièce par expression régulière, dates ISO et plage maximale, taille et type du corps, origines CORS |
| Mobile | `validAutomation` sur chaque état reçu, formulaire validé avant envoi |

La même règle est vérifiée plusieurs fois, volontairement : chaque composant se protège sans présumer que l'autre l'a fait.

### Défaut sûr

Une donnée inconnue ou de plus de 20 s laisse les sorties automatiques à OFF ; les erreurs ne deviennent jamais des mesures à zéro ; un délai sans confirmation n'est jamais présenté comme un succès. Voir [automatisation-embarquee.md](automatisation-embarquee.md).

## 3. Stratégie de tests

```mermaid
flowchart TD
    A["Tests C++ du moteur (g++, sur le PC)"] --> B["Tests Node : node --test"]
    B --> C["Typecheck mobile : tsc --noEmit"]
    C --> D["Scripts de recette (carte et services réels)"]
```

| Niveau | Commande | Contenu |
| --- | --- | --- |
| Moteur C++ | `task automation:test` | `firmware/test/automation.cpp` : bornes 07:00 / 20:00, 180 et 200 lux, délai d'absence, priorité manuelle et son expiration, données manquantes, thermostat, heure de Paris, types et révisions, échec d'enregistrement, sens du pont LDR, saturation ADC. Compilé en `-Wall -Wextra -Werror`. Nécessite `arduino-cli` et ArduinoJson. |
| Collecteur | `npm test` dans `collector/` | `parse.test.js` : valeurs valides, rejet des retenus, JSON invalide, mauvaise version, étiquettes différentes, valeurs `null` sans zéro inventé |
| API | `npm test` dans `api/` | `server.test.js` (historique, fraîcheur, erreurs sans fuite de détails, séries) et `automation.test.js` (ACK corrélé, timeout, révision, validation, CORS) |
| Mobile | `npm run typecheck` | `tsc --noEmit` : cohérence des types |
| Tout dans Docker | `task test` | API, collecteur et typecheck, dans des conteneurs `run --rm --no-deps` |

Les tests Node utilisent le runner intégré `node:test` et `node:assert`, sans framework externe. L'API peut être testée sans InfluxDB ni MQTT : `createServer` reçoit une fonction `query` et `createAutomationBridge` un `connect` factice, injectés par le test (dépendances injectées).

### Scripts de recette (`scripts/`)

Ils vérifient le système réel, pas du code isolé :

- `check-mqtt.cjs` : échange TCP vers WS via un broker (diagnostic).
- `check-mobile-reconnect.cjs` : relance du client avec les vraies options MQTT de l'appli (`mqttOptions.ts`), pour vérifier le réabonnement.
- `check-automation-live.cjs` : scénarios jour/nuit, seuil de lumière, manuel, retour auto ; il restaure la configuration initiale même en cas d'échec.
- `check-mobile-ui.cjs` : parcours dans un navigateur piloté (Playwright) ; il change temporairement un réglage et une lampe puis les restaure.
- `sensors.cjs`, `led.cjs` : observation et commande manuelle.
- `task automation:status` / `auto` : lecture de l'état de la carte et retour automatique.

Attention : les scripts de recette modifient l'état d'une vraie carte. Ils ne remplacent pas les tests unitaires et leurs résultats sont des preuves de session, pas des garanties permanentes.

### Avant de livrer une modification

`task test`, puis `task automation:test` si le moteur change ; mettre à jour la documentation concernée. Ne jamais affirmer qu'une vérification a eu lieu si elle n'a pas été exécutée.

## À retenir

- Secrets dans `infra/.env` et `config.local.h`, jamais dans Git ni dans l'appli.
- TLS authentifie le serveur, pas le client ; le broker public n'est pas un lieu pour des données sensibles.
- Valider à chaque frontière ; défaut sûr quand une donnée manque.
- Pyramide : tests C++ du moteur, tests Node, typecheck, puis scripts de recette réels.

## Glossaire

- **CA** : autorité de certification.
- **ACL** : liste de contrôle d'accès (qui peut publier/s'abonner à quoi).
- **Régression** : bug qui réapparaît après une modification.
- **Injection de dépendance** : passer une dépendance (base, client MQTT) en paramètre pour la remplacer dans un test.

Voir aussi : [MQTT](mqtt.md), [API HTTP](api-http.md), [docker-compose.md](docker-compose.md).
