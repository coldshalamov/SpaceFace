// fh2-u-fourth-toll — THE FOURTH TOLL. A gate bar across the trade lane, a warden on the
// post, and haulers queued short of it. No firefight: pay the plain fee and the bar
// physically slides aside (charge through d.charge, the existing gate cue at the bar), wait
// in line while the queue cycles on the lane's own clock, or refuse and the gate stays shut.
//
// This test drives the ordinary route end to end: the real planner (planEncounters) books
// the shape for a real Helios/Tethys trade-lane zone, a sector:enter plans that booking into
// the director's pending queue, and the director's pump fires it when due with the player
// standing in the zone. No force flag, no invented anchor, no hand-advanced sim time —
// ships cross, or fail to, under the tactical helm at fixed-step pace.
import assert from 'node:assert/strict';
import test from 'node:test';
import { bootRealPath, OPEN_SPACE_BOUNDS } from '../scripts/lib/bench/realPath.mjs';
import { spawnBudget } from '../src/systems/spawnBudget.js';
import { encounterDirector, planEncounters } from '../src/systems/encounterDirector.js';
import { economy } from '../src/systems/economy.js';
import { cargo } from '../src/systems/cargo.js';
import { factions } from '../src/systems/factions.js';
import { combat } from '../src/systems/combat.js';
import { lootShards } from '../src/systems/lootShards.js';
import { ENCOUNTERS } from '../src/data/encounters.js';
import { zonesForSector } from '../src/data/sectorZones.js';
import { ENCOUNTER_REPETITION_DAY_SECONDS } from '../src/systems/encounterScripts.js';
import { FOURTH_TOLL } from '../src/data/encounters/8306-fourth-toll.js';

const SEED = 4242;
const SECTORS = ['sector_helios_prime', 'sector_tethys_junction'];
const SHAPE = 'the_fourth_toll';
const GATE_CUE_ID = 'travel.gate.approach';
const REFUSE_CUE_ID = 'travel.cruise.cancelled';

// The soonest real booking the planner offers for this shape on a trade lane in either
// gated sector (search stops once a booking lands under 70 s out; the day loop is the
// planner's own, so the booking is whatever the shipped planner books).
let bookingPromise = null;
function findBooking() {
  if (!bookingPromise) {
    bookingPromise = (async () => {
      let best = null;
      for (let day = 0; day < 365 && !(best && best.item.delay < 70); day++) {
        for (const sectorId of SECTORS) {
          const items = planEncounters(SEED, sectorId, day, zonesForSector(sectorId));
          for (const item of items) {
            if (item.shapeId !== SHAPE || item.zoneType !== 'trade_lane') continue;
            if (!best || item.delay < best.item.delay) best = { sectorId, day, item };
          }
        }
      }
      assert.ok(best, 'planner never books the fourth toll on a Helios/Tethys trade lane in 365 days');
      return best;
    })();
  }
  return bookingPromise;
}

async function boot() {
  const booking = await findBooking();
  const playerPos = { x: booking.item.zoneCenter.x - 380, z: booking.item.zoneCenter.z - 260 };
  const host = await bootRealPath({
    seed: SEED,
    bounds: OPEN_SPACE_BOUNDS,
    systems: [spawnBudget, encounterDirector, economy, cargo, factions, lootShards,
      'tacticalAI', 'flightV3', 'aiPorts', 'collisionConsequences', 'physics', combat],
    hulls: [{ hullId: 'ship_kestrel', pos: playerPos, isPlayer: true, factionId: 'faction_free' }],
  });
  const { state, bus } = host;
  const events = [];
  for (const name of [
    'encounter:resolved', 'encounter:voice', 'encounter:choiceOffered',
    'economy:chargeCredits', 'economy:grantCredits', 'faction:repDelta', 'presentation:cue',
  ]) {
    bus.on(name, (p) => events.push({ name, p: { ...p } }));
  }
  // The director's real entry: sector day is set to the booking's day, the player stands
  // in the booked trade-lane zone, and sector:enter runs the planner into pending. The
  // pump then fires the due item itself — pacing, pressure and proximity gates included.
  host.withFeatures(() => {
    state.world.currentSectorId = booking.sectorId;
    state.world.activeSector = { stations: [], fields: [], hazards: [], pois: [], gates: [] };
    state.simTime = booking.day * ENCOUNTER_REPETITION_DAY_SECONDS;
    state.player.credits = 5000;
    bus.emit('sector:enter', { sectorId: booking.sectorId });
  });
  const director = host.runtime.getSystem('encounterDirector');
  const dir = state.encounterDirector;
  const plannedBooking = (dir.pending || []).find((p) => p.encounterId === booking.item.encounterId);
  assert.ok(plannedBooking && plannedBooking.shapeId === SHAPE,
    'the planner booking entered the director pending queue');
  const liveOf = () => Object.values(dir.live).find((l) => l.shapeId === SHAPE);
  host.step(60 * 1500, { after: () => !liveOf() });
  const live = liveOf();
  assert.ok(live, 'the director pump fired the planned fourth toll');
  host.step(4);
  const w = live.data.fourthToll;
  assert.ok(w, 'the fired scene carries its toll state');
  const ent = (id) => state.entities.get(id);
  return { host, state, bus, director, dir, live, w, events, ent, booking, plannedBooking };
}

