// Regression — save→load must not grow a duplicate generation of flags.persistent actors.
// Sector regen deliberately keeps persistent actors alive; the save owner then re-spawned the
// saved copies on top, doubling the persistent set every roundtrip. The serialized envelope grew
// ~+40KB per quick-load in the release soak until the localStorage quota refused writes.

import test from 'node:test';
import assert from 'node:assert/strict';

import { createSimulation } from '../src/core/sim.js';
import { createBus } from '../src/core/eventBus.js';
import { physics } from '../src/core/physics.js';
import { world } from '../src/systems/world.js';
import { save } from '../src/save/saveSystem.js';
import { insertAsteroidFieldRock } from '../src/world/asteroidField.js';
import { combat } from '../src/systems/combat.js';
import { assignPilotSeat } from '../src/systems/shipControlTransfer.js';
import { createDomainDiffer } from '../src/sim/runtime/simReadModel.js';
import { afterActionOperationId } from '../src/ui/screens/gameOver.js';
import { indexedWorldRecordEntity } from '../src/world/livingWorldViews.js';
import { findLiveEntityForRecord } from '../src/world/worldRecords.js';

const SYSTEMS = [physics, world];

function scene(seed = 7) {
  const bus = createBus();
  const sim = createSimulation({ seed, bus, systems: SYSTEMS });
  const { state } = sim;
  state.mode = 'flight';
  const saveOwner = { state, bus, helpers: sim.registry.ctx.helpers, registry: sim.registry };
  return { sim, state, saveOwner };
}

const livePersistent = (state) => state.entityList.filter(
  (e) => e && e.alive !== false && e.flags && e.flags.persistent === true,
);

test('persistent actors respawn exactly once per load — no duplicate generation', () => {
  const { sim, state, saveOwner } = scene();
  sim.spawn({ type: 'ship', team: 2, pos: { x: 10, z: 20 }, flags: { persistent: true }, data: { stableId: 'probe-a' } });
  sim.spawn({ type: 'ship', team: 2, pos: { x: -5, z: 8 }, flags: { persistent: true }, data: { stableId: 'probe-b' } });
  const snapshot = save._serializeEntities.call(saveOwner);
  assert.equal(snapshot.persistent.length, 2, 'both persistent actors serialize');

  // The real load path re-materializes the sector first — persistent actors survive that despawn —
  // then the save owner restores the envelope. The surviving generation must be cleared, not doubled.
  save._spawnPersistentEntities.call(saveOwner, snapshot.persistent, new Map());
  assert.equal(livePersistent(state).length, 2, 'first restore leaves exactly the saved actors');

  save._spawnPersistentEntities.call(saveOwner, snapshot.persistent, new Map());
  assert.equal(livePersistent(state).length, 2, 'second restore is idempotent — no duplicate generation');

  const snapshot2 = save._serializeEntities.call(saveOwner);
  assert.equal(snapshot2.persistent.length, 2, 'the serialized envelope stays flat across roundtrips');
});

