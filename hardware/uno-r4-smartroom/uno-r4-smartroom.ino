#include <Arduino.h>
#include <Arduino_LED_Matrix.h>
#include <ArduinoJson.h>
#include <DHT.h>
#include <PubSubClient.h>
#include <WiFiS3.h>
#include <WiFiSSLClient.h>
#include <RTC.h>
#include <AutomationProtocol.h>
#include <SensorHistory.h>
#include "automation_storage.h"
#include "ldr_sensor.h"
#include <cmath>

#if __has_include("config.local.h")
#include "config.local.h"
#else
#include "config.example.h"
#endif

static_assert(SMARTROOM_DHT_TYPE == 0 || SMARTROOM_DHT_TYPE == 11 || SMARTROOM_DHT_TYPE == 22,
              "Choisir 0 (inconnu), 11 (DHT11) ou 22 (DHT22)");
#include "enrollment_client.h"
SecureAssociation association;
#if SMARTROOM_HAS_PIR && SMARTROOM_HAS_LDR
static_assert(SMARTROOM_PIR_PIN != SMARTROOM_LDR_PIN, "Le PIR et la LDR doivent utiliser des broches distinctes");
#endif

WiFiSSLClient transport;
PubSubClient mqtt(transport);
ArduinoLEDMatrix matrix;
smartroom::AutomationProtocol automation(SMARTROOM_HAS_LDR, saveAutomationSettings);
bool matrixReady = false;
bool largeOn = false;
bool smallOn = false;
bool heatingOn = false;
#if SMARTROOM_DHT_TYPE != 0
DHT dht(SMARTROOM_DHT_PIN, SMARTROOM_DHT_TYPE);
#endif

const String prefix = SMARTROOM_TOPIC_PREFIX;
const String pingTopic = prefix + "/probe/ping";
const String ackTopic = prefix + "/probe/ack";
const String statusTopic = prefix + "/device/status";
const String sensorTopic = prefix + "/sensors/room";
const String presenceTopic = prefix + "/sensors/presence";
const String lightTopic = prefix + "/sensors/light";
const String largeSetTopic = prefix + "/led/set";
const String largeStateTopic = prefix + "/led/state";
const String smallSetTopic = prefix + "/lamp/small/set";
const String smallStateTopic = prefix + "/lamp/small/state";
const String heatingSetTopic = prefix + "/heating/set";
const String heatingStateTopic = prefix + "/heating/state";
String clientId;
smartroom::SensorHistory history;
const String historyTopic = prefix + "/history/sample";
const String historyAck = prefix + "/history/ack";
uint32_t historyEpoch = 0, historySyncTick = 0;

constexpr unsigned long SAMPLE_MS = 5000;
unsigned long lastSample = 0;
unsigned long lastWifiAttempt = 0;
unsigned long lastMqttAttempt = 0;
unsigned long lastStatusLog = 0;
unsigned long lastPresencePoll = 0;
unsigned long lastPresencePublish = 0;
unsigned long lastPresenceInvalidLog = 0;
unsigned long lastPresenceStatusLog = 0;
int lastPresenceRaw = -1;
bool wifiAttempted = false;
bool mqttAttempted = false;
bool wifiWasConnected = false;
bool mqttWasConnected = false;
bool motion = false;
bool pirReady = false;
bool presenceSampleValid = false;
bool presencePending = true;
bool largeStatePending = true;
bool smallStatePending = true;
bool heatingStatePending = true;
bool automationPending = true;
bool rtcSynchronized = false;
unsigned long lastClockSync = 0;
bool clockAttempted = false;
unsigned long lastAutomationPublish = 0;
unsigned long lastControl = 0;

int currentMinute() {
  if (!rtcSynchronized) return -1;
  RTCTime t;
  if (!RTC.getTime(t)) { rtcSynchronized = false; return -1; }
  return smartroom::parisMinute(t.getUnixTime());
}

