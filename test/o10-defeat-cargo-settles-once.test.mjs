// O10 (BETA_PLAN_2026-10-23, save-loss risk): a defeat that carries contract freight keeps the
// freight with its contract and takes half of the units nobody else is owed, exactly ONCE.
//
// This drives the REAL defeat path end to end on one bus:
//   combat.kill(player)            -> receipt with the recovery plan, then `player:death`
//   `player:recoveryRequested`     -> combat.recoverPendingPlayer applies the plan verbatim
// and asserts what the player's hold, the contract log and the credit ledger end up as.
import assert from 'node:assert/strict';
import test from 'node:test';

import { hash32, mulberry32 } from '../src/core/rng.js';
import { MISSION_TUNING } from '../src/data/missions.js';
import { buildRecoveryPlan } from '../src/combat/playerDefeat.js';
import { combat } from '../src/systems/combat.js';
import { addCargo, releasableContractUnits } from '../src/systems/cargo.js';
import { missions as missionsProto } from '../src/systems/missions.js';

const GOOD = 'cmdty_salvage_electronics';
const ORE = 'cmdty_ore_iron';

class Bus {
  constructor() { this.handlers = new Map(); this.log = []; }
  on(name, fn) {
    const rows = this.handlers.get(name) || [];
    rows.push(fn);
    this.handlers.set(name, rows);
    return () => this.off(name, fn);
  }
  off(name, fn) {
    this.handlers.set(name, (this.handlers.get(name) || []).filter((entry) => entry !== fn));
  }
  emit(name, payload) {
    this.log.push({ name, payload });
    for (const fn of [...(this.handlers.get(name) || [])]) fn(payload);
  }
}

const events = (bus, name, predicate = () => true) => bus.log
  .filter((entry) => entry.name === name && predicate(entry.payload || {}))
  .map((entry) => entry.payload || {});

function vec(x, z) {
  return {
    x, y: 0, z,
    copy(other) { this.x = other.x; this.y = other.y || 0; this.z = other.z; return this; },
  };
}

function makeWorld() {
  const player = {
    id: 1, type: 'ship', alive: true, team: 0,
    pos: vec(0, 0), prevPos: vec(0, 0), vel: vec(12, -4), rot: 0, flags: {},
    data: { defId: 'ship_kestrel' },
    hull: 0, hullMax: 140, armorHp: 0, armorMax: 30, shield: 0, shieldMax: 55, cap: 0, capMax: 80,
  };
  const attacker = {
    id: 9, type: 'ship', alive: true, team: 1, factionId: 'faction_reach',
    pos: vec(0, 80),
    data: { defId: 'ship_drifter', lootTableId: 'reaver_pirate', shipClass: 'gunship' },
  };
  const state = {
    tick: 300, simTime: 100, mode: 'flight', playerId: 1, seed: 47,
    meta: { seed: 47, playtimeS: 0 },
    settings: { gameplay: { difficulty: 'standard', tutorialHints: false } },
    content: {},
    input: { actions: {} },
    player: {
      credits: 5000, researchPoints: 0, stats: {},
      insurance: { rate: 0.6, deductibleCr: 500, insuredModules: false, lastStationId: 'station_helios' },
      ownedShips: [{ defId: 'ship_kestrel', fittings: [] }],
      activeShipIndex: 0,
      cargo: { items: {}, capVolume: 1000, capMass: 1000, usedVolume: 0, usedMass: 0 },
    },
    missions: {
      boards: {}, active: [], completedLog: [], receipts: [], nextId: 1,
      config: JSON.parse(JSON.stringify(MISSION_TUNING)),
    },
    story: { beatIndex: 0, branch: null, flags: {}, chainProgress: 0, persistentCargo: [] },
    factions: { faction_mts: { rep: 500 } },
    combat: {},
    entities: new Map([[1, player], [9, attacker]]),
    entityList: [player, attacker],
    world: {
      currentSectorId: 'sector_helios_prime',
      activeSector: { stations: [{ stationId: 'station_helios', pos: { x: 320, z: -80 } }] },
    },
    ui: { docked: false, dockedStationId: null, trackedMissionId: null },
    nav: {},
  };
  const bus = new Bus();
  // `combat` is a module singleton: clear the latches an earlier test in this file may have left.
  combat._pendingPlayerRecovery = null;
  combat._recoveryInFlight = false;
  const helpers = { hash32, mulberry32, voice: { say: () => true } };
  const registry = { get: () => null };
  const missions = { ...missionsProto };
  missions.init({ state, bus, helpers, registry });
  combat.init({ state, bus, helpers, registry });
  return { state, bus, player, missions };
}

