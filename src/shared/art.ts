import { all, any, box, cap, disc, ell, moved, not, painter, rbox, type Painter, type Shape } from './draw';
import { SLOTS, type Slot } from './slots';

/*
 * The art system (docs/SPEC.md section 7): the palette, the starter bodies, where each slot's
 * drawing goes on the creature, and each slot's paintable shape.
 *
 * The creature stands side-on, facing right: tail at the left, a back above the torso, the
 * head at the upper right with eyes and mouth on it, an accessory on top of the head, and the
 * aura around everything. All of it is laid out in "design units" for a 32 grid on a 96
 * canvas (see draw.ts) and rendered at whatever LAB_GRID_SIZE is.
 */

/**
 * Palette index 0 is empty. 1 to 6 are the spec's colours; 7 to 16 add a darker partner for
 * each, plus green, purple and two greys, so drawings can be shaded.
 */
export const PALETTE = [
  null,
  '#10201E',
  '#FFFFFF',
  '#6FB6FF',
  '#FF9F4A',
  '#FFD35C',
  '#E2557A',
  '#2E62C9',
  '#C2502C',
  '#D4901F',
  '#8C2A5E',
  '#62C870',
  '#2A7F52',
  '#B592FF',
  '#6240C4',
  '#B4BECE',
  '#56607A',
] as const;
export const PALETTE_NAMES = ['empty', 'ink', 'white', 'sky', 'ember', 'gold', 'rose', 'ocean', 'rust', 'amber', 'plum', 'leaf', 'pine', 'lilac', 'violet', 'mist', 'slate'] as const;
/** Named palette indices, for the art in this folder. */
export const C = { ink: 1, white: 2, sky: 3, ember: 4, gold: 5, rose: 6, ocean: 7, rust: 8, amber: 9, plum: 10, leaf: 11, pine: 12, lilac: 13, violet: 14, mist: 15, slate: 16 } as const;
/** The order swatches are shown in: a light row, then each one's darker partner below it. */
export const SWATCHES = [2, 3, 11, 5, 4, 6, 13, 15, 1, 7, 12, 9, 8, 10, 14, 16] as const;
export const COLOURS = PALETTE.length;

/**
 * A drawing: one character per cell, then (if it has any) "|" and the drawing's own colours
 * as comma-separated hex codes, e.g. "0012h0...|ff8800,12ab34". A cell is '0' for empty, 1 to
 * 16 for a palette colour, and 17 upwards for the drawing's own colours, in the order listed.
 * Cells are written with the 62 characters 0-9, a-z, A-Z, so a drawing can add up to 45
 * colours of its own.
 */
export type Pixels = string;
const DIGITS = '0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ';
export const MAX_OWN_COLOURS = DIGITS.length - COLOURS;
export const charOf = (colour: number): string => DIGITS[colour] ?? '0';
/** The colour index at cell i, or -1 if the character isn't one. */
export const colourOf = (pixels: Pixels, i: number): number => {
  const k = pixels.charCodeAt(i);
  if (k >= 48 && k <= 57) return k - 48;
  if (k >= 97 && k <= 122) return k - 87;
  if (k >= 65 && k <= 90) return k - 29;
  return -1;
};
/** The cells of a drawing, without its colour list. */
export const cellsOf = (pixels: Pixels): string => {
  const at = pixels.indexOf('|');
  return at < 0 ? pixels : pixels.slice(0, at);
};
/** A drawing's own colours, as 'rrggbb'. */
export const ownColours = (pixels: Pixels): string[] => {
  const at = pixels.indexOf('|');
  return at < 0 || at === pixels.length - 1 ? [] : pixels.slice(at + 1).split(',');
};
export const withColours = (cells: string, own: readonly string[]): Pixels => (own.length ? `${cells}|${own.join(',')}` : cells);
export const hasPaint = (pixels: Pixels): boolean => /[^0]/.test(cellsOf(pixels));
export const emptyPixels = (n: number): Pixels => '0'.repeat(n * n);

/** Colours as numbers: 0xRRGGBB, or -1 for nothing. */
export const PALETTE_RGB: readonly number[] = PALETTE.map((hex) => (hex === null ? -1 : parseInt(hex.slice(1), 16)));
export const hexOf = (rgb: number): string => rgb.toString(16).padStart(6, '0');
export const cssOf = (rgb: number): string => `#${hexOf(rgb)}`;
/** Every colour a drawing's cells can point at: the palette, then its own. */
export const coloursOf = (pixels: Pixels): number[] => [...PALETTE_RGB, ...ownColours(pixels).map((h) => parseInt(h, 16))];

