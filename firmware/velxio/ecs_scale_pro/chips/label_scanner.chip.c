/* Simulated serial QR scanner. A press on TRIG sends the text of the label chosen with SEL:
 *   ECS1;<bundle id>;<paper type>;<issued count>;<CRC-16>\r\n
 * Label 7 is a damaged print: its checksum is wrong and the scale must refuse it.
 * The camera and the QR decoding themselves are not simulated. */
#include "velxio-chip.h"
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

typedef struct { vx_pin vcc, tx, trig, sel; vx_uart uart; vx_timer poll; int was; char msg[96]; } chip_t;

static const char *LABELS[7] = {
  "ECS1;VP-1001;answer-booklet;30",  "ECS1;VP-1002;question-paper;45",
  "ECS1;VP-1003;answer-sheet;120",   "ECS1;VP-1004;mcq-sheet;200",
  "ECS1;VP-1005;graph-paper;60",     "ECS1;VP-1006;supplementary-sheet;80",
  "ECS1;VP-1007;answer-booklet;30"
};

static unsigned crc16(const char *s) {
  unsigned c = 0xFFFF;
  for (; *s; s++) { c ^= (unsigned)(unsigned char)*s << 8; for (int b = 0; b < 8; b++) c = (c & 0x8000 ? (c << 1) ^ 0x1021 : c << 1) & 0xFFFF; }
  return c;
}

static void poll(void *ud) {
  chip_t *c = (chip_t *)ud;
  double vcc = vx_pin_read_analog(c->vcc); if (vcc < 1.0) vcc = 3.3;
  int down = vx_pin_read_analog(c->trig) > vcc * 0.6;
  if (down && !c->was) {
    int k = (int)(vx_pin_read_analog(c->sel) / vcc * 6 + 0.5);
    if (k < 0) k = 0;
    if (k > 6) k = 6;
    unsigned crc = crc16(LABELS[k]) ^ (k == 6 ? 0x0101 : 0);
    int n = snprintf(c->msg, sizeof c->msg, "%s;%04X\r\n", LABELS[k], crc);
    vx_uart_write(c->uart, (const uint8_t *)c->msg, (uint32_t)n);
    printf("scanned label %d: %s", k + 1, c->msg);
  }
  c->was = down;
}

void chip_setup(void) {
  chip_t *c = (chip_t *)calloc(1, sizeof(chip_t));
  c->vcc = vx_pin_register("VCC", VX_INPUT);
  vx_pin_register("GND", VX_INPUT);
  c->tx   = vx_pin_register("TXD", VX_OUTPUT_HIGH);
  c->trig = vx_pin_register("TRIG", VX_ANALOG);
  c->sel  = vx_pin_register("SEL", VX_ANALOG);
  vx_uart_config cfg; memset(&cfg, 0, sizeof cfg);
  cfg.rx = -1; cfg.tx = c->tx; cfg.baud_rate = 9600; cfg.user_data = c;
  c->uart = vx_uart_attach(&cfg);
  c->poll = vx_timer_create(poll, c);
  vx_timer_start(c->poll, 50000000ULL, true);
  vx_log("scanner ready");
}
