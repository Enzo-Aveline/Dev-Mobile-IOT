#pragma once
#include <ArduinoJson.h>
#include "firmware_version.h"

#define SMARTROOM_TEXT_(x) #x
#define SMARTROOM_TEXT(x) SMARTROOM_TEXT_(x)
// Searched in the binary by scripts/ota.cjs: the signed number and the compiled one must match.
static const char SMARTROOM_FIRMWARE_MARK[] = "SMARTROOM-FW:" SMARTROOM_TEXT(SMARTROOM_FIRMWARE_VERSION) ";";

#if __has_include("ota_key.local.h")
#include "ota_key.local.h" // Public key only. The private key stays on the development PC.
#include <OTAUpdate.h>
#include <WiFiS3.h>
#include <Crypto.h>
#include <Ed25519.h>
#include <SHA256.h>

// The Wi-Fi module downloads the file; the main processor reads it back and checks it before installing.
// Arduino's own format only has a CRC, which detects accidents but not a malicious file.
class FirmwareUpdater {
  enum Phase { Idle, Ready, Downloading, Hashing, Verified };
  static constexpr const char* FILE_NAME = "/update.bin";
  static constexpr uint32_t MAX_SIZE = 240UL * 1024; // 256 KB flash, 16 KB bootloader.
  static constexpr uint32_t DOWNLOAD_MS = 300000, FLUSH_MS = 60000;
  Phase phase = Idle;
  OTAUpdate ota;
  SHA256 hash;
  String path;
  uint8_t expected[32] = {};
  uint32_t version = 0, size = 0, otaSize = 0, position = 0, since = 0, lastPoll = 0, failedVersion = 0;
  uint8_t failures = 0;
  const char* result = "none";

  static bool hex(const char* text, uint8_t* out, size_t length) {
    if (!text || strlen(text) != length * 2) return false;
    for (size_t i = 0; i < length * 2; i++) {
      const char c = text[i];
      const int v = c >= '0' && c <= '9' ? c - '0' : c >= 'a' && c <= 'f' ? c - 'a' + 10 : -1;
      if (v < 0) return false;
      out[i / 2] = i % 2 ? out[i / 2] | v : v << 4;
    }
    return true;
  }
  void fail(const char* reason) {
    result = reason;
    if (failedVersion != version) { failedVersion = version; failures = 0; }
    failures++;
    phase = Idle; path = "";
    Serial.print("OTA abandonnee : "); Serial.println(reason);
  }
  void start(const char* host, uint16_t port, const char* ca) {
    const String url = String("https://") + host + ":" + port + path;
    // The Wi-Fi library silently cuts commands longer than 127 characters.
    if (url.length() > 90) return fail("url_too_long");
    if (ota.begin(FILE_NAME) != OTAUpdate::OTA_ERROR_NONE) return fail("storage");
    // Sent with its final zero: the Wi-Fi module reads the certificate as a C string.
    std::string unused;
    modem.write_nowait(std::string(PROMPT(_OTA_SETCAROOT)), unused, "%s%d\r\n", CMD_WRITE(_OTA_SETCAROOT), int(strlen(ca) + 1));
    if (!modem.passthrough(reinterpret_cast<const uint8_t*>(ca), strlen(ca) + 1)) return fail("certificate");
    if (ota.startDownload(url.c_str(), FILE_NAME) < 0) return fail("connection");
    Serial.print("OTA : telechargement de la version "); Serial.println(version);
    phase = Downloading; since = lastPoll = millis();
  }
  void download() {
    if (millis() - since > DOWNLOAD_MS) return fail("timeout");
    if (millis() - lastPoll < 1000) return;
    lastPoll = millis();
    const int received = ota.downloadProgress();
    if (received < 0) return fail("download");
    if (uint32_t(received) < otaSize) return;
    if (ota.verify() != OTAUpdate::OTA_ERROR_NONE) return fail("crc");
    WiFiFileSystem().mount(false);
    hash.reset(); position = 0; phase = Hashing;
  }
  bool read(uint32_t offset, std::string& data) {
    modem.avoid_trim_results();
    return modem.write(std::string(PROMPT(_FILESYSTEM)), data, "%s%d,%d,%s,%lu,%d\r\n", CMD_WRITE(_FILESYSTEM), 0, int(WIFI_FILE_READ), FILE_NAME, (unsigned long)offset, 512);
  }
  // One block per loop turn: local rules keep running meanwhile.
  void hashBlock() {
    std::string data;
    if (!read(position, data) || data.empty() || data.size() > size - position) return fail("read_back");
    hash.update(data.data(), data.size());
    position += data.size();
    if (position < size) return;
    uint8_t actual[32];
    hash.finalize(actual, sizeof(actual));
    if (memcmp(actual, expected, sizeof(actual)) != 0) return fail("hash");
    Serial.println("OTA : signature et empreinte valides");
    phase = Verified; since = millis();
  }
public:
  void announce() const { Serial.print(SMARTROOM_FIRMWARE_MARK); Serial.println(" OTA signee active"); }
  String headers() const { return String("X-SmartRoom-Firmware: ") + SMARTROOM_FIRMWARE_VERSION + "\r\nX-SmartRoom-Ota: " + result + "\r\n"; }
  void offer(JsonVariantConst d) {
    if (phase != Idle || !d.is<JsonObjectConst>()) return;
    const uint32_t v = d["version"] | 0U;
    if (v <= SMARTROOM_FIRMWARE_VERSION || (v == failedVersion && failures >= 3)) return;
    version = v; size = d["size"] | 0U; otaSize = d["otaSize"] | 0U;
    const char* digest = d["sha256"] | "";
    path = d["path"] | "";
    uint8_t signature[64];
    if (!size || size > MAX_SIZE || !otaSize || !path.startsWith("/v1/fw/") || path.indexOf(',') >= 0 ||
        !hex(digest, expected, sizeof(expected)) || !hex(d["signature"] | "", signature, sizeof(signature))) return fail("invalid_offer");
    const String message = String("smartroom-ota-v1\nuno-r4-wifi\n") + version + "\n" + size + "\n" + digest + "\n";
    if (!Ed25519::verify(signature, SMARTROOM_OTA_PUBLIC_KEY, message.c_str(), message.length())) return fail("signature");
    phase = Ready;
  }
  void loop(unsigned pendingHistory, const char* host, uint16_t port, const char* ca, void (*leave)()) {
    switch (phase) {
      case Idle: return;
      case Ready: return start(host, port, ca);
      case Downloading: return download();
      case Hashing: return hashBlock();
      case Verified:
        // The history queue is in RAM: empty it before restarting, within one minute.
        if (pendingHistory && millis() - since < FLUSH_MS) return;
        Serial.println("OTA : installation, ne pas couper l'alimentation");
        leave();
        ota.update(FILE_NAME); // On success the Wi-Fi module restarts the board here.
        return fail("install");
    }
  }
};
#else
// No key on this PC (`task ota:init`): OTA is compiled out and USB remains the only way.
class FirmwareUpdater {
public:
  void announce() const { Serial.print(SMARTROOM_FIRMWARE_MARK); Serial.println(" OTA inactive"); }
  String headers() const { return String(); }
  void offer(JsonVariantConst) {}
  void loop(unsigned, const char*, uint16_t, const char*, void (*)()) {}
};
#endif
static FirmwareUpdater firmwareUpdater;
