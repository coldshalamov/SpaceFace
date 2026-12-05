// FIRST HAUL probe (BEAT-11-LOOK-1, 2026-12-01). One honest look at the first-haul ambush as a
// player meets it: Electron, the default window renderer, the ordinary Adventure route — New Game,
// dock at Helios, take the first Ice Volatiles job, undock, fly the ore road on the flight computer
// — then take the helm when the road's dead segment arms, fire at the pack, latch a loose rock and
// throw it, and follow the objective out.
//
//   node scripts/fleet/game-lock.mjs run -- node scripts/probe-first-haul.mjs \
//     [--max-min=8] [--out=.devshots/director/marathon/beat-11/before] [--seed=4242]
//
// It writes <out>/frames/*.png, <out>/report.json, and <out>/timeline.json. The timeline answers the
// beat's questions: did the ambush trigger and where, how many Wasps and where they were born, what
// loose rock was within reach, whether a thrown rock killed one, what was said and when, what the
// objective did afterwards, and the residency/frame-pacing counters for the same window.
//
// Measurement only: it never sets invulnerability, never edits state to make the beat pass, and
// never changes the frame cap. The one control it pins is the New Game seed, typed into the New
// Game screen's own seed field, so a before and after capture deal the same encounter roster.
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { execFileSync, spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { createServer as createNetServer } from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const argv = Object.fromEntries(process.argv.slice(2).map((a) => {
  const m = a.match(/^--([^=]+)(?:=(.*))?$/);
  return m ? [m[1], m[2] ?? true] : [a, true];
}));
const OUT = path.resolve(ROOT, String(argv.out || '.devshots/director/marathon/beat-11/probe'));
const MAX_MIN = Math.max(1, Number(argv['max-min'] || 8));
const SEED = Math.max(1, Math.floor(Number(argv.seed || 4242)));
const RUNTIME = String(argv.runtime || 'electron');
const SETTINGS_SEED = argv['no-settings-seed'] !== true;
const DUMP_SAVE = !!argv['dump-save'] && argv['dump-save'] !== 'false';
const STOP_AT_DOCK = !!argv['stop-at-dock'] && argv['stop-at-dock'] !== 'false';
const LOAD_FIXTURE = argv['load-fixture'] ? path.resolve(ROOT, String(argv['load-fixture'])) : null;
// Frame pacing is this probe's scoreboard, and it is meaningless on CPU raster: isolated
// Electron evidence defaults to software WebGL on Windows (a bugcheck guard for disposable
// functional checks). This probe is a hardware timing run, so it deliberately opts in;
// --software-gl restores the software raster for a functional pass on a crash-prone host.
const SOFTWARE_GL = argv['software-gl'] === true || argv['software-gl'] === 'true';
const viewportArg = String(argv.viewport || '1536x864');
const [vpW, vpH] = viewportArg.split('x').map((n) => Math.round(Number(n)));
const WANT = {
  w: Number.isFinite(vpW) && vpW >= 640 ? vpW : 1536,
  h: Number.isFinite(vpH) && vpH >= 360 ? vpH : 864,
  dpr: Number.isFinite(Number(argv.dpr)) && Number(argv.dpr) > 0 ? Number(argv.dpr) : 1.25,
};
const ENCOUNTER_ID = 'lane_ambush_lane_helios_ceres_1';
const LANE_ID = 'lane_helios_ceres';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (s) => console.log(`[first-haul] ${s}`);
const git = (...a) => { try { return execFileSync('git', a, { cwd: ROOT, encoding: 'utf8' }).trim(); } catch (_) { return ''; } };

mkdirSync(OUT, { recursive: true });
mkdirSync(path.join(OUT, 'frames'), { recursive: true });
const RAW = path.join(OUT, 'raw.ndjson');
writeFileSync(RAW, '');

const { requireGameLock } = await import('./lib/gameLockOwnership.mjs');
requireGameLock('node scripts/fleet/game-lock.mjs run -- node scripts/probe-first-haul.mjs');
const { assertIsolatedElectronRootUrl, createIsolatedElectronLaunch, buildIsolatedElectronEnv } = await import('./lib/electronTestIsolation.mjs');
const launchProtocol = (await import('./lib/electronLaunchProtocol.cjs')).default;
const { closeOwnedElectronRuntime, createElectronCanonicalUrlTracker, createElectronProcessMonitor } = await import('./lib/alphaLiveBaselineElectronContracts.mjs');
const { loadPlaywright } = await import('./lib/load-playwright.mjs');
const { installCspSafePlaywrightPolling } = await import('./lib/playwrightCspPolling.mjs');
const { installFirstLightPromptHandler, answerFirstRunPrompt, dismissCinematicIntro } = await import('./player-truth/routes.mjs');
const { TRAVEL_PUBLIC_HELPERS } = await import('./lib/professionalTravelPublicRoute.mjs');
const { createHand, HAND_KEYS } = await import('./lib/playHand.mjs');
const { buildLaneGeometry, LANE_HELIOS_CERES } = await import('../src/data/travelLaneRoutes.js');
Object.assign(HAND_KEYS, {
  KeyF: { key: 'f', vk: 70 }, KeyE: { key: 'e', vk: 69 }, KeyX: { key: 'x', vk: 88 },
  Enter: { key: 'Enter', vk: 13 },
});

const baseEnv = {
  ...process.env,
  SPACEFACE_EVIDENCE_SHOW_INACTIVE: '1',
  SPACEFACE_EVIDENCE_ALLOW_BACKGROUND_EXECUTION: '1',
  SPACEFACE_EVIDENCE_PLAYER_WORKER_BUNDLE: '1',
  SPACEFACE_EVIDENCE_CONTENT_SIZE: `${WANT.w}x${WANT.h}`,
  ...(SOFTWARE_GL ? {} : { SPACEFACE_EVIDENCE_HARDWARE_GPU: '1' }),
};
function readOwnerSettings() {
  try {
    const { resolvePlayerSaveDir } = createRequire(import.meta.url)('./lib/playerSaveStore.cjs');
    const text = readFileSync(path.join(resolvePlayerSaveDir(process.env), 'sf.settings.profile.v1.json'), 'utf8');
    return { text, parsed: JSON.parse(text) };
  } catch (_) { return null; }
}
const ownerSettings = readOwnerSettings();

function freePort() {
  return new Promise((resolve, reject) => {
    const s = createNetServer();
    s.listen(0, '127.0.0.1', () => {
      const { port } = s.address();
      s.close(() => resolve(port));
    });
    s.on('error', reject);
  });
}
async function startGameServer() {
  const port = await freePort();
  const child = spawn(process.execPath, ['server.js', String(port)], {
    cwd: ROOT,
    env: { ...process.env, PORT: String(port), SF_PORT: String(port), SPACEFACE_PLAYER_STORE_DIR: '' },
    stdio: 'ignore',
  });
  const baseUrl = `http://127.0.0.1:${port}/`;
  for (let i = 0; i < 100; i++) {
    try {
      const r = await fetch(baseUrl);
      if (r.status) return { child, baseUrl };
    } catch (_) { /* retry */ }
    await sleep(200);
  }
  try { child.kill(); } catch (_) { /* gone */ }
  throw new Error('the browser game server did not start');
}
const iso = RUNTIME === 'chromium' ? null : createIsolatedElectronLaunch({ root: ROOT, taskId: 'first-haul', timeout: 180_000, baseEnv });
// In-page capture can pick up live objects (an entity row, a console arg with a scene node).
// A probe that dies serializing its own report loses the measurement it ran for, so circular
// references degrade to a marker instead of throwing.
function safeStringify(value) {
  const seen = new WeakSet();
  return JSON.stringify(value, (key, v) => {
    if (v && typeof v === 'object') {
      if (seen.has(v)) return '[circular]';
      seen.add(v);
    }
    return v;
  }, 1);
}
const report = {
  schema: 'spaceface.firstHaulProbe.v1',
  startedAt: new Date().toISOString(),
  commit: git('rev-parse', '--short=10', 'HEAD'),
  dirtyTrackedFiles: git('status', '--porcelain', '--untracked-files=no').split(/\r?\n/).filter(Boolean).length,
  out: OUT, seed: SEED, encounterId: ENCOUNTER_ID, runtime: RUNTIME,
  times: {}, notes: [], errors: [], frames: [], marks: [],
  graphics: { hardwareRequested: !SOFTWARE_GL },
};
writeFileSync(path.join(OUT, 'report.json'), safeStringify(report));

let app = null;
let page = null;
let cdp = null;
let hand = null;
let ownedRuntime = null;
let browser = null;
let serverProc = null;
let pageClockOffset = 0;
const toPage = (dateMs) => dateMs + pageClockOffset;
const mark = (name, extra = {}) => { const m = { name, at: Date.now(), ...extra }; report.marks.push(m); log(`mark ${name} ${JSON.stringify(extra)}`); return m.at; };
let shotN = 0;
let shotFailures = 0;
async function shot(label, extra = {}) {
  const file = `${String(shotN++).padStart(3, '0')}-${label.replace(/[^a-z0-9]+/gi, '-').slice(0, 44)}.png`;
  const a = Date.now();
  let png = null;
  if (RUNTIME === 'chromium') {
    png = await Promise.race([
      page.screenshot({ type: 'png', timeout: 8000 }).catch(() => null),
      sleep(8000).then(() => null),
    ]);
  } else {
    const base64 = await Promise.race([
      app.evaluate(async ({ BrowserWindow }) => {
        const win = BrowserWindow.getAllWindows()[0];
        if (!win) return null;
        const img = await win.webContents.capturePage();
        return img.toPNG().toString('base64');
      }),
      sleep(8000).then(() => null),
    ]).catch(() => null);
    png = base64 ? Buffer.from(base64, 'base64') : null;
  }
  const b = Date.now();
  if (png) writeFileSync(path.join(OUT, 'frames', file), png);
  else { shotFailures++; if (shotFailures <= 6) report.notes.push(`screenshot ${label} failed or took over 8 s`); return null; }
  const frame = { file, label, at: a, ms: b - a, ...extra };
  report.frames.push(frame);
  appendFileSync(RAW, `${JSON.stringify({ kind: 'frame', ...frame })}\n`);
  log(`frame ${file} ${JSON.stringify(extra)}`);
  return file;
}

// ------------------------------------------------------------------ in-page recorder
// Everything here is measurement. It taps the real bus, projects real entities through the game's
// own worldToScreen helper, and exposes a status read the node side drives the hand from.
function installRecorder() {
  const S = window.SF.state;
  const bus = window.SF.bus;
  const helpers = window.SF.ctx && window.SF.ctx.helpers;
  const W = innerWidth;
  const H = innerHeight;
  const ENC = 'lane_ambush_lane_helios_ceres_1';
  const LANE = 'lane_helios_ceres';
  const FH = window.__fh = {
    startedAt: Date.now(),
    startedPerf: performance.now(),
    events: [],
    named: [],
    voice: [],
    objectives: [],
    fps: [],
    fpsRead: 0,
    flags: Object.create(null),
    frames: 0,
    fpsStart: performance.now(),
    lastSim: 0,
    spawnRows: [],
    throwIds: [],
    kills: [],
    playerDeath: null,
    spawnSummary: null,
    trigger: null,
  };
  const simNow = () => (Number.isFinite(S.simTime) ? S.simTime : 0);
  const player = () => (S.entities && S.entities.get ? S.entities.get(S.playerId) : null);
  const project = (pos) => {
    try {
      const p = helpers && helpers.worldToScreen ? helpers.worldToScreen({ x: pos.x, y: 0, z: pos.z }, {}) : null;
      if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.y)) return null;
      return { x: +p.x.toFixed(1), y: +p.y.toFixed(1), on: p.onScreen !== false && p.behind !== true && p.x >= 0 && p.x <= W && p.y >= 0 && p.y <= H, behind: p.behind === true };
    } catch (_) { return null; }
  };
  const isWasp = (e) => {
    const ai = e && e.data && e.data.ai;
    return !!(ai && (ai.encounterId === ENC || ai.encounterKind === 'first_haul_ambush'));
  };
  const wasps = () => {
    const rows = [];
    if (!S.entities || typeof S.entities.values !== 'function') return rows;
    for (const e of S.entities.values()) {
      if (!e || !isWasp(e)) continue;
      const p = player();
      const bearing = p && p.pos && e.pos ? Math.atan2(e.pos.z - p.pos.z, e.pos.x - p.pos.x) : null;
      rows.push({
        id: e.id,
        alive: e.alive !== false,
        pos: e.pos ? { x: +e.pos.x.toFixed(1), z: +e.pos.z.toFixed(1) } : null,
        screen: e.pos ? project(e.pos) : null,
        dPlayer: p && p.pos && e.pos ? +Math.hypot(e.pos.x - p.pos.x, e.pos.z - p.pos.z).toFixed(1) : null,
        noseErr: bearing != null && Number.isFinite(p.rot) ? +Math.atan2(Math.sin(bearing - p.rot), Math.cos(bearing - p.rot)).toFixed(3) : null,
        hull: Number.isFinite(e.hull) ? e.hull : null,
        hullMax: Number.isFinite(e.hullMax) ? e.hullMax : null,
        shield: Number.isFinite(e.shield) ? e.shield : null,
        enemyId: e.data?.enemyId || e.data?.defId || null,
        archetype: e.data?.ai?.archetype || null,
        kind: e.data?.ai?.encounterKind || null,
        spawnedAt: e.data?.ai?.spawnedAtSim ?? null,
      });
    }
    return rows;
  };
  const rocks = () => {
    const rows = [];
    const p = player();
    if (!S.entities || typeof S.entities.values !== 'function' || !p || !p.pos) return rows;
    for (const e of S.entities.values()) {
      if (!e || e.alive === false || !e.pos) continue;
      if (e.type !== 'asteroid' && e.type !== 'wreck' && e.type !== 'payload') continue;
      const d = Math.hypot(e.pos.x - p.pos.x, e.pos.z - p.pos.z);
      if (d > 700) continue;
      rows.push({
        id: e.id, type: e.type,
        pos: { x: +e.pos.x.toFixed(1), z: +e.pos.z.toFixed(1) },
        screen: project(e.pos),
        dPlayer: +d.toFixed(1),
        radius: Number.isFinite(e.radius) ? +e.radius.toFixed(1) : null,
        mass: Number.isFinite(e.mass) ? +e.mass.toFixed(0) : null,
        throwable: e.data?.throwable === true || e.data?.isChunk === true,
        terrainAnchor: e.data?.terrainAnchor === true,
        fieldId: e.data?.fieldId || null,
      });
    }
    rows.sort((a, b) => a.dPlayer - b.dPlayer);
    return rows.slice(0, 24);
  };
  const rocksNear = (center, radius) => {
    const rows = [];
    if (!center || !S.entities || typeof S.entities.values !== 'function') return rows;
    for (const e of S.entities.values()) {
      if (!e || e.alive === false || !e.pos) continue;
      if (e.type !== 'asteroid' && e.type !== 'wreck' && e.type !== 'payload') continue;
      const d = Math.hypot(e.pos.x - center.x, e.pos.z - center.z);
      if (d > radius) continue;
      rows.push({
        id: e.id, type: e.type,
        pos: { x: +e.pos.x.toFixed(1), z: +e.pos.z.toFixed(1) },
        d: +d.toFixed(1),
        radius: Number.isFinite(e.radius) ? +e.radius.toFixed(1) : null,
        mass: Number.isFinite(e.mass) ? +e.mass.toFixed(0) : null,
        throwable: e.data?.throwable === true || e.data?.isChunk === true,
        terrainAnchor: e.data?.terrainAnchor === true,
        fieldId: e.data?.fieldId || null,
      });
    }
    rows.sort((a, b) => a.d - b.d);
    return rows;
  };
  const objectiveText = () => {
    const wp = S.nav && S.nav.waypoint;
    if (wp && wp.reason) return String(wp.reason);
    if (wp && wp.label) return String(wp.label);
    const el = document.querySelector('.sf-mission-tracker, [class*="mission-tracker"]');
    return el ? String(el.innerText || '').replace(/\s+/g, ' ').trim() : '';
  };
  const lineState = () => {
    const t = (S.player && S.player.tether) || {};
    const me = player();
    return {
      active: !!(t.active || (me && me.tether && me.tether.active)),
      phase: t.phase || (me && me.tether && me.tether.phase) || null,
      targetId: t.targetId ?? (me && me.tether && me.tether.targetId) ?? null,
      restLength: Number.isFinite(t.restLength) ? +t.restLength.toFixed(1) : (me && me.tether && Number.isFinite(me.tether.restLength) ? +me.tether.restLength.toFixed(1) : null),
      load: Number.isFinite(t.load) ? +t.load.toFixed(1) : null,
    };
  };
  const liveEncounter = () => {
    const d = S.encounterDirector;
    const live = d && d.live && d.live[ENC];
    if (!live) return null;
    return { phase: live.phase || null, ids: Array.isArray(live.ids) ? live.ids.slice() : [], shapeId: live.shapeId || null, terrainLee: live.data?.terrainLee || null };
  };
  const snapshot = () => {
    const p = player();
    const wp = S.nav && S.nav.waypoint;
    let wpPos = null;
    try {
      wpPos = wp && (wp.pos || wp.position || (wp.entityId != null && S.entities.get(wp.entityId)?.pos) || (Number.isFinite(wp.x) && Number.isFinite(wp.z) ? { x: wp.x, z: wp.z } : null));
    } catch (_) { wpPos = null; }
    const row = document.querySelector('.sx-ct-row.is-pick[data-mid], .sx-ct-row[data-mid]');
    const accept = document.querySelector('.sx-ct-commit[data-accept]:not(:disabled)');
    const txt = (el) => el?.innerText?.replace(/\s+/g, ' ').trim() || '';
    const ob = S.onboarding || {};
    const rs = ob.rescue || {};
    const ids = rs.ids || {};
    const entInfo = (id) => {
      const e = id != null && S.entities && S.entities.get ? S.entities.get(id) : null;
      if (!e || !e.pos) return null;
      return { id: e.id, type: e.type, alive: e.alive !== false, screen: project(e.pos), d: p && p.pos ? +Math.hypot(e.pos.x - p.pos.x, e.pos.z - p.pos.z).toFixed(1) : null };
    };
    return {
      sim: +simNow().toFixed(2),
      wall: Date.now(),
      player: p ? {
        pos: p.pos ? { x: +p.pos.x.toFixed(1), z: +p.pos.z.toFixed(1) } : null,
        vel: p.vel ? { x: +p.vel.x.toFixed(1), z: +p.vel.z.toFixed(1) } : null,
        speed: p.vel ? +Math.hypot(p.vel.x || 0, p.vel.z || 0).toFixed(1) : null,
        rot: Number.isFinite(p.rot) ? +p.rot.toFixed(3) : null,
        hull: Number.isFinite(p.hull) ? p.hull : null,
        hullMax: Number.isFinite(p.hullMax) ? p.hullMax : null,
        shield: Number.isFinite(p.shield) ? +p.shield.toFixed(1) : null,
        alive: p.alive !== false,
      } : null,
      objective: objectiveText(),
      onboarding: {
        beat: ob.currentBeat ?? null,
        done: Object.entries(ob.beatDoneAt || {}).filter(([, v]) => v != null).map(([k]) => k),
        rescueCurrent: rs.current ?? null,
        rescueDone: rs.done || null,
        fails: rs.fails || 0,
      },
      rock: entInfo(ids.rock),
      wreck: entInfo(ids.derelict),
      throws: FH.throwIds.length,
      waypoint: wp ? {
        label: wp.label || null,
        reason: wp.reason || null,
        d: wpPos && p && p.pos ? +Math.hypot(wpPos.x - p.pos.x, wpPos.z - p.pos.z).toFixed(1) : null,
      } : null,
      nav: wpPos && p && p.pos ? {
        x: +wpPos.x.toFixed(1), z: +wpPos.z.toFixed(1),
        d: +Math.hypot(wpPos.x - p.pos.x, wpPos.z - p.pos.z).toFixed(1),
      } : null,
      dockInRange: !!(S.ui && S.ui.dockInRange),
      missions: { activeCount: Array.isArray(S.missions?.active) ? S.missions.active.length : 0, activeIds: Array.isArray(S.missions?.active) ? S.missions.active.map((m) => m?.id).slice(0, 12) : [] },
      jobs: { mounted: !!document.querySelector('.sx-ct'), rows: document.querySelectorAll('.sx-ct-row[data-mid]').length, firstRow: txt(row), firstRowId: row?.getAttribute('data-mid') || null, acceptVisible: !!accept, acceptId: accept?.getAttribute('data-accept') || null, acceptText: txt(accept) },
      lanes: S.travelLanes ? {
        laneId: S.travelLanes.laneId || null,
        inLane: S.travelLanes.inLane === true,
        alongWU: Number.isFinite(S.travelLanes.alongWU) ? +S.travelLanes.alongWU.toFixed(1) : null,
        offAxisWU: Number.isFinite(S.travelLanes.offAxisWU) ? +S.travelLanes.offAxisWU.toFixed(1) : null,
        segmentIndex: S.travelLanes.segmentIndex ?? null,
        segmentState: S.travelLanes.segmentState || null,
        disrupted: S.travelLanes.disrupted === true,
        boosted: S.travelLanes.boosted === true,
        driveState: S.travelLanes.driveState || null,
      } : null,
      autopilot: S.nav && S.nav.autopilot ? { active: S.nav.autopilot.active === true, status: S.nav.autopilot.status || null, phase: S.nav.autopilot.phase || null } : null,
      line: lineState(),
      encounter: liveEncounter(),
      wasps: wasps(),
      rocks: rocks(),
      sectorId: S.world && S.world.currentSectorId || null,
      mode: S.mode || null,
      docked: !!(S.ui && S.ui.docked),
    };
  };
  // Bus payloads carry live entity graphs; copying them whole once filled the report past the
  // serializer's string limit. Scalars and flat scalar arrays keep the diagnostic value.
  const cleanPayload = (payload) => {
    if (!payload || typeof payload !== 'object') return payload;
    const out = {};
    for (const [k, v] of Object.entries(payload)) {
      if (v == null || typeof v === 'number' || typeof v === 'string' || typeof v === 'boolean') {
        out[k] = typeof v === 'string' ? v.slice(0, 120) : v;
      } else if (Array.isArray(v) && v.length <= 12 && v.every((x) => x == null || typeof x === 'number' || typeof x === 'string')) {
        out[k] = v.slice(0, 12);
      } else if (typeof v === 'object' && !Array.isArray(v) && typeof v.x === 'number' && typeof v.z === 'number' && Object.keys(v).length <= 4) {
        out[k] = { x: +v.x.toFixed(1), z: +v.z.toFixed(1) };
      }
    }
    return out;
  };
  const pushEvent = (name, payload) => {
    if (FH.events.length < 4000) FH.events.push({ name, sim: +simNow().toFixed(2), wall: Date.now(), payload: cleanPayload(payload) });
  };
  const named = (label, extra = {}) => {
    if (FH.flags[label]) return false;
    FH.flags[label] = true;
    const row = { label, sim: +simNow().toFixed(2), wall: Date.now(), ...snapshot(), ...extra };
    FH.named.push(row);
    try { console.log(`[first-haul-page] named ${label} sim ${row.sim}`); } catch (_) { /* page console */ }
    return true;
  };
  FH.takeNamed = () => FH.named.splice(0);
  FH.takeFps = () => {
    const rows = FH.fps.slice(FH.fpsRead);
    FH.fpsRead = FH.fps.length;
    return rows;
  };
  FH.status = snapshot;
  FH.flagsOf = () => ({ ...FH.flags });
  FH.spawnSummary = () => FH.spawnSummary;
  FH.triggerSummary = () => FH.trigger;

  // ── bus taps: the real emitters, real payloads ──────────────────────────────────────────────
  const on = (name, fn) => { try { bus.on(name, fn); } catch (_) { /* recorder only */ } };
  on('lane:ambushArmed', (p) => {
    pushEvent('lane:ambushArmed', p);
    if (!p || p.laneId !== LANE) return;
    named('ambush-armed', { source: 'lane:ambushArmed', anchor: p.anchor || null, segmentIndex: p.segmentIndex ?? null, shapeId: p.shapeId || null });
  });
  on('lane:disrupted', (p) => {
    pushEvent('lane:disrupted', p);
    if (!p || p.laneId !== LANE) return;
    // Pre-fix fallback: if the lane never arms, the first tell is the trigger itself. The timeline
    // records armed:false so the missing approach warning is visible, not hidden.
    named('ambush-armed', { source: 'lane:disrupted', anchor: p.anchor || null, segmentIndex: p.segmentIndex ?? null, armedByApproach: false });
  });
  on('encounter:telegraph', (p) => {
    pushEvent('encounter:telegraph', p);
    if (!p || p.kind !== 'first_haul_ambush') return;
    FH.trigger = { encounterId: p.encounterId || null, pos: p.pos || null, zoneName: p.zoneName || null, zoneRadius: p.zoneRadius ?? null, relocated: p.relocated === true, sim: +simNow().toFixed(2), rocksAtAnchor: p.pos ? rocksNear(p.pos, 300) : [], snapshot: snapshot() };
    named('ambush-trigger', { source: 'encounter:telegraph', encounterId: p.encounterId || null, anchor: p.pos || null });
  });
  on('encounter:spawned', (payload) => {
    pushEvent('encounter:spawned', payload);
    if (!payload || payload.kind !== 'first_haul_ambush') return;
    // Entities exist by the time the director emits spawned (it fires after script.fire).
    const snap = snapshot();
    const ppos = snap.player && snap.player.pos;
    const anchor = FH.trigger && FH.trigger.pos ? FH.trigger.pos : ppos;
    const rockRows = snap.rocks;
    const rows = snap.wasps.map((w) => {
      const onScreen = !!(w.screen && w.screen.on);
      let blocked = false;
      if (ppos && w.pos) {
        const dx = w.pos.x - ppos.x;
        const dz = w.pos.z - ppos.z;
        const len2 = dx * dx + dz * dz;
        for (const r of rockRows) {
          if (r.id === w.id || !(r.radius > 0)) continue;
          if (len2 <= 1) break;
          const t = Math.max(0, Math.min(1, ((r.pos.x - ppos.x) * dx + (r.pos.z - ppos.z) * dz) / len2));
          if (t <= 0.03 || t >= 0.97) continue;
          const px = ppos.x + dx * t;
          const pz = ppos.z + dz * t;
          if (Math.hypot(px - r.pos.x, pz - r.pos.z) <= r.radius * 0.9) { blocked = true; break; }
        }
      }
      return { ...w, onScreenAtSpawn: onScreen, blockedAtSpawn: blocked, distToPlayerAtSpawn: w.dPlayer };
    });
    FH.spawnRows = rows;
    FH.spawnSummary = {
      count: payload.count ?? rows.length,
      terrainLee: payload.terrainLee || null,
      wasps: rows,
      rocksWithin250: anchor ? rocksNear(anchor, 300).filter((r) => r.d <= 250).length : null,
    };
    named('wasps-spawned', { count: payload.count ?? rows.length, terrainLee: payload.terrainLee || null });
  });
  on('encounter:resolved', (p) => {
    pushEvent('encounter:resolved', p);
    if (p && (p.kind === 'first_haul_ambush' || p.encounterId === ENC)) FH.resolved = { phase: p.phase || p.outcome || null, sim: +simNow().toFixed(2) };
  });
  on('encounter:voice', (p) => {
    pushEvent('encounter:voice', p);
    if (!p || !p.text) return;
    FH.voice.push({ sim: +simNow().toFixed(2), wall: Date.now(), channel: p.channel || null, text: String(p.text), source: 'encounter:voice', kind: p.kind || null });
  });
  on('voice:surface', (p) => {
    pushEvent('voice:surface', p);
    if (!p || !p.text) return;
    FH.voice.push({ sim: +simNow().toFixed(2), wall: Date.now(), channel: p.channel || null, text: String(p.text), source: 'voice:surface', kind: p.kind || null });
  });
  on('comms:log', (p) => {
    pushEvent('comms:log', p);
    if (!p || !p.text) return;
    FH.voice.push({ sim: +simNow().toFixed(2), wall: Date.now(), channel: 'comms', text: String(p.text), source: p.from || 'comms:log', kind: p.kind || null });
  });
  on('hud:firstUse', (p) => {
    pushEvent('hud:firstUse', p);
    if (!p) return;
    FH.voice.push({ sim: +simNow().toFixed(2), wall: Date.now(), channel: 'tutorial', text: String(p.text || ''), source: 'hud:firstUse', kind: p.verbId || null });
  });
  on('toast', (p) => {
    pushEvent('toast', p);
    if (!p || !p.text) return;
    FH.voice.push({ sim: +simNow().toFixed(2), wall: Date.now(), channel: 'toast', text: String(p.text), source: 'toast', kind: p.kind || null });
  });
  on('tether:latched', (p) => {
    pushEvent('tether:latched', p);
    if (!p) return;
    const target = S.entities && S.entities.get ? S.entities.get(p.targetId) : null;
    if (target && (target.type === 'asteroid' || target.type === 'wreck' || target.type === 'payload')) {
      named('latch', { targetId: p.targetId, targetType: target.type, mass: target.mass ?? null, massRatio: p.massRatio ?? null });
    }
  });
  on('tether:released', (p) => pushEvent('tether:released', p));
  on('massline:throw', (p) => {
    pushEvent('massline:throw', p);
    if (p && p.payloadId != null) FH.throwIds.push({ id: p.payloadId, sim: +simNow().toFixed(2), aimTargetId: p.aimTargetId ?? null, payloadSpeed: p.payloadSpeed ?? null, errorRad: p.errorRad ?? null });
  });
  on('entity:killed', (p) => {
    pushEvent('entity:killed', p);
    if (!p) return;
    const target = S.entities && S.entities.get ? S.entities.get(p.id) : null;
    const wasWasp = isWasp(target) || (FH.spawnRows || []).some((w) => w.id === p.id);
    if (wasWasp) {
      FH.kills.push({ id: p.id, sim: +simNow().toFixed(2), killerId: p.killerId ?? null, impactorId: p.impactorId ?? null, cause: p.cause || null });
      const throwHit = p.impactorId != null && FH.throwIds.some((t) => t.id === p.impactorId);
      if (throwHit) named('throw-hit', { waspId: p.id, rockId: p.impactorId, cause: p.cause || null });
      const stillAlive = wasps().filter((w) => w.alive).length;
      if (stillAlive === 0) named('last-wasp-down', { lastWaspId: p.id, kills: FH.kills.length });
    }
  });
  on('combat:fire', (p) => {
    if (!p) return;
    if ((FH.spawnRows || []).some((w) => w.id === p.ownerId)) {
      if (!FH.flags['first-wasp-attack']) named('first-wasp-attack', { ownerId: p.ownerId, weaponId: p.weaponId || null });
    }
  });
  on('player:death', (p) => { FH.playerDeath = { sim: +simNow().toFixed(2), wall: Date.now(), payload: p || null }; pushEvent('player:death', p); named('player-death', {}); });
  on('mission:accepted', (p) => pushEvent('mission:accepted', p));
  on('dock:docked', (p) => pushEvent('dock:docked', p));
  on('dock:undocked', (p) => pushEvent('dock:undocked', p));

  // ── the frame loop: fps line each second, first visible Wasp, objective changes, arrival ─────
  const frameLoop = () => {
    const now = performance.now();
    FH.frames += 1;
    if (now - FH.fpsStart >= 1000) {
      const span = Math.max(1, now - FH.fpsStart);
      const row = { wall: Date.now(), sim: +simNow().toFixed(2), fps: +((FH.frames * 1000) / span).toFixed(1), frames: FH.frames };
      // One frame-phase sample per second: enough to name the top cost (sim, render
      // prepare/draw/post, presentation, ui) without paying readFrameSample every frame.
      try {
        const pr = S.perfRuntime && typeof S.perfRuntime.readFrameSample === 'function'
          ? S.perfRuntime.readFrameSample({}) : null;
        if (pr && Number.isFinite(pr.frameDtMs)) {
          row.phase = {
            dt: +pr.frameDtMs.toFixed(2), sim: +(pr.simMs || 0).toFixed(2),
            presentation: +(pr.presentationMs || 0).toFixed(2), render: +(pr.renderMs || 0).toFixed(2),
            prepare: +(pr.renderPrepareMs || 0).toFixed(2), draw: +(pr.renderDrawMs || 0).toFixed(2),
            post: +(pr.renderPostMs || 0).toFixed(2), vfx: +(pr.vfxMs || 0).toFixed(2),
            ui: +(pr.uiMs || 0).toFixed(2), steps: pr.stepsThisFrame ?? null,
          };
        }
      } catch (_) { /* counters only */ }
      FH.fps.push(row);
      try { console.log(`[first-haul-page] fps ${row.fps} sim ${row.sim}`); } catch (_) { /* page console */ }
      FH.frames = 0;
      FH.fpsStart = now;
    }
    if (!FH.flags['first-wasp-visible']) {
      const rows = wasps();
      const vis = rows.find((w) => w.alive && w.screen && w.screen.on);
      if (vis) named('first-wasp-visible', { waspId: vis.id, dPlayer: vis.dPlayer, screen: vis.screen });
    }
    const obj = objectiveText();
    if (obj !== FH.lastObjective) {
      FH.lastObjective = obj;
      FH.objectives.push({ wall: Date.now(), sim: +simNow().toFixed(2), text: obj });
    }
    if (S.world && S.world.currentSectorId === 'sector_ceres_belt' && !FH.flags['arrival']) {
      named('arrival', { sectorId: S.world.currentSectorId });
    }
    requestAnimationFrame(frameLoop);
  };
  requestAnimationFrame(frameLoop);

  // ── final counters: the same residency read the Swarm capture reports ────────────────────────
  FH.final = () => {
    const out = {
      flags: { ...FH.flags },
      objectives: FH.objectives.slice(),
      voice: FH.voice.slice(),
      spawn: FH.spawnSummary,
      trigger: FH.trigger,
      resolved: FH.resolved || null,
      kills: FH.kills.slice(),
      throws: FH.throwIds.slice(),
      playerDeath: FH.playerDeath,
      fps: FH.fps.slice(),
      events: FH.events.slice(-200),
      status: snapshot(),
      wasps: wasps(),
      rocks: rocks(),
    };
    try {
      const render = S.render && S.render.renderer;
      const renderOwner = window.SF.registry && typeof window.SF.registry.get === 'function' ? window.SF.registry.get('render') : null;
      const m = render && (render.__sfResidencyManager || renderOwner?._residencyManager);
      const R = m && typeof m.snapshot === 'function' ? m.snapshot() : null;
      out.residency = R ? {
        visibleUnready: R.visibleUnready ?? null,
        presentedUnreadyAdmits: R.presentedUnreadyAdmits ?? null,
        presentedHoldRefusals: R.presentedHoldRefusals ?? null,
        visibleUnreadyDraws: R.visibleUnreadyDraws ?? null,
        textureUnreadyBodies: R.textureUnreadyBodies ?? null,
        textureUnreadyWorstPerFrame: R.textureUnreadyWorstPerFrame ?? null,
        textureUnreadyWorstFrames: R.textureUnreadyWorstFrames ?? null,
        textureUnreadyFrames: R.textureUnreadyFrames ?? null,
        textureUnreadyDraws: R.textureUnreadyDraws ?? null,
        textureUploadRequests: R.textureUploadRequests ?? null,
        textureUploads: R.textureUploads ?? null,
        textureFailOpen: R.textureFailOpen ?? null,
        textureFaults: Array.isArray(R.textureFaults) ? R.textureFaults.slice(0, 24) : [],
        presentedRefusalEpisodes: Array.isArray(R.presentedRefusalEpisodes) ? R.presentedRefusalEpisodes.slice(0, 48) : [],
        presentedRefusalByCulprit: Array.isArray(R.presentedRefusalByCulprit) ? R.presentedRefusalByCulprit.slice(0, 24) : [],
      } : null;
    } catch (e) { out.residency = { error: String(e && e.message || e).slice(0, 160) }; }
    try {
      const r = S.render && S.render.renderer;
      out.compile = r ? { refusals: r.__sfCompileRefusalCount | 0, fallbacks: r.__sfCompileFallbacks | 0, failOpen: r.__sfCompileFailOpen | 0 } : null;
    } catch (_) { out.compile = null; }
    return out;
  };
  return true;
}