/** Recolours for finished creatures: the one that holds the crown is gold, the rest are stone. Any colour maps onto a ramp by its brightness. */
const toRgb = (hex: string) => parseInt(hex.slice(1), 16);
const RAMPS = {
  gold: ['#5A3A0A', '#8A5A12', '#C9861F', '#E8A92E', '#FFD35C', '#FFE58A', '#FFF4C2'].map(toRgb),
  stone: ['#2B2F2E', '#4D524F', '#6B706B', '#8C918C', '#A3A79F', '#B9BCB5', '#C9CCC6'].map(toRgb),
} as const;
export type Tint = keyof typeof RAMPS | 'none';
export const tintOf = (rgb: number, tint: Tint): number => {
  if (tint === 'none' || rgb < 0) return rgb;
  const light = (0.2126 * (rgb >> 16) + 0.7152 * ((rgb >> 8) & 255) + 0.0722 * (rgb & 255)) / 255;
  const ramp = RAMPS[tint];
  return ramp[Math.min(ramp.length - 1, Math.floor(light * ramp.length))]!;
};

/**
 * Why a drawing is not acceptable, or null if it is: the right number of cells, colours that
 * exist (the palette or the drawing's own list of valid hex codes), and paint only where
 * `allowed` says.
 */
export const drawingIssue = (pixels: unknown, cells: number, allowed: (i: number) => boolean, wrongSize: string): string | null => {
  if (typeof pixels !== 'string') return wrongSize;
  const body = cellsOf(pixels);
  if (body.length !== cells) return wrongSize;
  const own = ownColours(pixels);
  if (own.length > MAX_OWN_COLOURS) return `A drawing can add up to ${MAX_OWN_COLOURS} colours of its own`;
  if (own.some((h) => !/^[0-9a-f]{6}$/.test(h))) return 'A colour must be a hex code like ff8800';
  const colours = COLOURS + own.length;
  let painted = 0;
  for (let i = 0; i < body.length; i++) {
    const c = colourOf(body, i);
    if (c < 0 || c >= colours) return 'Only the palette colours and the drawing’s own colours can be used';
    if (c !== 0) {
      if (!allowed(i)) return 'Paint stays inside the shape';
      painted++;
    }
  }
  return painted === 0 ? 'Paint something first' : null;
};

export type Placement = { x: number; y: number; scale: number };

export type Geometry = {
  n: number;
  /** The creature canvas is size x size art pixels. */
  size: number;
  /** Design units to art pixels. */
  k: number;
  /** Where each slot's drawing grid sits on the creature (top-left), and its scale. */
  place: Record<Slot, Placement>;
  /** Per slot, N*N booleans: true where the player may paint. */
  masks: Record<Slot, boolean[]>;
  /** size*size booleans: the starter body's silhouette (the aura keeps clear of it). */
  body: boolean[];
  /** size*size booleans: where a body's own head is, which a stitched-on head replaces. */
  plainHead: boolean[];
};

// ---- the base body, in design units (96 x 96)

const BELLY = ell(46, 62, 22, 17);
/** The torso: the round belly and a short neck up to the head. */
const NECK = cap(52, 56, 62, 48, 7);
const TORSO = any(BELLY, NECK);
/** The plain head the body has until the day's head is stitched on. */
const HEAD = disc(68, 41, 13.5);
const leg = (cx: number, bottom: number): Shape => any(box(cx - 3.5, 70, cx + 3.5, bottom - 2), ell(cx + 1, bottom - 2.5, 5, 2.5));
const NEAR_LEGS = any(leg(37, 88), leg(56, 88));
const FAR_LEGS = any(leg(31, 86.5), leg(50, 86.5));
const frontOf = (head: boolean): Shape => (head ? any(TORSO, HEAD, NEAR_LEGS) : any(TORSO, NEAR_LEGS));
/** Lit from the upper left: the round parts keep a crescent of shadow at the lower right. */
const LIT = any(moved(BELLY, -4, -5), moved(NECK, -2, -2.5), moved(HEAD, -3, -3.5), all(NEAR_LEGS, any(box(0, 79, 38.5, 96), box(44, 79, 57.5, 96))));

// ---- where each slot goes (top-left of its grid) and what may be painted, in design units

