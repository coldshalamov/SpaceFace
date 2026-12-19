import test from 'node:test';
import assert from 'node:assert/strict';
import {
  syncCaptainStandingOrders, noteStandingOrderCompletion, normalizeStandingOrders,
  reliefDestinations, reliefOfferShape,
} from '../src/systems/captainStandingOrders.js';
import { hash32 } from '../src/core/rng.js';
import { SECTORS } from '../src/data/sectors.js';

// Rigs mirror test/captain-standing-offer-reconciliation.test.mjs.
const info = { id: 'station_helios', name: 'Helios', factionId: 'faction_mts' };
const captain = id => ({ id, name: id, alive: true, outcomes: { rescued: 1 },
  homeStationId: info.id, orderDueAtS: 1800 });
const offerId = (id, cycle = 0) => `captain-order:${hash32(id).toString(36)}:${cycle}`;
function setup(n = 1) {
  const host = { state: { simTime: 1800, traffic: { captainRoster: Array.from({ length: n }, (_, i) => captain(`c${i}`)) },
    missions: { active: [], receipts: [], standingOrders: [], captainOrderCycles: {} } } };
  return { host, board: { slots: [] } };
}
const sync = rt => syncCaptainStandingOrders(rt.host, info, rt.board);
const ids = rt => rt.board.slots.map(row => row.id);

// One counted accessor seam per row copy: bag[label] is the getter's read count.
function countedRow(values, key, bag, label) {
  const row = { ...values };
  const value = values[key];
  let reads = 0;
  Object.defineProperty(row, key, { enumerable: true, configurable: true,
    get() { reads++; bag[label] = reads; return value; } });
  return row;
}

test('r114 lookup: membership tables read slots/active/receipts once per sync, not once per candidate', () => {
  const rt = setup(3);
  const bag = {};
  rt.board.slots = Array.from({ length: 4 }, (_, i) =>
    countedRow({ id: `f${i}`, source: 'ecology' }, 'id', bag, `slot${i}`));
  rt.host.state.missions.active = Array.from({ length: 3 }, (_, i) =>
    countedRow({ giverId: `g${i}` }, 'giverId', bag, `active${i}`));
  rt.host.state.missions.receipts = Array.from({ length: 2 }, (_, i) =>
    countedRow({ sourceOfferId: `r${i}` }, 'sourceOfferId', bag, `receipt${i}`));
  assert.equal(sync(rt), true);
  // Per-candidate some() scans read these 12/9/6 times; the once-per-sync tables read 4/3/2.
  assert.deepEqual([0, 1, 2, 3].map(i => bag[`slot${i}`]), [1, 1, 1, 1]);
  assert.deepEqual([0, 1, 2].map(i => bag[`active${i}`]), [1, 1, 1]);
  assert.deepEqual([0, 1].map(i => bag[`receipt${i}`]), [1, 1]);
  assert.deepEqual(ids(rt), ['f0', 'f1', 'f2', 'f3', offerId('c0'), offerId('c1'), offerId('c2')]);
});

test('r114 lookup: a slot-blocked candidate avoids looking at unrelated contracts or receipts', () => {
  const rt = setup(1);
  const bag = {};
  rt.board.slots = [countedRow({ id: offerId('c0'), source: 'ecology' }, 'id', bag, 'slot0')];
  rt.host.state.missions.active = [0, 1].map(i => countedRow({ giverId: `g${i}` }, 'giverId', bag, `active${i}`));
  rt.host.state.missions.receipts = [0, 1].map(i => countedRow({ sourceOfferId: `r${i}` }, 'sourceOfferId', bag, `receipt${i}`));
  assert.equal(sync(rt), false);
  // A match on the board is final.
  assert.equal(bag.slot0, 1);
  assert.deepEqual([bag.active0, bag.active1], [undefined, undefined]);
  assert.deepEqual([bag.receipt0, bag.receipt1], [undefined, undefined]);
  assert.deepEqual(ids(rt), [offerId('c0')]);
});

test('r114 lookup: duplicate roster rows for one captain admit a single tied offer', () => {
  const rt = setup(1);
  rt.host.state.traffic.captainRoster.push(captain('c0'));
  assert.equal(sync(rt), true);
  assert.deepEqual(ids(rt), [offerId('c0')]);
  assert.equal(sync(rt), false);
});

