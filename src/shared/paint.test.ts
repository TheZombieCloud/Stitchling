import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cellsOf, COLOURS, coloursOf, emptyPixels, geometry, MAX_OWN_COLOURS, ownColours, pixelProblem, withColours } from './art.ts';
import { brushCells, colourAt, fillAt, indexFor, lineCells, PALETTE_HEX, paintCells, tidy } from './paint.ts';
import { compose, mainDef } from './channel.ts';

const n = 16;
const all = new Array<boolean>(n * n).fill(true);

test('brush sizes cover 1, 4 and 9 cells', () => {
  assert.equal(brushCells(n, 5, 5, 1).length, 1);
  assert.equal(brushCells(n, 5, 5, 2).length, 4);
  assert.equal(brushCells(n, 5, 5, 3).length, 9);
  assert.equal(brushCells(n, 0, 0, 3).length, 4, 'clipped at the edge');
});

test('a fast drag leaves no gaps', () => {
  const cells = lineCells({ x: 0, y: 0 }, { x: 7, y: 3 });
  assert.equal(cells.length, 8);
  for (let i = 1; i < cells.length; i++) assert.ok(Math.abs(cells[i]!.x - cells[i - 1]!.x) <= 1 && Math.abs(cells[i]!.y - cells[i - 1]!.y) <= 1);
});

test('mirror paints both sides', () => {
  const p = paintCells(emptyPixels(n), n, [{ x: 2, y: 4 }], 3, all, true);
  assert.equal(colourAt(p, n, { x: 2, y: 4 }), 3);
  assert.equal(colourAt(p, n, { x: 13, y: 4 }), 3);
});

test('fill floods one connected area and stops at other colours', () => {
  let p = paintCells(emptyPixels(n), n, Array.from({ length: n }, (_, y) => ({ x: 8, y })), 1, all, false);
  p = fillAt(p, n, { x: 0, y: 0 }, 4, all, false);
  assert.equal(colourAt(p, n, { x: 7, y: 15 }), 4);
  assert.equal(colourAt(p, n, { x: 9, y: 0 }), 0, 'the wall stops it');
});

test('no tool paints outside the slot shape, so drawings stay valid', () => {
  const mask = geometry(n).masks.eyes;
  let p = emptyPixels(n);
  for (let y = 0; y < n; y++) p = paintCells(p, n, brushCells(n, 8, y, 3), 2, mask, true);
  p = fillAt(p, n, { x: 1, y: 6 }, 5, mask, true);
  assert.equal(pixelProblem(p, n, 'eyes'), null);
});

test('any colour: a drawing lists its own colours after its cells', () => {
  const mask = geometry(n).masks.eyes;
  const at = mask.indexOf(true);
  // a palette colour needs no list
  const sky = indexFor(emptyPixels(n), PALETTE_HEX[3]!)!;
  assert.equal(sky.index, 3);
  assert.equal(sky.pixels, emptyPixels(n));
  // a new colour is added once and reused
  const first = indexFor(emptyPixels(n), 'ff8800')!;
  assert.equal(first.index, COLOURS);
  assert.deepEqual(ownColours(first.pixels), ['ff8800']);
  let p = paintCells(first.pixels, n, [{ x: at % n, y: Math.floor(at / n) }], first.index, mask, false);
  assert.equal(indexFor(p, 'ff8800')!.index, COLOURS, 'the same colour keeps its place');
  const second = indexFor(p, '12ab34')!;
  assert.equal(second.index, COLOURS + 1);
  p = second.pixels;
  assert.equal(coloursOf(p)[colourAt(p, n, { x: at % n, y: Math.floor(at / n) })], 0xff8800, 'the cell reads back as the colour');
  assert.equal(pixelProblem(p, n, 'eyes'), null, 'the server accepts it');
  // the unused colour is dropped before sending
  assert.deepEqual(ownColours(tidy(p)), ['ff8800']);
  assert.equal(cellsOf(tidy(p)).length, n * n);
  // erasing the last use drops the colour and the list
  const erased = paintCells(p, n, [{ x: at % n, y: Math.floor(at / n) }], 0, mask, false);
  assert.equal(tidy(erased), emptyPixels(n));
});

test('any colour: renumbering keeps every cell its colour', () => {
  const mask = geometry(n).masks.eyes;
  const cellsIn = mask.map((m, i) => (m ? i : -1)).filter((i) => i >= 0);
  let p = emptyPixels(n);
  for (const [k, hex] of ['aa0000', '00bb00', '0000cc'].entries()) {
    const ink = indexFor(p, hex)!;
    p = paintCells(ink.pixels, n, [{ x: cellsIn[k]! % n, y: Math.floor(cellsIn[k]! / n) }], ink.index, mask, false);
  }
  // erase the first colour's only cell: the other two move down a place but look the same
  p = paintCells(p, n, [{ x: cellsIn[0]! % n, y: Math.floor(cellsIn[0]! / n) }], 0, mask, false);
  const t = tidy(p);
  assert.deepEqual(ownColours(t), ['00bb00', '0000cc']);
  assert.equal(coloursOf(t)[colourAt(t, n, { x: cellsIn[1]! % n, y: Math.floor(cellsIn[1]! / n) })], 0x00bb00);
  assert.equal(coloursOf(t)[colourAt(t, n, { x: cellsIn[2]! % n, y: Math.floor(cellsIn[2]! / n) })], 0x0000cc);
});

test('any colour: what the server refuses', () => {
  const mask = geometry(n).masks.eyes;
  const draw = (ch: string) => mask.map((m) => (m ? ch : '0')).join('');
  const own = (k: number) => Array.from({ length: k }, (_, i) => i.toString(16).padStart(6, '0'));
  assert.equal(pixelProblem(withColours(draw('h'), ['ff8800']), n, 'eyes'), null, 'index 17 with one listed colour');
  assert.match(pixelProblem(withColours(draw('i'), ['ff8800']), n, 'eyes') ?? '', /colours/, 'index 18 with only one listed colour');
  assert.match(pixelProblem(withColours(draw('h'), ['FF8800']), n, 'eyes') ?? '', /hex/, 'upper case is not the stored form');
  assert.match(pixelProblem(withColours(draw('h'), ['red']), n, 'eyes') ?? '', /hex/);
  assert.match(pixelProblem(withColours(draw('h'), ['ff8800;x']), n, 'eyes') ?? '', /hex/);
  assert.equal(pixelProblem(withColours(draw('h'), own(MAX_OWN_COLOURS)), n, 'eyes'), null, 'the most colours a drawing may list');
  assert.match(pixelProblem(withColours(draw('h'), own(MAX_OWN_COLOURS + 1)), n, 'eyes') ?? '', /up to/);
  assert.equal(indexFor(withColours(draw('h'), own(MAX_OWN_COLOURS)), 'abcdef')?.index, COLOURS + 1, 'a full list makes room by dropping unused colours');
});

test('any colour: the creature is drawn with it', () => {
  const def = mainDef(n);
  const eyes = def.parts.find((s) => s.key === 'eyes')!;
  const mask = geometry(n).masks.eyes;
  const pixels = withColours(mask.map((m) => (m ? 'h' : '0')).join(''), ['ff8800']);
  const out = compose(def, n, 'plain', { eyes: pixels });
  const i = mask.indexOf(true);
  const size = geometry(n).size;
  assert.equal(out[(eyes.y + Math.floor(i / n)) * size + eyes.x + (i % n)], 0xff8800);
});
