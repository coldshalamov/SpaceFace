// Headless fight bench for the simulation worker's step cost (sim performance, 2026-11-21).
//
// Runs a REAL fight through the same host the sim worker uses (createSimHost: command drain, the
// production step, journal, read-model diff, reply packing), in Node, with a busy deterministic
// hand: thrust held, turns, the trigger held at the nearest enemy, powers tapped. No window, no
// GPU. Run through scripts/fleet/game-lock.mjs on the shared machine. One tick per directive, each timed.
//
//   node scripts/bench-sim-fight.mjs --scene=swarm6|swarm12|adventure [--steps=3600] [--warm=900] [--crowd=N]
//        [--profile]            per-system table (ms per step) over the measured span
//        [--budget]             the exact counters the budget gate reads (run with node --expose-gc and a large
//                               semi-space; scripts/engine/budget-check.mjs does that): bytes allocated, entity-list
//                               walks, systems stepped, AI thinks and projectile hits per tick; prints BUDGET_ROWS <json>
//        [--ab=<flag>[,<flag>]] run the scene with the named simCoreFlags OFF, then ON, alternating
//                               (--rounds=2 pairs), one process per arm: the matched comparison
//                               on a machine whose load swings 2-3x a minute, with a pristine
//                               Rapier heap per arm so same-flags arms hash identically
//        [--source-baseline=<ref> --source-modules=src/a.js,src/b.js]
//                               compare the named Git files against their working-tree versions
//                               with identical flags. All other files come from the working tree.
//        [--off=<flag>,..]      single arm with these flags off
//        [--hash]               print a state hash (run twice: the same seed must give the same hash)
//        [--full-replies]       the old bench shape: full vitals and domain detail on every reply (A/B only)
//        [--mortal]             let the player die (default: the hull is refilled so the fight lasts)
//        [--reference-tape=<json>] reuse one recorded Swarm input tape through the live input owner
//        [--on=<flag>,..]       single arm with these flags on (complement of --off)
//        [--emit-result]        arm-run output for the --ab parent: no banner, result JSON last line
//        [--arena=<id>]         Swarm arena (default the Foundry, helios_core); e.g. cryo_drift for a space room
//        [--floor-stats]        FLOOR-GRAVITY-1: floor bodies, sleep, lowest/highest, escapes, landings, kills by cause
//        [--pay]                every paid kill's cause phrase and experience per kill (room kills pay 2.5x)
//        [--weapon=<id>]        fit one named weapon through the ships owner before the fight
//        [--status-stats]       report kills by cause, burning stacks and rolling 60-tick spread
//        [--tail]               whole-run per-system tails (implies --profile). The profile table's p50/p95 come
//                               from a 256-tick ring (the last ~4 s of the arm); --tail keeps every measured tick
//                               for physics/AI/fields, counts GC pauses, and counts physics-ONLY spikes (physics
//                               far over its median while the rest of the step was not), which tells a physics
//                               tail from a machine-wide stall.
//        [--load=god [--gate=12]] the god build: ranks +1 Shot 2, Bounce/Pierce/Flame/Knockback 3 through the
//                               run's pilot record, the room held at 30 hulls (materializeWaveBatch), live bolts held at
//                               400 by firing faster; reports bolts, hits/s, chunks and the projectile physics sub-rows;
//                               --gate=<ms> exits non-zero when the mean tick exceeds it.
//        [--gc]                 long-step counts, the 10 worst steps with their top profile buckets, and every
//                               GC pause (start, duration, kind) mapped to the step it fell in, with the share of
//                               over-33 ms steps that overlap a pause of 5 ms or more.
//
// For a function-level profile:  node --cpu-prof --cpu-prof-dir=.devshots/sim-bench scripts/bench-sim-fight.mjs ...
// Writes the report to .devshots/sim-bench by default, or the requested --out file.
import { mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import os from 'node:os';
import { parseLoadArgs, rankNodesFor, createGodLoadHolder, evaluateGate, GOD_SUB_ROWS } from './lib/simBenchGodLoad.mjs';

process.env.SPACEFACE_PLAYER_STORE_DIR = '';
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const argv = Object.fromEntries(process.argv.slice(2).map((a) => {
  const m = a.match(/^--([^=]+)(?:=(.*))?$/);
  return m ? [m[1], m[2] ?? true] : [a, true];
}));
if (argv.help === true) {
  console.log(`Usage: node scripts/bench-sim-fight.mjs [options]
  --scene=swarm6|swarm12|adventure  Scene (default swarm6)
  --crowd=N                     Top the Swarm room to N AI ships (effective maximum 40)
  --steps=3600 --warm=900          Measured and warm-up steps
  --weapon=<id>                   Fit one weapon using the existing ships owner
  --status-stats                  Burning stack/spread bounds and kills by cause
  --pay --floor-stats             Existing reward and floor reports
  --profile --tail --hash         Existing diagnostic reports
  --gc                            Long steps (>16.7/>33 ms), 10 worst steps with top 3 buckets,
                                  and GC pauses mapped to the steps they landed in
  --full-replies                 Full detail on every reply (old bench shape); default is the player build's cadence
  --arena=<id> --mortal           Arena selection and player mortality
  --reference-tape=<json>         Recorded public input tape
  --on=<flags> --off=<flags>      Simulation flag overrides
  --ab=<flags> --rounds=2         Matched flag comparison
  --source-baseline=<ref> --source-modules=src/a.js,src/b.js
                                  Matched Git-versus-working-tree comparison of those modules
  --out=<file> --label=<name>     Report destination and label
  --emit-result                  Print machine-readable result`);
  process.exit(0);
}
const LOAD = parseLoadArgs(argv);
const SCENE = String(argv.scene || (LOAD.god ? 'swarm12' : 'swarm6'));
const TAPE_PATH = typeof argv['reference-tape'] === 'string' ? resolve(ROOT, argv['reference-tape']) : null;
if (TAPE_PATH && statSync(TAPE_PATH).size > 256 * 1024) throw new RangeError('Reference input tape is too large');
const TAPE = TAPE_PATH ? JSON.parse(readFileSync(TAPE_PATH, 'utf8')) : null;
if (TAPE_PATH && (TAPE?.schema !== 'spaceface.reference-input-tape.v1'
    || SCENE !== `swarm${TAPE.wave}` || !TAPE.commands?.length)) {
  throw new Error('Reference tape must match the requested Swarm round');
}
const STEPS = TAPE ? TAPE.commands.at(-1).tick + 1 : Number(argv.steps || 3600);
const WARM = TAPE ? 0 : Number(argv.warm || 900);
const TAIL = argv.tail === true;
// --budget: the deterministic-counter rows of design/program/engine/budget.json (scripts/engine/budget-check.mjs).
const BUDGET = argv.budget === true;
const PROFILE = argv.profile === true || TAIL || LOAD.god || BUDGET;
const GC = argv.gc === true;
const SOURCE_ARM = argv['source-arm'] === true;
const HASH = argv.hash === true || SOURCE_ARM;
// Production-shaped by default: scheduled vitals, detail about every sixth step, flight-step host.
const ORDINARY_REPLIES = argv['full-replies'] !== true;
const MORTAL = argv.mortal === true;
const ROUNDS = Number(argv.rounds || 2);
const AB = typeof argv.ab === 'string' ? argv.ab.split(',').filter(Boolean) : null;
const SOURCE_AB = argv['source-baseline'] != null || argv['source-modules'] != null;
const COMPARE = AB || SOURCE_AB;
const OFF = typeof argv.off === 'string' ? argv.off.split(',').filter(Boolean) : [];
const ON = typeof argv.on === 'string' ? argv.on.split(',').filter(Boolean) : [];
const EMIT_RESULT = argv['emit-result'] === true;
const LABEL = typeof argv.label === 'string' ? argv.label : SCENE;
const ARENA = typeof argv.arena === 'string' ? argv.arena : null;
const CROWD = Number(argv.crowd || 0);
const FLOOR_STATS = argv['floor-stats'] === true;
const PAY = argv.pay === true;
const WEAPON_ID = typeof argv.weapon === 'string' ? argv.weapon : null;
const STATUS_STATS = argv['status-stats'] === true;
const OUTPUT = typeof argv.out === 'string' ? resolve(ROOT, argv.out)
  : join(ROOT, '.devshots/sim-bench', `${SCENE}${SOURCE_AB ? '-source-ab' : AB ? '-ab' : ''}${ORDINARY_REPLIES ? '' : '-full-replies'}.json`);
const ADVENTURE_ROW_IDS = ['sg02.syncStatic', 'physics.sweep.setup', 'plants', 'titles', 'world'];
const TOP = Number(argv.top || 34);
const RESULT_SENTINEL = 'BENCH_RESULT_JSON ';

if (SOURCE_AB && (AB || EMIT_RESULT || typeof argv['source-baseline'] !== 'string' || !argv['source-baseline']
    || typeof argv['source-modules'] !== 'string' || !argv['source-modules'])) {
  throw new Error('Source comparison requires both --source-baseline and --source-modules without --ab or --emit-result');
}
if (SOURCE_AB && (!Number.isSafeInteger(ROUNDS) || ROUNDS < 1 || !Number.isSafeInteger(STEPS) || STEPS < 1
    || !Number.isSafeInteger(WARM) || WARM < 0)) {
  throw new Error('Source comparison requires positive integer rounds and measured steps, and nonnegative integer warm-up');
}
if (SOURCE_ARM && (COMPARE || !EMIT_RESULT)) throw new Error('--source-arm is reserved for source comparison children');
const sourceOverlay = SOURCE_AB || SOURCE_ARM ? await import('./lib/simBenchSourceOverlay.mjs') : null;
const installedSources = SOURCE_ARM
  ? sourceOverlay.installBenchSourceSnapshot(ROOT, JSON.parse(readFileSync(0, 'utf8')))
  : null;

// Only an arm imports the simulation graph, after installing its exact source snapshot.
const loadArmModule = (specifier) => COMPARE ? {} : import(specifier);
const { bootSimHost } = await loadArmModule('./test-kit/simHost.mjs');
const { createBus } = await loadArmModule('../src/core/eventBus.js');
const { SWARM_RULESET } = await loadArmModule('../src/data/swarmMode.js');
const { crucibleSetupFor, requestCrucibleRun, CRUCIBLE_ARENA_ID, CRUCIBLE_DEFAULT_STARTER_ID } = await loadArmModule('../src/ui/crucibleLaunch.js');
const { swarmStartAtRound, swarmArcadeSeedFor } = await loadArmModule('../src/data/swarmLadder.js');
const { getSimStepProfiler } = await loadArmModule('../src/core/simStepProfiler.js');
const { PackBrain } = await loadArmModule('../src/ai/pack/packBrain.js');
const { EnemyMindRuntime } = await loadArmModule('../src/ai/enemyMind/runtime.js');
const entityQueryModule = await loadArmModule('../src/core/entityQuery.js');
const { setSimCoreFlags } = await loadArmModule('../src/core/simCoreFlags.js');
const { resolveArenaFloorLaw } = await loadArmModule('../src/core/physics.js');
const { fieldContainsPoint } = await loadArmModule('../src/core/fields/fieldKernel.js');
const { materializeWaveBatch, SURVIVAL_COHORT_TAG } = await loadArmModule('../src/systems/waveMaterialization.js');
const { waveOwnerId } = await loadArmModule('../src/systems/survivalWave.js');
const { WEAPONS: WEAPON_ROWS } = await loadArmModule('../src/data/weapons.js');
const weaponDefs = new Map((WEAPON_ROWS || []).map((row) => [row.id, row]));

const scenarioContract = COMPARE ? null : JSON.parse(readFileSync(join(ROOT, 'src/data/scenarios/47a.scenario.json'), 'utf8'));
const now = () => performance.now();
const q = (sorted, p) => (sorted.length ? sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil(p * sorted.length) - 1))] : 0);
const r2 = (v) => Math.round(v * 100) / 100;
const r3 = (v) => Math.round(v * 1000) / 1000;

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

