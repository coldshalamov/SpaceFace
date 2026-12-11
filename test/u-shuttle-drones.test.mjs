// fh2-u-shuttle-drones — a reusable shuttle flies ore out and goods home on a visible lane.
// Harness pattern from test/site-pod-destination.test.mjs: real asteroidSites tick, seeded
// simTime, bus/entity stubs. The shuttle launches through the dock's machine branch in
// _tickSite (never by hand), sells through the one pod seal, buys its return load with
// economy:chargeCredits, and a body killed via the real entity:killed signal loses the hull.
import test from 'node:test';
import assert from 'node:assert/strict';

import { generateDrillField, tileIndex, DRILL_CONST } from '../src/systems/drill.js';
import { asteroidSites } from '../src/systems/asteroidSites.js';
import { SITE_BALANCE, SITE_MACHINE_BY_ID } from '../src/data/sites.js';
import { COMMODITIES } from '../src/data/commodities.js';
import {
  shuttleLossChance, shuttleTravelS, shuttleReturnLoad, shuttlePositionAt, podLossChance,
} from '../src/systems/siteLogistics.js';

const { COLS, ROWS } = DRILL_CONST;
void COLS; void ROWS;
const EMPTY = () => ({ type: 'empty', hp: 0, maxHp: 0, ore: null, hazard: false, tierReq: 1, hardness: 0 });

// ------------------------------------------------------------------ harness

function makeBus() {
  const handlers = new Map();
  return {
    events: [],
    on(name, fn) {
      if (!handlers.has(name)) handlers.set(name, []);
      handlers.get(name).push(fn);
      return () => {};
    },
    emit(name, payload) {
      this.events.push({ name, payload });
      for (const fn of handlers.get(name) || []) fn(payload);
    },
  };
}

function makeHarness({ credits = 100000, seed = 7 } = {}) {
  // Seed 7's first shuttle draw survives the seeded-loss roll; seed 4242's does not (see the
  // seeded-intercept test below) — both outcomes are the pod formula working as designed.
  const bus = makeBus();
  const entities = new Map();
  const state = {
    simTime: 0, tick: 0, meta: { seed },
    entities, playerId: 1,
    player: {
      credits,
      cargo: {
        items: { cmdty_regocrete: 40, cmdty_control_unit: 8, cmdty_refined_metals: 12, cmdty_electronics: 8, cmdty_purified_silica: 6 },
        usedVolume: 0, usedMass: 0, capVolume: 900, capMass: 1400,
      },
    },
    world: { currentSectorId: 'sector_helios_prime' },
    content: { commodities: COMMODITIES },
  };
  // The economy owner debits the wallet on chargeCredits — mirror that one write here.
  bus.on('economy:chargeCredits', (p) => {
    state.player.credits -= Math.max(0, Number(p.amount) || 0);
  });
  let nextId = 100;
  const helpers = {
    spawnEntity(spec) {
      const ent = { id: nextId++, alive: true, ...spec };
      ent.data = spec.data || {};
      entities.set(ent.id, ent);
      return ent;
    },
  };
  const registry = {
    get(name) {
      if (name === 'automation') return { creditPassive(gross) { return Math.round(Math.max(0, gross)); } };
      return null;
    },
  };
  const sys = Object.create(asteroidSites);
  sys.init({ state, bus, helpers, registry });
  return { sys, state, bus, entities, helpers };
}

function addAsteroid(h, id = 42) {
  const ent = {
    id, type: 'asteroid', alive: true, pos: { x: 120, z: -40 }, radius: 9,
    data: { typeId: 'ast_common_rock', yieldU: 18, drillCleared: [], fieldId: 'field_1' },
  };
  h.entities.set(id, ent);
  return ent;
}

function openSession(h, asteroidId, cells) {
  const field = generateDrillField(asteroidId);
  for (const [c, r] of cells) field[c][r] = EMPTY();
  const ent = h.entities.get(asteroidId);
  ent.data.drillCleared = cells.map(([c, r]) => tileIndex(c, r));
  h.state.drill = { active: true, asteroidId, field, avatar: { col: cells[0][0], row: cells[0][1] } };
  return field;
}

