# Tâche 08 — Tableau de bord mobile

> **Archive.** Cette page décrit une étape antérieure du projet. L’installation actuelle est décrite dans la [documentation technique](documentation-technique.md).

Le tableau de bord affiche la connexion broker, l’état LED, la température et l’humidité. Les données proviennent des topics MQTT existants, sans valeurs de démonstration.

- Abonnements : `/led/state` et `/sensors/room`, sous le préfixe projet.
- LED : état inconnu avant première réception ; état retained identifié comme mémorisé par le broker. L’état de sortie n’atteste pas la présence actuelle de l’ESP32.
- Mesures : JSON et plages validés, mesures retained ignorées, unités °C et %, heure locale de réception affichée.
- Après 20 secondes sans mesure, ou déconnexion du broker, les dernières mesures restent visibles avec indication « Données anciennes ».
- Défilement vertical et cartes adaptables à la largeur de l’écran. Les tests MQTT existants restent accessibles dans « Diagnostic de connexion ».
- Commandes LED mobiles et alerte au seuil restent dans les tâches 09 et 10. L’affichage de base des mesures est déjà raccordé pour valider ce tableau de bord.

## Recette sur téléphone

1. Démarrer Wokwi avec le firmware de la tâche 06 et attendre sa connexion MQTT.
2. Relancer/recharger Expo Go (`cd mobile && npx expo start --clear` si nécessaire).
3. Vérifier la présence des cartes Éclairage, Température, Humidité et du statut broker.
4. Modifier le DHT22 dans Wokwi ; vérifier l’affichage des nouvelles valeurs et des unités.
5. Depuis le PC, `node scripts/led.cjs on` puis `off` ; vérifier le changement d’état sur le tableau de bord.
6. Arrêter Wokwi ; après 20 secondes sans mesure, vérifier « Données anciennes ». La connexion broker peut rester active.
7. Vérifier le défilement et le panneau de diagnostic sur le téléphone.

## Validation

Vérification TypeScript et export Android exécutés. L’utilisateur confirme que le tableau de bord s’affiche correctement sur son téléphone. Le critère LED, température, humidité et connexion visibles est validé. Le test spécifique du marquage des données anciennes après arrêt Wokwi n’a pas été confirmé séparément. Tâche 08 clôturée.