// D136 — durable-record carriers got a duplicate generation from a different seam: sector
// re-entry rematerialized the world record (unflagged shell) before the persistent envelope
// respawned, so two live hulls shared one data.worldRecordId and both ended up persistent.
// Rule (lead, 12-07): one live hull per worldRecordId, and the SAVED row is that hull. The
// regenerated shell is removed and the envelope respawns the carrier with its saved body, so a
// towed, moved or damaged record comes back where and as the player left it on Continue.
// A stale envelope that already carries two copies still collapses to one.
test('a saved record carrier replaces a regenerated shell and envelope duplicates collapse', () => {
  const { sim, state, saveOwner } = scene();
  // World records deliberately carry no flags, so the shell a record rematerializes before
  // the envelope arrives is not persistent — it survives the stale-clear that precedes the
  // respawn and is exactly the twin D136 kept alive.
  const shell = sim.spawn({
    type: 'ship', team: 2, pos: { x: 10, z: 20 },
    data: { worldRecordId: 'wr-d136-a', stableId: 'carrier-a' },
  });
  const remap = new Map();
  const envelope = [
    { id: 9001, type: 'ship', team: 2, pos: { x: 1, z: 1 }, flags: { persistent: true }, data: { worldRecordId: 'wr-d136-a', stableId: 'carrier-a' } },
    { id: 9002, type: 'ship', team: 2, pos: { x: 2, z: 2 }, flags: { persistent: true }, data: { worldRecordId: 'wr-d136-b', stableId: 'carrier-b' } },
    { id: 9003, type: 'ship', team: 2, pos: { x: 3, z: 3 }, flags: { persistent: true }, data: { worldRecordId: 'wr-d136-b', stableId: 'carrier-b' } },
  ];
  save._spawnPersistentEntities.call(saveOwner, envelope, remap);

  const carriersA = state.entityList.filter(
    (e) => e && e.alive !== false && e.data && e.data.worldRecordId === 'wr-d136-a');
  assert.equal(carriersA.length, 1, 'one live hull per worldRecordId');
  assert.notEqual(carriersA[0].id, shell.id, 'the regenerated shell is removed: the saved row is the truth');
  assert.deepEqual([carriersA[0].pos.x, carriersA[0].pos.z], [1, 1], 'the carrier restores at its saved position, not the regenerated one');
  assert.equal(carriersA[0].flags.persistent, true, 'the restored carrier keeps the saved mark');
  assert.equal(remap.get('9001'), carriersA[0].id, 'saved id remaps onto the restored carrier');

  const carriersB = state.entityList.filter(
    (e) => e && e.alive !== false && e.data && e.data.worldRecordId === 'wr-d136-b');
  assert.equal(carriersB.length, 1, 'a leaked envelope collapses to one carrier per record');
  assert.equal(remap.get('9003'), carriersB[0].id, 'the stale duplicate remaps onto its carrier');
  assert.equal(carriersB[0].flags.persistent, true, 'the surviving carrier keeps the saved mark');
});

// W5 A — order: regenerated shell first vs stored carrier first. Both orders must land on the
// same binding: the envelope row is the carrier, the live index names it once, and saved
// ownership fields (persistent mark, stableId, team) survive. Shell-first is the D136 sweep
// (saveSystem stale-clear matches the incoming worldRecordId). Carrier-first is the
// rematerialize guard: world.js skips spawning a shell when a live holder already carries the
// record (existing-check before _spawnFromDurableRecord), modeled here with
// findLiveEntityForRecord, the same live-holder query that guard runs.
test('W5 A: shell-first and carrier-first orders agree on one record binding', () => {
  const rid = 'wr-w5-a';
  const envelope = () => ([
    { id: 9001, type: 'ship', team: 2, pos: { x: 1, z: 1 }, flags: { persistent: true }, data: { worldRecordId: rid, stableId: 'carrier-w5-a' } },
  ]);
  const run = (shellFirst) => {
    const { sim, state, saveOwner } = scene();
    const remap = new Map();
    const spawnShell = () => sim.spawn({
      type: 'ship', team: 2, pos: { x: 10, z: 20 },
      data: { worldRecordId: rid, stableId: 'carrier-w5-a' },
    });
    if (shellFirst) {
      spawnShell();
      save._spawnPersistentEntities.call(saveOwner, envelope(), remap);
    } else {
      save._spawnPersistentEntities.call(saveOwner, envelope(), remap);
      if (!findLiveEntityForRecord(state.entityList, rid)) spawnShell();
    }
    const holders = state.entityList.filter(
      (e) => e && e.alive !== false && e.data && e.data.worldRecordId === rid);
    assert.equal(holders.length, 1, 'exactly one carrier per record in either order');
    return { state, carrier: holders[0], remap };
  };
  for (const [label, runResult] of [['shell-first', run(true)], ['carrier-first', run(false)]]) {
    const { state, carrier, remap } = runResult;
    assert.deepEqual([carrier.pos.x, carrier.pos.z], [1, 1], `${label}: the saved carrier body wins, not the regenerated shell`);
    assert.equal(carrier.flags.persistent, true, `${label}: persistent ownership survives`);
    assert.equal(carrier.data.stableId, 'carrier-w5-a', `${label}: stableId ownership survives`);
    assert.equal(carrier.team, 2, `${label}: team ownership survives`);
    assert.equal(indexedWorldRecordEntity(state, rid), carrier, `${label}: live index binds the record to the carrier`);
    assert.equal(state.entityIndex.byWorldRecordIdCount.get(rid), 1, `${label}: live index counts one holder`);
    assert.equal(remap.get('9001'), carrier.id, `${label}: saved id remaps onto the carrier`);
  }
});