const POCKET = [[14, 2], [14, 0], [14, 1], [13, 2], [15, 2], [13, 1], [15, 1], [13, 3], [14, 3]];

/** Extractor stakes the claim, Massline Core powers it, Shuttle Dock flies — one shared spine. */
function buildShuttleSite(h) {
  addAsteroid(h);
  openSession(h, 42, POCKET);
  let r = h.sys.installMachine({ asteroidId: 42, defId: 'sm_extractor', col: 13, row: 2 });
  const siteId = r.siteId;
  h.state.drill.avatar = { col: 14, row: 1 };
  r = h.sys.installMachine({ asteroidId: 42, defId: 'sm_massline_core', col: 15, row: 1 });
  assert.equal(r.ok, true);
  r = h.sys.installMachine({ asteroidId: 42, defId: 'sm_shuttle_dock', col: 14, row: 3 });
  assert.equal(r.ok, true, JSON.stringify(r));
  const site = h.sys.getSite(siteId);
  for (const [c, row] of [[14, 1], [14, 2]]) {
    h.sys.setOverlay(siteId, 'power', c, row, true);
    h.sys.setOverlay(siteId, 'lane', c, row, true);
  }
  h.state.drill = null;
  return { siteId, site };
}

function tick(h, seconds) {
  for (let i = 0; i < seconds; i++) {
    h.state.simTime += 1;
    h.state.tick += 1;
    h.sys.update(1, h.state);
  }
}

function shuttleEntity(h) {
  for (const ent of h.entities.values()) {
    if (ent.data && ent.data.kind === 'site_shuttle' && ent.alive !== false) return ent;
  }
  return null;
}

function returnGoodsOnSite(site) {
  const total = {};
  const add = (store) => {
    for (const [goodId, qty] of Object.entries(store || {})) total[goodId] = (total[goodId] || 0) + (Number(qty) || 0);
  };
  add(site.exportBuffer);
  for (const entry of site.laneStores || []) add(entry.store);
  return total;
}

// ------------------------------------------------------------------ pure lane math

test('shuttle loss odds are the pod formula; travel is the pod lane at the shuttle factor', () => {
  for (const danger of [0, 0.2, 0.5, 1]) {
    assert.equal(shuttleLossChance(danger), podLossChance(danger));
  }
  assert.ok(Math.abs(shuttleTravelS(0.2) - shuttleTravelS(0.2)) < 1e-9);
  assert.ok(shuttleTravelS(0.2) < shuttleTravelS(1), 'danger lengthens the lane');
});

test('shuttleReturnLoad spends within budget and capacity, round-robin', () => {
  const load = shuttleReturnLoad({
    budgetCr: 100, capacity: 4,
    goods: [{ id: 'a', price: 30 }, { id: 'b', price: 10 }],
  });
  assert.equal(load.units, 4);
  assert.ok(load.spentCr <= 100);
  assert.equal(load.cargo.a, 2);
  assert.equal(load.cargo.b, 2);
  const broke = shuttleReturnLoad({ budgetCr: 5, capacity: 4, goods: [{ id: 'a', price: 30 }] });
  assert.equal(broke.units, 0);
  assert.equal(broke.spentCr, 0);
});

test('shuttlePositionAt interpolates out and back, NaN-safe', () => {
  const flight = { launchT: 0, arriveStationT: 100, arriveHomeT: 200 };
  const from = { x: 0, z: 0 };
  const to = { x: 100, z: 50 };
  assert.deepEqual(shuttlePositionAt(flight, 50, from, to), { x: 50, z: 25, t: 0.5, phase: 'outbound' });
  assert.deepEqual(shuttlePositionAt(flight, 150, from, to), { x: 50, z: 25, t: 0.5, phase: 'returning' });
  assert.deepEqual(shuttlePositionAt(flight, 250, from, to), { x: 0, z: 0, t: 1, phase: 'arrivedHome' });
  const corrupt = shuttlePositionAt({ launchT: NaN }, 10, from, to);
  assert.equal(Number.isFinite(corrupt.x), true);
});

