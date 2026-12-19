// A06: repeated threat filtering / candidate scoring over the same live roster is fused
// into single passes in observe.js + live.js, with identical arbitration, cooldown
// (reaction-delay / commit) and encounter-history outcomes.
//
// Every literal below is derived from the BEFORE code (snapshot hashes observe.js
// 9cd3beef..., live.js 650440f5...), traced in the comments at each test. Count
// assertions pin the AFTER pass counts and fail on the before counts (noted per test).
// No new seam is invented: counting rides on getter-instrumented rows fed through the
// real limitKnowledge / counterplaySensorInput / driveCounterplay producers, and the
// drive tests follow the ai-core-nemesis createSimulation harness plus the seeded
// delay-frame pattern the live owner actually consumes (memory.delay due sample).

import test from 'node:test';
import assert from 'node:assert/strict';
import { createSimulation } from '../src/core/sim.js';
import { aiPorts } from '../src/systems/aiPorts.js';
import { cloak } from '../src/systems/cloak.js';
import {
  limitKnowledge, contactByRole, forgetStaleIdentity,
} from '../src/ai/counterplay/observe.js';
import { counterplaySensorInput, driveCounterplay } from '../src/ai/counterplay/live.js';
import { decideCounterplay } from '../src/ai/counterplay/decide.js';
import { createCounterplayMemory } from '../src/ai/counterplay/memory.js';
import { counterplayDoctrineById } from '../src/ai/counterplay/catalog.js';
import { occupantGenerationOf } from '../src/core/entity.js';

function row(id, pos, extra = {}) {
  return {
    id, generation: 1, kind: 'ship', role: '', team: 0,
    pos, vel: { x: 0, z: 0 }, rot: 0, radius: 8, alive: true, hull: 5, shield: 0,
    ...extra,
  };
}

// ---------------------------------------------------------------------------
// (a) Pass / evaluation counts
// ---------------------------------------------------------------------------

// BEFORE (limitKnowledge): the obstacles pass and the contacts pass each ran
// copyContact over the shared hazard row -> hull read 2x for that row, and the
// contacts/obstacles outputs held two distinct copy objects. The observedIds
// build then re-scanned both output arrays.
// AFTER: one copyContact per distinct input row object (Map-keyed), reused by
// both filters; observedIds is filled inside the same two building loops.
// Before-derived count for the shared row: hull reads = 2. After: 1.
test('A06 (a) shared hazard row is copied and evaluated once, not once per roster', () => {
  let hullReads = 0;
  const hazard = row(77, { x: 50, z: 50 }, { kind: 'hazard', team: 2, radius: 2 });
  Object.defineProperty(hazard, 'hull', {
    enumerable: true,
    get() { hullReads += 1; return 5; },
  });
  const other = row(78, { x: 10, z: 0 });
  const world = {
    self: { id: 1, pos: { x: 0, z: 0 } },
    contacts: [hazard, other],
    obstacles: [hazard],
    tethers: [],
  };
  const sensed = limitKnowledge(world, { sensorRange: 1000, reactionDelayTicks: 0 }, null, 10);
  assert.equal(hullReads, 1, 'one copyContact for the shared row (before: 2)');
  assert.deepEqual(sensed.contacts.map((c) => c.id), [77, 78]);
  assert.deepEqual(sensed.obstacles.map((c) => c.id), [77]);
  // Single candidate record: the same copy serves both output lists (before: distinct).
  assert.equal(sensed.contacts[0], sensed.obstacles[0]);
  // Self-occlusion skip preserved: the hazard at (50,50) does not block itself
  // (segmentBlocked ignoreId = contact id), so 77 stays in contacts.
});

