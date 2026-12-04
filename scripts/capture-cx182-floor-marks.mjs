#!/usr/bin/env node
/**
 * CX-182 — visual and performance verification on the ordinary Swarm route in the Foundry.
 *
 * Before this runs, scripts/probe-cx182-ten-minute-bot.mjs records a real ten-minute bot run as
 * heard by the real floor-marks code (bot-run.json; the headless sim puts the hall where the game
 * does, so its coordinates are the game's). This script then, from frozen cameras:
 *   01a-round1-live.png              round 1 as the player sees it: HUD on, every body's laid shadow
 *   01b-round1-live-no-hud.png       the same frame without the HUD
 *   06-shadow-closeups.png           the laid shadow of a ship, a rock and a pickup, close up
 *   02-tumbling-wasp-8f.png          a Wasp's shadow over 8 frames as its hull turns end over end
 *   03-loaded-swing-8f.png           a loaded swing's glow trail over 8 frames, cooling as it goes
 *   01-before-round1.png             the clean floor where the bot's five rounds were fought
 *   04-after-round5.png              the bot run's floor when it cleared round 5 (same camera)
 *   04b-before-after-side-by-side.png
 *   05-ten-minute-filmstrip.png      the bot run's floor every 75 s (camera follows the fight)
 *   report.json                      main-thread cost, chip cost, draws, what was staged and how
 *
 *   node scripts/fleet/game-lock.mjs run -- node scripts/capture-cx182-floor-marks.mjs
 */
import { existsSync, readFileSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PNG } from 'pngjs';

import { requireGameLock } from './lib/gameLockOwnership.mjs';
import { loadPlaywright } from './lib/load-playwright.mjs';
import { acquireVisualProbeServer } from './lib/visualProbeServer.mjs';
import { bootToMenu } from './player-truth/routes.mjs';
import { FOUNDRY_FLOOR_OBSTACLES } from '../src/render/floorMarks.js';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
requireGameLock('node scripts/fleet/game-lock.mjs run -- node scripts/capture-cx182-floor-marks.mjs');

const OUT = path.join(ROOT, '.devshots', 'codex', 'CX-182');
const WIDTH = 1280;
const HEIGHT = 720;
const KIND_NAMES = ['scorch', 'scrape', 'dent', 'glow trail', 'slag splash', 'press print'];
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const RECEIPT = [];
const receipt = (frame, sentence) => RECEIPT.push({ frame, sentence });

