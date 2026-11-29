#!/usr/bin/env node
// Round-6 worker-picture route measurement probe for RENDER-CORE-0.
//
// Electron enforces a canonical root URL (`http://127.0.0.1:<port>/` with no query string),
// so `?pictureHost=worker` is activated through the engine's isolated `SPACEFACE_BASELINE_SOURCE_MANIFEST`
// 1-file overlay of `src/main.js` (no game source edits).
//
// Usage:
//   node scripts/fleet/game-lock.mjs run -- node scripts/bench/probe-picturehost.mjs \
//     --out=.devshots/director/polish/picturehost-1 --host=worker --start-round=6 --max-min=3

import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const argv = Object.fromEntries(process.argv.slice(2).map((a) => {
  const m = a.match(/^--([^=]+)(?:=(.*))?$/);
  return m ? [m[1], m[2] ?? true] : [a, true];
}));
const HOST = String(argv.host || 'worker');
const START_ROUND = Number(argv['start-round'] || 6);
const MAX_MIN = Number(argv['max-min'] || 3);
const PLAY_S = Number(argv['play-s'] || 75);
const KEEP_RENDER_GRAPH_OFF = argv['owner-render-graph'] === true;
const OUT = path.resolve(ROOT, String(argv.out || '.devshots/director/polish/picturehost-1'));
const WANT = { w: 1536, h: 864, dpr: 1.25 };

