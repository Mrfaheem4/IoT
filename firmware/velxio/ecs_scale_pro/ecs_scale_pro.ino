// ECS Scale Pro: ESP32 sketch for the Velxio simulator. SIMULATED, no hardware was built.
//
// Four load cells, a thickness gauge, humidity, tilt/motion, a case switch, a QR label
// scanner, a real-time clock and a colour display around the same counting rule as the
// basic scale. The arithmetic lives in scale_math.h. README.md has the pin table and says
// why each part is there.
//
// Keys:  0-9 count   # weigh and send   * tare   A next stage   B new bundle   C cancel
//        D menu: 1 paper type  2 learn unit weight  3 corner calibration  4 self-test
//                5 clear tamper (supervisor code)   6 restart
//
// The HMAC key and the supervisor code are public demo values. They protect nothing.

#include <WiFi.h>
#include <PubSubClient.h>
#include <Keypad.h>
#include <Wire.h>
#include <SPI.h>
#include <DHT.h>
#include <Adafruit_GFX.h>
#include <Adafruit_ILI9341.h>
#include <Fonts/FreeSans9pt7b.h>
#include <Fonts/FreeSansBold12pt7b.h>
#include <Fonts/FreeSansBold24pt7b.h>
#include <Preferences.h>
#include <time.h>
#include <sys/time.h>
#include "esp_sntp.h"
#include "mbedtls/md.h"
#include "scale_math.h"

// ---- settings the project builder fills in ----------------------------------
const char* TOPIC_PREFIX = "ecs-demo-0000000000";
const char* SCALE_ID     = "VELXIO-PRO";
const char* MQTT_BROKER  = "broker.hivemq.com";
const int   MQTT_PORT    = 1883;
// -----------------------------------------------------------------------------
const char* WIFI_SSID = "Velxio-GUEST";
const char* DEMO_KEY  = "demo-only-not-secure-ecs-2026";
const char* SUPERVISOR_CODE = "2026";
const float NOMINAL_COUNTS_PER_G = 715.8f;   // 3 kg cell, 1 mV/V, HX711 gain 128
const float CHECK_WEIGHT_G = 1000.0f;
const float GAUGE_MM = 100.0f;               // travel of the thickness gauge

// ---- pins ----
const int DT[4] = {36, 39, 35, 17}, PIN_SCK = 12;
const int PIN_GAUGE = 34, PIN_DHT = 19, PIN_CASE = 15, PIN_BUZZ = 2, PIN_SCAN_RX = 16;
const int TFT_DC = 5;                        // TFT SCK 18, MOSI 23, RST to 3V3, CS to GND (only SPI part)
char keymap[4][4] = {{'1','2','3','A'},{'4','5','6','B'},{'7','8','9','C'},{'*','0','#','D'}};
byte rowPins[4] = {13, 14, 27, 26}, colPins[4] = {25, 33, 32, 4};

Keypad keypad(makeKeymap(keymap), rowPins, colPins, 4, 4);
Adafruit_ILI9341 tft(-1, TFT_DC);
DHT dht(PIN_DHT, DHT22);
WiFiClient tcp;
PubSubClient mqtt(tcp);
Preferences nvs;
portMUX_TYPE sckMux = portMUX_INITIALIZER_UNLOCKED;

const char* STAGES[4] = {"hall", "office_in", "faculty", "office_out"};
const char* STAGE_LABEL[4] = {"Exam hall", "Office in", "Faculty", "Office out"};

// ---- state ----
long  zeroCounts[4] = {0, 0, 0, 0};
float gramsPerCount[4];
const int WIN = 8;
float win[WIN]; int winN = 0, winAt = 0;
pro::Platform plat = {0, 0, 0, 0};
float unitG[pro::PAPER_TYPES], unitRh[pro::PAPER_TYPES]; int unitN[pro::PAPER_TYPES];
float rh = 50, tempC = 25, gaugeZero = 0, tiltDeg = 0, restA[3] = {0, 0, 1};
bool  dhtOk = false, mpuOk = false, rtcOk = false, cellsOk = false, tamper = false, moved = false;
int   stage = 0, expected = 0, type = 0;
String entry, bundleId, topicRecord, topicDiag, scanLine;
uint32_t bundleNo = 0, bootTag = 0;
uint64_t lastSeq = 0;

// What this scale remembers about a bundle from its first good weighing.
struct Seen { char id[33]; uint8_t type, stage; uint16_t n; float unit_g, rh; };
const int SEEN_MAX = 8; Seen seen[SEEN_MAX]; int seenAt = 0;

