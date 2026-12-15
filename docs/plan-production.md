# SmartRoom — plan de mise en production

Version du 15 décembre 2026. **Rien n’est encore déployé.** But : installer l’app, scanner un QR code, et c’est tout.

## Ce qui change pour l’utilisateur

| Aujourd’hui | En production |
| --- | --- |
| Expo Go et un PC allumé | App installée depuis TestFlight, puis l’App Store |
| Même réseau que le PC | Accès depuis n’importe où |
| Téléphone → PC en clair (mode lab) | HTTPS et WSS avec un certificat public |
| QR code affiché dans un terminal | QR code fourni avec l’objet |

## Étapes

| Étape | Travail | Terminé quand |
| --- | --- | --- |
| 1. Serveur | Louer un VPS, installer Docker, n’ouvrir que les ports utiles, accès SSH par clé | InfluxDB et Mosquitto sont injoignables de l’extérieur |
| 2. Domaine et certificat | Pointer un domaine vers le VPS, certificat public renouvelé automatiquement | L’iPhone se connecte sans installer de certificat |
| 3. Données | Transférer secrets et historique hors Git, planifier des sauvegardes chiffrées | Une restauration complète a réussi |
| 4. Carte | Recompiler avec le nouveau domaine et la bonne autorité, réassocier | Les mesures arrivent depuis un autre réseau |
| 5. App | Compiler une app signée avec l’adresse du domaine, la déposer sur TestFlight | Une personne extérieure l’installe et scanne le QR code |
| 6. Exploitation | Alerte en cas de panne, mises à jour, notice RGPD avec l’hébergeur | Une panne provoquée déclenche une alerte |

L’étape 2 vient avant l’app : elle valide le parcours HTTPS encore jamais testé sur l’iPhone.

## À acheter ou à décider

| Sujet | Ce que l’on sait | Décision à prendre |
| --- | --- | --- |
| Compte développeur Apple | 99 dollars par an ([Apple](https://developer.apple.com/programs/)) | Au nom de qui ? |
| TestFlight | Jusqu’à 10 000 testeurs externes ([Apple](https://developer.apple.com/testflight/)) | Qui teste en premier ? |
| Certificat | Gratuit chez Let’s Encrypt, valable 90 jours, donc à renouveler automatiquement ([Let’s Encrypt](https://letsencrypt.org/docs/faq/)) | Aucune |
| VPS | Prix à relever le jour du choix | Hébergeur, de préférence dans l’Union européenne |
| Domaine | Prix à relever le jour du choix | Nom du domaine |

## Risques à traiter

1. **Certificat public et carte.** La carte ne fait confiance qu’à notre autorité privée. Deux solutions : garder cette autorité pour la carte, ou lui faire connaître l’autorité publique. Nous recommandons la première, car la carte ne dépend alors pas d’un changement d’autorité.
2. **Mise à jour à distance.** Sans elle, corriger une carte installée chez quelqu’un oblige à se déplacer. Elle doit être signée, et la carte doit pouvoir revenir à la version précédente.
3. **Plusieurs logements.** Le système actuel gère une pièce et un téléphone. Il faudra des comptes et une séparation des données.
4. **Données de présence.** Sorties du domicile, elles demandent une notice mise à jour et une durée de conservation plus courte.
