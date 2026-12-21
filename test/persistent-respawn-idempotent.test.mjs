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
