<?php

define('CASTOR_USE_CHDIR', true);

use Castor\Attribute\AsTask;

use function Castor\io;
use function Castor\run;

const COMPOSE = 'docker compose --env-file infra/.env -f compose.yaml';
const SMARTROOM_DIR = 'hardware/uno-r4-smartroom';
const FQBN = 'arduino:renesas_uno:unor4wifi';

function compose(string $args, bool $tty = false): void
{
    run(COMPOSE . ' ' . $args, tty: $tty);
}

function arduinoPort(): string
{
    return getenv('ARDUINO_PORT') ?: '/dev/ttyACM0';
}

function requireUsbPort(string $message): void
{
    $port = arduinoPort();
    if (!is_readable($port) || !is_writable($port)) {
        io()->error($message);
        exit(1);
    }
}

#[AsTask(default: true, description: 'Lance tous les services locaux')]
function up(): void
{
    setup();
    compose('up -d --build --wait --wait-timeout 180');
    run('bash scripts/dev.sh info');
    qr();
}

#[AsTask(description: "Prépare les secrets locaux et détecte l'adresse du PC")]
function setup(): void
{
    run('bash scripts/dev.sh setup');
}

#[AsTask(description: 'Arrête les services en conservant les données')]
function down(): void
{
    compose('down');
}

#[AsTask(description: 'Redémarre les services et prend en compte la configuration actuelle')]
function restart(): void
{
    down();
    up();
}

#[AsTask(description: "Affiche l'état des conteneurs et leurs adresses")]
function status(): void
{
    compose('ps');
    run('bash scripts/dev.sh info');
}

#[AsTask(description: 'Suit les journaux de tous les services (Ctrl+C pour quitter)')]
function logs(): void
{
    compose('logs -f --tail=50', tty: true);
}

#[AsTask(description: 'Affiche le dernier QR code Expo')]
function qr(): void
{
    run('bash scripts/dev.sh qr');
}

#[AsTask(name: 'login', namespace: 'expo', description: 'Connecte Expo au même compte que sur le téléphone (session conservée)')]
function expo_login(): void
{
    compose('exec mobile npx expo login --no-browser', tty: true);
}

#[AsTask(name: 'whoami', namespace: 'expo', description: 'Affiche le compte Expo connecté dans Docker')]
function expo_whoami(): void
{
    compose('exec -T mobile npx expo whoami');
}

#[AsTask(name: 'stop', namespace: 'api', description: "Coupe uniquement l'API pour la recette")]
function api_stop(): void
{
    compose('stop api');
}

#[AsTask(name: 'start', namespace: 'api', description: "Relance l'API après une coupure")]
function api_start(): void
{
    compose('up -d --wait api');
}

#[AsTask(name: 'stop', namespace: 'collector', description: 'Coupe uniquement la collecte MQTT pour la recette')]
function collector_stop(): void
{
    compose('stop collector');
}

#[AsTask(name: 'start', namespace: 'collector', description: 'Relance la collecte MQTT après une coupure')]
function collector_start(): void
{
    compose('up -d --wait collector');
}

#[AsTask(name: 'build', namespace: 'arduino', description: 'Compile le premier test de la carte UNO R4 WiFi')]
function arduino_build(): void
{
    run('arduino-cli compile --fqbn ' . FQBN . ' --build-path .arduino-build/uno-r4-first-test hardware/uno-r4-first-test');
}

#[AsTask(name: 'upload', namespace: 'arduino', description: 'Envoie le test de clignotement sur l\'UNO R4 WiFi branchée en USB')]
function arduino_upload(): void
{
    requireUsbPort('Port USB inaccessible : vérifier la connexion et les permissions (voir hardware/uno-r4-first-test/README.md).');
    arduino_build();
    run('arduino-cli upload --verify --fqbn ' . FQBN . ' --port ' . escapeshellarg(arduinoPort()) . ' --input-dir .arduino-build/uno-r4-first-test');
}

#[AsTask(name: 'monitor', namespace: 'arduino', description: "Affiche les messages USB de l'Arduino (115200 bauds)")]
function arduino_monitor(): void
{
    run('arduino-cli monitor --port ' . escapeshellarg(arduinoPort()) . ' --config baudrate=115200', tty: true);
}

#[AsTask(name: 'permissions', namespace: 'arduino', description: "Autorise durablement l'accès USB à l'Arduino branchée (sudo dans le terminal)")]
function arduino_permissions(): void
{
    run('bash scripts/arduino-access.sh', tty: true);
}

#[AsTask(name: 'smartroom:setup', namespace: 'arduino', description: 'Installe les bibliothèques Arduino et prépare la configuration Wi-Fi privée')]
function arduino_smartroom_setup(): void
{
    run("arduino-cli lib install 'DHT sensor library@1.4.6' 'Adafruit Unified Sensor@1.1.15' 'PubSubClient@2.8' 'ArduinoJson@7.4.2'");
    run('test -f ' . SMARTROOM_DIR . '/config.local.h || install -m 600 ' . SMARTROOM_DIR . '/config.example.h ' . SMARTROOM_DIR . '/config.local.h');
}

#[AsTask(name: 'smartroom:build', namespace: 'arduino', description: 'Compile SmartRoom pour l\'UNO R4 WiFi physique')]
function arduino_smartroom_build(): void
{
    run('arduino-cli compile --fqbn ' . FQBN . ' --library shared/SmartRoomAutomation --build-path .arduino-build/uno-r4-smartroom ' . SMARTROOM_DIR);
}

#[AsTask(name: 'smartroom:upload', namespace: 'arduino', description: "Compile et envoie SmartRoom sur l'UNO R4 WiFi branchée en USB")]
function arduino_smartroom_upload(): void
{
    if (!is_file(SMARTROOM_DIR . '/config.local.h')) {
        io()->error('Exécuter castor arduino:smartroom:setup puis remplir config.local.h (Wi-Fi et capteurs identifiés).');
        exit(1);
    }
    requireUsbPort('Port USB inaccessible : vérifier le branchement et les permissions.');
    arduino_smartroom_build();
    run('arduino-cli upload --verify --fqbn ' . FQBN . ' --port ' . escapeshellarg(arduinoPort()) . ' --input-dir .arduino-build/uno-r4-smartroom');
}

#[AsTask(name: 'test', namespace: 'automation', description: 'Vérifie les règles locales et les contrats de réglages sans attendre les temporisations réelles')]
function automation_test(): void
{
    run('bash scripts/test-automation.sh');
}

#[AsTask(name: 'status', namespace: 'automation', description: 'Lire les décisions et réglages confirmés par la carte')]
function automation_status(): void
{
    compose('exec -T collector node automation-cli.js status');
}

#[AsTask(name: 'auto', namespace: 'automation', description: 'Annuler les commandes manuelles et revenir en automatique')]
function automation_auto(): void
{
    compose('exec -T collector node automation-cli.js auto');
}

#[AsTask(description: 'Vérifie API, collecteur et TypeScript dans Docker')]
function test(): void
{
    setup();
    compose('run --rm --build --no-deps api npm test');
    compose('run --rm --build --no-deps collector npm test');
    compose('run --rm --build --no-deps mobile npm run typecheck');
}
