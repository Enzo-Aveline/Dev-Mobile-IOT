# Tâche 06 — Température et humidité MQTT

> **Archive.** Cette page décrit une étape antérieure du projet. L’installation actuelle est décrite dans la [documentation technique](documentation-technique.md).

Le firmware lit le DHT22 et publie toutes les 5 secondes de temps simulé sur `smartroom/demo-7e4c918b/sensors/room` :

```json
{"temperature":22.5,"humidity":48}
```

Unités : °C et humidité relative en %. Publication QoS 0, non retained. Lectures non finies ou hors plage DHT22 (-40 à 80 °C, 0 à 100 %) rejetées. Hors connexion, les mesures sont ignorées, sans fabriquer de valeurs ni rejouer de données anciennes. Les commandes LED et le test ping/ack sont conservés.

## Test réel

1. Remplacer le contenu de `sketch.ino` dans Wokwi par `firmware/src/main.cpp`. Les bibliothèques restent celles de la tâche 05.
2. Démarrer Wokwi, attendre `MQTT connected`, puis `Sensors published: ...`.
3. Dans un terminal PC à la racine du projet :

```bash
node scripts/sensors.cjs
```

4. Constater plusieurs mesures reçues puis cliquer sur le DHT22 et modifier température/humidité. Constater les nouvelles valeurs dans le terminal PC.
5. Arrêter Wokwi : aucune donnée nouvelle ne doit être affichée ; le script signale l’absence de mesure après 20 secondes. Ctrl+C arrête l’écoute.

Le script affiche la date de réception PC en UTC et l’intervalle entre réceptions. Cet intervalle peut varier avec le réseau et la vitesse du simulateur ; le firmware cadence à 5 secondes de temps simulé. Les timestamps de réception ne sont pas des timestamps de mesure de l’ESP32. Le stockage et l’affichage mobile seront réalisés dans les tâches dédiées.

Configuration du script : `MQTT_URL` et `MQTT_TOPIC_PREFIX`, par défaut EMQX TLS et le préfixe projet commun. Sur le broker public, les messages ne sont pas authentifiés ; corréler les valeurs avec la manipulation Wokwi.

## Validation

Compilation firmware et syntaxe du script vérifiées localement. L’utilisateur confirme dans la conversation la réception des mesures depuis Wokwi via EMQX avec le script PC. Tâche 06 clôturée sur cette confirmation ; la cadence reste configurée à 5 secondes de temps simulé, sans mesure précise de latence réseau revendiquée.
