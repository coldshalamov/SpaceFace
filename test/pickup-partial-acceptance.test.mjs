// Synchronous pickup acceptance regressions for cargo, physics, and mining collection owners.

import test from 'node:test';
import assert from 'node:assert/strict';

import { createBus } from '../src/core/eventBus.js';
import { makeEntity } from '../src/core/entity.js';
import {
  resolvePickupAcceptance,
  successfulPickupAmount,
} from '../src/core/pickupAcceptance.js';
import { physics } from '../src/core/physics.js';
import { buildStepSpatialQuery } from '../src/core/spatialQuery.js';
import { addCargo, cargo, removeCargo, unitsPerSlotFor } from '../src/systems/cargo.js';
import { CARGO_SLOTS } from '../src/data/cargoSlots.js';
import { mining } from '../src/systems/mining.js';
import { presentationOrchestrator } from '../src/systems/presentationOrchestrator.js';
import { pickupFloatingTextSpec } from '../src/ui/floatingText.js';
import { audio } from '../src/audio/audioSystem.js';
import { vfx } from '../src/render/vfx.js';
import { resolveAdditionalActionVfxReceipt } from '../src/render/vfx/actionEventRecipes.js';

const COMMODITY_ID = 'cmdty_scrap_metal';
const DT = 1 / 60;

function entity(spec, id) {
  const value = makeEntity(spec);
  value.id = id;
  return value;
}

function baseState(openUnits, amount) {
  // capVolume no longer controls admission: the slot bag (production minSlots x the commodity's real stack size) is the only hard cap. Prefill via real addCargo so exactly `openUnits` units of scrap fit; startingStock lets tests assert deltas instead of assuming an empty hold.
  const player = entity({
    type: 'ship', team: 0, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 },
    radius: 8, data: { intent: {}, miningBeam: { tierId: 'beam_mk1' } },
  }, 1);
  const pickup = entity({
    type: 'pickup', pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, radius: 2.2,
    data: { kind: 'cargo', commodityId: COMMODITY_ID, amount },
  }, 2);
  const state = {
    mode: 'flight',
    simTime: 0,
    tick: 0,
    rng: () => 0.5,
    playerId: player.id,
    player: {
      cargo: { items: {}, usedVolume: 0, usedMass: 0, capVolume: 0, capMass: 100 },
      moduleInventory: [],
      magnetRange: 0,
      miningBeam: { tierId: 'beam_mk1' },
    },
    input: { fireGroup: 0 },
    entities: new Map([[player.id, player], [pickup.id, pickup]]),
    entityList: [player, pickup],
    entityIndex: {
      __spacefaceEntityIndexV1: true,
      ready: true,
      pickups: [pickup],
      shipLike: [player],
      collidable: [player, pickup],
      asteroids: [],
    },
  };
  const capacity = CARGO_SLOTS.minSlots * unitsPerSlotFor(state, COMMODITY_ID);
  const open = Number.isFinite(openUnits) ? Math.max(0, Math.floor(openUnits)) : capacity;
  const startingStock = Math.max(0, capacity - Math.min(open, capacity));
  if (startingStock > 0) addCargo(state, COMMODITY_ID, startingStock);
  return { state, player, pickup, startingStock };
}

function bootPhysics({ openUnits, amount, spatial = false }) {
  const { state, player, pickup, startingStock } = baseState(openUnits, amount);
  const bus = createBus();
  cargo.init({ state, bus, helpers: {} });
  physics.init({ state, bus, helpers: {} });
  const events = [];
  const fullEvents = [];
  bus.on('pickup:collected', (payload) => events.push(structuredClone(payload)));
  bus.on('cargo:full', (payload) => fullEvents.push(structuredClone(payload)));
  function collect() {
    if (spatial) buildStepSpatialQuery(state);
    physics.collectPickups(state);
  }
  return { state, player, pickup, startingStock, events, fullEvents, bus, collect };
}

function assertAcceptance(event, { amount, accepted, rejected }) {
  assert.equal(event.amount, amount);
  assert.equal(event.acceptedAmount, accepted);
  assert.equal(event.rejectedAmount, rejected);
  assert.equal(event.acceptedAmount + event.rejectedAmount, event.amount);
  assert.equal(event.commodityId, COMMODITY_ID);
  if (rejected > 0) assert.ok(event.acceptanceRetryAt > 0);
}

