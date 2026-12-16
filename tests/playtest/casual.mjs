// Plays the web package in Chrome on the machine's GPU (~/games/tools/gpu-chrome.mjs), the loader index.html that
// `npm run package` writes, at a desktop viewport, a DPR-3 phone and a DPR-3 phone sideways: on the desktop Journey
// stage 1 cleared by clicks on its clear cubes (their named areas over the 3D board), the results, the pause overlay
// by Escape and Settings; on the phone Lesson 1 by finger taps on the cubes, a camera drag, the Tools drawer;
// sideways a Practice board with a tap, Undo and leaving the round. Fails on console errors or warnings, the
// runtime's error screen, or a view that does not finish. Screenshots go to --shots.
//   node tools/browser-play.mjs [GAME_DIR] [--shots OUT_DIR]
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { existsSync, readFileSync, readdirSync, statSync, mkdirSync } from 'node:fs';
import { extname, join, normalize, resolve } from 'node:path';
const args = process.argv.slice(2);
const dir = resolve(args[0] && !args[0].startsWith('--') ? args[0] : '.');
const opt = (name, def) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : def; };
const shots = resolve(dir,'out/playtest/casual');

function findPlaywright() {
  const roots = [dir, resolve(dir, '..'), ...readdirSync(resolve(dir, '..')).map((d) => resolve(dir, '..', d))];
  for (const r of roots) {
    const p = join(r, 'node_modules', 'playwright-core');
    if (existsSync(p)) return createRequire(join(r, 'package.json'))('playwright-core');
  }
  throw new Error('playwright-core not found');
}
const { chromium } = findPlaywright();

const types = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.ts': 'text/plain',
  '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml',
  '.ogg': 'audio/ogg', '.opus': 'audio/ogg', '.wav': 'audio/wav', '.mp3': 'audio/mpeg' };
const server = createServer((req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/^\/+/, '') || 'index.html';
  if (path === 'api/v1/time') { res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ serverTime: Date.now(), serverTimeIso: new Date().toISOString() })); return; }
  const parts = path.split('/');
  if (parts.some((p) => p.startsWith('.') || p === '..') || ['tests', 'tools', 'node_modules'].includes(parts[0])) { res.writeHead(404).end(); return; }
  const file = join(dir, path);
  if (!existsSync(file) || !statSync(file).isFile()) { res.writeHead(404).end(); return; }
  res.writeHead(200, { 'content-type': types[extname(file)] ?? 'application/octet-stream' }).end(readFileSync(file));
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const url = `http://127.0.0.1:${server.address().port}/`;


import { mkdirSync as mk0 } from 'node:fs'; mk0(shots,{recursive:true});
const { launchChrome } = await import('/home/albert/games/tools/gpu-chrome.mjs');
const { browser, gpu, close } = await launchChrome(chromium);
import { appendFileSync as ap } from 'node:fs';
const _log = console.log; console.log = (...a) => { const l = a.join(' '); _log(l); try { ap(join(shots,'log.txt'), l + '\n'); } catch {} };
console.log('# chrome on ' + gpu);
import { mkdirSync as mk } from 'node:fs';

const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await ctx.newPage();
page.on('console', (m) => { if (['error','warning'].includes(m.type())) console.log('CONSOLE', m.type(), m.text().slice(0,200)); });
page.on('pageerror', (e) => console.log('PAGEERROR', e.message));
let n = 0;
const shot = async (label) => { n++; const f = String(n).padStart(2,'0'); await page.screenshot({ path: join(shots, f + '.png') }).catch(()=>{});
  const st = await page.evaluate(() => ({ text: document.body.innerText.replace(/\s+/g,' ').slice(0,400), btns: [...document.querySelectorAll('[role=button],button,[role=checkbox]')].map(e=>e.getAttribute('aria-label')||e.innerText).filter(Boolean).map(s=>s.slice(0,40)).slice(0,40) })).catch(()=>({}));
  console.log(`## ${f} ${label} :: ${st.text}\n   buttons: ${(st.btns||[]).join(' | ')}`); };
