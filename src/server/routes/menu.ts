import { Hono } from 'hono';
import type { UiResponse } from '@devvit/web/shared';
import { getMeta } from '../core/store';
import { MAIN } from '../../shared/channel';
import { cutoffIfDue, resolveIfDue, startSeason, todayPostUrl } from '../core/season';
import { postUrl } from '../core/game';
import { report } from '../core/stats';
import { viewer } from '../core/users';

export const menu = new Hono();

const toast = (text: string, ok = true) => ({ showToast: ok ? { text, appearance: 'success' as const } : text });

// Mods: the first run. Starts season 1 and makes the day 1 post.
menu.post('/start-season', async (c) => {
  try {
    const postId = await startSeason();
    return c.json<UiResponse>({ navigateTo: postUrl(postId) });
  } catch (error) {
    console.error('start-season failed', error);
    return c.json<UiResponse>(toast(error instanceof Error ? error.message : 'Couldn’t start the season', false), 400);
  }
});

// Mods: opens today's post, where moderators get the "Review" link (show ideas and suggested names).
menu.post('/review', async (c) => {
  const url = await todayPostUrl();
  if (!url) return c.json<UiResponse>(toast('Start the season first', false));
  return c.json<UiResponse>({ navigateTo: url, showToast: 'Tap “Review” under the post' });
});

// Mods: the analytics report for the current season.
menu.post('/stats', async (c) => {
  const meta = await getMeta(MAIN);
  if (!meta) return c.json<UiResponse>(toast('Start the season first', false));
  return c.json<UiResponse>({
    showForm: {
      name: 'stats',
      form: { title: `Stitchling season ${meta.season}, day ${meta.day}`, description: await report(meta.season, meta.day), acceptLabel: 'Close', fields: [] },
    },
  });
});

// Mods, for testing a whole season in a private subreddit: close the Lab and resolve today now.
menu.post('/advance-day', async (c) => {
  try {
    await cutoffIfDue(true);
    const result = await resolveIfDue(true);
    const url = await todayPostUrl();
    return c.json<UiResponse>(url ? { navigateTo: url, showToast: result } : toast(result));
  } catch (error) {
    console.error('advance-day failed', error);
    return c.json<UiResponse>(toast('Couldn’t advance the day. Run it again', false), 400);
  }
});

// Mods, for testing: delete every post the app made and wipe the game (asks first, and wants RESET typed).
menu.post('/reset', (c) =>
  c.json<UiResponse>({
    showForm: {
      name: 'resetAll',
      form: {
        title: 'Reset Stitchling?',
        description: 'This deletes every Stitchling post in this subreddit (daily votes, drawings, Hall of Fame, leaderboard) and wipes every creature, drawing, show, streak and win, including the flair Stitchling gave each player. It cannot be undone.',
        acceptLabel: 'Delete everything',
        fields: [{ type: 'string', name: 'confirm', label: 'Type RESET to confirm', required: true }],
      },
    },
  })
);

// Anyone: what Stitchling stores about them, and removing it (asks first).
menu.post('/delete-my-data', async (c) => {
  const v = viewer();
  if (!v) return c.json<UiResponse>(toast('Log in first', false));
  return c.json<UiResponse>({
    showForm: {
      name: 'deleteMyData',
      form: {
        title: 'Delete your Stitchling data?',
        description: `This removes u/${v.name}'s streak, days voted, wins, crowns and flair. Votes already counted and drawings already on the creature stay, without your stats.`,
        acceptLabel: 'Delete my data',
        fields: [],
      },
    },
  });
});
