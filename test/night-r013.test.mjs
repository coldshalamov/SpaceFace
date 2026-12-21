// R013 (EMBER-NIGHT 20261219T000100Z) — census + parity pins for the
// coreSystem.js card sites: roster (collectDeathIndices L70-99,
// publishIndexed/spawnIndexed L533-560), lookup (spawnEntityBatch dup-id
// L572, storageCurrent keys.some L316), rank (collectDeathIndices sort
// L92, _removeEntitiesAtIndices [...Set].sort L942), alloc (capture
// Map/Set/Uint32Array L272-275, removeEntitiesFromIndex vacated Set
// L2415). Line refs are pre-hunk; the landed rank change is
// comment-only in the core (producer normalization lives in world.js).
//
// CENSUS (derived from live producers at the attack sites):
// Public entries exercised: helpers.spawnEntity / spawnGunBolt /
// spawnEntityBatch / stageEntitySpawn / removeEntity /
// removeEntitiesAtIndices (coreSystem.js:787 ctx.helpers assignment),
// core.lifetimeSweep (L1049, once per fixed step via
// authoritativeSimStep), and the exported
// prepareEntityPhysicsIndexPublication (L354).
//
// ROSTER — STOP-COLD. collectDeathIndices (called once per sweep,
// L1088) iterates the deaths Set (bound alive setters add on death,
// entity.js:326-327; size = deaths since the last sweep, typically a
// few, combat bursts tens) and the unbound Set (plain bolts, table
// overflow, foreign inserts; small), resolving each position in O(1)
// through the entityQuery column table (entityQuery.js:377-383, with
// an indexOf fallback only on foreign desync). It never scans
// entityList. publishIndexed (L533-548: map set, list push, spatial
// record, note hooks, lane append, source stamp, dirty mark,
// presentation record) is O(1) plus the lanes the entity's type
// actually joins, per spawn: single spawns via spawnIndexed (L557),
// gun bolts via spawnGunBolt every shot, batch bodies via L580. The
// reconcile before a spawn (L551/L565) is O(1) when the source stamp
// is synced (entityIndexFullySynced, L2446-2450) and a full rebuild
// only as foreign-desync recovery. No reduced published roster
// covers every eligible row: index lanes exclude dead-not-yet-swept
// bodies and unbound/plain rows by construction, eligibility here is
// identity-based (deaths/unbound membership, map occupancy, player
// exclusion), and spawns/kills mutate the list synchronously
// mid-tick (publish and spawned listeners observe the just-pushed
// row), so no immutable phase reduced list exists to substitute.
// Publish order is observable (list order = spawn order, map
// insertion order, per-body recordSpawn before batch settle/announce).
//
// LOOKUP spawnEntityBatch dup-id (L572) — STOP-COLD. Live callers are
// hullFracture admissions: tear-off count clamped 1-2
// (hullFracture.js:994), seam pair 2 (:892), cryo shatter ring 6
// (SHATTER_SHARD_COUNT, emergentPrimitives.js:220), rupture counts
// bounded by chipsFit and the 32-piece live cap (:39, :107,
// :1238), reactiveMatter children through the same reserve. So
// bodies.some costs at most ~15 comparisons on the ordinary route
// (496 at the unreachable cap-32 extreme), per kill, never per tick.
// Duplicates arise only from a corrupt duplicate freeIds entry:
// allocateEntityId (entity.js:157-178) pops recycled ids and checks
// the live map, but batch bodies are unpublished during construction,
// so a duplicated free id can be handed out twice — the some() guard
// is that corruption fence and must keep its exact winner (first
// body), throw point (after constructing the duplicate, before any
// publish/settle/announce) and release set. A Set per batch would
// allocate more than the scan it replaces at n=1-2.
//
// LOOKUP storageCurrent keys.some (L313-328) — STOP-COLD.
// plan.current() runs 3x per staged commit attempt, interleaved with
// the caller's preflight/commit callbacks (L616-618), and per
// anvil-orchard preflight/commit gate for retained physics plans
// (anvilOrchardNative.js:1812). Staged admissions are episodic:
// traffic handoff portions (<=3 per handoff,
// trafficCausalChainOps.js:175), machinery/orchard pods per harvest
// cycle, stormChase field bodies (~11 per encounter). The descriptor
// compare is the foreign-mutation fence between prepare and publish
// (custody suites pin lane/keyed-set/dirty seams). Reading descriptors
// cannot be counted through a Proxy seam: staged storage explicitly
// rejects proxy storage (L213), so the honest enumeration count is
// "unmeasurable without changing the behavior under test" — stated
// limit, no claim made from it.
//
// RANK collectDeathIndices sort (L92) — STOP-COLD. The descending
// order is fully observable: destroyed queue order, freeIds push
// order (hence future allocator pop order and recycled ids), and
// corpse order into removeEntitiesFromIndex. Kill order is
// alive-setter insertion order, uncorrelated with list position, so
// no prior sort exists to eliminate and every index is eventually
// consumed (no few-winners running selection is possible).
//
// RANK _removeEntitiesAtIndices [...Set].sort (L942) — LANDED
// producer-owned normalization (R013 reopened with R267). Indices
// are deduplicated/sorted exactly once, by the producer that owns
// their order: lifetimeSweep passes sortedUniqueDesc after
// collectDeathIndices sorted, and world._destroyEntitiesAtIndices
// (night-r267) normalizes on a copy when its input is not already
// strictly descending unique, then passes the flag. The core's
// speculative guess-scan is removed: the trusted fast path is used
// only under the flag, and every general caller (lootShards cap,
// asteroidField demote, direct helper calls) keeps the defensive
// Set+sort on a copy, never mutating the caller's array. Swap-pop
// order, destroyed order and free-id push order are unchanged.
//
// ALLOC capture (L272-275) — STOP-COLD. prepareStagedPublication
// plans are retained transfer boundaries, not call scratch: staged
// commit holds its plan across user preflight/commit callbacks
// (L614-621), and anvilOrchardNative retains its physics plan from
// prepare (L1871) through native removal/preflight gates to publish
// (L1902). Simultaneous nested plans are live: environmentalMachinery
// stages a spawn (L463) whose commit wraps the orchard insertion
// holding the retained physics plan (L467-472). Copy plus pristine
// values are both load-bearing (the copy is mutated by capture
// recursion, classification and lane appends; values is the snapshot
// storageCurrent and the publish-action diff compare against), for
// maps, sets and the journal's Uint32Arrays alike. Any pool or shared
// scratch would corrupt a retained plan when a second prepare runs.
//
// ALLOC removeEntitiesFromIndex sets (L2236-2237, vacated L2415) —
// STOP-COLD. One call per batch removal (sweep L981, world/loot/
// asteroid helpers). The vacated Set is already lazily allocated only
// when a counted worldRecordId holder actually vacates its map slot,
// sized by distinct vacated ids (<= corpses), and the survivor rescan
// needs O(1) has(). A module scratch would be a global pool (barred)
// and would leak stale ids across calls; the populate -> shrink ->
// empty -> recycle -> re-enter pin below proves per-call freshness.
//
// Honest seams / limits: sort invocations are counted by temporarily
// wrapping Array.prototype.sort during one synchronous helper call
// and recording receivers (restored in finally). No internal
// comparison, descriptor-read or some() counts are claimed: there is
// no seam for them that does not perturb the code under test
// (storageCurrent rejects proxies; wrapping Set/Map would change
// allocator behavior). All parity claims below are through the live
// public entries listed above.

