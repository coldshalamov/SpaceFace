// R072 — adventurePlacePicture collect: consume the bySectorId lane only while
// a marked index still describes the live list; otherwise walk entityList.
// Expectations below are hand-derived from the predicate in
// src/runtime/adventurePlacePicture.js (ownsPlaceVisual + sector partition +
// spectrum exclusion), not from the implementation's output.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  ADVENTURE_PLACE_PICTURE_LIMIT,
  createAdventurePlacePictureCollector,
} from '../src/runtime/adventurePlacePicture.js';

const SECTOR = 'sector_helios_prime';
const OTHER = 'sector_tethys_junction';

function placeRow(id, { sector = SECTOR, radius = 10, type = 'fx', data = {}, extra = {} } = {}) {
  return {
    id, occupantGeneration: id, type, alive: true,
    ...(sector === null ? {} : { homeSectorId: sector }),
    pos: { x: id * 10, z: -id * 10 }, rot: 0, radius, collides: false,
    data: { placeId: `place_r072_${id}`, ...data },
    ...extra,
  };
}

const filler = id => ({ id, type: 'ship', alive: true, pos: { x: 0, z: 0 }, radius: 4, data: {} });

// Iterable-counting wrappers: a yield is one row the collector enumerated.
function countingList(rows, counter) {
  return new Proxy(rows, {
    get(target, prop, receiver) {
      if (prop === Symbol.iterator) {
        return function* () {
          for (const row of target) { counter.yields++; yield row; }
        };
      }
      const value = Reflect.get(target, prop, receiver);
      return typeof value === 'function' ? value.bind(target) : value;
    },
  });
}

class CountingSet extends Set {
  constructor(counter) { super(); this.counter = counter; }
  addInto(row) { this.add(row); return this; }
  [Symbol.iterator]() {
    const counter = this.counter;
    const inner = super[Symbol.iterator]();
    return {
      next() { const r = inner.next(); if (!r.done) counter.yields++; return r; },
      [Symbol.iterator]() { return this; },
    };
  }
}

// A marked index exactly as coreSystem publishes it, synced to `list`.
function markedIndex(list, homed, unhomed, others = []) {
  const bySectorId = new Map();
  if (homed) bySectorId.set(SECTOR, homed);
  if (unhomed) bySectorId.set(null, unhomed);
  for (const [sector, bucket] of others) bySectorId.set(sector, bucket);
  return {
    __spacefaceEntityIndexV1: true, ready: true,
    classifiableVersion: 7, laneVersions: { sectorMemberships: 3 },
    byType: new Map(), byTag: new Map(), _indexedIds: new Set(),
    _sourceList: list, _sourceLength: list.length,
    bySectorId,
  };
}

function stateWith(list, entityIndex) {
  return {
    run: { kind: 'adventure' },
    world: { currentSectorId: SECTOR, enterSerial: 1 },
    entityList: list,
    ...(entityIndex ? { entityIndex } : {}),
  };
}

const idsOf = packet => packet.places.map(place => place.id);

test('fresh marked lane: bucket order, entityList never enumerated, repeat is cached', () => {
  // Hand-derived: homed bucket insertion [B=102, A=101], unhomed bucket [C=103].
  // Indexed order is homed bucket then unhomed bucket; the list order [C,B,A]
  // must not be walked at all while the lane is fresh.
  const a = placeRow(101), b = placeRow(102), c = placeRow(103, { sector: null });
  const rows = [c, filler(900), b, filler(901), a];
  const listCounter = { yields: 0 };
  const list = countingList(rows, listCounter);
  const homedCounter = { yields: 0 }, unhomedCounter = { yields: 0 };
  const homed = new CountingSet(homedCounter).addInto(b).addInto(a);
  const unhomed = new CountingSet(unhomedCounter).addInto(c);
  const state = stateWith(list, markedIndex(list, homed, unhomed));
  const collect = createAdventurePlacePictureCollector();

  const first = collect(state);
  assert.equal(first.status, 'ready');
  assert.deepEqual(idsOf(first), [102, 101, 103]);
  assert.deepEqual(first.places.map(p => p.source), ['entity', 'entity', 'entity']);
  assert.equal(listCounter.yields, 0, 'fresh lane must not enumerate entityList');
  assert.equal(homedCounter.yields, 2);
  assert.equal(unhomedCounter.yields, 1);

  assert.equal(collect(state), first, 'unchanged lane state returns the same packet');
  assert.equal(listCounter.yields, 0);
  assert.equal(homedCounter.yields, 2, 'cached collect re-enumerates nothing');
  assert.equal(unhomedCounter.yields, 1);
});

test('cold walk: same rows in list order, unhomed interleaved, full enumeration per collect', () => {
  // Hand-derived cold order follows entityList: [C=103(unhomed), filler, B=102, filler, A=101].
  const a = placeRow(101), b = placeRow(102), c = placeRow(103, { sector: null });
  const rows = [c, filler(900), b, filler(901), a];
  const listCounter = { yields: 0 };
  const list = countingList(rows, listCounter);
  const state = stateWith(list, { ready: false });
  const collect = createAdventurePlacePictureCollector();

  const first = collect(state);
  assert.equal(first.status, 'ready');
  assert.deepEqual(idsOf(first), [103, 102, 101]);
  assert.deepEqual([...idsOf(first)].sort((x, y) => x - y), [101, 102, 103], 'same set as the lane path');
  assert.equal(listCounter.yields, 5, 'cold path walks the whole list once');

  const second = collect(state);
  assert.equal(second, first, 'same key returns the same packet');
  assert.equal(listCounter.yields, 10, 'cold path re-walks per collect (no lane to latch)');
});

