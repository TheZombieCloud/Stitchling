import { context, reddit, redis } from '@devvit/web/server';
import { BASE_PATTERNS } from '../../shared/art';
import { finaleDay, MAIN, partForDay, type ChannelDef } from '../../shared/channel';
import { getConfig } from '../../shared/config';
import { cutoffMinutes, dateIn, hash32, minutesIn, seededPick, share, shouldRetire } from '../../shared/rules';
import { getDef, onAir, playerChannelsOnAir, saveDef } from './channels';
import { refreshFlair } from './flair';
import { baseOf, creatureOf, getDay, history, postUrl, tallyOf, todayPost, type Day } from './game';
import { getLibraryRecord, getPart, labPool, libraryFor, seedLibrary, setLibraryRecord, isLive, setStatus, type Part } from './parts';
import { topPitch, markAired } from './pitches';
import { count, note } from './stats';
import { getMeta, K, num, setPostRef, zAll } from './store';
import { isDevName } from './users';

/*
 * The day cycle (docs/SPEC.md section 4) for every channel on air: open -> Lab cutoff ->
 * resolve -> closed. A player channel's day can also be a casting call: no options yet, the
 * Lab collects drawings for today's part, and voting starts once two are approved and checked.
 *
 * Resolve is idempotent. Each run of a day is keyed by (channel, season, day, round); round
 * goes up when a day rolls over (no votes) or a casting call carries on. Every step records
 * itself in resolveStep before the next starts, so a re-run resumes and a second full run
 * does nothing.
 */

const PHRASE = 'Player-drawn parts go head-to-head';

const now = () => new Date();
const today = () => dateIn(getConfig().DAY_TIMEZONE, now());

const dayTitle = (def: ChannelDef, s: number, d: number, casting: boolean) => {
  const spec = partForDay(def, d);
  if (def.id === MAIN) return spec ? `${PHRASE} · Day ${d}: the ${spec.name} · Season ${s}` : `${PHRASE} all week · Season ${s} finale: Fossilize or Ascend?`;
  const ch = `CH ${def.number} “${def.title}”`;
  if (!spec) return `${ch} · Finale: Fossilize or Ascend?`;
  return casting ? `${ch} · Casting call: draw the ${spec.name}` : `${ch} · Day ${d}: the ${spec.name} · ${PHRASE}`;
};

const artistLabel = (p: Part | null, mention: boolean) => {
  if (!p) return 'a mystery part';
  if (p.isLibrary) return `${p.name} from the starter library`;
  return `${p.name} by ${mention ? 'u/' : ''}${p.authorName}`;
};

/**
 * Today's question for the stickied comment: the drawings in the vote and who made them, and
 * an ask to reply. The comments are where players argue their side.
 */
const todayQuestion = async (def: ChannelDef, d: number, day: { casting: boolean; options: string[] } | null | undefined): Promise<string> => {
  if (!day) return '';
  const spec = partForDay(def, d);
  if (!spec) return 'It’s the finale. Does the creature turn to stone (Fossilize) or gold (Ascend)? Vote on the post and tell us why below.';
  if (day.casting) return `Nobody has drawn the ${spec.name} yet. Draw one in the Lab. Voting starts once there are two.`;
  const parts = (await Promise.all(day.options.map((id) => getPart(id)))).filter((p) => p !== null);
  // Reddit only notifies the first few names in a comment, so no more than three are written out.
  const named = parts.slice(0, 3).map((p) => artistLabel(p, true));
  const more = parts.length - named.length;
  const list = named.join(', ') + (more > 0 ? ` and ${more} more` : '');
  return `${parts.length} drawings are up for the ${spec.name} today: ${list}. Which one should it get? Vote on the post (you get a new vote every few minutes) and argue for your pick below.`;
};

const createDayPost = async (def: ChannelDef, s: number, d: number, casting: boolean) => {
  const title = dayTitle(def, s, d, casting);
  const post = await reddit.submitCustomPost({
    title,
    entry: 'default',
    postData: { kind: 'day', c: def.id, s, d },
    textFallback: { text: `${title}. Open this post on new Reddit or the app to watch and vote.` },
  });
  await setPostRef(post.id, { kind: 'day', c: def.id, s, d });
  return post;
};

