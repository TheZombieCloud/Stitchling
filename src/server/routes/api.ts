import { Hono, type Context } from 'hono';
import type { ErrorResponse, SubmitRequest } from '../../shared/api';
import { getBoard, JoinError, joinSubreddit } from '../core/board';
import { castVote, getState, VoteError } from '../core/game';
import { journeyRoutes, trackDrawing, trackVote } from '../core/journey';
import { NameError, removeName, suggestName } from '../core/names';
import { PitchError, listPitches, reportPitch, reviewPitch, submitPitch, togglePitchUpvote } from '../core/pitches';
import { getLab, LabError, modQueue, modSession, submitDrawing } from '../core/lab';

export const api = new Hono();

const fail = (c: Context, error: unknown) => {
  if (error instanceof VoteError || error instanceof LabError || error instanceof PitchError || error instanceof JoinError || error instanceof NameError) return c.json<ErrorResponse>({ status: 'error', message: error.message }, 400);
  console.error(error);
  return c.json<ErrorResponse>({ status: 'error', message: 'Something went wrong. Try again' }, 500);
};

const body = async (c: Context): Promise<Record<string, unknown>> => {
  const v: unknown = await c.req.json().catch(() => null);
  if (typeof v !== 'object' || v === null) return {};
  return Object.fromEntries(Object.entries(v));
};

const run = (fn: (c: Context, b: Record<string, unknown>) => Promise<unknown>) => async (c: Context) => {
  try {
    return c.json(await fn(c, c.req.method === 'POST' ? await body(c) : {}));
  } catch (error) {
    return fail(c, error);
  }
};

// Devvit Journeys: the analytics client posts here.
api.route('/telemetry', journeyRoutes);

api.get('/state', run((c) => getState(c.req.query('c'))));
api.get('/board', run(() => getBoard()));
api.post('/join', run(() => joinSubreddit()));

api.post(
  '/vote',
  run(async (c, b) => {
    const result = await castVote(b.option, typeof b.c === 'string' ? b.c : undefined);
    await trackVote(c, result.streak);
    return result;
  })
);

api.get('/lab', run((c) => getLab(c.req.query('c'), c.req.query('when'))));
api.post(
  '/lab/submit',
  run(async (c, b) => {
    const req: SubmitRequest = {
      name: typeof b.name === 'string' ? b.name : '',
      pixels: typeof b.pixels === 'string' ? b.pixels : '',
      library: b.library === true,
      when: b.when === 'today' ? 'today' : 'next',
    };
    const sent = await submitDrawing(req);
    await trackDrawing(c);
    return sent;
  })
);

api.post('/name', run((_c, b) => suggestName(b.name, typeof b.c === 'string' ? b.c : undefined)));
api.post('/mod/name', run((_c, b) => removeName(b.id)));
api.get('/mod/queue', run(() => modQueue()));
api.post('/mod/session', run(async (_c, b) => (await modSession(b.seconds, b.opened), { ok: true })));


api.get('/pitches', run(() => listPitches()));
api.post('/pitch', run((_c, b) => submitPitch(b)));
api.post('/pitch/report', run((_c, b) => reportPitch(b.id)));
api.post('/pitch/upvote', run((_c, b) => togglePitchUpvote(b.id)));
api.post('/mod/pitch', run((_c, b) => reviewPitch(b.id, b.action)));
