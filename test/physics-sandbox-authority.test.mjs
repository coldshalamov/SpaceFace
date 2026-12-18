import test from 'node:test';
import assert from 'node:assert/strict';
import { createGameState } from '../src/core/gameState.js';
import { makeEntity, allocateEntityId } from '../src/core/entity.js';
import { createSg02DynamicBodyOwner } from '../src/core/sg02DynamicBodyOwner.js';
import { resolvePhysicsBodySpec, queuePhysicsImpulse, readExternalPhysicsFeedback, prepareExternalPhysicsImpulse } from '../src/core/physicsAuthority.js';
import { PLAYER_EXTERNAL_RESPONSE } from '../src/core/physicalResponse.js';
import { deliverPhysicalAcceleration, deliverPhysicalImpulse, queryPhysicalBodies } from '../src/combat/physicalEffects.js';
import { normalizeField, sampleFieldAcceleration } from '../src/core/fields/fieldKernel.js';
import { FIELD_DEFS } from '../src/data/fields.js';
import { insertAsteroidFieldRock } from '../src/world/asteroidField.js';
import { impulseCharges, BOMB_PROPULSION_DIALS } from '../src/systems/impulseCharges.js';
const DT = 1 / 60;
function spawn(state, spec = {}) {
  const entity = makeEntity({ id: allocateEntityId(state), type: 'asteroid', radius: 30, pos: { x: 80, z: 0 }, vel: { x: 0, z: 0 }, alive: true, collides: true, data: {}, ...spec });
  state.entityList.push(entity); state.entities.set(entity.id, entity); return entity;
}
async function lab(callback) {
  const state = createGameState(2468); state.mode = 'flight'; state.playerId = -1;
  const owner = await createSg02DynamicBodyOwner({ fixedDt: DT, publishTelemetry: false });
  const step = (before) => { state.tick++; state.simTime = state.tick * DT; before?.(); owner.syncFromEntities(state.entityList); owner.step(DT); };
  try { await callback(state, owner, step); } finally { owner.dispose(); }
}
test('cone clears production rocks and released rocks retain their earned momentum', async () => {
  for (const [radius, minimum] of [[16, 60], [30, 40], [44, 35]]) await lab((state, owner, step) => {
    const rock = spawn(state, { radius }); const field = normalizeField({ ...FIELD_DEFS.cone, center: { x: 0, z: 0 }, dir: { x: 1, z: 0 } });
    for (let i = 0; i < 30; i++) step(() => {
      const profile = { type: rock.type, radius, mass: resolvePhysicsBodySpec(rock).mass };
      const a = sampleFieldAcceleration(rock.pos, rock.vel, [field], state.simTime, profile);
      deliverPhysicalAcceleration(state, rock, { x: a.ax, z: a.az }, DT, null, { coupleEnvironment: false });
    });
    assert.ok(rock.vel.x >= minimum, `r${radius}: ${rock.vel.x}`);
    const release = rock.pos.x; for (let i = 0; i < 120; i++) step();
    assert.ok(rock.pos.x - release >= radius * 2);
  });
});
test('the player protection numbers are the plan\'s exact contract', () => {
  // Owner-specified law: 10% external response, 5 WU/s per rolling half-second (30 ticks),
  // 8 WU/s^2 continuous cap. A future tuning edit must not drift this silently.
  assert.deepEqual(PLAYER_EXTERNAL_RESPONSE, { scale: 0.1, impulseBudget: 5, windowTicks: 30, maxAcceleration: 8 });
});
test('overlapping external effects obey the player budget and deliberate propulsion bypasses it', async () => lab((state, owner, step) => {
  const player = spawn(state, { type: 'ship', radius: 4, mass: 16, isPlayer: true, pos: { x: 0, z: 0 } }); state.playerId = player.id;
  step(() => { for (let i = 0; i < 10; i++) deliverPhysicalImpulse(state, player, { x: 1600, z: 0 }); });
  assert.ok(player.vel.x <= 5 + 0.001);
  assert.ok(player.vel.x >= 5 - 0.001, 'ten overlapping blasts saturate the 5 WU/s budget');
  assert.equal(readExternalPhysicsFeedback(player).deltaX, 5);
  assert.equal(player.angVel, 0);
  const before = player.vel.x; step(() => queuePhysicsImpulse(player, { x: 160, z: 0 }, { motionIntent: 'player_maneuver' }));
  assert.ok(player.vel.x >= before + 9.99);
}));
test('an owned aft-drop plate is deliberate propulsion; the same blast from a hostile owner is budgeted', async () => lab((state, owner, step) => {
  const player = spawn(state, { type: 'ship', radius: 4, mass: 16, isPlayer: true, pos: { x: 0, z: 0 } });
  state.playerId = player.id;
  const charges = Object.create(impulseCharges);
  charges.state = state; charges.bus = { emit() {} }; charges.helpers = {}; charges._blastScratch = [];
  const blastPos = { x: player.pos.x - (player.radius + 4), z: player.pos.z };
  // The vector rack's aft plate: the owner deliberately detonates behind their own hull —
  // motionIntent 'player_maneuver' puts the shove outside the external-effects budget.
  charges._blastVictims(state, {
    pos: blastPos, ownerId: player.id, radius: 40, impulse: 200, damage: 0,
    aftDrop: true, propulsionImpulseMult: BOMB_PROPULSION_DIALS.selfImpulseMult,
    chargeId: 'charge_standard', trigger: 'aft_drop', sourceId: player.id,
  });
  step();
  const propulsionDv = Math.hypot(player.vel.x, player.vel.z);
  assert.ok(propulsionDv > 20, `deliberate propulsion exceeds the 5 WU/s external budget (got ${propulsionDv})`);
  assert.equal(player.angVel, 0);
  // The earned propulsion speed persists in the native body; the budgeted read is the delta.
  // The identical plate and blast owned by a hostile is an external effect — capped.
  charges._blastVictims(state, {
    pos: blastPos, ownerId: 424242, radius: 40, impulse: 1600, damage: 0,
    aftDrop: true, propulsionImpulseMult: BOMB_PROPULSION_DIALS.selfImpulseMult,
    chargeId: 'charge_standard', trigger: 'aft_drop', sourceId: 424242,
  });
  step();
  const hostileDv = Math.hypot(player.vel.x, player.vel.z) - propulsionDv;
  assert.ok(hostileDv <= 5 + 0.001, `a hostile plate is still budgeted (got ${hostileDv})`);
  assert.equal(player.angVel, 0);
}));
test('continuous external acceleration is capped jointly while leaving fields noticeable', async () => lab((state, owner, step) => {
  const player = spawn(state, { type: 'ship', radius: 4, mass: 16, isPlayer: true, pos: { x: 0, z: 0 } }); state.playerId = player.id;
  step(() => { for (let i = 0; i < 5; i++) deliverPhysicalAcceleration(state, player, { x: 1000, z: 0 }, DT); });
  assert.ok(player.vel.x <= 8 * DT + 0.001);
  assert.ok(player.vel.x >= 8 * DT - 0.001);
}));
test('anchored recoil uses the native pose, respects limits and settles', async () => lab((state, owner, step) => {
  const station = spawn(state, { type: 'station', radius: 40, pos: { x: 0, z: 0 } });
  step(() => deliverPhysicalImpulse(state, station, { x: 1600, z: 0 }));
  assert.ok(station.pos.x > 0); let maxOffset = 0, maxSpeed = 0;
  for (let i = 0; i < 90; i++) { step(); maxOffset = Math.max(maxOffset, Math.hypot(station.pos.x, station.pos.z)); maxSpeed = Math.max(maxSpeed, Math.hypot(station.vel.x, station.vel.z)); }
  assert.ok(maxOffset <= 3.001); assert.ok(maxSpeed <= 8.001); assert.ok(Math.abs(station.pos.x) < 0.02);
  const rec = owner.records.get(station.id); assert.ok(Math.abs(rec.body.translation().x - station.pos.x) < 0.001);
  assert.equal(station.rot, 0);
}));
test('fallback physical query rejects off-volume bodies and accepts skin intersections', () => {
  const state = createGameState(1); const near = spawn(state, { pos: { x: 120, z: 0 } }); spawn(state, { pos: { x: 1000, z: 0 } });
  assert.deepEqual(queryPhysicalBodies(state, { x: 0, z: 0 }, 100, {}, []).map(e => e.id), [near.id]);
});

