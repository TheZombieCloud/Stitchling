import { Hono, type Context } from 'hono';
import { telemetry } from '@devvit/analytics/server/reddit';

/*
 * Devvit Journeys. There are two loops, and each run of one is a journey:
 *
 *   Voting on a show's day
 *     App.Ready           client, when the post is interactive
 *     Journey.Start       client, on the tap that casts the first vote of the day
 *     Journey.End         server, when the vote is recorded (score = the voter's streak)
 *     Journey.Interaction client, for: flip channel, vote again, open the Lab, how it
 *                         works, leaderboard, Hall of Fame, join, pitch a show, suggest a
 *                         name, share
 *
 *   Drawing a part in the Lab
 *     App.Ready           client, when the Lab is interactive
 *     Journey.Start       client, when the drawing is submitted
 *     Journey.End         server, when the drawing is accepted
 *     Journey.Interaction client, for: opening the drawing's post, share, report a show idea
 *
 * The client sends its journey id in the x-devvit-journey-id header with the request that
 * ends the journey, so the end is recorded by the server and can't be faked.
 * Telemetry must never break play, so every call swallows its own errors.
 */

const safely = async (what: string, fn: () => Promise<unknown>) => {
  try {
    await fn();
  } catch (error) {
    console.warn(`telemetry ${what} failed`, error);
  }
};

const journeyIdOf = (c: Context) => c.req.header('x-devvit-journey-id') ?? '';

/** A vote was recorded: the voting journey is complete. */
export const trackVote = (c: Context, streak: number) => {
  const journeyId = journeyIdOf(c);
  if (!journeyId) return Promise.resolve();
  return safely('vote end', () => telemetry.endJourney({ journeyId, complete: true, game: { win: true, score: streak } }));
};

/** A drawing was accepted: the drawing journey is complete. */
export const trackDrawing = (c: Context) => {
  const journeyId = journeyIdOf(c);
  if (!journeyId) return Promise.resolve();
  return safely('drawing end', () => telemetry.endJourney({ journeyId, complete: true }));
};

const unrecorded = { receipt: { status: 'JOURNEY_RECEIPT_UNSPECIFIED', message: 'Not recorded' } };

const text = (v: unknown): string => (typeof v === 'string' ? v.trim().slice(0, 64) : '');

/**
 * The endpoints @devvit/analytics/client/reddit posts to (its own router is Express; this
 * app is Hono). Mounted at /api/telemetry.
 */
export const journeyRoutes = new Hono();

journeyRoutes.post('/journey/start', async (c) => {
  try {
    return c.json(await telemetry.startJourney());
  } catch (error) {
    console.warn('telemetry start failed', error);
    return c.json({ journeyId: '', ...unrecorded });
  }
});

journeyRoutes.post('/journey/app-ready', async (c) => {
  try {
    return c.json(await telemetry.appReady());
  } catch (error) {
    console.warn('telemetry app-ready failed', error);
    return c.json(unrecorded);
  }
});

journeyRoutes.post('/journey/interaction', async (c) => {
  const body: unknown = await c.req.json().catch(() => null);
  const field = (k: string) => (typeof body === 'object' && body !== null && k in body ? text(Reflect.get(body, k)) : '');
  const action = field('action');
  if (!action) return c.json({ error: 'action is required.', ...unrecorded }, 400);
  try {
    return c.json(await telemetry.journeyInteraction({ journeyId: field('journeyId'), action, actionDetails: field('actionDetails') }));
  } catch (error) {
    console.warn('telemetry interaction failed', error);
    return c.json(unrecorded);
  }
});
