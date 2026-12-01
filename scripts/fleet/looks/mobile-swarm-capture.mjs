#!/usr/bin/env node
// MOBILE-1 one-turn capture: a touch-emulated phone opens the game at the title, takes the Swarm
// door, launches round 1, and flies it with two thumbs. Writes the frames for a human look.
//
//   node scripts/fleet/game-lock.mjs run -- node scripts/fleet/looks/mobile-swarm-capture.mjs
//
// Frames land in .devshots/mobile-1/live/<tag>/. Portrait frames only show the rotate card.
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import net from 'node:net';
import { loadPlaywright } from '../../lib/load-playwright.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const argv = Object.fromEntries(process.argv.slice(2).map((a) => {
  const m = /^--([^=]+)(?:=(.*))?$/.exec(a); return m ? [m[1], m[2] ?? true] : [a, true];
}));
const LANDSCAPE = argv.portrait !== true;
const W = Number(argv.width) || (LANDSCAPE ? 844 : 390);
const H = Number(argv.height) || (LANDSCAPE ? 390 : 844);
const TAG = argv.tag || `${W}x${H}`;
const OUT = resolve(ROOT, argv.out || `.devshots/mobile-1/live/${TAG}`);
const BOOT_TIMEOUT = Number(argv['boot-timeout'] || 600) * 1000;
mkdirSync(OUT, { recursive: true });

const results = [];
const check = (name, ok, detail = '') => { results.push({ name, ok: !!ok, detail }); console.log(`${ok ? '  ok ' : ' FAIL'}  ${name}${detail ? '  — ' + detail : ''}`); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function freePort() {
  return new Promise((res, rej) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); }); s.on('error', rej); });
}
async function startServer() {
  const port = await freePort();
  const child = spawn(process.execPath, ['server.js', String(port)], {
    cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, SPACEFACE_PLAYER_STORE_DIR: '', SPACEFACE_USER_CONTENT_DIR: '', PORT: String(port) },
  });
  const t0 = Date.now();
  while (Date.now() - t0 < 60000) {
    try { const r = await fetch(`http://127.0.0.1:${port}/`); if (r.ok) return { url: `http://127.0.0.1:${port}/`, stop: () => child.kill() }; } catch { /* not up yet */ }
    await sleep(400);
  }
  child.kill(); throw new Error('game server did not start');
}

const server = await startServer();
const { chromium } = await loadPlaywright();
const chromeExe = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe'].find(existsSync);
const browser = await chromium.launch({
  headless: true,
  ...(chromeExe ? { executablePath: chromeExe } : {}),
  args: ['--ignore-gpu-blocklist', '--enable-webgl', '--no-first-run', '--disable-background-timer-throttling', '--disable-renderer-backgrounding'],
});
const context = await browser.newContext({
  viewport: { width: W, height: H }, deviceScaleFactor: 2, isMobile: true, hasTouch: true,
  userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Mobile Safari/537.36',
});
const page = await context.newPage();
page.on('pageerror', (e) => console.log('  pageerror:', String(e.message).slice(0, 200)));
const cdp = await context.newCDPSession(page);
const live = new Map();
let touchSeq = 1;
const sendTouch = (type) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: [...live.values()].map((p) => ({ x: p.x, y: p.y, id: p.id, radiusX: 12, radiusY: 12, force: 1 })) });
const finger = {
  async down(x, y) { const id = touchSeq++; live.set(id, { id, x, y }); await sendTouch('touchStart'); return id; },
  async move(id, x, y) { live.set(id, { id, x, y }); await sendTouch('touchMove'); },
  async up(id) { live.delete(id); await sendTouch('touchEnd'); },
  async tap(x, y, hold = 70) { const id = await finger.down(x, y); await sleep(hold); await finger.up(id); },
  async drag(id, x0, y0, x1, y1, ms = 300, steps = 12) {
    for (let i = 1; i <= steps; i += 1) { await finger.move(id, x0 + (x1 - x0) * i / steps, y0 + (y1 - y0) * i / steps); await sleep(ms / steps); }
  },
};
const rect = (sel) => page.evaluate((s) => { const r = document.querySelector(s)?.getBoundingClientRect(); return r ? { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, h: r.height } : null; }, sel);
const shot = (name) => page.screenshot({ path: join(OUT, `${name}.png`) });
const read = () => page.evaluate(() => {
  const st = window.SF?.state;
  const q = (s) => document.querySelector(s);
  return {
    mode: st?.mode ?? null,
    run: st?.run ? { kind: st.run.kind, wave: st.run.wave, phase: st.run.phase, level: st.run.level } : null,
    paused: st?.paused ?? null,
    deck: !!q('.mf-flight') && !q('.mf-flight').hidden,
    portraitCard: (() => { const el = q('.mf-portrait'); if (!el) return null; const cs = getComputedStyle(el); return cs.display !== 'none' && el.getBoundingClientRect().width > 0; })(),
    arc: [...document.querySelectorAll('.mf-power')].map((b) => b.textContent.trim()),
    line: q('.mf-tether')?.textContent.trim() || null,
    boost: !!q('.mf-boost'),
    screens: [...(st?.ui?.screenStack || [])],
    video: st?.settings?.video ? {
      preset: st.settings.video.qualityPreset,
      mode: st.settings.video.qualityMode,
      renderScale: st.settings.video.renderScale,
      frameCap: st.settings.video.frameCap,
      bloomLevels: st.settings.video.bloomLevels,
      particles: st.settings.video.particleQuality,
      shadows: st.settings.video.shadows,
    } : null,
  };
});

