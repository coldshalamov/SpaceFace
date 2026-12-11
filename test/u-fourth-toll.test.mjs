// fh2-u-fourth-toll — THE FOURTH TOLL. A gate bar across the trade lane, a warden on the
// post, and haulers queued short of the bar. No firefight: pay the plain fee and the bar
// physically slides aside (charge through d.charge, the existing gate cue at the bar), wait
// in line while the queue cycles on the lane's own clock, or refuse and the gate stays shut.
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
import { ENCOUNTERS } from '../src/data/encounters.js';
import { FOURTH_TOLL } from '../src/data/encounters/8306-fourth-toll.js';

const SEED = 4242;
const SECTOR = 'sector_helios_prime';
const ANCHOR = Object.freeze({ x: 7000, z: -6000 });
const SHAPE = 'the_fourth_toll';
const GATE_CUE_ID = 'travel.gate.approach';
const REFUSE_CUE_ID = 'travel.cruise.cancelled';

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
    'economy:chargeCredits', 'economy:grantCredits', 'faction:repDelta', 'presentation:cue',
  ]) {
    bus.on(name, (p) => events.push({ name, p: { ...p } }));
  }
  const director = host.runtime.getSystem('encounterDirector');
  const res = director.requestAuthoredEncounter({
    shapeId: SHAPE, encounterId: 'test_fourth_toll', sectorId: SECTOR, anchor: { ...ANCHOR },
    zoneType: 'trade_lane', zoneRadius: 900, force: true,
  });
  assert.equal(res.ok, true, JSON.stringify(res));
  const live = Object.values(state.encounterDirector.live).find((l) => l.shapeId === SHAPE);
  assert.ok(live, 'the fourth toll went live');
  const w = live.data.fourthToll;
  host.step(4);
  const ent = (id) => state.entities.get(id);
  return { host, state, bus, director, live, w, events, ent };
}

const outcomes = (h) => h.events
  .filter((e) => e.name === 'encounter:resolved' && e.p.shape === SHAPE)
  .map((e) => e.p.outcome);
const charges = (h) => h.events.filter((e) => e.name === 'economy:chargeCredits').map((e) => e.p);
const reps = (h) => h.events.filter((e) => e.name === 'faction:repDelta')
  .map((e) => ({ factionId: e.p.factionId, delta: e.p.delta, reason: e.p.reason }));
const gateCues = (h) => h.events.filter((e) => e.name === 'presentation:cue' && e.p.id === GATE_CUE_ID);
const refuseCues = (h) => h.events.filter((e) => e.name === 'presentation:cue' && e.p.id === REFUSE_CUE_ID);
const choose = (h, id) => h.host.withFeatures(() => h.bus.emit('encounter:choose', { encounterId: h.live.id, choiceId: id }));
const runUntilResolved = (h, maxTicks) => h.host.step(maxTicks, { after: () => outcomes(h).length === 0 });
const alongPost = (h, pos) => (pos.x - h.w.post.x) * h.w.u.x + (pos.z - h.w.post.z) * h.w.u.z;

