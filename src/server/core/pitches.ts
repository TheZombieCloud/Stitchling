import { redis } from '@devvit/web/server';
import type { PitchesResponse, PitchView } from '../../shared/api';
import { isBasePattern } from '../../shared/art';
import { MAIN, specsFromPitch, type ChannelDef, type SlotSpec } from '../../shared/channel';
import { getConfig } from '../../shared/config';
import { playerChannelsOnAir } from './channels';
import { lineup } from './game';
import { getMeta, K, num, zAll } from './store';
import { isMod, tooYoungDays, viewer } from './users';

/*
 * Pitches (show ideas): a player's prompt and parts for a new channel. An idea is visible
 * and can be upvoted the moment it is pitched; the most-upvoted one goes on air when a
 * player channel slot is free (season.ts launchChannels). Nothing waits for a moderator and
 * there is no minimum number of upvotes. Players can report an idea: a reported idea is
 * hidden for the reporter and can't go on air until a moderator keeps it; a moderator can
 * remove any idea.
 */
export class PitchError extends Error {}

type Status = PitchView['status'];
export type StoredPitch = { id: string; title: string; specs: SlotSpec[]; authorId: string; authorName: string; status: Status; createdAt: number; upvotes: number; channel: number };

const toStatus = (v: string | undefined): Status => (v === 'approved' || v === 'rejected' || v === 'aired' ? v : 'pending');

export const getPitch = async (id: string): Promise<StoredPitch | null> => {
  const h = await redis.hGetAll(K.pitch(id));
  if (!h.title || !h.specs) return null;
  let specs: SlotSpec[] = [];
  try {
    const v: unknown = JSON.parse(h.specs);
    if (Array.isArray(v)) specs = v.filter((s): s is SlotSpec => typeof s === 'object' && s !== null && typeof Reflect.get(s, 'key') === 'string');
  } catch {
    return null;
  }
  return { id, title: h.title, specs, authorId: h.authorId ?? '', authorName: h.authorName ?? '', status: toStatus(h.status), createdAt: num(h.createdAt), upvotes: num(h.upvotes), channel: num(h.channel) };
};

const defOf = (p: StoredPitch): ChannelDef => ({ id: `pitch-${p.id}`, number: p.channel, title: p.title, author: p.authorName, parts: p.specs });

const toView = async (p: StoredPitch, userId: string | null): Promise<PitchView> => ({
  id: p.id,
  title: p.title,
  author: p.authorName,
  def: defOf(p),
  status: p.status,
  upvoted: userId ? (await redis.hGet(K.pitchUp(p.id), userId)) === '1' : false,
  mine: !!userId && p.authorId === userId,
  channel: p.channel || null,
});

/** POST /api/pitch */
export const submitPitch = async (body: unknown): Promise<{ id: string }> => {
  const v = viewer();
  if (!v) throw new PitchError('Log in to pitch a show');
  const parsed = specsFromPitch(body, getConfig().LAB_GRID_SIZE);
  if ('error' in parsed) throw new PitchError(parsed.error);
  const id = `s${await redis.incrBy(K.seqPitch, 1)}`;
  await redis.hSet(K.pitch(id), {
    title: parsed.title,
    specs: JSON.stringify(parsed.specs),
    authorId: v.id,
    authorName: v.name,
    status: 'approved',
    createdAt: String(Date.now()),
    upvotes: '0',
  });
  await redis.zAdd(K.pitches, { member: id, score: 0 });
  return { id };
};

/** GET /api/pitches: every idea not yet on air, most upvoted first, minus the ones this player reported. */
export const listPitches = async (): Promise<PitchesResponse> => {
  const cfg = getConfig();
  const v = viewer();
  const open = (await redis.zRange(K.pitches, 0, -1)).sort((a, b) => b.score - a.score).map((m) => m.member);
  const out: PitchView[] = [];
  for (const id of open) {
    const p = await getPitch(id);
    if (!p || p.status !== 'approved') continue;
    if (v && (await redis.hGet(K.pitchReports(id), v.id)) === '1') continue;
    out.push(await toView(p, v?.id ?? null));
  }
  const egg = (await getMeta(MAIN))?.base;
  return {
    pitches: out,
    onNow: await lineup(v?.id ?? null),
    slotsFree: Math.max(0, cfg.MAX_PLAYER_CHANNELS - (await playerChannelsOnAir())),
    n: cfg.LAB_GRID_SIZE,
    egg: isBasePattern(egg) ? egg : 'plain',
    loggedIn: !!v,
    tooYoungDays: await tooYoungDays(v),
  };
};

