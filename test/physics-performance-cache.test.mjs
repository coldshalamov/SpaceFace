import assert from 'node:assert/strict';
import test from 'node:test';

import { physics } from '../src/core/physics.js';
import {
  capturePhysicsTelemetry,
  clearPhysicsAuthority,
  queuePhysicsImpulse,
  queueProjectileContinuation,
  queuePhysicsTorqueImpulse,
  queueSaucerVelocity,
  readPhysicsTelemetry,
  writePhysicsControl,
  writePhysicsTelemetry,
} from '../src/core/physicsAuthority.js';
import { createSg02DynamicBodyOwner } from '../src/core/sg02DynamicBodyOwner.js';
import { BODY_ANGVEL, BODY_LINVEL } from '../src/core/rapierBodyIO.js';
import { bindStuntEvidence, registerStuntImpulseObserver, unbindStuntEvidence } from '../src/combat/stuntEvidence.js';
import { createSimulation } from '../src/core/sim.js';
import { FOUNDRY_FLOOR_LAW } from '../src/data/arenaFloorLaw.js';
import { SIM_TIER } from '../src/world/activityClassification.js';

const DT = 1 / 60;

function ship(id, isPlayer = false) {
  return {
    id,
    occupantGeneration: 1,
    type: 'ship',
    alive: true,
    isPlayer,
    radius: 6,
    mass: 24,
    maxSpeed: 120,
    combatSpeed: 120,
    pos: { x: id * 80, z: 0 },
    vel: { x: 10, z: 0 },
    rot: 0,
    angVel: 0,
    flags: {},
    data: { defId: 'ship_kestrel' },
    physicsBody: {
      schemaVersion: 1,
      radius: 6,
      mass: 24,
      inertiaY: 48,
      dynamic: true,
      ccd: false,
      revision: 0,
    },
  };
}

function expectedRow(rec) {
  return {
    x: rec.expected.x,
    z: rec.expected.z,
    vx: rec.expected.vx,
    vz: rec.expected.vz,
    wy: rec.expected.wy,
    yaw: rec.expected.yaw,
  };
}

function cloneEntity(entity) {
  return structuredClone(entity);
}

function quatForYaw(yaw) {
  return {
    x: 0,
    y: -Math.sin(yaw / 2),
    z: 0,
    w: Math.cos(yaw / 2),
  };
}

function angleDelta(a, b) {
  let delta = a - b;
  while (delta > Math.PI) delta -= Math.PI * 2;
  while (delta < -Math.PI) delta += Math.PI * 2;
  return delta;
}

function installExpectedCaptureProbe(owner, { forceNativeYaw = false } = {}) {
  const rows = new Map();
  const nativeCapture = owner._captureExpectedKinematics.bind(owner);
  owner._captureExpectedKinematics = rec => {
    if (forceNativeYaw) {
      // The reference arm deliberately disables only the new expected-yaw mirror. Angular
      // sampling remains on the production path so this isolates the yaw optimization.
      rec._preStepYawCaptureOpen = false;
      rec._preStepYawValid = false;
    }
    const mirrored = rec._preStepYawCaptureOpen && rec._preStepYawValid;
    nativeCapture(rec);
    rows.set(rec.entity.id, { ...expectedRow(rec), mirrored });
  };
  return rows;
}

function assertYawCacheInvalid(rec, message) {
  assert.equal(rec._preStepYawCaptureOpen, false, `${message}: cache must be closed`);
  assert.equal(rec._preStepYawValid, false, `${message}: cache must be invalid`);
}

