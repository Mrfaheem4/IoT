// Exam Script Chain-of-Custody Scale: ESP32 sketch for the Velxio simulator.
//
// Simulated device (Velxio, ESP32 DevKit V1 under QEMU). It reads an HX711 load
// cell, takes the expected count on a 4x4 keypad, shows the verdict on a 16x2
// I2C LCD and three LEDs, and publishes one signed JSON record per weighing to
// an MQTT broker. The desktop app subscribes to the same topic and shows the
// records on its dashboard.
//
// Keypad:  0-9 expected count   # weigh and send   * tare   C clear entry
//          A next stage          B new bundle       D show status
//          1-6 then D selects the paper type (starts a new bundle):
//          1 answer booklet  2 answer sheet  3 question paper
//          4 MCQ sheet       5 graph paper   6 supplementary sheet
// Wiring:  HX711 DT 16, SCK 17 | LCD SDA 21, SCL 22 (0x27)
//          keypad rows 13 14 27 26, cols 25 33 32 4 | LEDs green 18, red 19,
//          yellow 23 | buzzer 2
//
// The HMAC key below is a public demo key. It protects nothing: a real device
// keeps a per-device secret key outside the source code.

#include <WiFi.h>
#include <PubSubClient.h>
#include <Keypad.h>
#include <LiquidCrystal_I2C.h>
#include <time.h>
#include "mbedtls/md.h"

// ---- settings the desktop app fills in --------------------------------------
const char* TOPIC_PREFIX = "ecs-demo-0000000000";   // replaced by the desktop app
const char* SCALE_ID     = "VELXIO-ESP32";
// -----------------------------------------------------------------------------

const char* WIFI_SSID   = "Velxio-GUEST";            // open AP of the emulator
const char* MQTT_BROKER = "broker.hivemq.com";
const int   MQTT_PORT   = 1883;
const char* DEMO_KEY    = "demo-only-not-secure-ecs-2026";

// Counting rule (same numbers as the dashboard and the tests, see
// firmware/shared/counting_rule.md). Bound papers are counted. Loose sheets are
// only ever estimated, with a 95 % uncertainty.
struct Paper { const char* slug; const char* name; float unitG; bool loose; };
const Paper PAPERS[6] = {            // unit weights are nominal, in 0.1 g steps
  {"answer-booklet",      "Booklet",    40.0f, false},
  {"answer-sheet",        "Ans sheet",   5.0f, true},
  {"question-paper",      "Quest paper", 10.0f, false},
  {"mcq-sheet",           "MCQ sheet",   6.2f, true},
  {"graph-paper",         "Graph paper", 5.0f, true},
  {"supplementary-sheet", "Suppl sheet", 5.0f, true}
};
int paper = 0;
const float SHEET_CV      = 0.015f;  // sheet-to-sheet variation (assumed)
const float SCALE_NOISE_G = 0.3f;    // scale noise after averaging (estimated)
const int   SAMPLE_N      = 10;      // hand-counted sample behind the unit weight (assumed)
const float CAPACITY_G   = 5000.0f;
const int   MAX_BOOKLETS = 99;
const int   MAX_SHEETS   = 999;      // three digits on the keypad
const float STABLE_SPAN_G = 2.0f;    // readings within 2 g count as stable

// The simulated load cell (hx711_load_cell.chip.c) gives 420 counts per gram. A real cell
// needs the calibration wizard instead (see the build manual).
float countsPerGram = 420.0f;
long  offsetCounts  = 0;

const int PIN_DT = 16, PIN_SCK = 17;
const int LED_G = 18, LED_R = 19, LED_Y = 23, BUZZ = 2;

const byte ROWS = 4, COLS = 4;
char keys[ROWS][COLS] = {
  {'1', '2', '3', 'A'},
  {'4', '5', '6', 'B'},
  {'7', '8', '9', 'C'},
  {'*', '0', '#', 'D'}
};
byte rowPins[ROWS] = {13, 14, 27, 26};
byte colPins[COLS] = {25, 33, 32, 4};
Keypad keypad = Keypad(makeKeymap(keys), rowPins, colPins, ROWS, COLS);
LiquidCrystal_I2C lcd(0x27, 16, 2);

WiFiClient net;
PubSubClient mqtt(net);
String topic;

const char* STAGES[4] = {"hall", "office_in", "faculty", "office_out"};
const char* STAGE_SHORT[4] = {"Hall", "Office in", "Faculty", "Office out"};
int stage = 0;
int expected = 0;
String entry = "";
String bundleId;
uint32_t bundleNo = 0;
uint32_t bootTag = 0;
uint32_t sent = 0;
uint64_t lastSeq = 0;