// ------------------------------------------------------------------ node helpers
async function drainRecorder() {
  const d = await page.evaluate(() => ({ named: window.__fh.takeNamed(), fps: window.__fh.takeFps(), final: null })).catch(() => null);
  if (!d) return { named: [], fps: [] };
  for (const row of d.fps) appendFileSync(RAW, `${JSON.stringify({ kind: 'fps', ...row })}\n`);
  return d;
}
const status = async () => page.evaluate(() => window.__fh.status()).catch(() => null);
const clickButton = (source) => page.evaluate((src) => {
  const n = (s) => String(s || '').replace(/\s+/g, ' ').trim();
  const all = [...document.querySelectorAll('#screens button, #screens [role="button"], #ui-root button, #ui-root [role="button"]')]
    .filter((x) => x.offsetParent && !x.disabled);
  const b = all.find((x) => new RegExp(src, 'i').test(n(x.textContent)));
  if (!b) return null;
  b.click();
  return n(b.textContent).slice(0, 40);
}, source).catch(() => null);
async function clickPublic(selector) {
  const box = await page.evaluate((sel) => {
    const el = document.querySelector(sel);
    if (!el || el.disabled) return null;
    const r = el.getBoundingClientRect();
    if (!r || r.width < 2 || r.height < 2) return null;
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  }, selector).catch(() => null);
  if (!box) return false;
  aimGoal.x = box.x; aimGoal.y = box.y;
  await sleep(120);
  hand.trigger(true); await sleep(90); hand.trigger(false);
  await sleep(120);
  return true;
}
async function dismissOptionalPrompt() {
  return page.evaluate(() => {
    const buttons = [...document.querySelectorAll('#sf-prompt-deck button, #sf-prompt-deck [role="button"], #ui-root button, #screens button, #ui-root [role="button"], #screens [role="button"]')]
      .filter((b) => b && b.offsetParent && !b.disabled);
    const leave = buttons.find((b) => /Leave it for now|Decline and depart/i.test(String(b.textContent || '').replace(/\s+/g, ' ').trim()));
    if (!leave) return null;
    leave.click();
    return 'Leave it for now';
  }).catch(() => null);
}
async function dumpSaveFixture() {
  const started = Date.now();
  const slots = ['1', 'quick', 'autosave'];
  for (const slot of slots) {
    await page.evaluate((s) => { try { window.SF.registry.get('save')?.save(s); } catch (_) { /* save owner */ } }, slot).catch(() => {});
    await sleep(1200);
    const any = await page.evaluate((list) => list.some((s) => { try { return !!localStorage.getItem(`sf.save.${s}`); } catch (_) { return false; } }), slots).catch(() => false);
    if (any) break;
  }
  for (let i = 0; i < 60; i++) {
    const data = await page.evaluate((list) => {
      const index = (() => { try { return localStorage.getItem('sf.save.index'); } catch (_) { return null; } })();
      for (const slot of list) {
        let save = null;
        try { save = localStorage.getItem(`sf.save.${slot}`); } catch (_) { save = null; }
        if (save) return { save, index, slot };
      }
      return null;
    }, slots).catch(() => null);
    if (data && data.save) {
      writeFileSync(path.join(OUT, 'fixture-save.json'), data.save);
      writeFileSync(path.join(OUT, 'fixture-save-index.json'), data.index || '');
      writeFileSync(path.join(OUT, 'fixture-slot.json'), data.slot || '1');
      mark('fixture-save-dumped', { bytes: data.save.length, slot: data.slot, ms: Date.now() - started });
      return true;
    }
    await sleep(250);
  }
  report.notes.push('the dock save fixture was not written within 15 s');
  return false;
}
const aimGoal = { x: WANT.w / 2, y: WANT.h / 2 };
function aimAtPoint(p, fx = null, fy = null) {
  if (p && p.on && Number.isFinite(p.x) && Number.isFinite(p.y)) { aimGoal.x = p.x; aimGoal.y = p.y; }
  else if (fx != null) { aimGoal.x = fx; aimGoal.y = fy; }
}

