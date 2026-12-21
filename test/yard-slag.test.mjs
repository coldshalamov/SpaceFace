import test from 'node:test';
import assert from 'node:assert/strict';
import { createSimulation } from '../src/core/sim.js';
import { physics } from '../src/core/physics.js';
import { asteroidSites } from '../src/systems/asteroidSites.js';
import { addCargo } from '../src/systems/cargo.js';
import { generateDrillField, tileIndex, EMPTY_TILE } from '../src/systems/drill.js';
import { SITE_MACHINE_BY_ID, SITE_RECIPE_BY_ID } from '../src/data/sites.js';
import { addSlag, sayStall, stepYardSlag } from '../src/systems/yardSlag.js';
import { createVisualFactory } from '../src/render/visualFactory.js';

const sectorId = 'sector_helios_prime';
const dt = 1 / 60;
const STALL_LINE = "Slag to the lip. Smelter's waiting.";

function install(sim) {
  const { state } = sim;
  const sites = sim.registry.get('asteroidSites');
  const rock = sim.spawn({
    type: 'asteroid', pos: { x: 120, z: -450 }, radius: 40, hull: 1e9, hullMax: 1e9,
    data: { typeId: 'ast_common_rock', yieldU: 18, drillCleared: [], fieldId: 'field_1' },
  });
  const field = generateDrillField(rock.id);
  for (const col of [14, 15, 16]) {
    for (const row of [0, 1]) {
      field[col][row] = EMPTY_TILE();
      rock.data.drillCleared.push(tileIndex(col, row));
    }
  }
  state.drill = { active: true, asteroidId: rock.id, field, avatar: { col: 14, row: 0 } };
  const place = (defId, col) => sites.installMachine({
    asteroidId: rock.id, defId, col, row: 1, source: 'player',
  });
  const spike = place('sm_massline_core', 14);
  assert.ok(spike.ok, spike.reason);
  const result = place('sm_refinery', 15);
  assert.ok(result.ok, result.reason);
  state.drill.active = false;
  return { site: sites.getSite(result.siteId), spikeId: spike.machineId, machineId: result.machineId, rock };
}

async function fixture(t) {
  const sim = createSimulation({
    seed: 4242, systems: [asteroidSites, physics],
    updateOrder: [physics, asteroidSites],
  });
  const { state, registry } = sim;
  const sites = registry.get('asteroidSites');
  const motion = registry.get('physics');
  t.after(() => {
    motion._disableSg02DynamicAuthority();
    sim.dispose();
  });
  state.mode = 'flight';
  state.world.currentSectorId = sectorId;
  state.playerId = sim.spawn({ type: 'ship', team: 0, pos: { x: 120, z: -180 },
    radius: 6, mass: 100, hull: 100, data: { combatProfileId: 'combat_profile_standard_ship' } }).id;
  for (const [good, n] of [['cmdty_regocrete', 12], ['cmdty_control_unit', 6], ['cmdty_refined_metals', 6]]) {
    assert.equal(addCargo(state, good, n), n);
  }
  const yard = install(sim);
  assert.equal(await motion.prepareBackend(state), true);
  sites.update(1, state); // Let the site's power network settle.
  const machine = yard.site.machines.find(m => m.id === yard.machineId);
  const rt = sites._runtime(yard.site);
  const store = rt.stores[rt.laneCompByMachine[yard.machineId]];
  return { sim, state, sites, ...yard, machine, store };
}

function feedIron(store) {
  if ((Number(store.cmdty_ore_iron) || 0) < 20) store.cmdty_ore_iron = 100;
}

