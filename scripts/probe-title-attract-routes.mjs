#!/usr/bin/env node
// TITLE-ATTRACT-1 route proof: title -> Swarm round-one control timing and
// title -> Adventure New Game control/teardown memory on the real menu route.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadPlaywright } from './lib/load-playwright.mjs';
import { startFreshServer } from './capture-ui-matrix.mjs';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const OUT = path.join(ROOT, '.devshots', 'title-attract');
process.env.SPACEFACE_PLAYER_STORE_DIR = '';
const failures = [];
const check = (name, ok, detail='') => { console.log(`  ${ok?'ok  ':'FAIL'}  ${name}${detail?`  (${detail})`:''}`); if (!ok) failures.push(name); };
const mem = (page) => page.evaluate(() => {
  const r = window.SF?.state?.render?.renderer;
  const info = r?.info;
  return { heap: performance.memory?.usedJSHeapSize || 0,
    geometries: info?.memory?.geometries || 0, textures: info?.memory?.textures || 0,
    programs: Array.isArray(info?.programs) ? info.programs.length : 0 };
});
const control = (page) => page.evaluate(() => {
  const S = window.SF?.state; const me = S?.entities?.get?.(S.playerId);
  return { ok: !!(S && S.mode === 'flight' && S.timeScale > 0 && me && me.alive !== false && S.render?.flightVeilHoldsSim !== true),
    mode: S?.mode || null, top: S?.ui?.topScreen || null, wave: S?.run?.wave || null,
    arena: S?.run?.arenaId || null, x: me?.pos?.x || 0, z: me?.pos?.z || 0,
    speed: me?.vel ? Math.hypot(me.vel.x || 0, me.vel.z || 0) : 0 };
});
async function waitControl(page, timeout=90_000) {
  const start = Date.now(); let c = null;
  while (Date.now() - start < timeout) {
    c = await control(page).catch(() => null);
    if (c?.ok) return { c, seconds: (Date.now() - start) / 1000 };
    await page.waitForTimeout(400);
  }
  return { c, seconds: (Date.now() - start) / 1000 };
}
async function boot(page, base) {
  await page.goto(`${base}?dev=screen:mainMenu`, { waitUntil: 'domcontentloaded', timeout: 120_000 });
  await page.waitForSelector('[data-screen="mainMenu"]', { timeout: 60_000 });
}
async function moveProbe(page) {
  const before = await control(page);
  await page.keyboard.down('w'); await page.waitForTimeout(1600); await page.keyboard.up('w');
  const after = await control(page);
  const moved = Math.hypot(after.x - before.x, after.z - before.z);
  return { moved, speedGain: after.speed - before.speed, before, after };
}

const { chromium } = await loadPlaywright();
const server = await startFreshServer();
const browser = await chromium.launch({ headless: true });
try {
  // Swarm: sit on the live title long enough for the warm to matter, then use the ordinary doors.
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
  await boot(page, server.baseUrl);
  await page.waitForTimeout(10_000);
  const titleMemory = await mem(page);
  await page.click('[data-action="swarm"]', { timeout: 15_000 });
  await page.waitForSelector('.sf-swarm-enter-key', { timeout: 45_000 });
  const pressAt = Date.now();
  await page.click('.sf-swarm-enter-key', { timeout: 15_000 });
  const swarm = await waitControl(page);
  const swarmControlS = (Date.now() - pressAt) / 1000;
  console.log(`  title -> Swarm round-1 control: ${swarmControlS.toFixed(2)}s`, JSON.stringify(swarm.c));
  check('Swarm round one reaches control', !!swarm.c?.ok && swarm.c.wave === 1, `${swarmControlS.toFixed(2)}s wave=${swarm.c?.wave} arena=${swarm.c?.arena}`);
  check('title warm makes Swarm control faster than the 31s cold baseline', swarmControlS < 31, `${swarmControlS.toFixed(2)}s`);
  const moved = await moveProbe(page);
  check('Swarm flight controls answer', moved.moved > 1 || moved.speedGain > 0.5, `moved ${moved.moved.toFixed(1)}wu speed +${moved.speedGain.toFixed(1)}`);
  await page.close();

  // Adventure: the attract and its reserved Foundry must be gone once ordinary play begins.
  const adventure = await browser.newPage({ viewport: { width: 1600, height: 900 } });
  await boot(adventure, server.baseUrl);
  await adventure.waitForTimeout(10_000);
  const before = await mem(adventure);
  await adventure.click('[data-action="newGame"]', { timeout: 15_000 });
  await adventure.waitForSelector('[data-screen="newGame"]', { timeout: 30_000 });
  await adventure.getByRole('button', { name: 'Launch', exact: true }).click({ timeout: 15_000 });
  const adv = await waitControl(adventure, 120_000);
  console.log('  Adventure control:', JSON.stringify(adv.c));
  check('Adventure New Game reaches control', !!adv.c?.ok, `${adv.seconds.toFixed(2)}s mode=${adv.c?.mode}`);
  const advMoved = await moveProbe(adventure);
  check('Adventure flight controls answer', advMoved.moved > 1 || advMoved.speedGain > 0.5, `moved ${advMoved.moved.toFixed(1)}wu speed +${advMoved.speedGain.toFixed(1)}`);
  await adventure.waitForTimeout(3000);
  const after = await mem(adventure);
  console.log(`  memory title ${JSON.stringify(before)} -> adventure ${JSON.stringify(after)}`);
  const heapRatio = before.heap > 0 ? after.heap / before.heap : 1;
  check('Adventure teardown memory returns near the title baseline', heapRatio <= 1.05 && after.geometries <= Math.max(20, before.geometries * 1.05),
    `heap x${heapRatio.toFixed(2)} geo ${before.geometries}->${after.geometries} tex ${before.textures}->${after.textures}`);
  await adventure.close();
} finally {
  await browser.close().catch(() => {});
  server.kill();
}
console.log(failures.length ? `ROUTE PROBE FAILED: ${failures.join('; ')}` : 'route probe passed');
process.exit(failures.length ? 1 : 0);
