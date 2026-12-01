// Headless fight bench for the simulation worker's step cost (sim performance, 2026-11-21).
//
// Runs a REAL fight through the same host the sim worker uses (createSimHost: command drain, the
// production step, journal, read-model diff, reply packing), in Node, with a busy deterministic
// hand: thrust held, turns, the trigger held at the nearest enemy, powers tapped. No window, no
// GPU, no game lock. One tick per directive, each timed.
//
//   node scripts/bench-sim-fight.mjs --scene=swarm6|swarm12|adventure [--steps=3600] [--warm=900]
//        [--profile]            per-system table (ms per step) over the measured span
//        [--ab=<flag>[,<flag>]] run the scene with the named simCoreFlags OFF, then ON, alternating
//                               (--rounds=2 pairs), one process per arm: the matched comparison
//                               on a machine whose load swings 2-3x a minute, with a pristine
//                               Rapier heap per arm so same-flags arms hash identically
//        [--off=<flag>,..]      single arm with these flags off
//        [--hash]               print a state hash (run twice: the same seed must give the same hash)
//        [--mortal]             let the player die (default: the hull is refilled so the fight lasts)
//        [--reference-tape=<json>] reuse one recorded Swarm input tape through the live input owner
//        [--on=<flag>,..]       single arm with these flags on (complement of --off)
//        [--emit-result]        arm-run output for the --ab parent: no banner, result JSON last line
//        [--arena=<id>]         Swarm arena (default the Foundry, helios_core); e.g. cryo_drift for a space room
//        [--floor-stats]        FLOOR-GRAVITY-1: floor bodies, sleep, lowest/highest, escapes, landings, kills by cause
//
// For a function-level profile:  node --cpu-prof --cpu-prof-dir=.devshots/sim-bench scripts/bench-sim-fight.mjs ...
// Writes the report to .devshots/sim-bench by default, or the requested --out file.
import { mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import os from 'node:os';

process.env.SPACEFACE_PLAYER_STORE_DIR = '';
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const argv = Object.fromEntries(process.argv.slice(2).map((a) => {
  const m = a.match(/^--([^=]+)(?:=(.*))?$/);
  return m ? [m[1], m[2] ?? true] : [a, true];
}));
const SCENE = String(argv.scene || 'swarm6');
const TAPE_PATH = typeof argv['reference-tape'] === 'string' ? resolve(ROOT, argv['reference-tape']) : null;
if (TAPE_PATH && statSync(TAPE_PATH).size > 256 * 1024) throw new RangeError('Reference input tape is too large');
const TAPE = TAPE_PATH ? JSON.parse(readFileSync(TAPE_PATH, 'utf8')) : null;
if (TAPE_PATH && (TAPE?.schema !== 'spaceface.reference-input-tape.v1'
    || SCENE !== `swarm${TAPE.wave}` || !TAPE.commands?.length)) {
  throw new Error('Reference tape must match the requested Swarm round');
}
const STEPS = TAPE ? TAPE.commands.at(-1).tick + 1 : Number(argv.steps || 3600);
const WARM = TAPE ? 0 : Number(argv.warm || 900);
const PROFILE = argv.profile === true;
const HASH = argv.hash === true;
const MORTAL = argv.mortal === true;
const ROUNDS = Number(argv.rounds || 2);
const AB = typeof argv.ab === 'string' ? argv.ab.split(',').filter(Boolean) : null;
const OFF = typeof argv.off === 'string' ? argv.off.split(',').filter(Boolean) : [];
const ON = typeof argv.on === 'string' ? argv.on.split(',').filter(Boolean) : [];
const EMIT_RESULT = argv['emit-result'] === true;
const LABEL = typeof argv.label === 'string' ? argv.label : SCENE;
const ARENA = typeof argv.arena === 'string' ? argv.arena : null;
const FLOOR_STATS = argv['floor-stats'] === true;
const OUTPUT = typeof argv.out === 'string' ? resolve(ROOT, argv.out)
  : join(ROOT, '.devshots/sim-bench', `${SCENE}${AB ? '-ab' : ''}.json`);
const TOP = Number(argv.top || 34);
const RESULT_SENTINEL = 'BENCH_RESULT_JSON ';

const { createSimHost } = await import('./lib/simWorkerHost.mjs');
const { createSimCommandRing, pushLaneCommand } = await import('./lib/simCommandChannel.mjs');
const { createBus } = await import('../src/core/eventBus.js');
const { COMBAT_PACE_TIME_SOURCE, readTimeEffectScale } = await import('../src/core/timeEffects.js');
const { isHostileToPlayer } = await import('../src/systems/scannerReadModel.js');
const { SWARM_RULESET } = await import('../src/data/swarmMode.js');
const { crucibleSetupFor, requestCrucibleRun, CRUCIBLE_ARENA_ID, CRUCIBLE_DEFAULT_STARTER_ID } = await import('../src/ui/crucibleLaunch.js');
const { swarmStartAtRound, swarmArcadeSeedFor } = await import('../src/data/swarmLadder.js');
const { getSimStepProfiler } = await import('../src/core/simStepProfiler.js');
const { setSimCoreFlags } = await import('../src/core/simCoreFlags.js');
const { resolveArenaFloorLaw } = await import('../src/core/physics.js');

const scenarioContract = JSON.parse(readFileSync(join(ROOT, 'src/data/scenarios/47a.scenario.json'), 'utf8'));
const now = () => performance.now();
const q = (sorted, p) => (sorted.length ? sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil(p * sorted.length) - 1))] : 0);
const r2 = (v) => Math.round(v * 100) / 100;

