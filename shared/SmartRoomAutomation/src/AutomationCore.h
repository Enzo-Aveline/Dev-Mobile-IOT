#pragma once
#include <stdint.h>
#include <time.h>
#include <cmath>
#include <cstring>

namespace smartroom {
struct Settings {
  uint32_t absenceSeconds = 300;
  uint32_t manualSeconds = 300;
  uint16_t nightStart = 20 * 60;
  uint16_t nightEnd = 7 * 60;
  float lightThreshold = 200;
  float lightHysteresis = 20;
  float comfort = 20;
  float eco = 16;
  float heatHysteresis = 0.5f;
  bool useLightSensor = true;
};

inline bool validSettings(const Settings& s) {
  return s.absenceSeconds >= 5 && s.absenceSeconds <= 3600 &&
    s.manualSeconds >= 5 && s.manualSeconds <= 3600 &&
    s.nightStart < 1440 && s.nightEnd < 1440 && s.nightStart != s.nightEnd &&
    std::isfinite(s.lightThreshold) && s.lightThreshold >= 1 && s.lightThreshold <= 100000 &&
    std::isfinite(s.lightHysteresis) && s.lightHysteresis >= 0 && s.lightHysteresis < s.lightThreshold &&
    std::isfinite(s.comfort) && s.comfort >= 5 && s.comfort <= 30 &&
    std::isfinite(s.eco) && s.eco >= 5 && s.eco <= s.comfort &&
    std::isfinite(s.heatHysteresis) && s.heatHysteresis >= 0.1f && s.heatHysteresis <= 5;
}

// Europe/Paris, current EU rules: last Sunday in March/October at 01:00 UTC.
// Deliberately reject dates before 2024; never guess a local hour without a clock.
inline int parisMinute(time_t epoch) {
  if (epoch < 1704067200) return -1;
  const tm* p = gmtime(&epoch);
  if (!p) return -1;
  const tm utc = *p;
  bool summer = utc.tm_mon > 2 && utc.tm_mon < 9;
  if (utc.tm_mon == 2 || utc.tm_mon == 9) {
    const int lastSunday = 31 - (utc.tm_wday + 31 - utc.tm_mday) % 7;
    summer = utc.tm_mon == 2
      ? utc.tm_mday > lastSunday || (utc.tm_mday == lastSunday && utc.tm_hour >= 1)
      : utc.tm_mday < lastSunday || (utc.tm_mday == lastSunday && utc.tm_hour < 1);
  }
  return (utc.tm_hour * 60 + utc.tm_min + (summer ? 120 : 60)) % 1440;
}

struct Decision {
  bool large = false, small = false, heating = false;
  int8_t occupied = -1; // -1 unknown, 0 confirmed absence, 1 occupied timer active
  int minute = -1;
  float setpoint = NAN;
  bool temperatureValid = false, lightValid = false;
  bool manualLighting = false, manualHeating = false;
  uint32_t lightingRemaining = 0, heatingRemaining = 0;
  const char* lightingReason = "presence_unknown";
  const char* heatingReason = "presence_unknown";
};

inline bool sameDecision(const Decision& a, const Decision& b) {
  return a.large == b.large && a.small == b.small && a.heating == b.heating &&
    a.occupied == b.occupied && (a.minute < 0) == (b.minute < 0) &&
    ((std::isnan(a.setpoint) && std::isnan(b.setpoint)) || a.setpoint == b.setpoint) &&
    a.temperatureValid == b.temperatureValid && a.lightValid == b.lightValid &&
    a.manualLighting == b.manualLighting && a.manualHeating == b.manualHeating &&
    std::strcmp(a.lightingReason,b.lightingReason) == 0 &&
    std::strcmp(a.heatingReason,b.heatingReason) == 0;
}

class AutomationCore {
 public:
  Settings settings;
  Decision output;

