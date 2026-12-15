#!/usr/bin/env bash
# Prépare un serveur Ubuntu neuf pour SmartRoom (à lancer UNE fois, en root, sur le serveur).
#
#   sudo SSH_PUBLIC_KEY="ssh-ed25519 AAAA... moi@pc" bash provision.sh
#
# Variables facultatives :
#   DEPLOY_USER   compte de déploiement (défaut : deploy)
#   APP_DIR       dossier du projet (défaut : /opt/smartroom)
#   SSH_PORT      port SSH actuel à laisser ouvert (défaut : 22)
#   HARDEN_SSH    1 = interdit mot de passe et root en SSH. À activer seulement après
#                 avoir vérifié, dans une seconde session, que la clé fonctionne.
#   CASTOR_VERSION version de Castor à installer (défaut : v1.9.1)
#   SWAP_GB       taille du swap créé si le serveur a moins de 2 Go de RAM (défaut : 2)
#
# Le script est relançable sans danger.
set -euo pipefail

DEPLOY_USER="${DEPLOY_USER:-deploy}"
APP_DIR="${APP_DIR:-/opt/smartroom}"
SSH_PORT="${SSH_PORT:-22}"
HARDEN_SSH="${HARDEN_SSH:-0}"
SWAP_GB="${SWAP_GB:-2}"
CASTOR_VERSION="${CASTOR_VERSION:-v1.9.1}"
export DEBIAN_FRONTEND=noninteractive

log() { printf '\n\033[1;34m==> %s\033[0m\n' "$*"; }
die() { printf '\033[1;31mErreur : %s\033[0m\n' "$*" >&2; exit 1; }

[ "$(id -u)" -eq 0 ] || die "lancer en root (sudo)."
. /etc/os-release
[ "${ID:-}" = ubuntu ] || die "Ubuntu attendu (détecté : ${ID:-inconnu})."
[ -n "${SSH_PUBLIC_KEY:-}" ] || die 'définir SSH_PUBLIC_KEY="ssh-ed25519 AAAA..." (clé publique, jamais la clé privée).'
case "$SSH_PUBLIC_KEY" in
  ssh-ed25519\ *|ssh-rsa\ *|ecdsa-sha2-*) ;;
  *) die "SSH_PUBLIC_KEY ne ressemble pas à une clé publique SSH." ;;
esac

log "Système : mise à jour"
apt-get update -y
apt-get upgrade -y

log "Paquets de base"
apt-get install -y ca-certificates curl gnupg git ufw fail2ban unattended-upgrades \
  qrencode python3 openssl jq dnsutils tar gzip

log "Mises à jour de sécurité automatiques"
cat > /etc/apt/apt.conf.d/20auto-upgrades <<'EOF'
APT::Periodic::Update-Package-Lists "1";
APT::Periodic::Unattended-Upgrade "1";
EOF

log "Compte de déploiement : $DEPLOY_USER"
if ! id "$DEPLOY_USER" >/dev/null 2>&1; then
  adduser --disabled-password --gecos "" "$DEPLOY_USER"
fi
usermod -aG sudo "$DEPLOY_USER"
# Pas de mot de passe sur ce compte : l'accès se fait par clé SSH uniquement.
echo "$DEPLOY_USER ALL=(ALL) NOPASSWD:ALL" > "/etc/sudoers.d/90-$DEPLOY_USER"
chmod 440 "/etc/sudoers.d/90-$DEPLOY_USER"
visudo -cf "/etc/sudoers.d/90-$DEPLOY_USER" >/dev/null

home="$(getent passwd "$DEPLOY_USER" | cut -d: -f6)"
install -d -m 700 -o "$DEPLOY_USER" -g "$DEPLOY_USER" "$home/.ssh"
touch "$home/.ssh/authorized_keys"
grep -qxF "$SSH_PUBLIC_KEY" "$home/.ssh/authorized_keys" || echo "$SSH_PUBLIC_KEY" >> "$home/.ssh/authorized_keys"
chmod 600 "$home/.ssh/authorized_keys"
chown "$DEPLOY_USER:$DEPLOY_USER" "$home/.ssh/authorized_keys"

log "Docker (dépôt officiel) et Compose"
if ! command -v docker >/dev/null 2>&1 || ! docker compose version >/dev/null 2>&1; then
  install -m 0755 -d /etc/apt/keyrings
  curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
  chmod a+r /etc/apt/keyrings/docker.asc
  echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu ${UBUNTU_CODENAME:-$VERSION_CODENAME} stable" \
    > /etc/apt/sources.list.d/docker.list
  apt-get update -y
  apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
