#pragma once
#include <cmath>

// LDR divider: fixed resistor=10 kΩ, rl10=50 kΩ, gamma=0.7.
inline float lightLuxFromResistance(float resistance) {
  const float lux = std::pow(50000.0f * std::pow(10.0f, 0.7f) / resistance, 1.0f / 0.7f);
  return std::isfinite(lux) && lux >= 0.1f && lux <= 100000.0f ? lux : NAN;
}

// Wokwi's ideal 12-bit model: ADC reference and sensor supply are both 3.3 V.
// The common supply cancels in the divider ratio. Do not apply ESP32's
// hardware/eFuse calibration to this ideal simulator reading.
inline float lightLuxFromAdc(unsigned int raw) {
  if (raw == 0 || raw >= 4095) return NAN;
  return lightLuxFromResistance(10000.0f * raw / (4095.0f - raw));
}

// Separate path for a physical ESP32, requiring validation/calibration on hardware.
inline float lightLuxFromMillivolts(unsigned int millivolts) {
  // Supported ESP32 ADC_11db voltage interval. Outside it, report invalid.
  if (millivolts < 150 || millivolts > 3100) return NAN;
  const float voltage = millivolts / 1000.0f;
  const float resistance = 10000.0f * voltage / (3.3f - voltage);
  return lightLuxFromResistance(resistance);
}