// ---------- helpers ----------
String num1(float x) {                          // as JavaScript prints a value rounded to 0.1
  long t = lroundf(x * 10.0f); if (t == 0) return "0";
  String s = t < 0 ? "-" : ""; long a = labs(t); s += String(a / 10);
  if (a % 10) { s += "."; s += String(a % 10); }
  return s;
}
String hmacHex(const String& msg) {
  unsigned char out[32];
  mbedtls_md_hmac(mbedtls_md_info_from_type(MBEDTLS_MD_SHA256), (const unsigned char*)DEMO_KEY, strlen(DEMO_KEY),
                  (const unsigned char*)msg.c_str(), msg.length(), out);
  char hex[65]; for (int i = 0; i < 32; i++) sprintf(hex + i * 2, "%02x", out[i]);
  return String(hex);
}
bool clockOk = false;                           // the clock chip counts only after this scale has set it from network time
// The keypad has its own task: a broker connect can block the main loop for seconds, and keys
// pressed during a network drop must not be lost.
QueueHandle_t keyQueue;
void keyTask(void *) { for (;;) { char k = keypad.getKey(); if (k) xQueueSend(keyQueue, &k, 0); vTaskDelay(pdMS_TO_TICKS(10)); } }
char nextKey() { char k = 0; xQueueReceive(keyQueue, &k, 0); return k; }
void beep(int times, int ms) { for (int i = 0; i < times; i++) { digitalWrite(PIN_BUZZ, HIGH); delay(ms); digitalWrite(PIN_BUZZ, LOW); if (i + 1 < times) delay(80); } }

// ---------- display: navy, soft greys, peach only where someone must act ----------
constexpr uint16_t rgb(uint8_t r, uint8_t g, uint8_t b) { return ((r & 0xF8) << 8) | ((g & 0xFC) << 3) | (b >> 3); }
const uint16_t C_BG = rgb(20, 26, 44), C_CARD = rgb(31, 39, 63), C_LINE = rgb(66, 77, 107),
               C_TEXT = rgb(230, 232, 236), C_MUTE = rgb(156, 163, 178), C_ACCENT = rgb(242, 162, 119);

// Text is drawn off screen and pushed as one block: far fewer SPI transfers, no flicker.
void block(int x, int y, int w, int h, uint16_t bg, const String& s, const GFXfont* f, uint16_t fg, bool right = false) {
  GFXcanvas16 c(w, h); if (!c.getBuffer()) return;
  c.fillScreen(bg); c.setFont(f); c.setTextWrap(false); c.setTextColor(fg);
  int16_t bx, by; uint16_t bw, bh; c.getTextBounds(s, 0, 0, &bx, &by, &bw, &bh);
  int16_t ax, ay; uint16_t aw, ah; c.getTextBounds("Hg", 0, 0, &ax, &ay, &aw, &ah);
  c.setCursor(right ? w - bw - bx - 1 : 0, (h - ah) / 2 - ay); c.print(s);
  tft.drawRGBBitmap(x, y, c.getBuffer(), w, h);
}
String lastText[8];
void cell(int slot, int x, int y, int w, int h, uint16_t bg, const String& s, const GFXfont* f, uint16_t fg, bool right = false) {
  String key = s + (char)('a' + (fg == C_ACCENT)); if (lastText[slot] == key) return;
  lastText[slot] = key; block(x, y, w, h, bg, s, f, fg, right);
}
void frame() {
  tft.fillScreen(C_BG);
  tft.fillRoundRect(8, 32, 304, 104, 8, C_CARD);
  tft.fillRoundRect(8, 144, 196, 88, 8, C_CARD);
  tft.fillRoundRect(212, 144, 100, 88, 8, C_CARD);
  tft.drawRoundRect(224, 156, 76, 52, 4, C_LINE);
  for (int i = 0; i < 8; i++) lastText[i] = "";
}
int queued();
void header() {
  cell(0, 10, 4, 180, 24, C_BG, String(STAGE_LABEL[stage]) + "  " + bundleId, &FreeSans9pt7b, C_TEXT);
  int q = queued(); bool up = mqtt.connected();
  cell(1, 192, 4, 118, 24, C_BG, up ? (q ? String(q) + " sending" : String("Online")) : String("Offline, ") + q, &FreeSans9pt7b, up ? C_MUTE : C_ACCENT, true);
}
void big(const String& a, const String& b, bool attention) {
  cell(2, 18, 42, 284, 50, C_CARD, a, a.length() > 11 ? &FreeSansBold12pt7b : &FreeSansBold24pt7b, attention ? C_ACCENT : C_TEXT);
  cell(3, 18, 100, 284, 26, C_CARD, b, &FreeSans9pt7b, C_MUTE);
}
float heightMm() { float mv = 0; for (int i = 0; i < 4; i++) mv += analogReadMilliVolts(PIN_GAUGE); return mv / 4 / 3300.0f * GAUGE_MM; }
void info() {
  cell(4, 18, 150, 176, 24, C_CARD, pro::paper(type).label, &FreeSans9pt7b, C_TEXT);
  cell(5, 18, 176, 176, 24, C_CARD, String(plat.total, 0) + " g   " + String(heightMm() - gaugeZero, 1) + " mm", &FreeSans9pt7b, C_TEXT);
  cell(6, 18, 202, 176, 24, C_CARD, dhtOk ? String(rh, 0) + " %RH   " + String(tempC, 0) + " C" : String("No humidity"), &FreeSans9pt7b, dhtOk ? C_MUTE : C_ACCENT);
  // Tray seen from above with the centre of mass.
  static int ox = -1, oy = -1;
  int dx = constrain((int)(plat.x_mm / 130.0f * 36), -33, 33), dy = constrain((int)(-plat.y_mm / 90.0f * 24), -21, 21);
  if (lastText[7] == "") ox = -1;
  if (dx != ox || dy != oy) {
    bool off = fabsf(plat.x_mm) > pro::EDGE_LIMIT * 130 || fabsf(plat.y_mm) > pro::EDGE_LIMIT * 90;
    if (ox != -1) tft.fillCircle(262 + ox, 182 + oy, 4, C_CARD);
    tft.fillCircle(262 + dx, 182 + dy, 4, off ? C_ACCENT : C_TEXT); ox = dx; oy = dy;
  }
  cell(7, 222, 211, 82, 18, C_CARD, "Centre", &FreeSans9pt7b, C_MUTE);
}
void idle() {
  header();
  if (tamper) big("Case opened", "Supervisor: menu D, then 5", true);
  else if (moved) big("Scale moved", "Empty the tray, press *", true);
  else big(entry.length() ? entry : expected ? String(expected) : String("--"), "Expected count.  # weighs", false);
  info();
}

