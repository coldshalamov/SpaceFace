// X02 — spawn placement batch and spatial candidates. Live route traced end to end:
//   formation/regrowth placement (world.js loops) → findClearSpawnPoint probes →
//   spawnPointIsClear clearance queries → step spatial grid.
// Before X02 every probe re-enumerated the full obstacle roster (typed lanes plus a
// scan of every physics body, bolts included) and rebuilt the ignore predicate.
// After: one roster snapshot per state, reused only while the entity index's own
// membership latch (global version + solid lane versions + collides epoch) is
// unchanged. Movement between probes is still read live per probe; a spawn, removal
// or same-id respawn between probes bumps the latch and forces re-enumeration —
// a stale-roster mutant fails the spawn/respawn tests below. Formation clustering
// replaces its O(n^2) pair scan with a maxGap grid over the copied body records;
// the single-linkage partition is unchanged (hand cases + test-side oracle below).
// All expectations are derived from the geometry by hand, not from the new code.
import assert from 'node:assert/strict';
import test from 'node:test';

import { buildStepSpatialQuery, queryCollidableCenters } from '../src/core/spatialQuery.js';
import { createSimulation } from '../src/core/sim.js';
import { ensurePhysicsBodySpec } from '../src/core/physicsAuthority.js';
import {
  findClearSpawnPoint, spawnClearanceRadius, spawnPointIsClear,
} from '../src/systems/spawnClearance.js';
import { buildAsteroidFormations, linkDistance } from '../src/systems/asteroidFormationModel.js';

// ---------- hand geometry: clearance for radius 10 is 2*10+40 = 60 ----------

function row(id, x, z, radius = 20, type = 'asteroid') {
  return { id, type, alive: true, collides: true, pos: { x, z }, vel: { x: 0, z: 0 }, radius, data: {} };
}
function fallbackState(rows) {
  const entities = new Map(rows.map((r) => [r.id, r]));
  return { entities, entityList: rows.slice(), world: { asteroidField: { rocks: [] } }, rng: () => 0.5, simTime: 0 };
}

test('clearance boundary: exactly touching reach is clear, 1 WU inside blocks (incl. negative coords)', () => {
  assert.equal(spawnClearanceRadius(10), 60);
  // Blocker radius 20 at origin: blocked iff distance < 60 + 20 = 80 (stationary both).
  const s = fallbackState([row(1, 0, 0)]);
  assert.equal(spawnPointIsClear(s, { x: 80, z: 0, radius: 10 }), true, 'distance exactly 80: touching reach clears');
  assert.equal(spawnPointIsClear(s, { x: 79, z: 0, radius: 10 }), false, 'distance 79 < 80 blocks');
  const neg = fallbackState([row(2, -1000, -1000)]);
  assert.equal(spawnPointIsClear(neg, { x: -920, z: -1000, radius: 10 }), true, 'negative coords: distance exactly 80 clears');
  assert.equal(spawnPointIsClear(neg, { x: -921, z: -1000, radius: 10 }), false, 'negative coords: distance 79 blocks');
});

test('shared ring walk: hand-derived seat, exact boundary admission, one rng draw per retry', () => {
  // Blocker r20 at origin blocks attempt 0. Ring steps for clearance 60 grow by 4 per
  // candidate (band 1): attempts 1..6 sit at distance 60,64,68,72,76,80 along bearing
  // rng()=0.25 -> PI/2 (due +z). Distance 80 touches reach exactly and clears.
  const s = fallbackState([row(1, 0, 0)]);
  let draws = 0;
  const seat = findClearSpawnPoint(s, {
    x: 0, z: 0, radius: 10, vel: { x: 0, z: 0 }, attempts: 12,
    rng: () => { draws++; return 0.25; },
  });
  assert.ok(seat, 'ring walk found the boundary seat');
  assert.equal(seat.attempt, 6, 'attempts at distance 60..76 block, 80 clears');
  assert.equal(seat.z, 80);
  assert.ok(Math.abs(seat.x) < 1e-9, `bearing PI/2 leaves x ~ 0, got ${seat.x}`);
  assert.equal(draws, 6, 'exactly one rng draw per retry, none for attempt 0');
});

