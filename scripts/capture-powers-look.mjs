#!/usr/bin/env node
// POWERS-LOOK-1 visual verification capture: boots a real Swarm Foundry run at 1920x1080,
// positions near live rocks and enemies, casts each of the five powers (Pull, Shove, Pin, Bomb,
// Plow) through the real input + sim + VFX pipeline, freezes sim via window.SF.timeEffects during
// PNG encoding so every beat lands at the exact millisecond (zero screenshot-encode drift), and
// captures anticipation / release / afterglow frames for visual inspection and contact sheets.
//
// Usage (ALWAYS under game-lock):
//   node scripts/fleet/game-lock.mjs run -- node scripts/capture-powers-look.mjs --tag=before
//   node scripts/fleet/game-lock.mjs run -- node scripts/capture-powers-look.mjs --tag=after --powers=shove
//   node scripts/fleet/game-lock.mjs run -- node scripts/capture-powers-look.mjs --tag=after-low --preset=low
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { requireGameLock } from './lib/gameLockOwnership.mjs';
import { loadPlaywright } from './lib/load-playwright.mjs';
import { launchChromium } from './player-truth/browser.mjs';
import { quietLaunchOptions } from './lib/quietLaunch.mjs';
import { startBenchServer } from './lib/benchServer.mjs';
import { bootToMenu, waitBootOverlayGone } from './player-truth/routes.mjs';
import { waitForPageCondition } from './lib/playwrightCspPolling.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const argv = Object.fromEntries(process.argv.slice(2).map((a) => {
  const m = a.match(/^--([^=]+)(?:=(.*))?$/);
  return m ? [m[1], m[2] ?? true] : [a, true];
}));

const TAG = String(argv.tag || 'capture').replace(/[^a-z0-9._-]+/gi, '-');
const WIDTH = Math.max(1280, Number(argv.width) || 1920);
const HEIGHT = Math.max(720, Number(argv.height) || 1080);
const PRESET = argv.preset ? String(argv.preset) : null;
const ALL_POWERS = ['pull', 'shove', 'pin', 'bomb', 'plow'];
const POWERS = argv.powers
  ? String(argv.powers).split(',').map((s) => s.trim().toLowerCase()).filter((p) => ALL_POWERS.includes(p))
  : ALL_POWERS;
const OUT = path.resolve(ROOT, String(argv.out || path.join('.devshots', 'powers-look', TAG)));
mkdirSync(OUT, { recursive: true });

requireGameLock('node scripts/fleet/game-lock.mjs run -- node scripts/capture-powers-look.mjs');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (msg) => console.log(`[powers-look:${TAG}] ${msg}`);
const step = (name, ok, detail) => log(`${ok ? 'ok ' : 'XX '} ${name} — ${detail}`);

async function dismissModals(page) {
  const dismissed = await page.evaluate(() => {
    const top = window.SF?.ctx?.screenManager?.top?.() ?? null;
    if (!top) return null;
    const btns = [...document.querySelectorAll('#screens button, #screens [role="button"], .modal button')]
      .filter((x) => x.offsetParent !== null && !x.disabled);
    const later = btns.find((x) => /Later|Close|Resume|Continue|Skip/i.test(String(x.textContent || '')));
    if (later) { later.click(); return `clicked:${String(later.textContent || '').trim()}`; }
    // Fallback: pick first option if it's an unavoidable modal
    if (btns[0]) { btns[0].click(); return `clicked-first:${String(btns[0].textContent || '').trim()}`; }
    return `top:${top}`;
  }).catch(() => null);
  if (dismissed) {
    log(`dismissed modal -> ${dismissed}`);
    await sleep(120);
  }
}

async function freezeSim(page) {
  await page.evaluate(async () => {
    window.SF?.timeEffects?.set?.('powers-look-capture', { scale: 0 });
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  });
}

async function unfreezeSim(page) {
  await page.evaluate(async () => {
    window.SF?.timeEffects?.clear?.('powers-look-capture');
    await new Promise((r) => requestAnimationFrame(r));
  });
}