// ---------- HX711 (written out by hand, as in Velxio's own example) ----------
long readRaw() {
  unsigned long deadline = millis() + 200;
  while (digitalRead(PIN_DT) == HIGH && millis() < deadline) { }
  long value = 0;
  for (int i = 0; i < 24; i++) {
    digitalWrite(PIN_SCK, HIGH);
    delayMicroseconds(1);
    value = (value << 1) | digitalRead(PIN_DT);
    digitalWrite(PIN_SCK, LOW);
    delayMicroseconds(1);
  }
  digitalWrite(PIN_SCK, HIGH);   // 25th pulse: channel A, gain 128
  delayMicroseconds(1);
  digitalWrite(PIN_SCK, LOW);
  if (value & 0x800000) value |= ~0xFFFFFFL;
  return value;
}

float readGrams() { return (readRaw() - offsetCounts) / countsPerGram; }

// Five readings 80 ms apart; stable when they span less than STABLE_SPAN_G.
bool readStable(float &grams) {
  float lo = 1e9, hi = -1e9, sum = 0;
  for (int i = 0; i < 5; i++) {
    float g = readGrams();
    lo = min(lo, g); hi = max(hi, g); sum += g;
    delay(80);
  }
  grams = sum / 5.0f;
  return (hi - lo) < STABLE_SPAN_G;
}

// ---------- small helpers ----------
void leds(bool g, bool r, bool y) { digitalWrite(LED_G, g); digitalWrite(LED_R, r); digitalWrite(LED_Y, y); }

void beep(int times, int ms) {
  for (int i = 0; i < times; i++) { digitalWrite(BUZZ, HIGH); delay(ms); digitalWrite(BUZZ, LOW); delay(80); }
}

void show(const String &a, const String &b) {
  lcd.clear(); lcd.setCursor(0, 0); lcd.print(a.substring(0, 16));
  lcd.setCursor(0, 1); lcd.print(b.substring(0, 16));
}

void showIdle() {
  String l2 = "Exp " + (entry.length() ? entry : (expected ? String(expected) : String("--"))) + "  #=weigh";
  show(String(STAGE_SHORT[stage]) + " " + bundleId.substring(bundleId.length() - 4), l2);
}

String newBundleId() {
  bundleNo++;
  char buf[24];
  snprintf(buf, sizeof buf, "VX-%04X-%lu", (unsigned)(bootTag & 0xFFFF), (unsigned long)bundleNo);
  return String(buf);
}

int maxExpected() { return PAPERS[paper].loose ? MAX_SHEETS : MAX_BOOKLETS; }

// Half-width of the 95 % interval of a sheet estimate (sheetU95 in rules.js).
float sheetU95(float n, float w) {
  float a = SHEET_CV * SHEET_CV * max(0.0f, 1.0f / SAMPLE_N - 1.0f / n);
  float b = SCALE_NOISE_G / (SAMPLE_N * w), c = SCALE_NOISE_G / (n * w);
  return 1.96f * n * sqrtf(a + b * b + c * c);
}

// JSON number exactly as JavaScript's JSON.stringify prints a value rounded to 0.1.
String jsNumber1(float x) {
  long t = lroundf(x * 10.0f);
  if (t == 0) return "0";
  String s = t < 0 ? "-" : "";
  long a = labs(t);
  s += String(a / 10);
  if (a % 10) { s += "."; s += String(a % 10); }
  return s;
}

String isoNow() {
  time_t now = time(nullptr);
  if (now < 1700000000) now = 1798440000 + millis() / 1000;   // no NTP: fixed demo clock
  struct tm t; gmtime_r(&now, &t);
  char buf[24]; strftime(buf, sizeof buf, "%Y-%m-%dT%H:%M:%SZ", &t);
  return String(buf);
}

uint64_t nextSeq() {
  time_t now = time(nullptr);
  uint64_t s = (now > 1700000000) ? (uint64_t)(now - 1700000000) * 10ULL : (uint64_t)millis() / 100ULL;
  if (s <= lastSeq) s = lastSeq + 1;
  lastSeq = s;
  return s;
}

String hmacHex(const String &msg) {
  unsigned char out[32];
  mbedtls_md_context_t ctx;
  mbedtls_md_init(&ctx);
  mbedtls_md_setup(&ctx, mbedtls_md_info_from_type(MBEDTLS_MD_SHA256), 1);
  mbedtls_md_hmac_starts(&ctx, (const unsigned char*)DEMO_KEY, strlen(DEMO_KEY));
  mbedtls_md_hmac_update(&ctx, (const unsigned char*)msg.c_str(), msg.length());
  mbedtls_md_hmac_finish(&ctx, out);
  mbedtls_md_free(&ctx);
  char hex[65];
  for (int i = 0; i < 32; i++) sprintf(hex + i * 2, "%02x", out[i]);
  hex[64] = 0;
  return String(hex);
}

