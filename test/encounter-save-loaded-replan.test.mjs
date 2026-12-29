// A load is a non-continuous sector enter. _onSectorEnter deliberately early-returns while
// _saveRestoring, and _onSaveLoaded is where the authored entry breath and planner were
// promised ("jump / load / boot enters still get the entry breath and planner"). Before this
// contract the handler rebuilt the director bag but never planned: pending stayed empty until
// the next day:tick — up to DAY_SECONDS (600 s) of dead air after every load — and pressure
// then warmed from zero on top of the wait. Real handler, real planner, compressed clock.

import assert from 'node:assert/strict';
import test from 'node:test';

import { encounterDirector } from '../src/systems/encounterDirector.js';

const SECTOR = 'sector_nyx_march';

function makeHarness({ simTime = 0, seed = 8008 } = {}) {
  const entities = new Map();
  const player = {
    id: 1, type: 'ship', alive: true, hull: 400, hullMax: 400, shield: 200, shieldMax: 200,
    pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, flags: {},
  };
  entities.set(1, player);
  const state = {
    playerId: 1,
    entities,
    simTime,
    tick: 0,
    player: { flags: {}, credits: 5000, cargo: { items: {} }, bounty: 0, heat: 0 },
    onboarding: { active: false, finished: true },
    ui: {},
    world: { currentSectorId: SECTOR },
    meta: { seed },
    story: { beatIndex: 3 },
  };
  const events = [];
  const dir = Object.create(encounterDirector);
  dir.state = state;
  dir.bus = { emit(name, payload) { events.push({ name, payload }); }, on() {} };
  dir.helpers = { spawnEntity() { return null; } };
  // A representative saved bag: named grudges, receipts, cooldowns and stats ride the save;
  // live/pending/pressure are transient and the load must rebuild them.
  state.encounterDirector = {
    pending: [{ shapeId: 'stale_save_row' }], active: { old: {} },
    live: { older: {} }, plannedKey: `${SECTOR}#0`,
    pressure: { combat: 0, civilian: 0 }, noise: { mining: 0 }, window: [{ t: -5 }],
    cooldowns: { pirate_toll: 5 }, named: { cap_morra: { id: 'cap_morra' } },
    externalNamed: {}, receipts: [{ encounterId: 'old' }],
    stats: { fired: 7, resolved: 3, fizzled: 1 },
    lastMeaningfulAt: -1e9, lastAmbientAt: -1e9, lastMajorAt: -1e9, lastEndAt: -1e9,
    escalationSeeds: [], _accum: 0, proxStarve: {},
  };
  return { state, player, entities, events, dir };
}

test('save:loaded plans the current sector-day immediately instead of waiting for the next day:tick', () => {
  const { state, dir } = makeHarness();
  dir._onSaveLoaded();

  const fresh = state.encounterDirector;
  assert.notEqual(fresh.plannedKey, null, 'the load must leave a sector-day plan behind');
  assert.equal(fresh.plannedKey, `${SECTOR}#0`);
  assert.ok(fresh.pending.length > 0,
    'pending must be repopulated at load time — it used to stay empty until the next day:tick');
  for (const item of fresh.pending) {
    assert.ok(item.dueAt >= state.simTime, 'planned items schedule forward from the loaded clock');
    assert.equal(item.sectorId, SECTOR);
  }
});

test('save:loaded seeds the entry breath like a jump-in instead of warming pressure from zero', () => {
  const { state, dir } = makeHarness({ simTime: 3600 });
  dir._onSaveLoaded();

  const fresh = state.encounterDirector;
  assert.ok(fresh.pressure.combat >= 22,
    `entry grace pressure expected, got ${fresh.pressure.combat}`);
  assert.ok(fresh.pressure.civilian >= 30,
    `entry grace civilian pressure expected, got ${fresh.pressure.civilian}`);
  assert.equal(fresh.lastMeaningfulAt, 3600,
    'the sector-entry breath (≥30 s before beats) starts at the loaded clock');
  assert.deepEqual(fresh.window, [], 'the pacing window does not inherit the outgoing timeline');
});

test('save:loaded still carries the durable save-owned bags across the rebuild', () => {
  const { state, dir } = makeHarness();
  dir._onSaveLoaded();

  const fresh = state.encounterDirector;
  assert.equal(fresh.named.cap_morra.id, 'cap_morra', 'named grudges survive the load');
  assert.equal(fresh.receipts.length, 1, 'receipts survive the load');
  assert.equal(fresh.stats.fired, 7, 'stats survive the load');
  assert.ok(fresh.cooldowns.pirate_toll <= 5 + 900, 'cooldowns are clamped, not discarded');
  assert.deepEqual(fresh.live, {}, 'live encounters are transient and must not survive');
  assert.deepEqual(fresh.active, {}, 'the spawn budget hard-resets on load');
});

