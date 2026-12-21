// test/night-x35.test.mjs — X35 'Plant activation and local membership'.
// PL-259 and PL-355 each walked the whole room roster twice per cargo:jettisoned
// (needy scan, then pod scan). They now take one live plantRoomBodies pass per
// jettison and evaluate both disjoint predicates per body. PL-362 (one indexed
// station walk per settle/greet scope, different predicates) and PL-207 (one
// entityList walk per accumulated second; mend walks the stash ledger) already
// walk once per scope, so they keep their walks verbatim. These pins drive the
// real bus producers and hand-checked oracles from the base scans: nearest
// wins with last-tie wins in roster order, Map order beats entityList order,
// an empty Map roster stays empty, served pods are never re-offered, a
// transferred room and a replaced station are re-read fresh, a body removed
// mid-walk is skipped, a body spawned mid-walk is visited, ordinary update()
// ticks read no roster, and each jettison reads the roster values once
// (the base read them twice).
import test from 'node:test';
import assert from 'node:assert/strict';
import { createBus } from '../src/core/eventBus.js';
import { hash32 } from '../src/core/rng.js';
import {
  createPl259SpareAndShare, PL_259_OFFER_STAMP,
  PLANTS_SPARE_CHALK_EVENT,
} from '../src/systems/plants/pl259SpareAndShare.js';
import {
  createPl355TheUnit, UNIT_TUNING, PLANTS_UNIT_EVENT,
} from '../src/systems/plants/pl355TheUnit.js';
import {
  createPl362NameOnPlate, PLANTS_PLATE_EVENT, PLANTS_COUNTERFEIT_EVENT, realOwnerName,
} from '../src/systems/plants/pl362NameOnPlate.js';
import {
  weldersSparksPlant, WELDERS_SPARKS_TUNING, WELDERS_SPARKS_EVENT,
} from '../src/systems/plants/weldersSparksPlant.js';

class CountingMap extends Map {
  constructor() { super(); this.valuesCalls = 0; }
  values() { this.valuesCalls += 1; return super.values(); }
}

function rigBase(entities) {
  const bus = createBus();
  const events = [];
  const emit = bus.emit.bind(bus);
  bus.emit = (event, payload) => { events.push({ event, payload }); return emit(event, payload); };
  const state = {
    mode: 'flight', simTime: 1000, tick: 60000, playerId: 'p1',
    entities, entityList: [], entityIndex: { stations: [] },
    world: { currentSectorId: 's1' }, meta: { seed: 7 },
  };
  const spawns = [];
  let seq = 9000;
  const helpers = {
    spawnEntity(spec) {
      const ent = {
        id: `spawn${seq++}`, alive: true, ...spec,
        pos: { ...(spec.pos || { x: 0, z: 0 }) }, vel: { ...(spec.vel || { x: 0, z: 0 }) },
        data: { ...(spec.data || {}) },
      };
      spawns.push(ent);
      if (state.entities && typeof state.entities.set === 'function') state.entities.set(ent.id, ent);
      state.entityList.push(ent);
      return ent;
    },
    removeEntity(id) {
      const ent = state.entities?.get?.(id);
      if (ent) ent.alive = false;
      state.entities?.delete?.(id);
      const i = state.entityList.findIndex((e) => e && e.id === id);
      if (i >= 0) state.entityList.splice(i, 1);
    },
    voice: { say(u) { events.push({ event: 'voice:say', payload: u }); } },
  };
  const addBoth = (e) => { state.entities.set(e.id, e); state.entityList.push(e); return e; };
  const player = { id: 'p1', type: 'ship', alive: true, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, data: {} };
  return { bus, events, state, helpers, spawns, addBoth, player };
}
const ship = (id, x, data = {}) => ({
  id, type: 'ship', alive: true, pos: { x, z: 0 }, vel: { x: 0, z: 0 }, data,
});
const needyShip = (id, x) => ship(id, x, { disabled: true });
const pod = (id, x) => ({
  id, type: 'payload', alive: true, pos: { x, z: 0 }, vel: { x: 0, z: 0 },
  data: { jettisonedCargo: { commodityId: 'cmdty_ore_iron' } },
});
const ofKind = (events, name, kind) => events.filter(
  (e) => e.event === name && (kind == null || (e.payload && e.payload.kind === kind)),
);