  void sampleMotion(bool motion, uint32_t now) {
    if (!presenceSeen) { presenceSeen = true; presenceStart = now; }
    presenceAt = now;
    if (motion) { movementSeen = true; movementAt = now; }
  }
  void sampleTemperature(float value, uint32_t now) {
    temperature = value; temperatureAt = now; temperatureSeen = true;
  }
  void sampleLight(float value, bool valid, uint32_t now) {
    light = value; lightAt = now; lightSeen = valid && std::isfinite(value) && value >= 0.1f && value <= 100000;
    if (!lightSeen) dark = false;
  }
  bool configure(const Settings& value) {
    if (!validSettings(value)) return false;
    settings = value; dark = false;
    return true;
  }
  void overrideLamp(bool small, bool on, uint32_t now) {
    if (!lightingOverride || elapsed(now,lightingAt) >= settings.manualSeconds * 1000UL) {
      manualLarge = output.large; manualSmall = output.small;
    }
    if (small) manualSmall = on; else manualLarge = on;
    lightingAt = now; lightingOverride = true;
  }
  void overrideHeating(bool on, uint32_t now) {
    manualHeat = on; heatingAt = now; heatingOverride = true;
  }
  void automatic() { lightingOverride = false; heatingOverride = false; }
  void manual(uint32_t now) {
    manualLarge = output.large; manualSmall = output.small; manualHeat = output.heating;
    lightingAt = heatingAt = now; lightingOverride = heatingOverride = true;
  }
  const Decision& evaluate(uint32_t now, int localMinute) {
    Decision next;
    next.minute = localMinute >= 0 && localMinute < 1440 ? localMinute : -1;
    if (presenceSeen && elapsed(now,presenceAt) <= FRESH_MS) {
      const uint32_t since = elapsed(now,movementSeen ? movementAt : presenceStart);
      if (since >= settings.absenceSeconds * 1000UL) next.occupied = 0;
      else if (movementSeen) next.occupied = 1;
    }
    next.temperatureValid = temperatureSeen && elapsed(now,temperatureAt) <= FRESH_MS &&
      std::isfinite(temperature) && temperature >= -40 && temperature <= 80;
    next.lightValid = lightSeen && elapsed(now,lightAt) <= FRESH_MS;
    if (next.occupied >= 0) next.setpoint = next.occupied ? settings.comfort : settings.eco;

    if (next.occupied < 0) next.lightingReason = "presence_unknown";
    else if (!next.occupied) next.lightingReason = "absence";
    else if (next.minute < 0) next.lightingReason = "clock_invalid";
    else if (settings.useLightSensor && !next.lightValid) next.lightingReason = "light_invalid";
    else {
      if (settings.useLightSensor) {
        if (light >= settings.lightThreshold) dark = false;
        else if (light < settings.lightThreshold - settings.lightHysteresis) dark = true;
      }
      if (settings.useLightSensor && !dark) next.lightingReason = "bright";
      else {
        const bool night = settings.nightStart < settings.nightEnd
          ? next.minute >= settings.nightStart && next.minute < settings.nightEnd
          : next.minute >= settings.nightStart || next.minute < settings.nightEnd;
        next.small = night; next.large = !night;
        next.lightingReason = night ? "presence_night" : "presence_day";
      }
    }
    if (!next.lightValid) dark = false;
    if (next.occupied < 0) { autoHeat = false; next.heatingReason = "presence_unknown"; }
    else if (!next.temperatureValid) { autoHeat = false; next.heatingReason = "temperature_invalid"; }
    else {
      if (temperature >= next.setpoint) autoHeat = false;
      else if (temperature < next.setpoint - settings.heatHysteresis) autoHeat = true;
      next.heatingReason = "thermostat";
    }
    next.heating = autoHeat;
    if (lightingOverride && elapsed(now,lightingAt) >= settings.manualSeconds * 1000UL) lightingOverride = false;
    if (heatingOverride && elapsed(now,heatingAt) >= settings.manualSeconds * 1000UL) heatingOverride = false;
    if (lightingOverride) {
      next.large = manualLarge; next.small = manualSmall; next.manualLighting = true;
      next.lightingReason = "manual";
      next.lightingRemaining = (settings.manualSeconds * 1000UL - elapsed(now,lightingAt) + 999) / 1000;
    }
    if (heatingOverride) {
      next.heating = manualHeat; next.manualHeating = true; next.heatingReason = "manual";
      next.heatingRemaining = (settings.manualSeconds * 1000UL - elapsed(now,heatingAt) + 999) / 1000;
    }
    output = next;
    return output;
  }

 private:
  static constexpr uint32_t FRESH_MS = 20000;
  static uint32_t elapsed(uint32_t now, uint32_t then) { return now - then; }
  bool presenceSeen = false, movementSeen = false, temperatureSeen = false, lightSeen = false;
  bool dark = false, autoHeat = false, lightingOverride = false, heatingOverride = false;
  bool manualLarge = false, manualSmall = false, manualHeat = false;
  uint32_t presenceStart = 0, presenceAt = 0, movementAt = 0, temperatureAt = 0, lightAt = 0;
  uint32_t lightingAt = 0, heatingAt = 0;
  float temperature = NAN, light = NAN;
};
}