// BEFORE (counterplaySensorInput): every ship contact's `id` was read 3 times
// (entities.get(contact.id), contact.id === playerId, row id) = 9 reads for 3
// contacts. AFTER: the id is read once into a local (hoist kept) = 3 reads.
// Live-membership validation in driveCounterplay reads the rows built here
// via input.contacts.some(...) — the restored before lookup (a membership
// Set built for one lookup per drive was dropped in fix round 2); NaN never
// matches ===, exactly as the before scan behaved.
test('A06 (a) sensor input reads each contact id once', () => {
  let idReads = 0;
  const makeContact = (id) => {
    const contact = {
      kind: 'ship', team: 0, pos: { x: 10, z: 0 }, vel: { x: 0, z: 0 },
      rot: 0, radius: 8, alive: true,
    };
    Object.defineProperty(contact, 'id', {
      enumerable: true,
      get() { idReads += 1; return id; },
    });
    return contact;
  };
  const state = {
    playerId: 42,
    entities: new Map([[42, { data: {} }], [901, { data: {} }], [902, { data: {} }]]),
    combat: { attachments: { byId: {} } },
  };
  const entity = {
    id: 7, type: 'ship', team: 1, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 },
    rot: 0, radius: 8, hull: 10, shield: 0, data: { ai: {} },
  };
  const frame = { contacts: [makeContact(42), makeContact(901), makeContact(902)] };
  const input = counterplaySensorInput(state, entity, frame);
  assert.equal(idReads, 3, 'one id read per contact (before: 9)');
  assert.deepEqual(input.contacts.map((c) => c.id), [42, 901, 902]);
  // Restored validation lookup runs over these rows: membership answers come
  // from input.contacts.some(...) (before semantics, no membership field).
  assert.equal(input.contacts.some((c) => c.id === 42), true);
  assert.equal(input.contacts.some((c) => c.id === 12345), false);
  // Public input shape for existing consumers (decide spread, deepEqual, JSON).
  assert.deepEqual(Object.keys(input), ['self', 'contacts', 'obstacles', 'tethers']);
});

// Occlusion equivalence for the fused obstacle-copies test (before: exported
// segmentBlocked over the obstacle copies, pad 0, ignoreId = contact id;
// now the occlusion loop walks those copies via the single
// segmentPointDistance primitive — blocked/clear literals unchanged).
// Contact at (100,0) is blocked by the rock at (50,0,r10); contact at (100,50)
// is not (segment distance ~22.4 > 10). Roster order and first-blocker exit kept.
test('A06 (a) fused occlusion keeps before blocked/clear literals', () => {
  const rock = row(60, { x: 50, z: 0 }, { kind: 'hazard', radius: 10 });
  const behind = row(61, { x: 100, z: 0 });
  const clear = row(62, { x: 100, z: 50 });
  const world = {
    self: { id: 1, pos: { x: 0, z: 0 } },
    contacts: [behind, clear],
    obstacles: [rock],
    tethers: [],
  };
  const sensed = limitKnowledge(world, { sensorRange: 1000, reactionDelayTicks: 0 }, null, 10);
  assert.deepEqual(sensed.contacts.map((c) => c.id), [62]);
  assert.deepEqual(sensed.obstacles.map((c) => c.id), [60]);
});

// ---------------------------------------------------------------------------
// (c) Cooldown / delay expiry boundary (before-derived: sample frame is due
// iff frame.tick <= tick - reactionDelayTicks, i.e. eligible exactly at
// tick == frameTick + delayTicks)
// ---------------------------------------------------------------------------

test('A06 (c) delayed frame becomes eligible exactly at tick == frameTick + delay', () => {
  const doctrine = { sensorRange: 1000, reactionDelayTicks: 5 };
  const memory = createCounterplayMemory('cp_collateral_hold');
  const world = (x) => ({
    self: { id: 1, pos: { x: 0, z: 0 } },
    contacts: [row(9, { x, z: 0 })],
    obstacles: [],
    tethers: [],
  });
  limitKnowledge(world(10), doctrine, memory, 10);
  // tick 14: due = 9, frame@10 not yet due -> empty sensed (before literal).
  assert.deepEqual(limitKnowledge(world(20), doctrine, memory, 14).contacts, []);
  // tick 15: due = 10, frame@10 due exactly -> the tick-10 sighting (x=10), not 20.
  const at15 = limitKnowledge(world(30), doctrine, memory, 15);
  assert.equal(at15.contacts.length, 1);
  assert.equal(at15.contacts[0].id, 9);
  assert.equal(at15.contacts[0].pos.x, 10);
  assert.deepEqual(memory.delay.map((f) => f.tick), [10, 14, 15]);
});

// ---------------------------------------------------------------------------
// (d) Target removed during resolution
// ---------------------------------------------------------------------------