try {
  console.log(`capture: ${server.url}  ${W}x${H}  ->  ${OUT}`);
  await page.goto(server.url, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.SF && window.SF.state, null, { timeout: BOOT_TIMEOUT }).catch(() => {});
  const splash = await page.waitForSelector('#cinematic-splash .cine-begin', { timeout: 60000 }).catch(() => null);
  if (splash) { await sleep(2500); await finger.tap(W / 2, H / 2); await sleep(1200); }
  if (await page.$('[data-screen="motionAsk"]:not([hidden])')) {
    await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => /^full/i.test(b.textContent.trim()))?.click());
    await sleep(800);
  }
  await page.waitForSelector('[data-screen="mainMenu"] button[data-action="swarm"]', { state: 'visible', timeout: BOOT_TIMEOUT });
  await sleep(1800);
  await shot('00-title');
  const title = await read();
  check('the title is up', title.mode === null || title.mode === 'menu', JSON.stringify(title.screens));

  const swarm = await rect('[data-screen="mainMenu"] button[data-action="swarm"]');
  check('the Swarm door is on screen', !!swarm && swarm.y > 0 && swarm.y < H, JSON.stringify(swarm));
  await finger.tap(swarm.x, swarm.y);
  await page.waitForSelector('.sf-swarm-enter-key', { state: 'visible', timeout: 120000 });
  await sleep(1400);
  await shot('01-swarm-setup');
  const enter = await rect('.sf-swarm-enter-key');
  check('Launch Swarm is on screen', !!enter && enter.y > 0 && enter.y < H, JSON.stringify(enter));
  check('the boot picked the Phone picture', await page.evaluate(() => {
    const v = window.SF?.state?.settings?.video || {};
    return v.qualityPreset === 'phone' && v.qualityMode === 'manual' && v.renderScale === 0.7
      && v.frameCap === 30 && v.bloomLevels === 1 && v.particleQuality === 'low' && v.shadows === false;
  }), JSON.stringify((await read()).video));
  await finger.tap(enter.x, enter.y);
  await page.waitForFunction(() => {
    const st = window.SF?.state;
    return !!st && st.mode === 'flight' && st.run && st.run.kind === 'survival' && st.run.wave >= 1;
  }, null, { timeout: BOOT_TIMEOUT, polling: 500 }).catch(() => {});
  await sleep(3500);
  const round = await read();
  check('Swarm round 1 is live', round.mode === 'flight' && round.run?.kind === 'survival' && round.run.wave >= 1, JSON.stringify(round.run));
  check('the twin-stick deck is up', round.deck === true);
  check('the arc carries the five powers', JSON.stringify(round.arc) === JSON.stringify(['PULL', 'SHOVE', 'PIN', 'BOMB', 'PLOW']), JSON.stringify(round.arc));
  check('the Line key is above the gun thumb', round.line === 'Line');
  check('Boost has its own key', round.boost === true);
  check('portrait is not showing the game', round.portraitCard === false);
  await shot('02-swarm-round-1');

  // Left thumb: drag the floating stick up-right for a beat.
  const sx = Math.round(W * 0.24), sy = Math.round(H * 0.7);
  const sid = await finger.down(sx, sy);
  await finger.drag(sid, sx, sy, sx + 48, sy - 52, 450);
  await sleep(900);
  await shot('03-flight-stick');
  check('the stick appears under the left thumb', await page.evaluate(() => { const s = document.querySelector('.mf-stick'); return !!s && !s.hidden; }));
  await finger.up(sid);
  await sleep(400);

  // Right thumb: hold anywhere right of the middle: it aims and fires.
  const fire = await finger.down(Math.round(W * 0.72), Math.round(H * 0.74));
  await sleep(800);
  await shot('04-flight-fire');
  check('the right side fires while held', await page.evaluate(() => document.querySelector('.mf-gun')?.dataset.held === '1'));
  await finger.drag(fire, Math.round(W * 0.72), Math.round(H * 0.74), Math.round(W * 0.78), Math.round(H * 0.62), 400);
  await sleep(500);
  await shot('05-flight-fire-aim');
  await finger.up(fire);
  await sleep(500);

  // The Line: tap to latch.
  const line = await rect('.mf-tether');
  await finger.tap(line.x, line.y);
  await sleep(700);
  await shot('06-line');
  check('the Line is reachable under the thumb', !!line && line.y > 0 && line.y < H, JSON.stringify(line));

  // Boost key: tap to latch.
  const boost = await rect('.mf-boost');
  await finger.tap(boost.x, boost.y);
  await sleep(700);
  await shot('07-boost');
  check('Boost latches from its key', await page.evaluate(() => document.querySelector('.mf-boost')?.dataset.on === '1'));
} catch (error) {
  check('capture ran to the end', false, String(error && error.stack || error).split('\n').slice(0, 3).join(' / '));
  await shot('99-failure').catch(() => {});
} finally {
  writeFileSync(join(OUT, 'report.json'), JSON.stringify({ url: server.url, size: [W, H], results }, null, 2));
  await browser.close().catch(() => {});
  server.stop();
}
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed  (${OUT})`);
process.exit(failed.length ? 1 : 0);
