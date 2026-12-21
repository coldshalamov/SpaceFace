// R014 (entityQuery roster/rank/lookup/alloc): trial shape for the two landed
// exact-parity changes — fused sortedness tracking in gatherListOrder /
// gatherMapOrder (no second scratch scan before the sort decision) and
// queryVersion resolving 'tag:' keys through the registered key map instead
// of slicing a fresh string per call — plus parity coverage of the STOP-COLD
// sites (queryRoomSolid duplicate sets, appendProximityHullSupplements membership,
// watchProximityHullSpawns recent batches, activeCombatants caller retention).
//
// Honest seams only: sort counts via a synchronous TypedArray.prototype.sort
// wrap (existing entity-query.test.mjs pattern), slice counts only when the
// receiver is exactly the queried key string, walk counts via the exported
// entityListWalkCount(). Limits: supplements are asserted as the combined
// uncovered+recent result (per-source isolation depends on physics partition
// timing, which this file does not drive); enumeration counts inside the
// gathers are not observable from public seams and are not claimed. Nested-gather parity is
// pinned only for an empty inner gather (stores nothing); a non-empty inner gather still
// overwrites the shared collect scratch mid-pass, as before the fusion, and is not claimed fixed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createSimulation } from '../src/core/sim.js';
import {
  COMBAT_ACTIVE_TAG, activeCombatants, appendProximityHullSupplements, entityListWalkCount,
  queryLane, queryMapCandidates, queryRoomSolid, queryTagged, queryTypes, queryVersion,
  registerEntityTag, setEntityQueryVerify, tagVersionKey, typeVersionKey, walkEntityQuery,
  watchProximityHullSpawns,
} from '../src/core/entityQuery.js';

const ids = (rows) => rows.map((e) => e.id);

function withSortCount(Ctor, fn) {
  const proto = Ctor.prototype;
  const had = Object.prototype.hasOwnProperty.call(proto, 'sort');
  const orig = proto.sort;
  let sorts = 0;
  proto.sort = function (cmp) { sorts++; return orig.call(this, cmp); };
  try {
    return { value: fn(), sorts };
  } finally {
    if (had) proto.sort = orig;
    else delete proto.sort;
  }
}

function withSliceCountOn(target, fn) {
  const proto = String.prototype;
  const orig = proto.slice;
  let calls = 0;
  proto.slice = function (...args) {
    if (String(this) === target) calls++;
    return orig.apply(this, args);
  };
  try {
    return { value: fn(), calls };
  } finally {
    proto.slice = orig;
  }
}

function spawnInterleaved(sim, count) {
  const ships = [];
  const stations = [];
  for (let i = 0; i < count; i++) {
    ships.push(sim.spawn({ type: 'ship', pos: { x: i * 3, z: 0 }, radius: 2, data: {} }));
    if (i % 2 === 0) stations.push(sim.spawn({ type: 'station', pos: { x: i * 3 + 1, z: 5 }, radius: 3, data: {} }));
  }
  return { ships, stations };
}