test('marked-but-stale lane: foreign late spawn falls back to the walk instead of being dropped', () => {
  // Index synced when the list held only A=101. B=102 is then pushed directly
  // (no lane bump, no bucket insert): _sourceLength lags the list, so the lane
  // no longer covers every eligible row and the walk must serve B.
  const a = placeRow(101);
  const rows = [a];
  const listCounter = { yields: 0 };
  const list = countingList(rows, listCounter);
  const homedCounter = { yields: 0 };
  const homed = new CountingSet(homedCounter).addInto(a);
  const index = markedIndex(list, homed, null);
  const state = stateWith(list, index);
  const collect = createAdventurePlacePictureCollector();

  assert.deepEqual(idsOf(collect(state)), [101]);
  assert.equal(listCounter.yields, 0, 'synced lane serves the first collect');

  rows.push(placeRow(102)); // late spawn past the source stamp
  const after = collect(state);
  assert.equal(after.status, 'ready');
  assert.deepEqual(idsOf(after), [101, 102], 'late spawn is present via the fallback walk');
  assert.equal(listCounter.yields, 2, 'stale collect enumerates the list exactly once');
  assert.equal(homedCounter.yields, 1, 'stale collect does not touch the lane bucket');
});

test('sector boundary: exact-sector and unhomed rows in, other-sector row out, both paths', () => {
  const a = placeRow(201), u = placeRow(202, { sector: null }), o = placeRow(203, { sector: OTHER });
  // Cold, list order [O, U, filler, A] -> [U, A].
  const coldRows = [o, u, filler(910), a];
  const coldList = countingList(coldRows, { yields: 0 });
  const cold = createAdventurePlacePictureCollector()(stateWith(coldList, undefined));
  assert.deepEqual(idsOf(cold), [202, 201]);

  // Lane: other-sector bucket is never read for this sector.
  const list = countingList([a, u, o], { yields: 0 });
  const homed = new CountingSet({ yields: 0 }).addInto(a);
  const unhomed = new CountingSet({ yields: 0 }).addInto(u);
  const other = new CountingSet({ yields: 0 }).addInto(o);
  const index = markedIndex(list, homed, unhomed, [[OTHER, other]]);
  const lane = createAdventurePlacePictureCollector()(stateWith(list, index));
  assert.deepEqual(idsOf(lane), [201, 202]);
});

test('large stationary bodies: huge radius and distant pose never cull a place row', () => {
  const bigFx = placeRow(777, { radius: 9999, extra: { pos: { x: 1_000_000_000, z: -1_000_000_000 } } });
  const bigProp = placeRow(778, {
    type: 'prop', radius: 5000,
    data: { closedRefineryProp: true },
  });
  // Cold order [prop, filler, fx].
  const coldRows = [bigProp, filler(920), bigFx];
  const coldList = countingList(coldRows, { yields: 0 });
  const cold = createAdventurePlacePictureCollector()(stateWith(coldList, undefined));
  assert.deepEqual(idsOf(cold), [778, 777]);
  assert.equal(cold.places.find(p => p.id === 777).radius, 9999);

  // Lane order is bucket insertion [fx, prop]; same set, radii intact.
  const list = countingList([bigFx, bigProp], { yields: 0 });
  const homed = new CountingSet({ yields: 0 }).addInto(bigFx).addInto(bigProp);
  const lane = createAdventurePlacePictureCollector()(stateWith(list, markedIndex(list, homed, null)));
  assert.deepEqual(idsOf(lane), [777, 778]);
  assert.equal(lane.places.find(p => p.id === 778).radius, 5000);
});

test('picture limit boundary: exactly at the limit is ready, one past it overflows', () => {
  const atLimit = [];
  for (let i = 0; i < ADVENTURE_PLACE_PICTURE_LIMIT; i++) atLimit.push(placeRow(1000 + i));
  const ready = createAdventurePlacePictureCollector()(stateWith(atLimit, undefined));
  assert.equal(ready.status, 'ready');
  assert.equal(ready.places.length, ADVENTURE_PLACE_PICTURE_LIMIT);
  assert.equal(ready.places[ADVENTURE_PLACE_PICTURE_LIMIT - 1].id, 1000 + ADVENTURE_PLACE_PICTURE_LIMIT - 1);

  const pastLimit = [...atLimit, placeRow(1000 + ADVENTURE_PLACE_PICTURE_LIMIT)];
  const overflow = createAdventurePlacePictureCollector()(stateWith(pastLimit, undefined));
  assert.deepEqual(overflow, { status: 'unavailable', reason: 'Adventure place picture overflow' });
});

test('predicate ties preserved: duplicate place id has two owners; dynamic owner is unavailable', () => {
  const dupHomed = placeRow(555), dupUnhomed = placeRow(555, { sector: null });
  const dup = createAdventurePlacePictureCollector()(stateWith([dupUnhomed, dupHomed], undefined));
  assert.deepEqual(dup, { status: 'unavailable', reason: 'Adventure place ID 555 has two owners' });

  const dynamic = placeRow(556, {
    type: 'prop', data: { closedRefineryProp: true },
    extra: { physicsBody: { dynamic: true } },
  });
  const blocked = createAdventurePlacePictureCollector()(stateWith([dynamic], undefined));
  assert.deepEqual(blocked, {
    status: 'unavailable', reason: 'Adventure place 556 requires a live presentation owner',
  });
});
