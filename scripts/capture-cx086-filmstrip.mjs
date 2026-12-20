#!/usr/bin/env node
/**
 * CX-086 live-game filmstrip capture (tick-synchronized, open space):
 *   1. Turn (hard carve -> hull banking up to 25° + corner RCS quads)
 *   2. Boost (hotter main plume, trail length <= 1.5x hull length)
 *   3. Brake (KeyS from high speed -> paired bow retro jets firing forward, main bell dark)
 *   4. Fighting a pull (gravity well pulling ship -> engines & corner RCS straining against pull)
 *   5. Idle (zero force -> dark thrusters, no thruster light)
 *
 * Run via: node scripts/fleet/game-lock.mjs run -- node scripts/capture-cx086-filmstrip.mjs
 */
import { existsSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PNG } from 'pngjs';

import { loadPlaywright } from './lib/load-playwright.mjs';
import { acquireVisualProbeServer } from './lib/visualProbeServer.mjs';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const OUT = path.join(ROOT, '.devshots', 'graphics', 'cx086-filmstrip');
const WIDTH = 1280;
const HEIGHT = 720;

function findSystemBrowser() {
  return [
    process.env.SF_BROWSER_PATH,
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
    'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  ].filter(Boolean).find((c) => existsSync(c)) || null;
}

async function waitForSimTicks(page, ticks) {
  const start = await page.evaluate(() => (window.SF && window.SF.state ? window.SF.state.tick : 0));
  await page.waitForFunction(
    ({ startTick, tickCount }) => window.SF && window.SF.state && window.SF.state.tick >= startTick + tickCount,
    { startTick: start, tickCount: ticks },
    { timeout: 30_000 },
  );
}

function cropAround(buf, cx, cy, cropW = 460, cropH = 340) {
  const src = PNG.sync.read(buf);
  const x0 = Math.max(0, Math.min(src.width - cropW, Math.round(cx - cropW / 2)));
  const y0 = Math.max(0, Math.min(src.height - cropH, Math.round(cy - cropH / 2)));
  const dst = new PNG({ width: cropW, height: cropH });
  for (let y = 0; y < cropH; y++) {
    for (let x = 0; x < cropW; x++) {
      const si = ((y0 + y) * src.width + (x0 + x)) * 4;
      const di = (y * cropW + x) * 4;
      dst.data[di] = src.data[si];
      dst.data[di + 1] = src.data[si + 1];
      dst.data[di + 2] = src.data[si + 2];
      dst.data[di + 3] = 255;
    }
  }
  return dst;
}

function buildContactSheet(rows, cellW = 460, cellH = 340, pad = 6) {
  const cols = rows[0].length;
  const totalW = cols * cellW + (cols + 1) * pad;
  const totalH = rows.length * cellH + (rows.length + 1) * pad;
  const out = new PNG({ width: totalW, height: totalH });
  for (let i = 0; i < out.data.length; i += 4) {
    out.data[i] = 14; out.data[i + 1] = 18; out.data[i + 2] = 26; out.data[i + 3] = 255;
  }
  for (let r = 0; r < rows.length; r++) {
    for (let c = 0; c < rows[r].length; c++) {
      const cell = rows[r][c];
      const ox = pad + c * (cellW + pad);
      const oy = pad + r * (cellH + pad);
      for (let y = 0; y < cell.height; y++) {
        for (let x = 0; x < cell.width; x++) {
          const si = (y * cell.width + x) * 4;
          const di = ((oy + y) * totalW + (ox + x)) * 4;
          out.data[di] = cell.data[si];
          out.data[di + 1] = cell.data[si + 1];
          out.data[di + 2] = cell.data[si + 2];
          out.data[di + 3] = 255;
        }
      }
    }
  }
  return PNG.sync.write(out);
}

await mkdir(OUT, { recursive: true });
const executablePath = findSystemBrowser();
if (!executablePath) throw new Error('Chrome or Edge required');

const ownedServer = await acquireVisualProbeServer({ root: ROOT });
const { chromium } = await loadPlaywright();
const browser = await chromium.launch({
  headless: true,
  executablePath,
  args: ['--ignore-gpu-blocklist', '--enable-webgl', '--disable-background-timer-throttling'],
});
const context = await browser.newContext({ viewport: { width: WIDTH, height: HEIGHT } });
const page = await context.newPage();

const telemetry = {};

async function sampleTelemetry(label) {
  return page.evaluate((lbl) => {
    const sf = window.SF;
    const state = sf?.state;
    const p = state?.entities?.get(state.playerId);
    const vfx = sf?.registry?.get?.('vfx');
    const hull = p?.mesh?.userData?.hull || p?.view?.root?.userData?.hull || null;
    const root = p?.mesh || p?.view?.root || null;
    const cam = state?.render?.camera;
    let screenX = window.innerWidth / 2;
    let screenY = window.innerHeight / 2;
    if (root && cam && typeof root.getWorldPosition === 'function') {
      const wp = root.getWorldPosition(cam.position.clone());
      wp.project(cam);
      screenX = (wp.x * 0.5 + 0.5) * window.innerWidth;
      screenY = (-wp.y * 0.5 + 0.5) * window.innerHeight;
    }
    const stream = vfx?._energy?.plasmaStream;
    const retro = vfx?._energy?.retroVolume;
    const rcs = vfx?._energy?.rcsSystem;
    const plumeLight = vfx?.effectSources().find((s) => s.effectRole === 'player-plume') || null;
    const sInfo = stream ? stream.inspect() : null;
    return {
      label: lbl,
      tick: state?.tick || 0,
      screenX: Math.round(screenX),
      screenY: Math.round(screenY),
      simBankDeg: p ? Number(((p.bank || 0) * 180 / Math.PI).toFixed(2)) : 0,
      hullRollDeg: hull ? Number(((hull.rotation.x || 0) * 180 / Math.PI).toFixed(2)) : 0,
      speed: p?.vel ? Number(Math.hypot(p.vel.x || 0, p.vel.z || 0).toFixed(1)) : 0,
      angVel: p ? Number((p.angVel || 0).toFixed(2)) : 0,
      boosting: !!(p?.flags?.boosting),
      streamInfo: sInfo ? {
        active: sInfo.active,
        jetLengthWU: Number((sInfo.ribbon?.jetLength || 0).toFixed(2)),
        visibleSpanWU: Number((sInfo.contrail?.visibleSpanWU || 0).toFixed(2)),
        maxVisibleSpanWU: Number((sInfo.contrail?.maxVisibleSpanWU || 0).toFixed(2)),
      } : null,
      retroSpool: retro ? Number((retro.spool || 0).toFixed(3)) : 0,
      retroLive: retro?._liveCount || 0,
      rcsActiveImpulses: rcs?.pool?.activeImpulseCount || 0,
      plumeLightActive: !!(plumeLight && plumeLight.registered),
      plumeLightRange: plumeLight ? Number((plumeLight.range || 0).toFixed(2)) : 0,
    };
  }, label);
}

async function captureFrame(fileName, label) {
  const info = await sampleTelemetry(label);
  const buf = await page.screenshot();
  await writeFile(path.join(OUT, fileName), buf);
  return { crop: cropAround(buf, info.screenX, info.screenY), info };
}

try {
  await page.addInitScript(() => {
    try { sessionStorage.setItem('sf.cinematicSeen', '1'); } catch (_) {}
  });
  await page.goto(`${ownedServer.baseUrl}/?debug=flight`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => !!(window.SF && window.SF.state && window.SF.bus), null, { timeout: 30_000 });
  await page.evaluate(() => window.SF.bus.emit('game:new', { name: 'CX086 Filmstrip', seed: 47 }));
  await page.waitForFunction(() => {
    const sf = window.SF;
    const p = sf?.state?.entities?.get(sf.state.playerId);
    return sf.state.mode === 'flight'
      && p && (p.mesh || p.view?.root)
      && String((p.mesh || p.view?.root)?.userData?.authoredAssetState || '').startsWith('authored');
  }, null, { timeout: 90_000 });

  await waitForSimTicks(page, 25);
  await page.evaluate(() => {
    for (const b of document.querySelectorAll('button')) {
      if (/begin|launch|skip|depart/i.test(b.textContent || '')) { b.click(); break; }
    }
    if (window.SF?.state?.tutorial) window.SF.state.tutorial.dismissed = true;
  }).catch(() => {});
  await waitForSimTicks(page, 20);

  // 0. IDLE (zero force)
  const idleShot = await captureFrame('00-idle.png', 'idle');
  telemetry.idle = idleShot.info;

  // 1. BOOST (KeyW + ShiftLeft straight along nose in open space -> hot plume, trail <= 1.5x hull)
  const boostCrops = [];
  await page.keyboard.down('KeyW');
  await waitForSimTicks(page, 45);
  await page.keyboard.down('ShiftLeft');
  await waitForSimTicks(page, 25);
  for (let i = 0; i < 3; i++) {
    await waitForSimTicks(page, 8);
    const shot = await captureFrame(`02-boost-${i}.png`, `boost-${i}`);
    boostCrops.push(shot.crop);
    if (i === 1) telemetry.boost = shot.info;
  }
  await page.keyboard.up('ShiftLeft');
  await page.keyboard.up('KeyW');

  // 2. BRAKE (immediately hold KeyS/KeyD opposite nose from boost speed -> paired bow retro jets firing forward!)
  const brakeCrops = [];
  await page.keyboard.down('KeyS');
  await waitForSimTicks(page, 6);
  brakeCrops.push((await captureFrame('03-brake-0.png', 'brake-0')).crop);
  await waitForSimTicks(page, 10);
  brakeCrops.push((await captureFrame('03-brake-1.png', 'brake-1')).crop);
  await waitForSimTicks(page, 10);
  const brakePeak = await captureFrame('03-brake-2.png', 'brake-2');
  brakeCrops.push(brakePeak.crop);
  telemetry.brake = brakePeak.info;
  await page.keyboard.up('KeyS');
  await waitForSimTicks(page, 16);

  // 3. TURN (sweep mouse around ship while thrusting -> crisp 15-25° hull banking + corner RCS quads)
  const turnCrops = [];
  await page.keyboard.down('KeyW');
  await page.keyboard.down('KeyD');
  await page.mouse.move(WIDTH * 0.85, HEIGHT * 0.20);
  await waitForSimTicks(page, 6);
  await page.mouse.move(WIDTH * 0.90, HEIGHT * 0.78);
  await waitForSimTicks(page, 6);
  turnCrops.push((await captureFrame('01-turn-0.png', 'turn-0')).crop);
  await page.mouse.move(WIDTH * 0.50, HEIGHT * 0.92);
  await waitForSimTicks(page, 7);
  const turnMid = await captureFrame('01-turn-1.png', 'turn-1');
  turnCrops.push(turnMid.crop);
  telemetry.turn = turnMid.info;
  await page.mouse.move(WIDTH * 0.15, HEIGHT * 0.75);
  await waitForSimTicks(page, 7);
  turnCrops.push((await captureFrame('01-turn-2.png', 'turn-2')).crop);
  await page.keyboard.up('KeyD');
  await page.keyboard.up('KeyW');
  await waitForSimTicks(page, 16);

  // 4. FIGHTING A PULL (gravity well pulling aft-starboard -> main engine + opposing corner RCS)
  const pullCrops = [];
  await page.evaluate(() => {
    const sf = window.SF;
    const p = sf?.state?.entities?.get(sf.state.playerId);
    if (!p) return;
    const rot = p.rot || 0;
    const pullAngle = rot + Math.PI * 0.78;
    p.presentation = p.presentation || {};
    p.presentation.externalPull = {
      active: true,
      x: Math.cos(pullAngle),
      z: Math.sin(pullAngle),
      strength: 1.2,
      source: 'well',
    };
  });
  for (let i = 0; i < 3; i++) {
    await waitForSimTicks(page, 10);
    const shot = await captureFrame(`04-pull-fight-${i}.png`, `pull-fight-${i}`);
    pullCrops.push(shot.crop);
    if (i === 1) telemetry.pullFight = shot.info;
  }
  await page.evaluate(() => {
    const sf = window.SF;
    const p = sf?.state?.entities?.get(sf.state.playerId);
    if (p?.presentation) delete p.presentation.externalPull;
  });

  const sheet = buildContactSheet([turnCrops, boostCrops, brakeCrops, pullCrops]);
  await writeFile(path.join(OUT, 'cx086-filmstrip-sheet.png'), sheet);
  await writeFile(path.join(OUT, 'telemetry.json'), JSON.stringify(telemetry, null, 2));
  console.log('CX-086 filmstrip captured to:', OUT);
  console.log(JSON.stringify(telemetry, null, 2));
} finally {
  await browser.close();
  await ownedServer.close();
}
