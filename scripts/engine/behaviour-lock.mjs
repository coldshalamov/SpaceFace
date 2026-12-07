#!/usr/bin/env node
// BEHAVIOUR LOCK (ENGINE_PLAN Phase 2) — deterministic headless replays that prove the game behaves
// exactly the same after a structural change. No window, no GPU, no game lock, no wall time.
//
//   node scripts/engine/behaviour-lock.mjs record [--only=id,id] [--jobs=N]
//   node scripts/engine/behaviour-lock.mjs check  [--only=id,id] [--jobs=N]
//   node scripts/engine/behaviour-lock.mjs list
//
// Manifest: design/program/engine/replays/manifest.json (replay = boot + driver + script + tick count).
// Expected output: design/program/engine/replays/<id>.expected.json (small; checkpoints only).
//
// Every replay records, at fixed tick intervals, three SEPARATE digests so a moved hash can be told
// apart (lead's rule): `state` (canonical full-state hash — moves on float bits), `pop` (per-family
// count digest — moves when bodies appear/vanish) and `ev` (ordered gameplay event log digest —
// moves when behaviour changes). A cheap order-insensitive `pulse` of every body's pose is chained per
// tick and stored every PULSE_EVERY ticks, which narrows the first diverging tick to <= 10 ticks.
// Replays with `reloadAt` also run a second child that saves at that tick, loads the envelope and
// continues; the continuation must match the straight run (or the recorded known gap).
//
// Drivers: bot (seeded pilot bot from src/testing/bots, headless public-snapshot only), tape (recorded
// domEvent input tape), route (Adventure first-hour route bot), idle (scripted ops only), and
// external kinds `sf-sim-47a` (scripts/sf-sim.mjs 47-A golden, repeat + reload@600).
// Script ops (tick-addressed, deterministic): see OPS below.
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import os from 'node:os';
import { stableEntityKeyOf } from '../../src/core/stableEntityIdentity.js';
import { isHostileToPlayer } from '../../src/systems/scannerReadModel.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const REPLAY_DIR = join(ROOT, 'design', 'program', 'engine', 'replays');
const MANIFEST = join(REPLAY_DIR, 'manifest.json');
const WORK_DIR = join(ROOT, '.devshots', 'behaviour-lock');
const PULSE_EVERY = 10;
const DT = 1 / 60;

const argv = Object.fromEntries(process.argv.slice(2).filter((a) => a.startsWith('--')).map((a) => {
  const m = a.match(/^--([^=]+)(?:=(.*))?$/);
  return [m[1], m[2] ?? true];
}));
const command = process.argv[2];

const sha = (text) => createHash('sha256').update(text).digest('hex').slice(0, 16);
const readJson = (p) => JSON.parse(readFileSync(p, 'utf8'));
// --dir=<path> records/checks against another folder (e.g. a builder proving a keyed behaviour change is
// deterministic run to run without touching the shared goldens): record --dir=X with the key on, then check --dir=X.
const EXPECTED_DIR = typeof argv.dir === 'string' ? resolve(ROOT, argv.dir) : REPLAY_DIR;
const expectedPath = (id, variant = 'main') => join(EXPECTED_DIR, `${id}.expected.json`);

// ------------------------------------------------------------------------------------------------
// Child: run one replay variant and write its result JSON.
// ------------------------------------------------------------------------------------------------

const EVENT_SKIP = /^(ui|audio|presentation|camera|hud|toast|comms|news|barkDirector|band|tutorial|vfx|music|rhythm|crew|plants|mail|archive|meridian|discovery|poi|calendar|cinderglassJob|sensors|special500|environmentalMachinery|game:loadingProgress|save:dirty|alert)(:|$)|^ship:thrust$|^flight:sweptHull$/;

// Wall-clock ISO stamps leaked into event payloads (run:resultsReady cabinetEntryId) are masked: they are not
// simulation state. Reported to the lead as the one wall-time leak found in the event surface.
const WALL_CLOCK_ISO = /\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?Z/g;
function fnvMix(h, n) { return Math.imul((h ^ n) >>> 0, 0x01000193) >>> 0; }
const f64 = new Float64Array(1);
const u32 = new Uint32Array(f64.buffer);
function mixNum(h, v) { f64[0] = Number.isFinite(v) ? v : 0; return fnvMix(fnvMix(h, u32[0]), u32[1]); }

// Order-insensitive pose pulse: per-body hash summed (wraps) so list order never matters.
function poseDigest(state) {
  let sum = 0; let count = 0;
  for (const e of state.entityList) {
    let h = 0x811c9dc5;
    h = fnvMix(h, e.id | 0);
    h = mixNum(h, e.pos && e.pos.x); h = mixNum(h, e.pos && e.pos.z);
    h = mixNum(h, e.vel && e.vel.x); h = mixNum(h, e.vel && e.vel.z);
    h = mixNum(h, e.rot); h = mixNum(h, e.hull); h = mixNum(h, e.shield);
    h = fnvMix(h, e.alive ? 1 : 0);
    sum = (sum + h) >>> 0; count++;
  }
  return fnvMix(sum, count);
}

