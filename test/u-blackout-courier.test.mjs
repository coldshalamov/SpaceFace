// fh2-u-blackout-courier — THE BLACKOUT COURIER. The lane goes dark for the whole
// window and a courier runs the wide bend for the far exit on a real transit route.
// The dark is a lasting state through the existing Lights Out seam: the encounter asks
// the sector rig for a light level on `swarm:arenaLights` (render/sectorDimmer owns the
// answer), deeper still when she kills her lamps, and full light back when she retires.
// When the player closes in she kills her lamps — the existing subsystem.disabled cue
// bursts at her hull — and runs dark. No menu answer exists: the catch is physical.
//   * WIDE LINE: tail her close at matched velocity, held, until her thrust cuts.
//   * SHORTCUT: cut the gap between the lane rocks and station slow at the merge; she
//     drives into the block and cuts thrust.
// A latch only counts after she has really fled untethered, and the pay only lands when
// her body reaches the receipt beacon with the player's line CURRENTLY on her — an
// early latch pays nothing, a released courier at the beacon pays nothing, and a tow
// still running past the blackout deadline is rolled forward, never lost as escaped.
//
// Driven on the ordinary route: the planner booking queues on sector enter, the
// director pump fires it when the player is in the zone (only the booked row's delay is
// fast-forwarded as fixture time staging), the player is flown beside her through the
// sim in staged segments, and the latch and the cut are the real tether input
// (nearest-mode `tetherFire`, the massline cut) through tetherGameplay and the combat
// kernel — with the sector dimmer attached to the bus as the render phase attaches it.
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
import { tetherGameplay } from '../src/systems/tetherGameplay.js';
import { getCombatKernel } from '../src/combat/kernel.js';
import {
  attachSectorDimmer, applySectorDimmer, resetSectorDimmerForTest, sectorDimmerStatus,
} from '../src/render/sectorDimmer.js';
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
      economy, cargo, factions, lootShards, 'collisionConsequences', 'physics', combat, tetherGameplay],
    // Inside the booked zone's proximity reach (zoneRadius + slack), down-lane of it.
    hulls: [{ hullId: 'ship_kestrel', pos: { x: anchor.x + 1200, z: anchor.z + 300 }, isPlayer: true, factionId: 'faction_free' }],
  });
  const { state, bus } = host;
  state.world.currentSectorId = sectorId;
  state.world.activeSector = { stations: [], fields: [], hazards: [], pois: [], gates: [] };
  state.player.credits = 5000;
  const events = [];
  for (const name of [
    'encounter:resolved', 'encounter:voice',
    'economy:grantCredits', 'faction:repDelta', 'presentation:cue',
    'swarm:arenaLights', 'tether:attached', 'tether:broken', 'tether:latchDenied',
  ]) {
    bus.on(name, (p) => events.push({ name, p: { ...p } }));
  }
  // The render phase attaches the sector dimmer to the frame bus; mirror that wiring so
  // the encounter's light requests land on the real owner in this boot.
  resetSectorDimmerForTest();
  attachSectorDimmer(bus);
  const director = host.runtime.getSystem('encounterDirector');

  // Real activation: entering the sector plans the day, the planner's booked row queues
  // in pending, and the pump fires it through its pacing gates and proximity check.
  // Only the row's planner delay is fast-forwarded (fixture time staging).
  bus.emit('sector:enter', { sectorId });
  const queued = (state.encounterDirector.pending || [])
    .find((item) => item.shapeId === SHAPE && item.encounterId === booked.encounterId);
  assert.ok(queued, 'the real planner booking queued on sector enter');
  assert.deepEqual({ ...queued.zoneCenter }, { ...booked.zoneCenter }, 'the queued row is the booked zone');
  queued.dueAt = state.simTime;
  let live = null;
  let waited = 0;
  while (waited < 24000 && !live) {
    host.step(60);
    waited += 60;
    live = Object.values(state.encounterDirector.live || {})
      .find((l) => l.shapeId === SHAPE) || null;
  }
  assert.ok(live, 'the director pump fired the booked courier with the player in her zone');
  assert.equal(live.id, booked.encounterId, 'the live encounter is the planner booking itself');
  // Schedule isolation AFTER the real activation: no ambient schedule refires mid-chase.
  state.encounterDirector.pending.length = 0;
  for (const other of Object.values(state.encounterDirector.live || {})) {
    if (other.id !== live.id) director.abort(other, 'test_isolation');
  }
  host.step(4);
  assert.ok(live.data.blackoutCourier && live.data.blackoutCourier.courierId != null,
    'the courier spawned on activation');
  const w = live.data.blackoutCourier;
  const ent = (id) => state.entities.get(id);
  return { host, state, bus, director, live, w, events, ent };
}

