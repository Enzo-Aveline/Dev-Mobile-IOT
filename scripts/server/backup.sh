#!/usr/bin/env bash
# Sauvegardes de SmartRoom (à lancer sur le serveur, depuis le compte de déploiement).
#
#   bash scripts/server/backup.sh run      sauvegarde maintenant
#   bash scripts/server/backup.sh cron     comme run, sortie écrite dans .security/backups/backup.log (pour cron, toutes les 3 h)
#   bash scripts/server/backup.sh list     liste les sauvegardes (date, âge, taille)
#   bash scripts/server/backup.sh verify   contrôle la dernière sauvegarde (âge, archives lisibles, fichiers clés)
#
# Chaque sauvegarde est un dossier .security/backups/auto-AAAAMMJJ-HHMMSS contenant :
#   influx.tar         export InfluxDB (influx backup)
#   secrets.tar.gz     .security (sans backups) et infra/.env : contient les secrets, permissions privées
#   complete           marqueur : le service backup-retention supprime le dossier après 7 jours.
# Une copie hors du serveur (chiffrée) reste à votre charge : ces fichiers sont sur le même disque.
set -euo pipefail
umask 077
cd "$(dirname "${BASH_SOURCE[0]}")/../.."

BACKUP_DIR="${BACKUP_DIR:-.security/backups}"
MAX_AGE_HOURS="${MAX_AGE_HOURS:-4}"   # une sauvegarde toutes les 3 h : alerte au-delà de 4 h
INFLUX_CONTAINER="${INFLUX_CONTAINER:-smartroom-data-influxdb-1}"
log() { printf '%s %s\n' "$(date '+%F %T')" "$*"; }
die() { printf '%s ERREUR : %s\n' "$(date '+%F %T')" "$*" >&2; exit 1; }

latest() { find "$BACKUP_DIR" -maxdepth 2 -name complete -path '*/auto-*' 2>/dev/null | sort | tail -n1 | xargs -r dirname; }
age_hours() { echo $(( ($(date +%s) - $(stat -c %Y "$1/complete" 2>/dev/null || stat -f %m "$1/complete")) / 3600 )); }

run() {
  [ -f infra/.env ] || die "infra/.env introuvable : lancer depuis le dossier du projet installé."
  docker inspect "$INFLUX_CONTAINER" >/dev/null 2>&1 || die "conteneur $INFLUX_CONTAINER absent : les services tournent-ils ?"
  INFLUX_TOKEN="$(awk -F= '$1=="INFLUX_TOKEN"{print substr($0,length($1)+2); exit}' infra/.env)"
  [ -n "$INFLUX_TOKEN" ] || die "INFLUX_TOKEN absent de infra/.env"
  export INFLUX_TOKEN

  local stamp dest tmp
  stamp="$(date +%Y%m%d-%H%M%S)"; dest="$BACKUP_DIR/auto-$stamp"; tmp="$dest.partial"
  mkdir -p "$BACKUP_DIR"; chmod 700 "$BACKUP_DIR"; mkdir -m 700 "$tmp"
  trap 'rm -rf "$tmp"' ERR

  log "InfluxDB : export"
  # Le jeton passe par l'environnement du processus, jamais par un argument de commande.
  docker exec -e INFLUX_TOKEN -e SSL_CERT_FILE=/trust/https-ca.pem "$INFLUX_CONTAINER" sh -c '
    influx backup --host https://localhost:8086 /tmp/b >/dev/null 2>&1 || exit 1
    tar -C /tmp/b -cf - .; rm -rf /tmp/b' > "$tmp/influx.tar" || die "échec de l'export InfluxDB"
  if ! { [ -s "$tmp/influx.tar" ] && tar -tf "$tmp/influx.tar" >/dev/null; }; then die "archive InfluxDB vide ou illisible"; fi

  log "Secrets : .security et infra/.env"
  tar -czf "$tmp/secrets.tar.gz" --exclude=.security/backups .security infra/.env
  tar -tzf "$tmp/secrets.tar.gz" >/dev/null || die "archive des secrets illisible"

  touch "$tmp/complete"
  mv "$tmp" "$dest"; trap - ERR
  log "OK : $dest ($(du -sh "$dest" | cut -f1)), conservée 7 jours par backup-retention"
}