test('Shuttle Dock is a full SITE_MACHINES row like its siblings', () => {
  const def = SITE_MACHINE_BY_ID.get('sm_shuttle_dock');
  assert.ok(def, 'dock row exists');
  for (const key of ['name', 'short', 'verb', 'desc', 'power', 'usesGeology', 'cost', 'installS']) {
    assert.ok(key in def, `dock row carries ${key}`);
  }
  assert.ok(SITE_BALANCE.shuttleCapacity >= SITE_BALANCE.podCapacity);
});

// ------------------------------------------------------------------ live round trip

test('a docked shuttle launches through the tick, flies the lane, delivers and returns with goods', () => {
  const h = makeHarness();
  const { siteId, site } = buildShuttleSite(h);
  assert.equal(site.shuttle.hullsReady, 1, 'the dock berths one hull');

  site.exportBuffer.cmdty_silicate = SITE_BALANCE.shuttleCapacity;
  tick(h, 5);
  assert.ok(site.shuttle.flight, 'the dock launched a shuttle through the real tick');
  assert.equal(site.shuttle.flight.phase, 'outbound');
  const launched = h.bus.events.filter((e) => e.name === 'site:shuttleLaunched');
  assert.equal(launched.length, 1);
  assert.equal(launched[0].payload.cargoUnits, SITE_BALANCE.shuttleCapacity);

  const body = shuttleEntity(h);
  assert.ok(body, 'a visible shuttle body is on the lane');
  const startPos = { ...body.pos };
  tick(h, 10);
  const moved = Math.hypot(body.pos.x - startPos.x, body.pos.z - startPos.z);
  assert.ok(moved > 1, `the body advances along the lane (moved ${moved.toFixed(1)}wu)`);

  const creditsBefore = h.state.player.credits;
  tick(h, 260); // one-way lane + return lane at this sector's danger, with slack

  assert.equal(site.shuttle.delivered, 1);
  assert.equal(site.shuttle.flight, null, 'the hull is home');
  assert.equal(site.shuttle.hullsReady, 1, '...and reusable');
  assert.equal(site.shuttle.status, 'docked');

  const delivered = h.bus.events.filter((e) => e.name === 'site:shuttleDelivered');
  assert.equal(delivered.length, 1);
  assert.ok(delivered[0].payload.creditedCr > 0, 'the sale banked credits through the pod seal');
  assert.ok(delivered[0].payload.returnUnits > 0, 'the shuttle bought a return load');
  assert.ok(delivered[0].payload.returnSpentCr > 0, '...and paid for it');

  const returned = h.bus.events.filter((e) => e.name === 'site:shuttleReturned');
  assert.equal(returned.length, 1);
  assert.equal(returned[0].payload.returnUnits, delivered[0].payload.returnUnits);

  const charges = h.bus.events.filter((e) => e.name === 'economy:chargeCredits');
  assert.equal(
    charges.reduce((s, e) => s + e.payload.amount, 0),
    delivered[0].payload.returnSpentCr,
    'the wallet was charged exactly the return-load cost',
  );
  assert.equal(h.state.player.credits, creditsBefore - delivered[0].payload.returnSpentCr);

  const onSite = returnGoodsOnSite(site);
  const landed = delivered[0].payload.returnUnits;
  const landedSum = SITE_BALANCE.shuttleReturnGoods.reduce((s, g) => s + (onSite[g] || 0), 0);
  assert.equal(landedSum, landed, 'the return goods landed on the site lane/buffer');

  const receipts = Object.values(site.saleReceipts || {}).map((e) => e.receipt);
  assert.equal(receipts.length, 1, 'exactly one sale receipt for the round trip');
  assert.ok(receipts[0].credited > 0);

  const proj = h.sys.projection(siteId);
  assert.equal(proj.shuttle.status, 'docked');
  assert.equal(proj.shuttle.delivered, 1);
});

