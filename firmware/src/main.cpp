#include <Arduino.h>
#include <DHT.h>
#include <ArduinoJson.h>
#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <PubSubClient.h>
#include <time.h>

// Public test broker. Same prefix as mobile/src/config.ts.
constexpr char MQTT_HOST[] = "broker.emqx.io";
constexpr uint16_t MQTT_PORT = 8883;
constexpr char TOPIC_PREFIX[] = "smartroom/demo-7e4c918b";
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
constexpr uint8_t DHT_PIN = 15;
DHT dht(DHT_PIN, DHT22);
unsigned long lastSample = 0;
constexpr unsigned long SAMPLE_INTERVAL_MS = 5000;
String sensorTopic = String(TOPIC_PREFIX) + "/sensors/room";
String ledSetTopic = String(TOPIC_PREFIX) + "/led/set";
String ledStateTopic = String(TOPIC_PREFIX) + "/led/state";
bool statePending = false;

void publishLedState() {
  // GPIO lu après application de la commande ; pas de capteur optique.
  bool on = digitalRead(LED_PIN) == HIGH;
  const char* state = on ? "{\"on\":true}" : "{\"on\":false}";
  statePending = !mqtt.publish(ledStateTopic.c_str(), state, true);
  Serial.printf("LED state %s: %s\n", statePending ? "publish failed" : "published", state);
}

void onMessage(char* topic, byte* payload, unsigned int length) {
  if (String(topic) == pingTopic) {
    if (length == 0 || length > 100) return;
    Serial.printf("MQTT RX ping: %.*s\n", (int)length, (char*)payload);
    bool sent = mqtt.publish(ackTopic.c_str(), payload, length, false);
    Serial.println(sent ? "MQTT TX ack" : "MQTT TX ack failed");
    return;
  }
  if (String(topic) != ledSetTopic) return;
  if (length == 0 || length > 100) {
    Serial.println("LED command rejected: invalid size"); return;
  }
  JsonDocument command;
  if (deserializeJson(command, payload, length) || !command.is<JsonObject>() ||
      !command["on"].is<bool>()) {
    Serial.println("LED command rejected: expected JSON boolean on"); return;
  }
  bool on = command["on"].as<bool>();
  digitalWrite(LED_PIN, on ? HIGH : LOW);
  Serial.printf("LED command applied: %s\n", on ? "ON" : "OFF");
  publishLedState();
}

void setup() {
  Serial.begin(115200);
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
  mqtt.setBufferSize(256);
  Serial.println("WiFi connecting; TLS waits for NTP clock");
}

void loop() {
  if (networkReady()) {
    if (!mqtt.connected() && millis() - lastConnect >= 5000) {
      lastConnect = millis();
      String clientId = "sr-esp-" + String((uint32_t)ESP.getEfuseMac(), HEX);
      Serial.printf("MQTT TLS connecting to %s:%u\n", MQTT_HOST, MQTT_PORT);
      if (mqtt.connect(clientId.c_str())) {
        if (mqtt.subscribe(pingTopic.c_str(), 1) && mqtt.subscribe(ledSetTopic.c_str(), 1)) {
          Serial.printf("MQTT connected; subscribe %s and %s\n", pingTopic.c_str(), ledSetTopic.c_str());
          publishLedState();
        } else {
          Serial.println("MQTT subscribe failed");
          mqtt.disconnect();
        }
      } else Serial.printf("MQTT connect failed: %d\n", mqtt.state());
    }
    mqtt.loop();
    if (mqtt.connected() && statePending) publishLedState();
  }
  delay(1);
  if (millis() - lastSample < SAMPLE_INTERVAL_MS) return;
  lastSample = millis();
  float temperature = dht.readTemperature();
  float humidity = dht.readHumidity();
  if (!isfinite(temperature) || !isfinite(humidity) ||
      temperature < -40 || temperature > 80 || humidity < 0 || humidity > 100) {
    Serial.println("SmartRoom: lecture DHT22 impossible");
    return;
  }
  Serial.printf("SmartRoom: LED=%s temperature=%.1f C humidity=%.1f %%\n",
                digitalRead(LED_PIN) == HIGH ? "ON" : "OFF", temperature, humidity);
  if (!mqtt.connected()) {
    Serial.println("Sensors not published: MQTT disconnected");
    return;
  }
  JsonDocument reading;
  reading["temperature"] = temperature;
  reading["humidity"] = humidity;
  char payload[96];
  serializeJson(reading, payload, sizeof(payload));
  bool published = mqtt.publish(sensorTopic.c_str(), payload, false);
  Serial.printf("Sensors %s: %s\n", published ? "published" : "publish failed", payload);
}
