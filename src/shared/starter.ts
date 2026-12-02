import { BASE_PATTERNS, C, charOf, geometry, paintBase, type BasePattern, type Pixels } from './art';
import { all, any, both, box, cap, disc, ell, moved, not, painter, path, tri, type Painter, type Shape } from './draw';
import type { Slot } from './slots';

/*
 * The starter library: the developer's own parts for every slot, so a vote always has
 * something in it even when no player has drawn that part. Each is drawn with the shape toolkit in draw.ts, in the
 * slot's own grid coordinates for a 32 grid, and only ever inside the slot's mask.
 */

type Starter = { slot: Slot; name: string; draw: (p: Painter) => void };

/** The torso as seen from the back's grid, so a back can sit on it. */
const TORSO_IN_BACK = ell(24, 40, 22, 17);

/** A back plate: a kite standing on (bx, by), `h` tall, leaning by `lean`. */
const kite = (bx: number, by: number, half: number, h: number, lean: number): Shape => {
  const my = by - h * 0.4;
  const lx = bx - half + lean * 0.5;
  const rx = bx + half + lean * 0.5;
  return any(tri(lx, my, bx + lean, by - h, rx, my), tri(bx - 2, by + 3, lx, my, rx, my), tri(bx - 2, by + 3, rx, my, bx + 2, by + 3));
};