test('production SG-02 steps defer collider and CCD counts until diagnostics are read', async (t) => {
  const sim = createSimulation({ seed: 4242, systems: [physics] });
  const { state } = sim;
  state.mode = 'flight';
  state.settings.gameplay.physicsBackend = 'rapier-dynamic';
  const spec = ship(1, true);
  spec.physicsBody.shape = 'capsule';
  spec.physicsBody.ccd = true;
  spec.flags.boosting = true;
  const actor = sim.spawn(spec);
  state.playerId = actor.id;
  const facade = sim.registry.get('physics');
  try {
    assert.equal(await facade.prepareBackend(state), true);
    const owner = facade._sg02;
    const retained = owner.diagnostics();
    const full = t.mock.method(owner, 'diagnostics');
    const colliders = t.mock.method(owner, 'countColliders');
    const ccd = t.mock.method(owner, 'countCcdBodies');

    const beforeX = actor.pos.x;
    sim.step(DT);
    assert.ok(actor.pos.x > beforeX, 'the normal step still integrates native motion');
    assert.equal(full.mock.callCount(), 0);
    assert.equal(colliders.mock.callCount(), 0);
    assert.equal(ccd.mock.callCount(), 0);

    const nativeColliderCount = owner.records.get(actor.id).colliders.length;
    assert.ok(nativeColliderCount > 1, 'the fixture has a measured compound hull');
    const report = state.physicsRuntime.diagnostics;
    assert.equal(report.sg02Bodies, 1);
    assert.equal(report.sg02DynamicBodies, 1);
    assert.equal(report.colliders, nativeColliderCount);
    assert.equal(report.ccdBodies, 1);
    assert.equal(colliders.mock.callCount(), 1);
    assert.equal(ccd.mock.callCount(), 1);
    assert.ok(Object.keys(report).includes('colliders') && Object.keys(report).includes('ccdBodies'));

    actor.flags.boosting = false;
    sim.step(DT);
    assert.equal(colliders.mock.callCount(), 1, 'the next tick also skips detailed diagnostics');
    assert.equal(ccd.mock.callCount(), 1);
    assert.equal(report.ccdBodies, 0, 'the retained report reads the current CCD gate');

    assert.equal(owner.step(0), retained, 'the default step still returns the retained full report');
    assert.equal(full.mock.callCount(), 1);
    assert.equal(retained.colliders, nativeColliderCount);
    assert.equal(retained.ccdBodies, 0);

    // There is one backend. Teardown is the actual end of this report's lifetime.
    facade._disableSg02DynamicAuthority();
    assert.equal(report.colliders, 0);
    assert.equal(report.ccdBodies, 0);
  } finally {
    facade._disableSg02DynamicAuthority();
    sim.dispose();
  }
});

test('layered SG-02 sync skips per-body recovery lookups while there are no pending rebuilds', async (t) => {
  const owner = await createSg02DynamicBodyOwner({ fixedDt: DT, publishTelemetry: false });
  const player = ship(1, true);
  const wing = ship(2);
  try {
    owner.syncFromEntityLayers([], [player, wing], 1);
    const handles = [player, wing].map(entity => owner.records.get(entity.id).body.handle);
    const pending = t.mock.method(owner._pendingNativeRebuilds, 'get');

    owner.syncFromEntityLayers([], [player, wing], 1);
    assert.equal(pending.mock.callCount(), 0, 'bound dynamics have no backoff receipt to look up');
    assert.deepEqual([player, wing].map(entity => owner.records.get(entity.id).body.handle), handles);
    owner.step(DT, 1);
    assert.ok(player.pos.x > 80 && wing.pos.x > 160, 'both retained native bodies still advance');
  } finally {
    owner.dispose();
  }
});

test('lightweight SG-02 reports use the last completed publication without rescanning bodies', async (t) => {
  const owner = await createSg02DynamicBodyOwner({ publishTelemetry: false, fixedDt: DT });
  const records = owner.records;
  try {
    const bodies = Array.from({ length: 5 }, (_, i) => ({
      ...ship(i + 1),
      type: 'asteroid', data: {}, activity: { simTier: SIM_TIER.S3_DORMANT },
    }));
    owner.syncFromEntities(bodies);
    for (const body of bodies) owner.records.get(body.id).body.sleep();
    const options = { detailedDiagnostics: false };
    const iterators = t.mock.method(owner.dynamicRecords, Symbol.iterator);
    const activeReadback = t.mock.method(owner.world.islands, 'forEachActiveRigidBodyHandle');
    const stepFixed = owner._stepFixed.bind(owner);
    let iteratorsAtPublish;
    let afterPublish = () => {};
    t.mock.method(owner, '_stepFixed', (...args) => {
      const published = stepFixed(...args);
      iteratorsAtPublish = iterators.mock.callCount();
      afterPublish();
      return published;
    });

    assert.equal(owner.step(DT, 0, options).dynamicSleeping, 5);
    assert.equal(iterators.mock.callCount(), iteratorsAtPublish, 'the ordinary report skips a roster walk');
    assert.equal(activeReadback.mock.callCount(), 0, 'initial publish covers all bodies');

    const firstNative = owner.records.get(bodies[0].id).body;
    let substeps = 0;
    afterPublish = () => {
      if (++substeps === 1) {
        assert.equal(firstNative.isSleeping(), true);
        assert.ok(queuePhysicsImpulse(bodies[0], { x: 77, z: 0 }));
      }
    };
    const caughtUp = owner.step(2 * DT, 1, options);
    assert.equal(substeps, 2);
    assert.equal(activeReadback.mock.callCount(), 2, 'each solve with omitted sleepers collects native wakes once');
    assert.equal(firstNative.isSleeping(), false, 'the next native substep wakes the body');
    assert.equal(caughtUp.dynamicSleeping, 4, 'only the final substep supplies the report');
    assert.equal(iterators.mock.callCount(), iteratorsAtPublish);

    bodies[0].physicsSleeping = true;
    assert.equal(owner.step(0, 2, options).dynamicSleeping, 5, 'zero substeps read the current mirrors');
    bodies[0].physicsSleeping = false;
    assert.equal(owner.diagnostics().dynamicSleeping, 4, 'standalone diagnostics read the current mirrors');

    afterPublish = () => {
      owner.records = new Map(records);
      bodies[0].physicsSleeping = true;
    };
    assert.equal(owner.step(DT, 3, options).dynamicSleeping, 5, 'an invalidated owner reads the current mirrors');
    assert.equal(iterators.mock.callCount(), iteratorsAtPublish + 1, 'invalidation takes the direct fallback');
  } finally {
    owner.records = records;
    owner.dispose();
  }
});

