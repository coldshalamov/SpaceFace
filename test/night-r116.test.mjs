// R116 screening pins for src/systems/livedWorldDirector.js — verdict: NO_CHANGE on all five sites.
// tickLivedVignettes body runs at most once per 6 sim-s (scan gate); pools are tiny (<=32 curated,
// situations 2-4, sectorIds/zoneTypes short arrays), so every includes() is already the simplest
// exact source. worldAlreadyFighting is a boolean first-match scan once per scan; the published
// 'ships' lane filters type only and cannot cover its alive/data/raider/combat/team/passive rules.
// These tests pin exact winner/order/duplicates/hash buckets and count visits via accessor seams,
// so a regression to repeated lookups, full scans, or a substituted roster fails here.
import assert from 'node:assert/strict';
import test from 'node:test';
import { ENCOUNTERS } from '../src/data/encounters.js';
import { hash32 } from '../src/core/rng.js';
import { LIVED_SECTOR_OVERLAYS, livedOverlayFor } from '../src/data/livedSectorOverlays.js';
import { sectorLocalToGlobalForSector } from '../src/data/sectorCoordinates.js';
import { __setStrangersForTest, pickLivedVignette, tickLivedVignettes } from '../src/systems/livedWorldDirector.js';

// 163250ceca ("...a rolled scene no longer takes their place"): a stranger within
// STRANGER_HOLD_R (2200) of the player now holds the zone scan. The Ceres
// stranger 'dark_cones' sits ~1947 from this rig's derelict-zone spot, so the
// ordinary route never fired. This file pins worldAlreadyFighting/pick seams,
// not the stranger lane (test/stranger-lane.test.mjs, test/rc-vignettes-459-4242.test.mjs).
__setStrangersForTest([]);

const SCAN_S = 6;
const SECTOR_ID = 'sector_ceres_belt';

// --- tick rig (companion pattern: test/lived-world.test.mjs + sweep-window tick reset) ---
function boot(extra = []) {
  const ship = {
    id: 1, alive: true, type: 'ship', data: {},
    pos: sectorLocalToGlobalForSector({ x: -840, z: -1180 }, SECTOR_ID),
  };
  const state = {
    mode: 'flight', simTime: 500, meta: { seed: 4151827082 },
    world: { currentSectorId: SECTOR_ID },
    playerId: ship.id, entities: new Map([[ship.id, ship]]), entityList: [ship, ...extra],
    missions: { active: [] }, ui: { trackedMissionId: null },
    encounterDirector: { live: {}, stats: {} },
  };
  const requests = [];
  const director = { requestAuthoredEncounter(p) { requests.push(p); return { ok: true }; } };
  const runtime = { state, registry: new Map([['encounterDirector', director]]) };
  return { state, runtime, requests, ship };
}

function tickOnce(h) {
  h.runtime._livedScanAt = null;
  h.runtime._strangerScanAt = null;
  h.state.encounterDirector.stats = {};
  tickLivedVignettes(h.runtime);
}

// --- independent reference copy of pickLivedVignette (same hash32 calls, same order) ---
function referencePick({ candidates, overlay, seed, sectorId, zoneKey, day, now = 0, ambientLastAt = {} }) {
  if (!Array.isArray(candidates) || !candidates.length) return null;
  const ambient = candidates
    .filter((enc) => enc && enc.ambientScene === true
      && Array.isArray(enc.sectorIds)
      && enc.sectorIds.includes(sectorId)
      && now - (ambientLastAt[enc.id] ?? -Infinity) >= 1200)
    .sort((a, b) => a.id.localeCompare(b.id));
  const ambientBucket = hash32(seed, sectorId, zoneKey, day, Math.floor(now / SCAN_S), 'lived-ambient');
  if (ambient.length && ambientBucket % 3 === 0) return ambient[ambientBucket % ambient.length];
  const ordered = candidates
    .filter((enc) => enc && enc.ambientScene !== true)
    .sort((a, b) => a.id.localeCompare(b.id));
  if (!ordered.length) return null;
  const authored = ordered.filter((enc) => !String(enc.id).startsWith('lived_'));
  const bucket = hash32(seed, sectorId, zoneKey, day, 'lived-vignette');
  const pool = authored.length && (bucket % 5) !== 0 ? authored : ordered;
  const preferred = overlay && Array.isArray(overlay.situations)
    ? ordered.filter((enc) => overlay.situations.includes(enc.shape && enc.shape.situation))
    : [];
  if (preferred.length && (bucket % 3) !== 0) {
    const preferredPool = preferred.filter((enc) => pool.includes(enc));
    const choicePool = preferredPool.length ? preferredPool : preferred;
    return choicePool[bucket % choicePool.length];
  }
  return pool[bucket % pool.length] || null;
}