void syncClock() {
  const uint32_t now = millis();
  if (clockAttempted && now - lastClockSync < (rtcSynchronized ? 1800000UL : 30000UL)) return;
  clockAttempted = true; lastClockSync = now;
  const unsigned long epoch = WiFi.getTime();
  if (epoch < 1704067200UL) return;
  RTCTime t(static_cast<time_t>(epoch));
  if (RTC.setTime(t)) {
    rtcSynchronized = true;
    historyEpoch = epoch; historySyncTick = millis();
    Serial.println("Horloge UTC synchronisee ; horaires Europe/Paris actifs, RTC autonome hors ligne");
  }
}

void applyAutomation(bool force = false) {
  if (!force && millis() - lastControl < 100) return;
  lastControl = millis();
  const smartroom::Decision before = automation.core.output;
  const smartroom::Decision after = automation.core.evaluate(millis(),currentMinute());
  const bool displayChanged = largeOn != after.large || smallOn != after.small || heatingOn != after.heating;
  largeStatePending |= largeOn != after.large;
  smallStatePending |= smallOn != after.small;
  heatingStatePending |= heatingOn != after.heating ||
    std::strcmp(before.heatingReason,after.heatingReason) != 0 ||
    ((std::isfinite(before.setpoint) || std::isfinite(after.setpoint)) && before.setpoint != after.setpoint);
  largeOn = after.large; smallOn = after.small; heatingOn = after.heating;
  if (displayChanged) renderIndicators();
  automationPending |= !smartroom::sameDecision(before,after);
}

void renderIndicators() {
  if (!matrixReady) return;
  // Trois caractères indépendants : G (grande), P (petite), C (chauffage).
  // Colonnes 0-2, 4-6, 8-10 ; une colonne vide sépare chaque indicateur.
  static const uint8_t glyphs[3][5] = {
    {0b111, 0b100, 0b101, 0b101, 0b111},
    {0b111, 0b101, 0b111, 0b100, 0b100},
    {0b111, 0b100, 0b100, 0b100, 0b111}
  };
  const bool enabled[3] = {largeOn, smallOn, heatingOn};
  uint8_t frame[8][12] = {};
  for (uint8_t indicator = 0; indicator < 3; ++indicator) {
    if (!enabled[indicator]) continue;
    for (uint8_t row = 0; row < 5; ++row) {
      for (uint8_t col = 0; col < 3; ++col) {
        frame[row + 1][indicator * 4 + col] = (glyphs[indicator][row] >> (2 - col)) & 1;
      }
    }
  }
  matrix.renderBitmap(frame, 8, 12);
  Serial.print("MATRIX G=");
  Serial.print(largeOn ? 1 : 0);
  Serial.print(" P=");
  Serial.print(smallOn ? 1 : 0);
  Serial.print(" C=");
  Serial.println(heatingOn ? 1 : 0);
}

bool publishJson(const String& topic, const JsonDocument& doc, bool retained = false) {
  if (!mqtt.connected()) return false;
  char payload[1400];
  if (measureJson(doc) >= sizeof(payload)) {
    Serial.println("JSON trop long ; publication abandonnee");
    return false;
  }
  serializeJson(doc, payload, sizeof(payload));
  const bool sent = mqtt.publish(topic.c_str(), payload, retained);
  Serial.print(sent ? "TX " : "TX failed ");
  Serial.print(topic);
  Serial.print(" ");
  Serial.println(payload);
  return sent;
}

void metadata(JsonDocument& doc) {
  doc["version"] = 1;
  doc["room"] = SMARTROOM_ROOM_ID;
  doc["device"] = SMARTROOM_DEVICE_ID;
  doc["uptimeMs"] = static_cast<uint32_t>(millis());
}

void publishLamp(bool small) {
  if (!matrixReady) return;
  JsonDocument doc;
  // État appliqué au tampon de la matrice ; pas de retour optique.
  doc["on"] = small ? smallOn : largeOn;
  const bool sent = publishJson(small ? smallStateTopic : largeStateTopic, doc, true);
  if (small) smallStatePending = !sent; else largeStatePending = !sent;
}