const outcomes = (h) => h.events
  .filter((e) => e.name === 'encounter:resolved' && e.p.shape === SHAPE)
  .map((e) => e.p.outcome);
// Other planned neighbours may fire during the long real-time waits (a patrol scan, a
// dust vignette) — their charges and rep are theirs. The toll's own money and standing
// are scoped by the reasons this encounter writes.
const charges = (h) => h.events
  .filter((e) => e.name === 'economy:chargeCredits' && e.p.reason === 'the_fourth_toll:paid')
  .map((e) => e.p);
const reps = (h) => h.events
  .filter((e) => e.name === 'faction:repDelta' && String(e.p.reason || '').startsWith('the_fourth_toll'))
  .map((e) => ({ factionId: e.p.factionId, delta: e.p.delta, reason: e.p.reason }));
const gateCues = (h) => h.events.filter((e) => e.name === 'presentation:cue' && e.p.id === GATE_CUE_ID
  && String(e.p.sourceEvent || '').startsWith('fourth_toll:gate_open'));
const refuseCues = (h) => h.events.filter((e) => e.name === 'presentation:cue' && e.p.id === REFUSE_CUE_ID
  && e.p.sourceEvent === 'fourth_toll:refused');
const choose = (h, id) => h.host.withFeatures(() => h.bus.emit('encounter:choose', { encounterId: h.live.id, choiceId: id }));
const alongPost = (h, pos) => (pos.x - h.w.post.x) * h.w.u.x + (pos.z - h.w.post.z) * h.w.u.z;
const lateralPost = (h, pos) => (pos.x - h.w.post.x) * h.w.n.x + (pos.z - h.w.post.z) * h.w.n.z;

// Step real fixed ticks until the predicate reads true (checked after every tick).
function stepUntil(h, maxTicks, predicate) {
  let ticks = 0;
  h.host.step(maxTicks, { after: () => { ticks++; return !predicate(); } });
  return ticks;
}
function runUntilResolved(h, maxTicks, observe) {
  return stepUntil(h, maxTicks, () => {
    if (observe) observe();
    return outcomes(h).length > 0;
  });
}

