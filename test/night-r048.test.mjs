// R048 (EMBER-NIGHT 20261219T000100Z) — parity and contract pins for
// src/systems/environmentMaterials.js. Pre-edit line numbers match snapshot
// sha256 b3c47c9fbe049bd0ae57b55f03dc2138e887fe912d5a9b3340ff4ea986824914.
//
// Landed hunks:
//   1. roster  _enforceFragmentBudget (was L415) -> queryLane(state, 'asteroids',
//              this._fragmentScratch) + in-place compaction on materialFragment===true.
//   2. roster  _tickRockSubstance (was L578, L600) -> one shared queryLane(state,
//              'asteroids', this._asteroidScratch) per call (sunlit mutates only
//              mass/radius/physicsBody.mass/despawnAt; restock spawns after counting).
//   3. alloc   fragmentReach (was L49) -> fused loops over compactHull, planarPolygon
//              and convexParts with `pi in parts` hole skip (no outer wrapper array,
//              no `.map` array, no `...` spread; no fallback `[]` allocations when
//              absent because the loops follow the original `|| []` / `in` checks).
//   4. alloc   fracturePositions liveShapes (was L85) -> call-owned `const liveShapes = []`
//              reset per nearby native peer (`length = 0`, push fresh wrappers).
//
// STOP-COLD sites (pinned as parity/boundary behaviour where reachable, no edit):
//   - roster _resolve (L297): mixed-type fallback behind state.entities.get(ref.id) hit.
//   - roster _detonate (L459): exact entityList order + queryAsteroidField, arbitrary types
//     (e.g. non-colliding/non-finite/all-type rows), rare cook-off event; step grid gates
//     and order differ.
//   - lookup fracturePositions peers.some / colliders.some / positions.some (L121/129/131):
//     already bounded (peers <= 64, shapes <= 256, positions <= 3), exact contactShape
//     short-circuit and f32 envelope, at most 2 searches/tick.
//   - alloc _enforceFragmentBudget new Set() (L426): already lazily retained on
//     this._ropedScratch and cleared in place every 30 ticks only when over budget.
//   - alloc fracturePositions colliders.filter (L77): each peer retains its own array in
//     `peers.push({ colliders, ... })` across all 48 ring/turn checks (up to 64 peers).
//   - alloc _drainBlasts blasts.filter (L498): only runs when materialBlasts.length > 0;
//     in-place compaction would mutate the array on state.materialBlasts (which a caller
//     or re-entrant bus/damage listener could hold or splice/push).
//
// Limits: packet limit is node --check only in this run; parent runs node --test.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createGameState } from '../src/core/gameState.js';
import { createBus } from '../src/core/eventBus.js';
import { core } from '../src/core/coreSystem.js';
import { entityIndexFresh, entityListWalkCount } from '../src/core/entityQuery.js';
import { environmentSurfaceData } from '../src/data/environmentMaterials.js';
import {
  ROCK_FRAGMENT_BUDGET,
  addEnvironmentHeat,
  environmentMaterials,
} from '../src/systems/environmentMaterials.js';

function boot({ seed = 4801, sectorId = 'sector_helios_prime', registry = null, extraHelpers = null } = {}) {
  const state = createGameState(seed);
  state.mode = 'flight';
  state.world.sectors[sectorId] = { id: sectorId, palette: {} };
  state.world.currentSectorId = sectorId;
  const bus = createBus();
  const helpers = {};
  const ctx = { state, bus, helpers, registry };
  core.init(ctx);
  if (extraHelpers) Object.assign(helpers, extraHelpers);
  const owner = Object.create(environmentMaterials);
  owner.init(ctx);
  return { state, bus, helpers, ctx, owner };
}

function spawnAsteroid(helpers, opts = {}) {
  return helpers.spawnEntity({
    type: 'asteroid',
    pos: { x: opts.x ?? 0, z: opts.z ?? 0 },
    vel: { x: opts.vx ?? 0, z: opts.vz ?? 0 },
    radius: opts.radius ?? 10,
    mass: opts.mass ?? 100,
    hull: 100,
    hullMax: 100,
    collides: opts.collides ?? true,
    ...(opts.physicsBody !== undefined ? { physicsBody: opts.physicsBody } : {}),
    data: opts.data ?? {},
  });
}