// Counting seam: an array whose includes() records calls (once-per-decision pin).
function countedArray(values) {
  const arr = [...values];
  let calls = 0;
  Object.defineProperty(arr, 'includes', {
    value: (v) => { calls++; return Array.prototype.includes.call(arr, v); },
  });
  return { arr, calls: () => calls };
}

// --- roster predicate: worldAlreadyFighting exact rules, observed through the live tick ---
const hostile = (id, data, extra = {}) => ({ id, alive: true, type: 'ship', team: 1, data, ...extra });
const ROSTER_CASES = [
  // name, arrange(h), blocked (true = scan stays quiet, no request, stats untouched)
  ['raider blocks before team/passive exclusions', (h) => h.state.entityList.push(hostile(9, { predationRole: 'raider', ai: { passive: true } }, { team: 0 })), true],
  ['raider on the player ship blocks (raider check precedes player skip)', (h) => { h.ship.data = { predationRole: 'raider' }; }, true],
  ['dead raider does not block', (h) => h.state.entityList.push(hostile(9, { predationRole: 'raider' }, { alive: false })), false],
  ['drone raider does not block (ship type only)', (h) => h.state.entityList.push(hostile(9, { predationRole: 'raider' }, { type: 'drone' })), false],
  ['ship without data never blocks', (h) => h.state.entityList.push({ id: 9, alive: true, type: 'ship', team: 1 }), false],
  ['combat targetId lock on player blocks', (h) => h.state.entityList.push(hostile(9, { combat: { targetId: 1 } })), true],
  ['combat lockTarget on player blocks', (h) => h.state.entityList.push(hostile(9, { combat: { lockTarget: 1 } })), true],
  ['locker on team 0 does not block', (h) => h.state.entityList.push(hostile(9, { combat: { targetId: 1 } }, { team: 0 })), false],
  ['locker on team 2 does not block', (h) => h.state.entityList.push(hostile(9, { combat: { targetId: 1 } }, { team: 2 })), false],
  ['passive locker does not block', (h) => h.state.entityList.push(hostile(9, { combat: { targetId: 1 }, ai: { passive: true } })), false],
  ['player self-lock does not block', (h) => { h.ship.data = { combat: { targetId: 1 } }; }, false],
  ['locker targeting someone else does not block', (h) => h.state.entityList.push(hostile(9, { combat: { targetId: 99 } })), false],
  ['null combat does not block', (h) => h.state.entityList.push(hostile(9, { combat: null })), false],
  ['missing entityList does not block', (h) => { h.state.entityList = undefined; }, false],
];

for (const [name, arrange, blocked] of ROSTER_CASES) {
  test(`roster: ${name}`, () => {
    const h = boot();
    arrange(h);
    tickOnce(h);
    if (blocked) {
      assert.equal(h.requests.length, 0, 'fighting scan stays quiet');
      assert.deepEqual(h.state.encounterDirector.stats, {}, 'blocked scan spends nothing');
    } else {
      assert.equal(h.requests.length, 1, 'calm scan fires on the ordinary route');
      assert.equal(h.requests[0].zoneType, 'derelict_field');
    }
  });
}

