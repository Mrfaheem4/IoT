/* Simulated 5 kg load cell with an HX711.
 *
 * Velxio's own HX711 part works on AVR and Pico boards, but its ESP32 emulator refuses it
 * ("this board's QEMU worker models dht22, ... not 'hx711'"). This chip speaks the same
 * protocol: DT goes low when a word is ready, each SCK rise shifts out one bit (MSB first),
 * and the 25th pulse ends the word and selects channel A, gain 128.
 *
 * LOAD is the world, not a real pin: a knob on the canvas sets the weight, 0 to 6000 g in
 * steps of 10 g. Above 5000 g the scale must report an overload.
 *
 * Not modelled: noise, drift, creep and the HX711's 60 us power-down. */
#include "velxio-chip.h"
#include <stdlib.h>

#define LOAD_MAX_G   6000
#define STEP_G       10
#define COUNTS_PER_G 420            /* 1 mV/V at 5 kg, as in Velxio's own part */
#define PERIOD_NS    100000000ULL   /* 10 samples a second */

typedef struct { vx_pin vcc, sck, dt, load; vx_timer timer; int ready, pulses, out; int32_t word; } chip_t;

static void put(chip_t *c, int level) {
  if (c->out != level) { c->out = level; vx_pin_write(c->dt, level); }
}

static int32_t sample(chip_t *c) {
  double vcc = vx_pin_read_analog(c->vcc);
  if (vcc < 1.0) vcc = 3.3;
  double r = vx_pin_wired(c->load) ? vx_pin_read_analog(c->load) / vcc : 0;
  if (r < 0) r = 0;
  if (r > 1) r = 1;
  return (int32_t)(r * (LOAD_MAX_G / STEP_G) + 0.5) * STEP_G * COUNTS_PER_G;
}

static void on_ready(void *ud) {
  chip_t *c = (chip_t *)ud;
  c->ready = 1; c->pulses = 0;
  put(c, 0);
}

static void on_sck(void *ud, vx_pin pin, int level) {
  chip_t *c = (chip_t *)ud;
  (void)pin;
  if (!level || !c->ready) return;
  if (++c->pulses == 1) c->word = sample(c);
  if (c->pulses <= 24) { put(c, (c->word >> (24 - c->pulses)) & 1); return; }
  c->ready = 0;
  put(c, 1);
  vx_timer_start(c->timer, PERIOD_NS, false);
}

void chip_setup(void) {
  chip_t *c = (chip_t *)calloc(1, sizeof(chip_t));
  c->vcc = vx_pin_register("VCC", VX_INPUT);
  vx_pin_register("GND", VX_INPUT);
  c->sck = vx_pin_register("SCK", VX_INPUT);
  c->dt = vx_pin_register("DT", VX_OUTPUT_HIGH);
  c->load = vx_pin_register("LOAD", VX_ANALOG);
  c->out = 1;
  c->timer = vx_timer_create(on_ready, c);
  vx_pin_watch(c->sck, VX_EDGE_RISING, on_sck, c);
  vx_timer_start(c->timer, PERIOD_NS * 4, false);
  vx_log("load cell ready");
}
