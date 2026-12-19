// R097 — environmentalMachinery lookup screens (reserve packet 20261219T000100Z).
//
// Screened sites and verdicts (frequency / repeat evidence in the screen test):
// - _updateWinnow bank presence: per tick in sector_vesta_forge, rescanned dressing
//   once per bank (2 banks) -> CHANGED to one presence pass per call, set discarded.
// - _updateWinnow by-id find after spawn: once per actual spawn only -> kept.
//   A prebuilt index cannot name the stub _spawnPlaceProp appends during the call,
//   and keeping find preserves first-match-wins for reused ids (pinned below).
// - readFissureSurvey liveFields.find: machine has exactly 1 field, so the find
//   runs once per survey call -> NO_CHANGE (a map would walk the same live list).
// - _ensureSwitchyardTruss presence: per truss row (21) while any row is missing,
//   per tick in sector_tethys_junction -> CHANGED to one presence pass per call.
//   Steady state still costs zero: the ensured-size early return runs first.
// - _ensureSwitchyardTruss by-id find after spawn: once per actual spawn -> kept,
//   same first-match reason as the winnow find (pinned below).
//
// Pin traces: visit-count pins fail on the pre-change scans (counts in messages);
// tied/removal/respawn pins kill stale-index and last-match mutants while passing
// on both the old scans and the presence-set version.
import assert from 'node:assert/strict';
import test from 'node:test';

import { environmentalMachinery } from '../src/systems/environmentalMachinery.js';
import {
  RIFT_FISSURE_CRACKER,
  SWITCHYARD_TRUSS_ROWS,
  TETHYS_SWITCHYARD_SECTOR_ID,
  VESTA_ORE_WINNOW,
} from '../src/data/environmentalMachinery.js';

const SOUTH = VESTA_ORE_WINNOW.furniture[0];
const NORTH = VESTA_ORE_WINNOW.furniture[1];

function fieldBook() {
  return {
    byId: Object.create(null),
    registerEnvironmental(spec) { this.byId[spec.id] = { ...spec }; return this.byId[spec.id]; },
    updateExternal(id, patch) { Object.assign(this.byId[id], patch); return this.byId[id]; },
    unregisterExternal(id) { const had = !!this.byId[id]; delete this.byId[id]; return had; },
    hasExternal(id) { return !!this.byId[id]; },
  };
}

function busStub(events) {
  return { on() { return () => {}; }, emit(name, payload) { events.push({ name, payload }); } };
}

// Candidate-visit counter: each read of the tag is one candidate visit, counted
// on test copies only (no production counters).
function countedRow(id, environmentalMachineryId, counter) {
  let value = environmentalMachineryId;
  const row = { id, placeId: 'place_filler', pos: { x: 0, z: 0 } };
  Object.defineProperty(row, 'environmentalMachineryId', {
    enumerable: true,
    configurable: true,
    get() { counter.reads++; return value; },
    set(next) { value = next; },
  });
  return row;
}

// Mirrors the real world._spawnPlaceProp contract (world.js): the returned
// entity's id gets exactly one stub appended to active.dressing.
function makeSpawnLog(spawnHook) {
  const spawns = [];
  const control = { reuseId: null };
  let seq = 0;
  const spawnPlaceProp = (active, sector, placeId, pos, options = {}) => {
    const custom = spawnHook ? spawnHook({ placeId, pos, options }) : null;
    const id = custom && custom.id != null ? custom.id
      : (control.reuseId != null ? control.reuseId : `spawn-${++seq}`);
    control.reuseId = null;
    spawns.push({ id, placeId, pos, options });
    if (!custom || custom.push !== false) {
      active.dressing.push({ id, placeId, pos: { x: pos.x, z: pos.z }, paletteClass: 'test' });
    }
    return { id };
  };
  return { spawns, control, spawnPlaceProp };
}

