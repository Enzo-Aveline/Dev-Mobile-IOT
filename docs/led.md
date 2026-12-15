# Tâche 05 — LED commandée par MQTT

> **Archive.** Cette page décrit une étape antérieure du projet. L’installation actuelle est décrite dans la [documentation technique](documentation-technique.md).

## Utilisation avec Wokwi

1. Copier tout `firmware/src/main.cpp` dans `sketch.ino`.
2. Remplacer `libraries.txt` dans Wokwi par `firmware/libraries.txt` : **ArduinoJson 7.4.2** s’ajoute aux dépendances existantes.
3. Démarrer la simulation. La LED reste éteinte au démarrage et ne clignote plus automatiquement. Attendre `MQTT connected` et `LED state published: {"on":false}`.
4. Depuis la racine du projet sur le PC, lancer :

```bash
node scripts/led.cjs on
node scripts/led.cjs off
```

Vérifier à chaque commande la LED dans Wokwi, le log `LED command applied: ON/OFF`, puis `LED state published` et la confirmation du script. Répéter ON deux fois : la LED doit rester allumée, sans bascule.

## Contrat

- Commande : `smartroom/demo-7e4c918b/led/set`, `{"on":true}` ou `{"on":false}`, non retained.
- État : `smartroom/demo-7e4c918b/led/state`, même format, retained.
- État publié au démarrage de la connexion MQTT et après chaque commande appliquée.
- Le firmware lit le niveau du GPIO18 après écriture ; ce retour indique l’état de sortie, sans mesure optique de la LED.
- JSON malformé, champ absent, valeur de type chaîne/nombre : rejet sans changement de LED.
- Commandes idempotentes, abonnement QoS 1. Publication firmware QoS 0 (PubSubClient), nouvelle tentative si échec local d’envoi.
- La reconnexion republie l’état courant. Un redémarrage du firmware revient à OFF.

Le script PC attend une nouvelle publication correspondant à la commande et ignore l’état retained initial. Sur un broker public, les messages ne sont pas authentifiés et d’autres clients sur le même topic peuvent interférer. Ce test doit être accompagné de l’observation Wokwi. Le contrôle dans l’interface mobile relève de la tâche dédiée.

## Recette complémentaire

Arrêter Wokwi puis lancer le script : il doit échouer après 20 secondes, sans succès trompeur. Redémarrer Wokwi et vérifier le retour OFF. Vérifier aussi le rejet d’un payload `{"on":"true"}` : log `LED command rejected`, pas de bascule.

## Preuves

Compilation ESP32 vérifiée localement. Le 6 novembre 2026, l’utilisateur confirme le fonctionnement des commandes ON puis OFF et du retour d’état avec Wokwi via EMQX. Critère de la tâche 05 satisfait. Les essais complémentaires (commande répétée, payload invalide, coupure) ne sont pas attestés par ce retour.