for (const spatial of [false, true]) {
  const route = spatial ? 'spatial physics' : 'full-scan physics';

  test(`${route}: zero capacity leaves the pickup unchanged, then a later full acceptance consumes it once`, () => {
    const h = bootPhysics({ openUnits: 0, amount: 5, spatial });
    h.collect();
    assert.equal(h.pickup.alive, true);
    assert.equal(h.pickup.data.amount, 5);
    assert.equal(h.state.player.cargo.items[COMMODITY_ID], h.startingStock, 'zero acceptance adds nothing');
    assertAcceptance(h.events[0], { amount: 5, accepted: 0, rejected: 5 });
    for (let i = 0; i < 20; i++) h.collect();
    assert.equal(h.events.length, 1, 'retry backoff suppresses an overlap event storm');
    assert.equal(h.fullEvents.length, 1, 'cargo:full emits once during the bounded retry window');

    assert.equal(removeCargo(h.state, COMMODITY_ID, 5), 5, 'make room for the retry');
    h.state.simTime = h.events[0].acceptanceRetryAt;
    h.collect();
    assert.equal(h.pickup.alive, false);
    assert.equal(h.state.player.cargo.items[COMMODITY_ID], h.startingStock, '5 removed then 5 accepted: no duplication');
    assertAcceptance(h.events[1], { amount: 5, accepted: 5, rejected: 0 });
    h.collect();
    assert.equal(h.events.length, 2, 'dead pickup cannot duplicate cargo on a later collection pass');
    assert.equal(h.state.player.cargo.items[COMMODITY_ID], h.startingStock);
  });

  test(`${route}: partial acceptance retains only the rejected remainder and completes without duplication`, () => {
    const h = bootPhysics({ openUnits: 2, amount: 5, spatial });
    h.collect();
    assert.equal(h.pickup.alive, true);
    assert.equal(h.pickup.data.amount, 3);
    assert.equal(h.pickup.data.pickupAcceptanceRetryCollectorId, h.player.id);
    assert.equal(h.state.player.cargo.items[COMMODITY_ID], h.startingStock + 2);
    assertAcceptance(h.events[0], { amount: 5, accepted: 2, rejected: 3 });
    for (let i = 0; i < 20; i++) h.collect();
    assert.equal(h.events.length, 1, 'partial remainder observes the same bounded retry window');
    assert.equal(h.fullEvents.length, 1);

    assert.equal(removeCargo(h.state, COMMODITY_ID, 3), 3, 'make room for the rejected remainder');
    h.state.simTime = h.events[0].acceptanceRetryAt;
    h.collect();
    assert.equal(h.pickup.alive, false);
    assert.equal('pickupAcceptanceRetryAt' in h.pickup.data, false);
    assert.equal('pickupAcceptanceRetryCollectorId' in h.pickup.data, false);
    assert.equal(h.state.player.cargo.items[COMMODITY_ID], h.startingStock + 2, '2 accepted, 3 removed, 3 accepted');
    assertAcceptance(h.events[1], { amount: 3, accepted: 3, rejected: 0 });
  });
}

test('both grid sweep directions pay the same overlapping collectors once, including the remainder', () => {
  for (const manyPickups of [false, true]) {
    const h = bootPhysics({ openUnits: 2, amount: 5, spatial: true });
    const { state, pickup, player } = h;
    // Straddle a cell boundary. The drone can only take the three units the player rejected.
    player.pos.x = 154;
    pickup.pos.x = 164;
    const drone = entity({ type: 'drone', team: 1, pos: { x: 170, z: 0 }, radius: 4 }, 10);
    state.entities.set(drone.id, drone);
    state.entityList.unshift(drone);
    state.entityIndex.shipLike.push(drone);
    if (manyPickups) {
      // In the player's square search window, outside the actual collection circle.
      const corner = entity({ type: 'pickup', pos: { x: 145, z: 9 }, radius: 2,
        data: { kind: 'cargo', commodityId: COMMODITY_ID, amount: 1 } }, 3);
      state.entities.set(corner.id, corner);
      state.entityList.push(corner);
      state.entityIndex.pickups.push(corner);
    }
    h.collect();
    assert.deepEqual(h.events.map(e => [e.collectorId, e.amount]), [[player.id, 5], [drone.id, 3]]);
    assert.equal(pickup.alive, false);
    assert.equal(state.player.cargo.items[COMMODITY_ID], h.startingStock + 2);
    assert.equal(physics._diag.pickupSpatialQueries, manyPickups ? 2 : 1);
  }
});

test('physics pickup collection honors the same partial contract and retry backoff', () => {
  const h = bootPhysics({ openUnits: 2, amount: 5 });
  physics.collectPickups(h.state);
  assert.equal(h.pickup.alive, true);
  assert.equal(h.pickup.data.amount, 3);
  assert.equal(h.pickup.data.pickupAcceptanceRetryCollectorId, h.player.id);
  assert.equal(h.state.player.cargo.items[COMMODITY_ID], h.startingStock + 2);
  assertAcceptance(h.events[0], { amount: 5, accepted: 2, rejected: 3 });

  for (let i = 0; i < 20; i++) physics.collectPickups(h.state);
  assert.equal(h.events.length, 1);
  assert.equal(h.fullEvents.length, 1);

  assert.equal(removeCargo(h.state, COMMODITY_ID, 3), 3, 'make room for the rejected remainder');
  h.state.simTime = h.events[0].acceptanceRetryAt;
  physics.collectPickups(h.state);
  assert.equal(h.pickup.alive, false);
  assert.equal('pickupAcceptanceRetryAt' in h.pickup.data, false);
  assert.equal('pickupAcceptanceRetryCollectorId' in h.pickup.data, false);
  assert.equal(h.state.player.cargo.items[COMMODITY_ID], h.startingStock + 2, '2 accepted, 3 removed, 3 accepted');
  assertAcceptance(h.events[1], { amount: 3, accepted: 3, rejected: 0 });
});

