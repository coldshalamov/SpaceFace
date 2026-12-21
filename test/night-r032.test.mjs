// R032 trial: borrowedSun roster/lookup/alloc sites (pre-R032 lines).
//
// Census (derived live producers, current tree pre-R032). Owner: borrowedSun
// system, schedule near(ADVENTURE,6,4) (schedule.js:297; near = tick clock
// period 6 phase 4, schedule.js:69-73), so update/_tickBook run at most every
// 6th tick in flight, gated again by update's own mode/context/lost checks
// (borrowedSun.js update). Sizes: SUN_MIRRORS.count 4 (sails, bounded slice in
// ensureSunBook), SUN_COLLECTORS.max 2, C.showcase 3 frozen ids
// (data/borrowedSun.js:6), entityList = the live sector roster (hundreds).
//
// Roster sites (state.entityList walks):
// - _tickMirrors orphan sweep (L723): per near-tick; skips !alive-false and
//   non-sunMirror/non-owner bodies; removeEntity for unbound tagged sails.
//   removeEntity non-immediate is deferred (coreSystem.js:636-654: sets
//   alive=false, activity queue only, no splice, no emit), so the live walk
//   and a snapshot walk remove the same set in the same order TODAY — but the
//   only lane that could serve it is a new data tag, and registerEntityTag is
//   capped at 30 (entityQuery.js:199) with 29 static registrations in src/
//   (entityQuery 2 + bandRadio/lawSecurity/helix/lootShards x2/swarmFloor/
//   townRadioVoice/pl373 x2/pl65/vael/frontier/archive/counterplay/
//   reactiveMatter/orbitHost/pl61/meridian x2/swarmElites/fulfillment/
//   latchNine/lineHeads x5). Burning the last slot also taxes every spawn
//   game-wide (appendEntityTags loops all tags, entityQuery.js:228-231).
//   STOP-COLD (test B pins sweep/removal/respawn).
// - _tickWash (L796): per near-tick while open/close_pending with a live sail
//   (L794-795, called L768). Body: throttle stamp, queuePhysicsImpulse
//   (physicsAuthority.js:301-327, queues; may create anchorRecoil on the
//   entity), then bus.emit('borrowedSun:wash') INSIDE the loop (L809). A
//   listener spawning a band ship is visited later in the same live walk
//   (array iterator reads appended length); a queryTypes snapshot would miss
//   it until next tick. No queryTypes conversion (test A pins live order +
//   late-spawn-same-tick). Published grid is ineligible for every roster site:
//   the step grid is built in preStep (coreSystem.js:879) from pre-move
//   snapshot poses and is only current for query.tick === state.tick
//   (spatialQuery.js:248-253), while borrowedSun runs after flight-phase
//   systems in its slot reading CURRENT e.pos; bands also depend on each
//   candidate's own radius (wash L800) with no authored bound, so no grid
//   disc radius is provably sufficient. LANDED instead: the per-entity type
//   literal (L798, allocated per entity per tick) is now the shared frozen
//   SUN_BODY_TYPES.
// - _tickGlass (L850): per near-tick; expiry -> deferred removeEntity, no
//   emits in the loop. sunGlass is data-keyed, not type-keyed: the live writer
//   spawns payload shards (L840) but the sweep as written accepts any type
//   (test J pins a ship-typed expired shard sweeping). A payload-lane query
//   would miss type-punned shards, so STOP-COLD.
// - _busy (L470): only on close_pending/fold edges (update L1507-1508);
//   predicate is pure (reads alive/physicsBody/type/owner/pos/radius), some()
//   short-circuits. A type-lane gather would collect every match to answer a
//   boolean the walk often decides on the first hit, at lower cadence than
//   the per-tick walks. STOP-COLD; type literal hoisted as above (test I).
// - _clearBerth (L477): per _materialize attempt while the carrier is absent;
//   any-type collides predicate — the collidables lane is explicitly refused
//   as volatile/data-keyed (entityQuery.js:73-74), and grid poses are stale
//   (above). STOP-COLD (test I pins boolean parity incl. collides:false and
//   the deliberate absence of the owner exclusion _busy has).
//
// Lookup sites:
// - mirrors.some (L726): per tagged candidate, mirrors <= 4, so <= 16
//   compares per sweep. A per-sweep Set would alloc + hash to save that, and
//   gen==null rows match any occupantGeneration (L729) so one key per row
//   cannot represent the predicate without a wildcard set. STOP-COLD (test B).
// - mirrors.find (L738): 4 slots x <= 4 rows per near-tick; _book() dedupes
//   slot+visit before the loop, so the find winner is the dedupe survivor
//   (test B pins first-row identity). A slot map would alloc per tick to
//   save <= 16 compares. STOP-COLD.
// - collectors.indexOf (L1223): collectors <= 2 (slice, ensureSunBook) inside
//   a copy walk ([...b.collectors] L1212); indexOf is <= 2 compares and the
//   copy is what makes forward splice safe. Reverse-index reaping would
//   reorder superseded-hull removals. STOP-COLD (test C pins both dead rows
//   reaped, none skipped, deficit refilled).
// - MIRROR_STATES.includes (L214): LANDED as (state==='live'||state==='lost')
//   — the old predicate already required !=='stowed' right after, so the
//   'stowed' member never survived; identical for every value. Const deleted.
//
// Alloc sites:
// - ensureSunBook mirrors chain (L212): LANDED as one manual pass building
//   one retained array (was filter+filter+slice = 3 arrays + 2 closures per
//   call; ensure runs on every _book() read). Same valid-row predicate, same
//   first-per-slot:visit dedupe, same cap; stops at the cap because later
//   rows cannot enter the kept array. Previous array identity is never
//   mutated (fresh kept[], same row objects) — test E pins shrink/empty/
//   recycle/re-enter, retained-old-unchanged, and counts incl. a 5000-row
//   hostile book.
// - borrowedSunPresentation sails (L366): LANDED as one fused pass (was
//   filter+map+filter(Boolean)); _mirrorEnt called once per live row in book
//   order, same objects/order. No in-src caller (exported seam). Test H.
// - _registerProfile stations.filter (L422): STOP-COLD. The projected arrays
//   are RETAINED into state.content.sectors (L427) and the carrier row is
//   pushed into the fresh copy (L424-426); a fused loop allocates the same
//   retained arrays and saves only a closure per sector on an event-rate
//   call (init/deserialize/afterContinue/newGame/transit leg). Test F pins
//   replacement-without-mutating-the-previous-projection + exactly one
//   carrier station after re-berthing.
// - _find entityList.filter (L436): LANDED as an exactly-one manual search
//   (bound fast path unchanged at L431-435). Sole match binds, second match
//   returns null unbound — same verdict as filter+count, no matches array;
//   predicate is pure data reads. Test D pins tied->null, removal->rebind,
//   respawn sole-match wins, counts.
// - readout showcase (L550): LANDED as one fused pass over the frozen
//   3-id showcase (was filter+map); fresh stock array/rows per call, market
//   row read once. Test G pins shrink/empty + retained-old-unchanged.
//
// Limits: node --check only in this packet (parent runs the suites); no perf
// claims — wins are alloc-by-construction (arrays/closures removed), counts
// are asserted at honest seams (bus emits, book rows, alive flags, returned
// snapshots). Fixtures use the live sim spawn path (createSimulation +
// sim.spawn); hand-cut book rows enter only through the same seams the
// expansion suite uses. entityQuery verify mode is not enabled here.

