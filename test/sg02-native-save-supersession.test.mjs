import assert from 'node:assert/strict';
import test from 'node:test';
import { once } from 'node:events';
import { Worker } from 'node:worker_threads';
import { createBrowserChannel } from '../src/runtime/simWorkerChannel.js';
import { createSimulation } from '../src/core/sim.js';
import { physics, projectileHitPayload } from '../src/core/physics.js';
import { projectileAtContact, projectileDamage, projectileStoreFor } from '../src/core/projectileFlight.js';
import { save } from '../src/save/saveSystem.js';
import { weapons } from '../src/systems/weapons.js';
import { WEAPONS } from '../src/data/weapons.js';

test('a failed candidate leaves the active worker’s claims, contacts and next step intact', async t => {
  function start(attemptId, fail = false) {
    let init;
    const channel = createBrowserChannel({ adapter: {
      post(msg) { init = msg; },
      onMessage() {},
    } });
    channel.post({ kind: 'init', seq: 'same-sequence', seed: 47, attemptId });
    const worker = new Worker(new URL('./helpers/native-world-worker.mjs', import.meta.url),
      { workerData: { init, fail } });
    t.after(() => { channel.terminate(); return worker.terminate(); });
    return { channel, worker, read: async () => (await once(worker, 'message'))[0] };
  }
  const active = start(41);
  const first = await active.read();
  const candidate = start(42, true);
  const failed = await candidate.read();
  assert.notEqual(first.threadId, failed.threadId);
  assert.equal(failed.ack.ok, false);
  assert.deepEqual(failed.ready, { attemptId: 42, incarnation: candidate.channel.incarnation });

  // Reused init sequences and RPC ids alone cannot identify a native completion.
  const received = [];
  active.channel.onMessage(msg => received.push(msg));
  const ready = nativeReceipt => ({ kind: 'ready', seq: 'same-sequence', nativeReceipt });
  active.channel.receive(ready({ ...first.ready, attemptId: failed.ready.attemptId }));
  active.channel.receive(ready({ ...first.ready, incarnation: failed.ready.incarnation }));
  active.channel.receive({ kind: 'leanDurable', rpcAcks: [failed.ack] });
  assert.deepEqual(received, []);
  active.channel.receive(ready(first.ready));
  active.channel.receive({ kind: 'leanDurable', rpcAcks: [first.ack] });
  assert.equal(received.length, 2);

  active.worker.postMessage('resume');
  const resumed = await active.read();
  const control = start(43);
  await control.read();
  control.worker.postMessage('resume');
  assert.deepEqual(resumed.after, (await control.read()).after, 'matches an uninterrupted worker');
});

async function fixture() {
  const sim = createSimulation({ seed: 47, systems: [physics, save] });
  sim.state.mode = 'flight';
  const player = sim.spawn({
    type: 'ship', isPlayer: true, alive: true, radius: 3, mass: 24,
    pos: { x: 0, y: 0, z: 0 }, vel: { x: 0, y: 0, z: 0 }, rot: 0, angVel: 0,
    hull: 100, hullMax: 100, data: { defId: 'ship_kestrel' }, flags: { persistent: true },
    physicsBody: { schemaVersion: 1, radius: 3, mass: 24, inertiaY: 48,
      dynamic: true, shape: 'ball', ccd: false, revision: 0 },
  });
  sim.state.playerId = player.id;
  const system = sim.registry.get('physics'), saver = sim.registry.get('save');
  assert.equal(await system.prepareBackend(sim.state), true);
  const envelope = saver.serialize('newer');
  return { sim, system, saver, envelope };
}

