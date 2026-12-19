// Packet R073 — beltEmpireSystem lookup/alloc fusions with unchanged winners and order.
// Hand-derived expectations (data values probed from src/data, not from the code under test):
//   charter targets: regocrete_sprawl 2, mindustry_conduit 2, bastion_ring 80 (reward 450).
//   sr_smelt_iron: batches = (3/2)*ratio -> refined 1.5*ratio, ore consumed 3*ratio.
//   sr_blend_alloys: batches = (3/3)*ratio -> alloys 1*ratio, ore_iron 2, ore_titanium 1.
//   power: sm_massline_core gen 12, sm_refinery draw 8, sm_extractor draw 6.
// Sites changed: normalize doctrines iteration, getEmpireModifiers filter fusion,
// computeSectorSupplyMatrix goods sets + links filter + networkShare machine lookup.
// Sites pinned unchanged: charter dedup scans (results capped at 3 active / 6 completed)
// and autoBalance link scan (at most 6 links per site, user-triggered).
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  normalizeEmpireState,
  getEmpireModifiers,
  makeDefaultEmpireState,
  computeSectorSupplyMatrix,
  stepBeltEmpireSector,
  autoBalanceSectorNetwork,
} from '../src/systems/beltEmpireSystem.js';

function bareSite(id, extra = {}) {
  return {
    id, asteroidId: id, anchored: true, sectorId: 'sec',
    machines: [], defenses: [], drones: [], laneStores: [],
    reserves: {}, exportOff: {}, links: [], stats: {},
    ...extra,
  };
}

function matrixSys(sites, rt) {
  const byId = {};
  for (const s of sites) byId[s.id] = s;
  const state = {
    simTime: 0,
    sites: { byId, order: sites.map((s) => s.id), empire: makeDefaultEmpireState(0) },
    world: { currentSectorId: 'sec' },
    entities: new Map(),
    meta: { seed: 1 },
  };
  return { state, _runtime: () => rt, getSite: (id) => byId[id] || null };
}

const rowOf = (matrix, goodId) => matrix.commodities.find((c) => c.goodId === goodId);
const EMPTY_RT = () => ({ geo: {}, powerComps: [], powerCompByMachine: {} });

test('normalize: active charters keep the first entry per id and stop at three', () => {
  const out = normalizeEmpireState({
    activeCharters: [
      { id: 'charter_mindustry_conduit', acceptedAt: 10, progress: 1 },
      { id: 'charter_mindustry_conduit', acceptedAt: 99, progress: 5 },
      { id: 'bogus_charter', acceptedAt: 1 },
      null,
      { progress: 1 },
      { id: 'charter_regocrete_sprawl', acceptedAt: 20, progress: 2 },
      { id: 'charter_bastion_ring', acceptedAt: 30, progress: 3 },
      { id: 'charter_quantum_forge', acceptedAt: 40, progress: 4 },
    ],
  }, 0);
  assert.deepEqual(out.activeCharters, [
    { id: 'charter_mindustry_conduit', acceptedAt: 10, progress: 1, target: 2 },
    { id: 'charter_regocrete_sprawl', acceptedAt: 20, progress: 2, target: 2 },
    { id: 'charter_bastion_ring', acceptedAt: 30, progress: 3, target: 80 },
  ], 'first duplicate wins, invalid entries skip, fourth valid charter is over the cap');
});

test('normalize: completed charters dedupe at first position across string and object shapes', () => {
  const out = normalizeEmpireState({
    completedCharters: [
      'charter_bastion_ring',
      { id: 'charter_regocrete_sprawl' },
      'charter_bastion_ring',
      { id: 'bogus_charter' },
      null,
      42,
      { id: 'charter_mindustry_conduit' },
    ],
  }, 0);
  assert.deepEqual(out.completedCharters, [
    'charter_bastion_ring', 'charter_regocrete_sprawl', 'charter_mindustry_conduit',
  ]);
});

