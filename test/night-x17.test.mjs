// X17 (R245 + R278 + R449): mining-field churn. Pass-local reuse must keep
// resource totals, fracture order and visible projection data exact.
// Field-cost expectations are hand-derived from SITE_BALANCE costs
// (fieldCommissionCost {regocrete:4, control:1}, alt {iron:6, silicate:6},
// PACKED_FILL {regocrete:1}) and the reserve-floor rule in _missingFieldCost /
// _consumeFieldCost (ship first, then anchored sector stores in site order,
// floor(store - reserve) per site). Depletion expectations use
// FIELD_DEPLETION_PER_YIELD_U 0.0025 capped at FIELD_DEPLETION_MAX_DELTA 0.08
// per extraction. Fracture landings follow stepSiteStructure: same-row heavy
// pair (refinery draw 8 = heavy), unsupported span (empty cells between),
// planFall spots sorted by row then col. Seating expectations follow
// NEIGHBOUR_RULES.fullSeat {extractorVein:5, plainRockWorth:0.2}.
import test from 'node:test';
import assert from 'node:assert/strict';

import { generateDrillField, tileIndex } from '../src/systems/drill.js';
import { asteroidSites, makeSiteRecord } from '../src/systems/asteroidSites.js';
import { asteroidSiteReadMethods } from '../src/systems/asteroidSiteReadModel.js';
import { addCargo, removeCargo } from '../src/systems/cargo.js';
import { CONTACT_YIELD } from '../src/data/sites.js';
import { COMMODITIES } from '../src/data/commodities.js';
import {
  fieldDepletion, recordFieldExtraction, fieldMemoryReadout, fieldRegrowthDue,
  recordFieldRegrowth, planUsedUpFieldOpportunity, recordNextFieldOpportunity,
  nextFieldOpportunityRecord, releaseNextFieldOpportunity,
} from '../src/systems/fieldDepletion.js';

const EMPTY = () => ({ type: 'empty', hp: 0, maxHp: 0, ore: null, hazard: false, tierReq: 1, hardness: 0 });
const DIRT = () => ({ type: 'dirt', hp: 4, maxHp: 4, ore: null, hazard: false, tierReq: 1, hardness: 0.7 });
const ROCK = (hp = 8) => ({ type: 'rock', hp, maxHp: hp, ore: null, hazard: false, tierReq: 1, hardness: 1.2 });

function makeField(fill) {
  const field = [];
  for (let c = 0; c < 28; c++) {
    field[c] = [];
    for (let r = 0; r < 45; r++) field[c][r] = fill();
  }
  return field;
}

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

function makeHarness() {
  const bus = makeBus();
  const entities = new Map();
  const state = {
    simTime: 0, tick: 0, meta: { seed: 47 },
    entities, playerId: 1,
    player: {
      cargo: {
        items: { cmdty_regocrete: 40, cmdty_control_unit: 8, cmdty_refined_metals: 12, cmdty_electronics: 8, cmdty_purified_silica: 6 },
        usedVolume: 0, usedMass: 0, capVolume: 900, capMass: 1400,
      },
    },
    world: { currentSectorId: 'sec_core_alpha' },
    content: { commodities: COMMODITIES },
  };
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
      return name === 'automation'
        ? { creditPassive: (gross) => Math.round(gross * 0.5) }
        : null;
    },
  };
  const sys = Object.create(asteroidSites);
  sys.init({ state, bus, helpers, registry });
  return { sys, state, bus, entities };
}

