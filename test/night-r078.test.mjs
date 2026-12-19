// R078 pin: latchNineTender.sync fused its three roster enumerations into one pass per
// phase (published stations lane, or one cold entityList pass reducing stations + foreign
// latch actors + placement blockers; indexed spawn scan = one pass instead of two .some
// walks). Enumeration counting uses a Proxy over the live entityList: every numeric-index
// read is one roster visit. Before the fusion an indexed spawn attempt read ~2n indices
// (two full .some walks) and a cold attempt ~3n (fallback filter + two .some walks); after
// it, one pass reads ~n. The bound below (1.5n + slack for the spawn append itself) fails
// on the old code for both lanes and passes on the fused code, while every behavioural
// assertion pins the exact predicates, order, and fallbacks of the original walks.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createSimulation } from '../src/core/sim.js';
import { makeBudgetApi } from '../src/systems/spawnBudget.js';
import { createLatchTenderOwner, latchServicePlacement } from '../src/systems/latchNineTender.js';
import { isLatchActor, LATCH_ACTOR_KEY } from '../src/data/latchNineIdentity.js';
import { LATCH_RADIUS } from '../src/data/latchNineBody.js';
import { SECTOR_ANCHORS } from '../src/data/sectorAnchors.js';
import { sectorLocalToGlobalForSector } from '../src/data/sectorCoordinates.js';
const SECTOR = 'sector_tethys_junction';

function setup() {
  const sim = createSimulation({ seed: 909, systems: [] }), state = sim.state;
  state.mode = 'flight'; state.world.currentSectorId = SECTOR; state.world.enterSerial = 1;
  state.ui = { docked: false }; state.factions = {};
  const anchor = SECTOR_ANCHORS[SECTOR].stations.find(x => x.id === 'station_tethys');
  const pos = sectorLocalToGlobalForSector(anchor.pos, SECTOR);
  const station = sim.spawn({ type: 'station', pos, vel: { x: 0, z: 0 }, radius: 90, collides: true, physicsBody: { dynamic: false, mass: 1e8, shape: 'ball', radius: 90 }, data: { stationId: 'station_tethys', dockRadius: 90, archetypeGlb: anchor.archetypeGlb, collisionProxy: 'helios_trade_hub' } });
  const helpers = { ...sim.helpers, spawnBudget: makeBudgetApi(state) };
  const owner = createLatchTenderOwner({ state, helpers }, { promoted: () => true, memory: () => ({ destroyed: false }) });
  const body = { dynamic: false, mass: 10, shape: 'ball', radius: 2 };
  const filler = (x, z, extra = {}) => sim.spawn({ type: 'prop', name: 'filler', pos: { x, y: 0, z }, vel: { x: 0, y: 0, z: 0 }, rot: 0, angVel: 0, radius: 2, mass: 10, hull: 10, hullMax: 10, collides: true, physicsBody: { ...body }, ...extra });
  const foreignLatch = (x, z) => sim.spawn({ type: 'prop', name: 'foreign', pos: { x, y: 0, z }, vel: { x: 0, y: 0, z: 0 }, rot: 0, angVel: 0, radius: 2, mass: 10, hull: 10, hullMax: 10, collides: true, physicsBody: { ...body }, data: { role: 'latch_nine', placeId: 'place_latch_nine', identityKey: LATCH_ACTOR_KEY } });
  const far = i => ({ x: pos.x + 4000 + i * 10, z: pos.z + 4000 });
  const populate = n => { for (let i = 0; i < n; i++) { const p = far(i); filler(p.x, p.z); } };
  const placement = () => latchServicePlacement(station);
  const tender = () => state.entityList.find(e => e.alive && isLatchActor(e)) || null;
  const close = () => { owner.destroy(); sim.dispose(); };
  return { sim, state, station, helpers, owner, filler, foreignLatch, far, populate, placement, tender, close, pos };
}