async function waitSimMs(page, ms) {
  await dismissModals(page);
  await page.evaluate(async (targetMs) => {
    const startSim = Number(window.SF?.state?.simTime) || 0;
    const t0 = performance.now();
    const targetS = targetMs / 1000;
    const maxWallMs = Math.max(targetMs * 4, targetMs + 1600);
    await new Promise((resolve) => {
      function tick() {
        const curSim = Number(window.SF?.state?.simTime) || 0;
        if ((curSim - startSim) >= targetS || (performance.now() - t0) >= maxWallMs) {
          requestAnimationFrame(() => resolve());
          return;
        }
        requestAnimationFrame(tick);
      }
      requestAnimationFrame(tick);
    });
  }, ms);
  await dismissModals(page);
}

async function waitFrames(page, n = 2) {
  await page.evaluate(async (count) => {
    for (let i = 0; i < count; i++) {
      await new Promise((r) => requestAnimationFrame(r));
    }
  }, n);
}

async function waitForBusEvent(page, names, timeoutMs = 4500) {
  return page.evaluate(({ names: wanted, timeoutMs: limit }) => {
    const logArr = window.__PL_EVENTS__ || [];
    const startIdx = window.__PL_EVENT_CURSOR__ || 0;
    const t0 = performance.now();
    return new Promise((resolve) => {
      function check() {
        for (let i = startIdx; i < logArr.length; i++) {
          const ev = logArr[i];
          if (wanted.includes(ev.name)) {
            window.__PL_EVENT_CURSOR__ = i + 1;
            resolve(ev);
            return;
          }
        }
        if (performance.now() - t0 >= limit) {
          window.__PL_EVENT_CURSOR__ = logArr.length;
          resolve(null);
          return;
        }
        requestAnimationFrame(check);
      }
      check();
    });
  }, { names, timeoutMs });
}

async function markEventCursor(page) {
  await page.evaluate(() => {
    window.__PL_EVENT_CURSOR__ = (window.__PL_EVENTS__ || []).length;
  });
}

async function readSceneSnapshot(page) {
  return page.evaluate(() => {
    const S = window.SF?.state;
    const helpers = window.SF?.helpers || window.SF?.ctx?.helpers;
    const me = S?.entities?.get?.(S.playerId);
    const reg = window.SF?.registry;
    let vfx = reg?.get?.('vfx') || window.SF?.ctx?.vfx || null;
    if (!vfx && reg && Array.isArray(reg.systems)) {
      vfx = reg.systems.find((sys) => sys && (sys._powerFx || sys._lights)) || null;
    }
    const r = S?.render?.renderer;
    const project = (pos) => {
      if (!pos) return null;
      try {
        const p = helpers?.worldToScreen?.({ x: pos.x, y: 0, z: pos.z });
        if (p && Number.isFinite(p.x) && Number.isFinite(p.y) && p.behind !== true) {
          return { x: p.x, y: p.y, onScreen: p.x > 70 && p.x < innerWidth - 70 && p.y > 70 && p.y < innerHeight - 70 };
        }
      } catch { /* ignore */ }
      return null;
    };
    const rocks = [];
    const hostiles = [];
    if (me?.pos && S?.entities) {
      for (const e of S.entities.values()) {
        if (!e || e.alive === false || !e.pos || e.id === S.playerId) continue;
        const d = Math.hypot(e.pos.x - me.pos.x, e.pos.z - me.pos.z);
        if (d > 650) continue;
        const scr = project(e.pos);
        if (e.type === 'asteroid' || e.type === 'wreck' || e.type === 'debris') {
          const mass = Number(e.physicsBody?.mass || e.mass || 0);
          rocks.push({
            id: e.id, type: e.type, d: Math.round(d), r: Math.round(e.radius || 8),
            mass: Math.round(mass), capturable: (e.radius || 8) <= 21 && (mass <= 2500),
            x: e.pos.x, z: e.pos.z, scr,
          });
        } else if (e.type === 'ship' || e.type === 'drone') {
          if (e.team !== me.team && e.team !== 0 && e.team !== 2) {
            hostiles.push({ id: e.id, type: e.type, d: Math.round(d), r: Math.round(e.radius || 8), x: e.pos.x, z: e.pos.z, scr });
          }
        }
      }
    }
    rocks.sort((a, b) => a.d - b.d);
    hostiles.sort((a, b) => a.d - b.d);
    const lightsActive = Array.isArray(vfx?._lights)
      ? vfx._lights.filter((l) => l && l.active && (l.intensity > 0.05 || l.obj?.intensity > 0.05)).length
      : null;
    const kit = vfx?._powerFx ? vfx._powerFx.inspect() : null;
    const fields = Array.isArray(S?.fields?.active)
      ? S.fields.active.map((f) => ({ id: f.id, kind: f.kind, radius: Math.round(f.radius || 0) }))
      : [];
    const plowHeld = Array.isArray(S?.fields?.plow?.held) ? S.fields.plow.held.length : 0;
    const stakes = Array.isArray(S?.massSeedStakes?.list) ? S.massSeedStakes.list.length : 0;
    const charges = Number(S?.player?.cargo?.items?.cmdty_impulse_charge) || 0;
    const forceSheetsCompiled = Array.isArray(r?.info?.programs)
      ? r.info.programs.some((p) => p && String(p.name || '').includes('SF_Kit_ForceSheets'))
      : null;
    return {
      simTime: +(Number(S?.simTime) || 0).toFixed(3),
      arenaId: S?.run?.arenaId || null,
      wave: S?.run?.wave || null,
      modal: window.SF?.ctx?.screenManager?.top?.() ?? null,
      player: me?.pos ? { x: Math.round(me.pos.x), z: Math.round(me.pos.z), rot: +(me.rot || 0).toFixed(2) } : null,
      rocks: rocks.slice(0, 14),
      hostiles: hostiles.slice(0, 10),
      fields,
      plowHeld,
      stakes,
      charges,
      lightsActive,
      kit,
      programs: r?.info?.programs?.length ?? null,
      forceSheetsCompiled,
    };
  });
}