function acceptSealed(world, id, qty) {
  const offer = {
    id, type: 'cargo_delivery', stationId: 'station_helios', factionId: 'faction_mts',
    params: { cmdtyId: GOOD, qty }, reward_cr: 800, collateral_cr: 0, riskTier: 2,
    destStationId: 'station_beltout', destSectorId: 'sector_ceres_belt', distance: 1200,
    title: `Haul ${qty} to Belt Outpost`, source: 'careerContract', preloadedCargo: true,
  };
  world.bus.emit('mission:offered', offer);
  world.bus.emit('ui:acceptMission', { missionId: offer.id });
  const mission = world.state.missions.active.find((m) => m.sourceOfferId === id);
  assert.ok(mission, `the sealed delivery ${id} is live`);
  return mission;
}

const held = (world, id = GOOD) => world.state.player.cargo.items[id] || 0;

function assertHoldSane(world) {
  const cargo = world.state.player.cargo;
  for (const [id, qty] of Object.entries(cargo.items)) {
    assert.ok(Number.isInteger(qty) && qty >= 0, `hold quantity for ${id} is a non-negative integer (${qty})`);
  }
  assert.ok(cargo.usedVolume >= 0 && cargo.usedMass >= 0, 'hold usage never goes negative');
}

const LETHAL = {
  origin: { kind: 'weapon', id: 'wpn_autocannon_s' },
  packet: { source: { weaponId: 'wpn_autocannon_s' } },
  result: { dominantLayer: 'hull' },
};

const failedFor = (world, mission) => events(world.bus, 'mission:failed', (p) => p.missionId === mission.id);
const receiptsFor = (world, mission) => world.state.missions.receipts.filter((r) => r.missionId === mission.id);
const penaltiesFor = (world) => events(world.bus, 'faction:repDelta', (p) => /^mission_failed:/.test(String(p.reason)));
const recoveryCharges = (world) => events(world.bus, 'economy:chargeCredits', (p) => /^recovery:/.test(String(p.reason)));

test('real defeat: 10 sealed + 2 personal units - the freight stays and only the free units are halved, once', () => {
  const world = makeWorld();
  const mission = acceptSealed(world, 'offer_o10_main', 10);
  assert.equal(held(world), 10, 'the manifest was loaded at accept');
  addCargo(world.state, GOOD, 2); // the pilot's own units of the same good
  assert.equal(held(world), 12);

  const quote = buildRecoveryPlan(world.state, world.player);
  assert.deepEqual(quote.cargoLosses.filter((l) => l.commodityId === GOOD), [{ commodityId: GOOD, qty: 1 }],
    'documented loss: floor(half) of the 2 units the pilot owes nobody');

  // The real kill. A second lethal hit on the same wreck must not settle anything again.
  combat.kill(world.player, 9, LETHAL);
  combat.kill(world.player, 9, LETHAL);

  const deaths = events(world.bus, 'player:death');
  assert.equal(deaths.length, 1, 'one defeat, one player:death');
  assert.deepEqual(deaths[0].recovery.cargoLosses.filter((l) => l.commodityId === GOOD),
    [{ commodityId: GOOD, qty: 1 }], 'the receipt carries the plan recovery will apply verbatim');
  assert.equal(failedFor(world, mission).length, 0, 'a lost ship does not fail a sealed delivery');
  assert.equal(penaltiesFor(world).length, 0);
  assert.equal(held(world), 12, 'nothing is removed at death itself');
  assertHoldSane(world);

  // Recovery (a double click must not charge or strip twice).
  world.bus.emit('player:recoveryRequested', { source: 'after_action' });
  world.bus.emit('player:recoveryRequested', { source: 'duplicate' });

  assert.equal(held(world), 11, 'one personal unit lost, the manifest is whole');
  assertHoldSane(world);
  const respawns = events(world.bus, 'player:respawn');
  assert.equal(respawns.length, 1, 'one respawn');
  assert.equal(respawns[0].cargoLostQty, 1, 'the berth removed exactly the plan loss');
  assert.equal(recoveryCharges(world).length, 1, 'the berth charge lands once');
  assert.equal(events(world.bus, 'economy:grantCredits').length, 0, 'no payout, refund or reward on a lost ship');
  assert.equal(events(world.bus, 'player:recoveryFailed').filter((p) => p.reason === 'no_pending_defeat').length, 1,
    'the repeat request is refused, not applied');

  const live = world.state.missions.active.find((m) => m.id === mission.id);
  assert.ok(live && live.status === 'active', 'the contract is still live');
  assert.equal(releasableContractUnits(world.state, live), 10, 'all 10 freight units are aboard to deliver');

  // A replayed death payload (save/load or a duplicate relay) takes nothing more.
  world.bus.emit('player:death', { ...deaths[0] });
  assert.equal(failedFor(world, mission).length, 0);
  assert.equal(held(world), 11, 'a replayed death does not strip the hold');
  assertHoldSane(world);
});