// ---------- load cells ----------
bool readCells(long raw[4], uint32_t waitMs) {
  uint32_t t0 = millis();
  for (;;) {
    bool ready = true; for (int i = 0; i < 4; i++) if (digitalRead(DT[i])) { ready = false; break; }
    if (ready) break;
    if (millis() - t0 > waitMs) return false;
    delay(1);
  }
  for (int i = 0; i < 4; i++) raw[i] = 0;
  for (int b = 0; b < 25; b++) {               // pulse 25: channel A, gain 128
    portENTER_CRITICAL(&sckMux);               // SCK high for 60 us would switch a real HX711 off
    digitalWrite(PIN_SCK, HIGH); delayMicroseconds(1);
    if (b < 24) for (int i = 0; i < 4; i++) raw[i] = (raw[i] << 1) | digitalRead(DT[i]);
    digitalWrite(PIN_SCK, LOW);
    portEXIT_CRITICAL(&sckMux);
    delayMicroseconds(1);
  }
  for (int i = 0; i < 4; i++) if (raw[i] & 0x800000) raw[i] |= ~0xFFFFFFL;
  return true;
}
bool sampleCells(uint32_t waitMs) {
  long raw[4]; if (!readCells(raw, waitMs)) return false;
  float g[4]; for (int i = 0; i < 4; i++) g[i] = (raw[i] - zeroCounts[i]) * gramsPerCount[i];
  pro::Platform p = pro::combine(g);
  win[winAt] = p.total; winAt = (winAt + 1) % WIN; if (winN < WIN) winN++;
  // Position is smoothed; the total goes through the trimmed mean.
  plat.x_mm += (p.x_mm - plat.x_mm) * 0.5f; plat.y_mm += (p.y_mm - plat.y_mm) * 0.5f;
  plat.twist += (p.twist - plat.twist) * 0.5f; plat.total = pro::trimmedMean(win, winN);
  // Slow zero drift is followed only while the tray is empty and still.
  if (winN == WIN && fabsf(plat.total) < 1.0f && pro::isStill(win, WIN))
    for (int i = 0; i < 4; i++) zeroCounts[i] += (long)((raw[i] - zeroCounts[i]) * 0.05f);
  return true;
}
// A full window of fresh readings that agree within 1 g.
bool settle(uint32_t limitMs) {
  uint32_t t0 = millis(); winN = 0; winAt = 0;
  while (millis() - t0 < limitMs) { if (!sampleCells(400)) return false; if (winN == WIN && pro::isStill(win, WIN)) return true; }
  return false;
}
bool averageRaw(float out[4], int n) {
  double s[4] = {0, 0, 0, 0}; long r[4];
  for (int k = 0; k < n; k++) { if (!readCells(r, 600)) return false; for (int i = 0; i < 4; i++) s[i] += r[i]; }
  for (int i = 0; i < 4; i++) out[i] = s[i] / n;
  return true;
}