import assert from 'node:assert/strict';
import test from 'node:test';

import { createSimulation } from '../src/core/sim.js';
import { createBus } from '../src/core/eventBus.js';
import {
  borrowedSun, borrowedSunPresentation, ensureSunBook, freshSunBook,
  SUN_BOOK_KEY, SUN_MIRRORS,
} from '../src/systems/borrowedSun.js';
import { spawnBudget } from '../src/systems/spawnBudget.js';
import { BORROWED_SUN as C, BORROWED_SUN_BERTHS as BERTHS } from '../src/data/borrowedSun.js';

const SEED = 7331;

function boot({ sectorId = BERTHS[0].sectorId } = {}) {
  const bus = createBus();
  const sim = createSimulation({ seed: SEED, bus, systems: [spawnBudget, borrowedSun] });
  const { state } = sim;
  state.mode = 'flight';
  state.world.currentSectorId = sectorId;
  const player = sim.spawn({
    type: 'ship', team: 0, pos: { x: -99999, z: -99999 }, radius: 12, mass: 24,
    hull: 100, hullMax: 100, collides: true,
  });
  state.playerId = player.id;
  state.player.credits = 50000;
  const sys = sim.registry.get('borrowedSun');
  const carrier = () => sys._find();
  const book = () => ensureSunBook(state);
  const materialize = () => { sim.runTicks(2); return carrier(); };
  const open = () => { sys._phase('open', C.openTicks); };
  const liveMirrors = () => book().mirrors.filter((m) => m.state === 'live' && sys._mirrorEnt(m));
  const ringR = C.radius + SUN_MIRRORS.ringGap;
  const bandShip = (angle) => sim.spawn({
    type: 'ship', team: 1, pos: { x: 0, z: 0 }, radius: 12, mass: 24,
    hull: 100, hullMax: 100, collides: true,
  });
  return { sim, state, bus, player, sys, carrier, book, materialize, open, liveMirrors, ringR, bandShip };
}

