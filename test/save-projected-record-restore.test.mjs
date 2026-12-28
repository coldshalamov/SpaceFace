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

test('a projected worldRecordId does not become live state on restore', t => {
  const f = fixture(t);
  f.saver._spawnPersistentEntities([wreckRow({ projectedWorldRecordId: null })], new Map());
  const restored = f.state.entities.get(342);
  assert.ok(restored, 'wreck restored');
  assert.equal(restored.data.worldRecordId, undefined, 'serialize-invented binding stays save-local');
  assert.equal(restored.projectedWorldRecordId, undefined, 'marker never reaches the live entity');
  assert.equal(indexedWorldRecordEntity(f.state, 'wr_wreck_test'), null, 'record index matches straight play (no lookup hit)');
});

test('a projected row restores the pre-projection authored id, not the projected one', t => {
  const f = fixture(t);
  f.saver._spawnPersistentEntities([wreckRow({ projectedWorldRecordId: 'wr_wreck_authored' })], new Map());
  const restored = f.state.entities.get(342);
  assert.ok(restored, 'wreck restored');
  assert.equal(restored.data.worldRecordId, 'wr_wreck_authored');
  assert.equal(indexedWorldRecordEntity(f.state, 'wr_wreck_authored'), restored);
  assert.equal(indexedWorldRecordEntity(f.state, 'wr_wreck_test'), null);
});

test('an authored worldRecordId survives restore on the live entity', t => {
  const f = fixture(t);
  f.saver._spawnPersistentEntities([wreckRow()], new Map());
  const restored = f.state.entities.get(342);
  assert.ok(restored, 'wreck restored');
  assert.equal(restored.data.worldRecordId, 'wr_wreck_test');
  assert.equal(indexedWorldRecordEntity(f.state, 'wr_wreck_test'), restored);
});

test('duplicate projected rows for one record collapse onto the first carrier', t => {
  const f = fixture(t);
  const saver = f.saver;
  saver._spawnPersistentEntities([wreckRow({ projectedWorldRecordId: null })], new Map());
  const remap = new Map();
  const dupe = wreckRow({ projectedWorldRecordId: null });
  dupe.id = 343;
  saver._spawnPersistentEntities([dupe], remap);
  assert.equal(remap.get('343'), 342, 'second copy remaps onto the first carrier');
  assert.equal(f.state.entityList.filter(e => e.type === 'wreck').length, 1);
});
