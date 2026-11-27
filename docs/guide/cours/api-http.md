# L'API HTTP : lecture de l'historique et passerelle des réglages

Retour au guide : [../README.md](../README.md)

## 1. En général

### Pourquoi une API entre l'appli et la base ?

Une **API HTTP** est un service qui expose des opérations sur des URL : `GET` pour lire, `POST`/`PATCH` pour modifier, avec des réponses JSON et des codes d'état (200 succès, 400 requête invalide, 403 interdit, 404 introuvable, 409 conflit, 503 service indisponible).

Placer une API devant une base de données a plusieurs bénéfices :

- **Secret** : le jeton d'accès à la base reste sur le serveur. Une appli mobile peut être décompilée ; tout ce qu'elle contient est lisible.
- **Contrôle** : on n'expose que des requêtes prévues, validées, bornées.
- **Stabilité** : l'appli ne dépend pas du langage de requête de la base.
- **Traduction** : l'API peut aussi relayer vers un autre protocole (ici MQTT).

### Vocabulaire

- **Endpoint** : une URL + une méthode.
- **Paramètres de requête** : `?metric=temperature&start=...`.
- **Validation** : refuser tout ce qui n'a pas la forme attendue, avant de l'utiliser.
- **Liste blanche (allowlist)** : n'accepter que des valeurs connues.
- **CORS** : règle des navigateurs qui n'autorisent une page web à appeler une autre origine que si le serveur l'accepte (en-tête `Access-Control-Allow-Origin`). Concerne la version web de l'appli, pas Expo Go.
- **Idempotence, concurrence optimiste** : voir la révision plus bas.

## 2. Dans SmartRoom

