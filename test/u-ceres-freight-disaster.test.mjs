// fh2-u-ceres-freight-disaster — CERES FREIGHT DISASTER. An MTS freighter shed three pods
// braking for a Ceres seam: her captain holds over the spill, DMC tenders work the pods back,
// Reach raiders circle wide. Three honest exits, none forced: defend the freight, steal a
// pod (a real line on a real pod), or leave them to it.
import assert from 'node:assert/strict';
import test from 'node:test';
import { bootRealPath } from '../scripts/lib/bench/realPath.mjs';
import { spawnBudget } from '../src/systems/spawnBudget.js';
import { encounterDirector } from '../src/systems/encounterDirector.js';
import { economy } from '../src/systems/economy.js';
import { cargo } from '../src/systems/cargo.js';
import { factions } from '../src/systems/factions.js';
import { combat } from '../src/systems/combat.js';
import { lootShards } from '../src/systems/lootShards.js';
import { getCombatKernel } from '../src/combat/kernel.js';
import { ENCOUNTERS } from '../src/data/encounters.js';
import { CERES_FREIGHT_DISASTER } from '../src/data/encounters/8304-ceres-freight-disaster.js';

const SEED = 4242;
const SECTOR = 'sector_ceres_belt';
const ANCHOR = Object.freeze({ x: 7000, z: -6000 });
const SHAPE = 'the_ceres_freight_disaster';

async function boot() {
  const host = await bootRealPath({
    seed: SEED,
    systems: [spawnBudget, encounterDirector, economy, cargo, factions, lootShards,
      'collisionConsequences', 'physics', combat],
    hulls: [{ hullId: 'ship_kestrel', pos: { x: ANCHOR.x + 120, z: ANCHOR.z - 120 }, isPlayer: true, factionId: 'faction_free' }],
  });
  const { state, bus } = host;
  state.world.currentSectorId = SECTOR;
  state.world.activeSector = { stations: [], fields: [], hazards: [], pois: [], gates: [] };
  state.player.credits = 5000;
  const events = [];
  for (const name of [
    'encounter:resolved', 'encounter:voice', 'encounter:choiceOffered',
    'economy:grantCredits', 'faction:repDelta',
  ]) {
    bus.on(name, (p) => events.push({ name, p: { ...p } }));
  }
  const director = host.runtime.getSystem('encounterDirector');
  const res = director.requestAuthoredEncounter({
    shapeId: SHAPE, encounterId: 'test_ceres_freight_disaster', sectorId: SECTOR, anchor: { ...ANCHOR },
    zoneType: 'mining_belt', zoneRadius: 900, force: true,
  });
  assert.equal(res.ok, true, JSON.stringify(res));
  const live = Object.values(state.encounterDirector.live).find((l) => l.shapeId === SHAPE);
  assert.ok(live, 'the freight disaster went live');
  const w = live.data.ceresFreightDisaster;
  host.step(4);
  const ent = (id) => state.entities.get(id);
  return { host, state, bus, director, live, w, events, ent };
}

const outcomes = (h) => h.events.filter((e) => e.name === 'encounter:resolved').map((e) => e.p.outcome);
const grants = (h) => h.events.filter((e) => e.name === 'economy:grantCredits').map((e) => e.p.amount);
const reps = (h) => h.events.filter((e) => e.name === 'faction:repDelta')
  .map((e) => ({ factionId: e.p.factionId, delta: e.p.delta, reason: e.p.reason }));
const choose = (h, id) => h.host.withFeatures(() => h.bus.emit('encounter:choose', { encounterId: h.live.id, choiceId: id }));
const runUntilResolved = (h, maxTicks) => h.host.step(maxTicks, { after: () => outcomes(h).length === 0 });

/** A real player line through the shared kernel — the attachment the encounter reads. */
function playerLatch(h, targetId) {
  const kernel = getCombatKernel({ state: h.state, bus: h.bus });
  const made = kernel.attachments.create({
    defId: 'tether_standard', ownerId: h.state.playerId, targetId,
  });
  const att = made && made.ok === true ? made.attachment : null;
  h.host.withFeatures(() => h.bus.emit('tether:attached', {
    targetId, actorId: h.state.playerId, byPlayer: true,
    attachmentId: att ? att.id : null,
  }));
  return att;
}