mkdirSync(path.join(OUT, 'frames'), { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (s) => console.log(`[picturehost:${HOST}] ${s}`);
const pct = (values, p) => {
  const a = values.filter(Number.isFinite).sort((x, y) => x - y);
  return a.length ? +a[Math.min(a.length - 1, Math.floor(p * (a.length - 1)))].toFixed(2) : null;
};
const git = (...a) => {
  try { return execFileSync('git', a, { cwd: ROOT, encoding: 'utf8', windowsHide: true }).trim(); }
  catch (_) { return ''; }
};

const { requireGameLock } = await import('../lib/gameLockOwnership.mjs');
requireGameLock('node scripts/fleet/game-lock.mjs run -- node scripts/bench/probe-picturehost.mjs');
const { assertIsolatedElectronRootUrl, createIsolatedElectronLaunch } = await import('../lib/electronTestIsolation.mjs');
const { closeOwnedElectronRuntime, createElectronCanonicalUrlTracker, createElectronProcessMonitor } = await import('../lib/alphaLiveBaselineElectronContracts.mjs');
const { loadPlaywright } = await import('../lib/load-playwright.mjs');
const { installCspSafePlaywrightPolling } = await import('../lib/playwrightCspPolling.mjs');
const { installFirstLightPromptHandler, answerFirstRunPrompt, dismissCinematicIntro } = await import('../player-truth/routes.mjs');
const { createHand, HAND_KEYS } = await import('../lib/playHand.mjs');
const require = createRequire(import.meta.url);
const processScheduling = require('../lib/processScheduling.cjs');
const { sourceOverlayDigest } = require('../lib/gameServer.cjs');
const { resolvePlayerSaveDir } = require('../lib/playerSaveStore.cjs');
Object.assign(HAND_KEYS, { KeyF: { key: 'f', vk: 70 }, KeyE: { key: 'e', vk: 69 }, KeyX: { key: 'x', vk: 88 }, Enter: { key: 'Enter', vk: 13 } });

// ------------------------------------------------------------------ 1-file src/main.js overlay
function writePictureHostOverlay(outFile, hostName) {
  const mainPath = path.join(ROOT, 'src', 'main.js');
  const raw = readFileSync(mainPath, 'utf8');
  const needle = "const pictureHost = pictureOptions.get('pictureHost');";
  if (!raw.includes(needle)) {
    throw new Error(`Expected pictureHost declaration not found in src/main.js: ${needle}`);
  }
  const patched = raw.replace(
    needle,
    `const pictureHost = pictureOptions.get('pictureHost') ?? ${JSON.stringify(hostName)};`,
  );
  const bytes = Buffer.from(patched, 'utf8');
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  const entry = {
    path: 'src/main.js',
    bytes: bytes.length,
    sha256,
    contentBase64: bytes.toString('base64'),
  };
  const head = git('rev-parse', '--verify', 'HEAD^{commit}').toLowerCase();
  const manifest = {
    schema: 'spaceface.sourceBaseline.v1',
    workingTree: true,
    sourceCommit: head,
    sourceOverlayDigest: sourceOverlayDigest([entry]),
    files: [entry],
  };
  writeFileSync(outFile, JSON.stringify(manifest, null, 2));
  return { outFile, head, sha256, bytes: bytes.length, digest: manifest.sourceOverlayDigest };
}

function readOwnerSettings() {
  try {
    const file = path.join(resolvePlayerSaveDir(process.env), 'sf.settings.profile.v1.json');
    const text = readFileSync(file, 'utf8');
    return { file, text, parsed: JSON.parse(text) };
  } catch (_) {
    return null;
  }
}

const ownerSettings = readOwnerSettings();
const overlayInfo = writePictureHostOverlay(path.join(OUT, 'worker-overlay.json'), HOST);
log(`overlay written (${overlayInfo.bytes} B, digest ${overlayInfo.digest.slice(0, 12)})`);

// Keep every owner setting identical to the Low-tier baseline, flipping ONLY qualityMode='manual'
// and renderGraph=true unless --owner-render-graph is explicitly passed, because both
// src/main.js:960 and src/render/ordinaryFlightPicture.js:203 gate worker-picture on renderGraph===true.
function buildEffectiveSettings(owner) {
  const base = owner?.parsed ? structuredClone(owner.parsed) : { schemaVersion: 1, settings: { video: {} } };
  const container = base.settings && typeof base.settings === 'object' ? base.settings : base;
  container.video = container.video && typeof container.video === 'object' ? container.video : {};
  const ownerVideo = {
    qualityMode: container.video.qualityMode ?? null,
    qualityPreset: container.video.qualityPreset ?? null,
    renderGraph: container.video.renderGraph ?? null,
    shadows: container.video.shadows ?? null,
    bloom: container.video.bloom ?? null,
    nocturne: container.video.nocturne ?? null,
    frameCap: container.video.frameCap ?? null,
  };
  if (!KEEP_RENDER_GRAPH_OFF) {
    // Match Low preset on Intel iGPU (no shadows, bloom on, nocturne on, 30 cap, native 1.0 scale)
    // while enabling renderGraph so the worker-picture host is actually permitted to stage.
    container.video.qualityMode = 'manual';
    container.video.qualityPreset = 'low';
    container.video.renderGraph = true;
    container.video.shadows = false;
    container.video.nocturneShadows = false;
    container.video.bloom = true;
    container.video.nocturne = true;
    container.video.nocturneAtmosphere = true;
    container.video.renderScale = 1;
    container.video.dynamicResolution = false;
    container.video.particleQuality = 'medium';
    container.video.frameCap = 30;
    container.video.postFx = true;
  }
  return { ownerVideo, text: JSON.stringify(base) };
}

const effectiveSettings = buildEffectiveSettings(ownerSettings);

const baseEnv = {
  ...process.env,
  SPACEFACE_BASELINE_SOURCE_MANIFEST: overlayInfo.outFile,
  SPACEFACE_EVIDENCE_SHOW_INACTIVE: '1',
  SPACEFACE_EVIDENCE_ALLOW_BACKGROUND_EXECUTION: '1',
  SPACEFACE_EVIDENCE_CONTENT_SIZE: `${WANT.w}x${WANT.h}`,
};
const iso = createIsolatedElectronLaunch({ root: ROOT, taskId: `picturehost-${HOST}`, timeout: 180_000, baseEnv });

const report = {
  schema: 'spaceface.pictureHostProbe.v1',
  host: HOST,
  startRound: START_ROUND,
  keepOwnerRenderGraphOff: KEEP_RENDER_GRAPH_OFF,
  ownerSavedVideo: effectiveSettings.ownerVideo,
  startedAt: new Date().toISOString(),
  commit: git('rev-parse', '--short=10', 'HEAD'),
  overlay: { digest: overlayInfo.digest, bytes: overlayInfo.bytes },
  times: {},
  marks: [],
  notes: [],
  errors: [],
  consoleWarnings: [],
  frames: [],
  obs: [],
  scheduling: [],
};

let app = null; let page = null; let cdp = null; let hand = null; let ownedRuntime = null;
let pageClockOffset = 0;
const toPage = (dateMs) => dateMs + pageClockOffset;
const mark = (name, extra = {}) => {
  const m = { name, at: Date.now(), ...extra };
  report.marks.push(m);
  log(`mark ${name} ${JSON.stringify(extra)}`);
  return m.at;
};

let shotN = 0;
async function shot(label, extra = {}) {
  const file = `${String(shotN++).padStart(3, '0')}-${label.replace(/[^a-z0-9]+/gi, '-').slice(0, 40)}.png`;
  const a = Date.now();
  const png = await Promise.race([
    app.evaluate(async ({ BrowserWindow }) => {
      const img = await BrowserWindow.getAllWindows()[0].webContents.capturePage();
      return img.toPNG().toString('base64');
    }),
    sleep(8000).then(() => null),
  ]).catch(() => null);
  const b = Date.now();
  if (png) writeFileSync(path.join(OUT, 'frames', file), Buffer.from(png, 'base64'));
  else { report.notes.push(`screenshot ${label} failed or >8s`); return null; }
  report.obs.push({ kind: 'screenshot', from: toPage(a), to: toPage(b) });
  report.frames.push({ file, label, at: a, ms: b - a, ...extra });
  return file;
}

const gamePids = async () => app.evaluate(({ app: a }) => [
  { pid: process.pid, type: 'Browser' },
  ...a.getAppMetrics().map((m) => ({ pid: m.pid, type: m.type, cpu: m.cpu?.percentCPUUsage ?? 0 })),
]).catch(() => []);

async function schedule(tag) {
  const procs = (await gamePids()).filter((x, i, all) => Number.isInteger(x.pid) && all.findIndex((y) => y.pid === x.pid) === i);
  const pids = procs.map((x) => x.pid);
  const priorityApplied = processScheduling.setPriorityClass(pids, os.constants.priority.PRIORITY_ABOVE_NORMAL);
  const throttling = await processScheduling.setPowerThrottlingOptOut(pids, true);
  report.scheduling.push({ tag, at: Date.now(), processes: pids.length, priorityApplied, ok: throttling.ok && priorityApplied === pids.length });
}

async function waitTitle(label) {
  await page.waitForLoadState('domcontentloaded', { timeout: 180_000 });
  await page.waitForFunction(() => !!(window.SF && window.SF.state && window.SF.bus), null, { timeout: 240_000 });
  const deadline = Date.now() + 240_000;
  for (;;) {
    const failure = await page.evaluate(() => document.querySelector('.sf-state[data-failure-message]')?.dataset.failureMessage || null).catch(() => null);
    if (failure) throw new Error(`boot failure: ${failure}`);
    const ready = await page.evaluate(() => {
      const el = document.querySelector('[data-screen="mainMenu"]');
      if (!el) return false;
      const cs = getComputedStyle(el);
      return cs.display !== 'none' && cs.visibility !== 'hidden' && el.getClientRects().length > 0;
    }).catch(() => false);
    if (ready) break;
    if (Date.now() > deadline) throw new Error('main menu did not appear within 240 s');
    await sleep(250);
  }
  mark(`${label}-menu-in-dom`);
  await dismissCinematicIntro(page, () => {}, { timeout: 30_000 }).catch(() => {});
  await answerFirstRunPrompt(page, () => {}).catch(() => {});
  await page.waitForFunction(() => {
    const b = document.querySelector('[data-screen="mainMenu"] [data-action="swarm"], [data-screen="mainMenu"] [data-action="newGame"]');
    return !!b && !b.disabled && b.getAttribute('aria-disabled') !== 'true' && b.getClientRects().length > 0;
  }, null, { timeout: 90_000 });
  mark(`${label}-title-usable`);
}

function installInPageRecorder() {
  const S = window.SF.state;
  const R = {
    on: true,
    rafRows: [], // [nowMs, liveFlag, workerActiveFlag, worldSubmittedFrames, cbMs, renderMs, uiMs, simTime]
    statusHistory: [],
    receipts: [], // [nowMs, seq, coverageTick, simTime, ageMs, drawCalls, triangles]
    loaf: [],
    samples: [],
    sampleScratch: {},
  };
  window.__ph = R;

  // Hook advisory worker-picture callbacks BEFORE launch.
  S.render.observeWorkerPictureStatus = (update) => {
    if (R.statusHistory.length < 512) {
      R.statusHistory.push({
        t: +performance.now().toFixed(1),
        status: update?.status ?? null,
        reason: update?.reason ?? null,
        tick: update?.tick ?? null,
        phase: update?.phase ?? null,
        stage: update?.observation?.stage ?? null,
        stockRejection: update?.stockRejection ?? null,
        lastRequiredDrawFailure: update?.lastRequiredDrawFailure ?? null,
        stall: update?.stall ?? null,
      });
    }
  };
  S.render.observeWorkerPicture = (receipt) => {
    if (R.receipts.length < 20000) {
      const now = performance.now();
      const wallNow = performance.timeOrigin + now;
      const ageMs = Number.isFinite(receipt?.submittedAtMs) ? +(wallNow - receipt.submittedAtMs).toFixed(1) : null;
      R.receipts.push([
        +now.toFixed(2),
        receipt?.presentationSequence ?? null,
        receipt?.coverageTick ?? receipt?.tick ?? null,
        Number.isFinite(receipt?.simTime) ? +receipt.simTime.toFixed(4) : null,
        ageMs,
        receipt?.drawCalls ?? receipt?.stats?.calls ?? null,
        receipt?.triangles ?? receipt?.stats?.triangles ?? null,
      ]);
    }
  };

  const live = () => S.mode === 'flight' && S.timeScale > 0 && S.ui?.docked !== true && S.render?.flightVeilHoldsSim !== true;
  const loop = (now) => {
    if (!R.on) return;
    const isLive = live();
    const wp = S.render?.workerPicture;
    const perf = S.perfRuntime;
    let cb = 0; let rnd = 0; let ui = 0;
    if (perf?.readFrameSample) {
      const s = perf.readFrameSample(R.sampleScratch);
      cb = s.callbackMs || 0;
      rnd = s.renderMs || 0;
      ui = s.uiMs || 0;
    }
    const g = typeof window.SF.simLaneDiag === 'function' ? window.SF.simLaneDiag() : null;
    const sim = Number.isFinite(g?.poseTable?.simTime) ? g.poseTable.simTime : (S.simTime || 0);
    R.rafRows.push(
      +now.toFixed(2),
      isLive ? 1 : 0,
      wp ? 1 : 0,
      (S.render?.worldSubmittedFrames) | 0,
      +cb.toFixed(2),
      +rnd.toFixed(2),
      +ui.toFixed(2),
      +sim.toFixed(4),
    );
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);

  try {
    new PerformanceObserver((list) => {
      for (const e of list.getEntries()) {
        if (R.loaf.length >= 2000) break;
        const end = e.startTime + e.duration;
        R.loaf.push({
          at: +e.startTime.toFixed(1),
          ms: +e.duration.toFixed(1),
          layoutMs: e.styleAndLayoutStart ? +(end - e.styleAndLayoutStart).toFixed(1) : 0,
          live: live(),
          worker: !!S.render?.workerPicture,
          scripts: (e.scripts || []).map((x) => ({
            ms: +x.duration.toFixed(1),
            fn: x.sourceFunctionName || '',
            url: String(x.sourceURL || '').replace(/^.*\/(src|scripts|vendor)\//, '$1/').replace(/\?.*$/, ''),
          })).sort((a, b) => b.ms - a.ms).slice(0, 3),
        });
      }
    }).observe({ type: 'long-animation-frame', buffered: false });
  } catch (_) { /* optional */ }

  R.timer = setInterval(() => {
    try { window.SF.bus.emit('debug:invulnerable', { on: true, probe: true }); } catch (_) {}
    let ships = 0; let ents = 0;
    if (S.entities && typeof S.entities.values === 'function') {
      for (const e of S.entities.values()) {
        if (!e || e.alive === false) continue;
        ents++;
        if (e.type === 'ship' || e.type === 'enemy' || e.kind === 'enemy') ships++;
      }
    }
    const r = S.render?.renderer;
    R.samples.push({
      t: +performance.now().toFixed(1),
      live: live(),
      mode: S.mode,
      wave: S.run?.wave ?? null,
      phase: S.run?.phase ?? null,
      arena: S.run?.arenaId ?? null,
      ships,
      ents,
      workerActive: !!S.render?.workerPicture,
      workerHostKind: S.render?.workerPicture?.hostKind ?? null,
      workerStatus: S.render?.workerPictureStatus ?? null,
      windowGpuParked: S.render?.windowGpuParked === true,
      workerOpeningPreferred: S.render?.workerOpeningPreferred === true,
      workerOpeningPaints: S.render?.workerOpeningPaints ?? 0,
      worldSubmittedFrames: S.render?.worldSubmittedFrames ?? 0,
      receiptSeq: S.render?.workerPicture?.receipt?.presentationSequence ?? null,
      calls: r?.info?.render?.calls ?? null,
      tris: r?.info?.render?.triangles ?? null,
    });
  }, 1000);

  R.status = () => {
    const me = S.entities?.get?.(S.playerId);
    const wp = S.render?.workerPicture;
    let hostile = null; let bestD = 1e9;
    const project = (pos) => {
      if (!pos) return null;
      if (wp && typeof wp.worldToScreen === 'function') {
        const out = { x: 0, y: 0, onScreen: false };
        const res = wp.worldToScreen(pos, out) || out;
        if (Number.isFinite(res.x) && Number.isFinite(res.y)) return { x: res.x, y: res.y };
      }
      return null;
    };
    if (me?.pos && S.entities?.values) {
      for (const e of S.entities.values()) {
        if (!e || e.alive === false || e.id === S.playerId || !e.pos) continue;
        if (e.faction === 'player' || e.type === 'pickup' || e.type === 'asteroid') continue;
        const d = Math.hypot(e.pos.x - me.pos.x, (e.pos.z || 0) - (me.pos.z || 0));
        if (d < bestD) { bestD = d; hostile = project(e.pos); }
      }
    }
    const btns = [...document.querySelectorAll('#screens button, #screens [role="button"]')]
      .filter((x) => x.offsetParent !== null && !x.disabled)
      .map((x) => String(x.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 40));
    const card = !!document.querySelector('[data-screen="levelUp"]:not([hidden]), .sf-levelup-card, [data-card-choice]');
    const runOver = !!document.querySelector('[data-screen="runOver"]:not([hidden]), [data-screen="gameOver"]:not([hidden])');
    return {
      mode: S.mode,
      live: live(),
      playable: Number.isFinite(S.render?.firstPlayableFrameAt),
      wave: S.run?.wave ?? null,
      phase: S.run?.phase ?? null,
      arena: S.run?.arenaId ?? null,
      speed: me?.vel ? Math.hypot(me.vel.x || 0, me.vel.z || 0) : 0,
      workerActive: !!wp,
      workerStatus: S.render?.workerPictureStatus ?? null,
      hostile,
      card,
      runOver,
      buttons: btns,
    };
  };

  R.snapshot = () => {
    const r = S.render || {};
    return {
      rafRows: R.rafRows,
      statusHistory: R.statusHistory,
      receipts: R.receipts,
      loaf: R.loaf,
      samples: R.samples,
      finalRenderDiag: {
        workerOpeningPreferred: r.workerOpeningPreferred === true,
        workerOpeningPaints: r.workerOpeningPaints ?? 0,
        workerPictureActive: !!r.workerPicture,
        workerPictureHostKind: r.workerPicture?.hostKind ?? null,
        workerPictureStatus: r.workerPictureStatus ?? null,
        workerPictureDevice: r.workerPictureDevice ?? null,
        workerPictureObservation: r.workerPictureObservation ?? null,
        workerPictureStockRejection: r.workerPictureStockRejection ?? null,
        workerPictureRequiredDrawFailure: r.workerPictureRequiredDrawFailure ?? null,
        workerPictureStall: r.workerPictureStall ?? null,
        workerPictureRigidBatch: r.workerPictureRigidBatch ?? null,
        workerPictureGpuHandoffs: r.workerPictureGpuHandoffs ?? null,
        windowGpuParked: r.windowGpuParked === true,
        worldSubmittedFrames: r.worldSubmittedFrames ?? 0,
        firstPlayableFrameAt: r.firstPlayableFrameAt ?? null,
        canvasId: document.querySelector('canvas')?.id ?? null,
        canvasSize: (() => {
          const c = document.querySelector('canvas');
          return c ? [c.width, c.height] : null;
        })(),
        renderGraphUnavailable: r.renderGraphUnavailable === true,
        renderGraphFallbackReason: r.renderGraphFallbackReason ?? null,
      },
    };
  };
  return true;
}

const clickButton = (source) => page.evaluate((src) => {
  const re = new RegExp(src, 'i');
  const b = [...document.querySelectorAll('#screens button, #screens [role="button"]')]
    .filter((x) => x.offsetParent !== null && !x.disabled)
    .find((x) => re.test(String(x.textContent || '').replace(/\s+/g, ' ').trim()));
  if (!b) return null;
  b.click();
  return String(b.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 40);
}, source).catch(() => null);

// ------------------------------------------------------------------ run
try {
  const { _electron: electron } = await loadPlaywright({ disposableScratch: true });
  const launchedAt = Date.now();
  report.times.launchedAt = launchedAt;
  app = await electron.launch(iso.options);
  ownedRuntime = { electronApp: app, childProcess: app.process() };
  ownedRuntime.processMonitor = createElectronProcessMonitor(ownedRuntime);
  page = await app.firstWindow({ timeout: 180_000 });
  ownedRuntime.page = page;
  mark('first-window', { s: +((Date.now() - launchedAt) / 1000).toFixed(2) });
  const tracker = createElectronCanonicalUrlTracker(page, { bootstrapTimeoutMs: 90_000, allowAnyLoopbackPort: true });
  ownedRuntime.canonicalUrlTracker = tracker;
  ownedRuntime.rootUrl = assertIsolatedElectronRootUrl(await tracker.waitForCanonicalRoot(90_000));
  installCspSafePlaywrightPolling(page);
  await installFirstLightPromptHandler(page, () => {});
  page.on('pageerror', (e) => {
    if (report.errors.length < 40) report.errors.push({ at: Date.now(), text: String(e.message || e).slice(0, 300) });
  });
  page.on('console', (m) => {
    const t = m.text();
    if (/(GPU brick|worker|picture|OffscreenCanvas|renderGraph|WebGL|context)/i.test(t) && report.consoleWarnings.length < 80) {
      report.consoleWarnings.push({ at: Date.now(), type: m.type(), text: t.slice(0, 400) });
    }
  });

  await waitTitle('boot1');
  report.times.launchToTitleS = +((Date.now() - launchedAt) / 1000).toFixed(2);

  await page.evaluate((text) => {
    try { localStorage.setItem('sf.settings.profile.v1', text); } catch (_) {}
  }, effectiveSettings.text);
  const reloadAt = mark('settings-reload', { keepOwnerRenderGraphOff: KEEP_RENDER_GRAPH_OFF });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await waitTitle('boot2');
  report.times.reloadToTitleS = +((Date.now() - reloadAt) / 1000).toFixed(2);

  await page.waitForFunction(() => typeof window.SF.simLaneDiag === 'function', null, { timeout: 120_000 }).catch(() => {
    report.notes.push('simLaneDiag missing after 120s');
  });

  cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setFocusEmulationEnabled', { enabled: true }).catch(() => {});
  let realm = await page.evaluate(() => ({ w: innerWidth, h: innerHeight, dpr: devicePixelRatio, coi: globalThis.crossOriginIsolated === true, search: location.search }));
  if (!(realm.w === WANT.w && realm.h === WANT.h && Math.abs(realm.dpr - WANT.dpr) < 0.01)) {
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: WANT.w, height: WANT.h, deviceScaleFactor: WANT.dpr, mobile: false });
    await sleep(600);
    realm = { ...(await page.evaluate(() => ({ w: innerWidth, h: innerHeight, dpr: devicePixelRatio, coi: globalThis.crossOriginIsolated === true, search: location.search }))), sizedBy: 'device-metrics override' };
  }
  report.realm = realm;

  const t1 = Date.now();
  const pageNow = await page.evaluate(() => performance.now());
  const t2 = Date.now();
  pageClockOffset = pageNow - (t1 + t2) / 2;

  await page.evaluate(installInPageRecorder);
  await schedule('title');

  const readConfig = () => page.evaluate(() => {
    const S = window.SF.state;
    const v = S.settings?.video || {};
    const r = S.render?.renderer;
    return {
      gpu: S.render?.gpu || null,
      canvas: r?.domElement ? [r.domElement.width, r.domElement.height] : null,
      domCanvas: (() => { const c = document.querySelector('canvas'); return c ? [c.width, c.height] : null; })(),
      frameCap: S.render?.frameCap ?? null,
      simLane: window.SF.ctx?.simLane ?? null,
      workerOpeningPreferred: S.render?.workerOpeningPreferred === true,
      workerPicture: !!S.render?.workerPicture,
      workerPictureStatus: S.render?.workerPictureStatus ?? null,
      renderGraphUnavailable: S.render?.renderGraphUnavailable === true,
      video: {
        qualityMode: v.qualityMode,
        qualityPreset: v.qualityPreset,
        renderGraph: v.renderGraph,
        shadows: v.shadows,
        bloom: v.bloom,
        nocturne: v.nocturne,
        renderScale: v.renderScale,
        dynamicResolution: v.dynamicResolution,
        particleQuality: v.particleQuality,
        frameCap: v.frameCap,
      },
    };
  }).catch(() => null);

  report.configAtTitle = await readConfig();
  log(`configAtTitle: ${JSON.stringify(report.configAtTitle)}`);
  await shot('title');

  const vp = { w: WANT.w, h: WANT.h };
  hand = createHand(cdp, vp);
  hand.start();

  // Launch Round 6 on the Foundry (helios_core) Swarm seam
  await page.waitForFunction(() => {
    const ui = window.SF.registry?.get?.('ui');
    const m = ui && (ui.screenManager || ui.manager);
    return !!(m && typeof m.hasScreen === 'function' && m.hasScreen('crucibleDraft'));
  }, null, { timeout: 120_000 }).catch(() => {});

  const launchAt = mark('seam-launch', { round: START_ROUND });
  const seamRes = await page.evaluate(async (round) => {
    const { swarmStartAtRound, swarmArcadeSeedFor } = await import('/src/data/swarmLadder.js');
    const L = await import('/src/ui/crucibleLaunch.js');
    const { SWARM_RULESET } = await import('/src/data/swarmMode.js');
    const start = swarmStartAtRound(String(round));
    const arenaId = L.CRUCIBLE_ARENA_ID;
    const setup = L.crucibleSetupFor({
      starterId: L.CRUCIBLE_DEFAULT_STARTER_ID,
      seed: swarmArcadeSeedFor(arenaId) || L.freshSeed(),
      arenaId,
      ruleset: SWARM_RULESET,
      startWave: start.startWave,
    });
    if (!setup.ok) return { ok: false, issues: (setup.issues || []).map((x) => x.message) };
    const access = window.SF.state.settings?.accessibility;
    if (access) access.firstLightOffered = true;
    L.requestCrucibleRun(window.SF.bus, setup, SWARM_RULESET);
    return { ok: true, arenaId, wave: start.startWave, hull: setup.value.hullId };
  }, START_ROUND).catch((e) => ({ ok: false, error: String(e).slice(0, 200) }));
  report.seamLaunch = seamRes;
  if (!seamRes.ok) throw new Error(`seam launch failed: ${JSON.stringify(seamRes)}`);

  const wallCap = Date.now() + MAX_MIN * 60_000;
  let liveAt = null;
  let movedAt = null;
  let speed0 = null;
  let lastClickAt = 0;
  let lastShotAt = 0;

  // Wait for live flight (handling Armory / Launch round 6 buttons along the way)
  hand.down('KeyW');
  while (Date.now() < wallCap) {
    const st = await page.evaluate(() => window.__ph.status()).catch(() => null);
    if (st && st.live && st.playable) {
      if (liveAt == null) {
        liveAt = Date.now();
        speed0 = st.speed;
        report.times.playToLiveS = +((liveAt - launchAt) / 1000).toFixed(2);
        mark('flight-live', { s: report.times.playToLiveS, wave: st.wave, phase: st.phase, workerActive: st.workerActive, workerStatus: st.workerStatus });
      }
      if (speed0 > 8 || Math.abs(st.speed - speed0) > 6 || Date.now() - liveAt > 8000) {
        movedAt = Date.now();
        report.times.playToControlS = +((movedAt - launchAt) / 1000).toFixed(2);
        mark('flight-control', { s: report.times.playToControlS, speed: +st.speed.toFixed(1), workerActive: st.workerActive });
        break;
      }
    } else if (Date.now() - lastClickAt > 600) {
      const clicked = await clickButton('^(Launch round \\d+|Launch|Keep current loadout|Continue|Start run)');
      if (clicked) { lastClickAt = Date.now(); mark('click', { clicked }); }
    }
    if (Date.now() - lastShotAt > 12_000) {
      lastShotAt = Date.now();
      await shot('loading', { workerStatus: st?.workerStatus ?? null });
    }
    await sleep(150);
  }

  report.configInFlight = await readConfig();
  log(`configInFlight: ${JSON.stringify(report.configInFlight)}`);
  await shot('round-6-start', { workerActive: report.configInFlight?.workerPicture });

  // Fly active Round 6 for PLAY_S seconds (bounded by wallCap)
  const playEnd = Math.min(wallCap, Date.now() + PLAY_S * 1000);
  let aim = { x: vp.w * 0.65, y: vp.h * 0.45 };
  let aimGoal = { ...aim };
  hand.setAim(() => { aim.x += (aimGoal.x - aim.x) * 0.15; aim.y += (aimGoal.y - aim.y) * 0.15; return aim; });
  let turnKey = 'KeyD'; let turnUntil = 0; let nextPower = Date.now() + 3000; let powerI = 0;
  let nextShot = Date.now() + 12_000;

  while (Date.now() < playEnd) {
    const st = await page.evaluate(() => window.__ph.status()).catch(() => null);
    if (!st) { await sleep(200); continue; }
    if (st.card) {
      hand.releaseAll();
      hand.tap('Digit1');
      await sleep(350);
      continue;
    }
    if (!st.live) {
      hand.releaseAll();
      const clicked = await clickButton('^(Launch round \\d+|Launch|Keep going|Continue|Next|Keep current loadout|Start run|Resume)');
      if (clicked) mark('between-click', { clicked, wave: st.wave });
      await sleep(400);
      continue;
    }
    const now = Date.now();
    hand.down('KeyW');
    if (now > turnUntil) {
      hand.up(turnKey);
      turnKey = turnKey === 'KeyD' ? 'KeyA' : 'KeyD';
      hand.down(turnKey);
      turnUntil = now + 900 + ((now * 7919) % 1400);
    }
    if (st.hostile && Number.isFinite(st.hostile.x)) {
      aimGoal = { x: Math.max(40, Math.min(vp.w - 40, st.hostile.x)), y: Math.max(40, Math.min(vp.h - 40, st.hostile.y)) };
      hand.trigger(true);
    } else {
      const a = now / 1000 * 1.2;
      aimGoal = { x: vp.w / 2 + Math.cos(a) * vp.w * 0.22, y: vp.h / 2 + Math.sin(a) * vp.h * 0.22 };
      hand.trigger(true);
    }
    if (now > nextPower) { hand.tap(`Digit${1 + (powerI++ % 5)}`); nextPower = now + 2800; }
    if (now >= nextShot) {
      nextShot = now + 15_000;
      const elapsed = Math.round((now - (liveAt || launchAt)) / 1000);
      await shot(`flight-t${String(elapsed).padStart(3, '0')}s`, { wave: st.wave, workerActive: st.workerActive });
    }
    await sleep(150);
  }
  hand.releaseAll();
  await shot('flight-end');

  const rawData = await page.evaluate(() => {
    window.__ph.on = false;
    clearInterval(window.__ph.timer);
    return window.__ph.snapshot();
  }).catch((e) => ({ error: String(e) }));
  report.data = rawData;

  // Analyze main-thread & worker-picture metrics (excluding screenshot windows)
  const inObs = (t) => report.obs.some((o) => t >= o.from - 50 && t <= o.to + 50);
  const rows = rawData?.rafRows || [];
  const cleanAll = { dt: [], cb: [], rnd: [], ui: [], n: 0, workerFrames: 0, windowFrames: 0 };
  const cleanWorker = { dt: [], cb: [], rnd: [], ui: [], n: 0 };
  const cleanWindow = { dt: [], cb: [], rnd: [], ui: [], n: 0 };
  let prevT = null; let prevLive = 0; let firstSim = null; let lastSim = null; let firstLiveT = null; let lastLiveT = null;
  for (let i = 0; i + 7 < rows.length; i += 8) {
    const t = rows[i]; const isLive = rows[i + 1]; const isWorker = rows[i + 2];
    const cb = rows[i + 4]; const rnd = rows[i + 5]; const ui = rows[i + 6]; const sim = rows[i + 7];
    if (isLive) {
      if (firstLiveT == null) { firstLiveT = t; firstSim = sim; }
      lastLiveT = t; lastSim = sim;
      if (!inObs(t)) {
        cleanAll.n++;
        cleanAll.cb.push(cb); cleanAll.rnd.push(rnd); cleanAll.ui.push(ui);
        if (isWorker) { cleanAll.workerFrames++; cleanWorker.n++; cleanWorker.cb.push(cb); cleanWorker.rnd.push(rnd); cleanWorker.ui.push(ui); }
        else { cleanAll.windowFrames++; cleanWindow.n++; cleanWindow.cb.push(cb); cleanWindow.rnd.push(rnd); cleanWindow.ui.push(ui); }
        if (prevLive && prevT != null && !inObs(prevT)) {
          const dt = t - prevT;
          cleanAll.dt.push(dt);
          if (isWorker) cleanWorker.dt.push(dt); else cleanWindow.dt.push(dt);
        }
      }
    }
    prevT = t; prevLive = isLive;
  }

  const summarize = (b) => ({
    frames: b.n,
    rafP50: pct(b.dt, 0.5),
    rafP95: pct(b.dt, 0.95),
    rafMax: b.dt.length ? +Math.max(...b.dt).toFixed(1) : null,
    over50: b.dt.filter((x) => x > 50).length,
    over100: b.dt.filter((x) => x > 100).length,
    cbP50: pct(b.cb, 0.5),
    cbP95: pct(b.cb, 0.95),
    cbMax: b.cb.length ? +Math.max(...b.cb).toFixed(1) : null,
    renderP50: pct(b.rnd, 0.5),
    renderP95: pct(b.rnd, 0.95),
    uiP50: pct(b.ui, 0.5),
    uiP95: pct(b.ui, 0.95),
  });

  // Worker receipt cadence
  const receipts = rawData?.receipts || [];
  const receiptDt = []; const receiptAges = [];
  for (let i = 0; i < receipts.length; i++) {
    if (Number.isFinite(receipts[i][4])) receiptAges.push(receipts[i][4]);
    if (i > 0) {
      const a = receipts[i - 1][0]; const b = receipts[i][0];
      if (!inObs(a) && !inObs(b)) receiptDt.push(b - a);
    }
  }
  const receiptSpanS = receipts.length > 1 ? +((receipts[receipts.length - 1][0] - receipts[0][0]) / 1000).toFixed(2) : 0;
  const liveSpanS = firstLiveT != null && lastLiveT != null ? +((lastLiveT - firstLiveT) / 1000).toFixed(2) : 0;
  const pace = liveSpanS > 0 && firstSim != null && lastSim != null ? +((lastSim - firstSim) / liveSpanS).toFixed(3) : null;

  const liveLoafs = (rawData?.loaf || []).filter((x) => x.live);
  report.summary = {
    booted: liveAt != null,
    workerMounted: (rawData?.statusHistory || []).some((x) => x.status === 'worker'),
    workerStayedActive: rawData?.finalRenderDiag?.workerPictureActive === true,
    liveSpanS,
    worldPace: pace,
    mainThreadCleanAll: { ...summarize(cleanAll), workerFrames: cleanAll.workerFrames, windowFrames: cleanAll.windowFrames },
    mainThreadCleanWorkerOnly: summarize(cleanWorker),
    mainThreadCleanWindowOnly: summarize(cleanWindow),
    workerReceipts: {
      count: receipts.length,
      spanS: receiptSpanS,
      submissionsPerSec: receiptSpanS > 0 ? +(receipts.length / receiptSpanS).toFixed(2) : 0,
      intervalP50: pct(receiptDt, 0.5),
      intervalP95: pct(receiptDt, 0.95),
      intervalP99: pct(receiptDt, 0.99),
      intervalMax: receiptDt.length ? +Math.max(...receiptDt).toFixed(1) : null,
      ageP50: pct(receiptAges, 0.5),
      ageP95: pct(receiptAges, 0.95),
      ageMax: receiptAges.length ? +Math.max(...receiptAges).toFixed(1) : null,
    },
    loafLive: {
      over50: liveLoafs.filter((x) => x.ms >= 50).length,
      over100: liveLoafs.filter((x) => x.ms >= 100).length,
      maxMs: liveLoafs.length ? +Math.max(...liveLoafs.map((x) => x.ms)).toFixed(1) : 0,
    },
    statusTransitions: rawData?.statusHistory || [],
    finalRenderDiag: rawData?.finalRenderDiag || null,
    errorsCount: report.errors.length,
  };

  const lines = [
    `PICTUREHOST PROBE (host=${HOST}, startRound=${START_ROUND})  commit=${report.commit}  ${report.startedAt}`,
    `owner saved video: ${JSON.stringify(report.ownerSavedVideo)}`,
    `effective video in flight: ${JSON.stringify(report.configInFlight?.video)}`,
    `realm: ${JSON.stringify(report.realm)}`,
    `times: ${JSON.stringify(report.times)}`,
    `booted=${report.summary.booted}  workerMounted=${report.summary.workerMounted}  workerStayedActive=${report.summary.workerStayedActive}  liveSpanS=${liveSpanS}  worldPace=${pace}`,
    `main-thread (clean all):    ${JSON.stringify(report.summary.mainThreadCleanAll)}`,
    `main-thread (worker only):  ${JSON.stringify(report.summary.mainThreadCleanWorkerOnly)}`,
    `main-thread (window only):  ${JSON.stringify(report.summary.mainThreadCleanWindowOnly)}`,
    `worker receipts:            ${JSON.stringify(report.summary.workerReceipts)}`,
    `live LoAF:                  ${JSON.stringify(report.summary.loafLive)}`,
    `status transitions:         ${JSON.stringify(report.summary.statusTransitions)}`,
    `finalRenderDiag:            ${JSON.stringify(report.summary.finalRenderDiag)}`,
    `errors (${report.errors.length}): ${JSON.stringify(report.errors.slice(0, 10))}`,
    `screenshots (${report.frames.length}): ${report.frames.map((f) => f.file).join(', ')}`,
  ];
  writeFileSync(path.join(OUT, 'report.json'), JSON.stringify(report, null, 2));
  writeFileSync(path.join(OUT, 'summary.txt'), `${lines.join('\n')}\n`);
  console.log('\n' + lines.join('\n'));
} catch (err) {
  report.fatal = String(err?.stack || err);
  writeFileSync(path.join(OUT, 'report.json'), JSON.stringify(report, null, 2));
  writeFileSync(path.join(OUT, 'summary.txt'), `FAILED: ${report.fatal}\n`);
  console.error(report.fatal);
  process.exitCode = 1;
} finally {
  try { hand?.stop?.(); } catch (_) {}
  try { await cdp?.detach?.(); } catch (_) {}
  try { if (ownedRuntime) await closeOwnedElectronRuntime(ownedRuntime); } catch (_) {}
  try { iso.cleanup(); } catch (_) {}
}