test('save:loaded rebuilds transient dust rows without advancing the durable rotation twice', () => {
  const { state, dir } = makeHarness({ seed: 0 });
  state.encounterDirector.plannedKey = null;
  dir._planSector(SECTOR);
  const savedRotation = structuredClone(state.encounterDirector.stats.dustRotation || {});
  assert.ok(Object.keys(savedRotation).length > 0, 'the initial sector-day planned dust offers');

  // Save payloads keep the durable stats, while pending schedule rows are regenerated on load.
  // Reconstruct that boundary instead of carrying the in-memory pending rows into the handler.
  state.encounterDirector = { stats: structuredClone(state.encounterDirector.stats) };
  dir._onSaveLoaded();

  assert.deepEqual(state.encounterDirector.stats.dustRotation, savedRotation,
    'regenerated pending rows are not counted as a second set of offers');
  assert.ok(state.encounterDirector.pending.length > 0,
    'the load still rebuilds the transient sector-day schedule');

  state.simTime = 1200;
  dir._planSector(SECTOR);
  const nextDayTotal = Object.values(state.encounterDirector.stats.dustRotation)
    .reduce((sum, count) => sum + count, 0);
  const loadedTotal = Object.values(savedRotation).reduce((sum, count) => sum + count, 0);
  assert.ok(nextDayTotal > loadedTotal,
    'a genuinely new sector-day still advances fair-selection history');
});

// J4 — quiet-state workload on the encounter lane, pumping the real update() at
// 1 s ticks (the director's calendar cadence). One timeline with the other
// suites: idle → insert at tick 31 → clear at 45 → restore (save:loaded) at 59.
// "Real updates" are the bus emits a listener receives; rhythm:phase is the
// cadence publish, encounter:* are the causal outcomes.
test('J4 journey: idle pumps stay quiet, insert@31 is heard and cleared@45, restore@59 replans and the owed encounter wakes on schedule', () => {
  const { state, dir, events } = makeHarness({ simTime: 0 });
  dir._onSaveLoaded();
  const plannedIds = () => state.encounterDirector.pending.map((p) => p.encounterId);
  assert.equal(state.encounterDirector.pending.length, 5, 'initial plan seeds five pending beats');
  const pump = (t) => { state.simTime = t; dir.update(1, state); };
  const encEvents = () => events.filter((e) => e.name.startsWith('encounter:'));

  // Idle ticks 1..30: only the baseline rhythm publish; nothing due, nothing fired.
  for (let t = 1; t <= 30; t++) pump(t);
  assert.deepEqual(encEvents(), [], 'idle ticks 1..30: zero encounter emits');
  assert.equal(events.filter((e) => e.name === 'rhythm:phase').length, 1, 'idle: one baseline rhythm publish');
  assert.equal(state.encounterDirector.pending.length, 5, 'idle: pending untouched');

  // Insert at tick 31: authored incoming events land immediately even though the
  // world is quiet — mining noise accrues and the POI visit is remembered.
  state.simTime = 31;
  dir._onMiningYield({ minerId: 1, qty: 10 });
  assert.equal(state.encounterDirector.noise.mining, 0.6, 'tick 31: player mining yield heard (10 × 0.06)');
  dir._rememberPoiVisit({ poiId: 'poi_j4' });
  assert.equal(state.story.depthProgramPoiVisits.poi_j4.firstSeenAt, 31, 'tick 31: discovery visit remembered');
  assert.equal(state.story.depthProgramPoiVisits.poi_j4.sectorId, SECTOR);

  // The inserted activity is a new pending beat due at tick 45.
  state.encounterDirector.pending.push({
    encounterId: 'j4_inserted', squadId: 'j4_inserted', shapeId: 'salvage_signal',
    script: 'salvageSignal', tier: 'ambient', deck: 'civilian', sectorId: SECTOR,
    dueAt: 45, defers: 0, ships: [],
  });
  for (let t = 31; t <= 44; t++) pump(t);
  assert.deepEqual(encEvents(), [], 'ticks 31..44: inserted beat not due yet, planned beats still future');
  assert.ok(plannedIds().includes('j4_inserted'), 'inserted beat rides pending until its tick');

  // Clear at tick 45: the inserted beat is removed before it can fire; pumping
  // through its due tick emits nothing for it.
  state.encounterDirector.pending = state.encounterDirector.pending.filter((p) => p.encounterId !== 'j4_inserted');
  assert.equal(state.encounterDirector.pending.length, 5, 'tick 45 clear: back to the five planned beats');
  for (let t = 45; t <= 50; t++) pump(t);
  assert.deepEqual(encEvents(), [], 'ticks 45..50: cleared beat never fires, planned beats not yet due');

  // Restore at tick 59: save:loaded replans the sector-day immediately (no wait
  // for the next day:tick) and seats the entry breath at the loaded clock.
  state.simTime = 59;
  dir._onSaveLoaded();
  const restored = state.encounterDirector;
  assert.equal(restored.plannedKey, `${SECTOR}#0`, 'tick 59 restore: sector-day replanned at load');
  assert.equal(restored.lastMeaningfulAt, 59, 'tick 59 restore: entry breath starts at the loaded clock');
  assert.ok(restored.pressure.combat >= 22 && restored.pressure.civilian >= 30, 'tick 59 restore: entry pressure seeded');
  assert.equal(restored.pending.length, 5, 'tick 59 restore: transient schedule rebuilt');
  assert.equal(restored.named.cap_morra.id, 'cap_morra', 'tick 59 restore: durable grudges survive');
  for (const item of restored.pending) assert.ok(item.dueAt >= 59, 'tick 59 restore: beats schedule forward');
  const owed = restored.pending.reduce((a, b) => (a.dueAt <= b.dueAt ? a : b));
  assert.ok(Math.abs(owed.dueAt - 165.56747149303555) < 1e-9,
    `tick 59 restore: earliest owed beat dueAt pinned, got ${owed.dueAt}`);

  // Pump to the owed beat's due tick: it telegraphs at the first pump at/after
  // dueAt (t=166) and never before. The cadence backstop may telegraph earlier;
  // it is a different encounterId and does not stand in for the owed beat.
  events.length = 0;
  let owedAt = null;
  for (let t = 60; t <= 170; t++) {
    pump(t);
    if (owedAt === null && events.some((e) => e.name === 'encounter:telegraph' && e.payload.encounterId === owed.encounterId)) owedAt = t;
  }
  const owedTelegraphs = events.filter((e) => e.name === 'encounter:telegraph' && e.payload.encounterId === owed.encounterId);
  assert.equal(owedTelegraphs.length, 1, 'owed encounter wakes exactly once after restore');
  assert.equal(owedAt, 166, 'owed encounter fires at the first pump ≥ dueAt (165.57), never before');
  assert.equal(restored.stats.fired, 9, 'fired = saved 7 + cadence backstop + owed beat');
});

