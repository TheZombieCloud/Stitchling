import { Hono } from 'hono';
import type { OnPostDeleteRequest, TriggerResponse, UiResponse } from '@devvit/web/shared';
import { redis } from '@devvit/web/server';
import { removeOurFlair } from '../core/flair';
import { getPart, setStatus } from '../core/parts';
import { cutoffIfDue, resolveIfDue } from '../core/season';
import { getPostRef, K } from '../core/store';
import { resetAll } from '../core/reset';
import { isMod, viewer } from '../core/users';

// ---- scheduler (see devvit.json) ----
export const scheduler = new Hono();

// labCutoff runs every few minutes and acts once LAB_CUTOFF_TIME has passed, so the cutoff
// follows config.ts (a cron line in devvit.json can't read it).
scheduler.post('/lab-cutoff', async (c) => {
  try {
    if (await cutoffIfDue()) console.log('lab cutoff');
    return c.json({ status: 'ok' });
  } catch (error) {
    console.error('lab cutoff failed', error);
    return c.json({ status: 'error' }, 500);
  }
});

// resolveDay runs at the day boundary and again every 15 minutes; it only resolves a day
// whose date has passed, and a second run for the same day does nothing.
scheduler.post('/resolve-day', async (c) => {
  try {
    console.log('resolve:', await resolveIfDue());
    return c.json({ status: 'ok' });
  } catch (error) {
    console.error('resolve failed', error);
    return c.json({ status: 'error' }, 500);
  }
});

// ---- triggers ----
export const triggers = new Hono();

// A player's drawing post was deleted: forget the link. Game posts keep their records,
// since the creature's history depends on them.
triggers.post('/on-post-delete', async (c) => {
  try {
    const event = await c.req.json<OnPostDeleteRequest>();
    const ref = await getPostRef(event.postId);
    if (ref?.kind === 'drawing') {
      await redis.del(K.postRef(event.postId));
      await redis.hDel(K.part(ref.partId), ['drawingPost']);
      // the post was the drawing's place in the contest: without it the drawing is out
      const part = await getPart(ref.partId);
      if (part && part.status === 'approved') {
        await setStatus(part.id, 'rejected');
        await redis.zRem(K.lab(part.channel, part.season, part.slot), [part.id]);
      }
    }
    return c.json<TriggerResponse>({ status: 'success' });
  } catch (error) {
    console.error('post delete cleanup failed', error);
    return c.json<TriggerResponse>({ status: 'error', message: 'Cleanup failed' }, 400);
  }
});

// ---- forms ----
export const forms = new Hono();

forms.post('/stats', (c) => c.json<UiResponse>({}));

// "Reset everything": moderators only, and only with RESET typed in the form.
forms.post('/reset', async (c) => {
  try {
    const v = viewer();
    if (!v || !(await isMod(v))) return c.json<UiResponse>({ showToast: 'Moderators only' }, 400);
    const body: unknown = await c.req.json();
    const typed = typeof body === 'object' && body !== null ? Reflect.get(body, 'confirm') : null;
    if (typeof typed !== 'string' || typed.trim().toUpperCase() !== 'RESET') return c.json<UiResponse>({ showToast: 'Nothing was deleted: type RESET to confirm' });
    const { posts, flairs } = await resetAll({ id: v.id, name: v.name });
    return c.json<UiResponse>({ showToast: { text: `Reset done: ${posts} ${posts === 1 ? 'post' : 'posts'} deleted, ${flairs} ${flairs === 1 ? 'flair' : 'flairs'} removed. Start a season from the menu.`, appearance: 'success' } });
  } catch (error) {
    console.error('reset failed', error);
    return c.json<UiResponse>({ showToast: 'The reset stopped part-way. Run it again' }, 400);
  }
});

forms.post('/delete-my-data', async (c) => {
  const v = viewer();
  if (!v) return c.json<UiResponse>({ showToast: 'Log in first' }, 400);
  try {
    await removeOurFlair(v.id, v.name);
    await redis.del(K.user(v.id), K.tuned(v.id));
    await redis.zRem(K.boardStreaks, [v.id]);
    await redis.zRem(K.boardArtists, [v.id]);
    return c.json<UiResponse>({ showToast: { text: 'Your Stitchling data is deleted', appearance: 'success' } });
  } catch (error) {
    console.error('delete-my-data failed', error);
    return c.json<UiResponse>({ showToast: 'Couldn’t delete your data. Try again' }, 400);
  }
});
