/*
 * A small shape toolkit for the developer-drawn art: the base body, the starter library and
 * the demo's drawings. Shapes are functions of "design" coordinates (the art is laid out for
 * a 32 grid on a 96 canvas), so the same art renders at any LAB_GRID_SIZE.
 */

export type Shape = (x: number, y: number) => boolean;

export const disc = (cx: number, cy: number, r: number): Shape => (x, y) => (x - cx) ** 2 + (y - cy) ** 2 <= r * r;
export const ell = (cx: number, cy: number, rx: number, ry: number): Shape => (x, y) => ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1;
export const box = (x0: number, y0: number, x1: number, y1: number): Shape => (x, y) => x >= x0 && x < x1 && y >= y0 && y < y1;
export const tri = (ax: number, ay: number, bx: number, by: number, cx: number, cy: number): Shape => (x, y) => {
  const d1 = (x - bx) * (ay - by) - (ax - bx) * (y - by);
  const d2 = (x - cx) * (by - cy) - (bx - cx) * (y - cy);
  const d3 = (x - ax) * (cy - ay) - (cx - ax) * (y - ay);
  return !((d1 < 0 || d2 < 0 || d3 < 0) && (d1 > 0 || d2 > 0 || d3 > 0));
};
/** A thick line from a to b; its radius can taper from r0 to r1. */
export const cap = (ax: number, ay: number, bx: number, by: number, r0: number, r1 = r0): Shape => {
  const dx = bx - ax;
  const dy = by - ay;
  const len = dx * dx + dy * dy || 1;
  return (x, y) => {
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / len));
    const r = r0 + (r1 - r0) * t;
    return (x - ax - dx * t) ** 2 + (y - ay - dy * t) ** 2 <= r * r;
  };
};
/** Thick lines through a list of points, tapering evenly from r0 to r1. */
export const path = (pts: readonly (readonly [number, number])[], r0: number, r1 = r0): Shape => {
  const segs: Shape[] = [];
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i]!;
    const b = pts[i + 1]!;
    const ra = r0 + ((r1 - r0) * i) / (pts.length - 1);
    const rb = r0 + ((r1 - r0) * (i + 1)) / (pts.length - 1);
    segs.push(cap(a[0], a[1], b[0], b[1], ra, rb));
  }
  return any(...segs);
};
/** A box with rounded corners. */
export const rbox = (x0: number, y0: number, x1: number, y1: number, r: number): Shape =>
  any(box(x0 + r, y0, x1 - r, y1), box(x0, y0 + r, x1, y1 - r), disc(x0 + r, y0 + r, r), disc(x1 - r, y0 + r, r), disc(x0 + r, y1 - r, r), disc(x1 - r, y1 - r, r));
export const any = (...s: Shape[]): Shape => (x, y) => s.some((f) => f(x, y));
export const all = (...s: Shape[]): Shape => (x, y) => s.every((f) => f(x, y));
export const not = (s: Shape): Shape => (x, y) => !s(x, y);
export const moved = (s: Shape, dx: number, dy: number): Shape => (x, y) => s(x - dx, y - dy);
/** The shape and its mirror image across the vertical line x = axis. */
export const both = (s: Shape, axis: number): Shape => (x, y) => s(x, y) || s(2 * axis - x, y);

const NONE = 0;
const FILL = 1;
const SHADE = 2;
const EDGE = 3;

export type SolidOptions = {
  /** Outline colour; null for none. Defaults to ink (1). */
  outline?: number | null;
  /** Where the shape is lit. Defaults to everywhere further than `by` from its lower right edge. */
  lit?: Shape;
  /** How far the shadow reaches in from the lower right edge, in design units. */
  by?: readonly [number, number];
};

export type Painter = {
  w: number;
  h: number;
  /** Palette indices, w*h. */
  px: Uint8Array;
  /** A solid shape: fill colour, a shadow along its lower right, and an outline. */
  solid: (s: Shape, fill: number, shade?: number, opts?: SolidOptions) => void;
  /** Recolours what is already painted inside a shape: fill and shadow, never an outline. */
  over: (s: Shape, fill: number, shade?: number) => void;
  /** Flat colour, no outline, on top of anything. */
  flat: (s: Shape, colour: number) => void;
  /** Sets one cell (cell coordinates, not design ones). */
  cell: (x: number, y: number, colour: number) => void;
};

/**
 * A painter over a w x h grid. `at` gives the design coordinates of a cell's centre;
 * `allowed` says which cells may be painted (a slot's mask).
 */
export const painter = (w: number, h: number, at: (x: number, y: number) => readonly [number, number], allowed: (i: number) => boolean = () => true): Painter => {
  const px = new Uint8Array(w * h);
  const tone = new Uint8Array(w * h);
  const us = new Float64Array(w * h);
  const vs = new Float64Array(w * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const [u, v] = at(x, y);
      us[y * w + x] = u;
      vs[y * w + x] = v;
    }
  const hit = (s: Shape, x: number, y: number) => {
    if (x < 0 || y < 0 || x >= w || y >= h) return false;
    const i = y * w + x;
    return allowed(i) && s(us[i]!, vs[i]!);
  };
  return {
    w,
    h,
    px,
    solid(s, fill, shade = fill, opts = {}) {
      const outline = opts.outline === undefined ? 1 : opts.outline;
      const [bx, by] = opts.by ?? [2, 2.5];
      const next: [number, number, number][] = [];
      for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++) {
          if (!hit(s, x, y)) continue;
          const i = y * w + x;
          const edge = !hit(s, x - 1, y) || !hit(s, x + 1, y) || !hit(s, x, y - 1) || !hit(s, x, y + 1);
          if (edge && outline !== null) next.push([i, outline, EDGE]);
          else {
            const lit = opts.lit ? opts.lit(us[i]!, vs[i]!) : s(us[i]! + bx, vs[i]! + by);
            next.push([i, lit ? fill : shade, lit ? FILL : SHADE]);
          }
        }
      for (const [i, c, t] of next) {
        px[i] = c;
        tone[i] = t;
      }
    },
    over(s, fill, shade = fill) {
      for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++) {
          const i = y * w + x;
          if (tone[i] === NONE || tone[i] === EDGE || !hit(s, x, y)) continue;
          px[i] = tone[i] === SHADE ? shade : fill;
        }
    },
    flat(s, colour) {
      for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++) {
          if (!hit(s, x, y)) continue;
          px[y * w + x] = colour;
          tone[y * w + x] = FILL;
        }
    },
    cell(x, y, colour) {
      if (x < 0 || y < 0 || x >= w || y >= h || !allowed(y * w + x)) return;
      px[y * w + x] = colour;
      tone[y * w + x] = FILL;
    },
  };
};