// FLOOR-GRAVITY-1 (--floor-stats): who wakes a sleeping floor body. The owner's explicit wake
// paths are tagged as they run; a body Rapier itself woke (touched by a moving body, or its
// island) carries no tag and counts as "solver".
if (FLOOR_STATS) {
  const { Sg02DynamicBodyOwner } = await import('../src/core/sg02DynamicBodyOwner.js');
  const P = Sg02DynamicBodyOwner.prototype;
  const sleepingFloor = (rec) => !!(rec && rec.floorBody === true && rec.body
    && typeof rec.body.isSleeping === 'function' && rec.body.isSleeping() === true);
  const srcCaller = () => {
    const lines = String(new Error().stack || '').split('\n');
    const at = lines.find((l, k) => k > 1 && /src[\\/]/.test(l) && !/_wakeSleepingBody/.test(l)) || '';
    const m = at.match(/at (?:[\w$]+\.)?([\w$<>]+) /);
    return m ? m[1] : '?';
  };
  const wrapTag = (name, pick, tag) => {
    const orig = P[name];
    if (typeof orig !== 'function') return;
    P[name] = function wrappedForWakeTag(...args) {
      const rec = pick.call(this, ...args);
      if (sleepingFloor(rec)) rec._benchWake = tag(args);
      return orig.apply(this, args);
    };
  };
  wrapTag('_wakeSleepingBody', (rec) => rec, () => 'explicit:' + srcCaller());
  wrapTag('_applyCommand', (rec) => rec, (args) => (args[1] && args[1].control ? 'command:control' : 'command:impulse'));
  wrapTag('applyImpulse', function pick(input) { return this.records && this.records.get(input && input.entityId); },
    (args) => 'applyImpulse:' + String((args[0] && (args[0].reason || args[0].kind || args[0].source)) || '?'));
  const resync = P._maybeResyncBodyPose;
  P._maybeResyncBodyPose = function wrappedResync(rec, entity) {
    const was = sleepingFloor(rec);
    const wrote = resync.call(this, rec, entity);
    if (was && wrote === true) rec._benchWake = 'resync';
    // A gameplay system wrote this body's place (a story prop's script, a pad move): its motion is
    // scripted, not physics.
    if (wrote === true && rec) rec._benchResyncTick = this.tick;
    return wrote;
  };
}

/**
 * FLOOR-GRAVITY-1 (--floor-stats): launches (a floor body leaving the deck at over 200 WU/s, past
 * any hit's bounded lift) with what it touched, and the highest/lowest body height.
 * Every floor body classified each 10 ticks as asleep, carried
 * (on a line), airborne, still (awake, not moving), slow (0.3-10 WU/s or under 1.5 rad/s on the
 * floor) or moving. A body slow for a full second is CREEPING: a skid at the floor's friction
 * passes through that band in under 0.2 s, so a second of it means something keeps pushing.
 * "Free" creep is creep with no ship within touching distance and no field on the body. A body a
 * gameplay script is moving (its place was written in the last half second) is "scripted", not creep.
 */