// ---------------------------------------------------------------- pl259
test('pl259: one pass picks nearest needy and pod, last tie wins, healthy/far ignored', () => {
  const entities = new Map();
  const r = rigBase(entities);
  r.addBoth(r.player);
  r.addBoth(ship('healthy', 10));
  r.addBoth(needyShip('nFar', 300));
  r.addBoth(needyShip('nA', 100));
  r.addBoth(needyShip('nB', 50));
  r.addBoth(needyShip('nC', 50));
  r.addBoth(pod('podFar', 80));
  r.addBoth(pod('podA', 20));
  r.addBoth(pod('podB', 20));
  const plant = createPl259SpareAndShare();
  plant.init({ state: r.state, bus: r.bus, helpers: r.helpers });
  try {
    r.bus.emit('cargo:jettisoned', { commodityId: 'cmdty_ore_iron' });
    const byId = (id) => entities.get(id);
    assert.equal(byId('podB').data[PL_259_OFFER_STAMP], 'nC', 'tie goes to the last minimal body in roster order');
    assert.equal(byId('podA').data[PL_259_OFFER_STAMP], undefined, 'earlier tied pod not offered');
    assert.equal(plant._offers.get('podB')?.forHullId, 'nC');
    assert.equal(plant._offers.size, 1);
  } finally { plant.destroy(); }
});

test('pl259: roster reads once per jettison (base read values twice)', () => {
  const entities = new CountingMap();
  const r = rigBase(entities);
  r.addBoth(r.player);
  r.addBoth(needyShip('n1', 40));
  const fresh = pod('pod1', 15);
  r.addBoth(fresh);
  const plant = createPl259SpareAndShare();
  plant.init({ state: r.state, bus: r.bus, helpers: r.helpers });
  try {
    entities.valuesCalls = 0;
    r.bus.emit('cargo:jettisoned', { commodityId: 'cmdty_ore_iron' });
    assert.equal(entities.valuesCalls, 1, 'need+pod share one roster read');
    assert.equal(fresh.data[PL_259_OFFER_STAMP], 'n1');
    plant.update(1);
    assert.equal(entities.valuesCalls, 1, 'ordinary update with no chalks reads no roster');
    r.state.mode = 'docked';
    const pod2 = pod('pod2', 10);
    r.addBoth(pod2);
    entities.valuesCalls = 0;
    r.bus.emit('cargo:jettisoned', { commodityId: 'cmdty_ore_iron' });
    assert.equal(pod2.data[PL_259_OFFER_STAMP], undefined, 'docked jettison offers nothing');
    assert.equal(entities.valuesCalls, 0, 'docked guard returns before any roster read');
  } finally { plant.destroy(); }
});

test('pl259: Map insertion order beats entityList order; empty Map stays empty', () => {
  const entities = new Map();
  const r = rigBase(entities);
  const nA = needyShip('nA', 50);
  const nC = needyShip('nC', 50);
  const podA = pod('podA', 20);
  const podC = pod('podC', 20);
  entities.set('p1', r.player); entities.set('nA', nA); entities.set('nC', nC);
  entities.set('podA', podA); entities.set('podC', podC);
  r.state.entityList = [podC, podA, nC, nA, r.player];
  const plant = createPl259SpareAndShare();
  plant.init({ state: r.state, bus: r.bus, helpers: r.helpers });
  try {
    r.bus.emit('cargo:jettisoned', { commodityId: 'cmdty_ore_iron' });
    assert.equal(podC.data[PL_259_OFFER_STAMP], 'nC', 'Map order decides ties, not entityList order');
    assert.equal(podA.data[PL_259_OFFER_STAMP], undefined);
  } finally { plant.destroy(); }

  const empty = new Map([['p1', { ...r.player, pos: { x: 0, z: 0 } }]]);
  const r2 = rigBase(empty);
  const needy2 = needyShip('n1', 10);
  const pod2 = pod('pod1', 10);
  r2.state.entityList = [r2.player, needy2, pod2];
  const plant2 = createPl259SpareAndShare();
  plant2.init({ state: r2.state, bus: r2.bus, helpers: r2.helpers });
  try {
    r2.bus.emit('cargo:jettisoned', { commodityId: 'cmdty_ore_iron' });
    assert.equal(pod2.data[PL_259_OFFER_STAMP], undefined, 'empty Map roster is not rescued by entityList');
    assert.equal(plant2._offers.size, 0);
  } finally { plant2.destroy(); }
});

