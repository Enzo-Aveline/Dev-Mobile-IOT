#pragma once

// Copier dans config.local.h avec `task arduino:smartroom:setup`.
// Remplir le Wi-Fi ici, sur le PC, jamais dans le chat.
#define SMARTROOM_WIFI_SSID ""
#define SMARTROOM_WIFI_PASSWORD ""

// Même installation logique que Wokwi : arrêter la simulation avant ce test.
#define SMARTROOM_MQTT_HOST "broker.emqx.io"
#define SMARTROOM_MQTT_PORT 8883
#define SMARTROOM_TOPIC_PREFIX "smartroom/demo-7e4c918b"
#define SMARTROOM_ROOM_ID "room-1"
// Alias conservé pour l'application et le collecteur existants.
#define SMARTROOM_DEVICE_ID "esp32-1"

// 0 = modèle inconnu/désactivé ; 11 = DHT11 ; 22 = DHT22.
// Ne pas choisir un protocole avant d'avoir identifié le capteur physique.
#ifndef SMARTROOM_DHT_TYPE
#define SMARTROOM_DHT_TYPE 0
#endif
#define SMARTROOM_DHT_PIN 2

// À activer seulement après identification et branchement d'un PIR numérique.
#ifndef SMARTROOM_HAS_PIR
#define SMARTROOM_HAS_PIR 0
#endif
// HC-SR501 : sortie 3,3 V, lue en analogique pour éviter le seuil HIGH 5 V
// des entrées numériques RA4M1. A0 est réservé au PIR, A5 à la LDR.
#define SMARTROOM_PIR_PIN A0
#define SMARTROOM_PIR_ANALOG_INPUT 1
#define SMARTROOM_PIR_HIGH_RAW 1638  // environ 2 V, ADC 12 bits / référence 5 V
#define SMARTROOM_PIR_LOW_RAW 655    // environ 0,8 V
#define SMARTROOM_PIR_WARMUP_MS 60000UL

// Les trois voyants utilisent la matrice intégrée : G=grande lampe,
// P=petite lampe, C=chauffage. Aucun câblage de LED externe n'est nécessaire.

// Optionnel : LDR entre 5 V et A5, résistance 10 kΩ entre A5 et GND.
// Les constantes sont celles du modèle Wokwi, à calibrer pour la vraie LDR.
#ifndef SMARTROOM_HAS_LDR
#define SMARTROOM_HAS_LDR 0
#endif
#define SMARTROOM_LDR_PIN A5
#define SMARTROOM_LDR_FIXED_OHMS 10000.0f
#define SMARTROOM_LDR_RL10_OHMS 50000.0f
#define SMARTROOM_LDR_GAMMA 0.7f

