// fh2-u-blackout-courier — THE BLACKOUT COURIER. The lane goes dark (a real
// travel.cruise.interrupted cue over the merge, lane beacons dark in the world) and a
// courier runs the wide bend for the far exit on a real transit route. When the player
// closes in she kills her lamps — the existing subsystem.disabled cue bursts at her hull —
// and runs dark. No menu answer exists: the catch is physical either way.
//   * WIDE LINE: tail her close at matched velocity, held, until her thrust cuts.
//   * SHORTCUT: cut the gap between the lane rocks and station slow at the merge; she
//     drives into the block and cuts thrust.
// Then a real kernel latch and a tow of her body back to the receipt beacon wire the pay
// exactly once — the catch alone and the latch alone pay nothing. Driven from the real
// planner booking, with the courier's flight under the live tactical stack.
import assert from 'node:assert/strict';
import test from 'node:test';
import { bootRealPath } from '../scripts/lib/bench/realPath.mjs';
import { spawnBudget } from '../src/systems/spawnBudget.js';
import { encounterDirector, planEncounters } from '../src/systems/encounterDirector.js';
import { economy } from '../src/systems/economy.js';
import { cargo } from '../src/systems/cargo.js';
import { factions } from '../src/systems/factions.js';
import { combat } from '../src/systems/combat.js';
import { lootShards } from '../src/systems/lootShards.js';
import { getCombatKernel } from '../src/combat/kernel.js';
import { ENCOUNTERS } from '../src/data/encounters.js';
import { FACTION_BY_ID } from '../src/data/factions.js';
import { NEW_GAME } from '../src/data/newGameDefaults.js';
import { zonesForSector } from '../src/data/sectorZones.js';
import { BLACKOUT_COURIER } from '../src/data/encounters/8303-the-blackout-courier.js';

const SEED = 4242;
const SHAPE = 'the_blackout_courier';
const SECTORS = ['sector_helios_prime', 'sector_tethys_junction'];
const FACTIONS = ['faction_mts', 'faction_dmc'];
const BLACKOUT_CUE_ID = 'travel.cruise.interrupted';
const LIGHTS_OUT_CUE_ID = 'subsystem.disabled';

/** The real trade-lane booking from the seeded planner, with its sector. */
function findBookedPlan() {
  for (const sectorId of SECTORS) {
    const zones = zonesForSector(sectorId);
    for (let day = 0; day < 365; day++) {
      const booked = planEncounters(SEED, sectorId, day, zones)
        .find((item) => item.shapeId === SHAPE && item.zoneType === 'trade_lane') || null;
      if (booked) return { booked, day, sectorId };
    }
  }
  return { booked: null, day: -1, sectorId: null };
}

async function boot(booked, sectorId) {
  const anchor = booked.zoneCenter;
  const host = await bootRealPath({
    seed: SEED,
    bounds: { center: { x: anchor.x, z: anchor.z }, radius: 14000, hardRadius: 14500 },
    systems: ['tacticalAI', 'flightV3', 'aiPorts', spawnBudget, encounterDirector,
      economy, cargo, factions, lootShards, 'collisionConsequences', 'physics', combat],
    hulls: [{ hullId: 'ship_kestrel', pos: { x: anchor.x + 1600, z: anchor.z + 300 }, isPlayer: true, factionId: 'faction_free' }],
  });
  const { state, bus } = host;
  state.world.currentSectorId = sectorId;
  state.world.activeSector = { stations: [], fields: [], hazards: [], pois: [], gates: [] };
  state.player.credits = 5000;
  const events = [];
  for (const name of [
    'encounter:resolved', 'encounter:voice',
    'economy:grantCredits', 'faction:repDelta', 'presentation:cue',
  ]) {
    bus.on(name, (p) => events.push({ name, p: { ...p } }));
  }
  const director = host.runtime.getSystem('encounterDirector');
  const res = director.requestAuthoredEncounter({
    shapeId: booked.shapeId, encounterId: booked.encounterId, sectorId,
    anchor: { ...anchor }, zoneType: booked.zoneType, zoneRadius: booked.zoneRadius,
  });
  assert.equal(res.ok, true, JSON.stringify(res));
  const live = Object.values(state.encounterDirector.live).find((l) => l.shapeId === SHAPE);
  assert.ok(live, 'the blackout courier went live');
  const w = live.data.blackoutCourier;
  host.step(4);
  const ent = (id) => state.entities.get(id);
  return { host, state, bus, director, live, w, events, ent };
}

