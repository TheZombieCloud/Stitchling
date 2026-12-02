// A player-pitched channel end to end: pitch (visible at once), upvotes, a report, launch into a free slot,
// days waiting for drawings, voting, the naming finale, Hall of Fame, off air. Real server code, fake Devvit.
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
  DEV_ACCOUNTS: ['thedev'],
  MAX_PLAYER_CHANNELS: 1,
});

const fake = await import('../../tools/fake-devvit.ts');
const { startSeason, resolveIfDue, cutoffIfDue } = await import('./core/season.ts');
const { getState, castVote, todayPost } = await import('./core/game.ts');
const { submitDrawing, getLab, modQueue } = await import('./core/lab.ts');
const { submitPitch, reviewPitch, togglePitchUpvote, listPitches, reportPitch } = await import('./core/pitches.ts');
const { onAir } = await import('./core/channels.ts');

const MOD = 't2_mod';
fake.users.set(MOD, { createdAt: new Date(2015, 0, 1), mod: true });
const advance = async () => {
  await cutoffIfDue(true);
  return resolveIfDue(true);
};

test('a pitched show goes on air, casts, votes, finishes and frees its slot', async () => {
  fake.as(MOD, 'themod');
  await startSeason();

  // An idea that will be reported. It is pitched first, so it would win any tie on upvotes.
  fake.as('t2_troll', 'troll');
  const { id: bad } = await submitPitch({ title: 'Bad idea', parts: ['x', 'y', 'z'].map((name, i) => ({ name, x: i * 16, y: 16, behind: false })) });

  // Pitch a three-part show: each part is a box (16 x 16 here) placed on the 48 x 48 creature.
  fake.as('t2_pitcher', 'pitcher');
  await assert.rejects(submitPitch({ title: 'Deep-sea creature', parts: [{ name: 'lantern', x: 18, y: 0, behind: false }] }), /3 to 7 parts/);
  await assert.rejects(submitPitch({ title: 'Off the edge', parts: [0, 1, 2].map(() => ({ name: 'blob', x: 40, y: 0, behind: false })) }), /where the blob goes/);
  await assert.rejects(submitPitch({ title: 'Not placed', parts: [0, 1, 2].map(() => ({ name: 'blob', behind: false })) }), /where the blob goes/);
  // A part's box can be resized: too small is refused, and a wide one still has to fit on the creature.
  await assert.rejects(submitPitch({ title: 'Too small', parts: [0, 1, 2].map(() => ({ name: 'dot', x: 0, y: 0, w: 2, h: 2, behind: false })) }), /too small or too big/);
  await assert.rejects(submitPitch({ title: 'Too wide here', parts: [0, 1, 2].map(() => ({ name: 'blob', x: 20, y: 0, w: 40, h: 8, behind: false })) }), /where the blob goes/);
  const { specsFromPitch } = await import('../shared/channel.ts');
  const sized = specsFromPitch({ title: 'Sized', parts: [{ name: 'a', x: 0, y: 0, w: 10, h: 6, behind: false }, { name: 'b', x: 0, y: 0, w: 40, h: 30, behind: false }, { name: 'c', x: 0, y: 0, behind: false }] }, 16);
  assert.ok('specs' in sized);
  // a small box keeps the creature's pixel size; a big one is drawn at double size; no size given is one grid square
  assert.deepEqual('specs' in sized && sized.specs.map((x) => [x.w, x.h, x.scale]), [[10, 6, 1], [20, 15, 2], [16, 16, 1]]);
  const { id } = await submitPitch({
    title: 'Deep-sea creature',
    parts: [
      { name: 'lantern', x: 18, y: 0, behind: false },
      { name: 'fins', x: 2, y: 18, behind: true },
      { name: 'teeth', x: 18, y: 26, behind: false },
    ],
  });
  // A second idea that nobody upvotes: with no minimum, it still starts once a slot is free.
  const { id: quiet } = await submitPitch({ title: 'Quiet idea', parts: ['a', 'b', 'c'].map((name, i) => ({ name, x: i * 16, y: 0, behind: false })) });
  // Ideas are visible and upvotable the moment they are pitched: nothing waits for a moderator.
  fake.as('t2_v1', 'voter1');
  assert.deepEqual((await listPitches()).pitches.map((p) => p.title).sort(), ['Bad idea', 'Deep-sea creature', 'Quiet idea']);
  // Reporting one hides it for the reporter, flags it for the moderators, and keeps it off air.
  await reportPitch(bad);
  assert.ok(!(await listPitches()).pitches.some((p) => p.id === bad), 'hidden for the player who reported it');
  fake.as('t2_troll', 'troll');
  await assert.rejects(reportPitch(bad), /your own/);
  fake.as(MOD, 'themod');
  const ideas = (await modQueue()).pitches;
  assert.deepEqual([ideas[0]?.id, ideas[0]?.reports], [bad, 1], 'reported ideas top the moderators’ list');
  assert.equal(ideas.length, 3, 'a moderator can remove any idea, reported or not');
  for (const v of ['t2_v1', 't2_v2']) {
    fake.as(v, v.slice(3));
    await togglePitchUpvote(id);
  }
  fake.as('t2_pitcher', 'pitcher');
  await assert.rejects(togglePitchUpvote(id), /own show/);

  // At the day boundary the most-upvoted idea goes on air as CH 2 (there is one slot here),
  // starting with a day that waits for drawings. The other idea waits for the slot.
  assert.match(await advance(), /launched 1/);
  assert.deepEqual(await onAir(), ['main', 'c2']);
  let post = (await todayPost('c2'))!;
  assert.ok(fake.posts.some((p) => /CH 2 “Deep-sea creature” · Drawings wanted: draw the lantern/.test(p.title)));
  fake.as('t2_v1', 'voter1', post);
  let s = await getState();
  assert.ok(s.kind === 'day' && s.casting && s.slotName === 'lantern');
  await assert.rejects(castVote('anything'), /still needs drawings/);

  // From the main show's post, flip to CH 2 in place: its state, a vote and the Lab all follow.
  const flipFromMain = async () => {
    const mainPost = (await todayPost('main'))!;
    fake.as('t2_v4', 'voter4', mainPost);
    const home = await getState();
    assert.ok(home.kind === 'day' && home.def.id === 'main');
    assert.deepEqual(home.lineup.map((l) => [l.id, l.number, l.voted]), [['main', 1, false], ['c2', 2, false]], 'every show on air is in the lineup, the main show as channel 1');
    let flipped = await getState('c2');
    assert.ok(flipped.kind === 'day' && flipped.def.id === 'c2' && flipped.status === 'open' && flipped.slotName === 'lantern');
    const theirs = flipped.kind === 'day' ? flipped.options[0]! : '';
    await castVote(theirs, 'c2');
    flipped = await getState('c2');
    assert.ok(flipped.kind === 'day' && flipped.me.last === theirs && flipped.me.votes === 1, 'the vote lands on the show flipped to');
    assert.equal(flipped.kind === 'day' && flipped.lineup.find((l) => l.id === 'c2')?.voted, true);
    const mainVotes = `ch:main:votes:1:${home.kind === 'day' ? home.day : 0}`;
    assert.equal(fake.dump.hashes.get(mainVotes)?.get('t2_v4'), undefined, 'and not on the post’s own show');
    assert.equal((await getLab()).def.id, 'c2', 'the Lab opened from that post draws for the show flipped to');
    await getState();
    assert.equal((await getLab()).def.id, 'main', 'back on the post’s own show, so is the Lab');
    assert.equal((await getLab('c2')).def.id, 'c2', 'the Lab can also be asked for a show directly');
    const ours = home.kind === 'day' ? home.options[1]! : '';
    await castVote(ours, 'nope');
    assert.equal(fake.dump.hashes.get(mainVotes)?.get('t2_v4'), ours, 'an unknown show falls back to the post’s own');
  };

  const castAndVote = async (partName: string, expectFinale = false) => {
    post = (await todayPost('c2'))!;
    fake.as('t2_art1', 'artist1', post);
    const lab = await getLab();
    assert.ok(lab.target?.name === partName, `Lab draws the ${partName}`);
    const spec = lab.def.parts.find((p) => p.key === lab.target!.slot)!;
    const pixels = spec.mask.replace(/1/g, '3');
    const a = await submitDrawing({ name: `${partName} A`, pixels });
    fake.as('t2_art2', 'artist2', post);
    const b = await submitDrawing({ name: `${partName} B`, pixels: spec.mask.replace(/1/g, '5') });
    assert.ok(fake.posts.some((p) => new RegExp(`“${partName} A”: ${partName} for CH 2 “Deep-sea creature”, by u/artist1`).test(p.title)), 'a player show’s drawings are posts too');
    await advance(); // casting -> voting on the same post
    fake.as('t2_v1', 'voter1', post);
    s = await getState();
    assert.ok(s.kind === 'day' && !s.casting, `${partName}: voting is open`);
    if (partName === 'lantern') await flipFromMain();
    assert.ok(s.kind === 'day' && s.options.length === 2 && [a.id, b.id].every((id) => s.kind === 'day' && s.options.includes(id)), 'both drawings are in the vote');
    for (const v of ['t2_v1', 't2_v2', 't2_v3']) {
      fake.as(v, v.slice(3), post);
      await castVote(a.id);
    }
    await advance();
    void expectFinale;
  };
  await castAndVote('lantern');
  await castAndVote('fins');
  await castAndVote('teeth');

  // Finale: the creature is named. Nobody suggests one, so a starter name wins with two voters.
  // Then the channel goes off air into the Hall of Fame.
  post = (await todayPost('c2'))!;
  fake.as('t2_v1', 'voter1', post);
  s = await getState();
  assert.ok(s.kind === 'day' && s.slot === null && s.history.length === 3 && s.options.length === 2);
  const starter = s.kind === 'day' ? s.options[0]! : '';
  const starterName = s.kind === 'day' ? (s.parts[starter]?.name ?? '') : '';
  for (const v of ['t2_v1', 't2_v2']) {
    fake.as(v, v.slice(3), post);
    await castVote(starter);
  }
  // CH 2 goes off air, and in the same tick the idea with no upvotes takes the free slot.
  assert.match(await advance(), /c2: finished season 1, off air/);
  assert.deepEqual(await onAir(), ['main', 'c3']);
  assert.equal(await todayPost('c2'), null);
  assert.ok(fake.posts.some((p) => /CH 3 “Quiet idea”/.test(p.title)));
  assert.ok(!fake.posts.some((p) => /Bad idea/.test(p.title)), 'the reported idea never went on air, though it was pitched first');
  // A moderator removes it for good.
  fake.as(MOD, 'themod');
  await reviewPitch(bad, 'reject');
  assert.equal((await modQueue()).pitches.length, 0);
  assert.ok(fake.posts.some((p) => p.title === `Hall of Fame: “${starterName}”, CH 2 “Deep-sea creature”, takes the crown`), 'the first finished creature takes the crown');
  const hall = [...fake.dump.zsets.get('hall')!.keys()].map((k) => JSON.parse(k));
  assert.equal(hall[0].def.title, 'Deep-sea creature');
  assert.deepEqual([hall[0].name, hall[0].voters], [starterName, 2]);
  // The crown stays with it until a later creature's naming day draws more voters.
  const { claimCrown, getChampion } = await import('./core/crown.ts');
  const fewer = await claimCrown('main', 7, 'Latecomer', 2);
  assert.deepEqual([fewer.took, fewer.holder.name], [false, starterName], 'as many voters is not enough');
  const more = await claimCrown('main', 8, 'Crowd Pleaser', 3);
  assert.deepEqual([more.took, more.holder.name, more.before?.name], [true, 'Crowd Pleaser', starterName]);
  assert.equal((await getChampion())?.voters, 3);
  assert.equal(hall[0].credits.length, 3);
  assert.equal(Object.keys(hall[0].creature).length, 3);
});