// ---------- I2C: MPU6050 at 0x69, DS3231 at 0x68 ----------
bool readReg(uint8_t addr, uint8_t reg, uint8_t* buf, int n) {
  Wire.beginTransmission(addr); Wire.write(reg); if (Wire.endTransmission(false)) return false;
  if (Wire.requestFrom((int)addr, n) != n) return false;
  for (int i = 0; i < n; i++) buf[i] = Wire.read();
  return true;
}
bool readAccel(float a[3]) {
  uint8_t b[6]; if (!readReg(0x69, 0x3B, b, 6)) return false;
  for (int i = 0; i < 3; i++) a[i] = (int16_t)(b[i * 2] << 8 | b[i * 2 + 1]) / 16384.0f;
  return true;
}
uint8_t bcd(int v) { return (v / 10) << 4 | v % 10; }
int unbcd(uint8_t v) { return (v >> 4) * 10 + (v & 15); }
time_t rtcRead() {
  uint8_t b[7]; if (!readReg(0x68, 0, b, 7)) return 0;
  // days since 1970 (civil calendar), so no time zone can creep in
  int y = 2000 + unbcd(b[6]), m = unbcd(b[5] & 0x1F), d = unbcd(b[4] & 0x3F); if (m < 1 || m > 12 || d < 1) return 0;
  y -= m <= 2; int era = y / 400; unsigned yoe = y - era * 400, doy = (153 * (m + (m > 2 ? -3 : 9)) + 2) / 5 + d - 1, doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
  long days = era * 146097L + (long)doe - 719468L;
  return (time_t)days * 86400 + unbcd(b[2] & 0x3F) * 3600L + unbcd(b[1] & 0x7F) * 60 + unbcd(b[0] & 0x7F);
}
void rtcWrite(time_t t) {
  struct tm g; gmtime_r(&t, &g); Wire.beginTransmission(0x68); Wire.write(0);
  uint8_t v[7] = {bcd(g.tm_sec), bcd(g.tm_min), bcd(g.tm_hour), (uint8_t)(g.tm_wday + 1), bcd(g.tm_mday), bcd(g.tm_mon + 1), bcd(g.tm_year % 100)};
  Wire.write(v, 7); Wire.endTransmission();
}
volatile bool ntpSynced = false;
void onNtp(struct timeval*) { ntpSynced = true; }
String isoNow() { time_t t = time(nullptr); struct tm g; gmtime_r(&t, &g); char b[24]; strftime(b, sizeof b, "%Y-%m-%dT%H:%M:%SZ", &g); return String(b); }
uint64_t nextSeq() {
  time_t t = time(nullptr); uint64_t s = t > 1700000000 ? (uint64_t)(t - 1700000000) * 10ULL : 0;
  if (s <= lastSeq) s = lastSeq + 1;
  lastSeq = s; nvs.putULong64("seq", s); return s;
}

// ---------- outbox: a record stays in flash until the broker has handed it back ----------
// PubSubClient sends at QoS 0, which reports nothing. The scale therefore listens to its own
// topic: seeing the same HMAC come back proves the broker had the record.
const int OUTBOX = 20;
uint32_t outHead = 0, outTail = 0, outSentAt = 0; bool outWaiting = false; int outTries = 0;
int queued() { return outTail - outHead; }
String outKey(uint32_t n) { return String("q") + (n % OUTBOX); }
bool outPush(const String& s) {
  if (queued() >= OUTBOX || !nvs.putString(outKey(outTail).c_str(), s)) return false;
  outTail++; nvs.putUInt("tail", outTail); return true;
}
void onMessage(char*, byte* p, unsigned int n) {
  if (!queued()) return;
  String head = nvs.getString(outKey(outHead).c_str(), "");
  if (head.length() != n || memcmp(head.c_str(), p, n)) return;
  nvs.remove(outKey(outHead).c_str()); outHead++; nvs.putUInt("head", outHead); outWaiting = false; outTries = 0;
  Serial.printf("[NET] delivered, %d left in the outbox\n", queued());
}
void diag(const String& body) {                 // extra detail; topic does not end in /record
  String s = String("{\"d\":") + body + ",\"hmac\":\"" + hmacHex(body) + "\"}";
  bool ok = mqtt.connected() && mqtt.publish(topicDiag.c_str(), s.c_str(), false);
  Serial.printf("[DIAG]%s %s\n", ok ? "" : " (not sent)", body.c_str());
}
uint32_t nextTry = 0, backoff = 2000; bool wasUp = false;
void netTick() {
  if (WiFi.status() == WL_CONNECTED && !mqtt.connected() && (int32_t)(millis() - nextTry) >= 0) {
    if (wasUp) { wasUp = false; outWaiting = false; Serial.println("[NET] connection lost, records are kept"); header(); }
    String id = String("ecs-pro-") + String(bootTag, HEX);
    if (mqtt.connect(id.c_str())) {
      mqtt.subscribe(topicRecord.c_str()); wasUp = true; backoff = 2000; outWaiting = false;
      Serial.printf("[NET] MQTT connected, %d in the outbox\n", queued());
      diag(String("{\"event\":\"online\",\"queued\":") + queued() + ",\"tamper\":" + (tamper ? "true" : "false") + "}");
    } else { Serial.printf("[NET] MQTT failed (%d), retry in %lu s\n", mqtt.state(), (unsigned long)backoff / 1000); }
    nextTry = millis() + backoff; if (!mqtt.connected()) backoff = min<uint32_t>(backoff * 2, 30000);
    header();
  }
  mqtt.loop();
  if (mqtt.connected() && queued() && (!outWaiting || millis() - outSentAt > 6000)) {
    String s = nvs.getString(outKey(outHead).c_str(), "");
    if (s == "") { outHead++; nvs.putUInt("head", outHead); return; }
    bool ok = mqtt.publish(topicRecord.c_str(), s.c_str(), false);      // never retained
    outWaiting = true; outSentAt = millis(); outTries++;
    Serial.printf("[NET] %s (try %d)\n", ok ? "published" : "PUBLISH FAILED", outTries);
  }
  if (ntpSynced) { ntpSynced = false; rtcWrite(time(nullptr)); clockOk = true; if (!nvs.getBool("rtcOk", false)) nvs.putBool("rtcOk", true); Serial.println("[TIME] network time, clock chip set"); }
}