import assert from 'node:assert/strict';
import test from 'node:test';

import { SIM_DT, createSimulation } from '../src/core/sim.js';
import { prepareEntityPhysicsIndexPublication } from '../src/core/coreSystem.js';
import { registerEntityTag } from '../src/core/entityQuery.js';

// Feature-tag shapes for the staged-fence pins below, mirroring the real
// registrations without loading their systems into this systems:[] fixture:
// fulfillmentTrain (faction_fulfillment.js:27: alive && data.fulfillmentTrain),
// orbitHost's nested fit read (orbitNodeRuntime.js:50-57,95: weapons[0] fields),
// and vaelSignature's entity-field clause (faction_vael.js:397: e.factionId).
const R013_FULFILLMENT_TAG = registerEntityTag('r013FulfillmentTrain',
  (e) => !!(e && e.alive !== false && e.data && e.data.fulfillmentTrain === true));
const R013_ORBIT_FIT_TAG = registerEntityTag('r013NestedOrbitFit',
  (e) => !!(e && e.alive !== false && e.data && Array.isArray(e.data.weapons)
    && e.data.weapons[0] && e.data.weapons[0].r013Orbit === true));
const R013_FACTION_TAG = registerEntityTag('r013FactionBody',
  (e) => !!(e && e.alive !== false && e.type !== 'ship' && e.factionId === 'r013-vael'));

const DT = SIM_DT;

function swapPopRemoveDesc(ids, descIdx) {
  const a = [...ids];
  for (const i of descIdx) {
    const last = a.pop();
    if (i < a.length) a[i] = last;
  }
  return a;
}

function destroyedIds(sim) {
  const out = [];
  sim.bus.on('entity:destroyed', (p) => out.push(p.entity ? p.entity.id : p.id));
  return out;
}