// W5 B — duplicated envelope rows. Authority (saveSystem _spawnPersistentEntities): the first
// respawned copy is the carrier, later copies collapse onto it and only remap their saved ids.
test('W5 B: duplicated envelope rows collapse onto the first carrier and keep its identity', () => {
  const { sim, state, saveOwner } = scene();
  const rid = 'wr-w5-b';
  // A duplicated live carrier already stands before the envelope arrives.
  sim.spawn({
    type: 'ship', team: 2, pos: { x: 99, z: 99 }, flags: { persistent: true },
    data: { worldRecordId: rid, stableId: 'carrier-w5-b' },
  });
  const row = (id, x) => ({
    id, type: 'ship', team: 2, pos: { x, z: x }, flags: { persistent: true },
    data: { worldRecordId: rid, stableId: 'carrier-w5-b' },
  });
  const remap = new Map();
  save._spawnPersistentEntities.call(saveOwner, [row(9101, 2), row(9103, 3)], remap);

  const holders = state.entityList.filter(
    (e) => e && e.alive !== false && e.data && e.data.worldRecordId === rid);
  assert.equal(holders.length, 1, 'one carrier for the duplicated record');
  const carrier = holders[0];
  assert.deepEqual([carrier.pos.x, carrier.pos.z], [2, 2], 'the first envelope copy is the carrier (later copies collapse onto it)');
  assert.equal(carrier.flags.persistent, true, 'the useful actor keeps its persistent mark');
  assert.equal(carrier.data.worldRecordId, rid, 'kill handling still finds its live identity');
  assert.equal(indexedWorldRecordEntity(state, rid), carrier, 'live index binds the record to the surviving carrier');
  assert.equal(state.entityIndex.byWorldRecordIdCount.get(rid), 1, 'live index counts one holder');
  assert.equal(remap.get('9101'), carrier.id, 'first saved id remaps onto the carrier');
  assert.equal(remap.get('9103'), carrier.id, 'duplicate saved id remaps onto the carrier');
});

// W5 B (transient duplicate) — a later duplicate copy that carries no persistent mark must not
// downgrade the useful first carrier to transient.
test('W5 B: a transient duplicate copy does not downgrade the useful carrier', () => {
  const { state, saveOwner } = scene();
  const rid = 'wr-w5-b2';
  const envelope = [
    { id: 9201, type: 'ship', team: 2, pos: { x: 2, z: 2 }, flags: { persistent: true }, data: { worldRecordId: rid, stableId: 'carrier-w5-b2' } },
    { id: 9202, type: 'ship', team: 2, pos: { x: 3, z: 3 }, flags: {}, data: { worldRecordId: rid, stableId: 'carrier-w5-b2' } },
  ];
  const remap = new Map();
  save._spawnPersistentEntities.call(saveOwner, envelope, remap);

  const holders = state.entityList.filter(
    (e) => e && e.alive !== false && e.data && e.data.worldRecordId === rid);
  assert.equal(holders.length, 1, 'one carrier for the duplicated record');
  assert.equal(holders[0].data.worldRecordId, rid, 'kill handling still finds its live identity');
  assert.equal(holders[0].flags.persistent, true, 'a transient duplicate must not downgrade the useful actor');
  assert.equal(remap.get('9202'), holders[0].id, 'the transient duplicate remaps onto the carrier');
});