test('a fed Smelter pours a puck per four units, stalls at ten with one ledger line, and a thrown puck frees it', async t => {
  const { state, sites, site, rock, machine, spikeId, store } = await fixture(t);
  const stallLines = () => site.ledger.filter(e => e.text === STALL_LINE).length;

  // Run the fed refinery through the live tick path until the apron fills (40 units).
  let ticks = 0;
  while ((Number(machine.slag) || 0) < 10 && ticks < 500) {
    feedIron(store);
    sites._tickSite(site, 60, state, { workbench: true });
    ticks += 1;
  }
  assert.equal(machine.slag, 10);
  assert.ok((Number(store.cmdty_refined_metals) || 0) >= 40, 'forty units made');

  for (let n = 0; n < 60; n++) sites._tickSite(site, 60, state, { workbench: true });
  const status = sites.projection(site.id).machines.find(m => m.id === machine.id).status;
  assert.equal(status.state, 'stalled');
  assert.equal(status.limit, 'slag');
  assert.equal(stallLines(), 1);

  // Save round-trip: the count survives normalize; a record without the key stays without it.
  sites._normalize(state.sites);
  assert.equal(machine.slag, 10);
  assert.equal('slag' in site.machines.find(m => m.id === spikeId), false);

  // The pucks are live bodies on the apron: the same tetherable prop shape a rock wears.
  sites.update(dt, state);
  const pucks = () => state.entityList.filter(e => e.data?.yardSlag && !e.data.yardSlag.loose);
  assert.equal(pucks().length, 10);
  for (const puck of pucks()) {
    assert.equal(puck.type, 'prop');
    assert.equal(puck.mass, 8);
    assert.equal(puck.radius, 5);
    assert.equal(puck.data.masslineTetherable, true);
    assert.equal(puck.data.combatProfileId, 'combat_profile_tether_anchor');
    assert.equal(puck.data.scanLabel, 'SLAG');
  }
  assert.ok(pucks().some(p => p.data.yardSlag.hotUntil > state.simTime), 'fresh pours are hot');

  // Throwing one clear of the apron decrements the count and frees the puck as a plain body.
  const thrown = pucks()[0];
  const hotUntil = thrown.data.yardSlag.hotUntil;
  thrown.pos.set(rock.pos.x + rock.radius + 300, 0, rock.pos.z);
  sites.update(dt, state);
  assert.equal(machine.slag, 9);
  assert.equal(thrown.data.yardSlag.loose, true);
  assert.equal(thrown.data.yardSlag.hotUntil, hotUntil);

  // Back below ten the latch is clear: filling the apron again says the line a second time.
  ticks = 0;
  while ((Number(machine.slag) || 0) < 10 && ticks < 500) {
    feedIron(store);
    sites._tickSite(site, 60, state, { workbench: true });
    ticks += 1;
  }
  assert.equal(machine.slag, 10);
  sites._tickSite(site, 60, state, { workbench: true });
  assert.equal(stallLines(), 2);
});

test('Melt Scrap turns Winch scrap into Refined Metals on the Smelter', async t => {
  const { state, sites, site, machine, store } = await fixture(t);
  const def = SITE_MACHINE_BY_ID.get('sm_refinery');
  assert.equal(def.modes.at(-1), 'sr_melt_scrap');
  assert.deepEqual(def.slag, { perUnits: 4, apronMax: 10, mass: 8, radius: 5, hotS: 30, apronWu: 70, leaveWu: 260 });
  const recipe = SITE_RECIPE_BY_ID.get('sr_melt_scrap');
  assert.equal(recipe.machine, 'sm_refinery');
  assert.deepEqual(recipe.inputs, { cmdty_scrap_metal: 3 });
  assert.deepEqual(recipe.output, { cmdty_refined_metals: 1 });
  assert.equal(recipe.inputRatePerMin, 6);

  const switched = sites.setMachineMode(site.id, machine.id, 'sr_melt_scrap');
  assert.ok(switched.ok, switched.reason);
  store.cmdty_scrap_metal = 30;
  sites._tickSite(site, 60, state, { workbench: true });
  const melted = Number(store.cmdty_refined_metals) || 0;
  assert.ok(melted >= 1, 'scrap melted into Refined Metals');
  assert.ok(30 - (Number(store.cmdty_scrap_metal) || 0) >= melted * 3, 'at least 3 scrap per Refined Metal melted');
});