test('pre-step angular sampling removes duplicate Rapier getter work', async () => {
  const owner = await createSg02DynamicBodyOwner({ publishTelemetry: false, fixedDt: DT });
  try {
    const actor = ship(1);
    owner.syncFromEntities([actor]);
    owner.step(DT);

    const rec = owner.records.get(actor.id);
    assert.ok(rec, 'dynamic record should exist');
    const nativeAngvel = rec.body.angvel.bind(rec.body);
    let reads = 0;
    rec.body.angvel = (...args) => {
      reads++;
      return nativeAngvel(...args);
    };
    let commandReads = 0, solverReads = 0, rowReads = 0;
    const io = owner._batchIO;
    owner._batchIO = {
      ...io,
      readRow(world, handles, row, data, mask) {
        if (handles[row] === rec.body.handle) rowReads++;
        if (handles[row] === rec.body.handle && (mask & BODY_ANGVEL)) {
          if (data === owner._bodyTable.pred) commandReads++;
          else solverReads++;
        }
        io.readRow(world, handles, row, data, mask);
      },
    };

    for (let tick = 0; tick < 8; tick++) {
      writePhysicsControl(actor, {
        mode: 'assisted',
        force: { x: 8, z: 0 },
        torque: { y: 3 },
        maxSpeed: 120,
      });
      if (tick % 2 === 0) queuePhysicsTorqueImpulse(actor, { y: 12 });
      owner.syncFromEntities([actor]);
      owner.step(DT, tick);
    }

    // The command and post-solve reads now cross the raw boundary, never the class getter.
    // The queued impulse and expected kinematics capture consume the retained pre-step sample.
    assert.equal(reads, 0);
    assert.equal(commandReads, 8);
    assert.equal(solverReads, 8);
    assert.equal(rowReads, 16, 'one input and one output row per ordinary steering tick');
  } finally {
    owner.dispose();
  }
});

test('impulse prediction reuses native evidence until a live observer can intervene', async () => {
  const owner = await createSg02DynamicBodyOwner({ publishTelemetry: false, fixedDt: DT });
  const actor = ship(1);
  const state = { entities: new Map([[actor.id, actor]]), playerId: 2, tick: 1 };
  bindStuntEvidence(state);
  try {
    owner.syncFromEntities([actor]);
    owner.step(DT);
    const rec = owner.records.get(actor.id), io = owner._batchIO;
    let predictionReads = 0;
    owner._batchIO = { ...io, readRow(world, handles, row, data, mask) {
      if (data === owner._bodyTable.pred && (mask & BODY_LINVEL)) predictionReads++;
      io.readRow(world, handles, row, data, mask);
    } };
    registerStuntImpulseObserver(state, () => assert.fail('a ship is not a projectile'), 'projectile');
    const push = () => queuePhysicsImpulse(actor, { x: 24, z: 0 }, { tick: state.tick });
    const initial = rec.body.linvel().x;
    push();
    push();
    owner.step(DT);
    assert.ok(rec.expected.vx > initial);
    assert.equal(predictionReads, 0);

    state.tick++;
    const stop = registerStuntImpulseObserver(state, () => {
      stop();
      rec.body.setLinvel({ x: 29, y: 0, z: 0 }, true);
    });
    push();
    owner.step(DT);
    assert.equal(predictionReads, 1);
    assert.equal(rec.expected.vx, 29);
  } finally {
    unbindStuntEvidence(state);
    owner.dispose();
  }
});

