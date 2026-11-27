# Expo, React Native et le hook `useRoom`

Retour au guide : [../README.md](../README.md)

## 1. En général

### React Native et Expo

**React** construit des interfaces à partir de composants ; **React Native** fait de même mais affiche de vrais éléments natifs (iOS, Android) au lieu de pages web : `View`, `Text`, `Switch`, `Pressable`. **Expo** est une boîte à outils par-dessus : serveur de développement (Metro), application **Expo Go** qui charge votre code en scannant un QR code, sans compiler d'application native.

Le projet utilise Expo ~58, React Native 0.88, React 19 et TypeScript (voir `mobile/package.json`).

### Les hooks

Un **hook** est une fonction qui donne à un composant une capacité :

- `useState` : une valeur qui, une fois modifiée, redessine l'écran.
- `useEffect` : du code exécuté après l'affichage (ouvrir une connexion, lancer un minuteur), avec une fonction de **nettoyage** au démontage.
- `useRef` : une valeur mutable qui **ne** redessine **pas** (utile pour un client MQTT ou des minuteurs).

Un **hook personnalisé** (`useRoom`) regroupe cette logique pour qu'elle soit partagée par plusieurs écrans.

### Une application qui parle à des objets

Une appli IoT doit gérer ce que ne gère pas une appli classique : connexion qui tombe, données qui deviennent vieilles, commandes dont on ignore si elles ont réussi. D'où l'importance d'afficher honnêtement l'état de la connexion et la **fraîcheur** des données.

## 2. Dans SmartRoom

### Organisation de `mobile/`

| Fichier | Rôle |
| --- | --- |
| `App.tsx` | cadre, en-tête « Pièce connectée », trois onglets |
| `src/useRoom.ts` | connexion MQTT, états reçus, commandes |
| `src/api.ts` | appels HTTP à l'API (voir [api-http.md](api-http.md)) |
| `src/config.ts` | variables `EXPO_PUBLIC_*` avec valeurs par défaut |
| `src/mqttOptions.ts` | options de connexion MQTT |
| `src/types.ts` | types, validation `validAutomation`, libellés des raisons |
| `src/RoomScreen.tsx` | onglet Pièce |
| `src/History.tsx` | onglet Activité (courbes et événements) |
| `src/SettingsScreen.tsx` | onglet Réglages |

Dans `App.tsx`, `useRoom()` est appelé **une seule fois** ; la connexion est passée aux écrans (`room`). Ainsi un seul client MQTT existe, quel que soit l'onglet affiché.

### Configuration

`mobile/src/config.ts` lit `EXPO_PUBLIC_MQTT_URL` (défaut `wss://broker.emqx.io:8084/mqtt`), `EXPO_PUBLIC_MQTT_TOPIC_PREFIX` (`smartroom/demo-7e4c918b`), `EXPO_PUBLIC_ROOM_ID` (`room-1`), `EXPO_PUBLIC_DEVICE_ID` (`esp32-1`). Les variables `EXPO_PUBLIC_*` sont **incluses dans le code client** : jamais de secret ici. `EXPO_PUBLIC_API_URL` donne l'adresse de l'API ; elle doit être celle du PC sur le réseau local, car `localhost` désignerait le téléphone.

### Comment `useRoom` gère MQTT

```mermaid
stateDiagram-v2
    [*] --> Connexion
    Connexion --> Abonnement: connect
    Abonnement --> Pret: SUBACK valide
    Abonnement --> Erreur: abonnement refusé
    Pret --> Reconnexion: close ou offline
    Erreur --> Reconnexion
    Reconnexion --> Connexion: nouvelle tentative (3 s)
    Pret --> Connexion: retour au premier plan
```

Étapes dans le code :