const STARTERS: Starter[] = [
  // ---- tails: the torso's left edge is at about (24, 26) in the tail's grid
  {
    slot: 'tail',
    name: 'Ember Swish',
    draw: (p) => {
      p.solid(any(cap(31, 27, 21, 26, 3.4, 5), cap(21, 26, 13, 19, 5, 6), cap(13, 19, 9, 10.5, 6, 4), cap(9, 10.5, 8.5, 5.5, 4, 1.4)), C.ember, C.rust);
      p.over(any(box(0, 0, 32, 10.5), tri(5, 10.5, 9, 10.5, 7, 13), tri(9, 10.5, 13, 10.5, 11, 13)), C.white, C.mist);
    },
  },
  {
    slot: 'tail',
    name: 'Sky Curl',
    draw: (p) => {
      p.solid(path([[31, 27], [23, 28.5], [15, 28], [8.5, 24], [6, 17], [9, 10], [15.5, 7.5], [21.5, 10.5], [23, 16.5], [19.5, 21], [14.5, 20.5], [13.5, 16.5]], 3.3, 2), C.sky, C.ocean, { by: [1.2, 1.6] });
    },
  },
  {
    slot: 'tail',
    name: 'Leaf Tail',
    draw: (p) => {
      p.solid(cap(31, 27, 22, 24, 1.8, 1.5), C.pine, C.pine);
      p.solid(all(disc(18.2, 10.2, 14.3), disc(7.8, 21.8, 14.3)), C.leaf, C.pine);
      p.over(any(cap(22, 24, 5.5, 9.3, 0.55), cap(17.5, 20, 18.3, 14.6, 0.5), cap(17.5, 20, 12.3, 21.4, 0.5), cap(13, 16, 13.8, 10.6, 0.5), cap(13, 16, 7.8, 17.4, 0.5), cap(8.5, 12, 9.1, 8, 0.5), cap(8.5, 12, 4.6, 13, 0.5)), C.pine, C.pine);
    },
  },

  // ---- backs: the torso's top edge runs from about (5, 31) to (28, 23) in the back's grid
  {
    slot: 'back',
    name: 'Gold Spikes',
    draw: (p) => {
      for (const s of [kite(7.5, 30, 4, 10.5, -2.5), kite(14, 26.5, 5.2, 14.5, -1), kite(21, 24.5, 5.2, 15.5, 0.5), kite(27.5, 24.5, 3.8, 10.5, 1.5)]) p.solid(s, C.gold, C.amber, { by: [1.8, 0.6] });
    },
  },
  {
    slot: 'back',
    name: 'Lilac Fin',
    draw: (p) => {
      p.solid(all(ell(16.5, 29, 12, 22.5), not(moved(TORSO_IN_BACK, 0, 3))), C.lilac, C.violet);
      p.over(any(cap(16.5, 27, 9, 13.5, 0.55), cap(16.5, 27, 16.5, 8.5, 0.55), cap(16.5, 27, 24, 13.5, 0.55)), C.violet, C.violet);
    },
  },
  {
    slot: 'back',
    name: 'Mushroom Cap',
    draw: (p) => {
      p.solid(all(ell(15.5, 27.5, 14.5, 15), not(moved(TORSO_IN_BACK, 0, 4))), C.rose, C.plum);
      p.over(any(disc(8.5, 22.5, 2.3), disc(16.5, 17.5, 2.9), disc(23.5, 22.5, 2), disc(11.5, 15.5, 1.4)), C.white, C.mist);
    },
  },

  // ---- heads: a face without eyes or a mouth; those are stitched on later
  {
    slot: 'head',
    name: 'Lilac Cat',
    draw: (p) => {
      p.solid(any(both(tri(4.8, 15, 7.2, 3.6, 14.5, 9.5), 16), ell(16, 19, 12.6, 11.2)), C.lilac, C.violet);
      p.over(both(tri(7.4, 11, 8.2, 6.6, 11.4, 9.4), 16), C.rose, C.plum);
    },
  },
  {
    slot: 'head',
    name: 'Horned Bean',
    draw: (p) => {
      p.solid(both(tri(4.6, 15.5, 12.5, 11, 7.4, 4), 16), C.white, C.mist, { by: [1.6, 0.4] });
      p.solid(ell(16, 20, 13.6, 10), C.leaf, C.pine);
    },
  },
  {
    slot: 'head',
    name: 'Snow Bunny',
    draw: (p) => {
      p.solid(both(ell(10.5, 9.8, 3.6, 8.2), 16), C.white, C.mist, { by: [1.6, 0.4] });
      p.over(both(ell(10.5, 10.4, 1.4, 5), 16), C.rose, C.rose);
      p.solid(ell(16, 21, 12.6, 9.6), C.white, C.mist);
    },
  },

  // ---- eyes: rows 8 to 20 of the head's grid
  {
    slot: 'eyes',
    name: 'Dot Eyes',
    draw: (p) => {
      p.flat(both(ell(10.5, 14.5, 1.9, 2.6), 16), C.ink);
      p.flat(any(box(9.4, 12.5, 10.5, 13.6), box(20.4, 12.5, 21.5, 13.6)), C.white);
    },
  },
  {
    slot: 'eyes',
    name: 'Big Shiny Eyes',
    draw: (p) => {
      p.solid(any(disc(10.2, 14.5, 4.7), disc(21.8, 14.5, 4.7)), C.white, C.mist, { by: [1.2, 1.4] });
      p.flat(any(disc(11, 15, 2.8), disc(22.6, 15, 2.8)), C.ocean);
      p.flat(any(disc(11.3, 15.3, 1.6), disc(22.9, 15.3, 1.6)), C.ink);
      p.flat(any(box(9, 12.4, 10.6, 14), box(20.6, 12.4, 22.2, 14)), C.white);
    },
  },
  {
    slot: 'eyes',
    name: 'One Big Eye',
    draw: (p) => {
      p.solid(ell(16, 14.3, 7.2, 5.8), C.white, C.mist, { by: [1.4, 1.6] });
      p.flat(disc(16.6, 14.7, 3.7), C.leaf);
      p.flat(disc(16.9, 15, 2), C.ink);
      p.flat(box(14.4, 11.6, 16.5, 13.6), C.white);
    },
  },

  // ---- mouths: rows 21 to 29 of the head's grid
  {
    slot: 'mouth',
    name: 'Little Smile',
    draw: (p) => {
      p.flat(all(disc(16, 19.2, 6.4), not(disc(16, 19.2, 5.1)), box(0, 22.4, 32, 30)), C.ink);
    },
  },
  {
    slot: 'mouth',
    name: 'Fang Grin',
    draw: (p) => {
      p.solid(all(ell(16, 22, 7.6, 6.2), box(0, 21.5, 32, 30)), C.plum, C.plum);
      p.flat(both(tri(10.4, 22.4, 13.8, 22.4, 12.1, 25.8), 16), C.white);
      p.flat(ell(16, 26.4, 3, 1.3), C.rose);
    },
  },
  {
    slot: 'mouth',
    name: 'Golden Beak',
    draw: (p) => {
      p.solid(tri(9.5, 21.6, 22.5, 21.6, 17, 29.4), C.gold, C.amber, { by: [2, 0.8] });
      p.flat(cap(12.5, 24.5, 19.5, 24.5, 0.5), C.rust);
    },
  },

  // ---- accessories: the top of a head is between rows 24 and 30 of the accessory's grid
  {
    slot: 'accessory',
    name: 'Gold Crown',
    draw: (p) => {
      p.solid(any(box(8, 23.5, 24, 29.5), tri(8, 24, 13, 24, 8.3, 16.3), tri(12, 24, 20, 24, 16, 14.3), tri(19, 24, 24, 24, 23.7, 16.3)), C.gold, C.amber, { by: [1.6, 1.2] });
      p.flat(disc(16, 26.5, 1.45), C.rose);
      p.flat(both(disc(11, 26.5, 1), 16), C.sky);
    },
  },
  {
    slot: 'accessory',
    name: 'Rose Bow',
    draw: (p) => {
      p.solid(both(tri(15.5, 25, 6.5, 19.5, 6.5, 30.3), 16), C.rose, C.plum, { by: [1.2, 1.6] });
      p.solid(disc(16, 25, 2.7), C.rose, C.plum, { by: [1, 1] });
    },
  },
  {
    slot: 'accessory',
    name: 'Wizard Hat',
    draw: (p) => {
      p.solid(tri(17.5, 5.6, 9.5, 27, 22.5, 27), C.violet, C.plum);
      p.over(box(0, 22.4, 32, 25), C.gold, C.amber);
      p.solid(ell(16, 27.4, 11.5, 2.6), C.violet, C.plum, { by: [0.6, 1.2] });
      p.flat(any(box(15.4, 13.4, 16.6, 16.6), box(14.4, 14.4, 17.6, 15.6)), C.gold);
    },
  },
];

