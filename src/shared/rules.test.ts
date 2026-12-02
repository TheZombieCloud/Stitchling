import { test } from 'node:test';
import assert from 'node:assert/strict';
import { configProblems, parseConfig, RAW_CONFIG, TODO_SET } from './config.ts';
import { charOf, colourOf, COLOURS, geometry, pixelProblem } from './art.ts';
import { starterParts } from './starter.ts';
import { nextStreak, shouldRetire } from './rules.ts';
import { labTarget, SEASON_DAYS, SLOTS } from './slots.ts';

test('config: TODO_SET fails loudly', () => {
  assert.ok(configProblems({ ...RAW_CONFIG, VOTE_COOLDOWN_MINUTES: TODO_SET }).some((p) => p.includes('VOTE_COOLDOWN_MINUTES')));
  assert.throws(() => parseConfig({ ...RAW_CONFIG, VOTE_COOLDOWN_MINUTES: TODO_SET }), /not set/);
});

test('season shape and Lab targets', () => {
  assert.equal(SEASON_DAYS, 9);
  assert.deepEqual(labTarget(1, 1), { season: 1, slot: 'tail' });
  assert.deepEqual(labTarget(1, 6), { season: 1, slot: 'accessory' });
  assert.deepEqual(labTarget(1, 7), { season: 1, slot: 'aura' });
  assert.deepEqual(labTarget(1, 8), { season: 2, slot: 'body' });
  assert.deepEqual(labTarget(1, 9), { season: 2, slot: 'body' });
});

test('streaks', () => {
  assert.equal(nextStreak(3, 9, 10), 4);
  assert.equal(nextStreak(3, 10, 10), 3);
  assert.equal(nextStreak(3, 7, 10), 1);
});

test('library retirement', () => {
  assert.equal(shouldRetire({ id: 'x', wins: 9, matchups: 10, retired: false }, 0.8, 10), true);
  assert.equal(shouldRetire({ id: 'x', wins: 9, matchups: 9, retired: false }, 0.8, 10), false);
});

test('masks: drawings stay inside, aura never covers other zones, starter parts are valid', () => {
  for (const n of [12, 16, 24, 32, 48]) {
    const g = geometry(n);
    for (const slot of SLOTS) assert.ok(g.masks[slot].some(Boolean), `${slot} has a paintable area at ${n}`);
    const lib = starterParts(n);
    for (const p of lib) assert.equal(pixelProblem(p.pixels, n, p.slot), null, `${p.name} at ${n}`);
    for (const slot of SLOTS) assert.ok(lib.filter((p) => p.slot === slot).length >= 2, `at least two starter parts for the ${slot} at ${n}`);
  }
  assert.match(pixelProblem('1'.repeat(256), 16, 'eyes') ?? '', /inside/);
});

test('drawings store one character per cell for every palette colour', () => {
  for (let c = 0; c < COLOURS; c++) assert.equal(colourOf(charOf(c), 0), c);
  const eyes = geometry(16).masks.eyes;
  const draw = (ch: string) => eyes.map((m) => (m ? ch : '0')).join('');
  assert.equal(pixelProblem(draw(charOf(COLOURS - 1)), 16, 'eyes'), null, 'the last palette colour is allowed');
  assert.match(pixelProblem(draw(charOf(COLOURS)), 16, 'eyes') ?? '', /palette/, 'one past the palette, with no colour of its own listed, is not');
  assert.match(pixelProblem(draw('G'), 16, 'eyes') ?? '', /palette/);
  assert.match(pixelProblem(draw('#'), 16, 'eyes') ?? '', /palette/, 'not a cell character at all');
});
