#!/usr/bin/env node
// BEHAVIOUR LOCK — deterministic headless replays that prove the game behaves
// exactly the same after a structural change. No window, no GPU, no game lock, no wall time.
//
//   node scripts/engine/behaviour-lock.mjs record [--only=id,id] [--jobs=N] [--json]
//   node scripts/engine/behaviour-lock.mjs check  [--only=id,id] [--jobs=N] [--json]
//   node scripts/engine/behaviour-lock.mjs list
// --json replaces the human lines with one summary document
// (spaceface.behaviourLock.summary.v1) for the gate lockset stage (GATE-8/9).
//
// Manifest: design/program/engine/replays/manifest.json (replay = boot + driver + script + tick count).
// Expected output: design/program/engine/replays/<id>.expected.json (small; checkpoints only).
// --manifest=<file> runs a private manifest instead (an experiment that must not touch the shared one).
//
// Floors: every replay's manifest entry carries `mustHappen`, a map of event name -> minimum count that
// the replay promises (a boss phases, a round materializes its waves, a dock docks). `check` fails and
// `record` REFUSES TO WRITE when a run falls short, naming the replay, the event and both counts. The
// floors live in the manifest, never in the expected file, so a re-record cannot quietly bless a fight
// that stopped happening (e1d5427edb8 re-recorded four boss fights with no encounter phase left).
// Raising or dropping a floor is a deliberate manifest edit in the same commit as the behaviour change.
//
// Every replay records, at fixed tick intervals, three SEPARATE digests so a moved hash can be told
// apart (lead's rule): `state` (canonical full-state hash — moves on float bits), `pop` (per-family
// count digest — moves when bodies appear/vanish) and `ev` (ordered gameplay event log digest —
// moves when behaviour changes). A cheap order-insensitive `pulse` of every body's pose is chained per
// tick and stored every PULSE_EVERY ticks, which narrows the first diverging tick to <= 10 ticks.
// Replays with `reloadAt` also run a second child that saves at that tick, loads the envelope and
// continues. Check persistent identity at the boundary and compare the next reloadTicks
// directly against uninterrupted play. A second reload still checks repeatability.
// A reloadExact.todo names an open foundation job. Only those replays also
// pin the reload to its own baseline until the job lands and the marker expires.
//
//
// Two more promises a manifest entry can make:
//   mustHappenInOrder  [event, ...]  some occurrence of each fires after the one matched before it
//                                     (death, run over, new game, round 1 again)
//   custody            [kind, ...]   what the player holds when the save is taken: `tow`, `cargo`,
//                                     `drillCharge`. It must be held, and the reloaded run must hold
//                                     the same thing (the same body on the line, the same hold, the
//                                     same rock)
// `record` REFUSES, naming the reason, when a promise is short, the selection is empty or names an
// unknown replay, or the reload repeat disagrees. `check --only=<unknown id>` fails the same way.
// Nothing is ever auto-updated on `check`.
//
// Drivers: bot (seeded pilot bot from src/testing/bots, headless public-snapshot only), tape (recorded
// domEvent input tape), route (Adventure first-hour route bot), idle (scripted ops only), and
// external kinds `sf-sim-47a` (scripts/sf-sim.mjs 47-A golden, repeat + reload@600).
// Script ops (tick-addressed, deterministic): see OPS below.
// Optional --ai-report=file writes Swarm totals. --ai-reference=file compares
// a matched flight. --ai-profile=file checks an existing swarm12 bench JSON.
import { checkAICost, compareAIEvents, createAIEvents } from './ai-event-gate.mjs';
import { spawn } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync, readdirSync, realpathSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import os from 'node:os';
import { captureRunIds } from '../../src/core/runIdentity.js';
import { stableEntityKeyOf } from '../../src/core/stableEntityIdentity.js';
import { canonicalStringify, snapshotSimState } from '../../src/core/simSnapshot.js';
import { sanitizePayload } from '../../src/core/eventTrace.js';
import { paceAssistTarget } from '../../src/core/flightPacing.js';
import { isHostileToPlayer } from '../../src/systems/scannerReadModel.js';
import { comparePersistentSnapshots, persistentSnapshot } from '../lib/persistentSet.mjs';
import { watchReplayCaptures } from '../lib/replayCapture.mjs';
import { foundationLandingChecker, readFoundationJobsAt } from '../lib/landingDeletes.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const REPLAY_DIR = join(ROOT, 'design', 'program', 'engine', 'replays');
const WORK_DIR = join(ROOT, '.devshots', 'behaviour-lock');
const PULSE_EVERY = 10;
const DT = 1 / 60;

// Run as a command (parent or child) or imported for its floor judge (lean-compare, tests).
const SELF = fileURLToPath(import.meta.url);
const isMain = (() => {
  try { return !!process.argv[1] && realpathSync(process.argv[1]).toLowerCase() === realpathSync(SELF).toLowerCase(); }
  catch { return false; }
})();
const argv = isMain ? Object.fromEntries(process.argv.slice(2).filter((a) => a.startsWith('--')).map((a) => {
  const m = a.match(/^--([^=]+)(?:=(.*))?$/);
  return [m[1], m[2] ?? true];
})) : {};
const command = isMain ? process.argv[2] : null;
const MANIFEST = typeof argv.manifest === 'string' ? resolve(ROOT, argv.manifest) : join(REPLAY_DIR, 'manifest.json');

const sha = (text) => createHash('sha256').update(text).digest('hex').slice(0, 16);
const readJson = (p) => JSON.parse(readFileSync(p, 'utf8'));
// --dir=<path> records/checks against another folder (e.g. a builder proving a keyed behaviour change is
// deterministic run to run without touching the shared goldens): record --dir=X with the key on, then check --dir=X.
const EXPECTED_DIR = typeof argv.dir === 'string' ? resolve(ROOT, argv.dir) : REPLAY_DIR;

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

// Shrink-only exclusions. Rapier island numbers identify allocations, never actors.
export const VOLATILE_FIELDS = Object.freeze(['physicsIslandId']);
function dropHandles(v) {
  if (Array.isArray(v)) { for (const x of v) dropHandles(x); return v; }
  if (v && typeof v === 'object') { for (const key of VOLATILE_FIELDS) delete v[key]; for (const k of Object.keys(v)) dropHandles(v[k]); }
  return v;
}

export function replayCheckpoint(state, tick, evHash, evCount, final = false) {
  const fam = familyCounts(state);
  const point = {
    tick, simTick: state.tick,
    state: sha(canonicalStringify(dropHandles(snapshotSimState(state)))),
    pop: { digest: sha(JSON.stringify(fam)), n: state.entityList.length },
    ev: { digest: (evHash >>> 0).toString(16), n: evCount },
  };
  if (final) point.pop.families = fam;
  return point;
}