function swarmOptions(round) {
  const bus = createBus();
  let opts = null;
  bus.on('game:new', (payload) => { opts = structuredClone(payload); });
  const start = swarmStartAtRound(String(round));
  const arenaId = ARENA || CRUCIBLE_ARENA_ID;
  const setup = crucibleSetupFor({ starterId: CRUCIBLE_DEFAULT_STARTER_ID, arenaId,
    ruleset: SWARM_RULESET, seed: TAPE?.seed ?? (swarmArcadeSeedFor(arenaId) || 73311), startWave: start.startWave });
  if (!setup || !setup.ok || !requestCrucibleRun(bus, setup, SWARM_RULESET)) throw new Error('swarm setup refused');
  return opts;
}

function fnv(h, v) {
  // 32-bit FNV-1a over a number's rounded value
  let x = Math.round(v * 1000) | 0;
  for (let i = 0; i < 4; i++) { h ^= x & 255; h = Math.imul(h, 16777619); x >>>= 8; }
  return h >>> 0;
}

async function runArm(label, flags) {
  const { adaptiveCombatPace, ...simFlags } = flags;
  setSimCoreFlags(simFlags);
  const swarmRound = SCENE.startsWith('swarm') ? Number(SCENE.slice(5) || 6) : 0;
  const lane = createSimHost();
  const out = { label, flags, scene: SCENE };
  try {
    const ready = await lane.init({ profile: 'production', seed: TAPE?.seed ?? (swarmRound ? 73311 : 4242),
      scenarioContract, systemProfile: PROFILE,
      ...(TAPE ? { clockMode: 'worker-local', referenceInputTape: TAPE } : {}) });
    const ring = createSimCommandRing();
    let ackEnd = ready && ready.initRebuild ? ready.initRebuild.end : 0;
    let tick = 0;
    const send = async (n, ...commands) => {
      for (const command of commands) pushLaneCommand(ring, command);
      const reply = await lane.tick({ tick: ++tick, steps: n, ackEnd, commands: ring.drain() });
      ackEnd = (reply && reply.journal && reply.journal.end) ?? (reply && reply.rebuild && reply.rebuild.end) ?? ackEnd;
      return reply;
    };
    if (typeof adaptiveCombatPace === 'boolean') {
      await send(0, { kind: 'settings', key: 'settings.gameplay.adaptiveCombatPace', value: adaptiveCombatPace });
    }
    const opts = swarmRound ? swarmOptions(swarmRound) : { seed: 4242 };
    const boot = await send(0, { kind: 'mode', mode: 'loading' }, { kind: 'rpc', id: 'bench-boot', op: 'newGameBoot', args: { opts } });
    const ack = boot && boot.rpcAcks && boot.rpcAcks.find((row) => row.id === 'bench-boot');
    if (!ack || !ack.result || ack.result.ok !== true) throw new Error('boot refused: ' + JSON.stringify(ack).slice(0, 300));
    const state = lane.host.state;
    if (swarmRound) await send(0, { kind: 'busEmit', emit: 'run:draftPickRequested', payload: { offerId: null } });
    await send(1, { kind: 'mode', mode: 'flight' });
    // Let asynchronous owners (the Rapier authority) finish starting.
    for (let i = 0; i < 40; i++) { await new Promise((ok) => setImmediate(ok)); await send(1); }
    if (swarmRound) for (let i = 0; i < (TAPE ? 960 : 240) && state.run && state.run.phase !== 'active'; i++) {
      await send(TAPE ? 1 : 4);
    }

    const key = (type, code) => ({ kind: 'domEvent', d: { type, code, key: code.replace(/^Key|^Digit/, '').toLowerCase(), repeat: false } });
    const player = () => state.entities.get(state.playerId);
    const aim = () => {
      const p0 = player();
      let best = null; let bestD = Infinity;
      for (const e of state.entityList) {
        if (!e || e.alive === false || e.type !== 'ship' || e.id === state.playerId || !e.pos || !p0 || !p0.pos) continue;
        if (e.team === p0.team) continue;
        const d = (e.pos.x - p0.pos.x) ** 2 + (e.pos.z - p0.pos.z) ** 2;
        if (d < bestD) { bestD = d; best = e; }
      }
      const p = best ? best.pos : (p0 && p0.pos) || { x: 0, z: 0 };
      return { kind: 'domEvent', d: { type: 'cursorProjection', x: p.x, z: p.z } };
    };
    const keepAlive = () => {
      if (MORTAL) return;
      const p = player();
      if (!p) return;
      if (Number.isFinite(p.hullMax) && p.hull < p.hullMax) p.hull = p.hullMax;
      if (Number.isFinite(p.shieldMax) && p.shield < p.shieldMax * 0.5) p.shield = p.shieldMax;
    };
    if (!TAPE) await send(0, key('keydown', 'KeyW'), { kind: 'domEvent', d: { type: 'mousedown', button: 0 } });
    const powers = ['Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5'];
    const times = [];
    // Process CPU per step beside wall time: on a machine shared with other agents a step's wall
    // time swings with their load, its CPU time much less.
    const cpuTimes = [];
    // The reply's own clocks: stepsMs is the simulation work (what the gate calls
    // worker stepP50); pack/tail are the read-model diff, vitals and reply packing that
    // share the same worker turn. Reported beside the wall time so a change can be
    // attributed to the step or to the reply.
    const replyClocks = { stepsMs: [], packMs: [], tailMs: [], drainMs: [], workMs: [], domainShipBytes: [] };
    const paceSamples = typeof adaptiveCombatPace === 'boolean' ? new Map() : null;
    const crowdSamples = [];
    const ents = []; const ships = [];
    let deaths = 0; let spawned = 0;
    lane.host.bus.on('entity:destroyed', () => { deaths++; });
    const floor = FLOOR_STATS ? { landings: 0, landingMax: 0, samples: 0, bodiesMax: 0, below: 0, escaped: 0, lowest: Infinity,
      highest: -Infinity, asleepFrac: [], maxSpeed: 0, causes: {}, kills: 0 } : null;
    if (floor) {
      lane.host.bus.on('physics:floorLanding', (l) => { floor.landings++; floor.landingMax = Math.max(floor.landingMax, l.speed); });
      lane.host.bus.on('entity:killed', (k) => {
        floor.kills++;
        const cause = String(k?.cause || k?.causePhrase || k?.killCause || k?.damageType || k?.source || '?');
        floor.causes[cause] = (floor.causes[cause] || 0) + 1;
      });
    }
    lane.host.bus.on('entity:spawned', () => { spawned++; });
    const profiler = getSimStepProfiler();
    let measuredFrom = null;
    const total = WARM + STEPS;
    for (let i = 0; i < total; i++) {
      if (i === WARM) { if (PROFILE) profiler.reset(); measuredFrom = now(); deaths = 0; spawned = 0; }
      const beat = Math.floor(i / 12);
      const sub = i % 12;
      const commands = [];
      if (!TAPE) {
        if (sub === 0 || sub === 6) commands.push(aim());
        const turn = beat % 4 === 0 ? 'KeyA' : beat % 4 === 2 ? 'KeyD' : null;
        const power = powers[beat % powers.length];
        if (sub === 0) { if (turn) commands.push(key('keydown', turn)); if (beat % 3 === 0) commands.push(key('keydown', power)); }
        if (sub === 6) { if (turn) commands.push(key('keyup', turn)); if (beat % 3 === 0) commands.push(key('keyup', power)); }
        keepAlive();
      }
      const t0 = now();
      const c0 = process.cpuUsage();
      const reply = await send(1, ...commands);
      const dt = now() - t0;
      const c1 = process.cpuUsage(c0);
      if (i >= WARM) {
        times.push(dt);
        cpuTimes.push((c1.user + c1.system) / 1000);
        if (reply) {
          for (const k of Object.keys(replyClocks)) {
            const v = reply[k];
            if (Number.isFinite(v)) replyClocks[k].push(v);
          }
        }
        if (paceSamples) {
          const scale = readTimeEffectScale(state, COMBAT_PACE_TIME_SOURCE);
          paceSamples.set(scale, (paceSamples.get(scale) || 0) + 1);
        }
        if (floor && i % 30 === 0) {
          const law = resolveArenaFloorLaw(state);
          let n = 0; let asleep = 0;
          for (const e of state.entityList) {
            if (!e || e.alive === false || !e.quat || !e.pos) continue;
            n++;
            if (e.physicsSleeping === true) asleep++;
            const y = e.pos.y || 0;
            floor.lowest = Math.min(floor.lowest, y);
            floor.highest = Math.max(floor.highest, y);
            const r = e.physicsBody?.radius || e.radius || 1;
            if (law && y < law.floorTopY + 0.2 * r - 1) {
              floor.below++;
              if ((floor.belowRows ||= []).length < 6) {
                let overhead = null;
                for (const o of state.entityList) {
                  if (!o || o.alive === false || o.type !== 'ship' || !o.pos) continue;
                  const d = Math.hypot(o.pos.x - e.pos.x, o.pos.z - e.pos.z);
                  if (d < (o.radius || 14) + r && (!overhead || d < overhead.d)) overhead = { id: o.id, d: Math.round(d), r: o.radius };
                }
                floor.belowRows.push({ id: e.id, type: e.type, r: Math.round(r * 10) / 10, y: Math.round(y * 10) / 10, tick: state.tick, overhead });
              }
            }
            if (law && law.at && (Math.abs(e.pos.x - law.at.x) > law.halfX + 60 || Math.abs(e.pos.z - law.at.z) > law.halfZ + 60)) floor.escaped++;
            floor.maxSpeed = Math.max(floor.maxSpeed, Math.hypot(e.vel?.x || 0, e.vel?.y || 0, e.vel?.z || 0));
          }
          floor.samples++;
          floor.bodiesMax = Math.max(floor.bodiesMax, n);
          if (n) floor.asleepFrac.push(asleep / n);
        }
        if (i % 30 === 0) {
          ents.push(state.entityList.length);
          let s = 0; for (const e of state.entityList) if (e && e.alive !== false && e.type === 'ship') s++;
          ships.push(s);
          const p = paceSamples ? player() : null;
          if (p?.pos && state.entityIndex?.ready) {
            const ranges = [192, 320, 480, 640];
            const nearby = ranges.map(() => 0);
            let hostiles = 0;
            for (const e of state.entityIndex.shipLike) {
              if (!e?.pos || e.alive === false || !isHostileToPlayer(e, p.team, state)) continue;
              hostiles++;
              const square = (e.pos.x - p.pos.x) ** 2 + (e.pos.z - p.pos.z) ** 2;
              for (let k = 0; k < ranges.length; k++) if (square <= ranges[k] ** 2) nearby[k]++;
            }
            crowdSamples.push({ step: i - WARM, ranges, nearby, hostiles, projectiles: state.entityIndex.projectiles.length });
          }
        }
      }
      // Yield a macrotask now and then so timers and async owners run as they do in the worker.
      if (i % 60 === 59) await new Promise((ok) => setImmediate(ok));
    }
    if (TAPE) out.referenceTape = lane.host.referenceInputTape.readProgress();
    if (paceSamples) {
      let wallTicks = 0;
      let slowedWallTicks = 0;
      for (const [scale, steps] of paceSamples) {
        wallTicks += steps / scale;
        if (scale < 1) slowedWallTicks += steps / scale;
      }
      out.combatPace = {
        enabled: state.settings.gameplay.adaptiveCombatPace === true,
        minScale: Math.min(...paceSamples.keys()),
        stepsByScale: Object.fromEntries(paceSamples),
        modeledRequestedScale: Number((times.length / wallTicks).toFixed(4)),
        modeledSlowedWallShare: Number((slowedWallTicks / wallTicks).toFixed(4)),
        crowdSamples,
      };
    }
    const sorted = times.slice().sort((a, b) => a - b);
    out.ticks = times.length;
    out.meanMs = r2(times.reduce((a, b) => a + b, 0) / Math.max(1, times.length));
    out.p50 = r2(q(sorted, 0.5)); out.p95 = r2(q(sorted, 0.95)); out.p99 = r2(q(sorted, 0.99)); out.max = r2(sorted.at(-1) || 0);
    out.over16 = times.filter((t) => t > 16.7).length;
    out.cpuMeanMs = r2(cpuTimes.reduce((a, b) => a + b, 0) / Math.max(1, cpuTimes.length));
    const clockStats = (arr) => {
      if (!arr.length) return null;
      const s = arr.slice().sort((a, b) => a - b);
      return { mean: r2(arr.reduce((a, b) => a + b, 0) / arr.length), p50: r2(q(s, 0.5)), p95: r2(q(s, 0.95)) };
    };
    out.replyClocks = Object.fromEntries(Object.entries(replyClocks)
      .map(([k, arr]) => [k, clockStats(arr)]).filter(([, v]) => v));
    // Composition counters: how many receipts/bodies/frames the measured ticks carried.
    const physDiag = lane.host.state?.physicsRuntime?.diagnostics;
    if (physDiag) {
      out.impactDiag = {
        receiptsMaxPerTick: physDiag.impactReceiptsMaxPerTick || 0,
        carryMax: physDiag.impactCarryMax || 0,
        carriedTotal: physDiag.impactCarriedTotal || 0,
        foldedTotal: physDiag.impactFoldedTotal || 0,
        padFullScans: physDiag.projectilePadFullScans | 0,
        padAdditions: physDiag.projectilePadAdditions | 0,
      };
      out.activityDiag = {
        s0: physDiag.activityS0, s1: physDiag.activityS1, s2: physDiag.activityS2,
        s3: physDiag.activityS3, s3Mobile: physDiag.activityS3Mobile | 0, physicsBodies: physDiag.activityPhysicsBodies,
        setPieceRetains: physDiag.activitySetPieceRetains | 0,
      };
    }
    const aiSys = lane.host.registry?.get?.('aiPorts');
    const aiDiag = aiSys && aiSys._diag;
    if (aiDiag) out.aiDiag = { sensorFrames: aiDiag.sensorFrames, sensorBatches: aiDiag.sensorBatches, acceptedManeuvers: aiDiag.acceptedManeuvers, flushedManeuvers: aiDiag.flushedManeuvers, contactBaseHit: aiDiag.contactBaseHit, contactBaseBuild: aiDiag.contactBaseBuild, contactBaseMiss: aiDiag.contactBaseMiss, hazardContactsSkipped: aiDiag.hazardContactsSkipped };
    const perPath = lane.host.domainShipPerPath;
    if (perPath && typeof perPath.entries === 'function') {
      out.domainPaths = [...perPath.entries()]
        .sort((a, b) => b[1].bytes - a[1].bytes).slice(0, 12)
        .map(([p, r]) => [p, r.ships, r.bytes]);
    }
    const fieldAffected = lane.host.state?.fieldsRuntime?.affectedIds;
    if (fieldAffected && typeof fieldAffected.size === 'number') out.fieldAffected = fieldAffected.size;
    const fieldKernel = lane.host.registry?.get?.('fields');
    if (fieldKernel && fieldKernel._kernel) out.fieldCount = fieldKernel._kernel.size;
    // Worst 10 s window (600 ticks): what world speed a 60 Hz clock could hold through it.
    let worst = 0;
    for (let i = 0; i + 600 <= times.length; i += 60) {
      let sum = 0; for (let k = i; k < i + 600; k++) sum += Math.max(times[k], 0);
      worst = Math.max(worst, sum / 600);
    }
    out.worst10sMeanMs = r2(worst);
    out.entsMean = Math.round(ents.reduce((a, b) => a + b, 0) / Math.max(1, ents.length));
    out.entsMax = Math.max(0, ...ents);
    out.shipsMean = Math.round(ships.reduce((a, b) => a + b, 0) / Math.max(1, ships.length));
    out.shipsMax = Math.max(0, ...ships);
    out.deaths = deaths; out.spawned = spawned;
    {
      // What the world is made of at the end: a leak shows up here as one kind growing.
      const kinds = new Map();
      for (const e of state.entityList) {
        if (!e || e.alive === false) continue;
        const k = e.type === 'projectile' || e.type === 'pickup' || e.type === 'fx' || e.type === 'payload'
          ? e.type + ':' + ((e.data && (e.data.kind || e.data.weaponId || e.data.commodityId || e.data.fxKind)) || '-') : e.type;
        kinds.set(k, (kinds.get(k) || 0) + 1);
      }
      out.census = [...kinds.entries()].sort((x, y) => y[1] - x[1]).slice(0, 14);
      if (floor) {
        const fr = floor.asleepFrac;
        out.floor = { ...floor, asleepFrac: undefined, asleepMean: fr.length ? r2(fr.reduce((a, b) => a + b, 0) / fr.length) : 0,
          lowest: r2(floor.lowest), highest: r2(floor.highest), maxSpeed: r2(floor.maxSpeed), landingMax: r2(floor.landingMax) };
        console.log('FLOOR ' + JSON.stringify(out.floor));
      }
    }
    out.run = state.run ? { phase: state.run.phase, wave: state.run.wave, kind: state.run.kind } : null;
    out.simTime = r2(state.simTime || 0);
    const diag = state.physicsRuntime && state.physicsRuntime.diagnostics;
    if (diag) out.physics = { bodies: diag.sg02Bodies, dynamic: diag.sg02DynamicBodies, sleeping: diag.dynamicSleeping | 0, backend: diag.backend, ready: diag.sg02Ready };
    const proxyCache = lane.host.state?.physicsRuntime?.dockingProxyCache;
    if (proxyCache) out.dockingProxyCache = proxyCache;
    if (HASH) {
      let h = 2166136261;
      const list = state.entityList.slice().sort((a, b) => a.id - b.id);
      for (const e of list) {
        if (!e || e.alive === false) continue;
        h = fnv(h, e.id); h = fnv(h, e.pos ? e.pos.x : 0); h = fnv(h, e.pos ? e.pos.z : 0);
        h = fnv(h, e.vel ? e.vel.x : 0); h = fnv(h, e.vel ? e.vel.z : 0); h = fnv(h, e.rot || 0); h = fnv(h, e.hull || 0);
      }
      h = fnv(h, state.tick); h = fnv(h, state.rng ? state.rng() : 0);
      out.hash = h.toString(16);
    }
    if (PROFILE) {
      const snap = profiler.snapshot();
      out.profileStep = snap.step;
      out.systems = snap.systems.filter((s) => s.meanMsPerTick >= 0.004)
        .sort((a, b) => b.meanMsPerTick - a.meanMsPerTick)
        .map((s) => ({ id: s.id, nested: s.nested, msPerTick: s.meanMsPerTick, p50: s.p50, p95: s.p95, max: s.max, calls: s.calls }));
      out.topLevelMsPerTick = r2(snap.topLevelMeasuredMs / Math.max(1, snap.ticksMeasured));
      out.systemsMeasured = snap.systemsMeasured;
    }
    out.wallS = r2((now() - measuredFrom) / 1000);
  } finally {
    try { lane.host.registry && lane.host.registry.get('save') && (lane.host.registry.get('save')._suppressUnloadExitSave = true); } catch (_) { /* bench teardown */ }
    try { lane.shutdown(); } catch (_) { /* bench teardown */ }
  }
  return out;
}

