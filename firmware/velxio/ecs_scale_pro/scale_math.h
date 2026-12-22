// Arithmetic of the ECS Scale Pro. No Arduino calls in here, so the same file is
// compiled into the ESP32 sketch and into the host tests (test/test_math.cpp).
//
// It keeps the shared rule (firmware/shared/counting_rule.md) and adds checks that
// can only turn a verdict into CHECK. It never turns a CHECK into an OK.
#pragma once
#include <math.h>
#include <stdint.h>
#include <string.h>

namespace pro {

// ---------- constants, with where each number comes from ----------
constexpr float CAPACITY_G    = 5000.0f;  // shared rule
constexpr float SHEET_CV      = 0.015f;   // shared rule: sheet-to-sheet weight variation [assumed]
constexpr float SCALE_NOISE_G = 0.3f;     // shared rule: scale noise after averaging [estimated]
constexpr float SPAN_ERR      = 0.0003f;  // relative span error left after corner calibration [assumed]
constexpr float MOIST_PER_RH  = 0.0008f;  // paper mass change per 1 %RH [assumed]
constexpr float MOIST_EQ      = 0.5f;     // a stack reacts slowly: half of the change has arrived [assumed]
constexpr float MOIST_EQ_SD   = 0.25f;    // and this is how unsure that half is [assumed]
constexpr float THICK_CV      = 0.02f;    // stack thickness per unit, folds and air [assumed]
constexpr float GAUGE_ERR_MM  = 0.3f;     // height gauge error [assumed]
constexpr float CELL_HALF_X   = 130.0f;   // load cells sit at (+-130, +-90) mm
constexpr float CELL_HALF_Y   = 90.0f;
constexpr float EDGE_LIMIT    = 0.45f;    // centre of mass allowed within 45 % of the way to the cells
constexpr float TILT_LIMIT    = 3.0f;     // degrees
constexpr float STABLE_SPAN_G = 1.0f;     // spread of the reading window that counts as still
constexpr float SURE          = 1.645f;   // 5 % risk per side for a booklet verdict
constexpr float TYPE_Z        = 3.0f;     // weight and thickness disagree at 3 sigma

struct PaperType {
  const char* slug;
  const char* label;
  float unit_g;     // grams per unit
  float unit_mm;    // thickness per unit under the gauge plate
  bool  loose;      // loose sheets: always an estimate
  uint8_t sheets;   // sheets inside one unit
};
// Unit weights as in web/dashboard/js/schema.js; thickness is 0.104 mm a sheet plus folds [assumed].
constexpr int PAPER_TYPES = 6;
inline const PaperType& paper(int i) {
  static const PaperType T[PAPER_TYPES] = {
    {"answer-booklet",      "Answer booklet",   40.0f, 0.900f, false, 8},
    {"question-paper",      "Question paper",   10.0f, 0.215f, false, 2},
    {"answer-sheet",        "Answer sheet",      4.99f, 0.104f, true, 1},
    {"mcq-sheet",           "MCQ sheet",         6.2f, 0.115f, true,  1},
    {"graph-paper",         "Graph paper",       5.0f, 0.104f, true,  1},
    {"supplementary-sheet", "Supplementary",    4.99f, 0.104f, true, 1},
  };
  return T[i < 0 || i >= PAPER_TYPES ? 0 : i];
}
inline int paperIndex(const char* slug) {
  for (int i = 0; i < PAPER_TYPES; i++) if (!strcmp(paper(i).slug, slug)) return i;
  return -1;
}
inline float unitCv(int type) { return SHEET_CV / sqrtf((float)paper(type).sheets); }

// ---------- load cells ----------
// Cell order: 0 front-left, 1 front-right, 2 back-left, 3 back-right.
struct Platform { float total, x_mm, y_mm, twist; };

inline Platform combine(const float g[4]) {
  Platform p;
  p.total = g[0] + g[1] + g[2] + g[3];
  // On a flat rigid tray the two diagonals carry the same load. A dead or stuck cell breaks that.
  p.twist = (g[0] + g[3]) - (g[1] + g[2]);
  if (p.total > 5.0f) {
    p.x_mm = CELL_HALF_X * ((g[1] + g[3]) - (g[0] + g[2])) / p.total;
    p.y_mm = CELL_HALF_Y * ((g[2] + g[3]) - (g[0] + g[1])) / p.total;
  } else p.x_mm = p.y_mm = 0;
  return p;
}
inline float twistLimit(float total) { return 5.0f + 0.03f * fabsf(total); }

// Corner calibration. One known weight is put near each corner in turn; exact spots do not
// matter. For every placement the four cells must add up to the weight. On a flat rigid tray
// those four sums hold only three independent facts, so the balance of the two diagonals is
// used as well (with a low weight, because a real tray flexes). Least squares, 4 unknowns.
inline bool solveCorners(const float counts[4][4], float known_g, float gramsPerCount[4]) {
  double big = 0;
  for (int r = 0; r < 4; r++) { double t = 0; for (int c = 0; c < 4; c++) t += counts[r][c]; big = fmax(big, fabs(t)); }
  if (big <= 0 || !(known_g > 0)) return false;
  static const double sign[4] = {1, -1, -1, 1};
  const double wt = 0.1;
  double a[4][5] = {};
  for (int r = 0; r < 4; r++) for (int i = 0; i < 4; i++) {
    const double ci = counts[r][i] / big;
    for (int j = 0; j < 4; j++) a[i][j] += ci * counts[r][j] / big * (1 + wt * sign[i] * sign[j]);
    a[i][4] += ci;
  }
  for (int k = 0; k < 4; k++) {
    int best = k;
    for (int r = k + 1; r < 4; r++) if (fabs(a[r][k]) > fabs(a[best][k])) best = r;
    if (fabs(a[best][k]) < 1e-3) return false;             // the weight was not moved between steps
    for (int c = 0; c < 5; c++) { double t = a[k][c]; a[k][c] = a[best][c]; a[best][c] = t; }
    for (int r = 0; r < 4; r++) if (r != k) {
      double f = a[r][k] / a[k][k];
      for (int c = k; c < 5; c++) a[r][c] -= f * a[k][c];
    }
  }
  for (int k = 0; k < 4; k++) gramsPerCount[k] = (float)(a[k][4] / a[k][k] * known_g / big);
  return true;
}

// Middle half of the window averaged: one spike cannot move it.
inline float trimmedMean(const float* v, int n) {
  float s[32]; if (n > 32) n = 32; if (n < 1) return 0;
  for (int i = 0; i < n; i++) { float x = v[i]; int j = i; while (j > 0 && s[j - 1] > x) { s[j] = s[j - 1]; j--; } s[j] = x; }
  int cut = n / 4; float sum = 0; for (int i = cut; i < n - cut; i++) sum += s[i];
  return sum / (n - 2 * cut);
}
inline bool isStill(const float* v, int n) {
  float lo = 1e9f, hi = -1e9f; for (int i = 0; i < n; i++) { lo = fminf(lo, v[i]); hi = fmaxf(hi, v[i]); }
  return hi - lo < STABLE_SPAN_G;
}

// ---------- unit weight ----------
struct UnitCal {
  float unit_g;     // grams per unit when it was learnt
  int   n;          // units in the hand-counted sample
  float rh;         // humidity at that moment
  bool  ownBundle;  // learnt from this very bundle at an earlier handover
};
inline float moistFactor(float rhNow, float rhCal) { return 1.0f + MOIST_PER_RH * MOIST_EQ * (rhNow - rhCal); }
inline float moistSd(float rhNow, float rhCal) { return MOIST_PER_RH * MOIST_EQ_SD * fabsf(rhNow - rhCal); }

// Standard error of the count, in units.
inline float countSd(float N, int type, const UnitCal& c, float rhNow) {
  if (N < 1) N = 1;
  const float cv = unitCv(type), n = c.n > 0 ? (float)c.n : 1.0f;
  // Same bundle as before: its own average cancels, only the units that left still vary.
  const float paperVar = c.ownBundle ? cv * cv * fabsf(1.0f - N / n) * N : cv * cv * (N + N * N / n);
  const float noise = SCALE_NOISE_G / c.unit_g;
  const float sample = N * SCALE_NOISE_G / (n * c.unit_g);
  const float sys = N * SPAN_ERR, moist = N * moistSd(rhNow, c.rh);
  return sqrtf(paperVar + noise * noise + sample * sample + sys * sys + moist * moist);
}

// ---------- verdict ----------
enum Result { V_OK, V_MISSING, V_EXTRA, V_CHECK, V_WITHIN };
inline const char* resultName(Result r) {
  switch (r) { case V_OK: return "OK"; case V_MISSING: return "MISSING"; case V_EXTRA: return "EXTRA";
               case V_WITHIN: return "WITHIN"; default: return "CHECK"; }
}

struct Input {
  float net_g, x_mm, y_mm, twist, tilt_deg;
  float height_mm;          // < 0: gauge not used
  float rh;
  int   type, expected;
  UnitCal cal;
  bool  tamper, moved;      // case opened / scale bumped or carried since the last tare
};
struct Output {
  Result result; const char* reason;
  int   count, missing;     // count -1 = null in the record
  float unit_g, est, sd, u95;
  float heightCount, heightSd, z;   // the second opinion, from thickness
  int   looksLike;          // paper type that would fit better, -1 = none
};

inline void thickness(float h, int t, float& n, float& sd) {
  n = h / paper(t).unit_mm;
  const float a = GAUGE_ERR_MM / paper(t).unit_mm, b = THICK_CV * n;
  sd = sqrtf(a * a + b * b);
}

inline Output evaluate(const Input& in) {
  Output o; memset(&o, 0, sizeof o);
  o.count = -1; o.looksLike = -1; o.result = V_CHECK; o.reason = ""; o.heightCount = -1;
  const PaperType& p = paper(in.type);
  o.unit_g = in.cal.unit_g * moistFactor(in.rh, in.cal.rh);

  if (in.expected < 1 || (!p.loose && in.expected > 99) || in.expected > 1000) { o.reason = "bad count"; return o; }
  if (!(in.cal.unit_g > 0)) { o.reason = "not calibrated"; return o; }
  if (in.tamper) { o.reason = "case opened"; return o; }
  if (in.moved) { o.reason = "scale moved"; return o; }
  if (fabsf(in.twist) > twistLimit(in.net_g)) { o.reason = "load cell fault"; return o; }
  if (in.tilt_deg > TILT_LIMIT) { o.reason = "not level"; return o; }
  if (in.net_g < -2.0f) { o.reason = "re-tare"; return o; }
  if (in.net_g > CAPACITY_G) { o.reason = "overload"; return o; }
  if (in.net_g < 0.5f * o.unit_g) { o.count = 0; o.reason = "empty tray"; return o; }
  if (fabsf(in.x_mm) > EDGE_LIMIT * CELL_HALF_X || fabsf(in.y_mm) > EDGE_LIMIT * CELL_HALF_Y) { o.reason = "off centre"; return o; }

  o.est = in.net_g / o.unit_g;
  o.sd  = countSd(o.est, in.type, in.cal, in.rh);
  o.u95 = 1.96f * o.sd;

  if (in.height_mm >= 0) {
    thickness(in.height_mm, in.type, o.heightCount, o.heightSd);
    o.z = (o.est - o.heightCount) / sqrtf(o.sd * o.sd + o.heightSd * o.heightSd);
    // Would another paper type explain both the keyed count and the thickness?
    const float off = fabsf(o.est - in.expected);
    if (off > fmaxf(2.0f, 0.10f * in.expected)) {
      float best = 0.04f;
      for (int t = 0; t < PAPER_TYPES; t++) {
        if (t == in.type) continue;
        float hn, hs; thickness(in.height_mm, t, hn, hs);
        const float wn = in.net_g / paper(t).unit_g, rel = fabsf(wn - in.expected) / in.expected;
        if (rel < best && fabsf(wn - hn) < TYPE_Z * hs) { best = rel; o.looksLike = t; }
      }
      if (o.looksLike >= 0) { o.reason = "wrong paper type"; return o; }
    }
    if (fabsf(o.z) > TYPE_Z) { o.reason = "weight and thickness differ"; return o; }
  }

  const int n = (int)lroundf(o.est);
  if (p.loose) {
    o.count = n;
    if (fabsf(o.est - in.expected) <= o.u95) { o.result = V_WITHIN; o.reason = "within tolerance"; return o; }
    if (o.est < in.expected) { o.result = V_MISSING; o.missing = (int)lroundf(in.expected - o.est); if (o.missing < 1) o.missing = 1; }
    else o.result = V_EXTRA;
    o.reason = "estimate"; return o;
  }
  // Booklets: a whole number, but only when the reading is clearly nearer to one than to the next.
  if (0.5f - fabsf(o.est - n) < SURE * o.sd) { o.reason = "between two counts"; return o; }
  o.count = n;
  if (n == in.expected) o.result = V_OK;
  else if (n < in.expected) { o.result = V_MISSING; o.missing = in.expected - n; }
  else o.result = V_EXTRA;
  return o;
}

// ---------- label checksum (CRC-16/CCITT-FALSE) ----------
inline uint16_t crc16(const char* s, int n) {
  uint16_t c = 0xFFFF;
  for (int i = 0; i < n; i++) { c ^= (uint16_t)((uint8_t)s[i]) << 8; for (int b = 0; b < 8; b++) c = (c & 0x8000) ? (c << 1) ^ 0x1021 : c << 1; }
  return c;
}
struct Label { char bundle[33]; int type, expected; };
// "ECS1;VP-1001;answer-booklet;30;A1B2"
inline bool parseLabel(const char* s, Label& out) {
  const char* last = strrchr(s, ';');
  if (strncmp(s, "ECS1;", 5) || !last || strlen(last + 1) != 4) return false;
  unsigned crc = 0;
  for (const char* p = last + 1; *p; p++) { int d = *p >= '0' && *p <= '9' ? *p - '0' : *p >= 'A' && *p <= 'F' ? *p - 'A' + 10 : -1; if (d < 0) return false; crc = crc * 16 + d; }
  if (crc16(s, (int)(last - s)) != crc) return false;
  const char* id = s + 5; const char* e1 = strchr(id, ';'); if (!e1 || e1 >= last || e1 - id < 1 || e1 - id > 32) return false;
  const char* ty = e1 + 1; const char* e2 = strchr(ty, ';'); if (!e2 || e2 >= last || e2 - ty > 31) return false;
  for (const char* p = id; p < e1; p++) if (!((*p >= 'A' && *p <= 'Z') || (*p >= 'a' && *p <= 'z') || (*p >= '0' && *p <= '9') || *p == '-' || *p == '_')) return false;
  memcpy(out.bundle, id, e1 - id); out.bundle[e1 - id] = 0;
  char slug[32]; memcpy(slug, ty, e2 - ty); slug[e2 - ty] = 0;
  out.type = paperIndex(slug); if (out.type < 0) return false;
  int v = 0; if (e2 + 1 == last) return false;
  for (const char* p = e2 + 1; p < last; p++) { if (*p < '0' || *p > '9' || v > 1000) return false; v = v * 10 + (*p - '0'); }
  out.expected = v; return v >= 1 && v <= 1000;
}

}  // namespace pro