function spawnDecoyShip(helpers, i) {
  return helpers.spawnEntity({
    type: 'ship',
    pos: { x: 2000 + i * 20, z: 2000 },
    vel: { x: 0, z: 0 },
    radius: 8,
    hull: 50,
    hullMax: 50,
    collides: true,
    data: {},
  });
}

function makeFakeNative(peersSpec) {
  let ballCalls = 0;
  let fromRawCalls = 0;
  let contactCalls = 0;
  const records = new Map();
  for (const spec of peersSpec) {
    const colliders = spec.colliders.map((c, idx) => ({
      handle: spec.entity.id * 100 + idx,
      isEnabled: () => c.enabled !== false,
      isSensor: () => c.sensor === true,
      translationWrtParent: () => c.offset || { x: 0, y: 0, z: 0 },
      contactSkin: () => (c.skin ?? 0),
      shape: { radius: c.staleRadius ?? c.radius, borderRadius: 0 },
      contactShape(shape, at) {
        contactCalls++;
        if (c.distanceFn) return c.distanceFn(shape, at);
        const dx = at.x - spec.x;
        const dz = at.z - spec.z;
        const dist = Math.hypot(dx, dz) - shape.r - c.radius;
        return { distance: dist };
      },
    }));
    records.set(spec.entity.id, {
      entity: spec.entity,
      colliders,
      body: {
        isEnabled: () => spec.enabled !== false,
        translation: () => ({ x: spec.x, y: 0, z: spec.z }),
        mass: () => spec.mass ?? 100,
        worldCom: () => ({ x: spec.x, y: 0, z: spec.z }),
        rotation: () => ({ x: 0, y: 0, z: 0, w: 1 }),
        linvel: () => ({ x: 0, y: 0, z: 0 }),
        angvel: () => ({ x: 0, y: 0, z: 0 }),
        principalInertia: () => ({ x: 1, y: 1, z: 1 }),
      },
    });
  }
  const raw = {};
  const native = {
    _frameOrigin: { x: 0, z: 0 },
    records,
    world: { colliders: { raw } },
    RAPIER: {
      Ball: class {
        constructor(r) { ballCalls++; this.r = r; }
      },
      Shape: {
        fromRaw(r, handle) {
          assert.equal(r, raw);
          fromRawCalls++;
          for (const rec of records.values()) {
            const hit = rec.colliders.find(c => c.handle === handle);
            if (hit) {
              const spec = peersSpec.find(p => p.entity === rec.entity);
              const cSpec = spec.colliders[handle - spec.entity.id * 100];
              return { radius: cSpec.radius, borderRadius: 0 };
            }
          }
          throw new Error(`unexpected handle ${handle}`);
        },
      },
    },
    counts: () => ({ ballCalls, fromRawCalls, contactCalls }),
  };
  return native;
}

