/* Geometry of the floating sensor window. Height follows width, so the sensor keeps its shape. */
export const MARGIN = 12;
export const TOP = 100;          // below the navigation and the simulated-data strip
export const HEAD = 40;          // drag bar
export const FOOT = 52;          // "last sent" strip
export const MIN_W = 320;
export const MAX_W = 760;
const RATIO = 0.57;

export const bodyHeight = (w) => Math.round(w * RATIO);
export const floatHeight = (w) => HEAD + bodyHeight(w) + FOOT;

const between = (v, lo, hi) => Math.min(Math.max(v, lo), Math.max(lo, hi));

export function clampFloat(f, vp) {
  const tallest = Math.floor((vp.h - TOP - MARGIN - HEAD - FOOT) / RATIO);
  const w = Math.round(between(Number.isFinite(f.w) ? f.w : 420, MIN_W, Math.min(MAX_W, vp.w - 2 * MARGIN, tallest)));
  const maxX = vp.w - w - MARGIN, maxY = vp.h - floatHeight(w) - MARGIN;
  return {
    x: Math.round(between(Number.isFinite(f.x) ? f.x : maxX, MARGIN, maxX)),
    y: Math.round(between(Number.isFinite(f.y) ? f.y : maxY, TOP, maxY)),
    w
  };
}

export const defaultFloat = (vp) => clampFloat({ x: Infinity, y: Infinity, w: 420 }, vp);
