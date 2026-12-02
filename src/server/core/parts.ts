import { reddit, redis } from '@devvit/web/server';
import type { PartStatus, PartView } from '../../shared/api';
import { starterParts } from '../../shared/starter';
import { MAIN } from '../../shared/channel';
import type { LibraryPart } from '../../shared/rules';
import { isSlot } from '../../shared/slots';
import { K, num, zAll } from './store';

export type Part = {
  id: string;
  channel: string;
  authorId: string;
  authorName: string;
  name: string;
  pixels: string;
  season: number;
  slot: string;
  status: PartStatus;
  createdAt: number;
  createdSeason: number;
  createdDay: number;
  pitch: string;
  isLibrary: boolean;
  checked: boolean;
  upvotes: number;
  impressions: number;
};

const STATUSES: readonly PartStatus[] = ['pending', 'approved', 'rejected', 'used', 'expired'];
const toStatus = (v: string | undefined): PartStatus => STATUSES.find((s) => s === v) ?? 'pending';

export const getPart = async (id: string): Promise<Part | null> => {
  const h = await redis.hGetAll(K.part(id));
  if (!h.pixels || !h.slot) return null;
  return {
    id,
    channel: h.channel || MAIN,
    authorId: h.authorId ?? '',
    authorName: h.authorName ?? '',
    name: h.name ?? '',
    pixels: h.pixels,
    season: num(h.season),
    slot: h.slot,
    status: toStatus(h.status),
    createdAt: num(h.createdAt),
    createdSeason: num(h.createdSeason),
    createdDay: num(h.createdDay),
    pitch: h.pitch ?? '',
    isLibrary: h.isLibrary === '1',
    checked: h.checked === '1',
    upvotes: num(h.upvotes),
    impressions: num(h.impressions),
  };
};

export const getParts = async (ids: readonly string[]): Promise<Part[]> => (await Promise.all([...new Set(ids)].map(getPart))).filter((p): p is Part => !!p);

export const view = (p: Part): PartView => ({
  id: p.id,
  name: p.name,
  slot: p.slot,
  artist: p.isLibrary ? null : p.authorName,
  isLibrary: p.isLibrary,
  pixels: p.pixels,
});

export const views = async (ids: readonly string[]): Promise<Record<string, PartView>> => {
  const out: Record<string, PartView> = {};
  for (const p of await getParts(ids)) out[p.id] = view(p);
  return out;
};

export const newPartId = async () => `p${await redis.incrBy(K.seqPart, 1)}`;

export const savePart = async (p: Part) => {
  await redis.hSet(K.part(p.id), {
    channel: p.channel,
    authorId: p.authorId,
    authorName: p.authorName,
    name: p.name,
    pixels: p.pixels,
    season: String(p.season),
    slot: p.slot,
    status: p.status,
    createdAt: String(p.createdAt),
    createdSeason: String(p.createdSeason),
    createdDay: String(p.createdDay),
    pitch: p.pitch,
    isLibrary: p.isLibrary ? '1' : '0',
    checked: p.checked ? '1' : '0',
    upvotes: String(p.upvotes),
    impressions: String(p.impressions),
  });
};

export const setStatus = (id: string, status: PartStatus) => redis.hSet(K.part(id), { status });

/** Puts a drawing in its channel's pool for its (season, slot). */
export const enterPool = async (p: Part) => {
  if (p.status !== 'approved' || p.isLibrary) return;
  await redis.zAdd(K.lab(p.channel, p.season, p.slot), { member: p.id, score: p.createdAt });
};

/**
 * A drawing stays in the running while its Reddit post is up: removing the post (by a
 * moderator or by Reddit) takes the drawing out, and so does having no post at all. If
 * Reddit can't be reached the drawing stays in rather than being thrown out.
 */
export const isLive = async (p: Part): Promise<boolean> => {
  const postId = await redis.hGet(K.part(p.id), 'drawingPost');
  let gone = !postId;
  if (postId) {
    try {
      const post = await reddit.getPostById(postId as `t3_${string}`);
      gone = post.isRemoved() || post.isSpam();
    } catch (error) {
      console.warn('reading a drawing post failed', p.id, error);
    }
  }
  if (!gone) return true;
  await setStatus(p.id, 'rejected');
  await redis.zRem(K.lab(p.channel, p.season, p.slot), [p.id]);
  return false;
};

/** Approved, unused player drawings for a channel's (season, slot). */
export const labPool = async (c: string, season: number, slot: string): Promise<Part[]> =>
  (await getParts(await zAll(K.lab(c, season, slot)))).filter((p) => p.status === 'approved' && !p.isLibrary);

type LibraryRecord = { slot: string; wins: number; matchups: number; retired: boolean };

const parseLibrary = (raw: string | undefined): LibraryRecord | null => {
  if (!raw) return null;
  try {
    const v: unknown = JSON.parse(raw);
    if (typeof v !== 'object' || v === null) return null;
    const slot = Reflect.get(v, 'slot');
    if (!isSlot(slot)) return null;
    return { slot, wins: Number(Reflect.get(v, 'wins')) || 0, matchups: Number(Reflect.get(v, 'matchups')) || 0, retired: Reflect.get(v, 'retired') === true };
  } catch {
    return null;
  }
};

/** The main show's starter library for a slot (player channels have none: they cast instead). */
export const libraryFor = async (slot: string): Promise<LibraryPart[]> => {
  const all = await redis.hGetAll(K.library);
  return Object.entries(all)
    .map(([id, raw]) => ({ id, rec: parseLibrary(raw) }))
    .filter((x): x is { id: string; rec: LibraryRecord } => !!x.rec && x.rec.slot === slot)
    .map(({ id, rec }) => ({ id, wins: rec.wins, matchups: rec.matchups, retired: rec.retired }));
};

export const getLibraryRecord = async (id: string) => parseLibrary(await redis.hGet(K.library, id));

export const setLibraryRecord = (id: string, rec: LibraryRecord) => redis.hSet(K.library, { [id]: JSON.stringify(rec) });

/** Adds a part to the main show's library (approved and checked by definition). */
export const addLibraryPart = async (slot: string, name: string, pixels: string, authorId: string, authorName: string) => {
  const id = await newPartId();
  await savePart({
    id,
    channel: MAIN,
    authorId,
    authorName,
    name,
    pixels,
    season: 0,
    slot,
    status: 'approved',
    createdAt: Date.now(),
    createdSeason: 0,
    createdDay: 0,
    pitch: '',
    isLibrary: true,
    checked: true,
    upvotes: 0,
    impressions: 0,
  });
  await setLibraryRecord(id, { slot, wins: 0, matchups: 0, retired: false });
  return id;
};

/** The starter library (src/shared/starter.ts), added once for each slot the library has nothing for. */
export const seedLibrary = async (n: number) => {
  const all = await redis.hGetAll(K.library);
  const have = new Set(Object.values(all).map((r) => parseLibrary(r)?.slot));
  for (const s of starterParts(n)) if (!have.has(s.slot)) await addLibraryPart(s.slot, s.name, s.pixels, '', 'library');
};
