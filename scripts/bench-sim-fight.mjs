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
//        [--source-baseline=<ref> [--source-modules=src/a.js,src/b.js]]
//                               compare all changed src JS (or just named modules) against Git
//                               with identical flags. All other files come from the working tree.
//        [--hash]               print a state hash (run twice: the same seed must give the same hash)
//        [--full-replies]       full vitals, domains and per-tick input snapshots for diagnostics
//        [--calm]               keep the trigger up. A held trigger is a fight, and far bodies rest less in one
//        [--mortal]             let the player die (default: the hull is refilled so the fight lasts)
//        [--reference-tape=<json>] reuse one recorded Swarm input tape through the live input owner
//        [--emit-result]        source comparison child output, result JSON last line
//        [--arena=<id>]         Swarm arena (default the Foundry, helios_core); e.g. cryo_drift for a space room
//        [--parity]             classify aimed player rounds (also on for a plain --arena run)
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
import { deserialize } from 'node:v8';
import { loadBenchRows } from './lib/bench-rows/index.mjs';

process.env.SPACEFACE_PLAYER_STORE_DIR = '';
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const argv = Object.fromEntries(process.argv.slice(2).map((a) => {
  const m = a.match(/^--([^=]+)(?:=(.*))?$/);
  return m ? [m[1], m[2] ?? true] : [a, true];
}));
if (argv.help === true) {
  console.log(`Usage: node scripts/bench-sim-fight.mjs [options]
  --scene=swarm6|swarm12|adventure  Scene (default swarm6)
  --crowd=N                     Top the Swarm room to N AI ships (1–60, bench only)
  --light=N                     Also hold N light enemies (rows of the battle table) beside --crowd
  --steps=3600 --warm=900          Measured and warm-up steps (Adventure warms 1200)
  --soak=20min                   Swarm 12 retention check (node --expose-gc, no profiler)
  --weapon=<id>                   Fit one weapon using the existing ships owner
  --status-stats                  Burning stack/spread bounds and kills by cause
  --pay --floor-stats             Existing reward and floor reports
  --profile --tail --hash         Existing diagnostic reports
  --gc                            Long steps (>16.7/>33 ms), 10 worst steps with top 3 buckets,
                                  and GC pauses mapped to the steps they landed in
  --full-replies                 Capture all inputs, vitals and domains. Default matches live play.
  --arena=<id> --mortal           Arena selection and player mortality
  --calm                          Fly with the trigger up
  --parity                        Aimed player hit ratio and first contact of each round
  --reference-tape=<json>         Recorded public input tape
  --rounds=3 --cooldown-ms=2000   Balanced revision pairs with randomized first arm
  --save-profile                  Measure atomic save captures and their section costs
  --alloc-by-system               Heap deltas by update (diagnostic, affects timings)
  --alloc-profile                 V8 sampled allocation sites, including garbage
  --walks                         Trace direct entity list sweeps (diagnostic)
  --source-baseline=<ref> [--source-modules=src/a.js,src/b.js]
                                  Compare changed src JS against Git. Optionally restrict to named modules.
  --out=<file> --label=<name>     Report destination and label
  --emit-result                  Print machine-readable result`);
  process.exit(0);
}
const SOAK = argv.soak != null;
if (SOAK && (argv.soak !== '20min' || typeof global.gc !== 'function'
    || Object.keys(argv).some(k => !['soak', 'out', 'label'].includes(k)))) {
  throw new Error('Use node --expose-gc scripts/bench-sim-fight.mjs --soak=20min [--out=file]');
}
const SOURCE_ARM = argv['source-arm'] === true;
const SOURCE_AB = argv['source-baseline'] != null || argv['source-modules'] != null;
const EMIT_RESULT = argv['emit-result'] === true;
if (SOURCE_AB && (EMIT_RESULT || typeof argv['source-baseline'] !== 'string' || !argv['source-baseline']
    || (argv['source-modules'] != null && typeof argv['source-modules'] !== 'string'))) {
  throw new Error('Source comparison requires --source-baseline=<ref> without --emit-result');
}
if (SOURCE_ARM && (SOURCE_AB || !EMIT_RESULT)) throw new Error('--source-arm is reserved for source comparison children');
const sourceOverlay = SOURCE_AB || SOURCE_ARM ? await import('./lib/simBenchSourceOverlay.mjs') : null;
const installedSources = SOURCE_ARM
  ? sourceOverlay.installBenchSourceSnapshot(ROOT, deserialize(readFileSync(0)))
  : null;
