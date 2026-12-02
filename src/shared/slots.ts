/** The eight votable slots, in the order days 1–8 fill them. The body is drawn by players too, and goes first. */
export const SLOTS = ['body', 'tail', 'back', 'head', 'eyes', 'mouth', 'accessory', 'aura'] as const;
export type Slot = (typeof SLOTS)[number];

/** Back to front. */
export const DRAW_ORDER = ['aura', 'tail', 'body', 'back', 'head', 'eyes', 'mouth', 'accessory'] as const;

/** 8 slot days + 1 finale day. Derived, not configured. */
export const SEASON_DAYS = SLOTS.length + 1;

export const isSlot = (v: unknown): v is Slot => typeof v === 'string' && (SLOTS as readonly string[]).includes(v);

export type Target = { season: number; slot: Slot };

/**
 * What the Lab draws for on a given day: the next day's slot, and on the last slot day and
 * the finale, the next creature's body.
 */
export const labTarget = (season: number, day: number): Target => {
  const next = SLOTS[day];
  return next ? { season, slot: next } : { season: season + 1, slot: SLOTS[0] };
};

/** One number per day across seasons, for streaks. */
export const globalDay = (season: number, day: number) => (season - 1) * SEASON_DAYS + day;