test('R014 rank list-order: ordered lane skips the sort, interleaved/repeated sources sort once, ties dedupe', () => {
  const sim = createSimulation({ seed: 1411 });
  try {
    const { state } = sim;
    const { ships } = spawnInterleaved(sim, 48);
    const shipPred = (e) => e.type === 'ship';
    const eitherPred = (e) => e.type === 'ship' || e.type === 'station';

    // Already-ordered single lane: no sort, exact walk parity.
    let r = withSortCount(Int32Array, () => queryLane(state, 'ships', []));
    assert.equal(r.sorts, 0, 'ordered single-lane positions skip the sort');
    assert.deepEqual(r.value, walkEntityQuery(state, shipPred, []), 'ordered lane equals walk');

    // Interleaved multi-source: the second run starts below the first run's end.
    r = withSortCount(Int32Array, () => queryTypes(state, ['station', 'ship'], []));
    assert.equal(r.sorts, 1, 'interleaved multi-type sorts exactly once');
    assert.deepEqual(r.value, walkEntityQuery(state, eitherPred, []), 'multi-type equals walk');

    // Repeated source: equal-position ties are collected twice, sorted once, deduped.
    r = withSortCount(Int32Array, () => queryTypes(state, ['ship', 'ship'], []));
    assert.equal(r.sorts, 1, 'repeated type re-collects positions and sorts once');
    assert.deepEqual(ids(r.value), ids(walkEntityQuery(state, shipPred, [])), 'ties dedupe to the walk');
    assert.equal(new Set(ids(r.value)).size, r.value.length, 'no duplicate rows survive');

    // Empty lane: no candidates, no sort.
    r = withSortCount(Int32Array, () => queryTypes(state, 'pickup', []));
    assert.equal(r.sorts, 0, 'empty query sorts nothing');
    assert.deepEqual(r.value, [], 'empty lane is empty');

    // Swap-pop removal shuffles list order away from spawn order; parity holds.
    assert.equal(sim.helpers.removeEntity(ships[1].id, { immediate: true }), true);
    assert.deepEqual(queryTypes(state, ['station', 'ship'], []), walkEntityQuery(state, eitherPred, []),
      'multi-type equals walk after swap-pop');
    assert.deepEqual(queryLane(state, 'ships', []), walkEntityQuery(state, shipPred, []),
      'lane equals walk after swap-pop');

    // Late spawns enter both orders.
    const lateShip = sim.spawn({ type: 'ship', pos: { x: 900, z: 0 }, radius: 2, data: {} });
    const lateStation = sim.spawn({ type: 'station', pos: { x: 910, z: 0 }, radius: 3, data: {} });
    assert.deepEqual(queryTypes(state, ['station', 'ship'], []), walkEntityQuery(state, eitherPred, []),
      'late spawns join the walk answer');
    assert.ok(queryTypes(state, 'station').includes(lateStation));

    // Verify mode crosses fused gathers against the walk without throwing.
    setEntityQueryVerify(true);
    try {
      assert.deepEqual(queryTypes(state, ['station', 'ship'], []), walkEntityQuery(state, eitherPred, []));
      assert.deepEqual(queryLane(state, 'ships', [], 'map'), walkEntityQuery(state, shipPred, [], 'map'));
    } finally {
      setEntityQueryVerify(false);
    }
    assert.ok(lateShip.alive !== false);
  } finally {
    sim.dispose();
  }
});

test('R014 rank map-order: ordered/duplicated skip the sort, reversed sorts once, shuffled/overlap equal walk', () => {
  const sim = createSimulation({ seed: 1412 });
  try {
    const { state } = sim;
    const { ships, stations } = spawnInterleaved(sim, 48);
    const shipPred = (e) => e.type === 'ship';
    const eitherPred = (e) => e.type === 'ship' || e.type === 'station';
    const wantShips = walkEntityQuery(state, shipPred, [], 'map');

    let r = withSortCount(Float64Array, () => queryLane(state, 'ships', [], 'map'));
    assert.equal(r.sorts, 0, 'already-ordered packed keys skip the sort');
    assert.deepEqual(r.value, wantShips, 'ordered map lane equals walk');

    r = withSortCount(Float64Array, () => queryMapCandidates(state, [...ships].reverse(), shipPred, []));
    assert.equal(r.sorts, 1, 'reversed candidates sort exactly once');
    assert.deepEqual(r.value, wantShips, 'reversed candidates equal walk');

    r = withSortCount(Float64Array, () => queryMapCandidates(state, ships.flatMap((s) => [s, s]), shipPred, []));
    assert.equal(r.sorts, 0, 'adjacent equal-seq duplicates keep keys increasing');
    assert.deepEqual(r.value, wantShips, 'duplicated candidates dedupe to walk');

    const shuffled = [...ships.filter((_, i) => i % 2 === 0), ...ships.filter((_, i) => i % 2 === 1)];
    r = withSortCount(Float64Array, () => queryMapCandidates(state, shuffled, shipPred, []));
    assert.ok(r.sorts <= 1, 'shuffled candidates sort at most once');
    assert.deepEqual(r.value, wantShips, 'shuffled candidates equal walk');

    assert.deepEqual(
      queryMapCandidates(state, [...stations, ...ships, ...stations.slice(0, 5)], eitherPred, []),
      walkEntityQuery(state, eitherPred, [], 'map'),
      'overlapping candidate segments equal walk');
    assert.deepEqual(queryTypes(state, ['station', 'ship', 'station'], [], 'map'),
      walkEntityQuery(state, eitherPred, [], 'map'), 'overlapping repeated types equal walk');

    r = withSortCount(Float64Array, () => queryMapCandidates(state, [], shipPred, []));
    assert.equal(r.sorts, 0, 'empty candidates sort nothing');
    assert.deepEqual(r.value, [], 'empty candidates are empty');
    assert.deepEqual(queryMapCandidates(state, [ships[7]], shipPred, []), [ships[7]],
      'shorter query over reused scratch keeps only its own row');
    assert.deepEqual(queryLane(state, 'stations', [], 'map'),
      walkEntityQuery(state, (e) => e.type === 'station', [], 'map'),
      'shorter lane after longer queries equals walk');
  } finally {
    sim.dispose();
  }
});