test('pl259: entityList fallback order decides ties when entities has no values', () => {
  const player = { id: 'p1', type: 'ship', alive: true, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, data: {} };
  const n1 = needyShip('n1', 50);
  const n2 = needyShip('n2', 50);
  const pod1 = pod('pod1', 20);
  const pod2 = pod('pod2', 20);
  const state = {
    mode: 'flight', simTime: 1000, tick: 60000, playerId: 'p1',
    entities: { get: (id) => (id === 'p1' ? player : null) },
    entityList: [player, n1, n2, pod1, pod2],
    entityIndex: { stations: [] }, world: { currentSectorId: 's1' },
  };
  const bus = createBus();
  const plant = createPl259SpareAndShare();
  plant.init({ state, bus, helpers: {} });
  try {
    bus.emit('cargo:jettisoned', { commodityId: 'cmdty_ore_iron' });
    assert.equal(pod2.data[PL_259_OFFER_STAMP], 'n2', 'list order, last tie wins');
    assert.equal(pod1.data[PL_259_OFFER_STAMP], undefined);
  } finally { plant.destroy(); }
});

test('pl259: served pod is never re-offered; the fresh farther pod is', () => {
  const entities = new Map();
  const r = rigBase(entities);
  r.addBoth(r.player);
  r.addBoth(needyShip('n1', 40));
  const servedPod = pod('servedPod', 10);
  const freshPod = pod('freshPod', 30);
  r.addBoth(servedPod); r.addBoth(freshPod);
  const plant = createPl259SpareAndShare();
  plant.init({ state: r.state, bus: r.bus, helpers: r.helpers });
  try {
    r.bus.emit('cargo:jettisoned', { commodityId: 'cmdty_ore_iron' });
    assert.equal(servedPod.data[PL_259_OFFER_STAMP], 'n1');
    r.bus.emit('pickup:collected', { pickupId: 'servedPod', collectorId: 'n1' });
    assert.equal(ofKind(r.events, PLANTS_SPARE_CHALK_EVENT).length, 0);
    r.bus.emit('cargo:jettisoned', { commodityId: 'cmdty_ore_iron' });
    assert.equal(freshPod.data[PL_259_OFFER_STAMP], 'n1', 'fresh pod offered');
    assert.equal(plant._offers.has('servedPod'), false, 'served pod not re-offered even though nearest');
    assert.equal(plant._offers.get('freshPod')?.forHullId, 'n1');
  } finally { plant.destroy(); }
});

test('pl259: transferred room is re-read fresh after sector:exit', () => {
  const entities = new Map();
  const r = rigBase(entities);
  r.addBoth(r.player);
  r.addBoth(needyShip('nOld', 30));
  const oldPod = pod('oldPod', 10);
  r.addBoth(oldPod);
  const plant = createPl259SpareAndShare();
  plant.init({ state: r.state, bus: r.bus, helpers: r.helpers });
  try {
    r.bus.emit('cargo:jettisoned', { commodityId: 'cmdty_ore_iron' });
    assert.equal(oldPod.data[PL_259_OFFER_STAMP], 'nOld');
    r.bus.emit('sector:exit', {});
    const room2 = new Map();
    const player2 = { ...r.player, pos: { x: 0, z: 0 }, data: {} };
    const needy2 = needyShip('nNew', 25);
    const pod2 = pod('newPod', 5);
    room2.set('p1', player2); room2.set('nNew', needy2); room2.set('newPod', pod2);
    r.state.entities = room2;
    r.state.entityList = [player2, needy2, pod2];
    r.bus.emit('cargo:jettisoned', { commodityId: 'cmdty_ore_iron' });
    assert.equal(pod2.data[PL_259_OFFER_STAMP], 'nNew', 'new room bodies, not the old room roster');
    assert.equal(plant._offers.get('newPod')?.forHullId, 'nNew');
    assert.equal(plant._offers.has('oldPod'), false);
  } finally { plant.destroy(); }
});