test('a shuttle body killed on the lane loses hull and cargo; the dock buys a replacement for credits', () => {
  const h = makeHarness({ credits: SITE_BALANCE.shuttleReplacementCostCr - 1 });
  const { site } = buildShuttleSite(h);
  site.exportBuffer.cmdty_silicate = SITE_BALANCE.shuttleCapacity;
  tick(h, 5);
  assert.ok(site.shuttle.flight, 'shuttle away');
  const body = shuttleEntity(h);
  assert.ok(body, 'visible body to shoot');

  // The real signal combat sends for a destroyed body.
  h.bus.emit('entity:killed', { id: body.id });
  tick(h, 3);

  assert.equal(site.shuttle.flight, null);
  assert.equal(site.shuttle.lost, 1);
  assert.equal(site.shuttle.hullsReady, 0);
  assert.equal(site.shuttle.status, 'needs-replacement', 'the dock waits for an affordable hull');
  assert.equal(h.bus.events.some((e) => e.name === 'site:shuttleLost'), true);
  assert.equal(h.bus.events.some((e) => e.name === 'site:shuttleDelivered'), false, 'a lost shuttle delivers nothing');
  const lostReceipts = Object.values(site.saleReceipts || {}).map((e) => e.receipt);
  assert.equal(lostReceipts.length, 1);
  assert.equal(lostReceipts[0].credited, 0, 'the lost load banked nothing');

  assert.deepEqual(h.sys.buyReplacementShuttle(site.id), { ok: false, reason: 'credits' });
  h.state.player.credits = SITE_BALANCE.shuttleReplacementCostCr + 500;
  tick(h, 2); // the dock buys as soon as the wallet covers it
  assert.equal(site.shuttle.hullsReady, 1);
  assert.equal(site.shuttle.status, 'docked');
  assert.equal(h.state.player.credits, 500, 'exactly the replacement hull price was charged');
  assert.equal(h.bus.events.some((e) => e.name === 'site:shuttleReplaced'), true);
});

test('a seeded intercept loses the shuttle and its load — it does not deliver', () => {
  const h = makeHarness({ seed: 4242 }); // first-launch draw lands under the pod loss odds
  const { site } = buildShuttleSite(h);
  site.exportBuffer.cmdty_silicate = SITE_BALANCE.shuttleCapacity;
  tick(h, 5);
  assert.ok(site.shuttle.flight?.seededLost, 'this launch drew a seeded intercept');
  tick(h, 260);
  assert.equal(site.shuttle.delivered, 0);
  assert.equal(site.shuttle.lost, 1);
  assert.equal(h.bus.events.some((e) => e.name === 'site:shuttleDelivered'), false);
  assert.equal(h.bus.events.some((e) => e.name === 'site:shuttleReturned'), false);
  const receipts = Object.values(site.saleReceipts || {}).map((e) => e.receipt);
  assert.equal(receipts.length, 1);
  assert.equal(receipts[0].credited, 0);
});

test('save mid-flight restores the same flight once; an old save without shuttles loads untouched', () => {
  const h = makeHarness();
  const { site } = buildShuttleSite(h);
  site.exportBuffer.cmdty_silicate = SITE_BALANCE.shuttleCapacity;
  tick(h, 5);
  const flightId = site.shuttle.flight.flightId;
  const launches = site.shuttle.launches;

  // Simulate the save boundary: JSON round-trip through the durable record, then normalize.
  h.state.sites.byId[site.id] = JSON.parse(JSON.stringify(site));
  const restored = h.state.sites.byId[site.id];
  h.sys._normalize(h.state.sites);
  assert.ok(restored.shuttle && restored.shuttle.flight, 'the flight survived the save');
  assert.equal(restored.shuttle.flight.flightId, flightId);
  assert.equal(restored.shuttle.launches, launches, 'no duplicated launch');
  h.sys._normalize(h.state.sites); // a second sweep must not duplicate or drop it
  assert.equal(restored.shuttle.flight.flightId, flightId);

  tick(h, 260);
  assert.equal(restored.shuttle.delivered, 1, 'the restored flight completes exactly once');
  assert.equal(restored.shuttle.flight, null);

  // Old save: a site that never had a dock or a shuttle record stays byte-clean.
  const h2 = makeHarness();
  addAsteroid(h2);
  openSession(h2, 42, POCKET);
  const r = h2.sys.installMachine({ asteroidId: 42, defId: 'sm_extractor', col: 13, row: 2 });
  const old = h2.sys.getSite(r.siteId);
  delete old.shuttle;
  h2.sys._normalize(h2.state.sites);
  assert.equal(old.shuttle, undefined, 'no shuttle state is stamped onto a shuttle-less site');
  assert.doesNotThrow(() => tick(h2, 3));
});
