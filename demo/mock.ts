/*
 * Local demo backend for screenshots and recordings (npm run shots, scripts/record-demo.mjs). Patches window.fetch
 * so the real client talks to canned data instead of Devvit. Players, parts and shows are made up.
 * DEMO VALUES ONLY: the vote counts and the 30-day account age are made up, not the
 * game's config. The grid is the game's 32 (add ?n=16 and so on to compare sizes).
 *
 *   ?s=vote | back | voted | young | closed | finale | hall | drawing | board   main show posts
 *   ?s=body                day 1: the vote on the creature's body (its Lab draws the tail)
 *                          (vote is a first visit; back is a returning player)
 *   ?s=ch | casting                                              CH 2, a player-pitched show
 *   lab.html / review.html (add s=ch or s=casting for CH 2's Lab)
 *   ?mod=1 shows what a moderator sees (review.html always does)
 *   ?actions=1 is the app once Reddit has approved it to act as the player (the Join button)
 *   Both shows are on air in every scenario: any post can flip between CH 1 and CH 2.
 *   ?reset=1 forgets what was done in this tab
 *   ?fast=1 makes the wait between votes 8 seconds, to see a second vote quickly
 */
import type { BoardResponse, Crown, DayState, HallEntry, LabResponse, ModQueueResponse, PartView, PitchesResponse, PitchView, ShowLink, StateResponse } from '../src/shared/api';
import { C, geometry } from '../src/shared/art';
import { any, box, cap, disc, path, rbox, tri } from '../src/shared/draw';
import { drawPart, starterParts } from '../src/shared/starter';
import { mainDef, specsFromPitch, type ChannelDef, type SlotSpec } from '../src/shared/channel';
import { SLOTS, type Slot } from '../src/shared/slots';

const q = new URLSearchParams(location.search || location.hash.slice(1));
const N = Number(q.get('n') ?? 32);
const SIZE = geometry(N).size;
const s = q.get('s') ?? 'vote';
const onChannel = s === 'ch' || s === 'casting';
/** The show this post belongs to. Any post can flip to the other one in place. */
const HOME = onChannel ? 'c2' : 'main';
const isMod = q.get('mod') === '1' || /review\.html$/.test(location.pathname);
const userActions = q.get('actions') === '1';
/** The viewer's streak before today: a first-time player has none. */
const STREAK = s === 'back' || s === 'voted' || s === 'finale' ? 4 : 0;

/** What the viewer has done in this tab, so the Lab and the post agree. */
type Store = {
  /** The drawing the viewer last voted for on each show. */
  votes: Record<string, string>;
  /** The show the viewer flipped to, so the Lab follows. */
  tune: string | null;
  /** Votes the viewer has cast today on each show, when they last voted, and what they added to each drawing. */
  counts: Record<string, number>;
  voteAt: Record<string, number>;
  added: Record<string, number>;
  /** Show ideas the viewer reported (hidden for them), whether they pressed Join, and what a moderator has dealt with. */
  reported: string[];
  joined: boolean;
  reviewed: string[];
  pitchUp: string[];
  pitches: PitchView[];
  /** The name the viewer suggested on the finale. */
  named: string | null;
};
const fresh = (): Store => ({ votes: {}, tune: null, counts: {}, voteAt: {}, added: {}, reported: [], joined: false, reviewed: [], pitchUp: [], pitches: [], named: null });
const load = (): Store => {
  try {
    const v: unknown = JSON.parse(sessionStorage.getItem('stitchling-demo') ?? 'null');
    if (v && typeof v === 'object') return { ...fresh(), ...v };
  } catch {
    // fresh
  }
  return fresh();
};
const store = load();
const save = () => {
  try {
    sessionStorage.setItem('stitchling-demo', JSON.stringify(store));
  } catch {
    // ignore
  }
};
if (q.get('reset') === '1') {
  Object.assign(store, fresh());
  save();
}