function winnowRig({ dressing = [], spawnHook = null } = {}) {
  const events = [];
  const fields = fieldBook();
  const { spawns, control, spawnPlaceProp } = makeSpawnLog(spawnHook);
  const world = { _spawnPlaceProp: spawnPlaceProp };
  const active = { id: VESTA_ORE_WINNOW.sectorId, pois: [], dressing };
  const state = {
    mode: 'flight', tick: 0, simTime: 0, playerId: 1,
    world: {
      currentSectorId: VESTA_ORE_WINNOW.sectorId,
      activeSector: active,
      sectors: { [VESTA_ORE_WINNOW.sectorId]: { id: VESTA_ORE_WINNOW.sectorId } },
      enterSerial: 1,
    },
    entities: new Map([[1, {
      id: 1, type: 'ship', alive: true, pos: { x: 0, z: 0 }, radius: 6, data: {},
    }]]),
    sites: { worldOrder: [], worldById: {} },
  };
  const system = Object.create(environmentalMachinery);
  system.init({
    state, bus: busStub(events),
    registry: { get(name) { return name === 'fields' ? fields : name === 'world' ? world : null; } },
  });
  return {
    system, state, active, spawns, control, events,
    step: () => system.update(1 / 60, state),
    winnowSpawns: () => spawns.filter((call) => call.options && call.options.name === 'Ore Winnow'),
  };
}

function trussRig({ dressing = [], spawnHook = null } = {}) {
  const events = [];
  const fields = fieldBook();
  const { spawns, control, spawnPlaceProp } = makeSpawnLog(spawnHook);
  const world = { _spawnPlaceProp: spawnPlaceProp };
  const active = { id: TETHYS_SWITCHYARD_SECTOR_ID, pois: [], dressing };
  const state = {
    mode: 'flight', tick: 0, simTime: 0, playerId: 1,
    world: {
      currentSectorId: TETHYS_SWITCHYARD_SECTOR_ID,
      activeSector: active,
      sectors: { [TETHYS_SWITCHYARD_SECTOR_ID]: { id: TETHYS_SWITCHYARD_SECTOR_ID } },
      enterSerial: 1,
    },
    entities: new Map(),
    sites: { worldOrder: [], worldById: {} },
  };
  const system = Object.create(environmentalMachinery);
  system.init({
    state, bus: busStub(events),
    registry: { get(name) { return name === 'world' ? world : name === 'fields' ? fields : null; } },
  });
  return {
    system, state, active, spawns, control, events,
    ensure: () => system._ensureSwitchyardTruss(state),
  };
}

test('R097 screen: repeat factors are 2 winnow banks, 21 truss rows, 1 fissure field', () => {
  assert.equal(VESTA_ORE_WINNOW.furniture.length, 2,
    '_updateWinnow presence ran once per bank per tick in its sector');
  assert.equal(SWITCHYARD_TRUSS_ROWS.length, 21,
    '_ensureSwitchyardTruss presence ran once per row per call while rows were missing');
  assert.equal(RIFT_FISSURE_CRACKER.fields.length, 1,
    'readFissureSurvey: one field means one liveFields.find per survey — NO_CHANGE, '
    + 'a map built per call would walk the same live list and only add an allocation');
});

// Fails-before: pre-change .some per bank read 41 (40 fillers + south) + 42
// (40 fillers + south + north) = 83 tag reads; the presence pass reads 42.
test('winnow indexes once, then checks the actual bank rows on steady ticks', () => {
  const counter = { reads: 0 };
  const dressing = [
    ...Array.from({ length: 40 }, (_, i) => countedRow(`filler-${i}`, undefined, counter)),
    countedRow('pre-south', SOUTH.id, counter),
    countedRow('pre-north', NORTH.id, counter),
  ];
  const rig = winnowRig({ dressing });
  try {
    counter.reads = 0;
    rig.system._updateWinnow(rig.state);
    assert.equal(rig.winnowSpawns().length, 0, 'both banks already present');
    assert.equal(counter.reads, 42,
      'one presence pass over 42 rows; per-bank scans read 83 tags');
    counter.reads = 0;
    rig.system._updateWinnow(rig.state);
    assert.equal(counter.reads, 2, 'only the two live bank slots are observed');
    dressing.reverse();
    rig.system._updateWinnow(rig.state);
    assert.equal(rig.winnowSpawns().length, 0, 'a reorder does not duplicate the two banks');
  } finally { rig.system.destroy(); }
});

test('winnow banks spawn in furniture order via update and stay spawned', () => {
  const rig = winnowRig();
  try {
    rig.step();
    const spawns = rig.winnowSpawns();
    assert.equal(spawns.length, 2);
    assert.deepEqual(spawns.map((call) => call.pos),
      VESTA_ORE_WINNOW.furniture.map((bank) => bank.pos),
      'spawn order is furniture order');
    assert.deepEqual(
      rig.active.dressing
        .filter((row) => row.environmentalMachineryId === SOUTH.id
          || row.environmentalMachineryId === NORTH.id)
        .map((row) => row.environmentalMachineryId),
      [SOUTH.id, NORTH.id],
      'each spawned stub is tagged with its bank id, in order',
    );
    rig.step();
    assert.equal(rig.winnowSpawns().length, 2, 'second tick spawns nothing');
  } finally { rig.system.destroy(); }
});