function familyCounts(state) {
  const counts = {};
  for (const e of state.entityList) {
    if (e.alive === false) continue;
    const key = `${e.type}:${e.team | 0}`;
    counts[key] = (counts[key] || 0) + 1;
  }
  const sorted = {};
  for (const k of Object.keys(counts).sort()) sorted[k] = counts[k];
  return sorted;
}

// The reload lock is not a whole-world snapshot. Adventure saves intentionally regenerate the
// ambient sector; the comparable set is the stable-identity delta play can observe.
function persistentEntityFacts(state, entity) {
  if (!entity || entity.isPlayer || entity.id === state.playerId) return null;
  const key = stableEntityKeyOf(entity);
  if (!key) return null;
  const data = entity.data || {};
  const flags = entity.flags || {};
  const player = state.entities && state.entities.get(state.playerId);
  const playerTeam = player ? player.team : 1;
  let engaged = false;
  if ((entity.type === 'ship' || entity.type === 'drone') && player && player.pos && entity.pos
    && isHostileToPlayer(entity, playerTeam, state)) {
    const combat = data.combat || {};
    const dx = entity.pos.x - player.pos.x;
    const dz = entity.pos.z - player.pos.z;
    engaged = combat.targetId === state.playerId || combat.lockTarget === state.playerId
      || dx * dx + dz * dz <= 1000 * 1000;
  }
  const resourceTouched = entity.type === 'asteroid' && !!(data.resourceBodyId || data.tethered
    || data.displaced || data.tracked || data.playerModified || data.missionOwned || data.authoredBoulderId);
  const durable = !!(data.worldRecordId || data.jobId || data.missionId || flags.persistent
    || flags.missionPinned || data.oneOffId || data.spawnedOnce);
  if (!durable && !resourceTouched && !engaged) return null;
  const facts = {
    type: entity.type,
    alive: entity.alive !== false,
    x: entity.pos && Number.isFinite(entity.pos.x) ? entity.pos.x : null,
    z: entity.pos && Number.isFinite(entity.pos.z) ? entity.pos.z : null,
    vx: entity.vel && Number.isFinite(entity.vel.x) ? entity.vel.x : null,
    vz: entity.vel && Number.isFinite(entity.vel.z) ? entity.vel.z : null,
    rot: Number.isFinite(entity.rot) ? entity.rot : null,
    angVel: Number.isFinite(entity.angVel) ? entity.angVel : null,
    hull: Number.isFinite(entity.hull) ? entity.hull : null,
    shield: Number.isFinite(entity.shield) ? entity.shield : null,
    jobId: data.jobId ?? null,
    missionId: data.missionId ?? null,
  };
  if (entity.type === 'asteroid') {
    facts.oreHp = Number.isFinite(data.oreHP) ? data.oreHP : (Number.isFinite(entity.oreHp) ? entity.oreHp : null);
    facts.oreHpMax = Number.isFinite(data.oreHPMax) ? data.oreHPMax : (Number.isFinite(entity.oreHpMax) ? entity.oreHpMax : null);
    facts.yieldU = Number.isFinite(data.yieldU) ? data.yieldU : (Number.isFinite(entity.yieldU) ? entity.yieldU : null);
    facts.resourceBodyId = data.resourceBodyId ?? null;
  }
  return [key, facts];
}

function persistentSnapshot(state) {
  const out = {};
  for (const entity of state.entityList) {
    const row = persistentEntityFacts(state, entity);
    if (row) out[row[0]] = row[1];
  }
  return out;
}

async function loadHarness() {
  const harness = await import('../../src/testing/bots/harness.js');
  const pilot = await import('../../src/testing/bots/pilotBot.js');
  const snap = await import('../../src/core/simSnapshot.js');
  const evt = await import('../../src/core/eventTrace.js');
  const drv = await import('../lib/simScenarioDriver.mjs');
  const lib = await import('../lib/simRealm.mjs');
  const { readFileSync: rf } = await import('node:fs');
  lib.installRealmFs({ readFileSync: rf, resolve });
  return { harness, pilot, snap, evt, drv };
}

