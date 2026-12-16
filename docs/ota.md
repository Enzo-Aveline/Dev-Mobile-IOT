# Mise à jour à distance de l’Arduino (OTA)

**État au 16 décembre 2026 : codé, pas encore essayé sur la vraie carte, pas déployé sur le serveur.** Les tests automatiques couvrent la signature, le format du fichier et le service HTTPS. Ils ne remplacent pas un essai sur la carte.

Sans la clé créée par `task ota:init`, la fonction est retirée à la compilation : la carte se met à jour par USB, comme avant.

## Fonctionnement

1. Le PC compile le firmware et le signe avec une clé Ed25519 qui ne quitte pas `.ota/`.
2. Le fichier est copié dans `.security/firmware/` sur le serveur.
3. Au renouvellement de ses accès, la carte envoie son numéro de version. Le service d’enrôlement répond avec la nouvelle version et un lien valable 10 minutes, une seule fois.
4. La carte vérifie la signature, puis le module Wi-Fi télécharge le fichier en HTTPS.
5. La carte relit le fichier et compare son empreinte SHA-256 à celle qui est signée.
6. Elle vide sa file de mesures (une minute au plus), se déconnecte et installe. Elle redémarre seule.

Un numéro égal ou inférieur est refusé. Un serveur piraté ne peut donc ni fabriquer une version, ni imposer une ancienne.

## Mise en service

Ordre à respecter, avec la carte accessible par USB :

1. Déployer cette version du code sur le serveur (`castor prod:up`, qui crée le dossier `firmware`).
2. Sur le PC : `task ota:init`, puis `task arduino:smartroom:upload`. C’est le dernier téléversement par USB obligatoire.
3. Vérifier sur le port USB la ligne `SMARTROOM-FW:1; OTA signee active`.

Garder une copie de `.ota/signing-key.pem` hors du PC. Si elle est perdue, il faut recommencer l’étape 2 avec une nouvelle clé.

## Envoyer une version

```bash
task ota:release -- mon.domaine       # compile, augmente le numéro, signe
task ota:publish -- compte@serveur    # copie par SSH
```

`ota:release` refuse de continuer si `security.local.h` vise une autre adresse que celle indiquée : `task up` réécrit ce fichier avec l’adresse du PC, et cette version couperait la carte du serveur.

La carte reçoit l’annonce en 15 minutes au plus. Les journaux du service `enrollment` affichent sa version et le résultat du dernier essai, par exemple `version 2, last update: none`.

| Résultat | Signification |
| --- | --- |
| `none` | Aucun échec depuis le démarrage |
| `signature`, `hash` | Fichier modifié ou mauvaise clé : rien n’est installé |
| `connection`, `download`, `timeout`, `crc` | Téléchargement interrompu ou abîmé |
| `certificate`, `storage`, `read_back` | Problème avec le module Wi-Fi |
| `invalid_offer`, `url_too_long` | Annonce incorrecte ou domaine trop long |
| `install` | Le module n’a pas lancé l’installation |

Après trois échecs, la carte n’essaie plus cette version avant son prochain redémarrage.

## Limites

- **Pas de retour arrière automatique.** Une coupure de courant pendant l’installation, ou un firmware signé mais défectueux, demande un câble USB.
- Le fichier contient le mot de passe Wi-Fi, car il est compilé dans le firmware. Il reste dans des dossiers privés, hors de Git, et le lien est à usage unique.
- Le téléchargement utilise le port 8443. Un module Wi-Fi ancien peut ignorer ce port : mettre à jour son firmware si le résultat est `connection`.
- Les mesures prises pendant l’installation n’existent pas.

## Recette à faire sur la carte

- [ ] La version 2 s’installe, et les réglages et l’association sont conservés.
- [ ] Un fichier modifié d’un octet est refusé.
- [ ] Une version signée avec une autre clé est refusée.
- [ ] Le Wi-Fi coupé pendant le téléchargement laisse l’ancienne version en service.
- [ ] Les règles locales continuent pendant le téléchargement.
