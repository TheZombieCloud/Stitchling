// Contact sheets of the creature art, straight from src/shared (no browser, no build):
//   npm run art
// Writes recordings/art/*.png: the base bodies, every starter part on the creature, a season
// building up day by day, and where each slot's drawing goes.
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { crc32, deflateSync } from 'node:zlib';
import { BASE_PATTERNS, geometry, tintOf, type BasePattern, type Tint } from '../src/shared/art';
import { compose, mainDef, zoneOf } from '../src/shared/channel';
import { SLOTS, type Slot } from '../src/shared/slots';
import { starterParts } from '../src/shared/starter';

const N = Number(process.argv[2] ?? 32);
const out = join(dirname(fileURLToPath(import.meta.url)), '..', 'recordings', 'art');
mkdirSync(out, { recursive: true });

const rgb = (hex: string): [number, number, number] => [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)];
const STAGE = rgb('#221a4a');
const ZONE = rgb('#ffcf2e');

const png = (w: number, h: number, data: Uint8Array): Buffer => {
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (w * 3 + 1)] = 0;
    data.subarray(y * w * 3, (y + 1) * w * 3).forEach((v, i) => (raw[y * (w * 3 + 1) + 1 + i] = v));
  }
  const chunk = (type: string, body: Buffer) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(body.length);
    const td = Buffer.concat([Buffer.from(type), body]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(td) >>> 0);
    return Buffer.concat([len, td, crc]);
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(w, 0);
  head.writeUInt32BE(h, 4);
  head[8] = 8;
  head[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
};

type Tile = { px: Int32Array; zone?: boolean[]; tint?: Tint };

const sheet = (name: string, tiles: Tile[], cols: number, scale: number) => {
  const size = geometry(N).size;
  const gap = 4;
  const rows = Math.ceil(tiles.length / cols);
  const w = cols * (size * scale + gap) + gap;
  const h = rows * (size * scale + gap) + gap;
  const data = new Uint8Array(w * h * 3);
  for (let i = 0; i < w * h; i++) data.set([10, 8, 22], i * 3);
  tiles.forEach((t, k) => {
    const ox = gap + (k % cols) * (size * scale + gap);
    const oy = gap + Math.floor(k / cols) * (size * scale + gap);
    for (let y = 0; y < size; y++)
      for (let x = 0; x < size; x++) {
        const v = tintOf(t.px[y * size + x] ?? -1, t.tint ?? 'none');
        const hex = v >= 0;
        let c: [number, number, number] = hex ? [v >> 16, (v >> 8) & 255, v & 255] : STAGE;
        if (!hex && t.zone?.[y * size + x]) c = [STAGE[0] + 40, STAGE[1] + 34, STAGE[2] + 30];
        const edge = t.zone?.[y * size + x] && (!t.zone[y * size + x - 1] || !t.zone[y * size + x + 1] || !t.zone[(y - 1) * size + x] || !t.zone[(y + 1) * size + x]);
        for (let dy = 0; dy < scale; dy++)
          for (let dx = 0; dx < scale; dx++) data.set(edge && !hex && (dx + dy) % 2 === 0 ? ZONE : c, ((oy + y * scale + dy) * w + ox + x * scale + dx) * 3);
      }
  });
  writeFileSync(join(out, `${name}.png`), png(w, h, data));
  console.log(`${name}.png ${w}x${h}`);
};

const def = mainDef(N);
const size = geometry(N).size;
const lib = starterParts(N);
const pick = (slot: Slot, k: number) => {
  const of = lib.filter((p) => p.slot === slot);
  return of[k % of.length]?.pixels;
};
const build = (base: BasePattern, k: number, days: number): Int32Array => compose(def, N, base, Object.fromEntries(SLOTS.slice(0, days).map((s) => [s, pick(s, k)])));

sheet('bases', BASE_PATTERNS.map((_, k) => ({ px: compose(def, N, 'plain', { body: pick('body', k) }) })), 4, 4);
sheet(
  'zones',
  SLOTS.map((s) => ({ px: compose(def, N, 'plain', { body: pick('body', 0) }), zone: zoneOf(def.parts.find((p) => p.key === s)!, size) })),
  4,
  3
);
for (let k = 0; k < 3; k++)
  sheet(
    `season-${k + 1}`,
    Array.from({ length: 8 }, (_, d) => ({ px: build(BASE_PATTERNS[(k + 1) % 4]!, k + 1, d + 1) })),
    4,
    3
  );
sheet(
  'parts',
  lib.map((p) => ({ px: compose(def, N, 'plain', { body: pick('body', 0), [p.slot]: p.pixels }) })),
  6,
  3
);
sheet('hall', (['none', 'gold', 'stone'] as const).map((tint) => ({ px: build('spotted', 0, 7), tint })), 3, 4);
