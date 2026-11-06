#include <Arduino.h>
#include <DHT.h>
#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <PubSubClient.h>
#include <time.h>

// Public test broker. Same prefix as mobile/src/config.ts.
constexpr char MQTT_HOST[] = "test.mosquitto.org";
constexpr uint16_t MQTT_PORT = 8886;
constexpr char TOPIC_PREFIX[] = "smartroom/demo-7e4c918b";
const char ROOT_CA[] = R"PEM(-----BEGIN CERTIFICATE-----
MIIFazCCA1OgAwIBAgIRAIIQz7DSQONZRGPgu2OCiwAwDQYJKoZIhvcNAQELBQAw
TzELMAkGA1UEBhMCVVMxKTAnBgNVBAoTIEludGVybmV0IFNlY3VyaXR5IFJlc2Vh
cmNoIEdyb3VwMRUwEwYDVQQDEwxJU1JHIFJvb3QgWDEwHhcNMTUwNjA0MTEwNDM4
WhcNMzUwNjA0MTEwNDM4WjBPMQswCQYDVQQGEwJVUzEpMCcGA1UEChMgSW50ZXJu
ZXQgU2VjdXJpdHkgUmVzZWFyY2ggR3JvdXAxFTATBgNVBAMTDElTUkcgUm9vdCBY
MTCCAiIwDQYJKoZIhvcNAQEBBQADggIPADCCAgoCggIBAK3oJHP0FDfzm54rVygc
h77ct984kIxuPOZXoHj3dcKi/vVqbvYATyjb3miGbESTtrFj/RQSa78f0uoxmyF+
0TM8ukj13Xnfs7j/EvEhmkvBioZxaUpmZmyPfjxwv60pIgbz5MDmgK7iS4+3mX6U
A5/TR5d8mUgjU+g4rk8Kb4Mu0UlXjIB0ttov0DiNewNwIRt18jA8+o+u3dpjq+sW
T8KOEUt+zwvo/7V3LvSye0rgTBIlDHCNAymg4VMk7BPZ7hm/ELNKjD+Jo2FR3qyH
B5T0Y3HsLuJvW5iB4YlcNHlsdu87kGJ55tukmi8mxdAQ4Q7e2RCOFvu396j3x+UC
B5iPNgiV5+I3lg02dZ77DnKxHZu8A/lJBdiB3QW0KtZB6awBdpUKD9jf1b0SHzUv
KBds0pjBqAlkd25HN7rOrFleaJ1/ctaJxQZBKT5ZPt0m9STJEadao0xAH0ahmbWn
OlFuhjuefXKnEgV4We0+UXgVCwOPjdAvBbI+e0ocS3MFEvzG6uBQE3xDk3SzynTn
jh8BCNAw1FtxNrQHusEwMFxIt4I7mKZ9YIqioymCzLq9gwQbooMDQaHWBfEbwrbw
qHyGO0aoSCqI3Haadr8faqU9GY/rOPNk3sgrDQoo//fb4hVC1CLQJ13hef4Y53CI
rU7m2Ys6xt0nUW7/vGT1M0NPAgMBAAGjQjBAMA4GA1UdDwEB/wQEAwIBBjAPBgNV
HRMBAf8EBTADAQH/MB0GA1UdDgQWBBR5tFnme7bl5AFzgAiIyBpY9umbbjANBgkq
hkiG9w0BAQsFAAOCAgEAVR9YqbyyqFDQDLHYGmkgJykIrGF1XIpu+ILlaS/V9lZL
ubhzEFnTIZd+50xx+7LSYK05qAvqFyFWhfFQDlnrzuBZ6brJFe+GnY+EgPbk6ZGQ
3BebYhtF8GaV0nxvwuo77x/Py9auJ/GpsMiu/X1+mvoiBOv/2X/qkSsisRcOj/KK
NFtY2PwByVS5uCbMiogziUwthDyC3+6WVwW6LLv3xLfHTjuCvjHIInNzktHCgKQ5
ORAzI4JMPJ+GslWYHb4phowim57iaztXOoJwTdwJx4nLCgdNbOhdjsnvzqvHu7Ur
TkXWStAmzOVyyghqpZXjFaH3pO3JLF+l+/+sKAIuvtd7u+Nxe5AW0wdeRlN8NwdC
jNPElpzVmbUq4JUagEiuTDkHzsxHpFKVK7q4+63SM1N95R1NbdWhscdCb+ZAJzVc
oyi3B43njTOQ5yOf+1CceWxG1bQVs5ZufpsMljq4Ui0/1lvh+wjChP4kqKOJ2qxq
4RgqsahDYVvTH9w7jXbyLeiNdd8XM2w9U/t7y0Ff/9yi0GE44Za4rF2LN9d11TPA
mRGunUHBcnWEvgJBQl9nJEiU0Zsnvgc/ubhPgXRR4Xq37Z0j4r7g1SgEEzwxA57d
emyPxgcYxn/eR44/KJ4EBs+lVDR3veyJm+kXQ99b21/+jh5Xos1AnX5iItreGCc=
-----END CERTIFICATE-----
)PEM";
WiFiClientSecure transport;
PubSubClient mqtt(transport);
String pingTopic = String(TOPIC_PREFIX) + "/probe/ping";
String ackTopic = String(TOPIC_PREFIX) + "/probe/ack";
unsigned long lastConnect = 0;