test('pl259: body removed mid-walk is skipped; body spawned mid-walk is visited', () => {
  { // removal: reading the early needy deletes the only pod before its visit
    const entities = new Map();
    const r = rigBase(entities);
    r.addBoth(r.player);
    const victim = pod('victim', 10);
    let fired = false;
    const pos = { z: 0 };
    Object.defineProperty(pos, 'x', {
      get() { if (!fired) { fired = true; entities.delete('victim'); } return 60; },
    });
    const early = { id: 'n1', type: 'ship', alive: true, pos, vel: { x: 0, z: 0 }, data: { disabled: true } };
    entities.set('n1', early); r.state.entityList.push(early);
    entities.set('victim', victim); r.state.entityList.push(victim);
    const plant = createPl259SpareAndShare();
    plant.init({ state: r.state, bus: r.bus, helpers: r.helpers });
    try {
      r.bus.emit('cargo:jettisoned', { commodityId: 'cmdty_ore_iron' });
      assert.equal(victim.data[PL_259_OFFER_STAMP], undefined, 'removed-before-visit pod skipped (live iterator)');
      assert.equal(plant._offers.size, 0);
    } finally { plant.destroy(); }
  }
  { // spawn: reading the early needy inserts a closer pod; the live walk visits it
    const entities = new Map();
    const r = rigBase(entities);
    r.addBoth(r.player);
    const oldPod = pod('oldPod', 30);
    const newPod = pod('newPod', 5);
    let fired = false;
    const pos = { z: 0 };
    Object.defineProperty(pos, 'x', {
      get() {
        if (!fired) { fired = true; entities.set('newPod', newPod); r.state.entityList.push(newPod); }
        return 60;
      },
    });
    const early = { id: 'n1', type: 'ship', alive: true, pos, vel: { x: 0, z: 0 }, data: { disabled: true } };
    entities.set('n1', early); r.state.entityList.push(early);
    entities.set('oldPod', oldPod); r.state.entityList.push(oldPod);
    const plant = createPl259SpareAndShare();
    plant.init({ state: r.state, bus: r.bus, helpers: r.helpers });
    try {
      r.bus.emit('cargo:jettisoned', { commodityId: 'cmdty_ore_iron' });
      assert.equal(newPod.data[PL_259_OFFER_STAMP], 'n1', 'just-spawned pod visited in the same pass');
      assert.equal(oldPod.data[PL_259_OFFER_STAMP], undefined, 'closer spawned pod beats the older one');
    } finally { plant.destroy(); }
  }
});

test('pl259: dock chalk stamps the replacement station, never the stale body', () => {
  const entities = new Map();
  const r = rigBase(entities);
  r.addBoth(r.player);
  r.addBoth(needyShip('n1', 40));
  r.addBoth(pod('pod1', 10));
  const stale = {
    id: 'staleBody', type: 'station', alive: true, pos: { x: 500, z: 0 },
    data: { stationId: 'dock1', dockRadius: 90 },
  };
  r.addBoth(stale);
  r.state.entityIndex.stations = [stale];
  const plant = createPl259SpareAndShare();
  plant.init({ state: r.state, bus: r.bus, helpers: r.helpers });
  try {
    r.bus.emit('cargo:jettisoned', { commodityId: 'cmdty_ore_iron' });
    r.bus.emit('pickup:collected', { pickupId: 'pod1', collectorId: 'n1' });
    // Station replacement mid-session: same stationId, fresh body and pos.
    r.helpers.removeEntity('staleBody');
    r.state.entityIndex.stations = r.state.entityIndex.stations.filter((s) => s !== stale);
    const fresh = {
      id: 'freshBody', type: 'station', alive: true, pos: { x: 600, z: 0 },
      data: { stationId: 'dock1', dockRadius: 90 },
    };
    r.addBoth(fresh);
    r.state.entityIndex.stations.push(fresh);
    r.bus.emit('dock:range', { shipId: 'p1', stationId: 'dock1', inRange: true });
    assert.ok(Number.isFinite(fresh.data.plantsPl259PaidUntil)
      && fresh.data.plantsPl259PaidUntil > r.state.simTime, 'replacement station chalked PAID');
    assert.equal(stale.data.plantsPl259PaidUntil, undefined, 'stale station body untouched');
    const chalked = ofKind(r.events, PLANTS_SPARE_CHALK_EVENT);
    assert.equal(chalked.length, 1);
    assert.equal(chalked[0].payload.stationId, 'dock1');
    const chalk = r.spawns.find((e) => e.data && e.data.plantsPl259Chalk);
    assert.ok(chalk, 'chalk prop spawned');
    assert.ok(Math.hypot(chalk.pos.x - 600, chalk.pos.z) < 200, 'chalk stands by the replacement station');
  } finally { plant.destroy(); }
});

