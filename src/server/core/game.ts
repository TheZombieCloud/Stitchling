import { context, redis } from '@devvit/web/server';
import type { CreatureMap, DayState as DayView, HallEntry, LabTarget, ShowLink, Snapshot, StateResponse, VoteResponse } from '../../shared/api';
import { isBasePattern, type BasePattern } from '../../shared/art';
import { finaleDay, isChannelDef, MAIN, nextPart, partForDay, type ChannelDef } from '../../shared/channel';
import { getConfig } from '../../shared/config';
import { cutoffMinutes, minutesIn, nextStreak, share, shownStreak } from '../../shared/rules';
import { globalDay, labTarget } from '../../shared/slots';
import { getBoard } from './board';
import { getDef, onAir, rememberTune } from './channels';
import { refreshFlair } from './flair';
import { getPart, views } from './parts';
import { getMeta, getPostRef, K, num, zAll, type DayState, type Meta } from './store';
import { getUser, isMod, tooYoungDays, viewer } from './users';

export type Day = {
  c: string;
  s: number;
  d: number;
  slot: string;
  /** Every drawing in the day's vote (on the finale: 'fossilize' and 'ascend'). */
  options: string[];
  postId: string;
  status: DayState;
  casting: boolean;
  date: string;
  round: number;
  resultCommentId: string;
};

const parseOptions = (raw: string | undefined): string[] => {
  try {
    const v: unknown = JSON.parse(raw ?? '[]');
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && x !== '') : [];
  } catch {
    return [];
  }
};

export const getDay = async (c: string, s: number, d: number): Promise<Day | null> => {
  const h = await redis.hGetAll(K.day(c, s, d));
  if (!h.date) return null;
  const status = h.status === 'cutoff' || h.status === 'closed' ? h.status : 'open';
  return {
    c,
    s,
    d,
    slot: h.slot ?? '',
    options: parseOptions(h.options),
    postId: h.postId ?? '',
    status,
    casting: h.casting === '1',
    date: h.date ?? '',
    round: num(h.round),
    resultCommentId: h.resultCommentId ?? '',
  };
};

/** Time left today, from the configured day boundary and Lab cutoff. */
const timers = () => {
  const cfg = getConfig();
  const now = new Date();
  const mins = minutesIn(cfg.DAY_TIMEZONE, now);
  const secs = now.getUTCSeconds() * 1000 + now.getUTCMilliseconds();
  const cut = cutoffMinutes(cfg.LAB_CUTOFF_TIME);
  return { closesIn: Math.max(0, (1440 - mins) * 60_000 - secs), cutoffIn: mins < cut ? (cut - mins) * 60_000 - secs : 0 };
};

/** Votes for each option of a day (0 for an option nobody has voted for). */
export const tallyOf = async (c: string, s: number, d: number, options: readonly string[]): Promise<Record<string, number>> => {
  const t = await redis.hGetAll(K.tally(c, s, d));
  return Object.fromEntries(options.map((id) => [id, Math.max(0, num(t[id]))]));
};

/** Options with the leaders first (ties keep their entry order), and each one's standing against the leader. Never counts. */
export const standingOf = (options: readonly string[], tally: Record<string, number>) => {
  const order = options.map((id, i) => ({ id, i, n: tally[id] ?? 0 })).sort((x, y) => y.n - x.n || x.i - y.i);
  const top = order[0]?.n ?? 0;
  return { options: order.map((o) => o.id), standing: Object.fromEntries(order.map((o) => [o.id, top ? o.n / top : 0])) };
};

export const postUrl = (postId: string) => `https://www.reddit.com/r/${context.subredditName}/comments/${postId.replace(/^t3_/, '')}`;

const toMap = (c: unknown): CreatureMap => {
  const out: CreatureMap = {};
  if (typeof c === 'object' && c !== null) for (const [k, v] of Object.entries(c)) if (typeof v === 'string') out[k] = v;
  return out;
};

const parseSnapshot = (raw: unknown): Snapshot | null => {
  try {
    const v: unknown = typeof raw === 'string' ? JSON.parse(raw) : raw;
    if (typeof v !== 'object' || v === null) return null;
    const winner: unknown = Reflect.get(v, 'winner');
    return { day: Number(Reflect.get(v, 'day')), creature: toMap(Reflect.get(v, 'creature')), winner: typeof winner === 'string' ? winner : null, share: Number(Reflect.get(v, 'share')) || 0 };
  } catch {
    return null;
  }
};

export const history = async (c: string, s: number): Promise<Snapshot[]> => (await zAll(K.hist(c, s))).map(parseSnapshot).filter((x): x is Snapshot => !!x);