function placeOnRing(e, c, ringR, angle) {
  e.pos.x = c.pos.x + Math.cos(angle) * ringR;
  e.pos.z = c.pos.z + Math.sin(angle) * ringR;
  return e;
}

// ── Roster: _tickWash order + late spawn (STOP-COLD pin) ─────────────────────

test('A R032 roster: wash emits in entityList order, shuffled spawn order reverses them', () => {
  const run = (firstAngle) => {
    const { sim, sys, carrier, materialize, open, ringR, bandShip } = boot();
    const c = materialize();
    open();
    sim.runTicks(2);
    const washes = [];
    sim.bus.on('borrowedSun:wash', (p) => washes.push(p.entityId));
    const a = placeOnRing(bandShip(), c, ringR, firstAngle);
    const b = placeOnRing(bandShip(), c, ringR, firstAngle + Math.PI / 2);
    sim.runTicks(3);
    assert.deepEqual(washes, [a.id, b.id], 'wash order follows spawn/list order, not angle or id sort');
    assert.equal(washes.length, 2, 'exactly the two band ships (player far, sails skipped)');
    return { a, b };
  };
  const r1 = run(0);
  const r2 = run(Math.PI / 2);
  assert.notEqual(r1.a.id, r2.b.id);
});

test('A2 R032 roster: a ship spawned by a wash listener is washed the same tick (live walk)', () => {
  const { sim, sys, carrier, materialize, open, ringR, bandShip } = boot();
  const c = materialize();
  open();
  sim.runTicks(2);
  const washes = [];
  let spawned = null;
  sim.bus.on('borrowedSun:wash', (p) => {
    washes.push(p.entityId);
    if (!spawned) spawned = placeOnRing(bandShip(), c, ringR, Math.PI);
  });
  const a = placeOnRing(bandShip(), c, ringR, 0);
  const b = placeOnRing(bandShip(), c, ringR, Math.PI / 2);
  sim.runTicks(3);
  assert.ok(spawned, 'listener spawned a late ship');
  assert.deepEqual(washes, [a.id, b.id, spawned.id],
    'the appended ship is reached later in the same live walk — a snapshot query would miss it');
  assert.equal(washes.length, 3);
});

// ── Roster/lookup: orphan sweep, some() removal, find() dedupe winner ───────