test('zero yaw commands skip the native torque write without changing sleep or thrust', async () => {
  const owner = await createSg02DynamicBodyOwner({ publishTelemetry: false, fixedDt: DT });
  try {
    const actor = ship(1);
    owner.syncFromEntityLayers([], [actor], 1);
    const body = owner.records.get(actor.id).body;
    body.sleep();
    assert.equal(body.isSleeping(), true);
    const io = owner._batchIO;
    const yawWrites = [];
    owner._batchIO = {
      ...io,
      addYawTorque(world, handle, y) {
        yawWrites.push(y);
        io.addYawTorque(world, handle, y);
      },
    };

    const step = (tick, thrust, yaw) => {
      writePhysicsControl(actor, {
        mode: 'assisted', force: { x: thrust, z: 0 }, torque: { y: yaw }, maxSpeed: 120,
      });
      owner.syncFromEntityLayers([], [actor], 1);
      owner.step(DT, tick, { detailedDiagnostics: false });
    };
    step(0, 0, 0);
    assert.equal(body.isSleeping(), true, 'neutral control still leaves a sleeper asleep');
    step(1, 36, 0);
    assert.equal(body.isSleeping(), false, 'nonzero force still wakes the body');
    assert.ok(actor.vel.x > 0, 'the wake integrates the thrust');
    step(2, 36, 6);
    assert.equal(yawWrites.length, 1, 'the native owner receives the actual turn only');
    assert.notEqual(yawWrites[0], 0);
  } finally {
    owner.dispose();
  }
});

test('unheld floor bodies need just one pre-solve sleep read and still wake on an impulse', async () => {
  const owner = await createSg02DynamicBodyOwner({ publishTelemetry: false, fixedDt: DT });
  try {
    owner.setFloorLaw({ ...FOUNDRY_FLOOR_LAW, at: { x: 0, z: 0 }, halfX: 2600, halfZ: 2000 });
    const bodies = Array.from({ length: 3 }, (_, i) => {
      const body = ship(i + 1);
      body.type = 'asteroid';
      body.data = {};
      return body;
    });
    owner.syncFromEntityLayers([], bodies, 1);
    const native = bodies.map(body => owner.records.get(body.id).body);
    native[1].sleep();
    native[2].sleep();
    const reads = [0, 0, 0];
    native.forEach((body, i) => {
      const isSleeping = body.isSleeping.bind(body);
      body.isSleeping = () => {
        reads[i]++;
        return isSleeping();
      };
    });
    const step = (tick) => {
      owner.syncFromEntityLayers([], bodies, 1);
      owner.step(DT, tick, { detailedDiagnostics: false });
    };

    step(0);
    assert.deepEqual(reads, [2, 2, 2], 'a settled body still samples sleep after the solve');
    assert.deepEqual(bodies.map(body => body.physicsSleeping), [false, true, true]);

    queuePhysicsImpulse(bodies[1], { x: 77, z: 0 });
    step(1);
    // 62d72683b1 publishes island (sleep) state only on transitions: the commanded sleeper
    // transitions awake at the impulse, so it samples once — no post-solve re-read.
    assert.deepEqual(reads, [4, 3, 2], 'only the moving body and the commanded sleeper sample the next solve');
    assert.deepEqual(bodies.map(body => body.physicsSleeping), [false, false, true]);
    assert.ok(bodies[1].vel.x > 0);
  } finally {
    owner.dispose();
  }
});

test('quantized native snapshots retain the completed pose across later entity writes', async () => {
  const quantum = 0.25;
  const owner = await createSg02DynamicBodyOwner({
    publishTelemetry: false, fixedDt: DT, quantum, frameOrigin: { x: 8192, z: -4096 },
  });
  try {
    const actor = ship(1);
    owner.syncFromEntities([actor]);
    owner.step(DT, 1, { detailedDiagnostics: false });

    const round = value => Math.round(value / quantum) * quantum;
    const expected = {
      id: actor.id, x: round(actor.pos.x), z: round(actor.pos.z), yaw: round(actor.rot),
      vx: round(actor.vel.x), vz: round(actor.vel.z), wy: round(actor.angVel), revision: 0,
    };
    actor.pos.x += 128;
    actor.pos.z -= 64;
    actor.vel.x = 15;
    actor.vel.z = -4;
    actor.rot = 1;
    actor.angVel = 2;

    assert.deepEqual(owner.quantizedSnapshot(), [expected]);
    assert.deepEqual({ ...owner.records.get(actor.id).snapshot }, expected);
    const [copy] = owner.quantizedSnapshot();
    copy.x = 0;
    assert.deepEqual(owner.quantizedSnapshot(), [expected]);

    actor.flags.noInterp = true;
    owner.syncFromEntities([actor]);
    assert.deepEqual(owner.quantizedSnapshot(), [{
      id: actor.id, x: round(actor.pos.x), z: round(actor.pos.z), yaw: 1,
      vx: 15, vz: -4, wy: 2, revision: 0,
    }]);
  } finally {
    owner.dispose();
  }
});