function strHash(h, s) {
  for (let i = 0; i < s.length; i++) h = fnvMix(h, s.charCodeAt(i));
  return h;
}

function eventRow(tick, event, payload) {
  // Save receipts contain wall durations. Keep their names, count and order.
  let body = '';
  if (!event.startsWith('save:')) {
    try { body = JSON.stringify(sanitizePayload(payload)).replace(WALL_CLOCK_ISO, 'WALLCLOCK'); }
    catch { body = '[unserializable]'; }
  }
  return tick + '|' + event + '|' + body + '\n';
}

// Open after load notifications have drained, before the first gameplay input.
// Both the 47-A tape and the Adventure drivers sample this exact same surface.
export function beginReloadWindow(host, from, ticks, { end = from + ticks, observeBus = true } = {}) {
  const { state, bus, registry } = host;
  const owner = registry.get('save');
  const entropy = () => sha(canonicalStringify(owner._serializeEntropy()));
  const births = () => sha(canonicalStringify(captureRunIds(state)));
  const window = { from, entropy: entropy(), births: births(), at: [] };
  let hash = 0x811c9dc5, count = 0;
  function observe(row) {
    hash = strHash(hash, row);
    count++;
  }
  // The in-process driver already logs every event. Only install an observer
  // for hosts without one, such as the external 47-A runner.
  const emit = bus.emit;
  if (observeBus) bus.emit = function (event, payload) {
    if (typeof event === 'string' && !EVENT_SKIP.test(event)) observe(eventRow(state.tick, event, payload));
    return emit.apply(this, arguments);
  };
  return {
    window, observe,
    sample(tick, checkpoint) {
      // Keep the existing sparse checkpoints after the dense first second.
      if (tick > from + ticks && !checkpoint && tick !== end) return;
      const point = checkpoint
        ? { ...checkpoint, ev: { digest: hash.toString(16), n: count } }
        : replayCheckpoint(state, tick, hash, count);
      point.entropy = entropy();
      point.births = births();
      window.at.push(point);
      if (observeBus && tick === end) bus.emit = emit;
    },
  };
}

function checkpointDifferences(cold, again) {
  const fields = [];
  if (cold.state !== again.state) fields.push('state');
  if (cold.pop.digest !== again.pop.digest || cold.pop.n !== again.pop.n) fields.push('pop');
  if (cold.ev.digest !== again.ev.digest || cold.ev.n !== again.ev.n) fields.push('events');
  return fields;
}

export function checkRestart(id, cold, again, rule) {
  const fields = checkpointDifferences(cold, again);
  if (!fields.length) return null;
  const detail = `${id} tick ${again.tick}: Again differs from cold start after ${cold.tick} ticks (${fields.join('+')})`;
  if (rule.todo) return `TODO ${rule.todo}: ${detail}`;
  throw new Error(detail);
}

// The manifest describes the encounter independently of the clock's implementation.
// A constant 1 must fail even if the clock has stopped detecting crowds altogether.
export function checkPaceFloor(state, rule, id, tick) {
  const player = state.entities.get(state.playerId);
  const radiusSq = rule.radius * rule.radius;
  const nearby = player?.alive && player.pos ? state.entityIndex.shipLike.filter(hull => {
    if (hull === player || !hull.alive || !hull.pos || !isHostileToPlayer(hull, player.team, state)) return false;
    const dx = hull.pos.x - player.pos.x;
    const dz = hull.pos.z - player.pos.z;
    return dx * dx + dz * dz <= radiusSq;
  }).length : 0;
  const expected = nearby >= rule.hostiles ? rule.target : 1;
  const actual = paceAssistTarget(state);
  if (actual !== expected) throw new Error(`${id} tick ${tick}: ${nearby} nearby hostiles, pace target ${actual}, expected ${expected}`);
  return nearby >= rule.hostiles;
}

// What the player holds, by kind, at one instant of a run: the body on the line, the hold, the paid
// bore charge set on a rock (the only drill state that crosses a save). A body is named by its stable
// key where it has one: entity ids are allocator state and a reload can hand the same number to a
// different actor.
export function custodySnapshot(state) {
  const out = {};
  const player = state && (state.player || (state.playerId != null ? state.entities.get(state.playerId) : null));
  if (!player) return out;
  const body = (id) => {
    const e = id != null ? state.entities.get(id) : null;
    if (!e || e.alive === false) return `#${id} gone`;
    return `${e.type}:${stableEntityKeyOf(e) ?? `#${id}`}`;
  };
  const tether = player.tether;
  if (tether && tether.active && tether.targetId != null) out.tow = { holder: 'player', body: body(tether.targetId) };
  const items = {};
  const held = (player.cargo && player.cargo.items) || {};
  for (const id of Object.keys(held).sort()) {
    const n = Number(held[id]) || 0;
    if (n > 0) items[id] = n;
  }
  if (Object.keys(items).length) out.cargo = { holder: 'player', items };
  const drill = state.drill;
  if (drill && drill.charge) out.drillCharge = { holder: body(drill.asteroidId), col: drill.charge.col, row: drill.charge.row, payload: drill.charge.payload };
  return out;
}

async function loadHarness() {
  const harness = await import('../../src/testing/bots/harness.js');
  const pilot = await import('../../src/testing/bots/pilotBot.js');
  const drv = await import('../../src/sim/runtime/simScenarioDriver.js');
  const lib = await import('../../src/sim/runtime/simRealm.js');
  const { readFileSync: rf } = await import('node:fs');
  lib.installRealmFs({ readFileSync: rf, resolve });
  return { harness, pilot, drv };
}

