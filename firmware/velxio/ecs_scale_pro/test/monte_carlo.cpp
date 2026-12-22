// Calculated effect of the extra parts on the counting error. Everything here is a model:
// the spreads are the assumptions named below, not measurements of real paper.
//   g++ -O2 -std=c++17 -o /tmp/mc test/monte_carlo.cpp && /tmp/mc
#include "../scale_math.h"
#include <cstdio>
#include <random>
using namespace pro;
static std::mt19937 rng(20261222);
static float N(float sd) { return std::normal_distribution<float>(0, sd)(rng); }
static float U(float a, float b) { return std::uniform_real_distribution<float>(a, b)(rng); }

struct Tally { long n = 0, wrong = 0, check = 0; void add(bool w, bool c) { n++; wrong += w; check += c; } };
struct Opt { bool corner = true, humid = true, own = true; };

// One bundle of `count` answer booklets, weighed at the hall and again after `lost` left it.
static void bundle(int count, int lost, const Opt& opt, Tally& basic, Tally& sampled, Tally& hall, Tally& later) {
  const float lot = 40.0f * (1 + N(0.015f));             // paper lot to lot: 1.5 % (1 sd)
  const float cv = unitCv(0);
  const float rh0 = U(35, 65), rh1 = U(35, 65), rh2 = U(35, 75);
  auto mass = [&](int n, float rh, float eq) { return (n * lot + sqrtf((float)n) * lot * cv * N(1)) * (1 + MOIST_PER_RH * eq * (rh - rh0)); };
  // Hand-counted sample of 30 from the same lot, on the same day as the hall.
  const int S = 30; const float unit = mass(S, rh0, 0) / S + N(0.1f) / S;
  const float gain[4] = {0.012f, -0.008f, 0.005f, -0.010f};
  auto weigh = [&](float m) {
    const float x = U(-55, 55) / CELL_HALF_X, y = U(-38, 38) / CELL_HALF_Y;
    const float s[4] = {1 - x - y, 1 + x - y, 1 - x + y, 1 + x + y}; float t = 0;
    for (int i = 0; i < 4; i++) t += m * s[i] / 4 * (1 + (opt.corner ? N(0.0002f) : gain[i]));
    return t + N(0.1f);
  };
  const float m0 = mass(count, rh1, U(0, 1));
  // the same booklets later: their own average, minus the ones taken, at a new humidity
  const float avg = m0 / count, m1 = (m0 - lost * avg - sqrtf((float)lost) * avg * cv * N(1)) * (1 + MOIST_PER_RH * U(0, 1) * (rh2 - rh1));

  auto run = [&](float net, int truth, UnitCal cal, float rh, Tally& t) {
    Input i{}; i.type = 0; i.expected = count; i.net_g = net; i.rh = opt.humid ? rh : cal.rh; i.cal = cal;
    i.height_mm = truth * 0.9f * (1 + N(THICK_CV)) + N(GAUGE_ERR_MM);
    Output o = evaluate(i);
    t.add(o.result != V_CHECK && o.count != truth, o.result == V_CHECK);
    return o;
  };
  // Basic scale: one 5 kg bar cell, fixed 40.0 g, corner error up to 0.1 %.
  const int b = (int)lroundf(m1 * (1 + U(-.001f, .001f)) / 40.0f + N(SCALE_NOISE_G) / 40.0f);
  basic.add(b != count - lost, false);
  // The same scale, but with the unit weight sampled from this lot: the fair baseline.
  const int b2 = (int)lroundf(m1 * (1 + U(-.001f, .001f)) / unit + N(SCALE_NOISE_G) / 40.0f);
  sampled.add(b2 != count - lost, false);
  const float n0 = weigh(m0);
  Output h = run(n0, count, {unit, S, rh0, false}, rh1, hall);
  if (h.result != V_OK) return;                          // a person counts it by hand
  UnitCal c = opt.own ? UnitCal{n0 / count, count, rh1, true} : UnitCal{unit, S, rh0, false};
  run(weigh(m1), count - lost, c, rh2, later);
}

int main() {
  const int T = 40000;
  struct { const char* name; Opt o; } V[] = {{"full design", {}}, {"no corner calibration", {false, true, true}},
    {"no humidity sensor", {true, false, true}}, {"no bundle memory", {true, true, false}}};
  printf("Answer booklets, 0-2 lost after the hall, %d bundles per row. Percent of weighings.\n\n", T);
  printf("| design | bundle | basic, fixed 40 g: wrong | basic, sampled unit weight: wrong | pro, hall: wrong / asks for a check | pro, later handover: wrong / asks for a check |\n|---|---|---|---|---|---|\n");
  for (auto& v : V) for (int n : {10, 30, 50, 75, 99}) {
    Tally b, s, h, l; for (int i = 0; i < T; i++) bundle(n, i % 3, v.o, b, s, h, l);
    auto p = [](long a, long t) { return t ? 100.0 * a / t : 0; };
    printf("| %s | %d | %.1f | %.1f | %.2f / %.1f | %.2f / %.1f |\n", v.name, n, p(b.wrong, b.n), p(s.wrong, s.n), p(h.wrong, h.n), p(h.check, h.n), p(l.wrong, l.n), p(l.check, l.n));
  }
}
