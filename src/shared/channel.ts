/*
 * Channels. The main show has eight fixed slots, the body first; a player channel is
 * defined by its pitch: a prompt and 3 to 7 parts, each with a name (what to draw), a box
 * placed and sized on the creature (where it goes, and how big it is), a layer (in front of or behind the body), in the
 * order they air. Everything that draws or checks a part goes through a SlotSpec, so the
 * main show and player channels share one renderer and one validator.
 */
import { basePixels, colourOf, coloursOf, drawingIssue, geometry, PALETTE_RGB, type BasePattern, type Pixels } from './art';
import { DRAW_ORDER, SLOTS } from './slots';

export const MAIN = 'main';
export const MIN_PARTS = 3;
export const MAX_PARTS = 7;
export const TITLE_MAX = 40;
export const PART_NAME_MAX = 16;

/** One part a channel's artists draw: its drawing grid is w x h, placed at (x, y) on the creature. */
export type SlotSpec = {
  key: string;
  name: string;
  x: number;
  y: number;
  w: number;
  h: number;
  scale: number;
  /** w*h chars, '1' where artists may paint. */
  mask: string;
  behind: boolean;
};

export type ChannelDef = {
  id: string;
  /** 1 for the main show, then 2, 3, … in the order player shows went on air. */
  number: number;
  title: string;
  author: string | null;
  parts: SlotSpec[];
};

const maskString = (m: readonly boolean[]) => m.map((b) => (b ? '1' : '0')).join('');

/** The main show: its eight fixed slots, the body first. */
export const mainDef = (n: number): ChannelDef => {
  const g = geometry(n);
  return {
    id: MAIN,
    number: 1,
    title: 'Stitchling',
    author: null,
    parts: SLOTS.map((slot) => ({
      key: slot,
      name: slot,
      x: g.place[slot].x,
      y: g.place[slot].y,
      w: n,
      h: n,
      scale: g.place[slot].scale,
      mask: maskString(g.masks[slot]),
      behind: slot === 'aura' || slot === 'tail',
    })),
  };
};

export const seasonDays = (def: ChannelDef) => def.parts.length + 1;
export const finaleDay = (def: ChannelDef) => def.parts.length + 1;
export const specFor = (def: ChannelDef, key: string) => def.parts.find((p) => p.key === key) ?? null;
export const partForDay = (def: ChannelDef, day: number) => def.parts[day - 1] ?? null;

/** Back-to-front order of part keys, with 'body' where the body goes (a drawn part on the main show, the code-drawn one on player shows). */
export const drawOrder = (def: ChannelDef): string[] => {
  if (def.id === MAIN) return [...DRAW_ORDER];
  return [...def.parts.filter((p) => p.behind).map((p) => p.key), 'body', ...def.parts.filter((p) => !p.behind).map((p) => p.key)];
};

/** Base + parts, back to front, on the size x size creature canvas: each cell is 0xRRGGBB, or -1 for nothing. */
export const compose = (def: ChannelDef, n: number, base: BasePattern, parts: Record<string, Pixels | undefined>): Int32Array => {
  const g = geometry(n);
  const size = g.size;
  const out = new Int32Array(size * size).fill(-1);
  for (const key of drawOrder(def)) {
    const spec = specFor(def, key);
    if (key === 'body' && !spec) {
      // a player show: the code-drawn body
      const body = basePixels(base, n);
      for (let i = 0; i < out.length; i++) if (body[i]) out[i] = PALETTE_RGB[body[i]!] ?? -1;
      continue;
    }
    const px = parts[key];
    if (!spec || !px) continue;
    // Once a head is stitched on, it replaces whatever head the body came with.
    const skip = key === 'body' && parts.head ? g.plainHead : null;
    const colours = coloursOf(px);
    for (let gy = 0; gy < spec.h; gy++)
      for (let gx = 0; gx < spec.w; gx++) {
        const rgb = colours[colourOf(px, gy * spec.w + gx)];
        if (rgb === undefined || rgb < 0 || Number.isNaN(rgb)) continue;
        for (let dy = 0; dy < spec.scale; dy++)
          for (let dx = 0; dx < spec.scale; dx++) {
            const x = spec.x + gx * spec.scale + dx;
            const y = spec.y + gy * spec.scale + dy;
            if (x >= 0 && y >= 0 && x < size && y < size && !skip?.[y * size + x]) out[y * size + x] = rgb;
          }
      }
  }
  return out;
};

