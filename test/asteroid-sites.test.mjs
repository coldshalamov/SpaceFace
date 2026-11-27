// Asteroid sites — focused deterministic coverage for the machine-design surface.
// Pure math (siteProduction/siteLogistics) + system behavior (asteroidSites): install law,
// core anchoring, unanchored loss, production flow, courier launch/loss determinism, and the
// save roundtrip. No DOM, no wall clock, seeded state only (test/AGENTS.md).
import test from 'node:test';
import assert from 'node:assert/strict';

import { generateDrillField, tileIndex, DRILL_CONST } from '../src/systems/drill.js';
import {
  contactProfile, machineCapability, stepContinuousRecipe, stepFabricator,
} from '../src/systems/siteProduction.js';
import {
  connectivityMask, buildComponents, reconcileStores, podLossChance, fleetEstimate, laneCapacity,
} from '../src/systems/siteLogistics.js';
import { automation } from '../src/systems/automation.js';
import {
  asteroidSites,
  makeSiteRecord,
  getAsteroidSiteFromState,
  findAsteroidSiteFromState,
  projectAsteroidSiteFromState,
  canInstallAsteroidSiteFromState,
} from '../src/systems/asteroidSites.js';
import { SITE_MACHINE_BY_ID, SITE_BALANCE, CONTACT_YIELD } from '../src/data/sites.js';
import { COMMODITIES } from '../src/data/commodities.js';
import { findStarterBay, miningNextStep } from '../src/ui/asteroid/progressionGuide.js';
import { findFactoryRoute } from '../src/ui/asteroid/networkRoute.js';

const { COLS, ROWS } = DRILL_CONST;

const EMPTY = () => ({ type: 'empty', hp: 0, maxHp: 0, ore: null, hazard: false, tierReq: 1, hardness: 0 });

function makeField(fill = 'dirt') {
  const field = [];
  for (let c = 0; c < COLS; c++) {
    field[c] = [];
    for (let r = 0; r < ROWS; r++) {
      field[c][r] = fill === 'empty' ? EMPTY() : { type: fill, hp: 4, maxHp: 4, ore: null, hazard: false, tierReq: 1, hardness: 0.7 };
    }
  }
  return field;
}

test('asteroid read selectors answer from mirrored site records without mutation', () => {
  const site = makeSiteRecord({
    id: 'site_read', asteroidId: 42, sectorId: 'sector_helios_prime', fieldId: null, createdT: 0,
  });
  const state = {
    sites: { order: [site.id], byId: { [site.id]: site }, worldOrder: [], worldById: {} },
    entities: new Map(),
    drill: { active: false, asteroidId: 42, field: null },
    player: { cargo: { items: {} } },
  };
  const before = structuredClone(state.sites);

  assert.equal(getAsteroidSiteFromState(state, site.id), site);
  assert.equal(findAsteroidSiteFromState(state, 42), site);
  const projection = projectAsteroidSiteFromState(state, site.id);
  assert.equal(projection.machines.length, 0);
  assert.equal(canInstallAsteroidSiteFromState(state, {
    asteroidId: 42, defId: 'sm_extractor', col: 1, row: 1,
  }).reason, 'no-asteroid');
  projection.site.laneStores.push({ cells: [1], store: { cmdty_ore_iron: 9 } });
  assert.deepEqual(state.sites, before);
});

// ------------------------------------------------------------------ pure math

test('contactProfile counts the 8-ring and treats bounds as empty', () => {
  const field = makeField('dirt');
  field[5][5] = EMPTY();
  field[5][4] = EMPTY(); // hollow access above
  field[6][5] = { type: 'rock', hp: 8, maxHp: 8, ore: null, hazard: false, tierReq: 1, hardness: 1.2 };
  field[4][5] = { type: 'gas', hp: 1, maxHp: 1, ore: null, hazard: true, tierReq: 1, hardness: 0.5 };
  field[6][6] = { type: 'vein', hp: 5, maxHp: 5, ore: 'cmdty_ore_iron', yieldU: 2, hazard: false, tierReq: 1, hardness: 1 };
  const p = contactProfile(field, 5, 5, COLS, ROWS);
  assert.equal(p.empty, 1);
  assert.equal(p.basalt, 1);
  assert.equal(p.gas, 1);
  assert.equal(p.ores.cmdty_ore_iron, 1);
  assert.equal(p.matrix, 4);
  assert.equal(p.solid, 7);
  // Corner cell: 5 of the ring are out of bounds → empty.
  const corner = contactProfile(field, 0, 0, COLS, ROWS);
  assert.equal(corner.cells.length, 8);
  assert.ok(corner.empty >= 5);
});

