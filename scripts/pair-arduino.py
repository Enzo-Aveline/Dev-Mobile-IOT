#!/usr/bin/env python3
"""Send a private one-time code over USB; never print it or pass it in argv."""
import os
import pathlib
import time
from arduino_usb import serial_port, lines
port = os.environ.get('ARDUINO_PORT', '/dev/ttyACM0')
code = pathlib.Path('.security/outbox/arduino-1-code.txt').read_text().strip()
if len(code) != 43:
    raise SystemExit('Créer un code avec task security:code -- arduino-1')
with serial_port(port) as fd:
    time.sleep(2)
    os.write(fd, ('enroll ' + code + '\n').encode())
    print('Code transmis par USB. Attente de la confirmation HTTPS…', flush=True)
    for line in lines(fd, 55):
        if line.startswith(('Diagnostic HTTPS', 'Association HTTPS indisponible')):
            print(line, flush=True)
        if line.startswith('Association HTTPS valide'):
            pathlib.Path('.security/outbox/arduino-1-code.txt').unlink(missing_ok=True)
            print('Arduino associé ; accès MQTT TLS temporaires reçus.')
            break
        if line.startswith('Association expiree') or line.startswith('Association :'):
            raise SystemExit(line)
    else:
        raise SystemExit('Pas de confirmation HTTPS. Vérifier le moniteur USB, le réseau et le certificat.')