/**
 * The leaderboard as a post of its own, pinned to the top of the subreddit: one standing
 * post with live standings and its own comment thread. Made once.
 */
export const ensureBoardPost = async (): Promise<string> => {
  const have = await redis.get(K.boardPost);
  if (have) return have;
  const title = 'Leaderboard: top artists and longest voting streaks';
  const post = await reddit.submitCustomPost({
    title,
    entry: 'default',
    postData: { kind: 'board' },
    textFallback: { text: `${title}. Open this post on new Reddit or the app to see the standings.` },
  });
  await setPostRef(post.id, { kind: 'board' });
  await redis.set(K.boardPost, post.id);
  try {
    await post.sticky();
  } catch (error) {
    console.warn('pinning the leaderboard failed', error);
  }
  return post.id;
};

const stickyComment = async (postId: string, text: string): Promise<string> => {
  const comment = await reddit.submitComment({ id: postId as `t3_${string}`, text, runAs: 'APP' });
  try {
    await comment.distinguish(true);
  } catch (error) {
    console.warn('sticky failed', error);
  }
  return comment.id;
};

/**
 * The drawings that go into a channel part's vote: every live player drawing for it, oldest
 * first. The main show tops up from its starter library when there are fewer than two;
 * a player channel has no library, so with fewer than two it returns null (drawings wanted).
 * Drawings that go into a vote are marked used.
 */
const optionsFor = async (c: string, season: number, slot: string, statDay: { s: number; d: number }): Promise<string[] | null> => {
  const pool = await labPool(c, season, slot);
  // a drawing whose post was removed is out
  const up = await Promise.all(pool.map(isLive));
  const ids = pool.filter((_, i) => up[i]).sort((x, y) => x.createdAt - y.createdAt).map((x) => x.id);
  if (ids.length < 2) {
    if (c !== MAIN) return null;
    const library = (await libraryFor(slot)).filter((l) => !l.retired).sort((x, y) => hash32(`${context.subredditId}|${season}|${slot}|${x.id}`) - hash32(`${context.subredditId}|${season}|${slot}|${y.id}`));
    const need = 2 - ids.length;
    ids.push(...library.slice(0, need).map((l) => l.id));
    await count(c, statDay.s, statDay.d, 'libraryFallbacks', Math.min(need, library.length));
    if (ids.length < 2) return null;
  }
  for (const id of ids) {
    const p = await getPart(id);
    if (p && !p.isLibrary) {
      await setStatus(id, 'used');
      await redis.zRem(K.lab(c, p.season, p.slot), [id]);
    }
  }
  return ids;
};

type DayFields = { slot: string; options: string[]; casting: boolean; round: number };

const writeDay = async (c: string, s: number, d: number, f: DayFields) => {
  await redis.hSet(K.day(c, s, d), {
    slot: f.slot,
    options: JSON.stringify(f.options),
    casting: f.casting ? '1' : '0',
    status: 'open',
    date: today(),
    round: String(f.round),
  });
};

/** Sets up day d of a channel: the finale, or a part's drawings, or "drawings wanted". */
const prepareDay = async (def: ChannelDef, s: number, d: number, round: number) => {
  if (d === finaleDay(def)) return writeDay(def.id, s, d, { slot: '', options: ['fossilize', 'ascend'], casting: false, round });
  const spec = partForDay(def, d)!;
  const options = await optionsFor(def.id, s, spec.key, { s, d });
  if (!options) return writeDay(def.id, s, d, { slot: spec.key, options: [], casting: true, round });
  return writeDay(def.id, s, d, { slot: spec.key, options, casting: false, round });
};