const PLACE: Record<Slot, readonly [x: number, y: number, scale: number]> = {
  // the body's grid is drawn at double size, so one drawing covers the whole animal
  body: [20, 26, 2],
  tail: [0, 36, 1],
  back: [22, 22, 1],
  head: [52, 24, 1],
  eyes: [52, 24, 1],
  mouth: [52, 24, 1],
  accessory: [52, 4, 1],
  aura: [0, 0, 3],
};
const FACE = disc(68, 40, 14);
const ZONES: Record<Exclude<Slot, 'aura'>, Shape> = {
  // a body may be painted anywhere in its grid
  body: box(20, 26, 84, 90),
  tail: rbox(0, 36, 32, 68, 6),
  // above the torso, and a little way into it so a back can sit on it
  back: all(ell(38, 44, 15.5, 22), box(22, 22, 54, 54), not(moved(BELLY, 0, 6))),
  head: disc(68, 40, 15.5),
  eyes: all(FACE, box(52, 31.5, 84, 44.5)),
  mouth: all(FACE, box(52, 44.5, 84, 53.5)),
  // on top of the head and down over the brow; the upper corners are rounded off
  accessory: all(box(52, 4, 84, 36), any(box(52, 11, 84, 36), box(59, 4, 77, 36), disc(59, 11, 7), disc(77, 11, 7))),
};

const cache = new Map<number, Geometry>();

/** Body, anchors and masks for an N x N drawing grid. */
export const geometry = (n: number): Geometry => {
  const hit = cache.get(n);
  if (hit) return hit;
  const size = 3 * n;
  const k = n / 32;
  const silhouette = any(frontOf(true), FAR_LEGS);
  const body: boolean[] = [];
  const plainHead: boolean[] = [];
  const headOnly = all(HEAD, not(TORSO));
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      body.push(silhouette((x + 0.5) / k, (y + 0.5) / k));
      plainHead.push(headOnly((x + 0.5) / k, (y + 0.5) / k));
    }

  const at = (slot: Slot): Placement => ({ x: Math.round(PLACE[slot][0] * k), y: Math.round(PLACE[slot][1] * k), scale: PLACE[slot][2] });
  const place: Record<Slot, Placement> = { body: at('body'), tail: at('tail'), back: at('back'), head: at('head'), eyes: at('eyes'), mouth: at('mouth'), accessory: at('accessory'), aura: at('aura') };

  const grid = (slot: Exclude<Slot, 'aura'>) => {
    const m: boolean[] = [];
    const p = place[slot];
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) m.push(ZONES[slot]((p.x + (x + 0.5) * p.scale) / k, (p.y + (y + 0.5) * p.scale) / k));
    return m;
  };
  const masks: Record<Slot, boolean[]> = { body: grid('body'), tail: grid('tail'), back: grid('back'), head: grid('head'), eyes: grid('eyes'), mouth: grid('mouth'), accessory: grid('accessory'), aura: [] };

  // The aura may only paint outside the starter body's shape and outside every other slot's
  // zone, so it stays around the creature. (It is drawn behind everything anyway.)
  const covered = (px: number, py: number) => {
    if (body[py * size + px]) return true;
    for (const slot of SLOTS) {
      if (slot === 'aura' || slot === 'body') continue;
      const p = place[slot];
      const gx = Math.floor((px - p.x) / p.scale);
      const gy = Math.floor((py - p.y) / p.scale);
      if (gx >= 0 && gy >= 0 && gx < n && gy < n && masks[slot][gy * n + gx]) return true;
    }
    return false;
  };
  const aura: boolean[] = [];
  const s = place.aura.scale;
  for (let gy = 0; gy < n; gy++)
    for (let gx = 0; gx < n; gx++) {
      let free = true;
      for (let dy = 0; dy < s && free; dy++)
        for (let dx = 0; dx < s && free; dx++) {
          const px = place.aura.x + gx * s + dx;
          const py = place.aura.y + gy * s + dy;
          if (px >= size || py >= size || covered(px, py)) free = false;
        }
      aura.push(free);
    }
  // drop stray cells: an aura cell needs at least two free neighbours
  for (let pass = 0; pass < 2; pass++) {
    const was = [...aura];
    const at2 = (x: number, y: number) => x >= 0 && y >= 0 && x < n && y < n && was[y * n + x];
    for (let i = 0; i < aura.length; i++) {
      const x = i % n;
      const y = Math.floor(i / n);
      if (was[i] && [at2(x - 1, y), at2(x + 1, y), at2(x, y - 1), at2(x, y + 1)].filter(Boolean).length < 2) aura[i] = false;
    }
  }
  masks.aura = aura;

  const g: Geometry = { n, size, k, place, masks, body, plainHead };
  cache.set(n, g);
  return g;
};