for (const fails of [true, false]) {
  test(`a ${fails ? 'failed' : 'successful'} older save session preserves the newer body-records restore`, async () => {
    const { sim, system, saver, envelope } = await fixture();
    const registry = saver.registry;
    let calls = 0, newerWorld = null, queued = 0;
    // The real save owner calls economy before physics deserialization. A queued newer
    // load must win even when the older session fails before its physics barrier starts.
    saver.registry = { get(name) {
      if (name !== 'economy') return registry.get(name);
      return {
        serialize() { return {}; },
        deserialize() {
          if (++calls !== 1) return;
          assert.equal(saver.deferRunTransition(() => {
            queued++;
            assert.equal(saver.loadEnvelope(envelope, 'newer'), true);
            // Live rule (FND-SIM-6, commit 0cb994f1d56): physics saves are schema-5 body
            // records, so a newer Continue reports an exact body-records restore.
            assert.deepEqual(sim.state.physicsRuntime.nativeRestore,
              { mode: 'body-records', exact: true, reason: null },
              'a newer body-records save reports an exact native restore (FND-SIM-6, 0cb994f1d56)');
            assert.equal(system._nativeRestorePending, false);
            newerWorld = system._sg02.world;
            return true;
          }), true);
          if (fails) throw new Error('injected older restore failure');
        },
      };
    } };
    try {
      assert.equal(saver.loadEnvelope(envelope, 'older'), true);
      assert.equal(queued, 1);
      assert.equal(sim.state.save.currentSlot, 'newer');
      assert.equal(system._nativeRestorePending, false,
        'the older epilogue must not schedule scalar reconstruction over the new world');
      assert.equal(system._nativeRestoreDeferred, false);
      // No restore is pending (the newer load already committed), so the guard return is false.
      assert.equal(system._finishNativeRestore(), false,
        'a restore with nothing pending is refused, not rebuilt');
      assert.equal(system._sg02.world, newerWorld);
      assert.deepEqual(sim.state.physicsRuntime.nativeRestore,
        { mode: 'body-records', exact: true, reason: null },
        'the older epilogue must preserve the newer body-records restore (FND-SIM-6, 0cb994f1d56)');
      assert.equal(system._sg02.records.get(sim.state.playerId).body.isValid(), true);
    } finally { sim.dispose(); }
  });
}