function addAsteroid(h, id, pos = { x: 120, z: -40 }) {
  const ent = {
    id, type: 'asteroid', alive: true, pos, radius: 9,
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

function installExtractorSite(h) {
  addAsteroid(h, 42);
  openSession(h, 42, POCKET);
  const res = h.sys.installMachine({ asteroidId: 42, defId: 'sm_extractor', col: 13, row: 2 });
  assert.equal(res.ok, true, res.reason);
  return h.sys.getSite(res.siteId);
}

function setCargoExact(h, amounts) {
  for (const goodId of ['cmdty_regocrete', 'cmdty_control_unit', 'cmdty_ore_iron', 'cmdty_silicate']) {
    removeCargo(h.state, goodId, 9999);
  }
  for (const [goodId, qty] of Object.entries(amounts)) {
    if (qty > 0) addCargo(h.state, goodId, qty);
  }
}

const held = (h, goodId) => Math.max(0, Number(h.state.player.cargo.items[goodId]) || 0);

function sectorStoreCounter(h) {
  let builds = 0;
  const original = h.sys._sectorStores;
  h.sys._sectorStores = (...args) => { builds += 1; return original.apply(h.sys, args); };
  return { builds: () => builds, reset: () => { builds = 0; } };
}

// (a) Simultaneous fractures: two anchored sites cross the 12 s fracture
// threshold in the same pass. Heavy pair = two refineries (draw 8) on one row
// with only hollow cells between (unsupported span, zero basalt seating).
// planFall tries row-1 spots first: (5,9)/(20,19) stay solid dirt, so the
// slab lands at (6,9) from the rock at (6,8) and (21,19) from (21,18).
test('X17(a) simultaneous fractures: exact landings, cleared lists, ledger lines and cue order', () => {
  const h = makeHarness();
  const entA = addAsteroid(h, 42, { x: 100, z: 0 });
  const entB = addAsteroid(h, 43, { x: 200, z: 0 });

  const fractureSite = (id, asteroidId, colA, colB, row) => {
    const site = makeSiteRecord({ id, asteroidId, sectorId: 'sec_core_alpha', createdT: 0 });
    site.machines.push(
      { id: 'm1', defId: 'sm_refinery', col: colA, row, mode: null, job: null, carry: {} },
      { id: 'm2', defId: 'sm_refinery', col: colB, row, mode: null, job: null, carry: {} },
    );
    site.structure = { stressS: 11, warned: true, fractured: false, falls: [] };
    h.state.sites.byId[id] = site;
    h.state.sites.order.push(id);
    return site;
  };
  const siteA = fractureSite('site_frac_a', 42, 5, 8, 10);
  const siteB = fractureSite('site_frac_b', 43, 20, 23, 20);

  const fieldA = makeField(DIRT);
  fieldA[6][9] = EMPTY();
  fieldA[6][10] = EMPTY(); fieldA[7][10] = EMPTY();
  fieldA[6][8] = ROCK(8);
  fieldA[5][10] = EMPTY(); fieldA[8][10] = EMPTY();

  const fieldB = makeField(DIRT);
  fieldB[21][19] = EMPTY();
  fieldB[21][20] = EMPTY(); fieldB[22][20] = EMPTY();
  fieldB[21][18] = ROCK(6);
  fieldB[20][20] = EMPTY(); fieldB[23][20] = EMPTY();

  const rt = (field) => ({
    field, powerCompByMachine: {}, compRatio: {},
    status: { m1: { powerRatio: 1 }, m2: { powerRatio: 1 } },
  });
  h.state.drill = { active: true, asteroidId: 42, field: fieldA, avatar: { col: 0, row: 44 } };
  h.sys._stepHarmonicStress(siteA, h.state, rt(fieldA), 1);
  h.state.drill = { active: true, asteroidId: 43, field: fieldB, avatar: { col: 0, row: 44 } };
  h.sys._stepHarmonicStress(siteB, h.state, rt(fieldB), 1);

  assert.equal(siteA.structure.fractured, true);
  assert.equal(siteA.structure.falls.length, 1);
  assert.deepEqual(
    (({ col, row, fromCol, fromRow }) => ({ col, row, fromCol, fromRow }))(siteA.structure.falls[0]),
    { col: 6, row: 9, fromCol: 6, fromRow: 8 },
  );
  assert.equal(siteA.structure.falls[0].tile.type, 'rock');
  assert.equal(siteA.structure.falls[0].tile.hp, 8);
  assert.equal(siteA.structure.falls[0].tile.fallen, true);
  assert.deepEqual(siteA.cleared, [tileIndex(6, 8)]);
  assert.deepEqual(entA.data.drillCleared, [tileIndex(6, 8)]);
  assert.equal(fieldA[6][9].type, 'rock');
  assert.equal(fieldA[6][9].fallen, true);
  assert.equal(fieldA[6][8].type, 'empty');
  assert.equal(siteA.ledger[0].text, 'A ceiling slab fell and blocked the bore.');

  assert.equal(siteB.structure.fractured, true);
  assert.equal(siteB.structure.falls.length, 1);
  assert.deepEqual(
    (({ col, row, fromCol, fromRow }) => ({ col, row, fromCol, fromRow }))(siteB.structure.falls[0]),
    { col: 21, row: 19, fromCol: 21, fromRow: 18 },
  );
  assert.equal(siteB.structure.falls[0].tile.hp, 6);
  assert.deepEqual(siteB.cleared, [tileIndex(21, 18)]);
  assert.deepEqual(entB.data.drillCleared, [tileIndex(21, 18)]);
  assert.equal(fieldB[21][19].fallen, true);
  assert.equal(siteB.ledger[0].text, 'A ceiling slab fell and blocked the bore.');

  const cues = h.bus.events
    .filter((e) => e.name === 'audio:cue' && e.payload.id === 'presentation.mining.fracture_break')
    .map((e) => e.payload);
  assert.deepEqual(cues, [
    { id: 'presentation.mining.fracture_break', gain: 0.85, position: { x: 100, z: 0 } },
    { id: 'presentation.mining.fracture_break', gain: 0.85, position: { x: 200, z: 0 } },
  ]);
  assert.equal(h.bus.events.filter((e) => e.name === 'presentation:caption').length, 0,
    'warned sites fracture without a second rumble line');
});

// (b) Last resource: cost {regocrete:4, control:1} against ship {regocrete:2}
// plus one anchored lane store holding 3 regocrete with a reserve floor of 1.
// Available store stock is floor(3-1)=2, so regocrete is exactly covered
// (2 ship + 2 store) and the consume leaves the reserved unit untouched.
test('X17(b) last-resource field cost: ship first, reserve unit survives, drained totals exact', () => {
  const h = makeHarness();
  const site = installExtractorSite(h);
  h.sys._runtime(site);
  assert.equal(site.laneStores.length, 1);
  site.laneStores[0].store.cmdty_regocrete = 3;
  site.reserves = { cmdty_regocrete: 1 };
  setCargoExact(h, { cmdty_regocrete: 2 });

  const cost = { cmdty_regocrete: 4, cmdty_control_unit: 1 };
  assert.deepEqual(h.sys._missingFieldCost(cost, 'sec_core_alpha'), { cmdty_control_unit: 1 });
  addCargo(h.state, 'cmdty_control_unit', 1);
  assert.deepEqual(h.sys._missingFieldCost(cost, 'sec_core_alpha'), {});
  h.sys._consumeFieldCost(cost, 'sec_core_alpha');
  assert.equal(held(h, 'cmdty_regocrete'), 0);
  assert.equal(held(h, 'cmdty_control_unit'), 0);
  assert.equal(site.laneStores[0].store.cmdty_regocrete, 1, 'the reserved last unit is never spent');
  assert.deepEqual(h.sys._missingFieldCost(cost, 'sec_core_alpha'),
    { cmdty_regocrete: 4, cmdty_control_unit: 1 });
});

test('X17(b) depletion cap: thirteen max-yield extractions land on exactly 1.0', () => {
  const state = { simTime: 0, tick: 0, world: { currentSectorId: 'sec_x' } };
  const seen = [];
  let rec = null;
  for (let k = 1; k <= 13; k++) {
    rec = recordFieldExtraction(state, {
      fieldId: 'f_cap', sectorId: 'sec_x', extractedU: 1000, simTime: k,
    });
    seen.push(rec.depletion);
  }
  assert.deepEqual(seen, [0.08, 0.16, 0.24, 0.32, 0.4, 0.48, 0.56, 0.64, 0.72, 0.8, 0.88, 0.96, 1]);
  assert.equal(rec.delta, 0.08);
  assert.equal(rec.extractedU, 13000);
  assert.equal(rec.destroyedCount, 13);
  assert.equal(rec.richnessMult, 0.45);
});

// (c) Restore: two 8u extractions give delta 8*0.0025=0.02 each, so the
// restored readout is depletion 0.04, extractedU 16, destroyedCount 2,
// richness 1-0.04*0.55=0.978. The site projection rebuilt after the runtime
// cache is dropped (the save:loaded clear) must match the cached build.
test('X17(c) restore: depletion roundtrip and rebuilt projection match fresh values', () => {
  const state1 = { simTime: 0, tick: 0, world: { currentSectorId: 'sec_x' } };
  recordFieldExtraction(state1, { fieldId: 'f_restore', sectorId: 'sec_x', extractedU: 8, simTime: 10 });
  recordFieldExtraction(state1, { fieldId: 'f_restore', sectorId: 'sec_x', extractedU: 8, simTime: 11 });
  recordNextFieldOpportunity(state1, {
    sectorId: 'sec_x', fieldId: 'next:f_restore', center: { x: 10, z: 20 },
    distanceWU: 1800, rocks: 6, rockSpots: [{ x: 1, z: 2, role: 'trail' }], simTime: 12,
  });
  const expectedReadout = {
    fieldId: 'f_restore', sectorId: 'sec_x', depletion: 0.04, richnessMult: 0.978,
    extractedU: 16, destroyedCount: 2, regrownBatches: 0, lastRegrowT: 0,
    band: 'rich', label: 'Rich field',
  };
  assert.deepEqual(fieldMemoryReadout(state1, 'f_restore'), expectedReadout);

  const saver = Object.create(fieldDepletion);
  saver.state = state1;
  const data = saver.serialize();
  const restored = Object.create(fieldDepletion);
  restored.state = { simTime: 0, tick: 0, world: { currentSectorId: 'sec_x' } };
  restored.deserialize(data);
  assert.deepEqual(fieldMemoryReadout(restored.state, 'f_restore'), expectedReadout);
  assert.deepEqual(nextFieldOpportunityRecord(restored.state, 'sec_x'), {
    fieldId: 'next:f_restore', sourceFieldId: null, center: { x: 10, z: 20 },
    distanceWU: 1800, rocks: 6, rockSpots: [{ x: 1, z: 2, role: 'trail' }], placedAtT: 12,
  });

  const h = makeHarness();
  const site = installExtractorSite(h);
  const pick = (proj) => ({
    machines: proj.machines.map((m) => ({
      id: m.id, defId: m.defId, geo: m.geo, capability: m.capability,
      powerRatio: m.powerRatio, laneKey: m.laneKey,
    })),
    lanes: proj.lanes.map((l) => ({
      key: l.key, capacity: l.capacity, stored: l.stored,
      throughputPerMin: l.throughputPerMin, ratedThroughputPerMin: l.ratedThroughputPerMin,
    })),
    seating: proj.seating,
    totalPowerGenMw: proj.totalPowerGenMw,
    totalPowerDrawMw: proj.totalPowerDrawMw,
  });
  const before = pick(h.sys.projection(site.id));
  h.sys._rt.clear();
  const after = pick(h.sys.projection(site.id));
  assert.deepEqual(after, before);
});

// (d) Cell swap: packing (13,1) solid costs 1 regocrete, removes the cell
// from cleared, and adds exactly one matrix contact to the ring of the
// extractor at (13,2) (rubble paints over the generated tile in _rockField).
// The preview of the reverse swap loses exactly that one contact
// (1.2 silicate/min) and leaves the field tile object identical.
test('X17(d) cell swap: packed fill keeps site identity, +1 matrix contact, preview lossless', () => {
  const h = makeHarness();
  const site = installExtractorSite(h);
  const extractorRow = (proj) => proj.machines.find((m) => m.defId === 'sm_extractor');
  const beforeGeo = extractorRow(h.sys.projection(site.id)).geo;
  addCargo(h.state, 'cmdty_regocrete', 5);
  const idx = tileIndex(13, 1);
  assert.equal(site.cleared.includes(idx), true);

  const packed = h.sys.packFill({ asteroidId: 42, col: 13, row: 1 });
  assert.equal(packed.ok, true, packed.reason);
  assert.equal(h.sys.siteForAsteroid(42), site, 'site identity follows the swap');
  assert.equal(site.cleared.includes(idx), false);
  assert.equal(site.drillRubble.includes(idx), true);
  assert.equal(h.state.drill.field[13][1].type, 'dirt');
  assert.equal(h.state.drill.field[13][1].fill, true);

  const afterGeo = extractorRow(h.sys.projection(site.id)).geo;
  assert.equal(afterGeo.matrix, beforeGeo.matrix + 1);
  assert.equal(afterGeo.solid, beforeGeo.solid + 1);
  assert.deepEqual(afterGeo.ores, beforeGeo.ores);

  const field = h.sys._runtime(site).field;
  const tileObj = field[13][1];
  const swap = h.sys._previewCellSwap(site, field, 13, 1, EMPTY());
  assert.equal(swap.machineCount, 1);
  assert.equal(swap.gained.contacts, 0);
  assert.equal(swap.lost.contacts, 1);
  assert.equal(swap.lost.rate, CONTACT_YIELD.matrixPerMin);
  assert.deepEqual(Object.keys(swap.rateDelta), ['cmdty_silicate']);
  assert.equal(field[13][1], tileObj, 'preview restores the exact tile object');
});

// (d) Mirror neighbour seating: extractor at (10,10), whole ring cleared,
// one rubble dirt at (9,9) and one fallen slab at (10,9). Vein slab:
// (1 + 1*0.2)/5 = 0.24. Dirt slab: (0 + 2*0.2)/5 = 0.08. Same lengths in
// both shapes, so only the fall tile content distinguishes them.
test('X17(d) mirror neighbour seating: same-length vein-to-dirt fall swap recomputes', () => {
  const neighbour = (tile) => {
    const site = makeSiteRecord({ id: 'site_n', asteroidId: 900, sectorId: 'sec_core_alpha', createdT: 0 });
    site.boreSeed = 777;
    site.machines.push({ id: 'm1', defId: 'sm_extractor', col: 10, row: 10, mode: null, job: null, carry: {} });
    const ring = [];
    for (let dc = -1; dc <= 1; dc++) for (let dr = -1; dr <= 1; dr++) ring.push(tileIndex(10 + dc, 10 + dr));
    site.cleared = ring;
    site.drillRubble = [tileIndex(9, 9)];
    site.drillFill = [];
    site.drillVented = [];
    site.structure = { falls: [{ col: 10, row: 9, fromCol: 10, fromRow: 8, tile }] };
    return site;
  };
  const veinTile = { type: 'vein', ore: 'cmdty_ore_iron', hp: 5, maxHp: 5, hazard: false, tierReq: 1, hardness: 1, yieldU: 2 };
  const dirtTile = { type: 'dirt', hp: 4, maxHp: 4, ore: null, hazard: false, tierReq: 1, hardness: 0.7 };
  const state = {
    sites: { order: ['site_n'], byId: {}, worldOrder: [], worldById: {} },
    entities: new Map(), drill: { active: false }, simTime: 0, tick: 0,
    player: { cargo: { items: {} } },
  };
  const view = Object.create(asteroidSiteReadMethods);
  view.state = state;
  view._rt = new Map();
  view._surveyByAsteroid = new Map();
  view._accessCache = null;

  const first = neighbour(veinTile);
  state.sites.byId.site_n = first;
  assert.equal(view._seatingShareOf(first), 0.24);
  const swapped = neighbour(dirtTile);
  state.sites.byId.site_n = swapped;
  assert.equal(view._seatingShareOf(swapped), 0.08,
    'a same-length fall-content swap must not serve the cached vein share');
});

// (e) Regeneration: five 32u extractions give delta min(0.08, 32*0.0025)=0.08
// each, depletion exactly 0.4 (past the 0.35 regrowth band, richness
// 1-0.4*0.55=0.78). The 540 s clock is due AT lastRegrowT+540, not before.
// The unused-field plan from (0,0) places at NEXT_FIELD_PLACE_WU 1800 with
// one trail rock at 1100 plus the 5-rock cluster.
test('X17(e) field regeneration: due-clock boundaries and next-field replacement, no stale record', () => {
  const state = { simTime: 0, tick: 0, world: { currentSectorId: 'sec_x' } };
  for (let k = 0; k < 5; k++) {
    recordFieldExtraction(state, { fieldId: 'f_regen', sectorId: 'sec_x', extractedU: 32, simTime: k });
  }
  assert.equal(fieldMemoryReadout(state, 'f_regen').depletion, 0.4);
  assert.equal(fieldRegrowthDue(state, 'f_regen', 539), null);
  assert.deepEqual(fieldRegrowthDue(state, 'f_regen', 540), {
    fieldId: 'f_regen', sectorId: 'sec_x', depletion: 0.4, richnessMult: 0.78,
    band: 'worked', batches: 0,
  });

  const plan = planUsedUpFieldOpportunity({
    fieldId: 'f_regen', sectorId: 'sec_x', seed: 9, from: { x: 0, z: 0 }, fromRadius: 0,
  });
  assert.equal(plan.fieldId, 'next:f_regen');
  assert.equal(plan.distanceWU, 1800);
  assert.equal(plan.rocks.length, 6);
  assert.deepEqual(plan.rocks.map((r) => r.role), ['trail', 'cluster', 'cluster', 'cluster', 'cluster', 'cluster']);
  assert.ok(Math.abs(Math.hypot(plan.center.x, plan.center.z) - 1800) < 1e-9);
  recordNextFieldOpportunity(state, {
    sectorId: 'sec_x', fieldId: plan.fieldId, sourceFieldId: plan.sourceFieldId,
    center: plan.center, distanceWU: plan.distanceWU, rocks: plan.rocks.length,
    rockSpots: plan.rocks, simTime: 540,
  });
  recordNextFieldOpportunity(state, {
    sectorId: 'sec_x', fieldId: 'next:other', center: { x: 5, z: 6 },
    distanceWU: 900, rocks: 0, rockSpots: [], simTime: 541,
  });
  assert.equal(nextFieldOpportunityRecord(state, 'sec_x').fieldId, 'next:other',
    'the replacement record wins; no stale prior-field node remains');

  const regrown = recordFieldRegrowth(state, { fieldId: 'f_regen', sectorId: 'sec_x', simTime: 540 });
  assert.equal(regrown.regrownBatches, 1);
  assert.equal(regrown.lastRegrowT, 540);
  assert.equal(fieldRegrowthDue(state, 'f_regen', 1079), null);
  assert.equal(fieldRegrowthDue(state, 'f_regen', 1080).batches, 1);
  assert.equal(releaseNextFieldOpportunity(state, 'sec_x'), true);
  assert.equal(nextFieldOpportunityRecord(state, 'sec_x'), null);
  assert.equal(releaseNextFieldOpportunity(state, 'sec_x'), false);
});

// (f) Counting: the alt-cost commission path needs primary-missing,
// alt-missing and consume — three sector roster builds under the base code,
// exactly one when the roster is built once per synchronous commission.
// The follow-up commission on a second rock must then see the drained hold
// (freshness: no cross-pass sharing), missing the full primary and alt costs.
test('X17(f) commission: one sector roster build per pass, follow-up sees drained hold', () => {
  const h = makeHarness();
  setCargoExact(h, { cmdty_ore_iron: 6, cmdty_silicate: 6 });
  let builds = 0;
  const original = h.sys._sectorStores;
  h.sys._sectorStores = (...args) => { builds += 1; return original.apply(h.sys, args); };

  addAsteroid(h, 77, { x: 240, z: -120 });
  const res = h.sys.commissionFieldAsteroid(77, 'extractor');
  assert.equal(res.ok, true, res.reason);
  assert.equal(builds, 1, 'primary + alt missing checks and consume share one roster build');
  assert.equal(held(h, 'cmdty_ore_iron'), 0);
  assert.equal(held(h, 'cmdty_silicate'), 0);

  builds = 0;
  addAsteroid(h, 78, { x: 300, z: -120 });
  const refused = h.sys.commissionFieldAsteroid(78, 'extractor');
  assert.equal(builds, 1);
  assert.equal(refused.ok, false);
  assert.equal(refused.reason, 'materials');
  assert.deepEqual(refused.missing, { cmdty_regocrete: 4, cmdty_control_unit: 1 });
  assert.deepEqual(refused.altMissing, { cmdty_ore_iron: 6, cmdty_silicate: 6 });
});

// Sector projection: incoming rows follow byId value order (A, B, C here),
// inactive links drop, self links and cross-sector rows filter out at
// projection in both paths, sites.order never reorders incoming rows, and
// the grouped pass agrees with the standalone per-site scan exactly.
test('X17(f) sector projection incoming links: exact order and fields in both paths', () => {
  const h = makeHarness();
  const rec = (id, asteroidId) => makeSiteRecord({ id, asteroidId, sectorId: 'sec_core_alpha', createdT: 0 });
  const a = rec('site_a', 101);
  const b = rec('site_b', 102);
  const c = rec('site_c', 103);
  const d = rec('site_d', 104);
  d.sectorId = 'sec_other';
  a.links = [
    { id: 'l_ab', targetSiteId: 'site_b', kind: 'material', goodId: 'cmdty_ore_iron', ratePerMin: 5, transferredU: 12, active: true },
    { id: 'l_ab_off', targetSiteId: 'site_b', kind: 'material', active: false },
  ];
  b.links = [
    { targetSiteId: 'site_a', kind: 'power' },
    { id: 'l_bb_self', targetSiteId: 'site_b', kind: 'material', goodId: 'cmdty_silicate', ratePerMin: 9, transferredU: 1, active: true },
  ];
  c.links = [{ id: 'l_cb', targetSiteId: 'site_b', kind: 'power', ratePerMin: 3, transferredU: 7.5, active: true }];
  d.links = [{ id: 'l_db', targetSiteId: 'site_b', kind: 'material', goodId: 'cmdty_ore_iron', ratePerMin: 4, transferredU: 3, active: true }];
  h.state.sites.byId.site_a = a;
  h.state.sites.byId.site_b = b;
  h.state.sites.byId.site_c = c;
  h.state.sites.byId.site_d = d;
  // Deliberately shuffled against byId insertion order (A, B, C, D): the
  // incoming index groups in Object.values(byId) order, so B still reads
  // l_ab before l_cb; a group-by-sites.order pass would flip them.
  h.state.sites.order.push('site_c', 'site_d', 'site_a', 'site_b');

  const expectedForB = [
    { id: 'l_ab', fromSiteId: 'site_a', fromAsteroidId: 101, kind: 'material', goodId: 'cmdty_ore_iron', ratePerMin: 5, transferredU: 12 },
    { id: 'l_cb', fromSiteId: 'site_c', fromAsteroidId: 103, kind: 'power', goodId: null, ratePerMin: 3, transferredU: 7.5 },
  ];
  const net = h.sys.sectorNetworkProjection('sec_core_alpha');
  const byId = new Map(net.sites.map((n) => [n.siteId, n]));
  assert.deepEqual(byId.get('site_b').incomingLinks, expectedForB);
  assert.deepEqual(byId.get('site_a').incomingLinks, [
    { id: 'site_b->site_a:power', fromSiteId: 'site_b', fromAsteroidId: 102, kind: 'power', goodId: null, ratePerMin: 0, transferredU: 0 },
  ]);
  assert.deepEqual(byId.get('site_c').incomingLinks, []);
  assert.deepEqual(h.sys.projection('site_b').incomingLinks, expectedForB,
    'standalone projection scan agrees with the grouped sector pass');
});

// (d2) Neighbour-cache stamp completeness. Hand-derived shares reuse (d):
// extractorVein 5, plainRockWorth 0.2, so one plain ring cell is 0.04 and
// one vein ring cell plus one plain is (1 + 0.2)/5 = 0.24. The counted view
// wraps _rockField so a recompute is observable even when the fresh share
// happens to equal the cached one.
function seatNeighbour(overrides = {}) {
  const site = makeSiteRecord({ id: 'site_n', asteroidId: 900, sectorId: 'sec_core_alpha', createdT: 0 });
  site.boreSeed = 777;
  site.anchored = true;
  site.machines.push({ id: 'm1', defId: 'sm_extractor', col: 10, row: 10, mode: null, job: null, carry: {} });
  const ring = [];
  for (let dc = -1; dc <= 1; dc++) for (let dr = -1; dr <= 1; dr++) ring.push(tileIndex(10 + dc, 10 + dr));
  site.cleared = ring;
  site.drillRubble = [];
  site.drillFill = [];
  site.drillVented = [];
  site.drillScars = [];
  site.drillFaults = [];
  site.structure = { falls: [] };
  return Object.assign(site, overrides);
}

function seatState(byId) {
  return {
    sites: { order: Object.keys(byId), byId, worldOrder: [], worldById: {} },
    entities: new Map(), drill: { active: false }, simTime: 0, tick: 0,
    player: { cargo: { items: {} } },
  };
}

function countedMirrorView(state) {
  const view = Object.create(asteroidSiteReadMethods);
  view.state = state;
  view._rt = new Map();
  view._surveyByAsteroid = new Map();
  view._accessCache = null;
  let builds = 0;
  const rockField = view._rockField;
  view._rockField = (site) => { builds += 1; return rockField.call(view, site); };
  return { view, builds: () => builds };
}

// Dead-drop seal flip through the live neighbourLift path. The mouth cell
// (10,9) is absent from cleared in both states (sealing already dropped it)
// and carries a fallen vein slab: sealed, the cap paints plain rock over
// the vein (share (0 + 2*0.2)/5 = 0.08 with the (9,9) rubble dirt); open,
// the vein stands (share (1 + 1*0.2)/5 = 0.24). Only `sealed` flips.
test('X17(d2) dead-drop seal flip: neighbour lift recomputes cap share to open-mouth share', () => {
  const mouthIndex = tileIndex(10, 9);
  const ring = [];
  for (let dc = -1; dc <= 1; dc++) for (let dr = -1; dr <= 1; dr++) {
    const idx = tileIndex(10 + dc, 10 + dr);
    if (idx !== mouthIndex) ring.push(idx);
  }
  const veinTile = { type: 'vein', ore: 'cmdty_ore_iron', hp: 5, maxHp: 5, hazard: false, tierReq: 1, hardness: 1, yieldU: 2 };
  const neighbour = seatNeighbour({
    id: 'site_dd', asteroidId: 950,
    cleared: ring,
    drillRubble: [tileIndex(9, 9)],
    structure: { falls: [{ col: 10, row: 9, fromCol: 10, fromRow: 8, tile: veinTile }] },
    deadDrop: { sealed: true, witnessed: false, mouth: { col: 10, row: 9 } },
  });
  const main = makeSiteRecord({ id: 'site_dd_main', asteroidId: 951, sectorId: 'sec_core_alpha', createdT: 0 });
  main.anchored = true;
  main.machines.push({ id: 'mm', defId: 'sm_refinery', col: 5, row: 5, mode: null, job: null, carry: {} });
  main.links = [{ id: 'l_dd', targetSiteId: 'site_dd', kind: 'material', goodId: 'cmdty_ore_iron', ratePerMin: 1, transferredU: 0, active: true }];
  const state = seatState({ site_dd: neighbour, site_dd_main: main });
  const { view, builds } = countedMirrorView(state);
  const shareOfNeighbour = () => view.neighbourLift(main).rows.find((r) => r.siteId === 'site_dd')?.share;

  assert.equal(view._rockField(neighbour)[10][9].type, 'rock',
    'sealed mouth paints the rock cap over the vein slab');
  assert.equal(shareOfNeighbour(), 0.08);
  const buildsSealed = builds();
  assert.equal(shareOfNeighbour(), 0.08);
  assert.equal(builds(), buildsSealed, 'unchanged sealed neighbour stays cached');

  neighbour.deadDrop.sealed = false;
  assert.equal(view._rockField(neighbour)[10][9].type, 'vein',
    'open mouth paints the fallen geology, not the cap');
  const buildsOpenPaint = builds();
  assert.equal(shareOfNeighbour(), 0.24, 'seal flip must recompute, not serve the cap share');
  assert.equal(builds(), buildsOpenPaint + 1);

  neighbour.deadDrop.witnessed = true;
  assert.equal(shareOfNeighbour(), 0.24);
  assert.equal(builds(), buildsOpenPaint + 1,
    'witnessed never reaches the field, so it cannot bust the cache');
});

test('X17(d2) bore family change: resolved family keys the neighbour cache', () => {
  const neighbour = seatNeighbour({
    id: 'site_fam', asteroidId: 910, boreFamily: 'deep-core', drillRubble: [tileIndex(9, 9)],
  });
  const state = seatState({ site_fam: neighbour });
  const { view, builds } = countedMirrorView(state);

  view._seatingShareOf(neighbour);
  const built = builds();
  view._seatingShareOf(neighbour);
  assert.equal(builds(), built, 'unchanged family stays cached');

  neighbour.boreFamily = 'ast_icy';
  view._seatingShareOf(neighbour);
  assert.equal(builds(), built + 1, 'family change must recompute the generated geology');
  view._seatingShareOf(neighbour);
  assert.equal(builds(), built + 1, 'the recomputed family caches again');
});

// Effective (entity-preferred) flag lists. With no entity the site rubble
// list is empty and the whole ring is hollow: share 0. An entity rubble
// dirt at ring cell (9,9) is one plain contact: share 0.04. A site-only
// edit while the entity list overrides must stay a cache hit.
test('X17(d2) entity flag lists: effective rubble stamped, site-only divergence stays a hit', () => {
  const neighbour = seatNeighbour({ id: 'site_ent', asteroidId: 920 });
  const state = seatState({ site_ent: neighbour });
  const { view, builds } = countedMirrorView(state);

  assert.equal(view._seatingShareOf(neighbour), 0);
  const built = builds();
  assert.equal(view._seatingShareOf(neighbour), 0);
  assert.equal(builds(), built, 'unchanged neighbour stays cached');

  const ent = {
    id: 920, type: 'asteroid', alive: true,
    data: { drillRubble: [tileIndex(9, 9)] },
  };
  state.entities.set(920, ent);
  assert.equal(view._seatingShareOf(neighbour), 0.04,
    'entity rubble must recompute even though the site list never changed');
  assert.equal(builds(), built + 1);
  const builtEnt = builds();

  neighbour.drillRubble = [tileIndex(11, 11)];
  assert.equal(view._seatingShareOf(neighbour), 0.04);
  assert.equal(builds(), builtEnt,
    'site rubble under an entity override never reaches the field, so it cannot bust the cache');

  ent.data.drillRubble = [tileIndex(5, 5)];
  assert.equal(view._seatingShareOf(neighbour), 0,
    'entity-only same-length swap out of the ring must recompute');
  assert.equal(builds(), builtEnt + 1);

  ent.data.drillRubble = [tileIndex(9, 9)];
  assert.equal(view._seatingShareOf(neighbour), 0.04);
  const builtRevert = builds();
  assert.equal(view._seatingShareOf(neighbour), 0.04);
  assert.equal(builds(), builtRevert, 'after one recompute the reverted stamp hits again');
});

test('X17(d2) same-length list swaps: cleared and rubble contents key the neighbour cache', () => {
  const neighbour = seatNeighbour({
    id: 'site_swap', asteroidId: 930, drillRubble: [tileIndex(9, 9)],
  });
  const state = seatState({ site_swap: neighbour });
  const { view, builds } = countedMirrorView(state);

  assert.equal(view._seatingShareOf(neighbour), 0.04);
  neighbour.drillRubble = [tileIndex(5, 5)];
  assert.equal(view._seatingShareOf(neighbour), 0,
    'same-length rubble swap to outside the ring must recompute');
  neighbour.drillRubble = [tileIndex(9, 9)];
  assert.equal(view._seatingShareOf(neighbour), 0.04);

  const built = builds();
  neighbour.cleared = neighbour.cleared.filter((idx) => idx !== tileIndex(11, 11)).concat(tileIndex(5, 5));
  view._seatingShareOf(neighbour);
  assert.equal(builds(), built + 1, 'same-length cleared swap must recompute');
  view._seatingShareOf(neighbour);
  assert.equal(builds(), built + 1, 'the recomputed cleared set caches again');
});

// Fall stamp mirrors paintStructuralFalls (siteStructuralModel.js:309):
// `if (!fall || !fall.tile) continue`. A null/undefined fall entry paints
// nothing and must neither throw nor bust; tile null (paints nothing) and
// tile {} (paints a typeless fallen tile, which contactKind reads as plain
// basalt) land on different fields, so presence must stamp distinctly.
test('X17(d2) fall stamp: null fall entries skipped like paint, tile presence stamped', () => {
  const neighbour = seatNeighbour({ id: 'site_x17_null', asteroidId: 960, structure: { falls: [] } });
  const state = seatState({ site_x17_null: neighbour });
  const { view, builds } = countedMirrorView(state);

  assert.equal(view._seatingShareOf(neighbour), 0);
  const built0 = builds();
  neighbour.structure.falls = [null];
  assert.equal(view._seatingShareOf(neighbour), 0);
  assert.equal(builds(), built0, 'null fall entry paints nothing, so it hits without throwing');
  neighbour.structure.falls = [undefined];
  assert.equal(view._seatingShareOf(neighbour), 0);
  assert.equal(builds(), built0, 'undefined fall entry likewise paints nothing');

  const dirtTile = { type: 'dirt', hp: 4, maxHp: 4, ore: null, hazard: false, tierReq: 1, hardness: 0.7 };
  neighbour.structure.falls = [null, { col: 10, row: 9, fromCol: 10, fromRow: 8, tile: dirtTile }];
  assert.equal(view._seatingShareOf(neighbour), 0.04,
    'the surviving dirt fall is one plain matrix contact (0.2/5)');
  assert.equal(builds(), built0 + 1);

  neighbour.structure.falls = [{ col: 10, row: 9, fromCol: 10, fromRow: 8, tile: null }];
  assert.equal(view._seatingShareOf(neighbour), 0,
    'tile-less fall paints nothing; the cleared ring cell stays empty');
  const builtNull = builds();
  neighbour.structure.falls = [{ col: 10, row: 9, fromCol: 10, fromRow: 8, tile: {} }];
  assert.equal(view._seatingShareOf(neighbour), 0.04,
    'empty-object tile paints a fallen typeless tile, read as one plain basalt contact (0.2/5)');
  assert.equal(builds(), builtNull + 1, 'tile {} must bust against tile null');
  neighbour.structure.falls = [{ col: 10, row: 9, fromCol: 10, fromRow: 8 }];
  assert.equal(view._seatingShareOf(neighbour), 0);
  assert.equal(builds(), builtNull + 2, 'absent tile paints nothing like null tile');
  neighbour.structure.falls = [{ col: 10, row: 9, fromCol: 10, fromRow: 8, tile: null }];
  assert.equal(view._seatingShareOf(neighbour), 0);
  assert.equal(builds(), builtNull + 2, 'tile null stamps exactly like an absent tile');
});

// Hazard at a sealed mouth (boreDeadDrop.js:229): cap-missing is true when
// tile.hazard === true, and also when the tile carries ore; a plain dirt
// slab (ore null) stands unless hazard true forces the rock cap over it.
// Dirt and cap rock are both one plain contact (share 0.04 either way), so
// the bust is pinned on build counts plus the painted tile itself. Hazard
// stamps as a tri-state: true / false / absent each bust against the next.
test('X17(d2) fall hazard at a sealed mouth: true caps, false and absent stand, each busts', () => {
  const mouthIndex = tileIndex(10, 9);
  const ring = [];
  for (let dc = -1; dc <= 1; dc++) for (let dr = -1; dr <= 1; dr++) {
    const idx = tileIndex(10 + dc, 10 + dr);
    if (idx !== mouthIndex) ring.push(idx);
  }
  const dirt = (hazard) => (hazard === undefined
    ? { type: 'dirt', hp: 4, maxHp: 4, ore: null, tierReq: 1, hardness: 0.7 }
    : { type: 'dirt', hp: 4, maxHp: 4, ore: null, hazard, tierReq: 1, hardness: 0.7 });
  const neighbour = seatNeighbour({
    id: 'site_x17_haz', asteroidId: 961,
    cleared: ring,
    structure: { falls: [{ col: 10, row: 9, fromCol: 10, fromRow: 8, tile: dirt(false) }] },
    deadDrop: { sealed: true, witnessed: false, mouth: { col: 10, row: 9 } },
  });
  const state = seatState({ site_x17_haz: neighbour });
  const { view, builds } = countedMirrorView(state);
  const mouthTile = () => view._rockField(neighbour)[10][9];

  const standing = mouthTile();
  assert.equal(standing.type, 'dirt', 'hazard false, ore null: cap is not missing, fallen dirt stands');
  assert.equal(standing.fallen, true);
  assert.equal(view._seatingShareOf(neighbour), 0.04);

  neighbour.structure.falls[0].tile = dirt(true);
  const capped = mouthTile();
  assert.equal(capped.type, 'rock', 'hazard true: cap-missing, plain rock cap replaces the slab');
  assert.equal(capped.hazard, false);
  assert.equal(capped.fallen, undefined);
  const builtHazPaint = builds();
  assert.equal(view._seatingShareOf(neighbour), 0.04, 'cap rock is still one plain contact');
  assert.equal(builds(), builtHazPaint + 1, 'hazard true must bust against false at the sealed mouth');

  neighbour.structure.falls[0].tile = dirt(undefined);
  assert.equal(view._seatingShareOf(neighbour), 0.04);
  assert.equal(builds(), builtHazPaint + 2, 'hazard absent stamps distinctly from true');
  assert.equal(mouthTile().type, 'dirt', 'absent hazard is not === true, so no cap paints');

  neighbour.structure.falls[0].tile = dirt(false);
  const builtAbsent = builds();
  assert.equal(view._seatingShareOf(neighbour), 0.04);
  assert.equal(builds(), builtAbsent + 1,
    'hazard false must bust against absent (tri-state), at the same stamped share');
});

// Seed derivation (asteroidSiteReadModel.js:175-176): finite boreSeed wins,
// otherwise asteroidId, then (>>> 0) || 1. The cleared ring masks generated
// geology, so the share (one rubble plain contact, 0.04) is seed-invariant
// and the bust oracle is the build count.
test('X17(d2) bore seed change busts the neighbour cache, fallback derivation hits', () => {
  const neighbour = seatNeighbour({ id: 'site_x17_seed', asteroidId: 962, drillRubble: [tileIndex(9, 9)] });
  const state = seatState({ site_x17_seed: neighbour });
  const { view, builds } = countedMirrorView(state);

  assert.equal(view._seatingShareOf(neighbour), 0.04);
  const built0 = builds();
  assert.equal(view._seatingShareOf(neighbour), 0.04);
  assert.equal(builds(), built0, 'unchanged seed stays cached');

  neighbour.boreSeed = 778;
  assert.equal(view._seatingShareOf(neighbour), 0.04);
  assert.equal(builds(), built0 + 1, 'boreSeed change must recompute the generated geology');

  neighbour.boreSeed = undefined;
  assert.equal(view._seatingShareOf(neighbour), 0.04);
  assert.equal(builds(), built0 + 2, 'dropping boreSeed falls back to asteroidId and busts');

  neighbour.boreSeed = 962;
  assert.equal(view._seatingShareOf(neighbour), 0.04);
  assert.equal(builds(), built0 + 2,
    'explicit boreSeed equal to the asteroidId fallback derives the same seed and hits');
});

// Effective flag lists (asteroidSiteReadModel.js:195-199), one pin per list,
// mirroring the rubble pin in X17(d2) entity flag lists. Hand-derived
// shares: a vented empty ring cell pays a gas tap (0 + 1*0.4)/2 = 0.2
// (ventedGasFraction 0.4, fullSeat.gasTap 2); scars, fill marks and faults
// never change contactKind, so their shares stay put and the build count is
// the bust oracle. Each edit reverts and busts again.
test('X17(d2) flag-list stamps: vented, scars, fill and faults edits each bust', () => {
  const dirtTile = { type: 'dirt', hp: 4, maxHp: 4, ore: null, hazard: false, tierReq: 1, hardness: 0.7 };
  const cases = [
    {
      name: 'drillVented', id: 'site_x17_vent', asteroidId: 963, key: 'drillVented', at: tileIndex(9, 9),
      before: 0, after: 0.2,
      overrides: { machines: [{ id: 'm1', defId: 'sm_gas_tap', col: 10, row: 10, mode: null, job: null, carry: {} }] },
    },
    {
      name: 'drillScars', id: 'site_x17_scars', asteroidId: 964, key: 'drillScars', at: tileIndex(9, 9),
      before: 0, after: 0,
      overrides: {},
    },
    {
      name: 'drillFill', id: 'site_x17_fill', asteroidId: 965, key: 'drillFill', at: tileIndex(9, 9),
      before: 0.04, after: 0.04,
      overrides: { drillRubble: [tileIndex(9, 9)] },
    },
    {
      name: 'drillFaults', id: 'site_x17_faults', asteroidId: 966, key: 'drillFaults', at: tileIndex(10, 9),
      before: 0.04, after: 0.04,
      overrides: { structure: { falls: [{ col: 10, row: 9, fromCol: 10, fromRow: 8, tile: dirtTile }] } },
    },
  ];
  for (const c of cases) {
    const neighbour = seatNeighbour({ id: c.id, asteroidId: c.asteroidId, ...c.overrides });
    const state = seatState({ [c.id]: neighbour });
    const { view, builds } = countedMirrorView(state);

    assert.equal(view._seatingShareOf(neighbour), c.before, `${c.name} baseline share`);
    const built0 = builds();
    assert.equal(view._seatingShareOf(neighbour), c.before);
    assert.equal(builds(), built0, `${c.name} unchanged stays cached`);

    neighbour[c.key] = [c.at];
    assert.equal(view._seatingShareOf(neighbour), c.after, `${c.name} edit share`);
    assert.equal(builds(), built0 + 1, `${c.name} content must bust the neighbour cache`);

    neighbour[c.key] = [];
    assert.equal(view._seatingShareOf(neighbour), c.before, `${c.name} revert share`);
    assert.equal(builds(), built0 + 2, `${c.name} revert busts against the edited stamp`);
  }
});

// Move-only fall edit: same tile object, only col/row change. Ring corner
// (11,11) keeps one plain contact (share 0.04) but busts; leaving the ring
// drops the contact entirely (share 0).
test('X17(d2) fall move: col/row-only edits bust the neighbour cache', () => {
  const dirtTile = { type: 'dirt', hp: 4, maxHp: 4, ore: null, hazard: false, tierReq: 1, hardness: 0.7 };
  const neighbour = seatNeighbour({
    id: 'site_x17_move', asteroidId: 967,
    structure: { falls: [{ col: 10, row: 9, fromCol: 10, fromRow: 8, tile: dirtTile }] },
  });
  const state = seatState({ site_x17_move: neighbour });
  const { view, builds } = countedMirrorView(state);

  assert.equal(view._seatingShareOf(neighbour), 0.04);
  const built0 = builds();
  assert.equal(view._seatingShareOf(neighbour), 0.04);
  assert.equal(builds(), built0, 'unchanged fall stays cached');

  neighbour.structure.falls[0].col = 11;
  neighbour.structure.falls[0].row = 11;
  assert.equal(view._seatingShareOf(neighbour), 0.04,
    'ring-corner dirt fall is still one plain contact (0.2/5)');
  assert.equal(builds(), built0 + 1, 'move-only fall edit must bust');

  neighbour.structure.falls[0].col = 5;
  neighbour.structure.falls[0].row = 5;
  assert.equal(view._seatingShareOf(neighbour), 0,
    'fall outside the ring leaves every ring cell hollow');
  assert.equal(builds(), built0 + 2);
});

// Cleared lists stamp through normalizeClearedTiles (dedupe + sort), the
// exact set applyClearedTiles paints, so reordered or duplicated entries
// are the same field and must hit the cache.
test('X17(d2) cleared join: reordered and duplicated cleared tiles still hit', () => {
  const neighbour = seatNeighbour({ id: 'site_x17_clr', asteroidId: 968, drillRubble: [tileIndex(9, 9)] });
  const state = seatState({ site_x17_clr: neighbour });
  const { view, builds } = countedMirrorView(state);
  const ring0 = [...neighbour.cleared];

  assert.equal(view._seatingShareOf(neighbour), 0.04);
  const built0 = builds();

  neighbour.cleared = [...ring0].reverse();
  assert.equal(view._seatingShareOf(neighbour), 0.04);
  assert.equal(builds(), built0, 'reordered cleared list normalizes to the same stamp');

  neighbour.cleared = [...ring0, ring0[0], ring0[0]];
  assert.equal(view._seatingShareOf(neighbour), 0.04);
  assert.equal(builds(), built0, 'duplicated cleared entries dedupe to the same stamp');

  neighbour.cleared = ring0;
  assert.equal(view._seatingShareOf(neighbour), 0.04);
  assert.equal(builds(), built0);
});

// Over-stamp guards: fields the paint path never reads cannot bust the
// cache. paintStructuralFalls reads col/row/tile only (fromCol/fromRow are
// provenance), sealedMouth is null while the drop is open (mouth moves
// never reach the field), and resolveBoreFamily returns a stamped
// boreFamily before ever consulting typeId (drillFieldModel.js:509).
test('X17(d2) over-stamp: from*, open-mouth moves and typeId behind a stamped family still hit', () => {
  const dirtTile = { type: 'dirt', hp: 4, maxHp: 4, ore: null, hazard: false, tierReq: 1, hardness: 0.7 };
  const veinTile = { type: 'vein', ore: 'cmdty_ore_iron', hp: 5, maxHp: 5, hazard: false, tierReq: 1, hardness: 1, yieldU: 2 };

  const fromNeighbour = seatNeighbour({
    id: 'site_x17_from', asteroidId: 969,
    structure: { falls: [{ col: 10, row: 9, fromCol: 10, fromRow: 8, tile: dirtTile }] },
  });
  const fromState = seatState({ site_x17_from: fromNeighbour });
  const fromView = countedMirrorView(fromState);
  assert.equal(fromView.view._seatingShareOf(fromNeighbour), 0.04);
  const builtFrom = fromView.builds();
  fromNeighbour.structure.falls[0].fromCol = 3;
  fromNeighbour.structure.falls[0].fromRow = 4;
  assert.equal(fromView.view._seatingShareOf(fromNeighbour), 0.04);
  assert.equal(fromView.builds(), builtFrom,
    'fromCol/fromRow never reach the field, so they cannot bust the cache');

  const mouthNeighbour = seatNeighbour({
    id: 'site_x17_mouth', asteroidId: 970,
    structure: { falls: [{ col: 10, row: 9, fromCol: 10, fromRow: 8, tile: veinTile }] },
    deadDrop: { sealed: false, witnessed: false, mouth: { col: 10, row: 9 } },
  });
  const mouthState = seatState({ site_x17_mouth: mouthNeighbour });
  const mouthView = countedMirrorView(mouthState);
  assert.equal(mouthView.view._seatingShareOf(mouthNeighbour), 0.2,
    'open mouth: the fallen vein stands as one vein contact (1/5)');
  const builtMouth = mouthView.builds();
  mouthNeighbour.deadDrop.mouth = { col: 12, row: 12 };
  assert.equal(mouthView.view._seatingShareOf(mouthNeighbour), 0.2);
  assert.equal(mouthView.builds(), builtMouth,
    'while open, sealedMouth is null and the mouth never reaches the stamp');

  const typeNeighbour = seatNeighbour({
    id: 'site_x17_type', asteroidId: 971, boreFamily: 'deep-core', drillRubble: [tileIndex(9, 9)],
  });
  const typeState = seatState({ site_x17_type: typeNeighbour });
  const typeView = countedMirrorView(typeState);
  assert.equal(typeView.view._seatingShareOf(typeNeighbour), 0.04);
  const builtType = typeView.builds();
  typeNeighbour.typeId = 'ast_icy';
  assert.equal(typeView.view._seatingShareOf(typeNeighbour), 0.04);
  assert.equal(typeView.builds(), builtType,
    'a stamped boreFamily resolves before typeId, so the flip cannot bust');
});

// _previewCellSwap stages the swapped tile in place and restores it in
// finally (asteroidSiteReadModel.js:542). A poisoned nextTile throws when
// contactProfile reads it inside the try; the saved tile object must be
// exactly back in the cell afterwards.
test('X17(d) preview cell swap: a throw inside the try still restores the exact cell', () => {
  const h = makeHarness();
  const site = installExtractorSite(h);
  const field = h.sys._runtime(site).field;
  const saved = field[13][1];
  const poison = new Proxy({}, { get() { throw new Error('poison tile'); } });
  assert.throws(() => h.sys._previewCellSwap(site, field, 13, 1, poison), /poison tile/);
  assert.equal(field[13][1], saved, 'finally restores the saved tile object, never the poison');
});

// Roster sharing beyond commission (asteroidSites.js:2677 defence,
// :2739 drone, :2836 blueprint): each flow builds the sector-store roster
// once and shares it across its missing checks and consume. Turret primary
// {alloys:2, electronics:1} misses, alt {ore_iron:5, ore_titanium:2} is
// exact, so a revert to per-check builds reads 3 builds where shared
// reads 1. The drained follow-up refusal shares one build across both
// missing checks where a revert reads 2.
test('X17(f) defence deploy: one sector roster build across missing checks and consume', () => {
  const h = makeHarness();
  const site = installExtractorSite(h);
  removeCargo(h.state, 'cmdty_alloys', 9999);
  removeCargo(h.state, 'cmdty_electronics', 9999);
  setCargoExact(h, { cmdty_ore_iron: 5, cmdty_ore_titanium: 2 });
  const counter = sectorStoreCounter(h);

  const res = h.sys.deploySiteDefense(site.id, 'turret');
  assert.equal(res.ok, true, res.reason);
  assert.equal(counter.builds(), 1, 'primary + alt missing checks and consume share one roster build');
  assert.equal(site.defenses.length, 1);
  assert.equal(held(h, 'cmdty_ore_iron'), 0);
  assert.equal(held(h, 'cmdty_ore_titanium'), 0);

  counter.reset();
  const refused = h.sys.deploySiteDefense(site.id, 'turret');
  assert.equal(counter.builds(), 1);
  assert.equal(refused.ok, false);
  assert.equal(refused.reason, 'materials');
  assert.deepEqual(refused.missing, { cmdty_alloys: 2, cmdty_electronics: 1 });
  assert.deepEqual(refused.altMissing, { cmdty_ore_iron: 5, cmdty_ore_titanium: 2 });
});

// Harvester primary {refined_metals:2, electronics:1} misses, alt
// {ore_iron:5, silicate:4} is exact: shared roster reads 1 build, revert
// reads 3. Drone capacity is the 6-per-site baseline, so the drained
// follow-up reaches the materials refusal at 1 build (revert: 2).
test('X17(f) drone commission: one sector roster build across missing checks and consume', () => {
  const h = makeHarness();
  const site = installExtractorSite(h);
  removeCargo(h.state, 'cmdty_refined_metals', 9999);
  removeCargo(h.state, 'cmdty_electronics', 9999);
  setCargoExact(h, { cmdty_ore_iron: 5, cmdty_silicate: 4 });
  const counter = sectorStoreCounter(h);

  const res = h.sys.commissionSiteDrone(site.id, 'harvester');
  assert.equal(res.ok, true, res.reason);
  assert.equal(counter.builds(), 1, 'primary + alt missing checks and consume share one roster build');
  assert.equal(site.drones.length, 1);
  assert.equal(held(h, 'cmdty_ore_iron'), 0);
  assert.equal(held(h, 'cmdty_silicate'), 0);

  counter.reset();
  const refused = h.sys.commissionSiteDrone(site.id, 'harvester');
  assert.equal(counter.builds(), 1);
  assert.equal(refused.ok, false);
  assert.equal(refused.reason, 'materials');
  assert.deepEqual(refused.missing, { cmdty_refined_metals: 2, cmdty_electronics: 1 });
  assert.deepEqual(refused.altMissing, { cmdty_ore_iron: 5, cmdty_silicate: 4 });
});

// Blueprint bp_starter_pocket installs core {regocrete:2, control:1,
// refined:1} + extractor {regocrete:2, control:1} + cargo port
// {regocrete:5, control:1, electronics:1} = regocrete 9, control 3,
// refined 1, electronics 1, all covered by the post-install hold. One
// missing check + consume: shared roster reads 1 build, revert reads 2.
// The seat is found by the flow's own findBestBlueprintSeats (no anchor).
test('X17(f) blueprint apply: one sector roster build across missing check and consume', () => {
  const h = makeHarness();
  const site = installExtractorSite(h);
  const counter = sectorStoreCounter(h);
  const regoBefore = held(h, 'cmdty_regocrete');

  const res = h.sys.applySiteBlueprint(site.id, 'bp_starter_pocket');
  assert.equal(res.ok, true, res.reason);
  assert.equal(counter.builds(), 1, 'missing check and consume share one roster build');
  assert.equal(res.installedCount, 3, 'core + extractor + cargo port');
  assert.equal(held(h, 'cmdty_regocrete'), regoBefore - 9, 'exact total regocrete spent from the hold');
});

// wantedByTarget memo (asteroidSites.js:3228): two material links to the
// same target collect the target's wanted inputs once per pass. The
// target machine's mode is a counting getter; one collection reads it
// twice (truthiness + recipe lookup at :3262), so two links read 2 where
// a per-link revert reads 4. Both links run live: source budget is
// 18/min over 60 s, target room is the 80-unit lane base.
test('X17(f2) inter-site material links: wanted inputs collected once per target per pass', () => {
  const h = makeHarness();
  const source = installExtractorSite(h);
  const target = makeSiteRecord({ id: 'site_x17_target', asteroidId: 901, sectorId: 'sec_core_alpha', createdT: 0 });
  target.machines.push({ id: 'tm1', defId: 'sm_extractor', col: 10, row: 10, job: null, carry: {} });
  let modeReads = 0;
  Object.defineProperty(target.machines[0], 'mode', {
    configurable: true,
    enumerable: true,
    get() { modeReads += 1; return 'sr_smelt_iron'; },
  });
  h.state.sites.byId.site_x17_target = target;
  h.state.sites.order.push('site_x17_target');
  h.sys._runtime(target);
  h.sys._runtime(source);
  source.laneStores[0].store.cmdty_ore_iron = 10;
  source.laneStores[0].store.cmdty_silicate = 10;
  source.links = [
    { id: 'l_w1', targetSiteId: 'site_x17_target', kind: 'material', active: true, transferredU: 0 },
    { id: 'l_w2', targetSiteId: 'site_x17_target', kind: 'material', active: true, transferredU: 0 },
  ];

  modeReads = 0;
  h.sys._stepInterSiteMaterialLinks(source, 60, h.state);
  assert.equal(modeReads, 2, 'one wanted collection serves both links to the same target');
  assert.equal(source.links[0].transferredU > 0, true, 'first link moved live stock');
  assert.equal(source.links[1].transferredU > 0, true, 'second link moved live stock');
});