// Two rows tied on the south bank id: presence holds while either survives;
// removing both respawns exactly the south bank (stale-index mutant fails here).
test('winnow tied bank tags: removal of one tied row keeps presence, both respawn', () => {
  const dupA = { id: 'dup-south-a', environmentalMachineryId: SOUTH.id };
  const dupB = { id: 'dup-south-b', environmentalMachineryId: SOUTH.id };
  const northRow = { id: 'pre-north', environmentalMachineryId: NORTH.id };
  const rig = winnowRig({ dressing: [dupA, dupB, northRow] });
  try {
    rig.step();
    assert.equal(rig.winnowSpawns().length, 0, 'tied south rows satisfy the south bank');
    rig.active.dressing.splice(rig.active.dressing.indexOf(dupA), 1);
    rig.step();
    assert.equal(rig.winnowSpawns().length, 0, 'one tied row left still satisfies the bank');
    rig.active.dressing.splice(rig.active.dressing.indexOf(dupB), 1);
    rig.step();
    const spawns = rig.winnowSpawns();
    assert.equal(spawns.length, 1, 'both tied rows gone: south bank respawns');
    assert.deepEqual(spawns[0].pos, SOUTH.pos);
    assert.equal(
      rig.active.dressing.filter((row) => row.environmentalMachineryId === SOUTH.id).length, 1,
      'respawned stub carries the south tag',
    );
    rig.step();
    assert.equal(rig.winnowSpawns().length, 1, 'respawned bank stays present next tick');
  } finally { rig.system.destroy(); }
});

test('winnow removal then same-id respawn tags only the new stub', () => {
  const rig = winnowRig();
  try {
    rig.step();
    const southStub = rig.active.dressing.find((row) => row.environmentalMachineryId === SOUTH.id);
    assert.ok(southStub, 'south bank spawned and tagged');
    rig.active.dressing.splice(rig.active.dressing.indexOf(southStub), 1);
    rig.control.reuseId = southStub.id;
    rig.step();
    const spawns = rig.winnowSpawns();
    assert.equal(spawns.length, 3, 'only the removed south bank respawns');
    assert.equal(spawns[2].id, southStub.id, 'respawn reuses the removed stub id');
    const tagged = rig.active.dressing.filter((row) => row.environmentalMachineryId === SOUTH.id);
    assert.equal(tagged.length, 1);
    assert.equal(tagged[0].id, southStub.id, 'the new same-id stub is the tagged row');
    rig.step();
    assert.equal(rig.winnowSpawns().length, 3, 'same-id respawn is present next tick');
  } finally { rig.system.destroy(); }
});

// The kept by-id find is first-match: with two rows sharing the spawned id,
// only the first is tagged (last-match mutant fails here).
test('winnow spawn tag lands on the first row with the spawned id', () => {
  const first = { id: 'dup', placeId: 'place_filler', pos: { x: 0, z: 0 } };
  const second = { id: 'dup', placeId: 'place_filler', pos: { x: 0, z: 0 } };
  const northRow = { id: 'pre-north', environmentalMachineryId: NORTH.id };
  const rig = winnowRig({
    dressing: [first, second, northRow],
    spawnHook: (call) => (call.options && call.options.name === 'Ore Winnow'
      ? { id: 'dup', push: false }
      : null),
  });
  try {
    rig.step();
    assert.equal(rig.winnowSpawns().length, 1);
    assert.equal(first.environmentalMachineryId, SOUTH.id, 'first matching row wins the tag');
    assert.equal(second.environmentalMachineryId, undefined, 'second tied row stays untagged');
    rig.step();
    assert.equal(rig.winnowSpawns().length, 1, 'tagged first row satisfies the bank next tick');
  } finally { rig.system.destroy(); }
});

// Fails-before: pre-change find per row read (40+i) tags for row i, summing
// to 1071; the presence pass reads each of the 61 rows once.
test('switchyard truss presence reads each dressing tag once, not once per row', () => {
  const counter = { reads: 0 };
  const dressing = [
    ...Array.from({ length: 40 }, (_, i) => countedRow(`filler-${i}`, undefined, counter)),
    ...SWITCHYARD_TRUSS_ROWS.map((row, i) => countedRow(`pre-truss-${i}`, row.id, counter)),
  ];
  const rig = trussRig({ dressing });
  try {
    counter.reads = 0;
    rig.ensure();
    assert.equal(rig.spawns.length, 0, 'all truss rows already present');
    assert.equal(counter.reads, 61,
      'one presence pass over 61 rows; per-row finds read 1071 tags');
    assert.equal(rig.system._switchyardTrussEnsured.size, 21);
  } finally { rig.system.destroy(); }
});