test('physics retry belongs only to the rejecting collector, preserving player-first and NPC-first races', () => {
  const playerFirst = bootPhysics({ openUnits: 2, amount: 5 });
  const raider = entity({
    type: 'ship', team: 1, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, radius: 8,
  }, 9);
  playerFirst.state.entities.set(raider.id, raider);
  playerFirst.state.entityList.push(raider);
  playerFirst.state.entityIndex.shipLike = [playerFirst.player, raider];

  playerFirst.collect();
  assert.equal(playerFirst.events.length, 2, 'NPC can take the remainder in the same collection pass');
  assertAcceptance(playerFirst.events[0], { amount: 5, accepted: 2, rejected: 3 });
  assert.equal(playerFirst.events[1].collectorId, raider.id);
  assert.equal(playerFirst.events[1].amount, 3);
  assert.equal('acceptedAmount' in playerFirst.events[1], false, 'NPC remains a legacy full consumer');
  assert.equal(playerFirst.pickup.alive, false);
  assert.equal(playerFirst.state.player.cargo.items[COMMODITY_ID], playerFirst.startingStock + 2);
  assert.equal('pickupAcceptanceRetryAt' in playerFirst.pickup.data, false);
  assert.equal('pickupAcceptanceRetryCollectorId' in playerFirst.pickup.data, false);

  const npcFirst = bootPhysics({ openUnits: 5, amount: 5, spatial: true });
  const drone = entity({
    type: 'drone', team: 1, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, radius: 4,
  }, 10);
  npcFirst.state.entities.set(drone.id, drone);
  npcFirst.state.entityList.push(drone);
  npcFirst.state.entityIndex.shipLike = [drone, npcFirst.player];

  npcFirst.collect();
  assert.equal(npcFirst.events.length, 1);
  assert.equal(npcFirst.events[0].collectorId, drone.id);
  assert.equal(npcFirst.pickup.alive, false);
  assert.equal(npcFirst.state.player.cargo.items[COMMODITY_ID], npcFirst.startingStock, 'later player overlap cannot duplicate NPC custody');
});

test('legacy saved retry deadlines are player-owned but do not reserve the pickup from another collector', () => {
  const h = bootPhysics({ openUnits: 0, amount: 4 });
  h.pickup.data.pickupAcceptanceRetryAt = 8;
  h.collect();
  assert.equal(h.events.length, 0, 'old deadline without collector still suppresses the player');

  const npc = entity({
    type: 'ship', team: 1, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, radius: 8,
  }, 11);
  h.state.entities.set(npc.id, npc);
  h.state.entityList.push(npc);
  h.state.entityIndex.shipLike = [h.player, npc];
  h.collect();
  assert.equal(h.events.length, 1);
  assert.equal(h.events[0].collectorId, npc.id);
  assert.equal(h.pickup.alive, false);
  assert.equal('pickupAcceptanceRetryAt' in h.pickup.data, false);
  assert.equal('pickupAcceptanceRetryCollectorId' in h.pickup.data, false);
});

function bootMining({ openUnits, amount }) {
  const { state, player, pickup, startingStock } = baseState(openUnits, amount);
  // A named prospector's lot retains its physical remainder. Ordinary loose
  // scrap instead pays the rejected portion as credits (covered below).
  pickup.data.richLotSource = { lotId: 'claim:helios', richQty: amount, lotQty: amount };
  const bus = createBus();
  const registry = { get(name) { return name === 'cargo' ? cargo : null; } };
  // Production listener order: mining registers before cargo, sees the real cargo owner in the
  // registry, and yields; cargo then mutates the same synchronous payload before emit returns.
  mining.init({ state, bus, helpers: {}, registry });
  cargo.init({ state, bus, helpers: {} });
  const events = [];
  const fullEvents = [];
  bus.on('pickup:collected', (payload) => events.push(structuredClone(payload)));
  bus.on('cargo:full', (payload) => fullEvents.push(structuredClone(payload)));
  return { state, player, pickup, startingStock, events, fullEvents, bus, collect: () => mining.update(DT, state) };
}

test('the vacuum pays only loose scrap that did not fit and never pays it twice', () => {
  const h = bootMining({ openUnits: 2, amount: 5 });
  delete h.pickup.data.richLotSource;
  const conversions = [], grants = [];
  h.bus.on('loot:overflowConverted', e => conversions.push(e));
  h.bus.on('economy:grantCredits', e => grants.push(e));
  h.collect();
  h.collect();
  assert.equal(h.pickup.alive, false);
  assert.equal(h.state.player.cargo.items[COMMODITY_ID], h.startingStock + 2);
  assert.deepEqual(conversions.map(c => c.units), [3]);
  assert.deepEqual(grants.map(g => g.amount), [conversions[0].credits]);
  assert.ok(grants[0].amount > 0);
});