function createFloorCreepMeter(host, state) {
  const SAMPLE = 10;
  const dt = SAMPLE / 60;
  const physicsSys = host.registry && typeof host.registry.get === 'function' ? host.registry.get('physics') : null;
  const owner = () => (physicsSys && physicsSys._sg02) || null;
  if (host.bus && typeof host.bus.on === 'function') {
    host.bus.on('physics:impact', (p) => {
      if (!p || p.aId == null || p.bId == null) return;
      const row = { tick: state.tick, closing: Math.round(p.preSolveClosingSpeed || 0), imp: Math.round(p.impulse || 0) };
      noteContact(p.aId, { ...row, other: p.bId });
      noteContact(p.bId, { ...row, other: p.aId });
    });
  }
  const m = { cls: { asleep: 0, still: 0, slow: 0, moving: 0, carried: 0, airborne: 0 }, wakes: Object.create(null),
    maxVy: 0, maxY: -Infinity, minY: Infinity, launches: [],
    creepPerSecond: [], freeCreepPerSecond: [], visibleCreepPerSecond: [], scriptedSlowPerSecond: [], creepIds: new Set(), worst: new Map(),
    scriptedWorst: new Map() };
  // Rise-bound trace: what still reaches the 120 WU/s ceiling (the packet's open item). A body is
  // read before the owner's post-step clamp: a pre-clamp value over the bound means the bound fired
  // (a solver spike or a lift past anything the gameplay applies); a value near it is the cohort
  // that rides the cap. Records what the body was doing (carried, recently impressed, last vy).
  const riseTrace = { patched: false, clamps: [], near: [] };
  // Recent contact receipts per body, so a rise-clamp row can name what last touched it.
  const contactRing = new Map();
  const noteContact = (id, row) => {
    if (id == null) return;
    let list = contactRing.get(id);
    if (!list) contactRing.set(id, list = []);
    list.push(row);
    if (list.length > 6) list.shift();
  };
  const traceRow = (o, rec, v, p) => ({
    tick: state.tick, id: rec.entity && rec.entity.id, type: rec.entity && rec.entity.type,
    r: rec.spec && Math.round((rec.spec.radius || 0) * 10) / 10,
    y: Math.round(p.y * 10) / 10, vy: Math.round(v.y * 10) / 10,
    vx: Math.round(v.x * 10) / 10, vz: Math.round(v.z * 10) / 10,
    lastVy: Math.round((rec._floorPrevVy || 0) * 10) / 10,
    carried: rec._floorCarried === true,
    hitTicksAgo: Number.isSafeInteger(rec._impulseStampTick) ? state.tick - rec._impulseStampTick : null,
    touching: rec.entity ? ([...touchKinds(o, rec)].sort().join('+') || 'nothing') : null,
    nearShip: rec.entity ? shipNear(rec.entity, rec.spec && rec.spec.radius || 1) : null,
    recent: rec.entity ? (contactRing.get(rec.entity.id) || []).slice(-4) : null,
  });
  const patchRiseTrace = (o) => {
    if (riseTrace.patched) return;
    const proto = Object.getPrototypeOf(o);
    const orig = proto && proto._floorKinematics;
    if (typeof orig !== 'function') return;
    riseTrace.patched = true;
    proto._floorKinematics = function tracedFloorKinematics(rec) {
      try {
        if (rec && rec.floorBody === true && rec.body && this._floorLaw) {
          const v = rec.body.linvel();
          if (v.y > 121 && riseTrace.clamps.length < 24) {
            riseTrace.clamps.push(traceRow(this, rec, v, rec.body.translation()));
          } else if (v.y >= 105 && v.y <= 121 && riseTrace.near.length < 40) {
            const row = traceRow(this, rec, v, rec.body.translation());
            if (!riseTrace.near.some((q) => q.id === row.id)) riseTrace.near.push(row);
          }
        }
      } catch (_) { /* measurement only */ }
      return orig.call(this, rec);
    };
  };
  const now = { creep: new Set(), free: new Set(), visible: new Set(), scripted: new Set() };
  const prev = new Map();
  // Insomniacs: awake, still on the floor for 2.5 s or more (Rapier sleeps a body still for 2 s).
  // What they touch and which body calls they receive says what keeps them up.
  const insomnia = { samples: 0, touching: Object.create(null), calls: Object.create(null), fields: Object.create(null), patched: false };
  const BODY_CALLS = ['wakeUp', 'setLinvel', 'setAngvel', 'setTranslation', 'setRotation', 'applyImpulse', 'applyImpulseAtPoint',
    'addForce', 'addTorque', 'applyTorqueImpulse', 'setGravityScale', 'setAdditionalMassProperties', 'setLinearDamping',
    'setAngularDamping', 'enableCcd', 'setSoftCcdPrediction', 'lockRotations', 'setEnabledRotations', 'setEnabledTranslations',
    'resetForces', 'resetTorques', 'recomputeMassPropertiesFromColliders', 'setDominanceGroup'];
  const patchBodyCalls = (R) => {
    if (insomnia.patched || !R || !R.RigidBody) return;
    insomnia.patched = true;
    const P = R.RigidBody.prototype;
    for (const name of BODY_CALLS) {
      const orig = P[name];
      if (typeof orig !== 'function') continue;
      P[name] = function countedForInsomnia(...args) {
        if (this.__fgInsomniac === true) {
          const n = insomnia.calls[name] = (insomnia.calls[name] || 0) + 1;
          if (n % 97 === 1) {
            // Who calls it: the first three frames in src/, and the size of what it applies.
            const frames = String(new Error().stack || '').split('\n').filter((l) => /src[\\/]/.test(l)).slice(0, 3)
              .map((l) => (l.match(/at (?:[\w$]+\.)?([\w$<>]+) .*[\\/]([\w.]+\.js):(\d+)/) || []).slice(1).join(':'));
            const a0 = args[0];
            const mag = a0 && typeof a0 === 'object' ? Math.round(Math.hypot(a0.x || 0, a0.y || 0, a0.z || 0) * 1000) / 1000 : null;
            const key = name + ' <- ' + frames.join(' <- ');
            const row = (insomnia.callers ||= Object.create(null))[key] ||= { n: 0, mags: [] };
            row.n++;
            if (row.mags.length < 6) row.mags.push(mag);
          }
        }
        return orig.apply(this, args);
      };
    }
  };
  const touchKinds = (o, rec) => {
    const kinds = new Set();
    const floorCollider = o._floorStatic && o._floorStatic.collider;
    for (const collider of rec.colliders && rec.colliders.length ? rec.colliders : [rec.collider]) {
      if (!collider) continue;
      o.world.contactPairsWith(collider, (other) => {
        let active = false;
        o.world.contactPair(collider, other, (manifold) => { if (manifold.numSolverContacts() > 0) active = true; });
        if (!active) return;
        if (floorCollider && other.handle === floorCollider.handle) { kinds.add('floor'); return; }
        const owned = o._colliderOwners && o._colliderOwners.get(other.handle);
        const orec = owned && owned.rec;
        if (!orec) { kinds.add('unowned'); return; }
        if (((other.collisionGroups() >>> 16) & 0x0020) !== 0) { kinds.add('keel'); return; }
        if (orec.floorBody === true) { kinds.add(orec.body.isSleeping() ? 'floorBody-asleep' : 'floorBody-awake'); return; }
        kinds.add(orec.spec && orec.spec.dynamic ? 'dynamic-' + (orec.entity && orec.entity.type) : 'fixed-' + (orec.entity && orec.entity.type));
      });
    }
    return kinds;
  };
  const fieldsSys = host.registry && typeof host.registry.get === 'function' ? host.registry.get('fields') : null;
  // Which fields hold a body: environmental (ambient room), player, npc, or other tags, by kind.
  const fieldTags = (e) => {
    const list = fieldsSys && fieldsSys._kernel && typeof fieldsSys._kernel.list === 'function' ? fieldsSys._kernel.list() : [];
    const tags = [];
    for (const f of list) {
      if (!f || !e.pos || !fieldContainsPoint(f, e.pos.x, e.pos.z)) continue;
      const who = f.tag || (f.ownerId != null ? (f.ownerId === state.playerId ? 'player' : 'npc') : 'untagged');
      tags.push(who + ':' + f.kind);
    }
    return tags.sort().join('+') || 'none';
  };
  const shipNear = (e, r) => {
    for (const o of state.entityList) {
      if (!o || o.alive === false || (o.type !== 'ship' && o.type !== 'drone') || !o.pos || !e.pos) continue;
      if (Math.hypot(o.pos.x - e.pos.x, o.pos.z - e.pos.z) < (o.radius || 14) * 1.4 + r + 20) return o.id;
    }
    return null;
  };
  return {
    tick(i) {
      const o = owner();
      if (!o || !o.dynamicRecords || !o._floorLaw) return;
      const law = o._floorLaw;
      patchBodyCalls(o.RAPIER);
      patchRiseTrace(o);
      for (const rec of o.dynamicRecords) {
        if (rec.floorBody !== true || !rec.body) continue;
        const asleep = rec.body.isSleeping() === true;
        if (rec._benchWasAsleep === true && !asleep) {
          const tag = rec._benchWake || 'solver';
          m.wakes[tag] = (m.wakes[tag] || 0) + 1;
        }
        rec._benchWasAsleep = asleep;
        rec._benchWake = null;
        if (!asleep) {
          // A body leaving the deck faster than any hit's bounded lift is a launch (jank).
          const lv = rec.body.linvel();
          const prevVy = rec._benchVy || 0;
          rec._benchVy = lv.y;
          if (lv.y > 200 && prevVy < 150 && m.launches.length < 12) {
            const tr = rec.body.translation();
            m.launches.push({ tick: state.tick, id: rec.entity && rec.entity.id, type: rec.entity && rec.entity.type,
              r: rec.spec && rec.spec.radius, y: Math.round(tr.y * 10) / 10, v: [lv.x, lv.y, lv.z].map(Math.round),
              carried: rec._floorCarried === true, touching: [...touchKinds(o, rec)].sort().join('+') || 'nothing' });
          }
          if (lv.y > m.maxVy) m.maxVy = lv.y;
          const ty = rec.body.translation().y;
          if (ty > m.maxY) m.maxY = ty;
          if (ty < m.minY) m.minY = ty;
        }
      }
      if (i % SAMPLE !== 0) return;
      const affected = state.fieldsRuntime && state.fieldsRuntime.affectedIds;
      for (const rec of o.dynamicRecords) {
        if (rec.floorBody !== true || !rec.body || !rec.entity) continue;
        const e = rec.entity;
        const t = rec.body.translation();
        const q = rec.body.rotation();
        const p = prev.get(e.id);
        const r = (rec.spec && rec.spec.radius) || 1;
        const cur = { x: t.x, y: t.y, z: t.z, qx: q.x, qy: q.y, qz: q.z, qw: q.w, run: 0,
          dist: p ? p.dist : 0, maxRun: p ? p.maxRun : 0, stillRun: 0 };
        prev.set(e.id, cur);
        const d = p ? Math.hypot(t.x - p.x, t.z - p.z) : 0;
        if (!p || d > 400) continue; // first sight, or a frame-origin rebase
        const vy = Math.abs(t.y - p.y) / dt;
        const dot = Math.min(1, Math.abs(q.x * p.qx + q.y * p.qy + q.z * p.qz + q.w * p.qw));
        const sp = d / dt;
        const wr = 2 * Math.acos(dot) / dt;
        let c;
        if (rec._floorCarried === true) c = 'carried';
        else if (rec.body.isSleeping() === true) c = 'asleep';
        else if (vy > 2 || t.y > law.floorTopY + 2.2 * r + 2) c = 'airborne';
        else if (sp < 0.3 && wr < 0.05) c = 'still';
        else if (sp < 10 && wr < 1.5) c = 'slow';
        else c = 'moving';
        m.cls[c]++;
        cur.stillRun = c === 'still' ? p.stillRun + 1 : 0;
        const insomniac = cur.stillRun >= 15;
        rec.body.__fgInsomniac = insomniac;
        if (insomniac) {
          insomnia.samples++;
          const kinds = touchKinds(o, rec);
          const key = kinds.size ? [...kinds].sort().join('+') : 'nothing';
          insomnia.touching[key] = (insomnia.touching[key] || 0) + 1;
          if (insomnia.samples % 7 === 1) {
            const ft = fieldTags(e);
            insomnia.fields[ft] = (insomnia.fields[ft] || 0) + 1;
          }
          if (!insomnia.example && key === 'floor') {
            const v = rec.body.linvel(); const w = rec.body.angvel();
            insomnia.example = { id: e.id, type: e.type, r, v: [v.x, v.y, v.z].map((n) => Math.round(n * 1000) / 1000),
              w: [w.x, w.y, w.z].map((n) => Math.round(n * 1000) / 1000), y: Math.round(t.y * 100) / 100,
              lengthUnit: o.world.integrationParameters && o.world.integrationParameters.lengthUnit };
          }
        }
        if (c === 'slow') { cur.run = p.run + 1; cur.dist += d; }
        cur.maxRun = Math.max(cur.maxRun, cur.run);
        const scripted = rec._benchResyncTick != null && o.tick - rec._benchResyncTick < 30;
        if (cur.run >= 6 && scripted) {
          now.scripted.add(e.id);
          const label = (e.data && (e.data.scanLabel || (e.data.swarmFloorPad && e.data.swarmFloorPad.label) || e.data.storyPropKind)) || null;
          const sw = m.scriptedWorst.get(e.id) || { id: e.id, type: e.type, label: label && String(label).slice(0, 60), mass: rec.spec && rec.spec.mass, dist: 0, samples: 0 };
          sw.dist = Math.round(cur.dist * 10) / 10;
          sw.samples++;
          m.scriptedWorst.set(e.id, sw);
        }
        if (cur.run >= 6 && !scripted) {
          now.creep.add(e.id);
          m.creepIds.add(e.id);
          const near = shipNear(e, r);
          const field = !!(affected && typeof affected.has === 'function' && affected.has(e.id));
          if (near == null && !field) now.free.add(e.id);
          if (sp >= 1 || wr >= 0.2) now.visible.add(e.id);
          const w = m.worst.get(e.id) || { id: e.id, type: e.type, r: Math.round(r * 10) / 10, dist: 0, maxRunS: 0, sp: 0, wr: 0, nearShip: 0, field: 0, samples: 0 };
          w.dist = Math.round(cur.dist * 10) / 10;
          w.maxRunS = Math.round(cur.maxRun * dt * 10) / 10;
          w.sp = Math.max(w.sp, Math.round(sp * 100) / 100);
          w.wr = Math.max(w.wr, Math.round(wr * 100) / 100);
          if (near != null) w.nearShip++;
          if (field) w.field++;
          w.samples++;
          const ft = fieldTags(e);
          (w.fields ||= {})[ft] = (w.fields[ft] || 0) + 1;
          m.worst.set(e.id, w);
        }
      }
      if (i % 60 === 0) {
        m.creepPerSecond.push(now.creep.size); now.creep.clear();
        m.freeCreepPerSecond.push(now.free.size); now.free.clear();
        m.visibleCreepPerSecond.push(now.visible.size); now.visible.clear();
        m.scriptedSlowPerSecond.push(now.scripted.size); now.scripted.clear();
        if (prev.size > 600) for (const id of prev.keys()) if (!state.entities.get(id)) prev.delete(id);
      }
    },
    report() {
      const total = Object.values(m.cls).reduce((a, b) => a + b, 0) || 1;
      const stat = (arr) => {
        const s = arr.slice().sort((a, b) => a - b);
        return { mean: r2(arr.reduce((a, b) => a + b, 0) / Math.max(1, arr.length)), p95: s.length ? s[Math.min(s.length - 1, Math.ceil(0.95 * s.length) - 1)] : 0, max: s.at(-1) || 0, seconds: arr.length };
      };
      return {
        bodySamples: total,
        share: Object.fromEntries(Object.entries(m.cls).map(([k, v]) => [k, r2(v / total)])),
        creepingPerSecond: stat(m.creepPerSecond),
        freeCreepingPerSecond: stat(m.freeCreepPerSecond),
        visibleCreepingPerSecond: stat(m.visibleCreepPerSecond),
        // Slow on the deck because a gameplay script moves it (not counted as creep).
        scriptedSlowPerSecond: stat(m.scriptedSlowPerSecond),
        scriptedWorst: [...m.scriptedWorst.values()].sort((a, b) => b.dist - a.dist).slice(0, 4),
        creepBodies: m.creepIds.size,
        wakes: Object.fromEntries(Object.entries(m.wakes).sort((a, b) => b[1] - a[1])),
        insomniacs: { samples: insomnia.samples, share: r2(insomnia.samples / total),
          touching: Object.fromEntries(Object.entries(insomnia.touching).sort((a, b) => b[1] - a[1])),
          bodyCallsWhileInsomniac: Object.fromEntries(Object.entries(insomnia.calls).sort((a, b) => b[1] - a[1])),
          callers: insomnia.callers || null,
          fieldsSampled: Object.fromEntries(Object.entries(insomnia.fields).sort((a, b) => b[1] - a[1])),
          example: insomnia.example || null },
        worst: [...m.worst.values()].sort((a, b) => b.dist - a.dist).slice(0, 8),
        climb: { maxVy: r2(m.maxVy), maxY: r2(m.maxY), minY: r2(m.minY), launches: m.launches,
          riseClamps: riseTrace.clamps, riseNearCap: riseTrace.near,
          rescuedFromBelowDeck: (owner() && owner()._diagnostics && owner()._diagnostics.floorRescues) | 0 },
      };
    },
  };
}