// ---- the main show: the starter library, and the same art again as players' drawings
const MAIN = mainDef(N);
const lib = starterParts(N).map((p, i): PartView => ({ id: `p${i + 1}`, name: p.name, slot: p.slot, artist: null, isLibrary: true, pixels: p.pixels }));
const ARTISTS = ['moss_wrangler', 'pixelpip', 'okra_okay', 'sunset_sam', 'gloopy', 'tumbleweed', 'jellybean_jo'];
const PLAYER_NAMES: Record<string, string> = {
  'Sky Body': 'Blue Boy',
  'Ember Spots': 'Dotty',
  'Rose Stripes': 'Tiger',
  'Gold Speckle': 'Freckles',
  'Ember Swish': 'Comet Tail',
  'Sky Curl': 'Curly Wurly',
  'Leaf Tail': 'Leafy',
  'Gold Spikes': 'Spike Row',
  'Lilac Fin': 'Sail Away',
  'Mushroom Cap': 'Toadstool',
  'Lilac Cat': 'Moon Cat',
  'Horned Bean': 'Bean Boss',
  'Snow Bunny': 'Snowball',
  'Dot Eyes': 'Beady',
  'Big Shiny Eyes': 'Starry Eyes',
  'One Big Eye': 'Cyclops',
  'Little Smile': 'Smirk',
  'Fang Grin': 'Fangs',
  'Golden Beak': 'Beaky',
  'Gold Crown': 'Royal Crown',
  'Rose Bow': 'Big Bow',
  'Wizard Hat': 'Wiz Hat',
  'Sky Sparkles': 'Twinkle',
  'Rose Hearts': 'Love Bug',
  'Lilac Bubbles': 'Bubble Bath',
};
const players = lib.map((p, i): PartView => ({ ...p, id: `u${i + 1}`, isLibrary: false, artist: ARTISTS[(i * 3 + 4) % ARTISTS.length]!, name: PLAYER_NAMES[p.name] ?? p.name }));

// ---- CH 2, a pitched show: three parts, each a box placed on the creature (design units, 0 to 96)
const U = SIZE / 96;
const at = (name: string, x: number, y: number, behind = false) => ({ name, x: Math.round(x * U), y: Math.round(y * U), behind });
const pitched = specsFromPitch({ title: 'A deep-sea creature', parts: [at('lantern', 62, 2), at('fins', 24, 20, true), at('teeth', 52, 28)] }, N);
const CH_SPECS: SlotSpec[] = 'specs' in pitched ? pitched.specs : [];
const CH2: ChannelDef = { id: 'c2', number: 2, title: 'A deep-sea creature', author: 'pixelpip', parts: CH_SPECS };
const lantern = CH_SPECS[0]!, fins = CH_SPECS[1]!, teeth = CH_SPECS[2]!;
const fang = (x: number) => tri(x - 1.8, 45, x + 1.8, 45, x, 52.5);
const chParts: PartView[] = [
  {
    id: 'c2-l1',
    name: 'Glow Bulb',
    slot: lantern.key,
    artist: 'moss_wrangler',
    isLibrary: false,
    pixels: drawPart(lantern, N, (p) => {
      p.solid(path([[68, 31], [70, 21], [76, 12.5], [82, 10.5]], 1.5), C.slate, C.slate);
      p.solid(disc(86, 11, 5.6), C.gold, C.amber);
      p.flat(disc(85, 10, 2.1), C.white);
      p.flat(any(box(77, 3, 78.2, 4.2), box(92, 18.5, 93.2, 19.7), box(79, 19, 80.2, 20.2)), C.gold);
    }),
  },
  {
    id: 'c2-f1',
    name: 'Frilly Fins',
    slot: fins.key,
    artist: 'okra_okay',
    isLibrary: false,
    pixels: drawPart(fins, N, (p) => {
      p.solid(any(disc(31.5, 41, 6.5), disc(39, 33, 8), disc(47.5, 37, 6), box(27, 40, 53, 50)), C.rose, C.plum);
      p.over(any(cap(40, 48, 31, 38, 0.55), cap(40, 48, 39, 28, 0.55), cap(40, 48, 48, 34.5, 0.55)), C.plum, C.plum);
    }),
  },
  {
    id: 'c2-f2',
    name: 'Shark Fin',
    slot: fins.key,
    artist: 'gloopy',
    isLibrary: false,
    pixels: drawPart(fins, N, (p) => {
      p.solid(any(tri(28, 50, 46, 23.5, 53, 50), disc(44.5, 27, 3)), C.mist, C.slate, { by: [3, 0.5] });
    }),
  },
  {
    id: 'c2-t1',
    name: 'Needle Teeth',
    slot: teeth.key,
    artist: 'tumbleweed',
    isLibrary: false,
    pixels: drawPart(teeth, N, (p) => {
      p.flat(cap(60, 45, 78, 45, 0.6), C.ink);
      for (const x of [61.5, 65.5, 69.5, 73.5, 77]) p.solid(fang(x), C.white, C.mist, { by: [1, 0.2] });
    }),
  },
  {
    id: 'c2-t2',
    name: 'Gummy Grin',
    slot: teeth.key,
    artist: 'sunset_sam',
    isLibrary: false,
    pixels: drawPart(teeth, N, (p) => {
      p.solid(rbox(60, 44, 79, 53.5, 4), C.rose, C.plum);
      p.flat(any(box(62.5, 45.5, 65.5, 48.5), box(66.5, 45.5, 69.5, 48.5), box(70.5, 45.5, 73.5, 48.5), box(74.5, 45.5, 76.5, 48.5)), C.white);
    }),
  },
  {
    id: 'c2-t3',
    name: 'Snaggletooth',
    slot: teeth.key,
    artist: 'jellybean_jo',
    isLibrary: false,
    pixels: drawPart(teeth, N, (p) => {
      p.flat(cap(61, 46, 77, 46, 0.6), C.ink);
      p.solid(tri(68.5, 46, 74.5, 46, 71.5, 54), C.white, C.mist, { by: [1.4, 0.4] });
    }),
  },
];