test('mining direct overlap preserves zero/partial remainder and later consumes only what cargo accepts', () => {
  const h = bootMining({ openUnits: 2, amount: 5 });
  h.collect();
  assert.equal(h.pickup.alive, true);
  assert.equal(h.pickup.data.amount, 3);
  assert.equal(h.pickup.data.pickupAcceptanceRetryCollectorId, h.player.id);
  assert.equal(h.state.player.cargo.items[COMMODITY_ID], h.startingStock + 2);
  assertAcceptance(h.events[0], { amount: 5, accepted: 2, rejected: 3 });

  for (let i = 0; i < 20; i++) h.collect();
  assert.equal(h.events.length, 1, 'partial overlap cannot emit again inside the retry window');
  assert.equal(h.fullEvents.length, 1);

  h.state.simTime = h.events[0].acceptanceRetryAt;
  h.collect();
  assert.equal(h.pickup.alive, true, 'zero acceptance on the now-full hold leaves the remainder live');
  assert.equal(h.pickup.data.amount, 3);
  assert.equal(h.state.player.cargo.items[COMMODITY_ID], h.startingStock + 2);
  assertAcceptance(h.events[1], { amount: 3, accepted: 0, rejected: 3 });
  for (let i = 0; i < 20; i++) h.collect();
  assert.equal(h.events.length, 2, 'zero acceptance is also backoff bounded');
  assert.equal(h.fullEvents.length, 2);

  assert.equal(removeCargo(h.state, COMMODITY_ID, 3), 3, 'make room for the rejected remainder');
  h.state.simTime = h.events[1].acceptanceRetryAt;
  h.collect();
  assert.equal(h.pickup.alive, false);
  assert.equal('pickupAcceptanceRetryAt' in h.pickup.data, false);
  assert.equal('pickupAcceptanceRetryCollectorId' in h.pickup.data, false);
  assert.equal(h.state.player.cargo.items[COMMODITY_ID], h.startingStock + 2, '2 accepted, 3 removed, 3 accepted');
  assertAcceptance(h.events[2], { amount: 3, accepted: 3, rejected: 0 });
  h.collect();
  assert.equal(h.events.length, 3);
  assert.equal(h.state.player.cargo.items[COMMODITY_ID], h.startingStock + 2);
});

test('mining beam pickup collection publishes the same downstream acceptance receipt and retains remainder', () => {
  const h = bootMining({ openUnits: 2, amount: 5 });
  h.pickup.pos.set(10, 0, 0);
  mining._activeBeamLine = { ax: 0, az: 0, bx: 20, bz: 0 };

  const partial = mining._collectPickupOnBeamLine(h.pickup, h.player);
  assert.equal(partial.accepted, 2);
  assert.equal(h.pickup.alive, true);
  assert.equal(h.pickup.data.amount, 3);
  assert.equal(h.pickup.data.pickupAcceptanceRetryCollectorId, h.player.id);
  assert.equal(h.state.player.cargo.items[COMMODITY_ID], h.startingStock + 2);
  assertAcceptance(h.events[0], { amount: 5, accepted: 2, rejected: 3 });

  const deferred = mining._collectPickupOnBeamLine(h.pickup, h.player);
  assert.equal(deferred.deferred, true);
  assert.equal(h.events.length, 1, 'beam contact honors the same no-storm retry window');

  assert.equal(removeCargo(h.state, COMMODITY_ID, 3), 3, 'make room for the rejected remainder');
  h.state.simTime = h.events[0].acceptanceRetryAt;
  const completed = mining._collectPickupOnBeamLine(h.pickup, h.player);
  assert.equal(completed.accepted, 3);
  assert.equal(h.pickup.alive, false);
  assert.equal('pickupAcceptanceRetryAt' in h.pickup.data, false);
  assert.equal('pickupAcceptanceRetryCollectorId' in h.pickup.data, false);
  assert.equal(h.state.player.cargo.items[COMMODITY_ID], h.startingStock + 2, '2 accepted, 3 removed, 3 accepted');
  assertAcceptance(h.events[1], { amount: 3, accepted: 3, rejected: 0 });
});