// ---------- bundles ----------
Seen* findSeen(const String& id) { for (int i = 0; i < SEEN_MAX; i++) if (id == seen[i].id) return &seen[i]; return nullptr; }
void saveSeen() { nvs.putBytes("seen", seen, sizeof seen); nvs.putInt("seenAt", seenAt); }
void newBundle() { char b[24]; bundleNo++; snprintf(b, sizeof b, "VP-%04X-%lu", (unsigned)(bootTag & 0xFFFF), (unsigned long)bundleNo); bundleId = b; stage = 0; expected = 0; entry = ""; }
void onLabel(const String& s) {
  pro::Label l;
  if (!pro::parseLabel(s.c_str(), l)) { big("Label unreadable", "Scan again or key it in", true); beep(2, 120); diag("{\"event\":\"label_rejected\"}"); delay(1500); idle(); return; }
  bundleId = l.bundle; type = l.type; expected = l.expected; entry = "";
  Seen* k = findSeen(bundleId); stage = k ? (k->stage + 1) % 4 : 0;
  Serial.printf("[SCAN] %s %s x%d, stage %s\n", l.bundle, pro::paper(type).slug, expected, STAGES[stage]);
  beep(1, 60); idle();
}

// ---------- weigh, judge, record ----------
pro::Input measure() {
  pro::Input in{}; in.net_g = plat.total / cosf(tiltDeg * DEG_TO_RAD); in.x_mm = plat.x_mm; in.y_mm = plat.y_mm; in.twist = plat.twist;
  in.tilt_deg = tiltDeg; in.rh = rh; in.type = type; in.expected = expected; in.tamper = tamper; in.moved = moved;
  float h = heightMm() - gaugeZero; in.height_mm = h < 0.5f ? -1 : h;    // plate not lowered: no second opinion
  in.cal = {unitG[type], unitN[type], unitRh[type], false};
  Seen* k = findSeen(bundleId); if (k && stage > 0 && k->type == type) in.cal = {k->unit_g, k->n, k->rh, true};
  return in;
}
void weigh() {
  if (entry.length()) { expected = entry.toInt(); entry = ""; }
  int most = pro::paper(type).loose ? 1000 : 99;
  if (expected < 1 || expected > most) { big("Bad count", String("Enter 1 to ") + most, true); delay(1500); idle(); return; }
  if (!clockOk) { big("Clock not set", "Needs the network once", true); Serial.println("[TIME] not set, weighing refused"); beep(2, 120); delay(1500); idle(); return; }
  if (queued() >= OUTBOX) { big("Outbox full", "Connect before weighing", true); beep(2, 120); delay(1500); idle(); return; }
  big("Weighing", "Hands off the tray", false);
  if (!settle(8000)) { big("Hold still", "No stable reading, nothing sent", true); diag("{\"event\":\"unstable\"}"); delay(1500); idle(); return; }

  pro::Input in = measure(); pro::Output o = pro::evaluate(in); bool loose = pro::paper(type).loose;
  const char* res = pro::resultName(o.result);
  uint64_t seq = nextSeq(); char sq[24]; snprintf(sq, sizeof sq, "%llu", (unsigned long long)seq);
  // Canonical JSON: sorted keys, no spaces. The HMAC covers exactly this text.
  String b = String("{\"bundle_id\":\"") + bundleId + "\",\"count\":" + (o.count < 0 ? String("null") : String(o.count)) +
    ",\"expected\":" + expected + ",\"missing\":" + o.missing + ",\"mode\":\"" + (loose ? "sheet" : "booklet") +
    "\",\"net_g\":" + num1(in.net_g) + ",\"paper_type\":\"" + pro::paper(type).slug + "\",\"result\":\"" + res +
    "\",\"scale_id\":\"" + SCALE_ID + "\",\"seq\":" + sq + ",\"stage\":\"" + STAGES[stage] + "\",\"ts\":\"" + isoNow() +
    "\",\"u95\":" + (loose ? num1(max(o.u95, 0.1f)) : String("null")) + ",\"unit_g\":" + num1(o.unit_g) + ",\"v\":1}";
  String rec = b.substring(0, b.length() - 1) + ",\"hash\":null,\"hmac\":\"" + hmacHex(b) + "\"}";
  bool kept = outPush(rec);
  Serial.printf("[SCALE] %s expected=%d net=%.1f est=%.2f sd=%.2f thick=%.1f z=%.1f x=%.0f y=%.0f -> %s %s\n", pro::paper(type).slug, expected,
                in.net_g, o.est, o.sd, o.heightCount, o.z, in.x_mm, in.y_mm, res, o.reason);
  Serial.println(rec);
  if (!kept) Serial.println("[NET] OUTBOX WRITE FAILED");

  String l1, l2 = o.reason; bool attention = o.result != pro::V_OK && o.result != pro::V_WITHIN;
  int u = max(1, (int)ceilf(o.u95));
  if (o.result == pro::V_OK) { l1 = String(o.count) + " OK"; l2 = in.cal.ownBundle ? "Same as at the hall" : "All there"; }
  else if (o.result == pro::V_CHECK) { l1 = "Check"; if (o.looksLike >= 0) l2 = String("Looks like ") + pro::paper(o.looksLike).label; }
  else if (loose) { l1 = String("EST ") + o.count; l2 = String("+/-") + u + (o.result == pro::V_WITHIN ? ", within tolerance" : o.result == pro::V_MISSING ? String(", about ") + o.missing + " missing" : String(", more than expected")); }
  else if (o.result == pro::V_MISSING) { l1 = String(o.missing) + " missing"; l2 = String(o.count) + " of " + expected; }
  else { l1 = String(o.count - expected) + " extra"; l2 = String(o.count) + ", expected " + expected; }
  if (in.height_mm < 0 && o.result != pro::V_CHECK) l2 += ", no gauge";
  if (!kept) { l1 = "Not saved"; l2 = "Write this one down"; attention = true; }
  big(l1, l2, attention); info();
  if (o.result == pro::V_MISSING) beep(1, 600); else beep(attention ? 2 : 1, 120);

  diag(String("{\"event\":\"weigh\",\"seq\":") + sq + ",\"reason\":\"" + o.reason + "\",\"est\":" + String(o.est, 2) + ",\"sd\":" + String(o.sd, 2) +
       ",\"thickness_mm\":" + (in.height_mm < 0 ? String("null") : num1(in.height_mm)) + ",\"thickness_count\":" + (in.height_mm < 0 ? String("null") : num1(o.heightCount)) +
       ",\"z\":" + String(o.z, 1) + ",\"x_mm\":" + num1(in.x_mm) + ",\"y_mm\":" + num1(in.y_mm) + ",\"twist_g\":" + num1(in.twist) +
       ",\"tilt\":" + num1(in.tilt_deg) + ",\"rh\":" + num1(rh) + ",\"temp\":" + num1(tempC) + ",\"own\":" + (in.cal.ownBundle ? "true" : "false") + "}");

  if (o.result != pro::V_CHECK) {               // after CHECK the same handover is weighed again
    Seen* k = findSeen(bundleId);
    if (stage == 0 && (o.result == pro::V_OK || o.result == pro::V_WITHIN)) {
      if (!k) { k = &seen[seenAt]; seenAt = (seenAt + 1) % SEEN_MAX; memset(k, 0, sizeof *k); }
      strlcpy(k->id, bundleId.c_str(), sizeof k->id); k->type = type; k->n = expected; k->unit_g = in.net_g / expected; k->rh = rh;
    }
    if (k) { k->stage = stage; saveSeen(); }
    if (stage < 3) stage++; else newBundle();
  }
  uint32_t t0 = millis(); while (millis() - t0 < 3000) { netTick(); delay(10); }
  idle();
}

