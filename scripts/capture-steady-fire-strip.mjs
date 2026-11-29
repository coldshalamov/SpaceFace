// capture-steady-fire-strip — consecutive frames of steady fire in a Swarm Foundry run.
//
// Boots a fresh profile to the title, presses SWARM, holds fire, then copies the game canvas on
// CONSECUTIVE animation frames (no skipped frames between shots) and records, for each of those
// frames, every drawn bolt and the snapshot fence's two clocks. Writes the frames, one contact
// sheet, and a report that says how far each bolt moved per frame against the clock its ship is
// drawn on.
//
//   node scripts/fleet/game-lock.mjs run -- node scripts/capture-steady-fire-strip.mjs
//
// Read-only observer: presses public controls, reads window.SF and the canvas, writes PNGs.
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadPlaywright } from './lib/load-playwright.mjs';
import { waitForPageCondition } from './lib/playwrightCspPolling.mjs';
import { launchChromium } from './player-truth/browser.mjs';
import { startBenchServer } from './lib/benchServer.mjs';
import { bootToMenu, waitBootOverlayGone } from './player-truth/routes.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, '.devshots', 'combat-clock', String(Date.now()));
const FRAMES = 16;
const WIDTH = 1920;
const HEIGHT = 1080;

const server = await startBenchServer();
const { chromium } = await loadPlaywright();
let browser = null;
const report = { steps: [], frames: [], summary: null };
const step = (name, ok, detail) => {
  report.steps.push({ name, ok, detail });
  console.log(`${ok ? 'ok ' : 'XX '} ${name} — ${detail}`);
};