/** The same drawing in other colours, so today's vote has more than three heads in it. */
const recolour = (pixels: string, swap: Record<string, string>) => pixels.replace(/./g, (ch) => swap[ch] ?? ch);
const headOf = (name: string) => players.find((x) => x.name === name)!;
// palette characters: 2 white, 3 sky, 4 ember, 5 gold, 6 rose, 7 ocean, 8 rust, 9 amber, a plum, b leaf, c pine, d lilac, e violet, f mist
const extraHeads: PartView[] = [
  { ...headOf('Moon Cat'), id: 'x1', name: 'Hot Cat', artist: 'sunset_sam', pixels: recolour(headOf('Moon Cat').pixels, { d: '4', e: '8' }) },
  { ...headOf('Bean Boss'), id: 'x2', name: 'Sea Bean', artist: 'moss_wrangler', pixels: recolour(headOf('Bean Boss').pixels, { b: '3', c: '7' }) },
  { ...headOf('Snowball'), id: 'x3', name: 'Honey Bun', artist: 'jellybean_jo', pixels: recolour(headOf('Snowball').pixels, { '2': '5', f: '9' }) },
  { ...headOf('Bean Boss'), id: 'x4', name: 'Jam Bean', artist: 'tumbleweed', pixels: recolour(headOf('Bean Boss').pixels, { b: '6', c: 'a' }) },
  { ...headOf('Moon Cat'), id: 'x5', name: 'Mint Cat', artist: 'pondweed', pixels: recolour(headOf('Moon Cat').pixels, { d: 'b', e: 'c' }) },
];

// the finale: names players suggested for the finished creature, two starter names, and the viewer's own if they gave one
const nameOption = (id: string, name: string, artist: string | null): PartView => ({ id, name, slot: 'name', artist, isLibrary: !artist, pixels: '0' });
const names: PartView[] = [nameOption('n1', 'Sir Wobbles', 'pixelpip'), nameOption('n2', 'Biscuit', 'gloopy'), nameOption('n3', 'Lord Fluff', 'okra_okay'), nameOption('n4', 'Patches', null), nameOption('n5', 'Bobbin', null)];
if (store.named) names.push(nameOption('n-mine', store.named, 'you'));

const all = [...lib, ...players, ...extraHeads, ...chParts, ...names];
const parts = Object.fromEntries(all.map((p) => [p.id, p]));
/** The k-th player drawing for a main-show slot. */
const bySlot = (slot: Slot, k: number) => players.filter((p) => p.slot === slot)[k]!;

/** The main show's creature after `days` days: which player drawing won each slot. */
const WINNERS: Record<Slot, number> = { body: 1, tail: 0, back: 0, head: 0, eyes: 1, mouth: 1, accessory: 0, aura: 0 };
const filled = (days: number) => Object.fromEntries(SLOTS.slice(0, days).map((slot) => [slot, bySlot(slot, WINNERS[slot]).id]));