test('R014 alloc queryVersion: tag keys resolve without slicing, unknown tags are inert, late tags backfill', () => {
  const sim = createSimulation({ seed: 1413 });
  try {
    const { state } = sim;
    const key = tagVersionKey(COMBAT_ACTIVE_TAG);
    const ship = sim.spawn({ type: 'ship', pos: { x: 0, z: 0 }, radius: 2, data: {} });
    const v0 = queryVersion(state, key);
    assert.ok(v0 >= 0, 'fresh index yields a latchable version');

    let r = withSliceCountOn(key, () => queryVersion(state, key));
    assert.equal(r.calls, 0, 'queryVersion never slices the tag key');
    assert.equal(r.value, v0, 'sliced-free resolution returns the same version');

    sim.spawn({ type: 'asteroid', pos: { x: 30, z: 0 }, radius: 3, data: {} });
    assert.equal(queryVersion(state, key), v0, 'a non-roster spawn leaves the combatActive lane alone');
    sim.spawn({ type: 'ship', pos: { x: 60, z: 0 }, radius: 2, data: {} });
    assert.ok(queryVersion(state, key) > v0, 'joining the lane bumps its version');

    const unknown = 'tag:nightR014:absent';
    r = withSliceCountOn(unknown, () => queryVersion(state, [unknown, key]));
    assert.equal(r.calls, 0, 'unknown tag keys are not sliced either');
    assert.equal(r.value, queryVersion(state, key), 'unknown tag keys contribute nothing');
    assert.equal(typeof queryVersion(state, [typeVersionKey('ship'), key]), 'number',
      'mixed type/tag key arrays still resolve');

    // A tag registered after the index exists: queryVersion must find its def by
    // key (backfilling the lane set) exactly as the slice lookup did.
    const marked = sim.spawn({ type: 'payload', pos: { x: 90, z: 0 }, radius: 2, data: { nightR014Late: true } });
    sim.spawn({ type: 'payload', pos: { x: 120, z: 0 }, radius: 2, data: {} });
    registerEntityTag('nightR014:late', (e) => !!(e.data && e.data.nightR014Late));
    const lateKey = tagVersionKey('nightR014:late');
    r = withSliceCountOn(lateKey, () => queryVersion(state, lateKey));
    assert.equal(r.calls, 0, 'late tag keys resolve without slicing');
    assert.ok(r.value >= 0, 'late tag version is latchable on a fresh index');
    assert.equal(state.entityIndex.byTag.get('nightR014:late')?.has(marked), true);
    assert.deepEqual(ids(queryTagged(state, 'nightR014:late')), [marked.id], 'late tag backfilled on first use');
    assert.ok(ship.alive !== false);
  } finally {
    sim.dispose();
  }
});

test('R014 lookup supplements: prefix duplicates retained, cross-source dedupe, recycled out reseeds per gather', () => {
  const sim = createSimulation({ seed: 1414 });
  try {
    const { state } = sim;
    state.mode = 'flight';
    watchProximityHullSpawns(state, sim.bus);
    const hull = (x) => sim.spawn({
      type: 'ship', pos: { x, z: 0 }, radius: 10, collides: false, hull: 80, hullMax: 80, data: {},
    });
    const a = hull(0);
    const b = hull(100);

    // Prefix duplicates are the caller's rows and are never deduped; a and b are
    // each live in both supplement sources (uncovered + recent spawn batch) yet
    // are appended exactly once, after the prefix, in source order.
    const out = [a, a];
    appendProximityHullSupplements(state, out, 1, 1);
    assert.equal(out.length, 3, 'prefix kept, each supplement added once');
    assert.ok(out[0] === a && out[1] === a && out[2] === b, 'prefix duplicates retained verbatim, supplement order kept');

    // Shrink: killing b removes it from the next gather over a recycled out.
    b.alive = false;
    out.length = 0;
    appendProximityHullSupplements(state, out, 1, 1);
    assert.deepEqual(ids(out), [a.id], 'dead supplement drops out of the recycled gather');

    // Re-enter: a fresh hull joins after the survivor; a prefix copy of it dedupes.
    const c = hull(200);
    out.length = 0;
    out.push(c);
    appendProximityHullSupplements(state, out, 1, 1);
    assert.deepEqual(ids(out), [c.id, a.id], 'new hull already in prefix is not appended twice');

    // Empty: no live supplements, no rows.
    a.alive = false;
    c.alive = false;
    const emptyOut = [];
    appendProximityHullSupplements(state, emptyOut, 1, 1);
    assert.deepEqual(emptyOut, [], 'all supplements dead means an empty append');

    // Late spawn past the recent-tick window still lands exactly once via the
    // uncovered census, and a changed epoch pair recomputes without duplicating.
    const d = hull(300);
    state.tick += 5;
    const lateOut = [];
    appendProximityHullSupplements(state, lateOut, 1, 1);
    assert.deepEqual(ids(lateOut), [d.id], 'stale recent batch never duplicates the uncovered hull');
    appendProximityHullSupplements(state, lateOut, 999, 999);
    assert.deepEqual(ids(lateOut), [d.id], 'epoch-change recompute keeps the prefix row single');
  } finally {
    sim.dispose();
  }
});

