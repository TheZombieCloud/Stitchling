import { test } from 'node:test';
import assert from 'node:assert/strict';
import { configProblems, parseConfig, RAW_CONFIG, TODO_SET } from './config.ts';
import { charOf, colourOf, COLOURS, geometry, pixelProblem } from './art.ts';
import { starterParts } from './starter.ts';
import { nextStreak, shouldRetire, dayFlair, drawingFlair, FLAIR_RANKS, flairLook, isOurFlair, POST_FLAIR, tidyName } from './rules.ts';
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

test('flair: short, and louder the longer a player has been voting', () => {
  assert.deepEqual(flairLook(1, 1, 0, 0), { text: 'Thread 🔥1', backgroundColor: '#d5d9df', textColor: 'dark' });
  assert.equal(flairLook(2, 0, 0, 0).text, 'Thread', 'a lapsed streak and no wins leave just the rank');
  assert.equal(flairLook(3, 3, 0, 0).text, 'Stitcher 🔥3');
  assert.equal(flairLook(9, 7, 2, 1).text, 'Tailor 🔥7 🏆2 ⭐1');
  assert.equal(flairLook(14, 0, 5, 0).text, 'Weaver 🏆5');
  assert.deepEqual(flairLook(45, 30, 4, 2), { text: 'Legend 🔥30 🏆4 ⭐2', backgroundColor: '#ffcf2e', textColor: 'dark' });
});

test('the game recognises its own flair, old format and new, and nobody else’s', () => {
  for (const ours of ['Stitchling · 0 badges · 3-day streak · 0 wins', 'Thread', 'Thread 🔥1', 'Legend 🔥30 🏆4 ⭐2']) assert.ok(isOurFlair(ours), ours);
  for (const theirs of ['', 'Mod', 'Threadbare', 'Tailored suits', 'pixel artist']) assert.ok(!isOurFlair(theirs), theirs);
});

test('a suggested name is tidied, and anything that isn’t a name is refused', () => {
  assert.equal(tidyName('  Sir   Wobbles '), 'Sir Wobbles');
  assert.equal(tidyName("O'Malley-3"), "O'Malley-3");
  for (const bad of ['', 'x', 'a'.repeat(21), '<b>hi</b>', 'u/someone', ' . ', 42, null]) assert.equal(tidyName(bad), '', String(bad));
});

test('post flair text', () => {
  assert.deepEqual(dayFlair(1, 4, 'head', false, false), { kind: 'live', text: 'Day 4 · Head' });
  assert.deepEqual(dayFlair(1, 9, null, false, false), { kind: 'finale', text: 'Finale' });
  assert.deepEqual(dayFlair(2, 3, 'fins', true, false), { kind: 'wanted', text: 'CH 2 · Drawings wanted · Fins' });
  assert.deepEqual(dayFlair(1, 4, 'head', false, true), { kind: 'ended', text: 'Day 4 · Head · Ended' });
  assert.equal(drawingFlair('eyes'), 'Drawing · Eyes');
});

test('every flair is dark text on a light colour', () => {
  const light = (hex: string) => (0.2126 * parseInt(hex.slice(1, 3), 16) + 0.7152 * parseInt(hex.slice(3, 5), 16) + 0.0722 * parseInt(hex.slice(5, 7), 16)) / 255;
  for (const look of [...FLAIR_RANKS, ...Object.values(POST_FLAIR)]) {
    assert.equal(look.textColor, 'dark');
    assert.ok(light(look.backgroundColor) > 0.55, `${look.backgroundColor} is light enough for dark text`);
  }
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
