import { context, reddit, redis } from '@devvit/web/server';
import { MAIN } from '../../shared/channel';
import { getDef } from './channels';
import { removeOurFlair } from './flair';
import { K, num, zAll } from './store';

/*
 * "Reset everything" (mod menu, for testing): deletes every post the app made here and
 * wipes the game's data, so "Start season" begins again from nothing.
 *
 * Devvit Redis cannot list its keys, so this walks them: every channel, season, day and
 * round; every part and pitch by its counter; every user it can find a trace of.
 * The flair Stitchling gave each player is taken off too (never one they chose themselves).
 */

/** Deletes (or, failing that, removes) one post. True if it is gone. */
const isPostId = (id: string): id is `t3_${string}` => id.startsWith('t3_');

const dropPost = async (id: `t3_${string}`): Promise<boolean> => {
  try {
    const post = await reddit.getPostById(id);
    try {
      await post.delete();
    } catch {
      // if the app can't delete it, it can still remove it as a moderator
      await post.remove();
    }
    return true;
  } catch (error) {
    console.warn('reset: could not remove post', id, error);
    return false;
  }
};

const delAll = async (keys: string[]) => {
  for (let i = 0; i < keys.length; i += 50) await redis.del(...keys.slice(i, i + 50));
};

/** `runner` is the moderator pressing the button: their flair goes too, even if an earlier reset already forgot them. */
export const resetAll = async (runner?: { id: string; name: string }): Promise<{ posts: number; flairs: number }> => {
  // ---- posts: the ones recorded as they were made, plus anything else the app's account posted here
  const postIds = new Set(await zAll(K.posts));
  try {
    const app = await reddit.getAppUser();
    if (app) {
      const mine = await reddit.getPostsByUser({ username: app.username, limit: 300, pageSize: 100 }).all();
      for (const p of mine) if (p.subredditName === context.subredditName) postIds.add(p.id);
    }
  } catch (error) {
    console.warn('reset: could not list the app account’s posts', error);
  }

  const keys: string[] = [];
  const userIds = new Set<string>();
  // an artist who never voted has no name on their own record, only on their drawings
  const names = new Map<string, string>();

  // ---- every channel: the main show, and player shows c2, c3, …
  const channels = [MAIN];
  for (let i = 2; i <= num(await redis.get(K.seqChannel)) + 2; i++) channels.push(`c${i}`);
  for (const c of channels) {
    const meta = await redis.hGetAll(K.meta(c));
    const def = await getDef(c);
    const seasons = num(meta.currentSeason) + 1;
    const days = (def?.parts.length ?? 8) + 1;
    for (let s = 1; s <= seasons; s++) {
      keys.push(K.season(c, s), K.creature(c, s), K.hist(c, s), K.artists(c, s), K.seasonWins(c, s), K.named(c, s));
      for (const part of def?.parts ?? []) keys.push(K.lab(c, s, part.key));
      for (let d = 1; d <= days; d++) {
        const day = await redis.hGetAll(K.day(c, s, d));
        if (day.postId) postIds.add(day.postId);
        for (const u of await redis.hKeys(K.votes(c, s, d))) userIds.add(u);
        keys.push(K.day(c, s, d), K.votes(c, s, d), K.voteCount(c, s, d), K.voteAt(c, s, d), K.tally(c, s, d), K.stats(c, s, d));
        for (let r = 0; r <= num(day.round) + 1; r++) keys.push(K.resolved(c, s, d, r), K.resolveStep(c, s, d, r), K.resolveLock(c, s, d, r));
      }
    }
    keys.push(K.meta(c), K.channel(c));
  }

  // ---- every drawing and every show idea, by their counters
  for (let i = 1; i <= num(await redis.get(K.seqPart)); i++) {
    const id = `p${i}`;
    const part = await redis.hGetAll(K.part(id));
    if (part.authorId) userIds.add(part.authorId);
    if (part.authorId && part.authorName) names.set(part.authorId, part.authorName);
    if (part.drawingPost) postIds.add(part.drawingPost);
    keys.push(K.part(id));
  }
  for (let i = 1; i <= num(await redis.get(K.seqPitch)); i++) {
    const id = `s${i}`;
    const author = await redis.hGet(K.pitch(id), 'authorId');
    if (author) userIds.add(author);
    keys.push(K.pitch(id), K.pitchUp(id), K.pitchReports(id));
  }

  // ---- every player the game has a trace of
  for (const u of [...(await zAll(K.boardStreaks)), ...(await zAll(K.boardArtists))]) userIds.add(u);
  if (runner) {
    userIds.add(runner.id);
    names.set(runner.id, runner.name);
  }
  // take off the flair the game gave each of them (never one a person chose)
  let flairs = 0;
  for (const u of userIds) {
    const name = (await redis.hGet(K.user(u), 'name')) ?? names.get(u);
    if (name && (await removeOurFlair(u, name))) flairs++;
    keys.push(K.user(u), K.tuned(u), K.modCache(u));
  }

  const board = await redis.get(K.boardPost);
  if (board) postIds.add(board);
  for (const id of postIds) keys.push(K.postRef(id));

  // The data goes first: if deleting many posts runs out of time, the game is already wiped,
  // and running the reset again finds the posts that are left.
  keys.push(K.onAir, K.pitchReported, K.boardPost, K.pinnedDay, K.pitches, K.boardStreaks, K.boardArtists, K.library, K.hall, K.champion, K.posts, K.seqPart, K.seqChannel, K.seqPitch, 'startLock', 'stats:season');
  await delAll(keys);

  let posts = 0;
  const ids = [...postIds].filter(isPostId);
  for (let i = 0; i < ids.length; i += 8) posts += (await Promise.all(ids.slice(i, i + 8).map(dropPost))).filter(Boolean).length;
  return { posts, flairs };
};