async function waitTitle(label) {
  await page.waitForLoadState('domcontentloaded', { timeout: 180_000 });
  if (LOAD_FIXTURE) {
    try {
      const save = readFileSync(path.join(LOAD_FIXTURE, 'fixture-save.json'), 'utf8');
      const index = readFileSync(path.join(LOAD_FIXTURE, 'fixture-save-index.json'), 'utf8');
      const slot = existsSync(path.join(LOAD_FIXTURE, 'fixture-slot.json'))
        ? readFileSync(path.join(LOAD_FIXTURE, 'fixture-slot.json'), 'utf8').trim() || '1'
        : '1';
      await page.evaluate(({ saveText, indexText, slotId }) => {
        try {
          localStorage.setItem(`sf.save.${slotId}`, saveText);
          if (indexText) localStorage.setItem('sf.save.index', indexText);
          return true;
        } catch (_) { return false; }
      }, { saveText: save, indexText: index, slotId: slot });
      mark(`${label}-fixture-seed`, { bytes: save.length });
      await page.reload({ waitUntil: 'domcontentloaded' });
      await page.waitForLoadState('domcontentloaded', { timeout: 180_000 });
    } catch (e) {
      report.notes.push(`the dock fixture could not be seeded: ${String(e && e.message || e).slice(0, 200)}`);
    }
  }
  // Seed the show machine's own settings into this isolated profile before the game builds its
  // registry, so the title warm runs at the same quality the lead will see. A reload is required
  // because the profile is read at boot. If the first boot is wedged, the evaluate is bounded and
  // the wait below still reports where it stopped.
  if (!LOAD_FIXTURE && SETTINGS_SEED && ownerSettings) {
    const have = await Promise.race([
      page.evaluate(() => { try { return localStorage.getItem('sf.settings.profile.v1'); } catch (_) { return null; } }),
      sleep(5000).then(() => null),
    ]).catch(() => null);
    if (have !== ownerSettings.text) {
      const wrote = await Promise.race([
        page.evaluate((text) => { try { localStorage.setItem('sf.settings.profile.v1', text); return true; } catch (_) { return false; } }, ownerSettings.text),
        sleep(5000).then(() => false),
      ]).catch(() => false);
      if (wrote) {
        mark(`${label}-settings-seed`);
        await page.reload({ waitUntil: 'domcontentloaded' });
        await page.waitForLoadState('domcontentloaded', { timeout: 180_000 });
      }
    }
  }
  await page.waitForFunction(() => !!(window.SF && window.SF.state && window.SF.bus), null, { timeout: 240_000 });
  const deadline = Date.now() + 240_000;
  let lastProbe = 0;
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
    if (Date.now() - lastProbe > 5000) {
      lastProbe = Date.now();
      const diag = await page.evaluate(() => {
        const boot = document.querySelector('#boot-overlay');
        const res = performance.getEntriesByType('resource')
          .filter((r) => /scenario|wholeSim|modelTruth|main\.js|registry/.test(r.name))
          .map((r) => ({ name: String(r.name).split('/').pop(), ms: Math.round(r.duration), transfer: r.transferSize, initiator: r.initiatorType }))
          .slice(-12);
        return {
          ready: document.readyState,
          bootText: boot ? String(boot.innerText || '').replace(/\s+/g, ' ').slice(0, 180) : null,
          sf: !!(window.SF && window.SF.state), menu: !!document.querySelector('[data-screen="mainMenu"]'),
          resources: res,
        };
      }).catch((e) => ({ error: String(e).slice(0, 200) }));
      log(`boot-wait ${JSON.stringify(diag).slice(0, 1400)}`);
    }
    if (Date.now() > deadline) throw new Error('main menu did not appear within 240 s');
    await sleep(250);
  }
  mark(`${label}-menu-in-dom`);
  const intro = await dismissCinematicIntro(page, () => {}, { timeout: 30_000 }).catch((e) => ({ error: String(e).slice(0, 120) }));
  await answerFirstRunPrompt(page, () => {}).catch(() => {});
  await page.waitForFunction(() => {
    const b = document.querySelector('[data-screen="mainMenu"] [data-action="swarm"], [data-screen="mainMenu"] [data-action="newGame"]');
    return !!b && !b.disabled && b.getAttribute('aria-disabled') !== 'true' && b.getClientRects().length > 0;
  }, null, { timeout: 90_000 });
  mark(`${label}-title-usable`, { intro });
}
const controlProbe = () => page.evaluate(() => {
  const S = window.SF.state;
  const me = S.entities?.get?.(S.playerId);
  return { live: S.mode === 'flight' && S.timeScale > 0 && S.render?.flightVeilHoldsSim !== true, playable: Number.isFinite(S.render?.firstPlayableFrameAt), speed: me?.vel ? Math.hypot(me.vel.x || 0, me.vel.z || 0) : 0, mode: S.mode };
}).catch(() => null);
async function timeToControl(label, pressedAt, { timeoutMs = 400_000, onPoll = null } = {}) {
  const out = { pressedAt, liveS: null };
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    const c = await controlProbe();
    if (c && c.live && c.playable) {
      out.liveS = +((Date.now() - pressedAt) / 1000).toFixed(2);
      mark(`${label}-live`, { s: out.liveS, mode: c.mode });
      break;
    }
    if (onPoll) await onPoll(c);
    await sleep(120);
  }
  report.times[label] = out;
  return out;
}