// Count Array.prototype.sort calls whose receiver (snapshotted before
// sorting) holds exactly the watched integer set. Restores the
// prototype in finally; the window is one synchronous helper call.
function sortSightings(sim, input, fn) {
  const watched = new Set(input);
  const orig = Array.prototype.sort;
  const sightings = [];
  Array.prototype.sort = function (cmp) {
    if (this.length === watched.size && this.every((v) => Number.isInteger(v) && watched.has(v))) {
      sightings.push([...this]);
    }
    return orig.call(this, cmp);
  };
  try {
    return { result: fn(), sightings };
  } finally {
    Array.prototype.sort = orig;
  }
}

test('roster: publish order, late spawn visibility and same-id respawn are live', (t) => {
  const sim = createSimulation({ seed: 1301, systems: [] });
  t.after(() => sim.dispose());
  const { state } = sim;
  const spawned = [];
  sim.bus.on('entity:spawned', ({ id }) => spawned.push(id));

  const a = sim.spawn({ type: 'ship', pos: { x: 0, z: 0 }, radius: 2, data: {} });
  const b = sim.spawn({ type: 'station', pos: { x: 10, z: 0 }, radius: 2, data: {} });
  assert.deepEqual(state.entityList.map((e) => e.id), [a.id, b.id], 'list order is spawn order');
  assert.deepEqual([...state.entities.keys()], [a.id, b.id], 'map order is spawn order');
  assert.deepEqual(spawned, [a.id, b.id]);

  // Late spawn after any earlier read: the live list/index see it now.
  const c = sim.spawn({ type: 'ship', pos: { x: 20, z: 0 }, radius: 2, data: {} });
  assert.deepEqual(state.entityList.map((e) => e.id), [a.id, b.id, c.id]);
  assert.equal(state.entityIndex.ships.filter((e) => e === c).length, 1);

  // Respawn on the recycled id: new occupant, fresh generation, old
  // body never resurrected in map or list.
  const bId = b.id;
  const bGen = b.occupantGeneration;
  assert.equal(sim.helpers.removeEntity(bId, { immediate: true }), true);
  sim.bus.flush();
  const d = sim.spawn({ type: 'ship', pos: { x: 30, z: 0 }, radius: 2, data: {} });
  assert.equal(d.id, bId, 'allocator pops the just-freed id');
  assert.ok(d.occupantGeneration > bGen, 'recycled id carries a new life stamp');
  assert.equal(state.entities.get(bId), d);
  assert.equal(state.entityList.filter((e) => e === b).length, 0);
  assert.deepEqual(state.entityList.map((e) => e.id), [a.id, c.id, d.id]);
});

test('roster+lookup: batch publishes all bodies before settle, announces in order', (t) => {
  const sim = createSimulation({ seed: 1302, systems: [] });
  t.after(() => sim.dispose());
  const { state } = sim;
  const order = [];
  sim.bus.on('entity:spawned', ({ id }) => order.push(['spawned', id]));
  const spec = (x) => ({ type: 'wreck', pos: { x, z: 0 }, radius: 2, data: {} });
  const bodies = sim.helpers.spawnEntityBatch([spec(1), spec(2), spec(3)], (group) => {
    order.push(['settle', group.map((e) => e.id)]);
    for (const e of group) {
      assert.equal(state.entities.get(e.id), e, 'settle sees every body published in the map');
      assert.ok(state.entityList.includes(e), 'settle sees every body in the list');
    }
  });
  assert.equal(bodies.length, 3);
  assert.deepEqual(order, [
    ['settle', bodies.map((e) => e.id)],
    ['spawned', bodies[0].id],
    ['spawned', bodies[1].id],
    ['spawned', bodies[2].id],
  ], 'settle runs once after all publishes, spawn announces after settle in batch order');
  assert.deepEqual(state.entityList.map((e) => e.id), bodies.map((e) => e.id));
});

test('lookup: batch duplicate id and explicit id fail closed with no publish', (t) => {
  const sim = createSimulation({ seed: 1303, systems: [] });
  t.after(() => sim.dispose());
  const { state } = sim;
  const anchor = sim.spawn({ type: 'station', pos: { x: 0, z: 0 }, radius: 2, data: {} });
  const listBefore = state.entityList.map((e) => e.id);
  const transformsBefore = state.transforms.count;
  let settles = 0;
  const settle = () => { settles++; };
  const spec = (x) => ({ type: 'wreck', pos: { x, z: 0 }, radius: 2, data: {} });

  assert.throws(
    () => sim.helpers.spawnEntityBatch([{ ...spec(5), id: 777 }], settle),
    /Batch spawns require fresh ids/,
  );

  // Corrupt allocator: the same free id twice. Batch bodies are not
  // yet in the live map during construction, so the second pop hands
  // out the first body's id — the dup guard must fire before publish.
  state.freeIds.push(900001, 900001);
  assert.throws(
    () => sim.helpers.spawnEntityBatch([spec(6), spec(7), spec(8)], settle),
    /Duplicate batch entity id/,
  );
  assert.equal(settles, 0, 'settle never runs for a refused batch');
  assert.equal(state.entities.has(900001), false);
  assert.deepEqual(state.entityList.map((e) => e.id), listBefore, 'no refused body reaches the roster');
  assert.equal(state.transforms.count, transformsBefore, 'constructed bodies release their transforms');
  assert.ok(state.entityList.includes(anchor));
});

