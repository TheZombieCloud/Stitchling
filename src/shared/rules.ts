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

/**
 * Flair ranks, by how many days a player has voted in all. The longer they have been around,
 * the louder the flair's colour: from a pale grey to gold. Every colour is light with dark
 * text, because Reddit can show flair text dark whatever text colour is asked for.
 */
export const FLAIR_RANKS = [
  { days: 30, name: 'Legend', backgroundColor: '#ffcf2e', textColor: 'dark' },
  { days: 14, name: 'Weaver', backgroundColor: '#ff8fb0', textColor: 'dark' },
  { days: 7, name: 'Tailor', backgroundColor: '#c9a6ff', textColor: 'dark' },
  { days: 3, name: 'Stitcher', backgroundColor: '#8fc1ff', textColor: 'dark' },
  { days: 0, name: 'Thread', backgroundColor: '#d5d9df', textColor: 'dark' },
] as const;

export type FlairLook = { text: string; backgroundColor: string; textColor: 'light' | 'dark' };

/**
 * The single flair (users get one per subreddit): the rank, then the streak, the parts of
 * theirs that won, and their crowns (one for each creature with a part of theirs that took
 * the crown), each left out while it is zero. "Tailor 🔥7 🏆2 ⭐1".
 */
export const flairLook = (daysVoted: number, streak: number, artistWins: number, badges: number): FlairLook => {
  const rank = FLAIR_RANKS.find((r) => daysVoted >= r.days) ?? FLAIR_RANKS[FLAIR_RANKS.length - 1]!;
  const bits = [rank.name, streak > 0 ? `🔥${streak}` : '', artistWins > 0 ? `🏆${artistWins}` : '', badges > 0 ? `⭐${badges}` : ''];
  return { text: bits.filter(Boolean).join(' '), backgroundColor: rank.backgroundColor, textColor: rank.textColor };
};

/**
 * True for a flair Stitchling wrote, in today's format or the first one ("Stitchling · 1 badge
 * · 4-day streak · 2 wins"). Used when the record of which flair we set has been lost (a reset),
 * so the game can still update or remove its own flair without touching one a person chose.
 */
export const isOurFlair = (text: string): boolean => text.startsWith('Stitchling · ') || FLAIR_RANKS.some((r) => text === r.name || text.startsWith(`${r.name} `));

/** Post flair: one look per kind of post the app makes, so the subreddit can be read (and filtered) at a glance. Light colours, dark text. */
export const POST_FLAIR = {
  live: { backgroundColor: '#ff8095', textColor: 'dark' },
  wanted: { backgroundColor: '#8fc1ff', textColor: 'dark' },
  finale: { backgroundColor: '#ffcf2e', textColor: 'dark' },
  ended: { backgroundColor: '#d5d9df', textColor: 'dark' },
  drawing: { backgroundColor: '#c9a6ff', textColor: 'dark' },
  hall: { backgroundColor: '#ffcf2e', textColor: 'dark' },
  board: { backgroundColor: '#9be3c0', textColor: 'dark' },
} as const;
export type PostFlairKind = keyof typeof POST_FLAIR;

const capital = (word: string) => word.charAt(0).toUpperCase() + word.slice(1);

/** A daily post's flair: "Day 4 · Head", "Finale", "Drawings wanted · Fins"; a player show's starts with its channel. */
export const dayFlair = (show: number, day: number, part: string | null, casting: boolean, ended: boolean): { kind: PostFlairKind; text: string } => {
  const ch = show > 1 ? `CH ${show} · ` : '';
  const what = part === null ? 'Finale' : casting ? `Drawings wanted · ${capital(part)}` : `Day ${day} · ${capital(part)}`;
  if (ended) return { kind: 'ended', text: `${ch}${what} · Ended` };
  return { kind: part === null ? 'finale' : casting ? 'wanted' : 'live', text: `${ch}${what}` };
};
/** A drawing post's flair: "Drawing · Head". */
export const drawingFlair = (part: string) => `Drawing · ${capital(part)}`;

/** The longest name a finished creature can be given. */
export const NAME_MAX = 20;
/** Starter names for a finale, so the naming vote always has something in it. */
export const STARTER_NAMES = ['Patches', 'Button', 'Bobbin', 'Thimble', 'Scraps', 'Seams', 'Velcro', 'Stitch', 'Tassel', 'Zigzag'] as const;
/** A suggested name, tidied: 2 to NAME_MAX letters, numbers, spaces, apostrophes, dots or hyphens. '' if it isn't one. */
export const tidyName = (raw: unknown): string => {
  if (typeof raw !== 'string') return '';
  const name = raw.replace(/\s+/g, ' ').trim();
  return name.length >= 2 && name.length <= NAME_MAX && /^[\p{L}\p{N}][\p{L}\p{N} '’.-]*$/u.test(name) ? name : '';
};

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
