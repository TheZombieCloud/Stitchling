import { context, redis } from '@devvit/web/server';
import { finaleDay, MAIN } from '../../shared/channel';
import { hash32, NAME_MAX, STARTER_NAMES, tidyName } from '../../shared/rules';
import { getDef, onAir } from './channels';
import { addOption, getDay, removeOption } from './game';
import { getPart, newPartId, savePart, setStatus, type Part } from './parts';
import { count } from './stats';
import { getMeta, getPostRef, K } from './store';
import { isMod, tooYoungDays, viewer } from './users';
import { getConfig } from '../../shared/config';

/*
 * The finale: the finished creature gets a name. Players suggest names and vote on them
 * exactly as they vote on drawings. A name is stored as a part with no picture (slot
 * 'name'), so the vote, the standings, the "not your own" rule and the result all work the
 * same way. Two starter names open the vote, so there is always something to vote on; a
 * player's name always comes before a starter one.
 *
 * The crown: the finished creature whose naming day drew the most voters holds it (shown in
 * gold; every other finished creature is stone) until a later creature draws more.
 */

export class NameError extends Error {}

const namePart = (c: string, s: number, d: number, id: string, name: string, author: { id: string; name: string } | null): Part => ({
  id,
  channel: c,
  authorId: author?.id ?? '',
  authorName: author?.name ?? '',
  name,
  // a part record needs something here; a name has no picture
  pixels: '0',
  season: s,
  slot: 'name',
  status: 'used',
  createdAt: Date.now(),
  createdSeason: s,
  createdDay: d,
  isLibrary: !author,
});

/** Two starter names for a finale, picked by a fixed draw for this subreddit, show and season. */
export const starterNames = async (c: string, s: number, d: number): Promise<string[]> => {
  const picks = [...STARTER_NAMES].sort((x, y) => hash32(`${context.subredditId}|${c}|${s}|${x}`) - hash32(`${context.subredditId}|${c}|${s}|${y}`)).slice(0, 2);
  const ids: string[] = [];
  for (const name of picks) {
    const id = await newPartId();
    await savePart(namePart(c, s, d, id, name, null));
    ids.push(id);
  }
  return ids;
};

/** POST /api/name: a player suggests a name for the finished creature. It joins today's vote at once. */
export const suggestName = async (raw: unknown, tune?: string): Promise<{ id: string; name: string }> => {
  const v = viewer();
  if (!v) throw new NameError('Log in to suggest a name');
  const ref = await getPostRef(context.postId);
  const home = ref?.kind === 'day' ? ref.c : MAIN;
  const c = tune && tune !== home && (await onAir()).includes(tune) ? tune : home;
  const [def, meta] = await Promise.all([getDef(c), getMeta(c)]);
  if (!def || !meta || meta.ended || meta.day !== finaleDay(def) || meta.dayState !== 'open') throw new NameError('Names can only be suggested on the finale, while its vote is open');
  const day = await getDay(c, meta.season, meta.day);
  if (!day || day.status === 'closed') throw new NameError('Names can only be suggested on the finale, while its vote is open');
  if ((await tooYoungDays(v)) !== null) throw new NameError(`Accounts need to be ${getConfig().MIN_ACCOUNT_AGE_DAYS} days old to suggest a name`);
  const name = tidyName(raw);
  if (!name) throw new NameError(`A name is 2 to ${NAME_MAX} letters, numbers or spaces`);
  // one name per player per creature
  if (await redis.hGet(K.named(c, meta.season), v.id)) throw new NameError('You’ve already suggested a name for this creature');
  for (const id of day.options) if ((await getPart(id))?.name.toLowerCase() === name.toLowerCase()) throw new NameError('That name is already in the vote');
  const id = await newPartId();
  await savePart(namePart(c, meta.season, meta.day, id, name, v));
  if (!(await addOption(c, meta.season, meta.day, id))) {
    await setStatus(id, 'expired');
    throw new NameError('The vote closed just before your name arrived');
  }
  await redis.hSet(K.named(c, meta.season), { [v.id]: id });
  await count(c, meta.season, meta.day, 'names');
  return { id, name };
};

/** POST /api/mod/name: a moderator takes a suggested name out of the vote. */
export const removeName = async (id: unknown): Promise<{ ok: true }> => {
  const v = viewer();
  if (!v || !(await isMod(v))) throw new NameError('Moderators only');
  const part = typeof id === 'string' ? await getPart(id) : null;
  if (!part || part.slot !== 'name') throw new NameError('That name isn’t in a vote');
  await removeOption(part.channel, part.createdSeason, part.createdDay, part.id);
  await setStatus(part.id, 'rejected');
  return { ok: true };
};
