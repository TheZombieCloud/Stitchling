// A whole simulated season (all 9 days, then season 2 day 1) through the real server code,
// against the in-memory fake of @devvit/web/server (tools/fake-devvit.ts).
// The config values below are TEST VALUES for this simulation only, not the game's.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RAW_CONFIG } from '../shared/config';

Object.assign(RAW_CONFIG, {
  LAB_CUTOFF_TIME: '23:59',
  MIN_ACCOUNT_AGE_DAYS: 30,
  LAB_GRID_SIZE: 16,
  LIBRARY_RETIRE_RATE: 0.9,
  LIBRARY_MIN_MATCHUPS: 50,
  DEV_ACCOUNTS: ['thedev'],
  MAX_PLAYER_CHANNELS: 4,
  USER_ACTIONS_APPROVED: true,
  VOTE_COOLDOWN_MINUTES: 5,
});

const fake = await import('../../tools/fake-devvit.ts');
const { startSeason, resolveIfDue, cutoffIfDue } = await import('./core/season.ts');
const { getState, castVote } = await import('./core/game.ts');
const { submitDrawing, getLab } = await import('./core/lab.ts');
const { suggestName } = await import('./core/names.ts');
const { STARTER_NAMES } = await import('../shared/rules.ts');
const { getBoard, joinSubreddit } = await import('./core/board.ts');
const { getMeta: getMetaC } = await import('./core/store.ts');
const getMeta = () => getMetaC('main');
const { geometry } = await import('../shared/art.ts');
const { labTarget, SLOTS } = await import('../shared/slots.ts');

const MOD = 't2_mod';
fake.users.set(MOD, { createdAt: new Date(2015, 0, 1), mod: true });
fake.users.set('t2_baby', { createdAt: new Date(Date.now() - 2 * 86_400_000), mod: false });

const todayPost = async () => {
  const meta = await getMeta();
  assert.ok(meta);
  const raw = fake.dump.hashes.get(`ch:main:day:${meta.season}:${meta.day}`);
  return { meta, postId: raw?.get('postId') ?? '' };
};

/** A drawing that fills a slot's whole mask with one colour. */
const fill = (slot: (typeof SLOTS)[number], colour: number) =>
  geometry(16).masks[slot].map((m) => (m ? String(colour) : '0')).join('');

/** The Reddit post a drawing became. */
const postOf = (partId: string) => fake.posts.find((p) => typeof p.postData === 'object' && p.postData !== null && Reflect.get(p.postData, 'partId') === partId)!;

const advance = async () => {
  await cutoffIfDue(true);
  return resolveIfDue(true);
};

/** What is in a day's vote, in the order the drawings entered. */
const optionsOf = (s: number, d: number): string[] => JSON.parse(fake.dump.hashes.get(`ch:main:day:${s}:${d}`)?.get('options') ?? '[]');

/** Voter n votes for option number `pick` (0 = the first drawing in) of today's vote. */
const voteAs = async (n: number, pick: number, postId: string) => {
  const meta = await getMeta();
  fake.as(`t2_v${n}`, `voter${n}`, postId);
  return castVote(optionsOf(meta!.season, meta!.day)[pick]);
};