test('mining overlap and beam retries are player-scoped, including legacy saved deadlines', () => {
  for (const route of ['overlap', 'beam']) {
    const foreignRetry = bootMining({ openUnits: 4, amount: 4 });
    foreignRetry.pickup.data.pickupAcceptanceRetryAt = 10;
    foreignRetry.pickup.data.pickupAcceptanceRetryCollectorId = 99;
    if (route === 'beam') {
      foreignRetry.pickup.pos.set(10, 0, 0);
      mining._activeBeamLine = { ax: 0, az: 0, bx: 20, bz: 0 };
      const accepted = mining._collectPickupOnBeamLine(foreignRetry.pickup, foreignRetry.player);
      assert.equal(accepted.accepted, 4);
    } else {
      foreignRetry.collect();
    }
    assert.equal(foreignRetry.events.length, 1, `${route} ignores another collector's retry`);
    assert.equal(foreignRetry.pickup.alive, false);
    assert.equal('pickupAcceptanceRetryAt' in foreignRetry.pickup.data, false);
    assert.equal('pickupAcceptanceRetryCollectorId' in foreignRetry.pickup.data, false);

    const legacyPlayerRetry = bootMining({ openUnits: 4, amount: 4 });
    legacyPlayerRetry.pickup.data.pickupAcceptanceRetryAt = 10;
    if (route === 'beam') {
      legacyPlayerRetry.pickup.pos.set(10, 0, 0);
      mining._activeBeamLine = { ax: 0, az: 0, bx: 20, bz: 0 };
      const deferred = mining._collectPickupOnBeamLine(legacyPlayerRetry.pickup, legacyPlayerRetry.player);
      assert.equal(deferred.deferred, true);
    } else {
      legacyPlayerRetry.collect();
    }
    assert.equal(legacyPlayerRetry.events.length, 0, `${route} treats old deadline as player-owned`);
    assert.equal(legacyPlayerRetry.pickup.alive, true);
  }
});

test('non-finite, non-positive, and missing pickup quantities fail closed without events or cargo', () => {
  const invalidAmounts = [
    undefined,
    Number.NaN,
    Number.POSITIVE_INFINITY,
    Number.NEGATIVE_INFINITY,
    -4,
    0,
    0.5,
    '5',
    true,
  ];
  for (const amount of invalidAmounts) {
    const scan = bootPhysics({ openUnits: 20, amount });
    scan.collect();
    assert.equal(scan.pickup.alive, false, `full-scan invalid amount ${String(amount)}`);
    assert.equal(scan.events.length, 0);
    assert.equal(scan.state.player.cargo.items[COMMODITY_ID], scan.startingStock, 'invalid amount adds nothing');
    assert.equal(addCargo(scan.state, COMMODITY_ID, amount), 0);

    const pair = bootPhysics({ openUnits: 20, amount });
    physics.collectPickups(pair.state);
    assert.equal(pair.pickup.alive, false, `pair invalid amount ${String(amount)}`);
    assert.equal(pair.events.length, 0);
    assert.equal(pair.state.player.cargo.items[COMMODITY_ID], pair.startingStock, 'invalid amount adds nothing');

    const mine = bootMining({ openUnits: 20, amount });
    mine.collect();
    assert.equal(mine.pickup.alive, false, `mining invalid amount ${String(amount)}`);
    assert.equal(mine.events.length, 0);
    assert.equal(mine.state.player.cargo.items[COMMODITY_ID], mine.startingStock, 'invalid amount adds nothing');
  }
});

test('cargo rejects forged invalid pickup payloads and invalid module events without minting or feedback authority', () => {
  const h = bootPhysics({ openUnits: 20, amount: 1 });
  for (const amount of [undefined, Number.NaN, Number.POSITIVE_INFINITY, -1, 0, '5', true]) {
    const payload = {
      pickupId: 700,
      collectorId: h.player.id,
      kind: 'cargo',
      amount,
      commodityId: COMMODITY_ID,
      pos: { x: 0, z: 0 },
    };
    h.bus.emit('pickup:collected', payload);
    assert.equal(payload.acceptedAmount, 0);
    assert.equal(payload.rejectedAmount, 0);
    assert.equal(payload.invalidAmount, true);
  }
  const missingQuantity = {
    pickupId: 701,
    collectorId: h.player.id,
    kind: 'module',
    commodityId: 'module_missing_qty',
    pos: { x: 0, z: 0 },
  };
  h.bus.emit('pickup:collected', missingQuantity);
  assert.equal(missingQuantity.acceptedAmount, 0);
  assert.equal(missingQuantity.rejectedAmount, 0);
  assert.equal(missingQuantity.invalidAmount, true);
  assert.equal(successfulPickupAmount(missingQuantity), 0);
  assert.equal(pickupFloatingTextSpec(missingQuantity), null);

  const missingIdentity = {
    pickupId: 702,
    collectorId: h.player.id,
    kind: 'module',
    amount: 1,
    commodityId: '',
    pos: { x: 0, z: 0 },
  };
  h.bus.emit('pickup:collected', missingIdentity);
  assert.equal(missingIdentity.acceptedAmount, 0);
  assert.equal(missingIdentity.rejectedAmount, 1);
  assert.equal(missingIdentity.invalidAmount, true);
  assert.equal(successfulPickupAmount(missingIdentity), 0);
  assert.equal(pickupFloatingTextSpec(missingIdentity), null);
  assert.equal(h.state.player.cargo.items[COMMODITY_ID], h.startingStock, 'forged payloads mint nothing');
  assert.equal(h.state.player.moduleInventory.length, 0);
});