/** The code-drawn bodies: the starter library's bodies, and the body of every player show. Ids are stable; the art is below. */
export const BASE_PATTERNS = ['plain', 'spotted', 'striped', 'speckled'] as const;
export type BasePattern = (typeof BASE_PATTERNS)[number];
export const isBasePattern = (v: unknown): v is BasePattern =>
  typeof v === 'string' && (BASE_PATTERNS as readonly string[]).includes(v);

type BaseLook = { fill: number; shade: number; belly: number; bellyShade: number; mark: number; markShade: number; marks: Shape | null };
const spots = (list: readonly (readonly [number, number, number])[]): Shape => any(...list.map(([x, y, r]) => disc(x, y, r)));
const BASE_LOOK: Record<BasePattern, BaseLook> = {
  plain: { fill: C.sky, shade: C.ocean, belly: C.white, bellyShade: C.mist, mark: C.sky, markShade: C.ocean, marks: null },
  spotted: {
    fill: C.ember,
    shade: C.rust,
    belly: C.gold,
    bellyShade: C.amber,
    mark: C.gold,
    markShade: C.amber,
    marks: spots([
      [33, 56, 3.2],
      [42, 50.5, 2.3],
      [51, 55, 2.8],
      [41, 61, 1.8],
      [29.5, 63.5, 2],
      [59, 60, 2.2],
      [63, 34, 2.4],
      [73, 31.5, 1.7],
      [58, 42, 1.6],
    ]),
  },
  striped: {
    fill: C.rose,
    shade: C.plum,
    belly: C.white,
    bellyShade: C.mist,
    mark: C.plum,
    markShade: C.plum,
    marks: any(cap(31, 49, 29.5, 60, 2, 0.5), cap(39, 46, 38, 59, 2.2, 0.5), cap(47, 45.5, 47, 58, 2.2, 0.5), cap(55, 47, 56, 57, 1.8, 0.5), cap(63, 28.5, 62.5, 35, 1.6, 0.5), cap(69.5, 27.5, 69.5, 33.5, 1.6, 0.5)),
  },
  speckled: {
    fill: C.gold,
    shade: C.amber,
    belly: C.white,
    bellyShade: C.mist,
    mark: C.rust,
    markShade: C.rust,
    marks: spots([
      [32, 55, 1.1],
      [37, 51, 1.1],
      [43, 55, 1.1],
      [48, 50, 1.1],
      [54, 54, 1.1],
      [39, 60, 1.1],
      [29, 61, 1.1],
      [50, 60, 1.1],
      [60, 58, 1.1],
      [62, 33, 1.1],
      [68, 30.5, 1.1],
      [74, 34, 1.1],
      [59, 39, 1.1],
    ]),
  },
};

/** Paints a code-drawn body with any painter whose cells are in design coordinates. */
export const paintBase = (p: Painter, pattern: BasePattern, head = true) => {
  const look = BASE_LOOK[pattern];
  p.solid(FAR_LEGS, look.shade, look.shade);
  p.solid(frontOf(head), look.fill, look.shade, { lit: LIT });
  if (look.marks) p.over(look.marks, look.mark, look.markShade);
  p.over(all(BELLY, ell(46.5, 79, 15.5, 10)), look.belly, look.bellyShade);
};

const baseCache = new Map<string, Uint8Array>();

/**
 * The base body as palette indices on the creature canvas. `head` is the plain head the body
 * wears until a head part is chosen; pass false once one is.
 */
export const basePixels = (pattern: BasePattern, n: number, head = true): Uint8Array => {
  const key = `${pattern}:${n}:${head ? 1 : 0}`;
  const hit = baseCache.get(key);
  if (hit) return hit;
  const g = geometry(n);
  const p = painter(g.size, g.size, (x, y) => [(x + 0.5) / g.k, (y + 0.5) / g.k]);
  paintBase(p, pattern, head);
  baseCache.set(key, p.px);
  return p.px;
};

/** Why a drawing is not acceptable for a slot, or null if it is. */
export const pixelProblem = (pixels: unknown, n: number, slot: Slot): string | null => {
  const mask = geometry(n).masks[slot];
  return drawingIssue(pixels, n * n, (i) => !!mask[i], `A drawing must be ${n}×${n}`);
};