/**
 * FLOOR-GRAVITY-1 (--pay): every paid kill's cause phrase and experience. A room kill (thrown
 * mass, the arena's walls, a ram, a chain blast...) pays 2.5x a gun kill (survivalRewards.js), so
 * experience per kill by phrase shows the room pay holding.
 */
function createPayTally(bus) {
  const kills = Object.create(null);
  const xp = Object.create(null);
  bus.on('run:awardRequested', (a) => {
    if (!a || a.reason !== 'kill') return;
    const phrase = a.causePhrase || '(none)';
    kills[phrase] = (kills[phrase] || 0) + 1;
    xp[phrase] = (xp[phrase] || 0) + (a.xp || 0);
  });
  return {
    report() {
      return Object.fromEntries(Object.keys(kills).sort((x, y) => kills[y] - kills[x])
        .map((k) => [k, { kills: kills[k], xpPerKill: r2(xp[k] / kills[k]) }]));
    },
  };
}

// Observation only: the simulation's own status receipts and trace are the evidence.
function createStatusTally(bus, state) {
  const killsByCause = Object.create(null);
  const spread = [];
  let maxBurningStacks = 0;
  let maxSpreadBodiesPerSecond = 0;
  let spreadApplications = 0;
  let lastTraceSeq = (state.combat?.trace?.nextSeq || 1) - 1;
  let traceGap = false;
  bus.on('entity:killed', (event) => {
    const cause = String(event?.cause || event?.causePhrase || event?.presentation?.cause || event?.killCause || event?.damageType || event?.source || '?');
    killsByCause[cause] = (killsByCause[cause] || 0) + 1;
  });
  bus.on('combat:statusApplied', (event) => {
    if (event?.statusId === 'status_burning') maxBurningStacks = Math.max(maxBurningStacks, event.stacks || 0);
  });
  return {
    tick() {
      for (const runtime of Object.values(state.combat?.entities || {})) {
        const burning = runtime.statuses?.status_burning;
        if (burning?.expiresTick > state.tick) maxBurningStacks = Math.max(maxBurningStacks, burning.stacks || 0);
      }
      const events = state.combat?.trace?.events || [];
      for (const event of events) {
        if (event.seq <= lastTraceSeq) continue;
        if (event.seq !== lastTraceSeq + 1) traceGap = true;
        lastTraceSeq = event.seq;
        if (event.kind !== 'status.spread') continue;
        spreadApplications++;
        while (spread.length && spread[0].tick <= event.tick - 60) spread.shift();
        spread.push({ tick: event.tick, targetId: event.targetId });
        maxSpreadBodiesPerSecond = Math.max(maxSpreadBodiesPerSecond, new Set(spread.map(row => row.targetId)).size);
      }
    },
    report() {
      const report = { killsByCause, maxBurningStacks, spreadApplications, maxSpreadBodiesPerSecond,
        windowTicks: 60, traceComplete: !traceGap };
      if (traceGap || maxBurningStacks > 3 || maxSpreadBodiesPerSecond > 6) {
        throw new Error('Status bounds failed: ' + JSON.stringify(report));
      }
      return report;
    },
  };
}

async function fitBenchWeapon(host, weaponId) {
  if (!weaponId) return null;
  const [{ WEAPONS }, { SHIPS }, { buildSlotList, fits }] = await Promise.all([
    import('../src/data/weapons.js'), import('../src/data/ships.js'), import('../src/systems/ships.js'),
  ]);
  const weapon = WEAPONS.find(row => row.id === weaponId);
  if (!weapon) throw new Error('Unknown bench weapon: ' + weaponId);
  const owner = host.registry.get('ships');
  const owned = owner?.ownedShip();
  const hull = owned && SHIPS.find(row => row.id === owned.defId);
  if (!hull) throw new Error('Bench player has no owned hull');
  const slots = buildSlotList(hull);
  const slot = slots.find(row => fits(row, weapon));
  if (!slot || !owner.fitModule({ slotIndex: slot.index, defId: weaponId, swarmGrant: true })) {
    throw new Error('Bench weapon fit refused: ' + weaponId);
  }
  return { weaponId, slotIndex: slot.index, hullId: hull.id };
}

// Approximate the browser's 100 ms wall-timed detail with six fixed 60 Hz steps.
// Both arms then request detail on the same turns even when their CPU costs differ.
const ORDINARY_DETAIL_STEPS = 6;

function createOrdinaryReplyPolicy() {
  let stepsSinceDetail = 0;
  return (directive, commands, scale) => {
    // The fight generates button edges and cursor samples. An edge needs detail immediately.
    const forceDetail = !(scale > 0) || commands.some((command) =>
      command.kind !== 'domEvent' || command.d?.type !== 'cursorProjection');
    stepsSinceDetail += directive.steps;
    directive.replyDetail = forceDetail || stepsSinceDetail >= ORDINARY_DETAIL_STEPS;
    directive.vitalsMode = forceDetail ? 'full' : 'scheduled';
    if (directive.replyDetail) stepsSinceDetail = 0;
  };
}

const CROWD_MIX = Object.freeze(['wasp_swarmer', 'wasp_swarmer', 'reaver_pirate', 'wasp_swarmer',
  'mine_layer_jackal', 'choir_zealot', 'detonator_dart', 'lancer_sniper']);
const CROWD_GATES = Object.freeze(['nw', 'ne', 'se', 'sw']);

function crowdAiShips(state) {
  let n = 0;
  for (const e of state.entityList) {
    if (e && e.alive !== false && e.type === 'ship' && e.data && e.data.runCohort === SURVIVAL_COHORT_TAG) n++;
  }
  return n;
}