test('player module acceptance is explicit while NPC pickup consumers retain legacy full-consume behavior', () => {
  const moduleHarness = bootPhysics({ openUnits: 0, amount: 1 });
  moduleHarness.pickup.data.kind = 'module';
  moduleHarness.pickup.data.commodityId = 'module_fixture';
  moduleHarness.collect();
  assert.equal(moduleHarness.pickup.alive, false);
  assert.equal(moduleHarness.state.player.moduleInventory.length, 1);
  assert.equal(moduleHarness.events[0].acceptedAmount, 1);
  assert.equal(moduleHarness.events[0].rejectedAmount, 0);

  const npcHarness = bootPhysics({ openUnits: 5, amount: 4 });
  const npc = entity({ type: 'ship', team: 1, pos: { x: 0, z: 0 }, radius: 8 }, 9);
  npcHarness.state.entities.set(npc.id, npc);
  npcHarness.state.entityList.push(npc);
  npcHarness.state.entityIndex.shipLike = [npc];
  npcHarness.collect();
  assert.equal(npcHarness.pickup.alive, false);
  assert.equal(npcHarness.state.player.cargo.items[COMMODITY_ID], npcHarness.startingStock, 'NPC consumption leaves the player hold untouched');
  assert.equal(npcHarness.events[0].collectorId, npc.id);
  assert.equal('acceptedAmount' in npcHarness.events[0], false);
  assert.equal('rejectedAmount' in npcHarness.events[0], false);
});

for (const spatial of [false, true]) {
  test(`a player-reserved pickup survives NPC overlap and still collects for the player (${spatial ? 'spatial' : 'full-scan'})`, () => {
    const h = bootPhysics({ openUnits: 5, amount: 1, spatial });
    h.pickup.data.playerCollectOnly = true;
    const npc = entity({ type: 'ship', team: 1, pos: { x: 0, z: 0 }, radius: 8 }, 9);
    h.state.entities.set(npc.id, npc);
    h.state.entityList.push(npc);
    h.state.entityIndex.shipLike = [npc];
    h.collect();
    assert.equal(h.pickup.alive, true, 'an NPC hull cannot eat a reserved world object');
    assert.equal(h.events.length, 0, 'a blocked collector fires no collection event');

    h.state.entityIndex.shipLike = [npc, h.player];
    h.collect();
    assert.equal(h.pickup.alive, false);
    assert.equal(h.state.player.cargo.items[COMMODITY_ID], h.startingStock + 1);
    assert.equal(h.events.length, 1);
    assert.equal(h.events[0].collectorId, h.player.id);
  });
}

test('explicit zero acceptance cannot fake text, audio, or mining presentation activity', () => {
  const zero = {
    pickupId: 800,
    collectorId: 1,
    kind: 'ore',
    commodityId: 'cmdty_ore_iron',
    amount: 9,
    acceptedAmount: 0,
    rejectedAmount: 9,
    pos: { x: 2, z: 3 },
  };
  const partial = { ...zero, pickupId: 801, acceptedAmount: 2, rejectedAmount: 7 };
  const legacy = {
    pickupId: 802,
    collectorId: 1,
    kind: 'ore',
    commodityId: 'cmdty_ore_iron',
    amount: 3,
    pos: { x: 2, z: 3 },
  };

  assert.equal(successfulPickupAmount(zero), 0);
  assert.equal(successfulPickupAmount(partial), 2);
  assert.equal(successfulPickupAmount(legacy), 3, 'absence of both fields preserves legacy consume');
  assert.deepEqual(resolvePickupAcceptance({ amount: 5, rejectedAmount: 3 }), {
    requested: 5,
    accepted: 0,
    rejected: 5,
    successfulAmount: 0,
    legacyFullConsume: false,
  }, 'a rejected-only payload cannot infer or fake an accepted amount');

  presentationOrchestrator.state = { playerId: 1, tick: 47 };
  presentationOrchestrator._lastMiningCargoTick = -Infinity;
  presentationOrchestrator._onMiningPickupCollected(zero);
  assert.equal(presentationOrchestrator._lastMiningCargoTick, -Infinity);
  presentationOrchestrator._onMiningPickupCollected(partial);
  assert.equal(presentationOrchestrator._lastMiningCargoTick, 47);

  assert.equal(pickupFloatingTextSpec(zero), null);
  assert.deepEqual(pickupFloatingTextSpec(partial), {
    qty: 2,
    text: '+2 Iron Ore',
    cls: 'sf-ft--ore',
  });
  assert.equal(pickupFloatingTextSpec(legacy).text, '+3 Iron Ore');

  const originalPlay = audio.play;
  const plays = [];
  try {
    audio.play = (...args) => { plays.push(args); };
    audio._onPickupCollected(zero);
    assert.equal(plays.length, 0);
    audio._onPickupCollected(partial);
    audio._onPickupCollected(legacy);
    assert.equal(plays.length, 2);
  } finally {
    audio.play = originalPlay;
  }

});