// ---------- service ----------
bool tare() {
  float a[4]; if (!averageRaw(a, 8)) return false;
  for (int i = 0; i < 4; i++) zeroCounts[i] = lroundf(a[i]);
  gaugeZero = heightMm(); if (gaugeZero > 3) gaugeZero = 0;     // something under the plate: keep the factory zero
  if (mpuOk) readAccel(restA);
  moved = false; winN = 0; plat = {0, 0, 0, 0}; return true;
}
char waitKey() { for (;;) { char k = nextKey(); if (k) { Serial.println("[KEY] in menu"); return k; } netTick(); delay(5); } }
void cornerCal() {
  const char* where[4] = {"front left", "front right", "back left", "back right"}; float c[4][4], z[4];
  big("Empty the tray", "then press #", false); if (waitKey() != '#') { idle(); return; }
  if (!tare()) { big("Cells silent", "Check the wiring", true); delay(1500); idle(); return; }
  for (int i = 0; i < 4; i++) z[i] = zeroCounts[i];
  for (int s = 0; s < 4; s++) {
    big("1 kg " + String(where[s]), "then press #", false); if (waitKey() != '#') { idle(); return; }
    delay(300); if (!averageRaw(c[s], 8)) { idle(); return; }
    for (int i = 0; i < 4; i++) c[s][i] -= z[i];
  }
  float k[4]; bool ok = pro::solveCorners(c, CHECK_WEIGHT_G, k);
  for (int i = 0; i < 4 && ok; i++) ok = fabsf(k[i] * NOMINAL_COUNTS_PER_G - 1) < 0.10f;   // more than 10 % off is a fault, not a tolerance
  if (ok) { memcpy(gramsPerCount, k, sizeof k); nvs.putBytes("gpc", k, sizeof k); }
  String f = "["; for (int i = 0; i < 4; i++) f += (i ? "," : "") + String((k[i] * NOMINAL_COUNTS_PER_G - 1) * 100, 2);
  diag(String("{\"event\":\"corner_cal\",\"ok\":") + (ok ? "true" : "false") + ",\"correction_pct\":" + f + "]}");
  big(ok ? "Calibrated" : "Not accepted", ok ? "Remove the weight" : "Was it moved each time?", !ok); delay(1800); idle();
}
void learnUnit() {
  if (entry.length()) entry = "";
  big("Count a sample", "Type how many, then #", false); String n;
  for (;;) { char k = waitKey(); if (k == '#') break; if (k == 'C') { idle(); return; } if (isdigit(k) && n.length() < 3) { n += k; big(n, "units on the tray, then #", false); } }
  int c = n.toInt(); if (c < 10) { big("Too few", "Use 10 or more", true); delay(1500); idle(); return; }
  if (!settle(8000)) { big("Hold still", "", true); delay(1200); idle(); return; }
  float u = plat.total / c, book = pro::paper(type).unit_g;
  bool ok = fabsf(u / book - 1) < 0.15f;
  if (ok) { unitG[type] = u; unitN[type] = c; unitRh[type] = rh; nvs.putBytes("ug", unitG, sizeof unitG); nvs.putBytes("un", unitN, sizeof unitN); nvs.putBytes("ur", unitRh, sizeof unitRh); }
  diag(String("{\"event\":\"unit_cal\",\"ok\":") + (ok ? "true" : "false") + ",\"paper_type\":\"" + pro::paper(type).slug + "\",\"n\":" + c + ",\"unit_g\":" + String(u, 3) + "}");
  big(ok ? String(u, 2) + " g" : String("Not accepted"), ok ? "per unit, saved" : "15 % off: right paper?", !ok); delay(1800); idle();
}
bool selfTest() {
  float a[4]; String bad; cellsOk = averageRaw(a, 4);
  if (!cellsOk) bad += " cells"; else for (int i = 0; i < 4; i++) if (a[i] == 0 || fabsf(a[i]) > 8000000) { bad += " cell" + String(i + 1); cellsOk = false; }
  uint8_t id = 0; mpuOk = readReg(0x69, 0x75, &id, 1); if (!mpuOk) bad += " motion";
  rtcOk = rtcRead() > 1700000000; if (!rtcOk) bad += " clock";
  float h = dht.readHumidity(true); dhtOk = !isnan(h); if (dhtOk) { rh = h; tempC = dht.readTemperature(); } else bad += " humidity";
  if (hmacHex("abc") != "4b3d9812b5857aefd3d41a80d584fbcc3c9b1f211e0b582f58266d6490372994") bad += " signing";
  bad.trim();
  diag(String("{\"event\":\"self_test\",\"ok\":") + (bad == "" ? "true" : "false") + ",\"failed\":\"" + bad + "\"}");
  big(bad == "" ? "Self-test OK" : "Self-test", bad == "" ? "cells, motion, clock, humidity, signing" : "Failed: " + bad, bad != "");
  return bad == "";
}
void menu() {
  big("Menu", "1 paper 2 unit 3 corner 4 test 5 tamper", false); char k = waitKey();
  if (k == '1') {
    for (;;) { big(pro::paper(type).label, "A next, # choose", false); info(); char c = waitKey(); if (c == 'A') type = (type + 1) % pro::PAPER_TYPES; else break; }
  } else if (k == '2') { learnUnit(); return; }
  else if (k == '3') { cornerCal(); return; }
  else if (k == '4') { selfTest(); delay(2000); }
  else if (k == '5') {
    String code; big("Supervisor", "Code, then #", false);
    for (;;) { char c = waitKey(); if (c == '#') break; if (isdigit(c)) { code += c; String s; for (unsigned i = 0; i < code.length(); i++) s += "*"; big(s, "Code, then #", false); } }
    bool ok = code == SUPERVISOR_CODE && !digitalRead(PIN_CASE);
    if (ok) { tamper = false; nvs.putBool("tamper", false); }
    diag(String("{\"event\":\"tamper_clear\",\"ok\":") + (ok ? "true" : "false") + "}");
    big(ok ? "Cleared" : "Refused", ok ? "" : "Wrong code or case still open", !ok); delay(1500);
  } else if (k == '6') { big("Restarting", "", false); delay(300); ESP.restart(); }
  idle();
}
void watchTick() {
  static uint32_t tMpu = 0, tDht = 0; static int hits = 0;
  if (digitalRead(PIN_CASE) && !tamper) {
    delay(20);
    if (digitalRead(PIN_CASE)) { tamper = true; nvs.putBool("tamper", true); Serial.println("[TAMPER] case opened"); diag("{\"event\":\"tamper\",\"what\":\"case opened\"}"); beep(3, 120); idle(); }
  }
  if (mpuOk && millis() - tMpu > 500) {
    tMpu = millis(); float a[3];
    if (readAccel(a)) {
      float m = sqrtf(a[0] * a[0] + a[1] * a[1] + a[2] * a[2]), d = 0; for (int i = 0; i < 3; i++) d += (a[i] - restA[i]) * (a[i] - restA[i]);
      if (m > 0.1f) tiltDeg = acosf(constrain(a[2] / m, -1.0f, 1.0f)) * RAD_TO_DEG;
      hits = sqrtf(d) > 0.15f ? hits + 1 : 0;
      if (hits >= 2 && !moved) { moved = true; Serial.println("[TAMPER] scale moved or tilted"); diag(String("{\"event\":\"moved\",\"tilt\":") + num1(tiltDeg) + "}"); idle(); }
    }
  }
  if (millis() - tDht > 10000) { tDht = millis(); float h = dht.readHumidity(), t = dht.readTemperature(); dhtOk = !isnan(h) && !isnan(t); if (dhtOk) { rh = h; tempC = t; } }
}