// ---------------------------------------------------------------- pl355
test('pl355: three gifts in one sector make the unit; roster read once per jettison', () => {
  const entities = new CountingMap();
  const r = rigBase(entities);
  r.addBoth(r.player);
  r.addBoth(needyShip('n1', 40));
  const plant = createPl355TheUnit();
  plant.init({ state: r.state, bus: r.bus, helpers: r.helpers });
  try {
    for (let i = 1; i <= 3; i++) {
      const gift = pod(`gift${i}`, 10 * i);
      r.addBoth(gift);
      entities.valuesCalls = 0;
      r.bus.emit('cargo:jettisoned', { commodityId: 'cmdty_ore_iron' });
      assert.equal(entities.valuesCalls, 1, `gift ${i}: one roster read`);
      assert.equal(plant._offers.get(`gift${i}`), 'n1');
      r.bus.emit('pickup:collected', { pickupId: `gift${i}`, collectorId: 'n1' });
    }
    const unit = ofKind(r.events, PLANTS_UNIT_EVENT, 'became');
    assert.equal(unit.length, 1, 'third gift in the window earns the unit');
    assert.equal(unit[0].payload.sectorId, 's1');
    const before = entities.valuesCalls;
    plant.update();
    assert.equal(entities.valuesCalls, before, 'ordinary update reads no roster');
  } finally { plant.destroy(); }
});

test('pl355: transferred room gift offers the new room bodies only', () => {
  const entities = new Map();
  const r = rigBase(entities);
  r.addBoth(r.player);
  r.addBoth(needyShip('nOld', 30));
  r.addBoth(pod('oldPod', 10));
  const plant = createPl355TheUnit();
  plant.init({ state: r.state, bus: r.bus, helpers: r.helpers });
  try {
    r.bus.emit('cargo:jettisoned', { commodityId: 'cmdty_ore_iron' });
    assert.equal(plant._offers.get('oldPod'), 'nOld');
    r.bus.emit('sector:exit', {});
    const room2 = new Map();
    const player2 = { ...r.player, pos: { x: 0, z: 0 }, data: {} };
    const needy2 = needyShip('nNew', 25);
    const pod2 = pod('newPod', 5);
    room2.set('p1', player2); room2.set('nNew', needy2); room2.set('newPod', pod2);
    r.state.entities = room2;
    r.state.entityList = [player2, needy2, pod2];
    r.bus.emit('cargo:jettisoned', { commodityId: 'cmdty_ore_iron' });
    assert.equal(plant._offers.get('newPod'), 'nNew', 'fresh room read after transfer');
    assert.equal(plant._offers.has('oldPod'), false);
  } finally { plant.destroy(); }
});

// ---------------------------------------------------------------- pl362
function rig362() {
  const entities = new Map();
  const r = rigBase(entities);
  r.state.simTime = 100;
  r.player.data = { callsign: 'TESTER' };
  r.addBoth(r.player);
  const plant = createPl362NameOnPlate();
  plant.init({ state: r.state, bus: r.bus, helpers: r.helpers });
  const station = (bodyId, x) => {
    const st = {
      id: bodyId, type: 'station', alive: true, pos: { x, z: 0 },
      data: { stationId: 'dock1', dockRadius: 90 },
    };
    r.addBoth(st);
    r.state.entityIndex.stations.push(st);
    return st;
  };
  const towShip = (id, x) => {
    const e = { id, type: 'ship', alive: true, pos: { x, z: 0 }, vel: { x: 0, z: 0 }, data: {} };
    r.addBoth(e);
    return e;
  };
  return { ...r, plant, station, towShip };
}
function holdTow(r, targetId, seconds) {
  r.bus.emit('tether:snapCatch', { targetId });
  r.state.simTime = 100;
  r.plant.update();
  r.state.simTime = 100 + seconds;
}