function topUpCrowd(h, target) {
  // Use the spawn budget's hard ceiling and the live wave materializer.
  const effective = Math.min(40, Math.floor(target));
  const state = h.state;
  if (state.spawnBudget && Number.isFinite(state.spawnBudget.max) && state.spawnBudget.max < 40) state.spawnBudget.max = 40;
  const ctx = { state, registry: h.registry, bus: h.bus, helpers: h.runtime.getHelpers() };
  let admitted = 0;
  let aiShips = crowdAiShips(state);
  for (let batch = 0; aiShips < effective && batch < 16 && ctx.helpers.spawnBudget.available() > 0; batch++) {
    const receipt = materializeWaveBatch(ctx, {
      swarm: true, enemyId: CROWD_MIX[batch % CROWD_MIX.length], count: Math.min(4, effective - aiShips),
      wave: state.run.wave, seed: 73311, gateGroup: CROWD_GATES[batch % CROWD_GATES.length],
      ownerId: 'survival-wave:bench-crowd-topup', packageIndex: 90, batchIndex: batch,
    });
    if (receipt.admitted > 0) {
      admitted += receipt.admitted;
      aiShips = crowdAiShips(state);
    }
  }
  return { requested: target, effective, admitted, aiShips };
}

async function runArm(label, flags) {
  setSimCoreFlags(flags);
  const swarmRound = SCENE.startsWith('swarm') ? Number(SCENE.slice(5) || 6) : 0;
  const out = { label, flags, scene: SCENE };
  let ordinaryReplyPolicy = null;
  let h = null;
  try {
    const opts = swarmRound ? swarmOptions(swarmRound) : { seed: 4242 };
    const beforeCommands = [];
    h = await bootSimHost({
      seed: TAPE?.seed ?? (swarmRound ? 73311 : 4242),
      boot: swarmRound ? { kind: 'swarm', opts, beforeCommands } : { kind: 'adventure', beforeCommands },
      scenarioContract,
      systemProfile: PROFILE,
      // The browser worker always sends combatDrawTransport and hosts the flight step with a commit
      // callback; without both the bench runs a different reply path (and collects weapon VFX rows).
      initExtra: { combatDrawTransport: 'transfer', ...(TAPE ? { clockMode: 'worker-local', referenceInputTape: TAPE } : {}) },
      hostOptions: { onFlightCommit() {} },
    });
    const lane = h.lane;
    const state = h.state;
    const send = h.send;
    h.onDirective = (directive, commands, timeScale) => {
      if (ordinaryReplyPolicy) ordinaryReplyPolicy(directive, commands, timeScale);
    };
    if (swarmRound) await send(0, { kind: 'busEmit', emit: 'run:draftPickRequested', payload: { offerId: null } });
    if (WEAPON_ID) out.loadout = await fitBenchWeapon(lane.host, WEAPON_ID);
    await h.enterFlight({ steps: 1 });
    // Let asynchronous owners (the Rapier authority) finish starting.
    for (let i = 0; i < 40; i++) { await new Promise((ok) => setImmediate(ok)); await send(1); }
    if (swarmRound) for (let i = 0; i < (TAPE ? 960 : 240) && state.run && state.run.phase !== 'active'; i++) {
      await send(TAPE ? 1 : 4);
    }
    if (swarmRound && CROWD > 0) out.crowd = topUpCrowd(h, CROWD);

    // --ranks=shot:3,bounce:3,pierce:3 stands the ranked level-up cards in the run's pilot record
    // (ids as src/data/swarmRanks.js names them), so the tick cost of a max-rank build is measurable.
    const rankSpec = LOAD.ranks || (typeof argv.ranks === 'string' ? argv.ranks : null);
    if (rankSpec && state.run && state.run.pilot) {
      state.run.pilot = { ...state.run.pilot, nodes: [...state.run.pilot.nodes, ...rankNodesFor(rankSpec)] };
      out.ranks = rankSpec;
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
    const payTally = PAY ? createPayTally(lane.host.bus) : null;
    const statusTally = STATUS_STATS ? createStatusTally(lane.host.bus, state) : null;
    const times = [];
    // Process CPU per step beside wall time: on a machine shared with other agents a step's wall
    // time swings with their load, its CPU time much less.
    const cpuTimes = [];
    // The reply's own clocks: stepsMs is the simulation work (what the gate calls
    // worker stepP50); pack/tail are the read-model diff, vitals and reply packing that
    // share the same worker turn. Reported beside the wall time so a change can be
    // attributed to the step or to the reply.
    const replyClocks = { stepsMs: [], packMs: [], tailMs: [], drainMs: [], workMs: [], domainShipBytes: [] };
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
    const floorCreep = floor ? createFloorCreepMeter(lane.host, state) : null;
    const profiler = getSimStepProfiler();
    const TAIL_IDS = ['physics', 'physics.authority', 'physics.worldStep', 'physics.impacts', 'physics.post', 'physics.sync',
      'sg02.worldStep', 'sg02.preStep', 'sg02.syncDynamic', 'sg02.publish', 'sg02.readback', 'sg02.contacts', 'tacticalAI', 'fields'];
    const tail = TAIL ? { step: [], ids: Object.fromEntries(TAIL_IDS.map((id) => [id, []])), gc: [], measuring: false } : null;
    // --gc: every pause with its start, duration and kind; windows maps a measured step to the
    // performance.now() span the reply occupied, so a pause can be placed in the step it hit.
    const gcPauses = GC ? [] : null;
    const hitch = GC ? { windows: [], candidates: [] } : null;
    let gcObserver = null;
    if (tail) {
      const { PerformanceObserver } = await import('node:perf_hooks');
      gcObserver = new PerformanceObserver((list) => {
        if (!tail.measuring) return;
        for (const e of list.getEntries()) tail.gc.push({ ms: e.duration, kind: e.detail ? e.detail.kind : e.kind });
      });
      gcObserver.observe({ entryTypes: ['gc'] });
    }
    let gcHitchObserver = null;
    if (GC) {
      const { PerformanceObserver } = await import('node:perf_hooks');
      gcHitchObserver = new PerformanceObserver((list) => {
        for (const e of list.getEntries()) {
          gcPauses.push({ start: e.startTime, ms: e.duration, kind: e.detail ? e.detail.kind : e.kind });
        }
      });
      gcHitchObserver.observe({ entryTypes: ['gc'] });
    }
    let measuredFrom = null;
    // --load=god: hold 30 hulls (topped up through materializeWaveBatch, the wave owner's own door)
    // and 400 live bolts (by firing faster: the player's mounts' rate and heat, never spawned rows).
    const god = LOAD.god ? createGodLoadHolder() : null;
    let godBatch = 0;
    if (god) {
      lane.host.bus.on('projectile:hit', () => { if (measuredFrom != null) god.noteHit(); });
    }
    const holdGodLoad = async () => {
      const p0 = player();
      if (!p0) return;
      let hulls = 0; let bolts = 0; let chunks = 0;
      for (const e of state.entityList) {
        if (!e || e.alive === false) continue;
        if (e.type === 'projectile') { if (e.ownerId === state.playerId) bolts++; }
        else if (e.type === 'debris') chunks++;
        else if (e.type === 'ship' && e.id !== state.playerId && e.team !== p0.team) hulls++;
      }
      const verdict = god.tick({ hulls, bolts, chunks });
      for (const w of (p0.data && p0.data.weapons) || []) {
        if (w._benchRof == null) w._benchRof = w.rof != null ? w.rof : (w.def && w.def.rof) || null;
        if (w._benchRof == null) {
          const def = weaponDefs.get(w.defId);
          w._benchRof = def && def.rof || 0;
        }
        if (w._benchRof > 0) w.rof = w._benchRof * verdict.rofMult;
        w._heat = 0;
      }
      if (typeof p0.cap === 'number' && Number.isFinite(p0.capMax)) p0.cap = p0.capMax;
      if (verdict.topUp > 0 && godBatch % 6 === 0 && state.run && state.run.phase === 'active') {
        const wave = lane.host.registry.get('survivalWave');
        if (wave && wave.ctx) {
          materializeWaveBatch(wave.ctx, {
            ownerId: waveOwnerId(state.run.wave), enemyId: 'wasp_swarmer', level: 1, count: verdict.topUp,
            gateGroup: 'north', seed: 73311, wave: state.run.wave, packageIndex: 0, batchIndex: 900 + godBatch,
            role: 'mass', swarm: true, arenaId: state.run.arenaId, bossMode: 'swarm',
          });
        }
      }
      godBatch++;
    };
    // --budget counters. Thinks are read off the two AI owners' own per-call stats; hits ride the bus;
    // walks come from entityQuery's counter when it exports one; bytes are heapUsed over 60-tick windows
    // that start from a full collection (a window that saw a scavenge reads negative and is dropped).
    const budget = BUDGET ? { thinks: 0, hits: 0, windows: [], h0: 0, measuring: false, walks0: 0 } : null;
    let unwrapBudget = null;
    if (budget) {
      const packStep = PackBrain.prototype.step;
      const mindStep = EnemyMindRuntime.prototype.step;
      PackBrain.prototype.step = function budgetPackStep(...a) {
        const r = packStep.apply(this, a);
        if (budget.measuring && this.lastStats) budget.thinks += this.lastStats.thinks | 0;
        return r;
      };
      EnemyMindRuntime.prototype.step = function budgetMindStep(args, ...rest) {
        const before = args && args.memory ? args.memory.stats : null;
        const r = mindStep.call(this, args, ...rest);
        const after = args && args.memory ? args.memory.stats : null;
        if (budget.measuring && after && after !== before) budget.thinks += after.thinks | 0;
        return r;
      };
      unwrapBudget = () => { PackBrain.prototype.step = packStep; EnemyMindRuntime.prototype.step = mindStep; };
      lane.host.bus.on('projectile:hit', () => { if (budget.measuring) budget.hits++; });
    }
    const walkCount = () => (typeof entityQueryModule.entityListWalkCount === 'function' ? entityQueryModule.entityListWalkCount() : null);
    const total = WARM + STEPS;
    if (ORDINARY_REPLIES) {
      ordinaryReplyPolicy = createOrdinaryReplyPolicy();
      out.ordinaryReplies = { detailIntervalSteps: ORDINARY_DETAIL_STEPS };
    }
    for (let i = 0; i < total; i++) {
      if (i === WARM) { if (PROFILE) profiler.reset(); if (budget) { budget.measuring = true; budget.thinks = 0; budget.hits = 0; budget.walks0 = walkCount(); } measuredFrom = now(); deaths = 0; spawned = 0; if (tail) tail.measuring = true; }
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
      if (god) await holdGodLoad();
      if (budget && i >= WARM && (i - WARM) % 60 === 0 && typeof globalThis.gc === 'function') { globalThis.gc(); budget.h0 = process.memoryUsage().heapUsed; }
      const t0 = now();
      const c0 = process.cpuUsage();
      const reply = await send(1, ...commands);
      const dt = now() - t0;
      const c1 = process.cpuUsage(c0);
      if (budget && i >= WARM && (i - WARM) % 60 === 59 && budget.h0 > 0) {
        const d = process.memoryUsage().heapUsed - budget.h0;
        if (d > 0) budget.windows.push(d / 60);
        budget.h0 = 0;
      }
      if (statusTally) statusTally.tick();
      if (i >= WARM) {
        times.push(dt);
        cpuTimes.push((c1.user + c1.system) / 1000);
        if (hitch) {
          hitch.windows.push({ start: t0, end: t0 + dt, tick: state.tick });
          // Keep the 10 worst steps only, so their profile buckets can be read now (the
          // profiler retains the last tick only). At most a few dozen lastTick() calls, not
          // one per measured step: the extra allocation would perturb the GC being measured.
          const smallest = hitch.candidates.length >= 10 ? hitch.candidates[hitch.candidates.length - 1] : null;
          if (!smallest || dt > smallest.ms) {
            // Read the profiler once: its retained tick and its buckets are the same step, so the
            // printed tick names the step whose buckets are listed (the reply carries no sim tick
            // of its own). Falls back to the host's tick when nothing was profiled this arm.
            const last = profiler.lastTick();
            const top = last.systems
              .slice().sort((a, b) => b.ms - a.ms).slice(0, 3)
              .map((row) => ({ id: row.id, ms: row.ms }));
            hitch.candidates.push({ tick: last.simTick ?? state.tick, at: i - WARM, ms: dt, top });
            hitch.candidates.sort((a, b) => b.ms - a.ms);
            if (hitch.candidates.length > 10) hitch.candidates.length = 10;
          }
        }
        if (tail) {
          const last = profiler.lastTick();
          tail.step.push(last.ms);
          for (const id of TAIL_IDS) tail.ids[id].push(0);
          const at = tail.step.length - 1;
          for (const row of last.systems) if (tail.ids[row.id]) tail.ids[row.id][at] += row.ms;
        }
        if (reply) {
          for (const k of Object.keys(replyClocks)) {
            const v = reply[k];
            if (Number.isFinite(v)) replyClocks[k].push(v);
          }
        }
        if (floorCreep) floorCreep.tick(i);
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
          // Every entity, floor body or not: the lowest drawn height anywhere (a body leaving the
          // world shows here even if it is not a floor body).
          for (const e of state.entityList) {
            if (!e || e.alive === false || !e.pos || !Number.isFinite(e.pos.y)) continue;
            if (!floor.anyLowest || e.pos.y < floor.anyLowest.y) {
              floor.anyLowest = { id: e.id, type: e.type, y: Math.round(e.pos.y * 10) / 10, x: Math.round(e.pos.x), z: Math.round(e.pos.z),
                quat: !!e.quat, tick: state.tick };
            }
          }
          floor.samples++;
          floor.bodiesMax = Math.max(floor.bodiesMax, n);
          if (n) floor.asleepFrac.push(asleep / n);
        }
        if (i % 30 === 0) {
          ents.push(state.entityList.length);
          let s = 0; for (const e of state.entityList) if (e && e.alive !== false && e.type === 'ship') s++;
          ships.push(s);
        }
      }
      // Yield a macrotask now and then so timers and async owners run as they do in the worker.
      if (i % 60 === 59) await new Promise((ok) => setImmediate(ok));
    }
    if (TAPE) out.referenceTape = lane.host.referenceInputTape.readProgress();
    if (GC) {
      // Flush entries the observer has not delivered yet (the loop's last setImmediate may have
      // run before the final pause was queued), then keep only pauses inside the measured span.
      for (const e of gcHitchObserver.takeRecords()) {
        gcPauses.push({ start: e.startTime, ms: e.duration, kind: e.detail ? e.detail.kind : e.kind });
      }
      gcHitchObserver.disconnect();
      const windows = hitch.windows;
      const spanStart = windows.length ? windows[0].start : 0;
      const spanEnd = windows.length ? windows[windows.length - 1].end : 0;
      const pauses = gcPauses.filter((g) => g.start < spanEnd && g.start + g.ms > spanStart);
      const stepOf = (g) => {
        // The pause's start, or the step it overlaps when it began in the gap before one.
        let lo = 0; let hi = windows.length - 1;
        while (lo <= hi) {
          const mid = (lo + hi) >> 1;
          const w = windows[mid];
          if (g.start < w.start) hi = mid - 1;
          else if (g.start >= w.end) lo = mid + 1;
          else return mid;
        }
        for (let k = 0; k < windows.length; k++) {
          if (g.start < windows[k].end && g.start + g.ms > windows[k].start) return k;
        }
        return null;
      };
      const longSteps = [];
      for (let k = 0; k < times.length; k++) if (times[k] > 33) longSteps.push(k);
      let longWithGc5 = 0;
      for (const k of longSteps) {
        const w = windows[k];
        if (pauses.some((g) => g.ms >= 5 && g.start < w.end && g.start + g.ms > w.start)) longWithGc5++;
      }
      const fraction = longSteps.length ? longWithGc5 / longSteps.length : 0;
      const kindCounts = {};
      for (const g of pauses) kindCounts[g.kind] = (kindCounts[g.kind] || 0) + 1;
      out.gcHitch = {
        pauseCount: pauses.length,
        totalMs: r2(pauses.reduce((a, g) => a + g.ms, 0)),
        maxMs: r2(Math.max(0, ...pauses.map((g) => g.ms))),
        over5ms: pauses.filter((g) => g.ms >= 5).length,
        kinds: kindCounts,
        longSteps: longSteps.length,
        longStepsWithGc5: longWithGc5,
        fraction: Math.round(fraction * 10000) / 10000,
        verdict: fraction >= 0.5 ? 'allocation' : 'bursts',
        windowMs: r2(spanEnd - spanStart),
        pauses: pauses.map((g) => {
          const at = stepOf(g);
          return { tick: at == null ? null : windows[at].tick, start: r2(g.start), ms: r2(g.ms), kind: g.kind };
        }),
      };
      out.worstSteps = hitch.candidates.map((c) => ({ tick: c.tick, at: c.at, ms: r2(c.ms), top: c.top }));
    }
    const sorted = times.slice().sort((a, b) => a - b);
    out.ticks = times.length;
    out.meanMs = r2(times.reduce((a, b) => a + b, 0) / Math.max(1, times.length));
    out.p50 = r2(q(sorted, 0.5)); out.p95 = r2(q(sorted, 0.95)); out.p99 = r2(q(sorted, 0.99)); out.max = r2(sorted.at(-1) || 0);
    out.over16 = times.filter((t) => t > 16.7).length;
    out.over33 = times.filter((t) => t > 33).length;
    out.cpuMeanMs = r2(cpuTimes.reduce((a, b) => a + b, 0) / Math.max(1, cpuTimes.length));
    const clockStats = (arr) => {
      if (!arr.length) return null;
      const s = arr.slice().sort((a, b) => a - b);
      return { mean: r2(arr.reduce((a, b) => a + b, 0) / arr.length), p50: r2(q(s, 0.5)), p95: r2(q(s, 0.95)) };
    };
    out.replyClocks = Object.fromEntries(Object.entries(replyClocks)
      .map(([k, arr]) => [k, clockStats(arr)]).filter(([, v]) => v));
    if (tail) {
      tail.measuring = false;
      if (gcObserver) gcObserver.disconnect();
      const dist = (arr) => {
        const s = arr.slice().sort((a, b) => a - b);
        return { mean: r2(arr.reduce((a, b) => a + b, 0) / Math.max(1, arr.length)), p50: r2(q(s, 0.5)),
          p95: r2(q(s, 0.95)), p99: r2(q(s, 0.99)), max: r2(s.at(-1) || 0) };
      };
      const phys = tail.ids.physics;
      const rest = tail.step.map((ms, k) => Math.max(0, ms - phys[k]));
      const physP50 = q(phys.slice().sort((a, b) => a - b), 0.5);
      const restP50 = q(rest.slice().sort((a, b) => a - b), 0.5);
      // A physics-only spike: physics well over its own median while the rest of the step was
      // ordinary. A machine-wide stall (another process, a GC) lifts both and is not counted.
      let physicsOnly = 0; let machineWide = 0;
      const worst = [];
      for (let k = 0; k < phys.length; k++) {
        const spike = phys[k] > Math.max(physP50 * 2.5, physP50 + 6);
        if (!spike) continue;
        if (rest[k] < restP50 * 1.5) physicsOnly++; else machineWide++;
        worst.push(k);
      }
      worst.sort((a, b) => phys[b] - phys[a]);
      const gcMs = tail.gc.map((g) => g.ms);
      out.tail = {
        ticks: tail.step.length,
        step: dist(tail.step),
        rest: dist(rest),
        systems: Object.fromEntries(TAIL_IDS.map((id) => [id, dist(tail.ids[id])])),
        physicsSpikes: { physicsOnly, machineWide, threshold: r2(Math.max(physP50 * 2.5, physP50 + 6)) },
        worstPhysicsTicks: worst.slice(0, 8).map((k) => ({ at: k, rest: r2(rest[k]),
          ...Object.fromEntries(TAIL_IDS.filter((id) => id !== 'tacticalAI' && id !== 'fields').map((id) => [id, r2(tail.ids[id][k])])) })),
        gc: { count: gcMs.length, totalMs: r2(gcMs.reduce((a, b) => a + b, 0)), maxMs: r2(Math.max(0, ...gcMs)),
          over5ms: gcMs.filter((v) => v > 5).length },
      };
    }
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
      if (SOURCE_ARM) {
        const fullCensus = [...kinds].sort(([a], [b]) => String(a) < String(b) ? -1 : String(a) > String(b) ? 1 : 0);
        out.populationHash = createHash('sha256').update(JSON.stringify([ents, ships, deaths, spawned, fullCensus])).digest('hex');
      }
      if (payTally) {
        out.pay = payTally.report();
        console.log('PAY ' + JSON.stringify(out.pay));
      }
      if (statusTally) {
        out.status = statusTally.report();
        console.log('STATUS ' + JSON.stringify(out.status));
      }
      if (floor) {
        const fr = floor.asleepFrac;
        out.floor = { ...floor, asleepFrac: undefined, asleepMean: fr.length ? r2(fr.reduce((a, b) => a + b, 0) / fr.length) : 0,
          lowest: r2(floor.lowest), highest: r2(floor.highest), maxSpeed: r2(floor.maxSpeed), landingMax: r2(floor.landingMax) };
        console.log('FLOOR ' + JSON.stringify(out.floor));
        if (floorCreep) {
          out.floorCreep = floorCreep.report();
          console.log('CREEP ' + JSON.stringify(out.floorCreep));
        }
      }
    }
    if (god) {
      out.godLoad = god.report(STEPS / 60);
      const rows = new Map((PROFILE ? profiler.snapshot().systems : []).map((r) => [r.id, r]));
      out.godLoad.subRows = Object.fromEntries(GOD_SUB_ROWS.map((id) => {
        const r = rows.get(id);
        return [id, r ? { msPerTick: r.meanMsPerTick, p95: r.p95, max: r.max } : null];
      }));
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
      out.allocation = snap.allocation;
      out.gc = snap.gc;
      if (SCENE === 'adventure') {
        // The Adventure opening's known per-tick taxes, read before the 0.004 ms filter drops
        // them; a row that never ran reports zero instead of vanishing.
        out.adventureRows = ADVENTURE_ROW_IDS.map((id) => {
          const s = snap.systems.find((row) => row.id === id);
          return { id, msPerTick: s ? s.meanMsPerTick : 0, p50: s ? s.p50 : 0, p95: s ? s.p95 : 0, max: s ? s.max : 0, calls: s ? s.calls : 0 };
        });
      }
      out.systems = snap.systems.filter((s) => s.meanMsPerTick >= 0.004)
        .sort((a, b) => b.meanMsPerTick - a.meanMsPerTick)
        .map((s) => ({ id: s.id, nested: s.nested, msPerTick: s.meanMsPerTick, p50: s.p50, p95: s.p95, max: s.max, calls: s.calls }));
      out.topLevelMsPerTick = r2(snap.topLevelMeasuredMs / Math.max(1, snap.ticksMeasured));
      out.systemsMeasured = snap.systemsMeasured;
    }
    if (budget) {
      const snap = profiler.snapshot();
      const ticks = Math.max(1, snap.ticksMeasured);
      let stepped = 0;
      for (const sys of snap.systems) if (!sys.nested) stepped += sys.calls;
      const w = budget.windows.slice().sort((a, b) => a - b);
      const walks = walkCount();
      budget.measuring = false;
      out.budgetRows = {
        scene: SCENE, ticks,
        allocBytesPerTick: w.length ? Math.round(w[w.length >> 1]) : null,
        entityWalksPerTick: walks == null || budget.walks0 == null ? null : r3((walks - budget.walks0) / ticks),
        systemsPerTick: r3(stepped / ticks),
        aiThinksPerTick: r3(budget.thinks / ticks),
        projectileHitsPerTick: r3(budget.hits / ticks),
        allocWindows: w.length,
      };
      if (unwrapBudget) unwrapBudget();
    }
    out.wallS = r2((now() - measuredFrom) / 1000);
  } finally {
    try { if (h) h.dispose(); } catch (_) { /* bench teardown */ }
  }
  return out;
}