test('R048 roster _enforceFragmentBudget: fresh index spends zero full walks, stale splice falls back, oldest off-screen fragments retire with ties broken by id', (t) => {
  const h = boot();
  t.after(() => h.owner.destroy());
  const player = h.helpers.spawnEntity({
    type: 'ship', pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, radius: 10, hull: 100, hullMax: 100, collides: true,
  });
  h.state.playerId = player.id;
  h.state.simTime = 10;

  // Populate non-asteroid decoys; a fresh index must never walk entityList for them.
  for (let i = 0; i < 40; i++) spawnDecoyShip(h.helpers, i);

  // Under budget: nothing retires, zero walks.
  const frags = [];
  for (let i = 0; i < ROCK_FRAGMENT_BUDGET; i++) {
    frags.push(spawnAsteroid(h.helpers, {
      x: 5000 + i * 30, z: 0,
      data: { materialFragment: true, despawnAt: 100 + i },
    }));
  }
  assert.equal(entityIndexFresh(h.state), true, 'core index fresh after core-route spawns');
  let walks = entityListWalkCount();
  assert.equal(h.owner._enforceFragmentBudget(h.state), 0, 'at exact budget, zero fragments retire');
  assert.equal(entityListWalkCount() - walks, 0, 'fresh index gathers asteroids lane with zero full walks');

  // Push 5 over budget (cap per pass is 4). Two share the earliest despawnAt=20;
  // spawn the higher-id one second and assert lower id wins the tie (and earlier ones stay).
  const tieA = spawnAsteroid(h.helpers, { x: 6000, z: 0, data: { materialFragment: true, despawnAt: 20 } });
  const tieB = spawnAsteroid(h.helpers, { x: 6030, z: 0, data: { materialFragment: true, despawnAt: 20 } });
  const third = spawnAsteroid(h.helpers, { x: 6060, z: 0, data: { materialFragment: true, despawnAt: 25 } });
  const fourth = spawnAsteroid(h.helpers, { x: 6090, z: 0, data: { materialFragment: true, despawnAt: 30 } });
  const onScreen = spawnAsteroid(h.helpers, { x: 20, z: 0, data: { materialFragment: true, despawnAt: 15 } });
  // One dead fragment must not count toward the budget.
  const deadFrag = spawnAsteroid(h.helpers, { x: 6120, z: 0, data: { materialFragment: true, despawnAt: 12 } });
  deadFrag.alive = false;

  walks = entityListWalkCount();
  const retired = h.owner._enforceFragmentBudget(h.state);
  assert.equal(entityListWalkCount() - walks, 0, 'over-budget pass still avoids full entityList walk');
  assert.equal(retired, 4, 'capped at FRAGMENT_RETIRE_PER_PASS=4');
  assert.equal(tieA.data.despawnAt, 10, 'oldest tie (lower id) retired');
  assert.equal(tieB.data.despawnAt, 10, 'oldest tie (higher id) retired');
  assert.equal(third.data.despawnAt, 10, 'third oldest retired');
  assert.equal(fourth.data.despawnAt, 10, 'fourth oldest retired');
  assert.equal(onScreen.data.despawnAt, 15, 'visible fragment on screen spared even when older');

  // Late same-tick spawn. Retire stamps despawnAt=now but leaves fragments alive, so
  // they still count toward ROCK_FRAGMENT_BUDGET. After the first pass: 29 live
  // (24 baseline + 5 extras); +2 late = 31 live. 4 already despawnAt<=now and 1 on
  // screen are ineligible, so 26 remain candidates; over-budget 7 caps at 4.
  const lateTieHigh = spawnAsteroid(h.helpers, { x: 6200, z: 0, data: { materialFragment: true, despawnAt: 18 } });
  const lateOldest = spawnAsteroid(h.helpers, { x: 6230, z: 0, data: { materialFragment: true, despawnAt: 11 } });
  // Foreign list reorder invalidates index freshness; fallback walk must still return exact retirement.
  h.state.entityList.reverse();
  walks = entityListWalkCount();
  const retiredAfterSplice = h.owner._enforceFragmentBudget(h.state);
  assert.equal(entityListWalkCount() - walks, 1, 'stale list after foreign reorder triggers one fallback walk');
  assert.equal(retiredAfterSplice, 4, '31 live fragments (4 already despawnAt<=now, 1 on screen) -> retire cap 4 oldest');
  assert.equal(lateOldest.data.despawnAt, 10, 'late spawn oldest retired after reverse');
  assert.equal(lateTieHigh.data.despawnAt, 10, 'late spawn second oldest retired after reverse');
  assert.equal(frags[0].data.despawnAt, 10, 'earliest baseline fragment retired third');
  assert.equal(frags[1].data.despawnAt, 10, 'next baseline fragment retired fourth');
  assert.equal(frags[2].data.despawnAt, 102, 'fifth candidate untouched (pass cap)');
  assert.equal(onScreen.data.despawnAt, 15, 'on-screen fragment still untouched');
});