1. Un `useEffect` dépendant de `session` crée le client avec `mqtt.connect(mqttUrl, mqttOptions(...))`. Changer `session` (retour de l'appli au premier plan via `AppState`, ou bouton « Relancer la connexion ») force une nouvelle connexion.
2. À `connect`, il s'abonne en QoS 1 à `automation/state`, `sensors/room`, `sensors/presence`, `sensors/light`, `probe/ack` et à un topic local de test. `ready` ne passe à `true` qu'après un accusé d'abonnement sans code 128.
3. À chaque `message`, les messages **retenus sont ignorés**, le JSON est parsé, puis validé (`validAutomation`, plages de température/humidité/lux, `version`, `room`, `device`, `uptimeMs`). Un message invalide est jeté silencieusement.
4. Le nettoyage du `useEffect` retire les écouteurs et ferme le client.

### État de connexion et fraîcheur

Chaque donnée reçue est stockée dans un `Sample` : `{ value, receivedAt, epoch }`. `epoch` s'incrémente à chaque connexion. Un minuteur d'une seconde met à jour `now`. La fonction `fresh` considère une donnée comme fraîche si :

- `ready` est vrai (abonnement confirmé),
- son `epoch` est celui de la connexion actuelle,
- elle a moins de **20 secondes** (`now - receivedAt <= 20000`).

`live = fresh(automation)` : la pièce est « en direct » seulement si un `automation/state` récent est arrivé. La carte publie cet état toutes les 5 secondes, donc 20 s laissent de la marge. L'en-tête affiche donc trois états : « Pièce connectée » (`live`), « En attente de la carte » (broker joignable mais carte muette), « Reconnexion… ». Être connecté au broker ne prouve pas que la carte fonctionne : c'est tout l'intérêt de cette distinction.

### Commandes avec confirmation

`command(device, on)` refuse d'agir si `!live`. Sinon elle marque l'équipement « occupé », publie `{ "on": ... }` sur `led/set`, `lamp/small/set` ou `heating/set` (QoS 1, non retenu) et arme un délai de 10 s. L'interrupteur ne change pas « en vrai » à l'appui : quand un `automation/state` arrive avec la valeur voulue, le message devient « État confirmé par la carte » ; sinon « Pas de confirmation. Vérifiez la connexion de la carte. » En cas de déconnexion, les commandes en attente sont annulées avec un message explicite.

### Diagnostic

`test()` publie un identifiant unique sur `probe/ping` ; la carte renvoie le même contenu sur `probe/ack`. Seule une réponse portant **cet** identifiant valide le test (« Votre carte répond »). `test(true)` utilise un topic local pour vérifier seulement le service. Ces boutons sont dans Réglages, section Connexion.

### Les trois écrans

- **Pièce** (`RoomScreen.tsx`) : température et humidité, luminosité, présence (« Occupée », « Inoccupée », « À vérifier », « Inconnue »), deux lampes et le chauffage avec `Switch`, raison de la décision (`reasons`), bouton « Revenir en automatique », alerte de température à partir de 28 °C. Les valeurs périmées sont grisées plutôt que masquées.
- **Activité** (`History.tsx`) : appelle `/api/v1/history` pour `temperature`, `humidity`, `lux`, `setpoint` sur 1, 6 ou 24 h et trace une courbe SVG ; les trous de plus d'une minute coupent la ligne. L'onglet « événements » déduit des changements à partir de `lighting_reason`, `heating`, `occupied`, `mode`.
- **Réglages** (`SettingsScreen.tsx`) : lit la configuration par l'API, valide le formulaire côté client, envoie un `PATCH` avec la révision lue, puis n'affiche « appliqués par la carte » qu'après confirmation. Les durées sont saisies en minutes (converties en secondes).

Aucun accès à InfluxDB depuis l'appli : [api-http.md](api-http.md) explique pourquoi.

## À retenir

- Un hook personnalisé (`useRoom`) concentre MQTT et expose un état simple aux écrans.
- `ready` (abonné) et `live` (données de moins de 20 s) sont deux notions différentes.
- Une commande n'est « réussie » qu'après confirmation par un état reçu de la carte.
- Les `EXPO_PUBLIC_*` sont publics ; le mobile n'a ni jeton ni accès direct à la base.

## Glossaire

- **Expo Go** : application de test qui charge votre bundle JS.
- **Metro** : serveur de bundle de React Native.
- **Fast Refresh** : rechargement à chaud lors de l'édition du code.
- **SUBACK** : accusé d'abonnement MQTT.

Voir aussi : [MQTT](mqtt.md), [docker-compose.md](docker-compose.md) (service `mobile`).