test('B R032 lookup: splicing a sail row orphans its body; the slot respawns a fresh sail', () => {
  const { sim, sys, state, book, materialize, open, liveMirrors } = boot();
  materialize();
  open();
  sim.runTicks(2);
  assert.equal(liveMirrors().length, SUN_MIRRORS.count);
  const slot0 = book().mirrors.find((m) => m.slot === 0);
  const oldSail = sys._mirrorEnt(slot0);
  assert.ok(oldSail);
  // Removal: drop the binding row (the other 3 rows name other entityIds, so
  // mirrors.some is false for this sail even though rows remain). Capture the
  // retained array ONCE: ensureSunBook replaces b.mirrors with a fresh kept[]
  // on every read (borrowedSun.js:220-231), so splicing the array captured by
  // a first book() call after a second book() call in the same expression
  // mutates a discarded array and the row survives in the retained book.
  const retainedRows = book().mirrors;
  retainedRows.splice(retainedRows.indexOf(slot0), 1);
  // Six ticks spans a full near(ADVENTURE,6,4) period (schedule.js:297) so a
  // phase-4 sweep is included even on a production-cadence host; on this
  // focused host update runs every tick (catchupPolicy.js:398) and the sweep
  // plus slot respawn land in the first of these ticks (_tickMirrors sweep
  // precedes the slot loop, borrowedSun.js:746-776).
  sim.runTicks(6);
  assert.equal(oldSail.alive, false, 'unbound tagged sail is swept as orphaned');
  const fresh = liveMirrors();
  assert.equal(fresh.length, SUN_MIRRORS.count, 'slot respawns a fresh bound sail');
  const slot0Now = book().mirrors.find((m) => m.slot === 0);
  assert.ok(slot0Now && sys._mirrorEnt(slot0Now));
  assert.notEqual(sys._mirrorEnt(slot0Now).id, oldSail.id, 'respawn winner is a new body, not the corpse');
});

test('B2 R032 lookup: duplicate slot rows collapse by dedupe — find winner is the first row', () => {
  const { sim, sys, state, book, materialize, open } = boot();
  materialize();
  open();
  sim.runTicks(2);
  const first = { slot: 0, entityId: 991001, gen: null, visitId: sys._row.visitId, state: 'live', lostAt: 0, respawnAt: 0 };
  const second = { slot: 0, entityId: 991002, gen: null, visitId: sys._row.visitId, state: 'live', lostAt: 0, respawnAt: 0 };
  book().mirrors = [first, second,
    { slot: 1, entityId: null, gen: null, visitId: sys._row.visitId, state: 'live', lostAt: 0, respawnAt: 0 }];
  sim.runTicks(3);
  const slot0Rows = book().mirrors.filter((m) => m.slot === 0);
  assert.equal(slot0Rows.length, 1, 'one row per slot survives normalize');
  assert.equal(slot0Rows[0], first, 'first pushed row is the dedupe/find winner (identity retained)');
  assert.ok(book().mirrors.length <= SUN_MIRRORS.count);
});

// ── Lookup: collectors.indexOf reaping (STOP-COLD pin) ───────────────────────

test('C R032 lookup: two dead collector rows are both reaped and the deficit refills', () => {
  const { sim, state, sys, book, materialize, open } = boot();
  materialize();
  open();
  const d = sys._postDebt(state, 1000, 'mirror_broken');
  sim.runTicks(2);
  const oldRows = [...book().collectors];
  assert.equal(oldRows.length, 2, 'SUN_COLLECTORS.max hulls fielded');
  const oldIds = new Set(oldRows.map((r) => r.entityId));
  for (const r of oldRows) state.entities.get(r.entityId).alive = false;
  sim.runTicks(3);
  assert.equal(book().collectors.length, 2, 'both dead rows spliced (none skipped), deficit refilled');
  for (const r of book().collectors) assert.ok(!oldIds.has(r.entityId), 'fresh hulls, not corpse rows');
  assert.equal(d.state, 'open');
});

// ── Alloc: _find exactly-one search (LANDED) ─────────────────────────────────

function carrierImpostor(sim, x) {
  return sim.spawn({
    type: 'drone', team: 0, pos: { x, z: 0 }, radius: 8, mass: 10,
    hull: 60, hullMax: 60, collides: true,
    data: { borrowedSunCarrierId: C.carrierId, persistenceOwner: C.owner, stationId: C.stationId },
  });
}