test('normalize: an id in both lists stays in both; doctrines take own keys only, in order', () => {
  const proto = { doc_bastion_2: { unlockedAt: 9 } };
  const doctrines = Object.create(proto);
  doctrines.doc_cryo_1 = { unlockedAt: 12.6 };
  doctrines.bogus_id = { unlockedAt: 1 };
  doctrines.doc_deep_core_1 = null;
  doctrines.doc_bastion_1 = { unlockedAt: -5 };
  doctrines.doc_swarm_1 = { unlockedAt: 'x' };
  const out = normalizeEmpireState({
    doctrines,
    activeCharters: [{ id: 'charter_regocrete_sprawl', acceptedAt: 3, progress: 1 }],
    completedCharters: ['charter_regocrete_sprawl'],
  }, 0);
  assert.equal(out.activeCharters[0].id, 'charter_regocrete_sprawl');
  assert.deepEqual(out.completedCharters, ['charter_regocrete_sprawl'],
    'normalize does not arbitrate overlap; the tick guard and accept path do');
  assert.deepEqual(Object.keys(out.doctrines), ['doc_cryo_1', 'doc_bastion_1', 'doc_swarm_1'],
    'own insertion order kept; inherited, bogus and empty entries excluded');
  assert.deepEqual(out.doctrines, {
    doc_cryo_1: { unlockedAt: 13 },
    doc_bastion_1: { unlockedAt: 0 },
    doc_swarm_1: { unlockedAt: 0 },
  });
});

test('normalize: re-entry is idempotent, results are retained copies, empty input defaults', () => {
  const raw = {
    doctrines: { doc_cryo_1: { unlockedAt: 5 } },
    activeCharters: [{ id: 'charter_regocrete_sprawl', acceptedAt: 3, progress: 1 }],
    completedCharters: ['charter_regocrete_sprawl'],
  };
  const once = normalizeEmpireState(raw, 0);
  assert.deepEqual(normalizeEmpireState(JSON.parse(JSON.stringify(once)), 0), once, 'normalize(normalize(x)) equals normalize(x)');
  raw.doctrines.doc_cryo_1.unlockedAt = 999;
  raw.activeCharters[0].progress = 99;
  assert.equal(once.doctrines.doc_cryo_1.unlockedAt, 5, 'later raw edits do not reach retained output');
  assert.equal(once.activeCharters[0].progress, 1);
  once.activeCharters.push({ id: 'charter_bastion_ring', acceptedAt: 0, progress: 0, target: 80 });
  const fresh = normalizeEmpireState({
    doctrines: { doc_cryo_1: { unlockedAt: 5 } },
    activeCharters: [{ id: 'charter_regocrete_sprawl', acceptedAt: 3, progress: 1 }],
  }, 0);
  assert.equal(fresh.activeCharters.length, 1, 'mutating a retained result does not poison later calls');
  for (const empty of [null, undefined, {}, { activeCharters: 'nope', completedCharters: 7, doctrines: 3 }]) {
    const def = normalizeEmpireState(empty, 0);
    assert.deepEqual(def.doctrines, {});
    assert.deepEqual(def.activeCharters, []);
    assert.deepEqual(def.completedCharters, []);
  }
});

test('getEmpireModifiers: order preserved, invalid and empty entries drop, effects sum', () => {
  const mods = getEmpireModifiers({
    doctrines: {
      doc_deep_core_1: {},
      doc_cryo_3: {},
      doc_swarm_2: {},
      bogus_doc: {},
      doc_bastion_2: null,
    },
  });
  assert.deepEqual(mods.unlockedIds, ['doc_deep_core_1', 'doc_cryo_3', 'doc_swarm_2']);
  assert.equal(mods.extractorYieldMult, 0.15);
  assert.equal(mods.powerDrawDiscount, 0.15);
  assert.equal(mods.droneEfficiencyMult, 0.3);
  assert.equal(mods.freeDroneBerths, 1, 'doc_swarm_2 carries the extra berth');
  assert.equal(mods.massDriverVelocityMult, 1);
  const lane = getEmpireModifiers({ doctrines: { doc_swarm_3: {} } });
  assert.equal(lane.laneCapacityBonus, 60);
  assert.equal(lane.massDriverVelocityMult, 1.25);
  const none = getEmpireModifiers({ doctrines: {} });
  assert.deepEqual(none.unlockedIds, []);
  assert.equal(none.extractorYieldMult, 0);
});

