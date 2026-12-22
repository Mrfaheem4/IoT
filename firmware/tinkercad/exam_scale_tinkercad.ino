// Exam Script Chain-of-Custody Scale: Tinkercad sketch (Arduino Uno).
//
// SIMULATED. A force sensor (FSR) stands in for the load cell and the Serial
// Monitor stands in for the network. The grams are a demo scale, not a real
// measurement: an FSR is not a weighing sensor.
//
// Use:  type the PIN (1234) and #, then the expected count and #.
//       #  weigh     *  tare (or clear what was typed)     A  next handover
//
// Wiring: keypad rows D4-D7, columns D8-D11 | LCD SDA A4, SCL A5
//         LEDs green D12, red D13, yellow A0 (220 ohm each) | buzzer A1
//         FSR between 5 V and A2, 10 k resistor from A2 to GND

#include <Wire.h>
#include <Keypad.h>
#include <LiquidCrystal_I2C.h>

const byte LCD_ADDRESS = 0x20;       // must match the LCD's address in Tinkercad
const int LED_G = 12, LED_R = 13, LED_Y = A0, BUZZER = A1, FSR = A2;
const char PIN_CODE[] = "1234";      // demo PIN, protects nothing

const float APW_G = 40.0;            // average booklet weight
const float CAPACITY_G = 5000.0;
const float STABLE_SPAN_G = 20.0;    // half a booklet
// The divider gives adc / (1023 - adc) = 10k / R(FSR), which rises with force.
// 200 puts 30 booklets (1200 g) in the upper part of the force slider, where it is
// easiest to set. The slider tops out near 44 booklets.
const float GRAMS_PER_RATIO = 200.0;

char keys[4][4] = {{'1','2','3','A'}, {'4','5','6','B'}, {'7','8','9','C'}, {'*','0','#','D'}};
byte rowPins[4] = {4, 5, 6, 7}, colPins[4] = {8, 9, 10, 11};
Keypad keypad = Keypad(makeKeymap(keys), rowPins, colPins, 4, 4);
LiquidCrystal_I2C lcd(LCD_ADDRESS, 16, 2);

const char* const STAGES[4] = {"hall", "office_in", "faculty", "office_out"};
float tareG = 0;
int lastAdc = 0;                     // printed with each test, for calibration
bool unlocked = false;
char typed[5] = "";
byte typedLen = 0, stage = 0;
int expected = 0;
unsigned int seq = 0;

// Results travel as int: Tinkercad rejects a sketch with its own type in a function
// signature (the error it shows is "invalid header file").
enum { BAD_COUNT, CHECK, OK_COUNT, MISSING, EXTRA };

// ---- counting rule: same arithmetic as firmware/shared/counting_rule.md ----
int judge(float net, int want, long &count, const char* &reason) {
  count = -1; reason = "";
  if (want < 1 || want > 99) return BAD_COUNT;
  if (APW_G <= 0)            { reason = "not calibrated"; return CHECK; }
  if (net < 0)               { reason = "negative"; return CHECK; }
  if (net > CAPACITY_G)      { reason = "overload"; return CHECK; }
  if (net < 0.5 * APW_G)     { reason = "empty"; count = 0; return CHECK; }
  count = lround(net / APW_G);
  if (count == want) return OK_COUNT;
  return count < want ? MISSING : EXTRA;
}
// ---- end of counting rule ---------------------------------------------------

char line1[17], line2[17];           // one LCD row each; no String, so no heap use

void show(const char *a, const char *b) {
  Serial.flush();                    // let the serial interrupts finish before using I2C
  lcd.clear();
  lcd.print(a);
  lcd.setCursor(0, 1);
  lcd.print(b);
}

void leds(bool g, bool r, bool y) {
  digitalWrite(LED_G, g); digitalWrite(LED_R, r); digitalWrite(LED_Y, y);
}

void beep(int times, int ms) {
  Serial.flush();
  for (int i = 0; i < times; i++) { tone(BUZZER, 1000); delay(ms); noTone(BUZZER); delay(100); }
}

float readGrams() {
  long sum = 0;
  for (int i = 0; i < 8; i++) sum += analogRead(FSR);
  float adc = sum / 8.0;
  lastAdc = adc + 0.5;
  if (adc > 1022) adc = 1022;
  return GRAMS_PER_RATIO * adc / (1023.0 - adc);
}

// Five readings; steady when they agree to within half a booklet.
bool readStable(float &grams) {
  float lo = 1e9, hi = -1e9, sum = 0;
  for (int i = 0; i < 5; i++) {
    float g = readGrams();
    lo = min(lo, g); hi = max(hi, g); sum += g;
    delay(60);
  }
  grams = sum / 5;
  return hi - lo < STABLE_SPAN_G;
}

void clearTyped() { typedLen = 0; typed[0] = 0; }

void prompt() {
  if (!unlocked) { show("Enter PIN, #", ""); return; }
  if (typedLen)  { show("Expected count", typed); return; }
  snprintf(line1, sizeof line1, "At %s", STAGES[stage]);
  if (expected) snprintf(line2, sizeof line2, "Exp %d  #=weigh", expected);
  else          snprintf(line2, sizeof line2, "Type count, #");
  show(line1, line2);
}

