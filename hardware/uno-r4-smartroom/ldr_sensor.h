#pragma once
#include <cmath>

// LDR to VCC, fixed resistor to GND, ADC node between them.
// Vnode/VCC = Rfixed/(Rldr+Rfixed); ADC and divider share their supply.
inline float dividerLux(unsigned int raw, unsigned int maximum, float fixedOhms,
                        float rl10Ohms, float gamma) {
  if (!raw || raw >= maximum || !std::isfinite(fixedOhms) || fixedOhms <= 0 ||
      !std::isfinite(rl10Ohms) || rl10Ohms <= 0 || !std::isfinite(gamma) || gamma <= 0) return NAN;
  const float resistance = fixedOhms * (maximum - raw) / raw;
  return std::pow(rl10Ohms * std::pow(10.0f,gamma) / resistance,1.0f/gamma);
}