function countingList(arr, counter) {
  return new Proxy(arr, {
    get(t, p, r) {
      if (typeof p === 'string' && /^(0|[1-9][0-9]*)$/.test(p)) counter.reads++;
      return Reflect.get(t, p, r);
    },
  });
}

test('roster enumeration stops at the first match (populated fight, late raider)', () => {
  const h = boot();
  const calm = (id) => ({ id, alive: true, type: 'ship', team: 1, data: {} });
  const raider = { id: 50, alive: true, type: 'ship', team: 0, data: { predationRole: 'raider' } };
  const arr = [h.ship, calm(2), calm(3), raider, calm(4), calm(5)];
  const counter = { reads: 0 };
  h.state.entityList = countingList(arr, counter);
  tickOnce(h);
  assert.equal(h.requests.length, 0);
  // Two first-match walks per tick since the stranger lane: the 1 s stranger pass
  // ahead of the 6 s zone scan repeats the fighting guard, so indices 0..3 are read
  // once by each pass (4 + 4) and the walk still stops at the raider.
  assert.equal(counter.reads, 8, 'indices 0..3 twice: first-match exit per pass, no full walk');
  // Mutant trace: no-early-exit scans read every index on both passes and fail the pin above.
  let mutantReads = 0;
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < arr.length; i++) { mutantReads++; void arr[i]; }
  }
  assert.ok(counter.reads < mutantReads, 'live scan undercuts the full-scan mutant');
});

test('roster enumeration covers the whole list when nobody is fighting', () => {
  const h = boot();
  const calm = (id) => ({ id, alive: true, type: 'ship', team: 1, data: {} });
  const arr = [h.ship, calm(2), calm(3), calm(4)];
  const counter = { reads: 0 };
  h.state.entityList = countingList(arr, counter);
  tickOnce(h);
  assert.equal(h.requests.length, 1);
  assert.ok(counter.reads >= arr.length, 'no match means every index was judged');
});

test('roster sees late spawns, removals, and replacements on the next scan', () => {
  const h = boot();
  tickOnce(h);
  assert.equal(h.requests.length, 1, 'calm world fires');
  h.state.entityList.push({ id: 9, alive: true, type: 'ship', team: 0, data: { predationRole: 'raider' } });
  tickOnce(h);
  assert.equal(h.requests.length, 1, 'late-spawned raider blocks the next scan');
  h.state.entityList.splice(1, 1);
  tickOnce(h);
  assert.equal(h.requests.length, 2, 'removal unblocks');
  h.state.entityList.push(hostile(10, { combat: { targetId: 1 } }));
  tickOnce(h);
  assert.equal(h.requests.length, 2, 'replacement locker blocks again');
});

test('scan cadence: six-second gate holds, then the next tick scans', () => {
  const h = boot();
  tickLivedVignettes(h.runtime);
  assert.equal(h.requests.length, 1);
  assert.equal(h.runtime._livedScanAt, 506);
  h.state.encounterDirector.stats = {};
  tickLivedVignettes(h.runtime);
  assert.equal(h.requests.length, 1, 'inside the gate the tick is a no-op');
  assert.equal(h.runtime._livedScanAt, 506, 'deadline does not slide');
  h.state.simTime = 506;
  tickLivedVignettes(h.runtime);
  assert.equal(h.requests.length, 2, 'at the deadline the scan runs again');
});

test('zone filter and once-ever stamps: stamp 0 consumes, clearing restores', () => {
  const rotationIds = Object.values(ENCOUNTERS)
    .filter((enc) => enc.livedRotation === true).map((enc) => enc.id);
  assert.ok(rotationIds.length > 0);
  const h = boot();
  h.runtime._livedScanAt = null;
  h.state.encounterDirector.stats = {
    livedSeen: Object.fromEntries(rotationIds.map((id) => [id, 0])),
  };
  tickLivedVignettes(h.runtime);
  assert.equal(h.requests.length, 0, 'a stamp of exactly 0 still means consumed');
  delete h.state.encounterDirector.stats.livedSeen;
  h.runtime._livedScanAt = null;
  tickLivedVignettes(h.runtime);
  assert.equal(h.requests.length, 1, 'clearing the stamps makes the pool eligible again');
  assert.equal(h.requests[0].zoneType, 'derelict_field');
  const shape = Object.values(ENCOUNTERS).find((enc) => enc.id === h.requests[0].shapeId);
  assert.ok(shape, 'fired shape is in the catalog');
  assert.ok(shape.zoneTypes.includes('derelict_field'), 'fired shape admits this zone type');
});