void printRecord(float net, long count, int r) {
  // The JSON the proposed ESP32 would send. No clock, hash or HMAC on the Uno.
  Serial.print(F("{\"v\":1,\"scale_id\":\"TINKERCAD-UNO\",\"seq\":")); Serial.print(++seq);
  Serial.print(F(",\"stage\":\"")); Serial.print(STAGES[stage]);
  Serial.print(F("\",\"expected\":")); Serial.print(expected);
  Serial.print(F(",\"net_g\":")); Serial.print(net, 1);
  Serial.print(F(",\"count\":"));
  if (count < 0) Serial.print(F("null")); else Serial.print(count);
  Serial.print(F(",\"result\":\""));
  Serial.print(r == OK_COUNT ? F("OK") : r == MISSING ? F("MISSING") : r == EXTRA ? F("EXTRA") : F("CHECK"));
  Serial.print(F("\",\"missing\":")); Serial.print(r == MISSING ? expected - count : 0);
  Serial.println('}');
}

void weigh() {
  float gross;
  leds(false, false, false);
  show("Weighing...", "");
  if (!readStable(gross)) { show("Hold still...", ""); Serial.println(F("[SCALE] unstable, no verdict")); return; }
  float net = gross - tareG;
  if (net > -STABLE_SPAN_G && net < 0) net = 0;     // reading noise around zero
  long count; const char* reason;
  int r = judge(net, expected, count, reason);

  Serial.print(F("[TEST] expected=")); Serial.print(expected);
  Serial.print(F(" adc=")); Serial.print(lastAdc);
  Serial.print(F(" net=")); Serial.print(net, 1);
  Serial.print(F("g count=")); Serial.print(count);
  Serial.print(F(" -> "));
  if (r == OK_COUNT) {
    Serial.println(F("OK"));
    snprintf(line1, sizeof line1, "Count %ld OK", count);
    snprintf(line2, sizeof line2, "Exp %d", expected);
    show(line1, line2);
    leds(true, false, false); beep(1, 120);
  } else if (r == MISSING) {
    Serial.print(expected - count); Serial.println(F(" MISSING"));
    snprintf(line1, sizeof line1, "%ld MISSING", expected - count);
    snprintf(line2, sizeof line2, "Count %ld/%d", count, expected);
    show(line1, line2);
    leds(false, true, false); beep(1, 600);
  } else if (r == EXTRA) {
    Serial.print(count - expected); Serial.println(F(" EXTRA"));
    snprintf(line1, sizeof line1, "%ld EXTRA", count - expected);
    snprintf(line2, sizeof line2, "Count %ld/%d", count, expected);
    show(line1, line2);
    leds(false, false, true); beep(2, 120);
  } else {
    Serial.print(F("CHECK BUNDLE (")); Serial.print(reason); Serial.println(')');
    show("check bundle", reason);
    leds(false, false, true); beep(2, 120);
  }
  printRecord(net, count, r);
}

void enter() {
  if (!unlocked) {
    unlocked = strcmp(typed, PIN_CODE) == 0;
    clearTyped();
    if (!unlocked) { show("Wrong PIN", ""); beep(2, 120); delay(800); }
    prompt();
    return;
  }
  if (typedLen) {
    int n = atoi(typed);
    clearTyped();
    if (n < 1 || n > 99) { show("Bad count", "Enter 1-99"); Serial.println(F("[SCALE] bad count")); delay(1000); }
    else expected = n;
    prompt();
    return;
  }
  if (!expected) { prompt(); return; }
  weigh();
}

void setup() {
  Serial.begin(9600);
  pinMode(LED_G, OUTPUT); pinMode(LED_R, OUTPUT); pinMode(LED_Y, OUTPUT); pinMode(BUZZER, OUTPUT);
  lcd.init();
  lcd.backlight();
  Serial.println(F("Exam Script Scale (Tinkercad, simulated)"));
  tareG = readGrams();
  Serial.println(F("[SCALE] Taring... done"));
  prompt();
}

void loop() {
  char k = keypad.getKey();
  if (!k) return;
  // Act once the key is let go. An earlier version acted on the press and twice froze or
  // restarted in Tinkercad; cause not confirmed, not seen since this change.
  while (keypad.getState() != IDLE) keypad.getKeys();
  if (k >= '0' && k <= '9') {
    if (typedLen < 4) { typed[typedLen++] = k; typed[typedLen] = 0; }
    if (unlocked) prompt(); else show("Enter PIN, #", &"****"[4 - typedLen]);
  } else if (k == '#') {
    enter();
  } else if (k == '*') {
    if (typedLen) { clearTyped(); prompt(); }
    else if (unlocked) {
      tareG = readGrams();
      Serial.println(F("[SCALE] Tare OK"));
      show("Tare OK", "0.0 g"); delay(800); prompt();
    }
  } else if (k == 'A' && unlocked) {
    stage = (stage + 1) % 4; leds(false, false, false); prompt();
  }
}