/** The demo's main show is on head day, or on its finale. */
const HEAD_DAY = SLOTS.indexOf('head') + 1;
const LAST = SLOTS.length;
/** The main show's day in this scenario. */
const DAY = s === 'finale' ? LAST + 1 : s === 'body' ? 1 : HEAD_DAY;
const casting = s === 'casting';
/** Every show on air, the same way the server lists them. */
const lineupNow = (): ShowLink[] => [
  { id: 'main', number: 1, title: 'Stitchling', day: DAY, days: LAST + 1, casting: false, voted: !!store.votes.main },
  { id: 'c2', number: 2, title: 'A deep-sea creature', day: casting ? 3 : 2, days: 4, casting, voted: !!store.votes.c2 },
];
/** The demo's wait between votes. */
const COOLDOWN = q.get('fast') === '1' ? 8_000 : 5 * 60_000;

/** What is in each show's vote today, with made-up counts. The client is never sent the counts. */
const BALLOT: Record<string, Record<string, number>> = {
  main:
    s === 'finale'
      ? { n1: 11, n2: 9, n3: 5, ...(store.named ? { 'n-mine': 0 } : {}), n4: 3, n5: 1 }
      : s === 'body'
        ? { [bySlot('body', 1).id]: 12, [bySlot('body', 0).id]: 9, [bySlot('body', 2).id]: 6, [bySlot('body', 3).id]: 3 }
        : { [headOf('Moon Cat').id]: 14, [headOf('Bean Boss').id]: 12, [headOf('Snowball').id]: 9, x1: 7, x2: 5, x3: 4, x4: 2, x5: 1 },
  c2: { 'c2-f1': 6, 'c2-f2': 5 },
};
const tallyOf = (show: string) => Object.fromEntries(Object.entries(BALLOT[show] ?? {}).map(([id, n]) => [id, n + (store.added[`${show}:${id}`] ?? 0)]));
/** Leaders first, and each drawing's standing against the leader: the same shape the server sends. */
const standingOn = (show: string) => {
  const order = Object.entries(tallyOf(show)).map(([id, n], i) => ({ id, n, i })).sort((x, y) => y.n - x.n || x.i - y.i);
  const top = order[0]?.n ?? 0;
  return { options: order.map((o) => o.id), standing: Object.fromEntries(order.map((o) => [o.id, top ? o.n / top : 0])) };
};
/** The crown on the finale: the reigning creature drew 34 voters; 28 have voted here so far (made-up numbers). */
const crownOn = (): Crown => ({ holder: 'Moss Baron', toBeat: 34, voters: 28 + (store.counts.main ? 1 : 0), took: null });
/** The viewer's own votes on one show. */
const voteOn = (show: string) => {
  const votes = store.counts[show] ?? 0;
  return { last: store.votes[show] ?? null, votes, voteIn: Math.max(0, (store.voteAt[show] ?? 0) + COOLDOWN - Date.now()) };
};
const castOn = (show: string, id: string, at = Date.now()) => {
  store.votes[show] = id;
  store.counts[show] = (store.counts[show] ?? 0) + 1;
  store.voteAt[show] = at;
  store.added[`${show}:${id}`] = (store.added[`${show}:${id}`] ?? 0) + 1;
};
// "voted": a player who voted two minutes ago (with ?fresh=1, long enough ago to vote again)
if (s === 'voted' && !store.counts.main) {
  const ago = Date.now() - (q.get('fresh') === '1' ? 6 : 2) * 60_000;
  castOn('main', headOf('Bean Boss').id, ago);
  castOn('main', headOf('Bean Boss').id, ago);
}