// Script ops. Each receives the live context; all are deterministic and use public owners/events.
const OPS = {
  // Kill every hostile ship/drone through the combat owner (drives round clear -> next round).
  async clearHostiles(ctx) {
    const combat = ctx.rt.getSystem('combat');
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
    const { rt } = ctx;
    const seed = op.seed ?? ctx.spec.boot.seed;
    await rt.simHost.reboot({ kind: 'swarm',
      opts: { seed, crucibleLaunch: true, crucibleSetup: ctx.launch } });
    await rt.simHost.enterFlight({ steps: 0 });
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

export async function runChild(spec, variant = 'main', outPath = null) {
  process.env.SPACEFACE_PLAYER_STORE_DIR = '';
  const H = await loadHarness();
  const { rt, launch } = await bootRun(spec, H);
  const state = rt.state;
  const bus = rt.bus;
  const captures = spec.boot.kind === 'adventure' ? watchReplayCaptures(rt.simHost, spec.id) : null;
  const interval = spec.interval || 100;
  const ticks = spec.ticks;
  const makeBot = () => H.pilot.createPilotBot({ persona: spec.driver.persona || 'gunner:ordinary', seed: spec.boot.seed });
  const ctx = { spec, rt, state, launch, drv: H.drv, bridge: new H.harness.BotInputBridge(rt), bot: null, makeBot, mine: null,
    log: (m) => notes.push(`s${ctx.step}: ${m}`) };
  ctx.bot = makeBot();
  const notes = [];

  // Event log: wrap emit so every system's emission is seen in order. Presentation noise is skipped.
  const evByName = {};
  // The loop ticks each promised-ordered event fired on (manifest `mustHappenInOrder`): the proof of
  // order. [loopTick, index in the locked event log]: a reboot emits its whole sequence in one step,
  // so order is read from the index and the tick is for people.
  const orderEvents = new Set(spec.mustHappenInOrder || []);
  const eventTicks = {};
  const ai = createAIEvents();
  let evHash = 0x811c9dc5; let evCount = 0;
  let againAt = null, againHash = 0x811c9dc5, againCount = 0;
  const restart = spec.restartEquivalence;
  let sawCrowd = false;
  const evDump = process.env.BL_EVLOG ? [] : null; // debugging aid: BL_EVLOG=<file> writes the full ordered event log
  const origEmit = bus.emit;
  bus.emit = function lockedEmit(event, payload) {
    if (typeof event === 'string' && !EVENT_SKIP.test(event)) {
      const row = eventRow(state.tick, event, payload);
      if (evDump) evDump.push(row.slice(0, -1));
      continuation?.observe(row);
      evHash = strHash(evHash, row);
      evCount++;
      if (againAt != null && ctx.step < againAt + restart.ticks) {
        againHash = strHash(againHash, row);
        againCount++;
      }
      evByName[event] = (evByName[event] || 0) + 1;
      if (orderEvents.has(event)) (eventTicks[event] ||= []).push([(ctx.step ?? -1) + 1, evCount - 1]);
      ai.observe(event, payload, state.tick);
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
  const reloadTick = variant.startsWith('reload') ? spec.reloadAt : null;
  const persistentTick = spec.reloadAt ?? null;
  let persistentAtReload = null;
  let reloaded = null;
  let continuation;
  let custodyBefore = null; // what the player holds the instant the save is taken
  let custodyAfter = null; // what the player holds the instant the save is back

  for (let i = 0; i < ticks; i++) {
    ctx.step = i;
    for (const op of script.get(i) || []) {
      if (!OPS[op.op]) throw new Error(`unknown op ${op.op}`);
      await OPS[op.op](ctx, op);
      if (restart && op.op === 'restartRun') {
        // The first leg is itself a cold boot of this recipe. Its checkpoint
        // precedes the scripted death. Start a fresh event stream after Again
        // without touching the whole-run event digest or its ordered promises.
        if (againAt != null || (op.seed ?? spec.boot.seed) !== spec.boot.seed
            || spec.script.some(step => step.tick < restart.ticks)) {
          throw new Error(`${spec.id}: retry requires a matching, uninterrupted cold start`);
        }
        againAt = i;
      }
    }
    if (reloadTick != null && i === reloadTick && !reloaded) {
      custodyBefore = custodySnapshot(state);
      const envelope = captures.serialize('behaviour-lock', spec.capturePurity);
      const reloadResult = await rt.simHost.reload(envelope, 'behaviour-lock');
      custodyAfter = custodySnapshot(state);
      reloaded = { ok: reloadResult.ok, tick: state.tick };
      // Held keys survive in the bridge exactly as they would for a player who keeps holding them.
    }
    if (persistentTick != null && i === persistentTick && !persistentAtReload) {
      persistentAtReload = persistentSnapshot(state);
      if (spec.reloadTicks) continuation = beginReloadWindow(rt.simHost, i, spec.reloadTicks, { end: ticks, observeBus: false });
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
    const point = t % interval === 0 || t === ticks ? replayCheckpoint(state, t, evHash, evCount, t === ticks) : null;
    continuation?.sample(t, point);
    if (point) {
      checkpoints.push(point);
      if (spec.paceAssist && checkPaceFloor(state, spec.paceAssist, spec.id, t)) sawCrowd = true;
    }
  }
  if (captures) notes.push(...captures.finish());
  if (restart) {
    const cold = checkpoints.find(point => point.tick === restart.ticks);
    const again = checkpoints.find(point => point.tick === againAt + restart.ticks);
    if (againAt == null || !cold || !again) throw new Error(`${spec.id}: missing cold or Again checkpoint`);
    const todo = checkRestart(spec.id, cold, { ...again, ev: { digest: againHash.toString(16), n: againCount } }, restart);
    if (todo) notes.push(todo);
  }
  if (spec.paceAssist && !sawCrowd) throw new Error(`${spec.id}: no crowded pace checkpoint`);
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
    ai: ai.finish(evByName),
    eventsByName: Object.fromEntries(Object.keys(evByName).sort().map((k) => [k, evByName[k]])),
    eventTicks: orderEvents.size ? eventTicks : undefined,
    persistentAtReload, window: continuation?.window,
    custodyBefore: reloadTick != null ? custodyBefore : undefined,
    custodyAfter: reloadTick != null ? custodyAfter : undefined,
    reloaded,
    notes,
  };

  rt.dispose();
  if (evDump) writeFileSync(process.env.BL_EVLOG, evDump.join(String.fromCharCode(10)));
  if (outPath) {
    mkdirSync(dirname(outPath), { recursive: true });
    writeFileSync(outPath, JSON.stringify(result));
  }
  return result;
}

// External kind: the 47-A golden through scripts/sf-sim.mjs (straight run and reload@600).
// The argv is built in one place so tests can pin it without spawning the sim: the adapter
// invokes `run` once per child (no --repeat), `--canonicalize-at` only on main and
// `--reload-at` only on reload/reload2. The CLI emits no canonicalizeAt echo and none is
// inferred here; reloadAt is the echo that proves which run the child actually performed.
export function sfSim47aArgs(spec, variant) {
  const args = ['scripts/sf-sim.mjs', 'run', '47a', '--seed', String(spec.seed), '--ticks', String(spec.ticks),
    '--inputs', spec.inputs, '--hash'];
  if (spec.reloadTicks) args.push('--reload-ticks', String(spec.reloadTicks));
  if (variant === 'reload' || variant === 'reload2') args.push('--reload-at', String(spec.reloadAt));
  else if (spec.reloadAt != null) args.push('--canonicalize-at', String(spec.reloadAt));
  return args;
}

// Convert one spawnSync response from scripts/sf-sim.mjs run 47a into the behaviour-lock
// result document, used directly before outPath is written. A success receipt is built only
// from output that proves the requested run: the sfSimResult.v1 contract written by
// scripts/sf-sim-cli.mjs (schema, deterministic, command `run`, scenario `47a`, the exact
// seed/ticks and backslash-normalized inputTape requested, repeat 1, a 64-hex sha256, and
// reloadAt null for main / the exact spec.reloadAt for reload and reload2). Spawn errors,
// signals, missing output and invalid JSON are reported with the replay id and variant; a
// spawn error keeps its original message even when stdout/stderr are null. The reloaded
// tick in the receipt is derived from the validated output, never from the request alone.
export function sfSim47aResultFromSpawn(spec, variant, run) {
  const fail = (message) => {
    throw new Error(`sf-sim 47a subprocess receipt for ${spec?.id} variant ${variant}: ${message}`);
  };
  const diagnostic = () => {
    const log = (typeof run?.stderr === 'string' && run.stderr)
      || (typeof run?.stdout === 'string' && run.stdout) || '';
    const cause = log.split(/\r?\n/).find(line => /^\w*Error(?: \[.+?\])?:/.test(line));
    return cause || log.slice(-400);
  };
  if (!run || typeof run !== 'object') fail('no spawn result');
  if (run.error) fail(`spawn failed: ${run.error?.message || String(run.error)}`);
  if (run.signal) {
    const detail = diagnostic();
    fail(`terminated by signal ${run.signal}${detail ? `: ${detail}` : ''}`);
  }
  if (run.status !== 0) fail(`sf-sim failed: ${diagnostic() || `exit ${run.status}`}`);
  if (typeof run.stdout !== 'string' || !run.stdout.trim()) fail('missing output (exit 0, no stdout)');
  let out;
  try {
    out = JSON.parse(run.stdout);
  } catch (e) {
    fail(`invalid JSON output: ${e?.message || String(e)}`);
  }
  if (!out || typeof out !== 'object' || Array.isArray(out)) fail('output is not an object');
  if (out.schema !== 'spaceface.sfSimResult.v1') {
    fail(`schema ${JSON.stringify(out.schema)} is not spaceface.sfSimResult.v1`);
  }
  if (out.deterministic !== true) fail(`deterministic ${JSON.stringify(out.deterministic)} is not true`);
  if (out.command !== 'run') fail(`command ${JSON.stringify(out.command)} is not run`);
  if (out.scenario !== '47a') fail(`scenario ${JSON.stringify(out.scenario)} is not 47a`);
  if (out.seed !== spec.seed) fail(`seed ${JSON.stringify(out.seed)} does not match requested seed ${JSON.stringify(spec.seed)}`);
  if (out.ticks !== spec.ticks) fail(`ticks ${JSON.stringify(out.ticks)} does not match requested ticks ${JSON.stringify(spec.ticks)}`);
  const requestedTape = String(spec.inputs ?? '').replace(/\\/g, '/');
  if (out.inputTape !== requestedTape) {
    fail(`inputTape ${JSON.stringify(out.inputTape)} does not match requested inputs ${JSON.stringify(requestedTape)}`);
  }
  if (out.repeat !== 1) fail(`repeat ${JSON.stringify(out.repeat)} is not 1`);
  if (typeof out.sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(out.sha256)) {
    fail(`sha256 ${JSON.stringify(out.sha256)} is not a 64-hex sha256`);
  }
  const isReload = variant === 'reload' || variant === 'reload2';
  const requestedReloadAt = isReload ? spec.reloadAt : null;
  if (out.reloadAt !== requestedReloadAt) {
    fail(`reloadAt ${JSON.stringify(out.reloadAt)} does not match requested reloadAt ${JSON.stringify(requestedReloadAt)}`);
  }
  return {
    schema: 'spaceface.behaviourLock.result.v1', id: spec.id, variant, ticks: spec.ticks, external: 'sf-sim-47a',
    checkpoints: [{ tick: spec.ticks, state: String(out.sha256).slice(0, 16),
      pop: { digest: 'external', n: 0 }, ev: { digest: 'external', n: 0 } }],
    pulses: '',
    final: variant === 'main' ? { sha256: out.sha256, metricsDigest: sha(JSON.stringify(out.metrics ?? null)), traceDigest: sha(JSON.stringify(out.traceSummary ?? null)) } : { sha256: out.sha256 },
    eventsByName: variant === 'main' ? (out.traceSummary?.types ?? {}) : {}, reloaded: isReload ? { ok: true, tick: out.reloadAt } : null, notes: [],
    window: out.window,
    persistentAtReload: variant === 'main' ? out.persistentAtCanonical : out.persistentAtReload,
  };
}

async function runSfSim47a(spec, variant, outPath) {
  const { spawnSync } = await import('node:child_process');
  const args = sfSim47aArgs(spec, variant);
  const run = spawnSync(process.execPath, args, { cwd: ROOT, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
  const result = sfSim47aResultFromSpawn(spec, variant, run);
  mkdirSync(dirname(outPath), { recursive: true });
  writeFileSync(outPath, JSON.stringify(result));
  return result;
}

// ------------------------------------------------------------------------------------------------
// Parent: schedule child processes, compare, print.
// ------------------------------------------------------------------------------------------------

// Only a complete result from THIS invocation may reach judgeReplay: the right schema and
// identity, checkpoints that end at the requested loop step (`checkpoint.tick`, never
// `final.tick`/`checkpoint.simTick` — docked time may stop while the loop step advances),
// string pulses, and object final/eventsByName. Returns the concrete mismatch, or null.
function validateReplayChildResult(result, id, variant, spec) {
  const expectedTicks = spec.ticks;
  const prefix = `invalid result from replay child ${variant} for ${id}`;
  if (!result || typeof result !== 'object' || Array.isArray(result)) return `${prefix}: result is not an object`;
  if (result.schema !== 'spaceface.behaviourLock.result.v1') {
    return `${prefix}: schema ${JSON.stringify(result.schema)} is not spaceface.behaviourLock.result.v1`;
  }
  if (result.id !== id) return `${prefix}: mismatched id ${JSON.stringify(result.id)}`;
  if (result.variant !== variant) return `${prefix}: mismatched variant ${JSON.stringify(result.variant)}`;
  if (result.ticks !== expectedTicks) {
    return `${prefix}: ticks ${JSON.stringify(result.ticks)} does not match spec.ticks ${expectedTicks}`;
  }
  if (!Array.isArray(result.checkpoints) || !result.checkpoints.length) return `${prefix}: checkpoints is missing or empty`;
  const last = result.checkpoints.at(-1);
  if (!last || typeof last !== 'object') return `${prefix}: last checkpoint is not an object`;
  if (last.tick !== expectedTicks) {
    return `${prefix}: checkpoints end at tick ${JSON.stringify(last.tick)}, expected spec.ticks ${expectedTicks}`;
  }
  // checkpointDifferences reads these fields on every sample. A malformed
  // middle row must fail this child rather than throwing out of the judge.
  for (const [index, point] of result.checkpoints.entries()) {
    if (!Number.isInteger(point?.tick) || typeof point.state !== 'string'
        || typeof point.pop?.digest !== 'string' || !Number.isInteger(point.pop.n)
        || typeof point.ev?.digest !== 'string' || !Number.isInteger(point.ev.n)) {
      return `${prefix}: incomplete checkpoint ${index}`;
    }
  }
  if (typeof result.pulses !== 'string') return `${prefix}: pulses is not a string`;
  if (!result.final || typeof result.final !== 'object' || Array.isArray(result.final)) return `${prefix}: final is not an object`;
  if (!result.eventsByName || typeof result.eventsByName !== 'object' || Array.isArray(result.eventsByName)) {
    return `${prefix}: eventsByName is not an object`;
  }
  return null;
}

function diagnosticFrame(text) {
  const trimmed = (text || '').trim();
  if (!trimmed) return [];
  // Keep the exception and its throwing frame. A stack tail only names the runner.
  const lines = trimmed.split(/\r?\n/);
  const cause = lines.findLastIndex(line => /^\w*Error(?: \[.+?\])?:/.test(line));
  return cause < 0 ? lines.slice(-6) : lines.slice(cause, cause + 4);
}

// Spawn one replay child and settle exactly once, on `close` (after stdout/stderr have
// drained) — never on `exit`, whose late output would be lost. A synchronous spawn throw,
// a child `error`, a signal, a nonzero exit, absent/malformed/mismatched output all settle
// to the {id, variant, result: null, ms, error} form naming the variant and the cause. The
// result path is fresh per invocation (random, independent of id/PID reuse) and only that
// temporary file is removed after consuming it, so a stale file can never satisfy a run.
export function runChildProcess(id, variant, spec, { spawn: spawnFn = spawn, workDir = WORK_DIR } = {}) {
  return new Promise((resolveRun) => {
    const t0 = Date.now();
    let settled = false;
    let out = null;
    const settle = (value) => {
      if (settled) return;
      settled = true;
      if (out) { try { rmSync(out, { force: true }); } catch { /* only this invocation's temp */ } }
      resolveRun(value);
    };
    const fail = (error) => settle({ id, variant, result: null, ms: Date.now() - t0, error });
    // Keep the latest stack without retaining an entire replay's console output.
    let diagnostics = '';
    const appendDiagnostic = data => { diagnostics = (diagnostics + data).slice(-32 * 1024); };
    let spawnError = null;
    try {
      mkdirSync(workDir, { recursive: true });
      const safe = (s) => String(s).replace(/[^A-Za-z0-9._-]/g, '_');
      out = join(workDir, `${safe(id)}.${safe(variant)}.${randomUUID()}.json`);
      let child;
      try {
        child = spawnFn(process.execPath, [SELF, 'child', `--id=${id}`, `--variant=${variant}`, `--out=${out}`, `--manifest=${MANIFEST}`],
          { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
      } catch (e) {
        fail(`replay child ${variant} for ${id} failed to spawn: ${e?.message || String(e)}`);
        return;
      }
      if (!child || typeof child.on !== 'function') {
        fail(`replay child ${variant} for ${id} failed to spawn: spawn returned no child process`);
        return;
      }
      for (const stream of [child.stdout, child.stderr]) {
        stream?.on('data', appendDiagnostic);
        stream?.on('error', error => appendDiagnostic('\n' + error.message));
      }
      child.on('error', (e) => { if (!spawnError) spawnError = e; });
      // Deliberately no `exit` handling: `close` fires after stdio drains, so output
      // emitted after `exit` (a late stderr throwing frame) is still captured here.
      child.on('close', (code, signal) => {
        if (settled) return;
        try {
          const frame = diagnosticFrame(diagnostics).join(' | ');
          if (spawnError) {
            fail(`replay child ${variant} for ${id} spawn failed: ${spawnError?.message || String(spawnError)}${frame ? ` | ${frame}` : ''}`);
            return;
          }
          if (signal) {
            fail(`replay child ${variant} for ${id} terminated by signal ${signal}${frame ? `: ${frame}` : ''}`);
            return;
          }
          if (code !== 0) {
            fail(`replay child ${variant} for ${id} exited ${code}: ${frame || `exit ${code}`}`);
            return;
          }
          if (!existsSync(out)) {
            fail(`replay child ${variant} for ${id}: missing result output (exit 0, no result file)${frame ? `: ${frame}` : ''}`);
            return;
          }
          let result;
          try {
            result = readJson(out);
          } catch (e) {
            fail(`replay child ${variant} for ${id}: malformed JSON result: ${e?.message || String(e)}`);
            return;
          }
          const problem = validateReplayChildResult(result, id, variant, spec);
          if (problem) { fail(problem); return; }
          settle({ id, variant, result, ms: Date.now() - t0, error: null });
        } catch (e) {
          fail(`replay child ${variant} for ${id}: ${e?.message || String(e)}`);
        }
      });
    } catch (e) {
      fail(`replay child ${variant} for ${id}: ${e?.message || String(e)}`);
    }
  });
}

// Each child replay holds ~0.5-1.5 GB. Several agents run this at once on the owner's laptop, so a child starts only
// while Windows reports room for it (owner 12-13: page-file crashes under memory bursts).
const CHILD_FREE_FLOOR = Math.max(6, Number(process.env.SPACEFACE_SLOT_MIN_FREE_GB) || 0, Number(process.env.SPACEFACE_REPLAY_FREE_GB) || 0) * 1024 ** 3;
async function roomForChild() {
  for (let waited = 0; os.freemem() < CHILD_FREE_FLOOR; waited += 2000) {
    if (waited >= 10 * 60_000) throw new Error('Insufficient free memory for a replay child after 10 minutes');
    await new Promise((r) => setTimeout(r, 2000));
  }
}

async function pool(jobs, limit) {
  const results = []; let next = 0;
  async function worker() { while (next < jobs.length) { const j = jobs[next++]; await roomForChild(); results.push(await j()); } }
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
    for (const field of checkpointDifferences(e, a)) note(field, a.tick);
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


function reloadVerdict(main, rel, rel2, spec) {
  const persistent = comparePersistentSnapshots(main && main.persistentAtReload, rel && rel.persistentAtReload);
  const repeatDiff = rel2 ? diffRuns(rel, rel2)
    || (spec.reloadExact && diffContinuation(rel.window, rel2.window, spec.reloadAt, spec.reloadTicks))
    : { fields: ['missing-repeat'], tick: spec.reloadAt };
  return { identical: persistent.identical && !repeatDiff,
    persistentIdentical: persistent.identical,
    persistentDifferences: persistent.differences,
    deterministic: !repeatDiff,
    repeatDivergenceTick: repeatDiff ? repeatDiff.tick : null,
    repeatDivergenceFields: repeatDiff ? repeatDiff.fields : [],
    finalState: rel.checkpoints.at(-1).state,
    reloaded: rel.reloaded };
}

// The replay's promised events (manifest `mustHappen`) that this run fell short of.
export function floorGaps(spec, eventsByName) {
  const gaps = [];
  for (const [event, min] of Object.entries((spec && spec.mustHappen) || {})) {
    const have = (eventsByName && eventsByName[event]) || 0;
    if (have < min) gaps.push({ event, have, min });
  }
  return gaps;
}

export function describeGaps(gaps) {
  return gaps.map((g) => `${g.event} ${g.have} < ${g.min}`).join(', ');
}

// Manifest `mustHappenInOrder`: some occurrence of each event must fire after the one matched before
// it. Returns the events that never fired after their predecessor, with that predecessor's tick.
export function orderGaps(spec, eventTicks) {
  const gaps = [];
  let after = null; // [tick, index] of the occurrence matched just before
  for (const event of (spec && spec.mustHappenInOrder) || []) {
    const fired = (eventTicks && eventTicks[event]) || [];
    const at = after ? fired.find((f) => f[1] > after[1]) : fired[0];
    if (!at) gaps.push({ event, after });
    else after = at;
  }
  return gaps;
}

export function describeOrderGaps(gaps) {
  return gaps.map((g) => `${g.event} never after ${g.after ? `tick ${g.after[0]}` : 'the start'}`).join(', ');
}

// Compare independently-produced ticks. Missing, truncated or gapped windows
// cannot prove equality, even when both children omit the same tick.
export function diffContinuation(straight, reload, from, ticks) {
  const fail = (tick, ...fields) => ({ tick, fields });
  if (!Number.isInteger(ticks) || ticks < 1 || straight?.from !== from || reload?.from !== from) {
    return fail(from, 'missing-continuation');
  }
  if (!straight.entropy || straight.entropy !== reload.entropy) return fail(from, 'entropy');
  if (!straight.births || straight.births !== reload.births) return fail(from, 'births');
  const length = Math.max(ticks, straight.at?.length ?? 0, reload.at?.length ?? 0);
  for (let i = 0; i < length; i++) {
    const a = straight.at?.[i], b = reload.at?.[i];
    const tick = i < ticks ? from + i + 1 : (a ?? b).tick;
    if (!a || !b || a.tick !== tick || b.tick !== tick || a.simTick !== b.simTick) return fail(tick, 'tick');
    const fields = checkpointDifferences(a, b);
    if (!a.entropy || a.entropy !== b.entropy) fields.push('entropy');
    if (!a.births || a.births !== b.births) fields.push('births');
    if (fields.length) return fail(tick, ...fields);
  }
  return null;
}

// Manifest `custody`: every named kind must be held when the save is taken, and the reloaded run
// must hold the same thing. Returns what is wrong, as readable lines; empty when the custody holds.
export function custodyGaps(spec, before, after) {
  const gaps = [];
  for (const kind of (spec && spec.custody) || []) {
    const b = before && before[kind];
    const a = after && after[kind];
    if (!b) gaps.push(`${kind} is not held when the save is taken`);
    else if (!a) gaps.push(`${kind} lost: ${JSON.stringify(b)}`);
    else if (JSON.stringify(b) !== JSON.stringify(a)) gaps.push(`${kind} changed: ${JSON.stringify(b)} -> ${JSON.stringify(a)}`);
  }
  return gaps;
}

const EXPECTED_SCHEMA = 'spaceface.behaviourLock.expected.v3';

// Only the parent judging a marked replay needs the foundation list and Git history.
let foundationJobs, checker;
function foundationJobStatus(id) {
  foundationJobs ??= readFoundationJobsAt(ROOT);
  const job = foundationJobs.find(j => j.id === id);
  if (!job) return 'unknown';
  // The export sits below the checkout, whose HEAD may move mid-gate.
  const ref = argv.candidate ?? 'HEAD';
  if (ref !== 'HEAD' && !/^[0-9a-f]{40}$/.test(ref)) throw new Error('Invalid candidate commit');
  checker ??= foundationLandingChecker(foundationJobs, { root: ROOT, ref });
  return checker.isLanded(job) ? 'landed' : 'open';
}

// Always compare to the live uninterrupted child, even with an old expected file.
export function judgeReplay(mode, spec, main, rel = null, rel2 = null,
  { dir = EXPECTED_DIR, secs = '-', jobStatus = foundationJobStatus } = {}) {
  const todo = spec.reloadExact?.todo;
  if (spec.reloadExact != null) {
    const status = jobStatus(todo);
    if (status === 'landed') return { ok: false, line: `FAIL ${spec.id}  ${todo} landed, delete the reloadExact marker` };
    if (status !== 'open') return { ok: false, line: `FAIL ${spec.id}  reloadExact names unknown job ${todo}` };
    if (spec.reloadAt == null) return { ok: false, line: `FAIL ${spec.id}  reloadExact requires a reloadAt tick` };
  }
  const gaps = floorGaps(spec, main.eventsByName);
  const floorNote = gaps.length ? `  mustHappen short: ${describeGaps(gaps)}` : '';
  const order = orderGaps(spec, main.eventTicks);
  const orderNote = order.length ? `  out of order: ${describeOrderGaps(order)}` : '';
  const reload = rel ? reloadVerdict(main, rel, rel2, spec) : null;
  // Saved custody is judged on both reload runs: a hold that only the second repeat loses is broken too.
  const custody = [];
  if (spec.reloadAt && rel) {
    for (const [label, run] of [['reload', rel], ['repeat', rel2]]) {
      if (run) custody.push(...custodyGaps(spec, run.custodyBefore, run.custodyAfter).map((g) => `${label}: ${g}`));
    }
  }
  const custodyNote = custody.length ? `  ${custody.join('; ')}` : '';
  let mismatch = null;
  if (spec.reloadAt != null) {
    if ([rel, rel2].some(run => !run?.reloaded?.ok || run.reloaded.tick !== spec.reloadAt)) {
      mismatch = { tick: spec.reloadAt, fields: ['load'] };
    } else {
      mismatch = diffContinuation(main.window, rel.window, spec.reloadAt, spec.reloadTicks)
        || diffContinuation(main.window, rel2.window, spec.reloadAt, spec.reloadTicks);
    }
  }
  // Only a difference in measured values can be deferred. A failed load,
  // missing window, skipped tick or disagreement between repeats still fails.
  const difference = mismatch
    ? ` reload@${spec.reloadAt} differs from straight at tick ${mismatch.tick} (${mismatch.fields.join('+')})` : '';
  const todoLine = todo && mismatch && mismatch.fields.every(f => ['state', 'pop', 'events', 'entropy'].includes(f))
    ? `TODO ${todo}: ${spec.id}${difference}\n` : '';
  const straightNote = todoLine ? '' : difference;
  const held = spec.custody && rel ? spec.custody.filter((kind) => rel.custodyBefore && rel.custodyBefore[kind]) : [];
  const file = join(dir, `${spec.id}.expected.json`);
  if (mode === 'record') {
    const repeat = reload && !reload.deterministic
      ? `  divergence at tick ${reload.repeatDivergenceTick} (${reload.repeatDivergenceFields.join('+')})` : '';
    const persistent = reload && !reload.persistentIdentical ? ' persistent-set mismatch' : '';
    if (gaps.length || order.length || repeat || persistent || custody.length || straightNote) {
      const why = gaps.length ? 'a promised event vanished'
        : order.length ? 'promised events are out of order'
          : repeat ? 'the reload repeat disagrees'
            : custody.length ? 'saved custody is broken across the reload'
              : 'the reload differs from straight play';
      return { ok: false, line: `FAIL ${spec.id}  NOT RECORDED, ${why}:${floorNote}${orderNote}${repeat}${persistent}${custodyNote}${straightNote}  ${secs}s` };
    }
    const mainRun = stripVolatile(main);
    delete mainRun.schema; delete mainRun.id; // the result's own; the file states its schema here
    const doc = { schema: EXPECTED_SCHEMA, id: spec.id, spec, ...mainRun, reload };
    if (todo) {
      doc.continuation = rel.window;
      doc.reloadRun = stripVolatile(rel);
    }
    mkdirSync(dir, { recursive: true });
    writeFileSync(file, JSON.stringify(doc) + '\n');
    const rl = reload ? ` reload@${spec.reloadAt} repeat exact`
      + (held.length ? `, custody ${held.join('+')} held` : '') : '';
    const last = main.checkpoints.at(-1);
    return { ok: true, line: `${todoLine}REC  ${spec.id}  ${main.checkpoints.length} checkpoints, ${last.ev.n} events, ${last.pop.n} bodies${rl}  ${secs}s` };
  }
  if (!existsSync(file)) return { ok: false, line: `FAIL ${spec.id}  no recorded baseline (run record)` };
  const expected = readJson(file);
  const d = diffRuns(expected, main);
  let relNote = straightNote;
  let relBad = !!straightNote;
  if (reload) {
    if (!reload.persistentIdentical) {
      relBad = true;
      relNote = ` reload@${spec.reloadAt} persistent-set mismatch: ${reload.persistentDifferences.slice(0, 3).join('; ')}`;
    } else if (!reload.deterministic) {
      relBad = true;
      relNote = ` reload@${spec.reloadAt} continuation moved run-to-run at tick ${reload.repeatDivergenceTick} (${reload.repeatDivergenceFields.join('+')})`;
    } else if (todo && !relBad) {
      const moved = diffContinuation(expected.continuation, rel.window, spec.reloadAt, spec.reloadTicks)
        || (expected.reloadRun ? diffRuns(expected.reloadRun, rel) : { tick: spec.reloadAt, fields: ['missing-reload-run'] });
      if (moved) {
        relBad = true;
        relNote = ` reload@${spec.reloadAt} differs from recorded continuation at tick ${moved.tick} (${moved.fields.join('+')})`;
      }
    }
    if (custody.length) { relBad = true; relNote += ` reload@${spec.reloadAt} saved custody broken: ${custody.join('; ')}`; }
  }
  if (d || relBad) {
    return { ok: false, line: `FAIL ${spec.id}  first diverging tick ${d ? d.tick : relNote.match(/tick (\d+)/)?.[1] ?? '-'} (${d ? d.fields.join('+') : 'reload'})${relNote}${floorNote}${orderNote}  ${secs}s` };
  }
  if (gaps.length || order.length) return { ok: false, line: `FAIL ${spec.id}  matches its recorded file but ${gaps.length ? 'a promised event is missing' : 'promised events are out of order'}:${floorNote}${orderNote}  ${secs}s` };
  const comparison = todoLine ? 'reload matches recorded continuation' : `reload == straight for ${spec.reloadTicks} ticks`;
  const detail = reload ? `, reload@${spec.reloadAt} persistent-set exact, ${comparison}${held.length ? `, custody ${held.join('+')} held` : ''}` : '';
  return { ok: true, line: `${todoLine}PASS ${spec.id}  ${main.checkpoints.length} checkpoints${detail}  ${secs}s` };
}

// --only=id,id picks replays by id. An id the manifest does not know, a bare --only and a selection
// with nothing in it are all reported and fail the command: a typo can never shrink a run, and no
// run is green and empty.
export function selectReplays(replays, only) {
  if (only == null) return { specs: replays, unknown: [], bare: false };
  if (only === true) return { specs: [], unknown: [], bare: true };
  const names = String(only).split(',').map((s) => s.trim()).filter(Boolean);
  const known = new Set(replays.map((s) => s.id));
  return { specs: replays.filter((s) => names.includes(s.id)), unknown: names.filter((n) => !known.has(n)), bare: false };
}

// --json prints ONE summary document instead of the human lines (GATE-8): the
// gate lockset stage judges this, never text scraped from the lines. The exit
// code stays the verdict (0 pass, 1 failures, 2 refused selection).
const BEHAVIOUR_LOCK_SUMMARY_SCHEMA = 'spaceface.behaviourLock.summary.v1';
function printSummary(summary) {
  console.log(JSON.stringify({ schema: BEHAVIOUR_LOCK_SUMMARY_SCHEMA, ...summary }));
}

async function runAll(mode) {
  const manifest = readJson(MANIFEST);
  const picked = selectReplays(manifest.replays, argv.only);
  if (picked.bare || picked.unknown.length || !picked.specs.length) {
    if (argv.json != null) {
      printSummary({
        mode, ok: false, failures: 1, replays: [],
        error: picked.bare ? '--only takes =id,id (refuses a selection that names nothing)'
          : picked.unknown.length ? `--only names no known replay: ${picked.unknown.join(', ')}`
            : '--only selects no replay (refuses an empty selection)',
        known: manifest.replays.map((s) => s.id),
      });
      process.exitCode = 2;
      return;
    }
    if (picked.bare) console.error(`FAIL --only takes =id,id (${mode} refuses a selection that names nothing)`);
    for (const id of picked.unknown) console.error(`FAIL --only names no known replay: "${id}" (${mode} refuses an unknown id)`);
    if (!picked.bare && !picked.unknown.length) console.error(`FAIL --only selects no replay (${mode} refuses an empty selection)`);
    console.error(`  known replays: ${manifest.replays.map((s) => s.id).join(', ')}`);
    process.exit(2);
  }
  const specs = picked.specs;
  mkdirSync(WORK_DIR, { recursive: true });
  // Longest first for a tidy pool.
  const weight = (s) => (s.ticks || 0) * (s.boot?.kind === 'adventure' ? 2 : 1);
  const order = new Map(specs.map((s, i) => [s.id, weight(s)]));
  const withMeta = [];
  for (const s of specs) {
    withMeta.push({ id: s.id, variant: 'main', w: order.get(s.id), spec: s });
    if (s.reloadAt) {
      withMeta.push({ id: s.id, variant: 'reload', w: order.get(s.id), spec: s });
      withMeta.push({ id: s.id, variant: 'reload2', w: order.get(s.id), spec: s });
    }
  }
  withMeta.sort((a, b) => b.w - a.w);
  // One child by default. Parallelism is an explicit choice on larger hosts.
  const requested = Number(argv.jobs);
  const limit = Number.isSafeInteger(requested) && requested > 0 ? Math.min(requested, withMeta.length) : 1;
  const sorted = withMeta.map((m) => () => runChildProcess(m.id, m.variant, m.spec));
  const t0 = Date.now();
  const done = await pool(sorted, limit);
  const byKey = new Map(done.map((d) => [`${d.id}/${d.variant}`, d]));
  let failures = 0;
  let warnings = 0;
  const lines = [];
  const rows = [];
  for (const s of specs) {
    const m = byKey.get(`${s.id}/main`);
    const r = s.reloadAt ? byKey.get(`${s.id}/reload`) : null;
    const r2 = s.reloadAt ? byKey.get(`${s.id}/reload2`) : null;
    // A missing scheduled row is exactly a failed child: name the variant and fail this
    // replay before touching ms or judgeReplay. Unrelated replays keep their verdicts.
    const expectedRows = [['main', m], ...(s.reloadAt ? [['reload', r], ['reload2', r2]] : [])];
    const bad = expectedRows.find(([, row]) => !row?.result);
    if (bad) {
      const [badVariant, badRow] = bad;
      const cause = badRow?.error || (badRow ? `child ${badVariant} returned no result` : `missing scheduled ${badVariant} child result`);
      failures++; const line = `FAIL ${s.id}  crashed (${badVariant}): ${String(cause).slice(0, 300)}`;
      lines.push(line); rows.push({ id: s.id, ok: false, line, sha256: null, mainSha256: null, reloadSha256: null }); continue;
    }
    const secs = ((m.ms + (r ? r.ms : 0)) / 1000).toFixed(0);
    const verdict = judgeReplay(mode, s, m.result, r ? r.result : null, r2 ? r2.result : null, { secs });
    const notes = new Set([m, r, r2].flatMap(child => child?.result.notes ?? []));
    for (const note of notes) if (note.startsWith('TODO ')) lines.push(note);
    if (verdict.warn) { warnings++; lines.push(`WARN ${s.id}  ${verdict.warn}`); }
    if (!verdict.ok) failures++;
    lines.push(verdict.line);
    // Independent main/reload hashes (GATE-8 repair): sha256 stays as the main
    // child's hash for existing readers; mainSha256 names it and reloadSha256
    // carries the reload child's own final hash (null when there is no reload
    // variant or the child final carries none, as for in-process replays).
    rows.push({
      id: s.id, ok: verdict.ok, line: verdict.line,
      sha256: m.result?.final?.sha256 ?? null,
      mainSha256: m.result?.final?.sha256 ?? null,
      reloadSha256: r?.result?.final?.sha256 ?? null,
    });
  }
  if (argv['ai-report'] || argv['ai-reference'] || argv['ai-profile']) {
    const totals = {};
    for (const { id } of specs) {
      if (!/^swarm-(?:r[1-4]|r12-tape)$/.test(id)) continue;
      const row = byKey.get(id + '/main')?.result?.ai;
      if (row) totals[id] = row;
    }
    const errors = [];
    if (argv['ai-reference']) errors.push(...compareAIEvents(readJson(argv['ai-reference']), totals));
    if (argv['ai-profile']) errors.push(...checkAICost(readJson(argv['ai-profile'])));
    if (argv['ai-report'] || argv['ai-reference']) {
      if (!Object.keys(totals).length) errors.push('No AI encounters selected');
      else if (argv['ai-report']) writeFileSync(argv['ai-report'], JSON.stringify(totals, null, 2) + '\n');
    }
    for (const error of errors) lines.push('FAIL AI ' + error);
    failures += errors.length;
  }
  const total = ((Date.now() - t0) / 1000).toFixed(0);
  if (argv.json != null) {
    printSummary({ mode, ok: failures === 0, failures, warnings, wallS: Number(total), replays: rows });
  } else {
    for (const l of lines) console.log(l);
    console.log(`${mode.toUpperCase()} ${specs.length} replays, ${failures} failures${warnings ? `, ${warnings} warnings` : ''}, ${total}s wall (${limit} parallel)`);
  }
  // The summary can exceed a pipe buffer. Let Node drain stdout before exit.
  process.exitCode = failures ? 1 : 0;
}

function stripVolatile(actual) {
  const { notes, ai, window, ...rest } = actual;
  return { ...rest, notes };
}

// ------------------------------------------------------------------------------------------------

if (!isMain) {
  // Imported (lean-compare, tests): exports only.
} else if (command === 'child') {
  const manifest = readJson(MANIFEST);
  const spec = manifest.replays.find((s) => s.id === argv.id);
  if (!spec) throw new Error(`unknown replay ${argv.id}`);
  const variant = argv.variant || 'main';
  if (spec.kind === 'sf-sim-47a') await runSfSim47a(spec, variant, argv.out);
  else await runChild(spec, variant, argv.out);
  process.exit(0);
} else if (command === 'list') {
  for (const s of readJson(MANIFEST).replays) {
    const floors = Object.entries(s.mustHappen || {}).map(([e, n]) => `${e}>=${n}`).join(' ');
    const order = (s.mustHappenInOrder || []).join(' then ');
    console.log(`${s.id.padEnd(28)} ${String(s.ticks).padStart(6)} ticks  ${s.covers || ''}${floors ? `\n${' '.repeat(37)}must happen: ${floors}` : ''}`
      + `${order ? `\n${' '.repeat(37)}in order: ${order}` : ''}${s.custody ? `\n${' '.repeat(37)}held across reload@${s.reloadAt}: ${s.custody.join(', ')}` : ''}`);
  }
} else if (command === 'record' || command === 'check') {
  // A private manifest records into a private folder only: its floors must never write the shared goldens.
  if (command === 'record' && typeof argv.manifest === 'string' && typeof argv.dir !== 'string') {
    console.error('record --manifest=<file> needs --dir=<private folder>: a private manifest never writes the shared goldens');
    process.exit(2);
  }
  await runAll(command);
} else {
  console.log('usage: behaviour-lock.mjs record|check|list [--only=id,id] [--jobs=N] [--json] [--dir=<folder>] [--manifest=<file>]');
  process.exit(command ? 2 : 0);
}