test('rank: sweep removes shuffled bound+unbound deaths once, highest first', (t) => {
  const sim = createSimulation({ seed: 1304, systems: [] });
  t.after(() => sim.dispose());
  const { state } = sim;
  const core = sim.registry.get('core');
  const player = sim.spawn({ type: 'ship', pos: { x: 0, z: 0 }, radius: 2, data: {} });
  state.playerId = player.id;
  const rows = [0, 1, 2, 3, 4].map((i) => sim.spawn({ type: 'station', pos: { x: 10 * (i + 1), z: 0 }, radius: 2, data: {} }));
  const bolt = sim.helpers.spawnGunBolt({ pos: { x: 99, y: 0, z: 0 }, vel: { x: 1, y: 0, z: 0 }, ttl: 10, radius: 1, data: { kind: 'bullet' } });
  const preIds = state.entityList.map((e) => e.id);
  const posOf = (e) => preIds.indexOf(e.id);
  const events = destroyedIds(sim);

  // All-ineligible twin behaviour inside this fixture first: a dead
  // player and a revived hull are not corpses.
  player.alive = false;
  rows[0].alive = false; rows[0].alive = true;
  core.lifetimeSweep(DT, state);
  assert.deepEqual(events, [], 'player death and revival alone sweep nothing');
  assert.ok(state.entityList.includes(player) && state.entityList.includes(rows[0]));

  // Shuffled kills (list positions 4,1,3 by spawn order) plus the
  // plain bolt (unbound lane) and a repeated kill write (tie).
  rows[3].alive = false;
  bolt.alive = false;
  rows[0].alive = false;
  rows[0].alive = false;
  rows[2].alive = false;
  const corpseIdx = [rows[3], bolt, rows[0], rows[2]].map(posOf).sort((x, y) => y - x);
  core.lifetimeSweep(DT, state);
  assert.deepEqual(
    events,
    corpseIdx.map((i) => preIds[i]),
    'destroyed receipts flush in descending list-position order, each corpse once',
  );
  const survivors = preIds.filter((id) => !corpseIdx.map((i) => preIds[i]).includes(id));
  assert.deepEqual(
    state.entityList.map((e) => e.id),
    swapPopRemoveDesc(preIds, corpseIdx),
    'swap-pop survivor order matches the descending reference',
  );
  assert.deepEqual(new Set(state.entityList.map((e) => e.id)), new Set(survivors));
  for (const i of corpseIdx) assert.equal(state.entities.has(preIds[i]), false);

  // Empty sweep is a no-op (no deaths, no unbound corpses pending).
  events.length = 0;
  const listNow = state.entityList.map((e) => e.id);
  core.lifetimeSweep(DT, state);
  assert.deepEqual(events, []);
  assert.deepEqual(state.entityList.map((e) => e.id), listNow);
});

test('rank: general callers keep defensive Set+sort parity; only the flagged producer path skips it', (t) => {
  const run = (indices) => {
    const sim = createSimulation({ seed: 1305, systems: [] });
    try {
      const { state } = sim;
      const rows = [0, 1, 2, 3, 4].map((i) => sim.spawn({ type: 'station', pos: { x: 10 * i, z: 0 }, radius: 2, data: {} }));
      const events = destroyedIds(sim);
      const input = [...indices];
      const { result, sightings } = sortSightings(sim, indices, () => sim.helpers.removeEntitiesAtIndices(input));
      sim.bus.flush();
      assert.deepEqual(input, indices, 'caller array is never mutated (copy isolation)');
      return {
        result,
        events,
        list: state.entityList.map((e) => e.id),
        freeIds: [...state.freeIds],
        sightings,
        rows: rows.map((e) => e.id),
      };
    } finally { sim.dispose(); }
  };

  const sorted = run([4, 2, 0]);
  const shuffled = run([2, 0, 4, 2, 0]);
  assert.equal(sorted.result, 3);
  assert.equal(shuffled.result, 3);
  assert.deepEqual(shuffled.events, sorted.events, 'destroyed order identical for shuffled+tied input');
  assert.deepEqual(shuffled.list, sorted.list, 'survivor roster identical');
  assert.deepEqual(shuffled.freeIds, sorted.freeIds, 'free-id push order identical');
  assert.equal(sorted.sightings.length, 1, 'general caller keeps defensive normalization exactly once, even for already-descending input (only the sortedUniqueDesc producer path skips it)');
  assert.ok(shuffled.sightings.length >= 1, 'shuffled input still normalizes through the sort path');

  // Invalid indices through the general path: skipped, never thrown,
  // valid corpses keep descending order, caller array untouched.
  const invalid = run([4, -1, 9999, 2, 2.5, 2]);
  assert.equal(invalid.result, 2);
  assert.deepEqual(invalid.events, [sorted.rows[4], sorted.rows[2]], 'only in-range integer positions are corpses');
  assert.deepEqual(invalid.list, swapPopRemoveDesc(sorted.rows, [4, 2]));

  // Empty and all-ineligible inputs remove nothing and emit nothing.
  const empty = run([]);
  assert.equal(empty.result, 0);
  assert.deepEqual(empty.events, []);
  assert.equal(empty.list.length, 5);
  const ineligible = run([9999, 424242]);
  assert.equal(ineligible.result, 0);
  assert.deepEqual(ineligible.events, []);
  assert.equal(ineligible.list.length, 5);
});