const { parseLoadArgs, rankNodesFor, createGodLoadHolder } = await import('./lib/simBenchGodLoad.mjs');
const LOAD = parseLoadArgs(argv);
const SCENE = SOAK ? 'swarm12' : String(argv.scene || (LOAD.god ? 'swarm12' : 'swarm6'));
const TAPE_PATH = typeof argv['reference-tape'] === 'string' ? resolve(ROOT, argv['reference-tape']) : null;
if (TAPE_PATH && statSync(TAPE_PATH).size > 256 * 1024) throw new RangeError('Reference input tape is too large');
const TAPE = TAPE_PATH ? JSON.parse(readFileSync(TAPE_PATH, 'utf8')) : null;
if (TAPE_PATH && (TAPE?.schema !== 'spaceface.reference-input-tape.v1'
    || SCENE !== `swarm${TAPE.wave}` || !TAPE.commands?.length)) {
  throw new Error('Reference tape must match the requested Swarm round');
}
const STEPS = SOAK ? 72000 : TAPE ? TAPE.commands.at(-1).tick + 1 : Number(argv.steps || 3600);
const WARM = SOAK ? 0 : TAPE ? 0 : Number(argv.warm ?? (SCENE === 'adventure' ? 1200 : 900));
const TAIL = argv.tail === true;
const PROFILE = argv.profile === true || TAIL || LOAD.god || argv.budget === true;
const HASH = argv.hash === true || SOURCE_ARM;
// Production-shaped by default: scheduled vitals, detail about every sixth step, flight-step host.
const ORDINARY_REPLIES = argv['full-replies'] !== true;
const MORTAL = argv.mortal === true;
const CALM = argv.calm === true;
const ROUNDS = Number(argv.rounds ?? 3);
const COOLDOWN = Number(argv['cooldown-ms'] ?? 2000);
const DIAGNOSTICS = ['budget', 'alloc-by-system', 'alloc-profile', 'walks', 'save-profile'].filter(flag => argv[flag] === true);
if (argv.ab != null || argv.on != null || argv.off != null) throw new Error('Use --source-baseline=<ref> to compare simulation changes');
const LABEL = typeof argv.label === 'string' ? argv.label : SCENE;
const ARENA = typeof argv.arena === 'string' ? argv.arena : null;
const PARITY = argv.parity === true || (ARENA && Object.keys(argv).every(k => ['arena', 'out'].includes(k)));
const LIGHT = Number(argv.light ?? 0);
const CROWD = SOAK ? 12 : Number(argv.crowd ?? (SCENE === 'swarm12' && argv.profile === true ? 30 : 0));
const FLOOR_STATS = argv['floor-stats'] === true;
const PAY = argv.pay === true;
const WEAPON_ID = typeof argv.weapon === 'string' ? argv.weapon : null;
const STATUS_STATS = argv['status-stats'] === true;
const OUTPUT = typeof argv.out === 'string' ? resolve(ROOT, argv.out)
  : join(ROOT, '.devshots/sim-bench', `${SCENE}${SOAK ? "-soak" : ""}${SOURCE_AB ? '-source-ab' : ''}${ORDINARY_REPLIES ? '' : '-full-replies'}.json`);
const RESULT_SENTINEL = 'BENCH_RESULT_JSON ';

if (SOURCE_AB && (!Number.isSafeInteger(ROUNDS) || ROUNDS < 1 || !Number.isSafeInteger(STEPS) || STEPS < 1
    || !Number.isSafeInteger(COOLDOWN) || COOLDOWN < 0 || !Number.isSafeInteger(WARM) || WARM < 0)) {
  throw new Error('Source comparison requires positive integer rounds and measured steps, and nonnegative integer warm-up and cooldown');
}
const benchRows = SOAK ? [] : await loadBenchRows();

// Only an arm imports the simulation graph, after installing its exact source snapshot.
const loadArmModule = (specifier) => SOURCE_AB ? {} : import(specifier);
const { bootSimHost } = await loadArmModule('./test-kit/simHost.mjs');
const { createDomainMirroringProfile } = await loadArmModule('../src/sim/runtime/simReadModel.js');
const { createBus } = await loadArmModule('../src/core/eventBus.js');
const { SWARM_RULESET } = await loadArmModule('../src/data/swarmMode.js');
const { crucibleSetupFor, requestCrucibleRun, CRUCIBLE_ARENA_ID, CRUCIBLE_DEFAULT_STARTER_ID } = await loadArmModule('../src/ui/crucibleLaunch.js');
const { swarmStartAtRound, swarmArcadeSeedFor } = await loadArmModule('../src/data/swarmLadder.js');
const { getSimStepProfiler } = await loadArmModule('../src/core/simStepProfiler.js');
const { resolveArenaFloorLaw } = await loadArmModule('../src/core/physics.js');
const { FLOOR_LAW_LOOSE_TYPES } = await loadArmModule('../src/data/arenaFloorLaw.js');
const { fieldContainsPoint } = await loadArmModule('../src/core/fields/fieldKernel.js');
const { materializeWaveBatch, SURVIVAL_COHORT_TAG } = await loadArmModule('../src/systems/waveMaterialization.js');
const { waveOwnerId } = await loadArmModule('../src/systems/survivalWave.js');
const { circuitChoicesFor } = await loadArmModule('../src/systems/survivalCircuit.js');
const { WEAPONS: WEAPON_ROWS } = await loadArmModule('../src/data/weapons.js');
const weaponDefs = new Map((WEAPON_ROWS || []).map((row) => [row.id, row]));

