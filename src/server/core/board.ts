import { reddit, redis } from '@devvit/web/server';
import type { BoardResponse, BoardRow } from '../../shared/api';
import { MAIN } from '../../shared/channel';
import { getConfig } from '../../shared/config';
import { shownStreak } from '../../shared/rules';
import { globalDay } from '../../shared/slots';
import { getMeta, K, num } from './store';
import { getUser, viewer } from './users';

/*
 * The leaderboard: the artists with the most parts stitched onto creatures (all time, every
 * show), and the longest voting streaks still alive today. Both are kept as sorted sets, so
 * reading the top few never walks every player.
 */

const ROWS = 5;

/** The highest-scored members of a sorted set. */
const top = async (key: string, count: number) => redis.zRange(key, 0, count - 1, { by: 'rank', reverse: true });

export class JoinError extends Error {}

/** GET /api/board, and the leaderboard post (which shows more rows). */
export const getBoard = async (rows = ROWS): Promise<BoardResponse> => {
  const v = viewer();
  const mainMeta = await getMeta(MAIN);
  const today = mainMeta ? globalDay(mainMeta.season, mainMeta.day) : 0;

  const artists: BoardRow[] = [];
  for (const m of await top(K.boardArtists, rows)) {
    const name = await redis.hGet(K.user(m.member), 'name');
    if (name && m.score > 0) artists.push({ name, value: m.score });
  }

  // A stored streak may have lapsed since that player last voted, so read more than we show
  // and keep the ones still alive.
  const streaks: BoardRow[] = [];
  for (const m of await top(K.boardStreaks, rows * 4)) {
    const h = await redis.hGetAll(K.user(m.member));
    const live = shownStreak(num(h.streak), num(h.lastVotedDay), today);
    if (h.name && live > 0) streaks.push({ name: h.name, value: live });
  }
  streaks.sort((a, b) => b.value - a.value);

  let me: BoardResponse['me'] = null;
  if (v) {
    const u = await getUser(v.id);
    me = { name: v.name, wins: u.artistWins, streak: shownStreak(u.streak, u.lastVotedDay, today) };
  }
  return { artists, streaks: streaks.slice(0, rows), me };
};

/**
 * POST /api/join: the player pressed "Join". Subscribes them to this subreddit, as them. Only
 * offered once Reddit has approved the app to act as the player (until then the call would
 * subscribe the app's own account).
 */
export const joinSubreddit = async (): Promise<{ joined: true }> => {
  const v = viewer();
  if (!v) throw new JoinError('Log in to join');
  if (!getConfig().USER_ACTIONS_APPROVED) throw new JoinError('Use the Join button at the top of the subreddit');
  await reddit.subscribeToCurrentSubreddit();
  await redis.hSet(K.user(v.id), { joined: '1' });
  return { joined: true };
};