test('alloc: removeEntitiesFromIndex vacated world-record slot populate/shrink/empty/re-enter', (t) => {
  const sim = createSimulation({ seed: 1306, systems: [] });
  t.after(() => sim.dispose());
  const { state } = sim;
  const KEY = 'r013-wr';
  const wr = (x) => sim.spawn({ type: 'station', pos: { x, z: 0 }, radius: 2, data: { worldRecordId: KEY } });
  const w1 = wr(1); const w2 = wr(2); const w3 = wr(3);
  const index = state.entityIndex;
  assert.equal(index.byWorldRecordId.get(KEY), w1, 'first holder wins the slot');
  assert.equal(index.byWorldRecordIdCount.get(KEY), 3);

  // Shrink by one: the slot remaps to the first surviving live holder
  // in roster order (computed from the live list, swap-pop included).
  const idx1 = state.entityList.indexOf(w1);
  assert.equal(sim.helpers.removeEntitiesAtIndices([idx1]), 1);
  sim.bus.flush();
  const survivor = state.entityList.find((e) => e.alive && e.data && e.data.worldRecordId === KEY);
  assert.ok(survivor && (survivor === w2 || survivor === w3));
  assert.equal(index.byWorldRecordId.get(KEY), survivor);
  assert.equal(index.byWorldRecordIdCount.get(KEY), 2);

  // Empty: removing every remaining holder clears slot and count.
  const rest = state.entityList.map((e, i) => [e, i]).filter(([e]) => e.data && e.data.worldRecordId === KEY);
  assert.equal(rest.length, 2);
  assert.equal(sim.helpers.removeEntitiesAtIndices(rest.map(([, i]) => i).reverse()), 2);
  sim.bus.flush();
  assert.equal(index.byWorldRecordId.has(KEY), false, 'vacated slot does not linger');
  assert.equal(index.byWorldRecordIdCount.has(KEY), false);

  // Re-enter on a recycled slot, then empty again: no stale carried
  // state from the earlier calls (the vacated set is per-call).
  const w4 = wr(4);
  assert.equal(index.byWorldRecordId.get(KEY), w4);
  assert.equal(index.byWorldRecordIdCount.get(KEY), 1);
  assert.equal(sim.helpers.removeEntitiesAtIndices([state.entityList.indexOf(w4)]), 1);
  sim.bus.flush();
  assert.equal(index.byWorldRecordId.has(KEY), false);
  assert.equal(index.byWorldRecordIdCount.has(KEY), false);
});

