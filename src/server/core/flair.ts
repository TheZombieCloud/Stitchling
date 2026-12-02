import { context, reddit, redis } from '@devvit/web/server';
import { flairText, shownStreak } from '../../shared/rules';
import { getMeta, K } from './store';
import { getUser } from './users';
import { globalDay } from '../../shared/slots';
import { MAIN } from '../../shared/channel';

/*
 * Streak flair is automatic: every voter gets it (the developer's choice). A user has one
 * flair per subreddit, so it is a single string: badges, streak, artist wins. It is only
 * written over no flair or the flair Stitchling set itself (user:{u}.flairOurs), so a flair
 * the member or a moderator chose is never replaced.
 */

const currentFlair = async (username: string) => {
  const sub = await reddit.getCurrentSubreddit();
  return (await sub.getUserFlair({ usernames: [username] })).users[0]?.flairText ?? '';
};

export const refreshFlair = async (userId: string, username: string): Promise<void> => {
  try {
    const u = await getUser(userId);
    const meta = await getMeta(MAIN);
    const today = meta ? globalDay(meta.season, meta.day) : 0;
    const text = flairText(u.badges, shownStreak(u.streak, u.lastVotedDay, today), u.artistWins);
    const ours = (await redis.hGet(K.user(userId), 'flairOurs')) ?? '';
    const current = await currentFlair(username);
    if (current === text) return;
    if (current && current !== ours) return;
    await reddit.setUserFlair({ subredditName: context.subredditName, username, text, backgroundColor: '#172629', textColor: 'light' });
    await redis.hSet(K.user(userId), { flairOurs: text });
  } catch (error) {
    console.warn('flair update failed', error);
  }
};

/** Removes Stitchling's flair (delete my data), only if it is still the one we set. */
export const removeOurFlair = async (userId: string, username: string): Promise<void> => {
  try {
    const ours = await redis.hGet(K.user(userId), 'flairOurs');
    if (ours && (await currentFlair(username)) === ours) await reddit.removeUserFlair(context.subredditName, username);
  } catch (error) {
    console.warn('flair removal failed', error);
  }
  await redis.hDel(K.user(userId), ['flairOurs']);
};