test('indexed physical query never scans entityList: hash bodies, a loose pickup, a compact rock', () => {
  const state = createGameState(7); state.playerId = -1;
  const mint = (spec) => {
    const entity = makeEntity({ alive: true, collides: true, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, data: {}, ...spec });
    state.entities.set(entity.id, entity);
    return entity;
  };
  const ship = mint({ id: allocateEntityId(state), type: 'ship', radius: 3, mass: 16, pos: { x: 5, z: 0 } });
  const outlier = mint({ id: allocateEntityId(state), type: 'ship', radius: 3, mass: 16, pos: { x: 500, z: 0 } });
  const pickup = mint({ id: allocateEntityId(state), type: 'pickup', radius: 1, collides: false, pos: { x: 50, z: 0 } });
  const rockId = allocateEntityId(state);
  insertAsteroidFieldRock(state, { id: rockId, pos: { x: 30, z: 0 }, radius: 6 });
  state.spatialHash = {
    diagnostics: { activeBuckets: 1 },
    queryRadius(x, z, radius, out) { out.push(ship, outlier); return out; },
  };
  state.entityIndex = { __spacefaceEntityIndexV1: true, ready: true,
    pickups: [pickup], wrecks: [], payloads: [], mines: [], ships: [ship, outlier] };
  const scanned = [];
  Object.defineProperty(state, 'entityList', {
    configurable: true,
    get() {
      return new Proxy([], {
        get(target, prop) {
          if (prop === Symbol.iterator) throw new Error('entityList must not be scanned');
          scanned.push(prop);
          return Reflect.get(target, prop);
        },
      });
    },
  });
  const helpers = { spawnEntity(spec) { const entity = makeEntity(spec); state.entities.set(entity.id, entity); return entity; } };
  const bodies = queryPhysicalBodies(state, { x: 0, z: 0 }, 100, helpers, []);
  assert.deepEqual(bodies.map(e => e.id), [ship.id, rockId, pickup.id]);
});
test('reused impulse totals match the old filter/reduce arithmetic exactly, call by call', () => {
  const state = createGameState(99); state.playerId = -1;
  const playerA = spawn(state, { type: 'ship', radius: 4, mass: 16, isPlayer: true, pos: { x: 0, z: 0 } });
  const playerB = spawn(state, { type: 'ship', radius: 4, mass: 16, isPlayer: true, pos: { x: 10, z: 0 } });
  const targetOnly = spawn(state, { type: 'ship', radius: 4, mass: 16, pos: { x: 20, z: 0 } });
  const bystander = spawn(state, { type: 'ship', radius: 4, mass: 16, pos: { x: 30, z: 0 } });
  // Test-local reference: the pre-reuse filter/reduce arithmetic, verbatim in operation
  // order (filter survivors, reduce dv from zero, reduce same-tick continuous from zero).
  // It shares only the resolved body mass with the implementation, never its budget state.
  const refFinite = (value, fallback = 0) => Number.isFinite(value) ? value : fallback;
  const refPositive = (value, fallback) => Number.isFinite(value) && value > 0 ? value : fallback;
  const refBudgets = new Map();
  const refFeedback = new Map();
  function referencePrepare(entity, impulse, evidence = null, tickOverride = null) {
    const out = { x: refFinite(impulse && impulse.x), y: refFinite(impulse && impulse.y), z: refFinite(impulse && impulse.z) };
    if (!evidence?.externalEffect || evidence.externalProtected || evidence.motionIntent === 'player_maneuver'
      || !(entity?.isPlayer === true || evidence.isPlayerTarget)) return out;
    const body = resolvePhysicsBodySpec(entity);
    assert.ok(body, 'reference body');
    const tick = Number.isFinite(tickOverride) ? tickOverride : refFinite(evidence.tick);
    let budget = refBudgets.get(entity);
    if (!budget || tick < budget.lastTick) { budget = { samples: [], lastTick: tick }; refBudgets.set(entity, budget); }
    budget.lastTick = tick;
    budget.samples = budget.samples.filter(sample => sample.tick > tick - PLAYER_EXTERNAL_RESPONSE.windowTicks);
    const used = budget.samples.reduce((sum, sample) => sum + sample.dv, 0);
    const rawDv = Math.hypot(out.x, out.z) / body.mass;
    const dt = refPositive(evidence.dt, 1 / 60);
    const tickContinuous = budget.samples.filter(sample => sample.tick === tick && sample.continuous).reduce((sum, sample) => sum + sample.dv, 0);
    const continuousCap = evidence.continuous ? Math.max(0, PLAYER_EXTERNAL_RESPONSE.maxAcceleration * dt - tickContinuous) : Infinity;
    const accepted = Math.min(rawDv * PLAYER_EXTERNAL_RESPONSE.scale, continuousCap,
      Math.max(0, PLAYER_EXTERNAL_RESPONSE.impulseBudget - used));
    const scale = rawDv > 0 ? accepted / rawDv : 0;
    out.x *= scale; out.z *= scale;
    if (accepted > 0) {
      budget.samples.push({ tick, dv: accepted, continuous: evidence.continuous === true });
      let feedback = refFeedback.get(entity);
      if (!feedback || feedback.tick !== tick) {
        feedback = { tick, deltaV: 0, deltaX: 0, deltaZ: 0 };
        refFeedback.set(entity, feedback);
      }
      feedback.deltaV += accepted;
      feedback.deltaX += out.x / body.mass;
      feedback.deltaZ += out.z / body.mass;
    }
    return out;
  }
  // [label, entity, impulse, evidence, tickOverride?] — per-entity ticks are monotonic
  // except at the labelled rewinds. Window is 30 ticks (asserted above): a sample at T
  // survives at T+29 (T > T+29-30) and expires at T+30 (T > T+30-30 is false).
  const steps = [
    ['a-discrete-1000', playerA, { x: 17.3, y: 2.5, z: -9.1 }, { externalEffect: true, tick: 1000, dt: 1 / 60 }],
    ['a-continuous-truthy-nontrue-1000', playerA, { x: 28.8, y: -0.5, z: 9.6 }, { externalEffect: true, tick: 1000, dt: 1 / 30, continuous: 1 }],
    ['a-continuous-1000-dt60', playerA, { x: 33.7, y: -1.25, z: 12.9 }, { externalEffect: true, tick: 1000, dt: 1 / 60, continuous: true }],
    ['b-discrete-1000', playerB, { x: 19.2, y: 1, z: -6.4 }, { externalEffect: true, tick: 1000, dt: 1 / 60 }],
    ['b-continuous-1000', playerB, { x: 12.8, y: 0.25, z: 3.2 }, { externalEffect: true, tick: 1000, dt: 1 / 60, continuous: true }],
    ['a-continuous-1000-dt30', playerA, { x: -55.55, y: 0.75, z: 44.44 }, { externalEffect: true, tick: 1000, dt: 1 / 30, continuous: true }],
    ['a-discrete-1000-dt-half', playerA, { x: -8.8, y: 0, z: 3.3 }, { externalEffect: true, tick: 1000, dt: 0.5 }],
    ['a-continuous-string-1000', playerA, { x: -210, y: -3, z: -80 }, { externalEffect: true, tick: 1000, dt: 1 / 60, continuous: 'yes' }],
    ['a-zero-1000', playerA, { x: 0, y: 3, z: 0 }, { externalEffect: true, tick: 1000, dt: 1 / 60 }],
    ['a-continuous-zero-1000', playerA, { x: 0, y: -1, z: 0 }, { externalEffect: true, tick: 1000, dt: 1 / 60, continuous: true }],
    ['a-continuous-1000-dt120', playerA, { x: 500, y: 0, z: 0 }, { externalEffect: true, tick: 1000, dt: 1 / 120, continuous: true }],
    ['a-continuous-1000-dt-half', playerA, { x: 160, y: 4.5, z: 0 }, { externalEffect: true, tick: 1000, dt: 0.5, continuous: true }],
    ['b-continuous-1000-dt15', playerB, { x: -40.4, y: -2, z: 18.2 }, { externalEffect: true, tick: 1000, dt: 1 / 15, continuous: true }],
    ['a-bypass-null-evidence', playerA, { x: 999, y: -2, z: 999 }, null],
    ['a-bypass-not-external', playerA, { x: 999, y: 1, z: -999 }, { externalEffect: false, tick: 5000, dt: 1 / 60 }],
    ['a-bypass-protected', playerA, { x: -999, y: 0, z: 888 }, { externalEffect: true, externalProtected: true, tick: 5000, dt: 1 / 60 }],
    ['a-bypass-maneuver', playerA, { x: 777, y: 3, z: 777 }, { externalEffect: true, motionIntent: 'player_maneuver', tick: 5000, dt: 1 / 60 }],
    ['bystander-bypass-not-player-target', bystander, { x: 1234, y: -5, z: 4321 }, { externalEffect: true, tick: 5000, dt: 1 / 60 }],
    ['bystander-bypass-explicit-false-target', bystander, { x: -555, y: 2, z: 111 }, { externalEffect: true, isPlayerTarget: false, tick: 1000, dt: 1 / 60 }],
    ['a-bypass-maneuver-same-tick-1000', playerA, { x: 10000, y: 0, z: 0 }, { externalEffect: true, motionIntent: 'player_maneuver', tick: 1000, dt: 1 / 60 }],
    ['a-fill-cap-1000', playerA, { x: 100000, y: 9, z: 25000 }, { externalEffect: true, tick: 1000, dt: 1 / 60 }],
    ['a-over-cap-discrete-1000', playerA, { x: 100000, y: -9, z: 0 }, { externalEffect: true, tick: 1000, dt: 1 / 60 }],
    ['a-over-cap-continuous-1000', playerA, { x: -100000, y: 0, z: 50000 }, { externalEffect: true, tick: 1000, dt: 1 / 60, continuous: true }],
    ['a-over-cap-tiny-1000', playerA, { x: 1.6, y: 0.5, z: -3.2 }, { externalEffect: true, tick: 1000, dt: 1 / 60 }],
    ['b-discrete-1015', playerB, { x: 32, y: 1.5, z: 0 }, { externalEffect: true, tick: 1015, dt: 1 / 60 }],
    ['b-continuous-1015-dt30', playerB, { x: 24.3, y: 0, z: -31.7 }, { externalEffect: true, tick: 1015, dt: 1 / 30, continuous: true }],
    ['b-bypass-protected-1015', playerB, { x: 9999, y: 0, z: 9999 }, { externalEffect: true, externalProtected: true, tick: 1015, dt: 1 / 60 }],
    ['target-discrete-100', targetOnly, { x: 48.1, y: 2, z: -13.7 }, { externalEffect: true, isPlayerTarget: true, tick: 100, dt: 1 / 60 }],
    ['target-continuous-100', targetOnly, { x: -20.25, y: -1, z: 9.75 }, { externalEffect: true, isPlayerTarget: true, tick: 100, dt: 1 / 60, continuous: true }],
    ['target-fill-100', targetOnly, { x: 50000, y: 0, z: 0 }, { externalEffect: true, isPlayerTarget: true, tick: 100, dt: 1 / 60 }],
    ['target-just-before-expiry-129', targetOnly, { x: 50000, y: 1, z: 0 }, { externalEffect: true, isPlayerTarget: true, tick: 129, dt: 1 / 60 }],
    ['target-at-expiry-130', targetOnly, { x: 64.8, y: 1, z: 0 }, { externalEffect: true, isPlayerTarget: true, tick: 130, dt: 1 / 60 }],
    ['target-continuous-130', targetOnly, { x: -33.3, y: 0, z: 21.1 }, { externalEffect: true, isPlayerTarget: true, tick: 130, dt: 1 / 60, continuous: true }],
    ['a-just-before-expiry-1029', playerA, { x: 100000, y: 2, z: -25000 }, { externalEffect: true, tick: 1029, dt: 1 / 60 }],
    ['a-just-before-expiry-continuous-1029', playerA, { x: 160, y: 0, z: 160 }, { externalEffect: true, tick: 1029, dt: 1 / 60, continuous: true }],
    ['a-at-expiry-1030', playerA, { x: 41.6, y: -3.25, z: -12.8 }, { externalEffect: true, tick: 1030, dt: 1 / 60 }],
    ['a-continuous-1030', playerA, { x: -19.2, y: 0, z: 44.8 }, { externalEffect: true, tick: 1030, dt: 1 / 60, continuous: true }],
    ['b-continuous-1030-dt120', playerB, { x: 80.8, y: 1, z: -8.4 }, { externalEffect: true, tick: 1030, dt: 1 / 120, continuous: true }],
    ['b-discrete-1030-after-partial', playerB, { x: -13.13, y: 0.5, z: 27.27 }, { externalEffect: true, tick: 1030, dt: 1 / 60 }],
    ['b-just-before-1015-expiry-1044', playerB, { x: 36.4, y: -1, z: 14.6 }, { externalEffect: true, tick: 1044, dt: 1 / 60 }],
    ['b-continuous-1044-dt30', playerB, { x: -52.5, y: 0, z: -21.25 }, { externalEffect: true, tick: 1044, dt: 1 / 30, continuous: true }],
    ['b-at-1015-expiry-1045', playerB, { x: 23.75, y: 2, z: -40.5 }, { externalEffect: true, tick: 1045, dt: 1 / 60 }],
    ['b-continuous-1045', playerB, { x: 61.2, y: 0, z: 18.9 }, { externalEffect: true, tick: 1045, dt: 1 / 60, continuous: true }],
    ['b-just-before-1030-expiry-1059', playerB, { x: -31.31, y: -0.5, z: 12.12 }, { externalEffect: true, tick: 1059, dt: 1 / 60 }],
    ['b-at-1030-expiry-1060', playerB, { x: 44.44, y: 1, z: -22.22 }, { externalEffect: true, tick: 1060, dt: 1 / 60 }],
    ['b-multi-tick-gap-1200', playerB, { x: 50000, y: 0, z: 0 }, { externalEffect: true, tick: 1200, dt: 1 / 60 }],
    ['b-after-gap-continuous-1200', playerB, { x: 33.3, y: 3, z: -44.4 }, { externalEffect: true, tick: 1200, dt: 1 / 60, continuous: true }],
    ['a-multi-tick-gap-1200', playerA, { x: -72000, y: 1, z: 36000 }, { externalEffect: true, tick: 1200, dt: 1 / 60 }],
    ['a-after-gap-tiny-1200', playerA, { x: 3.2, y: 0, z: -1.6 }, { externalEffect: true, tick: 1200, dt: 1 / 60 }],
    ['a-rewind-900', playerA, { x: 53.5, y: -2, z: -21.5 }, { externalEffect: true, tick: 900, dt: 1 / 60 }],
    ['a-rewind-continuous-900', playerA, { x: -18.75, y: 0.5, z: 31.25 }, { externalEffect: true, tick: 900, dt: 1 / 30, continuous: true }],
    ['a-after-rewind-915', playerA, { x: 27.6, y: 0, z: 12.4 }, { externalEffect: true, tick: 915, dt: 1 / 60 }],
    ['a-tickoverride-2000', playerA, { x: 91.2, y: 4, z: -38.8 }, { externalEffect: true, tick: 9999, dt: 1 / 60 }, 2000],
    ['a-tickoverride-rewind-1999', playerA, { x: -46.4, y: -1, z: 19.6 }, { externalEffect: true, tick: 8888, dt: 1 / 60 }, 1999],
    ['a-tickoverride-rewind-continuous-1999', playerA, { x: 72.8, y: 0, z: -15.2 }, { externalEffect: true, tick: 7777, dt: 1 / 30, continuous: true }, 1999],
    ['a-after-override-rewind-2005', playerA, { x: 15.15, y: 2.5, z: -45.45 }, { externalEffect: true, tick: 2005, dt: 1 / 60 }],
    ['a-tickoverride-2030-partial', playerA, { x: -58.58, y: 0, z: 26.26 }, { externalEffect: true, tick: 1111, dt: 1 / 60 }, 2030],
    ['a-tickoverride-rewind-1900', playerA, { x: 100000, y: 1, z: 0 }, { externalEffect: true, tick: 2222, dt: 1 / 30, continuous: true }, 1900],
    ['a-after-override-rewind-1900', playerA, { x: -24.24, y: -0.75, z: 36.36 }, { externalEffect: true, tick: 1900, dt: 1 / 60 }],
    ['a-nonfinite-impulse-1900', playerA, { x: Number.NaN, y: Number.POSITIVE_INFINITY, z: -12.5 }, { externalEffect: true, tick: 1900, dt: 1 / 60 }],
    ['a-continuous-invalid-dt-1900', playerA, { x: 47.47, y: 0, z: -29.29 }, { externalEffect: true, tick: 1900, dt: 0, continuous: true }],
    ['b-rewind-1000', playerB, { x: 39.39, y: 1, z: -17.17 }, { externalEffect: true, tick: 1000, dt: 1 / 60 }],
    ['b-rewind-continuous-1000', playerB, { x: -66.6, y: 0, z: 28.8 }, { externalEffect: true, tick: 1000, dt: 1 / 60, continuous: true }],
    ['b-at-expiry-after-rewind-1030', playerB, { x: 21.21, y: -2, z: 21.21 }, { externalEffect: true, tick: 1030, dt: 1 / 60 }],
    ['b-after-rewind-expiry-continuous-1030', playerB, { x: -90.9, y: 0, z: -10.1 }, { externalEffect: true, tick: 1030, dt: 1 / 15, continuous: true }],
    ['b-continuous-no-dt-1030', playerB, { x: 55.55, y: 0.5, z: -66.66 }, { externalEffect: true, tick: 1030, continuous: true }],
    ['a-bypass-after-rewind-future', playerA, { x: 8888, y: 0, z: -8888 }, { externalEffect: true, externalProtected: true, tick: 9999, dt: 1 / 60 }],
    ['a-after-bypass-future-1900-continuous', playerA, { x: 45.45, y: 1.25, z: -13.13 }, { externalEffect: true, tick: 1900, dt: 1 / 60, continuous: true }],
  ];
  for (const [label, entity, impulse, evidence, tickOverride] of steps) {
    const expected = referencePrepare(entity, impulse, evidence, tickOverride);
    const actual = prepareExternalPhysicsImpulse(entity, impulse, evidence, tickOverride);
    assert.deepEqual(actual, expected, label);
    assert.equal(actual.x, expected.x, `${label} x`);
    assert.equal(actual.y, expected.y, `${label} y`);
    assert.equal(actual.z, expected.z, `${label} z`);
    const expectedFeedback = refFeedback.get(entity) || null;
    const actualFeedback = readExternalPhysicsFeedback(entity);
    assert.deepEqual(actualFeedback && { ...actualFeedback }, expectedFeedback && { ...expectedFeedback }, `${label} feedback`);
  }
});