test('machineCapability: extractor pays per contact, gas tap splits by mode', () => {
  const field = makeField('dirt');
  field[5][5] = EMPTY();
  field[5][4] = EMPTY();
  const extractor = SITE_MACHINE_BY_ID.get('sm_extractor');
  const p = contactProfile(field, 5, 5, COLS, ROWS);
  const cap = machineCapability(extractor, p, null);
  // 8-ring minus the one hollow access cell = 7 matrix contacts (the brief's theoretical max).
  assert.equal(cap.outputsPerMin.cmdty_silicate, 7 * CONTACT_YIELD.matrixPerMin);
  assert.equal(cap.powerDraw, 6);

  const gasField = makeField('dirt');
  gasField[5][5] = EMPTY();
  gasField[4][5] = { type: 'gas', hp: 1, maxHp: 1, ore: null, hazard: true, tierReq: 1, hardness: 0.5 };
  gasField[6][5] = { type: 'gas', hp: 1, maxHp: 1, ore: null, hazard: true, tierReq: 1, hardness: 0.5 };
  const tap = SITE_MACHINE_BY_ID.get('sm_gas_tap');
  const gp = contactProfile(gasField, 5, 5, COLS, ROWS);
  const genCap = machineCapability(tap, gp, 'generate');
  assert.equal(genCap.powerGen, 2 * CONTACT_YIELD.gasPowerPerContact);
  assert.equal(genCap.outputsPerMin.cmdty_gas_hydrogen, undefined);
  const feedCap = machineCapability(tap, gp, 'feedstock');
  assert.equal(feedCap.powerGen, 0);
  assert.equal(feedCap.outputsPerMin.cmdty_gas_hydrogen, 2 * CONTACT_YIELD.gasFeedPerMinPerContact);
  const splitCap = machineCapability(tap, gp, 'split');
  assert.equal(splitCap.powerGen, CONTACT_YIELD.gasPowerPerContact);
  assert.equal(splitCap.outputsPerMin.cmdty_gas_hydrogen, CONTACT_YIELD.gasFeedPerMinPerContact);
});

test('stepContinuousRecipe starves, throttles, and carries fractions', () => {
  const store = { cmdty_ore_iron: 4 };
  const carry = {};
  // 1 minute at full power: rated 3 input-u/min but only 4 iron on hand → starved at 4.
  const res = stepContinuousRecipe({
    recipeId: 'sr_smelt_iron', dtMin: 2, powerRatio: 1, store,
    roomFor: () => 100, carry, throughputBudget: 100,
  });
  assert.equal(res.status, 'starved');
  assert.ok(store.cmdty_ore_iron < 1e-9);
  assert.equal(store.cmdty_refined_metals, 2);
  // No power → nothing moves.
  const dead = stepContinuousRecipe({
    recipeId: 'sr_smelt_iron', dtMin: 1, powerRatio: 0, store: { cmdty_ore_iron: 10 },
    roomFor: () => 100, carry: {}, throughputBudget: 100,
  });
  assert.equal(dead.status, 'no-power');
  // Fractional carry accumulates to whole units.
  const s2 = { cmdty_ore_iron: 100 };
  const c2 = {};
  let whole = 0;
  for (let i = 0; i < 60; i++) {
    stepContinuousRecipe({
      recipeId: 'sr_smelt_iron', dtMin: 1 / 60, powerRatio: 1, store: s2,
      roomFor: () => 100, carry: c2, throughputBudget: 100,
    });
  }
  whole = s2.cmdty_refined_metals || 0;
  assert.ok(whole >= 1, `expected ≥1 refined metal after a rated minute, got ${whole}`);
});

test('stepFabricator commits a batch and scraps it on retool', () => {
  const store = { cmdty_refined_metals: 2, cmdty_purified_silica: 2, cmdty_electronics: 2 };
  const machine = { job: null, carry: {} };
  const start = stepFabricator({
    machine, recipeId: 'sr_fab_courier', dtS: 1, powerRatio: 1, store,
    roomFor: () => 100, wantsBuild: true,
  });
  assert.equal(start.started, true);
  assert.equal(store.cmdty_refined_metals, 1); // inputs committed up front
  // Complete after buildS seconds.
  let completed = null;
  for (let i = 0; i < 95 && !completed; i++) {
    const r = stepFabricator({
      machine, recipeId: 'sr_fab_courier', dtS: 1, powerRatio: 1, store,
      roomFor: () => 100, wantsBuild: false,
    });
    if (r.completed) completed = r.completed;
  }
  assert.ok(completed && completed.outputId === 'pod');
  // Retool mid-batch scraps the committed inputs.
  stepFabricator({ machine, recipeId: 'sr_fab_courier', dtS: 1, powerRatio: 1, store, roomFor: () => 100, wantsBuild: true });
  assert.ok(machine.job);
  const before = { ...store };
  stepFabricator({ machine, recipeId: 'sr_cast_regocrete', dtS: 1, powerRatio: 1, store, roomFor: () => 100, wantsBuild: false });
  assert.equal(machine.job, null);
  assert.deepEqual(store, before); // nothing refunded, nothing double-charged
});

