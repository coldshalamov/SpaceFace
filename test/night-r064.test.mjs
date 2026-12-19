// R064 — dockRange roster consumption.
//
// resolveDockRange must consume the published stations lane (every `type:'station'`
// row, gates and dockless included) only while core's freshness stamp proves the lane
// still describes entityList; a marked-but-stale index takes the exact entityList walk
// so late spawns are never missed. Unindexed states keep the entityList walk, and an
// unmarked hand-built lane keeps its existing fixture contract.
//
// Every expected winner below is a hand-computed literal (distances worked out in the
// comments), never derived from the implementation. Enumeration counts come from a
// Proxy around the list/lane in this file — production code is untouched by the probe.
//
// Run: node --test test/night-r064.test.mjs

import test from 'node:test';
import assert from 'node:assert/strict';

import { resolveDockRange } from '../src/core/dockRange.js';

// --- fixtures ---------------------------------------------------------------

function player(over = {}) {
  return { id: 'p', type: 'ship', alive: true, radius: 10,
    pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, ...over };
}

function station(id, x, stationId, over = {}) {
  const { data, ...rest } = over;
  return { id, type: 'station', alive: true, radius: 80,
    pos: { x, z: 0 }, vel: { x: 0, z: 0 },
    ...rest, data: { stationId, ...(data || {}) } };
}

function filler(id) {
  return { id, type: 'ship', alive: true, radius: 5,
    pos: { x: 9999, z: 9999 }, vel: { x: 0, z: 0 }, data: {} };
}

// Counts full enumerations (Symbol.iterator acquisitions) without touching production.
function countingList(rows) {
  const counter = { enumerations: 0 };
  const proxy = new Proxy(rows, {
    get(target, prop, receiver) {
      if (prop === Symbol.iterator) {
        counter.enumerations++;
        return target[Symbol.iterator].bind(target);
      }
      return Reflect.get(target, prop, receiver);
    },
  });
  return { proxy, counter };
}

// A marked index in the state coreSystem publishes: stamp synced to `list`, lane in
// list order. `stale:true` leaves the stamp pointing at the pre-push length.
function markedIndex(list, lane, { stale = false, baseLength = null } = {}) {
  return {
    __spacefaceEntityIndexV1: true, ready: true, version: 0,
    _sourceList: list,
    _sourceLength: stale ? baseLength : list.length,
    byType: new Map(), byTag: new Map(), _indexedIds: new Set(),
    stations: lane,
  };
}

function stateWith({ list, index }) {
  const entities = new Map();
  for (const e of list) if (e && e.id != null) entities.set(e.id, e);
  entities.set('p', list.find((e) => e.id === 'p'));
  return { playerId: 'p', entities, entityList: list, entityIndex: index };
}

const laneOf = (rows) => rows.filter((e) => e && e.type === 'station');

// --- shuffled roster: nearest wins; ties keep roster order -------------------

test('shuffled roster: the nearest in-range station wins, indexed or not', () => {
  // Player radius 10, station radius 80, no dockRadius -> range (80+10)*1.5 = 135.
  // Hand distances: far=120, mid=90, near=60 (all in range). Winner must be near.
  const far = station('far', 120, 'st-far');
  const mid = station('mid', 0, 'st-mid', { pos: { x: 0, z: 90 } });
  const near = station('near', -60, 'st-near');
  const rows = [far, player(), filler('f1'), mid, filler('f2'), near];

  const unindexed = stateWith({ list: rows, index: undefined });
  assert.equal(resolveDockRange(unindexed, {}).stationId, 'st-near');

  const fresh = stateWith({ list: rows, index: markedIndex(rows, laneOf(rows)) });
  assert.equal(resolveDockRange(fresh, {}).stationId, 'st-near');
});

test('equal distances: the first row in roster order wins, in both modes', () => {
  // T1 at +70, T2 at -70: both distance 70, both inside 135.
  const t1 = station('t1', 70, 'st-t1');
  const t2 = station('t2', -70, 'st-t2');

  const rowsA = [player(), t2, filler('x'), t1];
  assert.equal(
    resolveDockRange(stateWith({ list: rowsA, index: markedIndex(rowsA, laneOf(rowsA)) }), {}).stationId,
    'st-t2', 'fresh lane: first-listed tied station wins');
  assert.equal(
    resolveDockRange(stateWith({ list: rowsA, index: undefined }), {}).stationId,
    'st-t2', 'unindexed walk: same first-listed winner');

  const rowsB = [player(), t1, filler('x'), t2];
  assert.equal(
    resolveDockRange(stateWith({ list: rowsB, index: markedIndex(rowsB, laneOf(rowsB)) }), {}).stationId,
    'st-t1', 'reversed roster reverses the tie winner');
});

