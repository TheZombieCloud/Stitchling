import { context, reddit, redis } from '@devvit/web/server';
import { getConfig } from '../../shared/config';
import { accountOldEnough } from '../../shared/rules';
import { K, num } from './store';

export type Viewer = { id: `t2_${string}`; name: string } | null;

export const viewer = (): Viewer => (context.userId && context.username ? { id: context.userId, name: context.username } : null);

export const isDevName = (name: string) => getConfig().DEV_ACCOUNTS.includes(name.toLowerCase());

/** Moderator of this subreddit (cached for 10 minutes). */
export const isMod = async (v: Viewer): Promise<boolean> => {
  if (!v) return false;
  const cached = await redis.get(K.modCache(v.id));
  if (cached) return cached === '1';
  let mod = false;
  try {
    const user = await reddit.getUserById(v.id);
    const perms = user ? await user.getModPermissionsForSubreddit(context.subredditName) : [];
    mod = perms.length > 0;
  } catch (error) {
    console.warn('mod check failed', error);
  }
  await redis.set(K.modCache(v.id), mod ? '1' : '0', { expiration: new Date(Date.now() + 600_000) });
  return mod;
};

/** Days until the account may vote and upvote, or null if it already may (User.createdAt). */
export const tooYoungDays = async (v: Viewer): Promise<number | null> => {
  if (!v) return null;
  const min = getConfig().MIN_ACCOUNT_AGE_DAYS;
  let created = num(await redis.hGet(K.user(v.id), 'createdAt'));
  if (!created) {
    const user = await reddit.getUserById(v.id);
    created = user ? user.createdAt.getTime() : Date.now();
    await redis.hSet(K.user(v.id), { createdAt: String(created), name: v.name });
  }
  const now = new Date();
  if (accountOldEnough(new Date(created), min, now)) return null;
  return Math.max(1, Math.ceil((created + min * 86_400_000 - now.getTime()) / 86_400_000));
};

export type UserRecord = { streak: number; lastVotedDay: number; artistWins: number; badges: number; /** Days they have voted on, in all. */ daysVoted: number };

export const getUser = async (id: string): Promise<UserRecord> => {
  const h = await redis.hGetAll(K.user(id));
  return {
    streak: num(h.streak),
    lastVotedDay: num(h.lastVotedDay),
    artistWins: num(h.artistWins),
    badges: num(h.badges),
    // players from before this was counted have at least their streak
    daysVoted: Math.max(num(h.daysVoted), num(h.streak)),
  };
};
