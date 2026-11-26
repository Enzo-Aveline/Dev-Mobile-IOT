# Commandes manuelles des deux lampes

La grande lampe utilise GPIO18 et les topics historiques `led/set` et `led/state`. La petite lampe utilise GPIO19 et `lamp/small/set` et `lamp/small/state`, sous le préfixe MQTT configuré. Les commandes sont des JSON `{"on":true}` ou `{"on":false}`, non retenus ; les états publiés par l’ESP32 sont retenus. Les deux lampes démarrent éteintes.

L’application attend un nouvel état correspondant pendant 10 secondes. Cet état indique une lecture GPIO, sans capteur optique ni identifiant de commande : il ne prouve pas quelle commande l’a provoqué. Les états retenus peuvent être anciens et ne confirment pas une commande.

Pour la recette, remplacer dans Wokwi `sketch.ino`, `diagram.json` et `libraries.txt` par les fichiers du dossier firmware, puis redémarrer la simulation et Expo. Allumer et éteindre chaque lampe indépendamment ; vérifier les LED, les états affichés et les messages série. Arrêter Wokwi puis vérifier que la commande expire sans état confirmé. Relancer Wokwi et vérifier la reprise.

L’automatisation, l’arbitrage des commandes manuelles et leur durée restent à définir dans les tâches suivantes. Le broker public et son préfixe ne garantissent pas l’authenticité des messages.