// W5 C — missing optional legacy ID: the envelope row carries no data.stableId. Binding is by
// the stable record id (worldRecordId-derived stable key), so the shell is still consumed and
// no second identity is minted on load or on reload.
test('W5 C: a row missing the legacy stableId still binds by worldRecordId only', () => {
  const { sim, state, saveOwner } = scene();
  const rid = 'wr-w5-c';
  sim.spawn({
    type: 'ship', team: 2, pos: { x: 10, z: 20 },
    data: { worldRecordId: rid, stableId: 'carrier-w5-c' },
  });
  const envelope = [
    { id: 9001, type: 'ship', team: 2, pos: { x: 1, z: 1 }, flags: { persistent: true }, data: { worldRecordId: rid } },
  ];
  const remap = new Map();
  save._spawnPersistentEntities.call(saveOwner, envelope, remap);

  const holders = state.entityList.filter(
    (e) => e && e.alive !== false && e.data && e.data.worldRecordId === rid);
  assert.equal(holders.length, 1, 'the shell is consumed by record id alone');
  const carrier = holders[0];
  assert.deepEqual([carrier.pos.x, carrier.pos.z], [1, 1], 'the saved carrier body wins');
  assert.equal(carrier.data.stableId, undefined, 'no second identity is minted for the missing legacy id');
  assert.equal(carrier.data.worldRecordId, rid, 'binding by stable record id holds');
  assert.equal(indexedWorldRecordEntity(state, rid), carrier, 'live index binds the record to the carrier');
  assert.equal(state.entityIndex.byWorldRecordIdCount.get(rid), 1, 'live index counts one holder');
  assert.equal(remap.get('9001'), carrier.id, 'saved id remaps onto the carrier');

  save._spawnPersistentEntities.call(saveOwner, envelope, new Map());
  const afterReload = state.entityList.filter(
    (e) => e && e.alive !== false && e.data && e.data.worldRecordId === rid);
  assert.equal(afterReload.length, 1, 'reloading the same row mints no second identity');
  assert.equal(indexedWorldRecordEntity(state, rid), afterReload[0]);
});

// W5 D — load the same envelope twice, save again, reload: bindings and ownership stay stable
// across the double round-trip, and the next real destruction (combat.kill, whose
// entity:killed fan-out is what world.js turns into the durable outcome) lands on that record.
test('W5 D: double round-trip keeps one binding and the kill lands on that record', () => {
  const { sim, state, saveOwner } = scene();
  const owner = Object.create(combat);
  owner.init(sim.registry.ctx);
  const rid = 'wr-w5-d';
  sim.spawn({
    type: 'ship', team: 2, pos: { x: 10, z: 20 }, homeSectorId: 'sector_helios_prime',
    flags: { persistent: true },
    data: { worldRecordId: rid, stableId: 'carrier-w5-d', homeSectorId: 'sector_helios_prime' },
  });
  const holders = () => state.entityList.filter(
    (e) => e && e.alive !== false && e.data && e.data.worldRecordId === rid);

  const snapshot1 = save._serializeEntities.call(saveOwner);
  const rows1 = snapshot1.persistent.filter((r) => r.data && r.data.worldRecordId === rid);
  assert.equal(rows1.length, 1, 'the durable actor serializes once');
  assert.equal(rows1[0].data.stableId, 'carrier-w5-d', 'saved ownership carries the stableId');

  save._spawnPersistentEntities.call(saveOwner, snapshot1.persistent, new Map());
  const remap2 = new Map();
  save._spawnPersistentEntities.call(saveOwner, snapshot1.persistent, remap2);
  assert.equal(holders().length, 1, 'loading the same envelope twice leaves one carrier');
  assert.equal(remap2.get(String(rows1[0].id)), holders()[0].id, 'second load remaps onto the one carrier');
  assert.equal(indexedWorldRecordEntity(state, rid), holders()[0], 'live index binds the record to the carrier');
  assert.equal(state.entityIndex.byWorldRecordIdCount.get(rid), 1, 'live index counts one holder');

  const snapshot2 = save._serializeEntities.call(saveOwner);
  const rows2 = snapshot2.persistent.filter((r) => r.data && r.data.worldRecordId === rid);
  assert.equal(rows2.length, 1, 'the re-saved envelope still carries one copy');
  assert.deepEqual([rows2[0].pos.x, rows2[0].pos.z], [10, 20], 're-saved body is stable across the round-trip');
  assert.equal(rows2[0].flags.persistent, true, 're-saved ownership keeps the persistent mark');

  save._clearEntities.call(saveOwner);
  assert.equal(holders().length, 0, 'clear leaves no carrier behind');
  save._spawnPersistentEntities.call(saveOwner, snapshot2.persistent, new Map());
  assert.equal(holders().length, 1, 'reload restores exactly one carrier');
  const carrier = holders()[0];
  assert.equal(carrier.flags.persistent, true, 'restored ownership keeps the persistent mark');
  assert.equal(indexedWorldRecordEntity(state, rid), carrier, 'live index rebinds the record to the reloaded carrier');
  assert.equal(state.entityIndex.byWorldRecordIdCount.get(rid), 1, 'live index counts one holder after reload');

  owner.kill(carrier, null);
  assert.equal(carrier.alive, false, 'the real kill path destroys the restored carrier');
  const bag = state.world.records.byId;
  assert.equal(bag[rid].outcome, 'destroyed', 'the destruction outcome lands on the same record');
  assert.equal(bag[rid].alive, false, 'the record is retired with its carrier');
  assert.deepEqual(Object.keys(bag), [rid], 'no orphan twin record takes the outcome');
});


