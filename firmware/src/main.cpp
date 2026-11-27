#include <Arduino.h>
#include <DHT.h>
#include <ArduinoJson.h>
#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <PubSubClient.h>
#include <time.h>
#include "light_sensor.h"
#include <AutomationProtocol.h>
#include <SensorHistory.h>
#include "automation_storage.h"

void publishControl();
void applyAutomation(bool force = false);
void publishLamp(bool small);
void publishHeating();
void publishLedState();
void publishSmallLedState();

// Public test broker. Same prefix as mobile/src/config.ts.
constexpr char MQTT_HOST[] = "broker.emqx.io";
constexpr uint16_t MQTT_PORT = 8883;
constexpr char TOPIC_PREFIX[] = "smartroom/demo-7e4c918b";
const String prefix = TOPIC_PREFIX;
smartroom::SensorHistory history;
const String historyTopic = prefix + "/history/sample";
const String historyAck = prefix + "/history/ack";
float sampledLux = NAN;
smartroom::AutomationProtocol automation(true,saveAutomationSettings);
const char ROOT_CA[] = R"PEM(-----BEGIN CERTIFICATE-----
MIIDrzCCApegAwIBAgIQCDvgVpBCRrGhdWrJWZHHSjANBgkqhkiG9w0BAQUFADBh
MQswCQYDVQQGEwJVUzEVMBMGA1UEChMMRGlnaUNlcnQgSW5jMRkwFwYDVQQLExB3
d3cuZGlnaWNlcnQuY29tMSAwHgYDVQQDExdEaWdpQ2VydCBHbG9iYWwgUm9vdCBD
QTAeFw0wNjExMTAwMDAwMDBaFw0zMTExMTAwMDAwMDBaMGExCzAJBgNVBAYTAlVT
MRUwEwYDVQQKEwxEaWdpQ2VydCBJbmMxGTAXBgNVBAsTEHd3dy5kaWdpY2VydC5j
b20xIDAeBgNVBAMTF0RpZ2lDZXJ0IEdsb2JhbCBSb290IENBMIIBIjANBgkqhkiG
9w0BAQEFAAOCAQ8AMIIBCgKCAQEA4jvhEXLeqKTTo1eqUKKPC3eQyaKl7hLOllsB
CSDMAZOnTjC3U/dDxGkAV53ijSLdhwZAAIEJzs4bg7/fzTtxRuLWZscFs3YnFo97
nh6Vfe63SKMI2tavegw5BmV/Sl0fvBf4q77uKNd0f3p4mVmFaG5cIzJLv07A6Fpt
43C/dxC//AH2hdmoRBBYMql1GNXRor5H4idq9Joz+EkIYIvUX7Q6hL+hqkpMfT7P
T19sdl6gSzeRntwi5m3OFBqOasv+zbMUZBfHWymeMr/y7vrTC0LUq7dBMtoM1O/4
gdW7jVg/tRvoSSiicNoxBN33shbyTApOB6jtSj1etX+jkMOvJwIDAQABo2MwYTAO
BgNVHQ8BAf8EBAMCAYYwDwYDVR0TAQH/BAUwAwEB/zAdBgNVHQ4EFgQUA95QNVbR
TLtm8KPiGxvDl7I90VUwHwYDVR0jBBgwFoAUA95QNVbRTLtm8KPiGxvDl7I90VUw
DQYJKoZIhvcNAQEFBQADggEBAMucN6pIExIK+t1EnE9SsPTfrgT1eXkIoyQY/Esr
hMAtudXH/vTBH1jLuG2cenTnmCmrEbXjcKChzUyImZOMkXDiqw8cvpOp/2PV5Adg
06O/nVsJ8dWO41P0jmP6P6fbtGbfYmbW0W5BjfIttep3Sp+dWOIrWcBAI+0tKIJF
PnlUkiaY4IBIqDfv8NZ5YBberOgOzW6sRBc4L0na4UU+Krk2U886UAb3LujEV0ls
YSEY1QSteDwsOoBrp+uvFRTp2InBuThs4pFsiv9kuXclVzDAGySj4dzp30d8tbQk
CAUw7C29C79Fv1C5qfPrmAESrciIxpg0X40KPMbp1ZWVbd4=
-----END CERTIFICATE-----
)PEM";
WiFiClientSecure transport;
PubSubClient mqtt(transport);
String pingTopic = String(TOPIC_PREFIX) + "/probe/ping";
String ackTopic = String(TOPIC_PREFIX) + "/probe/ack";
unsigned long lastConnect = 0;
unsigned long lastNetworkLog = 0;
unsigned long lastWifiRetry = 0;
unsigned long lastClockRetry = 0;
bool wifiWasConnected = false;
bool clockStarted = false;
bool clockReported = false;