const startChannelSeason = async (def: ChannelDef, s: number) => {
  const base = seededPick(BASE_PATTERNS, `${context.subredditId}|${def.id}|${s}`) ?? 'plain';
  await redis.hSet(K.season(def.id, s), { base });
  if (!(await getDay(def.id, s, 1))) await prepareDay(def, s, 1, 0);
  const day = (await getDay(def.id, s, 1))!;
  const post = day.postId ? { id: day.postId } : await createDayPost(def, s, 1, day.casting);
  await redis.hSet(K.day(def.id, s, 1), { postId: post.id });
  await redis.hSet(K.meta(def.id), { currentSeason: String(s), currentDay: '1', dayState: 'open', basePatternId: base, ended: '0' });
  return post.id;
};

/** Mod menu "Start season": the main show's season 1. Does nothing once it exists. */
export const startSeason = async (): Promise<string> => {
  const cfg = getConfig();
  const existing = await todayPost(MAIN);
  if (existing) return existing;
  const claim = await redis.set('startLock', String(Date.now()), { nx: true, expiration: new Date(Date.now() + 120_000) });
  if (!claim) throw new Error('A season is already starting');
  try {
    await seedLibrary(cfg.LAB_GRID_SIZE);
    const def = (await getDef(MAIN))!;
    await redis.zAdd(K.onAir, { member: MAIN, score: 0 });
    const postId = await startChannelSeason(def, 1);
    // The first post has no result to report, so its stickied comment just asks the question.
    const first = await getDay(MAIN, 1, 1);
    if (first && !first.resultCommentId) {
      const id = await stickyComment(postId, `A new creature starts today, and every part of it is up to you. ${await todayQuestion(def, 1, first)}`);
      await redis.hSet(K.day(MAIN, 1, 1), { resultCommentId: id });
    }
    await ensureBoardPost();
    return postId;
  } finally {
    await redis.del('startLock');
  }
};

/** Puts the top approved pitches on air while there are free player slots. Returns new post ids. */
export const launchChannels = async (): Promise<string[]> => {
  const cfg = getConfig();
  const launched: string[] = [];
  if (!(await getMeta(MAIN))) return launched;
  while ((await playerChannelsOnAir()) < cfg.MAX_PLAYER_CHANNELS) {
    const pitch = await topPitch();
    if (!pitch) break;
    // the main show is channel 1, so player shows count from 2
    const number = (await redis.incrBy(K.seqChannel, 1)) + 1;
    const def: ChannelDef = { id: `c${number}`, number, title: pitch.title, author: pitch.authorName, parts: pitch.specs };
    await saveDef(def);
    await markAired(pitch.id, number);
    await redis.zAdd(K.onAir, { member: def.id, score: number });
    const postId = await startChannelSeason(def, 1);
    const first = def.parts[0]!;
    await stickyComment(
      postId,
      `New on Stitchling TV: CH ${number}, “${def.title}”, pitched by u/${pitch.authorName}. ${def.parts.length} parts: ${def.parts.map((p) => p.name).join(', ')}. First up is the ${first.name}. Draw it in the Lab. Voting opens once there are two drawings.`
    );
    launched.push(postId);
  }
  return launched;
};

/** labCutoff: once the cutoff time has passed today, close Lab submissions and upvotes on every channel. */
export const cutoffIfDue = async (force = false): Promise<number> => {
  const cfg = getConfig();
  let closed = 0;
  for (const c of await onAir()) {
    const meta = await getMeta(c);
    if (!meta || meta.ended || meta.dayState !== 'open') continue;
    const day = await getDay(c, meta.season, meta.day);
    if (!day) continue;
    const due = day.date < today() || minutesIn(cfg.DAY_TIMEZONE, now()) >= cutoffMinutes(cfg.LAB_CUTOFF_TIME);
    if (!force && !due) continue;
    await redis.hSet(K.meta(c), { dayState: 'cutoff' });
    await redis.hSet(K.day(c, meta.season, meta.day), { status: 'cutoff' });
    closed++;
  }
  return closed;
};

/** resolveDay: resolve every channel whose day has passed (or all, if `force`), then fill free slots. */
export const resolveIfDue = async (force = false): Promise<string> => {
  const out: string[] = [];
  for (const c of await onAir()) {
    const meta = await getMeta(c);
    if (!meta || meta.ended) continue;
    const day = await getDay(c, meta.season, meta.day);
    if (!day || (!force && day.date >= today())) continue;
    out.push(`${c}: ${await resolveDay(day)}`);
  }
  const launched = await launchChannels();
  if (launched.length) out.push(`launched ${launched.length} channel(s)`);
  return out.join('; ') || 'nothing due';
};