test('a restored asteroid consumes its dormant field twin and stale stable-key copies collapse', () => {
  const { state, saveOwner } = scene();
  const data = {
    typeId: 'ast_common_rock', fieldId: 'f_helios_starter', asteroidSlotId: '29',
    homeSectorId: 'sector_helios_prime', sectorId: 'sector_helios_prime',
    oreHP: 120, oreHPMax: 200,
  };
  insertAsteroidFieldRock(state, {
    pos: { x: 40, z: 50 }, radius: 8, mass: 200, hull: 120, hullMax: 200,
    homeSectorId: 'sector_helios_prime', data: { ...data },
  });
  const key = 'asteroid:sector_helios_prime:f_helios_starter:29';
  const savedAsteroid = (id, x) => ({
    id, type: 'asteroid', alive: true, pos: { x, z: 50 }, vel: { x: 0, z: 0 }, rot: 0,
    radius: 8, mass: 200, hull: 120, hullMax: 200, collides: true,
    homeSectorId: 'sector_helios_prime', stableEntityKey: key,
    flags: { persistent: true }, physicsBody: { radius: 8 }, data: { ...data },
  });
  const remap = new Map();
  save._spawnPersistentEntities.call(saveOwner, [savedAsteroid(9101, 40), savedAsteroid(9102, 44)], remap);

  const remainingRows = (state.world.asteroidField.rocks || []).filter((row) => row
    && row.data && row.data.fieldId === 'f_helios_starter' && row.data.asteroidSlotId === '29');
  assert.equal(remainingRows.length, 0, 'restore consumes the regenerated dormant row');
  const live = state.entityList.filter((e) => e && e.alive !== false && e.type === 'asteroid'
    && e.data && e.data.fieldId === 'f_helios_starter' && e.data.asteroidSlotId === '29');
  assert.equal(live.length, 1, 'one stable asteroid identity restores as one live body');
  assert.equal(remap.get('9102'), live[0].id, 'the stale duplicate generation remaps onto the carrier');
});

test('pilot ownership moves once without changing persistent custody or marking unrelated bodies', () => {
  const { sim, state } = scene();
  const first = sim.spawn({ type: 'ship', pos: { x: 0, z: 0 } });
  const next = sim.spawn({ type: 'ship', pos: { x: 3, z: 1 } });
  const rock = sim.spawn({ type: 'asteroid', pos: { x: 5, z: 1 } });
  const oldFlag = rock.isPlayer;
  const before = JSON.stringify(state.player);
  assert.ok(assignPilotSeat(state, first));
  assert.ok(assignPilotSeat(state, next));
  assert.ok(assignPilotSeat(state, next));
  assert.equal(state.playerId, next.id);
  assert.equal(first.isPlayer, false);
  assert.equal(next.isPlayer, true);
  assert.equal(rock.isPlayer, oldFlag);
  assert.equal(JSON.stringify(state.player), before);
});