test('registered for the trade-lane route, booked by the real planner, and the shut gate is a wreck bar between wreck pylons', async () => {
  const enc = ENCOUNTERS[SHAPE];
  assert.ok(enc, 'registered through the generated index');
  assert.deepEqual([...enc.zoneTypes], ['trade_lane']);
  assert.deepEqual([...enc.gates.sectorIds].sort(), ['sector_helios_prime', 'sector_tethys_junction']);
  assert.equal(enc.script, 'selfRegistered');
  for (const outcome of ['paid', 'waited_through', 'left']) {
    assert.ok(enc.receipts[outcome], `receipt for ${outcome}`);
  }
  assert.equal(enc.choices.find((c) => c.id === 'pay_toll')?.needs, 'credits',
    'the pay choice rides the existing credits gate');

  const booking = await findBooking();
  assert.ok(SECTORS.includes(booking.sectorId), 'the booking is in a gated sector');
  assert.equal(booking.item.zoneType, 'trade_lane', 'the booking sits on a real trade-lane zone');

  const h = await boot();
  try {
    assert.equal(h.plannedBooking.zoneCenter.x, booking.item.zoneCenter.x);
    assert.equal(h.plannedBooking.zoneCenter.z, booking.item.zoneCenter.z);
    assert.equal(h.live.plan.zoneCenter.x, booking.item.zoneCenter.x, 'the scene stands at the booked zone');

    // The bar is the toll-gate template's body — type wreck, not the default lane beacon —
    // chained segment to segment across the lane between two wreck pylons.
    assert.equal(h.w.gateSegments.length, 5, 'the bar is a chain of wreck segments');
    const offsets = h.w.gateSegments.map((s) => s.offset).sort((a, b) => a - b);
    assert.deepEqual(offsets, [-54, -27, 0, 27, 54], 'segments span the lane across');
    for (const seg of h.w.gateSegments) {
      const ent = h.ent(seg.id);
      assert.equal(ent.type, 'wreck', 'each bar segment renders as a toll-gate wreck body');
      assert.equal(ent.radius, FOURTH_TOLL.barSegmentRadiusWu);
      assert.ok(Math.abs(alongPost(h, ent.pos)) < 3, 'the bar stands on the gate line');
      assert.ok(Math.abs(lateralPost(h, ent.pos) - seg.offset) < 3,
        `segments sit at their shut offsets (seg lateral ${lateralPost(h, ent.pos).toFixed(1)} vs ${seg.offset})`);
    }
    const bar = h.ent(h.w.gateId);
    assert.match(bar.data.scanLabel, /TOLL GATE — SHUT/);
    assert.equal(h.w.pylonIds.length, 2, 'two pylons draw the gate corridor');
    for (const [id, side] of h.w.pylonIds.map((id, i) => [id, i === 0 ? -1 : 1])) {
      const pylon = h.ent(id);
      assert.equal(pylon.type, 'wreck', 'each pylon is a wreck body, not a beacon');
      assert.equal(pylon.radius, FOURTH_TOLL.pylonRadiusWu);
      assert.ok(Math.abs(Math.abs(lateralPost(h, pylon.pos)) - FOURTH_TOLL.pylonSideWu) < 4,
        `pylons stand astride the lane at the corridor ends (lateral ${lateralPost(h, pylon.pos).toFixed(1)})`);
    }

    const warden = h.ent(h.w.wardenId);
    assert.ok(warden && warden.alive !== false, 'the warden is a live hull');
    assert.equal(warden.factionId, 'faction_mts');
    assert.match(warden.data.scanLabel, /GATE WARDEN/);
    assert.equal(h.w.queueIds.length, FOURTH_TOLL.queueCount, 'the queue stands short of the bar');
    for (const id of h.w.queueIds) {
      const ship = h.ent(id);
      assert.ok(ship && ship.alive !== false, 'each queued hauler is a live hull');
      assert.match(ship.data.scanLabel, /TOLL QUEUE — WAITING/);
      assert.ok(alongPost(h, ship.pos) < 0, 'the queue waits on the approach side of the bar');
    }
    const offered = h.events.find((e) => e.name === 'encounter:choiceOffered' && e.p.encounterId === h.live.id);
    assert.ok(offered, 'pay / wait / refuse ride the wire');
    assert.deepEqual(offered.p.options.map((o) => o.id).sort(), ['leave_it', 'pay_toll', 'wait_in_queue']);
    assert.equal(offered.p.options.find((o) => o.id === 'pay_toll').available, true,
      'a pilot who can cover the fee is offered the pay choice');

    // Untouched, the queue cycles on the lane's own clock and a real hauler flies through
    // the gate plane under the helm — positions, not just transit orders.
    const firstFront = h.w.queueIds[0];
    const frontStart = alongPost(h, h.ent(firstFront).pos);
    assert.ok(frontStart < 0);
    stepUntil(h, 60 * 90, () => alongPost(h, h.ent(firstFront).pos) > 0);
    const frontNow = alongPost(h, h.ent(firstFront).pos);
    assert.ok(frontNow > 0, `the front hauler actually crossed the bar plane (${Math.round(frontStart)} -> ${Math.round(frontNow)}wu along)`);
    assert.deepEqual(outcomes(h), [], 'the cycling queue alone never resolves the scene');
    assert.deepEqual(charges(h), [], 'queued haulers pay in fiction, never from the pilot');
    assert.equal(h.state.player.credits, 5000);
  } finally { h.host.dispose(); }
});

