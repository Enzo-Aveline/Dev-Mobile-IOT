#!/usr/bin/env bash
# Contrôle rapide de la production : un ✓ ou un ✗ par vérification, code retour non nul s'il y a un échec.
#
#   bash scripts/server/check.sh                  sur le serveur (tout)
#   CHECK_REMOTE_ONLY=1 DOMAIN=smartroom.frize.xyz bash scripts/server/check.sh
#                                                 depuis n'importe quelle machine : seulement ce qui est visible d'Internet
# shellcheck disable=SC2015  # ok/ko/warn réussissent toujours : « A && ok || ko » est voulu.
set -uo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/../.." || exit 1

# Mode cron : bash scripts/server/check.sh cron
#   .security/check.last.log     détail du dernier contrôle (sans couleurs)
#   .security/check.history.log  une ligne par contrôle (OK / ÉCHEC + ✗ éventuels), 500 lignes max
if [ "${1:-}" = cron ]; then
  umask 077
  last=.security/check.last.log; hist=.security/check.history.log
  bash "${BASH_SOURCE[0]}" 2>&1 | sed 's/\x1b\[[0-9;]*m//g' > "$last"; rc=${PIPESTATUS[0]}
  if [ "$rc" = 0 ]; then line="OK"; else line="ÉCHEC : $(grep '✗' "$last" | sed 's/^ *✗ //' | paste -sd ';' -)"; fi
  echo "$(date '+%F %T') $line" >> "$hist"
  tail -n 500 "$hist" > "$hist.tmp" && mv "$hist.tmp" "$hist"
  exit "$rc"
fi

REMOTE_ONLY="${CHECK_REMOTE_ONLY:-0}"
DOMAIN="${DOMAIN:-}"
[ -n "$DOMAIN" ] || DOMAIN="$(awk -F= '$1=="SECURITY_HOST"{print $2}' .security/compose.env 2>/dev/null)"
[ -n "$DOMAIN" ] || { echo "Domaine inconnu : définir DOMAIN=…" >&2; exit 2; }
EXPECTED_PORTS="${EXPECTED_PORTS:-22 80 443 8443 8883 8086}"
fail=0
ok()   { printf '  \033[32m✓\033[0m %s\n' "$*"; }
ko()   { printf '  \033[31m✗\033[0m %s\n' "$*"; fail=1; }
warn() { printf '  \033[33m!\033[0m %s\n' "$*"; }
title() { printf '\n\033[1m%s\033[0m\n' "$*"; }

echo "Contrôle de https://$DOMAIN"

if [ "$REMOTE_ONLY" != 1 ]; then
  title "Services"
  expected="api backup-retention caddy collector enrollment influxdb secure-broker secure-mqtt"
  ps="$(docker compose --env-file infra/.env --env-file .security/compose.env -f compose.secure.yaml -f compose.prod.yaml ps --format '{{.Service}} {{.State}} {{.Health}}' 2>/dev/null)"
  [ -n "$ps" ] || ko "docker compose ne répond pas (services arrêtés ? droits ?)"
  for s in $expected; do
    line="$(printf '%s\n' "$ps" | awk -v s="$s" '$1==s')"
    state="$(echo "$line" | awk '{print $2}')"; health="$(echo "$line" | awk '{print $3}')"
    if [ "$state" != running ]; then ko "$s : ${state:-absent}"
    elif [ -n "$health" ] && [ "$health" != healthy ]; then ko "$s : $health"
    else ok "$s : ${health:-running}"; fi
  done
fi

title "Accès public"
code="$(curl -sS -m 15 -o /dev/null -w '%{http_code}' "https://$DOMAIN/health" 2>/dev/null)"
[ "$code" = 200 ] && ok "https://$DOMAIN/health répond 200" || ko "https://$DOMAIN/health répond ${code:-rien}"
code="$(curl -sS -m 15 -o /dev/null -w '%{http_code}' "https://$DOMAIN/api/v1/state" 2>/dev/null)"
[ "$code" = 401 ] && ok "API sans jeton refusée (401)" || ko "API sans jeton : ${code:-rien} (401 attendu)"
code="$(curl -sS -m 15 -o /dev/null -w '%{http_code}' "https://$DOMAIN:8086/health" 2>/dev/null)"
[ "$code" = 200 ] && ok "InfluxDB joignable sur le port 8086 (200)" || warn "InfluxDB sur 8086 : ${code:-rien}"
code="$(curl -sk -m 15 -o /dev/null -w '%{http_code}' "https://$DOMAIN:8443/health" 2>/dev/null)"
[ "$code" = 200 ] && ok "enrôlement joignable sur 8443 (pour la carte)" || ko "enrôlement sur 8443 : ${code:-rien}"
code="$(curl -sS -m 15 -o /dev/null -w '%{http_code}' "http://$DOMAIN/" 2>/dev/null)"
case "$code" in 301|302|307|308) ok "http redirigé vers https ($code)";; *) ko "http : ${code:-rien} (redirection attendue)";; esac