const outcomes = (h) => h.events.filter((e) => e.name === 'encounter:resolved' && e.p.shape === SHAPE).map((e) => e.p.outcome);
const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const blackoutCues = (h) => h.events.filter((e) => e.name === 'presentation:cue' && e.p.id === BLACKOUT_CUE_ID
  && e.p.sourceEvent === 'blackout_courier:blackout');
const lightsOutCues = (h) => h.events.filter((e) => e.name === 'presentation:cue' && e.p.id === LIGHTS_OUT_CUE_ID
  && e.p.sourceEvent === 'blackout_courier:lights_out');
const lightEvents = (h) => h.events.filter((e) => e.name === 'swarm:arenaLights'
  && e.p.shape === SHAPE);

/** The exact rep intents this encounter wrote, by reason — ambient world rep noise over
 *  a minutes-long simulated chase cannot be allowed to stand in for our own ledger. */
function repIntentSum(h, reason, factionId) {
  return h.events
    .filter((e) => e.name === 'faction:repDelta' && e.p.reason === reason && e.p.factionId === factionId)
    .reduce((sum, e) => sum + (e.p.delta || 0), 0);
}

/** What the courier desk itself has wired; the wider world can pay bounties and loot meanwhile. */
const receiptPayCr = (h) => h.events
  .filter((e) => e.name === 'economy:grantCredits' && e.p.reason === 'the_blackout_courier:receipt')
  .reduce((sum, e) => sum + e.p.amount, 0);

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
    // The placement and the velocity each carry the hull this far, so together they reach the
    // target and stop. At full speed it would swing about the target and ram whoever came by.
    const advance = Math.min(len / 2, speed * (10 / 60));
    player.pos = { x: player.pos.x + (dx / len) * advance, z: player.pos.z + (dz / len) * advance };
    player.vel = { x: (dx / len) * advance * 6, z: (dz / len) * advance * 6 };
    h.host.step(10);
    stepped += 10;
  }
  player.vel = { x: 0, z: 0 };
  return stepped;
}

/** Fly beside the moving courier in staged segments until she is inside latch reach. */
function flyBesideCourier(h, { speed = 240, arrivedWu = 85, maxTicks = 9000 } = {}) {
  const player = playerEnt(h);
  const courier = h.ent(h.w.courierId);
  let stepped = 0;
  while (stepped < maxTicks && dist(player.pos, courier.pos) > arrivedWu) {
    const tx = courier.pos.x + 55, tz = courier.pos.z;
    const dx = tx - player.pos.x, dz = tz - player.pos.z;
    const len = Math.hypot(dx, dz) || 1;
    const advance = Math.min(len, speed * (10 / 60));
    player.pos = { x: player.pos.x + (dx / len) * advance, z: player.pos.z + (dz / len) * advance };
    player.vel = { x: (dx / len) * speed, z: (dz / len) * speed };
    h.host.step(10);
    stepped += 10;
  }
  return stepped;
}

