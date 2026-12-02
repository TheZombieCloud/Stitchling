import { redis } from '@devvit/web/server';

/*
 * Redis keys. The app runs on one subreddit. Each channel (the main show, "main", and player
 * channels "c2", "c3", …) has its own creature and schedule, so per-game keys are prefixed
 * with ch:{c}:. {s} season, {d} day in season, {r} round, {u} user id (t2_…).
 *
 * Devvit Redis has no lists, no plain sets and no way to list keys, so lists are sorted sets
 * ordered by score, sets are hashes of id -> '1', and the reset (reset.ts) walks every key
 * it can derive from the ones below.
 *
 * Per channel (prefix ch:{c}:)
 *   meta                    hash   currentSeason, currentDay, dayState, basePatternId, ended
 *   season:{s}              hash   base (the code-drawn body's pattern id; player shows use it as their body)
 *   creature:{s}            hash   slot key -> partId
 *   hist:{s}                zset   snapshot JSON -> day
 *   day:{s}:{d}             hash   slot, options (JSON list of part ids; on a finale, of suggested names), postId,
 *                                  resultCommentId, status, casting, date, round
 *   votes:{s}:{d}           hash   userId -> the option their last vote went to
 *   voteCount:{s}:{d}       hash   userId -> votes they cast that day
 *   voteAt:{s}:{d}          hash   userId -> when they last voted (ms)
 *   tally:{s}:{d}           hash   option id (a part id; on a finale, a name's id) -> votes
 *   lab:{s}:{slot}          zset   partId of each drawing waiting for that part's vote
 *   named:{s}               hash   userId -> the name they suggested for that season's creature (one each)
 *   artists:{s}             hash   non-developer artistId -> '1'
 *   seasonWins:{s}          hash   artistId -> parts of theirs that won
 *   resolved:{s}:{d}:{r}    string '1' once that day and round is resolved
 *   resolveStep:{s}:{d}:{r} hash   which resolve steps are done (and the winner, and what happened to the crown)
 *   resolveLock:{s}:{d}:{r} string short-lived: one resolve at a time
 *   liveCheck:{s}:{d}       string short-lived: the day's drawings were checked for removed posts recently
 *   stats:{s}:{d}           hash   analytics counters (stats.ts)
 *
 * Global
 *   channel:{c}             string ChannelDef JSON (player channels; main is built in code)
 *   onAir                   zset   channelId -> channel number
 *   pitch:{id}              hash   title, specs (JSON), authorId, authorName, status, createdAt, upvotes, channel
 *   pitchUp:{id}            hash   userId -> '1'
 *   pitchReports:{id}       hash   userId -> '1' (who reported a show idea)
 *   pitchReported           zset   pitchId -> number of reports, until a moderator decides
 *   pitches                 zset   pitchId -> upvotes, for every idea not yet on air
 *   user:{u}                hash   name, streak, lastVotedDay, daysVoted, artistWins, badges (crowns), createdAt,
 *                                  joined, flairOurs, flairColour
 *   tuned:{u}               string "channel|postId": the show they flipped to on a post
 *   modCache:{u}            string short-lived: whether they are a moderator
 *   part:{id}               hash   channel, authorId, authorName, name, pixels, season, slot, status, createdAt,
 *                                  createdSeason, createdDay, isLibrary, drawingPost (the drawing's Reddit post).
 *                                  A suggested name is a part too, with slot 'name' and no picture.
 *   library                 hash   partId -> JSON { slot, wins, matchups, retired } (main show starter parts)
 *   hall                    zset   finished creature JSON -> time
 *   champion                string JSON { c, s, name, voters }: the finished creature that holds the crown
 *   board:post              string the pinned Leaderboard and Hall of Fame post's id
 *   board:streaks           zset   userId -> streak when they last voted
 *   board:artists           zset   userId -> parts of theirs stitched on, all time
 *   pinned:day              string the main show's daily post that is pinned right now
 *   posts                   zset   postId -> time, for every post the app made (so a reset can delete them)
 *   postRef:{postId}        string JSON: { kind: 'day', c, s, d } | { kind: 'hall', c, s } | { kind: 'drawing', partId } | { kind: 'board' }
 *   seq:part, seq:channel, seq:pitch   counters
 */
const ch = (c: string, rest: string) => `ch:${c}:${rest}`;