function line(o) {
  const ra = o.replyClocks;
  const reply = ra ? `  [step p50 ${ra.stepsMs ? ra.stepsMs.p50 : '-'} mean ${ra.stepsMs ? ra.stepsMs.mean : '-'}; pack mean ${ra.packMs ? ra.packMs.mean : '-'}; tail mean ${ra.tailMs ? ra.tailMs.mean : '-'}]` : '';
  const mem = o.allocation ? `  alloc ${Math.round(o.allocation.bytesPerTickMean / 1024)}KiB/tick` : '';
  const gc = o.gc ? `  gc ${o.gc.pausesPerMinute}/min${o.gc.source === 'perf_hooks' ? ` ${o.gc.pauseMsPerMinute}ms/min` : ' (heap-drop count)'}` : '';
  return `${String(o.label).padEnd(10)} step mean ${String(o.meanMs).padStart(6)} cpu ${String(o.cpuMeanMs).padStart(6)}  p50 ${String(o.p50).padStart(6)}  p95 ${String(o.p95).padStart(6)}  p99 ${String(o.p99).padStart(6)}  max ${String(o.max).padStart(6)}  worst10s ${String(o.worst10sMeanMs).padStart(6)}  >16.7ms ${String(o.over16).padStart(4)}/${o.ticks}  ents ${o.entsMean}/${o.entsMax} ships ${o.shipsMean}/${o.shipsMax} deaths ${o.deaths} spawned ${o.spawned} wave ${o.run ? o.run.wave : '-'} ${o.physics ? `bodies ${o.physics.bodies} dyn ${o.physics.dynamic}` : ''}${o.hash ? ' hash ' + o.hash : ''}${reply}${mem}${gc}${o.census ? ' | census: ' + o.census.map(([k, n]) => k + ' ' + n).join(', ') : ''}`;
}