export const creatureOf = async (c: string, s: number): Promise<CreatureMap> => redis.hGetAll(K.creature(c, s));

export const baseOf = async (c: string, s: number): Promise<BasePattern> => {
  const b = await redis.hGet(K.season(c, s), 'base');
  return isBasePattern(b) ? b : 'plain';
};

const parseHall = (raw: string): HallEntry | null => {
  try {
    const v: unknown = JSON.parse(raw);
    if (typeof v !== 'object' || v === null) return null;
    const def: unknown = Reflect.get(v, 'def');
    if (!isChannelDef(def)) return null;
    const base = Reflect.get(v, 'base');
    const hist: unknown = Reflect.get(v, 'history');
    const credits: unknown = Reflect.get(v, 'credits');
    return {
      def,
      season: Number(Reflect.get(v, 'season')),
      outcome: Reflect.get(v, 'outcome') === 'ascend' ? 'ascend' : 'fossilize',
      base: isBasePattern(base) ? base : 'plain',
      creature: toMap(Reflect.get(v, 'creature')),
      history: Array.isArray(hist) ? hist.map(parseSnapshot).filter((x): x is Snapshot => !!x) : [],
      credits: Array.isArray(credits)
        ? credits
            .map((cr: unknown) => {
              if (typeof cr !== 'object' || cr === null) return null;
              const artist = Reflect.get(cr, 'artist');
              return {
                slot: String(Reflect.get(cr, 'slot')),
                name: String(Reflect.get(cr, 'name') ?? Reflect.get(cr, 'slot')),
                part: String(Reflect.get(cr, 'part')),
                artist: typeof artist === 'string' ? artist : null,
                share: Number(Reflect.get(cr, 'share')) || 0,
              };
            })
            .filter((x): x is HallEntry['credits'][number] => !!x)
        : [],
    };
  } catch {
    return null;
  }
};

export const hallEntries = async (): Promise<HallEntry[]> => (await zAll(K.hall)).map(parseHall).filter((x): x is HallEntry => !!x).reverse();

/** What the Lab draws for on a channel's current day. */
export const labTargetOf = (c: string, def: ChannelDef, meta: Meta, casting: boolean): LabTarget | null => {
  if (c === MAIN) {
    const t = labTarget(meta.season, meta.day);
    return { channel: c, season: t.season, slot: t.slot, name: t.slot, nextSeason: t.season > meta.season };
  }
  const spec = nextPart(def, meta.day, casting);
  return spec ? { channel: c, season: meta.season, slot: spec.key, name: spec.name, nextSeason: false } : null;
};

/** Today's post of a channel, if it has one. */
export const todayPost = async (c: string): Promise<string | null> => {
  const meta = await getMeta(c);
  if (!meta || meta.ended) return null;
  const day = await getDay(c, meta.season, meta.day);
  return day?.postId || null;
};

/** Every show on air, the main show first, and whether this viewer has voted on each today. */
export const lineup = async (userId: string | null): Promise<ShowLink[]> => {
  const out: ShowLink[] = [];
  for (const c of await onAir()) {
    const [def, meta] = await Promise.all([getDef(c), getMeta(c)]);
    if (!def || !meta || meta.ended) continue;
    const day = await getDay(c, meta.season, meta.day);
    const vote = userId ? await redis.hGet(K.votes(c, meta.season, meta.day), userId) : undefined;
    out.push({ id: c, number: def.number, title: def.title, day: meta.day, days: finaleDay(def), casting: !!day?.casting, voted: !!vote });
  }
  return out;
};

/**
 * Everything a post shows (GET /api/state). Never includes a vote count. `tune` asks for
 * another show on air instead of the post's own: its day today, shown in place.
 */