test('pay it: the fee leaves the purse, the gate cue sounds at the bar, and the wreck bar slides open', async () => {
  const h = await boot();
  try {
    // Let any crossing finish so the bar stands shut when the pilot pays.
    stepUntil(h, 60 * 120, () => h.w.crossingId == null && h.w.barProgress === 0);
    const bar = h.ent(h.w.gateId);
    const shutPos = { ...bar.pos };
    const shutLaterals = h.w.gateSegments.map((s) => lateralPost(h, h.ent(s.id).pos));

    choose(h, 'pay_toll');
    // The charge lands the moment the pilot pays — before the bar has finished moving.
    assert.deepEqual(charges(h).map((c) => c.amount), [FOURTH_TOLL.feeCr]);
    assert.equal(charges(h)[0].reason, 'the_fourth_toll:paid');
    assert.equal(h.state.player.credits, 5000 - FOURTH_TOLL.feeCr, 'd.charge deducted the toll from the purse');
    assert.equal(gateCues(h).length, 1, 'exactly one gate cue fires at the bar');
    const cue = gateCues(h)[0].p;
    assert.equal(cue.sourceEvent, 'fourth_toll:gate_open:paid', 'the cue is this gate opening, not a routine travel cue');
    assert.equal(cue.targetId, h.w.gateId, 'the cue names the bar itself');
    assert.ok(Math.hypot(cue.position.x - shutPos.x, cue.position.z - shutPos.z) < 1,
      'the cue bursts at the shut bar');

    runUntilResolved(h, 60 * 30);
    assert.deepEqual(outcomes(h), ['paid']);
    assert.deepEqual(reps(h), [
      { factionId: 'faction_mts', delta: FOURTH_TOLL.repPaidMts, reason: 'the_fourth_toll_paid' },
    ]);
    const moved = Math.hypot(bar.pos.x - shutPos.x, bar.pos.z - shutPos.z);
    assert.ok(moved >= FOURTH_TOLL.barTravelWu - 1,
      `the bar physically slid aside (${Math.round(moved)}wu), it did not just relabel`);
    h.w.gateSegments.forEach((seg, i) => {
      const ent = h.ent(seg.id);
      // Segment bodies overlap link-to-link and physics-jostle a couple of wu around the
      // scripted slide; the travel itself is exact to that jostle, not to the decimal.
      assert.ok(Math.abs((lateralPost(h, ent.pos) - shutLaterals[i]) - FOURTH_TOLL.barTravelWu) < 5,
        `every segment slid the full travel with the bar (seg ${i}: lateral ${lateralPost(h, ent.pos).toFixed(1)} vs shut ${shutLaterals[i].toFixed(1)} + ${FOURTH_TOLL.barTravelWu})`);
      assert.ok(!(h.live.propIds || []).includes(seg.id) && ent.data.despawnAt == null,
        'the opened gate stands in the world, outside the resolve despawn sweep');
    });
    assert.match(bar.data.scanLabel, /OPEN, LANE CLEAR/);
    assert.match(h.ent(h.w.wardenId).data.scanLabel, /TOLL PAID, LANE OPEN/);

    h.host.step(120);
    assert.deepEqual(outcomes(h), ['paid'], 'the paid crossing resolves once');
    assert.deepEqual(charges(h).map((c) => c.amount), [FOURTH_TOLL.feeCr], 'the fee is not taken twice');
    assert.equal(h.state.player.credits, 5000 - FOURTH_TOLL.feeCr);
  } finally { h.host.dispose(); }
});

test('wait chosen with a hauler already crossing: the queue ahead clears and the gate opens free', async () => {
  const h = await boot();
  try {
    // Drive the first gate cycle for real: a hauler is mid-crossing when the pilot opts
    // to wait — the exact shape that used to strand the ahead-counter at one forever.
    stepUntil(h, 60 * 60, () => h.w.crossingId != null);
    const crossingId = h.w.crossingId;
    const cast = [...h.w.queueIds, crossingId];
    let maxAlong = -Infinity;
    const observe = () => {
      for (const id of cast) {
        const ent = h.ent(id);
        if (ent) maxAlong = Math.max(maxAlong, alongPost(h, ent.pos));
      }
    };
    observe();

    choose(h, 'wait_in_queue');
    assert.equal(h.live.phase, 'waiting');
    assert.equal(h.w.ahead, h.w.queueIds.length,
      'only ships still queued count ahead — the crossing hauler was already shifted');

    runUntilResolved(h, 60 * 180, observe);
    assert.deepEqual(outcomes(h), ['waited_through'],
      'the waiter is admitted when the queued line clears, not timed out as left');
    assert.ok(maxAlong > 300, `queued haulers actually flew through the gate (max along ${Math.round(maxAlong)}wu)`);
    assert.deepEqual(charges(h), [], 'waiting through costs no fee');
    assert.equal(h.state.player.credits, 5000, 'the purse is untouched by a waited-through toll');
    assert.deepEqual(reps(h), [], 'patience costs no standing either');
    assert.equal(gateCues(h).length, 1, 'the gate opens for the waiter with the same cue');
    assert.equal(gateCues(h)[0].p.sourceEvent, 'fourth_toll:gate_open:waited_through');
    const bar = h.ent(h.w.gateId);
    assert.ok(Math.abs(lateralPost(h, bar.pos) - FOURTH_TOLL.barTravelWu) < 1,
      'the bar slid fully aside for the waited-through pilot');
    assert.match(bar.data.scanLabel, /OPEN, LANE CLEAR/);
    for (const seg of h.w.gateSegments) {
      const ent = h.ent(seg.id);
      assert.ok(!(h.live.propIds || []).includes(seg.id) && ent.data.despawnAt == null,
        'the opened gate is released to the world, not despawned by the resolve');
    }
    h.host.step(120);
    assert.deepEqual(outcomes(h), ['waited_through'], 'the waited crossing resolves once');
  } finally { h.host.dispose(); }
});