test('movement and immediate removal between probes are seen live (fallback roster)', () => {
  // Blocker ship r12 at (50,0): reach = 60 + 12 = 72 > 50 blocks the origin.
  const mover = row(9, 50, 0, 12, 'ship');
  const s1 = fallbackState([mover]);
  const moved = findClearSpawnPoint(s1, {
    x: 0, z: 0, radius: 10, attempts: 4, rng: () => 0,
    candidateAt: (a) => { if (a === 1) { mover.pos.x = 500; } return { x: 0, z: 0 }; },
  });
  assert.deepEqual(moved, { x: 0, z: 0, attempt: 1 }, 'body moved away between probes frees attempt 1');

  const doomed = row(10, 50, 0, 12, 'ship');
  const s2 = fallbackState([doomed]);
  const freed = findClearSpawnPoint(s2, {
    x: 0, z: 0, radius: 10, attempts: 4, rng: () => 0,
    candidateAt: (a) => { if (a === 1) doomed.alive = false; return { x: 0, z: 0 }; },
  });
  assert.deepEqual(freed, { x: 0, z: 0, attempt: 1 }, 'body removed between probes frees attempt 1');
});

test('blocked then drawn fallback: exhausted walk returns null and keeps drawing once per attempt', () => {
  const s = fallbackState([row(1, 0, 0, 600)]);
  let draws = 0;
  const seat = findClearSpawnPoint(s, {
    x: 0, z: 0, radius: 10, attempts: 4,
    rng: () => { draws++; return 0; },
  });
  assert.equal(seat, null, 'a 600-radius blocker refuses every ring candidate');
  assert.equal(draws, 3, 'retries at attempts 1..3 drew once each');
});

// ---------- fresh-index route: snapshot reuse proven by visit counting ----------

test('fresh index: a 12-probe blocked batch enumerates the physics roster once, not twelve times', () => {
  const sim = createSimulation({ seed: 42 });
  try {
    sim.spawn({ type: 'asteroid', pos: { x: 0, z: 0 }, radius: 600, data: {} });
    sim.spawn({ type: 'ship', pos: { x: 5000, z: 5000 }, radius: 12, data: {} });
    sim.spawn({ type: 'asteroid', pos: { x: -5000, z: 0 }, radius: 20, data: {} });
    sim.step();
    const index = sim.state.entityIndex;
    const real = index.physicsBodies;
    assert.ok(real.length >= 3, 'fixture bodies joined the physics roster');
    let reads = 0;
    const counting = new Proxy(real, {
      get(t, p, r) { if (typeof p === 'string' && /^(0|[1-9]\d*)$/.test(p)) reads++; return Reflect.get(t, p, r); },
    });
    const batch = () => findClearSpawnPoint(sim.state, {
      x: 0, z: 0, radius: 10, vel: { x: 0, z: 0 }, attempts: 12,
      rng: () => 0, candidateAt: () => ({ x: 0, z: 0 }),
    });
    index.physicsBodies = counting;
    try {
      assert.equal(batch(), null, 'the 600-radius blocker refuses all twelve probes');
      // Per-probe enumeration (the old route) reads every roster index per probe:
      // 12 batches x real.length reads. One snapshot reads each index once.
      assert.ok(reads <= real.length, `one enumeration for 12 probes: ${reads} reads vs roster ${real.length}`);
      const afterFirst = reads;
      assert.equal(batch(), null);
      assert.equal(reads, afterFirst, 'unchanged membership latch: second batch enumerates zero times');
    } finally { index.physicsBodies = real; }
  } finally { sim.dispose(); }
});