type Stamp = [dx: number, dy: number, colour: number][];

/** A sparkle: a white centre with coloured arms. */
const sparkle = (arm: number, colour: number): Stamp => {
  const cells: Stamp = [[0, 0, C.white]];
  for (let d = 1; d <= arm; d++) cells.push([d, 0, colour], [-d, 0, colour], [0, d, colour], [0, -d, colour]);
  return cells;
};
/** A stamp from rows of text: '#' is the colour, '+' the highlight, '-' the shadow. */
const stamp = (rows: string[], colour: number, light: number, dark: number): Stamp =>
  rows.flatMap((row, y) => row.split('').flatMap((ch, x): Stamp => (ch === '#' ? [[x, y, colour]] : ch === '+' ? [[x, y, light]] : ch === '-' ? [[x, y, dark]] : [])));
const HEART = stamp(['.#.#.', '#+###', '####-', '.##-.', '..-..'], C.rose, C.white, C.plum);
const SMALL_HEART = stamp(['#.#', '###', '.#.'], C.rose, C.white, C.plum);
const BUBBLE = stamp(['.##.', '#+.#', '#..-', '.--.'], C.lilac, C.white, C.violet);
const SMALL_BUBBLE = stamp(['.#.', '#.-', '.-.'], C.lilac, C.white, C.violet);

/** Auras are painted cell by cell (each cell is 3 art pixels): a stamp goes down only where every cell of it is free. */
const aura = (n: number, mask: readonly boolean[], fn: (put: (cx: number, cy: number, cells: Stamp) => void) => void): Pixels => {
  const k = n / 32;
  const out = new Array<string>(n * n).fill('0');
  const inMask = (x: number, y: number) => x >= 0 && y >= 0 && x < n && y < n && !!mask[y * n + x];
  const taken = (x: number, y: number) => x >= 0 && y >= 0 && x < n && y < n && out[y * n + x] !== '0';
  fn((cx, cy, cells) => {
    const x0 = Math.round(cx * k);
    const y0 = Math.round(cy * k);
    if (!cells.every(([dx, dy]) => inMask(x0 + dx, y0 + dy))) return;
    // keep a cell of room around each stamp so they never touch
    if (cells.some(([dx, dy]) => [-1, 0, 1].some((ay) => [-1, 0, 1].some((ax) => taken(x0 + dx + ax, y0 + dy + ay))))) return;
    for (const [dx, dy, c] of cells) out[(y0 + dy) * n + x0 + dx] = charOf(c);
  });
  return out.join('');
};

