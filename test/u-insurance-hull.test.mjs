// fh2-u-insurance-hull — THE INSURANCE HULL. A DMC hauler is putting herself down in a refinery
// sensor blind spot for the Meridian payout: beacon dead, cargo already offloaded beside her,
// charges finishing on a timer. Three exits, each resolving exactly once with its own standing:
// report her to the desk, let her scuttle, or line on and tow her out into the open.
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
import { INSURANCE_HULL } from '../src/data/encounters/8302-the-insurance-hull.js';

const SEED = 4242;
const SECTOR = 'sector_ceres_belt';
const ANCHOR = Object.freeze({ x: 7000, z: -6000 });
const SHAPE = 'the_insurance_hull';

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
    shapeId: SHAPE, encounterId: 'test_insurance_hull', sectorId: SECTOR, anchor: { ...ANCHOR },
    zoneType: 'refinery_approach', zoneRadius: 900, force: true,
  });
  assert.equal(res.ok, true, JSON.stringify(res));
  const live = Object.values(state.encounterDirector.live).find((l) => l.shapeId === SHAPE);
  assert.ok(live, 'the insurance hull went live');
  const w = live.data.insuranceHull;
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
function playerLatch(h, hullId) {
  const kernel = getCombatKernel({ state: h.state, bus: h.bus });
  const made = kernel.attachments.create({
    defId: 'tether_standard', ownerId: h.state.playerId, targetId: hullId,
  });
  const att = made && made.ok === true ? made.attachment : null;
  h.host.withFeatures(() => h.bus.emit('tether:attached', {
    targetId: hullId, actorId: h.state.playerId, byPlayer: true,
    attachmentId: att ? att.id : null,
  }));
  return att;
}

test('registered for the refinery route, booked by the planner, and the crime stands physical', async () => {
  const enc = ENCOUNTERS[SHAPE];
  assert.ok(enc, 'registered through the generated index');
  assert.deepEqual([...enc.zoneTypes], ['refinery_approach']);
  assert.deepEqual([...enc.gates.sectorIds].sort(), ['sector_ceres_belt', 'sector_vesta_forge']);
  assert.equal(enc.script, 'selfRegistered');
  for (const outcome of ['reported', 'let_go', 'towed_in']) {
    assert.ok(enc.receipts[outcome], `receipt for ${outcome}`);
  }

  const { planEncounters } = await import('../src/systems/encounterDirector.js');
  const { zonesForSector } = await import('../src/data/sectorZones.js');
  let booked = null;
  for (let day = 0; day < 365 && !booked; day++) {
    booked = planEncounters(4242, SECTOR, day, zonesForSector(SECTOR)).find((item) => item.shapeId === SHAPE) || null;
  }
  assert.ok(booked, 'planner never books the insurance hull at Ceres in 365 days');

  const h = await boot();
  try {
    const hauler = h.ent(h.w.haulerId);
    assert.ok(hauler && hauler.alive !== false, 'the hauler is a live hull');
    assert.equal(hauler.factionId, 'faction_dmc');
    assert.match(hauler.data.scanLabel, /VENTING, BEACON DEAD/);
    // The evidence is physical: cargo already offloaded beside her, the dead beacon marking
    // the quiet spot, and all three exits on the wire.
    assert.equal(h.w.cargoPodIds.length, 2, 'her cargo is already adrift beside her');
    const pools = h.w.cargoPodIds.map((id) => h.ent(id).data.salvagePool);
    assert.deepEqual(pools.find((p) => p.cmdty_consumer_goods), { cmdty_consumer_goods: 4 });
    assert.deepEqual(pools.find((p) => p.cmdty_salvage_electronics), { cmdty_salvage_electronics: 2 });
    const beacon = h.ent(h.w.beaconId);
    assert.ok(beacon, 'the dead beacon marks the blind spot');
    assert.match(beacon.data.scanLabel, /DEAD NAV BEACON/);
    const offered = h.events.find((e) => e.name === 'encounter:choiceOffered');
    assert.ok(offered, 'the three exits ride the wire');
    assert.deepEqual(offered.p.options.map((o) => o.id).sort(), ['let_it_go', 'report_it', 'tow_it_in']);
    h.host.step(120);
    assert.deepEqual(outcomes(h), [], 'nothing resolves on its own');
  } finally { h.host.dispose(); }
});

