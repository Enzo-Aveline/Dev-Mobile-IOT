# Premier test — Arduino UNO R4 WiFi

Ce programme teste la carte physique détectée en USB. Il est indépendant du firmware ESP32 de `firmware/` et n'établit aucune connexion MQTT. Aucun capteur ni branchement externe n'est nécessaire.

Le programme fait basculer la LED intégrée toutes les 500 ms et écrit `UNO_R4_TEST LED=ON/OFF step=...` sur le port série à 115200 bauds.

Outils hôtes : [Arduino CLI](https://arduino.github.io/arduino-cli/latest/installation/) et cœur `arduino:renesas_uno`. Sur le poste, Arduino CLI 1.6.0 et le cœur 1.6.0 sont installés. Le FQBN est `arduino:renesas_uno:unor4wifi`. L'envoi USB se fait depuis le PC : le Docker Desktop du projet s'exécute dans une VM et ne fournit pas automatiquement la carte USB à ses conteneurs.

```bash
task arduino:build
task arduino:upload
task arduino:monitor
```

Le téléversement remplace le programme courant de la carte par ce test. Quitter le moniteur avec Ctrl+C. Pour un autre port : `ARDUINO_PORT=/dev/ttyACM1 task arduino:upload`.

Si Linux refuse l'accès au port, vérifier son propriétaire et les permissions. Sur le poste de développement, `/dev/ttyACM0` appartient à `root:dialout` et l'utilisateur courant n'est pas dans `dialout`. Une autorisation administrateur est nécessaire pour corriger cet accès ; ne pas communiquer le mot de passe administrateur dans le chat.

Pour autoriser uniquement le port actuel, sans changer les groupes ni redémarrer le PC, exécuter dans son propre terminal :

```bash
sudo setfacl -m u:"$(id -un)":rw /dev/ttyACM0
```

Cette autorisation est temporaire et peut disparaître au débranchement de la carte. Relancer ensuite `task arduino:upload`. Le téléversement demande une vérification du binaire après écriture.

Validation du 26 novembre 2026 : compilation réussie (52 080 octets de programme et 6 752 octets de mémoire dynamique), puis programme exécuté sur la carte après téléversement USB. Une lecture réelle de `/dev/ttyACM0` à 115200 bauds a reçu 11 messages alternant `UNO_R4_TEST LED=ON` et `UNO_R4_TEST LED=OFF`, avec les compteurs 247 à 257. Cela confirme l'exécution du programme et la communication USB ; le clignotement visible de la LED intégrée reste à constater sur la carte.