test('components: machines conduct; masks encode NESW', () => {
  const cells = new Set([tileIndex(5, 5), tileIndex(7, 5)]);
  const machines = new Map([[tileIndex(6, 5), 'm1']]);
  const comps = buildComponents(cells, machines, COLS);
  assert.equal(comps.length, 1); // the machine bridges the two cable cells
  assert.deepEqual(comps[0].machineIds, ['m1']);
  const has = (c, r) => cells.has(tileIndex(c, r)) || machines.has(tileIndex(c, r));
  assert.equal(connectivityMask(has, 6, 5), 2 | 8); // E + W neighbors
  const cap = laneCapacity(comps[0], () => 0);
  assert.equal(cap, SITE_BALANCE.laneStoreBase + 2 * SITE_BALANCE.laneStorePerCell);
});

test('reconcileStores re-homes stock by cell overlap and spills orphans', () => {
  const prev = [
    { cells: [10, 11, 12], store: { cmdty_silicate: 9 } },
    { cells: [50], store: { cmdty_ore_iron: 4 } },
  ];
  const comps = [
    { key: 'netA', cells: [11, 12, 13] },   // majority of first store's cells
    { key: 'netB', cells: [90] },            // second store's cells all gone → spilled
  ];
  const map = reconcileStores(prev, comps);
  assert.equal(map.netA.cmdty_silicate, 9);
  assert.equal(map.netB.cmdty_ore_iron, undefined);
});

test('pod loss and fleet estimate math', () => {
  assert.ok(podLossChance(0) >= SITE_BALANCE.podLossBase);
  assert.ok(podLossChance(1) <= SITE_BALANCE.podLossCap);
  assert.ok(podLossChance(1) > podLossChance(0.2), 'danger raises loss odds');
  const est = fleetEstimate({ exportRatePerMin: 6, podCapacity: 12, podBuildS: 90, podsReady: 3, podTarget: 2 });
  assert.equal(est.podsPerMinNeeded, 0.5);
  assert.ok(est.podsPerMinBuilt > est.podsPerMinNeeded);
  assert.equal(est.surplusPods, 1);
  assert.equal(est.starving, false);
});

// ------------------------------------------------------------------ system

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

function makeHarness({ credits = true } = {}) {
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
  const spawned = [];
  const helpers = {
    spawnEntity(spec) {
      const ent = { id: nextId++, alive: true, ...spec };
      ent.data = spec.data || {};
      entities.set(ent.id, ent);
      spawned.push(ent);
      return ent;
    },
  };
  const passiveCalls = [];
  const registry = {
    get(name) {
      if (name === 'automation' && credits) {
        return {
          creditPassive(gross, source) {
            const credited = Math.round(gross * 0.5); // mirror automation's numeric return contract
            passiveCalls.push({ gross, source, credited });
            return credited;
          },
        };
      }
      return null;
    },
  };
  const sys = Object.create(asteroidSites);
  sys.init({ state, bus, helpers, registry });
  return { sys, state, bus, entities, helpers, spawned, passiveCalls };
}

function makeRealPassiveBridge(capBudget) {
  const events = [];
  const automationSys = Object.create(automation);
  automationSys.state = {
    automation: { meta: {} },
    player: { stats: {} },
  };
  automationSys.bus = {
    emit(name, payload) { events.push({ name, payload }); },
  };
  automationSys._capBudget = capBudget;

  const siteSys = Object.create(asteroidSites);
  siteSys._registry = {
    get(name) { return name === 'automation' ? automationSys : null; },
  };
  return { siteSys, automationSys, events };
}

function addAsteroid(h, id = 42) {
  const ent = {
    id, type: 'asteroid', alive: true, pos: { x: 120, z: -40 }, radius: 9,
    data: { typeId: 'ast_common_rock', yieldU: 18, drillCleared: [], fieldId: 'field_1' },
  };
  h.entities.set(id, ent);
  return ent;
}

/** Open a live drill session with a hand-carved pocket so installs validate. */
function openSession(h, asteroidId, cells) {
  const field = generateDrillField(asteroidId);
  for (const [c, r] of cells) field[c][r] = EMPTY();
  const ent = h.entities.get(asteroidId);
  ent.data.drillCleared = cells.map(([c, r]) => tileIndex(c, r));
  h.state.drill = { active: true, asteroidId, field, avatar: { col: cells[0][0], row: cells[0][1] } };
  return field;
}

const POCKET = [[14, 2], [14, 0], [14, 1], [13, 2], [15, 2], [13, 1], [15, 1], [13, 3], [14, 3]];

