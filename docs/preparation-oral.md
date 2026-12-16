# SmartRoom — préparation de l’oral

Soutenance du 16 décembre 2026, 30 minutes, Enzo et Frize. Les phrases sont des idées à redire avec ses mots, pas un texte à réciter.

## Le fil en une phrase

« Une pièce qui décide seule, que l’on pilote depuis son téléphone, et qui dit honnêtement ce qui est en panne. »

## Déroulé

Hypothèse : environ 22 minutes de présentation avec démo, 8 minutes de questions. À adapter si le jury annonce un autre partage.

| Temps | Slide | Qui | Message à faire passer |
| --- | --- | --- | --- |
| 0:00 – 0:30 | 1. Titre | Enzo | Qui nous sommes, qui a fait quoi |
| 0:30 – 1:15 | 2. Problème | Enzo | Une maison connectée ne doit pas s’arrêter quand le réseau tombe |
| 1:15 – 2:00 | 3. Montage | Enzo | Vraie carte, vrais capteurs. Les lampes et le chauffage sont représentés par la matrice |
| 2:00 – 2:45 | 4. Règles | Enzo | La carte décide, l’humain garde la priorité 5 minutes |
| 2:45 – 4:00 | 5. Architecture actuelle | Frize | Chaque boîte en une phrase |
| 4:00 – 4:30 | 6. Architecture de production | Frize | C’est la configuration finale : tout passe par notre serveur |
| 4:30 – 5:15 | 7. Trajet d’une commande | Enzo | L’app affiche « allumée » seulement après la réponse de la carte |
| 5:15 – 6:00 | 8. Trajet d’une mesure | Enzo | La carte garde la mesure jusqu’au « bien reçu » |
| 6:00 – 6:45 | 9. Passerelle | Frize | Le vigile : il chiffre, vérifie et coupe |
| 6:45 – 7:45 | 10. Choix | Enzo | Une raison et une limite pour chaque choix |
| 7:45 – 8:30 | 11. Pannes | Enzo | Chaque panne a une réponse claire |
| 8:30 – 9:00 | 12. Captures de l’iPhone | Enzo | L’app ne montre pas une vieille valeur comme actuelle |
| 9:00 – 9:30 | 13. Logs du broker | Enzo | Le broker coupe la carte muette, puis elle revient seule |
| 9:30 – 10:30 | 14. Résultats | Enzo | 74 contre 100, 10 sur 10, 14,5 s, 81 ms |
| 10:30 – 11:30 | 15. L’app au quotidien | Enzo | Cycle de vie, hors ligne, permission, contrastes, batterie |
| 11:30 – 16:30 | 16. Démo | Enzo pilote, Frize commente | Voir plus bas |
| 16:30 – 17:15 | 17. Sécurité | Frize | Quatre identités, droits séparés, lab contre production |
| 17:15 – 18:00 | 18. Attaques | Frize | Ce que nous avons tenté, et le défaut trouvé |
| 18:00 – 18:45 | 19. QR code | Frize | Une seule utilisation, 10 minutes |
| 18:45 – 19:15 | 20. Données personnelles | Frize | La présence révèle des habitudes |
| 19:15 – 20:00 | 21. Où nous en sommes | Frize | Testé, en service, pas encore fait |
| 20:00 – 20:30 | 22. Ce qui manque | Les deux | L’ordre des prochaines étapes |
| 20:30 – 21:00 | 23. D’Expo Go aux stores | Enzo | Compiler, tester, publier : c’est la suite, rien n’est commencé |
| 21:00 – 21:45 | 24. Synthèse | Les deux | Deux résultats, puis chacun une limite et une amélioration |
| 21:45 – 30:00 | Questions | Les deux | Celui qui a fait la partie répond, l’autre complète |
| Sur question | 25 à 28. Annexes | Selon le sujet | Trois gestes, étapes de mise en production, sauvegarde, vraie carte ou simulateur |

**En retard ?** Passer vite les slides 4, 9, 19 et 20. Ne jamais couper la démo, les résultats ni la slide 21.

**Mot à ne pas dire :** « c’est terminé ». Dire « le serveur et la carte sont en service ; l’app s’ouvre encore avec Expo Go », puis montrer la slide 21.

## Démo, 5 minutes