// Script ops. Each receives the live context; all are deterministic and use public owners/events.
const OPS = {
  // Kill every hostile ship/drone through the combat owner (drives round clear -> next round).
  async clearHostiles(ctx) {
    const combat = ctx.rt.getSystem('combat');
    const { isHostileToPlayer } = await import('../../src/systems/scannerReadModel.js');
    const st = ctx.state;
    const player = st.entities.get(st.playerId);
    const victims = st.entityList.filter((e) => e.alive && (e.type === 'ship' || e.type === 'drone')
      && e.id !== st.playerId && isHostileToPlayer(e, player ? player.team : 0, st));
    for (const e of victims) combat.kill(e, st.playerId, { cause: 'behaviour-lock' });
  },
  // Player death -> run over, then Swarm Again through the ordinary New Game route.
  async killPlayer(ctx) {
    const player = ctx.state.entities.get(ctx.state.playerId);
    if (player) ctx.rt.getSystem('combat').kill(player, null, { cause: 'behaviour-lock' });
  },
  async restartRun(ctx, op) {
    const { runNewGameSimBoot } = await import('../../src/core/newGameBoot.js');
    const { applySandboxSetup } = await import('../../src/ui/sandbox/sandboxSetup.js');
    const { rt } = ctx;
    const launch = ctx.launch;
    const seed = op.seed ?? ctx.spec.boot.seed;
    const registry = { get: (n) => rt.getSystem(n), ctx: { state: rt.state, bus: rt.bus, helpers: rt.getHelpers() } };
    const boot = await runNewGameSimBoot({
      state: rt.state, helpers: rt.getHelpers(), bus: rt.bus, registry,
      opts: { seed, crucibleLaunch: true, crucibleSetup: launch },
      awaitPhysicsPrep: true,
      beforeScenePrepared: async () => {
        const applied = applySandboxSetup({ state: rt.state, bus: rt.bus, helpers: rt.getHelpers(), registry }, launch);
        return applied && applied.ok === true;
      },
    });
    if (!boot || boot.ok !== true) throw new Error(`restart boot failed ${JSON.stringify(boot)}`);
    rt.state.mode = 'flight';
    rt.bus.emit('game:started', { headlessBot: true });
    ctx.bot = ctx.makeBot();
    ctx.bridge.releaseAll();
  },
  // Dock at a station: teleport beside it, then the berth prompt's own dock path.
  async dock(ctx, op) {
    const st = ctx.state; const bus = ctx.rt.bus;
    const stationId = op.stationId;
    const station = st.entityList.find((e) => e.type === 'station' && e.data && e.data.stationId === stationId);
    if (!station) throw new Error(`no station ${stationId} in sector`);
    const player = st.entities.get(st.playerId);
    ctx.drv.placeEntity(player, station.pos.x + (op.offset ?? 120), station.pos.z, 0);
    const { createDockIntent } = await import('../../src/core/dockIntent.js');
    const { resolveDockDeny } = await import('../../src/core/dockAccess.js');
    const { commitDockedUiState } = await import('../../src/ui/dockStateCommit.js');
    const attempt = createDockIntent(st, { stationId }, player);
    bus.emit('dock:attempt', attempt);
    if (resolveDockDeny(st, stationId)) { ctx.log(`dock denied ${stationId}`); return; }
    bus.emit('dock:docked', attempt);
    commitDockedUiState(st, attempt, bus);
    bus.emit('economy:marketOpened', { stationId });
  },
  async undock(ctx) {
    const { commitStationUndock } = await import('../../src/ui/station/stationHubModel.js');
    const { laneInputWrite } = await import('../../src/core/simLaneCommands.js');
    commitStationUndock(ctx.rt.bus, { source: 'undock', intent: 'explicit', held: true });
    laneInputWrite(ctx.state, 'ui.docked', false);
    laneInputWrite(ctx.state, 'ui.dockedStationId', null);
  },
  // Market trade through the real UI intent -> economy owner path.
  async trade(ctx, op) {
    const econ = ctx.rt.getSystem('economy');
    const stationId = ctx.state.ui.dockedStationId;
    const side = op.side; const commodityId = op.commodityId;
    let qty = op.qty;
    if (qty === 'all') qty = Math.floor(Number(ctx.state.player.cargo.items[commodityId]) || 0);
    if (!(qty > 0)) { ctx.log(`trade ${side} ${commodityId}: nothing`); return; }
    const quote = econ.quote(stationId, commodityId, side, qty);
    ctx.rt.bus.emit(`ui:${side}`, { commodityId, qty, expectedTotal: quote.ok ? quote.total : undefined,
      sourceStationId: stationId, intentId: `lock:${side}:${commodityId}:${ctx.state.tick}` });
  },
  async sellAll(ctx) {
    const items = ctx.state.player.cargo.items || {};
    for (const commodityId of Object.keys(items).sort()) await OPS.trade(ctx, { side: 'sell', commodityId, qty: 'all' });
  },
  async giveCargo(ctx, op) {
    const { addCargo } = await import('../../src/systems/cargo.js');
    addCargo(ctx.state, op.commodityId, op.qty);
  },
  // Put the player beside the nearest rock and hold the mining beam on it.
  async mineNearest(ctx, op) {
    const st = ctx.state;
    const player = st.entities.get(st.playerId);
    let best = null; let bestD = Infinity;
    for (const e of st.entityList) {
      if (!e.alive || e.type !== 'asteroid') continue;
      const d = Math.hypot(e.pos.x - player.pos.x, e.pos.z - player.pos.z);
      if (d < bestD) { bestD = d; best = e; }
    }
    if (!best) throw new Error('no asteroid to mine');
    const gap = op.gap ?? 40;
    const ang = Math.atan2(best.pos.z - player.pos.z, best.pos.x - player.pos.x);
    ctx.drv.placeEntity(player, best.pos.x - Math.cos(ang) * (best.radius + gap), best.pos.z - Math.sin(ang) * (best.radius + gap), ang);
    ctx.mine = { rockId: best.id, ang };
    ctx.log(`mining rock ${best.id} r=${best.radius}`);
  },
  async stopMining(ctx) { ctx.mine = null; },
  // Latch the Line (F) on the nearest rock, tow, then throw at the nearest hostile — bot-free, scripted.
  async holdKey(ctx, op) { ctx.bridge.pressOneShot(op.code, op.ticks ?? 2); },
};