// BEFORE: the contacts filter pass iterates the live world roster with a
// for-of iterator. Removing the not-yet-visited filler during the player's
// own copy (pos getter splices the roster) means the iterator ends before the
// filler: the player copy (already captured by the copy in progress) is kept,
// the filler is excluded. The fused pass keeps the same single live for-of
// (no roster snapshot), so both halves of that ugly case match.
test('A06 (d) roster removal during the filter pass: captured contact kept, shifted-out contact skipped', () => {
  let spliced = false;
  const worldContacts = [];
  const playerPos = {
    get x() {
      if (!spliced) { spliced = true; worldContacts.splice(0, 1); }
      return 100;
    },
    z: 0,
  };
  const player = row(42, playerPos, { role: 'player' });
  const filler = row(43, { x: 30, z: 0 });
  worldContacts.push(player, filler);
  const world = {
    self: { id: 7, pos: { x: 0, z: 0 } },
    contacts: worldContacts,
    obstacles: [],
    tethers: [],
  };
  const sensed = limitKnowledge(world, { sensorRange: 1000, reactionDelayTicks: 0 }, null, 10);
  assert.equal(spliced, true, 'removal really happened during the pass');
  assert.deepEqual(worldContacts.map((c) => c.id), [43]);
  assert.deepEqual(sensed.contacts.map((c) => c.id), [42]);
});

// ---------------------------------------------------------------------------
// (e) No match
// ---------------------------------------------------------------------------

// BEFORE: with no eligible contacts limitKnowledge still appends the (empty)
// visible frame to memory.delay history (and returns the due sample), while
// commit/identity/notes are not touched by the filter. Pin that exactly —
// "history untouched" would be false for the delay array itself.
test('A06 (e) no eligible contact: empty sensed, delay frame appended, commit/identity/notes untouched', () => {
  const memory = createCounterplayMemory('cp_collateral_hold');
  const world = {
    self: { id: 1, pos: { x: 0, z: 0 } },
    contacts: [
      row(5, { x: 1, z: 0 }, { alive: false }),
      row(6, { x: 5000, z: 0 }),
    ],
    obstacles: [],
    tethers: [],
  };
  const sensed = limitKnowledge(world, { sensorRange: 100, reactionDelayTicks: 0 }, memory, 3);
  assert.deepEqual(sensed, { tick: 3, contacts: [], obstacles: [], tethers: [] });
  assert.equal(memory.delay.length, 1);
  assert.deepEqual(memory.delay[0].contacts, []);
  assert.equal(memory.commit, null);
  assert.deepEqual(memory.identity, {});
  assert.deepEqual(memory.notes, {});
});

// ---------------------------------------------------------------------------
// (b) Ties: first-in-roster wins (before-derived)
// ---------------------------------------------------------------------------

// BEFORE (decide.js nearestThreat, untouched by this packet): strict `<`
// keeps the first minimum in roster order. Two hostiles at exactly distance
// 100: A(101) at +x is kept, B(102) at -x does not replace it. steerAway from
// A(100,0) for self at origin -> heading atan2(0,-100) = PI (literal).
test('A06 (b) exact distance tie keeps first roster threat (strict < unchanged)', () => {
  const memory = createCounterplayMemory('cp_collateral_hold');
  memory.disengage = true;
  memory.phase = 'disengage';
  memory.phaseSince = 1000;
  const input = {
    self: { id: 7, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, rot: 0, team: 1, alive: true },
    contacts: [
      row(101, { x: 100, z: 0 }, { team: 0, role: 'player' }),
      row(102, { x: -100, z: 0 }, { team: 0, role: 'player' }),
      row(103, { x: 150, z: 0 }, { team: 0, role: 'player' }),
    ],
    obstacles: [],
    tethers: [],
    doctrineId: 'cp_collateral_hold',
    tick: 1012, // frame@1000 pushed by the first call is due at 1000 (delay 12)
    objective: {},
    memory,
  };
  // First call at 1000 pushes the frame; 1012 is the due tick for it.
  decideCounterplay({ ...input, tick: 1000 });
  const decision = decideCounterplay(input);
  assert.equal(decision.phase, 'disengage');
  assert.equal(decision.maneuver.targetHeading, Math.PI);
});

// BEFORE (observe.contactByRole): first alive contact with the role, roster order.
test('A06 (b) contactByRole keeps first roster match per role', () => {
  const sensed = {
    contacts: [
      row(1, { x: 0, z: 0 }, { role: 'player' }),
      row(2, { x: 9, z: 0 }, { role: 'player' }),
      row(3, { x: 0, z: 9 }, { role: 'civilian', alive: false }),
      row(4, { x: 0, z: 9 }, { role: 'civilian' }),
    ],
  };
  assert.equal(contactByRole(sensed, 'player').id, 1);
  assert.equal(contactByRole(sensed, 'civilian').id, 4);
});

