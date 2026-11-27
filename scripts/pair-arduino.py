#!/usr/bin/env python3
"""Send a private one-time code over USB; never print it or pass it in argv."""
import os
import pathlib
import time
import serial
port = os.environ.get('ARDUINO_PORT', '/dev/ttyACM0')
code = pathlib.Path('.security/outbox/arduino-1-code.txt').read_text().strip()
if len(code) != 43:
    raise SystemExit('Créer un code avec task security:code -- arduino-1')
with serial.Serial(port, 115200, timeout=1, exclusive=True) as usb:
    time.sleep(2)
    usb.write(('enroll ' + code + '\n').encode())
    usb.flush()
    print('Code transmis par USB. Attente de la confirmation HTTPS…')
    deadline = time.monotonic() + 45
    while time.monotonic() < deadline:
        line = usb.readline().decode(errors='replace').strip()
        if line.startswith('Association HTTPS valide'):
            pathlib.Path('.security/outbox/arduino-1-code.txt').unlink(missing_ok=True)
            print('Arduino associé ; accès MQTT TLS temporaires reçus.')
            break
        if line.startswith('Association expiree') or line.startswith('Association :'):
            raise SystemExit(line)
    else:
        raise SystemExit('Pas de confirmation HTTPS. Vérifier le moniteur USB, le réseau et le certificat.')