bool networkReady() {
  const unsigned long now = millis();
  if (WiFi.status() != WL_CONNECTED) {
    if (wifiWasConnected) {
      Serial.println("WiFi lost; MQTT paused");
      mqtt.disconnect();
    }
    wifiWasConnected = false;
    clockStarted = false;
    if (now - lastNetworkLog >= 5000) {
      lastNetworkLog = now;
      Serial.printf("Waiting for WiFi Wokwi-GUEST; status=%d\n", (int)WiFi.status());
    }
    if (now - lastWifiRetry >= 30000) {
      lastWifiRetry = now;
      Serial.println("Retry WiFi connection");
      WiFi.disconnect();
      WiFi.begin("Wokwi-GUEST", "", 6);
    }
    return false;
  }
  if (!wifiWasConnected) {
    wifiWasConnected = true;
    Serial.printf("WiFi connected; IP=%s\n", WiFi.localIP().toString().c_str());
  }
  if (time(nullptr) <= 1700000000) {
    if (!clockStarted || now - lastClockRetry >= 30000) {
      clockStarted = true;
      lastClockRetry = now;
      configTime(0, 0, "time.google.com", "pool.ntp.org", "time.cloudflare.com");
      Serial.println("NTP synchronization started (TLS requires a valid clock)");
    }
    if (now - lastNetworkLog >= 5000) {
      lastNetworkLog = now;
      Serial.println("WiFi connected; waiting for NTP reply, MQTT not started");
    }
    return false;
  }
  if (!clockReported) {
    clockReported = true;
    Serial.println("Clock synchronized; TLS ready");
  }
  return true;
}

constexpr uint8_t LED_PIN = 18;
constexpr uint8_t SMALL_LED_PIN = 19;
constexpr uint8_t DHT_PIN = 15;
constexpr uint8_t PIR_PIN = 27;
constexpr uint8_t LIGHT_PIN = 34; // ADC1 input: usable while Wi-Fi is active.
constexpr uint8_t HEATING_PIN = 26;
// This project runs in Wokwi. Validate the calibrated path before real hardware.
constexpr bool LIGHT_WOKWI_MODEL = true;
DHT dht(DHT_PIN, DHT22);
unsigned long lastSample = 0;
constexpr unsigned long SAMPLE_INTERVAL_MS = 5000;
String sensorTopic = String(TOPIC_PREFIX) + "/sensors/room";
String ledSetTopic = String(TOPIC_PREFIX) + "/led/set";
String ledStateTopic = String(TOPIC_PREFIX) + "/led/state";
String smallLedSetTopic = String(TOPIC_PREFIX) + "/lamp/small/set";
String smallLedStateTopic = String(TOPIC_PREFIX) + "/lamp/small/state";
bool largeStatePending = true;
bool smallStatePending = true;
bool heatingStatePending = true;
bool automationPending = true;
bool largeOn = false, smallOn = false, heatingOn = false;
unsigned long lastControl = 0, lastAutomationPublish = 0;
const String heatingSetTopic = prefix + "/heating/set";
const String heatingStateTopic = prefix + "/heating/state";
String presenceTopic = String(TOPIC_PREFIX) + "/sensors/presence";
String lightTopic = String(TOPIC_PREFIX) + "/sensors/light";
bool motion = false;
bool presencePending = true;
unsigned long lastPresencePoll = 0;
unsigned long lastPresencePublish = 0;

void telemetryMetadata(JsonDocument& doc) {
  doc["version"] = 1;
  doc["room"] = "room-1";
  doc["device"] = "esp32-1";
  doc["uptimeMs"] = millis();
}

