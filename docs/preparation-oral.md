# SmartRoom — préparation de l’oral

Soutenance du 16 décembre 2026, 30 minutes, Enzo et Frize. Les phrases sont des idées à redire avec ses mots, pas un texte à réciter.

## Le fil en une phrase

« Une pièce qui décide seule, que l’on pilote depuis son téléphone, et qui dit honnêtement ce qui est en panne. »

## Déroulé

Hypothèse : 22 minutes de présentation avec démo, 8 minutes de questions. À adapter si le jury annonce un autre partage.

| Temps | Slide | Qui | Message à faire passer |
| --- | --- | --- | --- |
| 0:00 – 1:00 | 1. Titre | Enzo | Qui nous sommes, qui a fait quoi |
| 1:00 – 2:30 | 2. Problème | Enzo | Une maison connectée ne doit pas s’arrêter quand le réseau tombe |
| 2:30 – 4:00 | 3. Montage | Enzo | Vraie carte, vrais capteurs. Les lampes et le chauffage sont représentés par la matrice |
| 4:00 – 5:30 | 4. Règles | Enzo | La carte décide, l’humain garde la priorité 5 minutes |
| 5:30 – 7:30 | 5. Architecture | Frize | Suivre une commande, puis une mesure |
| 7:30 – 9:30 | 6. Choix | Enzo | Expo, MQTT et InfluxDB : une raison et une limite pour chacun |
| 9:30 – 11:30 | 7. Résultats | Enzo | 74 contre 100, 10 sur 10, 14,5 s, 81 ms |
| 11:30 – 16:30 | 8. Démo | Enzo pilote, Frize commente | Voir plus bas |
| 16:30 – 19:00 | 9. Sécurité | Frize | Rôles séparés, attaques testées, lab contre production |
| 19:00 – 20:30 | 10. Limites et suite | Frize | Ce qui manque et dans quel ordre |
| 20:30 – 22:00 | 11. Synthèse | Les deux | Chacun une limite et une amélioration |
| 22:00 – 30:00 | Questions | Les deux | Celui qui a fait la partie répond, l’autre complète |

**En retard ?** Raccourcir les règles (slide 4), jamais la démo ni les résultats.

## Démo, 5 minutes

| Étape | Geste | À dire |
| --- | --- | --- |
| 1 | Ouvrir l’app sur la pièce | « Ces valeurs viennent de la carte, à l’instant » |
| 2 | Allumer la grande lampe | « L’app attend la confirmation de la carte avant d’afficher allumé » |
| 3 | Réchauffer le capteur au-dessus de 28 °C | « L’alerte apparaît sur une mesure réelle » |
| 4 | Débrancher la carte, attendre environ 15 s | « Le broker répond toujours : c’est la carte qui manque, et l’app le dit » |
| 5 | Pendant l’attente, montrer l’historique | « Les anciennes mesures restent consultables » |
| 6 | Rebrancher | « Elle revient sans être réassociée » |

La durée du retour n’a pas été mesurée : continuer à parler, ne pas annoncer un chiffre.

**Ne pas montrer :** le QR code d’association, `infra/.env`, `.security/`, `config.local.h`.

## Avant de partir et sur place

- [ ] iPhone et PC chargés, câble USB de la carte, rallonge.
- [ ] Partage de connexion de l’iPhone actif, PC et carte dessus.
- [ ] `task up:local`, puis `task status` : tous les services sont sains.
- [ ] L’adresse du PC n’a pas changé. Si elle change, la carte doit être recompilée : le vérifier la veille.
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
| Le PC tombe | Présentation depuis le téléphone, puis captures |

Phrase utile : « La démo ne répond pas. Voici le même essai enregistré hier, et ce qu’il prouve. » Ne jamais présenter un enregistrement comme du direct.

## Nos limites et améliorations

| | Limite | Amélioration justifiée |
| --- | --- | --- |
| Enzo | L’app dépend d’Expo Go et d’un PC. La file se vide si la carte perd le courant | Garder la file en mémoire permanente, car nous perdrions jusqu’à 10 minutes de mesures |
| Frize | Le mode lab n’est pas chiffré entre le téléphone et le PC. Pas de mise à jour à distance | VPS avec certificat public d’abord, car un jeton est lisible sur le réseau : nous l’avons capturé |