void setup() {
  Serial.begin(115200);
  keyQueue = xQueueCreate(16, sizeof(char)); xTaskCreate(keyTask, "keys", 2048, nullptr, 2, nullptr);
  for (int i = 0; i < 4; i++) { pinMode(DT[i], INPUT); gramsPerCount[i] = 1.0f / NOMINAL_COUNTS_PER_G; }
  pinMode(PIN_SCK, OUTPUT); digitalWrite(PIN_SCK, LOW); pinMode(PIN_BUZZ, OUTPUT); pinMode(PIN_CASE, INPUT_PULLUP);
  Serial2.begin(9600, SERIAL_8N1, PIN_SCAN_RX, -1);
  Wire.begin(21, 22); dht.begin();
  Wire.beginTransmission(0x69); Wire.write(0x6B); Wire.write(0); Wire.endTransmission();     // wake the MPU6050
  tft.begin(); tft.setRotation(3); frame();

  nvs.begin("ecs-pro", false);
  for (int i = 0; i < pro::PAPER_TYPES; i++) { unitG[i] = pro::paper(i).unit_g; unitN[i] = 30; unitRh[i] = 50; }
  if (nvs.getBytesLength("ug") == sizeof unitG) { nvs.getBytes("ug", unitG, sizeof unitG); nvs.getBytes("un", unitN, sizeof unitN); nvs.getBytes("ur", unitRh, sizeof unitRh); }
  if (nvs.getBytesLength("gpc") == sizeof gramsPerCount) nvs.getBytes("gpc", gramsPerCount, sizeof gramsPerCount);
  if (nvs.getBytesLength("seen") == sizeof seen) { nvs.getBytes("seen", seen, sizeof seen); seenAt = nvs.getInt("seenAt", 0) % SEEN_MAX; }
  tamper = nvs.getBool("tamper", false); lastSeq = nvs.getULong64("seq", 0);
  outHead = nvs.getUInt("head", 0); outTail = nvs.getUInt("tail", 0); if (outTail - outHead > OUTBOX) outHead = outTail = 0;

  time_t t = rtcRead(); if (nvs.getBool("rtcOk", false) && t > 1700000000) { clockOk = true; struct timeval tv = {t, 0}; settimeofday(&tv, nullptr); }
  bootTag = esp_random(); newBundle();
  topicRecord = String(TOPIC_PREFIX) + "/v1/scale/" + SCALE_ID + "/record"; topicDiag = String(TOPIC_PREFIX) + "/v1/scale/" + SCALE_ID + "/diag";
  mqtt.setServer(MQTT_BROKER, MQTT_PORT); mqtt.setBufferSize(1024); mqtt.setSocketTimeout(3); mqtt.setCallback(onMessage);
  Serial.println("ECS Scale Pro (simulated in Velxio)");
  Serial.printf("[NET] topic %s\n[NET] outbox holds %d records from before\n", topicRecord.c_str(), queued());
  WiFi.mode(WIFI_STA); WiFi.setAutoReconnect(true); WiFi.begin(WIFI_SSID, "", 6);
  sntp_set_time_sync_notification_cb(onNtp); configTime(0, 0, "pool.ntp.org", "time.google.com");

  header(); info(); selfTest(); if (cellsOk) tare();
  delay(1200); idle(); Serial.println("[SCALE] ready");
}

void loop() {
  static uint32_t tDraw = 0;
  sampleCells(150); watchTick(); netTick();
  while (Serial2.available()) { char c = Serial2.read(); if (c == '\n') { scanLine.trim(); String s = scanLine; scanLine = ""; if (s.length()) onLabel(s); } else if (scanLine.length() < 90) scanLine += c; }
  if (millis() - tDraw > 700) { tDraw = millis(); header(); info(); }
  char k = nextKey(); if (!k) return;
  Serial.printf("[KEY] %c\n", k);
  if (isdigit(k)) { if (entry.length() < 3) entry += k; idle(); }
  else if (k == 'C') { entry = ""; idle(); }
  else if (k == '#') weigh();
  else if (k == '*') { bool ok = tare(); Serial.println(ok ? "[SCALE] tare" : "[SCALE] tare failed"); big(ok ? "Zero set" : "Cells silent", "", !ok); delay(700); idle(); }
  else if (k == 'A') { stage = (stage + 1) % 4; idle(); }
  else if (k == 'B') { newBundle(); idle(); }
  else if (k == 'D') menu();
}
