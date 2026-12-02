import { redis } from '@devvit/web/server';
import { SEASON_DAYS } from '../../shared/slots';
import { K, num } from './store';
import { MAIN } from '../../shared/channel';

/*
 * Analytics (docs/SPEC.md section 9), logged from day one.
 *
 *   stats:{s}:{d}  hash
 *     voteChanges, submissions, approvals, rejections, libraryFallbacks, pitchComments,
 *     drawingPosts, modSessions, modSeconds, pvp ('1' if both options were player drawings),
 *     comments (non-app comments on the day's post, counted at resolve), voters (at resolve),
 *     libraryWinRate:{partId} (logged at resolve)
 *   stats:season  hash  s{S}:firstTailFromPrevFinal -> '1' | '0'
 *
 * Unique voters and returning voters are computed from the votes hashes when the report is
 * asked for, so nothing extra is stored for them.
 */
export type Counter =
  | 'voteChanges'
  | 'submissions'
  | 'approvals'
  | 'rejections'
  | 'reports'
  | 'libraryFallbacks'
  | 'pitchComments'
  | 'drawingPosts'
  | 'modSessions'
  | 'modSeconds';

export const count = async (c: string, s: number, d: number, what: Counter, by = 1) => {
  try {
    await redis.hIncrBy(K.stats(c, s, d), what, by);
  } catch (error) {
    console.warn('stat failed', what, error);
  }
};

export const note = async (c: string, s: number, d: number, fields: Record<string, string>) => {
  try {
    await redis.hSet(K.stats(c, s, d), fields);
  } catch (error) {
    console.warn('stat note failed', error);
  }
};

const voters = async (s: number, d: number) => new Set(await redis.hKeys(K.votes(MAIN, s, d)));

const overlap = (a: Set<string>, b: Set<string>) => [...a].filter((x) => b.has(x)).length;

/** A plain-text report on the main show for moderators (mod menu "Stitchling: stats"). */
export const report = async (season: number, today: number): Promise<string> => {
  const lines: string[] = [];
  const day1 = await voters(season, 1);
  const seasonVoters = new Set<string>();
  const artists = await redis.hLen(K.artists(MAIN, season));
  for (let d = 1; d <= Math.min(today, SEASON_DAYS); d++) {
    const st = await redis.hGetAll(K.stats(MAIN, season, d));
    const v = await voters(season, d);
    v.forEach((x) => seasonVoters.add(x));
    lines.push(
      `Day ${d}: ${v.size} voters, ${num(st.voteChanges)} changes, ${num(st.submissions)} drawings (${num(st.approvals)} approved, ${num(st.rejections)} rejected), ` +
        `${num(st.libraryFallbacks)} library fallbacks, pvp ${st.pvp === '1' ? 'yes' : 'no'}, ${num(st.pitchComments)} pitch comments, ` +
        `${st.comments ?? '?'} other comments, mod ${Math.round(num(st.modSeconds) / 60)} min in ${num(st.modSessions)} sessions`
    );
  }
  const d2 = await voters(season, 2);
  const d5 = await voters(season, 5);
  lines.push(`Day-1 voters back on day 2: ${overlap(day1, d2)} of ${day1.size}; on day 5: ${overlap(day1, d5)}`);
  lines.push(`Distinct non-developer artists this season: ${artists}`);
  if (season > 1) {
    const prev = new Set<string>();
    for (let d = 1; d <= SEASON_DAYS; d++) (await voters(season - 1, d)).forEach((x) => prev.add(x));
    lines.push(`Season ${season - 1} voters back on season ${season} day 1: ${overlap(prev, day1)} of ${prev.size}`);
    const tail = await redis.hGet('stats:season', `s${season}:firstTailFromPrevFinal`);
    lines.push(`Season ${season}'s body was drawn on the last two days of season ${season - 1}: ${tail === undefined ? 'not decided yet' : tail === '1' ? 'yes' : 'no'}`);
  }
  return lines.join('\n');
};
