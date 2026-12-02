import { useEffect, useMemo, useRef, useState } from 'react';
import type { CreatureMap, PartView } from '../shared/api';
import { colourOf, coloursOf, cssOf, geometry, tintOf, type BasePattern, type Tint } from '../shared/art';
import { compose, specFor, zoneOf, type ChannelDef, type SlotSpec } from '../shared/channel';

/*
 * The one renderer for every creature and part: daily post, closed post, finale, timelapse,
 * Hall and Lab, for the main show and for player channels. Pixels are drawn as solid squares
 * at a whole-number scale, so nothing is ever smoothed.
 */

export type Parts = Record<string, string | undefined>;

/** slot key -> pixels for the parts in a creature map. */
export const partsOf = (creature: CreatureMap, parts: Record<string, PartView>): Parts => {
  const out: Parts = {};
  for (const id of Object.values(creature)) {
    const p = parts[id];
    if (p) out[p.slot] = p.pixels;
  }
  return out;
};

const draw = (canvas: HTMLCanvasElement, w: number, h: number, scale: number, px: ArrayLike<number>, tint: Tint) => {
  canvas.width = w * scale;
  canvas.height = h * scale;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  // px holds colours (0xRRGGBB, -1 for nothing); runs of one colour share a fillStyle
  let last = -2;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const v = px[y * w + x] ?? -1;
      if (v < 0) continue;
      if (v !== last) {
        ctx.fillStyle = cssOf(tintOf(v, tint));
        last = v;
      }
      ctx.fillRect(x * scale, y * scale, scale, scale);
    }
  return ctx;
};

/** Dashed outline around a zone (true cells) on a w-wide grid. */
export const outline = (ctx: CanvasRenderingContext2D, zone: boolean[], w: number, scale: number, colour: string) => {
  const h = zone.length / w;
  const at = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h && zone[y * w + x];
  ctx.strokeStyle = colour;
  ctx.lineWidth = Math.max(1, Math.floor(scale / 2));
  ctx.setLineDash([scale, scale]);
  const seg = (x0: number, y0: number, x1: number, y1: number) => {
    ctx.moveTo(x0 * scale, y0 * scale);
    ctx.lineTo(x1 * scale, y1 * scale);
  };
  ctx.beginPath();
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      if (!at(x, y)) continue;
      if (!at(x, y - 1)) seg(x, y, x + 1, y);
      if (!at(x, y + 1)) seg(x, y + 1, x + 1, y + 1);
      if (!at(x - 1, y)) seg(x, y, x, y + 1);
      if (!at(x + 1, y)) seg(x + 1, y, x + 1, y + 1);
    }
  ctx.stroke();
  ctx.setLineDash([]);
};

export const Creature = ({
  def,
  n,
  base,
  parts,
  size,
  outlineSlot,
  tint = 'none',
}: {
  def: ChannelDef;
  n: number;
  base: BasePattern;
  parts: Parts;
  /** CSS pixels; rounded down to a whole-number scale. */
  size: number;
  outlineSlot?: string | null;
  tint?: Tint;
}) => {
  const ref = useRef<HTMLCanvasElement>(null);
  const key = JSON.stringify(parts);
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const g = geometry(n);
    const scale = Math.max(1, Math.floor((size * (window.devicePixelRatio || 1)) / g.size));
    const ctx = draw(c, g.size, g.size, scale, compose(def, n, base, parts), tint);
    const spec = outlineSlot ? specFor(def, outlineSlot) : null;
    if (ctx && spec) outline(ctx, zoneOf(spec, g.size), g.size, scale, '#ffcf2e');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [def, n, base, key, size, outlineSlot, tint]);
  // Shown at a whole number of screen pixels per art pixel wherever that fits in `size`.
  const g = geometry(n);
  const dpr = window.devicePixelRatio || 1;
  const exact = (g.size * Math.max(1, Math.floor((size * dpr) / g.size))) / dpr;
  const css = exact <= size ? exact : size;
  return <canvas ref={ref} className="px creature" style={{ width: css, height: css }} aria-label="The creature" role="img" />;
};

/**
 * A single part on its own, as big as fits in `size`. It shows the part's whole paintable
 * shape (faintly), or with `tight` just the painted cells, for small thumbnails.
 */
export const PartPreview = ({ spec, part, size, tight = false }: { spec: SlotSpec | null; part: PartView; size: number; tight?: boolean }) => {
  const ref = useRef<HTMLCanvasElement>(null);
  const w = spec?.w ?? Math.round(Math.sqrt(part.pixels.length));
  const h = spec?.h ?? w;
  const mask = spec?.mask;
  const view = useMemo(() => {
    let x0 = w, y0 = h, x1 = -1, y1 = -1;
    for (let i = 0; i < w * h; i++) {
      if (!(tight ? colourOf(part.pixels, i) > 0 : !mask || mask[i] === '1')) continue;
      x0 = Math.min(x0, i % w);
      y0 = Math.min(y0, Math.floor(i / w));
      x1 = Math.max(x1, i % w);
      y1 = Math.max(y1, Math.floor(i / w));
    }
    return x1 < 0 ? { x0: 0, y0: 0, vw: w, vh: h } : { x0, y0, vw: x1 - x0 + 1, vh: y1 - y0 + 1 };
  }, [w, h, mask, part.pixels, tight]);
  const { x0, y0, vw, vh } = view;
  const dpr = window.devicePixelRatio || 1;
  // screen pixels per cell
  const cell = Math.max(1, Math.floor((size * dpr) / Math.max(vw, vh)));
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    c.width = vw * cell;
    c.height = vh * cell;
    const ctx = c.getContext('2d');
    if (!ctx) return;
    const colours = coloursOf(part.pixels);
    for (let y = 0; y < vh; y++)
      for (let x = 0; x < vw; x++) {
        const i = (y0 + y) * w + x0 + x;
        const v = colours[colourOf(part.pixels, i)];
        const col = v !== undefined && v >= 0 ? cssOf(v) : !tight && (!mask || mask[i] === '1') ? '#3d3663' : null;
        if (!col) continue;
        ctx.fillStyle = col;
        ctx.fillRect(x * cell, y * cell, cell, cell);
      }
  }, [w, x0, y0, vw, vh, cell, mask, part.pixels, tight]);
  return <canvas ref={ref} className="px" style={{ width: (vw * cell) / dpr, height: (vh * cell) / dpr }} aria-label={part.name} role="img" />;
};

/** Plays the season's snapshots in order, on a loop. */
export const Timelapse = ({
  def,
  n,
  base,
  frames,
  parts,
  size,
  tint = 'none',
}: {
  def: ChannelDef;
  n: number;
  base: BasePattern;
  frames: CreatureMap[];
  parts: Record<string, PartView>;
  size: number;
  tint?: Tint;
}) => {
  const i = useTick(frames.length + 1, 700);
  const shown = i === 0 ? {} : partsOf(frames[i - 1] ?? {}, parts);
  return <Creature def={def} n={n} base={base} parts={shown} size={size} tint={tint} />;
};

/** Counts 0..count-1 on a loop, starting on the last frame (the finished creature). */
const useTick = (count: number, ms: number): number => {
  const [i, setI] = useState(count - 1);
  useEffect(() => {
    if (count <= 1) return;
    const t = setInterval(() => setI((x) => (x + 1) % count), ms);
    return () => clearInterval(t);
  }, [count, ms]);
  return i;
};