test('pickup VFX resolves into the exact winning collector and only legacy receipts fall back to player', () => {
  const player = entity({ type: 'ship', team: 0, pos: { x: 0, z: 0 } }, 1);
  const raider = entity({ type: 'ship', team: 1, pos: { x: 54, z: -12 } }, 9);
  const entities = new Map([[player.id, player], [raider.id, raider]]);
  const state = { playerId: player.id, entities };
  const base = {
    pickupId: 900,
    kind: 'cargo',
    commodityId: COMMODITY_ID,
    amount: 2,
    pos: { x: 10, z: 3 },
  };

  // The live receipt seam is the ActionVfx recipe: it resolves collectorId (falling back to the
  // player only when the receipt carries none) and lands the effect on that hull's surface.
  const won = resolveAdditionalActionVfxReceipt('pickup:collected', { ...base, collectorId: raider.id }, state);
  assert.ok(won, 'a successful pickup receipt must resolve to a live effect');
  assert.equal(won.targetId, raider.id, 'the effect must attach to the hull that won the pickup');
  const aWon = Math.atan2(base.pos.z - raider.pos.z, base.pos.x - raider.pos.x);
  assert.ok(Math.abs(won.pos.x - (raider.pos.x + Math.cos(aWon) * (raider.radius || 6))) < 1e-6
    && Math.abs(won.pos.z - (raider.pos.z + Math.sin(aWon) * (raider.radius || 6))) < 1e-6,
    `the effect must land on the winning collector's surface, got ${JSON.stringify(won.pos)}`);

  const legacy = resolveAdditionalActionVfxReceipt('pickup:collected', { ...base, pickupId: 901 }, state);
  assert.ok(legacy && legacy.targetId === player.id, 'a receipt with no collector falls back to the player');

  const missing = resolveAdditionalActionVfxReceipt('pickup:collected', { ...base, pickupId: 902, collectorId: 999 }, state);
  assert.equal(missing, null, 'an explicit missing collector cannot fabricate player collection');
});

test('partial acceptance shrinks every quantity mirror the remainder pod carries', () => {
  // richLotSource.richQty/lotQty, freightCustodyPod.qty, and salvagePool[commodityId] all
  // describe the same physical units data.amount counts. A partial collect must shrink all
  // of them with the remainder or raw readers over-report the residual — the mirror defect
  // on the NXI-020 residual: richQty stayed at the offered quantity while the pod had
  // physically shrunk, so the next collection could mis-report provenance the units no
  // longer had.
  const stampMirrors = (pickup, tag) => {
    pickup.data.richLotSource = {
      lotId: `mirror-lot:${tag}`, provenanceId: `prov:mirror:${tag}`,
      richQty: 5, lotQty: 5, sourceKind: 'recovered',
    };
    pickup.data.freightCustodyPod = { custodyId: `custody:${tag}`, qty: 5 };
    pickup.data.salvagePool = { [COMMODITY_ID]: 5 };
  };
  const assertMirrors = (pickup, tag) => {
    assert.equal(pickup.data.amount, 3, `${tag}: the physical remainder`);
    assert.equal(pickup.data.richLotSource.richQty, 3, `${tag}: rich provenance follows the remainder`);
    assert.equal(pickup.data.richLotSource.lotQty, 3, `${tag}: the lot mirror follows the remainder`);
    assert.equal(pickup.data.richLotSource.lotId, `mirror-lot:${tag}`, `${tag}: the parent lot id survived`);
    assert.equal(pickup.data.richLotSource.provenanceId, `prov:mirror:${tag}`, `${tag}: provenance survived`);
    assert.equal(pickup.data.freightCustodyPod.qty, 3, `${tag}: the custody annotation IS the pod quantity`);
    assert.equal(pickup.data.freightCustodyPod.custodyId, `custody:${tag}`, `${tag}: custody identity survived`);
    assert.equal(pickup.data.salvagePool[COMMODITY_ID], 3, `${tag}: the scoop pool cannot credit taken units`);
  };

  const phys = bootPhysics({ openUnits: 2, amount: 5 });
  stampMirrors(phys.pickup, 'physics');
  phys.collect();
  assert.equal(phys.pickup.alive, true);
  assert.equal(phys.state.player.cargo.items[COMMODITY_ID], phys.startingStock + 2);
  assertMirrors(phys.pickup, 'physics');

  const mine = bootMining({ openUnits: 2, amount: 5 });
  stampMirrors(mine.pickup, 'mining');
  mine.collect();
  assert.equal(mine.pickup.alive, true);
  assert.equal(mine.state.player.cargo.items[COMMODITY_ID], mine.startingStock + 2);
  assertMirrors(mine.pickup, 'mining');
});