test('pl362: tow released inside the ring earns the mark; greeting flashes the replacement station', () => {
  const r = rig362();
  try {
    const stale = r.station('staleBody', 0);
    r.towShip('tow1', 10);
    holdTow(r, 'tow1', 9);
    r.bus.emit('massline:releaseValidated', { entityId: 'tow1' });
    r.plant.update();
    assert.equal(ofKind(r.events, PLANTS_PLATE_EVENT, 'mark_earned').length, 1, 'mark earned in sector s1');
    // Replace the station body, then dock: the greeting must land on the fresh body.
    r.helpers.removeEntity('staleBody');
    r.state.entityIndex.stations = r.state.entityIndex.stations.filter((s) => s !== stale);
    const fresh = r.station('freshBody', 0);
    r.bus.emit('dock:range', { shipId: 'p1', stationId: 'dock1', inRange: true });
    assert.equal(ofKind(r.events, PLANTS_PLATE_EVENT, 'greeted').length, 1);
    assert.equal(fresh.data.dockLampsFlashing, true, 'replacement station flashes');
    assert.equal(stale.data.dockLampsFlashing, undefined, 'stale station body untouched');
    const voice = r.events.filter((e) => e.event === 'voice:say');
    assert.equal(voice.length, 1);
    assert.match(voice[0].payload.text, /TESTER/, 'plates greet the earned callsign');
  } finally { r.plant.destroy(); }
});

test('pl362: towed hull dying on the line is fraud, never a mark; outside the ring earns nothing', () => {
  const dead = rig362();
  try {
    dead.station('stBody', 0);
    const towed = dead.towShip('tow1', 10);
    holdTow(dead, 'tow1', 5);
    towed.alive = false;
    dead.state.entities.delete('tow1');
    dead.bus.emit('entity:killed', { id: 'tow1' });
    assert.equal(ofKind(dead.events, PLANTS_COUNTERFEIT_EVENT, 'fake_receipt').length, 1);
    assert.equal(ofKind(dead.events, PLANTS_PLATE_EVENT, 'mark_earned').length, 0);
    dead.state.simTime = 110;
    dead.bus.emit('dock:range', { shipId: 'p1', stationId: 'dock1', inRange: true });
    const greeted = ofKind(dead.events, PLANTS_COUNTERFEIT_EVENT, 'greeted_owner');
    assert.equal(greeted.length, 1, 'plates greet the real owner loudly, once');
    assert.equal(greeted[0].payload.owner, realOwnerName('s1'));
  } finally { dead.plant.destroy(); }

  const far = rig362();
  try {
    far.station('stBody', 0);
    far.towShip('tow1', 5000);
    holdTow(far, 'tow1', 9);
    far.bus.emit('massline:releaseValidated', { entityId: 'tow1' });
    far.plant.update();
    assert.equal(ofKind(far.events, PLANTS_PLATE_EVENT, 'mark_earned').length, 0, 'outside every ring: no mark');
    far.bus.emit('dock:range', { shipId: 'p1', stationId: 'dock1', inRange: true });
    assert.equal(ofKind(far.events, PLANTS_PLATE_EVENT, 'greeted').length, 0);
    assert.equal(ofKind(far.events, PLANTS_COUNTERFEIT_EVENT, 'greeted_owner').length, 0);
  } finally { far.plant.destroy(); }
});

// ---------------------------------------------------------------- pl207
function weldersSeed(wantPass) {
  for (let seed = 1; seed < 50000; seed++) {
    if ((hash32(seed, 's1', 'pl207', 'spawn') % 100 < WELDERS_SPARKS_TUNING.spawnChancePct) === wantPass) return seed;
  }
  throw new Error('no welders seed');
}
function rig207(seed) {
  const entities = new Map();
  const r = rigBase(entities);
  r.state.simTime = 300;
  r.state.meta = { seed };
  r.addBoth(r.player);
  weldersSparksPlant.init({ state: r.state, bus: r.bus, helpers: r.helpers });
  const enter = () => r.bus.emit('sector:enter', { sectorId: 's1' });
  const spot = { x: 420, z: 120 };
  const stashPod = (id, x, data, vel = { x: 0, z: 0 }) => {
    const e = {
      id, type: 'payload', alive: true, pos: { x, z: 120 }, vel: { ...vel },
      hull: 5, hullMax: 20, data,
    };
    r.state.entityList.push(e);
    entities.set(id, e);
    return e;
  };
  const stashed = () => ofKind(r.events, WELDERS_SPARKS_EVENT, 'stashed').map((e) => e.payload.podId);
  return { ...r, enter, spot, stashPod, stashed };
}

