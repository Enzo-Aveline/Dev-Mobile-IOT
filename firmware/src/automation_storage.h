#pragma once
#include <Preferences.h>

inline bool loadAutomationSettings(char* json, size_t capacity) {
  Preferences p;
  if (!p.begin("smartroom-auto",true)) return false;
  const String saved = p.getString("config",""); p.end();
  if (saved.isEmpty() || saved.length() >= capacity) return false;
  saved.toCharArray(json,capacity);
  return true;
}
inline bool saveAutomationSettings(const char* json, size_t n, uint32_t) {
  Preferences p;
  if (!p.begin("smartroom-auto",false)) return false;
  const bool written = p.putString("config",json) == n;
  const bool verified = p.getString("config","") == json;
  p.end();
  return written && verified;
}