test('registered for the Ceres route, booked by the planner, and all three parties stand on the spill', async () => {
  const enc = ENCOUNTERS[SHAPE];
  assert.ok(enc, 'registered through the generated index');
  assert.deepEqual([...enc.zoneTypes], ['mining_belt']);
  assert.deepEqual([...enc.gates.sectorIds], ['sector_ceres_belt']);
  assert.equal(enc.script, 'selfRegistered');
  for (const outcome of ['defended', 'stolen', 'left', 'freight_lost']) {
    assert.ok(enc.receipts[outcome], `receipt for ${outcome}`);
  }

  const { planEncounters } = await import('../src/systems/encounterDirector.js');
  const { zonesForSector } = await import('../src/data/sectorZones.js');
  let booked = null;
  for (let day = 0; day < 365 && !booked; day++) {
    booked = planEncounters(4242, SECTOR, day, zonesForSector(SECTOR)).find((item) => item.shapeId === SHAPE) || null;
  }
  assert.ok(booked, 'planner never books the freight disaster at Ceres in 365 days');

  const h = await boot();
  try {
    const captain = h.ent(h.w.captainId);
    assert.ok(captain && captain.alive !== false, 'the captain is a live hull');
    assert.equal(captain.factionId, 'faction_mts');
    assert.match(captain.data.scanLabel, /HOLDING OVER A SPILLED LOAD/);
    assert.equal(h.w.workerIds.length, 2, 'two DMC tenders work the spill');
    for (const id of h.w.workerIds) {
      const worker = h.ent(id);
      assert.ok(worker && worker.alive !== false, 'each tender is a live hull');
      assert.equal(worker.factionId, 'faction_dmc');
    }
    assert.equal(h.w.raiderIds.length, 2, 'two Reach raiders circle the spill');
    for (const id of h.w.raiderIds) {
      const raider = h.ent(id);
      assert.ok(raider && raider.alive !== false, 'each raider is a live hull');
      assert.equal(raider.factionId, 'faction_reach');
    }
    // The freight is physical: three manifested pods adrift around the freighter.
    assert.equal(h.w.podIds.length, 3, 'three pods spilled from the freighter');
    const pools = h.w.podIds.map((id) => h.ent(id).data.salvagePool);
    assert.deepEqual(pools.find((p) => p.cmdty_consumer_goods), { cmdty_consumer_goods: 4 });
    assert.deepEqual(pools.find((p) => p.cmdty_salvage_electronics), { cmdty_salvage_electronics: 3 });
    assert.deepEqual(pools.find((p) => p.cmdty_fuel_cells), { cmdty_fuel_cells: 2 });
    // All three exits ride the wire, and nothing resolves on its own while you watch.
    const offered = h.events.find((e) => e.name === 'encounter:choiceOffered');
    assert.ok(offered, 'the three exits ride the wire');
    assert.deepEqual(offered.p.options.map((o) => o.id).sort(), ['defend_it', 'leave_it', 'steal_it']);
    h.host.step(120);
    assert.deepEqual(outcomes(h), [], 'nothing resolves on its own');
  } finally { h.host.dispose(); }
});