void publishHeating() {
  if (!matrixReady) return;
  JsonDocument doc;
  metadata(doc);
  doc["on"] = heatingOn;
  const auto& s = automation.core.output;
  if (std::isfinite(s.setpoint)) doc["setpoint"] = s.setpoint; else doc["setpoint"] = nullptr;
  doc["reason"] = s.heatingReason;
  heatingStatePending = !publishJson(heatingStateTopic, doc, true);
}

void publishControl() {
  if (!mqtt.connected()) return;
  if (largeStatePending) publishLamp(false);
  if (smallStatePending) publishLamp(true);
  if (heatingStatePending) publishHeating();
  if (automationPending || millis() - lastAutomationPublish >= SAMPLE_MS) {
    JsonDocument d; metadata(d); automation.stateJson(d);
    automationPending = !publishJson(prefix + "/automation/state",d,false);
    lastAutomationPublish = millis();
  }
  if (automation.configPending) {
    JsonDocument d; automation.configJson(d); metadata(d);
    automation.configPending = !publishJson(prefix + "/automation/config/state",d,true);
  }
  JsonDocument ack;
  if (automation.acknowledgment(ack)) {
    metadata(ack);
    if (publishJson(prefix + "/automation/ack",ack,false)) automation.acknowledged();
  }
}

void onMessage(char* topic, byte* payload, unsigned int length) {
  if (length == 0 || length > 1024) return;
  const String incoming(topic);
  if (incoming == historyAck) { history.confirm(payload,length); return; }
  if (incoming == pingTopic) {
    if (length > 100) return;
    // PubSubClient builds the reply in the buffer that still holds this payload: without a copy,
    // the first bytes of a QoS 0 identifier are overwritten and the app never recognises it.
    byte reply[100];
    memcpy(reply, payload, length);
    mqtt.publish(ackTopic.c_str(), reply, length, false);
    return;
  }
  if (incoming.startsWith(prefix + "/") && automation.command(incoming.substring(prefix.length()+1).c_str(),payload,length,millis())) {
    applyAutomation(true); automationPending = true; publishControl(); return;
  }
  const bool small = incoming == smallSetTopic;
  const bool heating = incoming == heatingSetTopic;
  if (!small && !heating && incoming != largeSetTopic) return;
  if (length > 100) return;
  if (!matrixReady) {
    Serial.println("Commande rejetee : matrice LED indisponible");
    return;
  }
  JsonDocument command;
  if (deserializeJson(command, payload, length) || !command.is<JsonObject>() ||
      !command["on"].is<bool>()) {
    Serial.println("Commande rejetee : champ on booleen attendu");
    return;
  }
  const bool on = command["on"].as<bool>();
  if (heating) automation.core.overrideHeating(on,millis());
  else automation.core.overrideLamp(small,on,millis());
  applyAutomation(true);
  if (heating) publishHeating(); else publishLamp(small);
  automationPending = true; publishControl();
}