test('fresh index: movement, spawn, removal and same-id respawn between probes defeat a stale roster', () => {
  // (a) Movement: blocker teleports away inside candidateAt(1); live pose reads admit attempt 1.
  {
    const sim = createSimulation({ seed: 7 });
    try {
      const blocker = sim.spawn({ type: 'ship', pos: { x: 50, z: 0 }, radius: 12, data: {} });
      sim.step();
      const seat = findClearSpawnPoint(sim.state, {
        x: 0, z: 0, radius: 10, attempts: 4, rng: () => 0,
        candidateAt: (a) => { if (a === 1) { blocker.pos.x = 9000; blocker.pos.z = 9000; } return { x: 0, z: 0 }; },
      });
      assert.deepEqual(seat, { x: 0, z: 0, attempt: 1 });
    } finally { sim.dispose(); }
  }
  // (b) Spawn between probes: a stale roster admits attempt 1 at the origin; the latch
  //     rebuild blocks it until the spawned body dies at attempt 2.
  {
    const sim = createSimulation({ seed: 8 });
    try {
      const blocker = sim.spawn({ type: 'ship', pos: { x: 50, z: 0 }, radius: 12, data: {} });
      sim.step();
      let spawned = null;
      const seat = findClearSpawnPoint(sim.state, {
        x: 0, z: 0, radius: 10, attempts: 5, rng: () => 0,
        candidateAt: (a) => {
          if (a === 1) { blocker.pos.x = 9000; blocker.pos.z = 9000; spawned = sim.spawn({ type: 'ship', pos: { x: 0, z: 0 }, radius: 12, data: {} }); return { x: 0, z: 0 }; }
          if (a === 2 && spawned) spawned.alive = false;
          return { x: 0, z: 0 };
        },
      });
      assert.deepEqual(seat, { x: 0, z: 0, attempt: 2 }, 'spawned blocker must be seen at attempt 1');
    } finally { sim.dispose(); }
  }
  // (c) Immediate removal through the core helper between probes frees the point.
  {
    const sim = createSimulation({ seed: 9 });
    try {
      const blocker = sim.spawn({ type: 'ship', pos: { x: 50, z: 0 }, radius: 12, data: {} });
      sim.step();
      const seat = findClearSpawnPoint(sim.state, {
        x: 0, z: 0, radius: 10, attempts: 4, rng: () => 0,
        candidateAt: (a) => { if (a === 1) sim.helpers.removeEntity(blocker.id, { immediate: true }); return { x: 0, z: 0 }; },
      });
      assert.deepEqual(seat, { x: 0, z: 0, attempt: 1 });
    } finally { sim.dispose(); }
  }
  // (d) Same-id respawn: core recycles the freed id for the new blocker at the origin.
  //     The roster must name the new object, not the retired one.
  {
    const sim = createSimulation({ seed: 10 });
    try {
      const blocker = sim.spawn({ type: 'ship', pos: { x: 50, z: 0 }, radius: 12, data: {} });
      const oldId = blocker.id;
      sim.step();
      let respawned = null;
      const seat = findClearSpawnPoint(sim.state, {
        x: 0, z: 0, radius: 10, attempts: 5, rng: () => 0,
        candidateAt: (a) => {
          if (a === 1) { sim.helpers.removeEntity(oldId, { immediate: true }); respawned = sim.spawn({ type: 'ship', pos: { x: 0, z: 0 }, radius: 12, data: {} }); return { x: 0, z: 0 }; }
          if (a === 2 && respawned) respawned.alive = false;
          return { x: 0, z: 0 };
        },
      });
      assert.equal(respawned.id, oldId, 'fixture premise: core recycled the freed id');
      assert.deepEqual(seat, { x: 0, z: 0, attempt: 2 }, 'respawned same-id blocker seen at attempt 1');
    } finally { sim.dispose(); }
  }
});

