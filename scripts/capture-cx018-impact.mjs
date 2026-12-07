#!/usr/bin/env node
/**
 * CX-018 visual, frame-diff, and Gap 6 live-frame verification harness.
 * Uses pause-step-capture around screenshots so fast animations (50-220 ms impact compression,
 * 450-700 ms scrap vacuum flight) are captured at exact simulation intervals without screenshot
 * wall-clock latency eating the motion.
 *
 * Run wrapped in game-lock:
 *   node scripts/fleet/game-lock.mjs run -- node scripts/capture-cx018-impact.mjs
 */
import { existsSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PNG } from 'pngjs';

import { requireGameLock } from './lib/gameLockOwnership.mjs';
import { loadPlaywright } from './lib/load-playwright.mjs';
import { acquireVisualProbeServer } from './lib/visualProbeServer.mjs';
import { bootToMenu } from './player-truth/routes.mjs';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
requireGameLock('node scripts/fleet/game-lock.mjs run -- node scripts/capture-cx018-impact.mjs');

const OUT = path.join(ROOT, '.devshots', 'codex', 'CX-018');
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

function cropPng(buf, cx, cy, cropW, cropH) {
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
  return PNG.sync.write(out);
}

function boxPixelDiffRatio(bufA, bufB, cx, cy, boxW, boxH, threshold = 14) {
  const a = PNG.sync.read(bufA);
  const b = PNG.sync.read(bufB);
  const x0 = Math.max(0, Math.min(a.width - boxW, Math.round(cx - boxW / 2)));
  const y0 = Math.max(0, Math.min(a.height - boxH, Math.round(cy - boxH / 2)));
  let changed = 0;
  const total = boxW * boxH;
  for (let y = 0; y < boxH; y++) {
    for (let x = 0; x < boxW; x++) {
      const i = ((y0 + y) * a.width + (x0 + x)) * 4;
      const dr = Math.abs(a.data[i] - b.data[i]);
      const dg = Math.abs(a.data[i + 1] - b.data[i + 1]);
      const db = Math.abs(a.data[i + 2] - b.data[i + 2]);
      if (Math.max(dr, dg, db) >= threshold) changed += 1;
    }
  }
  return { changed, total, pct: Math.round((changed / Math.max(1, total)) * 1000) / 10 };
}

function percentile(arr, p) {
  if (!arr.length) return null;
  const sorted = [...arr].sort((a, b) => a - b);
  return Math.round(sorted[Math.min(sorted.length - 1, Math.floor((sorted.length - 1) * p))] * 100) / 100;
}