void pollPresence() {
#if SMARTROOM_HAS_PIR
  // Le PIR doit se stabiliser. Pas d'absence/mouvement inventé pendant ce délai.
  if (!pirReady) {
    if (millis() < SMARTROOM_PIR_WARMUP_MS) return;
    pirReady = true;
  }
  if (millis() - lastPresencePoll < 100) return;
  lastPresencePoll = millis();
#if SMARTROOM_PIR_ANALOG_INPUT
  const int raw = analogRead(SMARTROOM_PIR_PIN);
  lastPresenceRaw = raw;
  // Niveau 3,3 V correctement reconnu sur l'ADC 5 V de l'UNO R4.
  // Une tension intermédiaire ne produit pas de nouvel état de présence.
  if (raw < 0 || raw > 4095 || (raw > SMARTROOM_PIR_LOW_RAW && raw < SMARTROOM_PIR_HIGH_RAW)) {
    presenceSampleValid = false;
    if (millis() - lastPresenceInvalidLog >= SAMPLE_MS) {
      lastPresenceInvalidLog = millis();
      Serial.print("PIR entree invalide/indeterminee raw="); Serial.println(raw);
    }
    return;
  }
  const bool currentMotion = raw >= SMARTROOM_PIR_HIGH_RAW;
#else
  const bool currentMotion = digitalRead(SMARTROOM_PIR_PIN) == HIGH;
#endif
  presenceSampleValid = true;
  automation.core.sampleMotion(currentMotion,millis());
  if (currentMotion != motion) {
    motion = currentMotion;
    smartroom::HistorySample transition;
    transition.tick = millis(); transition.motion = motion;
    history.add(transition);
    presencePending = true;
    Serial.print("PIR motion=");
    Serial.println(motion ? "true" : "false");
#if SMARTROOM_PIR_ANALOG_INPUT
    Serial.print("PIR transition raw="); Serial.print(lastPresenceRaw);
    Serial.print(" uptimeMs="); Serial.println(millis());
#endif
  }
  if (millis() - lastPresenceStatusLog >= SAMPLE_MS) {
    lastPresenceStatusLog = millis();
    Serial.print("PIR sample");
#if SMARTROOM_PIR_ANALOG_INPUT
    Serial.print(" raw="); Serial.print(lastPresenceRaw);
#endif
    Serial.print(" motion="); Serial.print(motion ? 1 : 0);
    Serial.print(" occupied="); Serial.print(static_cast<int>(automation.core.output.occupied));
    Serial.print(" uptimeMs="); Serial.println(millis());
  }
  if (mqtt.connected() && (presencePending || millis() - lastPresencePublish >= SAMPLE_MS)) {
    JsonDocument doc;
    metadata(doc);
    doc["bufferedHistory"] = true;
    doc["motion"] = motion;
#if SMARTROOM_PIR_ANALOG_INPUT
    doc["adcRaw"] = lastPresenceRaw;
#endif
    presencePending = !publishJson(presenceTopic, doc);
    lastPresencePublish = millis();
  }
#endif
}

void sampleSensors() {
  smartroom::HistorySample sample;
  sample.tick = millis();
  sample.periodic = true;
  sample.large = largeOn; sample.small = smallOn; sample.heating = heatingOn;
#if SMARTROOM_HAS_PIR
  if (pirReady && presenceSampleValid) sample.motion = motion;
#endif
#if SMARTROOM_DHT_TYPE != 0
  const float temperature = dht.readTemperature();
  const float humidity = dht.readHumidity();
  automation.core.sampleTemperature(temperature,millis());
  if (std::isfinite(temperature) && std::isfinite(humidity) &&
      temperature >= -40 && temperature <= 80 && humidity >= 0 && humidity <= 100) {
    Serial.print("DHT temperature=");
    Serial.print(temperature, 1);
    Serial.print(" C humidity=");
    Serial.println(humidity, 1);
    JsonDocument doc;
    sample.temperature = temperature; sample.humidity = humidity;
    doc["bufferedHistory"] = true;
    doc["temperature"] = temperature;
    doc["humidity"] = humidity;
    publishJson(sensorTopic, doc);
  } else {
    Serial.println("DHT invalide : verifier modele, alimentation, DATA et resistance de rappel");
  }
#endif
#if SMARTROOM_HAS_LDR
  const unsigned int raw = analogRead(SMARTROOM_LDR_PIN);
  // Même alimentation pour le pont diviseur et la référence ADC 5 V.
  // Ce calcul physique n'utilise pas la calibration ESP32 de la simulation.
  const float lux = dividerLux(raw,4095,SMARTROOM_LDR_FIXED_OHMS,
                              SMARTROOM_LDR_RL10_OHMS,SMARTROOM_LDR_GAMMA);
  const bool valid = std::isfinite(lux) && lux >= 0.1f && lux <= 100000;
  automation.core.sampleLight(lux,valid,millis());
  JsonDocument doc;
  metadata(doc);
  doc["adcRaw"] = raw;
  sample.lightPresent = true; sample.lux = valid ? lux : NAN;
  doc["bufferedHistory"] = true;
  doc["conversion"] = "uno-r4-divider-v2";
  doc["estimated"] = true;
  doc["valid"] = valid;
  Serial.print("LDR raw="); Serial.print(raw);
  Serial.print(" lux_estimate="); Serial.println(valid ? lux : NAN,1);
  if (valid) doc["lux"] = lux; else doc["lux"] = nullptr;
  publishJson(lightTopic, doc);
#endif
  history.add(sample);
}

