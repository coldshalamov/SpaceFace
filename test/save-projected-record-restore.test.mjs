import test from 'node:test';
import assert from 'node:assert/strict';
import { createSimulation } from '../src/core/sim.js';
import { world } from '../src/systems/world.js';
import { save } from '../src/save/saveSystem.js';
import { indexedWorldRecordEntity } from '../src/world/livingWorldViews.js';

function fixture(t) {
  const sim = createSimulation({ seed: 804, systems: [world, save], updateOrder: [] });
  t.after(() => sim.dispose());
  return { sim, state: sim.state, saver: sim.registry.get('save') };
}

function wreckRow(extra = {}) {
  return { id: 342, type: 'wreck', alive: true, pos: { x: -158, z: -685 },
    vel: { x: 0, z: 0 }, hull: 1, hullMax: 40, radius: 8, data: { worldRecordId: 'wr_wreck_test' }, flags: {}, ...extra };
}

test('a serialize-projected worldRecordId stays the restored identity', t => {
  const f = fixture(t);
  f.saver._spawnPersistentEntities([wreckRow()], new Map());
  const restored = f.state.entities.get(342);
  assert.ok(restored, 'wreck restored');
  assert.equal(restored.data.worldRecordId, 'wr_wreck_test',
    'kill/outcome identity depends on the live field (world.js kill path), so it persists');
  assert.equal(indexedWorldRecordEntity(f.state, 'wr_wreck_test'), restored);
});

test('an interim-build marker field on the row never reaches the live entity', t => {
  const f = fixture(t);
  f.saver._spawnPersistentEntities([wreckRow({ projectedWorldRecordId: null })], new Map());
  const restored = f.state.entities.get(342);
  assert.ok(restored, 'wreck restored');
  assert.equal(restored.data.worldRecordId, 'wr_wreck_test');
  assert.equal(restored.projectedWorldRecordId, undefined, 'marker stripped from spec');
});

test('duplicate rows for one record collapse onto the first carrier', t => {
  const f = fixture(t);
  const remap = new Map();
  const dupe = wreckRow();
  dupe.id = 343;
  f.saver._spawnPersistentEntities([wreckRow(), dupe], remap);
  assert.equal(remap.get('343'), 342, 'second copy remaps onto the first carrier');
  assert.equal(f.state.entityList.filter(e => e.type === 'wreck').length, 1);
});