test('mirrors that differ from amount shrink minus-taken, never remainder-set', () => {
  // The provenance mirrors are fractions of a lot, not the pod's count: with amount 5 and
  // richQty 3, accepting 2 must leave richQty 1 (3 − 2 taken), not 3 (the remainder).
  // lotQty drains by the same delta while the custody annotation — which IS the pod's
  // quantity — takes the remainder itself.
  const h = bootPhysics({ openUnits: 2, amount: 5 });
  h.pickup.data.richLotSource = {
    lotId: 'offset-lot', provenanceId: 'prov:offset', richQty: 3, lotQty: 10,
    sourceKind: 'recovered',
  };
  h.pickup.data.freightCustodyPod = { custodyId: 'custody:offset', qty: 5 };
  h.pickup.data.salvagePool = { [COMMODITY_ID]: 5 };
  h.collect();
  assert.equal(h.state.player.cargo.items[COMMODITY_ID], h.startingStock + 2);
  assert.equal(h.pickup.data.amount, 3, 'the physical remainder');
  assert.equal(h.pickup.data.richLotSource.richQty, 1, '3 stamped − 2 taken: not remainder-set');
  assert.equal(h.pickup.data.richLotSource.lotQty, 8, '10 stamped − 2 taken');
  assert.equal(h.pickup.data.freightCustodyPod.qty, 3, 'custody IS the pod quantity: remainder-set');
  assert.equal(h.pickup.data.salvagePool[COMMODITY_ID], 3, 'the pool drains the taken delta');
});

test('frozen mirrors are replaced on data, never mutated in place', () => {
  // The replace-on-data branch: a pod whose mirror records are frozen keeps the frozen
  // originals untouched and receives fresh stamped copies — the pod record itself is the
  // mutable authority the writer swaps through.
  const h = bootPhysics({ openUnits: 2, amount: 5 });
  const rich = Object.freeze({
    lotId: 'frozen-lot', provenanceId: 'prov:frozen', richQty: 5, lotQty: 5,
    sourceKind: 'recovered',
  });
  const custody = Object.freeze({ custodyId: 'custody:frozen', qty: 5 });
  const pool = Object.freeze({ [COMMODITY_ID]: 5 });
  h.pickup.data.richLotSource = rich;
  h.pickup.data.freightCustodyPod = custody;
  h.pickup.data.salvagePool = pool;
  h.collect();
  assert.equal(h.state.player.cargo.items[COMMODITY_ID], h.startingStock + 2);
  assert.equal(h.pickup.data.amount, 3);
  assert.notEqual(h.pickup.data.richLotSource, rich, 'the frozen lot record is replaced');
  assert.equal(h.pickup.data.richLotSource.richQty, 3);
  assert.equal(h.pickup.data.richLotSource.lotQty, 3);
  assert.equal(rich.richQty, 5, 'the frozen original is untouched');
  assert.equal(rich.lotQty, 5);
  assert.notEqual(h.pickup.data.freightCustodyPod, custody, 'the frozen custody record is replaced');
  assert.equal(h.pickup.data.freightCustodyPod.qty, 3);
  assert.equal(h.pickup.data.freightCustodyPod.custodyId, 'custody:frozen');
  assert.equal(custody.qty, 5, 'the frozen original is untouched');
  assert.notEqual(h.pickup.data.salvagePool, pool, 'the frozen pool is replaced on data');
  assert.equal(h.pickup.data.salvagePool[COMMODITY_ID], 3);
  assert.equal(pool[COMMODITY_ID], 5, 'the frozen original is untouched');
  assert.equal(h.pickup.alive, true);
});

test('mining payload scoop keeps data.amount in lockstep with the drained pool entry', () => {
  // Regression for the stale-amount mint: a jettisoned-cargo pod stamps amount and
  // salvagePool[commodityId] at the same figure. A partial scoop that drains only the
  // pool leaves amount stale — the volatile-vent reader would then size a split off
  // units already delivered while the vented child carries the full share.
  const h = bootMining({ openUnits: 2, amount: 5 });
  const pod = entity({
    type: 'payload', pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, radius: 3,
    data: {
      kind: 'cargo',
      commodityId: COMMODITY_ID,
      amount: 5,
      freightCustodyPod: { custodyId: 'custody:scoop', qty: 5 },
      salvagePool: { [COMMODITY_ID]: 5 },
    },
  }, 42);
  h.state.entities.set(pod.id, pod);
  h.state.entityList.push(pod);

  const collected = mining._collectPayload(pod, h.player);
  assert.equal(collected, true);
  assert.equal(h.state.player.cargo.items[COMMODITY_ID], h.startingStock + 2);
  assert.equal(pod.data.salvagePool[COMMODITY_ID], 3, 'the manifest drains by what the hold took');
  assert.equal(pod.data.amount, 3,
    'the pod amount follows the drained entry — a stale amount mints units on the vent path');
  assert.equal(pod.data.freightCustodyPod.qty, 3, 'the custody mirror follows the same drain');
  assert.equal(pod.alive, true);

  assert.equal(removeCargo(h.state, COMMODITY_ID, 3), 3, 'make room for the drained remainder');
  const second = mining._collectPayload(pod, h.player);
  assert.equal(second, true);
  assert.equal(pod.data.amount, 0, 'the emptied pod reconciles: 2 + 3 = the spawned 5');
  assert.equal(pod.alive, false, 'an emptied manifest despawns the body');
  assert.equal(h.state.player.cargo.items[COMMODITY_ID], h.startingStock + 2, '2 accepted, 3 removed, 3 accepted: no units minted or lost');
});