/** The active player-owned kernel attachment on the courier, if the line is on her. */
function kernelLineOnCourier(h) {
  return (() => {
    const kernel = getCombatKernel({ state: h.state, bus: h.bus });
    const rows = (kernel && kernel.attachments && kernel.attachments.listForEntity(h.w.courierId)) || [];
    return rows.find((a) => a && a.state === 'active' && a.ownerId === h.state.playerId) || null;
  })();
}

/**
 * Latch through the real player tether input: nearest-mode Massline fire
 * (`state.input.actions.tetherFire`) into tetherGameplay, which acquires the nearest
 * attachable body and creates the kernel attachment itself. Nothing is fabricated —
 * if the input path refuses, this fails here with its denials.
 */
function fireLatchInput(h) {
  h.state.input.tetherMode = 'nearest';
  h.state.input.actions = { tetherFire: true, tetherCut: false, reelDelta: 0 };
  // The press lasts one tick, as the input owner writes it; a second tick would read as F again
  // and take the line back off.
  h.host.step(1);
  h.state.input.actions = { tetherFire: false, tetherCut: false, reelDelta: 0 };
  h.host.step(3);
}

function latchCourierViaInput(h) {
  for (let attempt = 0; attempt < 6; attempt++) {
    flyBesideCourier(h);
    fireLatchInput(h);
    const line = kernelLineOnCourier(h);
    if (line) return line;
    h.host.step(30);
  }
  const denials = h.events.filter((e) => e.name === 'tether:latchDenied').map((e) => e.p.reason);
  assert.fail(`real tether input never latched the courier (denials: ${denials.join(', ') || 'none'})`);
  return null;
}

/** Cut the line through the real massline cut input, as a pilot releasing the tow does. */
function cutLineViaInput(h) {
  h.state.input.actions = { tetherFire: false, tetherCut: true, reelDelta: 0, massline: { cut: true } };
  h.host.step(2);
  h.state.input.actions = { tetherFire: false, tetherCut: false, reelDelta: 0 };
  h.host.step(10);
  assert.equal(kernelLineOnCourier(h), null, 'the cut input really took the line off her');
}