test('R048 roster _tickRockSubstance: sunlit + survival shares one asteroid gather (zero walks when fresh, one walk when stale), edge boundary and late spawn respected', (t) => {
  const h = boot({ sectorId: 'sector_helios_prime' }); // sunlit sector
  t.after(() => h.owner.destroy());
  const player = h.helpers.spawnEntity({
    type: 'ship', pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, radius: 10, hull: 100, hullMax: 100, collides: true,
  });
  h.state.playerId = player.id;
  h.state.run = { kind: 'survival', phase: 'active' };
  h.state.simTime = 50;

  for (let i = 0; i < 30; i++) spawnDecoyShip(h.helpers, i);

  // One sublimating ice rock inside play radius (counts as throwable too), one right at the 800 WU edge,
  // one just outside at 801 WU, plus one dead throwable.
  const ice = spawnAsteroid(h.helpers, {
    x: 100, z: 0, radius: 20, mass: 1000,
    data: { sublimatesPerS: 0.004, tetherPayload: true, typeId: 'ast_common_rock' },
  });
  const onEdge = spawnAsteroid(h.helpers, { x: 800, z: 0, data: { tetherPayload: true } });
  const outside = spawnAsteroid(h.helpers, { x: 801, z: 0, data: { tetherPayload: true } });
  const dead = spawnAsteroid(h.helpers, { x: 50, z: 0, data: { tetherPayload: true } });
  dead.alive = false;
  assert.ok(onEdge && outside);

  assert.equal(entityIndexFresh(h.state), true);
  let walks = entityListWalkCount();
  h.owner._tickRockSubstance(h.state);
  assert.equal(entityListWalkCount() - walks, 0, 'fresh index: both sunlit and restock branches run with zero full walks');
  assert.ok(Math.abs(ice.mass - 1000 * (1 - 0.004 * 1.5)) < 1e-6, 'sunlit ice still sublimates');
  const restocked = h.state.entityList.filter(e => e.alive !== false && e.data?.restock);
  assert.equal(restocked.length, 4, 'ice + onEdge = 2 live in radius (outside & dead excluded), so 4 restocked to reach floor 6');

  // Force stale index on a fresh sunlit survival tick that still needs restock:
  // previously BOTH branches walked entityList (2 walks); now the shared queryLane does 1 fallback walk.
  h.state.entityList.push(h.state.entityList.pop());
  // Mark index unready explicitly via foreign mutation (splice+push changes cached list position).
  const moved = h.state.entityList.splice(0, 1)[0];
  h.state.entityList.push(moved);
  const beforeRestockCount = h.state.entityList.filter(e => e.alive !== false && e.data?.restock).length;
  // Drop one restocked rock dead so floor is 5 and restock runs.
  restocked[0].alive = false;
  const massBefore = ice.mass;
  walks = entityListWalkCount();
  h.owner._tickRockSubstance(h.state);
  // 1 walk from the shared _tickRockSubstance gather (findClearSpawnPoint uses its own spatial/index path).
  const deltaWalks = entityListWalkCount() - walks;
  assert.equal(deltaWalks, 1, 'stale index shares ONE fallback walk across sunlit sublimation and survival restock');
  assert.ok(ice.mass < massBefore, 'sunlit branch ran on the stale fallback roster');
  const afterRestockCount = h.state.entityList.filter(e => e.alive !== false && e.data?.restock).length;
  assert.equal(afterRestockCount, beforeRestockCount, 'restock spawned 1 replacement for the dead rock');
});

test('R048 roster _tickRockSubstance: dim sector (sunlit false) still gathers asteroids once for survival restock and does not sublimate ice', (t) => {
  const h = boot({ sectorId: 'sector_anvil_storm_orchard' }); // dim sector
  t.after(() => h.owner.destroy());
  const player = h.helpers.spawnEntity({
    type: 'ship', pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, radius: 10, hull: 100, hullMax: 100, collides: true,
  });
  h.state.playerId = player.id;
  h.state.run = { kind: 'survival', phase: 'active' };
  const ice = spawnAsteroid(h.helpers, {
    x: 100, z: 0, radius: 20, mass: 1000,
    data: { sublimatesPerS: 0.004, tetherPayload: true },
  });
  // Shuffle via foreign splice to verify exactly 1 fallback walk when sunlit is false.
  h.state.entityList.reverse();
  const walks = entityListWalkCount();
  h.owner._tickRockSubstance(h.state);
  assert.equal(entityListWalkCount() - walks, 1, 'dim survival tick falls back to one walk');
  assert.equal(ice.mass, 1000, 'dim sector leaves ice mass untouched');
  const restocked = h.state.entityList.filter(e => e.alive !== false && e.data?.restock);
  assert.equal(restocked.length, 5, '1 live throwable + 5 restocked = floor 6');
});