/** POST /api/pitch/report: flag a show idea for the moderators. It disappears for the reporter at once. */
export const reportPitch = async (id: unknown): Promise<{ ok: true }> => {
  const v = viewer();
  if (!v) throw new PitchError('Log in to report');
  const p = typeof id === 'string' ? await getPitch(id) : null;
  if (!p || p.status !== 'approved') throw new PitchError('That show isn’t up for votes');
  if (p.authorId === v.id) throw new PitchError('That’s your own show');
  await redis.hSet(K.pitchReports(p.id), { [v.id]: '1' });
  await redis.zAdd(K.pitchReported, { member: p.id, score: await redis.hLen(K.pitchReports(p.id)) });
  return { ok: true };
};

/** POST /api/pitch/upvote: toggle; no upvoting your own; account-age rule as for voting. */
export const togglePitchUpvote = async (id: unknown): Promise<{ upvoted: boolean }> => {
  const v = viewer();
  if (!v) throw new PitchError('Log in to upvote');
  if ((await tooYoungDays(v)) !== null) throw new PitchError(`Accounts need to be ${getConfig().MIN_ACCOUNT_AGE_DAYS} days old to upvote`);
  const p = typeof id === 'string' ? await getPitch(id) : null;
  if (!p || p.status !== 'approved') throw new PitchError('That show isn’t up for votes');
  if (p.authorId === v.id) throw new PitchError('You can’t upvote your own show');
  const had = (await redis.hGet(K.pitchUp(p.id), v.id)) === '1';
  if (had) await redis.hDel(K.pitchUp(p.id), [v.id]);
  else await redis.hSet(K.pitchUp(p.id), { [v.id]: '1' });
  const n = Math.max(0, await redis.hIncrBy(K.pitch(p.id), 'upvotes', had ? -1 : 1));
  await redis.zAdd(K.pitches, { member: p.id, score: n });
  return { upvoted: !had };
};

/** The most upvoted idea that nobody has an open report against (ties: the earlier pitch). */
export const topPitch = async (): Promise<StoredPitch | null> => {
  let best: StoredPitch | null = null;
  const reported = new Set(await zAll(K.pitchReported));
  for (const id of await zAll(K.pitches)) {
    const p = await getPitch(id);
    if (!p || p.status !== 'approved' || reported.has(id)) continue;
    if (!best || p.upvotes > best.upvotes || (p.upvotes === best.upvotes && p.createdAt < best.createdAt)) best = p;
  }
  return best;
};

export const markAired = async (id: string, channel: number) => {
  await redis.hSet(K.pitch(id), { status: 'aired', channel: String(channel) });
  await redis.zRem(K.pitches, [id]);
  await redis.zRem(K.pitchReported, [id]);
};

/** Moderators: every idea not yet on air, reported ones first (most reports first), then most upvoted. */
export const pendingPitches = async (): Promise<PitchView[]> => {
  const out: PitchView[] = [];
  for (const id of await zAll(K.pitches)) {
    const p = await getPitch(id);
    if (p && p.status === 'approved') out.push({ ...(await toView(p, null)), reports: await redis.hLen(K.pitchReports(id)) });
  }
  const ups = new Map<string, number>();
  for (const m of await redis.zRange(K.pitches, 0, -1)) ups.set(m.member, m.score);
  return out.sort((a, b) => (b.reports ?? 0) - (a.reports ?? 0) || (ups.get(b.id) ?? 0) - (ups.get(a.id) ?? 0));
};

/** POST /api/mod/pitch: "approve" keeps an idea (and dismisses its reports); "reject" removes it. */
export const reviewPitch = async (id: unknown, action: unknown): Promise<{ status: Status }> => {
  if (!(await isMod(viewer()))) throw new PitchError('Moderators only');
  const p = typeof id === 'string' ? await getPitch(id) : null;
  if (!p) throw new PitchError('Unknown show');
  await redis.zRem(K.pitchReported, [p.id]);
  if (action === 'approve') {
    await redis.del(K.pitchReports(p.id));
    return { status: p.status };
  }
  await redis.hSet(K.pitch(p.id), { status: 'rejected' });
  await redis.zRem(K.pitches, [p.id]);
  return { status: 'rejected' };
};
