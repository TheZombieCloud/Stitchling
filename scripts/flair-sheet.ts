// A picture of every flair the app sets, drawn from the same values the server uses:
//   node --experimental-strip-types --no-warnings --import ./tools/test-loader.mjs scripts/flair-sheet.ts
// Writes recordings/art/flairs.png. It is a mock-up of how Reddit shows flair, not a screenshot of Reddit.
import { existsSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { dayFlair, drawingFlair, FLAIR_RANKS, flairLook, POST_FLAIR } from '../src/shared/rules.ts';

const out = join(dirname(fileURLToPath(import.meta.url)), '..', 'recordings', 'art');
mkdirSync(out, { recursive: true });
const browserPath = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
].find((p) => p && existsSync(p));

const pill = (text: string, bg: string, tone: string) => `<span class="pill" style="background:${bg};color:${tone === 'dark' ? '#111' : '#fff'}">${text}</span>`;

// one player per rank, with numbers a player of that tenure might have
const players: [string, number, number, number, number][] = [
  ['new_here', 1, 1, 0, 0],
  ['okra_okay', 4, 4, 0, 0],
  ['pixelpip', 9, 7, 2, 1],
  ['moss_wrangler', 18, 0, 5, 1],
  ['gloopy', 45, 30, 4, 2],
];
const users = players
  .map(([name, days, streak, wins, badges]) => {
    const look = flairLook(days, streak, wins, badges);
    const rank = [...FLAIR_RANKS].reverse().find((r) => r.name === look.text.split(' ')[0]);
    return `<div class="row"><span class="when">${rank?.days ? `${rank.days}+ days voted` : 'from the first vote'}</span><b>u/${name}</b>${pill(look.text, look.backgroundColor, look.textColor)}</div>`;
  })
  .join('');

const day = (show: number, d: number, part: string | null, casting: boolean, ended: boolean) => {
  const f = dayFlair(show, d, part, casting, ended);
  return pill(f.text, POST_FLAIR[f.kind].backgroundColor, POST_FLAIR[f.kind].textColor);
};
const posts = [
  ['Today’s vote', day(1, 4, 'head', false, false)],
  ['The finale', day(1, 9, null, false, false)],
  ['A player show', day(2, 2, 'fins', false, false)],
  ['A part nobody has drawn yet', day(2, 3, 'teeth', true, false)],
  ['Yesterday’s post', day(1, 3, 'back', false, true)],
  ['A player’s drawing', pill(drawingFlair('head'), POST_FLAIR.drawing.backgroundColor, POST_FLAIR.drawing.textColor)],
  ['A finished creature', pill('Hall of Fame', POST_FLAIR.hall.backgroundColor, POST_FLAIR.hall.textColor)],
  ['The pinned post', pill('Leaderboard', POST_FLAIR.board.backgroundColor, POST_FLAIR.board.textColor)],
]
  .map(([what, p]) => `<div class="row"><span class="when">${what}</span>${p}</div>`)
  .join('');

const html = `<!doctype html><meta charset="utf-8"><style>
  body { margin: 0; padding: 28px 32px; background: #0e1113; color: #d7dadc; font: 15px/1.3 system-ui, "Segoe UI", sans-serif; width: 640px; }
  h1 { font-size: 13px; letter-spacing: .08em; text-transform: uppercase; color: #8b9499; margin: 0 0 12px; }
  h1 + .row { border-top: 1px solid #23282b; }
  .row { display: flex; align-items: center; gap: 10px; padding: 9px 0; border-bottom: 1px solid #23282b; }
  .when { width: 210px; color: #8b9499; font-size: 13px; }
  b { font-weight: 600; }
  .pill { padding: 2px 9px; border-radius: 20px; font-size: 12px; font-weight: 600; white-space: nowrap; }
  section + section { margin-top: 26px; }
</style><section><h1>Player flair, by days voted</h1>${users}</section><section><h1>Post flair</h1>${posts}</section>`;

const browser = await chromium.launch({ executablePath: browserPath });
const page = await (await browser.newContext({ deviceScaleFactor: 2 })).newPage();
await page.setContent(html);
await page.locator('body').screenshot({ path: join(out, 'flairs.png') });
await browser.close();
console.log('flairs.png');