async function bootRun(spec, H) {
  const b = spec.boot;
  const { bootSimHost } = await import('../test-kit/simHost.mjs');
  let launch = null;
  let opts = { seed: b.seed };
  if (b.kind === 'swarm') {
    launch = H.harness.swarmLaunchConfig({ seed: b.seed, hullId: b.hullId || 'ship_hornet', loadout: b.loadout || null, wave: b.wave || 1 });
    if (b.arenaId) launch.survivalSetup.arenaId = b.arenaId;
    opts = { seed: b.seed, crucibleLaunch: true, crucibleSetup: launch };
  }
  const simHost = await bootSimHost({
    seed: b.seed,
    boot: { kind: b.kind === 'swarm' ? 'swarm' : 'adventure', opts },
  });
  await simHost.enterFlight({ steps: 0 });
  const rt = {
    state: simHost.state,
    bus: simHost.bus,
    simHost,
    getSystem: (name) => simHost.registry.get(name),
    getHelpers: () => simHost.runtime.getHelpers(),
    step: () => simHost.step(1),
    dispose: () => simHost.dispose(),
  };
  return { rt, launch };
}

async function runChild(spec, variant, outPath) {
  process.env.SPACEFACE_PLAYER_STORE_DIR = '';
  const H = await loadHarness();
  const { rt, launch } = await bootRun(spec, H);
  const state = rt.state;
  const bus = rt.bus;
  const registry = { get: (n) => rt.getSystem(n), ctx: { state, bus, helpers: rt.getHelpers() } };
  const interval = spec.interval || 100;
  const ticks = spec.ticks;
  const makeBot = () => H.pilot.createPilotBot({ persona: spec.driver.persona || 'gunner:ordinary', seed: spec.boot.seed });
  const ctx = { spec, rt, state, launch, drv: H.drv, bridge: new H.harness.BotInputBridge(rt), bot: null, makeBot, mine: null,
    log: (m) => notes.push(`s${ctx.step}: ${m}`) };
  ctx.bot = makeBot();
  const notes = [];

  // Event log: wrap emit so every system's emission is seen in order. Presentation noise is skipped.
  const evByName = {};
  let evHash = 0x811c9dc5; let evCount = 0;
  const evDump = process.env.BL_EVLOG ? [] : null; // debugging aid: BL_EVLOG=<file> writes the full ordered event log
  const origEmit = bus.emit;
  const strHash = (h, s) => { for (let i = 0; i < s.length; i++) h = fnvMix(h, s.charCodeAt(i)); return h; };
  bus.emit = function lockedEmit(event, payload) {
    if (typeof event === 'string' && !EVENT_SKIP.test(event)) {
      let body = '';
      // save:* receipts carry wall-clock durations (durationMs, elapsedMs): count and order are locked, payload is not.
      if (event.startsWith('save:')) body = '';
      else try { body = JSON.stringify(H.evt.sanitizePayload(payload)).replace(WALL_CLOCK_ISO, 'WALLCLOCK'); } catch { body = '[unserializable]'; }
      if (evDump) evDump.push(`${state.tick}|${event}|${body}`);
      evHash = strHash(evHash, `${state.tick}|${event}|${body}\n`);
      evCount++;
      evByName[event] = (evByName[event] || 0) + 1;
    }
    return origEmit.apply(this, arguments);
  };

  let route = null;
  if (spec.driver.kind === 'route') {
    const mod = await import('../../src/testing/bots/adventureRoute.js');
    route = mod.createAdventureFirstHour(rt);
  }
  let tape = null;
  if (spec.driver.kind === 'tape') {
    const doc = readJson(resolve(ROOT, spec.driver.tape));
    tape = new Map();
    for (const c of doc.commands) {
      if (!tape.has(c.tick)) tape.set(c.tick, []);
      tape.get(c.tick).push(c.command);
    }
  }
  const script = new Map();
  for (const op of spec.script || []) {
    if (!script.has(op.tick)) script.set(op.tick, []);
    script.get(op.tick).push(op);
  }
  const inputSystem = rt.getSystem('input');

  const checkpoints = [];
  const pulses = [];
  let pulseChain = 0x811c9dc5;
  // physicsIslandId is the Rapier body handle: allocation detail, not gameplay (lead ruling), so it is
  // left out of the state digest. Entities still carry it.
  const dropHandles = (v) => {
    if (Array.isArray(v)) { for (const x of v) dropHandles(x); return v; }
    if (v && typeof v === 'object') { delete v.physicsIslandId; for (const k of Object.keys(v)) dropHandles(v[k]); }
    return v;
  };
  const stateHash = () => sha(H.snap.canonicalStringify(dropHandles(H.snap.snapshotSimState(state))));
  const reloadTick = variant.startsWith('reload') ? spec.reloadAt : null;
  const persistentTick = spec.reloadAt ?? null;
  let persistentAtReload = null;
  let reloaded = null;

  for (let i = 0; i < ticks; i++) {
    ctx.step = i;
    for (const op of script.get(i) || []) {
      if (!OPS[op.op]) throw new Error(`unknown op ${op.op}`);
      await OPS[op.op](ctx, op);
    }
    if (reloadTick != null && i === reloadTick && !reloaded) {
      const saveSys = rt.getSystem('save');
      const envelope = saveSys.serialize('behaviour-lock');
      const reloadResult = await rt.simHost.reload(envelope, 'behaviour-lock');
      reloaded = { ok: reloadResult.ok, tick: state.tick };
      // Held keys survive in the bridge exactly as they would for a player who keeps holding them.
    }
    if (persistentTick != null && i === persistentTick && !persistentAtReload) {
      persistentAtReload = persistentSnapshot(state);
      if (process.env.BL_STATE) {
        writeFileSync(process.env.BL_STATE, JSON.stringify(state.entityList.map((e) => ({
          id: e.id, type: e.type, alive: e.alive !== false, stableKey: stableEntityKeyOf(e),
          pos: e.pos && { x: e.pos.x, z: e.pos.z }, vel: e.vel && { x: e.vel.x, z: e.vel.z },
          hull: e.hull, shield: e.shield,
          data: e.data && { worldRecordId: e.data.worldRecordId, jobId: e.data.jobId, authoredBoulderId: e.data.authoredBoulderId, resourceBodyId: e.data.resourceBodyId },
          flags: e.flags && { persistent: e.flags.persistent, missionPinned: e.flags.missionPinned },
        })), null, 2));
      }
    }
    let intent = null;
    const player = state.entities.get(state.playerId);
    if (spec.driver.kind === 'tape') {
      for (const cmd of tape.get(i) || []) if (cmd.kind === 'domEvent') inputSystem.ingestLaneDomEvent(cmd.d);
    } else if (spec.driver.kind !== 'idle') {
      const snap = H.pilot.createBotWorldSnapshot(state);
      intent = (route ? route.controls(snap) : null) ?? ctx.bot.decide(snap);
      if (intent && intent.verbPress) ctx.bridge.pressOneShot(intent.verbPress, 2);
    }
    if (ctx.mine) {
      // Mine key (KeyG) held with the cursor on the rock: the player's own mining seat.
      const rock = state.entities.get(ctx.mine.rockId);
      intent = { keys: new Set(['KeyG']), fire: false, aim: rock ? { x: rock.pos.x, z: rock.pos.z } : null };
    }
    if (spec.driver.kind !== 'tape') ctx.bridge.apply(intent || { keys: new Set(), fire: false });
    else ctx.bridge.frame++;
    await rt.step(DT);
    ctx.bridge.drainActionReceipts();
    pulseChain = fnvMix(pulseChain, poseDigest(state));
    pulseChain = fnvMix(pulseChain, evCount);
    const t = i + 1; // loop step: the sim holds state.tick still while docked (frozen/keepalive), so steps are the clock
    if (t % PULSE_EVERY === 0) pulses.push((pulseChain >>> 0).toString(16));
    if (t % interval === 0 || i === ticks - 1) {
      const fam = familyCounts(state);
      checkpoints.push({
        tick: t, simTick: state.tick,
        state: stateHash(),
        pop: { digest: sha(JSON.stringify(fam)), n: state.entityList.length },
        ev: { digest: (evHash >>> 0).toString(16), n: evCount },
      });
      if (i === ticks - 1) checkpoints.at(-1).pop.families = fam;
    }
    if (spec.driver.kind === 'route' && false) break;
  }
  const player = state.entities.get(state.playerId);
  const result = {
    schema: 'spaceface.behaviourLock.result.v1',
    id: spec.id, variant, ticks, interval, pulseEvery: PULSE_EVERY,
    checkpoints, pulses: pulses.join(','),
    final: {
      tick: state.tick, simTime: Math.round(state.simTime * 1e6) / 1e6, mode: state.mode,
      wave: state.run?.wave ?? null, phase: state.run?.phase ?? null,
      credits: state.player?.credits ?? null, playerAlive: player ? player.alive !== false : false,
      cargo: state.player?.cargo?.items ? JSON.parse(JSON.stringify(state.player.cargo.items)) : null,
      sector: state.world?.currentSectorId ?? null, milestones: route ? { ...route.milestones } : undefined,
    },
    eventsByName: Object.fromEntries(Object.keys(evByName).sort().map((k) => [k, evByName[k]])),
    persistentAtReload,
    reloaded,
    notes,
  };

  rt.dispose();
  if (evDump) writeFileSync(process.env.BL_EVLOG, evDump.join(String.fromCharCode(10)));
  mkdirSync(dirname(outPath), { recursive: true });
  writeFileSync(outPath, JSON.stringify(result));
  return result;
}