// ------------------------------------------------------------------ the run
try {
  const launchedAt = Date.now();
  report.times.launchedAt = launchedAt;
  if (RUNTIME === 'chromium') {
    const { chromium } = await import('playwright');
    const { quietChromium } = await import('./lib/quietLaunch.mjs');
    const server = await startGameServer();
    serverProc = server.child;
    browser = await quietChromium(chromium).launch({
      headless: true,
      args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'],
    });
    page = await browser.newPage({ viewport: { width: WANT.w, height: WANT.h }, deviceScaleFactor: WANT.dpr });
    mark('first-window', { s: +((Date.now() - launchedAt) / 1000).toFixed(2), runtime: 'chromium' });
    page.on('pageerror', (e) => { if (report.errors.length < 40) report.errors.push({ at: Date.now(), text: String(e.message || e).slice(0, 300) }); });
    page.on('console', (m) => {
      const t = m.text();
      if ((report.console ||= []).length < 300) report.console.push({ type: m.type(), at: Date.now(), text: t.slice(0, 400) });
      if (!report.graphics.renderer && t.includes('[render] GPU:')) report.graphics.renderer = t.slice(0, 300);
      if (m.type() === 'error' || m.type() === 'warning') log(`console ${m.type()} ${t.slice(0, 200)}`);
    });
    page.on('console', (m) => { const t = m.text(); if (/GPU brick/.test(t) && (report.bricks ||= []).length < 40) report.bricks.push({ at: Date.now(), text: t.slice(0, 400) }); });
    installCspSafePlaywrightPolling(page);
    await installFirstLightPromptHandler(page, () => {});
    await page.goto(server.baseUrl, { waitUntil: 'commit', timeout: 120_000 });
  } else {
    const { _electron: electron } = await loadPlaywright({ disposableScratch: true });
    app = await electron.launch(iso.options);
    ownedRuntime = { electronApp: app, childProcess: app.process() };
    ownedRuntime.processMonitor = createElectronProcessMonitor(ownedRuntime);
    page = await app.firstWindow({ timeout: 180_000 });
    ownedRuntime.page = page;
    mark('first-window', { s: +((Date.now() - launchedAt) / 1000).toFixed(2), runtime: 'electron' });
    const tracker = createElectronCanonicalUrlTracker(page, { bootstrapTimeoutMs: 90_000, allowAnyLoopbackPort: true });
    ownedRuntime.canonicalUrlTracker = tracker;
    ownedRuntime.rootUrl = assertIsolatedElectronRootUrl(await tracker.waitForCanonicalRoot(90_000));
    installCspSafePlaywrightPolling(page);
    await installFirstLightPromptHandler(page, () => {});
    page.on('pageerror', (e) => { if (report.errors.length < 40) report.errors.push({ at: Date.now(), text: String(e.message || e).slice(0, 300) }); });
    page.on('console', (m) => {
      const t = m.text();
      if ((report.console ||= []).length < 300) report.console.push({ type: m.type(), at: Date.now(), text: t.slice(0, 400) });
      if (!report.graphics.renderer && t.includes('[render] GPU:')) report.graphics.renderer = t.slice(0, 300);
      if (m.type() === 'error' || m.type() === 'warning') log(`console ${m.type()} ${t.slice(0, 200)}`);
    });
    page.on('console', (m) => { const t = m.text(); if (/GPU brick/.test(t) && (report.bricks ||= []).length < 40) report.bricks.push({ at: Date.now(), text: t.slice(0, 400) }); });
  }

  await waitTitle('boot');
  report.times.launchToTitleS = +((Date.now() - launchedAt) / 1000).toFixed(2);

  if (!await page.evaluate(() => typeof window.SF.simLaneDiag === 'function')) {
    await page.waitForFunction(() => typeof window.SF.simLaneDiag === 'function', null, { timeout: 120_000 }).catch(() => {
      report.notes.push('no sim worker lane (simLaneDiag missing): the game fell back to the main-thread simulation');
    });
  }
  cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setFocusEmulationEnabled', { enabled: true }).catch(() => {});
  let realm = await page.evaluate(() => ({ w: innerWidth, h: innerHeight, dpr: devicePixelRatio, coi: globalThis.crossOriginIsolated === true, search: location.search }));
  if (!(realm.w === WANT.w && realm.h === WANT.h && Math.abs(realm.dpr - WANT.dpr) < 0.01)) {
    report.notes.push(`window opened at ${realm.w}x${realm.h}@${realm.dpr}; forced to ${WANT.w}x${WANT.h}@${WANT.dpr} through a device-metrics override`);
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: WANT.w, height: WANT.h, deviceScaleFactor: WANT.dpr, mobile: false });
    await sleep(800);
    realm = { ...(await page.evaluate(() => ({ w: innerWidth, h: innerHeight, dpr: devicePixelRatio, coi: globalThis.crossOriginIsolated === true, search: location.search }))), sizedBy: 'device-metrics override' };
  }
  report.realm = realm;
  const t1 = Date.now(); const pageNow = await page.evaluate(() => performance.now()); const t2 = Date.now();
  pageClockOffset = pageNow - (t1 + t2) / 2;
  await page.evaluate(installRecorder);
  const vp = { w: WANT.w, h: WANT.h };
  hand = createHand(cdp, vp, { aim: () => aimGoal });
  hand.start();
  await shot('title');

  // ── New Game through the ordinary door, or Continue from the dock fixture ───────────────────
  let st;
  if (LOAD_FIXTURE) {
    const pressAt = mark('continue-press');
    await page.evaluate(() => { document.querySelector('[data-screen="mainMenu"] [data-action="continue"]')?.click(); });
    await timeToControl('playToControl', pressAt, {
      onPoll: async () => {
        await page.evaluate(() => {
          const ok = document.querySelector('#sf-confirm-root .sf-confirm__ok');
          if (ok && ok.getClientRects().length) { ok.click(); return; }
          const cont = document.querySelector('[data-screen="mainMenu"] [data-action="continue"]');
          if (cont && cont.getClientRects().length && !cont.disabled) cont.click();
        }).catch(() => {});
      },
    });
    report.times.launchToFirstControlS = +(((report.times.playToControl.liveS ?? NaN) * 1000 + (pressAt - report.times.launchedAt)) / 1000).toFixed(2);
    await sleep(1500);
    st = await status();
    report.seedUsed = await page.evaluate(() => window.SF.state.meta && window.SF.state.meta.seed).catch(() => null);
    await shot('fixture-control');
    if (!st || !st.player) throw new Error('no live player after the dock fixture loaded');
  } else {
    const pressAt = mark('new-game-press');
    await page.evaluate(() => { document.querySelector('[data-screen="mainMenu"] [data-action="newGame"]')?.click(); });
    const seedScreen = await page.waitForSelector('#sf-ng-seed', { timeout: 60_000 }).then(() => true).catch(() => false);
    if (seedScreen) {
      await page.evaluate((seed) => {
        const el = document.querySelector('#sf-ng-seed');
        if (!el) return;
        el.value = String(seed);
        el.dispatchEvent(new Event('input', { bubbles: true }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
      }, SEED);
      report.notes.push(`New Game seed ${SEED} typed into the New Game screen's own seed field so before/after captures deal the same encounter roster`);
    } else {
      report.notes.push('the New Game seed field was not found; the game rolled its own seed (recorded in timeline.json)');
    }
    await timeToControl('playToControl', pressAt, {
      onPoll: async () => {
        await page.evaluate(() => {
          const ok = document.querySelector('#sf-confirm-root .sf-confirm__ok');
          if (ok && ok.getClientRects().length) { ok.click(); return; }
          const launch = [...document.querySelectorAll('#screens button')].find((x) => x.offsetParent && !x.disabled && /^launch/i.test((x.textContent || '').trim()));
          if (launch) launch.click();
        }).catch(() => {});
      },
    });
    report.times.launchToFirstControlS = +(((report.times.playToControl.liveS ?? NaN) * 1000 + (pressAt - report.times.launchedAt)) / 1000).toFixed(2);
    await sleep(1200);
    st = await status();
    report.seedUsed = await page.evaluate(() => window.SF.state.meta && window.SF.state.meta.seed).catch(() => null);
    await shot('adventure-control');
    if (!st || !st.player) throw new Error('no live player after New Game');
  }

  // ── the ordinary route to the first job: fly to Helios, dock, accept, undock ────────────────
  // The opening latch lesson (beat 10) is not this beat; the probe flies the station waypoint the
  // game already paints and docks with E, then uses the Jobs board's own rows.
  let phase = LOAD_FIXTURE ? 'undock' : 'latch';
  let phaseAt = Date.now();
  let actionAt = 0;
  let dockAt = 0;
  let dockPresses = 0;
  let linePresses = 0;
  let reelStartedAt = 0;
  let jobState = 'closed';
  let initialMissionCount = null;
  let gateArmTried = false;
  let jumpArmed = false;
  let arrivalAt = 0;
  let gateReachedAt = 0;
  let lastReplotAt = 0;
  // The chart re-plot is the player-real recovery the let-go toast names: open the chart, find the
  // gate, Set Waypoint, verify the lane computer took the helm. Boot5 plotted a wreck because the
  // result list was trusted blind — now the armed waypoint label must read as the gate/ceres or the
  // attempt counts as failed and is retried next pass.
  const armCeresGate = async () => {
    hand.releaseAll();
    const gate = await TRAVEL_PUBLIC_HELPERS.readNearestGate(page, 'sector_ceres_belt').catch(() => null);
    if (!gate?.name) return false;
    await page.keyboard.press('KeyN').catch(() => {});
    if (!await TRAVEL_PUBLIC_HELPERS.waitVisibleSafe(page, '[data-screen="galaxyMap"]', 8000)) return false;
    await TRAVEL_PUBLIC_HELPERS.searchAndSelect(page, gate.name, /gate/i).catch(() => {});
    const setWaypoint = page.getByRole('button', { name: 'Set Waypoint', exact: true }).first();
    if (!await setWaypoint.isVisible().catch(() => false)) { await page.keyboard.press('Escape').catch(() => {}); return false; }
    await TRAVEL_PUBLIC_HELPERS.clickPersistentButton(page, setWaypoint).catch(() => {});
    const armed = await page.waitForFunction(() => {
      const ap = window.SF?.state?.nav?.autopilot;
      return !!(ap && ap.active === true && ap.target);
    }, null, { timeout: 8000 }).then(() => true).catch(() => false);
    await page.locator('[data-screen="galaxyMap"]').waitFor({ state: 'hidden', timeout: 6000 }).catch(() => {});
    await page.locator('#gl-canvas').focus().catch(() => {});
    if (!armed) return false;
    // verify the plot names the gate run, not a wreck or cache on the same chart
    const wpLabel = await page.evaluate(() => window.SF?.state?.nav?.waypoint?.label || '').catch(() => '');
    if (wpLabel && !/gate|ceres/i.test(wpLabel)) { mark('replot-wrong-target', { label: wpLabel }); return false; }
    return true;
  };

  let combatSince = 0;
  let manualAt = 0;
  let lastAimTarget = null;
  let latchAttempts = 0;
  let lastLatchAt = 0;
  let throwAimAt = 0;
  let carryingRock = null;
  let thrownAt = 0;
  let lastThrowCheck = 0;
  let fightStartedAt = 0;
  let ambushSeen = false;
  let disengageUntil = 0;
  let objectiveAfterFight = null;
  let lastFrameShotAt = 0;
  let lastGateRead = 0;
  let lastPromptDismiss = 0;
  let gateRead = null;
  let serviceDoors = null;
  let serviceIndex = 0;
  let ceresJobState = 'closed';
  let ceresMissionBase = null;
  const wallCap = Date.now() + MAX_MIN * 60_000;
  const beatTimes = {};
  const beat = async (key, extra = {}) => {
    if (beatTimes[key]) return;
    const s = await status();
    beatTimes[key] = { wallS: +((Date.now() - (report.times.playToControl.pressedAt || Date.now())) / 1000).toFixed(2), simS: s?.sim ?? null, objective: s?.objective || '', ...extra };
    mark(`beat-${key}`, beatTimes[key]);
    await shot(`beat-${key}`, { beat: key });
  };

  while (Date.now() < wallCap) {
    st = await status();
    if (!st) { await sleep(180); continue; }
    const now = Date.now();
    if (st.player && st.player.alive === false) {
      report.notes.push(`the player died at sim ${st.sim} during ${phase}`);
      phase = 'ended';
      break;
    }

    // one frame per second while the ship is flying the road or fighting
    if (st.mode === 'flight' && !st.docked && now - lastFrameShotAt >= 1000 && ['road', 'engage', 'resume', 'gate-approach', 'jump', 'second-leg'].includes(phase)) {
      lastFrameShotAt = now;
      await shot(`t${String(Math.round((now - wallCap) / 1000 + MAX_MIN * 60)).padStart(4, '0')}`, { sim: st.sim, phase });
    }

    // A side decision (the Empty Seat recovery on the same road) must not hold the ambush's
    // screen. Declining it is a public choice and leaves the first haul beat clean.
    if (['road', 'engage', 'resume', 'gate-approach', 'second-leg'].includes(phase) && now - lastPromptDismiss > 2500) {
      lastPromptDismiss = now;
      const dismissed = await dismissOptionalPrompt();
      if (dismissed) mark('prompt-dismissed', { prompt: dismissed, sim: st.sim });
    }

    // named beat frames the in-page recorder flagged
    const drained = await drainRecorder();
    for (const row of drained.named) {
      const label = row.label;
      if (label === 'ambush-trigger' || label === 'wasps-spawned') ambushSeen = true;
      if (label === 'ambush-armed' || label === 'wasps-spawned' || label === 'ambush-trigger' || label === 'first-wasp-visible' || label === 'first-wasp-attack' || label === 'latch' || label === 'throw-hit' || label === 'last-wasp-down' || label === 'arrival' || label === 'player-death') {
        await shot(label, { sim: row.sim, wasps: row.wasps?.length ?? null, objective: row.objective || null, extra: { source: row.source || null, count: row.count ?? null } });
        if (label === 'ambush-armed') beatTimes['ambush-armed'] = { wallS: +((now - (report.times.playToControl.pressedAt || now)) / 1000).toFixed(2), simS: row.sim, objective: row.objective, source: row.source || null, armedByApproach: row.armedByApproach !== false };
        if (label === 'wasps-spawned') beatTimes['wasps-spawned'] = { wallS: +((now - (report.times.playToControl.pressedAt || now)) / 1000).toFixed(2), simS: row.sim, count: row.count ?? null };
        if (label === 'first-wasp-visible') beatTimes['first-wasp-visible'] = { wallS: +((now - (report.times.playToControl.pressedAt || now)) / 1000).toFixed(2), simS: row.sim, waspId: row.waspId ?? null };
        if (label === 'first-wasp-attack') beatTimes['first-wasp-attack'] = { wallS: +((now - (report.times.playToControl.pressedAt || now)) / 1000).toFixed(2), simS: row.sim, ownerId: row.ownerId ?? null };
        if (label === 'latch') beatTimes['latch'] = { wallS: +((now - (report.times.playToControl.pressedAt || now)) / 1000).toFixed(2), simS: row.sim, targetId: row.targetId ?? null };
        if (label === 'throw-hit') beatTimes['throw-hit'] = { wallS: +((now - (report.times.playToControl.pressedAt || now)) / 1000).toFixed(2), simS: row.sim, waspId: row.waspId ?? null, rockId: row.rockId ?? null };
        if (label === 'last-wasp-down') beatTimes['last-wasp-down'] = { wallS: +((now - (report.times.playToControl.pressedAt || now)) / 1000).toFixed(2), simS: row.sim, kills: row.kills ?? null };
        if (label === 'arrival') beatTimes['arrival'] = { wallS: +((now - (report.times.playToControl.pressedAt || now)) / 1000).toFixed(2), simS: row.sim, sectorId: row.sectorId ?? null };
      }
    }

    if (phase === 'latch') {
      if (st.line && st.line.active && st.rock && st.line.targetId === st.rock.id) {
        phase = 'reel'; phaseAt = now; reelStartedAt = now; await hand.down('KeyF');
        await beat('latched-rock', { target: st.line.targetId, linePresses });
      } else {
        aimAtPoint(st.rock && st.rock.screen, WANT.w / 2 - 120, WANT.h / 2 - 110);
        if (now - actionAt > 850) { await hand.tap('KeyF'); linePresses += 1; actionAt = now; }
        if (now - phaseAt > 35_000) { report.notes.push('the opening latch did not land within 35 s'); phase = 'ended'; break; }
      }
    } else if (phase === 'reel') {
      if (!st.line || !st.line.active) { await hand.up('KeyF'); phase = 'latch'; phaseAt = now; }
      else if ((st.line.restLength != null && st.line.restLength <= 62) || now - reelStartedAt > 4500) {
        await hand.up('KeyF');
        await beat('reeled-rock', { restLength: st.line.restLength });
        phase = 'throw-aim'; phaseAt = now;
      }
    } else if (phase === 'throw-aim') {
      aimAtPoint(st.wreck && st.wreck.screen, WANT.w / 2 + 150, WANT.h / 2 - 80);
      if (now - phaseAt > 450) { await hand.tap('KeyF'); linePresses += 1; phase = 'throw-wait'; phaseAt = now; }
    } else if (phase === 'throw-wait') {
      if (!st.line || !st.line.active || st.throws > 0 || now - phaseAt > 2500) {
        await beat('thrown-rock', { throws: st.throws, lineActive: !!st.line?.active });
        phase = 'swing-wait'; phaseAt = now;
      }
    } else if (phase === 'swing-wait') {
      if (st.onboarding?.done?.includes('swing')
        || /dock at helios|berth|helios station/i.test(`${st.objective} ${st.waypoint?.reason || ''}`)
        || now - phaseAt > 7000) {
        await beat('swing-complete');
        phase = 'berth'; phaseAt = now; dockAt = 0;
      }
    } else if (phase === 'berth') {
      if (st.docked || st.mode === 'station') {
        hand.releaseAll();
        await beat('docked', { dockPresses });
        phase = 'station'; phaseAt = now;
      } else {
        const dist = Number.isFinite(st.waypoint?.d) ? st.waypoint.d : null;
        const speed = Number(st.speed) || 0;
        if (dist != null && dist < 520) {
          hand.up('KeyW');
          if (speed > 26) hand.down('KeyX'); else hand.up('KeyX');
        } else {
          hand.up('KeyX'); hand.down('KeyW');
        }
        const gap = st.dockInRange ? 1200 : 2500;
        if (now - dockAt > gap) { await hand.tap('KeyE'); dockPresses += 1; dockAt = now; }
        if (now - phaseAt > 180_000) { report.notes.push('did not dock within 180 s'); phase = 'ended'; break; }
      }
    } else if (phase === 'station') {
      if (initialMissionCount == null) initialMissionCount = st.missions?.activeCount ?? null;
      if (jobState === 'closed') {
        if (st.jobs?.mounted) { jobState = 'pick'; actionAt = 0; }
        else {
          const opened = await clickPublic('[data-cc-handoff="contracts"], [data-cc-door="contracts"]');
          jobState = opened ? 'opening' : 'closed'; if (opened) actionAt = now;
        }
      } else if (jobState === 'opening' && st.jobs?.mounted) { jobState = 'pick'; actionAt = 0; }
      else if (jobState === 'pick' && st.jobs?.rows > 0) {
        await clickPublic('.sx-ct-row.is-pick[data-mid], .sx-ct-row[data-mid]');
        await beat('job-read', { firstRow: st.jobs.firstRow, firstRowId: st.jobs.firstRowId });
        jobState = 'accept'; actionAt = now;
      } else if (jobState === 'accept' && st.jobs?.acceptVisible) {
        await clickPublic('.sx-ct-commit[data-accept]:not(:disabled)');
        jobState = 'accepted-wait'; actionAt = now;
      } else if (jobState === 'accepted-wait') {
        if ((st.missions?.activeCount ?? 0) > (initialMissionCount ?? 0)) {
          await beat('job-accepted', { activeIds: st.missions.activeIds });
          if (DUMP_SAVE) {
            const dumped = await dumpSaveFixture();
            if (dumped && STOP_AT_DOCK) {
              report.notes.push('stopped at the dock after dumping the fixture save');
              phase = 'ended';
              break;
            }
          }
          phase = 'undock'; phaseAt = now; actionAt = 0;
        } else if (now - actionAt > 5000) { jobState = st.jobs?.acceptVisible ? 'accept' : 'opening'; actionAt = now; }
      }
      if (now - phaseAt > 90_000 && phase === 'station') { report.notes.push('no first job accepted within 90 s docked'); phase = 'ended'; break; }
    } else if (phase === 'undock') {
      if (!st.docked && st.mode === 'flight') {
        await beat('undocked');
        phase = 'road'; phaseAt = now; actionAt = 0;
      } else if (now - actionAt > 1600) {
        const confirmed = await clickPublic('.sx-pop--dep [data-pop-launch]');
        if (!confirmed) await hand.tap('KeyE');
        actionAt = now;
      }
      if (now - phaseAt > 40_000 && phase === 'undock') { report.notes.push('undock control did not return to flight within 40 s'); phase = 'ended'; break; }
    } else if (phase === 'road') {
      if (!gateArmTried && now - actionAt > 3500) {
        actionAt = now;
        const armed = await armCeresGate();
        gateArmTried = armed;
        mark('gate-autopilot-armed', { armed });
      }
      // The encounter director's live record is worker-side; the main-thread mirror does not
      // carry it. The telegraph event does cross the bus, so the recorder's named row is the
      // signal that the fight is live. Take the helm on that same tick.
      if (ambushSeen && !fightStartedAt) {
        fightStartedAt = now;
        await beat('ambush-live', { wasps: (st.wasps || []).filter((w) => w.alive).length });
        phase = 'engage'; phaseAt = now;
      }
      if (now - phaseAt > 180_000) { report.notes.push('the first-haul ambush did not trigger within 180 s of undock'); phase = 'ended'; break; }
    } else if (phase === 'engage') {
      const wasps = (st.wasps || []).filter((w) => w.alive);
      const hull = st.player?.hull ?? 0;
      if (!wasps.length) {
        phase = 'resume'; phaseAt = now; continue;
      }
      // Take the helm: a manual axis cancels the flight computer.
      if (!manualAt) {
        manualAt = now;
        hand.releaseAll();
        hand.down('KeyW');
        await sleep(160);
        hand.up('KeyW');
      }
      const nearest = wasps.slice().sort((a, b) => (a.dPlayer ?? 1e9) - (b.dPlayer ?? 1e9))[0];
      const visible = wasps.filter((w) => w.screen && w.screen.on);
      const target = visible.slice().sort((a, b) => (a.dPlayer ?? 1e9) - (b.dPlayer ?? 1e9))[0] || nearest;
      lastAimTarget = target?.id ?? null;
      if (target && target.screen && target.screen.on) {
        aimAtPoint(target.screen, WANT.w / 2, WANT.h / 2 - 80);
        hand.up('KeyA'); hand.up('KeyD');
      } else if (target && Number.isFinite(target.noseErr)) {
        // The pack springs behind the pilot's line. Turn the hull toward it with the ordinary
        // helm keys; the mouse alone cannot face a contact that is off the glass.
        if (target.noseErr > 0.14) { hand.down('KeyD'); hand.up('KeyA'); }
        else if (target.noseErr < -0.14) { hand.down('KeyA'); hand.up('KeyD'); }
        else { hand.up('KeyA'); hand.up('KeyD'); }
        if (target.screen && Number.isFinite(target.screen.x) && Number.isFinite(target.screen.y)) {
          aimGoal.x = Math.max(24, Math.min(WANT.w - 24, target.screen.x));
          aimGoal.y = Math.max(24, Math.min(WANT.h - 24, target.screen.y));
        }
      }
      // A hurt pilot opens the range instead of dying in the pack: turn away, run for seven
      // seconds, let the shield come back, then rejoin. This is ordinary public input.
      const hullFrac = hull > 0 && st.player?.hullMax ? hull / st.player.hullMax : 1;
      if (!disengageUntil && hullFrac < 0.42) {
        disengageUntil = now + 7000;
        mark('disengage', { hull, hullMax: st.player?.hullMax ?? null });
      }
      if (disengageUntil && now < disengageUntil) {
        if (nearest) {
          aimGoal.x = WANT.w - (nearest.screen?.x ?? WANT.w / 2);
          aimGoal.y = WANT.h - (nearest.screen?.y ?? WANT.h / 2);
        }
        hand.up('KeyA'); hand.up('KeyD');
        hand.down('KeyW'); hand.up('KeyX'); hand.trigger(false);
        await sleep(140);
        continue;
      }
      if (disengageUntil && now >= disengageUntil) disengageUntil = 0;
      // Stay in the fight: close when far, brake when very close.
      const d = target?.dPlayer ?? 999;
      if (d > 260) { hand.down('KeyW'); hand.up('KeyX'); }
      else if (d < 110) { hand.up('KeyW'); hand.down('KeyX'); }
      else { hand.up('KeyW'); hand.up('KeyX'); }
      // Fire at the pack.
      hand.trigger(true);
      // The Line: latch a loose throwable rock when one is reachable and we are not already carrying.
      const carrying = st.line && st.line.active;
      if (carrying) {
        carryingRock = st.line.targetId;
        const rest = st.line.restLength;
        if (rest != null && rest > 60) { hand.down('KeyF'); }
        else {
          hand.up('KeyF');
          if (!throwAimAt) throwAimAt = now;
          if (now - throwAimAt > 350) {
            // Aim at the weakest visible Wasp: a rock finishing a hurt hull is the beat's kill.
            const throwTarget = wasps
              .filter((w) => w.alive && w.screen && w.screen.on)
              .sort((a, b) => ((a.hull ?? 999) - (b.hull ?? 999)) || ((a.dPlayer ?? 1e9) - (b.dPlayer ?? 1e9)))[0]
              || (target && target.screen && target.screen.on ? target : null);
            if (throwTarget) aimAtPoint(throwTarget.screen, WANT.w / 2, WANT.h / 2 - 80);
            await sleep(80);
            await hand.tap('KeyF');
            thrownAt = now;
            throwAimAt = 0;
          }
        }
      } else {
        hand.up('KeyF');
        if (now - lastLatchAt > 900 && latchAttempts < 8) {
          const rock = (st.rocks || []).filter((r) => r.throwable && r.screen && r.screen.on).sort((a, b) => a.dPlayer - b.dPlayer)[0]
            || (st.rocks || []).filter((r) => r.throwable).sort((a, b) => a.dPlayer - b.dPlayer)[0];
          if (rock && rock.dPlayer < 420) {
            aimAtPoint(rock.screen, WANT.w / 2 - 120, WANT.h / 2 - 110);
            await sleep(120);
            await hand.tap('KeyF');
            latchAttempts += 1;
            lastLatchAt = now;
          }
        }
      }
      if (now - phaseAt > 150_000) { report.notes.push('the ambush fight ran past 150 s'); phase = 'ended'; break; }
    } else if (phase === 'resume') {
      if (!objectiveAfterFight) {
        objectiveAfterFight = st.objective || '';
        await beat('objective-resumed', { objective: objectiveAfterFight, waspsLeft: (st.wasps || []).filter((w) => w.alive).length });
        await sleep(1200);
      }
      hand.releaseAll();
      hand.trigger(false);
      if (!gateArmTried && now - actionAt > 2500) {
        const armed = await armCeresGate();
        gateArmTried = armed;
        actionAt = now;
        mark('gate-rearmed-after-fight', { armed });
      }
      phase = 'gate-approach'; phaseAt = now;
    } else if (phase === 'gate-approach') {
      // Combat interrupts travel by design. The recovery the let-go toast names is the chart
      // re-plot; the probe takes that same path. While the computer is down and the re-plot is on
      // cooldown, fly the lane by hand with real bearing steering: st.nav is a WORLD position (an
      // earlier revision aimed the mouse at it as if it were screen pixels, which is why boot6
      // drifted dead into lawless space — the aim never happened at all).
      if (st.autopilot && st.autopilot.active !== true && st.mode === 'flight' && !st.docked) {
        if (now - lastReplotAt > 25_000) {
          lastReplotAt = now;
          const armed = await armCeresGate();
          mark('replot-attempt', { armed });
          if (armed) { phaseAt = now; continue; }
        }
        const rot = st.player?.rot;
        if (st.nav && Number.isFinite(st.nav.x) && Number.isFinite(st.nav.z) && Number.isFinite(rot) && st.player?.pos) {
          const dx = st.nav.x - st.player.pos.x;
          const dz = st.nav.z - st.player.pos.z;
          const bearing = Math.atan2(dz, dx);
          const err = Math.atan2(Math.sin(bearing - rot), Math.cos(bearing - rot));
          if (err > 0.12) { hand.down('KeyD'); hand.up('KeyA'); }
          else if (err < -0.12) { hand.down('KeyA'); hand.up('KeyD'); }
          else { hand.up('KeyA'); hand.up('KeyD'); }
        }
        hand.down('KeyW');
      } else { hand.up('KeyA'); hand.up('KeyD'); }
      if (now - lastGateRead > 900) {
        lastGateRead = now;
        gateRead = await TRAVEL_PUBLIC_HELPERS.readNearestGate(page, 'sector_ceres_belt').catch(() => null);
      }
      const gate = gateRead;
      if ((gate?.inRange || (gate?.dist ?? Infinity) <= 150 || (st.waypoint?.d ?? Infinity) <= 160) && !gateReachedAt) {
        gateReachedAt = now;
        await beat('gate-reached', { gateDistance: +(gate?.dist ?? st.waypoint?.d ?? 0).toFixed(1) });
        phase = 'jump'; phaseAt = now; actionAt = 0;
      }
      if (now - phaseAt > 480_000) { report.notes.push('did not reach the Ceres gate after the fight'); phase = 'ended'; break; }
    } else if (phase === 'jump') {
      if (!jumpArmed) {
        hand.releaseAll();
        await page.keyboard.press('KeyM').catch(() => {});
        if (await TRAVEL_PUBLIC_HELPERS.waitVisibleSafe(page, '[data-screen="galaxyMap"]', 8000)) {
          await TRAVEL_PUBLIC_HELPERS.searchAndSelect(page, 'Ceres Belt', /sector|ceres/i).catch(() => {});
          const jumpBtn = page.getByRole('button', { name: /Set Course & Jump|^Jump$/i }).first();
          if (await jumpBtn.isVisible().catch(() => false)) {
            await TRAVEL_PUBLIC_HELPERS.clickPersistentButton(page, jumpBtn).catch(() => {});
            jumpArmed = true;
          }
        }
        actionAt = now;
      }
      if (st.sectorId === 'sector_ceres_belt' && !arrivalAt) {
        arrivalAt = now;
        await beat('arrival', { sectorId: st.sectorId });
        phase = 'ceres-berth'; phaseAt = now; dockAt = 0;
      }
      if (now - phaseAt > 150_000) { report.notes.push('the first jump did not arrive at Ceres within 150 s'); phase = 'ended'; break; }
    } else if (phase === 'ceres-berth') {
      if (st.docked || st.mode === 'station') {
        hand.releaseAll();
        await beat('ceres-docked', { dockPresses });
        phase = 'ceres-services'; phaseAt = now; actionAt = 0;
      } else {
        // The player-real path: E on the berth chip hands the approach to the berth autopilot,
        // and the probe then keeps its hands OFF — every manual thrust cancels the computer, which
        // is exactly how boot2 burned 240 s thrusting blind (aimGoal was fed st.nav.y, a field
        // that has never existed; nav carries world x/z). E again only when the computer is down.
        const apActive = st.autopilot && st.autopilot.active === true;
        if (st.dockInRange) {
          hand.releaseAll();
          if (now - dockAt > 1200) { await hand.tap('KeyE'); dockPresses += 1; dockAt = now; }
        } else if (!apActive) {
          if (now - dockAt > 3000) { await hand.tap('KeyE'); dockPresses += 1; dockAt = now; }
        }
        if (now - phaseAt > 240_000) { report.notes.push('did not dock at Ceres within 240 s of arrival'); phase = 'ended'; break; }
      }
    } else if (phase === 'ceres-services') {
      // Walk the concourse doors a stranger would open, one capture each, then take the next job.
      if (serviceDoors === null) {
        await shot('ceres-concourse', { sim: st.sim });
        serviceDoors = await page.$$eval('[data-cc-door]', (els) => els.map((e) => e.dataset.ccDoor).filter(Boolean)).catch(() => []);
        if (!serviceDoors.length && now - phaseAt < 12000) { serviceDoors = null; await sleep(900); continue; }
        mark('ceres-doors', { doors: serviceDoors });
        if (!serviceDoors.length) { serviceDoors = []; mark('ceres-no-doors-found', {}); }
      }
      if (serviceIndex < serviceDoors.length) {
        const door = serviceDoors[serviceIndex];
        const opened = await clickPublic(`[data-cc-door="${door}"]`);
        if (opened) {
          await sleep(1400);
          await shot(`ceres-service-${door}`, { sim: st.sim, door });
          await page.keyboard.press('Escape').catch(() => {});
          await sleep(700);
        } else {
          mark('ceres-door-unopenable', { door });
        }
        serviceIndex += 1;
      } else if (ceresJobState === 'closed') {
        const opened = await clickPublic('[data-cc-handoff="contracts"], [data-cc-door="contracts"]');
        if (opened) { ceresJobState = 'opening'; actionAt = now; }
        else if (!actionAt) actionAt = now;
        else if (now - actionAt > 12000) { mark('ceres-contracts-door-missing', {}); ceresJobState = 'done'; }
      } else if (ceresJobState === 'opening') {
        if (st.jobs?.mounted) { ceresJobState = 'pick'; actionAt = now; }
        else if (now - actionAt > 8000) { mark('ceres-contracts-never-mounted', {}); ceresJobState = 'done'; }
      } else if (ceresJobState === 'pick') {
        if (!actionAt) actionAt = now;
        await shot('ceres-jobs-board', { sim: st.sim, rows: st.jobs?.rows ?? null });
        if (ceresMissionBase == null) ceresMissionBase = st.missions?.activeCount ?? 0;
        if ((st.jobs?.rows ?? 0) > 0) {
          await clickPublic('.sx-ct-row.is-pick[data-mid], .sx-ct-row[data-mid]');
          ceresJobState = 'accept'; actionAt = now;
        } else if (now - actionAt > 8000) {
          report.notes.push('the Ceres jobs board had no rows: no second job to take');
          mark('ceres-no-second-job', { rows: st.jobs?.rows ?? null });
          ceresJobState = 'done';
        }
      } else if (ceresJobState === 'accept') {
        if (st.jobs?.acceptVisible) {
          await clickPublic('.sx-ct-commit[data-accept]:not(:disabled)');
          ceresJobState = 'accepted-wait'; actionAt = now;
        } else if (now - actionAt > 8000) { mark('ceres-accept-never-visible', {}); ceresJobState = 'done'; }
      } else if (ceresJobState === 'accepted-wait') {
        if ((st.missions?.activeCount ?? 0) > (ceresMissionBase ?? 0)) {
          await beat('second-job-accepted', { activeIds: st.missions.activeIds });
          ceresJobState = 'done';
        } else if (now - actionAt > 8000) { mark('ceres-second-job-not-active', {}); ceresJobState = 'done'; }
      } else {
        // done with services: leave the station
        phase = 'ceres-undock'; phaseAt = now; actionAt = 0;
      }
      if (now - phaseAt > 150_000 && phase === 'ceres-services') { report.notes.push('Ceres services walk did not finish in 150 s'); phase = 'ended'; break; }
    } else if (phase === 'ceres-undock') {
      if (!st.docked && st.mode === 'flight') {
        await beat('ceres-undocked');
        phase = 'second-leg'; phaseAt = now; actionAt = 0;
      } else if (now - actionAt > 1600) {
        const confirmed = await clickPublic('.sx-pop--dep [data-pop-launch]');
        if (!confirmed) await hand.tap('KeyE');
        actionAt = now;
      }
      if (now - phaseAt > 40_000 && phase === 'ceres-undock') { report.notes.push('Ceres undock did not return to flight within 40 s'); phase = 'ended'; break; }
    } else if (phase === 'second-leg') {
      // Fly the painted objective by hand until the wall budget ends; capture is the point.
      // Steering is by real nose-error bearings — st.nav is a world position, not screen pixels.
      if (st.nav && Number.isFinite(st.nav.x) && Number.isFinite(st.nav.z)
        && Number.isFinite(st.player?.rot) && st.player?.pos) {
        const dx = st.nav.x - st.player.pos.x;
        const dz = st.nav.z - st.player.pos.z;
        const err = Math.atan2(Math.sin(Math.atan2(dz, dx) - st.player.rot), Math.cos(Math.atan2(dz, dx) - st.player.rot));
        if (err > 0.12) { hand.down('KeyD'); hand.up('KeyA'); }
        else if (err < -0.12) { hand.down('KeyA'); hand.up('KeyD'); }
        else { hand.up('KeyA'); hand.up('KeyD'); }
      }
      const dist = Number.isFinite(st.waypoint?.d) ? st.waypoint.d : null;
      const speed = Number(st.speed) || 0;
      if (dist != null && dist < 300) {
        hand.up('KeyW');
        if (speed > 20) hand.down('KeyX'); else hand.up('KeyX');
      } else {
        hand.up('KeyX'); hand.down('KeyW');
      }
    } else if (phase === 'ended') break;

    await sleep(140);
  }
  hand.releaseAll();
  report.phaseAtEnd = phase;
  report.beatTimes = beatTimes;
  report.objectiveAfterFight = objectiveAfterFight;

  // ── final reads ─────────────────────────────────────────────────────────────────────────────
  const final = await page.evaluate(() => window.__fh.final()).catch(() => null);
  report.final = final;
  const laneGeometry = buildLaneGeometry(LANE_HELIOS_CERES);
  const dead = laneGeometry.segments.find((s) => s.disrupted);
  const trigger = final?.trigger || null;
  const triggerPos = trigger?.pos || null;
  const alongOf = (pos) => {
    if (!pos) return null;
    const ax = laneGeometry.axis;
    return +((pos.x - laneGeometry.from.x) * ax.x + (pos.z - laneGeometry.from.z) * ax.z).toFixed(1);
  };
  const offAxisOf = (pos) => {
    if (!pos) return null;
    const ax = laneGeometry.axis;
    return +Math.abs((pos.x - laneGeometry.from.x) * -ax.z + (pos.z - laneGeometry.from.z) * ax.x).toFixed(1);
  };
  const spawn = final?.spawn || null;
  const kills = final?.kills || [];
  const throwIds = new Set((final?.throws || []).map((t) => t.id));
  const throwKills = kills.filter((k) => k.impactorId != null && throwIds.has(k.impactorId));
  const rocksAtTrigger = trigger?.rocksAtAnchor || trigger?.snapshot?.rocks || [];
  const rocksWithin250 = rocksAtTrigger.filter((r) => (Number.isFinite(r.d) ? r.d : Math.hypot(r.pos.x - triggerPos.x, r.pos.z - triggerPos.z)) <= 250);
  const throwableWithin250 = rocksWithin250.filter((r) => r.throwable === true);
  const fps = (final?.fps || []).map((r) => r.fps).filter(Number.isFinite).sort((a, b) => a - b);
  const pct = (arr, p) => (arr.length ? arr[Math.min(arr.length - 1, Math.floor(p * (arr.length - 1)))] : null);
  const triggerSim = trigger?.sim ?? null;
  const lastDownSim = beatTimes['last-wasp-down']?.simS ?? null;
  const windowFps = (final?.fps || [])
    .filter((r) => triggerSim != null && r.sim >= triggerSim - 8 && (lastDownSim == null || r.sim <= lastDownSim + 8))
    .map((r) => r.fps).filter(Number.isFinite).sort((a, b) => a - b);
  const residency = final?.residency || null;
  const timeline = {
    schema: 'spaceface.firstHaulTimeline.v1',
    generatedAt: new Date().toISOString(),
    commit: report.commit,
    seed: report.seedUsed ?? SEED,
    encounterId: ENCOUNTER_ID,
    route: 'New Game -> Helios berth -> first Ice Volatiles job -> undock -> gate autopilot along the Helios-Ceres ore lane',
    ambush: {
      armed: !!beatTimes['ambush-armed'],
      armedByApproach: !!(beatTimes['ambush-armed']?.armedByApproach),
      armSource: beatTimes['ambush-armed']?.source ?? null,
      armedAtSim: beatTimes['ambush-armed']?.simS ?? null,
      triggered: !!trigger,
      triggeredAtSim: trigger?.sim ?? null,
      triggerAlongWU: alongOf(triggerPos),
      triggerOffAxisWU: offAxisOf(triggerPos),
      deadSegmentMidAlongWU: alongOf(dead.midpoint),
      triggerDistanceToMidWU: triggerPos ? +Math.hypot(triggerPos.x - dead.midpoint.x, triggerPos.z - dead.midpoint.z).toFixed(1) : null,
      waspCount: spawn?.count ?? (final?.wasps || []).length,
      waspKinds: [...new Set((spawn?.wasps || []).map((w) => w.enemyId || w.archetype).filter(Boolean))],
      wasps: (spawn?.wasps || []).map((w) => ({ id: w.id, enemyId: w.enemyId, archetype: w.archetype, pos: w.pos, dPlayer: w.distToPlayerAtSpawn, onScreenAtSpawn: w.onScreenAtSpawn, blockedAtSpawn: w.blockedAtSpawn })),
      terrainLee: spawn?.terrainLee || null,
      rocksWithin250AtTrigger: rocksWithin250.length,
      throwableRocksWithin250AtTrigger: throwableWithin250.length,
      rocks: triggerPos ? rocksWithin250.map((r) => ({ id: r.id, type: r.type, radius: r.radius, mass: r.mass, throwable: r.throwable, d: Number.isFinite(r.d) ? r.d : +Math.hypot(r.pos.x - triggerPos.x, r.pos.z - triggerPos.z).toFixed(1) })) : [],
      firstWaspVisibleAtSim: beatTimes['first-wasp-visible']?.simS ?? null,
      firstWaspAttackAtSim: beatTimes['first-wasp-attack']?.simS ?? null,
      latchAtSim: beatTimes['latch']?.simS ?? null,
      throwHitAtSim: beatTimes['throw-hit']?.simS ?? null,
      throwKills: throwKills.length,
      kills,
      lastWaspDownAtSim: beatTimes['last-wasp-down']?.simS ?? null,
      playerDeathAtSim: final?.playerDeath?.sim ?? null,
      resolved: final?.resolved || null,
    },
    objective: {
      beforeFight: (final?.objectives || []).filter((o) => o.sim <= (trigger?.sim ?? 0)).slice(-1)[0]?.text ?? null,
      duringFight: (final?.objectives || []).filter((o) => o.sim >= (trigger?.sim ?? 0) && o.sim <= (beatTimes['last-wasp-down']?.simS ?? Infinity)).map((o) => o.text),
      afterFight: objectiveAfterFight,
      rows: final?.objectives || [],
    },
    words: final?.voice || [],
    residency: residency ? {
      refusedDraws: residency.visibleUnready,
      presentedHidden: residency.visibleUnreadyDraws,
      presentedHoldRefusals: residency.presentedHoldRefusals,
      presentedUnreadyAdmits: residency.presentedUnreadyAdmits,
      lateTextures: {
        bodies: residency.textureUnreadyBodies,
        worstPerFrame: residency.textureUnreadyWorstPerFrame,
        framesWithLate: residency.textureUnreadyFrames,
        unreadyDraws: residency.textureUnreadyDraws,
        uploadRequests: residency.textureUploadRequests,
        uploads: residency.textureUploads,
        failOpen: residency.textureFailOpen,
      },
      episodes: residency.presentedRefusalEpisodes || [],
      byCulprit: residency.presentedRefusalByCulprit || [],
      textureFaults: residency.textureFaults || [],
    } : null,
    pacing: {
      fpsLines: final?.fps || [],
      fpsP50: pct(fps, 0.5), fpsP95: pct(fps, 0.95), fpsMin: fps.length ? fps[0] : null,
      ambushWindow: { lines: (final?.fps || []).filter((r) => triggerSim != null && r.sim >= triggerSim - 8 && (lastDownSim == null || r.sim <= lastDownSim + 8)), fpsP50: pct(windowFps, 0.5), fpsP95: pct(windowFps, 0.95), fpsMin: windowFps.length ? windowFps[0] : null },
      frameCount: report.frames.length,
    },
    frames: report.frames,
    beats: beatTimes,
    notes: report.notes,
  };
  writeFileSync(path.join(OUT, 'timeline.json'), safeStringify(timeline));
  report.timeline = timeline;
  writeFileSync(path.join(OUT, 'report.json'), safeStringify(report));
  log(`timeline written to ${path.join(OUT, 'timeline.json')}`);
} catch (err) {
  report.failed = String(err && err.stack || err).slice(0, 2000);
  report.notes.push(`probe failed: ${String(err && err.message || err).slice(0, 300)}`);
  log(`FAILED ${report.failed}`);
  try { await shot('failure'); } catch (_) { /* best effort */ }
  try {
    const final = await page.evaluate(() => window.__fh.final()).catch(() => null);
    if (final) {
      report.final = final;
      const partial = {
        schema: 'spaceface.firstHaulTimeline.v1',
        partial: true,
        generatedAt: new Date().toISOString(),
        commit: report.commit,
        seed: report.seedUsed ?? SEED,
        failed: report.failed,
        notes: report.notes,
        beats: report.beatTimes || {},
        ambush: final.spawn || final.trigger ? {
          triggered: !!final.trigger,
          trigger: final.trigger || null,
          spawn: final.spawn || null,
          kills: final.kills || [],
          throws: final.throws || [],
          playerDeath: final.playerDeath || null,
        } : null,
        objectiveRows: final.objectives || [],
        words: final.voice || [],
        residency: final.residency || null,
        frames: report.frames,
      };
      writeFileSync(path.join(OUT, 'timeline.json'), safeStringify(partial));
      report.timeline = partial;
    }
  } catch (_) { /* best effort */ }
} finally {
  try { hand?.stop(); hand?.releaseAll(); } catch (_) { /* teardown */ }
  if (RUNTIME === 'chromium') {
    try { await browser?.close(); } catch (_) { /* gone */ }
    try { serverProc?.kill(); } catch (_) { /* gone */ }
  } else {
    try { if (ownedRuntime) report.cleanup = await closeOwnedElectronRuntime(ownedRuntime); else if (app) await app.close(); } catch (e) { report.cleanup = { pass: false, error: String(e).slice(0, 300) }; try { await app?.close(); } catch (_) { /* gone */ } }
    try { await iso?.cleanup({ runtimeClosed: true }); } catch (_) { /* profile */ }
  }
  writeFileSync(path.join(OUT, 'report.json'), safeStringify(report));
  const tl = report.timeline;
  if (tl) {
    const a = tl.ambush;
    console.log(`\nFIRST HAUL ${report.commit} seed ${tl.seed} ok=${!report.failed}`);
    console.log(`  ambush armed ${a.armed} (${a.armedByApproach ? 'approach' : 'trigger fallback'}) trigger ${a.triggered} at along ${a.triggerAlongWU} WU (dead mid ${a.deadSegmentMidAlongWU})`);
    console.log(`  wasps ${a.waspCount} kinds ${JSON.stringify(a.waspKinds)} spawn-on-screen ${a.wasps.filter((w) => w.onScreenAtSpawn).length} behind-cover ${a.wasps.filter((w) => w.blockedAtSpawn).length}`);
    console.log(`  rocks within 250 ${a.rocksWithin250AtTrigger} (throwable ${a.throwableRocksWithin250AtTrigger})`);
    console.log(`  latch ${a.latchAtSim} throw-hit ${a.throwHitAtSim} throw-kills ${a.throwKills} last-wasp-down ${a.lastWaspDownAtSim} player-death ${a.playerDeathAtSim}`);
    console.log(`  residency refused ${tl.residency?.refusedDraws} presented-hidden ${tl.residency?.presentedHidden} hold-refusals ${tl.residency?.presentedHoldRefusals}`);
    console.log(`  fps p50 ${tl.pacing.fpsP50} p95 ${tl.pacing.fpsP95} min ${tl.pacing.fpsMin} frames ${tl.pacing.frameCount}`);
    console.log(`  frames: ${report.frames.filter((f) => /^(ambush-armed|wasps-spawned|first-wasp-visible|first-wasp-attack|latch|throw-hit|last-wasp-down|arrival)/.test(f.label)).map((f) => f.file).join(', ')}`);
  } else {
    console.log(`\nFIRST HAUL FAILED: ${report.failed || report.notes.join(' | ')}`);
  }
  process.exit(report.failed ? 1 : 0);
}