function line(o) {
  const ra = o.replyClocks;
  const reply = ra ? `  [step p50 ${ra.stepsMs ? ra.stepsMs.p50 : '-'} mean ${ra.stepsMs ? ra.stepsMs.mean : '-'}; pack mean ${ra.packMs ? ra.packMs.mean : '-'}; tail mean ${ra.tailMs ? ra.tailMs.mean : '-'}]` : '';
  return `${String(o.label).padEnd(10)} step mean ${String(o.meanMs).padStart(6)} cpu ${String(o.cpuMeanMs).padStart(6)}  p50 ${String(o.p50).padStart(6)}  p95 ${String(o.p95).padStart(6)}  p99 ${String(o.p99).padStart(6)}  max ${String(o.max).padStart(6)}  worst10s ${String(o.worst10sMeanMs).padStart(6)}  >16.7ms ${String(o.over16).padStart(4)}/${o.ticks}  ents ${o.entsMean}/${o.entsMax} ships ${o.shipsMean}/${o.shipsMax} deaths ${o.deaths} spawned ${o.spawned} wave ${o.run ? o.run.wave : '-'} ${o.physics ? `bodies ${o.physics.bodies} dyn ${o.physics.dynamic}` : ''}${o.hash ? ' hash ' + o.hash : ''}${reply}${o.census ? ' | census: ' + o.census.map(([k, n]) => k + ' ' + n).join(', ') : ''}`;
}