void onMessage(char* topic, byte* payload, unsigned int length) {
  if (String(topic) != pingTopic || length == 0 || length > 100) return;
  Serial.printf("MQTT RX ping: %.*s\n", (int)length, (char*)payload);
  bool sent = mqtt.publish(ackTopic.c_str(), payload, length, false);
  Serial.println(sent ? "MQTT TX ack" : "MQTT TX ack failed");
}


constexpr uint8_t LED_PIN = 18;
constexpr uint8_t DHT_PIN = 15;
DHT dht(DHT_PIN, DHT22);
unsigned long lastSample = 0;
bool ledOn = false;

void setup() {
  Serial.begin(115200);
  pinMode(LED_PIN, OUTPUT);
  digitalWrite(LED_PIN, LOW);
  dht.begin();
  Serial.println("SmartRoom: firmware ready");
  WiFi.mode(WIFI_STA);
  WiFi.begin("Wokwi-GUEST", "", 6);
  configTime(0, 0, "pool.ntp.org", "time.google.com");
  transport.setCACert(ROOT_CA);
  transport.setHandshakeTimeout(10);
  mqtt.setServer(MQTT_HOST, MQTT_PORT);
  mqtt.setCallback(onMessage);
  mqtt.setSocketTimeout(5);
  mqtt.setBufferSize(256);
  Serial.println("WiFi connecting; TLS waits for NTP clock");
}

void loop() {
  if (WiFi.status() == WL_CONNECTED && time(nullptr) > 1700000000) {
    if (!mqtt.connected() && millis() - lastConnect >= 5000) {
      lastConnect = millis();
      String clientId = "sr-esp-" + String((uint32_t)ESP.getEfuseMac(), HEX);
      Serial.printf("MQTT TLS connecting to %s:%u\n", MQTT_HOST, MQTT_PORT);
      if (mqtt.connect(clientId.c_str())) {
        if (mqtt.subscribe(pingTopic.c_str(), 1)) {
          Serial.printf("MQTT connected; subscribe %s\n", pingTopic.c_str());
        } else {
          Serial.println("MQTT subscribe failed");
          mqtt.disconnect();
        }
      } else Serial.printf("MQTT connect failed: %d\n", mqtt.state());
    }
    mqtt.loop();
  }
  delay(1);
  if (millis() - lastSample < 2000) return;
  lastSample = millis();
  ledOn = !ledOn;
  digitalWrite(LED_PIN, ledOn);
  float temperature = dht.readTemperature();
  float humidity = dht.readHumidity();
  if (isnan(temperature) || isnan(humidity)) {
    Serial.println("SmartRoom: lecture DHT22 impossible");
    return;
  }
  Serial.printf("SmartRoom: LED=%s temperature=%.1f C humidity=%.1f %%\n",
                ledOn ? "ON" : "OFF", temperature, humidity);
}
