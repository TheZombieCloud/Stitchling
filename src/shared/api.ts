import type { BasePattern, Pixels } from './art';
import type { ChannelDef } from './channel';

export type PartStatus = 'pending' | 'approved' | 'rejected' | 'used' | 'expired';

export type PartView = {
  id: string;
  name: string;
  /** The part's slot key in its channel (a main-show slot name, or p1…p7). */
  slot: string;
  /** Username of the artist, or null for a library part. */
  artist: string | null;
  isLibrary: boolean;
  pixels: Pixels;
};

/** slot key -> partId; the parts themselves are in `parts`. */
export type CreatureMap = Record<string, string>;

/** What the Lab is drawing for: a channel's (season, slot), with the part's name. */
export type LabTarget = { channel: string; season: number; slot: string; name: string; nextSeason: boolean };

export type Me = {
  loggedIn: boolean;
  /** Days still needed before this account may vote; null if old enough. */
  tooYoungDays: number | null;
  /** MIN_ACCOUNT_AGE_DAYS, for the "accounts need to be X days old" note. */
  minAgeDays: number;
  /** They have voted on this show today (for the streak and the tick on its channel). */
  voted: boolean;
  /** The drawing their last vote went to, if any. */
  last: string | null;
  /** How many votes they have cast on this show today. */
  votes: number;
  /** Milliseconds until they may vote again (0 = now). */
  voteIn: number;
  streak: number;
  isMod: boolean;
  /** The player has already joined the subreddit through the app's Join button. */
  joined: boolean;
};

/** One finished day: the creature after it, the drawing that won and its share of the votes (0 to 100). */
export type Snapshot = { day: number; creature: CreatureMap; winner: string | null; share: number };

/** Another channel on air, for the ticker. */
/** One show on air, for the row of channels on a post: the main show and player shows alike. */
export type ShowLink = { id: string; number: number; title: string; day: number; days: number; casting: boolean; voted: boolean };

export type DayState = {
  kind: 'day';
  subreddit: string;
  def: ChannelDef;
  season: number;
  day: number;
  /** The slot key voted on today; null on the finale. */
  slot: string | null;
  /** The part's name (what was drawn). */
  slotName: string | null;
  status: 'open' | 'cutoff' | 'closed';
  /** No options yet: the Lab is still collecting drawings for today's part. */
  casting: boolean;
  n: number;
  base: BasePattern;
  creature: CreatureMap;
  parts: Record<string, PartView>;
  /** Every drawing in today's vote (on the finale: 'fossilize' and 'ascend'), leaders first. */
  options: string[];
  /** How each option is doing against the leader, 0 to 1. Never a count. */
  standing: Record<string, number>;
  me: Me;
  labTarget: LabTarget | null;
  /** Milliseconds until today is resolved (the day boundary), for the countdown. */
  closesIn: number;
  /** Milliseconds until the Lab and vote changes close today (0 once closed). */
  cutoffIn: number;
  /** On a closed post. */
  result: { winner: string | null; top: { id: string; share: number }[]; rolledOver: boolean } | null;
  /** Link to today's post when this one isn't today's. */
  todayUrl: string | null;
  /** The personal card on the next day's post. */
  yesterday: { pick: string; won: boolean; partName: string; slot: string } | null;
  /** Finale and Hall only. */
  history: Snapshot[];
  /** Every show on air, the main show first. A post can flip to any of them in place. */
  lineup: ShowLink[];
  /** Reddit has approved the app to act as the player, so the Join and Post buttons really act for them. */
  userActions: boolean;
  /** Moderators: drawings and pitches waiting for review. */
  queue: number;
};

export type HallEntry = {
  def: ChannelDef;
  season: number;
  outcome: 'fossilize' | 'ascend';
  base: BasePattern;
  creature: CreatureMap;
  history: Snapshot[];
  credits: { slot: string; name: string; part: string; artist: string | null; share: number }[];
};

export type StateResponse =
  | { kind: 'none'; subreddit: string; isMod: boolean }
  | { kind: 'board'; subreddit: string; board: BoardResponse; todayUrl: string | null }
  | { kind: 'hall'; subreddit: string; n: number; entries: HallEntry[]; parts: Record<string, PartView>; todayUrl: string | null }
  | { kind: 'drawing'; subreddit: string; n: number; def: ChannelDef; part: PartView | null; status: PartStatus | null; todayUrl: string | null }
  | DayState;

/** POST /api/vote: one vote for any option. The order and standing come back so the strip can re-sort. */
export type VoteResponse = { last: string; votes: number; voteIn: number; streak: number; options: string[]; standing: Record<string, number> };

/** GET /api/lab: what to draw for the show the Lab is on, and the creature it goes on. */
export type LabResponse = {
  /** True while the body in `creature` is only the one leading today's vote. */
  leadBody: boolean;
  def: ChannelDef;
  target: LabTarget | null;
  /** The line over the canvas: "Draw tomorrow's eyes". */
  label: string;
  /** Today's part has no vote yet: drawings are wanted now. */
  casting: boolean;
  lineup: ShowLink[];
  userActions: boolean;
  closed: boolean;
  n: number;
  base: BasePattern;
  creature: CreatureMap;
  parts: Record<string, PartView>;
  tooYoungDays: number | null;
  minAgeDays: number;
  loggedIn: boolean;
  isDev: boolean;
  isMod: boolean;
  /** The main show's creature pattern, for the show maker's preview. */
  egg: BasePattern;
};

export type SubmitRequest ={ name: string; pitch: string; pixels: Pixels; library?: boolean };
/** A submitted drawing is posted to the subreddit straight away; `url` is that post. */
export type SubmitResponse = { id: string; status: PartStatus; url: string };

export type PitchView = {
  id: string;
  title: string;
  author: string;
  def: ChannelDef;
  status: 'pending' | 'approved' | 'rejected' | 'aired';
  upvoted: boolean;
  mine: boolean;
  /** Channel number once it has aired. */
  channel: number | null;
  /** How many players reported it (moderators only; a reported idea can't go on air until a moderator keeps it). */
  reports?: number;
};

export type PitchesResponse = { /** Ideas not yet on air. */ pitches: PitchView[]; /** Shows on air now. */ onNow: ShowLink[]; slotsFree: number; n: number; egg: BasePattern; loggedIn: boolean; tooYoungDays: number | null };

/** Moderators: drawings are Reddit posts, moderated with Reddit's own tools. Only show ideas are reviewed in the app. */
export type ModQueueResponse = {
  /** Every show idea not yet on air, reported ones first. They are visible without waiting; Remove takes one down. */
  pitches: PitchView[];
};

export type ErrorResponse = { status: 'error'; message: string };

/** One row of a leaderboard. */
export type BoardRow = { name: string; value: number };
/** GET /api/board: the artists with the most parts stitched on, and the longest live voting streaks. */
export type BoardResponse = { artists: BoardRow[]; streaks: BoardRow[]; me: { name: string; wins: number; streak: number } | null };
