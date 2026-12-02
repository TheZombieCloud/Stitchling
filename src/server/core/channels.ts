import { context, redis } from '@devvit/web/server';
import { isChannelDef, MAIN, mainDef, type ChannelDef } from '../../shared/channel';
import { getConfig } from '../../shared/config';
import { K, zAll } from './store';

/** The definition of a channel: the main show from the spec, player channels from their pitch. */
export const getDef = async (c: string): Promise<ChannelDef | null> => {
  if (c === MAIN) return mainDef(getConfig().LAB_GRID_SIZE);
  const raw = await redis.get(K.channel(c));
  if (!raw) return null;
  try {
    const v: unknown = JSON.parse(raw);
    return isChannelDef(v) ? v : null;
  } catch {
    return null;
  }
};

/** Channels on air, the main show first. */
export const onAir = async (): Promise<string[]> => {
  const ids = await zAll(K.onAir);
  return [...ids.filter((c) => c === MAIN), ...ids.filter((c) => c !== MAIN)];
};

export const playerChannelsOnAir = async () => (await onAir()).filter((c) => c !== MAIN).length;

export const saveDef = (def: ChannelDef) => redis.set(K.channel(def.id), JSON.stringify(def));

/**
 * A post can show any show on air ("flip channels"). The server remembers which one a viewer
 * flipped to on which post, for a few hours, so the Lab opened from that post draws for the
 * show they were looking at. null forgets it.
 */
export const rememberTune = async (userId: string, c: string | null): Promise<void> => {
  if (!c) await redis.del(K.tuned(userId));
  else await redis.set(K.tuned(userId), `${c}|${context.postId ?? ''}`, { expiration: new Date(Date.now() + 6 * 3600_000) });
};

export const tunedChannel = async (userId: string): Promise<string | null> => {
  const raw = await redis.get(K.tuned(userId));
  if (!raw) return null;
  const [c, post] = raw.split('|');
  return c && post === (context.postId ?? '') && (await onAir()).includes(c) ? c : null;
};