Code : `api/server.js` (HTTP et requêtes) et `api/automation.js` (passerelle MQTT). Écoute sur `API_HOST:API_PORT` (`0.0.0.0:3001` dans Compose, port publié sur l'IP du PC).

```mermaid
flowchart LR
    M["Mobile"] -- "GET /api/v1/history, /state" --> A["API"]
    A -- "requête Flux (jeton)" --> I[("InfluxDB")]
    M -- "PATCH settings / POST mode / GET automation" --> A
    A -- "MQTT : commande + attente de l'ACK" --> B(("Broker"))
    B <--> C["Carte"]
```

### Endpoints réels

| Méthode et chemin | Rôle |
| --- | --- |
| `GET /health` | `{"status":"ok"}` (healthcheck Docker) |
| `GET /api/v1/history?metric=&room=&start=&end=` | points de la série, du plus ancien au plus récent |
| `GET /api/v1/state?metric=&room=` | dernier point, âge, fraîcheur |
| `GET /api/v1/automation` | lit configuration et état en interrogeant la carte (`automation/get`) |
| `PATCH /api/v1/automation/settings` | corps `{expectedRevision, settings}` |
| `POST /api/v1/automation/mode` | corps `{mode: "auto" \| "manual"}` |

Le mobile ajoute toujours `?room=<roomId>` (`mobile/src/api.ts`).

### Historique : métriques autorisées

`series` dans `server.js` associe un nom de métrique à une mesure et un champ InfluxDB : `temperature` et `humidity` (`room_sensors`), `large` et `small` (`lamp_state`, champ `on`, tag `lamp`), `lux` et `light_valid` (`room_light`), `motion` (`room_presence`), et des champs de `room_automation` : `heating`, `setpoint`, `setpoint_valid`, `occupied`, `occupied_valid`, `mode`, `lighting_reason`, `heating_reason`, `clock_valid`, `config_revision`. Toute autre métrique reçoit un 400.

Réponse de `/history` : `{ metric, room, start, end, truncated, points: [{time, value, device}] }`. Limite de 5000 points (on en demande 5001 pour savoir si `truncated`).

### Fraîcheur dans `/state`

`freshness` vaut `recent` si le dernier point a au plus 20 000 ms, `stale` sinon, `unknown` s'il n'y a rien, et `unverified` pour les lampes : leur état ne change que sur commande, son âge ne prouve donc pas que la carte est connectée.

### Validation des entrées

- `metric` : liste blanche (ci-dessus).
- `room` : expression `^[a-zA-Z0-9_-]{1,64}$`. Le nom du bucket est validé de la même façon à la création du serveur. Ces contrôles évitent d'injecter du texte arbitraire dans la requête Flux.
- `start`/`end` : format ISO UTC strict ; début avant fin ; période maximale 30 jours ; fin pas plus d'une minute dans le futur. Défaut : 24 dernières heures.
- Corps JSON : `Content-Type: application/json` obligatoire (415 sinon), 4096 octets maximum (413), objet JSON requis (400).
- Erreurs InfluxDB : journalisées côté serveur, le client reçoit seulement 503 « History unavailable », sans détail interne.
- Toutes les réponses : `Cache-Control: no-store`.

### CORS

Si la requête porte un en-tête `Origin`, il doit figurer dans `API_ALLOWED_ORIGINS` (dans Compose : `http://IP_DU_PC:8081`, `http://localhost:8081`, `http://127.0.0.1:8081`), sinon 403. Les requêtes sans `Origin` (application native Expo Go) passent. Les `OPTIONS` répondent 204 avec les méthodes `GET, PATCH, POST, OPTIONS`.

### Passerelle des réglages : HTTP vers MQTT

L'API n'écrit pas les réglages : **la carte** les enregistre. L'API les valide, les transmet par MQTT et attend la confirmation.

```mermaid
sequenceDiagram
    participant M as Mobile
    participant A as API
    participant C as Carte
    M->>A: PATCH settings (expectedRevision=4, comfort=21)
    A->>A: valide le corps
    A->>C: automation/get, lit la révision actuelle
    A->>A: révision = 4 ? valeurs fusionnées valides ?
    A->>C: automation/config/set
    C->>A: automation/ack + state + config/state
    A->>A: ACK corrélé, révision, valeur appliquée
    A->>M: 200 {validated, confirmed, state, configuration}
```

Détails de `createAutomationBridge` :

- Un `requestId` unique (`api-<uuid>`) est généré ; seul l'ACK portant ce numéro compte. Les messages retenus et ceux d'autres demandeurs sont ignorés.
- Le succès exige : ACK `ok`, état cohérent (`validState`), configuration de même révision, et valeurs égales à celles demandées.
- **Une transaction à la fois** (la carte n'a qu'un emplacement d'ACK) ; au plus 8 en file, sinon 429 `busy`.
- Délai de 12 s : 504 `confirmation_timeout` avec un message qui précise que la commande a pu être appliquée et qu'il faut relire avant de réessayer. L'API ne prétend jamais un succès non confirmé.
- Conflit de révision : 409 `revision_conflict`. Refus de la carte : 422. Pas de connexion MQTT : 503.

Le mobile (`automationRequest`) refuse en plus toute réponse sans `confirmed` et `validated`.

### Pourquoi le mobile n'accède pas à InfluxDB directement

1. Le jeton InfluxDB est un secret ; un jeton dans l'appli serait lisible de tous. Le jeton n'est même pas transmis au conteneur `mobile`.
2. InfluxDB n'est publié que sur `127.0.0.1` : le téléphone ne peut pas l'atteindre.
3. L'API borne les requêtes (30 jours, 5000 points, métriques connues) ; un accès direct permettrait n'importe quelle requête.
4. Les réglages passent par une validation et un protocole de confirmation, pas par une écriture directe.

Limite actuelle, assumée : pas d'authentification sur l'API, HTTP non chiffré sur réseau local de confiance (voir [sécurité et tests](securite-et-tests.md)).

## À retenir

- L'API = garde-fou : lecture bornée de l'historique, relais validé des réglages.
- Entrées toujours validées (liste blanche, regex, bornes) avant d'entrer dans une requête.
- Réglages : révision attendue + ACK corrélé ; un délai dépassé n'est jamais présenté comme un succès.
- `/state` donne une fraîcheur ; `/history` donne la série.

## Glossaire

- **ACK** : accusé de réception renvoyé par la carte.
- **429** : trop de demandes en cours.
- **CORS** : politique d'origines autorisées pour les navigateurs.

Voir aussi : [InfluxDB et collecteur](influxdb-collecteur.md), [MQTT](mqtt.md), [automatisation embarquée](automatisation-embarquee.md).