test('R014 roster queryRoomSolid: duplicates tie-break by list order, dead occupants fall through, fresh paths never walk', () => {
  const sim = createSimulation({ seed: 1415 });
  try {
    const { state } = sim;
    const solid = (x) => sim.spawn({
      type: 'station', pos: { x, z: 0 }, radius: 5, data: { roomSolidId: 'nightR014:solid' },
    });
    const first = solid(0);
    sim.spawn({ type: 'asteroid', pos: { x: 50, z: 0 }, radius: 5, data: {} });
    const second = solid(100);

    let walks = entityListWalkCount();
    assert.equal(queryRoomSolid(state, 'nightR014:solid'), first, 'earliest list-order duplicate wins');
    assert.equal(queryRoomSolid(state, 'nightR014:absent'), null, 'unknown solid is unoccupied');
    assert.equal(entityListWalkCount() - walks, 0, 'fresh indexed answers never walk the roster');

    first.alive = false;
    walks = entityListWalkCount();
    assert.equal(queryRoomSolid(state, 'nightR014:solid'), second, 'dead first duplicate yields to the next live one');
    assert.equal(entityListWalkCount() - walks, 0, 'dead-duplicate fall-through still gathers, never walks');

    second.alive = false;
    assert.equal(queryRoomSolid(state, 'nightR014:solid'), null, 'all duplicates dead means unoccupied');
    const third = solid(200);
    assert.equal(queryRoomSolid(state, 'nightR014:solid'), third, 'a later live duplicate reoccupies the key');
  } finally {
    sim.dispose();
  }
});

test('R014 alloc retention: activeCombatants populate/shrink/empty/recycle/re-enter keeps the caller array', () => {
  const sim = createSimulation({ seed: 1416 });
  try {
    const { state } = sim;
    const out = [];
    const s1 = sim.spawn({ type: 'ship', pos: { x: 0, z: 0 }, radius: 2, data: {} });
    sim.spawn({ type: 'asteroid', pos: { x: 40, z: 0 }, radius: 3, data: {} });
    const s2 = sim.spawn({ type: 'ship', pos: { x: 80, z: 0 }, radius: 2, data: {} });

    assert.equal(activeCombatants(state, out), out, 'the caller array is retained and returned');
    assert.deepEqual(ids(out), [s1.id, s2.id], 'populate: roster ships only, in append order');

    assert.equal(sim.helpers.removeEntity(s1.id, { immediate: true }), true);
    assert.equal(activeCombatants(state, out), out);
    assert.deepEqual(ids(out), [s2.id], 'shrink: removed ship leaves the recycled array');

    assert.equal(sim.helpers.removeEntity(s2.id, { immediate: true }), true);
    activeCombatants(state, out);
    assert.deepEqual(out, [], 'empty: last removal empties the same array');

    const s3 = sim.spawn({ type: 'ship', pos: { x: 120, z: 0 }, radius: 2, data: {} });
    activeCombatants(state, out);
    assert.deepEqual(ids(out), [s3.id], 're-enter: a new spawn reoccupies the retained array');
  } finally {
    sim.dispose();
  }
});

