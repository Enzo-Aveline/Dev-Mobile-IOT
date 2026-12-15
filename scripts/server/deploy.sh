#!/usr/bin/env bash
# Installe et lance SmartRoom en production sur le serveur préparé par provision.sh.
# À lancer en tant que compte de déploiement (pas root), depuis n'importe où :
#
#   DOMAIN=smartroom.exemple.fr bash deploy.sh
#
# Variables :
#   DOMAIN      obligatoire : nom de domaine qui pointe déjà vers ce serveur (enregistrement A)
#   REPO_URL    dépôt Git (défaut : git@github.com:Enzo-Aveline/Dev-Mobile-IOT.git)
#   REF         branche ou étiquette à installer (défaut : develop)
#   APP_DIR     dossier du projet (défaut : /opt/smartroom)
#
# Premier lancement : le script génère une clé de dépôt, l'affiche, puis s'arrête.
# L'ajouter comme « Deploy key » en lecture seule sur GitHub, puis relancer le même ordre.
# Les secrets restent dans .security/ et infra/.env : jamais dans Git.
set -euo pipefail

REPO_URL="${REPO_URL:-git@github.com:Enzo-Aveline/Dev-Mobile-IOT.git}"
REF="${REF:-develop}"
APP_DIR="${APP_DIR:-/opt/smartroom}"
DOMAIN="${DOMAIN:-}"

log() { printf '\n\033[1;34m==> %s\033[0m\n' "$*"; }
die() { printf '\033[1;31mErreur : %s\033[0m\n' "$*" >&2; exit 1; }

[ "$(id -u)" -ne 0 ] || die "ne pas lancer en root : utiliser le compte de déploiement."
[ -n "$DOMAIN" ] || die "définir DOMAIN=votre.domaine"
for c in git docker node python3 openssl qrencode dig castor; do command -v "$c" >/dev/null || die "$c manquant : lancer provision.sh d'abord."; done
docker info >/dev/null 2>&1 || die "Docker inaccessible pour ce compte : se déconnecter puis se reconnecter (groupe docker), ou lancer provision.sh."

log "Vérification du domaine"
server_ip="$(curl -4fsS https://api.ipify.org || true)"
domain_ip="$(dig +short "$DOMAIN" A | tail -n1)"
echo "Domaine $DOMAIN -> ${domain_ip:-aucune réponse} ; ce serveur -> ${server_ip:-inconnu}"
[ -n "$domain_ip" ] || die "le domaine ne répond pas : créer l'enregistrement A vers ce serveur et attendre la propagation."
if [ -n "$server_ip" ] && [ "$domain_ip" != "$server_ip" ]; then
  die "le domaine ne pointe pas vers ce serveur ($domain_ip au lieu de $server_ip). Caddy ne pourra pas obtenir son certificat."
fi

log "Clé de dépôt GitHub (lecture seule)"
key="$HOME/.ssh/smartroom_deploy"
if [ ! -f "$key" ]; then
  ssh-keygen -t ed25519 -N "" -C "smartroom-deploy@$(hostname)" -f "$key" >/dev/null
fi
if ! grep -q 'Host github.com' "$HOME/.ssh/config" 2>/dev/null; then
  { echo 'Host github.com'; echo "  IdentityFile $key"; echo '  IdentitiesOnly yes'; echo '  StrictHostKeyChecking accept-new'; } >> "$HOME/.ssh/config"
  chmod 600 "$HOME/.ssh/config"
fi

case "$REPO_URL" in
  git@github.com:*)
    if ! ssh -T -o BatchMode=yes git@github.com 2>&1 | grep -qi 'successfully authenticated'; then
      echo
      echo "Ajouter cette clé publique comme « Deploy key » (lecture seule) sur le dépôt GitHub"
      echo "(Settings → Deploy keys → Add deploy key, laisser « Allow write access » décoché) :"
      echo
      cat "$key.pub"
      echo
      die "puis relancer la même commande."
    fi ;;
esac

log "Code : $REF"
if [ -d "$APP_DIR/.git" ]; then
  git -C "$APP_DIR" fetch --tags origin
  git -C "$APP_DIR" checkout "$REF"
  git -C "$APP_DIR" pull --ff-only origin "$REF" 2>/dev/null || true
else
  git clone --branch "$REF" "$REPO_URL" "$APP_DIR"
fi
cd "$APP_DIR"
[ -f compose.prod.yaml ] && [ -f infra/Caddyfile ] || die "compose.prod.yaml ou infra/Caddyfile absent de $REF : les committer et les pousser d'abord."
[ -f scripts/security.cjs ] || die "scripts/security.cjs absent de $REF : installer une branche qui contient la sécurité."

log "Dépendances des outils d'installation"
npm --prefix enrollment ci --no-audit --no-fund

log "Configuration : certificats privés et secrets (pour $DOMAIN)"
export SECURITY_HOST="$DOMAIN"
umask 077
castor prod:setup

log "Construction et démarrage des services (profil production)"
castor prod:up

log "Contrôles"
sleep 5
curl -fsS --max-time 15 "https://$DOMAIN/health" && echo " <- https://$DOMAIN/health OK" \
  || echo "https://$DOMAIN/health ne répond pas encore (certificat en cours d'obtention ?). Voir : docker compose logs caddy"
echo "Ports en écoute :"
sudo ss -tlnp | grep -E ':(22|80|443|8443|8883|8086|3443|8884|8081)\b' || true

cat <<EOF

Terminé. Pour relancer plus tard :
  cd $APP_DIR && SECURITY_HOST=$DOMAIN castor prod:up
Autres commandes (avec SECURITY_HOST=$DOMAIN) :
  castor prod:status | prod:logs | prod:down | prod:restart
  castor prod:code arduino-1     # code d'association de la carte (10 min)
  castor prod:pair               # QR code du téléphone
  castor prod:revoke mobile-1    # révoquer un accès
  castor list                    # toutes les commandes
Sauvegarder .security/ et infra/.env hors du serveur (chiffré). Ne jamais les mettre dans Git.
EOF
