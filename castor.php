<?php

// Miroir de Taskfile.yml : toute modification de l'un doit être répliquée dans l'autre.
define('CASTOR_USE_CHDIR', true);

use Castor\Attribute\AsArgument;
use Castor\Attribute\AsTask;

use function Castor\context;
use function Castor\io;
use function Castor\run;

const COMPOSE = 'docker compose --env-file infra/.env --env-file .security/compose.env -f compose.secure.yaml';
const COMPOSE_PROD = COMPOSE . ' -f compose.prod.yaml';
const SMARTROOM_DIR = 'hardware/uno-r4-smartroom';
const FQBN = 'arduino:renesas_uno:unor4wifi';

/** @param array<string,string> $environment */
function sh(string $command, array $environment = [], bool $tty = false): void
{
    $context = context();
    if ($environment) {
        $context = $context->withEnvironment($environment);
    }
    if ($tty) {
        $context = $context->withTty();
    }
    run($command, $context);
}

function compose(string $args, bool $tty = false, bool $prod = false): void
{
    sh(($prod ? COMPOSE_PROD : COMPOSE) . ' ' . $args, tty: $tty);
}

/** @param array<string,string> $environment */
function security(string $args, array $environment = []): void
{
    sh('node scripts/security.cjs ' . $args, $environment);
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
    security('up');
    qr();
}

#[AsTask(name: 'up:local', description: 'Tests locaux uniquement : comme up, sans certificat à installer sur le téléphone (HTTP sur le Wi-Fi)')]
function up_local(): void
{
    security('up', ['SMARTROOM_LOCAL_HTTP' => '1']);
    qr();
}

#[AsTask(description: 'Prépare les certificats et détecte l’adresse du PC')]
function setup(): void
{
    security('setup');
}

#[AsTask(description: 'Arrête les services en conservant les données')]
function down(): void
{
    security('down');
}

#[AsTask(description: 'Redémarre les services et prend en compte la configuration actuelle')]
function restart(): void
{
    security('restart');
    qr();
}