test('D R032 alloc: _find tied carriers fail closed; removal rebinds; sole respawn wins', () => {
  const { sim, sys, carrier, materialize } = boot();
  const c = materialize();
  assert.ok(c);
  sys._binding = null;
  const imp1 = carrierImpostor(sim, c.pos.x + 500);
  assert.equal(sys._find(), null, 'two live matches -> null, same as filter length 2');
  assert.equal(sys._binding, null, 'a tie binds nothing');
  sys.helpers.removeEntity(imp1.id);
  assert.equal(imp1.alive, false);
  assert.equal(sys._find(), c, 'sole live match rebinds the real carrier');
  assert.equal(sys._binding.entity, c);
  assert.equal(sys._binding.life, c.occupantGeneration);
  const imp2 = carrierImpostor(sim, c.pos.x + 600);
  c.alive = false;
  sys._binding = null;
  assert.equal(sys._find(), imp2, 'after the carrier dies, the sole remaining match wins');
  assert.equal(sys._binding.entity, imp2);
});

// ── Alloc: ensureSunBook mirrors pass (LANDED) ───────────────────────────────

test('E R032 alloc: mirrors normalize shrink/empty/recycle/re-enter, retained-old unchanged', () => {
  const { state } = boot();
  const row = (slot, state2, visitId = 1, entityId = null) =>
    ({ slot, state: state2, entityId, gen: null, visitId, lostAt: 0, respawnAt: 0 });
  const r0 = row(0, 'live'); const r1 = row(1, 'lost'); const r3 = row(3, 'live');
  state[SUN_BOOK_KEY] = freshSunBook();
  const b = state[SUN_BOOK_KEY];
  b.mirrors = [r0, row(2, 'stowed'), r1, row(0, 'live'), row(9, 'live'), 'junk', r3, row(1, 'live')];
  ensureSunBook(state);
  assert.deepEqual(b.mirrors.map((m) => m.slot), [0, 1, 3],
    'stowed/invalid/duplicate rows dropped, order preserved');
  assert.equal(b.mirrors[0], r0); assert.equal(b.mirrors[1], r1); assert.equal(b.mirrors[2], r3);
  const prev = b.mirrors;
  const prevIds = prev.slice();
  // Re-enter: a slot-2 row joins the book; ensure builds a NEW array.
  const r2 = row(2, 'live');
  b.mirrors.push(r2);
  ensureSunBook(state);
  assert.equal(b.mirrors.length, 4);
  assert.notEqual(b.mirrors, prev, 'retained array replaced, not mutated in place');
  assert.equal(prev.length, prevIds.length + 1, 'previous array changed only by this tests own push');
  assert.deepEqual(prev.slice(0, prevIds.length), prevIds, 'retained-old rows/identities unchanged');
  // Recycle: shrink back to a single retained row object.
  b.mirrors = [r3];
  ensureSunBook(state);
  assert.equal(b.mirrors.length, 1);
  assert.equal(b.mirrors[0], r3, 'row object recycled as-is');
  // Empty paths.
  b.mirrors = 'nope';
  ensureSunBook(state);
  assert.deepEqual(b.mirrors, []);
  b.mirrors = [];
  ensureSunBook(state);
  assert.deepEqual(b.mirrors, []);
  // Idempotent re-enter.
  b.mirrors = [r0, r1];
  ensureSunBook(state);
  const once = b.mirrors.slice();
  ensureSunBook(state);
  assert.deepEqual(b.mirrors, once);
  assert.equal(b.mirrors.length, 2);
});

test('E2 R032 alloc: hostile mirror floods cap at the ring size, junk-first still finds valids', () => {
  const { state } = boot();
  const row = (slot, visitId) => ({ slot, state: 'live', entityId: null, gen: null, visitId, lostAt: 0, respawnAt: 0 });
  state[SUN_BOOK_KEY] = freshSunBook();
  const b = state[SUN_BOOK_KEY];
  const valids = [row(0, 1), row(1, 1), row(2, 1), row(3, 1)];
  b.mirrors = [...valids, ...Array.from({ length: 5000 }, () => ({ slot: 99, state: 'live', visitId: 1 }))];
  ensureSunBook(state);
  assert.equal(b.mirrors.length, SUN_MIRRORS.count);
  assert.deepEqual(b.mirrors, valids);
  b.mirrors = [...Array.from({ length: 5000 }, () => 'junk'), row(2, 7), row(2, 8)];
  ensureSunBook(state);
  assert.equal(b.mirrors.length, 2, 'distinct visits per slot are distinct keys');
  assert.deepEqual(b.mirrors.map((m) => m.visitId), [7, 8]);
});

