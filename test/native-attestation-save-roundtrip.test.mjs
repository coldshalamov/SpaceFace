import test from 'node:test';
import assert from 'node:assert/strict';
import { createSimulation } from '../src/core/sim.js';
import { physics } from '../src/core/physics.js';
import { save, preflightSaveImport } from '../src/save/saveSystem.js';
import { encodeSavePayloadFinal, restorePrepareSaveJsonAsync } from '../src/save/saveWorker.js';
import { expandNativeAttestationTables } from '../src/save/nativeAttestationTables.js';
import { CURRENT_VERSION } from '../src/data/saveVersion.js';
import { addCargo } from '../src/systems/cargo.js';

// Focused production implementations; no replacement serializers, restore stubs or private fixtures.
const body = (x, player = false) => ({ type: 'ship', alive: true, isPlayer: player,
  radius: 3, mass: 24, pos: { x, y: 0, z: 0 }, vel: { x: 0, y: 0, z: 0 }, rot: 0, angVel: 0,
  hull: 100, hullMax: 100, data: { defId: 'ship_kestrel' }, flags: player ? {} : { persistent: true },
  physicsBody: { schemaVersion: 1, radius: 3, mass: 24, inertiaY: 48, dynamic: true,
    shape: player ? 'capsule' : 'ball', ccd: false, revision: 0 } });

async function encodeAndPrepare(envelope) {
  const { data, ...descriptor } = envelope;
  const encoded = await encodeSavePayloadFinal({ descriptor, data });
  assert.equal(encoded.ok, true, JSON.stringify(encoded));
  const prepared = await restorePrepareSaveJsonAsync(encoded.json, CURRENT_VERSION);
  assert.equal(prepared.ok, true, JSON.stringify(prepared));
  assert.equal(preflightSaveImport(prepared.env).ok, true);
  return prepared.env;
}

test('real SaveSystem compact capture encode and normal load restore the native world and cargo',
  { skip: process.env.COMPACT_PURE_ONLY === '1' }, async () => {
  const sim = createSimulation({ seed: 47, systems: [physics, save] });
  sim.state.mode = 'flight';
  const player = sim.spawn(body(0, true)); sim.state.playerId = player.id;
  sim.spawn(body(50));
  assert.equal(addCargo(sim.state, 'cmdty_scrap_metal', 3), 3);
  const system = sim.registry.get('physics'), saver = sim.registry.get('save');
  let completionCalls = 0;
  const complete = system.completeRestoreSteps;
  system.completeRestoreSteps = function* (...args) { completionCalls++; return yield* complete.apply(this, args); };
  try {
    assert.equal(await system.prepareBackend(sim.state), true);
    assert.equal(system._sg02.records.size, 2);
    const captured = saver.serialize('compact-roundtrip');
    assert.equal(captured.version, CURRENT_VERSION);
    assert.equal(captured.data.physics.schema, 4);
    assert.equal(Object.keys(captured.data.physics.bodies).length, 2);
    assert.ok(captured.data.physics.snapshot.length > 0);
    const exactExpanded = expandNativeAttestationTables(captured.data.physics);
    assert.equal(exactExpanded.schema, 3);
    assert.equal(exactExpanded.snapshot, captured.data.physics.snapshot);
    const cargo = structuredClone(captured.data.cargo);
    const prepared = await encodeAndPrepare(captured);
    assert.deepEqual(prepared.data.physics, captured.data.physics, 'worker wire roundtrip loses no native observation');
    assert.deepEqual(prepared.data.cargo, cargo);
    assert.equal(addCargo(sim.state, 'cmdty_scrap_metal', 2), 2);
    assert.equal(saver.loadEnvelope(prepared, 'compact-roundtrip'), true);
    assert.equal(completionCalls, 1, 'normal SaveSystem epilogue called real physics completeRestoreSteps');
    assert.deepEqual(sim.state.physicsRuntime.nativeRestore, { mode: 'native', exact: true, reason: null });
    assert.equal(system._nativeRestorePending, false);
    assert.equal(system._nativeRestoreDeferred, false);
    assert.equal(system._pendingSg02Snapshot, null);
    assert.equal(system._sg02.records.size, 2);
    assert.equal(sim.state.entityList.filter(e => e.alive && e.type === 'ship').length, 2);
    assert.deepEqual(sim.state.player.cargo.items, cargo.items);
    assert.equal(system._sg02.records.get(sim.state.playerId).colliders.length > 1, true);
    for (const record of system._sg02.records.values()) {
      assert.equal(record.body.isValid(), true); assert.ok(Math.abs(record.body.mass() - 24) < 1e-5);
      assert.equal(record.body.isSleeping(), false);
    }
    const recaptured = saver.serialize('compact-roundtrip-after');
    assert.equal(recaptured.data.physics.schema, 4, 'snapshot remains saveable after normal load');
    assert.equal(Object.keys(recaptured.data.physics.bodies).length, 2);
    assert.deepEqual(recaptured.data.cargo, cargo);

    // Scalar compatibility is deliberate: only this explicit missing-snapshot branch may reconstruct.
    const scalar = structuredClone(recaptured); scalar.data.physics = null;
    delete scalar.data.cargo.slots; // Legacy item-map-only hold.
    assert.equal(addCargo(sim.state, 'cmdty_scrap_metal', 2), 2);
    const preparedScalar = await encodeAndPrepare(scalar);
    assert.equal(saver.loadEnvelope(preparedScalar, 'compact-roundtrip-scalar'), true);
    assert.equal(completionCalls, 2);
    assert.deepEqual(sim.state.physicsRuntime.nativeRestore, { mode: 'scalar', exact: false, reason: 'legacy_missing' });
    assert.equal(system._sg02.records.size, 2);
    assert.deepEqual(sim.state.player.cargo.items, cargo.items);
    console.log(JSON.stringify({ compactSchema: 4, bodies: 2, nativeExact: true, scalarReason: 'legacy_missing', completionCalls, cargoItems: cargo.items, solverTicks: 0 }));
  } finally { system._sg02?.dispose(); sim.dispose(); }
});