test('getEmpireModifiers: shrink and re-entry, each call returns fresh state', () => {
  const empire = { doctrines: { doc_deep_core_1: {}, doc_cryo_3: {} } };
  const before = getEmpireModifiers(empire);
  delete empire.doctrines.doc_deep_core_1;
  const after = getEmpireModifiers(empire);
  assert.deepEqual(after.unlockedIds, ['doc_cryo_3'], 'removed doctrine leaves no stale effect');
  assert.equal(after.extractorYieldMult, 0);
  assert.equal(before.extractorYieldMult, 0.15, 'retained earlier result is stable');
  before.unlockedIds.push('junk');
  assert.deepEqual(getEmpireModifiers(empire).unlockedIds, ['doc_cryo_3'],
    'mutating a returned list does not poison the next call');
});

test('supply matrix: produces and consumes keep first-touch order without goods sets', () => {
  const rt = {
    geo: { e1: { solid: 5, matrix: 2, ores: { cmdty_ore_copper: 5 } } },
    powerComps: [],
    powerCompByMachine: {},
  };
  const smelter = { id: 'a2', defId: 'sm_refinery', mode: 'sr_smelt_iron' };
  const site = bareSite('s', {
    defenses: [{ kind: 'refinery_barge' }],
    drones: [{ kind: 'harvester' }],
    machines: [
      { id: 'a1', defId: 'sm_refinery', mode: 'sr_blend_alloys' },
      smelter,
      { id: 'e1', defId: 'sm_extractor', mode: null },
    ],
  });
  const sys = matrixSys([site], rt);
  const m = computeSectorSupplyMatrix(sys, null);
  assert.deepEqual(m.sites[0].produces, [
    'cmdty_regocrete', 'cmdty_ore_iron', 'cmdty_alloys', 'cmdty_refined_metals', 'cmdty_ore_copper',
  ], 'defence, drone, recipe machines in order, then the extractor cap-output good');
  assert.deepEqual(m.sites[0].consumes, ['cmdty_ore_iron', 'cmdty_ore_titanium']);
  assert.equal(rowOf(m, 'cmdty_regocrete').prodPerMin, 1.5);
  assert.equal(rowOf(m, 'cmdty_ore_iron').prodPerMin, 4.5, 'one harvester at 4.5 a minute');
  assert.equal(rowOf(m, 'cmdty_alloys').prodPerMin, 1);
  assert.equal(rowOf(m, 'cmdty_refined_metals').prodPerMin, 1.5);
  assert.equal(rowOf(m, 'cmdty_ore_copper').prodPerMin, 4);
  assert.equal(rowOf(m, 'cmdty_ore_iron').consPerMin, 5, 'blend 2 plus smelt 3');
  assert.equal(rowOf(m, 'cmdty_ore_titanium').consPerMin, 1);
  for (const g of m.sites[0].produces) assert.equal(rowOf(m, g).exportingSites, 1, `${g} exports from one site`);
  // Shrink: drop the smelter, its output good and half the ore draw leave together.
  site.machines = site.machines.filter((x) => x !== smelter);
  const shrunk = computeSectorSupplyMatrix(sys, null);
  assert.deepEqual(shrunk.sites[0].produces, ['cmdty_regocrete', 'cmdty_ore_iron', 'cmdty_alloys', 'cmdty_ore_copper']);
  assert.equal(rowOf(shrunk, 'cmdty_ore_iron').consPerMin, 2);
  // Recycle the same machine object at the end: order and rates return exactly.
  site.machines.push(smelter);
  const recycled = computeSectorSupplyMatrix(sys, null);
  assert.deepEqual(recycled.sites[0].produces, [
    'cmdty_regocrete', 'cmdty_ore_iron', 'cmdty_alloys', 'cmdty_ore_copper', 'cmdty_refined_metals',
  ], 're-entered last, the smelter good takes the last slot');
  assert.deepEqual(computeSectorSupplyMatrix(sys, null).sites[0].produces, recycled.sites[0].produces,
    'a second build over unchanged inputs repeats the retained result');
  const bare = computeSectorSupplyMatrix(matrixSys([bareSite('bare')], EMPTY_RT()), null);
  assert.deepEqual(bare.sites[0].produces, []);
  assert.deepEqual(bare.sites[0].consumes, []);
});