test('alloc+lookup: staged commit matches normal spawn; retained physics plans interleave safely', (t) => {
  t.diagnostic('sortSightings counts only Array.prototype.sort receivers in-window; some()/Set/descriptor reads have no honest seam (staged storage rejects proxies)');
  // Staged vs normal twin (capture byte/value parity through live entries).
  const normal = createSimulation({ seed: 1307, systems: [] });
  const staged = createSimulation({ seed: 1307, systems: [] });
  t.after(() => { normal.dispose(); staged.dispose(); });
  const input = {
    type: 'payload', pos: { x: 7, z: 9 }, radius: 2, hull: 10,
    physicsBody: { dynamic: false, shape: 'ball', radius: 2, mass: 10, inertiaY: 10, material: 'pod' },
    data: { worldRecordId: 'r013-first', worldSiteId: 'r013-site', activityObjectSlotId: 'r013-obj', machine: true, capitalBossActorKey: 'r013-boss' },
  };
  const normalEnt = normal.spawn(input);
  const stage = staged.helpers.stageEntitySpawn(input);
  assert.equal(staged.state.entities.has(stage.entity.id), false, 'staged body is private before commit');
  assert.equal(stage.commit({ preflight() { return true; }, commit() { return true; }, abort() { assert.fail('unexpected abort'); } }), true);
  assert.equal(staged.state.entities.get(stage.entity.id), stage.entity);
  assert.deepEqual(staged.state.entityList.map((e) => e.id), normal.state.entityList.map((e) => e.id));
  assert.deepEqual(
    staged.state.entityIndex.payloads.map((e) => e.id),
    normal.state.entityIndex.payloads.map((e) => e.id),
  );
  assert.equal(
    staged.state.entityIndex.byWorldRecordId.get('r013-first').id,
    normal.state.entityIndex.byWorldRecordId.get('r013-first').id,
  );
  assert.deepEqual(staged.state.dirtyJournal, normal.state.dirtyJournal, 'journal typed-array bytes match the normal spawn');

  // Abort path releases the private body without roster entry.
  const doomed = staged.helpers.stageEntitySpawn(input);
  const countBefore = staged.state.transforms.count;
  assert.equal(doomed.abort(), true);
  assert.equal(staged.state.transforms.count, countBefore - 1);
  assert.equal(staged.state.entities.has(doomed.entity.id), false);

  // Retained-plan interleave (the nested-plan shape live callers use):
  // preparing plan B must not disturb retained plan A; publishing A
  // invalidates B's snapshot; a fresh B plan then publishes cleanly.
  const sim = createSimulation({ seed: 1308, systems: [] });
  t.after(() => sim.dispose());
  const mk = (key, x) => sim.spawn({
    type: 'payload', pos: { x, z: 9 }, radius: 2, hull: 10,
    physicsBody: { dynamic: false, shape: 'ball', radius: 2, mass: 10, inertiaY: 10, material: 'pod', revision: 1 },
    data: { worldRecordId: key, amount: 4, masslineTetherable: false },
  });
  const ea = mk('r013-plan-a', 7);
  const eb = mk('r013-plan-b', 17);
  const bodyA = { ...ea.physicsBody, dynamic: true, revision: 2 };
  const bodyB = { ...eb.physicsBody, dynamic: true, revision: 2 };
  const planA = prepareEntityPhysicsIndexPublication(sim.state, ea, bodyA);
  assert.ok(planA);
  const planB = prepareEntityPhysicsIndexPublication(sim.state, eb, bodyB);
  assert.ok(planB);
  assert.equal(planA.current(), true, 'second prepare leaves the retained first plan current');
  assert.equal(planB.current(), true);
  assert.equal(ea.physicsBody.dynamic, false, 'prepare alone mutates no source');
  assert.equal(eb.physicsBody.dynamic, false);
  ea.physicsBody = bodyA;
  assert.equal(planA.publish(), true);
  assert.equal(planA.publish(), false, 'publish is single-shot');
  assert.equal(planB.current(), false, 'publishing A supersedes B snapshot');
  assert.equal(eb.physicsBody.dynamic, false, 'B source untouched by A publish');
  eb.physicsBody = bodyB;
  const planB2 = prepareEntityPhysicsIndexPublication(sim.state, eb, bodyB);
  assert.ok(planB2);
  assert.equal(planB2.publish(), true);
  assert.equal(ea.physicsBody, bodyA);
  assert.equal(eb.physicsBody, bodyB);
  const idx = sim.state.entityIndex;
  assert.ok(idx.physicsDynamics.includes(ea) && idx.physicsDynamics.includes(eb));
  assert.ok(!idx.physicsStatics.includes(ea) && !idx.physicsStatics.includes(eb));

  // storageCurrent fence: a foreign lane push after prepare refuses.
  const ec = mk('r013-plan-c', 27);
  const bodyC = { ...ec.physicsBody, dynamic: true, revision: 2 };
  const planC = prepareEntityPhysicsIndexPublication(sim.state, ec, bodyC);
  assert.ok(planC);
  sim.state.entityIndex.physicsStatics.push('foreign-r013');
  assert.equal(planC.current(), false);
  assert.equal(ec.physicsBody.dynamic, false);
  assert.equal(sim.state.entityIndex.physicsStatics.at(-1), 'foreign-r013', 'foreign state survives refusal');
});