export const getState = async (tune?: string): Promise<StateResponse> => {
  const cfg = getConfig();
  const v = viewer();
  const subreddit = context.subredditName;
  const postId = context.postId;
  const ref = await getPostRef(postId);
  const mod = await isMod(v);
  const mainToday = await todayPost(MAIN);

  // The pinned leaderboard post: more rows than the panel on a daily post.
  if (ref?.kind === 'board') return { kind: 'board', subreddit, board: await getBoard(8), todayUrl: mainToday ? postUrl(mainToday) : null };
  if (ref?.kind === 'hall') {
    const entries = (await hallEntries()).filter((e) => e.def.id === ref.c && e.season === ref.s);
    const ids = entries.flatMap((e) => [...Object.values(e.creature), ...e.history.flatMap((h) => Object.values(h.creature))]);
    return { kind: 'hall', subreddit, n: cfg.LAB_GRID_SIZE, entries, parts: await views(ids), todayUrl: mainToday ? postUrl(mainToday) : null };
  }
  if (ref?.kind === 'drawing') {
    const p = await getPart(ref.partId);
    const def = (p ? await getDef(p.channel) : null) ?? (await getDef(MAIN));
    const visible = p && (p.status === 'approved' || p.status === 'used' || p.authorId === v?.id);
    const today = p ? await todayPost(p.channel) : mainToday;
    if (!def) return { kind: 'none', subreddit, isMod: mod };
    return {
      kind: 'drawing',
      subreddit,
      n: cfg.LAB_GRID_SIZE,
      def,
      part: visible && p ? (await views([p.id]))[p.id] ?? null : null,
      status: p?.status ?? null,
      todayUrl: today ? postUrl(today) : null,
    };
  }

  const home = ref?.kind === 'day' ? ref.c : MAIN;
  const tuned = tune && tune !== home && (await onAir()).includes(tune) ? tune : null;
  if (v) await rememberTune(v.id, tuned);
  const c = tuned ?? home;
  const [def, meta] = await Promise.all([getDef(c), getMeta(c)]);
  const s = !tuned && ref?.kind === 'day' ? ref.s : meta?.season;
  const d = !tuned && ref?.kind === 'day' ? ref.d : meta?.day;
  if (!def || !meta || !s || !d) return { kind: 'none', subreddit, isMod: mod };
  const day = await getDay(c, s, d);
  if (!day) return { kind: 'none', subreddit, isMod: mod };

  // Another show flipped to in place is always its day today; the post's own may be an old day.
  const isCurrent = !meta.ended && meta.season === s && meta.day === d && (!!tuned || day.postId === postId);
  const status: DayState = isCurrent ? meta.dayState : 'closed';
  const finale = d === finaleDay(def);
  const [creature, base, hist] = await Promise.all([creatureOf(c, s), baseOf(c, s), finale ? history(c, s) : Promise.resolve([])]);
  const optionIds = finale || day.casting ? [] : day.options;
  const histIds = hist.flatMap((h) => Object.values(h.creature));
  const parts = await views([...Object.values(creature), ...optionIds, ...histIds]);
  const spec = partForDay(def, d);
  const tally = await tallyOf(c, s, d, day.options);
  const board = standingOf(day.options, tally);

  let last: string | null = null;
  let streak = 0;
  let young: number | null = null;
  let joined = false;
  let votes = 0;
  let voteIn = 0;
  if (v) {
    const [rawVote, u, y] = await Promise.all([redis.hGet(K.votes(c, s, d), v.id), getUser(v.id), tooYoungDays(v)]);
    last = rawVote && day.options.includes(rawVote) ? rawVote : null;
    const mainMeta = (await getMeta(MAIN)) ?? meta;
    streak = shownStreak(u.streak, u.lastVotedDay, globalDay(mainMeta.season, mainMeta.day));
    young = y;
    joined = (await redis.hGet(K.user(v.id), 'joined')) === '1';
    votes = num(await redis.hGet(K.voteCount(c, s, d), v.id));
    voteIn = waitFor(num(await redis.hGet(K.voteAt(c, s, d), v.id)));
  }

  let result: DayView['result'] = null;
  if (status === 'closed' && !day.casting) {
    const total = Object.values(tally).reduce((x, y) => x + y, 0);
    const w = await redis.hGet(K.resolveStep(c, s, d, day.round), 'winner');
    result = { winner: w && day.options.includes(w) ? w : null, top: board.options.slice(0, 3).map((id) => ({ id, share: share(tally[id] ?? 0, total) })), rolledOver: total === 0 };
  }
  let yesterday: DayView['yesterday'] = null;
  if (v && isCurrent && d > 1) {
    const prev = await getDay(c, s, d - 1);
    const pick = await redis.hGet(K.votes(c, s, d - 1), v.id);
    const w = prev ? await redis.hGet(K.resolveStep(c, s, d - 1, prev.round), 'winner') : undefined;
    const prevSpec = partForDay(def, d - 1);
    if (prev && prevSpec && pick && w && prev.options.includes(w)) {
      const won = await getPart(w);
      yesterday = { pick, won: pick === w, partName: won?.name ?? '', slot: prevSpec.name };
    }
  }

  const today = isCurrent ? null : await todayPost(c);
  const todayUrl = today && today !== postId ? postUrl(today) : !isCurrent && mainToday ? postUrl(mainToday) : null;
  const state: DayView = {
    kind: 'day',
    subreddit,
    def,
    season: s,
    day: d,
    slot: finale ? null : spec?.key ?? null,
    slotName: finale ? null : spec?.name ?? null,
    status,
    casting: day.casting,
    n: cfg.LAB_GRID_SIZE,
    base,
    creature,
    parts,
    options: board.options,
    standing: board.standing,
    me: { loggedIn: !!v, tooYoungDays: young, minAgeDays: cfg.MIN_ACCOUNT_AGE_DAYS, voted: votes > 0, last, votes, voteIn, streak, isMod: mod, joined },
    labTarget: isCurrent ? labTargetOf(c, def, meta, day.casting) : null,
    ...timers(),
    result,
    todayUrl,
    yesterday,
    history: hist,
    lineup: await lineup(v?.id ?? null),
    userActions: cfg.USER_ACTIONS_APPROVED,
    queue: mod ? (await redis.zCard(K.reported)) + (await redis.zCard(K.pitchReported)) : 0,
  };
  return state;
};