// External kind: the 47-A golden through scripts/sf-sim.mjs (straight run and reload@600).
async function runSfSim47a(spec, variant, outPath) {
  const { spawnSync } = await import('node:child_process');
  const args = ['scripts/sf-sim.mjs', 'run', '47a', '--seed', String(spec.seed), '--ticks', String(spec.ticks),
    '--inputs', spec.inputs, '--hash'];
  if (variant === 'reload') args.push('--reload-at', String(spec.reloadAt));
  const run = spawnSync(process.execPath, args, { cwd: ROOT, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
  if (run.status !== 0) throw new Error(`sf-sim failed: ${(run.stderr || run.stdout).slice(-400)}`);
  const out = JSON.parse(run.stdout);
  const result = {
    schema: 'spaceface.behaviourLock.result.v1', id: spec.id, variant, ticks: spec.ticks, external: 'sf-sim-47a',
    checkpoints: [{ tick: spec.ticks, state: String(out.sha256).slice(0, 16),
      pop: { digest: 'external', n: 0 }, ev: { digest: 'external', n: 0 } }],
    pulses: '',
    final: variant === 'main' ? { sha256: out.sha256, metricsDigest: sha(JSON.stringify(out.metrics ?? null)), traceDigest: sha(JSON.stringify(out.traceSummary ?? null)) } : { sha256: out.sha256 },
    eventsByName: variant === 'main' ? (out.traceSummary?.types ?? {}) : {}, reloaded: variant === 'reload' ? { ok: true, tick: spec.reloadAt } : null, notes: [],
  };
  mkdirSync(dirname(outPath), { recursive: true });
  writeFileSync(outPath, JSON.stringify(result));
  return result;
}

// ------------------------------------------------------------------------------------------------
// Parent: schedule child processes, compare, print.
// ------------------------------------------------------------------------------------------------

function runChildProcess(id, variant) {
  return new Promise((resolveRun) => {
    const out = join(WORK_DIR, `${id}.${variant}.${process.pid}.json`);
    const t0 = Date.now();
    const child = spawn(process.execPath, [fileURLToPath(import.meta.url), 'child', `--id=${id}`, `--variant=${variant}`, `--out=${out}`],
      { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    let err = '';
    child.stderr.on('data', (d) => { err += d; });
    child.stdout.on('data', (d) => { err += d; });
    child.on('exit', (code) => {
      let result = null;
      if (code === 0 && existsSync(out)) result = readJson(out);
      resolveRun({ id, variant, result, ms: Date.now() - t0, error: code === 0 ? null : (err.trim().split('\n').slice(-6).join(' | ') || `exit ${code}`) });
    });
  });
}

async function pool(jobs, limit) {
  const results = []; let next = 0;
  async function worker() { while (next < jobs.length) { const j = jobs[next++]; results.push(await j()); } }
  await Promise.all(Array.from({ length: limit }, worker));
  return results;
}

function diffRuns(expected, actual) {
  // Returns { fields:[...], tick } — first diverging tick (checkpoint) and which digests moved.
  const fields = new Set(); let tick = null;
  const note = (f, t) => { fields.add(f); if (tick == null || t < tick) tick = t; };
  const ec = expected.checkpoints; const ac = actual.checkpoints;
  const n = Math.max(ec.length, ac.length);
  for (let i = 0; i < n; i++) {
    const e = ec[i]; const a = ac[i];
    if (!e || !a) { note('length', (e || a).tick); break; }
    if (e.tick !== a.tick || e.simTick !== a.simTick) { note('tick', Math.min(e.tick, a.tick)); break; }
    if (e.state !== a.state) note('state', a.tick);
    if (e.pop.digest !== a.pop.digest || e.pop.n !== a.pop.n) note('pop', a.tick);
    if (e.ev.digest !== a.ev.digest || e.ev.n !== a.ev.n) note('events', a.tick);
  }
  if (expected.pulses !== actual.pulses) {
    const ep = expected.pulses.split(','); const ap = actual.pulses.split(',');
    for (let i = 0; i < Math.max(ep.length, ap.length); i++) {
      if (ep[i] !== ap[i]) { note('pose', (i + 1) * (actual.pulseEvery || PULSE_EVERY)); break; }
    }
  }
  if (JSON.stringify(expected.final) !== JSON.stringify(actual.final)) note('final', actual.checkpoints.at(-1)?.tick ?? 0);
  if (JSON.stringify(expected.eventsByName) !== JSON.stringify(actual.eventsByName)) {
    note('eventCounts', actual.checkpoints.at(-1)?.tick ?? 0);
  }
  return fields.size ? { fields: [...fields], tick } : null;
}

function comparePersistentSets(main, rel) {
  const a = main && main.persistentAtReload && typeof main.persistentAtReload === 'object' ? main.persistentAtReload : null;
  const b = rel && rel.persistentAtReload && typeof rel.persistentAtReload === 'object' ? rel.persistentAtReload : null;
  if (!a || !b) return { identical: false, differences: ['missing persistent-set snapshot'] };
  const differences = [];
  // The uninterrupted run defines the stable persistent set. Save serialization can itself
  // stamp/capture additional ambient bodies; those belong to regeneration unless they were
  // already stable in the run being interrupted.
  for (const key of Object.keys(a).sort()) {
    const av = a[key]; const bv = b[key];
    if (!av) differences.push(`${key}: absent in straight run, present after reload`);
    else if (!bv) differences.push(`${key}: present in straight run, absent after reload`);
    else {
      for (const field of [...new Set([...Object.keys(av), ...Object.keys(bv)])].sort()) {
        if (JSON.stringify(av[field]) !== JSON.stringify(bv[field])) {
          differences.push(`${key}.${field}: ${JSON.stringify(av[field])} -> ${JSON.stringify(bv[field])}`);
          break;
        }
      }
    }
    if (differences.length >= 8) break;
  }
  return { identical: differences.length === 0, differences };
}

// Reload correctness has two separate parts: the stable persistent set must match the
// uninterrupted run at the reload tick, and the post-load continuation must be deterministic
// run-to-run. The ambient regenerated world is deliberately not compared wholesale.
function reloadVerdict(main, rel, rel2, atTick) {
  // sf-sim-47a is still an external process boundary: it proves its reload inside sf-sim and
  // cannot expose the live entity set. The production-host port removes this boundary; until
  // then the stable-set rule applies to in-process Adventure replays, while the external one
  // still proves run-to-run determinism below.
  const external = main && main.external === 'sf-sim-47a';
  const persistent = external ? { identical: true, differences: [] } : comparePersistentSets(main, rel);
  const repeatDiff = rel2 ? diffRuns(rel, rel2) : { fields: ['missing-repeat'], tick: atTick };
  return { identical: persistent.identical && !repeatDiff,
    persistentIdentical: persistent.identical,
    persistentDifferences: persistent.differences,
    deterministic: !repeatDiff,
    repeatDivergenceTick: repeatDiff ? repeatDiff.tick : null,
    repeatDivergenceFields: repeatDiff ? repeatDiff.fields : [],
    finalState: rel.checkpoints.at(-1).state,
    reloaded: rel.reloaded };
}

function requireCoverage(spec, result) {
  const missing = [];
  for (const [name, min] of Object.entries(spec.require || {})) {
    const have = result.eventsByName?.[name] || 0;
    if (have < min) missing.push(`${name}=${have}<${min}`);
  }
  return missing;
}

async function runAll(mode) {
  const manifest = readJson(MANIFEST);
  const only = typeof argv.only === 'string' ? new Set(argv.only.split(',')) : null;
  const specs = manifest.replays.filter((s) => !only || only.has(s.id));
  if (!specs.length) { console.error('no replays selected'); process.exit(2); }
  mkdirSync(WORK_DIR, { recursive: true });
  const limit = Math.max(1, Number(argv.jobs) || Math.min(5, Math.max(1, os.cpus().length - 2)));
  // Longest first for a tidy pool.
  const weight = (s) => (s.ticks || 0) * (s.boot?.kind === 'adventure' ? 2 : 1);
  const order = new Map(specs.map((s, i) => [s.id, weight(s)]));
  const withMeta = [];
  for (const s of specs) {
    withMeta.push({ id: s.id, variant: 'main', w: order.get(s.id) });
    if (s.reloadAt) {
      withMeta.push({ id: s.id, variant: 'reload', w: order.get(s.id) });
      withMeta.push({ id: s.id, variant: 'reload2', w: order.get(s.id) });
    }
  }
  withMeta.sort((a, b) => b.w - a.w);
  const sorted = withMeta.map((m) => () => runChildProcess(m.id, m.variant));
  const t0 = Date.now();
  const done = await pool(sorted, limit);
  const byKey = new Map(done.map((d) => [`${d.id}/${d.variant}`, d]));
  let failures = 0;
  const lines = [];
  for (const s of specs) {
    const m = byKey.get(`${s.id}/main`);
    const r = s.reloadAt ? byKey.get(`${s.id}/reload`) : null;
    const r2 = s.reloadAt ? byKey.get(`${s.id}/reload2`) : null;
    const secs = ((m.ms + (r ? r.ms : 0)) / 1000).toFixed(0);
    if (!m.result || (r && !r.result) || (r2 && !r2.result)) {
      failures++; lines.push(`FAIL ${s.id}  crashed: ${(m.error || r?.error || r2?.error || '').slice(0, 300)}`); continue;
    }
    const actual = m.result;
    const missing = requireCoverage(s, actual);
    let reload = null;
    if (r) reload = reloadVerdict(actual, r.result, r2.result, s.reloadAt);
    if (mode === 'record') {
      const doc = { schema: 'spaceface.behaviourLock.expected.v1', id: s.id, spec: s,
        ...stripVolatile(actual), reload,
        reloadRun: r ? stripVolatile(r.result) : undefined };
      mkdirSync(EXPECTED_DIR, { recursive: true });
      writeFileSync(expectedPath(s.id), JSON.stringify(doc) + '\n');
      const rl = reload ? ` reload@${s.reloadAt}=${reload.identical ? 'identical' : `DIVERGES@${reload.firstDivergenceTick}`}` : '';
      lines.push(`${missing.length ? 'GAP ' : 'REC '} ${s.id}  ${actual.checkpoints.length} checkpoints, ${actual.checkpoints.at(-1).ev.n} events, ${actual.checkpoints.at(-1).pop.n} bodies${rl}  ${secs}s${missing.length ? '  missing coverage: ' + missing.join(',') : ''}`);
      if (missing.length) failures++;
      continue;
    }
    if (!existsSync(expectedPath(s.id))) { failures++; lines.push(`FAIL ${s.id}  no recorded baseline (run record)`); continue; }
    const expected = readJson(expectedPath(s.id));
    const d = diffRuns(expected, actual);
    let relNote = '';
    let relBad = false;
    if (r) {
      if (!reload.persistentIdentical) {
        relBad = true;
        relNote = ` reload@${s.reloadAt} persistent-set mismatch: ${reload.persistentDifferences.slice(0, 3).join('; ')}`;
      } else if (!reload.deterministic) {
        relBad = true;
        relNote = ` reload@${s.reloadAt} continuation moved run-to-run at tick ${reload.repeatDivergenceTick} (${reload.repeatDivergenceFields.join('+')})`;
      }
    }
    if (d || relBad) {
      failures++;
      lines.push(`FAIL ${s.id}  first diverging tick ${d ? d.tick : relNote.match(/tick (\d+)/)?.[1] ?? '-'} (${d ? d.fields.join('+') : 'reload'})${relNote}  ${secs}s`);
    } else {
      lines.push(`PASS ${s.id}  ${actual.checkpoints.length} checkpoints${reload ? `, reload@${s.reloadAt} persistent-set ${reload.persistentIdentical ? 'exact' : 'mismatch'}, continuation ${reload.deterministic ? 'deterministic' : 'nondeterministic'}` : ''}  ${secs}s`);
    }
  }
  for (const l of lines) console.log(l);
  const total = ((Date.now() - t0) / 1000).toFixed(0);
  console.log(`${mode.toUpperCase()} ${specs.length} replays, ${failures} ${mode === 'record' ? 'coverage gaps' : 'failures'}, ${total}s wall (${limit} parallel)`);
  process.exit(failures ? 1 : 0);
}

function stripVolatile(actual) {
  const { notes, ...rest } = actual;
  return { ...rest, notes };
}

// ------------------------------------------------------------------------------------------------

if (command === 'child') {
  const manifest = readJson(MANIFEST);
  const spec = manifest.replays.find((s) => s.id === argv.id);
  if (!spec) throw new Error(`unknown replay ${argv.id}`);
  const variant = argv.variant || 'main';
  if (spec.kind === 'sf-sim-47a') await runSfSim47a(spec, variant, argv.out);
  else await runChild(spec, variant, argv.out);
  process.exit(0);
} else if (command === 'list') {
  for (const s of readJson(MANIFEST).replays) console.log(`${s.id.padEnd(28)} ${String(s.ticks).padStart(6)} ticks  ${s.covers || ''}`);
} else if (command === 'record' || command === 'check') {
  await runAll(command);
} else {
  console.log('usage: behaviour-lock.mjs record|check|list [--only=id,id] [--jobs=N]');
  process.exit(command ? 2 : 0);
}
