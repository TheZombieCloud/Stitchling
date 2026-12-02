import { redis } from '@devvit/web/server';
import { K } from './store';

/*
 * The crown: the finished creature whose naming day (its finale) drew the most voters holds
 * it, and is shown in gold; every other finished creature is stone. A later creature takes it
 * by drawing more voters.
 */

export type Champion = { c: string; s: number; name: string; voters: number };

export const getChampion = async (): Promise<Champion | null> => {
  const raw = await redis.get(K.champion);
  if (!raw) return null;
  try {
    const v: unknown = JSON.parse(raw);
    if (typeof v !== 'object' || v === null) return null;
    const c = Reflect.get(v, 'c');
    const name = Reflect.get(v, 'name');
    if (typeof c !== 'string' || typeof name !== 'string') return null;
    return { c, s: Number(Reflect.get(v, 's')) || 0, name, voters: Number(Reflect.get(v, 'voters')) || 0 };
  } catch {
    return null;
  }
};

/**
 * A creature has just been named with `voters` players voting. It takes the crown if nobody
 * holds it yet, or if it drew more voters than the holder did. Returns who holds it now and
 * whether it changed hands.
 */
export const claimCrown = async (c: string, s: number, name: string, voters: number): Promise<{ holder: Champion; took: boolean; before: Champion | null }> => {
  const before = await getChampion();
  if (before && before.c === c && before.s === s) return { holder: before, took: true, before: null };
  if (before && voters <= before.voters) return { holder: before, took: false, before };
  const holder = { c, s, name, voters };
  await redis.set(K.champion, JSON.stringify(holder));
  return { holder, took: true, before };
};