// ── Alloc: _registerProfile retained projection (STOP-COLD pin) ──────────────

test('F R032 alloc: re-registering replaces the sector projection without mutating the old one', () => {
  const { sim, state, sys, materialize } = boot();
  materialize();
  const carrierSectors = (sectors) => (Array.isArray(sectors) ? sectors : Object.values(sectors))
    .flatMap((s) => (s.stations || []).filter((st) => st.id === C.stationId).map(() => s.id));
  const a1 = state.content.sectors;
  const a1Json = JSON.stringify(a1);
  assert.deepEqual(carrierSectors(a1), [BERTHS[0].sectorId]);
  sys._registerProfile();
  const a2 = state.content.sectors;
  assert.notEqual(a2, a1, 'projection replaced wholesale');
  assert.equal(JSON.stringify(a1), a1Json, 'retained-old projection unchanged by the second register');
  assert.deepEqual(carrierSectors(a2), [BERTHS[0].sectorId], 'still exactly one carrier station');
  const a2Json = JSON.stringify(a2);
  sys._row.itineraryLeg = 1;
  sys._registerProfile();
  const a3 = state.content.sectors;
  assert.deepEqual(carrierSectors(a3), [BERTHS[1].sectorId], 'carrier moves to the new berth sector only');
  assert.equal(carrierSectors(a3).length, 1);
  assert.equal(JSON.stringify(a2), a2Json, 're-berthing did not mutate the previous projection');
  assert.deepEqual(carrierSectors(a2), [BERTHS[0].sectorId], 'previous projection still names the old berth');
});

// ── Alloc: readout showcase fuse (LANDED) ────────────────────────────────────

test('G R032 alloc: readout stock shrinks/empties with the market, retained snapshot unchanged', () => {
  const { state, sys, materialize, open } = boot();
  materialize();
  open();
  state.economy ||= { markets: {} };
  state.economy.markets ||= {};
  state.economy.markets[C.stationId] = {
    cmdty_food: { stock: 5.9 },
    cmdty_comp_hullplate: { stock: 0 },
  };
  const first = sys.readout();
  assert.deepEqual(first.stock.map((s) => s.id), ['cmdty_food', 'cmdty_comp_hullplate'],
    'showcase order kept, missing electronics excluded (stock 0 row is truthy, kept)');
  assert.deepEqual(first.stock.map((s) => s.stock), [5, 0]);
  for (const s of first.stock) assert.equal(typeof s.label, 'string');
  const retained = first.stock;
  state.economy.markets[C.stationId] = { cmdty_comp_hullplate: { stock: 2 } };
  const second = sys.readout();
  assert.deepEqual(second.stock.map((s) => s.id), ['cmdty_comp_hullplate']);
  assert.notEqual(second.stock, retained);
  assert.equal(retained.length, 2, 'retained-old snapshot not mutated by the later readout');
  assert.equal(retained[0].stock, 5);
  state.economy.markets[C.stationId] = {};
  assert.deepEqual(sys.readout().stock, [], 'empty market -> empty stock');
});

// ── Alloc: presentation sails fuse (LANDED) ──────────────────────────────────

test('H R032 alloc: presentation sails mirror live rows in order; retained snapshot unchanged', () => {
  const { sim, sys, state, carrier, materialize, open, liveMirrors } = boot();
  const c = materialize();
  open();
  sim.runTicks(2);
  const pres1 = borrowedSunPresentation(state, c);
  assert.ok(pres1);
  assert.deepEqual(pres1.sails.map((s) => s.slot), [0, 1, 2, 3]);
  assert.equal(pres1.sails.length, liveMirrors().length);
  const victim = sys._mirrorEnt(liveMirrors()[1]);
  victim.alive = false;
  const pres2 = borrowedSunPresentation(state, c);
  assert.deepEqual(pres2.sails.map((s) => s.slot), [0, 2, 3], 'dead sail drops out, order kept');
  assert.equal(pres1.sails.length, 4, 'retained-old presentation unchanged');
  assert.notEqual(pres2.sails, pres1.sails);
});

