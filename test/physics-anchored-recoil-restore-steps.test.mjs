import assert from 'node:assert/strict';
import test from 'node:test';
import { createSg02DynamicBodyOwner } from '../src/core/sg02DynamicBodyOwner.js';
import { physics } from '../src/core/physics.js';
import { createGameState } from '../src/core/gameState.js';
import { createBus } from '../src/core/eventBus.js';
import { queuePhysicsImpulse } from '../src/core/physicsAuthority.js';

const DT = 1 / 60;
function station(id, x = 500) {
  return { id, type: 'station', alive: true, radius: 34, mass: 1e6,
    pos: { x, y: 0, z: -200 }, vel: { x: 0, y: 0, z: 0 }, rot: 0, angVel: 0,
    collides: true, homeSectorId: 'sector_alpha', data: { stationId: 'station_alpha' },
    physicsBody: { schemaVersion: 1, radius: 34, mass: 1e6, inertiaY: 1e6,
      dynamic: false, shape: 'ball', revision: 0 } };
}
async function rig(entity) {
  const state = createGameState(91);
  state.mode = 'flight'; state.entityList = [entity]; state.entities = new Map([[entity.id, entity]]);
  const system = Object.create(physics);
  system.init({ state, bus: createBus(), helpers: {} });
  system._sg02 = await createSg02DynamicBodyOwner({ publishTelemetry: false });
  system._sg02.syncFromEntities([entity]);
  return { state, system, owner: system._sg02 };
}
function complete(system, mode, options = {}) {
  if (mode === 'sync') system.completeRestore(options);
  else {
    const steps = [...system.completeRestoreSteps(options)];
    assert.ok(steps.includes('native-rebuild-staged'), 'exercise the stepped native boundary');
  }
}
async function payloadFor(source, entity) {
  queuePhysicsImpulse(entity, { x: 8e6, z: 0 });
  for (let i = 0; i < 12; i++) source.owner.step(DT);
  const payload = source.system.serialize();
  assert.equal(payload.anchoredRecoil.length, 1);
  return payload;
}

function stageScalarRestore(system) {
  system.deserialize(null, { deferNative: true });
  const restore = system.completeRestoreSteps();
  let step;
  do {
    step = restore.next();
    assert.equal(step.done, false, 'reach the real staged Rapier rebuild');
  } while (step.value !== 'native-rebuild-staged');
  return restore;
}

test('backend preparation and live updates leave the staged scalar restore in charge', async () => {
  const { state, system, owner } = await rig(station(9));
  const restore = stageScalarRestore(system);
  try {
    const world = owner.world;
    const ready = await system.prepareBackend(state);
    system.update(DT, state);
    const worldWhileStaged = owner.world;
    for (const step of restore) assert.ok(step.startsWith('native-'));
    assert.equal(ready, false);
    assert.equal(worldWhileStaged, world);
    assert.notEqual(owner.world, world);
    assert.deepEqual(state.physicsRuntime.nativeRestore, { mode: 'scalar', exact: false, reason: 'legacy_missing' });
    assert.equal(await system.prepareBackend(state), true);
  } finally { restore.return(); owner.dispose(); }
});

test('a superseded staged restore closes without releasing a newer restore', async () => {
  const { system, owner } = await rig(station(9));
  const stale = stageScalarRestore(system);
  const current = stageScalarRestore(system);
  try {
    const world = owner.world;
    assert.deepEqual(stale.next(), { value: 'superseded', done: true });
    system.completeRestore();
    assert.equal(owner.world, world);
    for (const step of current) assert.ok(step.startsWith('native-'));
    assert.notEqual(owner.world, world);
  } finally { stale.return(); current.return(); owner.dispose(); }
});

test('reset preparation replaces a staged restore and leaves the replacement ready', async () => {
  const { state, system, owner } = await rig(station(9));
  const restore = stageScalarRestore(system);
  try {
    assert.equal(await system.prepareBackend(state, { reset: true }), true);
    const replacement = system._sg02;
    assert.notEqual(replacement, owner);
    const world = replacement.world;
    assert.deepEqual(restore.next(), { value: 'superseded', done: true });
    assert.equal(replacement.world, world);
    assert.equal(system.canStepAuthoritativeWorld(state), true);
  } finally { restore.return(); system._sg02?.dispose(); }
});