test('Continue rebinds a wreck to its new life and only the displayed recovery can charge it', () => {
  const { state, saveOwner, sim } = scene();
  const owner = Object.create(combat);
  owner.init(sim.registry.ctx);
  // A damaged capture journal is a permanent fail-closed marker, even after a restore.
  state.player.shipControlTransfers = { version: 0, receipts: [] };
  const before = JSON.stringify(state.player);
  const wreck = { type: 'ship', isPlayer: true, alive: false, hull: 0, hullMax: 50,
    flags: { defeated: true }, pos: { x: 2, z: 2 }, data: { defId: 'ship_kestrel' } };
  const receipt = { tick: 77, recovery: { costCr: 100, stationId: 'station_helios' } };
  const charges = [];
  const failures = [];
  sim.bus.on('economy:chargeCredits', p => charges.push(p.amount));
  sim.bus.on('player:recoveryFailed', p => failures.push(p.reason));
  const request = operationId => sim.bus.emit('player:recoveryRequested', { source: 'after_action', operationId });
  const differ = createDomainDiffer();
  const readReport = tick => {
    const update = differ.diff(state, tick).updates.find(row => row.segs.join('.') === 'combat.lastPlayerDefeat');
    assert.ok(update, 'the new wreck is published even when the saved receipt is identical');
    assert.equal(Object.hasOwn(receipt, 'recoveryOperationId'), false, 'the durable receipt stays unchanged');
    const ui = { state: { playerId: state.playerId, entities: new Map(), combat: { lastPlayerDefeat: update.v } } };
    const key = afterActionOperationId(ui);
    assert.ok(key);
    return key;
  };
  const restore = () => {
    save._spawnPlayer.call(saveOwner, wreck);
    state.combat.lastPlayerDefeat = receipt;
    sim.bus.emit('save:loaded', {});
    return state.entities.get(state.playerId);
  };
  const original = restore();
  const stale = readReport(0);
  save._clearEntities.call(saveOwner);
  const restored = restore();
  assert.equal(restored.id, original.id);
  assert.notEqual(restored.occupantGeneration, original.occupantGeneration);
  assert.equal(JSON.stringify(state.player), before, 'seat restoration never rewrites persistent player data');
  request(stale);
  assert.deepEqual(failures, ['stale_action']);
  assert.deepEqual(charges, []);
  assert.equal(restored.flags.defeated, true);
  const current = readReport(1);
  assert.notEqual(current, stale);
  request(current);
  request(current);
  assert.equal(restored.alive, true);
  assert.equal(restored.hull, restored.hullMax);
  assert.deepEqual(charges, [100]);
  assert.deepEqual(state.player.shipControlTransfers, { version: 0, receipts: [] });
});

test('a pending decision cannot revive a replacement body even if the numeric seat is reused', () => {
  const { state, saveOwner, sim } = scene();
  const owner = Object.create(combat);
  owner.init(sim.registry.ctx);
  const wreck = { type: 'ship', flags: { defeated: true }, pos: { x: 2, z: 2 } };
  save._spawnPlayer.call(saveOwner, wreck);
  state.combat.lastPlayerDefeat = { tick: 50, recovery: { costCr: 100 } };
  sim.bus.emit('save:loaded', {});
  const oldId = state.playerId;
  save._clearEntities.call(saveOwner);
  save._spawnPlayer.call(saveOwner, wreck);
  assert.equal(state.playerId, oldId);
  assert.equal(owner.recoverPendingPlayer().reason, 'stale_action');
  assert.equal(state.entities.get(oldId).flags.defeated, true);
});