test('fresh index: a spec minted after enumeration blocks the next probe under the same latch (spec-join)', () => {
  // A non-SOLID body in the physics lane whose authored spec is not yet a
  // placement obstacle: a fresh enumeration agrees the origin is clear. The
  // physics sync then mints a schemaVersion-1 spec (ensurePhysicsBodySpec)
  // writing no index counter, so the latch is unchanged and the cached roster
  // is reused — the minted body must still block probe 2.
  const sim = createSimulation({ seed: 11 });
  try {
    const body = sim.spawn({ type: 'container', pos: { x: 50, z: 0 }, radius: 12, data: {} });
    sim.step();
    body.alive = true;
    body.collides = true;
    body.vel = { x: 0, z: 0 };
    body.pos.x = 50;
    body.pos.z = 0;
    body.physicsBody = { radius: 12, material: 'rock' };
    assert.ok(sim.state.entityIndex.physicsBodies.includes(body), 'fixture premise: body sits in the physics lane');
    assert.notEqual(body.physicsBody.schemaVersion, 1, 'fixture premise: authored spec is not placement-grade');
    assert.equal(spawnPointIsClear(sim.state, { x: 0, z: 0, radius: 10 }), true, 'probe 1 caches the roster; the authored spec does not block');
    const minted = ensurePhysicsBodySpec(body);
    assert.equal(minted && minted.schemaVersion, 1, 'fixture premise: mint produced a schemaVersion-1 spec');
    assert.notEqual(minted && minted.material, 'massline_sensor', 'fixture premise: minted spec is not a massline sensor');
    assert.equal(spawnPointIsClear(sim.state, { x: 0, z: 0, radius: 10 }), false, 'probe 2 under the same latch must block on the minted body');
  } finally { sim.dispose(); }
});

test('fresh index: a typed-lane body dead at enumeration blocks after a bump-free revive', () => {
  // The typed gather skips alive === false bodies, and revive writes bump no
  // latch counter. The membership roster keeps the dead lane member, so the
  // revived body blocks probe 2 even though the latch never moved.
  const sim = createSimulation({ seed: 12 });
  try {
    const blocker = sim.spawn({ type: 'ship', pos: { x: 50, z: 0 }, radius: 12, data: {} });
    sim.step();
    blocker.vel = { x: 0, z: 0 };
    blocker.alive = false;
    assert.ok(sim.state.entityIndex.byType.get('ship').has(blocker), 'fixture premise: dead body is still a lane member');
    assert.equal(spawnPointIsClear(sim.state, { x: 0, z: 0, radius: 10 }), true, 'probe 1 caches the roster; the dead body does not block');
    blocker.alive = true;
    assert.equal(spawnPointIsClear(sim.state, { x: 0, z: 0, radius: 10 }), false, 'probe 2 under the same latch must block on the revived body');
  } finally { sim.dispose(); }
});

// ---------- step grid: hand-derived centre candidates ----------
// Live equivalent of the retired SpatialHash block: buildStepSpatialQuery
// republishes the roster (the rebuildLayers analogue) and
// queryCollidableCenters is an exact centre-distance filter emitted in
// ascending id order. Distances from (10,10): a=0, b=c=60 exactly,
// d=sqrt(54^2+54^2)~76.4 — so 59 excludes b/c, 60 admits them at exact
// touch, and 77 first admits d. The deleted class's cell-bucket footprint
// inclusion and dynamic-first rectangle-walk order have no live analogue
// and are not carried over.

test('step candidates use live centers in id order across movement, removal and same-id replacement', () => {
  const body = (id, x, z, radius = 4) => ({ id, type: 'asteroid', pos: { x, z }, radius, alive: true, collides: true });
  const a = body(1, 10, 10), b = body(2, 70, 10), c = body(3, 10, 70), d = body(4, 64, 64, 40);
  const state = { tick: 0 };
  function publish(...roster) {
    state.tick++;
    state.entityList = roster;
    state.entities = new Map(roster.map((e) => [e.id, e]));
    buildStepSpatialQuery(state);
  }
  const near = (radius) => queryCollidableCenters(state, { x: 10, z: 10 }, radius, []);
  publish(a, b, c, d);
  assert.deepEqual(near(59), [a]);
  assert.deepEqual(near(60), [a, b, c]);
  assert.deepEqual(near(77), [a, b, c, d]);
  // Movement: a teleports out of range; the next publish re-bins live poses.
  a.pos.x = 500;
  publish(a, b, c, d);
  assert.deepEqual(near(77), [b, c, d]);
  // Removal + same-id replacement: only b and the new id-4 object publish;
  // the retired objects (a, c and the old d) must not leak through.
  const replacement = body(4, 64, 64, 40);
  publish(b, replacement);
  const after = near(77);
  assert.deepEqual(after, [b, replacement]);
  assert.equal(after[1], replacement);
});

