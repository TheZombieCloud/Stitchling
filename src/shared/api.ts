import type { BasePattern, Pixels } from './art';
import type { ChannelDef } from './channel';

/** approved: waiting for its part's vote. used: it went into a vote. rejected: its post was removed. expired: its season ended first. */
export type PartStatus = 'approved' | 'rejected' | 'used' | 'expired';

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
  /** The drawings (or, on a finale, names) in today's vote that are their own: they can't vote for those. */
  own: string[];
  /** Finale: they have already suggested a name for this creature. */
  named: boolean;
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
  /** Every drawing in today's vote (on the finale: every suggested name), leaders first. */
  options: string[];
  /** How each option is doing against the leader, 0 to 1. Never a count. */
  standing: Record<string, number>;
  me: Me;
  labTarget: LabTarget | null;
  /** Milliseconds until today is resolved (the day boundary), for the countdown. */
  closesIn: number;
  /** On a closed post. */
  result: { winner: string | null; top: { id: string; share: number }[]; rolledOver: boolean } | null;
  /** Link to today's post when this one isn't today's. */
  todayUrl: string | null;
  /** Whether the drawing they last voted for yesterday won; null if they didn't vote. A line in the ticker. */
  yesterday: { won: boolean } | null;
  /** Finale days only. */
  crown: Crown | null;
  /** Finale and Hall only. */
  history: Snapshot[];
  /** Every show on air, the main show first. A post can flip to any of them in place. */
  lineup: ShowLink[];
  /** Reddit has approved the app to act as the player, so the Join button really acts for them. */
  userActions: boolean;
  /** Moderators: reported show ideas waiting for a decision. */
  queue: number;
};

/**
 * The crown, on a finale. It is held by the finished creature whose naming day drew the most
 * voters. `holder` is that creature's name (null if none is finished yet), `toBeat` the voters
 * it drew, `voters` how many have voted on this finale so far, and `took` (once the day has
 * closed) whether this creature took the crown.
 */
export type Crown = { holder: string | null; toBeat: number; voters: number; took: boolean | null };

export type HallEntry = {
  def: ChannelDef;
  season: number;
  /** The name it was given on its finale. */
  name: string;
  /** How many players voted on its finale. */
  voters: number;
  /** True for the one that holds the crown now (shown in gold; the others are stone). */
  crowned: boolean;
  base: BasePattern;
  creature: CreatureMap;
  history: Snapshot[];
  credits: { slot: string; name: string; part: string; artist: string | null; share: number }[];
};

export type DrawingWhere = 'today' | 'next' | 'won' | 'lost' | 'gone';

export type StateResponse =
  | { kind: 'none'; subreddit: string; isMod: boolean }
  | { kind: 'board'; subreddit: string; board: BoardResponse; n: number; /** Finished creatures, newest first. */ hall: HallEntry[]; parts: Record<string, PartView>; todayUrl: string | null }
  | { kind: 'hall'; subreddit: string; n: number; entries: HallEntry[]; parts: Record<string, PartView>; todayUrl: string | null; /** This post's own link, for sharing. */ url: string }
  | { kind: 'drawing'; subreddit: string; n: number; def: ChannelDef; part: PartView | null; /** Where the drawing stands: in today's vote, waiting for the next one, stitched on, beaten, or out (its post was removed). */ where: DrawingWhere; todayUrl: string | null; /** This post's own link, for sharing. */ url: string }
  | DayState;

/** POST /api/vote: one vote for any option. The order and standing come back so the strip can re-sort. */
export type VoteResponse = { last: string; votes: number; voteIn: number; streak: number; options: string[]; standing: Record<string, number>; crown: Crown | null };

/** Which vote a drawing is for: today's (it joins the vote straight away) or the next one. */
export type LabWhen = 'today' | 'next';

/** GET /api/lab: what to draw for the show the Lab is on, and the creature it goes on. */
export type LabResponse = {
  /** Which of the two the Lab is set to. */
  when: LabWhen;
  /** The other thing that can be drawn right now, for the switch above the canvas. */
  other: { when: LabWhen; label: string } | null;
  /** True while the body in `creature` is only the one leading today's vote. */
  leadBody: boolean;
  def: ChannelDef;
  target: LabTarget | null;
  /** The line over the canvas: "Draw tomorrow's eyes". */
  label: string;
  /** Today's part has no vote yet: drawings are wanted now. */
  casting: boolean;
  lineup: ShowLink[];
  closed: boolean;
  n: number;
  base: BasePattern;
  creature: CreatureMap;
  parts: Record<string, PartView>;
  loggedIn: boolean;
  isDev: boolean;
  isMod: boolean;
  /** The main show's creature pattern, for the show maker's preview. */
  egg: BasePattern;
};

export type SubmitRequest = { name: string; pixels: Pixels; library?: boolean; when?: LabWhen };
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
  /** Names players suggested in a finale that is open now. Remove takes one out of the vote. */
  names: { id: string; name: string; author: string; show: string }[];
};

export type ErrorResponse = { status: 'error'; message: string };

/** One row of a leaderboard. */
export type BoardRow = { name: string; value: number };
/** GET /api/board: the artists with the most parts stitched on, and the longest live voting streaks. */
export type BoardResponse = { artists: BoardRow[]; streaks: BoardRow[]; me: { name: string; wins: number; streak: number } | null };
