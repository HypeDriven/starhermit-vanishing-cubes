// Competitive desktop playtest via real UI. node tests/playtest/desktop.mjs
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { existsSync, readFileSync, readdirSync, statSync, mkdirSync } from 'node:fs';
import { extname, join, normalize, resolve } from 'node:path';
const dir = resolve('.');
const OUT = join(dir, 'out/playtest/desktop'); mkdirSync(OUT, { recursive: true });
function findPW() { const roots = [dir, resolve(dir, '..'), ...readdirSync(resolve(dir, '..')).map((d) => resolve(dir, '..', d))];
  for (const r of roots) { const p = join(r, 'node_modules', 'playwright-core'); if (existsSync(p)) return createRequire(join(r, 'package.json'))('playwright-core'); }
  if (existsSync('/node_modules/playwright-core')) return createRequire('/node_modules/x.js')('playwright-core'); throw new Error('no playwright'); }
const { chromium } = findPW();
const types = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.ogg': 'audio/ogg', '.wav': 'audio/wav', '.mp3': 'audio/mpeg' };
const server = createServer((req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/^\/+/, '') || 'index.html';
  if (path === 'api/v1/time') { res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ serverTime: Date.now(), serverTimeIso: new Date().toISOString() })); return; }
  const parts = path.split('/');
  if (parts.some((p) => p.startsWith('.') || p === '..') || ['tests', 'tools', 'node_modules', 'out'].includes(parts[0])) { res.writeHead(404).end(); return; }
  const file = join(dir, path);
  if (!existsSync(file) || !statSync(file).isFile()) { res.writeHead(404).end(); return; }
  res.writeHead(200, { 'content-type': types[extname(file)] ?? 'application/octet-stream' }).end(readFileSync(file));
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const url = `http://127.0.0.1:${server.address().port}/`;
const { launchChrome } = await import('/home/albert/games/tools/gpu-chrome.mjs').catch(() => import(join(process.env.HOME, 'games/tools/gpu-chrome.mjs')));
const { browser, gpu, close } = await launchChrome(chromium);
console.log('# chrome on', gpu);
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await ctx.newPage();
const errs = [];
page.on('console', (m) => { if (['error', 'warning'].includes(m.type()) && !/adapters|GL Driver|\/api\//.test(m.text())) errs.push(m.text().slice(0, 200)); });
page.on('pageerror', (e) => errs.push('pageerror ' + e.message));
await page.goto(url, { waitUntil: 'load', timeout: 120000 });
await page.waitForFunction(() => ['running', 'error'].includes(document.documentElement.dataset.starhermit), null, { timeout: 90000 }).catch(() => {});
await page.waitForTimeout(4000);
let n = 0, acts = 0;
const state = async (tag) => {
  const t = await page.evaluate(() => document.body.innerText.replace(/\s+/g, ' ').slice(0, 700)).catch(() => '?');
  const b = await page.evaluate(() => [...document.querySelectorAll('[role=button],[role=checkbox],button')].map((e) => e.getAttribute('aria-label') || e.innerText).filter(Boolean).slice(0, 40).join(' | ')).catch(() => '?');
  console.log(`## ${tag}\n  TEXT: ${t}\n  BTNS: ${b}`);
};
const shot = async (tag) => { n++; await page.screenshot({ path: join(OUT, String(n).padStart(2, '0') + '.png') }).catch(() => {}); await state(tag); };
const btn = (name) => page.getByRole('button', { name, exact: true }).or(page.getByText(name, { exact: true })).first();
const has = async (name) => (await btn(name).count()) > 0;
const click = async (name) => { const e = btn(name); if (!(await e.count())) { console.log('  (missing)', name); return false; }
  const b = await e.boundingBox(); if (!b) return false; await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2); await page.waitForTimeout(500); acts++; if (acts % 3 === 0) await shot('after ' + name); return true; };
const clearCube = () => page.getByRole('button', { name: /Activate to release\.$/ });
const cubeLabels = () => page.evaluate(() => [...document.querySelectorAll('[role=button]')].map((e) => e.getAttribute('aria-label')).filter((l) => /release/i.test(l || '')).slice(0, 5));
const playBoard = async (max, { blunder = false, tag = '' } = {}) => {
  let clicks = 0, misses = 0;
  await clearCube().first().waitFor({ timeout: 40000 }).catch(() => console.log('  no cubes appeared'));
  for (let i = 0; i < max; i++) {
    const t = await page.evaluate(() => document.body.innerText).catch(() => '');
    if ((await btn('Retry').count()) || (await btn('Next stage').count())) { console.log('  round end after', clicks, 'clicks'); return; }
    let el = clearCube().first();
    if (blunder && clicks >= 2) { // click a non-clear cube
      const any = page.locator('[role=button][aria-label]').filter({ hasNotText: /Activate to release\./ }).filter({ hasText: /^$/ });
      const l = await page.evaluate(() => [...document.querySelectorAll('[role=button]')].map((e) => e.getAttribute('aria-label')).filter((x) => /cube/i.test(x || '') && !/Activate to release/.test(x)).slice(0, 3));
      console.log('  blocked cubes labels', JSON.stringify(l));
      const b = page.locator('[role=button]').filter({ has: page.locator('xpath=self::*') });
      const blocked = page.getByRole('button', { name: /cube/i }).filter({ hasNotText: /zzzz/ });
      const cnt = await blocked.count();
      for (let k = 0; k < cnt; k++) { const lab = await blocked.nth(k).getAttribute('aria-label'); if (lab && !/Activate to release\.$/.test(lab)) { el = blocked.nth(k); console.log('  blunder click', lab); break; } }
      blunder = false;
    }
    if (!(await el.count())) { await page.waitForTimeout(600); if (++misses > 25) { console.log('  stuck: no clear cube'); return; } continue; }
    misses = 0;
    const b = await el.boundingBox(); if (!b) { await page.waitForTimeout(300); continue; }
    await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2); clicks++; acts++;
    await page.waitForTimeout(350);
    if (clicks % 4 === 0) await shot(tag + ' click ' + clicks);
  }
};
const waitText = async (re, ms = 20000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { const t = await page.evaluate(() => document.body.innerText).catch(() => ''); if (re.test(t)) return true; await page.waitForTimeout(500); } return false; };
const full = async (tag) => { const t = await page.evaluate(() => document.body.innerText.replace(/\s+/g, ' ')); console.log('## FULL ' + tag + ': ' + t.slice(0, 1500)); };
const finish = async (tag) => { console.log('  results seen:', await waitText(/Board cleared|conceded|Defeat|failed|Game over|Round over|Results/i, 20000)); await btn('Retry').waitFor({ timeout: 15000 }).catch(() => console.log('  no Retry button')); await page.waitForTimeout(800); await shot(tag + ' results'); await full(tag + ' results'); };
const goMenu = async () => { for (const b of ['Done', 'Modes', 'Leave round', 'Menu', 'Back', 'Close']) if (await has(b)) { await click(b); await page.waitForTimeout(1000); break; } };
try {
  await shot('title');
  // Journey
  await click('Play'); await playBoard(200, { tag: 'j1' }); await finish('journey1');
  if (await has('Next stage')) { await click('Next stage'); await page.waitForTimeout(2500); await full('stage2 start');
    // use hint, rotate, undo like a score chaser
    await click('Hint'); await page.waitForTimeout(500); await full('after hint');
    await click('Rotate left'); await click('Rotate right'); await click('Reset camera'); await full('after rotate');
    await playBoard(200, { blunder: true, tag: 'j2' }); await finish('journey2'); }
  for (const b of ['Retry', 'Next stage', 'Menu', 'Back', 'Home']) if (await has(b)) { console.log('  result buttons incl', b); }
  await full('after j2');
  // list results actions
  await shot('post-j2');
  await goMenu(); await shot('menu');
  for (const m of ['All modes']) if (await has(m)) { await click(m); await page.waitForTimeout(1200); await full('all modes'); }
  for (const m of ['Practice', 'Challenge']) {
    if (await has(m)) { await click(m); await page.waitForTimeout(1200); await full(m + ' menu');
      for (const d of ['Easy', 'Hard', 'Normal', 'Medium', 'Start', 'Release']) if (await has(d)) { await click(d); break; }
      await page.waitForTimeout(2500); await full(m + ' started'); await playBoard(150, { tag: m }); await finish(m);
      await goMenu(); if (await has('All modes')) await click('All modes'); }
  }
  for (const m of ['Daily challenge', 'Scores', 'Profile', 'Help']) { await goMenu(); if (await has(m)) { await click(m); await page.waitForTimeout(1500); await full(m); await shot(m); await goMenu(); } }
} catch (e) { console.log('ERR', e.message.split('\n')[0]); await shot('failed'); }
console.log('console problems:', JSON.stringify(errs.slice(0, 10)));
await close(); server.close();