test('report it and let it go: each resolves once and writes its own standing', async () => {
  // REPORT: the desk's standing rises, the crew's falls, and she runs — no cash changes hands.
  const reported = await boot();
  try {
    const hauler = reported.ent(reported.w.haulerId);
    choose(reported, 'report_it');
    runUntilResolved(reported, 120);
    assert.deepEqual(outcomes(reported), ['reported']);
    assert.deepEqual(grants(reported), []);
    assert.deepEqual(reps(reported), [
      { factionId: 'faction_mts', delta: INSURANCE_HULL.repReportedMts, reason: 'the_insurance_hull_reported' },
      { factionId: 'faction_dmc', delta: INSURANCE_HULL.repReportedDmc, reason: 'the_insurance_hull_reported' },
    ]);
    assert.match(hauler.data.scanLabel, /REPORTED TO THE DESK/);
    assert.equal(hauler.data.ai.activity.kind, 'transit', 'the reported crew runs for open water');
    assert.equal(reported.live.roles[reported.w.haulerId], undefined, 'the fleeing hull is released to the world');
    choose(reported, 'report_it');
    reported.host.step(120);
    assert.deepEqual(outcomes(reported), ['reported'], 'a second report cannot resolve twice');
    assert.equal(reps(reported).length, 2, 'no consequence is written twice');
  } finally { reported.host.dispose(); }

  // LET GO by choice: the crew owes the registry that looked away.
  const letGo = await boot();
  try {
    choose(letGo, 'let_it_go');
    runUntilResolved(letGo, 120);
    assert.deepEqual(outcomes(letGo), ['let_go']);
    assert.deepEqual(grants(letGo), []);
    assert.deepEqual(reps(letGo), [
      { factionId: 'faction_dmc', delta: INSURANCE_HULL.repLetGoDmc, reason: 'the_insurance_hull_let_go' },
    ]);
    assert.match(letGo.ent(letGo.w.haulerId).data.scanLabel, /SCUTTLING IN THE BLIND SPOT/);
  } finally { letGo.host.dispose(); }

  // LET GO by the charges finishing: an untouched window ends the same way.
  const window = await boot();
  try {
    window.state.simTime += INSURANCE_HULL.windowS + 1;
    runUntilResolved(window, 600);
    assert.deepEqual(outcomes(window), ['let_go']);
    assert.deepEqual(reps(window), [
      { factionId: 'faction_dmc', delta: INSURANCE_HULL.repLetGoDmc, reason: 'the_insurance_hull_let_go' },
    ]);
    window.host.step(120);
    assert.deepEqual(outcomes(window), ['let_go'], 'the scuttle resolves once');
  } finally { window.host.dispose(); }
});

test('tow it in: a line on her hull and a drag out of the blind spot wires the fee', async () => {
  const h = await boot();
  try {
    const w = h.w;
    const hauler = h.ent(w.haulerId);
    // Declaring the tow settles nothing — the hull has to physically leave the blind spot.
    choose(h, 'tow_it_in');
    assert.equal(h.live.phase, 'towing');
    h.host.step(60);
    assert.deepEqual(outcomes(h), [], 'the choice alone does not tow her');
    // A line on her inside the blind spot stops the work but is not yet being towed in.
    playerLatch(h, w.haulerId);
    h.host.step(4);
    assert.equal(w.latchedOnce, true, 'the line reads on her hull');
    h.host.step(120);
    assert.deepEqual(outcomes(h), [], 'still in the blind spot — nothing resolves');
    // Drag her out into the open (the haul itself, as the deadweight harness drives it).
    hauler.pos.x = w.sceneCenter.x + INSURANCE_HULL.towClearWu + 100;
    hauler.pos.z = w.sceneCenter.z;
    hauler.vel = { x: 0, z: 0 };
    const before = h.state.player.credits;
    runUntilResolved(h, 600);
    assert.deepEqual(outcomes(h), ['towed_in']);
    assert.deepEqual(grants(h), [INSURANCE_HULL.towFeeCr]);
    assert.equal(h.state.player.credits, before + INSURANCE_HULL.towFeeCr, 'the desk wired the tow fee');
    assert.deepEqual(reps(h), [
      { factionId: 'faction_mts', delta: INSURANCE_HULL.repTowedMts, reason: 'the_insurance_hull_towed_in' },
    ]);
    assert.match(hauler.data.scanLabel, /TOWED INTO THE OPEN/);
    assert.equal(h.live.roles[w.haulerId], undefined, 'the towed hull stays in the world it was dragged into');
    h.host.step(120);
    assert.deepEqual(outcomes(h), ['towed_in'], 'the tow resolves once');
    assert.deepEqual(grants(h), [INSURANCE_HULL.towFeeCr], 'the fee is not wired twice');
  } finally { h.host.dispose(); }
});