const mainDay = (): DayState => {
  const dayNo = DAY;
  const slot = s === 'finale' ? null : SLOTS[dayNo - 1]!;
  return {
    kind: 'day',
    subreddit: 'Stitchling',
    def: MAIN,
    season: 1,
    day: dayNo,
    slot,
    slotName: slot,
    status: s === 'closed' ? 'closed' : 'open',
    casting: false,
    n: N,
    base: 'spotted',
    creature: s === 'closed' ? filled(HEAD_DAY) : filled(DAY - 1),
    parts,
    ...standingOn('main'),
    me: { loggedIn: true, own: s === 'finale' && store.named ? ['n-mine'] : [], named: s === 'finale' && !!store.named, tooYoungDays: s === 'young' ? 12 : null, minAgeDays: 30, streak: STREAK, isMod, joined: store.joined, ...voteOn('main') },
    labTarget: s === 'finale' ? { channel: 'main', season: 2, slot: 'body', name: 'body', nextSeason: true } : s === 'body' ? { channel: 'main', season: 1, slot: 'tail', name: 'tail', nextSeason: false } : { channel: 'main', season: 1, slot: 'eyes', name: 'eyes', nextSeason: false },
    closesIn: (5 * 60 + 12) * 60_000,
    result: s === 'closed' ? { winner: headOf('Moon Cat').id, top: [{ id: headOf('Moon Cat').id, share: 34 }, { id: headOf('Bean Boss').id, share: 27 }, { id: headOf('Snowball').id, share: 15 }], rolledOver: false } : null,
    todayUrl: s === 'closed' ? 'https://www.reddit.com/r/Stitchling/' : null,
    yesterday: s === 'back' ? { won: true } : null,
    crown: s === 'finale' ? crownOn() : null,
    history: s === 'finale' ? SLOTS.map((sl, i) => ({ day: i + 1, creature: filled(i + 1), winner: filled(i + 1)[sl] ?? null, share: [47, 62, 34, 41, 56, 29, 65, 38][i]! })) : [],
    lineup: lineupNow(),
    userActions,
    queue: 3,
  };
};

const chDay = (): DayState => {
  const day = casting ? 3 : 2;
  const spec = CH_SPECS[day - 1]!;
  const main = mainDay();
  const ballot = casting ? { options: [], standing: {} } : standingOn('c2');
  return {
    ...main,
    ...ballot,
    me: { ...main.me, ...voteOn('c2') },
    def: CH2,
    day,
    slot: spec.key,
    slotName: spec.name,
    status: 'open',
    casting,
    base: 'plain',
    creature: casting ? { [lantern.key]: 'c2-l1', [fins.key]: 'c2-f2' } : { [lantern.key]: 'c2-l1' },
    yesterday: null,
    history: [],
    labTarget: { channel: 'c2', season: 1, slot: casting ? spec.key : teeth.key, name: casting ? spec.name : teeth.name, nextSeason: false },
  };
};

/** `show` is the show a post was flipped to; without it, the post's own. */
const state = (show: string | null): StateResponse => {
  const on = show === 'main' || show === 'c2' ? show : HOME;
  store.tune = on === HOME ? null : on;
  save();
  if (s === 'board') {
    const famed = (season: number, name: string, voters: number, crowned: boolean, k: number): HallEntry => ({ def: MAIN, season, name, voters, crowned, base: 'spotted', creature: Object.fromEntries(SLOTS.map((slot) => [slot, players.filter((x) => x.slot === slot)[k % players.filter((x) => x.slot === slot).length]!.id])), history: [], credits: [] });
    return { kind: 'board', subreddit: 'Stitchling', board: board(8), n: N, hall: [famed(3, 'Sir Wobbles', 29, false, 0), famed(2, 'Moss Baron', 34, true, 1), famed(1, 'Biscuit', 12, false, 2)], parts, todayUrl: 'https://www.reddit.com/r/Stitchling/' };
  }
  if (on === 'c2') return chDay();
  if (s === 'hall')
    return {
      kind: 'hall',
      subreddit: 'Stitchling',
      n: N,
      parts,
      todayUrl: 'https://www.reddit.com/r/Stitchling/',
      url: 'https://www.reddit.com/r/Stitchling/comments/demo',
      entries: [
        {
          def: MAIN,
          season: 1,
          name: 'Moss Baron',
          voters: 34,
          crowned: true,
          base: 'spotted',
          creature: filled(LAST),
          history: SLOTS.map((_, i) => ({ day: i + 1, creature: filled(i + 1), winner: null, share: 40 })),
          credits: SLOTS.map((sl, i) => ({ slot: sl, name: sl, part: filled(LAST)[sl]!, artist: parts[filled(LAST)[sl]!]?.artist ?? null, share: 50 + i * 3 })),
        },
      ],
    };
  if (s === 'drawing') return { kind: 'drawing', subreddit: 'Stitchling', n: N, def: MAIN, part: bySlot('eyes', 1), where: 'next', todayUrl: 'https://www.reddit.com/r/Stitchling/', url: 'https://www.reddit.com/r/Stitchling/comments/demo' };
  return mainDay();
};