async function waitFrames(page, n = 2) {
  await page.evaluate((count) => new Promise((resolve) => {
    let rem = count;
    const step = () => {
      rem -= 1;
      if (rem <= 0) resolve();
      else requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }), n);
}

async function launchSwarmRound1(page, baseUrl) {
  const logStep = (name, ok, detail) => console.log(`[cx-018] ${ok ? 'ok' : 'XX'} ${name}: ${detail}`);
  await bootToMenu(page, baseUrl, logStep);
  await page.locator('[data-screen="mainMenu"] [data-action="swarm"]').first().click({ timeout: 60_000 });
  await page.getByRole('button', { name: 'Launch round 1', exact: true }).click({ timeout: 60_000 });
  const waitStart = Date.now();
  while (Date.now() - waitStart < 150_000) {
    const ok = await page.evaluate(() => {
      const sf = window.SF;
      const st = sf?.state;
      return st?.mode === 'flight' && st?.run?.kind === 'survival' && st?.run?.phase === 'active'
        && Number.isFinite(st?.render?.loadSession?.paint?.firstPlayableFrameAt);
    });
    if (ok) break;
    await new Promise((r) => setTimeout(r, 750));
  }
  // Keep pointer clear of bottom-left HUD buttons so no tooltip pops over the alert lane.
  await page.mouse.move(640, 180);
  await waitFrames(page, 25);
}

async function measureRound8Frames(page, paceEnabled) {
  const prevStamp = await page.evaluate(() => ({
    simTime: window.SF?.state?.simTime || 0,
    runToken: window.SF?.state?.run?.startedAt || window.SF?.state?.run?.seed || 0,
    wave: window.SF?.state?.run?.wave || 0,
  }));
  await page.evaluate(async (enabled) => {
    const st = window.SF.state;
    const { laneWriteSetting } = await import('/src/core/simLaneCommands.js');
    st.settings.accessibility.slowMotionInHeavyFights = enabled;
    laneWriteSetting(st, 'settings.accessibility.slowMotionInHeavyFights', enabled);
    window.SF.bus.emit('settings:changed', {
      section: 'accessibility',
      key: 'slowMotionInHeavyFights',
      value: enabled,
    });
    const l = await import('/src/ui/crucibleLaunch.js');
    const s = l.crucibleSetupFor({ seed: 73311, startWave: 8 });
    l.requestCrucibleRun(window.SF.bus, s.value, s.ruleset);
  }, paceEnabled);

  // Wait for the NEW Round 8 run to actually start (simTime resets or wave changes into active Round 8).
  const waitStart = Date.now();
  let sawTransition = prevStamp.wave !== 8;
  while (Date.now() - waitStart < 120_000) {
    const stInfo = await page.evaluate((prev) => {
      const st = window.SF?.state;
      return {
        mode: st?.mode,
        wave: st?.run?.wave || 0,
        phase: st?.run?.phase || '',
        simTime: st?.simTime || 0,
        playable: Number.isFinite(st?.render?.loadSession?.paint?.firstPlayableFrameAt),
        reset: (st?.simTime || 0) < prev.simTime - 0.5 || st?.mode !== 'flight' || st?.run?.phase !== 'active',
      };
    }, prevStamp);
    if (stInfo.reset) sawTransition = true;
    if (sawTransition && stInfo.mode === 'flight' && stInfo.wave === 8 && stInfo.phase === 'active' && stInfo.playable) {
      break;
    }
    await new Promise((r) => setTimeout(r, 250));
  }

  // Dismiss any Round 8 optional challenge card (MINE DRIFT: REFUSE = Digit7) cleanly before measuring.
  await page.mouse.move(760, 320);
  for (let attempt = 0; attempt < 12; attempt++) {
    const hasCard = await page.evaluate(() => {
      const btn = [...document.querySelectorAll('button')].find((b) => /REFUSE/i.test(b.textContent || '') && b.offsetParent !== null);
      if (btn) { btn.click(); return true; }
      return /MINE DRIFT/i.test(document.body.innerText || '');
    });
    if (hasCard) await page.keyboard.press('Digit7').catch(() => {});
    else if (attempt >= 3) break;
    await new Promise((r) => setTimeout(r, 300));
  }

  // Hold fire to clear calm and engage incoming Round 8 hostiles.
  await page.mouse.down({ button: 'left' });

  // Wait until >= 3 live hostiles actually close inside the 720x640 WU combat-pace radius (max 18 s).
  const closeStart = Date.now();
  let nearCount = 0;
  while (Date.now() - closeStart < 18_000) {
    nearCount = await page.evaluate(() => {
      const st = window.SF?.state;
      const player = st?.entities?.get(st.playerId);
      if (!player?.pos) return 0;
      let near = 0;
      for (const e of st.entityList || []) {
        if (!e || !e.alive || e.id === st.playerId || (e.type !== 'ship' && e.type !== 'drone')) continue;
        const nx = (e.pos.x - player.pos.x) / 720;
        const nz = (e.pos.z - player.pos.z) / 640;
        if (nx * nx + nz * nz < 1) near += 1;
      }
      return near;
    });
    if (nearCount >= 3) break;
    await new Promise((r) => setTimeout(r, 250));
  }
  await waitFrames(page, 40);

  const metrics = await page.evaluate(() => new Promise((resolve) => {
    const st = window.SF.state;
    const dts = [];
    const scales = [];
    const paceVigs = [];
    const hostileCounts = [];
    const clockSamples = [];
    let last = performance.now();
    let lastSim = st.simTime;
    let count = 0;
    const target = 200;
    const tick = (now) => {
      const dt = now - last;
      last = now;
      const dSim = st.simTime - lastSim;
      lastSim = st.simTime;
      const player = st.entities.get(st.playerId);
      let near = 0;
      if (player?.pos) {
        for (const e of st.entityList || []) {
          if (!e || !e.alive || e.id === st.playerId || (e.type !== 'ship' && e.type !== 'drone')) continue;
          const nx = (e.pos.x - player.pos.x) / 720;
          const nz = (e.pos.z - player.pos.z) / 640;
          if (nx * nx + nz * nz < 1) near += 1;
        }
      }
      if (count > 0 && dt > 0 && dt < 500) dts.push(dt);
      scales.push(Number(st.timeScale) || 1);
      paceVigs.push(Number(st.render?.combatPaceVignette) || 0);
      hostileCounts.push(near);
      if (count % 30 === 0) {
        clockSamples.push({
          frame: count,
          timeScale: Math.round((Number(st.timeScale) || 1) * 1000) / 1000,
          dtMs: Math.round(dt * 100) / 100,
          dSimMs: Math.round(dSim * 1000 * 100) / 100,
          hostilesInRadius: near,
        });
      }
      count += 1;
      if (count < target) requestAnimationFrame(tick);
      else resolve({
        dts,
        minScale: Math.min(...scales),
        maxPaceVig: Math.max(...paceVigs),
        slowedFrames: scales.filter((s) => s < 0.999).length,
        maxHostilesInRadius: Math.max(...hostileCounts),
        medianHostiles: hostileCounts.sort((a, b) => a - b)[Math.floor(hostileCounts.length / 2)],
        clockSamples,
      });
    };
    requestAnimationFrame(tick);
  }));
  await page.mouse.up({ button: 'left' });

  return {
    paceEnabled,
    wave: 8,
    nearAtStart: nearCount,
    samples: metrics.dts.length,
    frameP50Ms: percentile(metrics.dts, 0.5),
    frameP95Ms: percentile(metrics.dts, 0.95),
    minTimeScale: Math.round(metrics.minScale * 1000) / 1000,
    slowedFrames: metrics.slowedFrames,
    maxPaceVignette: Math.round(metrics.maxPaceVig * 1000) / 1000,
    maxHostilesInRadius: metrics.maxHostilesInRadius,
    medianHostiles: metrics.medianHostiles,
    clockSamples: metrics.clockSamples,
  };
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

const consoleErrors = [];
const report = {
  packet: 'CX-018',
  capturedAt: new Date().toISOString(),
  viewport: { width: WIDTH, height: HEIGHT },
  consoleErrors,
};

try {
  const context = await browser.newContext({ viewport: { width: WIDTH, height: HEIGHT }, deviceScaleFactor: 1 });
  const page = await context.newPage();
  page.on('pageerror', (e) => consoleErrors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error') consoleErrors.push(`console.error: ${m.text()}`);
  });
  await page.addInitScript(() => {
    try { sessionStorage.setItem('sf.cinematicSeen', '1'); } catch (_) {}
  });

  await launchSwarmRound1(page, ownedServer.baseUrl);

  // Helper to inspect EVERY opaque flashable mesh on the struck ship and hullHitFlashBook state.
  const inspectHullFlash = async (tid) => page.evaluate(async (id) => {
    const sf = window.SF;
    const rSys = sf.registry.get('render');
    const mesh = rSys?._meshes?.get(id);
    const { hullHitFlashBook } = await import('/src/render/hullHitFlash.js');
    const { getWorldFrame } = await import('/src/render/worldFrame.js');
    const wf = getWorldFrame();
    const mats = [];
    if (mesh) {
      mesh.traverse((o) => {
        if (!o.isMesh || !o.material || Array.isArray(o.material)) return;
        const m = o.material;
        if (m.transparent) return;
        mats.push({
          name: o.name,
          matName: m.name || '',
          vis: o.visible,
          clone: !!m.userData?.sfHitFlashClone,
          emissiveHex: m.emissive?.getHexString?.(),
          emissiveIntensity: Math.round((m.emissiveIntensity || 0) * 100) / 100,
          colorHex: m.color?.getHexString?.(),
        });
      });
    }
    return {
      worldFrameT: Math.round((wf.t || 0) * 1000) / 1000,
      simTime: Math.round((sf.state.simTime || 0) * 1000) / 1000,
      bookOccupied: hullHitFlashBook.occupied,
      bookLevel: hullHitFlashBook.level(id, wf.t, false),
      opaqueCount: mats.length,
      brightOrCloned: mats.filter((x) => x.clone || (x.emissiveHex && x.emissiveHex !== '000000' && x.emissiveIntensity > 0.05)),
      sampleOpaque: mats.slice(0, 6),
    };
  }, tid);

  const setCaptureFreeze = async (frozen) => page.evaluate(async (on) => {
    const { createTimeEffects } = await import('/src/core/timeEffects.js');
    const te = createTimeEffects(window.SF.state);
    if (on) te.set('cx018:capture', { scale: 0 });
    else te.clear('cx018:capture');
  }, frozen);

  // ---- 1. Gap 1: Glance / Solid / Crushing 8-frame strips (frozen world clock, exact 30 ms steps!) ----
  const captureBlowStrip = async (rating, speed, filename) => {
    const info = await page.evaluate(() => {
      const sf = window.SF;
      const st = sf.state;
      const player = st.entities.get(st.playerId);
      const scr = sf.registry.ctx?.helpers?.worldToScreen?.(player.pos) || { x: 640, y: 360 };
      return { id: player.id, x: Math.round(scr.x), y: Math.round(scr.y) };
    });
    await waitFrames(page, 10);
    const preDiag = await inspectHullFlash(info.id);
    await setCaptureFreeze(true);
    await waitFrames(page, 3);
    const preBuf = await page.screenshot();

    await page.evaluate(({ tid, r, spd }) => {
      const sf = window.SF;
      const st = sf.state;
      const t = st.entities.get(tid);
      if (!t) return;
      const pos = { x: t.pos.x - (t.radius || 12), z: t.pos.z };
      sf.bus.emit('tether:whipImpact', {
        targetId: 99999,
        victimId: t.id,
        relSpeed: spd,
        massSpeed: spd,
        mass: 120,
        momentum: 120 * spd,
        slung: true,
        severity: Math.min(1, spd / 95),
        rating: r,
        pos,
        normal: { x: -1, z: 0 },
        approach: { x: 1, z: 0 },
        tick: st.tick,
        time: st.simTime,
        playerRelevance: 0.88,
      });
      if (r !== 'glance') {
        sf.bus.emit('combat:damage', {
          attackerId: 99999,
          targetId: t.id,
          isPlayer: false,
          hullHit: true,
          hullDamage: r === 'crushing' ? 40 : 18,
          amount: r === 'crushing' ? 40 : 18,
          pos,
          normal: { x: -1, z: 0 },
          approach: { x: 1, z: 0 },
          origin: { kind: 'massline_whip', id: 99999 },
        });
      }
    }, { tid: info.id, r: rating, spd: speed });

    const cells = [];
    const scales = [];
    let peakDiff = { changed: 0, total: 1, pct: 0 };
    let midDiag = null;
    const stepMs = 30;
    for (let f = 0; f < 8; f++) {
      if (f === 2 && rating !== 'glance') {
        // Unfreeze just long enough for the 2-frame hit flash (>33 ms) to expire naturally on the live
        // world clock, proving syncHullHitFlash restores the authored material cleanly mid-strip!
        await setCaptureFreeze(false);
        await waitFrames(page, 6);
        await setCaptureFreeze(true);
        await waitFrames(page, 2);
      } else if (f > 0) {
        await page.evaluate(({ dtS }) => {
          const book = window.SF?.state?.render?.bodyImpactCompression;
          if (book) book.step(dtS, false);
        }, { dtS: stepMs / 1000 });
      }
      await waitFrames(page, 2);
      if (f === 0) midDiag = await inspectHullFlash(info.id);
      const snap = await page.evaluate((tid) => {
        const sf = window.SF;
        const st = sf.state;
        const t = st.entities.get(tid);
        const rSys = sf.registry.get('render');
        const m = rSys?._meshes?.get(tid);
        const scr = sf.registry.ctx?.helpers?.worldToScreen?.(t?.pos || { x: 0, z: 0 }) || { x: 640, y: 360 };
        return {
          x: Math.round(scr.x),
          y: Math.round(scr.y),
          sx: m ? Math.round(m.scale.x * 1000) / 1000 : null,
          sy: m ? Math.round(m.scale.y * 1000) / 1000 : null,
          sz: m ? Math.round(m.scale.z * 1000) / 1000 : null,
          camTrauma: st.camera?.trauma ?? 0,
          shakeLen: st.camera?.shakeOffset?.length?.() ?? 0,
        };
      }, info.id);
      scales.push(snap);
      const buf = await page.screenshot();
      if (f <= 2) {
        const d = boxPixelDiffRatio(preBuf, buf, info.x, info.y, 64, 64, 14);
        if (d.pct > peakDiff.pct) peakDiff = d;
      }
      cells.push(cropPng(buf, snap.x, snap.y, 260, 220));
    }
    await setCaptureFreeze(false);
    await waitFrames(page, 12);
    const postDiag = await inspectHullFlash(info.id);
    await writeFile(path.join(OUT, filename), buildGrid(cells, 4));
    return { rating, filename, peakBodyBoxDiff: peakDiff, scales, preDiag, midDiag, postDiag };
  };

  report.blowGlance = await captureBlowStrip('glance', 35, '01-light-glance-8f.png');
  report.blowSolid = await captureBlowStrip('solid', 72, '02-solid-8f.png');
  report.blowCrushing = await captureBlowStrip('crushing', 120, '03-heavy-crushing-8f.png');
  console.log('[cx-018] flash diag solid pre/mid/post:', JSON.stringify({
    pre: report.blowSolid.preDiag,
    mid: report.blowSolid.midDiag,
    post: report.blowSolid.postDiag,
  }));
  console.log('[cx-018] crushing scales (0..210ms):', JSON.stringify(report.blowCrushing.scales.map((s) => ({ sx: s.sx, sz: s.sz }))));
  console.log('[cx-018] diffs glance/solid/crushing:', report.blowGlance.peakBodyBoxDiff.pct, report.blowSolid.peakBodyBoxDiff.pct, report.blowCrushing.peakBodyBoxDiff.pct);

  // ---- 2. Gap 4: End-of-round scrap vacuum flight (frozen clock, stepped 0.11 s per frame!) ----
  await setCaptureFreeze(true);
  await waitFrames(page, 3);
  const scrapCenter = await page.evaluate(() => {
    const sf = window.SF;
    const st = sf.state;
    const player = st.entities.get(st.playerId);
    const flight = st.render?.scrapClearFlight;
    if (!flight || !player) return { x: 640, y: 360 };
    flight.clear();
    const chips = [];
    for (let i = 0; i < 18; i++) {
      const a = (i / 18) * Math.PI * 2;
      const r = 45 + (i % 3) * 45;
      chips.push({
        entityId: `demo_chip_${i}`,
        x: player.pos.x + Math.cos(a) * r,
        y: 0,
        z: player.pos.z + Math.sin(a) * r,
        rx: 0.3,
        ry: a,
        rz: 0.2,
        scale: 3.0,
      });
    }
    flight.beginWaveClearSweep(st.run?.wave || 1, chips, { x: player.pos.x, y: 0, z: player.pos.z });
    const scr = sf.registry.ctx?.helpers?.worldToScreen?.(player.pos) || { x: 640, y: 360 };
    return { x: Math.round(scr.x), y: Math.round(scr.y) };
  });
  const scrapCells = [];
  const scrapFrames = [];
  for (let f = 0; f < 6; f++) {
    if (f > 0) {
      await page.evaluate((dtS) => {
        const sf = window.SF;
        const st = sf.state;
        const fl = st.render?.scrapClearFlight;
        const player = st.entities.get(st.playerId);
        if (fl && player?.pos) fl.step(dtS, { x: player.pos.x, y: 0, z: player.pos.z }, sf.bus, false);
      }, 0.11);
    }
    await waitFrames(page, 2);
    const snap = await page.evaluate(() => {
      const st = window.SF.state;
      const fl = st.render?.scrapClearFlight;
      const player = st.entities.get(st.playerId);
      const gs = fl ? fl.ghosts() : [];
      const meanDist = gs.length && player
        ? Math.round(gs.reduce((acc, g) => acc + Math.hypot(g.x - player.pos.x, g.z - player.pos.z), 0) / gs.length)
        : 0;
      return {
        activeGhosts: fl ? fl.activeCount() : -1,
        soundsPlayed: fl ? fl.soundsPlayed() : -1,
        batchedChips: st.render?.creditChipInstances?.chips ?? -1,
        meanDistWu: meanDist,
      };
    });
    scrapFrames.push(snap);
    scrapCells.push(cropPng(await page.screenshot(), scrapCenter.x, scrapCenter.y, 540, 320));
  }
  await setCaptureFreeze(false);
  await writeFile(path.join(OUT, '06-scrap-clear-flight-6f.png'), buildGrid(scrapCells, 3));
  report.scrapClearFlight = scrapFrames;
  console.log('[cx-018] scrapClearFlight (6 stepped frames):', JSON.stringify(scrapFrames));

  // ---- 3. Gap 5: Shield break photograph (pointer parked clear of tooltips) ----
  await page.mouse.move(640, 120);
  await page.evaluate(() => {
    const sf = window.SF;
    const st = sf.state;
    const player = st.entities.get(st.playerId);
    sf.bus.emit('shieldDown', { combatantId: st.playerId });
    sf.bus.emit('combat:damage', {
      attackerId: 9999,
      targetId: st.playerId,
      isPlayer: true,
      brokeShield: true,
      shieldDamage: 100,
      amount: 100,
      pos: player?.pos || { x: 0, z: 0 },
    });
    if (typeof sf.bus.flushPresentation === 'function') sf.bus.flushPresentation();
  });
  await waitFrames(page, 4);
  const shieldDom = await page.evaluate(() => {
    const hud = document.getElementById('hud');
    const blowout = !!hud?.classList?.contains('sf-hud--blowout');
    const visibleMatches = [];
    const allAlerts = [];
    for (const el of document.querySelectorAll('body *')) {
      if (el.tagName === 'SCRIPT' || el.tagName === 'STYLE') continue;
      if (el.children.length > 0) continue;
      const t = (el.textContent || '').trim();
      if (!t) continue;
      const cs = getComputedStyle(el);
      const vis = cs.display !== 'none' && cs.visibility !== 'hidden' && Number(cs.opacity) > 0.05;
      if (el.className && typeof el.className === 'string' && el.className.includes('sf-alert') && vis) {
        allAlerts.push(t);
      }
      if (/SHIELDS?\s+DOWN/i.test(t) && vis) {
        visibleMatches.push({ tag: el.tagName, id: el.id || '', cls: el.className, text: t });
      }
    }
    return { blowout, visibleShieldsDownCount: visibleMatches.length, visibleMatches, allAlerts };
  });
  await writeFile(path.join(OUT, '07-shields-down-once.png'), await page.screenshot());
  report.shieldsDown = shieldDom;
  console.log('[cx-018] shieldsDown:', JSON.stringify(shieldDom));

  // ---- 4. Gap 6: Matched live Round 8 frame times (heavy-fight pace OFF vs ON) + busy strip ----
  report.gap6LiveRound8Off = await measureRound8Frames(page, false);
  console.log('[cx-018] round-8 pace OFF:', JSON.stringify(report.gap6LiveRound8Off));
  report.gap6LiveRound8On = await measureRound8Frames(page, true);
  console.log('[cx-018] round-8 pace ON:', JSON.stringify(report.gap6LiveRound8On));

  const paceStripCells = [];
  for (let f = 0; f < 6; f++) {
    await waitFrames(page, 8);
    paceStripCells.push(downscalePng(await page.screenshot(), 480, 270));
  }
  await writeFile(path.join(OUT, '08-combat-pace-busy-6f.png'), buildGrid(paceStripCells, 3));

  await writeFile(path.join(OUT, 'report.json'), `${JSON.stringify(report, null, 2)}\n`);
  console.log('[cx-018] wrote report.json');
} finally {
  await browser.close().catch(() => {});
  await ownedServer.close().catch(() => {});
}
