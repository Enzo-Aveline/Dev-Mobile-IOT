#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
config=infra/.env

read_setting() {
  awk -v key="$1" 'index($0, key "=") == 1 { print substr($0, length(key) + 2); exit }' "$config"
}

set_setting() {
  local temporary
  temporary=$(mktemp infra/.env.XXXXXX)
  awk -v key="$1" -v value="$2" '
    index($0, key "=") == 1 { if (!found) print key "=" value; found=1; next }
    { print }
    END { if (!found) print key "=" value }
  ' "$config" > "$temporary"
  chmod 600 "$temporary"
  mv "$temporary" "$config"
}

ensure_setting() {
  if [ -z "$(read_setting "$1")" ]; then set_setting "$1" "$2"; fi
}

secret() {
  od -An -N32 -tx1 /dev/urandom | tr -d ' \n'
}

case "${1:-setup}" in
  setup)
    docker info > /dev/null 2>&1 || { echo 'Démarre Docker Desktop, puis relance task up.' >&2; exit 1; }
    umask 077
    touch "$config"
    ensure_setting INFLUX_USERNAME smartroom_admin
    ensure_setting INFLUX_PASSWORD "$(secret)"
    ensure_setting INFLUX_TOKEN "$(secret)"
    ensure_setting INFLUX_ORG smartroom
    ensure_setting INFLUX_BUCKET smartroom
    ensure_setting INFLUX_RETENTION 30d
    ensure_setting MQTT_URL wss://broker.emqx.io:8084/mqtt
    ensure_setting MQTT_TOPIC_PREFIX smartroom/demo-7e4c918b
    ensure_setting ROOM_ID room-1
    ensure_setting DEVICE_ID esp32-1
    # Preserve existing credentials and detect the route again after a Wi-Fi change.
    lan_ip=${SMARTROOM_LAN_IP:-}
    if [ -z "$lan_ip" ] && command -v ip > /dev/null; then
      lan_ip=$(ip -4 route get 1.1.1.1 | awk '{for (i=1;i<=NF;i++) if ($i=="src") {print $(i+1); exit}}')
    fi
    if [[ ! "$lan_ip" =~ ^[0-9]+\.[0-9]+\.[0-9]+\.[0-9]+$ ]]; then
      echo 'Adresse du PC introuvable. Utilise SMARTROOM_LAN_IP=192.168.x.x task up.' >&2
      exit 1
    fi
    set_setting SMARTROOM_LAN_IP "$lan_ip"
    chmod 600 "$config"
    echo "Configuration prête pour $lan_ip (identifiants existants conservés)."
    ;;
  info)
    lan_ip=$(read_setting SMARTROOM_LAN_IP)
    printf 'Expo Go : exp://%s:8081\nAPI : http://%s:3001/health\nInfluxDB : http://127.0.0.1:8086\n' "$lan_ip" "$lan_ip"
    echo 'Les identifiants InfluxDB sont dans infra/.env.'
    echo 'Le téléphone doit pouvoir joindre le PC sur le réseau local. Source IoT : Arduino programmée ou Wokwi, une seule à la fois.'
    ;;
  qr)
    docker compose --env-file "$config" --env-file .security/compose.env -f compose.secure.yaml logs --no-log-prefix --no-color mobile | awk '
      /^▄▄/ { qr = $0 ORS; in_qr = 1; next }
      in_qr && /^█/ { qr = qr $0 ORS; next }
      in_qr { in_qr = 0 }
      END { if (qr != "") printf "%s", qr; else print "QR indisponible : consulter task logs." }
    '
    printf 'Expo Go : exp://%s:8081\n' "$(awk -F= '$1=="SECURITY_HOST"{print $2}' .security/compose.env)"
    ;;
  *) echo 'Usage : bash scripts/dev.sh setup|info|qr' >&2; exit 1 ;;
esac