// BEFORE (observe.forgetStaleIdentity): generation mismatch on the committed
// target clears commit/latch and phases to fallback at the sensed tick;
// matching generation leaves everything untouched.
test('A06 (c) stale commit generation clears commit exactly as before', () => {
  const memory = createCounterplayMemory('cp_collateral_hold');
  memory.commit = { id: 'swing', targetId: 5, targetGeneration: 1 };
  memory.latchIssued = true;
  memory.phase = 'swing';
  memory.phaseSince = 7;
  const sensed = { tick: 42, contacts: [row(5, { x: 0, z: 0 }, { generation: 2 })] };
  assert.equal(forgetStaleIdentity(memory, sensed), true);
  assert.equal(memory.commit, null);
  assert.equal(memory.latchIssued, false);
  assert.equal(memory.phase, 'fallback');
  assert.equal(memory.phaseSince, 42);
  assert.deepEqual(memory.identity, { 5: { id: 5, generation: 2 } });

  const fresh = createCounterplayMemory('cp_collateral_hold');
  fresh.commit = { id: 'swing', targetId: 5, targetGeneration: 2 };
  const sensed2 = { tick: 43, contacts: [row(5, { x: 0, z: 0 }, { generation: 2 })] };
  assert.equal(forgetStaleIdentity(fresh, sensed2), false);
  assert.deepEqual(fresh.commit, { id: 'swing', targetId: 5, targetGeneration: 2 });
});

// ---------------------------------------------------------------------------
// (a)+(d)+(e) through the live producer: driveCounterplay
// ---------------------------------------------------------------------------

// Harness follows ai-core-nemesis (createSimulation + manual driveCounterplay)
// with a stub sensor frame, as in counterplay-production. The rival's roe is
// hold_fire so the engagement gate fails closed at that exact check and no
// downstream combat port is needed; the policy attack itself is unaffected.
function makeHarness(t) {
  // Mirrors ai-core-nemesis encounter(): same systems, same spawn shape. The
  // rival is spawned WITH a data object, as the real harness does
  // (ai-core-nemesis.test.mjs:20-22) — makeEntity defaults `data: null`
  // (src/core/entity.js:379) when the spec omits it, so the previous
  // data-less spawn left rival.data null and the first touch of it here
  // (the old `delete rival.data.nemesis`) threw before any assertion.
  // No nemesis tag is stamped, deliberately: nemesisFireAllowed
  // (src/ai/nemesisTactics.js:34-35) then takes its no-tag path (true)
  // without ever reading state.nemesis.
  const sim = createSimulation({ seed: 51, systems: [aiPorts, cloak], updateOrder: [] });
  t.after(() => sim.dispose());
  const { state } = sim;
  state.mode = 'flight';
  state.timeScale = 1;
  const player = sim.spawn({ type: 'ship', team: 0, pos: { x: 100, z: 0 }, vel: { x: 0, z: 0 } });
  state.playerId = player.id;
  const rival = sim.spawn({
    type: 'ship', team: 2, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 },
    data: { ai: {} },
  });
  rival.rot = 0;
  rival.data.ai = {
    passive: false, roe: 'hold_fire',
    counterplayDoctrineId: 'cp_collateral_hold', counterplayObjective: {},
    counterplayMemory: createCounterplayMemory('cp_collateral_hold'),
  };
  const ctx = { state, bus: sim.bus, helpers: sim.helpers };
  let liveFrame = {
    contacts: [{
      id: player.id, kind: 'ship', team: 0, pos: { x: 100, z: 0 },
      vel: { x: 0, z: 0 }, rot: 0, radius: 8, alive: true,
    }],
  };
  const sensorPort = { frameFor: () => liveFrame };
  const maneuverPort = { request: () => true };
  const drive = (rows) => driveCounterplay({ ctx, entities: [rival], sensorPort, maneuverPort, rows });
  // Prewarm at tick 999 so the live memory is restored/cached in place; the
  // delayed picture is still empty, so the before-code phase is 'search'.
  state.tick = 999;
  drive();
  assert.equal(rival.data.counterplay.phase, 'search');
  return {
    sim, state, player, rival, drive,
    setLiveFrame(frame) { liveFrame = frame; },
  };
}

