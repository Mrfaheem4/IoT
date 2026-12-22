/* Runs quad_load_cell.chip.c against a tiny fake host and reads it like the sketch does.
 *   gcc '-D_Static_assert(a,b)=' -I<velxio>/backend/sdk -o /tmp/c test/test_chip.c -lm && /tmp/c */
#include "../chips/quad_load_cell.chip.c"
#include <stdio.h>
#include <string.h>
static char names[16][8]; static int level[16], n; static double volts[16];
static void (*edge)(void *, vx_pin, int); static void *edgeUd; static void (*tcb)(void *); static void *tud;
vx_pin vx_pin_register(const char *s, vx_pin_mode m) { strcpy(names[n], s); level[n] = m == VX_OUTPUT_HIGH; return n++; }
int vx_pin_read(vx_pin p) { return level[p]; }
void vx_pin_write(vx_pin p, int v) { level[p] = v; }
double vx_pin_read_analog(vx_pin p) { return volts[p]; }
int vx_pin_wired(vx_pin p) { (void)p; return 1; }
void vx_pin_watch(vx_pin p, vx_edge e, void (*cb)(void *, vx_pin, int), void *u) { (void)p; (void)e; edge = cb; edgeUd = u; }
vx_attr vx_attr_register(const char *s, double d) { static int k; (void)s; (void)d; return k++; }
double vx_attr_read(vx_attr a) { return a == 0 ? 0.045 : 1.0; }
vx_timer vx_timer_create(void (*cb)(void *), void *u) { tcb = cb; tud = u; return 0; }
void vx_timer_start(vx_timer t, uint64_t p, bool r) { (void)t; (void)p; (void)r; }
void vx_log(const char *m) { (void)m; }
static int pin(const char *s) { for (int i = 0; i < n; i++) if (!strcmp(names[i], s)) return i; return -1; }
static void set(const char *s, double r) { volts[pin(s)] = 3.3 * r; }
static double total(double *g) {
  int32_t w[4] = {0}; tcb(tud);
  for (int b = 0; b < 25; b++) { edge(edgeUd, 0, 1); if (b < 24) for (int i = 0; i < 4; i++) w[i] = (w[i] << 1) | level[pin("DT1") + i]; }
  double t = 0; for (int i = 0; i < 4; i++) { if (w[i] & 0x800000) w[i] |= (int32_t)0xFF000000; g[i] = (w[i] - ZERO[i]) / COUNTS_PER_G; t += g[i]; }
  return t;
}
int main(void) {
  double g[4], t; int bad = 0;
  chip_setup(); set("VCC", 1); set("MASS", 0); set("POSX", .5); set("POSY", .5); set("CUT", 0);
  t = total(g); printf("empty     %8.2f g\n", t); bad += fabs(t) > 1;
  set("MASS", 1200 / 6000.0); t = total(g); printf("1200 g    %8.2f g\n", t); bad += fabs(t - 1200) > 2;
  set("POSX", .5 + 60 / 400.0); t = total(g); printf("x=60 mm   %8.2f g, right-left %.0f g (true cells differ by 1 %%)\n", t, g[1] + g[3] - g[0] - g[2]); bad += fabs(g[1] + g[3] - g[0] - g[2] - 1200 * 60 / 130.) > 12;
  for (int i = 0; i < 4; i++) bad += level[pin("DT1") + i] != 1;   /* DT high after pulse 25 */
  set("CUT", 1); total(g); bad += fabs(g[0] + ZERO[0] / COUNTS_PER_G) > .01;
  printf("%s\n", bad ? "FAILED" : "chip ok"); return bad;
}
