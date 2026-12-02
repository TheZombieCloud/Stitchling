// Stills of every screen from the demo build, at phone width:
//   npx vite build --config demo/vite.config.ts && node scripts/shots.mjs
// Writes recordings/shots/*.png.
import { createServer } from 'node:http';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname, extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const site = join(root, 'dist-demo');
const out = join(root, 'recordings', 'shots');
mkdirSync(out, { recursive: true });
const browserPath = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
].find((p) => p && existsSync(p));
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.woff': 'font/woff' };
const server = createServer((req, res) => {
  const path = join(site, decodeURIComponent(new URL(req.url, 'http://x').pathname));
  if (!path.startsWith(site) || !existsSync(path)) return void res.writeHead(404).end();
  res.writeHead(200, { 'Content-Type': MIME[extname(path)] ?? 'application/octet-stream' }).end(readFileSync(path));
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;

const browser = await chromium.launch({ executablePath: browserPath });
const ctx = await browser.newContext({ viewport: { width: 390, height: 512 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
const page = await ctx.newPage();
page.on('pageerror', (e) => console.log('pageerror:', e.message));
page.on('console', (m) => m.type() === 'error' && console.log('console:', m.text()));
const shot = async (name, url, full = false, act) => {
  await page.goto(`${base}/${url}`);
  await page.waitForTimeout(700);
  if (act) await act(page), await page.waitForTimeout(500);
  await page.screenshot({ path: join(out, `${name}.png`), fullPage: full });
  const over = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth);
  console.log(name, over ? 'HORIZONTAL OVERFLOW' : 'ok', await page.evaluate(() => document.documentElement.scrollHeight));
};
for (const s of ['vote', 'back', 'voted', 'young', 'closed', 'finale', 'hall', 'drawing', 'board']) await shot(`inline-${s}`, `splash.html?s=${s}&reset=1`);
await shot('inline-help', 'splash.html?s=vote&reset=1', false, (p) => p.getByRole('button', { name: 'How it works' }).click());
await shot('inline-mod', 'splash.html?s=voted&mod=1&reset=1');
await shot('inline-board-panel', 'splash.html?s=voted&reset=1', false, (p) => p.getByRole('button', { name: 'Leaderboard' }).click());
await shot('inline-actions', 'splash.html?s=voted&actions=1&reset=1');
await shot('inline-flip', 'splash.html?s=voted&reset=1', false, async (p) => { await p.getByRole('tab', { name: /Channel 2/ }).click(); await p.waitForTimeout(600); });
await shot('inline-flip-voted', 'splash.html?s=voted&reset=1', false, async (p) => { await p.getByRole('tab', { name: /Channel 2/ }).click(); await p.waitForTimeout(600); await p.getByRole('button', { name: /^Vote for/ }).click(); await p.waitForTimeout(600); });
await shot('inline-vote-again', 'splash.html?s=voted&fresh=1&reset=1');
await shot('inline-tryon', 'splash.html?s=vote&reset=1', false, async (p) => { await p.getByRole('button', { name: /Snowball/ }).click(); await p.waitForTimeout(700); });
await shot('inline-swiped', 'splash.html?s=vote&reset=1', false, async (p) => { await p.locator('.strip').evaluate((el) => el.scrollBy({ left: 580 })); await p.waitForTimeout(700); });
await shot('inline-just-voted', 'splash.html?s=vote&reset=1', false, async (p) => { await p.getByRole('button', { name: /Snowball/ }).click(); await p.waitForTimeout(700); await p.getByRole('button', { name: /^Vote for/ }).click(); await p.waitForTimeout(700); });
await shot('inline-body', 'splash.html?s=body&reset=1');
await shot('inline-hall-tab', 'splash.html?s=board&reset=1', false, async (p) => { await p.getByRole('tab', { name: /Hall of Fame/ }).click(); await p.waitForTimeout(500); });
await shot('inline-name-panel', 'splash.html?s=finale&reset=1', false, async (p) => { await p.getByRole('button', { name: 'Suggest a name' }).click(); await p.locator('#creature-name').fill('Captain Noodle'); await p.waitForTimeout(300); });
await shot('inline-named', 'splash.html?s=finale&reset=1', false, async (p) => { await p.getByRole('button', { name: 'Suggest a name' }).click(); await p.locator('#creature-name').fill('Captain Noodle'); await p.getByRole('button', { name: /^Suggest “/ }).click(); await p.waitForTimeout(900); });
await shot('inline-ch', 'splash.html?s=ch&reset=1');
await shot('inline-casting', 'splash.html?s=casting&reset=1');
await page.setViewportSize({ width: 288, height: 512 });
for (const s of ['vote', 'voted', 'finale', 'board']) await shot(`narrow-${s}`, `splash.html?s=${s}&reset=1`);
await shot('narrow-board-panel', 'splash.html?s=voted&reset=1', false, (p) => p.getByRole('button', { name: 'Leaderboard' }).click());
await page.setViewportSize({ width: 390, height: 512 });

await page.setViewportSize({ width: 390, height: 844 });
await shot('lab-draw', 'lab.html', true, async (p) => {
  const c = p.locator('canvas').first();
  const box = await c.boundingBox();
  const drag = async (x0, y0, x1, y1) => {
    await p.mouse.move(box.x + box.width * x0, box.y + box.height * y0);
    await p.mouse.down();
    await p.mouse.move(box.x + box.width * x1, box.y + box.height * y1, { steps: 12 });
    await p.mouse.up();
  };
  const btn = (name) => p.getByRole('button', { name, exact: true });
  await btn('Mirror').click();
  await btn('white').click();
  await btn('Brush size 3').click();
  await drag(0.24, 0.27, 0.37, 0.27);
  await drag(0.19, 0.5, 0.42, 0.5);
  await drag(0.24, 0.73, 0.37, 0.73);
  await btn('gold').click();
  await drag(0.33, 0.55, 0.33, 0.55);
  await btn('ink').click();
  await btn('Brush size 2').click();
  await drag(0.35, 0.6, 0.35, 0.6);
  await p.locator('#name').fill('Gold Gaze');
});
await shot('lab-colour', 'lab.html?reset=1', true, async (p) => {
  await p.getByRole('button', { name: 'Any colour', exact: true }).click();
  const hue = await p.locator('.picker .hue').boundingBox();
  await p.mouse.click(hue.x + hue.width * 0.52, hue.y + hue.height / 2);
  const shade = await p.locator('.picker .shade').boundingBox();
  await p.mouse.click(shade.x + shade.width * 0.8, shade.y + shade.height * 0.15);
  await p.getByRole('button', { name: 'Brush size 3', exact: true }).click();
  const box = await p.locator('canvas').first().boundingBox();
  await p.mouse.move(box.x + box.width * 0.22, box.y + box.height * 0.5);
  await p.mouse.down();
  await p.mouse.move(box.x + box.width * 0.42, box.y + box.height * 0.5, { steps: 10 });
  await p.mouse.up();
  await p.locator('#hex').fill('ff5fa2');
  await p.mouse.move(box.x + box.width * 0.58, box.y + box.height * 0.5);
  await p.mouse.down();
  await p.mouse.move(box.x + box.width * 0.78, box.y + box.height * 0.5, { steps: 10 });
  await p.mouse.up();
});
await shot('lab-sent', 'lab.html?reset=1', true, async (p) => {
  const c = p.locator('canvas').first();
  const box = await c.boundingBox();
  await p.mouse.click(box.x + box.width * 0.3, box.y + box.height * 0.5);
  await p.locator('#name').fill('Gold Gaze');
  await p.getByRole('button', { name: /^Submit/ }).click();
});
await shot('lab-body', 'lab.html?s=finale&reset=1', true);
await shot('lab-after-body', 'lab.html?s=body&reset=1', true);
await shot('lab-today', 'lab.html?reset=1', true, async (p) => { await p.getByRole('button', { name: /today's head/i }).click(); await p.waitForTimeout(500); });
await shot('lab-review', 'review.html', true);
await shot('lab-shows', 'lab.html', true, (p) => p.getByRole('tab', { name: 'Shows' }).click());
await shot('lab-pitch', 'lab.html', true, async (p) => {
  await p.getByRole('tab', { name: 'Shows' }).click();
  await p.waitForTimeout(500);
  await p.getByRole('button', { name: /Pitch your own/ }).click();
  await p.waitForTimeout(300);
  await p.locator('#title').fill('Haunted teapot');
  const c = p.locator('canvas[aria-label^="Tap where this part goes"]');
  const put = async (i, name, x, y) => {
    await p.getByRole('textbox', { name: `Part ${i} name` }).fill(name);
    const b = await c.boundingBox();
    await p.mouse.click(b.x + b.width * x, b.y + b.height * y);
  };
  await put(1, 'spout', 0.84, 0.58);
  await put(2, 'lid', 0.48, 0.42);
  await put(3, 'ghost', 0.3, 0.3);
  // drag the ghost's corner to make it bigger
  const b = await c.boundingBox();
  await p.mouse.move(b.x + b.width * 0.46, b.y + b.height * 0.46);
  await p.mouse.down();
  await p.mouse.move(b.x + b.width * 0.62, b.y + b.height * 0.7, { steps: 8 });
  await p.mouse.up();
});
await shot('lab-ch-draw', 'lab.html?s=casting', true);
await browser.close();
server.close();
