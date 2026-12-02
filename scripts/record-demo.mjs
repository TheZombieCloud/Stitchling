// Records each Stitchling flow from the demo build (real client + demo/mock.ts) as an MP4:
//   npx vite build --config demo/vite.config.ts && node scripts/record-demo.mjs [name ...]
// Writes recordings/video/*.mp4. Needs Chrome or Edge and ffmpeg.
import { createServer } from 'node:http';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { chromium } from 'playwright-core';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const site = join(root, 'dist-demo');
const out = join(root, 'recordings', 'video');
const tmp = join(out, 'raw');
mkdirSync(tmp, { recursive: true });
const only = process.argv.slice(2);
const browserPath = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
].find((p) => p && existsSync(p));
const ffmpeg = process.env.FFMPEG ?? (existsSync('C:/ffmpeg/bin/ffmpeg.exe') ? 'C:/ffmpeg/bin/ffmpeg.exe' : 'ffmpeg');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.woff': 'font/woff' };
const server = createServer((req, res) => {
  const path = join(site, decodeURIComponent(new URL(req.url, 'http://x').pathname));
  if (!path.startsWith(site) || !existsSync(path)) return void res.writeHead(404).end();
  res.writeHead(200, { 'Content-Type': MIME[extname(path)] ?? 'application/octet-stream' }).end(readFileSync(path));
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch({ executablePath: browserPath });

const record = async (name, height, script) => {
  if (only.length && !only.includes(name)) return;
  const ctx = await browser.newContext({
    viewport: { width: 390, height },
    deviceScaleFactor: 2,
    hasTouch: true,
    isMobile: true,
  });
  const page = await ctx.newPage();
  // Chrome's screencast gives real device pixels (2x), unlike recordVideo.
  const cdp = await ctx.newCDPSession(page);
  const frames = [];
  cdp.on('Page.screencastFrame', ({ data, metadata, sessionId }) => {
    frames.push({ data, t: metadata.timestamp });
    cdp.send('Page.screencastFrameAck', { sessionId }).catch(() => {});
  });
  const startCast = () => cdp.send('Page.startScreencast', { format: 'png', maxWidth: 780, maxHeight: height * 2 });
  await startCast();
  page.on('load', () => void startCast().catch(() => {}));
  page.on('pageerror', (e) => console.log(name, 'pageerror:', e.message));
  const wait = (ms) => page.waitForTimeout(ms);
  const mark = async (x, y) =>
    page.evaluate(({ x, y }) => {
      const el = document.createElement('div');
      el.className = 'demo-tap';
      el.style.left = `${x}px`;
      el.style.top = `${y}px`;
      document.body.append(el);
      setTimeout(() => el.remove(), 700);
    }, { x, y });
  const tap = async (locator, after = 900) => {
    await locator.scrollIntoViewIfNeeded();
    const b = await locator.boundingBox();
    if (b) await mark(b.x + b.width / 2, b.y + b.height / 2);
    await wait(250);
    await locator.tap();
    await wait(after);
  };
  const button = (text) => page.getByRole('button', { name: text }).first();
  await script({ page, wait, tap, button, mark, go: async (url) => (await page.goto(`${base}/${url}`), await wait(900)) });
  await wait(600);
  const endT = Date.now() / 1000;
  await cdp.send('Page.stopScreencast').catch(() => {});
  await ctx.close();
  const dir = join(tmp, name);
  mkdirSync(dir, { recursive: true });
  const lines = ['ffconcat version 1.0'];
  frames.forEach((fr, i) => {
    const file = `f${String(i).padStart(5, '0')}.png`;
    writeFileSync(join(dir, file), Buffer.from(fr.data, 'base64'));
    lines.push(`file '${file}'`, `duration ${Math.max(0.001, (frames[i + 1]?.t ?? endT) - fr.t).toFixed(4)}`);
  });
  lines.push(`file 'f${String(frames.length - 1).padStart(5, '0')}.png'`);
  writeFileSync(join(dir, 'list.txt'), lines.join('\n'));
  const mp4 = join(out, `${name}.mp4`);
  const r = spawnSync(ffmpeg, ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', 'list.txt', '-vf', `fps=30,scale=780:${height * 2}:flags=neighbor`, '-c:v', 'libx264', '-preset', 'slow', '-crf', '22', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', '-an', mp4], { cwd: dir, encoding: 'utf8' });
  rmSync(dir, { recursive: true, force: true });
  if (r.status !== 0) throw new Error(String(r.stderr));
  console.log('wrote', mp4);
};

// Swipes the strip of drawings by dx pixels (negative = towards the later drawings).
const swipeStrip = async (page, wait, dx) => {
  const strip = page.locator('.strip');
  await strip.evaluate((el, d) => el.scrollBy({ left: d, behavior: 'smooth' }), -dx);
  await wait(1300);
};

// 1. The daily episode in the feed: every drawing is in the vote. Swipe the strip (leaders
// first), the creature tries on whichever is in the middle, vote, and vote again after the wait.
await record('1-feed-vote', 512, async ({ go, wait, tap, button, page }) => {
  await go('splash.html?s=vote&fast=1&reset=1');
  await wait(1800);
  await swipeStrip(page, wait, -150);
  await swipeStrip(page, wait, -150);
  await swipeStrip(page, wait, -150);
  await tap(button(/^Vote for/), 2500);
  await swipeStrip(page, wait, 150);
  await swipeStrip(page, wait, -300);
  await wait(4200);
  await tap(button(/^Vote for/), 2500);
});

// 2. From the post to the Lab: draw tomorrow's eyes, name them and submit; the drawing becomes a post.
await record('2-lab-draw', 844, async ({ go, wait, tap, button, page, mark }) => {
  await go('splash.html?s=voted&reset=1');
  await page.setViewportSize({ width: 390, height: 844 });
  await wait(900);
  await tap(button(/Draw tomorrow/), 1400);
  const grid = page.locator('canvas').first();
  const stroke = async (pts) => {
    const g = await grid.boundingBox();
    const [x0, y0] = pts[0];
    await mark(g.x + g.width * x0, g.y + g.height * y0);
    await page.mouse.move(g.x + g.width * x0, g.y + g.height * y0);
    await page.mouse.down();
    for (const [x, y] of pts.slice(1)) await page.mouse.move(g.x + g.width * x, g.y + g.height * y, { steps: 8 });
    await page.mouse.up();
    await wait(250);
  };
  const btn = (name) => page.getByRole('button', { name, exact: true });
  // Mirror on: one eye draws both. White of the eye, a gold iris with its darker partner, a pupil and a glint.
  await tap(btn('Mirror'), 500);
  await tap(btn('white'), 300);
  await tap(btn('Brush size 3'), 400);
  await stroke([[0.24, 0.27], [0.37, 0.27]]);
  await stroke([[0.19, 0.5], [0.42, 0.5]]);
  await stroke([[0.24, 0.73], [0.37, 0.73]]);
  // Any colour: a hue and a shade on the pad for the iris...
  const pad = async (sel, x, y, toX, toY) => {
    const el = page.locator(sel);
    await el.scrollIntoViewIfNeeded();
    const b = await el.boundingBox();
    await mark(b.x + b.width * x, b.y + b.height * y);
    await page.mouse.move(b.x + b.width * x, b.y + b.height * y);
    await page.mouse.down();
    if (toX !== undefined) await page.mouse.move(b.x + b.width * toX, b.y + b.height * toY, { steps: 16 });
    await page.mouse.up();
    await wait(500);
  };
  await tap(btn('Any colour'), 700);
  await pad('.picker .hue', 0.4, 0.5, 0.1, 0.5);
  await pad('.picker .shade', 0.3, 0.6, 0.9, 0.08);
  await stroke([[0.33, 0.55], [0.33, 0.55]]);
  // ...and a hex code typed in for its shadow.
  await tap(page.locator('#hex'), 200);
  await page.locator('#hex').fill('');
  await page.locator('#hex').pressSequentially('B8560F', { delay: 110 });
  await wait(400);
  await tap(btn('Brush size 1'), 300);
  await stroke([[0.3, 0.68], [0.37, 0.68]]);
  await tap(btn('Done'), 500);
  await tap(btn('ink'), 300);
  await tap(btn('Brush size 2'), 300);
  await stroke([[0.35, 0.6], [0.35, 0.6]]);
  await tap(btn('white'), 300);
  await tap(btn('Brush size 1'), 300);
  await stroke([[0.3, 0.46], [0.3, 0.46]]);
  // Fill the rest of the band, think better of it, undo.
  await tap(btn('Fill'), 400);
  await tap(btn('lilac'), 400);
  await stroke([[0.5, 0.12], [0.5, 0.12]]);
  await wait(700);
  await tap(btn('Undo'), 900);
  await tap(page.locator('#name'), 200);
  await page.locator('#name').pressSequentially('Gold Gaze', { delay: 90 });
  await wait(500);
  await tap(button(/^Submit/), 2800);
});

// 3. A drawing's own post in the subreddit.
await record('3-drawing-post', 512, async ({ go, wait }) => {
  await go('splash.html?s=drawing&reset=1');
  await wait(5000);
});

// 4. Moderators: keep or remove a reported show idea.
await record('4-mod-review', 844, async ({ go, wait, tap, button }) => {
  await go('review.html?reset=1');
  await wait(1200);
  await tap(button(/^Keep$/), 1500);
  await tap(button(/^Remove$/), 1500);
  await wait(800);
});

// 5. The finale: the finished creature needs a name. Look at the names, suggest one, then vote for someone else's.
await record('5-finale', 512, async ({ go, wait, tap, button, page }) => {
  await go('splash.html?s=finale&reset=1');
  await wait(1800);
  await tap(button(/^Biscuit/), 1400);
  await tap(button('Suggest a name'), 900);
  await tap(page.locator('#creature-name'), 200);
  await page.locator('#creature-name').pressSequentially('Captain Noodle', { delay: 70 });
  await tap(button(/^Suggest “/), 1800);
  await tap(button(/^Sir Wobbles/), 1200);
  await tap(button(/^Vote for “Sir Wobbles”/), 2600);
});

// 6. The other posts: yesterday's closed post, a new account, the Hall, the leaderboard post, a player's drawing post.
await record('6-other-posts', 512, async ({ go, wait }) => {
  for (const s of ['closed', 'young', 'hall', 'board', 'drawing']) {
    await go(`splash.html?s=${s}&reset=1`);
    await wait(s === 'hall' ? 6000 : 2600);
  }
});

// 7. Pitch a show: say what creature it is, name its parts, tap where each one goes, and drag a corner to resize one.
await record('7-pitch-show', 844, async ({ go, wait, tap, button, page, mark }) => {
  await go('lab.html?reset=1');
  await tap(page.getByRole('tab', { name: 'Shows' }), 1400);
  await tap(button(/Pitch your own show/), 1000);
  await tap(page.locator('#title'), 200);
  await page.locator('#title').pressSequentially('Haunted teapot', { delay: 70 });
  const grid = page.locator('canvas[aria-label^="Tap where this part goes"]');
  // Tap (or drag) on the creature, at fractions of the picture's width and height.
  const place = async (x, y, toX, toY) => {
    await grid.scrollIntoViewIfNeeded();
    const g = await grid.boundingBox();
    await mark(g.x + g.width * x, g.y + g.height * y);
    await page.mouse.move(g.x + g.width * x, g.y + g.height * y);
    await page.mouse.down();
    if (toX !== undefined) await page.mouse.move(g.x + g.width * toX, g.y + g.height * toY, { steps: 14 });
    await page.mouse.up();
    await wait(700);
  };
  const named = async (i, name) => {
    const input = page.getByRole('textbox', { name: `Part ${i} name` });
    await tap(input, 200);
    await input.pressSequentially(name, { delay: 70 });
  };
  await named(1, 'spout');
  await place(0.84, 0.58);
  await named(2, 'lid');
  await place(0.48, 0.42);
  // the lid is a small part: drag its corner in
  await place(0.64, 0.58, 0.58, 0.46);
  await named(3, 'ghost');
  await place(0.4, 0.3, 0.18, 0.2);
  await tap(page.getByRole('button', { name: 'Behind the body', exact: true }), 700);
  await wait(500);
  await tap(button(/^Pitch “/), 1800);
  await tap(button(/See all shows/), 1800);
});

// 8. A player show waiting for drawings: from the feed straight to drawing the wanted part.
await record('8-casting-call', 844, async ({ go, wait, tap, button, page, mark }) => {
  await go('splash.html?s=casting&reset=1');
  await page.setViewportSize({ width: 390, height: 844 });
  await wait(2500);
  await tap(button(/^Draw the teeth/), 1400);
  const grid = page.locator('canvas').first();
  const at = async (x, y) => {
    const g = await grid.boundingBox();
    await mark(g.x + g.width * x, g.y + g.height * y);
    await page.mouse.click(g.x + g.width * x, g.y + g.height * y);
    await wait(250);
  };
  const btn = (name) => page.getByRole('button', { name, exact: true });
  const line = async (x0, y0, x1, y1) => {
    const b = await grid.boundingBox();
    await mark(b.x + b.width * x0, b.y + b.height * y0);
    await page.mouse.move(b.x + b.width * x0, b.y + b.height * y0);
    await page.mouse.down();
    await page.mouse.move(b.x + b.width * x1, b.y + b.height * y1, { steps: 10 });
    await page.mouse.up();
    await wait(200);
  };
  // On the head (shown faintly): rose gums, a row of white teeth, dark gaps between them.
  await tap(btn('rose'), 300);
  await tap(btn('Brush size 2'), 300);
  await line(0.27, 0.56, 0.73, 0.56);
  await tap(btn('white'), 300);
  await tap(btn('Brush size 3'), 300);
  await line(0.29, 0.65, 0.71, 0.65);
  await tap(btn('ink'), 300);
  await tap(btn('Brush size 1'), 300);
  for (const x of [0.37, 0.47, 0.57, 0.66]) await line(x, 0.61, x, 0.69);
  await tap(page.locator('#name'), 200);
  await page.locator('#name').pressSequentially('Chompers', { delay: 80 });
  await wait(400);
  await tap(button(/^Submit/), 2200);
});

// 9. Channels: every show on air is in the row at the top. Vote on the main show, flip to
// channel 2 and vote there too, then flip back: both carry a tick.
await record('9-channels', 512, async ({ go, wait, tap, button, page }) => {
  await go('splash.html?s=vote&reset=1');
  await wait(1800);
  await tap(button(/^Vote for/), 1500);
  await tap(page.getByRole('tab', { name: /Channel 2/ }), 2600);
  await tap(button(/^Vote for/), 1500);
  await tap(page.getByRole('tab', { name: /Channel 1/ }), 1800);
  await tap(button('Leaderboard'), 3000);
  await tap(button('Back to the vote'), 1000);
});

async function page_wait(wait, ms) {
  await wait(ms);
}

await browser.close();
server.close();
rmSync(tmp, { recursive: true, force: true });
