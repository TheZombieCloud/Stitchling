// Every drawing is in the vote, and a player's votes can go anywhere. Real server code, fake Devvit.
// The config values below are TEST VALUES for this simulation only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RAW_CONFIG } from '../shared/config';

Object.assign(RAW_CONFIG, {
  LAB_CUTOFF_TIME: '23:59',
  MIN_ACCOUNT_AGE_DAYS: 30,
  LAB_GRID_SIZE: 16,
  LIBRARY_RETIRE_RATE: 0.9,
  LIBRARY_MIN_MATCHUPS: 50,
  DEV_ACCOUNTS: [],
  MAX_PLAYER_CHANNELS: 0,
  VOTE_COOLDOWN_MINUTES: 5,
});

const fake = await import('../../tools/fake-devvit.ts');
const { startSeason, resolveIfDue, cutoffIfDue } = await import('./core/season.ts');
const { getState, castVote } = await import('./core/game.ts');
const { submitDrawing } = await import('./core/lab.ts');
const { geometry } = await import('../shared/art.ts');

fake.users.set('t2_mod', { createdAt: new Date(2015, 0, 1), mod: true });
const tailMask = geometry(16).masks.tail;
const fill = (colour: number) => tailMask.map((m) => (m ? String(colour) : '0')).join('');
const advance = async () => {
  await cutoffIfDue(true);
  return resolveIfDue(true);
};

test('five drawings all enter the vote; votes go anywhere every few minutes; the most votes wins', async () => {
  fake.as('t2_mod', 'themod');
  let post = await startSeason();

  // Day 1 (the body, from the library): five artists draw tomorrow's tail.
  const ids: string[] = [];
  for (let i = 1; i <= 5; i++) {
    fake.as(`t2_a${i}`, `artist${i}`, post);
    ids.push((await submitDrawing({ name: `Tail ${i}`, pitch: '', pixels: fill(i + 2) })).id);
  }
  fake.as('t2_v1', 'voter1', post);
  await castVote(JSON.parse(fake.dump.hashes.get('ch:main:day:1:1')!.get('options')!)[0]);
  await advance();

  // Day 2: all five are in the vote. Before anyone votes they are in the order they came in.
  post = fake.dump.hashes.get('ch:main:day:1:2')!.get('postId')!;
  fake.as('t2_v1', 'voter1', post);
  let s = await getState();
  assert.ok(s.kind === 'day');
  if (s.kind !== 'day') return;
  assert.deepEqual(s.options, ids);
  assert.ok(Object.values(s.standing).every((x) => x === 0));
  const comment = fake.comments.find((c) => c.postId === post);
  assert.match(comment?.text ?? '', /5 drawings are up for the tail today: Tail 1 by u\/artist1, Tail 2 by u\/artist2, Tail 3 by u\/artist3 and 2 more\./, 'only three artists are named in the comment');

  // Two players vote for drawing 2; one player keeps coming back for drawing 4 and one vote for drawing 5.
  for (const n of [1, 2]) {
    fake.as(`t2_v${n}`, `voter${n}`, post);
    await castVote(ids[1]);
  }
  fake.as('t2_v3', 'voter3', post);
  const wait = () => fake.dump.hashes.get('ch:main:voteAt:1:2')!.set('t2_v3', String(Date.now() - 6 * 60_000));
  await castVote(ids[3]);
  await assert.rejects(castVote(ids[3]), /again in \d+ min/);
  for (let i = 0; i < 2; i++) {
    wait();
    await castVote(ids[3]);
  }
  wait();
  const r = await castVote(ids[4]);
  assert.equal(r.votes, 4, 'no daily cap');
  assert.deepEqual(r.options, [ids[3], ids[1], ids[4], ids[0], ids[2]], 'leaders first; ties keep the order the drawings came in');
  assert.deepEqual([r.standing[ids[3]!], r.standing[ids[1]!], r.standing[ids[0]!]], [1, 2 / 3, 0]);

  // Drawing 4 wins with 3 of the 6 votes; the closed post shows the top three and their shares.
  await advance();
  assert.equal(fake.dump.hashes.get('ch:main:creature:1')?.get('tail'), ids[3]);
  assert.equal(fake.dump.hashes.get('user:t2_a4')?.get('artistWins'), '1');
  s = await getState();
  assert.ok(s.kind === 'day' && s.status === 'closed');
  assert.deepEqual(s.kind === 'day' && s.result, { winner: ids[3], top: [{ id: ids[3], share: 50 }, { id: ids[1], share: 33 }, { id: ids[4], share: 17 }], rolledOver: false });
});