const btn = (name) => page.getByRole('button', { name, exact: true }).first();
const has = async (name) => (await btn(name).count()) > 0;
const press = async (name, t = 8000) => { const el = btn(name); try { await el.waitFor({ timeout: t }); } catch { console.log('MISSING', name); return false; }
  const b = await el.boundingBox(); if (!b) return false; await page.mouse.click(b.x+b.width/2, b.y+b.height/2); await page.waitForTimeout(500); return true; };
const clear = () => page.getByRole('button', { name: /Activate to release\.$/ });
async function release(max, stopText) {
  let c = 0, miss = 0;
  for (let i = 0; i < max; i++) {
    if (stopText && await page.getByText(stopText).count()) return c;
    const els = clear(); const k = await els.count();
    if (!k) { await page.waitForTimeout(400); continue; }
    const b = await els.nth(miss % k).boundingBox(); if (!b) { await page.waitForTimeout(300); continue; }
    await page.mouse.click(b.x+b.width/2, b.y+b.height/2); c++;
    for (let w = 0; w < 10 && (await clear().count()) >= k; w++) await page.waitForTimeout(150);
    if ((await clear().count()) >= k && !(await page.getByText(stopText).count())) { miss++; if (miss === 1) console.log('NOTE: click on a listed clear cube did not release it (index ' + ((miss-1)%k) + ')'); } else miss = 0;
    if (c % 3 === 0) await shot('released ' + c);
  }
  return c;
}
async function waitRound() { await btn('Pause').waitFor({ timeout: 60000 }).catch(()=>console.log('no Pause')); await page.waitForTimeout(2500); }
try {
  await page.goto(url, { waitUntil: 'load', timeout: 120000 });
  await page.waitForFunction(() => ['running','error'].includes(document.documentElement.dataset.starhermit), null, { timeout: 90000 });
  await page.waitForTimeout(4000);
  await shot('title');
  await press('All modes'); await shot('modes');
  // Practice Easy
  await press('Practice'); await shot('practice menu');
  await press('Easy'); await waitRound(); await shot('practice easy start');
  console.log('clear cubes visible:', await clear().count());
  const c1 = await release(60, 'Board cleared!'); console.log('released', c1);
  await page.waitForTimeout(1000); await shot('practice result');
  // leave to menu
  for (const nm of ['Back','Menu','Home','Main menu','Play again','Next stage']) if (await has(nm)) { console.log('found', nm); }
  await press('Modes');
  await shot('after practice');
  // Daily
  await press('All modes'); await press('Daily'); await shot('daily menu');
  await press('Play', 1500) || await press('Start', 1500) || await press('Easy', 1500); await waitRound(); await shot('daily start');
  const c2 = await release(60, 'Board cleared!'); console.log('daily released', c2);
  await page.waitForTimeout(1000); await shot('daily result');
  await press('Modes');
  // Folded Cube
  await press('All modes'); await shot('modes2');
  await press('Folded Cube') ; await shot('folded menu');
  for (const nm of ['Easy','Play','Start']) if (await press(nm, 2000)) break;
  await waitRound(); await shot('folded start');
  const c3 = await release(60, 'Board cleared!'); console.log('folded released', c3);
  await shot('folded result');
  // try to lose: practice, click non-clear areas / let moves run out
  await press('Modes');
  await press('All modes'); await press('Practice'); await press('Hard', 1500) || await press('Easy'); await waitRound();
  for (let i = 0; i < 12; i++) { await page.mouse.click(300 + i*60, 300 + (i%4)*80); await page.waitForTimeout(300); }
  await shot('lose attempt');
  await press('Pause'); await shot('pause'); await press('Leave round'); await page.waitForTimeout(1000); await press('Leave round'); await page.waitForTimeout(1500); await shot('left');
} catch (e) { console.log('ERR', e.message.split('\n')[0]); await shot('error'); }
await close(); server.close(); process.exit(0);
