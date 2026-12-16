#pragma once
#include <Arduino.h>
#include <ArduinoJson.h>
#include <PubSubClient.h>
#include <cmath>

namespace smartroom {
// Each entry is either a periodic measurement or an intervening PIR transition.
struct HistorySample {
  uint32_t tick;
  float temperature = NAN, humidity = NAN, lux = NAN;
  int8_t motion = -1;
  bool periodic = false, lightPresent = false;
  bool large = false, small = false, heating = false;
};

class SensorHistory {
  static constexpr unsigned capacity = 128;
  HistorySample samples[capacity];
  unsigned head = 0, count = 0;
  uint32_t lastAttempt = 0;
  int64_t pendingTime = 0, lastTime = 0;
  char acknowledgment[24] = {};
public:
  unsigned pending() const { return count; }

  void add(const HistorySample& sample) {
    if (count == capacity) {
      head = (head + 1) % capacity;
      --count;
      pendingTime = 0;
      acknowledgment[0] = 0;
      Serial.println("Historique plein : mesure la plus ancienne ecartee");
    }
    samples[(head + count++) % capacity] = sample;
  }

  void confirm(const byte* payload, unsigned length) {
    if (!count || !length || length != strlen(acknowledgment) ||
        memcmp(payload, acknowledgment, length) != 0) return;
    if (count > 1) { Serial.print("Historique confirme, en attente : "); Serial.println(count - 1); }
    head = (head + 1) % capacity;
    --count;
    pendingTime = 0;
    acknowledgment[0] = 0;
  }

  void send(PubSubClient& mqtt, const String& topic, uint32_t epoch) {
    if (!count || epoch < 1704067200UL || !mqtt.connected()) return;
    const uint32_t now = millis();
    if (pendingTime && now - lastAttempt < 3000) return;
    const HistorySample& s = samples[head];
    if (!pendingTime) {
      // Reconstruct samples taken before first clock synchronization, within this boot.
      pendingTime = int64_t(epoch) * 1000 - uint32_t(now - s.tick);
      if (pendingTime <= lastTime) pendingTime = lastTime + 1;
      lastTime = pendingTime;
      snprintf(acknowledgment,sizeof(acknowledgment),"%lu%03lu",(unsigned long)(pendingTime / 1000),(unsigned long)(pendingTime % 1000));
    }
    JsonDocument d;
    d["time"] = acknowledgment;
    if (s.periodic) {
      if (std::isfinite(s.temperature) && std::isfinite(s.humidity)) {
        d["temperature"] = s.temperature;
        d["humidity"] = s.humidity;
      }
      if (s.lightPresent) {
        if (std::isfinite(s.lux)) d["lux"] = s.lux; else d["lux"] = nullptr;
      }
      d["large"] = s.large;
      d["small"] = s.small;
      d["heating"] = s.heating;
    }
    if (s.motion >= 0) d["motion"] = bool(s.motion);
    char payload[256];
    serializeJson(d,payload,sizeof(payload));
    lastAttempt = now;
    mqtt.publish(topic.c_str(),payload,false);
  }
};
}