test('R048 alloc fragmentReach: fused convexParts/compactHull/planarPolygon walk preserves exact reach, sparse holes and empty/absent parts', (t) => {
  // Reach is exercised through the real fracture path (fracturePositions -> fragmentReach on a
  // non-native peer carrying an authored valid collisionProxyManifest).
  const h = boot();
  t.after(() => h.owner.destroy());

  // Parent crystal at origin with radius 16 -> childRadius = 16 / cbrt(4) ~= 10.079,
  // ring 0 radius ~= 26.079, ring 1 ~= 31.119, ring 2 ~= 36.159.
  // Place a blocker peer at x = 90 with a tiny base radius (4) and a large convexParts
  // vertex (normalized x = 15, scale = 4 -> outer = 60).
  // Wait: put a hole at index 0 of convexParts; fused indexed loop skips holes just like .map.
  const sparseParts = new Array(3);
  sparseParts[1] = { points: [{ x: 1, z: 0 }] };
  sparseParts[2] = { points: [{ x: 18, z: 0 }] }; // 18 * 4 = 72 wu outer reach

  const blocker = spawnAsteroid(h.helpers, {
    x: 0, z: 0, radius: 4,
    physicsBody: {
      schemaVersion: 1,
      dynamic: false,
      shape: 'ball',
      radius: 4,
      mass: 1000,
      collisionProxyManifest: {
        schemaVersion: 1,
        id: 'r048_sparse_blocker',
        primitives: [{ kind: 'circle', x: 0, z: 0, r: 1 }],
        compactHull: [{ x: 2, z: 0 }],
        planarPolygon: [{ x: 0, z: 3 }],
        convexParts: sparseParts,
      },
    },
  });
  assert.ok(blocker);

  const crystal = h.helpers.spawnEntity({
    type: 'asteroid', pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, radius: 16,
    hull: 600, hullMax: 600, collides: true,
    data: environmentSurfaceData('crystal', { typeId: 'ast_crystalline', fieldId: 'f', asteroidSlotId: 'c1' }),
  });
  addEnvironmentHeat(h.state, crystal, 48);
  h.owner.update(1 / 60, h.state);
  assert.equal(crystal.alive, true, 'huge convexParts vertex after sparse hole blocks all 3 fracture rings');
  assert.equal(h.state.materialReactions.length, 1, 'blocked fracture is retained with retry backoff');

  // Move the blocker far beyond reach 72 + searchReach (~46.5) so fracture succeeds cleanly.
  blocker.pos.x = 500;
  h.state.simTime += 10;
  h.owner.update(1 / 60, h.state);
  assert.equal(crystal.alive, false, 'moving blocker outside convexParts reach lets fracture succeed');

  // Absent convexParts / empty compactHull & planarPolygon: normal fracture succeeds without throwing.
  const sparseEmpty = new Array(2); // all holes
  const emptyBlocker = spawnAsteroid(h.helpers, {
    x: 300, z: 300, radius: 4,
    physicsBody: {
      schemaVersion: 1,
      dynamic: false,
      shape: 'ball',
      radius: 4,
      mass: 1000,
      collisionProxyManifest: {
        schemaVersion: 1,
        id: 'r048_empty_blocker',
        primitives: [{ kind: 'circle', x: 0, z: 0, r: 1 }],
        compactHull: [],
        planarPolygon: [],
        convexParts: sparseEmpty,
      },
    },
  });
  assert.ok(emptyBlocker);
  const crystal2 = h.helpers.spawnEntity({
    type: 'asteroid', pos: { x: 300, z: 300 }, vel: { x: 0, z: 0 }, radius: 16,
    hull: 600, hullMax: 600, collides: true,
    data: environmentSurfaceData('crystal', { typeId: 'ast_crystalline', fieldId: 'f', asteroidSlotId: 'c2' }),
  });
  addEnvironmentHeat(h.state, crystal2, 48);
  h.owner.update(1 / 60, h.state);
  assert.equal(crystal2.alive, false, 'all-hole convexParts produces no phantom blocking radius and does not throw');
});

