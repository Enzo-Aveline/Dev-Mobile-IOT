#include <Arduino.h>
#include <DHT.h>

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
  Serial.println("SmartRoom: firmware ready (initialisation locale, sans MQTT)");
}

void loop() {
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