test('switchyard truss builds in row order and a complete yard costs no spawns', () => {
  const rig = trussRig();
  try {
    rig.ensure();
    assert.equal(rig.spawns.length, 21);
    assert.deepEqual(rig.spawns.map((call) => call.pos),
      SWITCHYARD_TRUSS_ROWS.map((row) => ({ x: row.pos.x, z: row.pos.z })),
      'spawn order is truss-row order');
    assert.deepEqual(rig.active.dressing.map((row) => row.environmentalMachineryId),
      SWITCHYARD_TRUSS_ROWS.map((row) => row.id),
      'each spawned stub is tagged with its truss row id, in order');
    rig.ensure();
    assert.equal(rig.spawns.length, 21, 'complete yard early-returns with no spawns');
  } finally { rig.system.destroy(); }
});

test('switchyard tied truss tags satisfy the row without a spawn', () => {
  const first = SWITCHYARD_TRUSS_ROWS[0];
  const rig = trussRig({
    dressing: [
      { id: 'tie-a', environmentalMachineryId: first.id },
      { id: 'tie-b', environmentalMachineryId: first.id },
    ],
  });
  try {
    rig.ensure();
    assert.equal(rig.spawns.length, 20, 'tied rows satisfy the first truss row');
    assert.deepEqual(rig.spawns.map((call) => call.pos),
      SWITCHYARD_TRUSS_ROWS.slice(1).map((row) => ({ x: row.pos.x, z: row.pos.z })));
    assert.equal(rig.system._switchyardTrussEnsured.size, 21);
  } finally { rig.system.destroy(); }
});

// After retire clears the ensured census, a removed row must respawn even
// under the same id (persistent-index mutant would skip the spawn here).
test('switchyard removal after retire respawns the missing row under the same id', () => {
  const rig = trussRig();
  try {
    rig.ensure();
    const missing = SWITCHYARD_TRUSS_ROWS[5];
    const stub = rig.active.dressing.find((row) => row.environmentalMachineryId === missing.id);
    assert.ok(stub, 'truss row built and tagged');
    rig.active.dressing.splice(rig.active.dressing.indexOf(stub), 1);
    rig.system._retireSwitchyardBodies();
    rig.control.reuseId = stub.id;
    rig.ensure();
    assert.equal(rig.spawns.length, 22, 'only the missing row respawns');
    assert.equal(rig.spawns[21].id, stub.id, 'respawn reuses the removed stub id');
    assert.deepEqual(rig.spawns[21].pos, { x: missing.pos.x, z: missing.pos.z });
    const tagged = rig.active.dressing.filter((row) => row.environmentalMachineryId === missing.id);
    assert.equal(tagged.length, 1);
    assert.equal(tagged[0].id, stub.id, 'the new same-id stub is the tagged row');
    assert.equal(rig.system._switchyardTrussEnsured.size, 21);
    rig.ensure();
    assert.equal(rig.spawns.length, 22, 'rebuilt yard spawns nothing next call');
  } finally { rig.system.destroy(); }
});

// The kept by-id find is first-match: with two rows sharing the spawned id,
// only the first is tagged (last-match mutant fails here).
test('switchyard spawn tag lands on the first row with the spawned id', () => {
  const first = { id: 'dup', placeId: 'place_filler', pos: { x: 0, z: 0 } };
  const second = { id: 'dup', placeId: 'place_filler', pos: { x: 0, z: 0 } };
  const rig = trussRig({
    dressing: [
      first,
      second,
      ...SWITCHYARD_TRUSS_ROWS.slice(1).map((row) => ({
        id: `pre-${row.id}`, environmentalMachineryId: row.id,
      })),
    ],
    spawnHook: () => ({ id: 'dup', push: false }),
  });
  try {
    rig.ensure();
    assert.equal(rig.spawns.length, 1, 'only the first truss row is missing');
    assert.equal(first.environmentalMachineryId, SWITCHYARD_TRUSS_ROWS[0].id,
      'first matching row wins the tag');
    assert.equal(second.environmentalMachineryId, undefined, 'second tied row stays untagged');
    assert.equal(rig.system._switchyardTrussEnsured.size, 21);
  } finally { rig.system.destroy(); }
});