const at = (cells: Stamp, spots: readonly (readonly [number, number])[]) => spots.map(([x, y]) => [x, y, cells] as const);
const DOT = (colour: number): Stamp => [[0, 0, colour]];

/** Stamps are tried in order; the free cells are a ring around the creature (top band, both sides, under the feet). */
const AURAS: { name: string; stamps: (readonly [x: number, y: number, cells: Stamp])[] }[] = [
  {
    name: 'Sky Sparkles',
    stamps: [
      ...at(sparkle(2, C.sky), [[4, 5], [28, 26], [13, 3], [3, 27]]),
      ...at(sparkle(1, C.sky), [[29, 9], [21, 30], [9, 9], [29, 17], [2, 16], [9, 29], [22, 4]]),
      ...at(DOT(C.sky), [[7, 2], [1, 10], [16, 6], [30, 3], [30, 22], [14, 30], [27, 30], [1, 23], [19, 1], [6, 24], [26, 12]]),
    ],
  },
  {
    name: 'Rose Hearts',
    stamps: [
      ...at(HEART, [[1, 1], [26, 25], [10, 1], [1, 25]]),
      ...at(SMALL_HEART, [[28, 6], [18, 29], [3, 8], [28, 15], [18, 3], [9, 28], [28, 21]]),
    ],
  },
  {
    name: 'Lilac Bubbles',
    stamps: [
      ...at(BUBBLE, [[1, 2], [27, 24], [11, 1], [27, 8], [2, 26]]),
      ...at(SMALL_BUBBLE, [[3, 8], [20, 29], [28, 16], [7, 1], [10, 29], [18, 4], [28, 2]]),
      ...at(DOT(C.lilac), [[7, 6], [30, 21], [15, 30], [25, 30], [1, 12], [17, 1], [7, 24], [26, 13]]),
    ],
  },
];

const BODY_NAMES: Record<BasePattern, string> = { plain: 'Sky Body', spotted: 'Ember Spots', striped: 'Rose Stripes', speckled: 'Gold Speckle' };

export const starterParts = (n: number): { slot: Slot; name: string; pixels: Pixels }[] => {
  const g = geometry(n);
  // the starter bodies: the code-drawn ones, on the body's own (double-size) grid
  const bodies = BASE_PATTERNS.map((pattern) => {
    const at = g.place.body;
    const p = painter(n, n, (x, y) => [(at.x + (x + 0.5) * at.scale) / g.k, (at.y + (y + 0.5) * at.scale) / g.k]);
    paintBase(p, pattern);
    let pixels = '';
    for (let i = 0; i < n * n; i++) pixels += charOf(p.px[i] ?? 0);
    return { slot: 'body' as const, name: BODY_NAMES[pattern], pixels };
  });
  const out = STARTERS.map(({ slot, name, draw }) => {
    const mask = g.masks[slot];
    const p = painter(n, n, (x, y) => [(x + 0.5) / g.k, (y + 0.5) / g.k], (i) => !!mask[i]);
    draw(p);
    let pixels = '';
    for (let i = 0; i < n * n; i++) pixels += charOf(p.px[i] ?? 0);
    return { slot, name, pixels };
  });
  for (const a of AURAS) out.push({ slot: 'aura', name: a.name, pixels: aura(n, g.masks.aura, (put) => a.stamps.forEach(([x, y, cells]) => put(x, y, cells))) });
  // a grid too small for a drawing still has to give a usable part
  return [...bodies, ...out].map((p) => (/[^0]/.test(p.pixels) ? p : { ...p, pixels: g.masks[p.slot].map((m) => (m ? charOf(C.ink) : '0')).join('') }));
};

/** Draws a part on any slot's grid, with shapes given in the creature's own design coordinates (0 to 96). */
export const drawPart = (spec: { x: number; y: number; w: number; h: number; scale: number; mask: string }, n: number, draw: (p: Painter) => void): Pixels => {
  const k = n / 32;
  const p = painter(spec.w, spec.h, (x, y) => [(spec.x + (x + 0.5) * spec.scale) / k, (spec.y + (y + 0.5) * spec.scale) / k], (i) => spec.mask[i] === '1');
  draw(p);
  let pixels = '';
  for (let i = 0; i < spec.w * spec.h; i++) pixels += charOf(p.px[i] ?? 0);
  return pixels;
};
