import { context, reddit, redis } from '@devvit/web/server';
import type { LabResponse, LabTarget, ModQueueResponse, SubmitRequest, SubmitResponse } from '../../shared/api';
import { isBasePattern } from '../../shared/art';
import { drawingProblem, MAIN, partForDay, specFor, type ChannelDef } from '../../shared/channel';
import { tidy } from '../../shared/paint';
import { drawingFlair } from '../../shared/rules';
import { flairPost } from './postflair';
import { getConfig } from '../../shared/config';
import { getDef, onAir, rememberTune, tunedChannel } from './channels';
import { addOption, baseOf, creatureOf, getDay, labTargetOf, lineup, postUrl, standingOf, tallyOf } from './game';
import { addLibraryPart, enterPool, getPart, newPartId, savePart, setStatus, views, type Part } from './parts';
import { pendingPitches } from './pitches';
import { count } from './stats';
import { getMeta, getPostRef, K, setPostRef, type Meta } from './store';
import { isDevName, isMod, viewer } from './users';

export class LabError extends Error {}

const NAME_MAX = 24;

/** The channel the Lab was opened from (its post), or the main show. */
const channelFromPost = async (): Promise<string> => {
  const ref = await getPostRef(context.postId);
  if (ref?.kind === 'day' || ref?.kind === 'hall') return ref.c;
  if (ref?.kind === 'drawing') return (await getPart(ref.partId))?.channel ?? MAIN;
  return MAIN;
};

/**
 * The show the Lab is for: the one asked for (the Lab's own row of shows), else the one the
 * viewer flipped to on this post, else the post's own.
 */
const labChannel = async (asked?: unknown): Promise<string> => {
  const v = viewer();
  if (typeof asked === 'string' && (await onAir()).includes(asked)) {
    if (v) await rememberTune(v.id, asked);
    return asked;
  }
  return (v ? await tunedChannel(v.id) : null) ?? (await channelFromPost());
};

type Current = { c: string; def: ChannelDef; meta: Meta; target: LabTarget | null; casting: boolean };

const currentFor = async (c: string): Promise<Current> => {
  const [def, meta] = await Promise.all([getDef(c), getMeta(c)]);
  if (!def || !meta) throw new LabError('This show hasn’t started yet');
  if (meta.ended) return { c, def, meta, target: null, casting: false };
  const day = await getDay(c, meta.season, meta.day);
  const casting = !!day?.casting;
  return { c, def, meta, target: labTargetOf(c, def, meta, casting), casting };
};

/**
 * Today's own part, while its vote is open: a drawing for it joins the vote straight away.
 * (A day still waiting for drawings already has today's part as its only target.)
 */
const todayTarget = (cur: Current): LabTarget | null => {
  if (cur.meta.ended || cur.casting || cur.meta.dayState !== 'open') return null;
  const spec = partForDay(cur.def, cur.meta.day);
  return spec ? { channel: cur.c, season: cur.meta.season, slot: spec.key, name: spec.name, nextSeason: false } : null;
};

const labelFor = (cur: Current) => {
  const t = cur.target;
  if (!t) return cur.meta.ended ? 'This show has ended' : 'Nothing left to draw: it is the finale';
  if (t.nextSeason) return `Draw the next creature's ${t.name}`;
  if (cur.casting) return `Draw the ${t.name}`;
  return `Draw tomorrow's ${t.name}`;
};

/** GET /api/lab: what to draw for the show the Lab is on, and the creature it goes on. */
export const getLab = async (asked?: unknown, when?: unknown): Promise<LabResponse> => {
  const cfg = getConfig();
  const v = viewer();
  const cur = await currentFor(await labChannel(asked));
  const { c, def, meta } = cur;
  const today = todayTarget(cur);
  const forToday = when === 'today' && !!today;
  const target = forToday ? today : cur.target;
  const todayLabel = today ? `Draw today's ${today.name}` : '';
  const sameSeason = !target?.nextSeason;
  const creature = sameSeason ? await creatureOf(c, meta.season) : {};
  // While the body is still being voted on, the Lab shows the one in the lead to draw against.
  let leadBody = false;
  if (sameSeason && !forToday && c === MAIN && !creature.body) {
    const day = await getDay(c, meta.season, meta.day);
    const lead = day && day.slot === 'body' ? standingOf(day.options, await tallyOf(c, meta.season, meta.day, day.options)).options[0] : undefined;
    if (lead) {
      creature.body = lead;
      leadBody = true;
    }
  }
  const mainMeta = await getMeta(MAIN);
  return {
    def,
    target,
    when: forToday ? 'today' : 'next',
    other: forToday ? (cur.target ? { when: 'next', label: labelFor(cur) } : null) : today ? { when: 'today', label: todayLabel } : null,
    label: forToday ? todayLabel : labelFor(cur),
    casting: cur.casting,
    lineup: await lineup(v?.id ?? null),
    closed: meta.dayState !== 'open' || !target,
    n: cfg.LAB_GRID_SIZE,
    base: sameSeason ? await baseOf(c, meta.season) : 'plain',
    creature,
    leadBody,
    parts: await views(Object.values(creature)),
    loggedIn: !!v,
    isDev: !!v && isDevName(v.name),
    isMod: await isMod(v),
    egg: isBasePattern(mainMeta?.base) ? mainMeta.base : 'plain',
  };
};