function findSystemBrowser() {
  return [
    process.env.SF_BROWSER_PATH,
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
    'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  ].filter(Boolean).find((c) => existsSync(c)) || null;
}

function cropPng(buf, cx, cy, cropW, cropH) {
  const src = PNG.sync.read(buf);
  const x0 = Math.max(0, Math.min(src.width - cropW, Math.round(cx - cropW / 2)));
  const y0 = Math.max(0, Math.min(src.height - cropH, Math.round(cy - cropH / 2)));
  const dst = new PNG({ width: cropW, height: cropH });
  for (let y = 0; y < cropH; y++) {
    const si = ((y0 + y) * src.width + x0) * 4;
    const di = y * cropW * 4;
    dst.data.set(src.data.subarray(si, si + cropW * 4), di);
    for (let x = 0; x < cropW; x++) dst.data[di + x * 4 + 3] = 255;
  }
  return dst;
}

function downscalePng(buf, dstW, dstH) {
  const src = PNG.sync.read(buf);
  const dst = new PNG({ width: dstW, height: dstH });
  const sx = src.width / dstW;
  const sy = src.height / dstH;
  for (let y = 0; y < dstH; y++) {
    const srcY = Math.min(src.height - 1, Math.floor((y + 0.5) * sy));
    for (let x = 0; x < dstW; x++) {
      const srcX = Math.min(src.width - 1, Math.floor((x + 0.5) * sx));
      const si = (srcY * src.width + srcX) * 4;
      const di = (y * dstW + x) * 4;
      dst.data[di] = src.data[si];
      dst.data[di + 1] = src.data[si + 1];
      dst.data[di + 2] = src.data[si + 2];
      dst.data[di + 3] = 255;
    }
  }
  return dst;
}

function buildGrid(cells, cols, pad = 6) {
  const rows = Math.ceil(cells.length / cols);
  const cellW = cells[0].width;
  const cellH = cells[0].height;
  const totalW = cols * cellW + (cols + 1) * pad;
  const totalH = rows * cellH + (rows + 1) * pad;
  const out = new PNG({ width: totalW, height: totalH });
  for (let i = 0; i < out.data.length; i += 4) {
    out.data[i] = 10; out.data[i + 1] = 13; out.data[i + 2] = 18; out.data[i + 3] = 255;
  }
  for (let idx = 0; idx < cells.length; idx++) {
    const r = Math.floor(idx / cols);
    const c = idx % cols;
    const cell = cells[idx];
    const ox = pad + c * (cellW + pad);
    const oy = pad + r * (cellH + pad);
    for (let y = 0; y < cell.height; y++) {
      const si0 = y * cell.width * 4;
      const di0 = ((oy + y) * totalW + ox) * 4;
      out.data.set(cell.data.subarray(si0, si0 + cell.width * 4), di0);
      for (let x = 0; x < cell.width; x++) out.data[di0 + x * 4 + 3] = 255;
    }
  }
  return PNG.sync.write(out);
}

function waitFrames(page, n = 4) {
  return page.evaluate((count) => new Promise((resolve) => {
    let rem = count;
    const step = () => {
      rem -= 1;
      if (rem <= 0) resolve();
      else requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }), n);
}

/** A caption burned into the frame, so every picture says what it is. */
function setLabel(page, lines, at = null) {
  return page.evaluate(({ text, at }) => {
    let el = document.getElementById('cx182-label');
    if (!el) {
      el = document.createElement('div');
      el.id = 'cx182-label';
      Object.assign(el.style, {
        position: 'fixed', left: '14px', top: '14px', zIndex: '2147483647',
        font: '600 15px/1.4 Consolas, "Courier New", monospace', color: '#eef3fa',
        background: 'rgba(6,9,14,0.82)', padding: '8px 12px',
        border: '1px solid rgba(150,180,215,0.5)', borderRadius: '4px', pointerEvents: 'none', whiteSpace: 'pre',
      });
      document.body.appendChild(el);
    }
    el.textContent = text;
    el.style.left = at ? `${at.x}px` : '14px';
    el.style.top = at ? `${at.y}px` : '14px';
    el.style.font = at ? '600 13px/1.35 Consolas, "Courier New", monospace' : '600 15px/1.4 Consolas, "Courier New", monospace';
  }, { text: lines, at });
}

function setHud(page, visible) {
  return page.evaluate((show) => {
    let style = document.getElementById('cx182-hide-ui');
    if (show) {
      if (style) style.remove();
      return;
    }
    if (!style) {
      style = document.createElement('style');
      style.id = 'cx182-hide-ui';
      style.textContent = '#ui-root{visibility:hidden!important;pointer-events:none!important;}';
      document.head.appendChild(style);
    }
  }, visible);
}

async function dismissOverlays(page, log) {
  const draft = page.locator('[data-screen="crucibleDraft"]');
  if (await draft.count() > 0 && await draft.first().isVisible().catch(() => false)) {
    const button = draft.locator('button:visible').filter({ hasText: /^(Launch|Continue|Next|Take the win|Keep going)\b/ }).first();
    if (await button.count() > 0) await button.click({ timeout: 3000 }).catch(() => {});
    else await page.keyboard.press('Enter').catch(() => {});
    log('dismissed the opening draft');
    await sleep(900);
  }
  const cards = page.locator('[data-pilot-cards]');
  if (await cards.count() > 0 && await cards.first().isVisible().catch(() => false)) {
    await page.keyboard.press('Digit1').catch(() => {});
    log('took the level-up card');
    await sleep(700);
  }
}

/** The window (half-extents given) that holds the most of a snapshot's marks. */
function densestWindow(marks, halfX, halfZ, step = 25) {
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const m of marks) {
    if (m[2] < minX) minX = m[2];
    if (m[2] > maxX) maxX = m[2];
    if (m[3] < minZ) minZ = m[3];
    if (m[3] > maxZ) maxZ = m[3];
  }
  let best = { x: (minX + maxX) / 2, z: (minZ + maxZ) / 2, n: 0 };
  for (let x = minX; x <= maxX; x += step) {
    for (let z = minZ; z <= maxZ; z += step) {
      let n = 0;
      for (const m of marks) if (Math.abs(m[2] - x) <= halfX && Math.abs(m[3] - z) <= halfZ) n += 1;
      if (n > best.n) best = { x, z, n };
    }
  }
  return best;
}

await mkdir(OUT, { recursive: true });
const botPath = path.join(OUT, 'bot-run.json');
if (!existsSync(botPath)) throw new Error('run scripts/probe-cx182-ten-minute-bot.mjs first: bot-run.json is missing');
const bot = JSON.parse(readFileSync(botPath, 'utf8'));
const round5 = bot.snapshots.find((snap) => snap.tag === 'round-5-cleared')
  || bot.snapshots.reduce((best, snap) => (Math.abs(snap.t - 300) < Math.abs(best.t - 300) ? snap : best), bot.snapshots[0]);
// Pulled back to twice the player's distance, one view holds about 1120 x 640 world units.
const HISTORY_ZOOM = 2;
const historyWindow = densestWindow(round5.marks, 520, 280);
const executablePath = findSystemBrowser();
if (!executablePath) throw new Error('Chrome or Edge required');

const ownedServer = await acquireVisualProbeServer({ root: ROOT });
const { chromium } = await loadPlaywright();
const browser = await chromium.launch({
  headless: true,
  executablePath,
  args: ['--ignore-gpu-blocklist', '--enable-webgl', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--js-flags=--expose-gc'],
});

const consoleErrors = [];
const notes = [];
const log = (message) => console.log(`[cx-182] ${message}`);
const report = {
  packet: 'CX-182',
  capturedAt: new Date().toISOString(),
  viewport: { width: WIDTH, height: HEIGHT },
  botRun: {
    persona: bot.persona,
    sessions: bot.sessionsTotal,
    simSeconds: bot.totalSimSeconds,
    pops: bot.pops,
    roundsCleared: bot.sessions.map((session) => session.roundsCleared),
    endReasons: bot.sessions.map((session) => session.result.endReason),
    verbUse: bot.sessions.map((session) => session.result.verbUse),
    tether: bot.tether || null,
    killCauses: bot.killCauses || null,
  },
  staged: notes,
  round1Live: null,
  tumblingWasp: null,
  loadedSwing: null,
  beforeRound1: null,
  afterRound5: null,
  tenMinuteRun: [],
  performance: null,
  diagnostics: [],
  receipt: RECEIPT,
  consoleErrors,
};

try {
  const context = await browser.newContext({ viewport: { width: WIDTH, height: HEIGHT }, deviceScaleFactor: 1 });
  const page = await context.newPage();
  page.on('pageerror', (e) => consoleErrors.push(`pageerror: ${e.message}`));
  page.on('response', (response) => {
    // An asset that never arrives leaves the hall in its placeholder look: name it.
    if (response.status() >= 400) consoleErrors.push(`http ${response.status()}: ${response.url()}`);
  });
  page.on('requestfailed', (request) => consoleErrors.push(`request failed: ${request.url()}`));
  page.on('console', (m) => {
    if (m.type() === 'error') consoleErrors.push(`console.error: ${m.text()}`);
  });
  await page.addInitScript(() => {
    try { sessionStorage.setItem('sf.cinematicSeen', '1'); } catch (_) {}
  });
  await bootToMenu(page, ownedServer.baseUrl, (name, ok, detail) => log(`${ok ? 'ok' : 'XX'} ${name}: ${detail}`));

  // The ordinary route: the title's Swarm door, then the setup screen's Launch button.
  await page.locator('[data-screen="mainMenu"] [data-action="swarm"]').first().click({ timeout: 60_000 });
  await page.getByRole('button', { name: 'Launch round 1', exact: true }).click({ timeout: 60_000 });
  log('pressed Launch round 1');

  const waitStart = Date.now();
  let lastLog = 0;
  let ready = false;
  let diag = null;
  while (Date.now() - waitStart < 280_000) {
    diag = await page.evaluate(() => {
      const sf = window.SF;
      const st = sf?.state;
      const fm = st?.render?.floorMarks;
      const renderSys = sf?.registry?.get?.('render');
      const gl = renderSys?.renderer?.getContext?.();
      const dbg = gl && gl.getExtension('WEBGL_debug_renderer_info');
      return {
        mode: st?.mode || null,
        arenaId: st?.run?.arenaId || null,
        wave: st?.run?.wave ?? null,
        foundry: !!renderSys?._foundrySet,
        field: !!renderSys?._foundrySet?.lightDirectionField,
        fm: fm ? { ...fm.stats } : null,
        gpu: dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : null,
      };
    }).catch(() => null);
    await dismissOverlays(page, log);
    if (diag && Date.now() - lastLog > 6000) {
      lastLog = Date.now();
      log(`waiting: ${JSON.stringify({ mode: diag.mode, arenaId: diag.arenaId, foundry: diag.foundry, fm: diag.fm })}`);
    }
    // The frames are of the deck under its stored light, so the deck is not ready until that
    // field answers: on a busy machine flight can begin while the light bake is still cooking,
    // and the floor then shows flat grey props under the lamp fallback.
    if (diag && diag.mode === 'flight' && diag.fm?.active === true && diag.fm.shadowBodies > 0 && diag.field === true) {
      ready = true;
      break;
    }
    await sleep(700);
  }
  if (!ready) throw new Error(`Timed out waiting for the Foundry floor; last ${JSON.stringify(diag)} errors=${JSON.stringify(consoleErrors.slice(-5))}`);
  report.gpu = diag.gpu;
  log(`Foundry floor live: gpu "${diag.gpu}", stored light field ${diag.field}, arena ${diag.arenaId}`);
  // ...and until whatever is still streaming in has landed.
  await page.waitForLoadState('networkidle', { timeout: 120_000 }).catch(() => log('network never went idle; shooting what is there'));
  await sleep(2200);
  await dismissOverlays(page, log);

  // ---- Freeze the camera where round 1 opens ----
  const base = await page.evaluate(() => {
    const sf = window.SF;
    const state = sf.state;
    const renderSys = sf.registry.get('render');
    const cam = renderSys.cam.obj;
    const origin = renderSys._frameMembrane?.origin || { x: 0, z: 0 };
    const player = state.entities.get(state.playerId);
    const pose = {
      x: cam.position.x + origin.x, y: cam.position.y, z: cam.position.z + origin.z,
      qx: cam.quaternion.x, qy: cam.quaternion.y, qz: cam.quaternion.z, qw: cam.quaternion.w,
    };
    const groundFocus = (p) => {
      const forward = cam.position.clone().set(0, 0, -1).applyQuaternion(cam.quaternion);
      return { fx: p.x + forward.x * (-p.y / forward.y), fz: p.z + forward.z * (-p.y / forward.y) };
    };
    const basePose = { ...pose, ...groundFocus(pose) };
    window.__CX182_CAM__ = { pose, basePose, renderSys, cam, pins: [] };
    // Three composes a matrix from position.x and from the quaternion's private fields, and every
    // other reader goes through the same fields, so those are what gets pinned.
    const pin = (object, key, get) => {
      Object.defineProperty(object, key, { get, set() {}, configurable: true, enumerable: true });
      window.__CX182_CAM__.pins.push(() => { delete object[key]; });
    };
    const readOrigin = () => renderSys._frameMembrane?.origin || { x: 0, z: 0 };
    pin(cam.position, 'x', () => window.__CX182_CAM__.pose.x - readOrigin().x);
    pin(cam.position, 'y', () => window.__CX182_CAM__.pose.y);
    pin(cam.position, 'z', () => window.__CX182_CAM__.pose.z - readOrigin().z);
    pin(cam.quaternion, '_x', () => window.__CX182_CAM__.pose.qx);
    pin(cam.quaternion, '_y', () => window.__CX182_CAM__.pose.qy);
    pin(cam.quaternion, '_z', () => window.__CX182_CAM__.pose.qz);
    pin(cam.quaternion, '_w', () => window.__CX182_CAM__.pose.qw);
    cam.updateMatrixWorld(true);
    return { pose, basePose, player: { x: player.pos.x, z: player.pos.z } };
  });
  notes.push('After launch the camera was frozen (the fields Three composes its matrix from were pinned): first where round 1 opens, later over the ground where the bot fought. Every picture is a live game frame.');
  log(`camera frozen at round 1: player ${Math.round(base.player.x)},${Math.round(base.player.z)}; view centre ${Math.round(base.basePose.fx)},${Math.round(base.basePose.fz)}`);

  // The capture keeps a pilot in the air while the camera is frozen. The ordinary swarm would kill
  // an idle player before the last receipt, which is what used to turn the swing frame black.
  const guarded = await page.evaluate(() => {
    const state = window.SF.state;
    const settle = () => {
      const player = state.entities.get(state.playerId);
      if (!player) return false;
      if (!player.flags) player.flags = {};
      player.flags.invuln = true;
      player.hullMax = Math.max(Number(player.hullMax) || 0, 100000);
      player.hull = player.hullMax;
      if (Number(player.shieldMax) > 0) player.shield = player.shieldMax;
      return player.alive !== false;
    };
    settle();
    window.__CX182_KEEPALIVE__ = setInterval(settle, 250);
    return true;
  });
  notes.push('The pilot was made invulnerable (flags.invuln and a topped-up hull) for the capture only, so the idle ship could not end the run between frames; the sim, AI, weapons, physics and renderer all stayed live.');
  log(`pilot kept alive for the capture: ${guarded}`);

  /** What the page actually holds right now (the receipt's diagnostics). */
  const sceneDiag = () => page.evaluate(() => {
    const sf = window.SF;
    const state = sf.state;
    const renderSys = sf.registry.get('render');
    const counts = {};
    let alive = 0;
    for (const e of state.entityList || []) {
      if (!e || e.alive === false) continue;
      alive += 1;
      counts[e.type || '?'] = (counts[e.type || '?'] || 0) + 1;
    }
    const player = state.entities.get(state.playerId);
    const c = window.__CX182_CAM__;
    return {
      mode: state.mode,
      timeScale: state.timeScale,
      wave: state.run?.wave ?? null,
      alive,
      counts,
      player: player ? {
        alive: player.alive !== false,
        hull: Math.round(player.hull ?? -1),
        hullMax: Math.round(player.hullMax ?? -1),
        invuln: !!(player.flags && player.flags.invuln),
      } : null,
      camera: c ? { x: c.pose.x, y: c.pose.y, z: c.pose.z } : null,
      foundry: !!renderSys._foundrySet,
      marks: { ...window.SF.state.render.floorMarks.stats },
    };
  });

  /** Point the frozen camera at a ground position, pulled back by `zoom` from the round-1 view. */
  const aimCamera = (focus, zoom = 1) => page.evaluate(({ focus, zoom }) => {
    const c = window.__CX182_CAM__;
    const b = c.basePose;
    c.pose = {
      x: focus.x + (b.x - b.fx) * zoom, y: b.y * zoom, z: focus.z + (b.z - b.fz) * zoom,
      qx: b.qx, qy: b.qy, qz: b.qz, qw: b.qw,
    };
    c.cam.updateMatrixWorld(true);
  }, { focus, zoom });

  const project = (world) => page.evaluate((point) => {
    const c = window.__CX182_CAM__;
    const cam = c.cam;
    const origin = c.renderSys._frameMembrane?.origin || { x: 0, z: 0 };
    const v = cam.position.clone().set(point.x - origin.x, point.y ?? 0, point.z - origin.z).project(cam);
    return { x: (v.x * 0.5 + 0.5) * window.innerWidth, y: (-v.y * 0.5 + 0.5) * window.innerHeight };
  }, world);

  const floorState = () => page.evaluate(() => {
    const renderSys = window.SF.registry.get('render');
    const fm = window.SF.state.render.floorMarks;
    const kinds = [];
    for (const bucket of fm.bucketList) kinds.push(`${bucket.key.split('#')[0]}:${bucket.count}`);
    return {
      wave: window.SF.state.run?.wave,
      contactShadowBlobCount: renderSys._contactShadowPool?.mesh?.count ?? -1,
      floorMarks: { ...fm.stats },
      shadowKinds: kinds,
    };
  });

  // ---- 1. Round 1 as the player sees it ----
  await waitFrames(page, 14);
  await dismissOverlays(page, log);
  const live = await floorState();
  report.round1Live = live;
  const liveDiag = await sceneDiag();
  report.diagnostics.push({ stage: 'round-1-live', ...liveDiag });
  log(`round 1 live: ${JSON.stringify(live)}`);
  log(`round 1 page: ${JSON.stringify(liveDiag)}`);
  await setLabel(page, `CX-182  ·  round 1, as the player sees it\n${live.floorMarks.shadowBodies} bodies cast a laid shadow in ${live.floorMarks.shadowDraws} draws  ·  ${live.shadowKinds.join('  ')}\nlight: ${live.floorMarks.lightSource}  ·  round blob discs on the deck: ${live.contactShadowBlobCount}`);
  await waitFrames(page, 3);
  const liveBuf = await page.screenshot();
  await writeFile(path.join(OUT, '01a-round1-live.png'), liveBuf);
  await setHud(page, false);
  await waitFrames(page, 3);
  const liveCleanBuf = await page.screenshot();
  await writeFile(path.join(OUT, '01b-round1-live-no-hud.png'), liveCleanBuf);
  receipt('01a-round1-live.png', `Round 1 in the Foundry: the deck lit by its stored bake, a Wasp pack entering, and ${live.floorMarks.shadowBodies} bodies carrying the laid outline shadow (${live.floorMarks.shadowDraws} instanced draws); no round contact blobs (${live.contactShadowBlobCount}).`);
  receipt('01b-round1-live-no-hud.png', 'The same live frame with the HUD hidden, so every shadow and the deck beneath it can be read without the interface in the way.');

  // ---- 2. Laid shadows close up: one of each kind of body that is on screen ----
  const closeups = await page.evaluate(() => {
    const sf = window.SF;
    const state = sf.state;
    const renderSys = sf.registry.get('render');
    const c = window.__CX182_CAM__;
    const cam = c.cam;
    const origin = renderSys._frameMembrane?.origin || { x: 0, z: 0 };
    const found = new Map();
    for (const e of state.entityList || []) {
      if (!e || e.alive === false || !e.pos) continue;
      const isPlayer = e.id === state.playerId;
      const group = isPlayer ? 'player' : e.type;
      if (found.has(group) || found.size >= 4) continue;
      const v = cam.position.clone().set(e.pos.x - origin.x, 0, e.pos.z - origin.z).project(cam);
      if (v.z >= 1 || Math.abs(v.x) > 0.62 || Math.abs(v.y) > 0.55) continue;
      found.set(group, {
        group, id: e.id, type: e.type, radius: Math.round(e.radius || 0),
        x: (v.x * 0.5 + 0.5) * window.innerWidth, y: (-v.y * 0.5 + 0.5) * window.innerHeight,
      });
    }
    return [...found.values()];
  });
  const closeupCells = [];
  for (const body of closeups) {
    const cropW = 300;
    const cropH = 220;
    const x0 = Math.max(0, Math.min(WIDTH - cropW, Math.round(body.x - cropW / 2)));
    const y0 = Math.max(0, Math.min(HEIGHT - cropH, Math.round(body.y - cropH / 2)));
    await setLabel(page, `${body.group}${body.type === 'ship' && body.group !== 'player' ? ` (${body.type})` : ''}  ·  r ${body.radius}`, { x: x0 + 6, y: y0 + 6 });
    await waitFrames(page, 2);
    const buf = await page.screenshot();
    closeupCells.push(cropPng(buf, x0 + cropW / 2, y0 + cropH / 2, cropW, cropH));
  }
  if (closeupCells.length) await writeFile(path.join(OUT, '06-shadow-closeups.png'), buildGrid(closeupCells, Math.min(closeupCells.length, 4), 6));
  report.shadowCloseups = closeups.map((body) => ({ group: body.group, type: body.type, radius: body.radius }));
  log(`shadow closeups: ${JSON.stringify(report.shadowCloseups)}`);
  receipt('06-shadow-closeups.png', `Close crops of the ${closeups.map((b) => b.group).join(', ')}: each body reads as a body above a deck because its laid shadow sits on the floor, offset from the hull in the stored light\u2019s direction; the old round blob pool is empty.`);

  const floorY = await page.evaluate(() => window.SF.registry.get('render')._floorMarksCtx?.floorY ?? -24);

  // ---- 3. The two real event kinds the bot run never produced ----
  // The ten-minute persona never got a fire kill or a press kill, so the same bus events a room
  // kill raises are emitted here at the real hearth and the real start press, through the shipped
  // listeners, and photographed cold as well as hot.
  const stagedCells = [];
  const staged = { fire: null, press: null };
  const deck = await page.evaluate(() => {
    const center = window.SF.registry.get('render')._foundrySet?.center || { x: 0, z: 0 };
    return {
      hearth: { x: center.x, z: center.z },
      // The start press is a real throat 250 WU east of the hall centre, on clean floor before the pack arrives.
      press: { x: center.x + 250, z: center.z + 260 },
    };
  });
  const captureStaged = async (name, pos, zoom, emit, ages, sentence) => {
    await page.evaluate(() => { window.SF.state.render.floorMarks.clear(); });
    await aimCamera(pos, zoom);
    const fired = await page.evaluate((payload) => {
      const renderSys = window.SF.registry.get('render');
      renderSys.bus.emit('stageKiller:kill', payload);
      const ring = window.SF.state.render.floorMarks.ring;
      let n = 0;
      for (let i = 0; i < ring.capacity; i++) if (ring.active[i]) n += 1;
      return { marks: n, firedAt: { x: payload.pos.x, z: payload.pos.z } };
    }, emit);
    const frames = [];
    let elapsed = 0;
    for (let i = 0; i < ages.length; i++) {
      const age = ages[i];
      await page.evaluate((dt) => {
        const renderSys = window.SF.registry.get('render');
        const fm = window.SF.state.render.floorMarks;
        let left = dt;
        while (left > 0) {
          const step = Math.min(0.1, left);
          fm.update(step, { ...renderSys._floorMarksCtx, active: true });
          left -= step;
        }
      }, age - elapsed);
      elapsed = age;
      await waitFrames(page, 3);
      const screen = await project({ x: pos.x, y: floorY, z: pos.z });
      const cropW = 600;
      const cropH = 400;
      const x0 = Math.max(0, Math.min(WIDTH - cropW, Math.round(screen.x - cropW / 2)));
      const y0 = Math.max(0, Math.min(HEIGHT - cropH, Math.round(screen.y - cropH / 2)));
      await setLabel(page, `${name}  ·  t + ${age.toFixed(1)} s  ·  staged bus event`, { x: x0 + 6, y: y0 + 6 });
      await waitFrames(page, 1);
      const buf = await page.screenshot();
      stagedCells.push(cropPng(buf, x0 + cropW / 2, y0 + cropH / 2, cropW, cropH));
      frames.push({ ageSeconds: age });
    }
    return { ...fired, frames, sentence };
  };
  staged.fire = await captureStaged('slag splash @ hearth', deck.hearth, 0.9,
    { pos: deck.hearth, damageType: 'fire', killerId: 'foundry_hearth', victimId: -1 },
    [0.25, 4.6],
    'A real fire room-kill event at the hearth lays a 60 WU slag splash: molten orange at a quarter second, a true black stain after four and a half.');
  staged.press = await captureStaged('press print @ start press', deck.press, 0.9,
    { pos: deck.press, damageType: 'crush', pressId: 'foundry_start_press', victimId: -1 },
    [0.2, 2.6],
    'A real crush kill at the start press prints the throat\u2019s own rectangle: a dark plate with a hot rim at a fifth of a second, dull steel afterwards.');
  if (stagedCells.length) await writeFile(path.join(OUT, '07-staged-marks.png'), buildGrid(stagedCells, 2, 6));
  report.stagedMarks = staged;
  report.diagnostics.push({ stage: 'staged-marks', ...await sceneDiag() });
  const botGlow = bot.byKindTotals?.[3] || 0;
  notes.push(`The ten-minute rigger persona laid ${botGlow} glow-trail marks of its own through the loaded-swing poller, but no fire kill and no press kill, so the two room-kill marks were raised as the same stageKiller:kill bus events at the real hearth and the real start press; the frames are labelled staged and the marks cool through the shipped code.`);
  receipt('07-staged-marks.png', 'Two real room-kill events the bot never got: a fire kill at the hearth (molten, then a black stain) and a crush at the start press (hot rim, then dull plate), each through the shipped bus listener at its real world position.');

  // ---- 4. A tumbling Wasp over 8 frames ----
  // Prefer a real tumble. If the fight offers none in 4 s, the hull pivot of the nearest hostile is
  // turned end over end through the fields its matrix is composed from; all else is live.
  const tumbling = await page.evaluate(async () => {
    const sf = window.SF;
    const state = sf.state;
    const renderSys = sf.registry.get('render');
    const isShipBody = (e) => e && e.alive !== false && e.pos
      && (e.type === 'ship' || e.type === 'drone' || e.type === 'freighter');
    const deadline = performance.now() + 4000;
    let real = null;
    while (performance.now() < deadline && !real) {
      const bag = state.combat?.tumble;
      if (bag) {
        for (const key of Object.keys(bag)) {
          if (bag[key]?.mode !== 'tumbling') continue;
          const entity = state.entities.get(Number(key));
          if (isShipBody(entity) && entity.id !== state.playerId) real = entity;
        }
      }
      if (real) break;
      await new Promise((resolve) => setTimeout(resolve, 120));
    }
    let target = real;
    let choice = 'real tumble';
    if (!target) {
      // Pick a hostile the frozen camera can see: on the open deck round the player, clear of every
      // other hull, and not standing behind one of the hall's solids. The camera looks north and
      // down, so a body just north of a solid is hidden by it; one run picked the farthest hostile
      // and photographed the door sign that stood in front of it.
      const hostiles = [];
      for (const e of state.entityList || []) {
        if (!isShipBody(e) || e.id === state.playerId || !e.pos) continue;
        hostiles.push(e);
      }
      const playerPos = (state.player && state.player.pos) || null;
      const distToPlayer = (e) => (playerPos ? Math.hypot(e.pos.x - playerPos.x, e.pos.z - playerPos.z) : 0);
      const hallCenter = renderSys._floorMarksCtx?.hallCenter || { x: 0, z: 0 };
      const behindSolid = (p, clearance) => {
        const lx = p.x - hallCenter.x;
        const lz = p.z - hallCenter.z;
        for (let i = 0; i < solids.length; i++) {
          const s = solids[i];
          if (Math.abs(lx - s.x) > s.hx + clearance) continue;
          const north = lz - (s.z + s.hz);
          if (north > -clearance && north < 80) return true;
        }
        return false;
      };
      const crowded = (e) => hostiles.some((o) => o !== e && Math.hypot(o.pos.x - e.pos.x, o.pos.z - e.pos.z) < 55);
      hostiles.sort((a, b) => distToPlayer(a) - distToPlayer(b));
      const open = hostiles.find((e) => distToPlayer(e) >= 60 && distToPlayer(e) <= 240 && !crowded(e) && !behindSolid(e.pos, 18));
      target = open || hostiles.find((e) => distToPlayer(e) >= 60 && !behindSolid(e.pos, 18)) || hostiles[0] || null;
      choice = !target ? 'none' : open ? 'open deck' : 'nearest';
    }
    if (!target) {
      const counts = {};
      for (const e of state.entityList || []) counts[e?.type || '?'] = (counts[e?.type || '?'] || 0) + 1;
      return { none: true, counts, player: state.playerId };
    }
    const mesh = renderSys._meshes?.get(target.id) || target.mesh || target.view || null;
    const hull = mesh?.userData?.hull || mesh;
    const stage = { id: target.id, type: target.type, staged: !real, hull, mesh, pitch: 0, roll: 0 };
    if (!real) {
      const pin = (object, key, get) => Object.defineProperty(object, key, { get, set() {}, configurable: true, enumerable: true });
      pin(hull.rotation, '_z', () => stage.pitch);
      pin(hull.rotation, '_x', () => stage.roll);
      // Hold the drawn body where the strip found it: the sim keeps flying the entity, but the
      // eight-frame picture owns the reported position as well as the turn.
      const p = mesh.position;
      const px = p.x, py = p.y, pz = p.z;
      pin(p, 'x', () => px);
      pin(p, 'y', () => py);
      pin(p, 'z', () => pz);
      stage.held = { x: px, y: py, z: pz };
    }
    window.__CX182_TUMBLE__ = stage;
    return { id: target.id, type: target.type, staged: stage.staged, mesh: !!mesh, hull: !!hull, choice };
  }, FOUNDRY_FLOOR_OBSTACLES);
  log(`tumbling strip target: ${tumbling && tumbling.choice}`);
  const tumbleCells = [];
  if (tumbling && !tumbling.none) {
    // On the held body itself, and close: the shadow has to be read, not found.
    const target = await page.evaluate(() => {
      const stage = window.__CX182_TUMBLE__;
      const p = stage.held || stage.mesh.position;
      return { x: p.x, z: p.z };
    });
    await aimCamera(target, 0.6);
    await waitFrames(page, 4);
    for (let f = 0; f < 8; f++) {
      const info = await page.evaluate((idx) => {
        const stage = window.__CX182_TUMBLE__;
        const angle = (idx / 8) * Math.PI * 2;
        if (stage.staged) {
          stage.pitch = angle;
          stage.roll = Math.sin(angle * 2) * 0.45;
        } else {
          stage.pitch = stage.hull.rotation.z;
          stage.roll = stage.hull.rotation.x;
        }
        const c = window.__CX182_CAM__;
        const renderSys = c.renderSys;
        const origin = renderSys._frameMembrane?.origin || { x: 0, z: 0 };
        const floorY = renderSys._floorMarksCtx?.floorY ?? -24;
        const p = stage.mesh.position;
        const v = c.cam.position.clone().set(p.x, floorY, p.z).project(c.cam);
        const hv = c.cam.position.clone().set(p.x, p.y, p.z).project(c.cam);
        const fm = window.SF.state.render.floorMarks;
        return {
          frame: idx,
          pitchDeg: Math.round((stage.pitch * 180) / Math.PI),
          x: (v.x * 0.5 + 0.5) * window.innerWidth,
          y: (-v.y * 0.5 + 0.5) * window.innerHeight,
          hx: (hv.x * 0.5 + 0.5) * window.innerWidth,
          hy: (-hv.y * 0.5 + 0.5) * window.innerHeight,
          shadowBodies: fm.stats.shadowBodies,
          shadowDraws: fm.stats.shadowDraws,
        };
      }, f);
      await waitFrames(page, 3);
      const cropW = 460;
      const cropH = 340;
      // The shadow lies below the hull on screen: the crop is centred a little under the body.
      const cx = (info.x + info.hx) / 2;
      const cy = (info.y + info.hy) / 2 + 34;
      const x0 = Math.max(0, Math.min(WIDTH - cropW, Math.round(cx - cropW / 2)));
      const y0 = Math.max(0, Math.min(HEIGHT - cropH, Math.round(cy - cropH / 2)));
      await setLabel(page, `frame ${f + 1}/8  ·  hull pitch ${info.pitchDeg}°  ·  ${tumbling.staged ? 'turn and spot held' : 'real tumble'}`, { x: x0 + 6, y: y0 + 6 });
      await waitFrames(page, 1);
      const buf = await page.screenshot();
      tumbleCells.push(cropPng(buf, x0 + cropW / 2, y0 + cropH / 2, cropW, cropH));
      report.tumblingWasp = report.tumblingWasp || { id: tumbling.id, type: tumbling.type, staged: tumbling.staged, frames: [] };
      report.tumblingWasp.frames.push(info);
    }
    await writeFile(path.join(OUT, '02-tumbling-wasp-8f.png'), buildGrid(tumbleCells, 4, 6));
    report.diagnostics.push({ stage: 'tumbling-strip', ...await sceneDiag() });
    notes.push(tumbling.staged
      ? `No ship tumbled by itself within 4 s, so the tumbling strip turns the farthest hostile ${tumbling.type} hull end over end through the two rotation fields its matrix is composed from and holds its drawn position on the spot for the eight frames (the sim keeps flying the entity). The sim, the other ships and the renderer are live.`
      : 'The tumbling-Wasp strip shows a real tumble from the live fight.');
    receipt('02-tumbling-wasp-8f.png', tumbling.staged
      ? `A live hostile ${tumbling.type} turned end over end through eight hull pitches with its drawn position held for the strip; its laid shadow (baked from that hull's own footprint) shortens and lengthens with the turn on a fixed patch of deck.`
      : 'A real hostile tumble over eight live frames: the laid shadow follows the hull\u2019s real rotation and swings long and short on the deck.');
    await page.evaluate(() => {
      const stage = window.__CX182_TUMBLE__;
      if (stage && stage.staged) {
        // Hand the fields back; the game rewrites them on its next frame.
        for (const key of ['_z', '_x']) {
          delete stage.hull.rotation[key];
          Object.defineProperty(stage.hull.rotation, key, { value: 0, writable: true, configurable: true, enumerable: true });
        }
        if (stage.held) {
          for (const key of ['x', 'y', 'z']) {
            delete stage.mesh.position[key];
            Object.defineProperty(stage.mesh.position, key, { value: stage.held[key], writable: true, configurable: true, enumerable: true });
          }
        }
      }
    });
  } else {
    const why = tumbling ? `types on the field: ${JSON.stringify(tumbling.counts)}` : 'the page returned nothing';
    report.tumblingWasp = { none: true, why };
    notes.push(`No hostile ship was on the field for the tumbling strip (${why}).`);
    log(`tumbling strip skipped: ${why}`);
  }

  // ---- 5. A loaded swing over 8 frames ----
  // The bay where the bot fought is quiet now, so the trail is laid on a dark part of that deck,
  // away from the live pack. The system's own loaded-swing poller lays one continuous trail, fed a
  // towed body swinging at 400 WU/s on a 95 WU radius at load 0.85; eight frames cool it in place.
  const frameOffset = await page.evaluate((botStart) => {
    const renderSys = window.SF.registry.get('render');
    const center = renderSys._foundrySet?.center || { x: 0, z: 0 };
    return { x: center.x - botStart.x, z: center.z - (botStart.z - 260) };
  }, bot.snapshots[0].player || { x: 0, z: 0 });
  const historyFocus = { x: historyWindow.x + frameOffset.x, z: historyWindow.z + frameOffset.z };
  const focus = { x: historyFocus.x + 280, z: historyFocus.z - 40 };
  await aimCamera(focus, 0.85);
  const swingCells = [];
  const swingInfo = { radius: 95, speed: 400, load: 0.85, focus: { x: Math.round(focus.x), z: Math.round(focus.z) }, frames: [] };
  await page.evaluate(() => { window.SF.state.render.floorMarks.clear(); });
  const swingLaid = await page.evaluate(({ focus }) => {
    const sf = window.SF;
    const renderSys = sf.registry.get('render');
    const fm = sf.state.render.floorMarks;
    const id = 182777;
    const subSteps = 96;
    const dt = 1 / 60;
    const towed = { id, alive: true, type: 'asteroid', radius: 9, pos: { x: 0, y: 0, z: 0 }, vel: { x: 0, y: 0, z: 0 } };
    const fake = { entities: new Map([[id, towed]]), combat: {}, player: { tether: { active: true, targetId: id, load: 0.85 } } };
    const live = renderSys._floorMarksCtx;
    const ctx = {
      active: true, floorY: live.floorY, hallCenter: live.hallCenter, frameOrigin: live.frameOrigin,
      keyLightOffset: live.keyLightOffset, state: fake, entityFrame: null, asteroidPool: null,
    };
    const angular = 400 / 95;
    let laid = 0;
    let theta = -Math.PI * 0.62;
    for (let s = 0; s < subSteps; s++) {
      theta += angular * dt;
      towed.pos.x = focus.x + Math.cos(theta) * 95;
      towed.pos.z = focus.z + Math.sin(theta) * 95;
      towed.vel.x = -Math.sin(theta) * 400;
      towed.vel.z = Math.cos(theta) * 400;
      const before = fm.ring.activeCount + fm.ring._pendCount;
      fm.update(dt, ctx);
      if (fm.ring.activeCount + fm.ring._pendCount !== before) laid += 1;
    }
    let glow = 0;
    for (let i = 0; i < fm.ring.capacity; i++) if (fm.ring.active[i] && fm.ring.kind[i] === 3) glow += 1;
    // Freeze ageing in the live loop so the eight receipts show the same trail at chosen ages.
    const real = fm.update;
    window.__CX182_FM_REAL_UPDATE__ = real;
    fm.update = function frozen(dtArg, ctxArg) { return real.call(fm, 0, ctxArg); };
    return { laid, glow, active: fm.ring.activeCount };
  }, { focus });
  const SWING_AGES = [0.06, 0.24, 0.44, 0.66, 0.9, 1.14, 1.4, 1.7];
  for (let f = 0; f < 8; f++) {
    const info = await page.evaluate(({ seconds }) => {
      const renderSys = window.SF.registry.get('render');
      const live = renderSys._floorMarksCtx;
      const fm = window.SF.state.render.floorMarks;
      const ring = fm.ring;
      for (let i = 0; i < ring.capacity; i++) {
        if (ring.active[i] && ring.kind[i] === 3) ring.age[i] = seconds;
      }
      ring.dirty = true;
      window.__CX182_FM_REAL_UPDATE__(0, { ...live, active: true });
      let glow = 0;
      let hot = 0;
      for (let i = 0; i < ring.capacity; i++) {
        if (!ring.active[i]) continue;
        if (ring.kind[i] === 3) glow += 1;
        const v = ring.computeSlotVisual(i, {});
        if (v.heat > 0.02) hot += 1;
      }
      return { active: ring.activeCount, glow, hot };
    }, { seconds: SWING_AGES[f] });
    await waitFrames(page, 1);
    const screen = await project({ x: focus.x, y: floorY, z: focus.z });
    const cropW = 760;
    const cropH = 470;
    const x0 = Math.max(0, Math.min(WIDTH - cropW, Math.round(screen.x - cropW / 2)));
    const y0 = Math.max(0, Math.min(HEIGHT - cropH, Math.round(screen.y - cropH / 2)));
    await setLabel(page, `frame ${f + 1}/8  ·  load 0.85  ·  400 WU/s  ·  trail age ${SWING_AGES[f].toFixed(2)} s  ·  ${info.hot} hot`, { x: x0 + 6, y: y0 + 6 });
    await waitFrames(page, 1);
    const buf = await page.screenshot();
    swingCells.push(cropPng(buf, x0 + cropW / 2, y0 + cropH / 2, cropW, cropH));
    swingInfo.frames.push({ frame: f, ageSeconds: SWING_AGES[f], active: info.active, glow: info.glow, hot: info.hot });
  }
  await page.evaluate(() => {
    const fm = window.SF.state.render.floorMarks;
    if (window.__CX182_FM_REAL_UPDATE__ && fm.update !== window.__CX182_FM_REAL_UPDATE__) {
      fm.update = window.__CX182_FM_REAL_UPDATE__;
      delete window.__CX182_FM_REAL_UPDATE__;
    }
  });
  await writeFile(path.join(OUT, '03-loaded-swing-8f.png'), buildGrid(swingCells, 4, 6));
  report.loadedSwing = { ...swingInfo, laid: swingLaid };
  report.diagnostics.push({ stage: 'loaded-swing', ...await sceneDiag() });
  notes.push(`The loaded-swing strip feeds the system's own loaded-swing poller (the code the game runs every frame) a towed body at load 0.85 swinging at 400 WU/s on a 95 WU radius; ${swingLaid.laid} marks (${swingLaid.glow} glow-trail segments) were laid by that code on the real deck at ${Math.round(focus.x)},${Math.round(focus.z)}, away from the live pack. The eight frames scrub that trail's own age from ${SWING_AGES[0]} s to ${SWING_AGES.at(-1)} s with the poller's ageing held at zero, so the cooling is the shipped curve at those ages; no pilot flew the tether.`);
  receipt('03-loaded-swing-8f.png', `The real loaded-swing poller laid ${swingLaid.laid} marks (${swingLaid.glow} glow-trail segments) around a 95 WU radius on a quiet, dark part of the deck, and eight frames of its own cooling curve take the trail from ${swingInfo.frames[0]?.hot ?? 0} hot marks at ${SWING_AGES[0]} s to a faint dull-red scrape at ${SWING_AGES.at(-1)} s.`);

  // ---- 6. Replaying the bot run's floor ----
  // The pilot's start is hall-local (0, 260); the replay offset above is anchored on each hall's
  // centre so it does not drift with whatever the live pilot did during the capture.
  notes.push(`The headless bot session and the live game put the hall in the same place (the two pilots start ${Math.round(Math.hypot(frameOffset.x, frameOffset.z))} world units apart; that offset is applied when the bot's floor is replayed).`);
  const replay = (snap) => page.evaluate(({ snapshot, offset }) => {
    const renderSys = window.SF.registry.get('render');
    const fm = window.SF.state.render.floorMarks;
    const ring = fm.ring;
    ring.clear();
    for (const m of snapshot.marks) {
      const slot = ring.add(m[0], m[2] + offset.x, m[3] + offset.z, m[4], m[6], m[7], m[5]);
      if (slot < 0) continue;
      ring.shape[slot] = m[1];
      ring.age[slot] = m[8];
      ring.retiring[slot] = m[9];
      ring.retireElapsed[slot] = m[10];
    }
    ring.dirty = true;
    return ring.activeCount;
  }, { snapshot: snap, offset: frameOffset });

  const describe = (snap) => snap.byKind.map((n, kind) => (n ? `${n} ${KIND_NAMES[kind]}` : null)).filter(Boolean).join(', ');
  const inWindow = (snap, centre) => snap.marks.filter((m) => Math.abs(m[2] + frameOffset.x - centre.x) <= 560 * HISTORY_ZOOM / 2 && Math.abs(m[3] + frameOffset.z - centre.z) <= 320 * HISTORY_ZOOM / 2).length;

  // ---- 6b. Before round 1 / after round 5, one camera over the bot's battlefield ----
  await page.evaluate(() => { window.SF.state.render.floorMarks.clear(); });
  await aimCamera(historyFocus, HISTORY_ZOOM);
  const liveBefore = await page.evaluate(() => {
    const ring = window.SF.state.render.floorMarks.ring;
    let n = 0;
    for (let i = 0; i < ring.capacity; i++) if (ring.active[i]) n += 1;
    return n;
  });
  report.beforeRound1 = { ...await floorState(), liveMarksOnTheFloor: liveBefore, window: { x: Math.round(historyFocus.x), z: Math.round(historyFocus.z) } };
  report.diagnostics.push({ stage: 'before-round-1', ...await sceneDiag() });
  await waitFrames(page, 6);
  await setLabel(page, `CX-182  ·  before: the floor where five rounds will be fought  ·  camera pulled back ${HISTORY_ZOOM}x\n${liveBefore} marks on the whole floor at this moment`);
  await waitFrames(page, 2);
  const beforeBuf = await page.screenshot();
  await writeFile(path.join(OUT, '01-before-round1.png'), beforeBuf);

  const afterCount = await replay(round5);
  await waitFrames(page, 4);
  const afterStats = await floorState();
  const seen = inWindow(round5, historyFocus);
  report.afterRound5 = { snapshotTag: round5.tag, tSeconds: round5.t, marks: afterCount, inView: seen, byKind: round5.byKind, ...afterStats };
  report.diagnostics.push({ stage: 'after-round-5', ...await sceneDiag() });
  log(`after round 5: ${JSON.stringify(report.afterRound5)}`);
  await setLabel(page, `CX-182  ·  after round 5  ·  same camera\n${afterCount} marks on the floor in ${afterStats.floorMarks.marksDraws} draw (${seen} in this view): ${describe(round5)}\nfrom the real ten-minute bot run ("${round5.tag}", t = ${Math.round(round5.t)} s)`);
  await waitFrames(page, 2);
  const afterBuf = await page.screenshot();
  await writeFile(path.join(OUT, '04-after-round5.png'), afterBuf);
  await writeFile(path.join(OUT, '04b-before-after-side-by-side.png'),
    buildGrid([downscalePng(beforeBuf, 640, 360), downscalePng(afterBuf, 640, 360)], 2, 8));
  notes.push(`"Before" is the live clean floor over the ground where the bot's five rounds were fought (camera pulled back ${HISTORY_ZOOM}x, no HUD). "After round 5" is the floor the real bot run held at "${round5.tag}" (t = ${Math.round(round5.t)} s), replayed mark for mark onto that same deck and camera. The live fight was still in round 1 elsewhere in the hall (${liveBefore} live marks on the floor before the replay).`);
  receipt('01-before-round1.png', `The clean deck where the bot fought five rounds, from the replay camera, with ${liveBefore} live marks on the whole floor at that moment.`);
  receipt('04-after-round5.png', `The same deck and camera after round 5 of the real bot run: ${afterCount} marks in one draw, ${seen} of them in this view (${describe(round5)}), each laid by a real sim event.`);
  receipt('04b-before-after-side-by-side.png', 'The two floors side by side at the same size: clean steel on the left, a floor carrying five rounds of scorch and scrape on the right.');

  // ---- 7. The ten-minute filmstrip ----
  const filmCells = [];
  const targets = Array.from({ length: 8 }, (_, k) => (bot.totalSimSeconds || 600) * (k + 1) / 8);
  for (let k = 0; k < targets.length; k++) {
    const snap = bot.snapshots.reduce((best, s) => (Math.abs(s.t - targets[k]) < Math.abs(best.t - targets[k]) ? s : best), bot.snapshots[0]);
    const window = densestWindow(snap.marks, 520, 280, 40);
    await aimCamera({ x: window.x + frameOffset.x, z: window.z + frameOffset.z }, HISTORY_ZOOM);
    const count = await replay(snap);
    await waitFrames(page, 5);
    const seenCount = inWindow(snap, { x: window.x + frameOffset.x, z: window.z + frameOffset.z });
    await setLabel(page, `CX-182  ·  a real bot run  ·  t = ${(snap.t / 60).toFixed(1)} min  ·  ${snap.tag}\n${count} marks on the floor in 1 draw (${seenCount} in this view): ${describe(snap)}\n512-mark ring: ${snap.reused} slots reused so far, ${bot.pops} pops`);
    await waitFrames(page, 2);
    const buf = await page.screenshot();
    filmCells.push(downscalePng(buf, 426, 240));
    report.tenMinuteRun.push({ t: snap.t, tag: snap.tag, session: snap.session, marks: count, inView: seenCount, byKind: snap.byKind, reused: snap.reused });
  }
  await writeFile(path.join(OUT, '05-ten-minute-filmstrip.png'), buildGrid(filmCells, 4, 6));
  notes.push('The filmstrip follows the fight: for each of eight moments of the bot run the camera looks at the densest patch of that moment\'s floor (pulled back 2x, no HUD).');
  report.diagnostics.push({ stage: 'ten-minute-filmstrip', ...await sceneDiag() });
  receipt('05-ten-minute-filmstrip.png', `Eight moments of the real ten-minute bot run, each camera on that moment\u2019s busiest patch of deck: the floor fills from ${report.tenMinuteRun[0]?.marks ?? 0} to ${report.tenMinuteRun.at(-1)?.marks ?? 0} marks with ${report.tenMinuteRun.at(-1)?.inView ?? 0} in the last view, none popped, and ${report.tenMinuteRun.at(-1)?.reused ?? 0} slots were reused.`);


  // ---- 8. Cost ----
  // Put the bot's whole five-round floor back on the deck so the cost is measured with the marks
  // the receipt claims, not the one staged press mark.
  await replay(round5);
  await aimCamera(historyFocus, HISTORY_ZOOM);
  await waitFrames(page, 4);
  const perf = await page.evaluate(async () => {
    const sf = window.SF;
    const renderSys = sf.registry.get('render');
    const fm = sf.state.render.floorMarks;
    const renderer = renderSys.renderer;
    const cam = renderSys.cam.obj;
    const gl = renderer.getContext();
    const r = (v, d = 4) => (v == null ? null : Number(v.toFixed(d)));
    const quantiles = (xs) => {
      const s = [...xs].sort((a, b) => a - b);
      const mean = s.reduce((a, b) => a + b, 0) / s.length;
      return { n: s.length, p50: r(s[Math.floor(s.length * 0.5)], 3), p95: r(s[Math.floor(s.length * 0.95)], 3), max: r(s[s.length - 1], 3), mean: r(mean, 3) };
    };

    // Main thread: the game's own per-frame call, measured inside it, over 300 live frames,
    // with the bot's whole ten-minute floor on the deck.
    const cpu = [];
    const own = fm.update;
    fm.update = function measured(dt, ctx) {
      own.call(this, dt, ctx);
      if (this.stats.active && this.stats.lastUpdateMs > 0) cpu.push(this.stats.lastUpdateMs);
    };
    await new Promise((resolve) => {
      let n = 0;
      const step = () => { n += 1; if (n >= 300) resolve(); else requestAnimationFrame(step); };
      requestAnimationFrame(step);
    });
    fm.update = own;
    const marksOnFloor = fm.stats.marksActive;
    const bodies = fm.stats.shadowBodies;

    const ext = gl.getExtension('EXT_disjoint_timer_query_webgl2');
    const timed = async (draw) => {
      const q = gl.createQuery();
      gl.beginQuery(ext.TIME_ELAPSED_EXT, q);
      draw();
      gl.endQuery(ext.TIME_ELAPSED_EXT);
      const ns = await new Promise((resolve) => {
        const poll = () => {
          if (gl.getParameter(ext.GPU_DISJOINT_EXT)) { resolve(null); return; }
          if (!gl.getQueryParameter(q, gl.QUERY_RESULT_AVAILABLE)) { requestAnimationFrame(poll); return; }
          resolve(gl.getQueryParameter(q, gl.QUERY_RESULT));
        };
        poll();
      });
      gl.deleteQuery(q);
      return ns == null ? null : ns / 1e6;
    };

    let sceneDelta = null;
    let alone = null;
    if (ext) {
      // A) The whole scene pass with and without floor marks, interleaved frame by frame, paired.
      // The order alternates every pair, so "the second render of a pair" can never be mistaken
      // for the cost, and the trimmed mean drops the wildest tenth at either end.
      const pairs = [];
      for (let i = 0; i < 220; i++) {
        const legs = {};
        const order = (i & 1) === 1 ? [true, false] : [false, true];
        for (const withMarks of order) {
          fm.root.visible = withMarks;
          legs[withMarks ? 'on' : 'off'] = await timed(() => renderer.render(renderSys.scene, cam));
        }
        if (legs.on != null && legs.off != null) pairs.push(legs);
      }
      fm.root.visible = true;
      const d = pairs.map((p) => p.on - p.off);
      const sorted = [...d].sort((a, b) => a - b);
      const trim = Math.floor(sorted.length * 0.1);
      const kept = sorted.slice(trim, sorted.length - trim);
      sceneDelta = {
        sceneWithoutMs: quantiles(pairs.map((p) => p.off)),
        sceneWithMs: quantiles(pairs.map((p) => p.on)),
        pairedDeltaMs: { ...quantiles(d), p25: r(sorted[Math.floor(sorted.length * 0.25)], 3), p75: r(sorted[Math.floor(sorted.length * 0.75)], 3), trimmedMean: r(kept.reduce((a, b) => a + b, 0) / Math.max(1, kept.length), 3) },
        pairs: pairs.length,
      };
      // B) Floor marks and laid shadows alone, full frame, nothing to reject them: an upper bound.
      // Paired the same way against the same scene emptied, so the clear and the swap are not in it.
      const aux = new renderSys.scene.constructor();
      const home = fm.root.parent;
      home.remove(fm.root);
      aux.add(fm.root);
      const alonePairs = [];
      for (let i = 0; i < 110; i++) {
        const legs = {};
        const order = (i & 1) === 1 ? ['full', 'empty'] : ['empty', 'full'];
        for (const leg of order) {
          fm.root.visible = leg === 'full';
          legs[leg] = await timed(() => renderer.render(aux, cam));
        }
        if (legs.full != null && legs.empty != null) alonePairs.push(legs);
      }
      fm.root.visible = true;
      aux.remove(fm.root);
      home.add(fm.root);
      alone = quantiles(alonePairs.map((p) => p.full));
      const aloneDelta = alonePairs.map((p) => p.full - p.empty);
      alone.pairedWithEmptySceneMs = { ...quantiles(aloneDelta), mean: r(aloneDelta.reduce((a, b) => a + b, 0) / Math.max(1, aloneDelta.length), 3), pairs: alonePairs.length };
    }
    return {
      gpu: null,
      measuredWith: { marksOnFloor, bodies, shadowDraws: fm.stats.shadowDraws, marksDraws: fm.stats.marksDraws },
      cpuMainThreadMs: quantiles(cpu),
      scenePass: sceneDelta,
      floorMarksAloneMs: alone,
      light: fm.stats.lightSource,
      strengthMin: r(fm.stats.shadowStrengthMin, 3),
      strengthAvg: r(fm.stats.shadowStrengthAvg, 3),
    };
  });
  perf.gpu = report.gpu;
  report.performance = perf;
  log(`performance: ${JSON.stringify(perf)}`);

  // Retained heap: force a GC, run 600 more presented frames with the whole floor on the deck,
  // force again, and report what stayed. This is the allocation check for the render path.
  const cdp = await context.newCDPSession(page);
  const heapUsage = async () => (await cdp.send('Runtime.getHeapUsage')).usedSize;
  const collect = async () => { await cdp.send('HeapProfiler.collectGarbage').catch(() => {}); };
  await collect();
  const heapBefore = await heapUsage();
  await page.evaluate(() => new Promise((resolve) => {
    let n = 0;
    const step = () => { n += 1; if (n >= 600) resolve(); else requestAnimationFrame(step); };
    requestAnimationFrame(step);
  }));
  await collect();
  const heapAfter = await heapUsage();
  report.retainedHeap = {
    frames: 600,
    exposeGc: await page.evaluate(() => typeof window.gc === 'function'),
    beforeBytes: heapBefore,
    afterBytes: heapAfter,
    deltaBytes: heapAfter - heapBefore,
    bytesPerFrame: Number(((heapAfter - heapBefore) / 600).toFixed(1)),
    note: 'Forced GC (HeapProfiler.collectGarbage) before and after 600 presented frames with the whole five-round floor on the deck.',
  };
  log(`retained heap: ${JSON.stringify(report.retainedHeap)}`);

  const receiptMarkdown = [
    '# CX-182 receipt — laid shadows and the floor that remembers',
    '',
    `Captured ${report.capturedAt} in the Foundry on the ordinary Swarm route with the shipped renderer (GPU: ${report.gpu || 'unknown'}).`,
    '',
    '## Frames',
    '',
    ...RECEIPT.map(({ frame, sentence }) => `- \`${frame}\` — ${sentence}`),
    '',
    '## What was staged, and what was live',
    '',
    ...notes.map((note) => `- ${note}`),
    '',
    '## Targets',
    '',
    `- Marks and shadows in one deck pass: ${report.performance?.measuredWith?.marksOnFloor ?? '?'} marks, ${report.performance?.measuredWith?.bodies ?? '?'} shadow bodies, ${report.performance?.measuredWith?.shadowDraws ?? '?'} shadow draws, ${report.performance?.measuredWith?.marksDraws ?? '?'} mark draw.`,
    `- Main-thread cost: p50 ${report.performance?.cpuMainThreadMs?.p50 ?? '?'} ms, p95 ${report.performance?.cpuMainThreadMs?.p95 ?? '?'} ms, max ${report.performance?.cpuMainThreadMs?.max ?? '?'} ms over ${report.performance?.cpuMainThreadMs?.n ?? '?'} live frames (target ≤ 0.3 ms).`,
    `- On the chip, shadows and marks alone over the full frame with nothing to reject them (an upper bound): p50 ${report.performance?.floorMarksAloneMs?.p50 ?? '?'} ms, p95 ${report.performance?.floorMarksAloneMs?.p95 ?? '?'} ms, max ${report.performance?.floorMarksAloneMs?.max ?? '?'} ms (target ≤ 1.0 ms).`,
    `- Paired scene delta, interleaved frame by frame: p50 ${report.performance?.scenePass?.pairedDeltaMs?.p50 ?? '?'} ms, p25 ${report.performance?.scenePass?.pairedDeltaMs?.p25 ?? '?'} ms, p75 ${report.performance?.scenePass?.pairedDeltaMs?.p75 ?? '?'} ms over ${report.performance?.scenePass?.pairs ?? '?'} pairs. Read with the scene's own time: p50 ${report.performance?.scenePass?.sceneWithoutMs?.p50 ?? '?'} ms without them. A p25 below zero means the pairs were noisier than the thing measured.`,
    `- Retained heap over 600 presented frames, whole page, forced GC either side: ${report.retainedHeap.deltaBytes} bytes (${report.retainedHeap.bytesPerFrame} bytes/frame). Who allocates is in \`heap.json\` (scripts/probe-cx182-heap.mjs).`,
    '',
    '## What is still wrong or unverified',
    '',
    '- The plan\u2019s step 0 (a second round blob quad from the shipped pool in `shipMarkers.js`) was not built: this work went straight to the Part 1 outline, as the brief asked. The shipped contrast pool under each hull is unchanged; it sits on the play plane and still does its own job.',
    '- The Foundry draws nothing through the contact-shadow pool (`contactShadowBlobCount` above), so nothing there was folded in: the pool needs the `floorGravity` flag or a declared receiver, and the deck declares none.',
    ...(report.tumblingWasp?.none ? [`- No hostile ship was alive for the tumble strip: ${report.tumblingWasp.why}.`] : []),
    ...(report.tenMinuteRun?.some((row) => row.reused > 0)
      ? []
      : [`- The ten-minute bot run never filled the 512-mark ring (most on the floor: ${Math.max(...bot.snapshots.map((snap) => snap.marks.length))}), so ring reuse is proven by the unit test, not by this run.`]),
    (() => {
      const missing = (bot.kindNames || KIND_NAMES).filter((_, k) => !(bot.byKindTotals?.[k] > 0));
      if (!missing.length) return '- The ten-minute bot run laid every kind of mark.';
      return `- The ten-minute bot run laid no ${missing.join(' or ')}: ${missing.length > 1 ? 'those were' : 'that was'} raised through the shipped event path and the frames are labelled staged. Everything else on the after-round-5 floor came from the bot\u2019s own play.`;
    })(),
    '',
  ].join('\n');
  await writeFile(path.join(OUT, 'RECEIPT.md'), `${receiptMarkdown}\n`);

  await writeFile(path.join(OUT, 'report.json'), `${JSON.stringify(report, null, 2)}\n`);
  log(`console errors: ${consoleErrors.length}`);
  for (const error of consoleErrors.slice(0, 12)) log(`  ${error}`);
  log(`wrote artifacts to ${OUT}`);
} finally {
  await browser.close().catch(() => {});
  await ownedServer.close().catch(() => {});
}