test('factory routes connect working power and send a refinery the feedstock it is missing', () => {
  const h = makeHarness();
  addAsteroid(h);
  const field = openSession(h, 42, [
    [14, 0], [15, 0], [16, 0], [17, 0], [18, 0], [14, 1], [15, 1], [16, 1], [17, 1], [18, 1],
  ]);
  field[16][2] = { ...field[16][2], type: 'vein', ore: 'cmdty_ore_iron', yieldU: 8 };
  const install = (defId, col) => {
    const result = h.sys.installMachine({ asteroidId: 42, defId, col, row: 1 });
    assert.ok(result.ok, result.reason);
    return result;
  };
  const { siteId } = install('sm_massline_core', 14);
  const { machineId: extractor } = install('sm_extractor', 16);
  const { machineId: refinery } = install('sm_refinery', 18);
  const site = h.sys.getSite(siteId);
  const tick = () => h.sys._tickSite(site, 1, h.state, { workbench: true });
  const trace = (id, expected) => {
    const projection = h.sys.projection(siteId);
    const step = miningNextStep({ drill: h.state.drill, site, projection });
    assert.equal(step.id, id);
    const cells = findFactoryRoute(field, projection, step.route);
    assert.deepEqual(cells, expected);
    for (const { col, row } of cells) assert.ok(h.sys.setOverlay(siteId, step.route.kind, col, row, true).ok);
    tick();
  };
  tick();
  trace('power', [{ col: 15, row: 1 }]);
  trace('power', [{ col: 17, row: 1 }]);
  const rt = h.sys._runtime(site);
  const refineryStore = rt.stores[rt.laneCompByMachine[refinery]];
  refineryStore.cmdty_silicate = 4;
  const alternate = miningNextStep({ drill: h.state.drill, site, projection: h.sys.projection(siteId) });
  assert.equal(alternate.id, 'recipe');
  assert.match(alternate.detail, /Fuse Silica/);
  delete refineryStore.cmdty_silicate;
  rt.stores[rt.laneCompByMachine[extractor]].cmdty_ore_iron = 8;
  trace('feed', [{ col: 17, row: 1 }]);
  const ref = h.sys.projection(siteId).machines.find(m => m.id === refinery);
  assert.ok(ref.status.ratePerMin.cmdty_refined_metals > 0, 'traced feed becomes real refinery output');
});

test('starter bays keep the shaft open and let an extractor use the Core directly', () => {
  const h = makeHarness();
  addAsteroid(h);
  const cells = [[14, 2], [14, 1], [14, 0], [15, 2], [15, 1], [15, 0]];
  openSession(h, 42, cells);
  const drill = h.state.drill;
  drill.field = makeField();
  const bypassWall = drill.field[15][1];
  for (const [col, row] of cells) drill.field[col][row] = EMPTY();
  const canInstall = request => canInstallAsteroidSiteFromState(h.state, request);
  const core = { asteroidId: 42, defId: 'sm_massline_core', col: 14, row: 1, preview: true };
  assert.equal(canInstall(core).sealsReturn, false, 'the two-wide chamber has a bypass');
  drill.field[15][1] = bypassWall;
  assert.equal(canInstall(core).sealsReturn, true, 'a machine in the single-file shaft would trap the rover');
  assert.equal(h.sys.canInstall(core).sealsReturn, true, 'the owner and mirror agree');
  assert.deepEqual(findStarterBay({ drill, defId: core.defId, canInstall }), { col: 15, row: 2 });
  const stake = h.sys.installMachine({ ...core, col: 15, row: 2 });
  assert.ok(stake.ok);
  const site = h.sys.getSite(stake.siteId);

  // The rover stands in the shaft, and has excavated a new bay next to the Core since staking.
  drill.field[15][1] = EMPTY();
  h.sys._markDirty(site.id, { field: true });
  const defId = 'sm_extractor';
  const bay = findStarterBay({ drill, site, defId, canInstall });
  assert.deepEqual(bay, { col: 15, row: 1 });
  const producer = h.sys.installMachine({ asteroidId: 42, defId, ...bay });
  assert.ok(producer.ok);
  const machine = h.sys.projection(site.id).machines.find(row => row.defId === defId);
  assert.ok(machine.powerRatio > 0 && machine.laneKey != null);
});