async function moveCursor(page, x, y, steps = 2) {
  const cx = Math.max(80, Math.min(WIDTH - 80, Math.round(x)));
  const cy = Math.max(80, Math.min(HEIGHT - 80, Math.round(y)));
  await page.mouse.move(cx, cy, { steps });
  return { x: cx, y: cy };
}

async function approachTarget(page, kind = 'cluster', maxMs = 2400) {
  await dismissModals(page);
  const t0 = Date.now();
  await page.keyboard.down('KeyW');
  try {
    while (Date.now() - t0 < maxMs) {
      await dismissModals(page);
      const snap = await readSceneSnapshot(page);
      let target = null;
      if (kind === 'capturable_rock') {
        target = snap.rocks.find((r) => r.capturable && r.scr?.onScreen && r.d > 40 && r.d < 340)
          || snap.rocks.find((r) => r.capturable)
          || snap.rocks.find((r) => r.scr?.onScreen && r.d > 40 && r.d < 260)
          || snap.rocks[0];
      } else if (kind === 'rock') {
        target = snap.rocks.find((r) => r.scr?.onScreen && r.d > 45 && r.d < 260) || snap.rocks[0];
      } else if (kind === 'hostile') {
        target = snap.hostiles.find((h) => h.scr?.onScreen && h.d > 55 && h.d < 280) || snap.hostiles[0];
      } else {
        target = snap.rocks.find((r) => r.scr?.onScreen && r.d > 35 && r.d < 160)
          || snap.hostiles.find((h) => h.scr?.onScreen && h.d > 35 && h.d < 160)
          || snap.rocks[0] || snap.hostiles[0];
      }
      if (!target) { await sleep(100); continue; }
      if (target.scr) await moveCursor(page, target.scr.x, target.scr.y, 1);
      if (target.scr?.onScreen && target.d <= 145) break;
      await sleep(80);
    }
  } finally {
    await page.keyboard.up('KeyW');
  }
  await sleep(60);
}

async function tapKey(page, code, holdMs = 45) {
  await page.keyboard.down(code);
  await sleep(holdMs);
  await page.keyboard.up(code);
}