/** The Lab is for the show asked for, else the one the viewer flipped to, else the post's own. */
const lab = (show: string | null = null, when: string | null = null): LabResponse => {
  if (show === 'main' || show === 'c2') {
    store.tune = show;
    save();
  }
  const on = store.tune ?? HOME;
  const d = on === 'c2' ? chDay() : mainDay();
  const next = d.labTarget!;
  const nextLabel = next.nextSeason ? `Draw the next creature's ${next.name}` : d.casting ? `Draw the ${next.name}` : `Draw tomorrow's ${next.name}`;
  // today's own part can be drawn too, while its vote is open
  const today = !d.casting && d.slot && d.slotName ? { channel: d.def.id, season: 1, slot: d.slot, name: d.slotName, nextSeason: false } : null;
  const forToday = when === 'today' && !!today;
  const t = forToday && today ? today : next;
  return {
    def: d.def,
    target: t,
    when: forToday ? 'today' : 'next',
    other: forToday ? { when: 'next', label: nextLabel } : today ? { when: 'today', label: `Draw today's ${today.name}` } : null,
    label: forToday && today ? `Draw today's ${today.name}` : nextLabel,
    casting: d.casting,
    lineup: lineupNow(),
    closed: false,
    n: N,
    base: d.base,
    creature: t.nextSeason ? {} : s === 'body' && on === 'main' && !forToday ? { body: d.options[0]! } : d.creature,
    leadBody: s === 'body' && on === 'main' && !forToday,
    parts,
    loggedIn: true,
    isDev: false,
    isMod,
    egg: 'plain',
  };
};

const pitchDef = (id: string, title: string, author: string, parts: { name: string; x: number; y: number; behind: boolean }[]): ChannelDef => {
  const r = specsFromPitch({ title, parts }, N);
  return { id: `pitch-${id}`, number: 0, title, author, parts: 'specs' in r ? r.specs : [] };
};
const LINEUP: PitchView[] = [
  {
    id: 's2',
    title: 'Haunted teapot',
    author: 'okra_okay',
    def: pitchDef('s2', 'Haunted teapot', 'okra_okay', [
      at('spout', 64, 40),
      at('lid', 30, 26),
      at('ghost', 2, 4, true),
      at('handle', 2, 42, true),
    ]),
    status: 'approved',
    upvoted: false,
    mine: false,
    channel: null,
  },
  {
    id: 's3',
    title: 'A dragon made of breakfast',
    author: 'sunset_sam',
    def: pitchDef('s3', 'A dragon made of breakfast', 'sunset_sam', [
      at('bacon wings', 24, 18, true),
      at('egg eye', 54, 26),
      at('toast horns', 54, 2),
    ]),
    status: 'approved',
    upvoted: false,
    mine: false,
    channel: null,
  },
];

const pitches = (): PitchesResponse => ({
  pitches: [...store.pitches, ...LINEUP].filter((p) => !store.reported.includes(p.id)).map((p) => ({ ...p, upvoted: store.pitchUp.includes(p.id) })),
  onNow: lineupNow(),
  slotsFree: 2,
  n: N,
  egg: 'plain',
  loggedIn: true,
  tooYoungDays: null,
});

const queue = (): ModQueueResponse => ({
  pitches: [{ ...LINEUP[1]!, id: 's9', title: 'Robot grandma', author: 'gloopy', reports: 2 }, ...LINEUP.map((p) => ({ ...p, reports: 0 }))].filter((p) => !store.reviewed.includes(p.id)),
  names: s === 'finale' ? names.filter((x) => x.artist && !store.reviewed.includes(x.id)).map((x) => ({ id: x.id, name: x.name, author: x.artist ?? '', show: 'Stitchling' })) : [],
});