test('reloading one host rebinds its projectile rows without touching an interleaved host', async () => {
  async function hostFixture() {
    const sim = createSimulation({ seed: 47, systems: [weapons, physics, save] });
    sim.state.mode = 'flight';
    const player = sim.spawn({
      type: 'ship', isPlayer: true, alive: true, radius: 3, mass: 24,
      pos: { x: 0, y: 0, z: 0 }, vel: { x: 0, y: 0, z: 0 }, rot: 0, angVel: 0,
      hull: 100, hullMax: 100, data: { defId: 'ship_kestrel' }, flags: { persistent: true },
      physicsBody: { schemaVersion: 1, radius: 3, mass: 24, inertiaY: 48,
        dynamic: true, shape: 'ball', ccd: false, revision: 0 },
    });
    sim.state.playerId = player.id;
    const target = sim.spawn({ type: 'ship', team: 1, pos: { x: 0, z: 0 }, radius: 5, hull: 100, hullMax: 100, collides: true });
    const system = sim.registry.get('physics'), saver = sim.registry.get('save');
    assert.equal(await system.prepareBackend(sim.state), true);
    const def = WEAPONS.find(row => row.id === 'wpn_pulse_laser_s');
    sim.registry.get('weapons')._spawnProjectile(player, { ...def, defId: def.id }, def, 0, target, false, sim.state, {});
    const shot = sim.state.entityIndex.projectiles.at(-1);
    const hit = projectileHitPayload(shot, target, { x: 0, z: 0 });
    const envelope = saver.serialize('reload');
    return { sim, system, saver, envelope, shot, hit };
  }
  const a = await hostFixture(), b = await hostFixture();
  try {
    const storeA = projectileStoreFor(a.sim.state), storeB = projectileStoreFor(b.sim.state);
    assert.notEqual(storeA, storeB);
    const slot = a.shot._slot;
    assert.equal(slot, b.shot._slot);
    assert.equal(a.shot.id, b.shot.id);
    assert.equal(storeA.entities[slot], a.shot);
    assert.equal(storeB.entities[slot], b.shot);
    assert.equal(projectileAtContact(a.sim.state, a.hit), a.shot);
    assert.equal(projectileAtContact(b.sim.state, b.hit), b.shot);
    assert.equal(projectileAtContact(a.sim.state, b.hit), null);
    assert.equal(projectileAtContact(b.sim.state, a.hit), null);
    const oldShotB = b.shot, oldGenB = storeB.generation[slot];
    const beforeA = [a.shot.pos.x, a.shot.pos.z, a.shot.vel.x, storeA.generation[slot]];

    assert.equal(b.saver.loadEnvelope(b.envelope, 'reload'), true);
    const restored = b.sim.state.entityList.find(e => e.type === 'projectile' && e.alive !== false);
    assert.ok(restored && restored !== oldShotB, 'reload rebuilt the live bolt');
    assert.equal(restored._slot, slot);
    assert.equal(storeB.entities[slot], restored);
    assert.notEqual(storeB.generation[slot], oldGenB);
    assert.equal(projectileDamage(restored), restored.data.damage);
    assert.equal(projectileAtContact(b.sim.state, b.hit), null, 'old hit generation rejected after reload');
    assert.equal(projectileAtContact(b.sim.state, a.hit), null, 'stale world hit rejected after reload');

    assert.equal(storeA.entities[slot], a.shot);
    assert.equal(a.shot.alive, true);
    assert.deepEqual([a.shot.pos.x, a.shot.pos.z, a.shot.vel.x, storeA.generation[slot]], beforeA);
    assert.equal(projectileAtContact(a.sim.state, a.hit), a.shot);

    const stepOwner = { world: { integrationParameters: { numSolverIterations: 4 } }, fixedDt: 1 / 60, _frameOrigin: { x: 0, z: 0 } };
    const restoredX = restored.pos.x;
    b.system._integrateProjectiles(b.sim.state, stepOwner, 1);
    assert.ok(restored.pos.x > restoredX, 'restored bolt flies through its rebound store');
    assert.equal(storeB.entities[slot], restored);
    a.system._integrateProjectiles(a.sim.state, stepOwner, 1);
    assert.ok(a.shot.pos.x > beforeA[0], 'interleaved host keeps its own flight row');
    assert.equal(storeA.entities[slot], a.shot);
  } finally { a.sim.dispose(); b.sim.dispose(); }
});

test('an unqueued failed restore still cancels its staged native snapshot and releases the barrier', async () => {
  const { sim, system, saver, envelope } = await fixture();
  const registry = saver.registry;
  let reachedBarrier = false;
  saver.registry = { get(name) {
    if (name !== 'fields') return registry.get(name);
    return { deserialize() {
      reachedBarrier = true;
      assert.equal(system._nativeRestoreDeferred, true);
      assert.ok(system._pendingSg02Snapshot);
      throw new Error('injected unqueued restore failure');
    } };
  } };
  try {
    assert.throws(() => saver._restore(envelope.data, 'failed'), /injected unqueued restore failure/);
    assert.equal(reachedBarrier, true);
    assert.equal(saver._restoring, false);
    assert.equal(system._nativeRestoreDeferred, false);
    assert.equal(system._pendingSg02Snapshot, null);
    assert.equal(system._nativeRestorePending, true);
    // Live rule (FND-SIM-6, commit 0cb994f1d56): a successful scalar rebuild from the cleared
    // snapshot finishes the restore and returns true; the receipt records the scalar fallback.
    assert.equal(system._finishNativeRestore(), true,
      'a successful scalar rebuild finishes the restore and returns true (FND-SIM-6, 0cb994f1d56)');
    assert.equal(system._nativeRestorePending, false);
    assert.deepEqual(sim.state.physicsRuntime.nativeRestore,
      { mode: 'scalar', exact: false, reason: 'legacy_missing' });
    assert.equal(system._sg02.records.get(sim.state.playerId).body.isValid(), true);
  } finally { sim.dispose(); }
});