export const K = {
  meta: (c: string) => ch(c, 'meta'),
  season: (c: string, s: number) => ch(c, `season:${s}`),
  creature: (c: string, s: number) => ch(c, `creature:${s}`),
  hist: (c: string, s: number) => ch(c, `hist:${s}`),
  day: (c: string, s: number, d: number) => ch(c, `day:${s}:${d}`),
  votes: (c: string, s: number, d: number) => ch(c, `votes:${s}:${d}`),
  tally: (c: string, s: number, d: number) => ch(c, `tally:${s}:${d}`),
  /** hash userId -> votes they cast that day; and userId -> when they last voted (ms). */
  voteCount: (c: string, s: number, d: number) => ch(c, `voteCount:${s}:${d}`),
  voteAt: (c: string, s: number, d: number) => ch(c, `voteAt:${s}:${d}`),
  lab: (c: string, s: number, slot: string) => ch(c, `lab:${s}:${slot}`),
  artists: (c: string, s: number) => ch(c, `artists:${s}`),
  seasonWins: (c: string, s: number) => ch(c, `seasonWins:${s}`),
  resolved: (c: string, s: number, d: number, r: number) => ch(c, `resolved:${s}:${d}:${r}`),
  resolveStep: (c: string, s: number, d: number, r: number) => ch(c, `resolveStep:${s}:${d}:${r}`),
  resolveLock: (c: string, s: number, d: number, r: number) => ch(c, `resolveLock:${s}:${d}:${r}`),
  stats: (c: string, s: number, d: number) => ch(c, `stats:${s}:${d}`),
  /** string, short-lived: set while the day's drawings were checked for removed posts recently. */
  liveCheck: (c: string, s: number, d: number) => ch(c, `liveCheck:${s}:${d}`),
  /** hash userId -> the name they suggested for that season's creature (one each). */
  named: (c: string, s: number) => ch(c, `named:${s}`),

  channel: (c: string) => `channel:${c}`,
  onAir: 'onAir',
  pitch: (id: string) => `pitch:${id}`,
  pitchUp: (id: string) => `pitchUp:${id}`,
  pitchReports: (id: string) => `pitchReports:${id}`,
  pitchReported: 'pitchReported',
  boardPost: 'board:post',
  /** string: the main show's daily post that is pinned right now. */
  pinnedDay: 'pinned:day',
  pitches: 'pitches',
  user: (u: string) => `user:${u}`,
  /** string "channel|postId": the show a viewer flipped to on a post, so the Lab opened from it follows. */
  tuned: (u: string) => `tuned:${u}`,
  part: (id: string) => `part:${id}`,
  boardStreaks: 'board:streaks',
  boardArtists: 'board:artists',
  library: 'library',
  hall: 'hall',
  /** string JSON { c, s, name, voters }: the finished creature that holds the crown. */
  champion: 'champion',
  postRef: (postId: string) => `postRef:${postId}`,
  posts: 'posts',
  seqPart: 'seq:part',
  seqChannel: 'seq:channel',
  seqPitch: 'seq:pitch',
  modCache: (u: string) => `modCache:${u}`,
};

export type DayState = 'open' | 'cutoff' | 'closed';

export type Meta = { season: number; day: number; dayState: DayState; base: string; ended: boolean };

export const getMeta = async (c: string): Promise<Meta | null> => {
  const m = await redis.hGetAll(K.meta(c));
  const season = Number(m.currentSeason);
  if (!season) return null;
  const state = m.dayState === 'cutoff' || m.dayState === 'closed' ? m.dayState : 'open';
  return { season, day: Number(m.currentDay), dayState: state, base: m.basePatternId ?? '', ended: m.ended === '1' };
};

export const num = (v: string | undefined | null) => (v ? Number(v) || 0 : 0);

/** Members of a sorted set, lowest score first. */
export const zAll = async (key: string) => (await redis.zRange(key, 0, -1)).map((m) => m.member);

export type PostRef = { kind: 'day'; c: string; s: number; d: number } | { kind: 'hall'; c: string; s: number } | { kind: 'drawing'; partId: string } | { kind: 'board' };

export const getPostRef = async (postId: string | undefined): Promise<PostRef | null> => {
  if (!postId) return null;
  const raw = await redis.get(K.postRef(postId));
  if (!raw) return null;
  try {
    const v: unknown = JSON.parse(raw);
    if (typeof v !== 'object' || v === null) return null;
    const kind = Reflect.get(v, 'kind');
    const c = String(Reflect.get(v, 'c') ?? 'main');
    if (kind === 'day') return { kind, c, s: Number(Reflect.get(v, 's')), d: Number(Reflect.get(v, 'd')) };
    if (kind === 'hall') return { kind, c, s: Number(Reflect.get(v, 's')) };
    if (kind === 'drawing') return { kind, partId: String(Reflect.get(v, 'partId')) };
    if (kind === 'board') return { kind };
  } catch {
    // fall through
  }
  return null;
};

export const isPostId = (id: string): id is `t3_${string}` => id.startsWith('t3_');

export const setPostRef = async (postId: string, ref: PostRef) => {
  await redis.set(K.postRef(postId), JSON.stringify(ref));
  await redis.zAdd(K.posts, { member: postId, score: Date.now() });
};