test('refuse while a hauler is crossing: the bar returns shut, stands after the resolve, and the crossing hauler holds', async () => {
  const h = await boot();
  try {
    stepUntil(h, 60 * 60, () => h.w.crossingId != null);
    const crossingId = h.w.crossingId;
    // Fly the crossing hauler up to the gate: the bar is open for it when the pilot refuses.
    stepUntil(h, 60 * 60, () => alongPost(h, h.ent(crossingId).pos) > -80);
    assert.ok(h.w.barProgress > 0.5, `the bar is open for the crossing hauler (progress ${h.w.barProgress.toFixed(2)})`);
    assert.ok(alongPost(h, h.ent(crossingId).pos) < 0, 'the hauler is still short of the bar');

    choose(h, 'leave_it');
    runUntilResolved(h, 60 * 10);
    assert.deepEqual(outcomes(h), ['left']);
    assert.deepEqual(charges(h), [], 'refusing pays nothing');
    assert.equal(h.state.player.credits, 5000, 'the purse is untouched by a refusal');
    assert.deepEqual(reps(h), [], 'refusing costs no standing — only the crossing');
    assert.equal(refuseCues(h).length, 1, 'the refusal sounds at the bar');
    assert.equal(refuseCues(h)[0].p.sourceEvent, 'fourth_toll:refused');
    assert.equal(refuseCues(h)[0].p.targetId, h.w.gateId);
    assert.equal(gateCues(h).length, 0, 'the gate never opens for a refusal');

    // The visible consequence: every segment is back at its shut offset across the lane,
    // labelled shut, and the gate props are outside the resolve despawn sweep — the shut
    // gate stands in the world after the scene resolves instead of vanishing at +45 s.
    for (const seg of h.w.gateSegments) {
      const ent = h.ent(seg.id);
      assert.ok(ent && ent.alive !== false, 'gate segments survive the resolve');
      assert.ok(Math.abs(lateralPost(h, ent.pos) - seg.offset) < 3, 'the bar returned to its shut offset');
      assert.ok(Math.abs(alongPost(h, ent.pos)) < 3, 'the bar stands on the gate line');
      assert.ok(!(h.live.propIds || []).includes(seg.id), 'gate segments left the despawn roster');
      assert.equal(ent.data.despawnAt ?? null, null, 'no resolve despawn is stamped on the shut gate');
    }
    for (const id of h.w.pylonIds) {
      const ent = h.ent(id);
      assert.ok(ent && ent.alive !== false, 'pylons survive the resolve');
      assert.ok(!(h.live.propIds || []).includes(id) && ent.data.despawnAt == null,
        'pylons left the despawn roster with the bar');
    }
    const bar = h.ent(h.w.gateId);
    assert.match(bar.data.scanLabel, /TOLL GATE — SHUT/);
    assert.match(h.ent(h.w.wardenId).data.scanLabel, /GATE STAYS SHUT/);

    // The caught hauler holds short of the shut bar instead of driving into it.
    const crossing = h.ent(crossingId);
    assert.equal(crossing.data.ai.activity.kind, 'loiter', 'the crossing hauler was held at the shut gate');
    h.host.step(300);
    assert.ok(alongPost(h, crossing.pos) < 0, 'the held hauler stays on the approach side of the shut bar');
    assert.ok(Math.abs(lateralPost(h, bar.pos)) < 5,
      `the bar is still shut across the lane seconds later (centre lateral ${lateralPost(h, bar.pos).toFixed(1)})`);
    assert.deepEqual(outcomes(h), ['left'], 'the refusal resolves once');
  } finally { h.host.dispose(); }
});