void applyAutomation(bool force) {
  if (!force && millis() - lastControl < 100) return;
  lastControl = millis();
  const auto before = automation.core.output;
  const auto after = automation.core.evaluate(millis(),smartroom::parisMinute(time(nullptr)));
  largeStatePending |= largeOn != after.large;
  smallStatePending |= smallOn != after.small;
  heatingStatePending |= heatingOn != after.heating ||
    std::strcmp(before.heatingReason,after.heatingReason) != 0 ||
    ((std::isfinite(before.setpoint) || std::isfinite(after.setpoint)) && before.setpoint != after.setpoint);
  largeOn=after.large; smallOn=after.small; heatingOn=after.heating;
  digitalWrite(LED_PIN,largeOn ? HIGH : LOW);
  digitalWrite(SMALL_LED_PIN,smallOn ? HIGH : LOW);
  digitalWrite(HEATING_PIN,heatingOn ? HIGH : LOW);
  automationPending |= !smartroom::sameDecision(before,after);
}

bool publishJson(const String& topic, const JsonDocument& d, bool retained=false) {
  if (!mqtt.connected()) return false;
  char payload[1400];
  if (measureJson(d) >= sizeof(payload)) return false;
  serializeJson(d,payload,sizeof(payload));
  const bool ok=mqtt.publish(topic.c_str(),payload,retained);
  Serial.printf("TX%s %s %s\n",ok ? "" : " failed",topic.c_str(),payload);
  return ok;
}

void publishHeating() {
  JsonDocument d;telemetryMetadata(d);
  d["on"]=digitalRead(HEATING_PIN)==HIGH;
  const auto& state=automation.core.output;
  if (std::isfinite(state.setpoint)) d["setpoint"]=state.setpoint;else d["setpoint"]=nullptr;
  d["reason"]=state.heatingReason;
  heatingStatePending=!publishJson(heatingStateTopic,d,true);
}

void publishLamp(bool small) {
  if (small) publishSmallLedState();else publishLedState();
}

void publishControl() {
  if (!mqtt.connected()) return;
  if (largeStatePending) publishLedState();
  if (smallStatePending) publishSmallLedState();
  if (heatingStatePending) publishHeating();
  if (automationPending || millis()-lastAutomationPublish >= SAMPLE_INTERVAL_MS) {
    JsonDocument d;telemetryMetadata(d);automation.stateJson(d);
    automationPending=!publishJson(prefix+"/automation/state",d,false);
    lastAutomationPublish=millis();
  }
  if (automation.configPending) {
    JsonDocument d;automation.configJson(d);telemetryMetadata(d);
    automation.configPending=!publishJson(prefix+"/automation/config/state",d,true);
  }
  JsonDocument ack;
  if (automation.acknowledgment(ack)) {
    telemetryMetadata(ack);
    if (publishJson(prefix+"/automation/ack",ack,false)) automation.acknowledged();
  }
}

void publishPresence() {
  if (!mqtt.connected()) return;
  JsonDocument doc;
  telemetryMetadata(doc);
  doc["bufferedHistory"] = true;
  doc["motion"] = digitalRead(PIR_PIN) == HIGH;
  char payload[192];
  serializeJson(doc, payload, sizeof(payload));
  presencePending = !mqtt.publish(presenceTopic.c_str(), payload, false);
  lastPresencePublish = millis();
  Serial.printf("Presence %s: %s\n", presencePending ? "publish failed" : "published", payload);
}