test('install law: hollow + rover adjacency + materials; core anchors and freezes the seed', () => {
  const h = makeHarness();
  addAsteroid(h);
  openSession(h, 42, POCKET);

  // Solid cell rejected.
  let res = h.sys.installMachine({ asteroidId: 42, defId: 'sm_extractor', col: 2, row: 20 });
  assert.equal(res.reason, 'not-hollow');
  // Distant hollow cell rejected pre-core (manual install is physical).
  res = h.sys.installMachine({ asteroidId: 42, defId: 'sm_extractor', col: 15, row: 1 });
  assert.equal(res.reason, 'rover-not-adjacent');
  // Adjacent hollow works and opens the claim.
  res = h.sys.installMachine({ asteroidId: 42, defId: 'sm_extractor', col: 13, row: 2 });
  assert.equal(res.ok, true);
  const site = h.sys.getSite(res.siteId);
  assert.equal(site.anchored, true, 'the first machine stakes the claim');
  // Gas tap demands a gas contact.
  res = h.sys.installMachine({ asteroidId: 42, defId: 'sm_gas_tap', col: 15, row: 2 });
  assert.equal(res.reason, 'needs-gas-contact');
  // Core is unique power/command. The first machine already froze boreSeed and stamped the rock.
  // PQ-024: the exterior relay is the PRODUCING site's consequence — committed (anchored,
  // pre-output) sites project nothing yet.
  res = h.sys.installMachine({ asteroidId: 42, defId: 'sm_massline_core', col: 14, row: 1 });
  assert.equal(res.ok, true);
  assert.equal(site.anchored, true);
  assert.equal(site.boreSeed, 42);
  assert.equal(h.entities.get(42).data.siteAnchored, true);
  assert.ok(!h.spawned.some((e) => e.data && e.data.siteBeacon === site.id),
    'no exterior relay before the first real output (PQ-024: committed = 0)');
  assert.equal(site.survey && site.survey.lifecycle, 'committed',
    'Core commitment records the durable survey (derived when no pulse assay exists)');
  // Second core refused.
  res = h.sys.installMachine({ asteroidId: 42, defId: 'sm_massline_core', col: 15, row: 1 });
  assert.equal(res.reason, 'unique');
  // Anchoring removes the adjacency chore, not physical access. The core closes the only
  // entrance here; excavate a bypass before remotely placing a port beyond it.
  h.state.drill.field[13][0] = EMPTY();
  h.sys._markDirty(site.id, { field: true });
  res = h.sys.installMachine({ asteroidId: 42, defId: 'sm_cargo_port', col: 13, row: 0 });
  assert.equal(res.reason, 'no-access-route');
  h.state.drill.field[15][0] = EMPTY();
  h.sys._markDirty(site.id, { field: true });
  res = h.sys.installMachine({ asteroidId: 42, defId: 'sm_cargo_port', col: 13, row: 0 });
  assert.equal(res.ok, true);
});

test('construction draws only from the lane component that would own the install cell (A10 ruling)', () => {
  const h = makeHarness();
  addAsteroid(h);
  openSession(h, 42, POCKET);
  const res = h.sys.installMachine({ asteroidId: 42, defId: 'sm_extractor', col: 13, row: 2 });
  const site = h.sys.getSite(res.siteId);
  // Seed the extractor's network store. The core install cell (14,1) is NOT 4-adjacent to the
  // extractor and no lane bridges them, so that stock is physically elsewhere: under the A10
  // ownership ruling it must NOT fund this build — the ship hold pays the full cost and the
  // disconnected store is untouched. (The old behavior drained EVERY lane store on the site;
  // that was the reviewed defect, and this test used to pin it.)
  h.sys._runtime(site);
  site.laneStores[0].store.cmdty_regocrete = 2;
  const cargoBefore = h.state.player.cargo.items.cmdty_regocrete;
  const res2 = h.sys.installMachine({ asteroidId: 42, defId: 'sm_massline_core', col: 14, row: 1 });
  assert.equal(res2.ok, true);
  const coreCost = SITE_MACHINE_BY_ID.get('sm_massline_core').cost.cmdty_regocrete;
  assert.equal(h.state.player.cargo.items.cmdty_regocrete, cargoBefore - coreCost,
    'the ship hold pays the FULL cost — a disconnected network cannot fund construction');
  const totalRegoInStores = h.sys.getSite(res.siteId).laneStores
    .reduce((s, ls) => s + Math.max(0, Number(ls.store.cmdty_regocrete) || 0), 0);
  assert.equal(totalRegoInStores, 2, 'the disconnected store keeps its 2u untouched');
});

test('the first machine stakes the claim; the rock rematerializes after it dies', () => {
  const h = makeHarness();
  addAsteroid(h);
  openSession(h, 42, POCKET);
  const res = h.sys.installMachine({ asteroidId: 42, defId: 'sm_extractor', col: 13, row: 2 });
  const siteId = res.siteId;
  assert.equal(h.sys.getSite(siteId).anchored, true);
  assert.equal(h.sys.getSite(siteId).boreSeed, 42);
  h.entities.delete(42);
  h.state.drill = null;
  h.sys._repairSweepWanted = true;
  h.sys._repairAnchors();
  const site = h.sys.getSite(siteId);
  assert.ok(site, 'a staked claim is not lost with the rock');
  const rock = [...h.entities.values()].find((e) => e.alive !== false && e.type === 'asteroid' && e.data && e.data.siteId === site.id);
  assert.ok(rock, 'staked site respawned its rock');
  assert.equal(site.boreSeed, 42);
  assert.equal(rock.data.boreSeed, site.boreSeed);
  assert.equal(site.asteroidId, rock.id);
  assert.deepEqual(rock.data.drillCleared, site.cleared);
});