// Wrap the live list so every numeric-index read (one roster visit by any pass, .some
// included) is counted. One extra core spawn afterwards lets the entity index reconcile
// onto the proxy during setup, so the measured sync pays no rebuild reads.
function instrument(h) {
  const counter = { gets: 0 };
  h.state.entityList = new Proxy(h.state.entityList, {
    get(t, p, r) {
      if (typeof p === 'string' && /^\d+$/.test(p)) counter.gets++;
      return Reflect.get(t, p, r);
    },
  });
  h.filler(h.pos.x + 9000, h.pos.z + 9000);
  counter.gets = 0;
  return counter;
}
const onePassBound = n => n + Math.floor(n / 2) + 16;

test('indexed lane: spawn attempt enumerates the roster once, steady sync enumerates zero', () => {
  const h = setup();
  try {
    h.populate(48);
    const counter = instrument(h);
    const n = h.state.entityList.length;
    counter.gets = 0;
    const got = h.owner.sync();
    const gets = counter.gets;
    assert.equal(got, h.tender());
    assert(got && isLatchActor(got));
    assert.equal(h.helpers.spawnBudget.current(), 1);
    assert.deepEqual({ x: got.pos.x, z: got.pos.z }, { x: h.placement().pos.x, z: h.placement().pos.z });
    assert(gets <= onePassBound(n), `indexed spawn attempt read ${gets} of ${n} rows (old code: ~${2 * n})`);
    counter.gets = 0;
    assert.equal(h.owner.sync(), got);
    assert(counter.gets <= 8, `steady sync read ${counter.gets} list rows through the lane`);
    assert.equal(h.helpers.spawnBudget.current(), 1);
  } finally { h.close(); }
});

test('cold fallback without a stations lane: one pass covers stations, latch scan, and blockers', () => {
  const h = setup();
  try {
    h.populate(48);
    const counter = instrument(h);
    h.state.entityIndex.stations = undefined;
    const n = h.state.entityList.length;
    counter.gets = 0;
    const got = h.owner.sync();
    const gets = counter.gets;
    assert.equal(got, h.tender());
    assert(got && isLatchActor(got));
    assert.equal(h.helpers.spawnBudget.current(), 1);
    assert(gets <= onePassBound(n), `cold spawn attempt read ${gets} of ${n} rows (old code: ~${3 * n})`);
  } finally { h.close(); }
});

test('shuffled roster: spawn and placement-block outcomes are order-independent', () => {
  const ok = setup();
  try {
    ok.populate(24);
    ok.state.entityList.reverse();
    const got = ok.owner.sync();
    assert(got && isLatchActor(got));
    assert.equal(ok.tender(), got);
  } finally { ok.close(); }
  const blocked = setup();
  try {
    const p = blocked.placement();
    const blocker = blocked.filler(p.pos.x, p.pos.z); // spawned first, shuffled last below
    blocked.populate(24);
    blocked.state.entityList.reverse();
    assert.equal(blocked.state.entityList.at(-2), blocker); // second from the end after the shuffle
    assert.equal(blocked.owner.sync(), null);
    assert.equal(blocked.tender(), null);
    assert.equal(blocked.helpers.spawnBudget.current(), 0);
  } finally { blocked.close(); }
});

test('edge overlap: exact threshold spawns, just inside blocks, non-collider never blocks', () => {
  const at = setup();
  try {
    const p = at.placement(), r = 3, edge = LATCH_RADIUS + r + 4;
    const b = at.filler(p.pos.x + edge, p.pos.z);
    b.radius = r; // the predicate reads the live radius field
    assert(at.owner.sync(), 'distance == threshold is not < threshold, so no blocker');
  } finally { at.close(); }
  const inside = setup();
  try {
    const p = inside.placement(), r = 3, edge = LATCH_RADIUS + r + 4;
    inside.filler(p.pos.x + edge - 0.5, p.pos.z).radius = r;
    assert.equal(inside.owner.sync(), null);
    assert.equal(inside.tender(), null);
  } finally { inside.close(); }
  const ghost = setup();
  try {
    const p = ghost.placement();
    ghost.filler(p.pos.x, p.pos.z, { collides: false });
    assert(ghost.owner.sync(), 'collides:false at the placement centre does not block');
  } finally { ghost.close(); }
});