try {
  ({ browser } = await launchChromium(chromium, {
    headless: true,
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist',
      '--disable-renderer-backgrounding', '--disable-background-timer-throttling'],
  }));
  const page = await browser.newPage({ viewport: { width: WIDTH, height: HEIGHT }, deviceScaleFactor: 1 });
  page.on('pageerror', (e) => step('page error', false, String(e.message || e).slice(0, 300)));
  await bootToMenu(page, server.baseUrl, step);
  await page.locator('#screens button[data-action="swarm"]:visible').click({ timeout: 60_000 });
  // The Swarm door opens a setup card; its Launch button starts round 1.
  const launch = page.getByRole('button', { name: 'Launch round 1', exact: true });
  await launch.waitFor({ state: 'visible', timeout: 60_000 }).then(() => launch.click({ timeout: 15_000 }))
    .catch(() => step('setup card', true, 'no Launch button shown; the door went straight to the round'));
  await page.evaluate(() => {
    try { window.SF.bus.emit('debug:invulnerable', { on: true }); } catch { /* dev only */ }
  }).catch(() => {});
  try {
    await waitForPageCondition(page,
      () => window.SF?.state?.run?.phase === 'active' || window.SF?.state?.run?.phase === 'wave_intro',
      null, { timeout: 300_000 });
    await waitForPageCondition(page, () => window.SF?.state?.mode === 'flight', null, { timeout: 240_000 });
    await waitBootOverlayGone(page, 120_000);
  } catch (err) {
    mkdirSync(OUT, { recursive: true });
    await page.screenshot({ path: path.join(OUT, 'parked.png') }).catch(() => {});
    const where = await page.evaluate(() => ({ mode: window.SF?.state?.mode, phase: window.SF?.state?.run?.phase }))
      .catch(() => null);
    throw new Error(`never reached the fight: ${JSON.stringify(where)} (${err.message})`);
  }
  step('round live', true, 'Swarm Foundry round 1 is in control');
  await page.waitForTimeout(3000);

  // Steady fire: aim right of the ship and hold the trigger.
  await page.mouse.move(WIDTH * 0.78, HEIGHT * 0.5);
  await page.mouse.down();
  await page.waitForTimeout(4000);

  const captured = await page.evaluate(async ({ frames }) => {
    let fenceModule = null;
    try { fenceModule = await import('/src/render/snapshotFence.js'); } catch { /* bundled build */ }
    const canvases = [...document.querySelectorAll('canvas')];
    const game = canvases.sort((a, b) => b.width * b.height - a.width * a.height)[0];
    const rows = [];
    const shots = [];
    await new Promise((resolve) => {
      const tick = () => {
        const state = window.SF.state;
        const fence = fenceModule?.getLatestSnapshotFence?.();
        const shot = document.createElement('canvas');
        shot.width = game.width;
        shot.height = game.height;
        shot.getContext('2d').drawImage(game, 0, 0);
        shots.push(shot);
        rows.push({
          wallMs: performance.now(),
          simTime: state.simTime,
          presentedTimeS: fence ? fence.presentedTimeS : null,
          leadTimeS: fence ? fence.leadTimeS : null,
          playerId: state.playerId,
          bolts: (state.weaponVfxProjectiles || []).map((b) => ({
            id: b.id, generation: b.occupantGeneration, ownerId: b.ownerId,
            x: b.pos.x, z: b.pos.z, vx: b.vel.x, vz: b.vel.z,
          })),
        });
        if (rows.length < frames) requestAnimationFrame(tick);
        else resolve();
      };
      requestAnimationFrame(tick);
    });
    const cols = 4;
    const cellW = 960;
    const cellH = Math.round(cellW * game.height / game.width);
    const sheet = document.createElement('canvas');
    sheet.width = cols * cellW;
    sheet.height = Math.ceil(shots.length / cols) * cellH;
    const ctx = sheet.getContext('2d');
    shots.forEach((shot, i) => ctx.drawImage(shot, (i % cols) * cellW, Math.floor(i / cols) * cellH, cellW, cellH));
    return {
      rows,
      images: shots.map((shot) => shot.toDataURL('image/png')),
      sheet: sheet.toDataURL('image/png'),
      size: [game.width, game.height],
    };
  }, { frames: FRAMES });
  await page.mouse.up();

  mkdirSync(OUT, { recursive: true });
  const save = (name, dataUrl) => writeFileSync(path.join(OUT, name), Buffer.from(dataUrl.split(',')[1], 'base64'));
  captured.images.forEach((image, i) => save(`frame-${String(i).padStart(2, '0')}.png`, image));
  save('strip.png', captured.sheet);
  report.frames = captured.rows;

  // Per bolt and frame pair: sim time the bolt advanced along its own velocity, against the sim
  // time its clock advanced (the lead clock for the player's bolts, the presented clock otherwise).
  // Only the same bolt life across a real-rate frame pair says anything about smoothness: a
  // software-rendered host that takes seconds per frame is reported as such, not scored.
  const REAL_RATE_FRAME_MS = 50;
  let slowPairs = 0;
  let pairs = 0;
  let holds = 0;
  let worstMs = 0;
  const ratios = [];
  for (let i = 1; i < captured.rows.length; i++) {
    const before = new Map(captured.rows[i - 1].bolts.map((b) => [b.id, b]));
    const row = captured.rows[i];
    const prev = captured.rows[i - 1];
    if (row.wallMs - prev.wallMs > REAL_RATE_FRAME_MS) { slowPairs++; continue; }
    for (const bolt of row.bolts) {
      const was = before.get(bolt.id);
      const speed = Math.hypot(bolt.vx, bolt.vz);
      if (!was || was.generation !== bolt.generation || speed < 1) continue;
      const moved = ((bolt.x - was.x) * bolt.vx + (bolt.z - was.z) * bolt.vz) / (speed * speed);
      const own = bolt.ownerId === row.playerId;
      const clock = own ? row.leadTimeS - prev.leadTimeS : row.presentedTimeS - prev.presentedTimeS;
      pairs++;
      if (Math.abs(moved) < 1e-6) holds++;
      if (Number.isFinite(clock)) {
        worstMs = Math.max(worstMs, Math.abs(moved - clock) * 1000);
        if (clock > 1e-6) ratios.push(moved / clock);
      }
    }
  }
  report.summary = {
    canvas: captured.size, frames: captured.rows.length, boltFramePairs: pairs, heldPairs: holds,
    framePairsTooSlowToScore: slowPairs,
    worstBoltVsClockMs: worstMs,
    frameMs: captured.rows.slice(1).map((row, i) => Math.round(row.wallMs - captured.rows[i].wallMs)),
    boltsPerFrame: captured.rows.map((row) => row.bolts.length),
  };
  step('strip captured', captured.rows.length === FRAMES, `${captured.rows.length} consecutive frames; `
    + (pairs > 0 ? `${pairs} real-rate bolt-frame pairs, ${holds} held, worst bolt-vs-clock ${worstMs.toFixed(3)} ms`
      : `this host drew ${slowPairs} of ${captured.rows.length - 1} frame pairs slower than ${REAL_RATE_FRAME_MS} ms, `
        + 'so smoothness is not scored here'));
} catch (err) {
  step('route error', false, String(err && err.message || err).slice(0, 400));
  report.error = String(err && err.stack || err);
} finally {
  mkdirSync(OUT, { recursive: true });
  writeFileSync(path.join(OUT, 'report.json'), JSON.stringify(report, null, 2), 'utf8');
  console.log(`out: ${path.relative(ROOT, OUT)}`);
  if (browser) await browser.close().catch(() => {});
  await server.close().catch(() => {});
}
process.exit(report.steps.some((s) => s.ok === false) ? 1 : 0);