// ---------- network ----------
void connectWiFi() {
  show("WiFi...", WIFI_SSID);
  WiFi.mode(WIFI_STA);
  WiFi.begin(WIFI_SSID);
  while (WiFi.status() != WL_CONNECTED) { delay(300); Serial.print("."); }
  Serial.printf("\n[NET] WiFi connected, IP %s\n", WiFi.localIP().toString().c_str());
  configTime(0, 0, "pool.ntp.org", "time.google.com");
  for (int i = 0; i < 20 && time(nullptr) < 1700000000; i++) delay(250);
  Serial.printf("[NET] clock %s\n", isoNow().c_str());
}

void connectMQTT() {
  mqtt.setServer(MQTT_BROKER, MQTT_PORT);
  mqtt.setBufferSize(1024);
  while (!mqtt.connected()) {
    String cid = String("ecs-velxio-") + String(bootTag, HEX);
    show("MQTT...", MQTT_BROKER);
    if (mqtt.connect(cid.c_str())) {
      Serial.printf("[NET] MQTT connected as %s\n", cid.c_str());
    } else {
      Serial.printf("[NET] MQTT failed rc=%d, retry in 2 s\n", mqtt.state());
      delay(2000);
    }
  }
}

// ---------- weighing ----------
void weighAndSend() {
  if (entry.length()) { expected = entry.toInt(); entry = ""; }
  if (expected < 1 || expected > maxExpected()) {
    show("Bad count", "Enter 1-" + String(maxExpected())); leds(false, false, false); delay(1500); showIdle(); return;
  }
  show("Weighing...", "remove hands");
  float net;
  if (!readStable(net)) { show("Hold still...", ""); Serial.println("[SCALE] unstable, no verdict"); delay(1200); showIdle(); return; }

  const Paper &p = PAPERS[paper];
  String result, l1, l2; int missing = 0; long count = -1;     // count -1 = null
  float u95 = -1;                                              // -1 = null
  if (net < 0)                 { result = "CHECK"; l1 = "check bundle"; l2 = "re-tare"; }
  else if (net > CAPACITY_G)   { result = "CHECK"; l1 = "check bundle"; l2 = "OVERLOAD"; }
  else if (net < 0.5f * p.unitG) { result = "CHECK"; l1 = "check bundle"; l2 = "empty tray"; count = 0; }
  else if (p.loose) {
    float est = net / p.unitG;
    count = lroundf(est);
    u95 = ceilf(sheetU95(est, p.unitG) * 10.0f) / 10.0f;       // rounded up, never down
    String label = "EST " + String(count) + " +/-" + String((long)ceilf(u95));
    float diff = est - expected;
    if (fabsf(diff) <= u95) { result = "WITHIN"; l1 = label; l2 = "within tol."; }
    else if (expected == 500 && (fabsf(est - 480) <= u95 || fabsf(est - 516) <= u95)) { result = "CHECK"; l1 = "check ream"; l2 = label; }
    else if (diff < 0) { result = "MISSING"; missing = lroundf(-diff); l1 = "-" + String(missing) + " SHEETS"; l2 = label; }
    else { result = "EXTRA"; l1 = "+" + String(lroundf(diff)) + " SHEETS"; l2 = label; }
  }
  else {
    count = lroundf(net / p.unitG);
    if (count == expected)      { result = "OK"; l1 = "Count " + String(count) + " OK"; l2 = "Exp " + String(expected); }
    else if (count < expected)  { result = "MISSING"; missing = expected - count; l1 = String(missing) + " MISSING"; l2 = "Count " + String(count) + "/" + String(expected); }
    else                        { result = "EXTRA"; l1 = String(count - expected) + " EXTRA"; l2 = "Count " + String(count) + "/" + String(expected); }
  }
  show(l1, l2);
  if (result == "OK" || result == "WITHIN") { leds(true, false, false); beep(1, 120); }
  else if (result == "MISSING") { leds(false, true, false); beep(1, 600); }
  else { leds(false, false, true); beep(2, 120); }

  // Canonical form: keys sorted, no spaces. This exact string is what the HMAC
  // covers; the dashboard rebuilds it from the record and checks the HMAC.
  uint64_t seq = nextSeq();
  char seqBuf[24]; snprintf(seqBuf, sizeof seqBuf, "%llu", (unsigned long long)seq);
  String countStr = count < 0 ? String("null") : String(count);
  String body =
    String("{\"bundle_id\":\"") + bundleId + "\"" +
    ",\"count\":" + countStr +
    ",\"expected\":" + String(expected) +
    ",\"missing\":" + String(missing) +
    ",\"mode\":\"" + (p.loose ? "sheet" : "booklet") + "\"" +
    ",\"net_g\":" + jsNumber1(net) +
    ",\"paper_type\":\"" + p.slug + "\"" +
    ",\"result\":\"" + result + "\"" +
    ",\"scale_id\":\"" + SCALE_ID + "\"" +
    ",\"seq\":" + seqBuf +
    ",\"stage\":\"" + STAGES[stage] + "\"" +
    ",\"ts\":\"" + isoNow() + "\"" +
    ",\"u95\":" + (u95 < 0 ? String("null") : jsNumber1(u95)) +
    ",\"unit_g\":" + jsNumber1(p.unitG) +
    ",\"v\":1}";
  String mac = hmacHex(body);
  String payload = body.substring(0, body.length() - 1) + ",\"hash\":null,\"hmac\":\"" + mac + "\"}";

  if (!mqtt.connected()) connectMQTT();
  bool ok = mqtt.publish(topic.c_str(), payload.c_str(), false);   // never retained
  sent++;
  Serial.printf("[TEST] %s expected=%d net=%.1fg count=%ld -> %s\n", p.slug, expected, net, count, l1.c_str());
  Serial.printf("[NET] %s seq=%s %s\n", ok ? "published" : "PUBLISH FAILED", seqBuf, topic.c_str());
  Serial.println(payload);

  // The bundle moves on to the next handover; after the return to the office a new bundle starts.
  delay(2500);
  if (stage < 3) stage++;
  else { stage = 0; bundleId = newBundleId(); expected = 0; }
  leds(false, false, false);
  showIdle();
}

