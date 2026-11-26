// First hardware test for Arduino UNO R4 WiFi.
// No sensors, network or external wiring required.
bool ledOn = false;
unsigned long lastChange = 0;
unsigned long changes = 0;

void setup() {
  pinMode(LED_BUILTIN, OUTPUT);
  digitalWrite(LED_BUILTIN, LOW);
  Serial.begin(115200);
  // Do not wait for the serial monitor: the LED must blink with USB power alone.
}

void loop() {
  if (millis() - lastChange < 500) return;
  lastChange = millis();
  ledOn = !ledOn;
  digitalWrite(LED_BUILTIN, ledOn ? HIGH : LOW);
  Serial.print("UNO_R4_TEST LED=");
  Serial.print(ledOn ? "ON" : "OFF");
  Serial.print(" step=");
  Serial.println(++changes);
}