test('a new game cancels an interrupted restore before scene preparation', async () => {
  const { system, owner } = await rig(station(9));
  const restore = stageScalarRestore(system);
  try {
    const world = owner.world;
    system.bus.emit('game:newGame');
    assert.deepEqual(restore.next(), { value: 'superseded', done: true });
    assert.equal(owner.world, world);
  } finally { restore.return(); owner.dispose(); }
});

for (const mode of ['sync', 'stepped']) {
  for (const native of [true, false]) {
    test(`${mode} restore consumes recoil before ${native ? 'the body-record rebuild' : 'scalar fallback'} and can repeat`, async () => {
      const original = station(1), source = await rig(original), regenerated = station(9), target = await rig(regenerated);
      try {
        const payload = await payloadFor(source, original);
        const row = payload.anchoredRecoil[0];
        for (let attempt = 0; attempt < 2; attempt++) {
          const fresh = station(9);
          target.state.entityList = [fresh]; target.state.entities = new Map([[fresh.id, fresh]]);
          target.system.deserialize(structuredClone(payload), { deferNative: true });
          complete(target.system, mode, { entityIdRemap: new Map([['1', 9]]),
            ...(native ? {} : { pendingBodyRefs: ['force-scalar-fallback'] }) });
          assert.deepEqual(target.state.physicsRuntime.nativeRestore,
            native ? { mode: 'body-records', exact: true, reason: null }
              : { mode: 'scalar', exact: false, reason: 'unresolved_semantic_bodies' });
          assert.deepEqual(fresh.physicsBody.anchorRecoil, { rest: { x: 500, z: -200 },
            x: row.x, z: row.z, vx: row.vx, vz: row.vz, settled: false });
          assert.equal(fresh.pos.x, row.pose.x); assert.equal(fresh.pos.z, row.pose.z);
          assert.equal(target.system._pendingAnchoredRecoil, null);
          assert.equal(target.system._pendingSg02Snapshot, null);
          assert.equal(target.system._nativeRestorePending, false);
          assert.equal(target.owner.records.get(9).body.isKinematic(), true);
          for (let i = 0; i < 600; i++) target.owner.step(DT);
          assert.equal(fresh.physicsBody.anchorRecoil.settled, true);
          assert.equal(fresh.pos.x, 500); assert.equal(fresh.pos.z, -200);
        }
      } finally { source.owner.dispose(); target.owner.dispose(); }
    });
  }
  test(`${mode} failed rebuild consumes recoil once, then cancellation and a newer restore discard it`, async () => {
    const original = station(1), source = await rig(original), regenerated = station(9), target = await rig(regenerated);
    const rebuild = target.owner.rebuildWorldFromEntities, rebuildSteps = target.owner.rebuildWorldFromEntitiesSteps;
    try {
      const payload = await payloadFor(source, original);
      target.system.deserialize(structuredClone(payload), { deferNative: true });
      const boom = () => {
        assert.ok(regenerated.physicsBody.anchorRecoil, 'recoil must be present before the native rebuild');
        assert.equal(target.system._pendingAnchoredRecoil, null, 'consume before a throwing native boundary');
        throw new Error('injected native failure');
      };
      target.owner.rebuildWorldFromEntities = boom;
      target.owner.rebuildWorldFromEntitiesSteps = boom;
      assert.throws(() => complete(target.system, mode), /injected native failure/);
      target.system.cancelRestore();
      assert.equal(target.system._pendingAnchoredRecoil, null);
      target.owner.rebuildWorldFromEntities = rebuild; target.owner.rebuildWorldFromEntitiesSteps = rebuildSteps;
      const newer = station(11, 900);
      target.state.entityList = [newer]; target.state.entities = new Map([[newer.id, newer]]);
      target.system.deserialize(null, { deferNative: true });
      complete(target.system, mode);
      assert.equal(newer.physicsBody.anchorRecoil, undefined);
      assert.equal(newer.pos.x, 900);
      assert.equal(target.owner.records.get(11).body.isFixed(), true);
      assert.equal(target.system._pendingAnchoredRecoil, null);
    } finally { target.owner.rebuildWorldFromEntities = rebuild; target.owner.rebuildWorldFromEntitiesSteps = rebuildSteps; source.owner.dispose(); target.owner.dispose(); }
  });
}