test('pre-step angular cache preserves control and torque snapshots', async () => {
  const [optimized, fallback] = await Promise.all([
    createSg02DynamicBodyOwner({ publishTelemetry: false, fixedDt: DT }),
    createSg02DynamicBodyOwner({ publishTelemetry: false, fixedDt: DT }),
  ]);
  try {
    const actors = [ship(1), ship(1)];
    optimized.syncFromEntities([actors[0]]);
    fallback.syncFromEntities([actors[1]]);
    fallback._batchIO = {
      ...fallback._batchIO,
      addPlaneForce(world, handle, x, z) { world.getRigidBody(handle).addForce({ x, y: 0, z }, true); },
      addYawTorque(world, handle, y) { world.getRigidBody(handle).addTorque({ x: 0, y, z: 0 }, true); },
    };
    const capture = fallback._captureExpectedKinematics.bind(fallback);
    fallback._captureExpectedKinematics = rec => {
      // Force the old native-read path for the reference owner while leaving all solver and
      // structural-give behavior identical.
      rec._preStepAngularCaptureOpen = false;
      return capture(rec);
    };

    for (let tick = 0; tick < 40; tick++) {
      const control = {
        mode: 'assisted',
        force: { x: tick < 20 ? 8 : -4, z: 2 },
        torque: { y: tick % 3 === 0 ? 5 : -2 },
        maxSpeed: 120,
      };
      writePhysicsControl(actors[0], control);
      writePhysicsControl(actors[1], control);
      if (tick % 5 === 1) {
        for (const actor of actors) queuePhysicsImpulse(actor, { x: 1.25, z: -0.5 });
      }
      if (tick % 4 === 0) {
        queuePhysicsTorqueImpulse(actors[0], { y: 20 });
        queuePhysicsTorqueImpulse(actors[1], { y: 20 });
      }
      optimized.syncFromEntities([actors[0]]);
      fallback.syncFromEntities([actors[1]]);
      optimized.step(DT, tick);
      fallback.step(DT, tick);
      assert.deepEqual(
        optimized.quantizedSnapshot(),
        fallback.quantizedSnapshot(),
        `optimized and fallback native snapshots diverged at tick ${tick}`,
      );
    }
  } finally {
    optimized.dispose();
    fallback.dispose();
  }
});

test('pre-step angular cache matches native f32 across fractional impulses and saucer halt', async () => {
  const [optimized, fallback] = await Promise.all([
    createSg02DynamicBodyOwner({ publishTelemetry: false, fixedDt: DT }),
    createSg02DynamicBodyOwner({ publishTelemetry: false, fixedDt: DT }),
  ]);
  try {
    const optimizedRegular = ship(1);
    const optimizedSaucer = ship(2, true);
    const fallbackRegular = ship(1);
    const fallbackSaucer = ship(2, true);
    for (const actor of [optimizedRegular, fallbackRegular]) {
      actor.angVel = 0.123456789;
    }
    for (const actor of [optimizedSaucer, fallbackSaucer]) {
      actor.data.defId = 'ship_saucer';
      actor.angVel = -0.7654321987654321;
    }
    optimized.syncFromEntities([optimizedRegular, optimizedSaucer]);
    fallback.syncFromEntities([fallbackRegular, fallbackSaucer]);

    const optimizedExpected = new Map();
    const fallbackExpected = new Map();
    const optimizedSaucerPreStep = [];
    const optimizedCapture = optimized._captureExpectedKinematics.bind(optimized);
    optimized._captureExpectedKinematics = rec => {
      if (rec.entity.id === 2) optimizedSaucerPreStep.push(rec._preStepAngvelY);
      optimizedCapture(rec);
      optimizedExpected.set(rec.entity.id, expectedRow(rec));
    };
    const fallbackCapture = fallback._captureExpectedKinematics.bind(fallback);
    fallback._captureExpectedKinematics = rec => {
      // Force the old native getter path for the reference owner. The body is real Rapier in
      // both owners; only the retained pre-step scalar is disabled here.
      rec._preStepAngularCaptureOpen = false;
      fallbackCapture(rec);
      fallbackExpected.set(rec.entity.id, expectedRow(rec));
    };

    for (let tick = 0; tick < 6; tick++) {
      const control = {
        mode: 'assisted',
        force: { x: 3.25, z: -1.75 },
        torque: { y: tick % 2 ? -2.375 : 4.625 },
        maxSpeed: 120,
      };
      writePhysicsControl(optimizedRegular, control);
      writePhysicsControl(fallbackRegular, control);
      writePhysicsControl(optimizedSaucer, control);
      writePhysicsControl(fallbackSaucer, control);
      // These values are deliberately not exactly representable as f32 and are applied in one
      // command so the second/third write must continue from Rapier's quantized prior value.
      const impulses = [0.123456789, -0.987654321, 1.23456789];
      for (const y of impulses) {
        queuePhysicsTorqueImpulse(optimizedRegular, { y });
        queuePhysicsTorqueImpulse(fallbackRegular, { y });
        queuePhysicsTorqueImpulse(optimizedSaucer, { y });
        queuePhysicsTorqueImpulse(fallbackSaucer, { y });
      }
      assert.equal(queueSaucerVelocity(
        optimizedSaucer,
        { x: 173.125 + tick * 0.25, z: -81.875 },
        { tick, haltYaw: true },
      ), true);
      assert.equal(queueSaucerVelocity(
        fallbackSaucer,
        { x: 173.125 + tick * 0.25, z: -81.875 },
        { tick, haltYaw: true },
      ), true);
      optimized.syncFromEntities([optimizedRegular, optimizedSaucer]);
      fallback.syncFromEntities([fallbackRegular, fallbackSaucer]);
      optimized.step(DT, tick);
      fallback.step(DT, tick);

      assert.deepEqual(
        optimizedExpected,
        fallbackExpected,
        `optimized and native-read expected kinematics diverged at tick ${tick}`,
      );
      assert.equal(optimizedSaucerPreStep[tick], 0, 'saucer haltYaw must clear cached angular rate');
    }
  } finally {
    optimized.dispose();
    fallback.dispose();
  }
});