fi
# Journaux bornés pour ne pas remplir le disque.
cat > /etc/docker/daemon.json <<'EOF'
{ "log-driver": "json-file", "log-opts": { "max-size": "5m", "max-file": "2" } }
EOF
systemctl enable --now docker
systemctl restart docker
usermod -aG docker "$DEPLOY_USER"

log "Node.js 22 (nécessaire aux outils d'installation du projet)"
if ! command -v node >/dev/null 2>&1 || [ "$(node -p 'process.versions.node.split(".")[0]')" -lt 22 ]; then
  curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
  apt-get install -y nodejs
fi

log "Castor ${CASTOR_VERSION} (binaire statique, lanceur de tâches du projet)"
case "$(uname -m)" in
  x86_64) castor_arch=amd64 ;;
  aarch64|arm64) castor_arch=arm64 ;;
  *) die "architecture non prise en charge par Castor : $(uname -m)" ;;
esac
if ! command -v castor >/dev/null 2>&1 || ! castor --version 2>/dev/null | grep -q "${CASTOR_VERSION#v}"; then
  castor_url="https://github.com/jolicode/castor/releases/download/${CASTOR_VERSION}"
  castor_tmp="$(mktemp -d)"
  curl -fsSL "${castor_url}/castor.linux-${castor_arch}" -o "${castor_tmp}/castor.linux-${castor_arch}"
  curl -fsSL "${castor_url}/SHA256SUMS" -o "${castor_tmp}/SHA256SUMS"
  # Vérifie l'empreinte publiée avec la version avant d'installer.
  (cd "$castor_tmp" && grep " castor.linux-${castor_arch}\$" SHA256SUMS | sha256sum -c -) || die "empreinte de Castor invalide."
  install -m 0755 "${castor_tmp}/castor.linux-${castor_arch}" /usr/local/bin/castor
  rm -rf "$castor_tmp"
fi
castor --version

log "Pare-feu (ufw)"
ufw default deny incoming
ufw default allow outgoing
ufw allow "${SSH_PORT}/tcp" comment 'SSH'
ufw allow 80/tcp   comment 'Certificat public et redirection'
ufw allow 443/tcp  comment 'Application'
ufw allow 8443/tcp comment 'Association de la carte'
ufw allow 8883/tcp comment 'MQTT TLS de la carte'
ufw --force enable
echo "Rappel : un port publié par Docker contourne ufw. La protection est de ne publier que les ports prévus (voir compose.prod.yaml)."
echo "Pense aussi au pare-feu de l'hébergeur : mêmes ports (22, 80, 443, 8443, 8883)."

log "fail2ban (SSH)"
cat > /etc/fail2ban/jail.d/sshd.local <<EOF
[sshd]
enabled = true
port = ${SSH_PORT}
maxretry = 5
bantime = 1h
EOF
systemctl enable --now fail2ban
systemctl restart fail2ban

if [ "$(awk '/MemTotal/ {print int($2/1024)}' /proc/meminfo)" -lt 2048 ] && ! swapon --show | grep -q .; then
  log "Swap de ${SWAP_GB} Go (moins de 2 Go de RAM)"
  fallocate -l "${SWAP_GB}G" /swapfile
  chmod 600 /swapfile
  mkswap /swapfile
  swapon /swapfile
  grep -q '^/swapfile' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi

log "Dossier du projet : $APP_DIR"
install -d -m 755 -o "$DEPLOY_USER" -g "$DEPLOY_USER" "$APP_DIR"

if [ "$HARDEN_SSH" = 1 ]; then
  log "Durcissement SSH"
  cat > /etc/ssh/sshd_config.d/99-smartroom.conf <<EOF
PasswordAuthentication no
KbdInteractiveAuthentication no
PermitRootLogin no
EOF
  sshd -t || die "configuration SSH invalide, annulée."
  systemctl reload ssh
  echo "Mot de passe et root désactivés en SSH."
else
  echo
  echo "SSH non durci. Dans une SECONDE session, vérifier : ssh ${DEPLOY_USER}@<serveur>"
  echo "Puis relancer ce script avec HARDEN_SSH=1 pour interdire mot de passe et root."
fi

log "Terminé"
echo "Versions : $(docker --version) ; $(castor --version | head -n1) ; $(docker compose version) ; node $(node -v) ; git $(git --version | awk '{print $3}')"
echo "Suite : se connecter en ${DEPLOY_USER}, puis lancer scripts/server/deploy.sh (voir son en-tête)."