function referenceFightKey(result) {
  const tape = result.referenceTape;
  if (tape?.status !== 'complete') return null;
  return JSON.stringify([tape.start.tick, tape.start.sha256,
    tape.comparison.tick, tape.comparison.sha256, tape.comparison.census]);
}

const results = [];
const flagSet = (names, on) => Object.fromEntries(names.map((n) => [n, on]));
let exitCode = 0;
if (COMPARE) {
  // One process per arm. Sequential arms in a single process share the Rapier WASM heap:
  // the first arm's world is collected and freed only at GC time, so the next arm's world
  // can land on a different heap layout and flip low bits inside world.step (rapier#910 —
  // observed as same-flags arms hashing differently). A fresh process per arm gives every
  // arm a pristine heap; two arms of the same flags then always produce the same hash.
  const self = fileURLToPath(import.meta.url);
  const snapshots = SOURCE_AB ? sourceOverlay.captureBenchSourceSnapshots(ROOT, argv['source-baseline'], argv['source-modules']) : null;
  const [baseline, candidate] = SOURCE_AB ? ['BASE', 'WORKTREE'] : ['OFF', 'ON'];
  const armArgs = (on, label) => {
    const args = [self, `--scene=${SCENE}`, `--steps=${STEPS}`, `--warm=${WARM}`, '--emit-result'];
    if (TAPE_PATH) args.push(`--reference-tape=${TAPE_PATH}`);
    if (ARENA) args.push(`--arena=${ARENA}`);
    if (CROWD > 0) args.push(`--crowd=${CROWD}`);
    if (HASH || SOURCE_AB) args.push('--hash');
    if (!ORDINARY_REPLIES) args.push('--full-replies');
    if (MORTAL) args.push('--mortal');
    if (PROFILE) args.push('--profile');
    if (TAIL) args.push('--tail');
    if (GC) args.push('--gc');
    if (FLOOR_STATS) args.push('--floor-stats');
    if (PAY) args.push('--pay');
    if (WEAPON_ID) args.push(`--weapon=${WEAPON_ID}`);
    if (STATUS_STATS) args.push('--status-stats');
    const offs = SOURCE_AB || on ? OFF : [...OFF, ...AB];
    const ons = SOURCE_AB ? ON : on ? AB : [];
    if (offs.length) args.push(`--off=${offs.join(',')}`);
    if (ons.length) args.push(`--on=${ons.join(',')}`);
    if (SOURCE_AB) args.push('--source-arm');
    args.push(`--label=${label}`);
    return args;
  };
  for (let r = 0; r < ROUNDS; r++) {
    for (const on of r % 2 === 0 ? [false, true] : [true, false]) {
      const label = on ? candidate : baseline;
      const arm = spawnSync(process.execPath, armArgs(on, label), {
        encoding: 'utf8',
        maxBuffer: 64 * 1024 * 1024,
        cwd: ROOT,
        input: snapshots ? JSON.stringify(on ? snapshots.candidate : snapshots.baseline) : undefined,
      });
      if (arm.error) throw arm.error;
      if (arm.stderr) process.stderr.write(arm.stderr);
      if (arm.status !== 0) {
        if (arm.stdout) process.stdout.write(arm.stdout);
        throw new Error(`bench arm ${label} exited ${arm.status}`);
      }
      const rows = String(arm.stdout || '').split('\n').filter(Boolean);
      const sentinel = rows.findLast((row) => row.startsWith(RESULT_SENTINEL));
      if (!sentinel) {
        for (const row of rows) console.log(row);
        throw new Error('bench arm produced no result row');
      }
      const res = JSON.parse(sentinel.slice(RESULT_SENTINEL.length));
      results.push(res);
      if (!SOURCE_AB) for (const row of rows) if (!row.startsWith(RESULT_SENTINEL)) console.log(row);
    }
  }
  const med = (arr) => { const s = arr.slice().sort((a, b) => a - b); return s[Math.floor(s.length / 2)]; };
  const firstFight = TAPE && referenceFightKey(results[0]);
  const tapeMismatch = TAPE && (!firstFight || !results.every(result => referenceFightKey(result) === firstFight));
  const mismatch = (SOURCE_AB && sourceOverlay.benchSourceMismatch(results, STEPS))
    || (tapeMismatch && 'Reference fight state or census diverged');
  if (SOURCE_AB) {
    console.log(`Source comparison: ${baseline} ${snapshots.baseline.revision}, ${candidate} at ${snapshots.candidate.revision}`);
    for (const res of results) res.sourceComparison = { matched: !mismatch, reason: mismatch || null };
  }
  if (mismatch) {
    console.log(`${mismatch}. Timing comparison withheld.`);
    if (SOURCE_AB) exitCode = 1;
  } else {
    const baselineResults = results.filter((x) => x.label === baseline);
    const candidateResults = results.filter((x) => x.label === candidate);
    if (SOURCE_AB) for (const res of results) console.log(line(res));
    for (const k of ['meanMs', 'cpuMeanMs', 'p50', 'p95', 'p99', 'worst10sMeanMs']) {
      const off = med(baselineResults.map((x) => x[k]));
      const on = med(candidateResults.map((x) => x[k]));
      console.log(`  ${k.padEnd(16)} ${baseline} ${off}  ${candidate} ${on}${off ? `  (${r2((on - off) / off * 100)} %)` : ''}`);
    }
    for (const [group, key] of [['stepsMs', 'p50'], ['stepsMs', 'mean'], ['packMs', 'mean'], ['tailMs', 'mean']]) {
      const pick = (x) => x.replyClocks && x.replyClocks[group] ? x.replyClocks[group][key] : null;
      const off = med(baselineResults.map(pick).filter((v) => v != null));
      const on = med(candidateResults.map(pick).filter((v) => v != null));
      if (off && on) console.log(`  ${(group + '.' + key).padEnd(16)} ${baseline} ${off}  ${candidate} ${on}  (${r2((on - off) / off * 100)} %)`);
    }
    if (PAY) for (const res of results) console.log(`  ${res.label} arm pay: ${JSON.stringify(res.pay)}${res.hash ? ' hash ' + res.hash : ''}`);
    if (TAIL) {
      console.log('whole-run tails (every measured tick; median of arms):');
      const pickTail = (x, path) => path.reduce((o, k) => (o == null ? o : o[k]), x.tail);
      for (const path of [['step', 'p95'], ['rest', 'p95'], ...['physics', 'physics.worldStep', 'sg02.worldStep', 'sg02.preStep', 'tacticalAI', 'fields']
        .flatMap((id) => [['systems', id, 'p50'], ['systems', id, 'p95'], ['systems', id, 'p99']]),
      ['physicsSpikes', 'physicsOnly'], ['physicsSpikes', 'machineWide'], ['gc', 'count'], ['gc', 'totalMs'], ['gc', 'over5ms']]) {
        const off = med(baselineResults.map((x) => pickTail(x, path)).filter((v) => v != null));
        const on = med(candidateResults.map((x) => pickTail(x, path)).filter((v) => v != null));
        if (off == null || on == null) continue;
        console.log(`  ${path.filter((p) => p !== 'systems').join('.').padEnd(28)} ${baseline} ${off}  ${candidate} ${on}${off ? `  (${r2((on - off) / off * 100)} %)` : ''}`);
      }
      for (const res of results) console.log(`  ${res.label} arm: physics ${JSON.stringify(res.tail?.systems?.physics)} spikes ${JSON.stringify(res.tail?.physicsSpikes)} gc ${JSON.stringify(res.tail?.gc)}${res.floor ? ' floor ' + JSON.stringify(res.floor) : ''}`);
    }
    if (GC) {
      for (const res of results) {
        const { pauses, ...agg } = res.gcHitch || {};
        console.log(`  ${res.label} arm hitch: >16.7 ${res.over16}/${res.ticks} >33 ${res.over33}/${res.ticks} gc ${JSON.stringify(agg)}`);
      }
    }
  }
} else {
  const res = await runArm(LABEL, { ...flagSet(OFF, false), ...flagSet(ON, true) });
  if (SOURCE_ARM) res.sourceOverlay = installedSources.finish();
  results.push(res);
  if (!EMIT_RESULT) console.log(`bench-sim-fight ${SCENE} on ${os.cpus()[0].model.trim()} (${res.wallS} s wall for ${res.simTime} s sim)`);
  console.log(line(res));
  if (res.budgetRows) console.log('BUDGET_ROWS ' + JSON.stringify(res.budgetRows));
  if (!EMIT_RESULT) {
    if (res.crowd) {
      const { requested, effective, admitted, aiShips } = res.crowd;
      console.log(`crowd: requested ${requested}, capped target ${effective}, admitted ${admitted}, starting AI ships ${aiShips}`);
    }
    console.log(`steps >16.7 ms: ${res.over16} / ${res.ticks} (${r2((res.over16 / Math.max(1, res.ticks)) * 100)} %)`);
    console.log(`steps >33 ms: ${res.over33} / ${res.ticks} (${r2((res.over33 / Math.max(1, res.ticks)) * 100)} %)`);
  }
  if (EMIT_RESULT) console.log(RESULT_SENTINEL + JSON.stringify(res));
  if (res.systems) {
    console.log(`per-system (ms per step, measured span; ${res.systemsMeasured} rows, top-level sum ${res.topLevelMsPerTick}):`);
    for (const s of res.systems.slice(0, TOP)) console.log(`  ${(s.nested ? '. ' : '') + s.id}`.padEnd(40) + String(s.msPerTick).padStart(8) + '   p50 ' + String(s.p50).padStart(7) + '  p95 ' + String(s.p95).padStart(7) + '  max ' + String(s.max).padStart(7));
    const rest = res.systems.slice(TOP).filter((s) => !s.nested);
    console.log(`  (${rest.length} more top-level rows: ${r2(rest.reduce((a, s) => a + s.msPerTick, 0))} ms)`);
  }
  if (res.adventureRows && !EMIT_RESULT) {
    console.log('adventure rows:');
    for (const r of res.adventureRows) console.log(`  ${r.id}`.padEnd(24) + `mean ${r.msPerTick}  p50 ${r.p50}  p95 ${r.p95}  max ${r.max}  calls ${r.calls}`);
  }
  if (res.gcHitch && !EMIT_RESULT) {
    console.log('worst steps (tick: sim tick of the measured step when profiling, host tick otherwise; total ms, top 3 profile buckets):');
    for (const s of res.worstSteps) {
      const top = s.top.length ? s.top.map((t) => `${t.id} ${t.ms}`).join(', ') : '(no --profile buckets)';
      console.log(`  tick ${String(s.tick).padStart(6)}  ${String(s.ms).padStart(8)} ms  ${top}`);
    }
    const gh = res.gcHitch;
    console.log(`gc pauses ${gh.pauseCount}  total ${gh.totalMs} ms  max ${gh.maxMs} ms  >=5 ms ${gh.over5ms}`);
    console.log(`long steps (>33 ms) with a gc pause >=5 ms: ${gh.longStepsWithGc5}/${gh.longSteps} (${r2(gh.fraction * 100)} %) -> ${gh.verdict}`);
  }
  if (res.godLoad) {
    const g = res.godLoad;
    console.log(`god load: bolts mean ${g.boltsMean} max ${g.boltsMax} (target ${g.target.bolts}), hulls mean ${g.hullsMean} (target ${g.target.hulls}), chunks max ${g.chunksMax} (target ${g.target.chunks}), hits/s ${g.hitsPerSecond}, rof x${g.rofMultFinal}`);
    for (const [id, r] of Object.entries(g.subRows)) console.log(`  ${id.padEnd(34)} ${r ? `${r.msPerTick} ms/tick  p95 ${r.p95}  max ${r.max}` : '(row absent)'}`);
  }
  if (LOAD.gateMs != null) {
    const verdict = evaluateGate(res.meanMs, LOAD.gateMs);
    console.log(verdict.message);
    if (!verdict.ok) exitCode = 1;
  }
  if (res.tail && !EMIT_RESULT) console.log('TAIL ' + JSON.stringify(res.tail));
}
if (!EMIT_RESULT) {
  mkdirSync(dirname(OUTPUT), { recursive: true });
  writeFileSync(OUTPUT, JSON.stringify(results, null, 1));
}
process.exit(exitCode);