test('sleeping skip closes pre-step angular cache before out-of-phase native writes', async () => {
  const owner = await createSg02DynamicBodyOwner({ publishTelemetry: false, fixedDt: DT });
  try {
    const actor = ship(3);
    actor.vel = { x: 0, z: 0 };
    actor.activity = { simTier: 'S2_ABSTRACT' };
    owner.syncFromEntities([actor]);
    const rec = owner.records.get(actor.id);
    assert.ok(rec, 'sleep-eligible dynamic record should exist');

    let sleptAt = -1;
    for (let tick = 0; tick < 180; tick++) {
      owner.step(DT, tick);
      if (rec.body.isSleeping() === true) {
        sleptAt = tick;
        break;
      }
    }
    assert.ok(sleptAt >= 0, 'real Rapier body should enter the eligible sleeping island');

    // This commandless turn takes both sleeping skips and therefore must close the pre-step
    // cache before any public/native writes can occur between owner turns.
    owner.step(DT, sleptAt + 1);
    assert.equal(rec._postStepSleepSkip, true);
    assert.equal(rec._preStepAngularCaptureOpen, false);
    assert.equal(rec._preStepAngularValid, false);

    // The first out-of-phase torque call would populate a still-open cache in the old lifecycle.
    // A native write then changes the body before the second call; the second call must reread
    // that native value rather than use the stale first-call sample.
    assert.equal(owner.applyTorqueImpulse({
      entityId: actor.id,
      impulse: { y: 0.314159265 },
    }), true);
    const externalY = 0.2718281828;
    rec.body.setAngvel({ x: 0, y: externalY, z: 0 }, true);
    const nativeY = rec.body.angvel().y;
    const secondImpulse = 0.111111113;
    assert.equal(owner.applyTorqueImpulse({
      entityId: actor.id,
      impulse: { y: secondImpulse },
    }), true);
    assert.equal(
      rec.body.angvel().y,
      Math.fround(nativeY - secondImpulse / rec.effectiveInertiaY),
      'out-of-phase torque must continue from the external native write',
    );
  } finally {
    owner.dispose();
  }
});