// Seed the live memory delay history the way limitKnowledge leaves it after a
// decision: the due sample frame sits at index 0 (older frames spliced) with
// newer not-yet-due frames behind it. The seeded due frame's tick is exactly
// driveTick - reactionDelayTicks (the (c) boundary) at drive tick 1000.
function seedDueFrame(h, contacts, { clearSince = 0 } = {}) {
  const mem = h.rival.data.ai.counterplayMemory;
  const delay = counterplayDoctrineById('cp_collateral_hold').reactionDelayTicks;
  mem.delay.length = 0;
  mem.delay.push({ tick: 1000 - delay, contacts, obstacles: [], tethers: [] });
  mem.delay.push({ tick: 1000 - delay + 1, contacts: [], obstacles: [], tethers: [] });
  mem.commit = null;
  mem.disengage = false;
  if (clearSince === null) delete mem.notes.clearSince;
  else mem.notes.clearSince = clearSince;
  h.state.tick = 1000;
  return mem;
}

function seededContact(h, counter, id, role, pos) {
  const contact = {
    role, team: 0, alive: true,
    generation: occupantGenerationOf(h.player) ?? 1,
    pos, vel: { x: 0, z: 0 },
  };
  Object.defineProperty(contact, 'id', {
    enumerable: true,
    get() { counter.reads += 1; return id; },
  });
  return contact;
}

// (a) Fused witness+target scan in driveCounterplay.
// Roster: [filler, filler, filler, player] (player index 3, also the attack target).
// Object flow at tick 1000 (traced, recount after harness realignment):
// seedDueFrame puts the raw getter rows directly in the due delay frame;
// decideCounterplay's limitKnowledge returns that sample's contacts BY
// REFERENCE (src/ai/counterplay/observe.js:177-182 — the fresh visible copy
// at this tick is of the LIVE input rows, plain objects, never the seeded
// ones), so seeded getters survive into the policy + drive. Every seeded
// `.id` read in this drive, in order:
//   1. policies.js:780 fireAt `targetId: target.id` — 1 read, on the player
//      row only (contactByRole at policies.js:505-506 reads role/alive only,
//      observe.js:185-191; forgetStaleIdentity early-returns on the null
//      commit, observe.js:208; limitKnowledge reads no seeded id).
//   2. Fused pass live.js:136-141 — one read per row (901, 902, 903, player),
//      breaking after the player row where witness AND targetRow are both
//      found = 4 reads.
//   3. live.js:143 `state.entities.get(targetRow.id)` — 1 read (player row).
//   4. Validation membership live.js:144-146 — 0 SEEDED reads: the restored
//      before some() runs over input.contacts, the LIVE sensor rows built by
//      counterplaySensorInput from makeHarness's plain live-frame literals
//      (different objects than the seeded delayed rows): 1 live-row id read
//      (player row at index 0, match) + target.id on the registry player
//      ENTITY (plain field); neither touches a seeded getter. The dropped
//      Set probe and the before some() contributed 0 seeded reads alike, so
//      this site moves no total. applyCounterplayPhysical reads none either
//      (verb null, no companions: adapterPatch.js:99-126 never invokes its
//      row helpers).
// AFTER total = 1 + 4 + 1 + 0 = 6.
// BEFORE total, same sites: fireAt 1 (unchanged) + witness find 4 +
// targetRow find 4 (two separate scans, each reaching the player at index 3)
// + entities.get 1 + validation some() 0 seeded (same live plain rows) = 10.
// The fusion saves exactly the duplicated find; dropping the membership Set
// (one lookup per drive) changes no seeded-read count or verdict.
test('A06 (a) driveCounterplay scans the delayed roster once for witness and target', (t) => {
  const h = makeHarness(t);
  const counter = { reads: 0 };
  const playerSeeded = seededContact(h, counter, h.player.id, 'player', { x: 100, z: 0 });
  const seeded = [
    seededContact(h, counter, 901, 'raider', { x: 200, z: 50 }),
    seededContact(h, counter, 902, 'raider', { x: 210, z: 50 }),
    seededContact(h, counter, 903, 'raider', { x: 220, z: 50 }),
    playerSeeded,
  ];
  seedDueFrame(h, seeded);
  const rowWitness = {};
  h.drive(new Map([[h.rival, rowWitness]]));
  assert.equal(counter.reads, 6, 'fireAt 1 + fused roster pass 4 + entities.get 1 (before: 10)');
  assert.equal(rowWitness.witness, playerSeeded);
  // Collateral policy reached its fire phase from the seeded sighting, and the
  // attack survived live validation (player is in the live frame): the gate
  // then denied it on roe, exactly the before reason.
  assert.equal(h.rival.data.counterplay.phase, 'fire');
  // Gate trace: rival ai.roe 'hold_fire' -> authorizeAIEngagement denies at
  // engagementAuthority.js:133 (`normalizeRoe(ai.roe) === HOLD_FIRE`, the
  // literal 'hold_fire' at doctrine.js:26) BEFORE the motive/activity/
  // doctrine checks (lines 139-150), so the minimal ai stamp above suffices
  // and the reason is exactly 'hold_fire'.
  assert.equal(h.rival.data.counterplay.fireReason, 'hold_fire');
  assert.equal(h.rival.data.intent.fire, false);
});