test('supply matrix: active links count in one pass, inactive and null entries skip', () => {
  const site = bareSite('l', {
    laneStores: [{ store: { cmdty_ore_iron: 10 } }],
    links: [
      { targetSiteId: 'b', kind: 'material', goodId: 'cmdty_ore_iron', active: true },
      { targetSiteId: 'b', kind: 'material', goodId: 'cmdty_ore_iron', active: false },
      { targetSiteId: 'c', kind: 'power', active: true },
      null,
      { targetSiteId: 'd', kind: 'material', goodId: 'cmdty_alloys' },
    ],
  });
  const m = computeSectorSupplyMatrix(matrixSys([site], EMPTY_RT()), null);
  assert.equal(m.activeLinkCount, 3, 'two flagged active plus the one with no flag; inactive and null excluded');
  assert.equal(rowOf(m, 'cmdty_ore_iron').linkedOut, 1);
  assert.equal(rowOf(m, 'cmdty_alloys'), undefined, 'a line for a good with no row counts as active only');
});

test('network share: a tied machine id resolves to the first machine, fresh on every build', () => {
  const dupCore = { id: 'dup', defId: 'sm_massline_core', mode: null };
  const dupRefinery = { id: 'dup', defId: 'sm_refinery', mode: 'sr_smelt_iron' };
  const solo = { id: 'solo', defId: 'sm_extractor', mode: null };
  const rt = {
    geo: {},
    powerComps: [{ key: 'net1', machineIds: ['dup', 'solo'] }],
    powerCompByMachine: { dup: 'net1', solo: 'net1' },
  };
  const site = bareSite('d', { machines: [dupCore, dupRefinery, solo] });
  const sys = matrixSys([site], rt);
  const refined = () => rowOf(computeSectorSupplyMatrix(sys, null), 'cmdty_refined_metals')?.prodPerMin ?? 0;
  // First 'dup' is the Core: gen 12 against solo draw 6 caps the share at 1, smelter runs full.
  // A last-winner table would read the refinery instead: gen 0, share 0, refined 0.
  assert.equal(refined(), 1.5);
  site.machines = [dupRefinery, solo];
  const starved = computeSectorSupplyMatrix(sys, null);
  assert.equal(rowOf(starved, 'cmdty_refined_metals')?.prodPerMin ?? 0, 0,
    'with the Core gone the refinery is the first dup and the share falls to zero');
  assert.equal(starved.sites[0].darkMachines, 1);
  site.machines = [dupCore, dupRefinery, solo];
  assert.equal(refined(), 1.5, 'the same id respawned at the front wins again; no table outlives its inputs');
  rt.powerComps = [{ key: 'net1', machineIds: [] }];
  assert.equal(refined(), 1.5, 'an empty network draws nothing and serves the full share');
  rt.powerComps = [{ key: 'net1', machineIds: ['dup', 'ref', 'solo'] }];
  rt.powerCompByMachine = { dup: 'net1', ref: 'net1', solo: 'net1' };
  site.machines = [
    { id: 'dup', defId: 'sm_massline_core', mode: null },
    { id: 'ref', defId: 'sm_refinery', mode: 'sr_smelt_iron' },
    solo,
  ];
  assert.equal(rowOf(computeSectorSupplyMatrix(sys, null), 'cmdty_refined_metals').prodPerMin, 1.286,
    'partial share: gen 12 over draw 14, and round3(1.5 * 12/14) is 1.286');
});