test('defend it and leave it: each resolves once, leaving costs and pays nothing', async () => {
  // DEFEND: guard fee wired, standing written three ways, raiders break off.
  const defended = await boot();
  try {
    const raider = defended.ent(defended.w.raiderIds[0]);
    choose(defended, 'defend_it');
    runUntilResolved(defended, 120);
    assert.deepEqual(outcomes(defended), ['defended']);
    assert.deepEqual(grants(defended), [CERES_FREIGHT_DISASTER.defendFeeCr]);
    assert.deepEqual(reps(defended), [
      { factionId: 'faction_mts', delta: CERES_FREIGHT_DISASTER.repDefendedMts, reason: 'the_ceres_freight_disaster_defended' },
      { factionId: 'faction_dmc', delta: CERES_FREIGHT_DISASTER.repDefendedDmc, reason: 'the_ceres_freight_disaster_defended' },
      { factionId: 'faction_reach', delta: CERES_FREIGHT_DISASTER.repDefendedReach, reason: 'the_ceres_freight_disaster_defended' },
    ]);
    assert.match(defended.ent(defended.w.captainId).data.scanLabel, /MANIFEST INTACT/);
    assert.match(raider.data.scanLabel, /SEEN OFF THE SPILL/);
    assert.equal(raider.data.ai.activity.kind, 'transit', 'the seen-off raiders break away');
    assert.equal(defended.live.roles[defended.w.raiderIds[0]], undefined, 'the fleeing raiders are released to the world');
    choose(defended, 'defend_it');
    defended.host.step(120);
    assert.deepEqual(outcomes(defended), ['defended'], 'a second defend cannot resolve twice');
    assert.equal(reps(defended).length, 3, 'no consequence is written twice');
  } finally { defended.host.dispose(); }

  // LEAVE by choice: a complete answer — no fee, no standing change, all parties stay put.
  const left = await boot();
  try {
    choose(left, 'leave_it');
    runUntilResolved(left, 120);
    assert.deepEqual(outcomes(left), ['left']);
    assert.deepEqual(grants(left), [], 'leaving pays nothing');
    assert.deepEqual(reps(left), [], 'leaving costs no standing either');
    assert.match(left.ent(left.w.captainId).data.scanLabel, /LEFT TO SORT THE SPILL/);
    assert.match(left.ent(left.w.raiderIds[0]).data.scanLabel, /STILL CIRCLING THE PODS/);
    assert.equal(left.live.roles[left.w.captainId], undefined, 'the freighter stays in the world');
  } finally { left.host.dispose(); }

  // LEAVE by the window ending: untouched, the scene settles the same way.
  const window = await boot();
  try {
    window.state.simTime += CERES_FREIGHT_DISASTER.windowS + 1;
    runUntilResolved(window, 600);
    assert.deepEqual(outcomes(window), ['left']);
    assert.deepEqual(grants(window), []);
    assert.deepEqual(reps(window), []);
    window.host.step(120);
    assert.deepEqual(outcomes(window), ['left'], 'the settle resolves once');
  } finally { window.host.dispose(); }
});

test('steal it: declaring the theft settles nothing — a line on a spilled pod does', async () => {
  const h = await boot();
  try {
    const podId = h.w.podIds[0];
    choose(h, 'steal_it');
    assert.equal(h.live.phase, 'stealing');
    h.host.step(60);
    assert.deepEqual(outcomes(h), [], 'the declaration alone does not steal a pod');
    playerLatch(h, podId);
    h.host.step(4);
    runUntilResolved(h, 120);
    assert.deepEqual(outcomes(h), ['stolen']);
    assert.deepEqual(grants(h), [CERES_FREIGHT_DISASTER.stealPayCr]);
    assert.deepEqual(reps(h), [
      { factionId: 'faction_mts', delta: CERES_FREIGHT_DISASTER.repStolenMts, reason: 'the_ceres_freight_disaster_stolen' },
      { factionId: 'faction_dmc', delta: CERES_FREIGHT_DISASTER.repStolenDmc, reason: 'the_ceres_freight_disaster_stolen' },
      { factionId: 'faction_reach', delta: CERES_FREIGHT_DISASTER.repStolenReach, reason: 'the_ceres_freight_disaster_stolen' },
    ]);
    assert.match(h.ent(podId).data.scanLabel, /TAKEN BY THE REGISTRY/);
    assert.match(h.ent(h.w.captainId).data.scanLabel, /RAISING THE CLAIM/);
    assert.equal(h.ent(h.w.captainId).data.ai.activity.kind, 'transit', 'the captain breaks station');
    playerLatch(h, h.w.podIds[1]);
    h.host.step(120);
    assert.deepEqual(outcomes(h), ['stolen'], 'a second pod cannot steal twice');
    assert.deepEqual(grants(h), [CERES_FREIGHT_DISASTER.stealPayCr], 'the pod is not paid for twice');
  } finally { h.host.dispose(); }

  // A bare latch (no declaration) is the theft itself, like towing in 8302.
  const bare = await boot();
  try {
    playerLatch(bare, bare.w.podIds[1]);
    bare.host.step(4);
    runUntilResolved(bare, 120);
    assert.deepEqual(outcomes(bare), ['stolen'], 'a line on a pod settles it without a declaration');
    assert.deepEqual(grants(bare), [CERES_FREIGHT_DISASTER.stealPayCr]);
  } finally { bare.host.dispose(); }
});