test('screening bounds hold (catalog pools stay tiny; growth reopens R116)', () => {
  const all = Object.values(ENCOUNTERS);
  assert.ok(all.length > 0 && all.length <= 1000, `catalog size ${all.length}`);
  const rotation = all.filter((enc) => enc.livedRotation === true);
  assert.ok(rotation.length <= 64, `curated rotation pool ${rotation.length}`);
  const maxZones = Math.max(...all.map((enc) => (enc.zoneTypes || []).length));
  assert.ok(maxZones <= 32, `longest zoneTypes ${maxZones}`);
  const maxSectors = Math.max(...all.map((enc) => (Array.isArray(enc.sectorIds) ? enc.sectorIds.length : 0)));
  assert.ok(maxSectors <= 64, `longest sectorIds ${maxSectors}`);
  const maxSituations = Math.max(...Object.values(LIVED_SECTOR_OVERLAYS).map((o) => o.situations.length));
  assert.ok(maxSituations <= 8, `longest overlay situations ${maxSituations}`);
});

// --- pickLivedVignette: exact winner/stream equivalence against the reference copy ---
const dupRef = { id: 'dup', shape: { situation: 'trade' } };
const sameA = { id: 'same', shape: { situation: 'hunt' }, tag: 'a' };
const sameB = { id: 'same', shape: { situation: 'trade' }, tag: 'b' };
const PICK_SETS = [
  [
    { id: 'authored_trade', shape: { situation: 'trade' } },
    { id: 'authored_anomaly', shape: { situation: 'anomaly' } },
    { id: 'lived_toll', shape: { situation: 'toll' } },
  ],
  [
    { id: 'scene_a_ambient', ambientScene: true, sectorIds: ['s1', 's2'], shape: { situation: 'hunt' } },
    { id: 'scene_b_ambient', ambientScene: true, sectorIds: ['s2'], shape: { situation: 'trade' } },
    { id: 'authored_x', shape: { situation: 'trade' } },
    { id: 'lived_y', shape: { situation: 'toll' } },
  ],
  [dupRef, dupRef, { id: 'other', shape: { situation: 'hunt' } }, sameB, sameA],
  [
    null,
    { id: 'no_shape' },
    { id: 'shape_null', shape: null },
    { id: 'amb_no_sector', ambientScene: true, shape: { situation: 'hunt' } },
    { id: 'plain', shape: { situation: 'claim' } },
  ],
];
const PICK_OVERLAYS = [
  null,
  { situations: [] },
  { situations: ['trade', 'toll'] },
  livedOverlayFor('sector_sker_haven'),
];

test('pick winners match the reference exactly (duplicates, ties, ambient, edges)', () => {
  let checked = 0;
  for (const candidates of PICK_SETS) {
    for (const overlay of PICK_OVERLAYS) {
      for (const seed of [0, 1, 2, 3, 47, 913, 1234]) {
        for (const sectorId of ['s1', 's2', 'sector_sker_haven', 'nowhere']) {
          for (const zoneKey of ['trade_lane', 'outlaw-zone']) {
            for (const day of [0, 2]) {
              for (const now of [0, 600, 1217, 3600]) {
                for (const ambientLastAt of [{}, { scene_a_ambient: now - 1200 }, { scene_a_ambient: now - 1199 }]) {
                  const args = { candidates, overlay, seed, sectorId, zoneKey, day, now, ambientLastAt };
                  assert.strictEqual(pickLivedVignette(args), referencePick(args));
                  checked++;
                }
              }
            }
          }
        }
      }
    }
  }
  assert.ok(checked > 1000, `sweep density ${checked}`);
});