/** Build the §9 milestone chain in a hand-carved pocket and run it. */
function buildMilestoneSite(h) {
  addAsteroid(h);
  const field = openSession(h, 42, POCKET);
  // Force two gas pockets beside 15,2 so the tap validates (hand-authored fixture).
  field[16][2] = { type: 'gas', hp: 1, maxHp: 1, ore: null, hazard: true, tierReq: 1, hardness: 0.5 };
  field[16][1] = { type: 'gas', hp: 1, maxHp: 1, ore: null, hazard: true, tierReq: 1, hardness: 0.5 };
  const ids = {};
  let r = h.sys.installMachine({ asteroidId: 42, defId: 'sm_extractor', col: 13, row: 2 });
  ids.extractor = r.machineId;
  const siteId = r.siteId;
  r = h.sys.installMachine({ asteroidId: 42, defId: 'sm_massline_core', col: 15, row: 1 });
  ids.core = r.machineId;
  r = h.sys.installMachine({ asteroidId: 42, defId: 'sm_gas_tap', col: 15, row: 2 });
  ids.tap = r.machineId;
  r = h.sys.installMachine({ asteroidId: 42, defId: 'sm_refinery', col: 13, row: 1 });
  ids.refinery = r.machineId;
  r = h.sys.installMachine({ asteroidId: 42, defId: 'sm_fabricator', col: 13, row: 3 });
  ids.fab = r.machineId;
  r = h.sys.installMachine({ asteroidId: 42, defId: 'sm_cargo_port', col: 14, row: 3 });
  ids.port = r.machineId;
  // One shared spine: machines conduct, so the two corridors bolt everything together.
  const site = h.sys.getSite(siteId);
  for (const [c, row] of [[14, 1], [14, 2], [15, 1]]) {
    h.sys.setOverlay(siteId, 'power', c, row, true);
    h.sys.setOverlay(siteId, 'lane', c, row, true);
  }
  return { siteId, site, ids };
}

test('§9 milestone: extract → refine → fabricate → launch → deliver through the passive cap', () => {
  const h = makeHarness();
  const { siteId, site } = buildMilestoneSite(h);
  h.state.drill = null; // player retracts; production runs on sim time

  // Seed the fab chain with imported parts (the first-trip haul).
  h.sys._runtime(site);
  const store = site.laneStores[0].store;
  store.cmdty_refined_metals = 6;
  store.cmdty_purified_silica = 6;
  store.cmdty_electronics = 6;

  // Everything exportable ships; keep intermediates held (default policy).
  h.sys.setExportFlag(siteId, 'cmdty_silicate', true);
  h.sys.setPodTarget(siteId, 3);

  for (let i = 0; i < 900; i++) {
    h.state.simTime += 1;
    h.state.tick += 1;
    h.sys.update(1, h.state);
  }

  const proj = h.sys.projection(siteId);
  assert.ok(proj.exportRatePerMin > 0, 'extractor exports silicate');
  assert.ok(site.fleet.launches >= 1, `expected ≥1 courier launch in 15 min, got ${site.fleet.launches}`);
  assert.ok(site.fleet.podsReady + site.fleet.inFlight.length + site.fleet.delivered + site.fleet.lost >= 1, 'fabricator built pods');
  const delivered = h.bus.events.filter((e) => e.name === 'site:courierDelivered');
  const lost = h.bus.events.filter((e) => e.name === 'site:courierLost');
  assert.ok(delivered.length > 0, 'the working starter chain pays out on delivery');
  assert.equal(site.fleet.delivered, delivered.length);
  assert.equal(site.fleet.lost, lost.length);
  assert.ok(h.passiveCalls.length >= delivered.length, 'every delivery routed through creditPassive');
  assert.ok(h.passiveCalls.every((c) => c.source === 'site:courier'));
  assert.equal(site.stats.creditedCr,
    h.passiveCalls.reduce((sum, call) => sum + call.credited, 0),
    'site receipts must record the numeric amount actually credited by automation');
  assert.ok(site.stats.creditedCr > 0 && site.stats.creditedCr <= site.stats.grossCr, 'delivery earns credits within the cap');
  // Courier visuals spawned for in-sector launches.
  assert.ok(h.spawned.some((e) => e.data && e.data.kind === 'site_courier'));
});

test('site receipts preserve an unsaturated automation credit settlement', () => {
  // 05_ADVENTURE.md §5 / OVH-12: global passive token bucket retired; physical limits (cargo,
  // fuel/upkeep, market saturation, raids) own throughput — full gross settles in one pass.
  const h = makeRealPassiveBridge(100);
  assert.equal(h.siteSys._creditPassive(40), 40);
  assert.deepEqual(h.events.find((event) => event.name === 'economy:grantCredits')?.payload,
    { amount: 40, reason: 'automation:site:courier' });
});