test('staged fence: sector/kind classifier inputs mutated in preflight refuse the prepared delta', (t) => {
  // Mirrors the custody worldRecordId pin (anvil-orchard-custody-staged-core):
  // mutation inside preflight -> commit returns false, commit callback never
  // runs, abort fires once, and nothing reaches the map, list or index lanes.
  const cases = [
    {
      name: 'data.sectorId',
      seed: 1311,
      spec: () => ({
        type: 'payload', pos: { x: 7, z: 9 }, radius: 2, hull: 10,
        physicsBody: { dynamic: false, shape: 'ball', radius: 2, mass: 10, inertiaY: 10, material: 'pod' },
        data: { sectorId: 'r013-sector-a', worldRecordId: 'r013-sector-spec' },
      }),
      mutate: (e) => { e.data.sectorId = 'r013-sector-b'; },
      bucketKeys: ['r013-sector-a', 'r013-sector-b'],
    },
    {
      name: 'entity.homeSectorId',
      seed: 1312,
      spec: () => ({
        type: 'payload', pos: { x: 7, z: 9 }, radius: 2, hull: 10, homeSectorId: 'r013-home-a',
        physicsBody: { dynamic: false, shape: 'ball', radius: 2, mass: 10, inertiaY: 10, material: 'pod' },
        data: { worldRecordId: 'r013-home-spec' },
      }),
      mutate: (e) => { e.homeSectorId = 'r013-home-b'; },
      bucketKeys: ['r013-home-a', 'r013-home-b'],
    },
    {
      name: 'data.kind plain-bullet flip',
      seed: 1313,
      spec: () => ({
        type: 'projectile', pos: { x: 0, z: 0 }, vel: { x: 1, y: 0, z: 0 }, ttl: 10, radius: 1,
        data: { kind: 'bullet' },
      }),
      mutate: (e) => { e.data.kind = 'shell'; },
      bucketKeys: [],
    },
  ];
  for (const c of cases) {
    const sim = createSimulation({ seed: c.seed, systems: [] });
    try {
      const stage = sim.helpers.stageEntitySpawn(c.spec());
      const entity = stage.entity;
      let commits = 0, aborts = 0;
      const result = stage.commit({
        preflight() { c.mutate(entity); return true; },
        commit() { commits++; return true; },
        abort() { aborts++; },
      });
      assert.equal(result, false, `${c.name}: mutated classifier input refuses the staged commit`);
      assert.equal(stage.committed, false, `${c.name}: stage stays uncommitted after refusal`);
      assert.equal(commits, 0, `${c.name}: commit callback never runs after a preflight mutation`);
      assert.equal(aborts, 1, `${c.name}: abort fires exactly once`);
      assert.equal(sim.state.entities.has(entity.id), false, `${c.name}: refused body never enters the map`);
      assert.equal(sim.state.entityList.includes(entity), false, `${c.name}: refused body never enters the roster`);
      assert.equal(sim.state.entityIndex.projectiles.includes(entity), false, `${c.name}: refused body never enters the projectile lane`);
      for (const key of c.bucketKeys) {
        assert.equal(sim.state.entityIndex.bySectorId.get(key)?.has(entity) ?? false, false, `${c.name}: no stale sector bucket publishes for ${key}`);
      }
      assert.equal(sim.state.entityIndex.byWorldRecordId.has('r013-sector-spec'), false);
      assert.equal(sim.state.entityIndex.byWorldRecordId.has('r013-home-spec'), false);
    } finally { sim.dispose(); }
  }
});

test('staged fence: feature tag predicate inputs outside the fixed lists bust in preflight', (t) => {
  // fulfillmentTrain-shaped pin (both directions) plus an entity-field pin
  // (factionId, read by vaelLien/archiveBody predicates): a preflight mutation
  // of a field appendEntityTags evaluated at prepare refuses the whole staged
  // commit — no stale lane membership, no roster entry, abort exactly once.
  const payloadSpec = (data) => ({
    type: 'payload', pos: { x: 7, z: 9 }, radius: 2, hull: 10,
    physicsBody: { dynamic: false, shape: 'ball', radius: 2, mass: 10, inertiaY: 10, material: 'pod' },
    data,
  });
  const cases = [
    {
      name: 'data.fulfillmentTrain false->true',
      seed: 1321, tag: R013_FULFILLMENT_TAG,
      spec: () => payloadSpec({ fulfillmentTrain: false }),
      mutate: (e) => { e.data.fulfillmentTrain = true; },
    },
    {
      name: 'data.fulfillmentTrain true->delete',
      seed: 1322, tag: R013_FULFILLMENT_TAG,
      spec: () => payloadSpec({ fulfillmentTrain: true }),
      mutate: (e) => { delete e.data.fulfillmentTrain; },
    },
    {
      name: 'entity.factionId null->r013-vael',
      seed: 1323, tag: R013_FACTION_TAG,
      spec: () => payloadSpec({}),
      mutate: (e) => { e.factionId = 'r013-vael'; },
    },
  ];
  for (const c of cases) {
    const sim = createSimulation({ seed: c.seed, systems: [] });
    try {
      const stage = sim.helpers.stageEntitySpawn(c.spec());
      const entity = stage.entity;
      const lane = sim.state.entityIndex.byTag.get(c.tag);
      assert.ok(lane instanceof Set, `${c.name}: tag lane seeded for the registered predicate`);
      let commits = 0, aborts = 0;
      const result = stage.commit({
        preflight() { c.mutate(entity); return true; },
        commit() { commits++; return true; },
        abort() { aborts++; },
      });
      assert.equal(result, false, `${c.name}: mutated tag-predicate input refuses the staged commit`);
      assert.equal(stage.committed, false);
      assert.equal(commits, 0, `${c.name}: commit callback never runs after a preflight mutation`);
      assert.equal(aborts, 1, `${c.name}: abort fires exactly once`);
      assert.equal(sim.state.entities.has(entity.id), false, `${c.name}: refused body never enters the map`);
      assert.equal(sim.state.entityList.includes(entity), false, `${c.name}: refused body never enters the roster`);
      assert.equal(lane.has(entity), false, `${c.name}: no lane residue from the prepared snapshot`);
    } finally { sim.dispose(); }
  }
});