// Last step before a verified update: leave cleanly, the board restarts by itself.
void leaveBroker() {
  if (mqtt.connected()) { mqtt.publish(statusTopic.c_str(),"offline",true); mqtt.disconnect(); }
  transport.stop();
  mqttWasConnected = false;
}

bool networkReady() {
  const unsigned long now = millis();
  if (SMARTROOM_WIFI_SSID[0] == '\0') {
    if (now - lastStatusLog >= SAMPLE_MS) {
      lastStatusLog = now;
      Serial.println("WiFi non configure : remplir config.local.h puis televerser a nouveau");
    }
    return false;
  }
  if (WiFi.status() != WL_CONNECTED) {
    if (wifiWasConnected) {
      Serial.println("WiFi perdu ; reconnexion automatique");
      mqtt.disconnect();
      transport.stop();
      mqttWasConnected = false;
    }
    wifiWasConnected = false;
    if (!wifiAttempted || now - lastWifiAttempt >= 15000) {
      wifiAttempted = true;
      lastWifiAttempt = now;
      Serial.println("Connexion WiFi en cours");
      WiFi.disconnect();
      if (SMARTROOM_WIFI_PASSWORD[0] == '\0') WiFi.begin(SMARTROOM_WIFI_SSID);
      else WiFi.begin(SMARTROOM_WIFI_SSID, SMARTROOM_WIFI_PASSWORD);
    }
    return false;
  }
  if (!wifiWasConnected) {
    wifiWasConnected = true;
    mqttAttempted = false;
    Serial.print("WiFi connecte ; IP=");
    Serial.println(WiFi.localIP());
  }
  syncClock();
  return true;
}

void maintainMqtt() {
  if (association.maintain()) {
    if (association.issuerEpoch >= 1704067200UL) {
      historyEpoch = association.issuerEpoch; historySyncTick = millis();
    }
    mqtt.disconnect(); transport.stop(); mqttWasConnected=false; mqttAttempted=false;
    transport.setCACert(association.ca.c_str());
    mqtt.setServer(association.brokerHost.c_str(),association.brokerPort);
  }
  if (!association.valid()) {
    if (mqtt.connected()) { mqtt.publish(statusTopic.c_str(),"offline",true); mqtt.disconnect(); }
    return;
  }
  if (mqtt.connected()) {
    mqtt.loop();
    return;
  }
  if (mqttWasConnected) {
    Serial.println("MQTT perdu ; reconnexion automatique");
    mqttWasConnected = false;
  }
  if (mqttAttempted && millis() - lastMqttAttempt < 5000) return;
  mqttAttempted = true;
  lastMqttAttempt = millis();
  Serial.print("MQTT TLS connecting to ");
  Serial.print(association.brokerHost);
  Serial.print(':');
  Serial.println(association.brokerPort);
  // Last will (LWT): the broker publishes "offline" for us if the connection is lost.
  if (!mqtt.connect(association.username.c_str(),association.username.c_str(),association.password.c_str(),
                    statusTopic.c_str(),1,true,"offline")) {
    Serial.print("MQTT connect failed: ");
    Serial.println(mqtt.state());
    Serial.println("Verifier Internet, port 8883 et firmware/certificats WiFiS3");
    return;
  }
  const bool subscribed = mqtt.subscribe(historyAck.c_str(),1) && mqtt.subscribe(pingTopic.c_str(), 1) &&
                          mqtt.subscribe(largeSetTopic.c_str(), 1) &&
                          mqtt.subscribe(smallSetTopic.c_str(), 1) &&
                          mqtt.subscribe(heatingSetTopic.c_str(), 1) &&
                          mqtt.subscribe((prefix + "/automation/config/set").c_str(), 1) &&
                          mqtt.subscribe((prefix + "/automation/mode/set").c_str(), 1) &&
                          mqtt.subscribe((prefix + "/automation/get").c_str(), 1);
  if (!subscribed) {
    Serial.println("MQTT subscribe failed");
    mqtt.disconnect();
    return;
  }
  mqttWasConnected = true;
  mqtt.publish(statusTopic.c_str(),"online",true);
  Serial.println("MQTT connecte ; abonnements retablis");
  publishLamp(false);
  publishLamp(true);
  publishHeating();
  presencePending = true;
  sampleSensors();
  applyAutomation(true);
  automation.configPending = true; automationPending = true;
  publishControl();
  lastSample = millis();
}