function referenceFightKey(result) {
  const tape = result.referenceTape;
  if (tape?.status !== 'complete') return null;
  return JSON.stringify([tape.start.tick, tape.start.sha256,
    tape.comparison.tick, tape.comparison.sha256, tape.comparison.census]);
}

const results = [];
const flagSet = (names, on) => Object.fromEntries(names.map((n) => [n, on]));
if (AB) {
  // One process per arm. Sequential arms in a single process share the Rapier WASM heap:
  // the first arm's world is collected and freed only at GC time, so the next arm's world
  // can land on a different heap layout and flip low bits inside world.step (rapier#910 —
  // observed as same-flags arms hashing differently). A fresh process per arm gives every
  // arm a pristine heap; two arms of the same flags then always produce the same hash.
  const self = fileURLToPath(import.meta.url);
  const armArgs = (on) => {
    const args = [self, `--scene=${SCENE}`, `--steps=${STEPS}`, `--warm=${WARM}`, '--emit-result'];
    if (TAPE_PATH) args.push(`--reference-tape=${TAPE_PATH}`);
    if (ARENA) args.push(`--arena=${ARENA}`);
    if (HASH) args.push('--hash');
    if (MORTAL) args.push('--mortal');
    if (PROFILE) args.push('--profile');
    const offs = on ? OFF : [...OFF, ...AB];
    if (offs.length) args.push(`--off=${offs.join(',')}`);
    if (on) args.push(`--on=${AB.join(',')}`);
    args.push(`--label=${on ? 'ON' : 'OFF'}`);
    return args;
  };
  for (let r = 0; r < ROUNDS; r++) {
    for (const on of r % 2 === 0 ? [false, true] : [true, false]) {
      const arm = spawnSync(process.execPath, armArgs(on), {
        encoding: 'utf8',
        maxBuffer: 64 * 1024 * 1024,
        cwd: ROOT,
      });
      if (arm.error) throw arm.error;
      if (arm.stderr) process.stderr.write(arm.stderr);
      if (arm.status !== 0) {
        if (arm.stdout) process.stdout.write(arm.stdout);
        throw new Error(`bench arm ${on ? 'ON' : 'OFF'} exited ${arm.status}`);
      }
      const rows = String(arm.stdout || '').split('\n').filter(Boolean);
      const sentinel = rows.findLast((row) => row.startsWith(RESULT_SENTINEL));
      if (!sentinel) {
        for (const row of rows) console.log(row);
        throw new Error('bench arm produced no result row');
      }
      const res = JSON.parse(sentinel.slice(RESULT_SENTINEL.length));
      results.push(res);
      for (const row of rows) if (!row.startsWith(RESULT_SENTINEL)) console.log(row);
    }
  }
  const med = (arr) => { const s = arr.slice().sort((a, b) => a - b); return s[Math.floor(s.length / 2)]; };
  const firstFight = TAPE && referenceFightKey(results[0]);
  if (TAPE && (!firstFight || !results.every(result => referenceFightKey(result) === firstFight))) {
    console.log('Reference fight state or census diverged. Timing comparison withheld.');
  } else {
    for (const k of ['meanMs', 'cpuMeanMs', 'p50', 'p95', 'p99', 'worst10sMeanMs']) {
      const off = med(results.filter((x) => x.label === 'OFF').map((x) => x[k]));
      const on = med(results.filter((x) => x.label === 'ON').map((x) => x[k]));
      console.log(`  ${k.padEnd(16)} OFF ${off}  ON ${on}  (${r2((on - off) / off * 100)} %)`);
    }
    for (const [group, key] of [['stepsMs', 'p50'], ['stepsMs', 'mean'], ['packMs', 'mean'], ['tailMs', 'mean']]) {
      const pick = (x) => x.replyClocks && x.replyClocks[group] ? x.replyClocks[group][key] : null;
      const off = med(results.filter((x) => x.label === 'OFF').map(pick).filter((v) => v != null));
      const on = med(results.filter((x) => x.label === 'ON').map(pick).filter((v) => v != null));
      if (off && on) console.log(`  ${(group + '.' + key).padEnd(16)} OFF ${off}  ON ${on}  (${r2((on - off) / off * 100)} %)`);
    }
  }
} else {
  const res = await runArm(LABEL, { ...flagSet(OFF, false), ...flagSet(ON, true) });
  results.push(res);
  if (!EMIT_RESULT) console.log(`bench-sim-fight ${SCENE} on ${os.cpus()[0].model.trim()} (${res.wallS} s wall for ${res.simTime} s sim)`);
  console.log(line(res));
  if (EMIT_RESULT) console.log(RESULT_SENTINEL + JSON.stringify(res));
  if (res.systems) {
    console.log(`per-system (ms per step, measured span; ${res.systemsMeasured} rows, top-level sum ${res.topLevelMsPerTick}):`);
    for (const s of res.systems.slice(0, TOP)) console.log(`  ${(s.nested ? '. ' : '') + s.id}`.padEnd(40) + String(s.msPerTick).padStart(8) + '   p50 ' + String(s.p50).padStart(7) + '  p95 ' + String(s.p95).padStart(7) + '  max ' + String(s.max).padStart(7));
    const rest = res.systems.slice(TOP).filter((s) => !s.nested);
    console.log(`  (${rest.length} more top-level rows: ${r2(rest.reduce((a, s) => a + s.msPerTick, 0))} ms)`);
  }
}
if (!EMIT_RESULT) {
  mkdirSync(dirname(OUTPUT), { recursive: true });
  writeFileSync(OUTPUT, JSON.stringify(results, null, 1));
}
process.exit(0);