void publishLight() {
  const unsigned int raw = analogRead(LIGHT_PIN);
  const unsigned int calibratedMillivolts = analogReadMilliVolts(LIGHT_PIN);
  const float millivolts = LIGHT_WOKWI_MODEL ? raw * 3300.0f / 4095.0f : calibratedMillivolts;
  const float lux = LIGHT_WOKWI_MODEL ? lightLuxFromAdc(raw) : lightLuxFromMillivolts(calibratedMillivolts);
  Serial.printf("Light: raw=%u mV=%.1f calibrated_mV=%u lux=%.1f valid=%s\n",
                raw, millivolts, calibratedMillivolts, lux, isfinite(lux) ? "true" : "false");
  sampledLux = lux;
  automation.core.sampleLight(lux,isfinite(lux),millis());
  if (!mqtt.connected()) return;
  JsonDocument doc;
  telemetryMetadata(doc);
  doc["bufferedHistory"] = true;
  doc["millivolts"] = millivolts;
  doc["adcRaw"] = raw;
  doc["calibratedMillivolts"] = calibratedMillivolts;
  doc["conversion"] = LIGHT_WOKWI_MODEL ? "wokwi-raw-v1" : "esp32-calibrated-v1";
  doc["valid"] = isfinite(lux);
  if (isfinite(lux)) doc["lux"] = lux; else doc["lux"] = nullptr;
  char payload[320];
  serializeJson(doc, payload, sizeof(payload));
  const bool sent = mqtt.publish(lightTopic.c_str(), payload, false);
  Serial.printf("Light %s: %s\n", sent ? "published" : "publish failed", payload);
}

void publishSmallLedState() {
  const char* state = digitalRead(SMALL_LED_PIN) == HIGH ? "{\"on\":true}" : "{\"on\":false}";
  smallStatePending = !mqtt.publish(smallLedStateTopic.c_str(), state, true);
  Serial.printf("Small lamp state %s: %s\n", smallStatePending ? "publish failed" : "published", state);
}

void publishLedState() {
  // GPIO lu après application de la commande ; pas de capteur optique.
  bool on = digitalRead(LED_PIN) == HIGH;
  const char* state = on ? "{\"on\":true}" : "{\"on\":false}";
  largeStatePending = !mqtt.publish(ledStateTopic.c_str(), state, true);
  Serial.printf("LED state %s: %s\n", largeStatePending ? "publish failed" : "published", state);
}