// ---------- formation clustering: hand cases + independent oracle ----------

function rock(id, x, z, radius = 10) {
  return { id, pos: { x, z }, radius, data: { typeId: 'ast_common_rock', yieldU: 1 } };
}
function memberSets(model) {
  return model.formations.map((f) => f.memberIds.slice().sort().join(',')).sort();
}
function oracleSets(bodies) {
  // Independent single-linkage partition from the spec formula (test-side full scan).
  const parent = bodies.map((_, i) => i);
  const find = (i) => { while (parent[i] !== i) { parent[i] = parent[parent[i]]; i = parent[i]; } return i; };
  for (let i = 0; i < bodies.length; i++) {
    for (let j = i + 1; j < bodies.length; j++) {
      const a = bodies[i], b = bodies[j];
      const dx = a.pos.x - b.pos.x, dz = a.pos.z - b.pos.z;
      if (Math.sqrt(dx * dx + dz * dz) <= linkDistance(a.radius, b.radius)) parent[find(j)] = find(i);
    }
  }
  const groups = new Map();
  bodies.forEach((b, i) => { const r = find(i); if (!groups.has(r)) groups.set(r, []); groups.get(r).push(b.id); });
  return [...groups.values()].map((g) => g.sort().join(',')).sort();
}

test('formation links: exact-touch links, 1 WU past breaks, cap and negative chain across cells', () => {
  // r10 + r10: link = 90 + 20*2.4 = 138 exactly. r100 + r100: 90 + 480 = 570, capped 460.
  assert.equal(linkDistance(10, 10), 138);
  assert.equal(linkDistance(100, 100), 460);
  assert.equal(buildAsteroidFormations([rock('a', 0, 0), rock('b', 138, 0)], { seed: 1 }).formations.length, 1, 'distance == link connects');
  assert.equal(buildAsteroidFormations([rock('a', 0, 0), rock('b', 139, 0)], { seed: 1 }).formations.length, 2, 'distance == link+1 separates');
  assert.equal(buildAsteroidFormations([rock('a', 0, 0, 100), rock('b', 460, 0, 100)], { seed: 1 }).formations.length, 1, 'distance == cap connects');
  assert.equal(buildAsteroidFormations([rock('a', 0, 0, 100), rock('b', 461, 0, 100)], { seed: 1 }).formations.length, 2, 'distance == cap+1 separates');
  // Negative coordinates, chain linked only through the middle body, straddling the
  // x=-460/0 grid boundary: A(-10) cell -1, B(128) and C(266) cell 0; A-C is 276 > 138.
  const chain = buildAsteroidFormations([rock('a', -10, -5000), rock('b', 128, -5000), rock('c', 266, -5000)], { seed: 1 });
  assert.equal(chain.formations.length, 1);
  assert.equal(chain.formations[0].count, 3);
});

test('formation partition equals the independent full-scan oracle on a seeded mixed field', () => {
  let s = 20261219 >>> 0;
  const next = () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
  const bodies = [];
  for (let i = 0; i < 160; i++) {
    bodies.push(rock(`b${i}`, Math.floor(next() * 8000) - 4000, Math.floor(next() * 8000) - 4000, 4 + Math.floor(next() * 90)));
  }
  // Planted exact-boundary pairs inside the random field.
  bodies.push(rock('edge1', -4000, 4000), rock('edge2', -4000 + 138, 4000));
  const model = buildAsteroidFormations(bodies, { seed: 5 });
  assert.deepEqual(memberSets(model), oracleSets(bodies), 'grid partition must equal the full-scan partition');
  assert.equal(model.bodyCount, bodies.length);
});