test('superseding a staged scalar rebuild suppresses the old save commit and finalizer', async () => {
  const sim = createSimulation({ seed: 47, systems: [physics, save] });
  sim.state.mode = 'flight';
  sim.state.playerId = sim.spawn(body(0, true)).id;
  const system = sim.registry.get('physics'), saver = sim.registry.get('save');
  const complete = system.completeRestoreSteps;
  let reachedStagedRebuild = false;
  let committed = 0;
  let finalized = 0;
  let primed = 0;
  let reportedError = 0;
  system.completeRestoreSteps = function* (options) {
    const steps = complete.call(this, options);
    try {
      for (;;) {
        const step = steps.next();
        if (step.done) return step.value;
        if (step.value === 'native-rebuild-staged') {
          reachedStagedRebuild = true;
          system.cancelRestore();
          sim.state.player.credits = 5678;
        }
        yield step.value;
      }
    } finally {
      steps.return();
    }
  };
  try {
    assert.equal(await system.prepareBackend(sim.state), true);
    const captured = saver.serialize('interrupted');
    captured.data.physics = null;
    const restored = await encodeAndPrepare(captured);
    sim.bus.on('save:restoreCommitted', () => { committed++; });
    sim.bus.on('save:error', () => { reportedError++; });
    saver.helpers.finalizeLoadedGame = () => { finalized++; };
    saver.primeAutosaveCapture = () => { primed++; };
    const result = await saver._restoreAsync(restored.data, 'interrupted');
    assert.equal(reachedStagedRebuild, true);
    assert.deepEqual(result, { restored: false, stale: true, superseded: true, slot: 'interrupted', drained: null });
    assert.deepEqual({ committed, finalized, primed, reportedError }, { committed: 0, finalized: 0, primed: 0, reportedError: 0 });
    assert.equal(sim.state.player.credits, 5678);
  } finally { system._sg02?.dispose(); sim.dispose(); }
});
