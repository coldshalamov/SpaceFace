import test from 'node:test';
import assert from 'node:assert/strict';
import { createSimulation } from '../src/core/sim.js';
import { world } from '../src/systems/world.js';
import { save } from '../src/save/saveSystem.js';
import { indexedWorldRecordEntity } from '../src/world/livingWorldViews.js';
import { findLiveEntityForRecord } from '../src/world/worldRecords.js';
import { stableEntityKeyOf } from '../src/core/stableEntityIdentity.js';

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

// W5 A — order: regenerated shell first vs stored carrier first. Shell-first is the
// stale-clear (the incoming worldRecordId matches the shell and it is removed); carrier-first
// is the rematerialize guard (world.js skips the shell when a live holder already carries the
// record), modeled here with findLiveEntityForRecord. Both orders must agree on the binding.
test('W5 A: regenerated shell and stored carrier agree in either order', t => {
  const rid = 'wr_wreck_test';
  const run = (shellFirst) => {
    const f = fixture(t);
    const remap = new Map();
    const spawnShell = () => f.sim.spawn({
      type: 'wreck', pos: { x: 0, z: 0 }, data: { worldRecordId: rid },
    });
    if (shellFirst) {
      spawnShell();
      f.saver._spawnPersistentEntities([wreckRow()], remap);
    } else {
      f.saver._spawnPersistentEntities([wreckRow()], remap);
      if (!findLiveEntityForRecord(f.state.entityList, rid)) spawnShell();
    }
    const wrecks = f.state.entityList.filter(e => e.type === 'wreck' && e.alive !== false
      && e.data && e.data.worldRecordId === rid);
    assert.equal(wrecks.length, 1, 'exactly one carrier per record in either order');
    return { f, remap, carrier: wrecks[0] };
  };
  for (const [label, r] of [['shell-first', run(true)], ['carrier-first', run(false)]]) {
    assert.deepEqual([r.carrier.pos.x, r.carrier.pos.z], [-158, -685], `${label}: the stored carrier body wins`);
    assert.equal(r.carrier.hull, 1, `${label}: the stored carrier hull wins`);
    assert.equal(r.carrier.data.worldRecordId, rid, `${label}: live record identity intact`);
    assert.equal(indexedWorldRecordEntity(r.f.state, rid), r.carrier, `${label}: live index binds the record to the carrier`);
    assert.equal(r.f.state.entityIndex.byWorldRecordIdCount.get(rid), 1, `${label}: live index counts one holder`);
    assert.equal(r.remap.get('342'), r.carrier.id, `${label}: saved id remaps onto the carrier`);
  }
});

// W5 B — duplicated rows with different bodies: the first carrier wins deterministically, the
// duplicate only remaps its saved id, and the collapse must not strip the live identity that
// kill handling and re-serialization read (the wreck still serializes under its record id).
test('W5 B: duplicate rows keep the first carrier body and its live record identity', t => {
  const f = fixture(t);
  const remap = new Map();
  const dupe = wreckRow({ pos: { x: 999, z: 999 }, hull: 39 });
  dupe.id = 343;
  f.saver._spawnPersistentEntities([wreckRow(), dupe], remap);

  assert.equal(remap.get('343'), 342, 'second copy remaps onto the first carrier');
  assert.equal(f.state.entityList.filter(e => e.type === 'wreck' && e.alive !== false).length, 1,
    'one carrier for the duplicated record');
  const carrier = f.state.entities.get(342);
  assert.deepEqual([carrier.pos.x, carrier.pos.z], [-158, -685], 'the first row body wins');
  assert.equal(carrier.hull, 1, 'the first row hull wins');
  assert.equal(carrier.data.worldRecordId, 'wr_wreck_test', 'kill handling still finds its live identity');
  assert.equal(indexedWorldRecordEntity(f.state, 'wr_wreck_test'), carrier, 'live index binds the record to the carrier');
  assert.equal(f.state.entityIndex.byWorldRecordIdCount.get('wr_wreck_test'), 1, 'live index counts one holder');

  const rows = f.saver._serializeEntities().persistent
    .filter(r => r.data && r.data.worldRecordId === 'wr_wreck_test');
  assert.equal(rows.length, 1, 'the collapsed carrier still serializes once under its record id');
  assert.equal(rows[0].hull, 1, 'the first carrier body is what re-serializes');
});