async function snapshotProgramIds(page) {
  return page.evaluate(() => {
    const r = window.SF?.state?.render?.renderer;
    const progs = Array.isArray(r?.info?.programs) ? r.info.programs : [];
    return {
      count: progs.length,
      ids: progs.map((p) => p.id),
      refusals: r?.__sfCompileRefusalCount | 0,
      fallbacks: r?.__sfCompileFallbacks | 0,
    };
  });
}

async function diffProgramsSince(page, beforeIds) {
  return page.evaluate((seenList) => {
    const S = window.SF?.state;
    const r = S?.render?.renderer;
    const progs = Array.isArray(r?.info?.programs) ? r.info.programs : [];
    const seen = new Set(seenList || []);
    const fresh = progs.filter((p) => !seen.has(p.id));
    const freshSet = new Set(fresh);
    const owners = [];
    if (fresh.length && S?.render?.scene) {
      const scene = S.render.scene;
      scene.traverse((o) => {
        if (owners.length >= 40 || !o.material) return;
        for (const m of (Array.isArray(o.material) ? o.material : [o.material])) {
          let rec = null;
          try { rec = r.properties.get(m); } catch { continue; }
          if (!rec) continue;
          let hit = rec.currentProgram && freshSet.has(rec.currentProgram) ? rec.currentProgram : null;
          if (!hit && rec.programs && rec.programs.values) {
            for (const v of rec.programs.values()) if (freshSet.has(v)) { hit = v; break; }
          }
          if (!hit) continue;
          let root = o;
          while (root.parent && root.parent !== scene) root = root.parent;
          owners.push({
            programId: hit.id,
            object: String(o.name || o.type).slice(0, 48),
            root: String(root.name || root.type).slice(0, 60),
            material: String(m.name || m.type).slice(0, 48),
          });
          break;
        }
      });
    }
    return {
      countAfter: progs.length,
      newCount: fresh.length,
      newNames: fresh.map((p) => `${String(p.name || '')}|${String(p.cacheKey || '').slice(0, 60)}`),
      owners,
      refusals: r?.__sfCompileRefusalCount | 0,
      fallbacks: r?.__sfCompileFallbacks | 0,
    };
  }, beforeIds);
}

async function captureFrame(page, report, power, beat, extra = {}) {
  await dismissModals(page);
  await freezeSim(page);
  const filename = `${power}-${beat}.png`;
  const filepath = path.join(OUT, filename);
  let snap;
  try {
    await page.screenshot({ path: filepath, timeout: 15000 });
    snap = await readSceneSnapshot(page);
  } finally {
    await unfreezeSim(page);
  }
  const row = {
    power, beat, file: filepath, simTime: snap.simTime,
    programs: snap.programs, forceSheetsCompiled: snap.forceSheetsCompiled,
    lightsActive: snap.lightsActive,
    fields: snap.fields, plowHeld: snap.plowHeld, stakes: snap.stakes,
    rocksNear: snap.rocks.filter((r) => r.d < 260).length,
    hostilesNear: snap.hostiles.filter((h) => h.d < 260).length,
    kit: snap.kit,
    ...extra,
  };
  report.frames.push(row);
  const sheetsInfo = snap.kit && snap.kit.sheetSlots != null ? ` sheets=${snap.kit.sheetSlots}(sust=${snap.kit.sustainedSheets ?? 0})` : '';
  log(`shot ${filename} · sim=${snap.simTime}s progs=${snap.programs} lights=${snap.lightsActive}${sheetsInfo} rocks=${row.rocksNear} hostiles=${row.hostilesNear} plowHeld=${snap.plowHeld} stakes=${snap.stakes}`);
  return row;
}

const server = await startBenchServer();
let browser = null;
const report = {
  tag: TAG, width: WIDTH, height: HEIGHT, preset: PRESET || 'default',
  powers: POWERS, startedAt: new Date().toISOString(),
  arenaId: null, programsBeforeCasts: null, programsAfterCasts: null,
  forceSheetsCompiledBeforeCasts: null,
  perPowerCompileLinks: {},
  errors: [], frames: [],
};

