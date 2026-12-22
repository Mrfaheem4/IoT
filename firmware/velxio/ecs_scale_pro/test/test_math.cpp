// Host tests of scale_math.h and of the two simulated chips' logic.
//   g++ -std=c++17 -Wall -Wextra -o /tmp/t test/test_math.cpp && /tmp/t
#include "../scale_math.h"
#include <cstdio>
using namespace pro;
static int fails = 0, runs = 0;
#define CHECK(c) do { runs++; if (!(c)) { fails++; printf("FAIL line %d: %s\n", __LINE__, #c); } } while (0)

static Input base(int type, int expected, float net, float height) {
  Input i{}; i.type = type; i.expected = expected; i.net_g = net; i.height_mm = height; i.rh = 50;
  i.cal = {paper(type).unit_g, 30, 50, false}; return i;
}
static bool is(const Output& o, Result r, const char* why) { return o.result == r && !strcmp(o.reason, why); }

int main() {
  // the shared rule's own cases T1..T3
  Output o = evaluate(base(0, 30, 1200, 27)); CHECK(o.result == V_OK && o.count == 30 && o.missing == 0);
  o = evaluate(base(0, 30, 1160, 26.1f)); CHECK(o.result == V_MISSING && o.count == 29 && o.missing == 1);
  o = evaluate(base(0, 30, 0, 0)); CHECK(is(o, V_CHECK, "empty tray") && o.count == 0);
  o = evaluate(base(0, 30, 1240, 27.9f)); CHECK(o.result == V_EXTRA && o.count == 31);
  o = evaluate(base(0, 0, 1200, 27)); CHECK(is(o, V_CHECK, "bad count"));
  o = evaluate(base(0, 100, 4000, 90)); CHECK(is(o, V_CHECK, "bad count"));
  o = evaluate(base(0, 30, 5001, 27)); CHECK(is(o, V_CHECK, "overload"));
  o = evaluate(base(0, 30, -5, 0)); CHECK(is(o, V_CHECK, "re-tare"));
  o = evaluate(base(0, 30, 1180, 26.6f)); CHECK(is(o, V_CHECK, "between two counts") && o.count == -1);

  // device faults beat any count
  Input i = base(0, 30, 1200, 27); i.tamper = true; CHECK(is(evaluate(i), V_CHECK, "case opened"));
  i = base(0, 30, 1200, 27); i.tilt_deg = 4; CHECK(is(evaluate(i), V_CHECK, "not level"));
  i = base(0, 30, 1200, 27); i.x_mm = 70; CHECK(is(evaluate(i), V_CHECK, "off centre"));
  i = base(0, 30, 1200, 27); i.twist = 60; CHECK(is(evaluate(i), V_CHECK, "load cell fault"));

  // wrong paper type: 30 booklets on the tray while "question paper" is selected
  o = evaluate(base(1, 30, 1200, 27)); CHECK(is(o, V_CHECK, "wrong paper type") && o.looksLike == 0);
  // four booklets swapped for steel: the weight is right, the thickness is not
  o = evaluate(base(0, 30, 1200, 26 * 0.9f)); CHECK(is(o, V_CHECK, "weight and thickness differ"));
  // one booklet swapped: too small for the gauge, and the README says so
  o = evaluate(base(0, 30, 1200, 29 * 0.9f)); CHECK(o.result == V_OK);

  // loose sheets are an estimate, never OK
  o = evaluate(base(2, 120, 600, 12.5f)); CHECK(o.result == V_WITHIN && o.u95 > 0.5f);
  o = evaluate(base(2, 120, 500, 10.4f)); CHECK(o.result == V_MISSING && o.missing == 20);

  // humidity: damp paper weighs more, the unit weight follows by half the change
  CHECK(fabsf(moistFactor(75, 50) - 1.01f) < 1e-5f);
  CHECK(countSd(99, 0, {40, 30, 50, false}, 75) > countSd(99, 0, {40, 30, 50, false}, 50));
  CHECK(countSd(99, 0, {40, 99, 50, true}, 50) < countSd(99, 0, {40, 30, 50, false}, 50));

  // corner calibration recovers four different sensitivities from sloppy placements
  const float k[4] = {1 / 724.4f, 1 / 710.1f, 1 / 719.4f, 1 / 708.6f};
  const float pos[4][2] = {{-.6f, -.7f}, {.75f, -.5f}, {-.7f, .65f}, {.55f, .7f}};
  float c[4][4], got[4];
  for (int r = 0; r < 4; r++) {
    float x = pos[r][0], y = pos[r][1], s[4] = {1 - x - y, 1 + x - y, 1 - x + y, 1 + x + y};
    for (int j = 0; j < 4; j++) c[r][j] = 1000 * s[j] / 4 / k[j];
  }
  CHECK(solveCorners(c, 1000, got));
  for (int j = 0; j < 4; j++) CHECK(fabsf(got[j] / k[j] - 1) < 1e-4f);
  for (int j = 0; j < 4; j++) c[1][j] = c[2][j] = c[3][j] = c[0][j];
  CHECK(!solveCorners(c, 1000, got));       // the weight was never moved

  // centre of mass and the dead-cell check
  float g[4] = {250, 350, 250, 350}; Platform p = combine(g);
  CHECK(fabsf(p.total - 1200) < .01f && fabsf(p.x_mm - 130 * 200 / 1200.f) < .01f && fabsf(p.y_mm) < .01f && fabsf(p.twist) < .01f);
  g[0] = 0; CHECK(fabsf(combine(g).twist) > twistLimit(combine(g).total));

  // filter
  float w[8] = {100, 100.1f, 99.9f, 100, 100.05f, 180, 100, 99.95f};
  CHECK(fabsf(trimmedMean(w, 8) - 100) < 0.1f); CHECK(!isStill(w, 8));

  // label
  CHECK(crc16("123456789", 9) == 0x29B1);
  char s[80]; const char* body = "ECS1;VP-1001;answer-booklet;30";
  snprintf(s, sizeof s, "%s;%04X", body, crc16(body, (int)strlen(body)));
  Label l; CHECK(parseLabel(s, l) && !strcmp(l.bundle, "VP-1001") && l.type == 0 && l.expected == 30);
  s[10]++; CHECK(!parseLabel(s, l)); CHECK(!parseLabel("ECS1;;;", l)); CHECK(!parseLabel("", l));
  printf("%d checks, %d failed\n", runs, fails);
  return fails != 0;
}