test('expected-yaw mirror matches native f32 across torque and direct body continuations', async () => {
  const [optimized, fallback] = await Promise.all([
    createSg02DynamicBodyOwner({ publishTelemetry: false, fixedDt: DT }),
    createSg02DynamicBodyOwner({ publishTelemetry: false, fixedDt: DT }),
  ]);
  try {
    const optimizedActors = [ship(1), ship(2)];
    const fallbackActors = optimizedActors.map(cloneEntity);
    optimized.syncFromEntities(optimizedActors);
    fallback.syncFromEntities(fallbackActors);
    const optimizedRows = installExpectedCaptureProbe(optimized);
    const fallbackRows = installExpectedCaptureProbe(fallback, { forceNativeYaw: true });
    for (let tick = 0; tick < 30; tick++) {
      const control = {
        mode: 'assisted',
        force: { x: tick % 5 === 0 ? 7.25 : -2.5, z: 1.125 },
        torque: { y: tick % 4 === 0 ? 3.75 : -1.625 },
        maxSpeed: 120,
      };
      writePhysicsControl(optimizedActors[0], control);
      writePhysicsControl(fallbackActors[0], control);
      if (tick % 3 === 0) {
        queuePhysicsTorqueImpulse(optimizedActors[0], { y: 0.123456789 });
        queuePhysicsTorqueImpulse(fallbackActors[0], { y: 0.123456789 });
      }
      // A continuation is an owner-side direct pose write. It must invalidate the mirror for
      // that body, then recapture from Rapier's f32 quaternion rather than stale kin.yaw.
      if (tick % 5 === 0) {
        const continuation = {
          velocity: { x: 31.375 + tick * 0.125, z: -9.625 },
          yaw: -1.23456789 + tick * 0.03125,
          tick,
        };
        assert.equal(queueProjectileContinuation(optimizedActors[1], continuation), true);
        assert.equal(queueProjectileContinuation(fallbackActors[1], continuation), true);
      }
      optimized.syncFromEntities(optimizedActors);
      fallback.syncFromEntities(fallbackActors);
      optimized.step(DT, tick);
      fallback.step(DT, tick);

      for (const id of [1, 2]) {
        const expected = optimizedRows.get(id);
        const reference = fallbackRows.get(id);
        assert.ok(expected && reference, `both arms must capture expected row ${id}`);
        for (const key of ['x', 'z', 'vx', 'vz', 'wy']) {
          assert.ok(Math.abs(expected[key] - reference[key]) < 1e-12,
            `expected ${key} diverged for ${id} at tick ${tick}`);
        }
        assert.ok(Math.abs(angleDelta(expected.yaw, reference.yaw)) < 1e-12,
          `expected yaw diverged for ${id} at tick ${tick}`);
      }
      assert.deepEqual(
        optimized.quantizedSnapshot(),
        fallback.quantizedSnapshot(),
        `optimized and native-read snapshots diverged at tick ${tick}`,
      );
    }

    assert.equal(optimizedRows.get(1).mirrored, true);
    assert.equal(fallbackRows.get(1).mirrored, false);
  } finally {
    optimized.dispose();
    fallback.dispose();
  }
});

test('sleeping expected-yaw cache falls back after an external native rotation', async () => {
  const owner = await createSg02DynamicBodyOwner({ publishTelemetry: false, fixedDt: DT });
  try {
    const actor = ship(7);
    actor.vel = { x: 0, z: 0 };
    actor.activity = { simTier: 'S2_ABSTRACT' };
    owner.syncFromEntities([actor]);
    const rec = owner.records.get(actor.id);
    assert.ok(rec, 'sleep-eligible body should be present');

    let sleptAt = -1;
    for (let tick = 0; tick < 180; tick++) {
      owner.step(DT, tick);
      if (rec.body.isSleeping() === true) {
        sleptAt = tick;
        break;
      }
    }
    assert.ok(sleptAt >= 0, 'real Rapier body should enter the eligible sleeping island');
    owner.step(DT, sleptAt + 1);
    assert.equal(rec._postStepSleepSkip, true, 'the preceding tick must take the sleeping skip');
    assertYawCacheInvalid(rec, 'sleep skip');

    const externalYaw = 1.23456789;
    rec.body.setRotation(quatForYaw(externalYaw), false);
    assert.equal(rec.body.isSleeping(), true, 'the test write must remain outside the owner turn');
    rec.body.wakeUp();
    actor.physicsSleeping = false;
    writePhysicsControl(actor, {
      mode: 'assisted',
      force: { x: 0, z: 0 },
      torque: { y: 0 },
      maxSpeed: 120,
    });
    owner.syncFromEntities([actor]);
    let expected;
    const nativeCapture = owner._captureExpectedKinematics.bind(owner);
    owner._captureExpectedKinematics = bodyRecord => {
      nativeCapture(bodyRecord);
      expected = expectedRow(bodyRecord);
    };
    owner.step(DT, sleptAt + 2);
    assert.ok(expected, 'woken body must run expected-kinematics capture');
    assert.ok(Math.abs(angleDelta(expected.yaw, externalYaw)) < 1e-7,
      `expected yaw must use the external native pose (${expected.yaw} vs ${externalYaw})`);
  } finally {
    owner.dispose();
  }
});

test('rebind and native snapshot adoption invalidate expected-yaw cache state', async () => {
  const owner = await createSg02DynamicBodyOwner({ publishTelemetry: false, fixedDt: DT });
  try {
    const actor = ship(8);
    actor.rot = 0.73;
    owner.syncFromEntities([actor]);
    owner.step(DT, 0);
    const rec = owner.records.get(actor.id);
    assert.ok(rec, 'record should exist before rebind');

    const replacement = cloneEntity(actor);
    assert.equal(owner.rebindEntity(replacement), true, 'same-state restored entity should rebind');
    assertYawCacheInvalid(owner.records.get(actor.id), 'entity rebind');

    const payload = JSON.parse(JSON.stringify(owner.exportBodyRecords()));
    assert.ok(payload, 'real Rapier owner should export body records');
    owner.rebuildWorldFromEntities([replacement], { bodyRecords: payload, bodyRecordsTick: 0,
      entityIdRemap: new Map([[String(actor.id), actor.id]]) });
    const restored = owner.records.get(actor.id);
    assert.ok(restored, 'the body-record rebuild should retain the dynamic record');
    assertYawCacheInvalid(restored, 'body-record rebuild');
  } finally {
    owner.dispose();
  }
});