title "Certificat public"
end="$(echo | openssl s_client -connect "$DOMAIN:443" -servername "$DOMAIN" 2>/dev/null | openssl x509 -noout -enddate 2>/dev/null | cut -d= -f2)"
if [ -n "$end" ]; then
  days=$(( ( $(date -d "$end" +%s 2>/dev/null || date -j -f '%b %e %T %Y %Z' "$end" +%s) - $(date +%s) ) / 86400 ))
  [ "$days" -gt 20 ] && ok "valide encore $days jours" || ko "expire dans $days jours (renouvellement automatique en échec ?)"
else ko "certificat illisible"; fi

title "Broker MQTT"
res="$(python3 -I - "$DOMAIN" <<'EOF' 2>&1
import socket, ssl, struct, sys
host = sys.argv[1]
ctx = ssl.create_default_context(); ctx.check_hostname = False; ctx.verify_mode = ssl.CERT_NONE  # CA privée
try:
    s = ctx.wrap_socket(socket.create_connection((host, 8883), timeout=10), server_hostname=host)
    cid = b"check-anon"; var = b"\x00\x04MQTT\x04\x02\x00\x0a" + struct.pack("!H", len(cid)) + cid
    s.sendall(b"\x10" + bytes([len(var)]) + var)
    r = s.recv(4)
    print("refused" if len(r) == 4 and r[3] != 0 else ("accepted" if len(r) == 4 else "closed"))
except Exception as e:
    print("error", type(e).__name__)
EOF
)"
case "$res" in
  refused|closed) ok "connexion sans identifiants refusée" ;;
  accepted) ko "le broker ACCEPTE une connexion anonyme" ;;
  *) ko "port 8883 injoignable ($res)" ;;
esac
code="$(curl --http1.1 -sS -m 6 -o /dev/null -w '%{http_code}' -H 'Connection: Upgrade' -H 'Upgrade: websocket' -H 'Sec-WebSocket-Version: 13' -H 'Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==' -H 'Sec-WebSocket-Protocol: mqtt' -H "Origin: https://$DOMAIN" "https://$DOMAIN/mqtt" 2>/dev/null)"
[ "$code" = 101 ] && ok "WebSocket du téléphone accepté (101)" || ko "WebSocket /mqtt : ${code:-rien} (101 attendu)"

if [ "$REMOTE_ONLY" != 1 ]; then
  title "Serveur"
  unexpected=""
  for p in $(ss -tlnH 2>/dev/null | awk '{print $4}' | grep -v -E '^(127\.|\[::1\]|::1)' | sed 's/.*://' | sort -un); do
    case " $EXPECTED_PORTS " in *" $p "*) ;; *) unexpected="$unexpected $p";; esac
  done
  [ -z "$unexpected" ] && ok "seuls les ports prévus écoutent ($EXPECTED_PORTS)" || ko "ports inattendus ouverts :$unexpected"
  use="$(df -P / | awk 'NR==2 {gsub("%","",$5); print $5}')"
  [ "${use:-100}" -lt 80 ] && ok "disque utilisé à ${use} %" || ko "disque utilisé à ${use} % (80 % max)"

  title "Sauvegardes"
  bash scripts/server/backup.sh verify >/tmp/smartroom-verify.$$ 2>&1 && ok "$(head -n1 /tmp/smartroom-verify.$$)" || { ko "sauvegarde à vérifier :"; sed 's/^/      /' /tmp/smartroom-verify.$$; }
  rm -f /tmp/smartroom-verify.$$
  crontab -l 2>/dev/null | grep -q 'scripts/server/backup.sh' && ok "tâche cron de sauvegarde installée" || ko "pas de tâche cron : relancer deploy.sh"
fi

echo
if [ "$fail" = 0 ]; then printf '\033[32mTout est bon.\033[0m\n'; else printf '\033[31mAu moins un contrôle a échoué.\033[0m\n'; fi
exit "$fail"