test('personal cargo of another good follows the half-hold rule; the sealed freight is not touched', () => {
  const world = makeWorld();
  const mission = acceptSealed(world, 'offer_o10_other', 10);
  addCargo(world.state, ORE, 8);

  combat.kill(world.player, 9, LETHAL);
  const death = events(world.bus, 'player:death')[0];
  const lossOf = (id) => (death.recovery.cargoLosses.find((l) => l.commodityId === id) || { qty: 0 }).qty;
  assert.equal(lossOf(GOOD), 0);
  assert.equal(lossOf(ORE), 4, 'half of the 8 personal ore');

  world.bus.emit('player:recoveryRequested', { source: 'after_action' });
  assert.equal(held(world, GOOD), 10);
  assert.equal(held(world, ORE), 4, 'personal ore lost exactly the documented half');
  assert.equal(events(world.bus, 'player:respawn')[0].cargoLostQty, 4);
  assert.equal(failedFor(world, mission).length, 0);
  assertHoldSane(world);
});

test('real defeat: sealed freight beside a personal pile of the same good loses half the pile only', () => {
  const world = makeWorld();
  const mission = acceptSealed(world, 'offer_o10_survives', 4);
  addCargo(world.state, GOOD, 8); // hold of 12: 4 reserved + 8 personal

  combat.kill(world.player, 9, LETHAL);
  assert.equal(failedFor(world, mission).length, 0);
  world.bus.emit('player:recoveryRequested', { source: 'after_action' });
  world.bus.emit('player:recoveryRequested', { source: 'duplicate' });
  assert.equal(held(world), 8, 'one loss of 4 from the 8 personal units');
  const live = world.state.missions.active.find((m) => m.id === mission.id);
  assert.ok(live && live.status === 'active', 'the contract is still live');
  assert.ok(releasableContractUnits(world.state, live) >= 4, 'its 4 freight units are still aboard to deliver');
  assertHoldSane(world);
});

test('real defeat: an accounted manifest reserves only its undelivered part, and still completes', () => {
  const world = makeWorld();
  const mission = acceptSealed(world, 'offer_o10_accounted_remainder', 10);
  assert.deepEqual(world.missions.deliverSealedPortion(mission.id, 6), { ok: true, removed: 6, remaining: 4 });
  assert.equal(addCargo(world.state, GOOD, 4), 4);

  combat.kill(world.player, 9, LETHAL);
  assert.equal(events(world.bus, 'player:death')[0].recovery.cargoLostQty, 2);
  assert.equal(failedFor(world, mission).length, 0);
  world.bus.emit('player:recoveryRequested', { source: 'after_action' });
  assert.equal(held(world), 6);
  assert.equal(releasableContractUnits(world.state, mission), 4);
  assert.equal(mission.params.sealedDelivered, 6);

  world.bus.emit('dock:docked', { stationId: 'station_beltout' });
  world.bus.emit('dock:docked', { stationId: 'station_beltout' });
  assert.equal(held(world), 2, 'the delivery takes its 4 units once');
  assert.equal(receiptsFor(world, mission).length, 1);
  assert.equal(receiptsFor(world, mission)[0].outcome, 'completed');
  assert.equal(receiptsFor(world, mission)[0].rewardCr, 800);
});

test('real defeat: two sealed contracts of one good both keep their freight', () => {
  const world = makeWorld();
  const a = acceptSealed(world, 'offer_o10_a', 10);
  const b = acceptSealed(world, 'offer_o10_b', 6);
  addCargo(world.state, GOOD, 2);
  assert.equal(held(world), 18);

  combat.kill(world.player, 9, LETHAL);
  world.bus.emit('player:recoveryRequested', { source: 'after_action' });
  assert.equal(held(world), 17, 'one of the 2 personal units is lost');
  assert.equal(failedFor(world, a).length + failedFor(world, b).length, 0);
  assert.equal(penaltiesFor(world).length, 0);
  assert.equal(releasableContractUnits(world.state, a), 10);
  assert.equal(releasableContractUnits(world.state, b), 6);
  assertHoldSane(world);
});

test('real defeat: Continue re-armed from the stored receipt applies the receipt plan, not a re-priced one', () => {
  const world = makeWorld();
  const mission = acceptSealed(world, 'offer_o10_rearm', 10);
  addCargo(world.state, GOOD, 2);

  combat.kill(world.player, 9, LETHAL);

  // A reload over the after-action sheet: the in-memory latch is gone, the saved receipt remains.
  // Re-pricing from a fuller hold would take 3; the stored plan must be applied as written.
  addCargo(world.state, GOOD, 4);
  combat._pendingPlayerRecovery = null;
  world.bus.emit('player:recoveryRequested', { source: 'after_action' });
  world.bus.emit('player:recoveryRequested', { source: 'duplicate' });

  assert.equal(held(world), 15);
  const respawns = events(world.bus, 'player:respawn');
  assert.equal(respawns.length, 1);
  assert.equal(respawns[0].cargoLostQty, 1, 'the berth removed the receipt plan loss exactly');
  assert.equal(recoveryCharges(world).length, 1);
  assert.equal(failedFor(world, mission).length, 0);
  assertHoldSane(world);
});