test('registered for the trade-lane route, booked by the planner, and the shut gate stands with its queue', async () => {
  const enc = ENCOUNTERS[SHAPE];
  assert.ok(enc, 'registered through the generated index');
  assert.deepEqual([...enc.zoneTypes], ['trade_lane']);
  assert.deepEqual([...enc.gates.sectorIds].sort(), ['sector_helios_prime', 'sector_tethys_junction']);
  assert.equal(enc.script, 'selfRegistered');
  for (const outcome of ['paid', 'waited_through', 'left']) {
    assert.ok(enc.receipts[outcome], `receipt for ${outcome}`);
  }
  const pay = enc.choices.find((c) => c.id === 'pay_toll');
  assert.equal(pay.needs, 'credits', 'the pay choice rides the existing credits gate');

  const { planEncounters } = await import('../src/systems/encounterDirector.js');
  const { zonesForSector } = await import('../src/data/sectorZones.js');
  let booked = null;
  for (const sectorId of ['sector_helios_prime', 'sector_tethys_junction']) {
    for (let day = 0; day < 365 && !booked; day++) {
      booked = planEncounters(4242, sectorId, day, zonesForSector(sectorId))
        .find((item) => item.shapeId === SHAPE && item.zoneType === 'trade_lane') || null;
    }
    if (booked) break;
  }
  assert.ok(booked, 'planner never books the fourth toll on a trade lane in 365 days');

  const h = await boot();
  try {
    const bar = h.ent(h.w.gateId);
    assert.ok(bar && bar.alive !== false, 'the gate bar is a live body');
    assert.ok(Math.hypot(bar.pos.x - h.w.post.x, bar.pos.z - h.w.post.z) < 1, 'the bar starts shut across the lane');
    assert.match(bar.data.scanLabel, /TOLL GATE — SHUT/);
    assert.equal(h.w.pylonIds.length, 2, 'two pylons draw the gate corridor');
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
    const offered = h.events.find((e) => e.name === 'encounter:choiceOffered');
    assert.ok(offered, 'pay / wait / refuse ride the wire');
    assert.deepEqual(offered.p.options.map((o) => o.id).sort(), ['leave_it', 'pay_toll', 'wait_in_queue']);
    assert.equal(offered.p.options.find((o) => o.id === 'pay_toll').available, true,
      'a pilot who can cover the fee is offered the pay choice');

    // Untouched, nothing resolves on its own — no charge, no cue, no outcome.
    h.host.step(120);
    assert.deepEqual(outcomes(h), []);
    assert.deepEqual(charges(h), [], 'no fee taken without a payer');
    assert.equal(gateCues(h).length, 0, 'the gate does not open itself');
    assert.equal(h.state.player.credits, 5000);

    // But the world runs whether you do anything or not: one gate cycle later the front
    // hauler has paid in the fiction and is crossing, the line shuffled up, and a fresh
    // hauler joined the back.
    const firstFront = h.w.queueIds[0];
    const secondFront = h.w.queueIds[1];
    const originalLine = [...h.w.queueIds];
    h.state.simTime += FOURTH_TOLL.queueStepS + 1;
    h.host.step(60);
    assert.equal(h.w.crossingId, firstFront, 'the front hauler crosses on the gate cycle');
    assert.ok(!h.w.queueIds.includes(firstFront), 'the crossed hauler left the line');
    const crossed = h.ent(firstFront);
    assert.match(crossed.data.scanLabel, /PAID, CROSSING/);
    const activity = crossed.data.ai.activity;
    assert.equal(activity.kind, 'transit', 'the crossed hauler is sent through the gate');
    assert.ok(alongPost(h, activity.anchor) > 0, 'its transit anchor is beyond the bar');
    assert.equal(h.w.queueIds[0], secondFront, 'the line shuffled up behind it');
    assert.equal(h.w.queueIds.length, FOURTH_TOLL.queueCount, 'a fresh hauler joined the back');
    assert.ok(h.w.queueIds.some((id) => !originalLine.includes(id)), 'the back of the line is a new hull');
    assert.deepEqual(outcomes(h), [], 'the cycling queue alone never resolves the scene');
    assert.deepEqual(charges(h), [], 'queued haulers pay in fiction, never from the pilot');
  } finally { h.host.dispose(); }
});

test('pay it: the fee is charged, the gate cue sounds at the bar, and the bar itself slides open', async () => {
  const h = await boot();
  try {
    const bar = h.ent(h.w.gateId);
    const shutPos = { ...bar.pos };
    choose(h, 'pay_toll');
    // The charge lands the moment the pilot pays — before the bar has finished moving.
    assert.deepEqual(charges(h).map((c) => c.amount), [FOURTH_TOLL.feeCr]);
    assert.equal(charges(h)[0].reason, 'the_fourth_toll:paid');
    assert.equal(h.state.player.credits, 5000 - FOURTH_TOLL.feeCr);
    assert.equal(gateCues(h).length, 1, 'exactly one gate cue fires at the bar');
    const cue = gateCues(h)[0].p;
    assert.equal(cue.sourceEvent, 'fourth_toll:gate_open:paid', 'the cue is this gate opening, not a routine travel cue');
    assert.equal(cue.targetId, h.w.gateId, 'the cue names the bar itself');
    assert.ok(Math.hypot(cue.position.x - shutPos.x, cue.position.z - shutPos.z) < 1,
      'the cue bursts at the shut bar');

    runUntilResolved(h, 900);
    assert.deepEqual(outcomes(h), ['paid']);
    assert.deepEqual(reps(h), [
      { factionId: 'faction_mts', delta: FOURTH_TOLL.repPaidMts, reason: 'the_fourth_toll_paid' },
    ]);
    const moved = Math.hypot(bar.pos.x - shutPos.x, bar.pos.z - shutPos.z);
    assert.ok(moved >= FOURTH_TOLL.barTravelWu - 1,
      `the bar physically slid aside (${moved}wu), it did not just relabel`);
    assert.match(bar.data.scanLabel, /OPEN, LANE CLEAR/);
    assert.ok(!(h.live.propIds || []).includes(h.w.gateId),
      'the opened bar is released to the world, not despawned by the resolve');
    assert.match(h.ent(h.w.wardenId).data.scanLabel, /TOLL PAID, LANE OPEN/);

    h.host.step(120);
    assert.deepEqual(outcomes(h), ['paid'], 'the paid crossing resolves once');
    assert.deepEqual(charges(h).map((c) => c.amount), [FOURTH_TOLL.feeCr], 'the fee is not taken twice');
  } finally { h.host.dispose(); }
});