test('late spawns: removing a blocker or a foreign latch actor admits the next sync', () => {
  const byBlocker = setup();
  try {
    const p = byBlocker.placement();
    const blocker = byBlocker.filler(p.pos.x, p.pos.z);
    assert.equal(byBlocker.owner.sync(), null);
    byBlocker.helpers.removeEntity(blocker.id);
    const got = byBlocker.owner.sync();
    assert(got && isLatchActor(got));
  } finally { byBlocker.close(); }
  const byLatch = setup();
  try {
    const f = byLatch.far(7);
    const foreign = byLatch.foreignLatch(f.x, f.z); // far away: only the latch clause can block
    assert.equal(byLatch.owner.sync(), null);
    assert.equal(byLatch.tender(), foreign);
    byLatch.helpers.removeEntity(foreign.id);
    const got = byLatch.owner.sync();
    assert(got && got !== foreign && isLatchActor(got));
    assert.equal(byLatch.helpers.spawnBudget.current(), 1);
  } finally { byLatch.close(); }
});

test('stationary large body blocks by radius extent, not centre distance', () => {
  const big = setup();
  try {
    const p = big.placement();
    big.filler(p.pos.x + 400, p.pos.z).radius = 500; // centre 400 away, extent reaches the placement
    assert.equal(big.owner.sync(), null);
    assert.equal(big.tender(), null);
  } finally { big.close(); }
  const small = setup();
  try {
    const p = small.placement();
    small.filler(p.pos.x + 100, p.pos.z, { radius: 2 }); // beyond LATCH_RADIUS + 2 + 4
    assert(small.owner.sync());
  } finally { small.close(); }
});

test('coverage: dead rows and map-unindexed rows neither block nor get adopted', () => {
  const h = setup();
  try {
    const p = h.placement();
    const deadStation = h.sim.spawn({ type: 'station', pos: { x: h.pos.x + 800, y: 0, z: h.pos.z }, vel: { x: 0, z: 0 }, radius: 90, collides: true, physicsBody: { dynamic: false, mass: 1e8, shape: 'ball', radius: 90 }, data: { stationId: 'station_tethys', dockRadius: 90 } });
    deadStation.alive = false;
    const deadLatch = h.foreignLatch(p.pos.x, p.pos.z);
    deadLatch.alive = false;
    const deadBlocker = h.filler(p.pos.x, p.pos.z);
    deadBlocker.alive = false;
    const f = h.far(3);
    const unmapped = h.foreignLatch(f.x, f.z);
    h.state.entities.delete(unmapped.id); // in the list, absent from the map: predicate requires identity
    const got = h.owner.sync();
    assert(got && isLatchActor(got) && got !== unmapped && got !== deadLatch);
    assert.equal(h.owner.entity, got);
    assert.equal(h.state.entityList.filter(e => e.alive && isLatchActor(e) && h.state.entities.get(e.id) === e).length, 1);
  } finally { h.close(); }
});

test('station gate and admission guard preserved, then late admission spawns', () => {
  const dup = setup();
  try {
    const second = dup.sim.spawn({ type: 'station', pos: { x: dup.pos.x + 800, y: 0, z: dup.pos.z }, vel: { x: 0, z: 0 }, radius: 90, collides: true, physicsBody: { dynamic: false, mass: 1e8, shape: 'ball', radius: 90 }, data: { stationId: 'station_tethys', dockRadius: 90 } });
    assert.equal(dup.owner.sync(), null);
    assert.equal(dup.helpers.spawnBudget.current(), 0);
    dup.helpers.removeEntity(second.id);
    assert(dup.owner.sync());
  } finally { dup.close(); }
  const gust = setup();
  try {
    gust.state.mode = 'menu';
    assert.equal(gust.owner.sync(), null);
    assert.equal(gust.helpers.spawnBudget.current(), 0);
    gust.state.mode = 'flight';
    assert(gust.owner.sync());
    const spawned = gust.owner.entity;
    assert(spawned && isLatchActor(spawned));
    gust.helpers.removeEntity(gust.station.id);
    assert.equal(gust.owner.sync(), null);
    assert.equal(gust.owner.entity, null);
    assert.equal(gust.helpers.spawnBudget.current(), 0);
  } finally { gust.close(); }
});