test('R014 rank map nested empty gather: empty inner gather in pred cannot skip the outer sort', () => {
  const sim = createSimulation({ seed: 1417 });
  try {
    const { state } = sim;
    // Spawn (Map insertion) order B,A,C; the outer candidates below hold them A,B,C.
    const b = sim.spawn({ type: 'ship', pos: { x: 0, z: 0 }, radius: 2, data: {} });
    const a = sim.spawn({ type: 'ship', pos: { x: 30, z: 0 }, radius: 2, data: {} });
    const c = sim.spawn({ type: 'ship', pos: { x: 60, z: 0 }, radius: 2, data: {} });
    const shipPred = (e) => e.type === 'ship';

    // Collecting A then B sees B's seq drop (unsorted); pred(C) then runs an empty inner
    // gather (accepts nothing, stores nothing). With module-level sortedness the inner
    // collect reset the shared flag and the outer gather skipped its sort, answering
    // [A,B,C]; the walk — and the fixed gather — answer [B,A,C] with exactly one sort.
    const innerOut = [];
    let innerFired = false;
    const pred = (e) => {
      if (e === c && !innerFired) {
        innerFired = true;
        queryMapCandidates(state, [], () => false, innerOut);
      }
      return shipPred(e);
    };
    const r = withSortCount(Float64Array, () => queryMapCandidates(state, [a, b, c], pred, []));
    assert.equal(innerFired, true, 'pred(C) ran the empty inner gather');
    assert.deepEqual(innerOut, [], 'empty inner gather stores nothing');
    assert.equal(r.sorts, 1, 'outer seq drop still sorts exactly once');
    assert.deepEqual(ids(r.value), [b.id, a.id, c.id], 'nested empty gather keeps walk order');
    assert.deepEqual(r.value, walkEntityQuery(state, shipPred, [], 'map'), 'equals the Map walk');
  } finally {
    sim.dispose();
  }
});

test('R014 rank rejected-interleave: a rejected low row cannot reset drop tracking (map + list)', () => {
  // Map order: candidates arrive accepted-high, rejected-low, accepted-mid in seq
  // (spawn) order. The pred gate precedes seq/drop tracking in collectSequences, so
  // the rejected row cannot reset prevSeq: the accepted high->mid drop must still
  // sort exactly once into seq order. Hoisting prevSeq over visited rows would set
  // it to the rejected row's low seq, see no drop at mid, skip the sort, and answer
  // [high, mid] with zero sorts.
  {
    const sim = createSimulation({ seed: 1418 });
    try {
      const { state } = sim;
      const rejected = sim.spawn({ type: 'ship', pos: { x: 0, z: 0 }, radius: 2, data: {} });
      const mid = sim.spawn({ type: 'ship', pos: { x: 30, z: 0 }, radius: 2, data: {} });
      const high = sim.spawn({ type: 'ship', pos: { x: 60, z: 0 }, radius: 2, data: {} });
      const pred = (e) => e === mid || e === high;
      const r = withSortCount(Float64Array, () => queryMapCandidates(state, [high, rejected, mid], pred, []));
      assert.equal(r.sorts, 1, 'accepted seq drop after a rejected low row still sorts exactly once');
      assert.deepEqual(ids(r.value), [mid.id, high.id], 'rejected interleave answers in seq order, not candidate order');
      assert.deepEqual(r.value, walkEntityQuery(state, pred, [], 'map'), 'equals the Map walk');
    } finally {
      sim.dispose();
    }
  }

  // List order: the same interleave over the lane gather. queryTypes has no rejecting
  // predicate over its sources (each type lane is accepted by construction), so the
  // rejected row is a dead ship still in the ship lane after a bare alive flip — the
  // alive gate shares the pred gate's continue before prevPos tracking in
  // gatherListOrder. Sources run station-then-ship, so accepted positions arrive
  // high, (rejected low), mid.
  {
    const sim = createSimulation({ seed: 1419 });
    try {
      const { state } = sim;
      const rejected = sim.spawn({ type: 'ship', pos: { x: 0, z: 0 }, radius: 2, data: {} });
      const mid = sim.spawn({ type: 'ship', pos: { x: 30, z: 0 }, radius: 2, data: {} });
      const high = sim.spawn({ type: 'station', pos: { x: 60, z: 0 }, radius: 3, data: {} });
      rejected.alive = false;
      const pred = (e) => e.type === 'ship' || e.type === 'station';
      const r = withSortCount(Int32Array, () => queryTypes(state, ['station', 'ship'], []));
      assert.equal(r.sorts, 1, 'accepted position drop after a rejected low row still sorts exactly once');
      assert.deepEqual(ids(r.value), [mid.id, high.id], 'rejected interleave answers in list order, not source order');
      assert.deepEqual(r.value, walkEntityQuery(state, pred, []), 'equals the list walk');
    } finally {
      sim.dispose();
    }
  }
});
