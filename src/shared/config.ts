/*
 * Every tunable value in Stitchling (docs/SPEC.md section 8). The developer sets these;
 * nothing here is picked by the code. A value left as TODO_SET makes the server refuse to
 * start (see getConfig), so a missing value fails loudly instead of silently defaulting.
 */
export const TODO_SET = 'TODO_SET';
type Todo = typeof TODO_SET;

export const RAW_CONFIG = {
  /** Timezone of the day boundary (IANA name). */
  DAY_TIMEZONE: 'UTC' as string | Todo,
  /** When the Lab stops taking drawings and names each day, "HH:MM" in DAY_TIMEZONE. Voting stays open until the day ends. */
  LAB_CUTOFF_TIME: '23:55' as string | Todo,
  /** Minimum account age to vote, suggest a name and upvote show ideas. 0 means no limit. */
  MIN_ACCOUNT_AGE_DAYS: 0 as number | Todo,
  /** Drawing grid width and height (the mockup shows 16; the developer chose 32 for more detail). */
  LAB_GRID_SIZE: 32 as number | Todo,
  /** Library win rate (0–1) that retires a library part. */
  LIBRARY_RETIRE_RATE: 0.8 as number | Todo,
  /** Matchups before a library part can be retired. */
  LIBRARY_MIN_MATCHUPS: 10 as number | Todo,
  /** Usernames excluded from artist counts and badges (the developer's own accounts). */
  DEV_ACCOUNTS: [] as string[] | Todo,
  /** Player channels on air at once, beside the main show (the developer chose 4). */
  MAX_PLAYER_CHANNELS: 4 as number | Todo,
  /** Minutes a player waits between votes on one show. Each vote can go to any drawing. There is no daily cap. */
  VOTE_COOLDOWN_MINUTES: 5 as number | Todo,
  /**
   * Turn on once Reddit has approved the app to act as the player. Until then, anything done
   * "as the user" (joining the subreddit) would really be done by the app's own account, so
   * the Join button stays hidden.
   */
  USER_ACTIONS_APPROVED: false as boolean,
};

export type Config = {
  DAY_TIMEZONE: string;
  LAB_CUTOFF_TIME: string;
  MIN_ACCOUNT_AGE_DAYS: number;
  LAB_GRID_SIZE: number;
  LIBRARY_RETIRE_RATE: number;
  LIBRARY_MIN_MATCHUPS: number;
  DEV_ACCOUNTS: string[];
  MAX_PLAYER_CHANNELS: number;
  VOTE_COOLDOWN_MINUTES: number;
  USER_ACTIONS_APPROVED: boolean;
};

type Raw = { [K in keyof Config]: Config[K] | Todo };

/** Names of the values still left as TODO_SET or invalid, with the reason. */
export const configProblems = (raw: Raw = RAW_CONFIG): string[] => {
  const problems: string[] = [];
  for (const [name, value] of Object.entries(raw)) if (value === TODO_SET) problems.push(`${name} is TODO_SET`);
  const num = (name: keyof Config, ok: (n: number) => boolean, rule: string) => {
    const v = raw[name];
    if (v !== TODO_SET && (typeof v !== 'number' || !Number.isFinite(v) || !ok(v))) problems.push(`${name} must be ${rule}`);
  };
  const int = (n: number) => Number.isInteger(n);
  num('MIN_ACCOUNT_AGE_DAYS', (n) => n >= 0, 'a number >= 0');
  num('LAB_GRID_SIZE', (n) => int(n) && n >= 8 && n <= 64, 'an integer from 8 to 64');
  num('LIBRARY_RETIRE_RATE', (n) => n >= 0 && n <= 1, 'a number from 0 to 1');
  num('LIBRARY_MIN_MATCHUPS', (n) => int(n) && n >= 1, 'an integer >= 1');
  num('MAX_PLAYER_CHANNELS', (n) => int(n) && n >= 0, 'an integer >= 0');
  num('VOTE_COOLDOWN_MINUTES', (n) => n >= 0, 'a number >= 0');
  const cutoff = raw.LAB_CUTOFF_TIME;
  if (cutoff !== TODO_SET && !/^([01]\d|2[0-3]):[0-5]\d$/.test(cutoff)) problems.push('LAB_CUTOFF_TIME must be "HH:MM"');
  const tz = raw.DAY_TIMEZONE;
  if (tz !== TODO_SET) {
    try {
      new Intl.DateTimeFormat('en-CA', { timeZone: tz });
    } catch {
      problems.push('DAY_TIMEZONE must be an IANA timezone');
    }
  }
  const dev = raw.DEV_ACCOUNTS;
  if (dev !== TODO_SET && (!Array.isArray(dev) || dev.some((u) => typeof u !== 'string'))) problems.push('DEV_ACCOUNTS must be a list of usernames');
  return problems;
};

/** The checked config. Throws, naming every unset value, until the developer has set them all. */
export const parseConfig = (raw: Raw): Config => {
  const problems = configProblems(raw);
  const t = raw;
  if (
    problems.length ||
    t.DAY_TIMEZONE === TODO_SET ||
    t.LAB_CUTOFF_TIME === TODO_SET ||
    t.MIN_ACCOUNT_AGE_DAYS === TODO_SET ||
    t.LAB_GRID_SIZE === TODO_SET ||
    t.LIBRARY_RETIRE_RATE === TODO_SET ||
    t.LIBRARY_MIN_MATCHUPS === TODO_SET ||
    t.DEV_ACCOUNTS === TODO_SET ||
    t.MAX_PLAYER_CHANNELS === TODO_SET ||
    t.VOTE_COOLDOWN_MINUTES === TODO_SET
  ) {
    throw new Error(`Stitchling config is not set (src/shared/config.ts): ${problems.join('; ')}`);
  }
  return {
    DAY_TIMEZONE: t.DAY_TIMEZONE,
    LAB_CUTOFF_TIME: t.LAB_CUTOFF_TIME,
    MIN_ACCOUNT_AGE_DAYS: t.MIN_ACCOUNT_AGE_DAYS,
    LAB_GRID_SIZE: t.LAB_GRID_SIZE,
    LIBRARY_RETIRE_RATE: t.LIBRARY_RETIRE_RATE,
    LIBRARY_MIN_MATCHUPS: t.LIBRARY_MIN_MATCHUPS,
    DEV_ACCOUNTS: t.DEV_ACCOUNTS.map((u) => u.toLowerCase()),
    MAX_PLAYER_CHANNELS: t.MAX_PLAYER_CHANNELS,
    VOTE_COOLDOWN_MINUTES: t.VOTE_COOLDOWN_MINUTES,
    USER_ACTIONS_APPROVED: t.USER_ACTIONS_APPROVED === true,
  };
};

let cached: Config | null = null;
export const getConfig = (): Config => (cached ??= parseConfig(RAW_CONFIG));