type Steps = Record<string, string>;

/** The resolve steps of docs/SPEC.md section 4 for one channel's day, each done at most once. */
export const resolveDay = async (day: Day): Promise<string> => {
  const cfg = getConfig();
  const { c, s, d, round } = day;
  if (await redis.get(K.resolved(c, s, d, round))) return 'already resolved';
  const token = `${Date.now()}:${Math.random()}`;
  await redis.set(K.resolveLock(c, s, d, round), token, { nx: true, expiration: new Date(Date.now() + 120_000) });
  if ((await redis.get(K.resolveLock(c, s, d, round))) !== token) return 'resolve already running';
  const def = await getDef(c);
  if (!def) return 'no channel';

  try {
    const stepKey = K.resolveStep(c, s, d, round);
    const steps: Steps = await redis.hGetAll(stepKey);
    const done = async (step: string, value = '1') => {
      steps[step] = value;
      await redis.hSet(stepKey, { [step]: value });
    };

    // A casting call: if two checked drawings are ready, today's post becomes the vote.
    if (day.casting) {
      if (!steps.cast) {
        await prepareDay(def, s, d, round + 1);
        await redis.hSet(K.meta(c), { dayState: 'open' });
        await done('cast');
      }
      await redis.set(K.resolved(c, s, d, round), '1');
      const after = await getDay(c, s, d);
      if (after && !after.casting && after.postId && !steps.castComment) {
        await stickyComment(after.postId, `The drawings are in. ${await todayQuestion(def, d, after)}`);
        await done('castComment');
      }
      return after?.casting ? `still casting day ${d}` : `cast day ${d}`;
    }

    const finale = d === finaleDay(def);
    // The option with the most votes wins. A tie goes to a fixed draw for this subreddit and day.
    const tally = await tallyOf(c, s, d, day.options);
    const total = Object.values(tally).reduce((x, y) => x + y, 0);
    const draw = (id: string) => hash32(`${context.subredditId}|${c}|${s}|${d}|${id}`);
    const order = [...day.options].sort((x, y) => (tally[y] ?? 0) - (tally[x] ?? 0) || draw(x) - draw(y));
    const rolled = total === 0;
    const winId = rolled ? '' : (steps.winner && day.options.includes(steps.winner) ? steps.winner : (order[0] ?? ''));
    if (!steps.winner) await done('winner', rolled ? 'none' : winId);
    const loseId = rolled ? '' : (order.find((id) => id !== winId) ?? '');
    const winShare = rolled ? 0 : share(tally[winId] ?? 0, total);
    const runnerShare = rolled || !loseId ? 0 : share(tally[loseId] ?? 0, total);
    const ends = !rolled && finale && c !== MAIN;
    const next = rolled ? { s, d, round: round + 1 } : finale ? { s: s + 1, d: 1, round: 0 } : { s, d: d + 1, round: 0 };

    // 1. Apply the winning part.
    if (!rolled && !finale && !steps.applied) {
      const slot = partForDay(def, d)!.key;
      const replaced = (await creatureOf(c, s))[slot] ?? '';
      await redis.hSet(K.creature(c, s), { [slot]: winId });
      await done('replaced', replaced || 'none');
      for (const id of day.options) {
        const rec = await getLibraryRecord(id);
        if (!rec) continue;
        const upd = { ...rec, matchups: rec.matchups + 1, wins: rec.wins + (id === winId ? 1 : 0) };
        upd.retired = upd.retired || shouldRetire({ id, ...upd }, cfg.LIBRARY_RETIRE_RATE, cfg.LIBRARY_MIN_MATCHUPS);
        await setLibraryRecord(id, upd);
        await note(c, s, d, { [`libraryWinRate:${id}`]: `${upd.wins}/${upd.matchups}${upd.retired ? ' retired' : ''}` });
      }
      const wp = await getPart(winId);
      if (wp && !wp.isLibrary && !isDevName(wp.authorName)) {
        const wins = await redis.hIncrBy(K.user(wp.authorId), 'artistWins', 1);
        await redis.zAdd(K.boardArtists, { member: wp.authorId, score: wins });
        await redis.hIncrBy(K.seasonWins(c, s), wp.authorId, 1);
      }
      if (c === MAIN && wp && d === 1 && s > 1) await redis.hSet('stats:season', { [`s${s}:firstTailFromPrevFinal`]: wp.createdSeason === s - 1 && wp.createdDay >= finaleDay(def) - 1 ? '1' : '0' });
      await done('applied');
    }

    // 2. Snapshot for the timelapse.
    if (!rolled && !finale && !steps.snapshot) {
      await redis.zRemRangeByScore(K.hist(c, s), d, d);
      await redis.zAdd(K.hist(c, s), { member: JSON.stringify({ day: d, creature: await creatureOf(c, s), winner: winId, share: winShare }), score: d });
      await done('snapshot');
    }

    // Finale: the Hall, badges, then the next season (main) or the end of the run (player channel).
    if (!rolled && finale) {
      const outcome = winId === 'fossilize' ? 'fossilize' : 'ascend';
      if (!steps.hall) {
        const hist = await history(c, s);
        const credits = [];
        for (const snap of hist) {
          const spec = partForDay(def, snap.day);
          const p = snap.winner ? await getPart(snap.winner) : null;
          if (spec && p) credits.push({ slot: spec.key, name: spec.name, part: p.id, artist: p.isLibrary ? null : p.authorName, share: share(...(await shareFor(c, s, snap.day, p.id))) });
        }
        const entry = { def, season: s, outcome, base: await baseOf(c, s), creature: await creatureOf(c, s), history: hist, credits };
        await redis.zAdd(K.hall, { member: JSON.stringify(entry), score: Date.now() });
        await done('hall');
      }
      if (outcome === 'ascend' && !steps.badges) {
        for (const [artistId] of Object.entries(await redis.hGetAll(K.seasonWins(c, s)))) await redis.hIncrBy(K.user(artistId), 'badges', 1);
        await done('badges');
      }
      if (!steps.hallPost) {
        const show = c === MAIN ? `the season ${s} creature` : `CH ${def.number} “${def.title}”`;
        const post = await reddit.submitCustomPost({
          title: `Hall of Fame: ${show} was ${outcome === 'ascend' ? 'Ascended' : 'Fossilized'}`,
          entry: 'default',
          postData: { kind: 'hall', c, s },
          textFallback: { text: `${show} is finished. Open this post to see the creature and its timelapse.` },
        });
        await setPostRef(post.id, { kind: 'hall', c, s });
        await done('hallPost', post.id);
      }
      if (!steps.hallCredits && steps.hallPost?.startsWith('t3_')) {
        const winners = await redis.hGetAll(K.seasonWins(c, s));
        const names: string[] = [];
        for (const [artistId, n] of Object.entries(winners).sort((x, y) => num(y[1]) - num(x[1])).slice(0, 7)) {
          const name = await redis.hGet(K.user(artistId), 'name');
          if (name) names.push(`u/${name} (${n})`);
        }
        const text = names.length ? `The parts on this creature were drawn by ${names.join(', ')}. Thank you!` : 'Every part on this one came from the starter library.';
        await stickyComment(steps.hallPost, text);
        await done('hallCredits');
      }
      if (!steps.newSeason) {
        for (const spec of def.parts) {
          for (const id of await zAll(K.lab(c, s, spec.key))) await setStatus(id, 'expired');
          await redis.del(K.lab(c, s, spec.key));
        }
        if (ends) {
          await redis.zRem(K.onAir, [c]);
          await redis.hSet(K.meta(c), { ended: '1', dayState: 'closed' });
        } else {
          const base = seededPick(BASE_PATTERNS, `${context.subredditId}|${c}|${s + 1}`) ?? 'plain';
          await redis.hSet(K.season(c, s + 1), { base });
          await redis.hSet(K.meta(c), { basePatternId: base });
        }
        await done('newSeason');
      }
    }

    // 3. Tomorrow (a rollover keeps the same drawings on the same day).
    if (!ends && !steps.nextDay) {
      if (rolled) await redis.hSet(K.day(c, s, d), { round: String(round + 1), date: today(), status: 'open', postId: '' });
      else await prepareDay(def, next.s, next.d, 0);
      await done('nextDay');
    }

    // 4. The next post.
    if (!ends && !steps.nextPost) {
      const nd = await getDay(c, next.s, next.d);
      const post = await createDayPost(def, next.s, next.d, !!nd?.casting);
      await redis.hSet(K.day(c, next.s, next.d), { postId: post.id });
      await done('nextPost', post.id);
    }
    const nextPostId = steps.nextPost ?? steps.hallPost ?? '';

    // 5. The stickied result comment. Only the winning artist is mentioned.
    if (!steps.comment && nextPostId.startsWith('t3_')) {
      const nd = ends ? null : await getDay(c, next.s, next.d);
      const todayLine = await todayQuestion(def, next.d, nd);
      let text: string;
      if (rolled) text = `Nobody voted yesterday, so the same drawings are back. ${todayLine}`;
      else if (finale) text = `The creature was ${winId === 'fossilize' ? 'Fossilized' : 'Ascended'} with ${winShare}% of the vote. It's in the Hall of Fame now. ${ends ? 'That’s the end of this show. Thanks for playing.' : `Season ${s + 1} starts today with a new body. ${todayLine}`}`;
      else {
        const [wp, lp] = await Promise.all([getPart(winId), getPart(loseId)]);
        text = `${artistLabel(wp, true)} won with ${winShare}% of the votes. ${artistLabel(lp, false)} came second with ${runnerShare}%. ${todayLine}`;
      }
      const id = await stickyComment(nextPostId, text);
      if (!ends) await redis.hSet(K.day(c, next.s, next.d), { resultCommentId: id });
      await done('comment');
    }

    // 6. Yesterday's post closes; the meta moves to tomorrow.
    if (!steps.closed) {
      if (!rolled) await redis.hSet(K.day(c, s, d), { status: 'closed' });
      if (!ends) await redis.hSet(K.meta(c), { currentSeason: String(next.s), currentDay: String(next.d), dayState: 'open' });
      await done('closed');
    }

    // 7. Flair for the winning artist (streak flair is automatic).
    if (!steps.flair) {
      const wp = winId ? await getPart(winId) : null;
      if (wp && !wp.isLibrary) await refreshFlair(wp.authorId, wp.authorName);
      await done('flair');
    }

    // Analytics: voters and non-app comments on the resolved post.
    if (!steps.analytics) {
      await note(c, s, d, { voters: String(await redis.hLen(K.votes(c, s, d))) });
      if (day.postId) {
        try {
          const post = await reddit.getPostById(day.postId as `t3_${string}`);
          const pitch = num(await redis.hGet(K.stats(c, s, d), 'pitchComments'));
          await note(c, s, d, { comments: String(Math.max(0, post.numberOfComments - pitch - (day.resultCommentId ? 1 : 0))) });
        } catch (error) {
          console.warn('comment count failed', error);
        }
      }
      await done('analytics');
    }

    await redis.set(K.resolved(c, s, d, round), '1');
    return rolled ? `rolled over day ${d}` : ends ? `finished season ${s}, off air` : `resolved season ${s} day ${d}`;
  } finally {
    await redis.del(K.resolveLock(c, s, d, round));
  }
};

const shareFor = async (c: string, s: number, d: number, partId: string): Promise<[number, number]> => {
  const day = await getDay(c, s, d);
  const tally = await tallyOf(c, s, d, day?.options ?? []);
  return [tally[partId] ?? 0, Object.values(tally).reduce((x, y) => x + y, 0)];
};

export const todayPostUrl = async (c = MAIN): Promise<string | null> => {
  const id = await todayPost(c);
  return id ? postUrl(id) : null;
};