const outcomes = (h) => h.events.filter((e) => e.name === 'encounter:resolved' && e.p.shape === SHAPE).map((e) => e.p.outcome);
const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const blackoutCues = (h) => h.events.filter((e) => e.name === 'presentation:cue' && e.p.id === BLACKOUT_CUE_ID);
const lightsOutCues = (h) => h.events.filter((e) => e.name === 'presentation:cue' && e.p.id === LIGHTS_OUT_CUE_ID);

/** Resulting player truth: credits and standing as the owning systems actually hold them. */
function snapshot(h) {
  const reps = {};
  for (const factionId of FACTIONS) {
    const rec = h.state.factions && h.state.factions[factionId];
    reps[factionId] = rec && Number.isFinite(rec.rep)
      ? rec.rep
      : ((NEW_GAME.factionRep && NEW_GAME.factionRep[factionId] != null)
        ? NEW_GAME.factionRep[factionId]
        : (FACTION_BY_ID.get(factionId)?.startingRep ?? 0));
  }
  return { credits: h.state.player.credits, reps };
}
const repDelta = (before, after) => Object.fromEntries(
  FACTIONS.map((f) => [f, after.reps[f] - before.reps[f]]));

function playerEnt(h) {
  return h.state.entities.get(h.state.playerId);
}

/**
 * Fly the player body toward a point in staged segments (fixture flight, the pattern
 * the shelf harness uses): the flight system owns velocity between stagings, so the
 * body is stepped along the line in small placements at the flight speed.
 */
function flyTo(h, target, { speed = 160, maxTicks = 8000, arrivedWu = 45 } = {}) {
  const player = playerEnt(h);
  let stepped = 0;
  while (stepped < maxTicks && dist(player.pos, target) > arrivedWu) {
    const dx = target.x - player.pos.x, dz = target.z - player.pos.z;
    const len = Math.hypot(dx, dz) || 1;
    const advance = Math.min(len, speed * (10 / 60));
    player.pos = { x: player.pos.x + (dx / len) * advance, z: player.pos.z + (dz / len) * advance };
    player.vel = { x: (dx / len) * speed, z: (dz / len) * speed };
    h.host.step(10);
    stepped += 10;
  }
  player.vel = { x: 0, z: 0 };
  return stepped;
}

/**
 * Latch through the real attachment path: the combat kernel creates the attachment itself
 * (physics joint, roster, and its own `tether:attached` emit the encounterDirector routes
 * to the encounter). Nothing is fabricated — if the kernel refuses, this fails here.
 */
function playerLatch(h, targetId) {
  const kernel = getCombatKernel({ state: h.state, bus: h.bus });
  const made = h.host.withFeatures(() => kernel.attachments.create({
    defId: 'tether_standard', ownerId: h.state.playerId, targetId,
  }));
  assert.equal(made.ok, true, `kernel refused the latch: ${JSON.stringify(made)}`);
  assert.ok(made.attachment && made.attachment.state === 'active', 'the attachment is live in the kernel');
  return made.attachment;
}