list() {
  [ -d "$BACKUP_DIR" ] || { echo "Aucune sauvegarde ($BACKUP_DIR absent)."; return 0; }
  local B="" D="" G="" R="" Z=""
  if [ -t 1 ]; then B=$'\033[1m'; D=$'\033[2m'; G=$'\033[32m'; R=$'\033[31m'; Z=$'\033[0m'; fi
  local n=0 d name s when h idx sec state age
  printf '\n%sSauvegardes SmartRoom%s  %s(toutes les 3 h, conservées 7 jours)%s\n\n' "$B" "$Z" "$D" "$Z"
  printf '  %s%-19s  %-10s  %8s  %8s  %s%s\n' "$D" "DATE" "ÂGE" "INFLUXDB" "SECRETS" "ÉTAT" "$Z"
  for d in $(find "$BACKUP_DIR" -maxdepth 1 -type d -name 'auto-*' ! -name '*.partial' | sort -r); do
    [ -f "$d/complete" ] || continue
    name="$(basename "$d")"; s="${name#auto-}"
    when="${s:0:4}-${s:4:2}-${s:6:2} ${s:9:2}:${s:11:2}:${s:13:2}"
    h="$(age_hours "$d")"; if [ "$h" -lt 1 ]; then age="< 1 h"; else age="il y a ${h} h"; fi
    idx="$(du -h "$d/influx.tar" 2>/dev/null | cut -f1)"; sec="$(du -h "$d/secrets.tar.gz" 2>/dev/null | cut -f1)"
    if [ -s "$d/influx.tar" ] && [ -s "$d/secrets.tar.gz" ]; then state="${G}✓ complète${Z}"; else state="${R}✗ incomplète${Z}"; fi
    [ "$n" -gt 0 ] || state="$state  ${D}← dernière${Z}"
    printf '  %-19s  %-10s  %8s  %8s  %s\n' "$when" "$age" "${idx:--}" "${sec:--}" "$state"
    n=$((n+1))
  done
  if [ "$n" -eq 0 ]; then echo "  Aucune sauvegarde complète."; return 1; fi
  printf '\n  %s%d sauvegardes, %s au total dans %s%s\n\n' "$D" "$n" "$(du -sh "$BACKUP_DIR" | cut -f1)" "$BACKUP_DIR" "$Z"
}

verify() {
  local d; d="$(latest)"
  [ -n "$d" ] || die "aucune sauvegarde complète dans $BACKUP_DIR"
  local h; h="$(age_hours "$d")"; local ok=1
  echo "Dernière sauvegarde : $(basename "$d") (âge ${h} h)"
  if [ "$h" -gt "$MAX_AGE_HOURS" ]; then echo "  ✗ trop ancienne (plus de ${MAX_AGE_HOURS} h)"; ok=0; else echo "  ✓ récente"; fi
  if [ -s "$d/influx.tar" ] && tar -tf "$d/influx.tar" >/dev/null 2>&1; then echo "  ✓ influx.tar lisible ($(tar -tf "$d/influx.tar" | wc -l | tr -d ' ') fichiers)"; else echo "  ✗ influx.tar absent ou illisible"; ok=0; fi
  if [ -s "$d/secrets.tar.gz" ] && tar -tzf "$d/secrets.tar.gz" >/dev/null 2>&1; then
    local missing="" listing
    # Liste lue une fois : « tar | grep -q » échoue sous pipefail (grep quitte tôt, tar reçoit SIGPIPE).
    listing="$(tar -tzf "$d/secrets.tar.gz")"
    for f in infra/.env .security/compose.env .security/public/https-ca.pem; do grep -qxF "$f" <<<"$listing" || missing="$missing $f"; done
    if [ -z "$missing" ]; then echo "  ✓ secrets.tar.gz lisible, fichiers clés présents"; else echo "  ✗ secrets.tar.gz : fichiers manquants :$missing"; ok=0; fi
  else echo "  ✗ secrets.tar.gz absent ou illisible"; ok=0; fi
  if [ -f "$d/secrets.tar.gz" ]; then
    local perms; perms="$(stat -c %a "$d/secrets.tar.gz" 2>/dev/null || stat -f %Lp "$d/secrets.tar.gz")"
    if [ "$perms" = 600 ]; then echo "  ✓ permissions privées (600)"; else echo "  ✗ permissions $perms au lieu de 600"; ok=0; fi
  fi
  echo "Note : ce contrôle vérifie l'intégrité des archives, pas une restauration complète."
  [ "$ok" = 1 ]
}

case "${1:-run}" in
  run) run ;;
  cron)
    mkdir -p "$BACKUP_DIR"; logfile="$BACKUP_DIR/backup.log"
    { run; } >>"$logfile" 2>&1 || { echo "$(date '+%F %T') ÉCHEC de la sauvegarde" >>"$logfile"; exit 1; }
    tail -n 500 "$logfile" > "$logfile.tmp" && mv "$logfile.tmp" "$logfile" ;;
  list) list ;;
  verify) verify ;;
  *) echo "Usage : backup.sh run|cron|list|verify" >&2; exit 2 ;;
esac