test('site receipts settle full gross even beyond the retired ceiling', () => {
  // 05_ADVENTURE.md §5 / OVH-12: global passive token bucket retired; physical limits (cargo,
  // fuel/upkeep, market saturation, raids) own throughput — a 100 cr delivery pays 100 cr.
  const h = makeRealPassiveBridge(25);
  assert.equal(h.siteSys._creditPassive(100), 100);
  assert.deepEqual(h.events.find((event) => event.name === 'economy:grantCredits')?.payload,
    { amount: 100, reason: 'automation:site:courier' });
});

test('determinism: identical harness runs produce identical outcomes', () => {
  const run = () => {
    const h = makeHarness();
    const { siteId, site } = buildMilestoneSite(h);
    h.state.drill = null;
    h.sys._runtime(site);
    Object.assign(site.laneStores[0].store, { cmdty_refined_metals: 6, cmdty_purified_silica: 6, cmdty_electronics: 6 });
    h.sys.setPodTarget(siteId, 3);
    for (let i = 0; i < 1200; i++) {
      h.state.simTime += 1;
      h.sys.update(1, h.state);
    }
    return JSON.stringify({
      launches: site.fleet.launches,
      delivered: site.fleet.delivered,
      lost: site.fleet.lost,
      gross: site.stats.grossCr,
      stores: site.laneStores.map((l) => l.store),
      rng: h.state.sites.meta.rngSeed,
    });
  };
  assert.equal(run(), run());
});

test('serialize keeps every staked claim and survives a roundtrip', () => {
  const h = makeHarness();
  const { siteId, site } = buildMilestoneSite(h);
  addAsteroid(h, 55);
  openSession(h, 55, POCKET);
  const r = h.sys.installMachine({ asteroidId: 55, defId: 'sm_extractor', col: 13, row: 2 });
  assert.notEqual(r.siteId, siteId);
  const blob = h.sys.serialize();
  assert.ok(blob.byId[siteId], 'first claim serialized');
  assert.ok(blob.byId[r.siteId], 'the second rock is also a staked claim');
  h.sys.deserialize(JSON.parse(JSON.stringify(blob)));
  const restored = h.sys.getSite(siteId);
  assert.equal(restored.machines.length, site.machines.length);
  assert.equal(restored.anchored, true);
  assert.deepEqual(restored.overlays, site.overlays);
  assert.equal(h.sys.getSite(r.siteId).anchored, true);
});

test('anchored construction still needs a hollow path, and machine housings block that path', () => {
  const h = makeHarness(); addAsteroid(h);
  const field = openSession(h, 42, POCKET);
  const installed = h.sys.installMachine({ asteroidId: 42, defId: 'sm_massline_core', col: 14, row: 1 });
  const site = h.sys.getSite(installed.siteId);
  for (let c = 0; c < DRILL_CONST.COLS; c++) {
    for (let r = 0; r < DRILL_CONST.ROWS; r++) field[c][r] = { type: 'rock' };
  }
  for (const [c, r] of [[14, 2], [14, 3], [14, 5]]) field[c][r] = EMPTY();
  h.sys._markDirty(site.id, { field: true });
  const request = { asteroidId: 42, defId: 'sm_extractor', col: 14, row: 5 };
  assert.equal(h.sys.canInstall(request).reason, 'no-access-route');
  field[14][4] = EMPTY(); h.sys._markDirty(site.id, { field: true });
  assert.equal(h.sys.canInstall(request).ok, true);
  site.machines.push({ id: 'blocking', defId: 'sm_refinery', col: 14, row: 4 });
  h.sys._markDirty(site.id, { net: true });
  assert.equal(h.sys.canInstall(request).reason, 'no-access-route');
});

test('the rover arrival and exit cell stays reserved before and after anchoring', () => {
  const h = makeHarness(); addAsteroid(h);
  openSession(h, 42, POCKET);
  h.state.drill.avatar = { col: 14, row: 1 };
  const beforeCargo = JSON.stringify(h.state.player.cargo.items);
  assert.equal(h.sys.installMachine({ asteroidId: 42, defId: 'sm_massline_core', col: 14, row: 0 }).reason,
    'entry-reserved');
  assert.equal(JSON.stringify(h.state.player.cargo.items), beforeCargo);
  assert.equal(h.state.sites.order.length, 0);
  const core = h.sys.installMachine({ asteroidId: 42, defId: 'sm_massline_core', col: 14, row: 2 });
  assert.equal(core.ok, true);
  const afterCoreCargo = JSON.stringify(h.state.player.cargo.items);
  assert.equal(h.sys.installMachine({ asteroidId: 42, defId: 'sm_cargo_port', col: 14, row: 0 }).reason,
    'entry-reserved');
  assert.equal(JSON.stringify(h.state.player.cargo.items), afterCoreCargo);
  assert.equal(h.sys.getSite(core.siteId).machines.length, 1);
  assert.equal(h.state.drill.field[14][0].structure, undefined);
});