/** Tow the latched courier body back to the receipt beacon and assert the one receipt. */
function towBackAndAssertDelivered(h, before) {
  const courier = h.ent(h.w.courierId);
  const player = playerEnt(h);
  // Stage beside her (fixture placement) and latch through the kernel.
  player.pos = { x: courier.pos.x + 60, z: courier.pos.z };
  player.vel = { x: courier.vel.x || 0, z: courier.vel.z || 0 };
  const att = playerLatch(h, h.w.courierId);
  assert.equal(att.targetId, h.w.courierId, 'the live attachment holds the courier');
  h.host.step(30);
  assert.deepEqual(outcomes(h), [], 'the latch alone delivers nothing');
  assert.equal(snapshot(h).credits, before.credits, 'the latch alone wires no pay');

  // Haul her body back: fly the player ship at the receipt beacon on the line. A line
  // that parts under a snatched haul is re-laid beside her, as a pilot would.
  let stepped = 0;
  let current = att;
  while (stepped < 20000 && outcomes(h).length === 0) {
    if (current.state !== 'active') {
      player.pos = { x: courier.pos.x + 60, z: courier.pos.z };
      player.vel = { x: courier.vel.x || 0, z: courier.vel.z || 0 };
      current = playerLatch(h, h.w.courierId);
      h.host.step(10);
      continue;
    }
    const dx = h.w.startPoint.x - player.pos.x, dz = h.w.startPoint.z - player.pos.z;
    const len = Math.hypot(dx, dz) || 1;
    const speed = Math.min(95, 35 + stepped / 60);
    const advance = Math.min(len, speed * (10 / 60));
    player.pos = { x: player.pos.x + (dx / len) * advance, z: player.pos.z + (dz / len) * advance };
    player.vel = { x: (dx / len) * speed, z: (dz / len) * speed };
    h.host.step(10);
    stepped += 10;
  }
  h.host.step(60);
  assert.ok(dist(courier.pos, h.w.startPoint) <= BLACKOUT_COURIER.towReturnWu,
    `the courier body was towed back to the beacon (${Math.round(dist(courier.pos, h.w.startPoint))} WU)`);
  assert.deepEqual(outcomes(h), ['delivered']);
  const after = snapshot(h);
  assert.equal(after.credits, before.credits + BLACKOUT_COURIER.payCr,
    'the desk wired the receipt pay once, on the delivered body');
  // Resulting standing: the direct intents (+4/-2) plus factions' one spillover round
  // (the desk's gain costs its rival syndicate 1 more) — what the player carries away.
  assert.deepEqual(repDelta(before, after), {
    faction_mts: BLACKOUT_COURIER.repDeliveredMts,
    faction_dmc: BLACKOUT_COURIER.repDeliveredDmc - 1,
  }, 'the standing the desk and the yard syndicate actually carry');
  assert.match(courier.data.scanLabel, /DELIVERED AT THE RECEIPT BEACON/);
  assert.equal(h.live.roles[h.w.courierId], undefined, 'the delivered courier stays in the world');
  // Exactly once: no second latch, no second pay.
  h.host.step(180);
  assert.deepEqual(outcomes(h), ['delivered'], 'the receipt resolves once');
  assert.deepEqual(snapshot(h), after, 'the pay and standing are not written twice');
}

test('registered for the trade-lane route, booked by the planner, and the blackout stands physical', async () => {
  const enc = ENCOUNTERS[SHAPE];
  assert.ok(enc, 'registered through the generated index');
  assert.deepEqual([...enc.zoneTypes], ['trade_lane']);
  assert.deepEqual([...enc.gates.sectorIds].sort(), [...SECTORS].sort());
  assert.equal(enc.script, 'selfRegistered');
  assert.equal(enc.choices, undefined, 'no menu choice pays here — the catch is physical');
  for (const outcome of ['delivered', 'escaped', 'courier_lost']) {
    assert.ok(enc.receipts[outcome], `receipt for ${outcome}`);
  }

  const { booked, sectorId } = findBookedPlan();
  assert.ok(booked, 'planner never books the blackout courier on a trade lane in 365 days');

  const h = await boot(booked, sectorId);
  try {
    const before = snapshot(h);
    const courier = h.ent(h.w.courierId);
    assert.ok(courier && courier.alive !== false, 'the courier is a live hull');
    assert.equal(courier.factionId, 'faction_dmc');
    assert.match(courier.data.scanLabel, /LAMPS LIT/);
    // Her job is a real route: a transit anchored on the wide-bend waypoint.
    assert.equal(courier.data.ai.activity.kind, 'transit', 'the courier is fleeing on a transit');
    assert.ok(dist(courier.data.ai.activity.anchor, h.w.route[0].pos) < 1,
      'the transit anchors on the wide-bend waypoint');
    assert.equal(courier.data.ai.activity.targetId, h.w.bendMarkerId,
      'the transit flies at the wide-bend marker body');
    // The lane furniture is physical: the rock pair, the dark lane beacons, the receipt beacon.
    assert.equal(h.w.rockIds.length, 3, 'the lane rocks stand astride the straight lane');
    assert.equal(h.w.laneBeaconIds.length, 2, 'two lane beacons draw the merge');
    for (const id of h.w.laneBeaconIds) {
      assert.match(h.ent(id).data.scanLabel, /DARK IN THE BLACKOUT/, 'the beacon went dark in the world');
    }
    assert.match(h.ent(h.w.receiptBeaconId).data.scanLabel, /RECEIPT BEACON/);
    // The blackout cue burst over the merge exactly once, at the merge itself.
    const cues = blackoutCues(h);
    assert.equal(cues.length, 1, 'exactly one blackout cue');
    assert.equal(cues[0].p.sourceEvent, 'blackout_courier:blackout');
    assert.ok(dist(cues[0].p.position, h.w.mergePoint) < 1, 'the cue bursts at the merge');
    // Untouched and out of earshot: no lights-out, no resolution, no pay.
    h.host.step(120);
    assert.equal(lightsOutCues(h).length, 0, 'her lamps stay lit while nobody closes in');
    assert.deepEqual(outcomes(h), []);
    assert.deepEqual(snapshot(h), before);
  } finally { h.host.dispose(); }
});