void setup() {
  Serial.begin(115200);
  RTC.begin();
  char saved[504];
  if (loadAutomationSettings(saved,sizeof(saved)) && automation.load(saved)) {
    Serial.print("Reglages restaures, revision="); Serial.println(automation.revision);
  }
  // Fonctionne également sans moniteur série connecté.
  matrixReady = matrix.begin();
  if (!matrixReady) Serial.println("Initialisation de la matrice LED impossible");
  renderIndicators();
#if SMARTROOM_DHT_TYPE != 0
  dht.begin();
#endif
#if SMARTROOM_HAS_PIR
  // Un module PIR numérique pilote activement sa sortie. Pas de pull-up.
  pinMode(SMARTROOM_PIR_PIN, INPUT);
#endif
#if SMARTROOM_HAS_LDR || (SMARTROOM_HAS_PIR && SMARTROOM_PIR_ANALOG_INPUT)
  analogReference(AR_DEFAULT);
  analogReadResolution(12);
#endif
#if SMARTROOM_HAS_LDR
  pinMode(SMARTROOM_LDR_PIN, INPUT);
#endif
  Serial.println("SmartRoom UNO R4 WiFi : firmware pret");
  firmwareUpdater.announce();
  Serial.println("Matrice LED : G=grande lampe, P=petite lampe, C=chauffage ; OFF au demarrage");
  Serial.print("Modele DHT (0=inconnu/desactive) : ");
  Serial.println(SMARTROOM_DHT_TYPE);
  Serial.print("PIR active : ");
  Serial.println(SMARTROOM_HAS_PIR ? "oui ; stabilisation 60 s" : "non");
  if (WiFi.status() == WL_NO_MODULE) {
    Serial.println("Module WiFiS3 non detecte ; verifier la carte et le firmware de connectivite");
  }
  Serial.print("WiFi firmware : ");
  Serial.println(WiFi.firmwareVersion());
  WiFi.setTimeout(1000);
  byte mac[6] = {};
  WiFi.macAddress(mac);
  char id[32];
  snprintf(id, sizeof(id), "sr-r4-%02x%02x%02x%02x%02x%02x", mac[0], mac[1], mac[2], mac[3], mac[4], mac[5]);
  clientId = id;
  association.begin();
  mqtt.setCallback(onMessage);
  transport.setConnectionTimeout(6000);
  // The broker declares the card lost after 1.5 x this delay without any message.
  mqtt.setKeepAlive(10);
  mqtt.setSocketTimeout(5);
  if (!mqtt.setBufferSize(2048)) Serial.println("Allocation du tampon MQTT impossible");
}

void loop() {
  association.pollSerial();
  pollPresence();
  applyAutomation();
  if (networkReady()) {
    maintainMqtt();
    firmwareUpdater.loop(history.pending(), SMARTROOM_ENROLLMENT_HOST, SMARTROOM_ENROLLMENT_PORT, SMARTROOM_HTTPS_CA, leaveBroker);
  }
  publishControl();
  if (millis() - lastSample >= SAMPLE_MS) {
    lastSample = millis();
    sampleSensors();
    applyAutomation(true);
  }
  if (historyEpoch) history.send(mqtt,historyTopic,historyEpoch + uint32_t(millis()-historySyncTick)/1000);
  delay(1);
}