test('extractor carry cannot overfill the fractional room left in a shared store', () => {
  const h = makeHarness();
  const { siteId, site, ids } = buildMilestoneSite(h);
  const rt = h.sys._runtime(site);
  const machine = site.machines.find((m) => m.id === ids.extractor);
  const key = rt.laneCompByMachine[machine.id];
  const store = rt.stores[key];
  for (const id of Object.keys(store)) delete store[id];
  store.cmdty_silicate = rt.capacity[key] - 0.1;
  machine.carry['out:cmdty_silicate'] = 0.95;
  h.sys.setExportFlag(siteId, 'cmdty_silicate', false);
  h.sys._tickSite(site, 1, h.state);
  assert.ok(Object.values(store).reduce((s, n) => s + n, 0) <= rt.capacity[key]);
  assert.equal(store.cmdty_silicate, rt.capacity[key] - 0.1);
});

test('courier fabrication respects zero target and reservations across multiple fabricators', () => {
  const h = makeHarness();
  const { siteId, site, ids } = buildMilestoneSite(h);
  const first = site.machines.find((m) => m.id === ids.fab);
  site.machines.push({ ...first, id: 'second-fab', col: 15, row: 3, job: null, carry: {} });
  h.sys._markDirty(site.id, { net: true });
  const rt = h.sys._runtime(site);
  const store = rt.stores[rt.laneCompByMachine[first.id]];
  Object.assign(store, { cmdty_refined_metals: 20, cmdty_purified_silica: 20, cmdty_electronics: 20 });
  site.fleet.podsReady = 0;
  h.sys.setPodTarget(siteId, 0);
  h.sys._tickSite(site, 1, h.state, { workbench: true });
  assert.equal(site.machines.filter((m) => m.job?.recipeId === 'sr_fab_courier').length, 0);
  h.sys.setPodTarget(siteId, 1);
  for (let n = 0; n < 30; n++) h.sys._tickSite(site, 1, h.state, { workbench: true });
  assert.equal(site.machines.filter((m) => m.job?.recipeId === 'sr_fab_courier').length, 1);
});

test('paused workbench runs only the active factory and preserves cadence/jobs through Continue', () => {
  const h = makeHarness();
  const { siteId, site, ids } = buildMilestoneSite(h);
  const rt = h.sys._runtime(site);
  const fab = site.machines.find((m) => m.id === ids.fab);
  Object.assign(rt.stores[rt.laneCompByMachine[fab.id]], {
    cmdty_refined_metals: 20, cmdty_purified_silica: 20, cmdty_electronics: 20,
  });
  site.exportBuffer.cmdty_silicate = SITE_BALANCE.podCapacity - 1e-10;
  h.state.timeScale = 1;
  assert.equal(h.sys.tickWorkbench(0.25, siteId), false, 'global sim owns unpaused time');
  h.state.timeScale = 0;
  for (let i = 0; i < 6; i++) h.sys.tickWorkbench(0.25, siteId);
  assert.equal(site.productionStep, 1);
  assert.equal(site.workbenchRemainderS, 0.5);
  assert.equal(site.fleet.launches, 0, 'workbench never launches a world courier');
  const projection = h.sys.projection(siteId);
  const guide = miningNextStep({ drill: h.state.drill, site, projection });
  assert.equal(guide.id, 'launch-pod');
  assert.equal(projection.courier.readyUnits, SITE_BALANCE.podCapacity);
  assert.equal(h.state.simTime, 0);
  const saved = h.sys.serialize();
  h.sys.deserialize(JSON.parse(JSON.stringify(saved)));
  const restored = h.sys.getSite(siteId);
  assert.deepEqual(restored.machines.find((m) => m.id === ids.fab).job,
    saved.byId[siteId].machines.find((m) => m.id === ids.fab).job);
  assert.equal(h.sys.tickWorkbench(0.25, siteId), false);
  const receipt = h.sys.tickWorkbench(0.25, siteId, true);
  assert.equal(receipt.productionStep, 2);
  assert.ok(receipt.byMachine[ids.extractor]);
  assert.deepEqual(receipt.byMachine[ids.fab], h.sys.projection(siteId).machines.find(m => m.id === ids.fab).status);
  assert.equal(restored.productionStep, 2);
  assert.equal(restored.fleet.launches, 0);
  h.sys.update(1, h.state);
  assert.equal(restored.productionStep, 2, 'paused normal update cannot double-step the site');
  h.state.drill.active = false;
  assert.equal(h.sys.tickWorkbench(0.25, siteId), false, 'closed workbench owns no clock');
  h.state.timeScale = 1;
  h.state.simTime = 1;
  h.sys.update(1, h.state);
  assert.equal(restored.productionStep, 3);
  assert.ok(restored.fleet.launches > 0, 'normal simulation resumes courier routes');
  assert.equal(restored.fleet.inFlight[0]?.cargo.cmdty_silicate, SITE_BALANCE.podCapacity);
});