| Étape | Geste | À dire |
| --- | --- | --- |
| 1 | Ouvrir l’app sur la pièce | « Ces valeurs viennent de la carte, à l’instant » |
| 2 | Allumer la grande lampe | « L’app attend la confirmation de la carte avant d’afficher allumé » |
| 3 | Réchauffer le capteur au-dessus de 28 °C | « L’alerte apparaît sur une mesure réelle » |
| 4 | Débrancher la carte, attendre environ 15 s | « Le broker répond toujours : c’est la carte qui manque, et l’app le dit » |
| 5 | Pendant l’attente, montrer l’historique | « Les anciennes mesures restent consultables » |
| 6 | Frize lance `castor broker:logs` sur le serveur | « Le broker a écrit exceeded timeout : il a coupé la carte muette » |
| 7 | Rebrancher | « Elle revient sans être réassociée » |
| 8 | Quitter l’app 10 s, puis y revenir | « iOS l’a suspendue. Elle rouvre une session sans nouveau QR code » |

L’étape 8 est à essayer la veille : elle est codée, mais nous ne l’avons pas encore observée méthodiquement sur l’iPhone.

La durée du retour n’a pas été mesurée : continuer à parler, ne pas annoncer un chiffre.

**Ne pas montrer :** le QR code d’association, `infra/.env`, `.security/`, `config.local.h`.

## Avant de partir et sur place

- [ ] Ne pas lancer `task up`, `up:local`, `setup` ni `test` sur le PC : cela remplacerait le fichier de sécurité de la carte.
- [ ] iPhone et PC chargés, câble USB de la carte, rallonge.
- [ ] Partage de connexion de l’iPhone actif, PC et carte dessus.
- [ ] https://smartroom.frize.xyz/health répond. Frize a un accès SSH ouvert au serveur.
- [ ] La carte connaît le Wi-Fi utilisé dans la salle et ce réseau laisse sortir les ports 8443 et 8883 : le vérifier la veille.
- [ ] Expo est lancé sur le PC : l’app s’ouvre encore avec Expo Go.
- [ ] Température de la pièce relevée : si elle dépasse déjà 28 °C, l’alerte sera active avant l’étape 3.
- [ ] L’app affiche « Pièce connectée ». Ne pas la dissocier.
- [ ] Présentation ouverte et copie PDF sur le PC, captures de `docs/preuves/` ouvertes.
- [ ] Vidéo de la démo enregistrée la veille sur l’iPhone.

## Plan de secours

| Problème | Réaction |
| --- | --- |
| L’app ne se connecte pas | Attendre 15 s, la fermer et la rouvrir. Puis passer à la vidéo |
| Le réseau de la salle bloque | Utiliser le partage de connexion de l’iPhone |
| La carte ne revient pas | Expliquer la file avec la preuve de la coupure de 60 s |
| L’alerte ne se déclenche pas | Passer à l’étape suivante, montrer l’historique |
| Le serveur ne répond pas | Montrer que la carte applique encore ses règles, puis passer à la vidéo |
| Le PC tombe | Présentation depuis le téléphone, puis captures |

Phrase utile : « La démo ne répond pas. Voici le même essai enregistré hier, et ce qu’il prouve. » Ne jamais présenter un enregistrement comme du direct.

## Nos limites et améliorations

| | Limite | Amélioration justifiée |
| --- | --- | --- |
| Enzo | L’app dépend encore d’Expo Go. La file se vide si la carte perd le courant | Garder la file en mémoire permanente, car nous perdrions jusqu’à 10 minutes de mesures |
| Frize | Sauvegarde automatique et surveillance pas encore vérifiées sur le serveur. Pas de mise à jour à distance | Sauvegarde chaque nuit avec une copie ailleurs d’abord, car une panne du serveur ferait perdre l’historique |

## Questions probables

### Application et temps réel (Enzo)