test('pick rejects empty and non-array candidate lists identically', () => {
  for (const candidates of [[], null, undefined, 'nope', 42]) {
    const args = { candidates, overlay: null, seed: 1, sectorId: 's1', zoneKey: 'z', day: 0 };
    assert.strictEqual(pickLivedVignette(args), null);
    assert.strictEqual(referencePick(args), null);
  }
});

test('preferred∩pool intersection wins; the preferred-only mutant picks differently', () => {
  const authoredTrade = { id: 'authored_trade', shape: { situation: 'trade' } };
  const authoredHunt = { id: 'authored_hunt', shape: { situation: 'hunt' } };
  const livedToll = { id: 'lived_toll', shape: { situation: 'toll' } };
  const overlay = { situations: ['trade', 'toll'] };
  // bucket%5!==0 (pool=authored), bucket%3!==0 (preferred branch), bucket%2===1 (mutant lands on livedToll)
  const seed = Array.from({ length: 10000 }, (_, i) => i).find((s) => {
    const b = hash32(s, 's1', 'trade_lane', 2, 'lived-vignette');
    return b % 5 !== 0 && b % 3 !== 0 && b % 2 === 1;
  });
  assert.notEqual(seed, undefined);
  const bucket = hash32(seed, 's1', 'trade_lane', 2, 'lived-vignette');
  const preferredSorted = [authoredTrade, livedToll]; // ordered by id, both situations match
  assert.equal(preferredSorted[bucket % preferredSorted.length].id, 'lived_toll', 'mutant trace setup');
  const pick = pickLivedVignette({
    candidates: [authoredTrade, authoredHunt, livedToll], overlay, seed,
    sectorId: 's1', zoneKey: 'trade_lane', day: 2, now: 0,
  });
  assert.equal(pick.id, 'authored_trade', 'intersection with the authored pool decides');
});

test('empty intersection falls back to the full preferred list', () => {
  const livedTrade = { id: 'lived_trade', shape: { situation: 'trade' } };
  const authoredHunt = { id: 'authored_hunt', shape: { situation: 'hunt' } };
  const seed = Array.from({ length: 10000 }, (_, i) => i).find((s) => {
    const b = hash32(s, 's1', 'trade_lane', 2, 'lived-vignette');
    return b % 5 !== 0 && b % 3 !== 0;
  });
  assert.notEqual(seed, undefined);
  const pick = pickLivedVignette({
    candidates: [livedTrade, authoredHunt], overlay: { situations: ['trade'] }, seed,
    sectorId: 's1', zoneKey: 'trade_lane', day: 2, now: 0,
  });
  assert.equal(pick.id, 'lived_trade', 'no authored preferred: preferred itself is the choice pool');
});

test('ambient cooldown boundary is exact: 1200s eligible, 1199s not; sector must match', () => {
  const now = 2400;
  const day = Math.floor(now / 600);
  const amb = { id: 'scene_edge_ambient', ambientScene: true, sectorIds: ['s1'], shape: { situation: 'hunt' } };
  const ord = { id: 'authored_fallback', shape: { situation: 'trade' } };
  const seed = Array.from({ length: 10000 }, (_, i) => i).find(
    (s) => hash32(s, 's1', 'z', day, Math.floor(now / SCAN_S), 'lived-ambient') % 3 === 0,
  );
  assert.notEqual(seed, undefined);
  const base = { candidates: [ord, amb], seed, sectorId: 's1', zoneKey: 'z', day, now };
  assert.equal(pickLivedVignette(base).id, amb.id);
  assert.equal(pickLivedVignette({ ...base, ambientLastAt: { [amb.id]: now - 1200 } }).id, amb.id);
  assert.equal(pickLivedVignette({ ...base, ambientLastAt: { [amb.id]: now - 1199 } }).id, ord.id);
  assert.equal(pickLivedVignette({ ...base, sectorId: 's2' }).id, ord.id);
});