test('wide line: a held matched-speed tail catches her, and the tow back wires one receipt', async () => {
  const { booked, sectorId } = findBookedPlan();
  const h = await boot(booked, sectorId);
  try {
    const before = snapshot(h);
    const courier = h.ent(h.w.courierId);
    const player = playerEnt(h);
    const startPos = { ...courier.pos };

    // First watch her flee from the gap mouth on the lane axis until she is well under
    // way (her body is near the witness, so her transit really flies), then close in.
    const axisLen0 = dist(h.w.mergePoint, h.w.startPoint);
    const ux0 = (h.w.mergePoint.x - h.w.startPoint.x) / axisLen0;
    const uz0 = (h.w.mergePoint.z - h.w.startPoint.z) / axisLen0;
    const gapMouth = {
      x: h.w.mergePoint.x - ux0 * BLACKOUT_COURIER.mergeWu,
      z: h.w.mergePoint.z - uz0 * BLACKOUT_COURIER.mergeWu,
    };
    player.pos = { ...gapMouth };
    player.vel = { x: 0, z: 0 };
    let witnessed = 0;
    while (witnessed < 20000 && dist(courier.pos, startPos) <= 350 && outcomes(h).length === 0) {
      player.vel = { x: 0, z: 0 };
      h.host.step(10);
      witnessed += 10;
    }
    assert.ok(dist(courier.pos, startPos) > 350,
      `she fled under her own transit (${Math.round(dist(courier.pos, startPos))} WU)`);
    assert.equal(h.w.caught, false, 'watching from the gap mouth catches nothing');

    // Close in behind her and hold the tail: re-stage on her tail quarter at her own
    // velocity every few ticks — the bodywork a matched-speed pursuit actually is.
    let stepped = 0;
    while (stepped < 12000 && !h.w.caught && outcomes(h).length === 0) {
      const speed = Math.hypot(courier.vel.x || 0, courier.vel.z || 0);
      let ux = 1, uz = 0;
      if (speed > 5) { ux = courier.vel.x / speed; uz = courier.vel.z / speed; }
      else {
        const tx = h.w.route[h.w.wpIndex].pos.x - courier.pos.x;
        const tz = h.w.route[h.w.wpIndex].pos.z - courier.pos.z;
        const len = Math.hypot(tx, tz) || 1;
        ux = tx / len; uz = tz / len;
      }
      player.pos = { x: courier.pos.x - ux * 190, z: courier.pos.z - uz * 190 };
      player.vel = { x: courier.vel.x || 0, z: courier.vel.z || 0 };
      h.host.step(2);
      stepped += 2;
    }
    assert.ok(dist(courier.pos, startPos) > 400,
      `the courier really fled her start (${Math.round(dist(courier.pos, startPos))} WU)`);
    assert.equal(h.w.caught, true, 'the matched tail caught her');
    assert.equal(h.w.caughtRoute, 'wide_line', 'caught on the wide line, by the sustained tail');
    assert.equal(courier.data.intent.moveX, 0, 'her thrust is cut in the world at the catch');
    assert.equal(courier.data.intent.moveZ, 0, 'her thrust is cut in the world at the catch');
    assert.equal(courier.data.intent.fire, false, 'her guns stay cold at the catch');
    assert.match(courier.data.scanLabel, /CAUGHT ON THE WIDE LINE/);
    // Closing in killed her lamps exactly once, in the world at her hull, before the catch.
    const dark = lightsOutCues(h);
    assert.equal(dark.length, 1, 'exactly one lights-out cue when she spots the tail');
    assert.equal(dark[0].p.sourceEvent, 'blackout_courier:lights_out');
    assert.equal(dark[0].p.targetId, h.w.courierId, 'the cue bursts at the courier hull');
    assert.ok(h.w.darkAt <= h.w.caughtAt, 'the lamps went out before the catch');
    assert.deepEqual(outcomes(h), [], 'the catch alone resolves nothing');
    assert.deepEqual(snapshot(h), before, 'the catch alone pays nothing');

    towBackAndAssertDelivered(h, before);
  } finally { h.host.dispose(); }
});

