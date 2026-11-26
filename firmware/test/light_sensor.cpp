#include <cassert>
#include <cmath>
#include <cstdio>
#include "light_sensor.h"

int main() {
  // Golden codes for the 3.3 V / 12-bit ideal divider, not calibrated mV.
  // Quantisation is allowed; in particular do not convert a 3020-lux input to ~1495.
  assert(std::fabs(lightLuxFromAdc(344) - 3020.0f) / 3020.0f < 0.01f);
  assert(std::fabs(lightLuxFromAdc(1001) - 500.0f) / 500.0f < 0.01f);
  assert(std::fabs(lightLuxFromAdc(1558) - 200.0f) / 200.0f < 0.01f);
  assert(lightLuxFromAdc(1550) > 200.0f);
  assert(lightLuxFromAdc(1565) < 200.0f);
  assert(lightLuxFromAdc(2000) < lightLuxFromAdc(1000));
  assert(std::isnan(lightLuxFromAdc(0)));
  assert(std::isnan(lightLuxFromAdc(4095)));
  assert(std::isnan(lightLuxFromAdc(4096)));

  // Known divider voltages for the matching LDR model, rounded to 1 mV.
  assert(std::fabs(lightLuxFromMillivolts(1650) - 100.0f) < 1.0f);
  assert(std::fabs(lightLuxFromMillivolts(1259) - 200.0f) < 2.0f);
  assert(std::fabs(lightLuxFromMillivolts(548) - 1000.0f) < 5.0f);
  assert(lightLuxFromMillivolts(2000) < lightLuxFromMillivolts(1000));
  assert(std::isnan(lightLuxFromMillivolts(0)));
  assert(std::isnan(lightLuxFromMillivolts(149)));
  assert(std::isnan(lightLuxFromMillivolts(3101)));
  assert(std::isnan(lightLuxFromMillivolts(3300)));
  std::puts("PASS: Wokwi raw ADC and separate calibrated-voltage conversion");
}
