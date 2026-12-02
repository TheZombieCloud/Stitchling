/** The eight votable slots, in the order days 1–8 fill them. The body is drawn by players too, and goes first. */
export const SLOTS = ['body', 'tail', 'back', 'head', 'eyes', 'mouth', 'accessory', 'aura'] as const;
export type Slot = (typeof SLOTS)[number];

/** Back to front. */
export const DRAW_ORDER = ['aura', 'tail', 'body', 'back', 'head', 'eyes', 'mouth', 'accessory'] as const;
export type Layer = (typeof DRAW_ORDER)[number];

/** 8 slot days + 1 finale day. Derived, not configured. */
export const SEASON_DAYS = SLOTS.length + 1;
export const FINALE_DAY = SEASON_DAYS;

export const isSlot = (v: unknown): v is Slot => typeof v === 'string' && (SLOTS as readonly string[]).includes(v);

/** The slot a day votes on, or null for the finale. */
export const slotForDay = (day: number): Slot | null => SLOTS[day - 1] ?? null;

export type Target = { season: number; slot: Slot };

/**
 * What the Lab draws for on a given day: the next day's slot, and on the last slot day and
 * the finale, the next creature's body.
 */
export const labTarget = (season: number, day: number): Target => {
  const next = SLOTS[day];
  return next ? { season, slot: next } : { season: season + 1, slot: SLOTS[0] };
};

/** The targets a moderator should keep checked candidates for: today's and the one after it. */
export const upcomingTargets = (season: number, day: number): Target[] => {
  const a = labTarget(season, day);
  const b = day >= FINALE_DAY ? labTarget(season + 1, 1) : labTarget(season, day + 1);
  return a.season === b.season && a.slot === b.slot ? [a] : [a, b];
};

/** One number per day across seasons, for streaks. */
export const globalDay = (season: number, day: number) => (season - 1) * SEASON_DAYS + day;

export const SLOT_TITLE: Record<Slot, string> = {
  body: 'body',
  tail: 'tail',
  back: 'back',
  head: 'head',
  eyes: 'eyes',
  mouth: 'mouth',
  accessory: 'accessory',
  aura: 'aura',
};
