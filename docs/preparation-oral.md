# SmartRoom — préparation de l'oral

Version du 26 novembre 2026. Ce plan reprend les sept chapitres de [l'architecture Notion](https://app.notion.com/p/410d8ec18af4813fb4a6cf9a809b6f2a). L'ordre ci-dessous est proposé ; aucune durée ni attribution de chapitre n'est imposée ici. La [tâche 14](https://app.notion.com/p/410d8ec18af481baa415cbc00d4595fc) reste en cours tant que les preuves et la démonstration complète ne sont pas finalisées.

## Chapitre 1 — Mobile

**À expliquer.** SmartRoom permet de consulter une pièce et de commander deux lampes depuis un téléphone. L'application utilise React Native, Expo et TypeScript. Expo Go sert à tester sur un appareil réel ; le code et Metro restent sur le PC, maintenant dans Docker.

**À montrer.** Tableau de bord : deux lampes, température en °C, humidité en %, alerte et historique. Expliquer les états inconnus et anciens. Sur iPhone, Expo Go et Expo CLI dans Docker doivent être connectés au même compte : utiliser `task expo:login`.

**Limite à annoncer.** Le circuit et la télémétrie PIR/LDR ont été ajoutés dans la tâche 15 ; la démonstration dans Wokwi reste à valider. Le PIR indique un mouvement, pas une occupation confirmée. L'interface de réglages automatiques reste à développer.

## Chapitre 2 — Dialogue avec l'objet

**À expliquer.** MQTT sépare publication et abonnement : le téléphone envoie une commande, l'ESP32 applique le booléen sur le GPIO puis publie son état. Le DHT22 est envoyé toutes les cinq secondes de temps simulé. Les topics historiques de la grande lampe sont conservés.

| Fonction | Suffixe sous le préfixe commun | Exemple |
| --- | --- | --- |
| Grande lampe | `led/set`, `led/state` | `{"on":true}` |
| Petite lampe | `lamp/small/set`, `lamp/small/state` | `{"on":false}` |
| DHT22 | `sensors/room` | `{"temperature":22.5,"humidity":48}` |
| PIR et LDR | `sensors/presence`, `sensors/light` | Métadonnées version 1 + `motion` ou `lux` / `valid` ; voir [le contrat](capteurs-15.md) |
| Diagnostic | `probe/ping`, `probe/ack` | Identifiant unique renvoyé par l'ESP32 |

**À montrer.** Allumer puis éteindre chaque lampe et observer Wokwi et le retour mobile. Un état correspond à un GPIO, pas à un capteur optique ; le retour des lampes n'est pas encore corrélé à un identifiant de commande. La confirmation du diagnostic ping ne prouve pas le fonctionnement d'une règle automatique.

## Chapitre 3 — Passerelles

**À expliquer.** Le broker EMQX public relaie actuellement les messages. Mosquitto est disponible dans Docker pour les diagnostics locaux ; sa présence ne signifie pas que Wokwi y est raccordé. Le collecteur transforme les messages MQTT validés en points InfluxDB. L'API fournit un accès HTTP à l'historique, sans envoyer le jeton de la base au téléphone.

```mermaid
flowchart LR
    M["Mobile"] <-->|"MQTT WSS"| B["EMQX public"]
    W["Wokwi / ESP32"] <-->|"MQTT TLS"| B
    B --> C["Collecteur"] --> D[("InfluxDB")]
    M <-->|"Historique HTTP"| A["API"]
    A --> D
```

**À montrer.** `task status`, puis une lecture d'historique depuis l'application. Le direct passe par MQTT et l'historique par l'API : arrêter l'API ne doit pas couper les commandes MQTT.

## Chapitre 4 — Données capteur

**À expliquer.** Le DHT22 produit température et humidité. Le firmware et le collecteur rejettent les données hors plage. InfluxDB stocke les points avec les tags pièce et objet et la date de réception par le collecteur. La rétention actuelle est de 30 jours ; les points perdus pendant une coupure MQTT ne sont pas inventés ensuite.

**À montrer.** Modifier une valeur dans Wokwi, comparer le message série, la mesure mobile puis un nouveau point de l'historique. Distinguer le dernier point d'une moyenne affichée par InfluxDB. Dans InfluxDB, le champ `on` des lampes est booléen : choisir `last` ou les données brutes, pas `mean`.

**Limite à annoncer.** Les labels `room` et `device` sont configurés côté collecteur et ne prouvent pas l'identité de l'émetteur. La cadence est en temps simulé ; la latence réseau n'est pas garantie inférieure à trois secondes sans mesure spécifique.

## Chapitre 5 — Interface et terrain

**À expliquer.** Le mobile utilise des états reçus, affiche l'attente ou l'erreur, puis signale les données anciennes après environ 20 secondes. Une commande sans retour expire après 10 secondes. Le graphique propose 1 h, 6 h et 24 h et demande une actualisation explicite.

**À montrer.** Passer la température au-dessus de 28 °C puis en dessous ; observer l'alerte puis le retour normal. Arrêter Wokwi et montrer « Données anciennes », puis relancer et vérifier la reprise. Une connexion au broker peut rester établie pendant l'arrêt de Wokwi.

**Preuve et limite.** Le défaut de faux « Abonnement refusé » a été reproduit et corrigé ; les tests MQTT.js de reprise ont passé avec un broker local et EMQX. Le nouveau cycle sur le téléphone reste à confirmer dans [la recette 13](recette-13.md).

## Chapitre 6 — Sécurité

**À expliquer.** Le [dossier sécurité](dossier-securite.md) distingue chiffrement de transport, authentification et autorisation. Le firmware utilise une CA et le mobile/collecteur WSS ; EMQX public permet néanmoins à d'autres utilisateurs de voir les messages. Le préfixe MQTT n'est pas un mot de passe.

**À montrer.** Présenter le schéma des flux et la matrice de risques, sans ouvrir `infra/.env`, le stockage de session Expo ou un écran contenant un jeton. Montrer les noms de variables dans `infra/.env.example` et l'exclusion des secrets dans `.gitignore` / `.dockerignore`.

**Limites à annoncer.** API de démonstration HTTP sans authentification ; jeton InfluxDB administrateur commun à remplacer par des jetons limités ; quatre alertes npm modérées dans l'arbre mobile. La présence future permettrait de déduire l'occupation : minimisation et rétention distincte devront être validées avant collecte réelle.

## Chapitre 7 — Observer et déployer

**À expliquer.** `task up` construit et lance les services, attend leurs contrôles de santé puis affiche le QR code. `task logs` montre les journaux ; `task restart` relance l'ensemble en conservant les volumes. L'état de santé du collecteur atteste son abonnement MQTT, pas une mesure récente de Wokwi. L'API `/health` atteste son serveur HTTP, pas à elle seule un accès réussi à la base.

**À montrer.** `task status`, une erreur puis une reprise contrôlée de l'API avec `task api:stop` et `task api:start`. Après chaque essai, rétablir les services. Les tests API/collecteur et TypeScript se lancent avec `task test`.

**Perspective à expliquer.** Après validation du circuit PIR/LDR de la tâche 15, les tâches 16–17 doivent ajouter le moteur automatique autonome sur ESP32, puis les réglages mobiles. Les règles prévues sont : présence → consigne 20 °C ; après cinq minutes sans détection → 16 °C et deux lampes éteintes ; si présence et moins de 200 lux, grande lampe le jour et petite entre 20 h et 7 h Europe/Paris. Ce chauffage est simulé et la consigne est distincte de la température mesurée. Ces règles et leurs replis ne sont pas encore implémentés.

## Démonstration à répéter avant l'oral

Préparer le téléphone sur le même réseau que le PC, Expo connecté au même compte sur iPhone, Wokwi avec les fichiers actuels et les services sains. Exécuter `task up`, puis `task test` avant la présentation. Ne pas exposer des identifiants dans une capture.

| Étape | Action | Preuve attendue à recueillir |
| --- | --- | --- |
| 1 | Ouvrir l'application et démarrer Wokwi | Première mesure reçue et heure de réception |
| 2 | Commander les deux lampes séparément | Capture Wokwi et états mobiles cohérents |
| 3 | Modifier température/humidité | Valeurs concordantes dans Wokwi, mobile et base |
| 4 | Passer au-dessus puis sous 28 °C | Alerte puis retour normal sur mesure récente |
| 5 | Actualiser l'historique | Plusieurs points réellement enregistrés, avec leurs heures |
| 6 | Arrêter puis relancer Wokwi | Données anciennes, puis reprise sans relancer l'application |
| 7 | `task api:stop`, actualiser l'historique | Erreur d'historique ; direct MQTT toujours utilisable si Wokwi fonctionne |
| 8 | `task api:start`, réactualiser | Retour de l'historique et conservation des anciennes valeurs |

Pour chaque étape, noter la date, la version testée et l'observation réelle dans [la recette](recette-13.md). Ces lignes sont un protocole, pas des résultats déjà acquis. La démonstration complète des automatismes, des réglages, de la fermeture de l'application et des pannes de l'extension reste à réaliser après les tâches 15–17.

En cas d'échec du réseau public, présenter les preuves déjà collectées et les tests isolés en les identifiant comme tels ; ne pas annoncer une réussite en direct. Ne pas modifier les paramètres normaux pour accélérer une démonstration sans signaler explicitement le mode de test.

## Questions possibles

- **Pourquoi une API ?** Pour lire l'historique sans distribuer le jeton InfluxDB au téléphone.
- **Pourquoi MQTT et HTTP ?** MQTT pour les échanges directs ; HTTP pour une lecture filtrée de l'historique.
- **Docker sécurise-t-il tout ?** Il rend l'installation reproductible et fournit une isolation ; il ne remplace ni authentification, ni ACL, ni chiffrement des accès exposés.
- **Pourquoi le broker reste connecté quand Wokwi est arrêté ?** La connexion du téléphone concerne EMQX ; l'objet est une autre connexion.
- **Une donnée retained est-elle actuelle ?** C'est un snapshot mémorisé ; elle ne prouve pas la présence actuelle de l'objet.
- **La baisse à 16 °C refroidit-elle immédiatement la pièce ?** Non, c'est une consigne future de chauffage simulé, distincte de la mesure.
- **Qu'est-ce qui manque ?** Validation du circuit PIR/LDR dans Wokwi, moteur autonome, contrat et stockage des réglages, arbitrage manuel, durcissement de production et preuves de recette complètes.

## État des livrables

Les documents et commandes sont préparés. Les contrôles et tests déjà effectués sont référencés dans `docs/docker.md` et `docs/recette-13.md`. Les captures et l'enregistrement de la démonstration finale restent à produire. Le code de travail contient encore des modifications non committées : conserver une version de référence avant l'oral et ne pas annoncer une livraison Git finalisée sans ce contrôle.