// W5 C — missing optional legacy IDs: wreckRow carries neither the interim-build
// projectedWorldRecordId marker nor a data.stableId. Restore must bind by the stable record
// id alone (the worldRecordId-derived stable key), consume the regenerated shell, and mint
// no second identity — on the first load or a reload of the same row.
test('W5 C: a row without stableId or the interim marker binds by worldRecordId alone', t => {
  const f = fixture(t);
  f.sim.spawn({
    type: 'wreck', pos: { x: 0, z: 0 },
    data: { worldRecordId: 'wr_wreck_test', stableId: 'shell-legacy' },
  });
  f.saver._spawnPersistentEntities([wreckRow()], new Map());

  const wrecks = f.state.entityList.filter(e => e.type === 'wreck' && e.alive !== false);
  assert.equal(wrecks.length, 1, 'the shell is consumed by record id alone');
  const carrier = wrecks[0];
  assert.equal(carrier.id, 342, 'the restored row reclaims its saved id');
  assert.deepEqual([carrier.pos.x, carrier.pos.z], [-158, -685], 'the stored carrier body wins');
  assert.equal(carrier.data.stableId, undefined, 'no second identity is minted for the missing legacy id');
  assert.equal(carrier.projectedWorldRecordId, undefined, 'no interim marker is minted either');
  assert.equal(carrier.data.worldRecordId, 'wr_wreck_test', 'binding by stable record id holds');
  assert.equal(stableEntityKeyOf(carrier), 'world:wr_wreck_test', 'stable key derives from the record id');
  assert.equal(indexedWorldRecordEntity(f.state, 'wr_wreck_test'), carrier, 'live index binds the record to the carrier');
  assert.equal(f.state.entityIndex.byWorldRecordIdCount.get('wr_wreck_test'), 1, 'live index counts one holder');

  f.saver._spawnPersistentEntities([wreckRow()], new Map());
  const afterReload = f.state.entityList.filter(e => e.type === 'wreck' && e.alive !== false);
  assert.equal(afterReload.length, 1, 'reloading the same row mints no second identity');
  assert.equal(afterReload[0].id, 342, 'the carrier identity is stable across the reload');
});

// W5 D — load the same envelope twice, save again, reload: the binding stays stable across
// the double round-trip, and the next destruction through the real kill path (the
// entity:killed event world.js turns into the durable outcome) lands on that same record.
test('W5 D: double round-trip keeps one wreck and entity:killed lands on its record', t => {
  const f = fixture(t);
  const row = wreckRow({
    homeSectorId: 'sector_helios_prime',
    data: { worldRecordId: 'wr_wreck_test', homeSectorId: 'sector_helios_prime' },
  });
  const rowsForRecord = (snapshot) => snapshot.persistent
    .filter(r => r.data && r.data.worldRecordId === 'wr_wreck_test');

  f.saver._spawnPersistentEntities([row], new Map());
  const snapshot1 = f.saver._serializeEntities();
  assert.equal(rowsForRecord(snapshot1).length, 1, 'the restored wreck serializes once');
  assert.equal(rowsForRecord(snapshot1)[0].hull, 1, 'saved body carries across the first save');

  // Load the same envelope twice, then save again.
  f.saver._spawnPersistentEntities(snapshot1.persistent, new Map());
  f.saver._spawnPersistentEntities(snapshot1.persistent, new Map());
  const wrecks = () => f.state.entityList.filter(e => e.type === 'wreck' && e.alive !== false);
  assert.equal(wrecks().length, 1, 'loading the same envelope twice leaves one wreck');
  assert.equal(indexedWorldRecordEntity(f.state, 'wr_wreck_test'), wrecks()[0], 'live index binds the record to the carrier');
  assert.equal(f.state.entityIndex.byWorldRecordIdCount.get('wr_wreck_test'), 1, 'live index counts one holder');

  const snapshot2 = f.saver._serializeEntities();
  assert.equal(rowsForRecord(snapshot2).length, 1, 'the re-saved envelope still carries one copy');
  assert.equal(rowsForRecord(snapshot2)[0].hull, 1, 're-saved body is stable across the round-trip');
  assert.deepEqual(
    [rowsForRecord(snapshot2)[0].pos.x, rowsForRecord(snapshot2)[0].pos.z], [-158, -685],
    're-saved position is stable across the round-trip');

  f.sim.bus.emit('entity:killed', { id: wrecks()[0].id });
  const bag = f.state.world.records.byId;
  assert.equal(bag['wr_wreck_test'].outcome, 'destroyed', 'the destruction outcome lands on the same record');
  assert.equal(bag['wr_wreck_test'].alive, false, 'the record is retired with its carrier');
  assert.deepEqual(Object.keys(bag), ['wr_wreck_test'], 'no orphan twin record takes the outcome');
});