test('J4 batch sizes: 1s/10s/30s pumps after save-load land identical causal outcomes', () => {
  // The director accrues real sim-time delta, not call counts, so pump batching
  // may shift fire TIMES within a batch but not which beats fire, resolve, or
  // spend. Rhythm publishes are cadence samples and are only bounded, not equal.
  const outcomes = [];
  for (const stepS of [1, 10, 30]) {
    const { state, dir, events } = makeHarness({ simTime: 59 });
    dir._onSaveLoaded();
    const owed = state.encounterDirector.pending.reduce((a, b) => (a.dueAt <= b.dueAt ? a : b));
    for (let t = 59 + stepS; t <= 359; t += stepS) {
      state.simTime = t;
      dir.update(stepS, state);
    }
    const telegraphs = events.filter((e) => e.name === 'encounter:telegraph');
    outcomes.push({
      telegraphs: telegraphs.length,
      resolved: events.filter((e) => e.name === 'encounter:resolved').length,
      rhythmPublishes: events.filter((e) => e.name === 'rhythm:phase').length,
      fired: state.encounterDirector.stats.fired,
      fizzled: state.encounterDirector.stats.fizzled,
      pendingLeft: state.encounterDirector.pending.length,
      owedWoke: telegraphs.some((e) => e.payload.encounterId === owed.encounterId),
    });
    assert.ok(outcomes.at(-1).rhythmPublishes >= 1, `batch ${stepS}s: rhythm still publishing`);
  }
  const causal = outcomes.map(({ rhythmPublishes, ...rest }) => rest);
  assert.deepEqual(causal[1], causal[0], '10s pumps: identical causal outcomes to 1s pumps');
  assert.deepEqual(causal[2], causal[0], '30s pumps: identical causal outcomes to 1s pumps');
  assert.equal(causal[0].owedWoke, true, 'the owed earliest beat wakes at every batch size');
});
