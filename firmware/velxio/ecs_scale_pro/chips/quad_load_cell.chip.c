/* Simulated tray: four 3 kg bar load cells at the corners, one HX711 per cell.
 *
 * Velxio's own HX711 part is not modelled on ESP32 boards (its ESP32 worker refuses it),
 * so this chip plays the HX711 protocol: DT goes low when a word is ready, each SCK rise
 * shifts out one bit (MSB first), pulse 25 selects channel A gain 128 and ends the word.
 *
 * MASS, POSX, POSY and CUT are the world, not the device: canvas potentiometers and a
 * switch set how heavy the bundle is, where it lies, and whether cell 1's cable is cut.
 *
 * Not modelled: the HX711's 60 us power-down (the emulator's clock pulses are far longer
 * than real ones), creep, and temperature drift of the cells. */
#include "velxio-chip.h"
#include <math.h>
#include <stdlib.h>

#define MASS_MAX_G   6000.0
#define POS_MAX_MM   200.0        /* pots run -200..+200 mm */
#define HALF_X       130.0
#define HALF_Y       90.0
#define COUNTS_PER_G 715.8        /* 1 mV/V at 3 kg, HX711 gain 128 */
#define PERIOD_NS    100000000ULL /* 10 samples a second */

typedef struct {
  vx_pin vcc, sck, dt[4], mass, posx, posy, cut;
  vx_attr noise, spread;
  vx_timer timer;
  int ready, pulses, out[4];
  int32_t word[4];
  uint32_t rng;
} chip_t;

/* Every real cell has its own zero and its own sensitivity. */
static const double SENS[4]   = { +1.2, -0.8, +0.5, -1.0 };   /* percent, times spread_pct */
static const int32_t ZERO[4]  = { 18250, -9430, 4120, -22610 };

static double rnd(chip_t *c) {
  c->rng ^= c->rng << 13; c->rng ^= c->rng >> 17; c->rng ^= c->rng << 5;
  return (double)c->rng / 4294967296.0;
}
static double gauss(chip_t *c) {
  double s = 0; for (int i = 0; i < 12; i++) s += rnd(c);
  return s - 6.0;
}
static double knob(chip_t *c, vx_pin p, double idle) {
  double vcc = vx_pin_read_analog(c->vcc);
  if (vcc < 1.0) vcc = 3.3;
  if (!vx_pin_wired(p)) return idle;
  double r = vx_pin_read_analog(p) / vcc;
  return r < 0 ? 0 : r > 1 ? 1 : r;
}

static void sample(chip_t *c) {
  double m = floor(knob(c, c->mass, 0) * MASS_MAX_G + 0.5);
  double x = (knob(c, c->posx, 0.5) - 0.5) * 2 * POS_MAX_MM / HALF_X;
  double y = (knob(c, c->posy, 0.5) - 0.5) * 2 * POS_MAX_MM / HALF_Y;
  int cut = knob(c, c->cut, 0) > 0.5;
  double share[4] = { 1 - x - y, 1 + x - y, 1 - x + y, 1 + x + y };
  double spread = vx_attr_read(c->spread), noise = vx_attr_read(c->noise);
  for (int i = 0; i < 4; i++) {
    double g = m * share[i] / 4.0 + gauss(c) * noise;
    double w = g * COUNTS_PER_G * (1 + SENS[i] * spread / 100.0) + ZERO[i];
    if (i == 0 && cut) w = 0;
    if (w > 8388607) w = 8388607;
    if (w < -8388608) w = -8388608;
    c->word[i] = (int32_t)w;
  }
}

static void put(chip_t *c, int i, int level) {
  if (c->out[i] == level) return;
  c->out[i] = level;
  vx_pin_write(c->dt[i], level);
}

static void on_ready(void *ud) {
  chip_t *c = (chip_t *)ud;
  c->ready = 1; c->pulses = 0;
  for (int i = 0; i < 4; i++) put(c, i, 0);
}

static void on_sck(void *ud, vx_pin pin, int level) {
  chip_t *c = (chip_t *)ud;
  (void)pin;
  if (!level || !c->ready) return;
  c->pulses++;
  if (c->pulses == 1) sample(c);
  if (c->pulses <= 24) {
    for (int i = 0; i < 4; i++) put(c, i, (c->word[i] >> (24 - c->pulses)) & 1);
  } else {
    c->ready = 0;
    for (int i = 0; i < 4; i++) put(c, i, 1);
    vx_timer_start(c->timer, PERIOD_NS, false);
  }
}

void chip_setup(void) {
  chip_t *c = (chip_t *)calloc(1, sizeof(chip_t));
  c->rng = 2463534242u;
  c->vcc = vx_pin_register("VCC", VX_INPUT);
  vx_pin_register("GND", VX_INPUT);
  c->sck = vx_pin_register("SCK", VX_INPUT);
  static const char *names[4] = { "DT1", "DT2", "DT3", "DT4" };
  for (int i = 0; i < 4; i++) { c->dt[i] = vx_pin_register(names[i], VX_OUTPUT_HIGH); c->out[i] = 1; }
  c->mass = vx_pin_register("MASS", VX_ANALOG);
  c->posx = vx_pin_register("POSX", VX_ANALOG);
  c->posy = vx_pin_register("POSY", VX_ANALOG);
  c->cut  = vx_pin_register("CUT", VX_ANALOG);
  c->noise  = vx_attr_register("noise_g", 0.045);
  c->spread = vx_attr_register("spread_pct", 1.0);
  c->timer = vx_timer_create(on_ready, c);
  vx_pin_watch(c->sck, VX_EDGE_RISING, on_sck, c);
  vx_timer_start(c->timer, PERIOD_NS * 4, false);
  vx_log("tray ready: 4 load cells, shared clock");
}