/** The leaderboard. The viewer's own row follows what they have done in this tab. */
const board = (rows = 5): BoardResponse => {
  const votedToday = Object.keys(store.counts).length > 0;
  return {
    artists: [
      { name: 'gloopy', value: 4 },
      { name: 'pixelpip', value: 3 },
      { name: 'jellybean_jo', value: 3 },
      { name: 'okra_okay', value: 2 },
      { name: 'moss_wrangler', value: 1 },
      { name: 'tumbleweed', value: 1 },
      { name: 'sunset_sam', value: 1 },
    ].slice(0, rows),
    streaks: [
      { name: 'sunset_sam', value: 11 },
      { name: 'tumbleweed', value: 9 },
      { name: 'pixelpip', value: 9 },
      { name: 'gloopy', value: 6 },
      { name: 'okra_okay', value: 5 },
      { name: 'jellybean_jo', value: 4 },
      { name: 'moss_wrangler', value: 3 },
      { name: 'pondweed', value: 2 },
    ].slice(0, rows),
    me: { name: 'you', wins: 0, streak: STREAK + (votedToday ? 1 : 0) },
  };
};

const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { 'Content-Type': 'application/json' } });
const real = window.fetch.bind(window);
window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
  const asked = new URL(url, location.href);
  const path = asked.pathname;
  if (!path.startsWith('/api/')) return real(input, init);
  await new Promise((r) => setTimeout(r, 120));
  const route = path.slice(5);
  const body: unknown = init?.body ? JSON.parse(String(init.body)) : {};
  const field = (k: string): unknown => (typeof body === 'object' && body !== null ? Reflect.get(body, k) : undefined);
  if (route === 'state') return json(state(asked.searchParams.get('c')));
  if (route === 'vote') {
    const show = field('c') === 'main' || field('c') === 'c2' ? String(field('c')) : HOME;
    const id = String(field('option'));
    if (!(id in (BALLOT[show] ?? {}))) return json({ status: 'error', message: 'Pick one of today’s drawings' }, 400);
    if (voteOn(show).voteIn > 0) return json({ status: 'error', message: 'You can vote again in a few minutes' }, 400);
    castOn(show, id);
    save();
    return json({ last: id, votes: store.counts[show], voteIn: COOLDOWN, streak: STREAK + 1, ...standingOn(show), crown: show === 'main' && s === 'finale' ? crownOn() : null });
  }
  if (route === 'mod/name') {
    store.reviewed.push(String(field('id')));
    save();
    return json({ ok: true });
  }
  if (route === 'name') {
    // the page reloads its state after this, and the new name is in the vote
    store.named = String(field('name') ?? '');
    names.push(nameOption('n-mine', store.named, 'you'));
    parts['n-mine'] = names[names.length - 1]!;
    BALLOT.main!['n-mine'] = 0;
    save();
    return json({ id: 'n-mine', name: store.named });
  }
  if (route === 'lab') return json(lab(asked.searchParams.get('c'), asked.searchParams.get('when')));
  if (route === 'lab/submit') {
    return json({ id: 'mine1', status: 'approved', url: 'https://www.reddit.com/r/Stitchling/comments/demo' });
  }
  if (route === 'board') return json(board());
  if (route === 'join') {
    store.joined = true;
    save();
    return json({ joined: true });
  }
  if (route === 'pitches') return json(pitches());
  if (route === 'pitch') {
    const r = specsFromPitch(body, N);
    if ('error' in r) return new Response(JSON.stringify({ status: 'error', message: r.error }), { status: 400 });
    store.pitches.unshift({ id: `mine-s${store.pitches.length + 1}`, title: r.title, author: 'you', def: { id: 'pitch-mine', number: 0, title: r.title, author: 'you', parts: r.specs }, status: 'approved', upvoted: false, mine: true, channel: null });
    save();
    return json({ id: 'mine' });
  }
  if (route === 'pitch/report') {
    store.reported.push(String(field('id')));
    save();
    return json({ ok: true });
  }
  if (route === 'pitch/upvote') {
    const id = String(field('id'));
    const had = store.pitchUp.includes(id);
    store.pitchUp = had ? store.pitchUp.filter((x) => x !== id) : [...store.pitchUp, id];
    save();
    return json({ upvoted: !had });
  }
  if (route === 'mod/queue') return json(queue());
  if (route === 'mod/pitch') {
    store.reviewed.push(String(field('id')));
    save();
    return json({ ok: true });
  }
  return json({ ok: true });
};