// --- edge overlap: exactly at the boundary is in -----------------------------

test('plain station at exactly the range edge is in; one unit past is out', () => {
  // dockRadius 80 + player 10, x1.5 -> band 135. Axis point and 81-108-135 diagonal.
  const mk = (pos) => {
    const s = station('s', 0, 'st-edge', { pos, radius: 42, data: { dockRadius: 80 } });
    const rows = [player(), s];
    return stateWith({ list: rows, index: markedIndex(rows, [s]) });
  };
  assert.equal(resolveDockRange(mk({ x: 135, z: 0 }), {}).stationId, 'st-edge');
  assert.equal(resolveDockRange(mk({ x: 81, z: 108 }), {}).stationId, 'st-edge', 'diagonal edge');
  assert.equal(resolveDockRange(mk({ x: 136, z: 0 }), {}).stationId, null);
});

test('gate at exactly its band edge resolves; past it does not', () => {
  // Gate band = (80+10)*1.5 + 28 = 163.
  const mk = (x) => {
    const g = station('g', x, 'gate-1', { data: { isGate: true } });
    const rows = [player(), g];
    return { state: stateWith({ list: rows, index: markedIndex(rows, [g]) }), gate: g };
  };
  const at = mk(163);
  assert.equal(resolveDockRange(at.state, {}).gate, at.gate);
  assert.equal(resolveDockRange(mk(164).state, {}).gate, null);
});

test('exit hysteresis edge (explicit factor 2): at the widened band holds, past it exits', () => {
  // Entry 135; exitFactor 2 -> held band 270.
  const mk = (x) => {
    const s = station('s', x, 'st-held', { data: { dockRadius: 80 } });
    const rows = [player(), s];
    return stateWith({ list: rows, index: markedIndex(rows, [s]) });
  };
  const opts = { prevStationId: 'st-held', exitFactor: 2 };
  assert.equal(resolveDockRange(mk(270), {}, opts).stationId, 'st-held');
  assert.equal(resolveDockRange(mk(271), {}, opts).stationId, null);
});

// --- stationary large body ----------------------------------------------------

test('stationary large body: centre-distance band uses its full radius, lane or not', () => {
  // No dockRadius, radius 400 -> band (400+10)*1.5 = 615. vel zero (stationary).
  const mk = (x) => {
    const big = station('big', x, 'st-big', { radius: 400 });
    const rows = [player(), filler('a'), filler('b'), big];
    return stateWith({ list: rows, index: markedIndex(rows, [big]) });
  };
  assert.equal(resolveDockRange(mk(615), {}).stationId, 'st-big');
  assert.equal(resolveDockRange(mk(616), {}).stationId, null);
});

// --- narrow predicate preserved ------------------------------------------------

test('dead stations and id-less stations never win, however close', () => {
  const dead = station('dead', 10, 'st-dead', { alive: false });
  const noId = station('noid', 20, null);
  delete noId.data.stationId;
  const live = station('live', 50, 'st-live');
  const rows = [player(), dead, noId, live];
  assert.equal(
    resolveDockRange(stateWith({ list: rows, index: markedIndex(rows, laneOf(rows)) }), {}).stationId,
    'st-live');
});

// --- late spawns ---------------------------------------------------------------

test('late spawn after the call: published spawn seen fresh, list-only spawn seen via fallback', () => {
  const first = station('first', 100, 'st-first');
  const rows = [player(), first];
  const lane = [first];
  const st = stateWith({ list: rows, index: markedIndex(rows, lane) });
  assert.equal(resolveDockRange(st, {}).stationId, 'st-first');

  // Core-style publish: list + lane + restamp.
  const pub = station('pub', 40, 'st-published');
  rows.push(pub); lane.push(pub); st.entityIndex._sourceLength = rows.length;
  st.entities.set(pub.id, pub);
  assert.equal(resolveDockRange(st, {}).stationId, 'st-published');

  // Foreign push: list only, stamp now stale -> fallback walk must find it.
  const late = station('late', 10, 'st-late');
  rows.push(late); st.entities.set(late.id, late);
  assert.equal(resolveDockRange(st, {}).stationId, 'st-late',
    'a stale lane must not hide a late spawn');
});