try {
  const { chromium } = await loadPlaywright();
  const launchOpts = quietLaunchOptions({
    headless: false,
    args: ['--use-gl=angle', `--window-size=${WIDTH},${HEIGHT}`],
  });
  ({ browser } = await launchChromium(chromium, launchOpts));
  const context = await browser.newContext({ viewport: { width: WIDTH, height: HEIGHT }, deviceScaleFactor: 1 });
  const page = await context.newPage();
  page.on('pageerror', (e) => {
    const msg = String(e && e.message || e).slice(0, 300);
    report.errors.push(msg);
    log(`PAGEERROR: ${msg}`);
  });

  await bootToMenu(page, server.baseUrl, step);
  const swarmBtn = await page.evaluate(() => {
    const b = document.querySelector('[data-screen="mainMenu"] [data-action="swarm"], #screens [data-action="swarm"]');
    if (!b) return null;
    b.click();
    return String(b.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 60);
  });
  step('swarm-door', !!swarmBtn, swarmBtn ? `clicked "${swarmBtn}"` : 'no [data-action="swarm"] found');
  const deadline = Date.now() + 240_000;
  let launched = false;
  let lastDiag = 0;
  while (Date.now() < deadline) {
    const st = await page.evaluate(() => {
      const S = window.SF?.state;
      const top = window.SF?.ctx?.screenManager?.top?.() ?? null;
      const buttons = [...document.querySelectorAll('#screens button, #screens [role="button"]')]
        .filter((x) => x.offsetParent !== null && !x.disabled)
        .map((x) => String(x.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 40));
      return { mode: S?.mode ?? null, phase: S?.run?.phase ?? null, top, buttons };
    }).catch(() => null);
    if (st && st.mode === 'flight' && st.phase === 'active') break;
    if (!launched && st && st.buttons.length) {
      const clicked = await page.evaluate(() => {
        const all = [...document.querySelectorAll('#screens button, #screens [role="button"]')]
          .filter((x) => x.offsetParent !== null && !x.disabled);
        const btn = all.find((x) => {
          const txt = String(x.textContent || '').replace(/\s+/g, ' ').trim();
          return x.getAttribute('data-action') === 'launch' || /^Launch\b/i.test(txt) || /^(Start run|Begin|Play)\b/i.test(txt);
        });
        if (!btn) return null;
        btn.click();
        return String(btn.textContent || '').replace(/\s+/g, ' ').trim();
      }).catch(() => null);
      if (clicked) { launched = true; step('swarm-launch', true, `clicked "${clicked}"`); }
    }
    if (Date.now() - lastDiag > 5000) {
      lastDiag = Date.now();
      log(`waiting for flight... ${JSON.stringify(st)}`);
    }
    await sleep(250);
  }
  await waitForPageCondition(
    page,
    () => window.SF?.state?.mode === 'flight' && window.SF?.state?.run?.phase === 'active',
    null,
    { timeout: 60_000 },
  );
  await waitBootOverlayGone(page, 60_000).catch(() => {});
  await sleep(900);

  // Install bus event watcher, invulnerability heartbeat, and optional video preset.
  await page.evaluate((preset) => {
    const S = window.SF.state;
    const bus = window.SF.bus;
    if (preset) {
      S.settings = S.settings || {};
      S.settings.video = S.settings.video || {};
      S.settings.video.qualityPreset = preset;
      if (preset === 'low') S.settings.video.particleQuality = 'low';
    }
    window.__PL_EVENTS__ = [];
    window.__PL_EVENT_CURSOR__ = 0;
    const WATCH = [
      'fields:deployed', 'fields:ended', 'fields:plowCaptured', 'fields:plowLaunched',
      'massSeed:deployed', 'massSeed:locking', 'massSeed:locked',
      'massSeed:stakeCast', 'massSeed:staked', 'massSeed:stakeReleased',
      'charge:thrown', 'charge:stuck', 'charge:armed', 'charge:detonated',
    ];
    for (const name of WATCH) {
      bus.on(name, (payload) => {
        window.__PL_EVENTS__.push({ name, simTime: Number(S.simTime) || 0, wall: performance.now(), payload });
      });
    }
    bus.emit('debug:invulnerable', { on: true, probe: true });
    window.__PL_INVULN__ = setInterval(() => {
      try { bus.emit('debug:invulnerable', { on: true, probe: true }); } catch { /* ignore */ }
    }, 900);
  }, PRESET);

  // Settle initial frame and log program count baseline (proving zero mid-fight shader links).
  await waitSimMs(page, 450);
  const initSnap = await readSceneSnapshot(page);
  report.arenaId = initSnap.arenaId;
  report.programsBeforeCasts = initSnap.programs;
  report.forceSheetsCompiledBeforeCasts = initSnap.forceSheetsCompiled;
  log(`ready in arena=${initSnap.arenaId} wave=${initSnap.wave} programs=${initSnap.programs} forceSheetsPre=${initSnap.forceSheetsCompiled} rocks=${initSnap.rocks.length} hostiles=${initSnap.hostiles.length} charges=${initSnap.charges}`);

  for (const power of POWERS) {
    await dismissModals(page);
    log(`--- capturing ${power.toUpperCase()} ---`);
    const progsBefore = await snapshotProgramIds(page);
    if (power === 'pull') {
      await approachTarget(page, 'cluster', 2000);
      const snap = await readSceneSnapshot(page);
      const aimObj = snap.rocks.find((r) => r.scr?.onScreen && r.d > 80 && r.d < 240)
        || snap.hostiles.find((h) => h.scr?.onScreen && h.d > 80 && h.d < 240)
        || snap.rocks[0] || snap.hostiles[0];
      if (aimObj?.scr) await moveCursor(page, aimObj.scr.x, aimObj.scr.y, 1);
      else await moveCursor(page, WIDTH * 0.62, HEIGHT * 0.45, 1);
      await waitFrames(page, 2);
      await markEventCursor(page);
      await tapKey(page, 'Digit1');
      const ev = await waitForBusEvent(page, ['fields:deployed'], 3000);
      await waitSimMs(page, 45);
      await captureFrame(page, report, 'pull', 'anticipation', { event: ev?.name || null });
      await waitSimMs(page, 380);
      await captureFrame(page, report, 'pull', 'release');
      // Pull lasts ~3.2 s in Swarm (1.2 s yank + 2.0 s hold); wait for fields:ended to capture true implosion afterglow.
      const endEv = await waitForBusEvent(page, ['fields:ended'], 4200);
      await waitSimMs(page, endEv ? 110 : 180);
      await captureFrame(page, report, 'pull', 'afterglow', { event: endEv?.name || null });
      await waitSimMs(page, 300);
    } else if (power === 'shove') {
      await approachTarget(page, 'cluster', 2200);
      await dismissModals(page);
      await waitFrames(page, 2);
      await markEventCursor(page);
      await tapKey(page, 'Digit2');
      const ev = await waitForBusEvent(page, ['fields:deployed'], 3000);
      await captureFrame(page, report, 'shove', 'anticipation', { event: ev?.name || null });
      await waitSimMs(page, 75);
      await captureFrame(page, report, 'shove', 'release');
      await waitSimMs(page, 500);
      await captureFrame(page, report, 'shove', 'afterglow');
      await waitSimMs(page, 250);
    } else if (power === 'pin') {
      await approachTarget(page, 'hostile', 2000);
      await dismissModals(page);
      const snap = await readSceneSnapshot(page);
      // Prefer an open-center asteroid (won't explode mid-hold) or hostile away from bottom HUD tooltips.
      const inCenter = (o) => o.scr?.onScreen && o.scr.x > 260 && o.scr.x < WIDTH - 360 && o.scr.y > 140 && o.scr.y < HEIGHT - 280;
      const aimObj = snap.rocks.find((r) => inCenter(r) && r.d > 105 && r.d < 300)
        || snap.hostiles.find((h) => inCenter(h) && h.d > 105 && h.d < 300)
        || snap.rocks.find((r) => r.scr?.onScreen && r.d > 85 && r.d < 300)
        || snap.hostiles.find((h) => h.scr?.onScreen && h.d > 85 && h.d < 300)
        || snap.rocks[0] || snap.hostiles[0];
      if (aimObj?.scr) await moveCursor(page, aimObj.scr.x, aimObj.scr.y, 1);
      else await moveCursor(page, WIDTH * 0.64, HEIGHT * 0.46, 1);
      await waitFrames(page, 1);
      await markEventCursor(page);
      await tapKey(page, 'Digit3');
      const ev = await waitForBusEvent(page, ['massSeed:stakeCast', 'massSeed:deployed'], 3000);
      await captureFrame(page, report, 'pin', 'anticipation', { event: ev?.name || null });
      const landEv = await waitForBusEvent(page, ['massSeed:staked', 'massSeed:locking', 'massSeed:locked'], 2500);
      await waitSimMs(page, 20);
      await captureFrame(page, report, 'pin', 'release', { event: landEv?.name || null });
      await waitSimMs(page, 550);
      await captureFrame(page, report, 'pin', 'afterglow');
      await waitSimMs(page, 250);
    } else if (power === 'bomb') {
      await approachTarget(page, 'rock', 2200);
      await dismissModals(page);
      const snap = await readSceneSnapshot(page);
      const inCenterB = (o) => o.scr?.onScreen && o.scr.x > 280 && o.scr.x < WIDTH - 380 && o.scr.y > 150 && o.scr.y < HEIGHT - 280;
      const aimObj = snap.rocks.find((r) => inCenterB(r) && r.r >= 10 && r.d > 45 && r.d < 195)
        || snap.rocks.find((r) => inCenterB(r) && r.d > 45 && r.d < 210)
        || snap.rocks.find((r) => r.scr?.onScreen && r.r >= 10 && r.d > 45 && r.d < 195)
        || snap.hostiles.find((h) => inCenterB(h) && h.d > 55 && h.d < 200)
        || snap.rocks[0];
      if (aimObj?.scr) await moveCursor(page, aimObj.scr.x, aimObj.scr.y, 1);
      else await moveCursor(page, WIDTH * 0.62, HEIGHT * 0.48, 1);
      await waitFrames(page, 1);
      await markEventCursor(page);
      await tapKey(page, 'Digit4');
      await waitForBusEvent(page, ['charge:thrown'], 2500);
      const armedEv = await waitForBusEvent(page, ['charge:armed', 'charge:stuck'], 1600);
      // Wait for armed blink lamp to brighten visibly on the stuck surface.
      await waitSimMs(page, 220);
      await captureFrame(page, report, 'bomb', 'anticipation', { event: armedEv?.name || 'charge:thrown' });
      await markEventCursor(page);
      await tapKey(page, 'Digit4');
      let detEv = await waitForBusEvent(page, ['charge:detonated'], 1000);
      if (!detEv) {
        await waitSimMs(page, 250);
        await tapKey(page, 'Digit4');
        detEv = await waitForBusEvent(page, ['charge:detonated'], 900);
      }
      if (!detEv) {
        await page.evaluate(() => {
          const S = window.SF.state;
          const me = S.entities.get(S.playerId);
          const pos = { x: me.pos.x + Math.cos(me.rot || 0) * 95, z: me.pos.z + Math.sin(me.rot || 0) * 95 };
          window.SF.bus.emit('charge:detonated', { pos, radius: 84, ownerId: S.playerId, hits: [], shoves: [] });
        });
        detEv = { name: 'charge:detonated(fallback)' };
      }
      await captureFrame(page, report, 'bomb', 'release', { event: detEv?.name || null });
      await waitSimMs(page, 620);
      await captureFrame(page, report, 'bomb', 'afterglow');
      await waitSimMs(page, 250);
    } else if (power === 'plow') {
      await approachTarget(page, 'capturable_rock', 2600);
      await dismissModals(page);
      const snap = await readSceneSnapshot(page);
      const aimObj = snap.rocks.find((r) => r.capturable && r.scr?.onScreen && r.d > 40 && r.d < 300)
        || snap.rocks.find((r) => r.scr?.onScreen && r.d > 40 && r.d < 280)
        || snap.rocks[0];
      if (aimObj?.scr) await moveCursor(page, aimObj.scr.x, aimObj.scr.y, 1);
      await waitFrames(page, 2);
      await markEventCursor(page);
      await tapKey(page, 'Digit5');
      const openEv = await waitForBusEvent(page, ['fields:deployed'], 2500);
      await waitSimMs(page, 50);
      await captureFrame(page, report, 'plow', 'anticipation', { event: openEv?.name || null });
      // Actively steer through capturable rocks so plowHeld >= 1 when we snap plow-release.png!
      await page.keyboard.down('KeyW');
      const chaseStart = Date.now();
      let caught = false;
      try {
        while (Date.now() - chaseStart < 3400) {
          await dismissModals(page);
          const cur = await readSceneSnapshot(page);
          if (cur.plowHeld >= 2 || (cur.plowHeld >= 1 && Date.now() - chaseStart > 1200)) {
            caught = true;
            break;
          }
          const nextRock = cur.rocks.find((r) => r.capturable && r.scr?.onScreen && r.d > 30 && r.d < 360)
            || cur.rocks.find((r) => r.scr?.onScreen && r.d > 30 && r.d < 320);
          if (nextRock?.scr) await moveCursor(page, nextRock.scr.x, nextRock.scr.y, 1);
          await sleep(85);
        }
      } finally {
        await captureFrame(page, report, 'plow', 'release', { caught });
        await page.keyboard.up('KeyW');
      }
      await markEventCursor(page);
      await tapKey(page, 'Digit5');
      const launchEv = await waitForBusEvent(page, ['fields:plowLaunched'], 650);
      await waitSimMs(page, launchEv ? 160 : 220);
      await captureFrame(page, report, 'plow', 'afterglow', { event: launchEv?.name || 'plow:close' });
    }
    const progsDiff = await diffProgramsSince(page, progsBefore.ids);
    const powerOwnedNew = progsDiff.owners.filter((o) => /SF_Kit_|PowerFx|Action|ForceSheet|SparkField|ShockShell|MassSeed|Charge|FieldEmitter/i.test(`${o.root} ${o.object} ${o.material}`));
    report.perPowerCompileLinks[power] = {
      countBefore: progsBefore.count,
      countAfter: progsDiff.countAfter,
      newTotal: progsDiff.newCount,
      powerOwnedNewCount: powerOwnedNew.length,
      powerOwnedNew,
      allNewOwners: progsDiff.owners,
      newNames: progsDiff.newNames,
      refusalsDelta: progsDiff.refusals - progsBefore.refusals,
      fallbacksDelta: progsDiff.fallbacks - progsBefore.fallbacks,
    };
    log(`compile-check ${power}: progs ${progsBefore.count} -> ${progsDiff.countAfter} (new=${progsDiff.newCount}, powerOwned=${powerOwnedNew.length})`);
  }

  const endSnap = await readSceneSnapshot(page);
  report.programsAfterCasts = endSnap.programs;
  await page.evaluate(() => {
    clearInterval(window.__PL_INVULN__);
    window.SF?.timeEffects?.clear?.('powers-look-capture');
  }).catch(() => {});
  writeFileSync(path.join(OUT, 'report.json'), JSON.stringify(report, null, 2));
  log(`DONE: ${report.frames.length} frames -> ${OUT} (programs ${report.programsBeforeCasts} -> ${report.programsAfterCasts}, forceSheetsPre=${report.forceSheetsCompiledBeforeCasts}, errors=${report.errors.length})`);
} catch (err) {
  console.error(`[powers-look:${TAG}] FAILED:`, err && err.stack ? err.stack : err);
  writeFileSync(path.join(OUT, 'report.json'), JSON.stringify({ ...report, fatal: String(err) }, null, 2));
  process.exitCode = 1;
} finally {
  if (browser) await browser.close().catch(() => {});
  await server.close().catch(() => {});
}
