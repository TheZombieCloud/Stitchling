import { context, reddit, redis } from '@devvit/web/server';
import { flairLook, isOurFlair, shownStreak } from '../../shared/rules';
import { getMeta, K } from './store';
import { getUser } from './users';
import { globalDay } from '../../shared/slots';
import { MAIN } from '../../shared/channel';

/*
 * Streak flair is automatic: every voter gets it (the developer's choice). A user has one
 * flair per subreddit, so it is a single short string: a rank (by days voted in all, with a
 * louder colour the longer they have played), then streak, artist wins and crowns (stored as `badges`). It is only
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
    const look = flairLook(u.daysVoted, shownStreak(u.streak, u.lastVotedDay, today), u.artistWins, u.badges);
    const text = look.text;
    const [ours = '', oursColour = ''] = await Promise.all([redis.hGet(K.user(userId), 'flairOurs'), redis.hGet(K.user(userId), 'flairColour')]);
    const current = await currentFlair(username);
    // nothing to do if the words and the colour are already the ones we would set
    if (current === text && oursColour === look.backgroundColor) return;
    // someone else's flair is left alone; ours is recognised by the record of it, or by its format
    if (current && current !== ours && !isOurFlair(current)) return;
    await reddit.setUserFlair({ subredditName: context.subredditName, username, text, backgroundColor: look.backgroundColor, textColor: look.textColor });
    await redis.hSet(K.user(userId), { flairOurs: text, flairColour: look.backgroundColor });
  } catch (error) {
    console.warn('flair update failed', error);
  }
};

/** Removes Stitchling's flair (delete my data, reset), only if the flair they have is one we set. True if it was removed. */
export const removeOurFlair = async (userId: string, username: string): Promise<boolean> => {
  let removed = false;
  try {
    const ours = await redis.hGet(K.user(userId), 'flairOurs');
    const current = await currentFlair(username);
    if (current && (current === ours || isOurFlair(current))) {
      await reddit.removeUserFlair(context.subredditName, username);
      removed = true;
    }
  } catch (error) {
    console.warn('flair removal failed', error);
  }
  await redis.hDel(K.user(userId), ['flairOurs']);
  return removed;
};
