import { Hono, type Context } from 'hono';
import type { ErrorResponse, SubmitRequest } from '../../shared/api';
import { getBoard, JoinError, joinSubreddit } from '../core/board';
import { castVote, getState, VoteError } from '../core/game';
import { journeyRoutes, trackDrawing, trackVote } from '../core/journey';
import { PitchError, listPitches, reportPitch, reviewPitch, submitPitch, togglePitchUpvote } from '../core/pitches';
import { getLab, LabError, modQueue, modSession, submitDrawing } from '../core/lab';

export const api = new Hono();

const fail = (c: Context, error: unknown) => {
  if (error instanceof VoteError || error instanceof LabError || error instanceof PitchError || error instanceof JoinError) return c.json<ErrorResponse>({ status: 'error', message: error.message }, 400);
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

api.get('/lab', run((c) => getLab(c.req.query('c'))));
api.post(
  '/lab/submit',
  run(async (c, b) => {
    const req: SubmitRequest = {
      name: typeof b.name === 'string' ? b.name : '',
      pitch: typeof b.pitch === 'string' ? b.pitch : '',
      pixels: typeof b.pixels === 'string' ? b.pixels : '',
      library: b.library === true,
    };
    const sent = await submitDrawing(req);
    await trackDrawing(c);
    return sent;
  })
);

api.get('/mod/queue', run(() => modQueue()));
api.post('/mod/session', run(async (_c, b) => (await modSession(b.seconds, b.opened), { ok: true })));


api.get('/pitches', run(() => listPitches()));
api.post('/pitch', run((_c, b) => submitPitch(b)));
api.post('/pitch/report', run((_c, b) => reportPitch(b.id)));
api.post('/pitch/upvote', run((_c, b) => togglePitchUpvote(b.id)));
api.post('/mod/pitch', run((_c, b) => reviewPitch(b.id, b.action)));