test('lookup seams fire once per candidate per decision (sectorIds, situations)', () => {
  const sA = countedArray(['s1', 's2']);
  const sB = countedArray(['s2']);
  const sOrd = countedArray(['s1']);
  const candidates = [
    { id: 'scene_a', ambientScene: true, sectorIds: sA.arr, shape: { situation: 'hunt' } },
    { id: 'scene_b', ambientScene: true, sectorIds: sB.arr, shape: { situation: 'trade' } },
    { id: 'authored_x', sectorIds: sOrd.arr, shape: { situation: 'trade' } },
  ];
  pickLivedVignette({ candidates, overlay: null, seed: 7, sectorId: 's1', zoneKey: 'z', day: 0, now: 0 });
  assert.equal(sA.calls(), 1, 'ambient sector lookup evaluated once');
  assert.equal(sB.calls(), 1, 'ambient sector lookup evaluated once');
  assert.equal(sOrd.calls(), 0, 'ordinary candidates never reach the ambient sector lookup');

  const sit = countedArray(['trade']);
  const ordinary = [
    { id: 'a1', shape: { situation: 'trade' } },
    { id: 'a2', shape: { situation: 'hunt' } },
    { id: 'lived_1', shape: { situation: 'trade' } },
    { id: 'a3' },
  ];
  pickLivedVignette({
    candidates: ordinary, overlay: { situations: sit.arr }, seed: 7,
    sectorId: 's1', zoneKey: 'z', day: 0, now: 0,
  });
  assert.equal(sit.calls(), ordinary.length, 'situation lookup evaluated once per ordered candidate');
});

test('pool intersection comparisons stay within the screened bound on a 32-pool (test-copy trace)', () => {
  const candidates = [];
  for (let i = 0; i < 16; i++) candidates.push({ id: `authored_${i}`, shape: { situation: 'trade' } });
  for (let i = 0; i < 16; i++) candidates.push({ id: `lived_${i}`, shape: { situation: 'trade' } });
  const seed = Array.from({ length: 10000 }, (_, i) => i).find(
    (s) => hash32(s, 's1', 'trade_lane', 2, 'lived-vignette') % 5 !== 0,
  );
  assert.notEqual(seed, undefined);
  const args = {
    candidates, overlay: { situations: ['trade'] }, seed,
    sectorId: 's1', zoneKey: 'trade_lane', day: 2, now: 0,
  };
  const live = pickLivedVignette(args);
  // Instrumented copy of the intersection step: count element comparisons pool.includes would make.
  const ordered = candidates.slice().sort((a, b) => a.id.localeCompare(b.id));
  const pool = ordered.filter((enc) => !String(enc.id).startsWith('lived_'));
  const preferred = ordered.filter(() => true);
  let comparisons = 0;
  const preferredPool = preferred.filter((enc) => {
    for (const p of pool) { comparisons++; if (p === enc) return true; }
    return false;
  });
  const bucket = hash32(seed, 's1', 'trade_lane', 2, 'lived-vignette');
  const tracedWinner = (bucket % 3) !== 0 && preferredPool.length
    ? preferredPool[bucket % preferredPool.length]
    : pool[bucket % pool.length] || null;
  assert.strictEqual(live, tracedWinner, 'live winner equals the traced copy');
  assert.ok(comparisons > 0 && comparisons <= preferred.length * pool.length,
    `intersection comparisons ${comparisons} within ${preferred.length * pool.length}`);
});

test('pick does not mutate the candidate list or encounter records', () => {
  const candidates = PICK_SETS[1].slice();
  const orderBefore = candidates.map((enc) => enc.id);
  const keysBefore = candidates.map((enc) => Object.keys(enc).sort().join(','));
  pickLivedVignette({
    candidates, overlay: { situations: ['trade'] }, seed: 47,
    sectorId: 's1', zoneKey: 'trade_lane', day: 2, now: 600,
  });
  assert.deepEqual(candidates.map((enc) => enc.id), orderBefore);
  assert.deepEqual(candidates.map((enc) => Object.keys(enc).sort().join(',')), keysBefore);
});
