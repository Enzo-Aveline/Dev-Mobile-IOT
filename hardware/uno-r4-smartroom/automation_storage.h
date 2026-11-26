#pragma once
#include <EEPROM.h>
#include <AutomationProtocol.h>

// Separate 1 KiB flash erase blocks: an interrupted new write leaves the old slot.
struct SettingsRecord {
  uint32_t magic, revision, crc;
  char json[504];
};
inline bool readSettingsRecord(int slot, SettingsRecord& r) {
  if (EEPROM.length() < 2048) return false;
  EEPROM.get(slot * 1024,r);
  if (r.magic != 0x53524131 || r.revision == 0 || !memchr(r.json,0,sizeof(r.json))) return false;
  const size_t n = strlen(r.json);
  if (r.crc != smartroom::settingsCrc(r.json,n)) return false;
  JsonDocument d;
  smartroom::Settings s;
  return !deserializeJson(d,r.json) && d["version"] == 1 &&
    d["revision"].is<uint32_t>() && d["revision"].as<uint32_t>() == r.revision &&
    d["settings"].is<JsonObject>() && d["settings"].size() == 10 &&
    smartroom::settingsFromJson(d["settings"],s);
}
inline bool loadAutomationSettings(char* json, size_t capacity) {
  SettingsRecord a, b;
  const bool va = readSettingsRecord(0,a), vb = readSettingsRecord(1,b);
  if (!va && !vb) return false;
  const SettingsRecord& r = !va || (vb && b.revision > a.revision) ? b : a;
  if (strlen(r.json) >= capacity) return false;
  strcpy(json,r.json);
  return true;
}
inline bool saveAutomationSettings(const char* json, size_t n, uint32_t revision) {
  if (n >= 504 || EEPROM.length() < 2048) return false;
  SettingsRecord r = {};
  r.magic = 0x53524131; r.revision = revision;
  memcpy(r.json,json,n); r.crc = smartroom::settingsCrc(json,n);
  const int slot = revision % 2;
  EEPROM.put(slot * 1024,r);
  SettingsRecord check;
  return readSettingsRecord(slot,check) && check.revision == revision && !strcmp(check.json,json);
}