test('staged fence: a newly added arbitrary data key busts; untouched control commits', (t) => {
  const spec = () => ({
    type: 'payload', pos: { x: 7, z: 9 }, radius: 2, hull: 10,
    physicsBody: { dynamic: false, shape: 'ball', radius: 2, mass: 10, inertiaY: 10, material: 'pod' },
    data: { worldRecordId: 'r013-addkey' },
  });
  // Added key in preflight: key-set compare refuses.
  {
    const sim = createSimulation({ seed: 1324, systems: [] });
    try {
      const stage = sim.helpers.stageEntitySpawn(spec());
      const entity = stage.entity;
      let commits = 0, aborts = 0;
      const result = stage.commit({
        preflight() { entity.data.r013BrandNew = 'x'; return true; },
        commit() { commits++; return true; },
        abort() { aborts++; },
      });
      assert.equal(result, false, 'a newly added top-level data key busts the prepared delta');
      assert.equal(commits, 0);
      assert.equal(aborts, 1, 'abort fires exactly once');
      assert.equal(sim.state.entities.has(entity.id), false);
      assert.equal(sim.state.entityList.includes(entity), false);
      assert.equal(sim.state.entityIndex.byWorldRecordId.has('r013-addkey'), false, 'no stale world-record bucket publishes');
    } finally { sim.dispose(); }
  }
  // Untouched control: no key added/changed/removed commits normally.
  {
    const sim = createSimulation({ seed: 1325, systems: [] });
    try {
      const stage = sim.helpers.stageEntitySpawn(spec());
      const entity = stage.entity;
      let aborts = 0;
      const result = stage.commit({
        preflight() { return true; },
        commit() { return true; },
        abort() { aborts++; },
      });
      assert.equal(result, true, 'untouched inputs commit normally');
      assert.equal(aborts, 0);
      assert.equal(stage.committed, true);
      assert.equal(sim.state.entities.get(entity.id), entity);
      assert.ok(sim.state.entityList.includes(entity));
      assert.equal(sim.state.entityIndex.byWorldRecordId.get('r013-addkey'), entity);
    } finally { sim.dispose(); }
  }
});

test('staged fence: nested weapons[0] mutation publishes with live lane membership', (t) => {
  // orbitHost-shaped pin: the predicate reads inside data.weapons[0], which
  // top-level retention cannot fence (weapons identity/length unchanged), so
  // the commit publishes and the post-publish tag resync installs membership
  // from the LIVE nested value in both directions.
  const spec = (orbit) => ({
    type: 'payload', pos: { x: 7, z: 9 }, radius: 2, hull: 10,
    physicsBody: { dynamic: false, shape: 'ball', radius: 2, mass: 10, inertiaY: 10, material: 'pod' },
    data: { weapons: [{ defId: 'r013-wpn', r013Orbit: orbit }] },
  });
  const cases = [
    { name: 'nested false->true', seed: 1326, from: false, to: true, wantMember: true },
    { name: 'nested true->false', seed: 1327, from: true, to: false, wantMember: false },
  ];
  for (const c of cases) {
    const sim = createSimulation({ seed: c.seed, systems: [] });
    try {
      const stage = sim.helpers.stageEntitySpawn(spec(c.from));
      const entity = stage.entity;
      const lane = sim.state.entityIndex.byTag.get(R013_ORBIT_FIT_TAG);
      assert.ok(lane instanceof Set, `${c.name}: nested tag lane seeded`);
      let aborts = 0;
      const result = stage.commit({
        preflight() { entity.data.weapons[0].r013Orbit = c.to; return true; },
        commit() { return true; },
        abort() { aborts++; },
      });
      assert.equal(result, true, `${c.name}: nested-only mutation does not bust top-level retention`);
      assert.equal(aborts, 0, `${c.name}: no abort on the nested path`);
      assert.equal(sim.state.entities.get(entity.id), entity, `${c.name}: body published`);
      assert.equal(lane.has(entity), c.wantMember,
        `${c.name}: lane membership reflects the live nested value, not the prepared one`);
    } finally { sim.dispose(); }
  }
});