test('two claims whose refineries share a machine number keep separate heat and stall state', () => {
  const lines = [];
  const spawned = [];
  const rocks = new Map([
    ['rock_a', { pos: { x: 0, z: 0 }, radius: 40, alive: true }],
    ['rock_b', { pos: { x: 5000, z: 0 }, radius: 40, alive: true }],
  ]);
  const state = {
    world: { currentSectorId: 'sector_x' }, simTime: 100, timeScale: 1,
    entities: rocks, entityList: [], sites: null,
  };
  const host = {
    state,
    bus: { emit() {} },
    ctx: { helpers: { spawnEntity(spec) {
      const e = { ...spec, id: spawned.length + 1, alive: true };
      spawned.push(e);
      state.entityList.push(e);
      return e;
    } } },
    _ledger(site, level, text) { lines.push({ siteId: site.id, text }); },
  };
  const mkSite = (id, asteroidId) => ({
    id, sectorId: 'sector_x', asteroidId,
    machines: [{ id: 'm1', defId: 'sm_refinery', slag: 0 }],
  });
  const siteA = mkSite('site_a', 'rock_a');
  const siteB = mkSite('site_b', 'rock_b');
  state.sites = { order: ['site_a', 'site_b'], byId: { site_a: siteA, site_b: siteB } };

  // Only claim A pours live (8 units -> 2 fresh-hot pucks owed); claim B owes one cold puck.
  addSlag(host, siteA, siteA.machines[0], 8);
  assert.equal(siteA.machines[0].slag, 2);
  siteB.machines[0].slag = 1;

  stepYardSlag(host, state, dt);
  const hotA = spawned.filter(e => e.data.yardSlag.siteId === 'site_a');
  const coldB = spawned.filter(e => e.data.yardSlag.siteId === 'site_b');
  assert.equal(hotA.length, 2);
  assert.ok(hotA.every(e => e.data.yardSlag.hotUntil > state.simTime), 'A pours spawn hot');
  assert.equal(coldB.length, 1);
  assert.equal(coldB[0].data.yardSlag.hotUntil, 0, 'B puck does not steal A heat');

  // Each claim says its own stall line once.
  siteA.machines[0].slag = 10;
  siteB.machines[0].slag = 10;
  sayStall(host, siteA, siteA.machines[0]);
  sayStall(host, siteB, siteB.machines[0]);
  sayStall(host, siteA, siteA.machines[0]);
  sayStall(host, siteB, siteB.machines[0]);
  assert.deepEqual(lines.map(l => l.siteId).sort(), ['site_a', 'site_b']);

  // Replacing the sites record (new game / load) clears both latches.
  state.sites = { order: [], byId: {} };
  sayStall(host, siteA, siteA.machines[0]);
  assert.equal(lines.filter(l => l.siteId === 'site_a').length, 2);
});

test('a poured puck resolves to a visible puck visual, hot glowing and cold dark', () => {
  const factory = createVisualFactory();
  const meshesOf = (root) => {
    const out = [];
    root.traverse(o => { if (o.isMesh) out.push(o); });
    return out;
  };
  const build = (tag) => factory.build({
    id: `puck-${tag.hotUntil}-${tag.loose ? 'loose' : 'apron'}`, type: 'prop', radius: 5,
    data: { yardSlag: tag },
  });

  const hotRoot = build({ siteId: 'site_a', machineId: 'm1', hotUntil: 50 });
  assert.notEqual(hotRoot.visible, false, 'hot puck is not the hidden fallback');
  assert.notEqual(hotRoot.userData.visualBuildFailed, true);
  const hotMeshes = meshesOf(hotRoot);
  assert.ok(hotMeshes.length >= 3, 'puck body, rim and core');
  assert.ok(
    hotMeshes.some(m => (m.material?.emissiveIntensity || 0) > 1),
    'fresh puck glows',
  );
  assert.ok(
    hotMeshes.some(m => typeof m.onBeforeRender === 'function'),
    'hot puck cools in place',
  );

  const looseRoot = build({ loose: true, hotUntil: 50 });
  assert.notEqual(looseRoot.visible, false, 'a thrown puck stays visible');
  assert.ok(meshesOf(looseRoot).length >= 3);

  const coldRoot = build({ siteId: 'site_a', machineId: 'm1', hotUntil: 0 });
  assert.notEqual(coldRoot.visible, false, 'cold puck is not the hidden fallback');
  assert.ok(meshesOf(coldRoot).length >= 3, 'cold puck keeps its body');
  const coldGlow = meshesOf(coldRoot)
    .filter(m => m.material?.emissive && m.material.emissive.getHex() !== 0)
    .reduce((max, m) => Math.max(max, m.material.emissiveIntensity || 0), 0);
  assert.ok(coldGlow < 0.5, 'cold puck stays dark');
});