test('r114 lookup: tables are discarded with the sync — blockers removed between calls admit again', () => {
  const rt = setup(2);
  rt.host.state.missions.receipts = [{ sourceOfferId: offerId('c0') }];
  assert.equal(sync(rt), true);
  assert.deepEqual(ids(rt), [offerId('c1')]);
  rt.host.state.missions.receipts = [];
  rt.board.slots.splice(0, 1);
  assert.equal(sync(rt), true);
  assert.deepEqual(ids(rt), [offerId('c0'), offerId('c1')]);
});

test('r114 fuse: one preflight pass replaces the two slot filters (zero filter calls on the slots array)', () => {
  let filterCalls = 0;
  class CountedSlots extends Array {
    filter(...args) { filterCalls++; return super.filter(...args); }
  }
  const rt = setup(2);
  const slots = new CountedSlots();
  slots.push({ id: 'f0', source: 'ecology' }, { id: 'f1', source: 'ecology' });
  rt.board.slots = slots;
  assert.equal(sync(rt), true);
  assert.equal(filterCalls, 0); // the old filter pair called slots.filter twice here
  assert.equal(rt.board.slots, slots); // no removal: array identity retained
  assert.deepEqual([...ids(rt)], ['f0', 'f1', offerId('c0'), offerId('c1')]);
  assert.equal(sync(rt), false);
  assert.equal(filterCalls, 0);
  assert.equal(rt.board.slots, slots);
  rt.host.state.traffic.captainRoster[0].alive = false;
  assert.equal(sync(rt), true);
  assert.equal(filterCalls, 0);
  assert.notEqual(rt.board.slots, slots); // removal replaces the array once, order kept
  assert.deepEqual([...ids(rt)], ['f0', 'f1', offerId('c1')]);
});

test('r114 fuse: a sparse hole is a removal — the replacement array is dense and order is kept', () => {
  const rt = setup(0);
  const a = { id: 'a', source: 'ecology' }, b = { id: 'b', source: 'ecology' };
  rt.board.slots = [a, , b];
  assert.equal(rt.board.slots.length, 3);
  assert.equal(sync(rt), true);
  assert.equal(rt.board.slots.length, 2);
  assert.equal(0 in rt.board.slots && 1 in rt.board.slots, true);
  assert.deepEqual(ids(rt), ['a', 'b']);
  assert.equal(sync(rt), false);
});

test('r114 fuse: surviving standing rows counted in the same pass still fill capacity (legacy extras)', () => {
  const rt = setup(2);
  const bag = {};
  const legacy = [0, 1, 2].map(i => ({ id: `legacy${i}`, source: 'captainStandingOrder',
    cause: { tag: 'standing_client', standingOrderId: `desk${i}` } }));
  rt.board.slots = [...legacy];
  rt.host.state.missions.active = [countedRow({ giverId: 'c0' }, 'giverId', bag, 'active0')];
  assert.equal(sync(rt), false);
  assert.equal(rt.board.slots.length, 3);
  assert.equal(bag.active0, undefined); // capacity full: no membership table is built
});

test('r114 alloc: template copy reads each mission field once, keeps field order, skips undefined, clones', () => {
  const state = { simTime: 0, missions: { standingOrders: [], captainOrderCycles: {} } };
  const present = { factionId: 'faction_mts', destSectorId: 'sector_x', params: { cmdtyId: 'cmdty_food', qty: 2 },
    reward_cr: 300, riskTier: 2, duration_s: 60, distance: 12, economyTerms: { terms: 1 } };
  const absent = ['destStationId', 'collateral_cr', 'preloadedCargo', 'time_limit_s', 'minRep'];
  const reads = {};
  const mission = { id: 'm1', stationId: 'station_helios', type: 'cargo_delivery' };
  for (const key of [...Object.keys(present), ...absent]) {
    const value = present[key];
    let n = 0;
    Object.defineProperty(mission, key, { enumerable: true, configurable: true,
      get() { reads[key] = ++n; return value; } });
  }
  noteStandingOrderCompletion(state, mission);
  // filter().map() read every present field twice; the fused loop reads each field once.
  for (const key of [...Object.keys(present), ...absent]) assert.equal(reads[key], 1, key);
  const row = state.missions.standingOrders[0];
  assert.equal(row.count, 1);
  assert.deepEqual(row.seen, ['m1']);
  assert.deepEqual(Object.keys(row.template),
    ['type', 'factionId', 'destSectorId', 'params', 'reward_cr', 'riskTier', 'duration_s', 'distance', 'economyTerms']);
  assert.equal(row.template.reward_cr, 300);
  present.params.qty = 99;
  assert.equal(row.template.params.qty, 2); // deep clone, not the mission's object
});

