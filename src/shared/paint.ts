/*
 * Lab drawing tools, as pure functions on a drawing (one palette character per cell). Every tool only
 * ever changes cells inside the slot's mask, so a drawing stays valid for the server check.
 */
import { cellsOf, charOf, colourOf, COLOURS, hexOf, MAX_OWN_COLOURS, ownColours, PALETTE_RGB, withColours, type Pixels } from './art';

export type Cell = { x: number; y: number };

/** Cells covered by a square brush of `size` (1, 2 or 3) at (x, y). */
export const brushCells = (n: number, x: number, y: number, size: number): Cell[] => {
  const out: Cell[] = [];
  const from = -Math.floor((size - 1) / 2);
  for (let dy = from; dy < from + size; dy++)
    for (let dx = from; dx < from + size; dx++) {
      const cx = x + dx;
      const cy = y + dy;
      if (cx >= 0 && cy >= 0 && cx < n && cy < n) out.push({ x: cx, y: cy });
    }
  return out;
};

/** Every cell on the straight line between two cells (Bresenham), so fast drags leave no gaps. */
export const lineCells = (a: Cell, b: Cell): Cell[] => {
  const out: Cell[] = [];
  let { x, y } = a;
  const dx = Math.abs(b.x - x);
  const dy = -Math.abs(b.y - y);
  const sx = x < b.x ? 1 : -1;
  const sy = y < b.y ? 1 : -1;
  let err = dx + dy;
  for (;;) {
    out.push({ x, y });
    if (x === b.x && y === b.y) return out;
    const e2 = 2 * err;
    if (e2 >= dy) {
      err += dy;
      x += sx;
    }
    if (e2 <= dx) {
      err += dx;
      y += sy;
    }
  }
};

/** Paints cells (and their mirror image across the vertical centre line, if `mirror`). */
export const paintCells = (pixels: Pixels, n: number, cells: Cell[], colour: number, mask: readonly boolean[], mirror: boolean): Pixels => {
  const out = pixels.split('');
  const c = charOf(colour);
  const put = (x: number, y: number) => {
    const i = y * n + x;
    if (mask[i]) out[i] = c;
  };
  for (const { x, y } of cells) {
    put(x, y);
    if (mirror) put(n - 1 - x, y);
  }
  return out.join('');
};

/** Flood fill: the connected area of the clicked colour, inside the mask (and mirrored, if `mirror`). `n` is the row width. */
export const fillAt = (pixels: Pixels, n: number, at: Cell, colour: number, mask: readonly boolean[], mirror: boolean): Pixels => {
  const out = pixels.split('');
  const fill = (sx: number, sy: number) => {
    const start = sy * n + sx;
    if (!mask[start]) return;
    const from = out[start];
    const to = charOf(colour);
    if (from === to) return;
    const stack = [start];
    while (stack.length) {
      const i = stack.pop()!;
      if (!mask[i] || out[i] !== from) continue;
      out[i] = to;
      const x = i % n;
      if (x > 0) stack.push(i - 1);
      if (x < n - 1) stack.push(i + 1);
      if (i >= n) stack.push(i - n);
      if (i < out.length - n) stack.push(i + n);
    }
  };
  fill(at.x, at.y);
  if (mirror) fill(n - 1 - at.x, at.y);
  return out.join('');
};

/** The colour at a cell (for the picker). */
export const colourAt = (pixels: Pixels, n: number, at: Cell): number => colourOf(pixels, at.y * n + at.x);

/** The palette as 'rrggbb' (index 0, empty, is ''). */
export const PALETTE_HEX: readonly string[] = PALETTE_RGB.map((v) => (v < 0 ? '' : hexOf(v)));

/** Drops the drawing's own colours that no cell uses any more, and renumbers the rest. */
export const tidy = (pixels: Pixels): Pixels => {
  const cells = cellsOf(pixels);
  const own = ownColours(pixels);
  if (!own.length) return cells;
  const used = new Set<number>();
  for (let i = 0; i < cells.length; i++) {
    const c = colourOf(cells, i);
    if (c >= COLOURS) used.add(c);
  }
  if (used.size === own.length) return pixels;
  const renumber = new Map<number, number>();
  const keep: string[] = [];
  own.forEach((hex, k) => {
    if (!used.has(COLOURS + k)) return;
    renumber.set(COLOURS + k, COLOURS + keep.length);
    keep.push(hex);
  });
  let out = '';
  for (let i = 0; i < cells.length; i++) {
    const c = colourOf(cells, i);
    out += c >= COLOURS ? charOf(renumber.get(c) ?? 0) : cells[i];
  }
  return withColours(out, keep);
};

/**
 * The cell value for a colour ('rrggbb') in a drawing: a palette colour's index, or one of
 * the drawing's own colours, added to its list if it is new. null when the drawing has no
 * room for another colour.
 */
export const indexFor = (pixels: Pixels, hex: string): { pixels: Pixels; index: number } | null => {
  const fixed = PALETTE_HEX.indexOf(hex);
  if (fixed > 0) return { pixels, index: fixed };
  let own = ownColours(pixels);
  const at = own.indexOf(hex);
  if (at >= 0) return { pixels, index: COLOURS + at };
  if (own.length >= MAX_OWN_COLOURS) {
    pixels = tidy(pixels);
    own = ownColours(pixels);
    if (own.length >= MAX_OWN_COLOURS) return null;
  }
  return { pixels: withColours(cellsOf(pixels), [...own, hex]), index: COLOURS + own.length };
};
