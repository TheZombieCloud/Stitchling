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
const { submitDrawing, getLab } = await import('./core/lab.ts');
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
    ids.push((await submitDrawing({ name: `Tail ${i}`, pixels: fill(i + 2) })).id);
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

  // A player draws today's part: it joins today's vote at once, last in line, and can be voted for.
  fake.as('t2_a6', 'artist6', post);
  const labToday = await getLab(undefined, 'today');
  assert.deepEqual([labToday.when, labToday.target?.slot, labToday.label, labToday.other?.when], ['today', 'tail', "Draw today's tail", 'next']);
  assert.equal((await getLab()).other?.label, "Draw today's tail", 'the Lab offers today’s part beside tomorrow’s');
  const late = await submitDrawing({ name: 'Late Tail', pixels: fill(9), when: 'today' });
  const lateToo = await submitDrawing({ name: 'Rude Tail', pixels: fill(8), when: 'today' });
  fake.as('t2_v1', 'voter1', post);
  s = await getState();
  assert.ok(s.kind === 'day' && s.options.at(-2) === late.id && s.options.at(-1) === lateToo.id && s.options.length === 7 && s.standing[late.id] === 0);
  // A moderator removes one of them: it drops out of the vote.
  fake.posts.find((p) => typeof p.postData === 'object' && p.postData !== null && Reflect.get(p.postData, 'partId') === lateToo.id)!.removed = true;
  fake.dump.strings.delete('ch:main:liveCheck:1:2');
  s = await getState();
  assert.ok(s.kind === 'day' && !s.options.includes(lateToo.id) && s.options.length === 6, 'a drawing whose post was removed leaves the vote');
  // A player can't vote for their own drawing: the post knows which are theirs, and the vote is refused.
  fake.as('t2_a6', 'artist6', post);
  s = await getState();
  assert.deepEqual(s.kind === 'day' && s.me.own, [late.id]);
  await assert.rejects(castVote(late.id), /your own drawing/);
  assert.equal((await castVote(ids[0])).last, ids[0], 'they can still vote for someone else’s');
  fake.as('t2_v4', 'voter4', post);
  assert.equal((await castVote(late.id)).last, late.id);

  // Drawing 4 wins with 3 of the 8 votes; the closed post shows the top three and their shares.
  await advance();
  assert.equal(fake.dump.hashes.get('ch:main:creature:1')?.get('tail'), ids[3]);
  assert.equal(fake.dump.hashes.get('user:t2_a4')?.get('artistWins'), '1');
  s = await getState();
  assert.ok(s.kind === 'day' && s.status === 'closed');
  assert.deepEqual(s.kind === 'day' && s.result, { winner: ids[3], top: [{ id: ids[3], share: 38 }, { id: ids[1], share: 25 }, { id: ids[0], share: 13 }], rolledOver: false });

  // Players come before the starter library. Day 3 (the back) has no drawings, so it opens with two
  // library parts; a player then draws one, which goes in ahead of them and wins a tie with one.
  post = fake.dump.hashes.get('ch:main:day:1:3')!.get('postId')!;
  const libraryBacks: string[] = JSON.parse(fake.dump.hashes.get('ch:main:day:1:3')!.get('options')!);
  fake.as('t2_a7', 'artist7', post);
  const backMask = geometry(16).masks.back;
  const playerBack = await submitDrawing({ name: 'Player Back', pixels: backMask.map((m) => (m ? '4' : '0')).join(''), when: 'today' });
  fake.as('t2_v1', 'voter1', post);
  s = await getState();
  assert.deepEqual(s.kind === 'day' && s.options, [playerBack.id, ...libraryBacks], 'a player drawing is shown before the library parts');
  await castVote(libraryBacks[0]);
  fake.as('t2_v2', 'voter2', post);
  await castVote(playerBack.id);
  await advance();
  assert.equal(fake.dump.hashes.get('ch:main:creature:1')?.get('back'), playerBack.id, 'on equal votes the player drawing beats the library part');

  // Reset everything: every post the app made is deleted and no game data is left, so a season can start again.
  const { resetAll } = await import('./core/reset.ts');
  const made = fake.posts.length;
  assert.ok(fake.flairs.size > 0, 'voters have flair before the reset');
  // a flair left over from an earlier reset, in the first format, on the moderator pressing the button
  fake.flairs.set('themod', 'Stitchling · 0 badges · 3-day streak · 0 wins');
  fake.flairs.set('someone', 'pixel artist');
  const done = await resetAll({ id: 't2_mod', name: 'themod' });
  assert.equal(done.posts, made, 'every post is deleted');
  assert.ok(done.flairs > 0 && !fake.flairs.has('themod'), 'the flair the game gave each voter is taken off');
  assert.deepEqual([...fake.flairs], [['someone', 'pixel artist']], 'a flair a person chose is never touched');
  assert.ok(fake.posts.every((p) => p.deleted));
  const left = [...fake.dump.hashes, ...fake.dump.zsets].filter(([, v]) => v.size > 0).map(([k]) => k).filter((k) => !k.startsWith('modCache'));
  assert.deepEqual(left, [], 'no game data is left');
  fake.as('t2_mod', 'themod');
  const again = await startSeason();
  assert.ok(again && !fake.posts.find((p) => p.id === again)?.deleted, 'a new season starts from nothing');
  assert.equal(fake.dump.hashes.get('ch:main:meta')?.get('currentDay'), '1');
});