## Questions probables

### Application et temps réel (Enzo)

- **Pourquoi Expo et pas Flutter ?** Un seul langage avec l’API, et un essai sur iPhone sans Mac. Le temps de réponse dépend surtout du réseau. Nous n’avons pas mesuré Flutter.
- **Pourquoi MQTT et pas HTTP ?** La carte et l’app reçoivent les messages sans interroger en boucle. 82 octets contre 368 par relevé. Il n’était pas plus rapide dans notre test.
- **Pourquoi QoS 1 ?** Une commande perdue se voit. Pendant une coupure, 74 sur 100 arrivent en QoS 0, 100 en QoS 1.
- **Pourquoi pas QoS 2 ?** Recevoir deux fois « allumée » ne change rien. QoS 2 ajouterait des échanges inutiles.
- **Broker en panne ou carte hors ligne ?** Si le broker ne répond pas, on ne sait rien de la carte : « Service injoignable ». S’il répond et publie la dernière volonté de la carte : « Carte hors ligne ».
- **Pourquoi 15 secondes ?** C’est 1,5 fois le délai de 10 s annoncé par la carte. Plus court, un Wi-Fi faible donnerait de fausses alertes.
- **Que fait la carte sans réseau ?** Elle applique ses règles et garde 128 relevés, environ 10 minutes.
- **Pourquoi ne pas mettre les commandes en attente hors ligne ?** Un chauffage allumé une heure trop tard serait une surprise. L’app bloque et l’explique.
- **Et la batterie ?** Pas mesurée, seulement estimée : 4 à 9 % par heure, app ouverte. On part de l’autonomie vidéo annoncée par Apple et on suppose une à deux fois cette consommation.
- **Qu’est-ce qui serait différent avec une simulation ?** Nous n’aurions pas eu de vraie coupure électrique à mesurer, ni un capteur de lumière à étalonner.

### Sécurité et production (Frize)

- **Que se passe-t-il si on vole le téléphone ?** On révoque son identité : la connexion est coupée. Le jeton est dans le stockage sécurisé de l’iPhone.
- **Et si on vole la carte ?** Son jeton peut être extrait. Il ne donne que les droits de la carte, et on le révoque.
- **Votre projet est-il chiffré ?** Entre la carte et le serveur, oui. Entre le téléphone et le PC, pas en mode lab. Le mode HTTPS existe, ses services sont testés, mais pas encore l’iPhone.
- **Docker suffit-il pour la sécurité ?** Non. Il isole les services. Les droits, le chiffrement et les mots de passe restent nécessaires.
- **RGPD : où est la donnée personnelle ?** La présence révèle des habitudes. D’où 30 jours maximum, export, suspension et effacement dans l’app.
- **Êtes-vous conformes à ETSI EN 303 645 ?** Non, c’est une auto-évaluation. Le principal écart est la mise à jour à distance.
- **Votre CI fonctionne-t-elle ?** Elle est écrite : tests, audit, intégration. Donner son état réel du jour. Le déploiement reste manuel.
- **Pourquoi InfluxDB ?** Des mesures datées toutes les 5 s et une suppression automatique à 30 jours. Pour des comptes, nous ajouterions une base relationnelle.
- **Combien coûte la production ?** 99 dollars par an pour Apple, certificat gratuit. Nous avons déjà le VPS ; le prix du domaine est à relever.
- **Avez-vous déjà déployé ?** Non. Le VPS existe et le dossier de mise en production est écrit. La sauvegarde et la restauration ont été essayées sur le PC : 138 417 valeurs avant et après.

### Pour les deux

- **De quoi êtes-vous le moins satisfaits ?** Reprendre sa limite du tableau.
- **Que feriez-vous avec une semaine de plus ?** Le serveur avec certificat public, puis la mise à jour à distance.
- **Comment avez-vous travaillé ?** Décrire la vraie répartition et un vrai désaccord ou blocage.

Si on ne sait pas : « Nous ne l’avons pas testé. Voici comment nous le vérifierions. »