test('network share: partial generation scales output; machine id reads stay one pass', () => {
  const partial = bareSite('p', {
    machines: [
      { id: 'core', defId: 'sm_massline_core', mode: null },
      { id: 'ref', defId: 'sm_refinery', mode: 'sr_smelt_iron' },
      { id: 'ext', defId: 'sm_extractor', mode: null },
    ],
  });
  const rtP = {
    geo: {},
    powerComps: [{ key: 'net1', machineIds: ['core', 'ref', 'ext'] }],
    powerCompByMachine: { core: 'net1', ref: 'net1', ext: 'net1' },
  };
  const m = computeSectorSupplyMatrix(matrixSys([partial], rtP), null);
  assert.equal(rowOf(m, 'cmdty_refined_metals').prodPerMin, 1.286, 'round3(1.5 * 12/14)');
  assert.equal(rowOf(m, 'cmdty_ore_iron').consPerMin, 2.571, 'round3(3 * 12/14)');

  // Visit count: six machines, network listed back to front. Hand count for one build:
  // main loop reads id twice per machine (geo, power network) = 12; the share table reads
  // each id once = 6; share sums read the winner id once per network machine = 6. Total 24.
  // The old per-machine find scan read 6+5+4+3+2+1 = 21 in the share sums instead: 39 total.
  let reads = 0;
  const counted = (id, defId, mode = null) => {
    const machine = { defId, mode };
    Object.defineProperty(machine, 'id', { enumerable: true, get() { reads++; return id; } });
    return machine;
  };
  const machines = [
    counted('m1', 'sm_massline_core'),
    counted('m2', 'sm_extractor'),
    counted('m3', 'sm_extractor'),
    counted('m4', 'sm_extractor'),
    counted('m5', 'sm_extractor'),
    counted('m6', 'sm_refinery', 'sr_smelt_iron'),
  ];
  const rt = {
    geo: {},
    powerComps: [{ key: 'net1', machineIds: ['m6', 'm5', 'm4', 'm3', 'm2', 'm1'] }],
    powerCompByMachine: { m1: 'net1', m2: 'net1', m3: 'net1', m4: 'net1', m5: 'net1', m6: 'net1' },
  };
  const site = bareSite('v', { machines });
  reads = 0;
  const built = computeSectorSupplyMatrix(matrixSys([site], rt), null);
  const totalReads = reads;
  assert.equal(totalReads, 24, 'one table pass replaces the back-to-front find scans');
  assert.equal(rowOf(built, 'cmdty_refined_metals').prodPerMin, 0.563, 'share 12/32, round3(1.5 * 0.375)');
});

function charterFixture(empireExtra) {
  const empire = makeDefaultEmpireState(100);
  Object.assign(empire, empireExtra);
  const sites = [bareSite('s1'), bareSite('s2')];
  const byId = { s1: sites[0], s2: sites[1] };
  const state = {
    simTime: 100,
    sites: { byId, order: ['s1', 's2'], empire },
    world: { currentSectorId: 'sec' },
    entities: new Map(),
    meta: { seed: 7 },
  };
  const events = [];
  const sys = {
    state,
    bus: { emit: (name, payload) => events.push({ name, payload }) },
    _runtime: EMPTY_RT,
    getSite: (id) => byId[id] || null,
  };
  return { sys, state, events };
}

