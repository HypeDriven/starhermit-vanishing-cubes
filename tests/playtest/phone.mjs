// First-time phone playtest through the visible UI. node tests/playtest/phone.mjs
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { existsSync, readFileSync, readdirSync, statSync, mkdirSync } from 'node:fs';
import { extname, join, normalize, resolve } from 'node:path';
const dir = resolve('.');
const OUT = join(dir, 'out/playtest/phone'); mkdirSync(OUT, { recursive: true });
const roots = [dir, resolve(dir, '..'), ...readdirSync(resolve(dir, '..')).map((d) => resolve(dir, '..', d))];
let chromium; for (const r of roots) { const p = join(r, 'node_modules', 'playwright-core'); if (existsSync(p)) { ({ chromium } = createRequire(join(r, 'package.json'))('playwright-core')); break; } }
const types = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.ts': 'text/plain', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.ogg': 'audio/ogg', '.wav': 'audio/wav', '.mp3': 'audio/mpeg' };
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
const { launchChrome } = await import('/home/albert/games/tools/gpu-chrome.mjs');
const { browser, gpu, close } = await launchChrome(chromium);
console.log('# chrome on', gpu);
const W = 390, H = 844;
const ctx = await browser.newContext({ viewport: { width: W, height: H }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
const page = await ctx.newPage();
const cdp = await ctx.newCDPSession(page);
page.on('pageerror', (e) => console.log('PAGEERROR', e.message));
page.on('console', (m) => { if (m.type() === 'error') console.log('CONSOLE-ERR', m.text().slice(0, 200)); });
let n = 0, acts = 0;
const wait = (ms) => page.waitForTimeout(ms);
const shot = async (tag) => { await page.screenshot({ path: join(OUT, String(n++).padStart(2, '0') + '.png') }).catch(() => {}); console.log(`# shot ${n - 1} ${tag}`); };
const state = async (tag) => {
  const s = await page.evaluate(() => ({ text: document.body.innerText.replace(/\s+/g, ' ').slice(0, 500), buttons: [...document.querySelectorAll('[role=button],[role=checkbox],button')].map((e) => (e.getAttribute('aria-label') || e.innerText || '').trim()).filter(Boolean).slice(0, 40) }));
  console.log(`## ${tag}\n text: ${s.text}\n buttons: ${s.buttons.join(' | ')}`);
  return s;
};
const touch = async (x, y, hold = 80) => { await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y, id: 1 }] }); await wait(hold); await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await wait(300); };
const swipe = async (x1, y1, x2, y2, steps = 8) => { await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: x1, y: y1, id: 1 }] }); for (let j = 1; j <= steps; j++) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x1 + (x2 - x1) * j / steps, y: y1 + (y2 - y1) * j / steps, id: 1 }] }); await wait(30); } await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await wait(300); };
const find = (name) => page.getByRole('button', { name, exact: true }).or(page.getByRole('checkbox', { name, exact: true })).or(page.getByText(name, { exact: true })).first();
const press = async (name) => {
  const el = find(name);
  for (let k = 0; k < 8 && !(await el.count()); k++) { await swipe(W / 2, H * 0.75, W / 2, H * 0.75 - 160); }
  if (!(await el.count())) console.log('# dbg', name, await page.evaluate((nm) => [...document.querySelectorAll('*')].filter((e) => (e.getAttribute('aria-label') || '') === nm).map((e) => e.outerHTML.slice(0, 300)).join('\n'), name));
  await el.waitFor({ state: 'attached', timeout: 15000 });
  let b = await el.boundingBox();
  if (!b) { console.log('# no bbox for', name, await el.evaluate((e) => e.outerHTML.slice(0, 200) + ' ' + (e.parentElement && getComputedStyle(e.parentElement).cssText.length))); throw new Error('nobbox ' + name); }
  for (let k = 0; k < 8 && (b.height < 8 || b.y + b.height > H - 6); k++) { await swipe(W / 2, H * 0.8, W / 2, H * 0.8 - 160); b = await el.boundingBox(); }
  await wait(700); b = await el.boundingBox() || b;
  console.log('# tap', name, JSON.stringify(b)); await touch(b.x + b.width / 2, b.y + b.height / 2);
  if (++acts % 3 === 0) await shot('after ' + name);
};
const clear = () => page.getByRole('button', { name: /Activate to release\.$/ });
const sleepUntil = async (fn, ms) => { for (let t = 0; t < ms; t += 500) { if (await fn()) return true; await wait(500); } return false; };
const playBoard = async (maxTaps = 150) => {
  let taps = 0, idle = 0, rot = 0;
  for (let i = 0; i < maxTaps; i++) {
    const t = await page.evaluate(() => document.body.innerText);
    if (/Board cleared!|Round conceded|Game over|Time's up|Out of moves|Round failed/i.test(t)) return { taps, end: t.replace(/\s+/g, ' ').slice(0, 300) };
    const el = clear().first();
    if (!(await el.count())) { await wait(400); if (idle === 60 || idle === 100 || idle === 140 || idle === 180) { const rr = find(idle === 140 ? 'Hint' : 'Rotate right'); if (await rr.count()) { const rb = await rr.boundingBox(); if (rb) { await touch(rb.x + rb.width / 2, rb.y + rb.height / 2); rot++; } } } if (++idle > 240) return { taps, end: 'idle (rotations ' + rot + '): ' + t.replace(/\s+/g, ' ').slice(0, 200) }; continue; } idle = 0;
    const b = await el.boundingBox(); if (!b) continue;
    await touch(b.x + b.width / 2, b.y + b.height / 2); taps++;
    if (taps % 4 === 1) await shot('tap ' + taps);
    await wait(250);
  }
  return { taps, end: 'maxTaps' };
};
try {
  await page.goto(url, { waitUntil: 'load', timeout: 120000 });
  await page.waitForFunction(() => ['running', 'error'].includes(document.documentElement.dataset.starhermit), null, { timeout: 90000 });
  await wait(5000);
  await shot('title'); await state('title');
  const mode = process.env.STEPS || 'explore';
  if (mode === 'journey') {
    await press('Journey'); await wait(1500); await press('First Step'); await wait(3000); await shot('j1 board'); await state('j1');
    for (let st = 1; st <= 2; st++) {
      const r = await playBoard(200); console.log('JOURNEY', st, JSON.stringify(r)); await wait(1500); await shot('j end ' + st); await state('j end ' + st);
      if (await find('Next stage').count()) { await press('Next stage'); await wait(3000); await state('next'); } else break;
    }
  }
  if (mode === 'play') {
    await press('Help'); await wait(600); await state('help'); await shot('help');
    await press('Back').catch((e) => console.log('back fail', e.message.split('\n')[0])); await wait(800); await state('after help back');
    await press('All modes'); await press('Learn'); await wait(800); await state('learn menu'); await shot('learn menu');
    await press('Release').catch(() => {});
    await find('Pause').waitFor({ timeout: 60000 }); await wait(3000); await state('learn board'); await shot('learn board');
    await swipe(60, 600, 200, 600); await wait(500); await shot('dragged');
    const hud = await state('hud');
    let r = await playBoard(); console.log('LEARN', JSON.stringify(r)); await wait(1000); await shot('learn end'); await state('learn end');
    for (let les = 2; les <= 6; les++) {
      if (!(await find('Next lesson').count())) break;
      await press('Next lesson'); await find('Pause').waitFor({ timeout: 60000 }).catch(() => {}); await wait(2500);
      await shot('lesson ' + les); await state('lesson ' + les);
      if (les === 2) { for (const [x, y] of [[195, 300], [150, 350], [240, 350], [195, 420], [120, 420], [270, 420], [195, 500]]) { await touch(x, y); } await shot('blind taps'); await state('after blind taps'); }
      r = await playBoard(); console.log('LESSON', les, JSON.stringify(r)); await wait(800); await shot('lesson end ' + les); await state('lesson end ' + les);
    }
    await press('Modes'); await wait(1200); await state('modes (Modes pressed)'); await shot('modes pressed');
    await page.reload({ waitUntil: 'load' }); await page.waitForFunction(() => document.documentElement.dataset.starhermit === 'running', null, { timeout: 90000 }); await wait(5000); await state('reloaded title');
    await press('Journey'); await wait(1500); await state('journey'); await shot('journey');
    await press('First Step'); await wait(1500); await state('after First Step'); await shot('first step');
    for (let stage = 1; stage <= 3; stage++) {
      await find('Pause').waitFor({ timeout: 60000 }).catch(() => {}); await wait(2500); await shot('j board ' + stage); await state('j board ' + stage);
      r = await playBoard(); console.log('JOURNEY', stage, JSON.stringify(r)); await wait(1000); await shot('j end ' + stage); await state('j end ' + stage);
      if (await find('Next stage').count()) await press('Next stage'); else break;
    }
    // lose attempts: Challenge mode, then wait/tap blocked
    for (const [m, sub] of [['Challenge', null]]) {
      try {
        await page.reload({ waitUntil: 'load' }); await page.waitForFunction(() => document.documentElement.dataset.starhermit === 'running', null, { timeout: 90000 }); await wait(5000);
        await press('All modes');
        await press(m); await wait(1500); if (/Choose a mode/.test(await page.evaluate(() => document.body.innerText))) { console.log('retap', m); await press(m); await wait(1500); } await state(m); await shot(m);
        for (const b of ['Exact Measure', 'Easy', 'Start', 'Play', 'Release']) if (await find(b).count()) { await press(b); await wait(1500); await state(m + ' after ' + b); break; }
        await wait(3000); await shot(m + ' board'); await state(m + ' board');
        r = await playBoard(60); console.log(m.toUpperCase(), JSON.stringify(r)); await shot(m + ' end'); await state(m + ' end');
      } catch (e) { console.log('MODE FAIL', m, e.message.split('\n')[0]); await shot('modefail'); await state('modefail'); }
    }
    // LOSE: Ninety Seconds challenge, do nothing but wrong rotation, watch the clock
    try {
      await page.reload({ waitUntil: 'load' }); await page.waitForFunction(() => document.documentElement.dataset.starhermit === 'running', null, { timeout: 90000 }); await wait(5000);
      await press('All modes'); await press('Challenge'); await wait(1500); await press('Ninety Seconds'); await wait(3000); await shot('90s start'); await state('90s start');
      for (let t = 0; t < 110; t += 10) { await wait(10000); const tx = await page.evaluate(() => document.body.innerText.replace(/\s+/g, ' ').slice(0, 160)); console.log('T+' + t, tx); if (/Time|failed|conceded|over/i.test(tx) && !/Ninety Seconds/.test(tx.slice(0, 0))) { if (/Round|Time's up|failed/i.test(tx)) break; } }
      await shot('90s end'); await state('90s end');
    } catch (e) { console.log('LOSE FAIL', e.message.split('\n')[0]); await shot('losefail'); await state('losefail'); }
  }
  if (mode === 'explore') {
    for (const b of ['All modes']) { try { await press(b); await state('after ' + b); await shot(b); } catch (e) { console.log('no', b, e.message.split('\n')[0]); } }
    await swipe(W / 2, H * 0.7, W / 2, H * 0.3); await state('scrolled'); await shot('scrolled');
  }
} catch (e) { console.log('FAIL', e.message.split('\n')[0]); await shot('fail'); await state('fail'); }
globalThis.__api = { press, state, shot, playBoard, find, touch, swipe, page, clear, wait, sleepUntil };
if (!process.env.NOEXIT) { await ctx.close(); await close(); server.close(); process.exit(0); }