test('r114 alloc: a clone failure leaves the previous template untouched (count/seen already applied)', () => {
  const state = { simTime: 0, missions: { standingOrders: [], captainOrderCycles: {} } };
  const base = { stationId: 'station_helios', type: 'cargo_delivery' };
  noteStandingOrderCompletion(state, { ...base, id: 'm1', reward_cr: 10 });
  const row = state.missions.standingOrders[0];
  const sentinel = { sentinel: true };
  row.template = sentinel;
  const circular = {}; circular.self = circular;
  assert.throws(() => noteStandingOrderCompletion(state, { ...base, id: 'm2', params: circular }), TypeError);
  assert.equal(row.template, sentinel);
  assert.equal(row.count, 2);
  assert.deepEqual(row.seen, ['m1', 'm2']);
});

test('r114 no-change normalize: cold deserialize keeps filter-then-last-24, clamps and deep-clones', () => {
  const valid = i => ({ stationId: 'station_helios', type: 'cargo_delivery', template: { v: i },
    count: 9, cycle: 2.7, seen: [1, 2, 3, 4, 5, 6, 7, 8, 9] });
  const raw = [null, { stationId: 's', type: 't' }, ...Array.from({ length: 30 }, (_, i) => valid(i)),
    { type: 't', template: {} }];
  const out = normalizeStandingOrders(raw);
  assert.equal(out.length, 24);
  assert.equal(out[0].template.v, 6);
  assert.equal(out[23].template.v, 29);
  assert.equal(out[0].count, 3);
  assert.equal(out[0].cycle, 2);
  assert.deepEqual(out[0].seen, ['2', '3', '4', '5', '6', '7', '8', '9']);
  out[0].template.v = -1;
  assert.equal(raw[8].template.v, 6); // result is a clone of the raw row at index 8 (valid #6)
  raw[8].template.v = 66;
  assert.equal(out[0].template.v, -1);
  assert.deepEqual(normalizeStandingOrders('nope'), []);
  assert.deepEqual(normalizeStandingOrders(null), []);
  assert.deepEqual(normalizeStandingOrders(undefined), []);
});

test('r114 no-change relief: destinations stay catalog-ordered neighbours plus same sector, origin excluded', () => {
  const sector = SECTORS.find(s => s.id === 'sector_helios_prime');
  const allowed = new Set([sector.id, ...(sector.neighbors || [])]);
  const expected = SECTORS.flatMap(s => (s.stations || [])
    .filter(st => allowed.has(s.id) && st.id !== 'station_helios').map(st => st.id));
  const dests = reliefDestinations('station_helios');
  assert.deepEqual(dests.map(d => d.id), expected);
  assert.equal(dests[0].id, 'station_coalition');
  assert.equal(dests.some(d => d.id === 'station_helios'), false);
  assert.deepEqual(reliefDestinations('station_nope'), []);
  const shape = reliefOfferShape('cap-r114', 0, 'station_helios');
  assert.equal(shape.dest.id, 'station_coalition');
  assert.equal(shape.cmdtyId, 'cmdty_food');
  assert.equal(shape.qty, 2);
  assert.equal(shape.reward_cr, 360);
  assert.equal(reliefOfferShape('cap-r114', 0, 'station_nope').dest, null);
});

test('admission stops constructing offers when the last vacancy is filled', () => {
  const rt = setup(24);
  const names = new Set();
  let templates = 0;
  for (const row of rt.host.state.traffic.captainRoster) {
    Object.defineProperty(row, 'name', { get() { names.add(row.id); return row.id; } });
  }
  rt.host.state.missions.standingOrders.push({ id: 'standing', stationId: info.id,
    type: 'patrol_clear', count: 3, cycle: 1, get template() { templates++; return {}; } });
  assert.equal(sync(rt), true);
  assert.deepEqual(ids(rt), ['c0', 'c1', 'c2'].map(id => offerId(id)));
  assert.equal(templates, 0);
  assert.deepEqual([...names], ['c0', 'c1', 'c2']);
  names.clear();
  assert.equal(sync(rt), false);
  assert.equal(templates, 0);
  assert.equal(names.size, 0);
});