/** Haul the latched courier toward the receipt beacon, re-laying the line if it parts. */
function haulTowardBeacon(h, { stopAtWu = null, maxTicks = 24000 } = {}) {
  const courier = h.ent(h.w.courierId);
  const player = playerEnt(h);
  let stepped = 0;
  while (stepped < maxTicks && outcomes(h).length === 0) {
    if (stopAtWu != null && dist(courier.pos, h.w.startPoint) <= stopAtWu) break;
    if (!kernelLineOnCourier(h)) {
      latchCourierViaInput(h);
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
  return stepped;
}

/** Tow the courier home on the real line and assert the one receipt, paid once. */
function towBackAndAssertDelivered(h, before) {
  const courier = h.ent(h.w.courierId);
  const att = latchCourierViaInput(h);
  assert.equal(att.targetId, h.w.courierId, 'the live attachment holds the courier');
  h.host.step(30);
  assert.deepEqual(outcomes(h), [], 'the latch alone delivers nothing');
  assert.equal(receiptPayCr(h), 0, 'the latch alone wires no pay');

  haulTowardBeacon(h);
  h.host.step(60);
  assert.ok(dist(courier.pos, h.w.startPoint) <= BLACKOUT_COURIER.towReturnWu,
    `the courier body was towed back to the beacon (${Math.round(dist(courier.pos, h.w.startPoint))} WU)`);
  assert.deepEqual(outcomes(h), ['delivered']);
  const after = snapshot(h);
  assert.equal(receiptPayCr(h), BLACKOUT_COURIER.payCr,
    'the desk wired the receipt pay once, on the delivered body');
  assert.ok(after.credits >= before.credits + BLACKOUT_COURIER.payCr, 'and the pilot holds it');
  assert.equal(repIntentSum(h, 'the_blackout_courier_delivered', 'faction_mts'),
    BLACKOUT_COURIER.repDeliveredMts, 'the desk intent written on delivery');
  assert.equal(repIntentSum(h, 'the_blackout_courier_delivered', 'faction_dmc'),
    BLACKOUT_COURIER.repDeliveredDmc, 'the syndicate intent written on delivery');
  // Resulting standing is the factions system's own round on those intents (+4/-2
  // written, plus its one spillover against the syndicate); over a minutes-long chase
  // the wider world writes rep of its own, so the exact ledger asserted here is the
  // intent stream above plus the resulting credits — not a whole-world rep snapshot.
  assert.match(courier.data.scanLabel, /DELIVERED AT THE RECEIPT BEACON/);
  assert.equal(h.live.roles[h.w.courierId], undefined, 'the delivered courier stays in the world');
  // The dark ends with the encounter: exactly one restore request, level 1, at retire.
  const restores = lightEvents(h).filter((e) => e.p.reason === 'blackout_courier:lights_restore');
  assert.equal(restores.length, 1, 'the lane lights are asked back exactly once');
  assert.equal(restores[0].p.level, 1);
  // Exactly once: no second latch, no second pay.
  h.host.step(180);
  assert.deepEqual(outcomes(h), ['delivered'], 'the receipt resolves once');
  assert.deepEqual(snapshot(h), after, 'the pay and standing are not written twice');
}

/**
 * The wide-line catch: watch her flee from the gap mouth on the lane axis until she is
 * well under way, then close in behind her and hold the tail at her own velocity.
 */
function catchOnWideLine(h) {
  const courier = h.ent(h.w.courierId);
  const player = playerEnt(h);
  const startPos = { ...h.w.startPoint };

  const axisLen0 = dist(h.w.mergePoint, h.w.startPoint);
  const ux0 = (h.w.mergePoint.x - h.w.startPoint.x) / axisLen0;
  const uz0 = (h.w.mergePoint.z - h.w.startPoint.z) / axisLen0;
  const gapMouth = {
    x: h.w.mergePoint.x - ux0 * BLACKOUT_COURIER.mergeWu,
    z: h.w.mergePoint.z - uz0 * BLACKOUT_COURIER.mergeWu,
  };
  flyTo(h, gapMouth, { speed: 280, maxTicks: 6000, arrivedWu: 45 });
  let witnessed = 0;
  while (witnessed < 20000 && dist(courier.pos, startPos) <= 350 && outcomes(h).length === 0) {
    player.vel = { x: 0, z: 0 };
    h.host.step(10);
    witnessed += 10;
  }
  assert.ok(dist(courier.pos, startPos) > 350,
    `she fled under her own transit (${Math.round(dist(courier.pos, startPos))} WU)`);
  assert.equal(h.w.caught, false, 'watching from the gap mouth catches nothing');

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
  assert.ok(h.w.maxFleeWu >= BLACKOUT_COURIER.minFleeWu,
    `her untethered flee was banked (${Math.round(h.w.maxFleeWu)} WU >= ${BLACKOUT_COURIER.minFleeWu})`);
  assert.equal(h.w.caught, true, 'the matched tail caught her');
  assert.equal(h.w.caughtRoute, 'wide_line', 'caught on the wide line, by the sustained tail');
  return courier;
}

test('registered for the trade-lane route, booked by the planner, and the blackout lasts in the rig', async () => {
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

    // The dark LASTS: one lasting level request on the sector rig, which the dimmer
    // owner holds — scaled rig lights, still scaled a frame later, no restore yet.
    const lights = lightEvents(h);
    assert.equal(lights.length, 1, 'exactly one lasting light-level request at the blackout');
    assert.equal(lights[0].p.level, BLACKOUT_COURIER.laneDarkLevel);
    assert.equal(lights[0].p.reason, 'blackout_courier:blackout');
    const rig = {
      _sectorPaletteRig: {
        lights: {
          ambient: { intensity: 1 }, key: { intensity: 2 },
          rim: { intensity: 1 }, fill: { intensity: 1 },
        },
      },
    };
    applySectorDimmer(rig, BLACKOUT_COURIER.darkFadeS + 1);
    assert.equal(sectorDimmerStatus().target, BLACKOUT_COURIER.laneDarkLevel);
    assert.equal(rig._sectorPaletteRig.lights.ambient.intensity, BLACKOUT_COURIER.laneDarkLevel,
      'the sector rig itself is darkened, not just cued');
    assert.equal(rig._sectorPaletteRig.lights.key.intensity, 2 * BLACKOUT_COURIER.laneDarkLevel);
    applySectorDimmer(rig, 1);
    assert.equal(rig._sectorPaletteRig.lights.ambient.intensity, BLACKOUT_COURIER.laneDarkLevel,
      'the dark holds frame after frame until the encounter retires');

    // Untouched and out of earshot: fly clear down-lane (her opening heading carries
    // her briefly toward the witness position), then stand off — no lights-out, no
    // deeper dim, no resolution, no pay while the blackout simply stands.
    flyTo(h, { x: booked.zoneCenter.x + 2600, z: booked.zoneCenter.z + 300 }, { speed: 300, maxTicks: 6000, arrivedWu: 60 });
    h.host.step(120);
    assert.equal(lightsOutCues(h).length, 0, 'her lamps stay lit while nobody closes in');
    assert.equal(lightEvents(h).length, 1, 'no light change while the blackout simply stands');
    assert.deepEqual(outcomes(h), []);
    assert.equal(snapshot(h).credits, before.credits);
  } finally { h.host.dispose(); }
});

test('wide line: an early latch pays nothing, a held matched-speed tail catches her, and the tow back wires one receipt', async () => {
  const { booked, sectorId } = findBookedPlan();
  const h = await boot(booked, sectorId);
  try {
    const before = snapshot(h);
    const courier = h.ent(h.w.courierId);

    // The early latch: fly beside her in the first metres of her run and put the real
    // line on her. The kernel attachment is live, but she has not fled — no catch.
    flyBesideCourier(h, { speed: 260, arrivedWu: 85 });
    const fleeAtLatch = dist(courier.pos, h.w.startPoint);
    fireLatchInput(h);
    h.host.step(30);
    assert.ok(kernelLineOnCourier(h), 'the early line really is on her (live kernel attachment)');
    assert.ok(fleeAtLatch < BLACKOUT_COURIER.minFleeWu,
      `latched before she had fled the minimum (${Math.round(fleeAtLatch)} WU < ${BLACKOUT_COURIER.minFleeWu})`);
    assert.equal(h.w.caught, false, 'an early latch catches nothing');
    assert.equal(h.w.towing, false, 'an early latch starts no tow credit');
    assert.deepEqual(outcomes(h), [], 'an early latch resolves nothing');
    assert.equal(snapshot(h).credits, before.credits, 'an early latch pays nothing');
    cutLineViaInput(h);
    assert.equal(h.w.caught, false, 'cutting the early line still catches nothing');
    assert.deepEqual(outcomes(h), []);
    assert.equal(snapshot(h).credits, before.credits);

    catchOnWideLine(h);
    assert.equal(courier.data.intent.moveX, 0, 'her thrust is cut in the world at the catch');
    assert.equal(courier.data.intent.moveZ, 0, 'her thrust is cut in the world at the catch');
    assert.equal(courier.data.intent.fire, false, 'her guns stay cold at the catch');
    assert.match(courier.data.scanLabel, /CAUGHT ON THE WIDE LINE/);
    // Closing in killed her lamps exactly once, in the world at her hull, before the catch —
    // and the rig dims deeper on the lasting seam at the same moment.
    const dark = lightsOutCues(h);
    assert.equal(dark.length, 1, 'exactly one lights-out cue when she spots the tail');
    assert.equal(dark[0].p.sourceEvent, 'blackout_courier:lights_out');
    assert.equal(dark[0].p.targetId, h.w.courierId, 'the cue bursts at the courier hull');
    assert.ok(h.w.darkAt <= h.w.caughtAt, 'the lamps went out before the catch');
    const deepened = lightEvents(h).filter((e) => e.p.reason === 'blackout_courier:lights_out');
    assert.equal(deepened.length, 1, 'one deeper lasting dim when her lamps go out');
    assert.equal(deepened[0].p.level, BLACKOUT_COURIER.lampsOutLevel);
    assert.deepEqual(outcomes(h), [], 'the catch alone resolves nothing');
    assert.equal(snapshot(h).credits, before.credits, 'the catch alone pays nothing');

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
    const startPos = { ...h.w.startPoint };

    // Watch her take the wide bend from the gap mouth on the lane axis (she is embodied
    // near the witness and really flies the first leg), then fly the straight lane
    // through the rock gap to the merge and station there, slow.
    const axisLen = dist(merge, h.w.startPoint);
    const ux = (merge.x - h.w.startPoint.x) / axisLen;
    const uz = (merge.z - h.w.startPoint.z) / axisLen;
    const gapEntry = { x: merge.x - ux * BLACKOUT_COURIER.mergeWu, z: merge.z - uz * BLACKOUT_COURIER.mergeWu };
    flyTo(h, gapEntry, { speed: 280, maxTicks: 6000, arrivedWu: 40 });
    let witnessed = 0;
    while (witnessed < 20000 && outcomes(h).length === 0
      && !(h.w.wpIndex >= 1 && dist(courier.pos, merge) > 550)) {
      // Hold the witness at the gap mouth: entity.vel is a mirror, so only placing the hull stops it.
      player.pos = { ...gapEntry };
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
      // One tick at a time: she drifts on after the cut-off, so read her where the block caught her.
      h.host.step(1);
      stepped += 1;
    }
    // A hull far from the pilot is folded away and rebuilt on approach: read the one on screen.
    const hull = h.ent(h.w.courierId);
    assert.ok(dist(hull.pos, startPos) > 400,
      `she flew the wide bend to the merge (${Math.round(dist(hull.pos, startPos))} WU)`);
    assert.ok(h.w.maxFleeWu >= BLACKOUT_COURIER.minFleeWu,
      `her untethered flee was banked (${Math.round(h.w.maxFleeWu)} WU)`);
    assert.equal(h.w.caught, true, 'the stationed player cut her off at the merge');
    assert.equal(h.w.caughtRoute, 'shortcut', 'caught by the shortcut, not the tail');
    assert.ok(dist(hull.pos, merge) <= BLACKOUT_COURIER.interceptWu,
      'her body is at the merge where the block was');
    assert.match(hull.data.scanLabel, /CUT OFF AT THE SHORTCUT MERGE/);
    assert.deepEqual(outcomes(h), [], 'the cut-off alone resolves nothing');
    assert.equal(receiptPayCr(h), 0, 'the cut-off alone pays nothing');

    towBackAndAssertDelivered(h, before);
  } finally { h.host.dispose(); }
});

test('release: a courier cut loose inside the delivery radius pays nothing until she is on the line again', async () => {
  const { booked, sectorId } = findBookedPlan();
  const h = await boot(booked, sectorId);
  try {
    const before = snapshot(h);
    const courier = catchOnWideLine(h);
    assert.equal(snapshot(h).credits, before.credits, 'the catch pays nothing');

    // Tow her most of the way home on the real line, then cut her loose short of the
    // beacon. A previous latch must not be banked credit.
    latchCourierViaInput(h);
    haulTowardBeacon(h, { stopAtWu: 450 });
    assert.ok(dist(courier.pos, h.w.startPoint) > BLACKOUT_COURIER.towReturnWu,
      'she is still outside the delivery radius on the tow');
    assert.deepEqual(outcomes(h), [], 'the tow alone has delivered nothing yet');
    cutLineViaInput(h);
    h.host.step(60);
    assert.equal(h.w.towing, false, 'the cut ends the tow');
    assert.equal(h.w.caught, true, 'she stays caught and drifting after the cut');

    // Her drifting body inside the delivery radius, no line on her: still nothing.
    courier.pos = { x: h.w.startPoint.x + 40, z: h.w.startPoint.z };
    courier.vel = { x: 0, z: 0 };
    flyTo(h, { x: h.w.startPoint.x + 900, z: h.w.startPoint.z + 900 },
      { speed: 240, maxTicks: 4000, arrivedWu: 60 });
    h.host.step(180);
    assert.deepEqual(outcomes(h), [], 'a released courier at the beacon resolves nothing');
    assert.equal(snapshot(h).credits, before.credits, 'a released courier at the beacon pays nothing');

    // On the line again at the beacon, the same body delivers — and pays exactly once.
    latchCourierViaInput(h);
    h.host.step(120);
    assert.deepEqual(outcomes(h), ['delivered'], 'currently tethered at the beacon, she delivers');
    assert.equal(snapshot(h).credits, before.credits + BLACKOUT_COURIER.payCr,
      'the desk wired the receipt pay on the real delivery');
  } finally { h.host.dispose(); }
});

test('long tow: a tow still running past the blackout deadline is not lost, and delivers', async () => {
  const { booked, sectorId } = findBookedPlan();
  const h = await boot(booked, sectorId);
  try {
    const before = snapshot(h);
    const courier = catchOnWideLine(h);
    latchCourierViaInput(h);
    const originalDeadline = h.live.deadlineAt;

    // Hold station on the tow, on the line, well past the original deadline.
    const player = playerEnt(h);
    player.vel = { x: 0, z: 0 };
    let held = 0;
    while (h.state.simTime < originalDeadline + 30 && held < 60000) {
      // The pilot sits on the line and lets it be; re-placing the ship each step drags the pair away.
      if (!kernelLineOnCourier(h)) latchCourierViaInput(h);
      h.host.step(10);
      held += 10;
    }
    assert.ok(h.state.simTime > originalDeadline,
      `the tow ran past the original deadline (${h.state.simTime.toFixed(0)}s > ${originalDeadline.toFixed(0)}s)`);
    assert.deepEqual(outcomes(h), [], 'a caught courier past the deadline never resolves as escaped');
    // Credits are this encounter's pay line (the wider world's ambient schedule can
    // move faction standing over a seven-minute hold; it cannot wire this receipt).
    assert.equal(snapshot(h).credits, before.credits, 'the long tow has wired no pay yet');
    assert.equal(h.w.caught, true, 'she is still caught');
    assert.equal(h.w.towing, true, 'she is still in tow');
    assert.ok(h.live.deadlineAt > originalDeadline,
      `the deadline rolled forward while caught/in tow (${h.live.deadlineAt.toFixed(0)}s)`);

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
    assert.equal(repIntentSum(h, 'the_blackout_courier_escaped', 'faction_mts'),
      BLACKOUT_COURIER.repEscapedMts, 'the desk remembers the missed receipt');
    assert.match(courier.data.scanLabel, /GONE DARK OUT OF THE BLACKOUT/);
    assert.equal(courier.data.ai.activity.kind, 'transit', 'she keeps her exit transit past the resolve');
    assert.equal(h.live.roles[h.w.courierId], undefined, 'the escaped courier is released to the world');
    assert.ok(dist(courier.pos, h.w.exitPoint) <= BLACKOUT_COURIER.exitReachWu + 60,
      'her body really reached the exit ground');
    const restores = lightEvents(h).filter((e) => e.p.reason === 'blackout_courier:lights_restore');
    assert.equal(restores.length, 1, 'the lane lights come back when she escapes');
    assert.equal(restores[0].p.level, 1);
    h.host.step(120);
    assert.deepEqual(outcomes(h), ['escaped'], 'the escape resolves once');
  } finally { h.host.dispose(); }
});