test('charter tick: a met charter pays once; a completed id held active pays nothing', () => {
  const held = { id: 'charter_regocrete_sprawl', acceptedAt: 0, progress: 0, target: 2 };
  const done = charterFixture({ activeCharters: [held], completedCharters: [] });
  stepBeltEmpireSector(done.sys, done.state, 0);
  let empire = done.state.sites.empire;
  assert.deepEqual(empire.completedCharters, ['charter_regocrete_sprawl'], 'two sites meet the site_count target of 2');
  assert.deepEqual(empire.activeCharters, []);
  assert.equal(empire.stats.chartersCompleted, 1);
  assert.deepEqual(done.events.map((e) => e.name), ['economy:grantCredits', 'site:charterCompleted']);
  assert.equal(done.events[0].payload.amount, 450);
  stepBeltEmpireSector(done.sys, done.state, 0);
  empire = done.state.sites.empire;
  assert.equal(empire.stats.chartersCompleted, 1, 're-entry does not pay twice');
  assert.deepEqual(empire.completedCharters, ['charter_regocrete_sprawl']);
  assert.equal(done.events.length, 2);

  const guarded = charterFixture({ activeCharters: [held], completedCharters: ['charter_regocrete_sprawl'] });
  stepBeltEmpireSector(guarded.sys, guarded.state, 0);
  empire = guarded.state.sites.empire;
  assert.deepEqual(empire.completedCharters, ['charter_regocrete_sprawl']);
  assert.deepEqual(empire.activeCharters, [], 'the completed guard drops the held copy without paying');
  assert.equal(empire.stats.chartersCompleted, 0);
  assert.deepEqual(guarded.events, []);
});

function balanceFixture(orderIds) {
  const mk = (id, x, defenses) => bareSite(id, { anchor: { x, z: 0 }, defenses, links: [] });
  const pool = {
    src: mk('src', 0, [{ kind: 'solar_sail' }]),
    srcA: mk('srcA', 0, [{ kind: 'solar_sail' }]),
    srcB: mk('srcB', 50, [{ kind: 'solar_sail' }]),
    dst: mk('dst', 100, [{ kind: 'turret' }]),
  };
  const byId = {};
  const sites = orderIds.map((id) => pool[id]);
  for (const s of sites) byId[s.id] = s;
  const state = {
    simTime: 0,
    sites: { byId, order: orderIds.slice(), empire: makeDefaultEmpireState(0) },
    world: { currentSectorId: 'sec' },
    entities: new Map(),
    meta: { seed: 1 },
  };
  const sys = {
    state,
    _runtime: EMPTY_RT,
    getSite: (id) => byId[id] || null,
    setSiteLink: (fromId, toId, kind, goodId = null) => {
      const link = { targetSiteId: toId, kind, goodId, active: true };
      byId[fromId].links.push(link);
      return { ok: true, link };
    },
    setReserveFloor: () => ({ ok: true }),
  };
  return { sys, pool };
}

test('auto-balance: existing line blocks, removal reopens, tied surplus picks the first listed', () => {
  const { sys, pool } = balanceFixture(['src', 'dst']);
  let res = autoBalanceSectorNetwork(sys, 'sec');
  assert.equal(res.linksCreated, 1, 'sail surplus 8 MW feeds the turret deficit');
  assert.deepEqual(res.actions, ['Power tether: src -> dst']);
  assert.equal(pool.src.links.length, 1);
  res = autoBalanceSectorNetwork(sys, 'sec');
  assert.equal(res.linksCreated, 0, 're-entry sees the line from the first pass');
  pool.src.links.length = 0;
  res = autoBalanceSectorNetwork(sys, 'sec');
  assert.equal(res.linksCreated, 1, 'shrinking the link list reopens the pair');
  pool.src.links = [{ targetSiteId: 'dst', kind: 'power', active: false }];
  res = autoBalanceSectorNetwork(sys, 'sec');
  assert.equal(res.linksCreated, 0, 'the scan matches on kind and target alone, flag or not');
  assert.equal(pool.src.links.length, 1);

  const tied = balanceFixture(['srcA', 'srcB', 'dst']);
  res = autoBalanceSectorNetwork(tied.sys, 'sec');
  assert.equal(res.linksCreated, 1);
  assert.equal(tied.pool.srcA.links.length, 1, 'equal surplus: the first listed source wins');
  assert.equal(tied.pool.srcB.links.length, 0);
});