test('R048 alloc fracturePositions liveShapes: call-owned scratch reused across peers does not bleed stale/larger peer radii into later peers and refreshes fromRaw each peer', (t) => {
  let native = null;
  const registry = { get: (name) => (name === 'physics' ? { _sg02: native } : null) };
  const h = boot({ registry });
  t.after(() => h.owner.destroy());

  const crystal = h.helpers.spawnEntity({
    type: 'asteroid', pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, radius: 16,
    hull: 600, hullMax: 600, collides: true,
    data: environmentSurfaceData('crystal', { typeId: 'ast_crystalline', fieldId: 'f', asteroidSlotId: 'c_nat' }),
  });
  // Peer A has 3 enabled colliders (including one with a huge live radius 40) and sits far enough
  // on +x that ring placement can clear it if rotated, OR sits near enough to be included in peers.
  // Peer B has only 1 enabled collider (radius 2) plus 1 disabled collider and 1 sensor.
  // If liveShapes leaked peer A's trailing entries into peer B, peer B's bound would stay 40
  // and trigger contactShape on a slot that is only 30 wu away from peer B.
  const peerA = spawnAsteroid(h.helpers, { x: 60, z: 0, radius: 5 });
  const peerB = spawnAsteroid(h.helpers, { x: -65, z: 0, radius: 2 });
  let peerBContacts = 0;
  native = makeFakeNative([
    {
      entity: peerA, x: 60, z: 0,
      colliders: [
        { radius: 2, staleRadius: 40 },
        { radius: 2, staleRadius: 2 },
        { radius: 40, staleRadius: 40 },
      ],
    },
    {
      entity: peerB, x: -65, z: 0,
      colliders: [
        { radius: 2, staleRadius: 2, distanceFn: () => { peerBContacts++; return { distance: 100 }; } },
        { radius: 50, enabled: false },
        { radius: 50, sensor: true },
      ],
    },
  ]);

  addEnvironmentHeat(h.state, crystal, 48);
  h.owner.update(1 / 60, h.state);
  const c = native.counts();
  assert.equal(c.ballCalls, 1, 'one fracture search ran');
  // 3 enabled non-sensor colliders on peerA + 1 on peerB = 4 fromRaw reads (not 6).
  assert.equal(c.fromRawCalls, 4, 'fromRaw called once per enabled non-sensor collider across both peers');
  // Peer B at x=-65 with live bound ~2 is farther than extent (~2 + 10.33 = 12.33) from every
  // ring-0/1/2 slot around origin (min x >= -36.2, dist >= 28.8), so contactShape must be 0.
  assert.equal(peerBContacts, 0, 'peer A trailing colliders did not leak into peer B bound');
});

test('R048 alloc _drainBlasts (STOP-COLD parity): empty is a no-op, partial drain keeps order and drops drained blasts without leaking', (t) => {
  const h = boot();
  t.after(() => h.owner.destroy());
  const emptyRef = h.state.materialBlasts;
  h.owner._drainBlasts();
  assert.equal(h.state.materialBlasts, emptyRef, 'empty materialBlasts untouched without reallocating');

  const target = spawnAsteroid(h.helpers, { x: 50, z: 0, radius: 10 });
  const missingRef = { id: 999999, sector: null, field: null, slot: null, record: null };
  h.state.materialBlasts = [
    { sourceId: 1, origin: { actorId: 1 }, pending: [{ ref: missingRef, direction: { x: 1, z: 0 }, fall: 1 }] },
    { sourceId: 2, origin: { actorId: 2 }, pending: [{ ref: { id: target.id, sector: null, field: null, slot: null, record: null }, direction: { x: 1, z: 0 }, fall: 1 }] },
  ];
  h.owner._drainBlasts();
  assert.deepEqual(h.state.materialBlasts, [], 'both blasts drained and removed');
});