const scenarioContract = SOURCE_AB ? null : JSON.parse(readFileSync(join(ROOT, 'src/data/scenarios/47a.scenario.json'), 'utf8'));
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
    const proto = o.floorPhysics && Object.getPrototypeOf(o.floorPhysics);
    const orig = proto && proto.floorKinematics;
    if (typeof orig !== 'function') return;
    riseTrace.patched = true;
    proto.floorKinematics = function tracedFloorKinematics(rec) {
      try {
        if (rec && rec.floorBody === true && rec.body && this.owner && this.owner._floorLaw) {
          const v = rec.body.linvel();
          if (v.y > 121 && riseTrace.clamps.length < 24) {
            riseTrace.clamps.push(traceRow(this.owner, rec, v, rec.body.translation()));
          } else if (v.y >= 105 && v.y <= 121 && riseTrace.near.length < 40) {
            const row = traceRow(this.owner, rec, v, rec.body.translation());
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

if (!Number.isInteger(CROWD) || CROWD < 0 || CROWD > 60) {
  throw new RangeError('--crowd expects an integer from 0 to 60');
}

if (!Number.isInteger(LIGHT) || LIGHT < 0 || LIGHT > 4000 || (LIGHT && !CROWD)) throw new RangeError('--light expects 0 to 4000, beside --crowd');

const CROWD_MIX = Object.freeze(['wasp_swarmer', 'wasp_swarmer', 'reaver_pirate', 'wasp_swarmer',
  'mine_layer_jackal', 'choir_zealot', 'detonator_dart', 'lancer_sniper']);
const CROWD_GATES = Object.freeze(['nw', 'ne', 'se', 'sw']);

const { activeFoundryHall } = await loadArmModule('../src/systems/foundryHallRuntime.js');
const { rankFoundryDoors } = await loadArmModule('../src/data/foundryHall.js');

function crowdAiShips(state) {
  let n = 0;
  for (const e of state.entityIndex?.ships || state.entityList) {
    if (e && e.alive !== false && e.type === 'ship' && e.data && e.data.runCohort === SURVIVAL_COHORT_TAG) n++;
  }
  return n;
}

// With light enemies beside them, the full ships are the round's own full kinds, as in crowd-test.mjs. The small-hull
// mix above dies at the doors fifty times a second, and the step then measures deaths instead of a fight.
let fullMix = null;
async function fullMixFor(wave) {
  const [{ mixOf }, { swarmRosterFor }, { LIGHT_KIND_IDS }] = await Promise.all([import('./lib/crowdRig.mjs'),
    loadArmModule('../src/data/swarmMode.js'), loadArmModule('../src/data/lightKinds.js')]);
  return mixOf(swarmRosterFor(wave).filter((e) => !LIGHT_KIND_IDS.includes(e.enemyId)));
}

function topUpCrowd(h, target) {
  const mix = fullMix || CROWD_MIX;
  // Stress the real wave materializer without changing ordinary run density
  // or the per-step mint allowance. Only this in-memory room can exceed 40.
  const state = h.state;
  if (state.spawnBudget) state.spawnBudget.max = Math.max(40, target, state.spawnBudget.max || 0);
  const ctx = { state, registry: h.registry, bus: h.bus, helpers: h.runtime.getHelpers() };
  let admitted = 0;
  let aiShips = crowdAiShips(state);
  // A pack still in the gatehouse makes normal arrivals wait, regardless
  // of seed or bearing. For the over-cap stress scene, try the usual pack
  // first, then the four closest ranked door mouths. The real materializer
  // still checks swept clearance, occupancy and pilot distance at each door.
  const hall = target > 40 && aiShips < target ? activeFoundryHall(state) : null;
  const doors = hall ? rankFoundryDoors(hall, state.entities.get(state.playerId)?.pos).slice(0, 4) : null;
  for (let attempt = 0; aiShips < target && attempt < 16 && ctx.helpers.spawnBudget.available() > 0; attempt++) {
    const batch = target > 40 ? state.tick * 17 + attempt : attempt;
    const door = attempt && doors?.length ? doors[(attempt - 1) % doors.length] : null;
    const receipt = materializeWaveBatch(ctx, {
      swarm: true, enemyId: mix[batch % mix.length], count: Math.min(4, target - aiShips),
      wave: state.run.wave, seed: 73311, gateGroup: CROWD_GATES[batch % CROWD_GATES.length],
      foundryDoorId: door?.id,
      ownerId: 'survival-wave:bench-crowd-topup', packageIndex: 90, batchIndex: batch,
    });
    if (receipt.admitted > 0) {
      admitted += receipt.admitted;
      aiShips = crowdAiShips(state);
    }
  }
  return { requested: target, effective: target, admitted, aiShips };
}

// The browser worker writes every committed step into the render table; so does the bench, asking
// each row the same questions. Without the looks and actor rows, savings in them do not show here.
async function gameWriterOptions({ host, state }) {
  const { needsRoomPose } = await import('../src/core/entityQuery.js');
  const { archetypeIndexOf } = await import('../src/data/archetypeKeys.js');
  const { createRepresentativeCombatActorWriter } = await import('../src/runtime/representativeCombatActors.js');
  const actors = createRepresentativeCombatActorWriter();
  host.bus.on('entity:spawned', (payload) => actors.recordBirth(state, payload?.entity ?? state.entities.get(payload?.id)));
  return { actors, vitals: host.tableVitals, include: needsRoomPose, archetypeOf: (_, entity) => archetypeIndexOf(entity) };
}

async function tablePublisher(h) {
  const { createRenderTable, createRenderTableWriter } = await import('../src/core/renderTable.js');
  const writer = createRenderTableWriter(createRenderTable({ shared: false }), await gameWriterOptions(h));
  const publish = () => writer.writeTick(h.state, h.state.tick, h.state.simTime, now(), h.host.journal);
  publish.writes = () => writer.getStats().writes;
  return publish;
}

// Keep no timing history during the long run. Otherwise the harness itself
// grows with the number of steps and masks retention by the simulation.
async function soakSampler(h) {
  const { createRenderTable, createRenderTableWriter } = await import('../src/core/renderTable.js');
  const { createHitchRing, noteHitchRing } = await import('../src/render/pipelineAutoFlushPolicy.js');
  const { state, host } = h;
  const table = createRenderTable({ shared: false });
  const writer = createRenderTableWriter(table, await gameWriterOptions(h));
  const ring = createHitchRing();
  const samples = [];
  let startHeap, longestMs = 0;
  const ticks = [3600, 36000, 72000];
  return {
    samples,
    writes: () => writer.getStats().writes,
    publish() { writer.writeTick(state, state.tick, state.simTime, now(), host.journal); },
    step(tick, ms) {
      longestMs = Math.max(longestMs, ms);
      noteHitchRing(ring, tick, ms);
      const at = ticks[samples.length];
      if (tick === at - 60) {
        global.gc();
        startHeap = process.memoryUsage().heapUsed;
      }
      if (tick !== at) return;
      global.gc();
      const heap = process.memoryUsage().heapUsed;
      const stats = writer.getStats();
      if (!stats.rows || stats.writeErrors || stats.overflowTicks || state.run?.phase !== 'active')
        throw new Error('Inactive or incomplete soak at ' + tick + ' ' + JSON.stringify(stats));
      let listeners = 0;
      for (const set of h.bus._listeners.values()) listeners += set.size;
      const types = {};
      for (const e of state.entityList) if (e?.alive !== false && e) types[e.type] = (types[e.type] || 0) + 1;
      const sample = { tick, types, longestMs: r2(longestMs), heapDelta60: heap - startHeap,
        rows: stats.rows, writes: stats.writes,
        retained: { heap, listeners, entities: state.entityList.length,
          pendingSpawns: h.runtime.getHelpers().pendingEntitySpawnJobs(),
          replyTail: host.pendingEvents.length, tableBytes: table.buffer.byteLength, hitchSlots: ring.slots.length } };
      samples.push(sample);
      console.log('SOAK_SAMPLE ' + JSON.stringify(sample));
    },
  };
}

// Aimed = a player gun round launched with the bench's cursor on a live enemy in
// engagement range. Count first contact once, even for banks and penetrators.
// Include warm-up: a short round can end before the timed performance window.
function aimedShotTally(bus, state) {
  const shots = [], pending = new Map();
  let aim;
  bus.on('entity:spawned', ({ entity: e }) => {
    if (e?.type !== 'projectile' || e.ownerId !== state.playerId || !e.data?.weaponId
      || !aim?.alive || state.entities.get(aim.id) !== aim) return;
    if (Math.hypot(e.pos.x - aim.pos.x, e.pos.z - aim.pos.z) > e.data.maxDistance) return;
    if (pending.has(e.id)) finish(e.id, 'expired');
    const shot = { tick: state.tick, id: e.id, life: e.occupantGeneration, aim: aim.id };
    pending.set(e.id, shot);
    shots.push(shot);
  });
  function finish(id, fate, target) {
    const shot = pending.get(id);
    if (!shot) return;
    shot.fate = fate;
    shot.target = target;
    pending.delete(id);
  }
  bus.on('projectile:hit', hit => {
    const shot = pending.get(hit.projectileId);
    if (!shot || hit.bolt?.life !== shot.life) return;
    const type = hit.impactTarget?.type;
    const fate = type === 'ship' || type === 'drone' || String(hit.targetId).startsWith('brood:') ? 'ship'
      : FLOOR_LAW_LOOSE_TYPES.has(type) ? 'loose' : type === 'floor' ? 'floor' : 'scenery';
    finish(shot.id, fate, hit.targetId);
  });
  bus.on('shieldPylon:intercepted', hit => finish(hit.projectileId, 'scenery', hit.pairId));
  return {
    aimAt(target) { aim = target; },
    get pending() { return pending.size; },
    afterStep() {
      for (const [id, shot] of pending) {
        const live = state.entities.get(id);
        if (!live?.alive || live.occupantGeneration !== shot.life) finish(id, 'expired');
      }
    },
    report() {
      if (!shots.length || pending.size) throw new Error(`Parity incomplete: ${shots.length} aimed, ${pending.size} still flying`);
      const fates = { ship: 0, scenery: 0, loose: 0, floor: 0, expired: 0 };
      for (const shot of shots) fates[shot.fate]++;
      return { arena: state.run.arenaId, aimed: shots.length, fates,
        hitPct: r2(100 * fates.ship / shots.length), shots };
    },
  };
}

async function runArm(label) {
  let soak;
  const swarmRound = SCENE.startsWith('swarm') ? Number(SCENE.slice(5) || 6) : 0;
  const out = { label, scene: SCENE, replyMode: ORDINARY_REPLIES ? 'station' : 'full' };
  let ordinaryReplyPolicy = null;
  let h = null;
  let publish = null;
  const rowCollectors = [];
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
      // It also forwards every event to the page (bridgeAll) and publishes body poses to the shared
      // table instead of the journal. Change either and the bench stops measuring the game's work.
      initExtra: {
        combatDrawTransport: 'transfer', bridgeAll: true, shipInputSnapshots: !ORDINARY_REPLIES,
        domainMirroring: ORDINARY_REPLIES ? createDomainMirroringProfile() : null,
        // The page names its window at start. Rules that follow the window do nothing without one.
        ...(swarmRound ? {} : { viewport: { w: 1920, h: 1080 } }),
        ...(TAPE ? { clockMode: 'worker-local', referenceInputTape: TAPE } : {}),
      },
      // The commit callback must answer truthy: a falsy reply reads as a refused picture, and the
      // same step is written again on the next turn.
      hostOptions: { onFlightCommit() { publish?.(); return true; }, poseTableOwnsTransforms: () => true },
    });
    if (SOAK) soak = await soakSampler(h);
    publish = soak ? soak.publish : await tablePublisher(h);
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
    // The profile/budget bench's burst segments (bench-rows/p99.mjs) fire a wave arrival and a
    // mass death inside the measured span, but only against an active run. Left alone the bot
    // clears the round during warm-up and the rest of the span measures an idle draft screen
    // (both triggers report no-active-run). So a profile burst bench keeps the crowd precedent
    // below: the run is held active and the room topped to a floor of hulls for the burst to
    // spend. A tape bench replays a recorded fight and is never held.
    const burstHold = Boolean(swarmRound && !TAPE && (PROFILE || argv.p99 === true));
    const crowdTarget = CROWD > 0 ? CROWD : (burstHold ? 12 : 0);
    if (swarmRound) for (let i = 0; i < (TAPE ? 960 : 240) && state.run && state.run.phase !== 'active'; i++) {
      if ((crowdTarget > 0 || PARITY) && state.run.phase === 'draft') {
        const choice = circuitChoicesFor(state.run)[0];
        await send(0, { kind: 'busEmit', emit: 'run:draftPickRequested', payload: { offerId: choice?.id ?? null } },
          { kind: 'busEmit', emit: 'run:breathEndRequested', payload: {} });
      }
      await send(TAPE ? 1 : 4);
    }
    if (PARITY && state.run?.phase !== 'active') throw new Error('Parity requires an active Swarm round');
    if (swarmRound && crowdTarget > 0) {
      if (state.run?.phase !== 'active') {
        if (CROWD > 0) throw new Error('Crowd bench could not start an active run: ' + JSON.stringify({ phase: state.run?.phase, wave: state.run?.wave, mode: state.mode, timeScale: state.timeScale, pilot: state.run?.pilot, draft: lane.host.registry.get('survivalDraft')?.lastNotice(), owner: { resolved: lane.host.registry.get('survivalRun')?._draftResolved, breath: lane.host.registry.get('survivalRun')?._breathEnded } }));
      } else {
        if (LIGHT) fullMix = await fullMixFor(state.run.wave);
        out.crowd = topUpCrowd(h, crowdTarget);
      }
      // The real wave can finish on its kill quota while the synthetic crowd is still fighting.
      // Hold this bench in the active phase instead of advancing to the draft screen.
      const runOwner = lane.host.registry.get('survivalRun');
      if (runOwner) runOwner._onWaveCleared = () => {};
    }

    // --ranks=shot:3,bounce:3,pierce:3 stands the ranked level-up cards in the run's pilot record
    // (ids as src/data/swarmRanks.js names them), so the tick cost of a max-rank build is measurable.
    const rankSpec = LOAD.ranks || (typeof argv.ranks === 'string' ? argv.ranks : null);
    if (rankSpec && state.run && state.run.pilot) {
      state.run.pilot = { ...state.run.pilot, nodes: [...state.run.pilot.nodes, ...rankNodesFor(rankSpec)] };
      out.ranks = rankSpec;
    }

    const { createCrowdRig } = await import('./lib/crowdRig.mjs');
    const lightRig = LIGHT ? createCrowdRig(h, { helpers: h.runtime.getHelpers() }, { light: LIGHT }) : null;
    const lightHeld = [];
    const key = (type, code) => ({ kind: 'domEvent', d: { type, code, pressed: type === 'keydown', key: code.replace(/^Key|^Digit/, '').toLowerCase(), repeat: false } });
    const player = () => state.entities.get(state.playerId);
    const parity = PARITY ? aimedShotTally(lane.host.bus, state) : null;
    const aim = () => {
      const p0 = player();
      const row = lightRig?.aimPoint();
      if (row) return { kind: 'domEvent', d: { type: 'cursorProjection', x: row.x, z: row.z } };
      let best = null; let bestD = Infinity;
      for (const e of state.entityList) {
        if (!e || e.alive === false || e.type !== 'ship' || e.id === state.playerId || !e.pos || !p0 || !p0.pos) continue;
        if (e.team === p0.team) continue;
        const d = (e.pos.x - p0.pos.x) ** 2 + (e.pos.z - p0.pos.z) ** 2;
        if (d < bestD) { bestD = d; best = e; }
      }
      parity?.aimAt(best);
      const p = best ? best.pos : (p0 && p0.pos) || { x: 0, z: 0 };
      return { kind: 'domEvent', d: { type: 'cursorProjection', x: p.x, z: p.z } };
    };
    const keepAlive = () => {
      if (MORTAL) return;
      const p = player();
      if (!p) return;
      if (out.crowd) { p.flags ||= {}; p.flags.invuln = true; }
      if (Number.isFinite(p.hullMax) && p.hull < p.hullMax) p.hull = p.hullMax;
      if (Number.isFinite(p.shieldMax) && p.shield < p.shieldMax * 0.5) p.shield = p.shieldMax;
    };
    if (!TAPE) await send(0, key('keydown', 'KeyW'), ...(CALM ? [] : [{ kind: 'domEvent', d: { type: 'mousedown', button: 0 } }]));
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
    let crowdTotal = 0;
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
      'sg02.worldStep', 'sg02.preStep', 'body.roster', 'sg02.publish', 'sg02.readback', 'sg02.contacts', 'tacticalAI', 'fields'];
    const tail = TAIL ? { step: [], ids: Object.fromEntries(TAIL_IDS.map((id) => [id, []])), gc: [], measuring: false } : null;
    let gcObserver = null;
    if (tail) {
      const { PerformanceObserver } = await import('node:perf_hooks');
      gcObserver = new PerformanceObserver((list) => {
        if (!tail.measuring) return;
        for (const e of list.getEntries()) tail.gc.push({ ms: e.duration, kind: e.detail ? e.detail.kind : e.kind });
      });
      gcObserver.observe({ entryTypes: ['gc'] });
    }
    let measuredFrom = null, simFrom = 0, topUpMs = 0;
    // Table writes beside committed gameplay steps: one write each, as in the live worker.
    const publishCounts = () => {
      const live = lane.host.liveStep.diagnostics();
      return { steps: live.gameplay, tableWrites: (soak || publish).writes(), refused: live.publicationFailures };
    };
    let publishedFrom = null;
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
    const rowContext = { argv, scene: SCENE, profile: PROFILE, host: lane.host, state, profiler };
    for (const row of benchRows) {
      const collector = await row.collect(rowContext);
      if (collector) rowCollectors.push(collector);
    }
    const stepCollectors = rowCollectors.filter((row) => row.beforeStep || row.afterStep);
    const total = WARM + STEPS;
    if (ORDINARY_REPLIES) {
      ordinaryReplyPolicy = createOrdinaryReplyPolicy();
      out.ordinaryReplies = { detailIntervalSteps: ORDINARY_DETAIL_STEPS };
    }
    for (let i = 0; i < total; i++) {
      if (i === WARM) {
        if (PROFILE) profiler.reset();
        for (const row of rowCollectors) if (row.start) await row.start();
        simFrom = state.simTime || 0;
        measuredFrom = now();
        publishedFrom = publishCounts();
        deaths = 0;
        spawned = 0;
        if (tail) tail.measuring = true;
      }
      const beat = Math.floor(i / 12);
      const sub = i % 12;
      const commands = [];
      if (!TAPE) {
        if (parity || sub === 0 || sub === 6) commands.push(aim());
        const turn = beat % 4 === 0 ? 'KeyA' : beat % 4 === 2 ? 'KeyD' : null;
        const power = powers[beat % powers.length];
        if (sub === 0) { if (turn) commands.push(key('keydown', turn)); if (beat % 3 === 0) commands.push(key('keydown', power)); }
        if (sub === 6) { if (turn) commands.push(key('keyup', turn)); if (beat % 3 === 0) commands.push(key('keyup', power)); }
        keepAlive();
      }
      if (out.crowd && state.run?.phase === 'active') {
        // The stress rig fills the room before each timed worker command.
        const start = now();
        topUpCrowd(h, crowdTarget);
        const rows = lightRig?.holdLight();
        if (lightRig && i >= WARM) lightHeld.push(rows);
        if (i >= WARM) topUpMs += now() - start;
      }
      if (god) await holdGodLoad();
      if (i >= WARM) for (const row of stepCollectors) row.beforeStep?.(i - WARM);
      const t0 = now();
      const c0 = SOAK ? null : process.cpuUsage();
      const reply = await send(1, ...commands);
      const dt = now() - t0;
      parity?.afterStep();
      if (soak) {
        soak.step(i + 1, dt);
        if (i % 60 === 59) await new Promise(ok => setImmediate(ok));
        continue;
      }
      const c1 = process.cpuUsage(c0);
      if (i >= WARM) for (const row of stepCollectors) row.afterStep?.(i - WARM, t0, dt);
      if (statusTally) statusTally.tick();
      if (i >= WARM) {
        if (out.crowd) crowdTotal += crowdAiShips(state);
        times.push(dt);
        cpuTimes.push((c1.user + c1.system) / 1000);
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
    if (soak) return { ...out, soak: soak.samples, ticks: total, deaths, spawned };
    // Use matching endpoints. Setup and warmup already advanced the world clock.
    out.wallS = r2((now() - measuredFrom) / 1000);
    out.measuredSimS = r2((state.simTime || 0) - simFrom);
    out.publication = Object.fromEntries(Object.entries(publishCounts()).map(([k, n]) => [k, n - publishedFrom[k]]));
    if (out.crowd) out.crowd.topUpMs = r2(topUpMs);
    if (lightRig) out.crowd.light = { target: LIGHT, mean: r2(lightHeld.reduce((a, b) => a + b, 0) / Math.max(1, lightHeld.length)), least: Math.min(...lightHeld) };
    if (TAPE) out.referenceTape = lane.host.referenceInputTape.readProgress();
    for (const row of rowCollectors) if (row.afterRun) await row.afterRun(out, times);
    const sorted = times.slice().sort((a, b) => a - b);
    out.ticks = times.length;
    if (out.crowd) out.crowd.meanAiShips = crowdTotal / Math.max(1, out.ticks);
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
    // bench-rows/impacts measures fresh and emitted receipts over the profiled span.
    const physDiag = lane.host.state?.physicsRuntime?.diagnostics;
    if (physDiag) {
      out.impactDiag = {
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
    if (god) out.godLoad = god.report(STEPS / 60);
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
    for (const row of rowCollectors) row.finish?.(out);
    if (PROFILE && out.crowd) {
      const rows = profiler.snapshot().systems;
      out.crowd.aiProfile = Object.fromEntries(['tacticalAI', 'tacticalAI.pack'].map((id) =>
        [id, rows.find((row) => row.id === id)?.meanMsPerTick ?? 0]));
    }
    if (parity) {
      // Release the trigger after the timed span. Give outstanding rounds their
      // actual remaining flight, so the window never turns a late hit into a miss.
      parity.aimAt(null);
      if (parity.pending) await send(0, { kind: 'domEvent', d: { type: 'mouseup', button: 0 } });
      for (let tick = 0; tick < 1800 && parity.pending; tick++) {
        keepAlive();
        await send(1);
        parity.afterStep();
      }
      out.parity = parity.report();
      const { shots, ...summary } = out.parity;
      console.log('PARITY ' + JSON.stringify(summary));
    }
  } finally {
    for (const row of rowCollectors) row.dispose?.();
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
let exitCode = 0;
function printRows(section, result) {
  for (const row of benchRows) {
    const report = row.format(result, { section, argv, emitResult: EMIT_RESULT, load: LOAD });
    if (!report) continue;
    for (const line of report.lines) console.log(line);
    if (report.exitCode) exitCode = report.exitCode;
  }
}

if (SOURCE_AB) {
  // Give each revision a fresh Rapier heap.
  const self = fileURLToPath(import.meta.url);
  const snapshots = await sourceOverlay.captureBenchSourceSnapshots(ROOT, argv['source-baseline'], argv['source-modules']);
  const [baseline, candidate] = ['BASE', 'WORKTREE'];
  const armArgs = (label) => {
    // Forward memory controls, never inherited inspectors or main-module loaders.
    const heap = process.execArgv.filter(flag => /^--(?:(?:max-old|max-semi|min-semi)-space-size=|expose-gc$)/.test(flag));
    const args = [...heap, self, `--scene=${SCENE}`, `--steps=${STEPS}`, `--warm=${WARM}`, '--emit-result'];
    if (TAPE_PATH) args.push(`--reference-tape=${TAPE_PATH}`);
    if (ARENA) args.push(`--arena=${ARENA}`);
    args.push(`--crowd=${CROWD}`, `--light=${LIGHT}`);
    if (LOAD.god) args.push('--load=god', '--ranks=' + LOAD.ranks);
    if (LOAD.gateMs) args.push('--gate=' + LOAD.gateMs);
    args.push('--hash', '--source-arm');
    if (!ORDINARY_REPLIES) args.push('--full-replies');
    if (MORTAL) args.push('--mortal');
    if (CALM) args.push('--calm');
    if (PROFILE) args.push('--profile');
    if (TAIL) args.push('--tail');
    args.push('--gc', ...DIAGNOSTICS.map(flag => '--' + flag));
    if (FLOOR_STATS) args.push('--floor-stats');
    if (PAY) args.push('--pay');
    if (WEAPON_ID) args.push(`--weapon=${WEAPON_ID}`);
    if (STATUS_STATS) args.push('--status-stats');
    args.push(`--label=${label}`);
    return args;
  };
  const first = (await import('node:crypto')).randomInt(2);
  for (let r = 0; r < ROUNDS; r++) {
    for (const on of r % 2 === first ? [false, true] : [true, false]) {
      if (results.length && COOLDOWN) await new Promise(done => setTimeout(done, COOLDOWN));
      const label = on ? candidate : baseline;
      const arm = spawnSync(process.execPath, armArgs(label), {
        encoding: 'utf8',
        maxBuffer: 64 * 1024 * 1024,
        cwd: ROOT,
        input: on ? snapshots.candidate.input : snapshots.baseline.input,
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
      res.pair = r + 1;
      results.push(res);
    }
  }
  const med = (arr) => {
    if (!arr.length) return null;
    arr.sort((a, b) => a - b);
    return r2((arr[(arr.length - 1) >> 1] + arr[arr.length >> 1]) / 2);
  };
  const firstFight = TAPE && referenceFightKey(results[0]);
  const tapeMismatch = TAPE && (!firstFight || !results.every(result => referenceFightKey(result) === firstFight));
  const mismatch = (!results.some(row => row.sourceOverlay.files.length) && 'No changed module loaded in this scene')
    || sourceOverlay.benchSourceMismatch(results, STEPS)
    || (tapeMismatch && 'Reference fight state or census diverged');
  console.log(`Source comparison: ${baseline} ${snapshots.baseline.revision}, ${candidate} at ${snapshots.candidate.revision}`);
  for (const res of results) res.sourceComparison = { matched: !mismatch, reason: mismatch || null };
  if (mismatch) {
    console.log(`${mismatch}. Timing comparison withheld.`);
    for (const row of results) console.log(row.label, row.hash, row.deaths, 'deaths,', row.spawned, 'spawns');
    exitCode = 1;
  } else {
    const baselineResults = results.filter((x) => x.label === baseline);
    const candidateResults = results.filter((x) => x.label === candidate);
    for (const res of results) console.log(line(res));
    for (let i = 0; i < ROUNDS; i++) {
      const a = baselineResults[i], b = candidateResults[i];
      const gc = x => x.gcHitch ? x.gcHitch.pauseCount + '/' + x.gcHitch.totalMs + 'ms' : 'unavailable';
      console.log(`Pair ${i+1} (${results[i * 2].label} first): ${a.meanMs} → ${b.meanMs} ms; Δ ${r2(b.meanMs-a.meanMs)} ms; GC count/ms ${gc(a)} → ${gc(b)}`);
    }
    const step = x => x.meanMs;
    if (DIAGNOSTICS.length) console.log('Instrumented comparison (' + DIAGNOSTICS.join(', ') + '), timing includes probe overhead.');
    else console.log('Worker throughput ratio: ' + r2(med(baselineResults.map(step)) / med(candidateResults.map(step))) + 'x');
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
    for (const res of results) printRows('comparison', res);
  }
} else if (SOAK) {
  const res = await runArm(LABEL);
  results.push(res);
  const { compareSoak, BUDGET_PATH, formatReport } = await import('./engine/budget-check.mjs');
  const check = compareSoak(JSON.parse(readFileSync(BUDGET_PATH, 'utf8')).soak, res.soak);
  console.log(formatReport(check));
  if (!check.ok) exitCode = 1;
} else {
  const res = await runArm(LABEL);
  if (SOURCE_ARM) res.sourceOverlay = installedSources.finish();
  results.push(res);
  if (!EMIT_RESULT) console.log(`bench-sim-fight ${SCENE} on ${os.cpus()[0].model.trim()} (${res.wallS} s wall for ${res.measuredSimS} s sim)`);
  console.log(line(res));
  printRows('summary', res);
  const { steps, tableWrites, refused } = res.publication;
  if (tableWrites !== steps || refused) {
    console.error(`Bench publishes unlike the game: ${tableWrites} table writes, ${refused} refused, for ${steps} steps.`);
    exitCode = 1;
  }
  if (res.crowd) {
    console.log(`crowd refill outside step timing: ${res.crowd.topUpMs} ms total`);
    if (res.crowd.light) console.log(`light enemies held: mean ${res.crowd.light.mean}, least ${res.crowd.light.least} (target ${res.crowd.light.target})`);
    console.log(`crowd mean AI ships per step: ${r2(res.crowd.meanAiShips)} (target ${res.crowd.effective})`);
    if (res.crowd.aiProfile) for (const [id, ms] of Object.entries(res.crowd.aiProfile)) {
      console.log(`  ${id} ${ms} ms/step`);
    }
    const minimum = res.crowd.effective >= 40 ? res.crowd.effective * .95 : res.crowd.effective / 2;
    if (!(res.crowd.meanAiShips >= minimum)) {
      console.error(`Crowd bench failed: mean AI ships below ${minimum}.`);
      exitCode = 1;
    }
  }
  if (!EMIT_RESULT) {
    if (res.crowd) {
      const { requested, effective, admitted, aiShips } = res.crowd;
      console.log(`crowd: requested ${requested}, target ${effective}, admitted ${admitted}, starting AI ships ${aiShips}`);
    }
    console.log(`render table writes: ${tableWrites} for ${steps} flight steps`);
    console.log(`steps >16.7 ms: ${res.over16} / ${res.ticks} (${r2((res.over16 / Math.max(1, res.ticks)) * 100)} %)`);
    console.log(`steps >33 ms: ${res.over33} / ${res.ticks} (${r2((res.over33 / Math.max(1, res.ticks)) * 100)} %)`);
  }
  if (EMIT_RESULT) console.log(RESULT_SENTINEL + JSON.stringify(res));
  printRows('detail', res);
  if (res.tail && !EMIT_RESULT) console.log('TAIL ' + JSON.stringify(res.tail));
}
if (!EMIT_RESULT) {
  mkdirSync(dirname(OUTPUT), { recursive: true });
  writeFileSync(OUTPUT, JSON.stringify(results, null, 1));
}
process.exit(exitCode);