test('wait in line and the queue works you through free; refuse and the gate stays shut', async () => {
  // WAIT: each gate cycle burns one hauler ahead of the pilot, untouched by any fee.
  const waited = await boot();
  try {
    choose(waited, 'wait_in_queue');
    assert.equal(waited.live.phase, 'waiting');
    const originalFront = waited.w.queueIds[0];
    for (let cycle = 0; cycle < 8 && outcomes(waited).length === 0; cycle++) {
      waited.state.simTime += FOURTH_TOLL.queueStepS + 1;
      waited.host.step(240, { after: () => outcomes(waited).length === 0 });
    }
    assert.deepEqual(outcomes(waited), ['waited_through']);
    assert.deepEqual(charges(waited), [], 'waiting through costs no fee');
    assert.equal(waited.state.player.credits, 5000);
    assert.deepEqual(reps(waited), [], 'patience costs no standing either');
    const crossed = waited.ent(originalFront);
    assert.match(crossed.data.scanLabel, /PAID, CROSSING|STILL WAITING|CROSSING/, 'the haulers ahead really crossed');
    assert.equal(waited.ent(originalFront).data.ai.activity.kind, 'transit');
    assert.equal(gateCues(waited).length, 1, 'the gate opens for the waiter with the same cue');
    assert.equal(gateCues(waited)[0].p.sourceEvent, 'fourth_toll:gate_open:waited_through');
    const bar = waited.ent(waited.w.gateId);
    const moved = Math.hypot(bar.pos.x - waited.w.post.x, bar.pos.z - waited.w.post.z);
    assert.ok(moved >= FOURTH_TOLL.barTravelWu - 1, 'the bar slid aside for the waited-through pilot');
    assert.match(bar.data.scanLabel, /OPEN, LANE CLEAR/);
    waited.host.step(120);
    assert.deepEqual(outcomes(waited), ['waited_through'], 'the waited crossing resolves once');
  } finally { waited.host.dispose(); }

  // REFUSE: no charge, the cancellation cue at the bar, and the bar never moves.
  const refused = await boot();
  try {
    const bar = refused.ent(refused.w.gateId);
    const shutPos = { ...bar.pos };
    choose(refused, 'leave_it');
    runUntilResolved(refused, 300);
    assert.deepEqual(outcomes(refused), ['left']);
    assert.deepEqual(charges(refused), [], 'refusing pays nothing');
    assert.equal(refused.state.player.credits, 5000);
    assert.deepEqual(reps(refused), [], 'refusing costs no standing — only the crossing');
    assert.equal(refuseCues(refused).length, 1, 'the refusal sounds at the bar');
    assert.equal(refuseCues(refused)[0].p.sourceEvent, 'fourth_toll:refused');
    assert.equal(refuseCues(refused)[0].p.targetId, refused.w.gateId);
    assert.equal(gateCues(refused).length, 0, 'the gate never opens for a refusal');
    assert.ok(Math.hypot(bar.pos.x - shutPos.x, bar.pos.z - shutPos.z) < 1,
      'the bar stayed shut across the lane');
    assert.match(bar.data.scanLabel, /TOLL GATE — SHUT/);
    assert.match(refused.ent(refused.w.wardenId).data.scanLabel, /GATE STAYS SHUT/);
    refused.host.step(120);
    assert.deepEqual(outcomes(refused), ['left'], 'the refusal resolves once');
  } finally { refused.host.dispose(); }
});