test('physics telemetry shares unchanged immutable value parts across fresh ticks', () => {
  const entity = {};
  const first = writePhysicsTelemetry(entity, {
    tick: 10,
    bodyHandle: 4,
    dynamic: true,
    force: { x: 1, y: 0, z: 2 },
    torque: { x: 0, y: 3, z: 0 },
    linearAcceleration: { x: 0.5, y: 0, z: -0.25 },
    authority: { forward: 0.9, reverse: 0.8, strafe: 0.7, yaw: 0.6 },
    mode: 'assisted',
  });
  const second = writePhysicsTelemetry(entity, {
    tick: 11,
    bodyHandle: 4,
    dynamic: true,
    force: { x: 1, y: 0, z: 2 },
    torque: { x: 0, y: 3, z: 0 },
    linearAcceleration: { x: 0.5, y: 0, z: -0.25 },
    authority: { forward: 0.9, reverse: 0.8, strafe: 0.7, yaw: 0.6 },
    mode: 'assisted',
  });

  assert.notEqual(second, first, 'fresh tick must publish a fresh outer snapshot');
  for (const key of ['force', 'torque', 'linearAcceleration', 'authority']) {
    assert.equal(second[key], first[key], `${key} should be structurally shared when unchanged`);
    assert.equal(Object.isFrozen(second[key]), true, `${key} must remain immutable`);
  }
  assert.equal(Object.isFrozen(first), true);
  assert.equal(Object.isFrozen(second), true);
  assert.equal(readPhysicsTelemetry(entity), second);

  const third = writePhysicsTelemetry(entity, {
    tick: 12,
    bodyHandle: 4,
    dynamic: true,
    force: { x: 7, y: 0, z: 2 },
    torque: { x: 0, y: 3, z: 0 },
    linearAcceleration: { x: 0.5, y: 0, z: -0.25 },
    authority: { forward: 0.9, reverse: 0.8, strafe: 0.7, yaw: 0.4 },
    mode: 'assisted',
  });
  assert.notEqual(third.force, second.force, 'changed force must receive a new immutable value');
  assert.notEqual(third.authority, second.authority, 'changed authority must receive a new immutable value');
  assert.equal(third.torque, second.torque);
  assert.equal(third.linearAcceleration, second.linearAcceleration);
  assert.equal(first.force.x, 1, 'older snapshots must remain unchanged');
  assert.equal(second.authority.yaw, 0.6, 'older authority snapshots must remain unchanged');

  clearPhysicsAuthority(entity);
  const afterClear = writePhysicsTelemetry(entity, {
    tick: 13,
    force: { x: 7, y: 0, z: 2 },
    torque: { x: 0, y: 3, z: 0 },
    linearAcceleration: { x: 0.5, y: 0, z: -0.25 },
    authority: { forward: 0.9, reverse: 0.8, strafe: 0.7, yaw: 0.4 },
  });
  assert.notEqual(afterClear.force, third.force, 'clear must drop the sharing history');
  assert.equal(readPhysicsTelemetry(entity), afterClear);
  clearPhysicsAuthority(entity);
});

test('captured telemetry preserves completed values and publication identity across unread ticks', () => {
  const entity = {};
  const input = { tick: 10, force: { x: 1, y: 0, z: 2 }, authority: { forward: 0.75 } };
  capturePhysicsTelemetry(entity, input);
  input.force.x = 9;
  input.authority.forward = 0.5;
  const first = readPhysicsTelemetry(entity);
  assert.equal(first.force.x, 1);
  assert.equal(first.authority.forward, 0.75);
  assert.equal(readPhysicsTelemetry(entity), first);

  input.tick = 11;
  capturePhysicsTelemetry(entity, input);
  input.tick = 12;
  input.force.x = 1;
  input.authority.forward = 0.75;
  capturePhysicsTelemetry(entity, input);
  const last = readPhysicsTelemetry(entity);
  assert.equal(last.tick, 12);
  assert.notEqual(last.force, first.force, 'an unread change still breaks consecutive sharing');
  assert.notEqual(last.authority, first.authority);
  assert.equal(last.torque, first.torque);
  assert.deepEqual(last.force, first.force);
  assert.deepEqual(last.authority, first.authority);
  assert.equal(first.tick, 10);
  for (const value of [first, last, last.force, last.authority]) assert.ok(Object.isFrozen(value));

  capturePhysicsTelemetry(entity, { tick: 13 });
  clearPhysicsAuthority(entity);
  assert.equal(readPhysicsTelemetry(entity), null);
});
