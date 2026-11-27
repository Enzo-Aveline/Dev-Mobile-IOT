# Tâche 17 — une application pour gérer la pièce

Source : [tâche 17 dans Notion](https://app.notion.com/p/410d8ec18af4818b84bdd9bdd9eff0a6). Refonte complète demandée le 26 novembre 2026. L'application utilise les vraies mesures et les décisions du moteur de la tâche 16 ; les réglages passent par l'API et sont confirmés par la carte.

## Utilisation

Démarrer avec `task up`, garder une seule source physique/Wokwi active, puis recharger Expo Go. `task qr` redonne le QR code si nécessaire. Aucun nouveau compte ni service extérieur n'est requis.

- **Pièce** : ambiance et température, occupation confirmée, humidité, luminosité, deux commandes de lampe, chauffage et consigne, raison du pilotage automatique. Les valeurs anciennes sont identifiées et les commandes sont désactivées sans état récent.
- **Activité** : courbes température/humidité/lumière/consigne sur 1, 6 ou 24 heures, minimum/maximum et dernières réceptions. Les coupures restent visibles. La vue Événements présente les états observés et changements enregistrés : lumière, chauffage, occupation, mode.
- **Réglages** : Confort/Éco, horaires du soir, seuil lumineux, mode avec/sans LDR, délai d'absence et durée de priorité manuelle. Les marges d'hystérésis sont dans les réglages avancés. La connexion et ses diagnostics restent accessibles en bas de cet écran.

Le dessin de pièce est une illustration vectorielle générique. Les deux lampes changent selon les états reçus. Les trois équipements correspondent à G/P/C sur la carte, sans estimation de consommation, surface ou économie inventée. Le chauffage reste simulé et les lux physiques estimés, à calibrer. L'alerte de température à 28 °C est conservée.

Aperçus contrôlés sur écran de 390 × 844 : [Pièce](images/task17-piece.png), [Activité](images/task17-activite.png), [Réglages](images/task17-reglages.png).

## États et commandes

`useRoom` conserve une seule session MQTT, réabonne explicitement après connexion et recrée la session au retour au premier plan. Les états de commande proviennent de `automation/state`, non retained, et restent récents vingt secondes. Une ancienne valeur d'une session précédente n'est pas présentée comme actuelle.

Les boutons des deux lampes et du chauffage publient sur les topics historiques, sans rétention. La commande reste en attente jusqu'à réception d'un nouvel état souhaité de la carte ; une simple publication n'affiche pas de succès. Après dix secondes sans confirmation, l'application signale l'incertitude. Ces topics historiques confirment un état observé, pas une causalité authentifiée entre une commande et la sortie.

Le bouton Retour automatique passe par l'API et attend un ACK corrélé. La priorité manuelle reste limitée dans le firmware, même si l'application est fermée. Les paramètres des réglages restent en mémoire dans l'écran lors d'un changement d'onglet ; ils ne sont pas enregistrés sur la carte avant Appliquer. Un brouillon doit être annulé avant relecture pour ne pas l'écraser implicitement.

## Passerelle API vers l'objet

| Route | Corps | Résultat |
| --- | --- | --- |
| `GET /api/v1/automation?room=room-1` | Aucun | Configuration et décisions, fraîchement demandées à la carte |
| `PATCH /api/v1/automation/settings?room=room-1` | `expectedRevision` et `settings` (patch) | Validation serveur, enregistrement par l'objet et application confirmée |
| `POST /api/v1/automation/mode?room=room-1` | `{"mode":"auto"}` ou `{"mode":"manual"}` | Mode confirmé par ACK et état cohérent |

Exemple de patch :

```json
{"expectedRevision":10,"settings":{"comfort":20.5,"eco":16}}
```

La révision est un exemple : utiliser celle de la dernière lecture. Le serveur valide les types, limites et clés autorisées, puis relit la configuration actuelle pour vérifier les relations entre paramètres. Il refuse une révision concurrente avant d'écrire. Les horaires sont des minutes locales et les délais des secondes ; le mobile présente HH:MM et minutes puis les convertit.

Une transaction MQTT utilise un identifiant unique, ignore les snapshots retained et ACK étrangers, vérifie pièce/appareil, révision et concordance des réglages retournés. Les transactions sont sérialisées, avec une file bornée, car le firmware possède un seul emplacement d'ACK. Le timeout est de douze secondes par échange MQTT ; un enregistrement nécessite une lecture puis un patch. Le mobile attend jusqu'à trente secondes.

Réponse 200 : `validated=true`, `confirmed=true`, `requestId`, `confirmedAt`, `state` et `configuration`. Une commande de mode peut ne pas retourner de configuration. Le succès n'est jamais fondé seulement sur le PUBACK du broker.

Erreurs : 400 pour saisie invalide, 409 pour conflit de révision, 413 pour corps trop long, 415 pour type autre que JSON, 422 pour refus de la carte, 429 si la file est pleine, 503 si le service est déconnecté et 504 sans confirmation. Une coupure après envoi laisse l'application de la commande **incertaine** : relire avant de réessayer. Aucun réessai automatique d'écriture n'est fait.

La passerelle est indépendante des requêtes InfluxDB : une panne de base n'empêche pas les réglages si MQTT et la carte répondent. La santé HTTP n'affirme pas la disponibilité de la carte ; la route de lecture fait un vrai aller-retour. Les noms internes et DNS du conteneur API suivent la configuration du collecteur. Aucun secret InfluxDB n'est exposé au mobile.

Le CORS autorise seulement les origines de prévisualisation explicites, définies par `API_ALLOWED_ORIGINS`, avec prévol PATCH/POST. L'API reste une API de démonstration sans authentification sur le réseau de test ; CORS n'est pas une authentification. Le broker public garde les limites de confiance documentées dans le dossier de sécurité.

## Vérifications exécutées

- Neuf tests API passent : contrat historique, fraîcheur, validation des réglages, ACK corrélé, rejet des snapshots/ACK étrangers, timeout sans succès, cohérence des révisions, conflit concurrent et origines web. Six tests collecteur restent valides.
- TypeScript passe ; export Android/Hermes de 745 modules, environ 2,4 Mo, et export web réussis.
- Prévisualisation réelle dans Chrome, 390 × 844, reliée à l'Arduino physique et à l'API/InfluxDB : aucune erreur JavaScript relevée sur les trois vues.
- Depuis l'interface : consigne 31 °C rejetée ; Confort 20 → 20,5 °C enregistré et confirmé sur la carte, puis restauré à 20 °C. À la fin de cette recette, révision 10 ; autres paramètres inchangés. Une lecture ultérieure a constaté une nouvelle révision 11 avec Confort 30 °C, après le retour utilisateur sur le téléphone ; ce réglage plus récent n’a pas été écrasé par les tests.
- Commande de la grande lampe confirmée ; retour automatique confirmé par API. Événements et vraies courbes chargés.
- Coupure réseau de la prévisualisation pendant 23 secondes : valeurs anciennes identifiées et commandes désactivées. Retour réseau : reprise automatique sans rechargement.
- Fermeture du navigateur de test : un nouveau GET de l'API confirme que la carte continue en automatique.

Ces essais vérifient le code partagé et la vraie chaîne de données sur un écran de taille téléphone. L'utilisateur a ensuite **confirmé l'affichage des trois nouveaux onglets dans Expo Go sur son téléphone**. Les gestes de la recette n'ont pas été observés directement sur ce téléphone ; les commandes/réglages ont été testés depuis la prévisualisation contre la vraie carte.

## Rejouer la recette

Sur le téléphone : recharger Expo Go ; vérifier valeurs/états récents ; commander chaque lampe ; vérifier la confirmation et le retour automatique ; modifier une consigne puis la rétablir ; ouvrir courbes/événements ; couper/rétablir le réseau ; fermer l'app et constater que la carte poursuit ses règles.

Tests locaux :

```bash
task test
docker compose --env-file infra/.env -f compose.yaml exec -T mobile npx expo export --platform android --output-dir /tmp/smartroom-android
```

Le test `scripts/check-mobile-ui.cjs` reproduit les interactions web avec Playwright et Chrome. Il **modifie réellement** la consigne Confort et la grande lampe, puis restaure la consigne et le mode automatique dans `finally`. Il est destiné à cette installation de démonstration (Confort initial 20 °C, Éco 16 °C), avec un seul objet actif. Renseigner `SMARTROOM_API_URL`, `SMARTROOM_PREVIEW_URL` et éventuellement `CHROME_BIN`, avec `playwright` dans `NODE_PATH`. Pour créer la prévisualisation :

```bash
docker compose --env-file infra/.env -f compose.yaml exec -T mobile npx expo export --platform web --output-dir /tmp/smartroom-web
docker compose --env-file infra/.env -f compose.yaml cp mobile:/tmp/smartroom-web /tmp/smartroom-preview
python3 -m http.server 8081 --bind 127.0.0.1 --directory /tmp/smartroom-preview
```

Le serveur local de prévisualisation sur 127.0.0.1 est distinct d'Expo publié sur l'IP du PC. L'origine `http://127.0.0.1:8081` est autorisée par l'API. Les artefacts de prévisualisation sont temporaires et ce serveur n'est pas nécessaire à l'application mobile.
