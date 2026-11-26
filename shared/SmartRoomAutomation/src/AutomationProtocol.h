#pragma once
#include <ArduinoJson.h>
#include "AutomationCore.h"

namespace smartroom {
inline void settingsJson(JsonObject o, const Settings& s) {
  o["absenceSeconds"] = s.absenceSeconds; o["manualSeconds"] = s.manualSeconds;
  o["nightStart"] = s.nightStart; o["nightEnd"] = s.nightEnd;
  o["lightThreshold"] = s.lightThreshold; o["lightHysteresis"] = s.lightHysteresis;
  o["comfort"] = s.comfort; o["eco"] = s.eco; o["heatHysteresis"] = s.heatHysteresis;
  o["useLightSensor"] = s.useLightSensor;
}
inline bool settingsFromJson(JsonObjectConst o, Settings& s) {
  if (o.isNull() || o.size() == 0) return false;
  for (JsonPairConst p : o) {
    const char* k = p.key().c_str();
    const JsonVariantConst v = p.value();
    if (!strcmp(k,"useLightSensor")) {
      if (!v.is<bool>()) return false;
      s.useLightSensor = v.as<bool>();
    } else if (!strcmp(k,"absenceSeconds") || !strcmp(k,"manualSeconds") ||
               !strcmp(k,"nightStart") || !strcmp(k,"nightEnd")) {
      if (v.is<bool>() || !v.is<uint32_t>()) return false;
      const uint32_t n = v.as<uint32_t>();
      if (!strcmp(k,"absenceSeconds")) s.absenceSeconds = n;
      else if (!strcmp(k,"manualSeconds")) s.manualSeconds = n;
      else { if (n >= 1440) return false;
        if (!strcmp(k,"nightStart")) s.nightStart = n; else s.nightEnd = n;
      }
    } else {
      if (v.is<bool>() || !v.is<float>()) return false;
      const float n = v.as<float>();
      if (!strcmp(k,"lightThreshold")) s.lightThreshold = n;
      else if (!strcmp(k,"lightHysteresis")) s.lightHysteresis = n;
      else if (!strcmp(k,"comfort")) s.comfort = n;
      else if (!strcmp(k,"eco")) s.eco = n;
      else if (!strcmp(k,"heatHysteresis")) s.heatHysteresis = n;
      else return false;
    }
  }
  return validSettings(s);
}

// Adapters persist the whole record, then verify it before acknowledging success.
using SaveSettings = bool (*)(const char*, size_t, uint32_t);
class AutomationProtocol {
 public:
  AutomationCore core;
  uint32_t revision = 0;
  bool configPending = true;
  explicit AutomationProtocol(bool useLight, SaveSettings save) : saver(save) {
    core.settings.useLightSensor = useLight;
  }
  bool load(const char* json) {
    JsonDocument d;
    if (deserializeJson(d,json) || !d["version"].is<int>() || d["version"].as<int>() != 1 || !d["revision"].is<uint32_t>() ||
        !d["settings"].is<JsonObject>() || d["settings"].size() != 10) return false;
    Settings s;
    if (!settingsFromJson(d["settings"],s)) return false;
    core.configure(s); revision = d["revision"].as<uint32_t>();
    return true;
  }
  void configJson(JsonDocument& d) const {
    d["version"] = 1; d["revision"] = revision;
    settingsJson(d["settings"].to<JsonObject>(), core.settings);
  }
  void stateJson(JsonDocument& d) const {
    const Decision& s = core.output;
    d["configRevision"] = revision;
    d["mode"] = s.manualLighting || s.manualHeating ? "manual" : "auto";
    d["lightingMode"] = s.manualLighting ? "manual" : "auto";
    d["heatingMode"] = s.manualHeating ? "manual" : "auto";
    if (s.occupied >= 0) d["occupied"] = s.occupied == 1; else d["occupied"] = nullptr;
    d["large"] = s.large; d["small"] = s.small; d["heating"] = s.heating;
    if (std::isfinite(s.setpoint)) d["setpoint"] = s.setpoint; else d["setpoint"] = nullptr;
    d["clockValid"] = s.minute >= 0;
    if (s.minute >= 0) d["localMinute"] = s.minute; else d["localMinute"] = nullptr;
    d["temperatureValid"] = s.temperatureValid; d["lightValid"] = s.lightValid;
    d["lightMode"] = core.settings.useLightSensor ? "sensor" : "presence_time";
    d["lightingReason"] = s.lightingReason; d["heatingReason"] = s.heatingReason;
    d["lightingRemainingSeconds"] = s.lightingRemaining;
    d["heatingRemainingSeconds"] = s.heatingRemaining;
  }
  // Return true for a recognized control topic, even when the command is rejected.
  bool command(const char* suffix, const uint8_t* payload, size_t length, uint32_t now) {
    const bool config = !strcmp(suffix,"automation/config/set");
    const bool mode = !strcmp(suffix,"automation/mode/set");
    const bool get = !strcmp(suffix,"automation/get");
    if (!config && !mode && !get) return false;
    ackPending = true; ackOk = false; ackId[0] = 0; ackError = "invalid_command";
    JsonDocument d;
    if (length == 0 || length > 1024 || deserializeJson(d,payload,length) || !d.is<JsonObject>() ||
        !d["version"].is<int>() || d["version"].as<int>() != 1 || !d["requestId"].is<const char*>()) return true;
    const char* id = d["requestId"];
    const size_t n = strlen(id);
    if (n < 1 || n > 64) return true;
    for (size_t i = 0; i < n; ++i) {
      const char c = id[i];
      if (!((c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || (c >= '0' && c <= '9') || c == '-' || c == '_')) return true;
    }
    strcpy(ackId,id);
    for (JsonPair p : d.as<JsonObject>()) {
      const char* k = p.key().c_str();
      if (strcmp(k,"version") && strcmp(k,"requestId") && (get || strcmp(k,config ? "expectedRevision" : "mode")) &&
          !(config && !strcmp(k,"settings"))) return true;
    }
    if (get) { configPending = true; ackOk = true; ackError = nullptr; return true; }
    if (mode) {
      if (!d["mode"].is<const char*>()) return true;
      const char* requested = d["mode"];
      if (!strcmp(requested,"auto")) core.automatic();
      else if (!strcmp(requested,"manual")) core.manual(now);
      else return true;
      ackOk = true; ackError = nullptr;
      return true;
    }
    if (!d["expectedRevision"].is<uint32_t>() || d["expectedRevision"].is<bool>() ||
        d["expectedRevision"].as<uint32_t>() != revision || revision == UINT32_MAX) {
      ackError = "revision_conflict"; return true;
    }
    Settings s = core.settings;
    if (!d["settings"].is<JsonObject>() || !settingsFromJson(d["settings"],s)) {
      ackError = "invalid_settings"; return true;
    }
    JsonDocument record;
    record["version"] = 1; record["revision"] = revision + 1;
    settingsJson(record["settings"].to<JsonObject>(),s);
    char json[504];
    if (measureJson(record) >= sizeof(json)) { ackError = "settings_too_large"; return true; }
    const size_t size = serializeJson(record,json,sizeof(json));
    if (!saver(json,size,revision + 1)) { ackError = "storage_failed"; return true; }
    core.configure(s); ++revision; configPending = true; ackOk = true; ackError = nullptr;
    return true;
  }
  bool acknowledgment(JsonDocument& d) const {
    if (!ackPending) return false;
    if (ackId[0]) d["requestId"] = ackId; else d["requestId"] = nullptr;
    d["ok"] = ackOk; d["revision"] = revision;
    d["mode"] = core.output.manualLighting || core.output.manualHeating ? "manual" : "auto";
    if (ackError) d["error"] = ackError; else d["error"] = nullptr;
    return true;
  }
  void acknowledged() { ackPending = false; }
 private:
  SaveSettings saver;
  bool ackPending = false, ackOk = false;
  char ackId[65] = {};
  const char* ackError = nullptr;
};

inline uint32_t settingsCrc(const char* data, size_t n) {
  uint32_t crc = 0xffffffff;
  for (size_t i = 0; i < n; ++i) {
    crc ^= static_cast<uint8_t>(data[i]);
    for (int j = 0; j < 8; ++j) crc = (crc >> 1) ^ (0xedb88320UL & (0UL - (crc & 1)));
  }
  return ~crc;
}
}