test('pl207: failed spawn roll spawns nothing; passing roll posts Slate and the broken prop', () => {
  const fail = rig207(weldersSeed(false));
  try {
    fail.enter();
    assert.equal(fail.spawns.length, 0, 'activation chance unchanged: failed roll, no encounter');
    fail.state.simTime += 2;
    weldersSparksPlant.update(1);
    assert.equal(fail.stashed().length, 0);
  } finally { weldersSparksPlant.destroy(); }

  const pass = rig207(weldersSeed(true));
  try {
    pass.enter();
    assert.equal(pass.spawns.length, 2, 'Slate plus broken prop');
    assert.ok(pass.spawns.some((e) => e.data?.callsign === 'SLATE'));
  } finally { weldersSparksPlant.destroy(); }
});

test('pl207: accumulated-second gate, stash membership, list-order cap', () => {
  const r = rig207(weldersSeed(true));
  try {
    r.enter();
    const mine = r.stashPod('minePod', 430, { playerJettisonOrigin: { by: 'p1' }, ownerId: 'p1' });
    r.stashPod('stolenPod', 440, { ownerId: 'npc1', ownerName: 'OWNERONE' });
    r.stashPod('fastPod', 430, { playerJettisonOrigin: { by: 'p1' } }, { x: 100, z: 0 });
    r.stashPod('farPod', 1000, { playerJettisonOrigin: { by: 'p1' } });
    weldersSparksPlant.update(0.5);
    assert.deepEqual(r.stashed(), [], 'no roster walk before a full second accumulates');
    r.state.simTime += 0.5;
    weldersSparksPlant.update(0.5);
    assert.deepEqual(r.stashed(), ['minePod', 'stolenPod'], 'resting in-ring pods only, in list order');
    const stolenEv = ofKind(r.events, WELDERS_SPARKS_EVENT, 'stashed').find((e) => e.payload.podId === 'stolenPod');
    assert.equal(stolenEv.payload.stolen, true);
    assert.ok(mine, 'mine pod fixture live');
  } finally { weldersSparksPlant.destroy(); }

  const cap = rig207(weldersSeed(true));
  try {
    cap.enter();
    for (let i = 1; i <= 5; i++) cap.stashPod(`capPod${i}`, 430 + i, { playerJettisonOrigin: { by: 'p1' } });
    weldersSparksPlant.update(1);
    assert.deepEqual(cap.stashed(), ['capPod1', 'capPod2', 'capPod3', 'capPod4'],
      'ledger caps at maxStashRows in list order');
  } finally { weldersSparksPlant.destroy(); }
});

test('pl207: removing the just-stashed pod mid-walk defers the next pod to the next pass', () => {
  const r = rig207(weldersSeed(true));
  try {
    r.enter();
    r.stashPod('pod1', 430, { playerJettisonOrigin: { by: 'p1' } });
    r.stashPod('pod2', 440, { playerJettisonOrigin: { by: 'p1' } });
    r.stashPod('pod3', 450, { playerJettisonOrigin: { by: 'p1' } });
    r.bus.on(WELDERS_SPARKS_EVENT, (p) => {
      if (p && p.kind === 'stashed' && p.podId === 'pod1') r.helpers.removeEntity('pod1');
    });
    weldersSparksPlant.update(1);
    assert.deepEqual(r.stashed(), ['pod1', 'pod3'],
      'live list splice shifts pod2 past the cursor this pass (base behaviour)');
    r.state.simTime += 1;
    weldersSparksPlant.update(1);
    assert.deepEqual(r.stashed(), ['pod1', 'pod3', 'pod2'], 'deferred pod registers next pass');
  } finally { weldersSparksPlant.destroy(); }
});

test('pl207: stolen pod mends overnight and comes back engraved with the owner tag', () => {
  const r = rig207(weldersSeed(true));
  try {
    r.enter();
    const stolen = r.stashPod('stolenPod', 440, { ownerId: 'npc1', ownerName: 'OWNERONE' });
    weldersSparksPlant.update(1);
    assert.deepEqual(r.stashed(), ['stolenPod']);
    assert.equal(stolen.hull, 5);
    r.state.simTime += WELDERS_SPARKS_TUNING.repairNightS + 1;
    weldersSparksPlant.update(1);
    assert.equal(stolen.hull, 20, 'hull restored whole overnight');
    assert.equal(stolen.data.engravedTag, 'OWNERONE');
    assert.equal(ofKind(r.events, WELDERS_SPARKS_EVENT, 'mended_engraved').length, 1);
  } finally { weldersSparksPlant.destroy(); }
});