void onMessage(char* topic, byte* payload, unsigned int length) {
  if (length == 0 || length > 1024) return;
  const String incoming(topic);
  if (incoming == historyAck) { history.confirm(payload,length); return; }
  if (incoming == pingTopic) {
    if (length > 100) return;
    mqtt.publish(ackTopic.c_str(), payload, length, false);
    return;
  }
  if (incoming.startsWith(prefix + "/") && automation.command(incoming.substring(prefix.length()+1).c_str(),payload,length,millis())) {
    applyAutomation(true); automationPending = true; publishControl(); return;
  }
  const bool small = incoming == smallLedSetTopic;
  const bool heating = incoming == heatingSetTopic;
  if (!small && !heating && incoming != ledSetTopic) return;
  if (length > 100) return;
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

void setup() {
  Serial.begin(115200);
  char saved[504];
  if (loadAutomationSettings(saved,sizeof(saved)) && automation.load(saved)) {
    Serial.printf("Automation settings restored; revision=%lu\n",(unsigned long)automation.revision);
  }
  pinMode(PIR_PIN, INPUT_PULLDOWN);
  pinMode(LIGHT_PIN, INPUT);
  analogReadResolution(12);
  analogSetPinAttenuation(LIGHT_PIN, ADC_11db);
  pinMode(HEATING_PIN, OUTPUT);
  digitalWrite(HEATING_PIN, LOW);
  pinMode(SMALL_LED_PIN, OUTPUT);
  digitalWrite(SMALL_LED_PIN, LOW);
  pinMode(LED_PIN, OUTPUT);
  digitalWrite(LED_PIN, LOW);
  dht.begin();
  Serial.println("SmartRoom: firmware ready");
  WiFi.mode(WIFI_STA);
  WiFi.begin("Wokwi-GUEST", "", 6);
  WiFi.setAutoReconnect(true);
  transport.setCACert(ROOT_CA);
  transport.setHandshakeTimeout(10);
  mqtt.setServer(MQTT_HOST, MQTT_PORT);
  mqtt.setCallback(onMessage);
  mqtt.setSocketTimeout(5);
  mqtt.setBufferSize(2048);
  Serial.println("PIR GPIO27, LDR ADC1 GPIO34, heating indicator GPIO26; local automation active");
  Serial.println("WiFi connecting; TLS waits for NTP clock");
}

void loop() {
  // Sample locally even when Wi-Fi, MQTT or the back-end are unavailable.
  const bool currentMotion = digitalRead(PIR_PIN) == HIGH;
  automation.core.sampleMotion(currentMotion,millis());
  applyAutomation();
  if (currentMotion != motion) {
    motion = currentMotion;
    smartroom::HistorySample transition;
    transition.tick = millis(); transition.motion = motion;
    history.add(transition);
    presencePending = true;
    Serial.printf("PIR motion=%s\n", motion ? "true" : "false");
  }
  if (networkReady()) {
    if (!mqtt.connected() && millis() - lastConnect >= 5000) {
      lastConnect = millis();
      String clientId = "sr-esp-" + String((uint32_t)ESP.getEfuseMac(), HEX);
      Serial.printf("MQTT TLS connecting to %s:%u\n", MQTT_HOST, MQTT_PORT);
      if (mqtt.connect(clientId.c_str())) {
        if (mqtt.subscribe(historyAck.c_str(),1) && mqtt.subscribe(pingTopic.c_str(), 1) && mqtt.subscribe(ledSetTopic.c_str(), 1) && mqtt.subscribe(smallLedSetTopic.c_str(), 1) &&
            mqtt.subscribe(heatingSetTopic.c_str(),1) &&
            mqtt.subscribe((prefix+"/automation/config/set").c_str(),1) &&
            mqtt.subscribe((prefix+"/automation/mode/set").c_str(),1) &&
            mqtt.subscribe((prefix+"/automation/get").c_str(),1)) {
          Serial.printf("MQTT connected; subscribe %s and %s\n", pingTopic.c_str(), ledSetTopic.c_str());
          publishLedState();
          publishSmallLedState();
          publishHeating();
          automation.configPending=true;automationPending=true;publishControl();
          publishPresence();
          publishLight();
        } else {
          Serial.println("MQTT subscribe failed");
          mqtt.disconnect();
        }
      } else Serial.printf("MQTT connect failed: %d\n", mqtt.state());
    }
    mqtt.loop();
    publishControl();
    if (mqtt.connected() && millis() - lastPresencePoll >= 100) {
      lastPresencePoll = millis();
      if (presencePending || millis() - lastPresencePublish >= SAMPLE_INTERVAL_MS) publishPresence();
    }
  }
  history.send(mqtt,historyTopic,time(nullptr));
  delay(1);
  if (millis() - lastSample < SAMPLE_INTERVAL_MS) return;
  lastSample = millis();
  // A DHT failure must not prevent the independent light measurement.
  publishLight();
  float temperature = dht.readTemperature();
  float humidity = dht.readHumidity();
  automation.core.sampleTemperature(temperature,millis());
  applyAutomation(true);
  smartroom::HistorySample sample;
  sample.periodic = true; sample.tick = millis(); sample.motion = motion;
  sample.lightPresent = true; sample.lux = sampledLux;
  sample.large = largeOn; sample.small = smallOn; sample.heating = heatingOn;
  const bool valid = isfinite(temperature) && isfinite(humidity) &&
                     temperature >= -40 && temperature <= 80 && humidity >= 0 && humidity <= 100;
  if (valid) { sample.temperature = temperature; sample.humidity = humidity; }
  history.add(sample);
  if (!valid) {
    Serial.println("SmartRoom: lecture DHT22 impossible");
    return;
  }
  Serial.printf("SmartRoom: LED=%s temperature=%.1f C humidity=%.1f %%\n",
                digitalRead(LED_PIN) == HIGH ? "ON" : "OFF", temperature, humidity);
  if (!mqtt.connected()) {
    Serial.println("MQTT offline; measurement buffered");
    return;
  }
  JsonDocument reading;
  reading["bufferedHistory"] = true;
  reading["temperature"] = temperature;
  reading["humidity"] = humidity;
  char payload[96];
  serializeJson(reading, payload, sizeof(payload));
  bool published = mqtt.publish(sensorTopic.c_str(), payload, false);
  Serial.printf("Sensors %s: %s\n", published ? "published" : "publish failed", payload);
}