test('a whole season runs end to end, resolve is idempotent, counts never reach the client', async () => {
  fake.as(MOD, 'themod');
  const first = await startSeason();
  assert.equal(await startSeason(), first, 'starting again does nothing');
  let { meta, postId } = await todayPost();
  assert.deepEqual([meta.season, meta.day], [1, 1]);

  // Day 1 is the body. Nobody has drawn yet, so the vote is two bodies from the starter library.
  const [o1, o2] = optionsOf(1, 1);
  assert.ok(o1 && o2 && optionsOf(1, 1).length === 2);
  fake.as('t2_v1', 'voter1', postId);
  let s = await getState();
  assert.equal(s.kind, 'day');
  if (s.kind !== 'day') return;
  assert.deepEqual([...s.options].sort(), [o1, o2].sort());
  assert.deepEqual([s.me.votes, s.me.voteIn], [0, 0]);

  // A young account sees the vote but can't vote.
  fake.as('t2_baby', 'baby', postId);
  s = await getState();
  assert.ok(s.kind === 'day' && s.me.tooYoungDays !== null);
  await assert.rejects(castVote(o1), /days old/);
  fake.as('t2_v1', 'voter1', postId);
  await assert.rejects(castVote('not-a-drawing'), /Pick one of today/);

  // Four players vote for the first option, one for the second.
  for (let i = 1; i <= 4; i++) await voteAs(i, 0, postId);
  const r5 = await voteAs(5, 1, postId);
  assert.deepEqual(r5.options, [o1, o2], 'the leader comes first');
  assert.deepEqual([r5.standing[o1], r5.standing[o2]], [1, 0.25], 'standing is a share of the leader, never a count');
  assert.equal(fake.flairs.get('voter2'), 'Thread 🔥1', 'voting sets streak flair automatically');
  // A second vote straight away is refused; after the wait it can go to a different drawing.
  await assert.rejects(voteAs(1, 1, postId), /again in \d+ min/);
  fake.dump.hashes.get('ch:main:voteAt:1:1')!.set('t2_v1', String(Date.now() - 6 * 60_000));
  const again = await voteAs(1, 1, postId);
  assert.deepEqual([again.votes, again.last], [2, o2]);
  assert.equal(fake.dump.hashes.get('ch:main:tally:1:1')?.get(o1), '4');
  assert.equal(fake.dump.hashes.get('ch:main:tally:1:1')?.get(o2), '2');
  assert.equal(fake.dump.hashes.get('user:t2_v1')?.get('streak'), '1', 'a second vote the same day does not move the streak');
  fake.as('t2_v1', 'voter1', postId);
  s = await getState();
  assert.ok(s.kind === 'day' && s.me.votes === 2 && s.me.last === o2 && s.me.voteIn > 0);
  assert.doesNotMatch(JSON.stringify(s), /tally|[Cc]ount"/, 'vote counts never reach the client');

  // Three artists draw the day-1 Lab target (tail). Each drawing becomes a Reddit post at
  // once, made by the app and crediting the artist, and every live one goes into the vote.
  assert.deepEqual(labTarget(1, 1), { season: 1, slot: 'tail' });
  fake.as('t2_art1', 'artist1', postId);
  // The body is still being voted on, so the Lab shows the one in the lead to draw against.
  const lab1 = await getLab();
  assert.ok(lab1.leadBody && lab1.creature.body === o1 && lab1.target?.slot === 'tail');
  const d1 = await submitDrawing({ name: 'Spiky', pixels: fill('tail', 5) });
  await assert.rejects(submitDrawing({ name: 'Bad', pixels: '1'.repeat(256) }), /inside the shape/);
  assert.match(postOf(d1.id).title, /^“Spiky”: tail for the creature, by u\/artist1$/);
  assert.equal(postOf(d1.id).runAs, 'APP');
  assert.equal(postOf(d1.id).flair, 'Drawing · Tail', 'a drawing post is flaired with its part');
  assert.equal(fake.posts.find((p) => p.id === postId)?.flair, 'Day 1 · Body', 'the daily post is flaired with its day and part');
  assert.match(d1.url, new RegExp(postOf(d1.id).id.slice(3)), 'the player is given the link to their post');
  fake.as('t2_art2', 'artist2', postId);
  const d2 = await submitDrawing({ name: 'Crowd Fin', pixels: fill('tail', 6) });
  fake.as('t2_art3', 'artist3', postId);
  const d3 = await submitDrawing({ name: 'Rude Fin', pixels: fill('tail', 4) });
  // The post opens as the drawing, for anyone.
  fake.as('t2_v1', 'voter1', postOf(d2.id).id);
  const drawingPost = await getState();
  assert.ok(drawingPost.kind === 'drawing' && drawingPost.part?.id === d2.id);
  // Reddit's own tools moderate it: a moderator removes one drawing's post.
  postOf(d3.id).removed = true;

  // Resolve day 1, twice: the second run changes nothing.
  const postsBefore = fake.posts.length;
  assert.match(await advance(), /resolved season 1 day 1/);
  const postsAfter = fake.posts.length;
  assert.equal(postsAfter, postsBefore + 1);
  const resolvedAgain = await (await import('./core/season.ts')).resolveDay({ ...(await (await import('./core/game.ts')).getDay('main', 1, 1))!, round: 0 });
  assert.equal(resolvedAgain, 'already resolved');
  assert.equal(fake.posts.length, postsAfter, 'no second post');
  assert.equal(fake.dump.hashes.get('ch:main:creature:1')?.size, 1);

  ({ meta, postId } = await todayPost());
  assert.deepEqual([meta.season, meta.day], [1, 2]);
  assert.deepEqual(optionsOf(1, 2), [d1.id, d2.id], 'every live drawing goes into the vote, in the order they came in');
  assert.equal(fake.dump.hashes.get('ch:main:creature:1')?.get('body'), o1, 'the option with the most votes was stitched on');
  assert.equal(fake.dump.hashes.get(`part:${d3.id}`)?.get('status'), 'rejected', 'the drawing whose post was removed is out');
  const result = fake.comments.find((c) => c.postId === postId);
  assert.ok(result?.sticky && result.runAs === 'APP');
  assert.match(result.text, /won with \d+% of the votes\..*came second with \d+%\. 2 drawings are up/);
  assert.match(result.text, /2 drawings are up for the tail today: Spiky by u\/artist1, Crowd Fin by u\/artist2\. Which one should it get\?/, 'the stickied comment asks today’s question');
  assert.match(fake.comments[0]?.text ?? '', /A new creature starts today.*2 drawings are up for the body today: .*\. Which one should it get\?/, 'day 1 has a stickied question too');

  // The leaderboard: the artist whose drawing was stitched on, and the voters' streaks.
  fake.as('t2_v1', 'voter1', postId);
  const board = await getBoard();
  assert.ok(board.streaks.length > 0 && board.streaks.every((r) => r.value >= 1), 'voters with a live streak are listed');
  assert.ok(board.me && board.me.name === 'voter1');
  // Join is the player's own button, and subscribes them.
  await joinSubreddit();
  assert.deepEqual(fake.joins, ['voter1']);
  const joinedState = await getState();
  assert.ok(joinedState.kind === 'day' && joinedState.me.joined && joinedState.userActions);

  // Day 2: nobody votes, so the same drawings roll over on the same day number.
  assert.match(await advance(), /rolled over day 2/);
  ({ meta, postId } = await todayPost());
  assert.deepEqual([meta.season, meta.day], [1, 2]);
  assert.deepEqual(optionsOf(1, 2), [d1.id, d2.id]);

  // Days 2–8: artist1's drawing (the first in) wins day 2; the second option wins the other days.
  for (let d = 2; d <= 8; d++) {
    ({ meta, postId } = await todayPost());
    assert.equal(meta.day, d);
    for (let i = 1; i <= 3; i++) await voteAs(i, d === 2 ? 0 : 1, postId);
    await advance();
  }
  ({ meta, postId } = await todayPost());
  assert.deepEqual([meta.season, meta.day], [1, 9]);
  assert.equal(fake.dump.hashes.get('ch:main:creature:1')?.size, 8, 'every slot filled');
  assert.equal(fake.dump.zsets.get('ch:main:hist:1')?.size, 8, 'a snapshot per resolved slot day');
  assert.equal(fake.dump.hashes.get('user:t2_art1')?.get('artistWins'), '1');

  // The last slot day and the finale draw the next creature's body.
  fake.as('t2_art1', 'artist1', postId);
  const lab = await getLab();
  assert.equal(lab.label, "Draw the next creature's body");
  assert.deepEqual(lab.creature, {}, 'the next body is drawn on an empty canvas');
  const nextBody = await submitDrawing({ name: 'Round Boy', pixels: fill('body', 4) });

  // Finale: the finished creature gets a name. The vote opens with two starter names.
  fake.as('t2_v1', 'voter1', postId);
  s = await getState();
  assert.ok(s.kind === 'day' && s.slot === null && s.history.length === 8);
  const starters = optionsOf(1, 9);
  assert.equal(starters.length, 2);
  assert.ok(s.kind === 'day' && s.options.every((id) => s.kind === 'day' && s.parts[id]?.isLibrary && STARTER_NAMES.some((n) => s.kind === 'day' && n === s.parts[id]?.name)));
  assert.deepEqual(s.kind === 'day' && s.crown, { holder: null, toBeat: 0, voters: 0, took: null }, 'nobody holds the crown yet');
  // A player suggests a name: tidied, one per player, never a repeat, and in the vote at once ahead of the starter names.
  fake.as('t2_art1', 'artist1', postId);
  await assert.rejects(suggestName('x'), /2 to 20/);
  await assert.rejects(suggestName('<script>'), /2 to 20/);
  const sir = await suggestName('  Sir   Wobbles ');
  assert.equal(sir.name, 'Sir Wobbles');
  await assert.rejects(suggestName('Another'), /already suggested/);
  fake.as('t2_art2', 'artist2', postId);
  await assert.rejects(suggestName('sir wobbles'), /already in the vote/);
  assert.deepEqual(optionsOf(1, 9), [sir.id, ...starters]);
  // Its author can't vote for it. Three players do, and one votes for a starter name.
  fake.as('t2_art1', 'artist1', postId);
  s = await getState();
  assert.ok(s.kind === 'day' && s.me.named && s.me.own.includes(sir.id));
  await assert.rejects(castVote(sir.id), /your own name/);
  for (let i = 1; i <= 3; i++) await voteAs(i, 0, postId);
  const fourth = await voteAs(4, 1, postId);
  assert.deepEqual([fourth.crown?.voters, fourth.crown?.holder, fourth.crown?.took], [4, null, null]);
  assert.match(await advance(), /resolved season 1 day 9/);

  ({ meta, postId } = await todayPost());
  assert.deepEqual([meta.season, meta.day], [2, 1], 'season 2 day 1');
  assert.equal(fake.dump.zsets.get('hall')?.size, 1);
  assert.ok(fake.posts.some((p) => p.title === 'Hall of Fame: “Sir Wobbles”, the season 1 creature, takes the crown'));
  assert.equal(fake.dump.hashes.get('user:t2_art1')?.get('badges'), '1', 'taking the crown badges the artists whose parts are on the creature');
  assert.match(fake.flairs.get('artist1') ?? '', /🏆1 ⭐1$/, 'and their flair shows the crown straight away');
  assert.match(fake.comments.find((c) => c.postId === postId)?.text ?? '', /The creature is named “Sir Wobbles”, with 75% of the votes\. 4 players voted, and “Sir Wobbles” is the first to hold the crown\./);
  assert.ok(optionsOf(2, 1).includes(nextBody.id) && optionsOf(2, 1).length === 2, "season 2's body options include the drawing from season 1's finale");
  assert.ok(fake.posts.filter((p) => p.runAs === 'APP').every((p) => /head-to-head|Hall of Fame|Leaderboard|for the creature, by u\//.test(p.title)));

  // The leaderboard is also a post of its own: made once, pinned, with more rows than the panel.
  const boards = fake.posts.filter((p) => /^Leaderboard/.test(p.title));
  assert.equal(boards.length, 1, 'one leaderboard post, however many days and seasons pass');
  assert.ok(boards[0]?.pinned, 'pinned to the top of the subreddit');
  // Today's post is pinned too, and every earlier day's post has been unpinned.
  const dayPosts = fake.posts.filter((p) => typeof p.postData === 'object' && p.postData !== null && Reflect.get(p.postData, 'kind') === 'day');
  assert.deepEqual(dayPosts.filter((p) => p.pinned).map((p) => p.id), [postId], 'only today’s post is pinned');
  assert.deepEqual([fake.posts.find((p) => p.id === first)?.flair, dayPosts.find((p) => /finale/.test(p.title))?.flair, boards[0]?.flair], ['Day 1 · Body · Ended', 'Finale · Ended', 'Leaderboard'], 'closed posts say so in their flair');
  fake.as('t2_v1', 'voter1', boards[0]?.id);
  const standing = await getState();
  assert.ok(standing.kind === 'board' && standing.todayUrl, 'it opens as the leaderboard and links to today’s vote');
  assert.ok(standing.kind === 'board' && standing.hall.length === 1 && standing.hall[0]?.name === 'Sir Wobbles' && standing.hall[0].voters === 4 && standing.hall[0].crowned && Object.keys(standing.parts).length === 8, 'the Hall of Fame is in the same post, with the creature’s name and its crown');
  assert.ok(standing.kind === 'board' && standing.board.artists.some((r) => r.name === 'artist1' && r.value >= 1), 'the winning artist is on it');

  // The old day-1 post is closed and points at today.
  fake.as('t2_v1', 'voter1', fake.dump.hashes.get('ch:main:day:1:1')?.get('postId'));
  s = await getState();
  assert.ok(s.kind === 'day' && s.status === 'closed' && s.result && s.todayUrl);
  assert.ok(s.kind === 'day' && s.result?.winner === o1 && s.result.top[0]?.id === o1 && s.result.top[0].share === 67);
  await assert.rejects(castVote(o1), /closed/);
});