// Keypad::getKey() reports only the first key in the library's list, so a key pressed while
// the sketch was busy, before the last one was seen released, would be lost. Look at them all.
String typed = "";
char nextKey() {
  if (keypad.getKeys())
    for (int i = 0; i < LIST_MAX; i++)
      if (keypad.key[i].stateChanged && keypad.key[i].kstate == PRESSED) typed += keypad.key[i].kchar;
  if (!typed.length()) return 0;
  char k = typed[0]; typed.remove(0, 1);
  return k;
}

void setup() {
  Serial.begin(115200);
  pinMode(PIN_DT, INPUT); pinMode(PIN_SCK, OUTPUT); digitalWrite(PIN_SCK, LOW);
  pinMode(LED_G, OUTPUT); pinMode(LED_R, OUTPUT); pinMode(LED_Y, OUTPUT); pinMode(BUZZ, OUTPUT);
  leds(false, false, false);
  lcd.init(); lcd.backlight();
  show("Custody Scale", "ESP32 (Velxio)");
  delay(600);

  randomSeed(esp_random());
  bootTag = esp_random();
  bundleId = newBundleId();
  topic = String(TOPIC_PREFIX) + "/v1/scale/" + SCALE_ID + "/record";
  Serial.println("Exam Script Scale (Velxio ESP32 build)");
  Serial.printf("[SCALE] raw at boot %ld counts (%.1f g at %0.0f counts/g)\n", readRaw(), readGrams(), countsPerGram);
  Serial.printf("[NET] topic %s\n", topic.c_str());

  connectWiFi();
  connectMQTT();
  showIdle();
}

void loop() {
  if (!mqtt.connected()) connectMQTT();
  mqtt.loop();
  char k = nextKey();
  if (!k) return;
  Serial.printf("[KEY] %c\n", k);
  if (k >= '0' && k <= '9') { if (entry.length() < 3) entry += k; showIdle(); }
  else if (k == 'C') { entry = ""; showIdle(); }
  else if (k == '#') weighAndSend();
  else if (k == '*') {
    long sum = 0; for (int i = 0; i < 8; i++) sum += readRaw();
    offsetCounts = sum / 8;
    Serial.printf("[SCALE] tare at %ld counts\n", offsetCounts);
    show("Tare OK", "0.0 g"); delay(800); showIdle();
  }
  else if (k == 'A') { stage = (stage + 1) % 4; showIdle(); }
  else if (k == 'B') { bundleId = newBundleId(); stage = 0; expected = 0; entry = ""; leds(false, false, false); showIdle(); }
  else if (k == 'D' && entry.length()) {
    int n = entry.toInt(); entry = "";
    if (n < 1 || n > 6) { show("Paper type?", "1-6 then D"); delay(1200); showIdle(); return; }
    paper = n - 1;                                  // a bundle holds one paper type
    bundleId = newBundleId(); stage = 0; expected = 0; leds(false, false, false);
    show(PAPERS[paper].name, String(PAPERS[paper].unitG, 1) + " g each"); delay(1000); showIdle();
  }
  else if (k == 'D') {
    show(String("Sent ") + sent + "  " + (mqtt.connected() ? "MQTT ok" : "MQTT --"), String(readGrams(), 1) + " g");
    delay(1500); showIdle();
  }
}