#[AsTask(description: "Affiche l'état des conteneurs et leurs adresses")]
function status(): void
{
    security('status');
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

#[AsTask(description: 'Affiche le QR code qui associe le téléphone (remplace l’association actuelle)')]
function pair(): void
{
    security('qr');
}

#[AsTask(name: 'logs', namespace: 'broker', description: 'Montre les connexions, déconnexions et abonnements du broker (sans mot de passe ni contenu)')]
function broker_logs(): void
{
    compose('logs --no-log-prefix --tail=200 secure-broker');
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
    sh('arduino-cli monitor --port ' . escapeshellarg(arduinoPort()) . ' --config baudrate=115200', tty: true);
}

#[AsTask(name: 'permissions', namespace: 'arduino', description: "Autorise durablement l'accès USB à l'Arduino branchée (sudo dans le terminal)")]
function arduino_permissions(): void
{
    sh('bash scripts/arduino-access.sh', tty: true);
}

#[AsTask(name: 'smartroom:setup', namespace: 'arduino', description: 'Installe les bibliothèques Arduino et prépare la configuration Wi-Fi privée')]
function arduino_smartroom_setup(): void
{
    run("arduino-cli lib install 'DHT sensor library@1.4.6' 'Adafruit Unified Sensor@1.1.15' 'PubSubClient@2.8' 'ArduinoJson@7.4.2' 'Crypto@0.4.0'");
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

#[AsTask(name: 'init', namespace: 'ota', description: 'Crée une seule fois la clé qui signe les mises à jour de l’Arduino (reste sur ce PC)')]
function ota_init(): void
{
    run("arduino-cli lib install 'Crypto@0.4.0'");
    run('node scripts/ota.cjs init');
}

#[AsTask(name: 'release', namespace: 'ota', description: 'Compile et signe une nouvelle version de l’Arduino pour ce serveur')]
function ota_release(string $host): void
{
    run('node scripts/ota.cjs release ' . escapeshellarg($host));
}

#[AsTask(name: 'publish', namespace: 'ota', description: 'Met la version signée à disposition de la carte (compte@serveur ; sans argument : ce PC)')]
function ota_publish(string $target = ''): void
{
    run('node scripts/ota.cjs publish ' . ($target === '' ? '' : escapeshellarg($target)));
}

#[AsTask(name: 'test', namespace: 'automation', description: 'Vérifie les règles locales et les contrats de réglages sans attendre les temporisations réelles')]
function automation_test(): void
{
    run('bash scripts/test-automation.sh');
}

#[AsTask(name: 'status', namespace: 'automation', description: 'Ancien diagnostic désactivé en mode sécurisé : utiliser l’application')]
function automation_status(): void
{
    compose('exec -T collector node automation-cli.js status');
}

#[AsTask(name: 'auto', namespace: 'automation', description: 'Ancien diagnostic désactivé en mode sécurisé : utiliser l’application')]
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
    run('npm --prefix enrollment test');
}

#[AsTask(name: 'setup', namespace: 'security', description: 'Prépare les certificats locaux et l’adresse HTTPS (SECURITY_HOST pour un VPS)')]
function security_setup(): void
{
    security('setup');
}

#[AsTask(name: 'code', namespace: 'security', description: 'Crée un code privé valable 10 minutes (ex. castor security:code mobile-1)')]
function security_code(#[AsArgument(description: 'arduino-1 | mobile-1 | api-1 | collector-1')] string $principal): void
{
    security('code ' . escapeshellarg($principal));
}

#[AsTask(name: 'revoke', namespace: 'security', description: 'Révoque les accès d’un appareil (ex. castor security:revoke mobile-1)')]
function security_revoke(#[AsArgument(description: 'arduino-1 | mobile-1 | api-1 | collector-1')] string $principal): void
{
    security('revoke ' . escapeshellarg($principal));
}

#[AsTask(name: 'arduino:pair', namespace: 'security', description: 'Transmet le dernier code Arduino par USB sans l’afficher')]
function security_arduino_pair(): void
{
    run('python3 scripts/pair-arduino.py');
}

#[AsTask(name: 'test', namespace: 'security', description: 'Teste l’enrôlement et un broker TLS isolé, sans modifier la pièce')]
function security_test(): void
{
    run('npm --prefix enrollment ci --no-audit --no-fund');
    run('npm --prefix enrollment test');
    run('node enrollment/test/integration.cjs');
}

#[AsTask(name: 'reconcile', namespace: 'privacy', description: 'Réapplique les effacements et la rétention après une restauration InfluxDB')]
function privacy_reconcile(): void
{
    run('node scripts/privacy.cjs reconcile');
}

// --- Production (serveur) : mêmes commandes avec le profil compose.prod.yaml (SMARTROOM_PROD=1).
// SECURITY_HOST doit contenir le nom de domaine du serveur.

#[AsTask(name: 'setup', namespace: 'prod', description: 'Production : prépare les certificats privés pour SECURITY_HOST (le domaine)')]
function prod_setup(): void
{
    security('setup', ['SMARTROOM_PROD' => '1']);
}

#[AsTask(name: 'up', namespace: 'prod', description: 'Production : construit et démarre tous les services avec Caddy (SECURITY_HOST = domaine)')]
function prod_up(): void
{
    security('up', ['SMARTROOM_PROD' => '1']);
}

#[AsTask(name: 'down', namespace: 'prod', description: 'Production : arrête les services en conservant les données')]
function prod_down(): void
{
    security('down', ['SMARTROOM_PROD' => '1']);
}

#[AsTask(name: 'restart', namespace: 'prod', description: 'Production : redémarre les services')]
function prod_restart(): void
{
    security('restart', ['SMARTROOM_PROD' => '1']);
}

#[AsTask(name: 'status', namespace: 'prod', description: 'Production : état des services')]
function prod_status(): void
{
    security('status', ['SMARTROOM_PROD' => '1']);
}

#[AsTask(name: 'logs', namespace: 'prod', description: 'Production : suit les journaux (Ctrl+C pour quitter)')]
function prod_logs(): void
{
    compose('logs -f --tail=50', tty: true, prod: true);
}

#[AsTask(name: 'code', namespace: 'prod', description: 'Production : crée un code privé de 10 minutes (ex. castor prod:code arduino-1)')]
function prod_code(#[AsArgument(description: 'arduino-1 | mobile-1 | api-1 | collector-1')] string $principal): void
{
    security('code ' . escapeshellarg($principal), ['SMARTROOM_PROD' => '1']);
}

#[AsTask(name: 'pair', namespace: 'prod', description: 'Production : affiche le QR code qui associe le téléphone')]
function prod_pair(): void
{
    security('qr', ['SMARTROOM_PROD' => '1']);
}

#[AsTask(name: 'revoke', namespace: 'prod', description: 'Production : révoque les accès d’un appareil (ex. castor prod:revoke mobile-1)')]
function prod_revoke(#[AsArgument(description: 'arduino-1 | mobile-1 | api-1 | collector-1')] string $principal): void
{
    security('revoke ' . escapeshellarg($principal), ['SMARTROOM_PROD' => '1']);
}

#[AsTask(name: 'backup', namespace: 'prod', description: 'Production : sauvegarde maintenant la base InfluxDB et les secrets (7 jours)')]
function prod_backup(): void
{
    sh('bash scripts/server/backup.sh run');
}

#[AsTask(name: 'backups', namespace: 'prod', description: 'Production : liste les sauvegardes (date, âge, taille)')]
function prod_backups(): void
{
    sh('bash scripts/server/backup.sh list');
}

#[AsTask(name: 'backup:verify', namespace: 'prod', description: 'Production : contrôle la dernière sauvegarde (âge, archives lisibles, fichiers clés)')]
function prod_backup_verify(): void
{
    sh('bash scripts/server/backup.sh verify');
}

#[AsTask(name: 'check', namespace: 'prod', description: 'Production : vérifie tout d’un coup (services, HTTPS, ports, MQTT, certificat, disque, sauvegardes)')]
function prod_check(): void
{
    sh('bash scripts/server/check.sh');
}