export class VoteError extends Error {}

/** Milliseconds until a player who last voted at `last` may vote again. */
const waitFor = (last: number) => (last ? Math.max(0, last + getConfig().VOTE_COOLDOWN_MINUTES * 60_000 - Date.now()) : 0);

/**
 * One vote for any option of a show's day today: the post's own show, or (`tune`) another
 * show on air that the post has flipped to. A player gets one vote every
 * VOTE_COOLDOWN_MINUTES and may spend each on any drawing; there is no daily cap. The first
 * vote of the day also moves their streak. The option with the most votes wins.
 */
export const castVote = async (option: unknown, tune?: string): Promise<VoteResponse> => {
  const v = viewer();
  if (!v) throw new VoteError('Log in to vote');
  const ref = await getPostRef(context.postId);
  if (ref?.kind !== 'day') throw new VoteError('Voting is closed on this post');
  const tuned = tune && tune !== ref.c && (await onAir()).includes(tune) ? tune : null;
  const c = tuned ?? ref.c;
  const meta = await getMeta(c);
  const s = tuned ? (meta?.season ?? 0) : ref.s;
  const d = tuned ? (meta?.day ?? 0) : ref.d;
  if (!meta || meta.ended || s !== meta.season || d !== meta.day || meta.dayState === 'closed') throw new VoteError('Voting is closed on this post');
  const day = await getDay(c, s, d);
  if (!day || (!tuned && day.postId !== context.postId)) throw new VoteError('Voting is closed on this post');
  if (day.casting) throw new VoteError('No vote yet: this part still needs drawings');
  if (typeof option !== 'string' || !day.options.includes(option)) throw new VoteError('Pick one of today’s drawings');
  const young = await tooYoungDays(v);
  if (young !== null) throw new VoteError(`Accounts need to be ${getConfig().MIN_ACCOUNT_AGE_DAYS} days old to vote`);

  // Streaks count days voted on any channel, on the main show's calendar.
  const mainMeta = (await getMeta(MAIN)) ?? meta;
  const today = globalDay(mainMeta.season, mainMeta.day);
  for (let attempt = 0; attempt < 5; attempt++) {
    // Watching the voter's own key serialises one user's votes without blocking anyone else.
    const tx = await redis.watch(K.user(v.id));
    const [lastAt, u] = await Promise.all([redis.hGet(K.voteAt(c, s, d), v.id), getUser(v.id)]);
    const wait = waitFor(num(lastAt));
    if (wait > 0) {
      await tx.unwatch();
      throw new VoteError(`You can vote again in ${Math.ceil(wait / 60_000)} min`);
    }
    const first = !lastAt;
    const streak = nextStreak(u.streak, u.lastVotedDay, today);
    await tx.multi();
    await tx.hSet(K.votes(c, s, d), { [v.id]: option });
    await tx.hIncrBy(K.tally(c, s, d), option, 1);
    await tx.hIncrBy(K.voteCount(c, s, d), v.id, 1);
    await tx.hSet(K.voteAt(c, s, d), { [v.id]: String(Date.now()) });
    await tx.hSet(K.user(v.id), { streak: String(streak), lastVotedDay: String(today), name: v.name, votedAt: String(Date.now()) });
    try {
      const res = await tx.exec();
      if (!res) continue;
    } catch (error) {
      console.warn('vote transaction retry', error);
      continue;
    }
    await redis.zAdd(K.boardStreaks, { member: v.id, score: streak });
    if (first) await refreshFlair(v.id, v.name);
    const board = standingOf(day.options, await tallyOf(c, s, d, day.options));
    return { last: option, votes: num(await redis.hGet(K.voteCount(c, s, d), v.id)), voteIn: getConfig().VOTE_COOLDOWN_MINUTES * 60_000, streak, ...board };
  }
  throw new VoteError('Busy, try again');
};
