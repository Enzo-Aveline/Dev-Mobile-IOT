#!/usr/bin/env bash
set -euo pipefail

port=${ARDUINO_PORT:-/dev/ttyACM0}
properties=$(udevadm info --query=property --name="$port")
property() { awk -F= -v key="$1" '$1 == key { print substr($0, length(key)+2); exit }' <<< "$properties"; }
vendor=$(property ID_VENDOR_ID)
serial=$(property ID_SERIAL_SHORT)
uid=$(id -u)
if [[ "$vendor" != 2341 || ! "$serial" =~ ^[A-Za-z0-9_-]+$ || "$uid" == 0 ]]; then
  echo "Lancer depuis le compte utilisateur avec une Arduino officielle connectée en USB." >&2
  exit 1
fi

# L'accès concerne uniquement cette carte (numéro de série), y compris après
# réénumération USB. Le mot de passe sudo est saisi uniquement dans le terminal.
rule="SUBSYSTEM==\"tty\", KERNEL==\"ttyACM*\", ATTRS{idVendor}==\"2341\", ATTRS{serial}==\"$serial\", OWNER=\"$uid\", MODE=\"0600\""
if [[ "${1:-}" == --print-rule ]]; then
  printf '%s\n' "$rule"
  exit 0
fi
temporary=$(mktemp)
trap 'rm -f "$temporary"' EXIT
printf '# SmartRoom : accès à une seule Arduino pour UID %s.\n%s\n' "$uid" "$rule" > "$temporary"
sudo install -m 0644 "$temporary" /etc/udev/rules.d/99-smartroom-arduino.rules
sudo udevadm control --reload-rules
sudo udevadm trigger --action=change --subsystem-match=tty --sysname-match="${port##*/}"
sudo udevadm settle
test -r "$port" && test -w "$port"
echo "Accès USB rétabli et conservé aux prochains branchements pour cette Arduino."