test('shortcut: cutting the gap and waiting at the merge catches her where the wide line rejoins', async () => {
  const { booked, sectorId } = findBookedPlan();
  const h = await boot(booked, sectorId);
  try {
    const before = snapshot(h);
    const courier = h.ent(h.w.courierId);
    const player = playerEnt(h);
    const merge = h.w.mergePoint;
    const startPos = { ...courier.pos };

    // Watch her take the wide bend from the gap mouth on the lane axis (she is embodied
    // near the witness and really flies the first leg), then fly the straight lane
    // through the rock gap to the merge and station there, slow.
    const axisLen = dist(merge, h.w.startPoint);
    const ux = (merge.x - h.w.startPoint.x) / axisLen;
    const uz = (merge.z - h.w.startPoint.z) / axisLen;
    const gapEntry = { x: merge.x - ux * BLACKOUT_COURIER.mergeWu, z: merge.z - uz * BLACKOUT_COURIER.mergeWu };
    player.pos = { ...gapEntry };
    player.vel = { x: 0, z: 0 };
    let witnessed = 0;
    while (witnessed < 20000 && outcomes(h).length === 0
      && !(h.w.wpIndex >= 1 && dist(courier.pos, merge) > 550)) {
      player.vel = { x: 0, z: 0 };
      h.host.step(10);
      witnessed += 10;
    }
    assert.equal(h.w.wpIndex >= 1, true, 'she rounded the wide bend while watched from the gap mouth');
    assert.equal(h.w.caught, false, 'watching the bend catches nothing');
    // Cut through the gap to the merge while she is still on the bend's far side.
    flyTo(h, merge, { speed: 280, maxTicks: 3000, arrivedWu: 40 });
    assert.equal(h.w.caught, false, 'reaching the merge alone catches nothing');

    // Hold station at the merge while she flies the wide bend into the block.
    let stepped = 0;
    while (stepped < 30000 && !h.w.caught && outcomes(h).length === 0) {
      player.pos = { ...merge };
      player.vel = { x: 0, z: 0 };
      h.host.step(10);
      stepped += 10;
    }
    assert.ok(dist(courier.pos, startPos) > 400,
      `she flew the wide bend to the merge (${Math.round(dist(courier.pos, startPos))} WU)`);
    assert.equal(h.w.caught, true, 'the stationed player cut her off at the merge');
    assert.equal(h.w.caughtRoute, 'shortcut', 'caught by the shortcut, not the tail');
    assert.ok(dist(courier.pos, merge) <= BLACKOUT_COURIER.interceptWu,
      'her body is at the merge where the block was');
    assert.match(courier.data.scanLabel, /CUT OFF AT THE SHORTCUT MERGE/);
    assert.deepEqual(outcomes(h), [], 'the cut-off alone resolves nothing');
    assert.deepEqual(snapshot(h), before, 'the cut-off alone pays nothing');

    towBackAndAssertDelivered(h, before);
  } finally { h.host.dispose(); }
});

test('escaped: she reaches the far exit on her route and the receipt goes unpaid', async () => {
  const { booked, sectorId } = findBookedPlan();
  const h = await boot(booked, sectorId);
  try {
    const before = snapshot(h);
    const courier = h.ent(h.w.courierId);
    const player = playerEnt(h);

    // Keep her in the world's near ring (a following witness 400 WU astern on her route
    // — too far to catch) while her own transit carries her to the exit.
    let stepped = 0;
    while (stepped < 40000 && outcomes(h).length === 0) {
      const tx = h.w.route[h.w.wpIndex].pos.x - courier.pos.x;
      const tz = h.w.route[h.w.wpIndex].pos.z - courier.pos.z;
      const len = Math.hypot(tx, tz) || 1;
      player.pos = { x: courier.pos.x - (tx / len) * 400, z: courier.pos.z - (tz / len) * 400 };
      player.vel = { x: 0, z: 0 };
      h.host.step(10);
      stepped += 10;
    }
    assert.deepEqual(outcomes(h), ['escaped'], 'reaching the exit settles the escape');
    assert.deepEqual(snapshot(h).credits, before.credits, 'no pay for a receipt gone dark');
    assert.equal(repDelta(before, snapshot(h)).faction_mts, BLACKOUT_COURIER.repEscapedMts,
      'the desk remembers the missed receipt');
    assert.match(courier.data.scanLabel, /GONE DARK OUT OF THE BLACKOUT/);
    assert.equal(courier.data.ai.activity.kind, 'transit', 'she keeps her exit transit past the resolve');
    assert.equal(h.live.roles[h.w.courierId], undefined, 'the escaped courier is released to the world');
    assert.ok(dist(courier.pos, h.w.exitPoint) <= BLACKOUT_COURIER.exitReachWu + 60,
      'her body really reached the exit ground');
    h.host.step(120);
    assert.deepEqual(outcomes(h), ['escaped'], 'the escape resolves once');
  } finally { h.host.dispose(); }
});
