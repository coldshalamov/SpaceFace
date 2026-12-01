import assert from 'node:assert/strict';
import test from 'node:test';

import { asteroidSites } from '../src/systems/asteroidSites.js';
import { generateDrillField, tileIndex } from '../src/systems/drill.js';
import { COMMODITIES } from '../src/data/commodities.js';
import { SITE_BALANCE } from '../src/data/sites.js';
import { getSystemActivityScope } from '../src/core/activityScheduler.js';

const TICKS = 3600;
const DT = 1 / 60;
const SECTOR = 'sector_dormancy_factory_fixture';
const EMPTY = () => ({ type: 'empty', hp: 0, maxHp: 0, ore: null,
  hazard: false, tierReq: 1, hardness: 0 });

function factory() {
  const handlers = new Map();
  const events = [];
  const bus = {
    on(name, callback) {
      if (!handlers.has(name)) handlers.set(name, []);
      handlers.get(name).push(callback);
      return () => {};
    },
    emit(name, payload) {
      events.push({ name, payload });
      for (const callback of handlers.get(name) || []) callback(payload);
    },
  };
  const entities = new Map();
  const state = {
    tick: 0, simTime: 0, timeScale: 1, mode: 'flight', meta: { seed: 47 },
    entities, playerId: 1,
    world: { currentSectorId: SECTOR },
    content: { commodities: COMMODITIES },
    player: { cargo: {
      items: { cmdty_regocrete: 100, cmdty_control_unit: 100, cmdty_refined_metals: 100,
        cmdty_electronics: 100, cmdty_purified_silica: 100 },
      usedVolume: 0, usedMass: 0, capVolume: 1000, capMass: 2000,
    } },
  };
  let nextId = 100;
  const helpers = {
    spawnEntity(spec) {
      const entity = { id: nextId++, alive: true, ...spec };
      entity.data = spec.data || {};
      entities.set(entity.id, entity);
      return entity;
    },
  };
  const sys = Object.create(asteroidSites);
  sys.init({ state, bus, helpers, registry: { get() { return null; } } });
  const rock = { id: 42, type: 'asteroid', alive: true, pos: { x: 120, z: -40 }, radius: 9,
    data: { typeId: 'ast_common_rock', yieldU: 18, drillCleared: [], fieldId: 'field_factory' } };
  entities.set(rock.id, rock);
  const cells = [
    [14, 0], [15, 0], [16, 0], [17, 0], [18, 0],
    [14, 1], [15, 1], [16, 1], [17, 1], [18, 1],
  ];
  const field = generateDrillField(rock.id);
  for (const [col, row] of cells) field[col][row] = EMPTY();
  rock.data.drillCleared = cells.map(([col, row]) => tileIndex(col, row));
  state.drill = { active: true, asteroidId: rock.id, field, avatar: { col: 14, row: 0 } };
  const core = sys.installMachine({ asteroidId: rock.id, defId: 'sm_massline_core', col: 14, row: 1 });
  assert.equal(core.ok, true, core.reason);
  const fabricator = sys.installMachine({ asteroidId: rock.id, defId: 'sm_fabricator', col: 16, row: 1 });
  assert.equal(fabricator.ok, true, fabricator.reason);
  const site = sys.getSite(core.siteId);
  for (const kind of ['power', 'lane']) {
    assert.equal(sys.setOverlay(site.id, kind, 15, 1, true).ok, true);
  }
  const machine = site.machines.find(item => item.id === fabricator.machineId);
  machine.mode = 'sr_cast_regocrete';
  sys._markDirty(site.id, { net: true });
  const rt = sys._runtime(site);
  const store = rt.stores[rt.laneCompByMachine[machine.id]];
  assert.ok(store, 'the real fabricator has a connected production lane');
  store.cmdty_silicate = 20;
  store.cmdty_refined_metals = 10;
  state.drill = null;
  return { sys, state, site, machine, bus, events };
}

function ownedProduction(run) {
  return {
    machines: structuredClone(run.site.machines),
    laneStores: structuredClone(run.site.laneStores),
    exportBuffer: structuredClone(run.site.exportBuffer),
    capacitorMwS: run.site.capacitorMwS,
    fleet: structuredClone(run.site.fleet),
    stats: structuredClone(run.site.stats),
  };
}

function advanceAwake(run) {
  for (let tick = 1; tick <= TICKS; tick++) {
    run.state.tick = tick;
    run.state.simTime = tick * DT;
    run.sys.update(DT, run.state);
  }
}

// This candidate is deliberately confined to the rejection witness. The shipping
// owner keeps its real cadence. A single elapsed-time step is not a closed form
// for state-dependent heat, batch starts, lane capacity and machine priority.
function advanceElapsedCandidate(run) {
  run.state.world.currentSectorId = 'sector_elsewhere';
  for (let tick = 1; tick <= TICKS; tick++) {
    run.state.tick = tick;
    run.state.simTime = tick * DT;
  }
  run.state.world.currentSectorId = SECTOR;
  run.sys._tickSite(run.site, TICKS * DT, run.state);
  // Even correcting the trivial integer cursor cannot recover the actual goods
  // and machine state lost by collapsing the coupled production steps.
  run.site.productionStep = Math.floor(TICKS * DT / SITE_BALANCE.tickS);
}

test('asteroidSites: 3600-tick active production rejects elapsed-time dormancy reconstruction', () => {
  assert.equal(getSystemActivityScope('asteroidSites'), 'global');
  const awake = factory();
  const candidate = factory();
  advanceAwake(awake);
  advanceElapsedCandidate(candidate);
  assert.equal(awake.site.productionStep, 60, 'the reference ran sixty real production steps');
  assert.ok(awake.site.machines.length > 0 && awake.site.laneStores.length > 0);
  assert.ok(awake.machine.job.progressS > 0, 'the reference performs real batch work');
  assert.equal(candidate.machine.job.progressS, 0,
    'the elapsed-time candidate only starts the batch and loses its intermediate work');
  const expected = ownedProduction(awake);
  const actual = ownedProduction(candidate);
  if (process.env.SF_DORMANCY_REQUIRE_EQUIVALENCE === '1') {
    assert.deepEqual(actual, expected,
      'asteroidSites rejected: one elapsed-time step differs from 3600 awake ticks');
  } else {
    assert.notDeepEqual(actual, expected,
      'the failed closed-form candidate must not silently become an accepted conversion');
  }
});