/** A part's paintable zone on the creature canvas (for the "goes here" outline). */
export const zoneOf = (spec: SlotSpec, size: number): boolean[] => {
  const zone = new Array<boolean>(size * size).fill(false);
  for (let gy = 0; gy < spec.h; gy++)
    for (let gx = 0; gx < spec.w; gx++) {
      if (spec.mask[gy * spec.w + gx] !== '1') continue;
      for (let dy = 0; dy < spec.scale; dy++)
        for (let dx = 0; dx < spec.scale; dx++) {
          const x = spec.x + gx * spec.scale + dx;
          const y = spec.y + gy * spec.scale + dy;
          if (x < size && y < size) zone[y * size + x] = true;
        }
    }
  return zone;
};

export const emptyFor = (spec: SlotSpec): Pixels => '0'.repeat(spec.w * spec.h);
export const maskOf = (spec: SlotSpec): boolean[] => spec.mask.split('').map((c) => c === '1');

/** Why a drawing doesn't fit a part, or null if it does. */
export const drawingProblem = (pixels: unknown, spec: SlotSpec): string | null => drawingIssue(pixels, spec.w * spec.h, (i) => spec.mask[i] === '1', 'That drawing is the wrong size');

/**
 * One part of a pitch: its box has its top-left corner at (x, y) on the creature canvas and
 * is w x h canvas pixels (one drawing grid square, n x n, if not given).
 */
export type PitchPart = { name: string; x: number; y: number; w?: number; h?: number; behind: boolean };
/** The smallest side a part's box may have, in canvas pixels. */
export const minBox = (n: number) => Math.max(4, n >> 2);
export type Pitch = { title: string; parts: PitchPart[] };

/**
 * Turns a pitch into slot specs, or says what's wrong. Every part gets a box of its own,
 * placed and sized by the pitcher; artists may paint anywhere in it. A box up to one and a
 * half grids across is drawn at the creature's own pixel size; a bigger one at double size,
 * so it stays paintable on a phone.
 */
export const specsFromPitch = (pitch: unknown, n: number): { specs: SlotSpec[]; title: string } | { error: string } => {
  const size = geometry(n).size;
  if (typeof pitch !== 'object' || pitch === null) return { error: 'Pitch a show first' };
  const rawTitle: unknown = Reflect.get(pitch, 'title');
  const title = typeof rawTitle === 'string' ? rawTitle.replace(/\s+/g, ' ').trim().slice(0, TITLE_MAX) : '';
  if (!title) return { error: 'Say what creature it is' };
  const parts: unknown = Reflect.get(pitch, 'parts');
  if (!Array.isArray(parts) || parts.length < MIN_PARTS || parts.length > MAX_PARTS) return { error: `A show has ${MIN_PARTS} to ${MAX_PARTS} parts` };
  const specs: SlotSpec[] = [];
  for (const [i, p] of parts.entries()) {
    const field = (k: string): unknown => (typeof p === 'object' && p !== null ? Reflect.get(p, k) : null);
    const rawName = field('name');
    const name = typeof rawName === 'string' ? rawName.replace(/\s+/g, ' ').trim().slice(0, PART_NAME_MAX) : '';
    if (!name) return { error: `Part ${i + 1} needs a name` };
    const x = field('x');
    const y = field('y');
    const side = (v: unknown): number | null => (v === undefined || v === null ? n : typeof v === 'number' && Number.isInteger(v) && v >= minBox(n) && v <= size ? v : null);
    const bw = side(field('w'));
    const bh = side(field('h'));
    if (bw === null || bh === null) return { error: `The ${name} is too small or too big` };
    const inside = (v: unknown, box: number): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= size - box;
    if (!inside(x, bw) || !inside(y, bh)) return { error: `Tap where the ${name} goes` };
    const scale = Math.max(bw, bh) > n * 1.5 ? 2 : 1;
    const w = Math.ceil(bw / scale);
    const h = Math.ceil(bh / scale);
    specs.push({ key: `p${i + 1}`, name, x, y, w, h, scale, mask: '1'.repeat(w * h), behind: field('behind') === true });
  }
  return { specs, title };
};

/** Lab target for a channel day: the part being cast, else the next part. */
export const nextPart = (def: ChannelDef, day: number, casting: boolean): SlotSpec | null =>
  casting ? partForDay(def, day) : partForDay(def, day + 1);

export const isChannelDef = (v: unknown): v is ChannelDef =>
  typeof v === 'object' && v !== null && typeof Reflect.get(v, 'id') === 'string' && Array.isArray(Reflect.get(v, 'parts'));
