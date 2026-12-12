import assert from 'node:assert/strict';
import { test } from 'node:test';
import { collect } from '../scripts/lib/bench-rows/budget.mjs';
import { makeEntity } from '../src/core/entity.js';
import { createSimulation } from '../src/core/sim.js';
import { getSimStepProfiler, setSimStepProfilerEnabled } from '../src/core/simStepProfiler.js';
import {
  createSg02DynamicBodyOwner, SG02_SYNC_NATIVE_MINT_BUDGET, SG02_SYNC_NATIVE_REMOVE_BUDGET,
} from '../src/core/sg02DynamicBodyOwner.js';
import { physics } from '../src/core/physics.js';
import { aftermathWrecks } from '../src/systems/aftermathWrecks.js';
import { combat } from '../src/systems/combat.js';
import { fields } from '../src/systems/fields.js';

const dt = 1 / 60;
function body(id, dynamic) {
  return makeEntity({ id, type: dynamic ? 'wreck' : 'asteroid', collides: true,
    pos: { x: id * 25, z: 0 }, vel: { x: 0, z: 0 }, radius: 2, mass: 4,
    physicsBody: { schemaVersion: 1, shape: 'ball', radius: 2, mass: 4, dynamic },
    data: { collisionTearOff: dynamic } });
}

test('profiling reads actual native creates and removals, consumer sprays and ledger work from the live owners', async () => {
  assert.equal(SG02_SYNC_NATIVE_MINT_BUDGET, 12);
  assert.equal(SG02_SYNC_NATIVE_REMOVE_BUDGET, 8);
  const sim = createSimulation({ seed: 42, systems: [physics, fields, combat, aftermathWrecks] });
  const profiler = getSimStepProfiler();
  const before = profiler.active;
  const owner = await createSg02DynamicBodyOwner({ fixedDt: dt });
  const host = sim.registry.get('physics');
  const old = host._sg02;
  host._sg02 = owner;
  try {
    setSimStepProfilerEnabled(true);
    const sampler = await collect({ host: sim, profile: true, argv: {}, profiler });
    const fixed = Array.from({ length: 12 }, (_, i) => body(i + 1, false));
    owner.syncFromEntityLayers(fixed, [], 1);
    owner.step(dt);
    assert.equal(owner._diagnostics.bodyMintsThisTick, 12);
    sim.helpers.deferEntitySpawnJob(() => {}, 3);
    sim.helpers.drainEntitySpawnJobs();
    sim.spawn({ type: 'ship', pos: { x: -15, z: 0 }, team: 1, hull: 10, hullMax: 10 });
    sim.registry.get('combat').kernel.prePhysics(dt);
    const wreck = sim.spawn({ type: 'wreck', pos: { x: -10, z: 0 } });
    const consumer = sim.registry.get('aftermathWrecks');
    consumer._processImpactChips = () => {};
    for (let i = 0; i < 70; i++) consumer._shedImpactChips({ aId: wreck.id, bId: -1, dp: 2, pos: wreck.pos });
    sampler.afterStep();
    sim.state.tick++;
    const chip = body(15, true);
    owner.syncFromEntityLayers([], [chip], 2);
    owner.step(dt);
    assert.equal(owner._diagnostics.bodyMintsThisTick, 1);
    assert.equal(owner._diagnostics.bodyRemovalsThisTick, 8);
    sampler.afterStep();
    const out = {};
    sampler.finish(out);
    assert.equal(out.maxPerTick.spawnUnits, 3);
    assert.equal(out.maxPerTick.bodyMints, 12);
    assert.equal(out.maxPerTick.bodyRemovals, 8);
    assert.equal(out.maxPerTick.publishedBodies, 1);
    assert.equal(out.maxPerTick.cosmeticReceipts, 48);
    assert.equal(out.maxPerTick.familyBolts, 0);
    assert.equal(out.maxPerTick.familyMines, 0);
    assert.ok(out.maxPerTick.combatRoster > 0);
    assert.ok(out.maxPerTick.combatEnsures > 0);
    assert.equal(out.maxPerTick.combatRescan, 0);
    assert.equal(out.maxPerTick.actionStarts, 0);
  } finally {
    setSimStepProfilerEnabled(before);
    host._sg02 = old;
    owner.dispose();
    sim.dispose();
  }
});