// (d) Target removed from the LIVE roster during resolution: the delayed
// picture still scores the player (phase 'fire'), but live validation finds
// no live contact for the target and nulls the attack before the gate.
// Trace: input.contacts is empty (live frame set to no contacts above), so
// the restored some() at live.js:144-146 is false and decision.attack is
// nulled there;
// applyCounterplayIntent then returns its initial result untouched
// (adapterPatch.js:27-28 reason 'no_attack', early return at :57).
// BEFORE literal: fireReason 'no_attack', intent.fire false, phase unchanged.
test('A06 (d) target absent from the live roster nulls the attack after scoring', (t) => {
  const h = makeHarness(t);
  const plain = (id, role, pos) => ({
    id, role, team: 0, alive: true,
    generation: occupantGenerationOf(h.player) ?? 1,
    pos, vel: { x: 0, z: 0 },
  });
  seedDueFrame(h, [
    plain(901, 'raider', { x: 200, z: 50 }),
    plain(h.player.id, 'player', { x: 100, z: 0 }),
  ]);
  h.setLiveFrame({ contacts: [] });
  h.drive();
  assert.equal(h.rival.data.counterplay.phase, 'fire');
  assert.equal(h.rival.data.counterplay.fireReason, 'no_attack');
  assert.equal(h.rival.data.intent.fire, false);
});

// (e) No match through the live producer: empty delayed roster -> search
// phase, no attack. Scoped to traced truth (NOT "memory untouched" wholesale):
// limitKnowledge inside decideCounterplay DOES append this tick's visible
// frame to memory.delay even on the empty due sample (observe.js:160
// history.push) — pinned below as the tick-1000 frame. What must NOT happen
// on a no-match is any commit/attack/cooldown-equivalent write: the search
// branch (policies.js:507-516) returns before the clearSince block
// (policies.js:538+), forgetStaleIdentity early-returns on the null commit
// (observe.js:208), and no latch path runs — so commit, latchIssued,
// identity and notes.clearSince keep their seeded values exactly.
test('A06 (e) empty delayed roster: search phase, no attack, commit/identity/notes untouched, delay frame appended', (t) => {
  const h = makeHarness(t);
  const mem = seedDueFrame(h, [], { clearSince: null });
  h.drive();
  assert.equal(h.rival.data.counterplay.phase, 'search');
  assert.equal(h.rival.data.counterplay.fireReason, 'no_attack');
  assert.equal(h.rival.data.intent.fire, false);
  assert.equal(mem.commit, null);
  assert.equal(mem.latchIssued, false);
  assert.deepEqual(mem.identity, {});
  assert.equal(mem.notes.clearSince, undefined);
  // The one memory write a no-match drive DOES make: decide's limitKnowledge
  // appended the tick-1000 visible frame (live frame is still the player
  // contact from makeHarness) behind the two seeded frames; the tick-1000
  // drive's due sample stays the seeded empty frame at index 0.
  const delayTicks = counterplayDoctrineById('cp_collateral_hold').reactionDelayTicks;
  assert.deepEqual(
    mem.delay.map((f) => f.tick),
    [1000 - delayTicks, 1000 - delayTicks + 1, 1000],
  );
  assert.deepEqual(mem.delay[2].contacts.map((c) => c.id), [h.player.id]);
});