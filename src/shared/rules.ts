/*
 * Pure game rules (docs/SPEC.md section 4). No Redis, no Reddit: the server feeds these
 * the data and stores what they return, and the tests call them directly. Every tunable
 * number is passed in from config; none is chosen here.
 */

/** FNV-1a, 32-bit. Deterministic seeds for tie-breaks and base pattern picks. */
export const hash32 = (text: string): number => {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
};

export const seededPick = <T>(items: readonly T[], seed: string): T | undefined =>
  items.length ? items[hash32(seed) % items.length] : undefined;

export const share = (n: number, total: number) => (total > 0 ? Math.round((n / total) * 100) : 0);

/** One streak update when a user votes on global day `today`. */
export const nextStreak = (streak: number, lastVotedDay: number, today: number): number => {
  if (lastVotedDay === today) return streak;
  return lastVotedDay === today - 1 ? streak + 1 : 1;
};

/** The streak to show: it lapses once a day goes by without a vote. */
export const shownStreak = (streak: number, lastVotedDay: number, today: number): number =>
  lastVotedDay >= today - 1 ? streak : 0;

/** The single flair string (users get one flair per subreddit). */
export const flairText = (badges: number, streak: number, artistWins: number): string =>
  `Stitchling · ${badges} ${badges === 1 ? 'badge' : 'badges'} · ${streak}-day streak · ${artistWins} ${artistWins === 1 ? 'win' : 'wins'}`;

export type LibraryPart = { id: string; matchups: number; wins: number; retired: boolean };

/** A library part is retired once it wins too often over enough matchups. */
export const shouldRetire = (part: LibraryPart, retireRate: number, minMatchups: number) =>
  part.matchups >= minMatchups && part.wins / part.matchups > retireRate;

/** Calendar date (YYYY-MM-DD) in a timezone. */
export const dateIn = (timeZone: string, at: Date): string =>
  new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(at);

/** Minutes past midnight in a timezone. */
export const minutesIn = (timeZone: string, at: Date): number => {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(at);
  const h = Number(parts.find((p) => p.type === 'hour')?.value ?? 0);
  const m = Number(parts.find((p) => p.type === 'minute')?.value ?? 0);
  return h * 60 + m;
};

export const cutoffMinutes = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

export const accountOldEnough = (createdAt: Date, minDays: number, now: Date) =>
  now.getTime() - createdAt.getTime() >= minDays * 86_400_000;