/** Title of the Reddit post a drawing becomes. */
const drawingTitle = (def: ChannelDef, partName: string, name: string, artist: string) =>
  def.id === MAIN ? `“${name}”: ${partName} for the creature, by u/${artist}` : `“${name}”: ${partName} for CH ${def.number} “${def.title}”, by u/${artist}`;

/**
 * POST /api/lab/submit: saves the drawing and posts it to the subreddit. Every drawing
 * goes into the vote for its part (one drawn for today's part joins today's vote at once); moderators handle it with Reddit's own tools (removing
 * the post takes the drawing out).
 */
export const submitDrawing = async (req: SubmitRequest): Promise<SubmitResponse> => {
  const v = viewer();
  if (!v) throw new LabError('Log in to draw');
  const cur = await currentFor(await labChannel());
  const { c, def, meta } = cur;
  const forToday = req.when === 'today';
  const target = forToday ? todayTarget(cur) : cur.target;
  if (meta.dayState !== 'open') throw new LabError('The Lab is closed for today. Come back tomorrow');
  if (!target) throw new LabError(forToday ? 'Today’s vote isn’t taking new drawings' : 'There’s nothing to draw on this show right now');
  const name = typeof req.name === 'string' ? req.name.replace(/\s+/g, ' ').trim().slice(0, NAME_MAX) : '';
  if (!name) throw new LabError('Give your part a name');
  const spec = specFor(def, target.slot);
  if (!spec) throw new LabError('Unknown part');
  const problem = drawingProblem(req.pixels, spec);
  if (problem) throw new LabError(problem);
  // keep only the colours the drawing actually uses
  const pixels = tidy(req.pixels);

  if (req.library === true) {
    if (c !== MAIN || !isDevName(v.name)) throw new LabError('Only the developer can add library parts to the main show');
    const id = await addLibraryPart(target.slot, name, pixels, v.id, v.name);
    return { id, status: 'approved', url: '' };
  }

  const id = await newPartId();
  const part: Part = {
    id,
    channel: c,
    authorId: v.id,
    authorName: v.name,
    name,
    pixels,
    season: target.season,
    slot: target.slot,
    // a drawing for today's part goes straight into the vote, so it never waits in the Lab's pool
    status: forToday ? 'used' : 'approved',
    createdAt: Date.now(),
    createdSeason: meta.season,
    createdDay: meta.day,
    isLibrary: false,
  };
  await savePart(part);
  // The post is made by the app and credits the artist in its title.
  const title = drawingTitle(def, spec.name, name, v.name);
  let post: { id: string };
  try {
    post = await reddit.submitCustomPost({
      title,
      entry: 'default',
      postData: { kind: 'drawing', partId: id },
      textFallback: { text: `${title}. Open this post on new Reddit or the app to see the drawing and vote.` },
    });
  } catch (error) {
    await setStatus(id, 'rejected');
    console.error('posting a drawing failed', error);
    throw new LabError('Couldn’t post your drawing. Try again in a moment');
  }
  await setPostRef(post.id, { kind: 'drawing', partId: id });
  await flairPost(post.id, 'drawing', drawingFlair(spec.name));
  await redis.hSet(K.part(id), { drawingPost: post.id });
  if (forToday) {
    if (!(await addOption(c, meta.season, meta.day, id))) {
      await setStatus(id, 'expired');
      throw new LabError('Today’s vote closed just before your drawing arrived');
    }
  } else await enterPool(part);
  if (!isDevName(v.name)) await redis.hSet(K.artists(c, meta.season), { [v.id]: '1' });
  await count(c, meta.season, meta.day, 'submissions');
  return { id, status: part.status, url: postUrl(post.id) };
};

// ---- moderation ----

const requireMod = async () => {
  const v = viewer();
  if (!v || !(await isMod(v))) throw new LabError('Moderators only');
  return v;
};

/** GET /api/mod/queue: the show ideas, and names suggested in an open finale. Drawings are Reddit posts, moderated with Reddit's own tools. */
export const modQueue = async (): Promise<ModQueueResponse> => {
  await requireMod();
  // names players suggested in a finale that is open now
  const names: ModQueueResponse['names'] = [];
  for (const c of await onAir()) {
    const [def, meta] = await Promise.all([getDef(c), getMeta(c)]);
    if (!def || !meta || meta.ended || meta.day !== def.parts.length + 1) continue;
    const day = await getDay(c, meta.season, meta.day);
    for (const id of day?.options ?? []) {
      const p = await getPart(id);
      if (p && !p.isLibrary) names.push({ id, name: p.name, author: p.authorName, show: def.id === MAIN ? 'Stitchling' : def.title });
    }
  }
  return { pitches: await pendingPitches(), names };
};

/** POST /api/mod/session: review-screen time, for the moderator-time analytics. */
export const modSession = async (seconds: unknown, opened: unknown): Promise<void> => {
  await requireMod();
  const meta = await getMeta(MAIN);
  if (!meta) return;
  if (opened === true) await count(MAIN, meta.season, meta.day, 'modSessions');
  const s = typeof seconds === 'number' && Number.isFinite(seconds) ? Math.max(0, Math.min(120, Math.round(seconds))) : 0;
  if (s) await count(MAIN, meta.season, meta.day, 'modSeconds', s);
};