test('late spawn during the call: appended rows are visited in both modes', () => {
  // The first station's pos getter appends a closer spike mid-iteration, standing in
  // for a spawn published to the iterated roster during the call.
  const mkSpike = () => station('spike', 10, 'st-spike');
  const mkFirst = (onAppend) => {
    const s = station('first', 100, 'st-first');
    let done = false;
    Object.defineProperty(s, 'pos', {
      configurable: true,
      get() {
        if (!done) { done = true; onAppend(); }
        return { x: 100, z: 0 };
      },
    });
    return s;
  };

  { // unindexed walk over entityList
    const rows = [player()];
    const spike = mkSpike();
    const first = mkFirst(() => { rows.push(spike); });
    rows.push(first);
    const st = stateWith({ list: rows, index: undefined });
    st.entities.set(spike.id, spike);
    assert.equal(resolveDockRange(st, {}).stationId, 'st-spike');
  }
  { // fresh lane: spike published to list + lane during the call
    const rows = [player()];
    const lane = [];
    const spike = mkSpike();
    const first = mkFirst(() => { rows.push(spike); lane.push(spike); });
    rows.push(first); lane.push(first);
    const st = stateWith({ list: rows, index: markedIndex(rows, lane) });
    st.entities.set(spike.id, spike);
    assert.equal(resolveDockRange(st, {}).stationId, 'st-spike');
  }
});

// --- enumeration counts in a populated fight ----------------------------------

test('populated fight: fresh index enumerates the lane once and the list never', () => {
  // 503-row list (player + 500 ships + 2 stations). Hand winner: b at 50 over a at 100.
  const a = station('a', 100, 'st-a');
  const b = station('b', -50, 'st-b');
  const backing = [player(), a];
  for (let i = 0; i < 500; i++) backing.push(filler('f' + i));
  backing.push(b);
  const list = countingList(backing);
  const lane = countingList([a, b]);
  const st = stateWith({ list: list.proxy, index: markedIndex(list.proxy, lane.proxy) });
  const listBefore = list.counter.enumerations;
  const laneBefore = lane.counter.enumerations;

  assert.equal(resolveDockRange(st, {}).stationId, 'st-b');
  assert.equal(list.counter.enumerations - listBefore, 0, 'no entityList enumeration against a fresh lane');
  assert.equal(lane.counter.enumerations - laneBefore, 1, 'the stations lane is enumerated exactly once');
});

test('populated fight: stale index falls back to exactly one list enumeration', () => {
  const a = station('a', 100, 'st-a');
  const b = station('b', -50, 'st-b');
  const backing = [player(), a];
  for (let i = 0; i < 500; i++) backing.push(filler('f' + i));
  backing.push(b);
  const list = countingList(backing);
  const lane = countingList([a, b]);
  const st = stateWith({
    list: list.proxy,
    index: markedIndex(list.proxy, lane.proxy, { stale: true, baseLength: backing.length - 1 }),
  });
  const late = station('late', 10, 'st-late');
  backing.push(late); st.entities.set(late.id, late);
  const listBefore = list.counter.enumerations;
  const laneBefore = lane.counter.enumerations;

  assert.equal(resolveDockRange(st, {}).stationId, 'st-late');
  assert.equal(list.counter.enumerations - listBefore, 1, 'one exact fallback walk');
  assert.equal(lane.counter.enumerations - laneBefore, 0, 'the stale lane is not served');
});

test('populated fight: no index enumerates the list exactly once with the same winner', () => {
  const a = station('a', 100, 'st-a');
  const b = station('b', -50, 'st-b');
  const backing = [player(), a];
  for (let i = 0; i < 500; i++) backing.push(filler('f' + i));
  backing.push(b);
  const list = countingList(backing);
  const st = stateWith({ list: list.proxy, index: undefined });
  const listBefore = list.counter.enumerations;

  assert.equal(resolveDockRange(st, {}).stationId, 'st-b');
  assert.equal(list.counter.enumerations - listBefore, 1);
});

// --- unmarked hand-built lane contract (existing fixtures) ---------------------

test('unmarked hand lane keeps its contract: lane-only station and gate resolve', () => {
  const s = station('s', 30, 'st-lane-only');
  const g = station('g', -40, 'gate-lane', { data: { isGate: true } });
  const rows = [player()]; // neither station is in entityList, as in older fixtures
  const st = stateWith({ list: rows, index: { stations: [s, g] } });
  st.entities.set(s.id, s); st.entities.set(g.id, g);
  const out = resolveDockRange(st, {});
  assert.equal(out.stationId, 'st-lane-only');
  assert.equal(out.gate, g);
});