// ── Roster: _busy / _clearBerth boolean parity (STOP-COLD pins) ──────────────

test('I R032 roster: _clearBerth answers by collides+distance only, order-independent', () => {
  const { sim, state, sys, carrier, materialize } = boot();
  const c = materialize();
  const berthPos = { ...c.pos };
  sys._retire();
  assert.equal(sys._clearBerth(), true, 'retired carrier + far player: berth clear');
  const blocker = sim.spawn({
    type: 'ship', team: 1, pos: { ...berthPos }, radius: 12, mass: 10,
    hull: 50, hullMax: 50, collides: true,
  });
  assert.equal(sys._clearBerth(), false, 'colliding body on the berth blocks');
  state.entityList.reverse();
  assert.equal(sys._clearBerth(), false, 'list order does not change the boolean');
  blocker.pos.x = -99999; blocker.pos.z = -99999;
  assert.equal(sys._clearBerth(), true);
  sim.spawn({
    type: 'ship', team: 1, pos: { ...berthPos }, radius: 12, mass: 10,
    hull: 50, hullMax: 50, collides: false,
  });
  assert.equal(sys._clearBerth(), true, 'collides:false body never blocks');
  sim.spawn({
    type: 'ship', team: 1, pos: { ...berthPos }, radius: 12, mass: 10,
    hull: 50, hullMax: 50, collides: true, data: { persistenceOwner: C.owner },
  });
  assert.equal(sys._clearBerth(), false, 'no owner exclusion here (unlike _busy): own asset still blocks spawning');
});

test('I2 R032 roster: _busy excludes sun-owned bodies and answers true while docked', () => {
  const { sim, state, sys, carrier, materialize, open } = boot();
  const c = materialize();
  open();
  sim.runTicks(2);
  assert.equal(sys._busy(), false, 'sails are sun-owned; player is far');
  const foreign = sim.spawn({
    type: 'ship', team: 1, pos: { ...c.pos }, radius: 12, mass: 10,
    hull: 50, hullMax: 50, collides: true,
  });
  assert.equal(sys._busy(), true, 'foreign hull on the berth holds the visit');
  foreign.pos.x = -99999; foreign.pos.z = -99999;
  assert.equal(sys._busy(), false);
  sim.spawn({
    type: 'ship', team: 1, pos: { ...c.pos }, radius: 12, mass: 10,
    hull: 50, hullMax: 50, collides: true, data: { persistenceOwner: C.owner },
  });
  assert.equal(sys._busy(), false, 'sun-owned body on the berth does not stall the fold');
  foreign.data = { persistenceOwner: C.owner };
  foreign.pos.x = c.pos.x; foreign.pos.z = c.pos.z;
  assert.equal(sys._busy(), false, 'newly-owned foreign body is excluded too');
  state.ui.docked = true;
  state.ui.dockedStationId = C.stationId;
  assert.equal(sys._busy(), true, 'docked business always holds the berth');
});

// ── Roster: _tickGlass any-type expiry sweep (STOP-COLD pin) ─────────────────

test('J R032 roster: glass sweep removes expired shards of any type, keeps fresh ones', () => {
  const { sim, state, sys, materialize, open } = boot();
  materialize();
  open();
  sim.runTicks(2);
  const shard = (type, expiresAt) => sim.spawn({
    type, team: 0, pos: { x: -5000, z: -5000 }, radius: 4, mass: 6,
    hull: 10, hullMax: 10, collides: true,
    data: { sunGlass: { visitId: sys._row.visitId, expiresAt }, persistenceOwner: C.owner },
  });
  const fresh = shard('payload', state.simTime + 40);
  const expired = shard('payload', state.simTime - 1);
  const punned = shard('ship', state.simTime - 1);
  sim.runTicks(3);
  assert.equal(fresh.alive, true, 'unexpired shard survives');
  assert.equal(expired.alive, false, 'expired payload shard swept');
  assert.equal(punned.alive, false, 'expired ship-typed sunGlass also swept (data-keyed, not type-keyed)');
});