- **Pourquoi Expo et pas Flutter ?** Un seul langage avec l’API, et un essai sur iPhone sans Mac. Le temps de réponse dépend surtout du réseau. Nous n’avons pas mesuré Flutter.
- **Comment mettre l’app sur les stores ?** EAS Build la compile dans le cloud, sans Mac, et EAS Submit l’envoie. Il reste à créer les comptes, un identifiant d’app et une politique de confidentialité. Un nouveau compte Google personnel impose 12 testeurs pendant 14 jours.
- **Pourquoi MQTT et pas HTTP ?** La carte et l’app reçoivent les messages sans interroger en boucle. 82 octets contre 368 par relevé. Il n’était pas plus rapide dans notre test.
- **Pourquoi QoS 1 ?** Une commande perdue se voit. Pendant une coupure, 74 sur 100 arrivent en QoS 0, 100 en QoS 1.
- **Pourquoi pas QoS 2 ?** Recevoir deux fois « allumée » ne change rien. QoS 2 ajouterait des échanges inutiles.
- **Broker en panne ou carte hors ligne ?** Si le broker ne répond pas, on ne sait rien de la carte : « Service injoignable ». S’il répond et publie la dernière volonté de la carte : « Carte hors ligne ».
- **Pourquoi 15 secondes ?** C’est 1,5 fois le délai de 10 s annoncé par la carte. Plus court, un Wi-Fi faible donnerait de fausses alertes.
- **Que fait la carte sans réseau ?** Elle applique ses règles et garde 128 relevés, environ 10 minutes.
- **Pourquoi ne pas mettre les commandes en attente hors ligne ?** Un chauffage allumé une heure trop tard serait une surprise. L’app bloque et l’explique.
- **Et la batterie ?** Nos captures montrent 71 % à 11 h 53 et 64 % à 12 h 19, soit 7 points en 26 minutes. Mais le partage de connexion était actif, et le téléphone était en charge au dernier relevé : ce n’est pas la consommation de l’app. Pour l’app seule, nous avons une estimation, 4 à 9 % par heure, à partir des chiffres d’Apple.
- **Qu’est-ce qui serait différent avec une simulation ?** Nous n’aurions pas eu de vraie coupure électrique à mesurer, ni un capteur de lumière à étalonner.

### Sécurité et production (Frize)

- **Que se passe-t-il si on vole le téléphone ?** On révoque son identité : la connexion est coupée. Le jeton est dans le stockage sécurisé de l’iPhone.
- **Et si on vole la carte ?** Son jeton peut être extrait. Il ne donne que les droits de la carte, et on le révoque.
- **Votre projet est-il chiffré ?** Oui, des deux côtés : HTTPS et WSS pour le téléphone, TLS pour la carte. Seul le mode lab, sur le PC, ne l’était pas pour le téléphone : c’est là que nous avons capturé un jeton.
- **Docker suffit-il pour la sécurité ?** Non. Il isole les services. Les droits, le chiffrement et les mots de passe restent nécessaires.
- **RGPD : où est la donnée personnelle ?** La présence révèle des habitudes. D’où 30 jours maximum, export, suspension et effacement dans l’app.
- **Êtes-vous conformes à ETSI EN 303 645 ?** Non, c’est une auto-évaluation. Le principal écart est la mise à jour à distance.
- **Votre CI fonctionne-t-elle ?** Oui : le 15 décembre, elle a réussi deux fois sur GitHub, en une minute environ. Elle lance les tests, l’audit des dépendances et l’essai de sécurité. Le déploiement reste manuel.
- **Pourquoi InfluxDB ?** Des mesures datées toutes les 5 s et une suppression automatique à 30 jours. Pour des comptes, nous ajouterions une base relationnelle.
- **Combien coûte la production ?** Certificat gratuit. Pour les stores : 99 dollars par an pour Apple, 25 dollars une seule fois pour Google. Nous avons déjà le VPS ; le prix du domaine est à relever.
- **Avez-vous déjà déployé ?** Oui, le 15 décembre, sur notre serveur. La carte et l’iPhone passent par lui. La sauvegarde et la restauration, elles, n’ont été essayées que sur le PC : 138 417 valeurs avant et après.
- **Vos mesures viennent-elles du serveur ?** Non. Les 81 ms et les essais de coupure ont été mesurés sur le réseau local, avant le déploiement.

### Pour les deux

- **De quoi êtes-vous le moins satisfaits ?** Reprendre sa limite du tableau.
- **Que feriez-vous avec une semaine de plus ?** La sauvegarde automatique du serveur, l’app sur TestFlight, puis la mise à jour à distance.
- **Comment avez-vous travaillé ?** Décrire la vraie répartition et un vrai désaccord ou blocage.

Si on ne sait pas : « Nous ne l’avons pas testé. Voici comment nous le vérifierions. »
