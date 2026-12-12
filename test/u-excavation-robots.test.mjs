// fh2-u-excavation-robots — a Robot Factory assembles excavation robots that fly to a wild
// rock and dig ore into the site lane stock. Harness from test/u-shuttle-drones.test.mjs:
// real asteroidSites tick + installMachine, seeded simTime, bodies spawned through the real
// entity factory. The robot is built by the factory's own tick branch (never hand-created),
// assigned through automation.assignProgram (the one drone verb), and killed through the real combat kernel.
import test from 'node:test';
import assert from 'node:assert/strict';

import { generateDrillField, tileIndex, DRILL_CONST } from '../src/systems/drill.js';
import { makeEntity } from '../src/core/entity.js';
import { physics } from '../src/core/physics.js';
import { createCombatKernel } from '../src/combat/kernel.js';
import { scalarHitToDamagePacket } from '../src/combat/damage.js';
import { asteroidSites } from '../src/systems/asteroidSites.js';
import { automation } from '../src/systems/automation.js';
import { SITE_MACHINE_BY_ID, SITE_RECIPE_BY_ID } from '../src/data/sites.js';
import { EXCAVATION_ROBOT } from '../src/data/automation.js';
import { COMMODITIES } from '../src/data/commodities.js';
import { PALETTE_ITEMS, PALETTE_GLYPHS } from '../src/ui/asteroid/buildPalette.js';

const { COLS, ROWS } = DRILL_CONST;
void COLS; void ROWS;
const EMPTY = () => ({ type: 'empty', hp: 0, maxHp: 0, ore: null, hazard: false, tierReq: 1, hardness: 0 });
const ROBOT_INPUTS = SITE_RECIPE_BY_ID.get('sr_build_robot').inputs;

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
  bus.on('economy:chargeCredits', (p) => {
    state.player.credits -= Math.max(0, Number(p.amount) || 0);
  });
  let nextId = 100;
  const helpers = {
    spawnEntity(spec) {
      const ent = makeEntity(spec);
      ent.id = nextId++;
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
  // The one assignment verb lives in automation; robot rows are its site-group members.
  const auto = Object.create(automation);
  auto.state = state;
  auto.bus = bus;
  auto.ctx = { helpers };
  return { sys, auto, state, bus, entities, helpers };
}

function addAsteroid(h, id = 42) {
  const ent = {
    id, type: 'asteroid', alive: true, pos: { x: 120, z: -40 }, radius: 9,
    data: { typeId: 'ast_common_rock', yieldU: 18, drillCleared: [], fieldId: 'field_1' },
  };
  h.entities.set(id, ent);
  return ent;
}

function addWildRock(h, id = 43) {
  const ent = {
    id, type: 'asteroid', alive: true, pos: { x: 420, z: -40 }, radius: 10,
    data: { typeId: 'ast_common_rock', yieldU: 18, oreType: 'cmdty_ore_iron', drillCleared: [], fieldId: 'field_2' },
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

/** Core powers the spine; the Robot Factory hangs off the same power/lane overlays. */
function buildFactorySite(h) {
  addAsteroid(h);
  addWildRock(h);
  openSession(h, 42, POCKET);
  let r = h.sys.installMachine({ asteroidId: 42, defId: 'sm_extractor', col: 13, row: 2 });
  assert.equal(r.ok, true, JSON.stringify(r));
  const siteId = r.siteId;
  h.state.drill.avatar = { col: 14, row: 1 };
  r = h.sys.installMachine({ asteroidId: 42, defId: 'sm_massline_core', col: 15, row: 1 });
  assert.equal(r.ok, true, JSON.stringify(r));
  h.state.drill.avatar = { col: 14, row: 2 };
  r = h.sys.installMachine({ asteroidId: 42, defId: 'sm_robot_factory', col: 14, row: 3 });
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

function tickUntil(h, predicate, maxSeconds, label) {
  for (let s = 0; s < maxSeconds; s++) {
    if (predicate()) return s;
    tick(h, 1);
  }
  assert.ok(predicate(), `timed out waiting for ${label}`);
  return maxSeconds;
}

function factoryMachine(site) {
  const m = (site.machines || []).find((mm) => mm.defId === 'sm_robot_factory');
  assert.ok(m, 'factory machine present');
  return m;
}

/** Seed lane stock the factory build loads from (setup stock, like the shuttle exportBuffer). */
function seedRobotInputs(h, site, builds = 2) {
  const machine = factoryMachine(site);
  const rt = h.sys._runtime(site);
  const laneKey = rt.laneCompByMachine[machine.id];
  assert.ok(laneKey != null, 'factory sits on a lane network');
  const store = rt.stores[laneKey];
  assert.ok(store, 'factory lane store exists');
  for (const [goodId, qty] of Object.entries(ROBOT_INPUTS)) {
    // One spare set beyond the requested builds: fractional lane loading leaves float
    // residue, and an exactly-sized stock can starve a hair below the recipe bill.
    store[goodId] = (Number(store[goodId]) || 0) + qty * (builds + 1);
  }
  return store;
}

function robotBodies(h) {
  const out = [];
  for (const ent of h.entities.values()) {
    if (ent.data && ent.data.kind === 'excavation_robot' && ent.alive !== false) out.push(ent);
  }
  return out;
}

function siteStock(site, goodId) {
  let total = Number(site.exportBuffer?.[goodId]) || 0;
  for (const entry of site.laneStores || []) total += Number(entry.store?.[goodId]) || 0;
  return total;
}

// ------------------------------------------------------------------ catalog

test('Robot Factory is a full SITE_MACHINES row like its siblings, with a robot type and palette key', () => {
  const def = SITE_MACHINE_BY_ID.get('sm_robot_factory');
  assert.ok(def, 'factory row exists');
  for (const key of ['name', 'short', 'verb', 'desc', 'power', 'usesGeology', 'cost', 'installS']) {
    assert.ok(key in def, `factory row carries ${key}`);
  }
  assert.ok(def.power < 0, 'factory draws power like the fabricator');
  const recipe = SITE_RECIPE_BY_ID.get('sr_build_robot');
  assert.ok(recipe, 'build recipe exists');
  assert.deepEqual(recipe.output, { robot: 1 }, 'one robot per build cycle');
  assert.ok(recipe.buildS >= 60, 'build time is a full game minute or more');
  assert.ok(EXCAVATION_ROBOT.maxPerFactory >= 1 && EXCAVATION_ROBOT.maxPerFactory <= 4, 'hold per factory is capped');
  assert.ok(EXCAVATION_ROBOT.hull > 1, 'robot hull is real');
  const palette = PALETTE_ITEMS.filter((i) => i.id === 'sm_robot_factory');
  assert.equal(palette.length, 1, 'build palette shows the factory (derived from SITE_MACHINES)');
  assert.ok(PALETTE_GLYPHS.sm_robot_factory, 'factory has its palette glyph');
});

// ------------------------------------------------------------------ live build → fly → dig

test('a powered, part-fed factory rolls out a robot body that flies to the wild rock and digs ore into site stock', () => {
  const h = makeHarness();
  const { site } = buildFactorySite(h);
  const laneStore = seedRobotInputs(h, site, 1);
  const inputsAtStart = { ...laneStore };

  tickUntil(h, () => (site.excavationRobots || []).length >= 1, 220, 'factory build');
  assert.equal((site.excavationRobots || []).length, 1, 'exactly one robot record');
  const robot = site.excavationRobots[0];
  assert.equal(robot.factoryMachineId, factoryMachine(site).id);
  for (const [goodId, qty] of Object.entries(ROBOT_INPUTS)) {
    assert.ok(
      Math.abs((Number(laneStore[goodId]) || 0) - ((inputsAtStart[goodId] || 0) - qty)) < 1e-9,
      `${goodId}: the build consumed exactly ${qty}u of lane stock`,
    );
  }

  const bodies = robotBodies(h);
  assert.equal(bodies.length, 1, 'the robot is a real body beside the works rock');
  const body = bodies[0];
  assert.equal(body.type, 'drone');
  assert.equal(body.hull, EXCAVATION_ROBOT.hull, 'spawned through the real factory with its hull');
  assert.equal(body.hullMax, EXCAVATION_ROBOT.hull);
  assert.equal(body.hp, EXCAVATION_ROBOT.hull, 'the hp accessor reads the same hull');
  assert.equal(body.noPickup, true, 'the body is flagged out of the pickup collector');
  assert.equal(body.data.robotId, robot.id);
  assert.match(robot.callsign, /^Robot-\d+$/, 'the robot carries a callsign, not a generic Drone label');
  assert.equal(body.data.callsign, robot.callsign, 'the body carries the callsign for target UI');
  assert.equal(body.data.name, robot.callsign);
  assert.equal(robot.groupId, `site:${site.id}`, 'the robot joins the site mining group');
  assert.equal(robot.durabilityU, EXCAVATION_ROBOT.durabilityU, 'wear budget is the 120u durability');

  // The body must not vacuum a loose ore pickup it flies over (shuttle trap).
  physics.init({ state: h.state, bus: h.bus, helpers: {} });
  const pickup = makeEntity({
    type: 'pickup', pos: { x: body.pos.x, z: body.pos.z }, vel: { x: 0, z: 0 },
    radius: 2.2, collides: true,
    data: { kind: 'cargo', commodityId: 'cmdty_silicate', amount: 3 },
  });
  pickup.id = 777;
  h.entities.set(777, pickup);
  h.state.entityList = [...h.entities.values()];
  physics.collectPickups(h.state);
  assert.equal(pickup.alive, true, 'the robot passed over the ore and left it for the player');

  // Assignment goes through the ONE drone verb: automation.assignProgram. The works
  // rock itself is not a legal target; the wild rock is; null returns to auto-seek.
  assert.equal(typeof h.sys.assignExcavationRobot, 'undefined', 'the dead second verb is gone');
  assert.equal(h.auto.assignProgram(robot.id, 42), false, 'cannot set the robot on its own works rock');
  assert.equal(h.auto.assignProgram(robot.id, 43), true, 'the existing drone verb assigns the robot');
  assert.equal(robot.targetAsteroidId, 43);
  assert.equal(h.auto.assignProgram(robot.id, null), true, 'null clears back to auto-seek');
  assert.equal(robot.targetAsteroidId, null);
  assert.equal(h.auto.assignProgram(robot.id, 43), true);
  assert.equal(robot.targetAsteroidId, 43);

  const wild = h.entities.get(43);
  const startPos = { ...body.pos };
  tickUntil(h, () => robot.phase === 'digging' && body.data.digging === true, 120, 'robot reaching the rock face');
  const travelled = Math.hypot(body.pos.x - startPos.x, body.pos.z - startPos.z);
  assert.ok(travelled > 100, `the body flew out to the rock (travelled ${travelled.toFixed(0)}wu)`);
  const faceDist = Math.hypot(body.pos.x - wild.pos.x, body.pos.z - wild.pos.z);
  assert.ok(faceDist < (wild.radius || 10) + 30, `robot works at the rock face (dist ${faceDist.toFixed(0)}wu)`);

  tickUntil(h, () => siteStock(site, 'cmdty_ore_iron') >= 1, 180, 'first dug unit in site stock');
  assert.ok(robot.dugU >= 1, 'the dug unit is credited to the robot row');
  const proj = h.sys.projection(site.id);
  assert.equal(proj.excavationRobots.length, 1, 'the site drawer projection carries the robot');
  assert.equal(proj.excavationRobots[0].phase, 'digging');
  assert.equal(robot.cargoGood, 'cmdty_ore_iron', 'the robot digs the wild rock\u2019s ore');
});

// ------------------------------------------------------------------ kill → rebuild; save/load

test('a robot shot down is lost and the factory builds its replacement; save/load keeps one row and one body', () => {
  const h = makeHarness();
  const { site } = buildFactorySite(h);
  seedRobotInputs(h, site, 2); // one build now, one replacement later

  tickUntil(h, () => (site.excavationRobots || []).length >= 1, 220, 'first build');
  const first = site.excavationRobots[0];
  const body = robotBodies(h)[0];
  assert.ok(body, 'first robot body aloft');

  // Lethal weapon damage through the real combat kernel.
  const enemy = makeEntity({
    type: 'ship', team: 1, factionId: 'faction_pirate',
    pos: { x: body.pos.x, z: body.pos.z }, vel: { x: 0, z: 0 }, radius: 8,
  });
  enemy.id = 999;
  h.entities.set(999, enemy);
  const kernel = createCombatKernel({
    state: h.state, bus: h.bus,
    helpers: { ...h.helpers, getEntity: (id) => h.entities.get(id) },
  });
  kernel.routeDamage({
    attackerId: 999, targetId: body.id,
    packet: scalarHitToDamagePacket({
      damage: 1000, damageType: 'kinetic', pos: { x: body.pos.x, z: body.pos.z },
    }),
  });
  h.state.tick += 1;
  kernel.prePhysics(1 / 60);
  kernel.dispose();

  tickUntil(h, () => (site.excavationRobots || []).length === 0, 30, 'robot loss settling');
  assert.equal(h.bus.events.some((e) => e.name === 'site:robotLost'), false, 'no dead robotLost event (ledger line carries it)');
  assert.equal((site.excavationRobots || []).length, 0, 'the lost row is dropped, freeing the factory berth');

  tickUntil(h, () => (site.excavationRobots || []).length >= 1 && site.excavationRobots[0].id !== first.id, 260, 'replacement build');
  assert.equal(site.excavationRobots.length, 1, 'exactly one replacement robot');
  const replacement = site.excavationRobots[0];
  assert.notEqual(replacement.id, first.id, 'the replacement is a new robot, not a resurrected row');
  assert.equal(robotBodies(h).length, 1, 'exactly one live robot body');

  // Save boundary: JSON round-trip through the durable record, then normalize.
  h.state.sites.byId[site.id] = JSON.parse(JSON.stringify(site));
  const restored = h.state.sites.byId[site.id];
  h.sys._normalize(h.state.sites);
  assert.equal(restored.excavationRobots.length, 1, 'the robot row survived the save');
  assert.equal(restored.excavationRobots[0].id, replacement.id);
  assert.equal(restored.excavationRobots[0].id, replacement.id);

  // The save boundary despawns sector bodies; only the durable rows cross it.
  for (const [id, ent] of [...h.entities.entries()]) {
    if (ent.data && ent.data.kind === 'excavation_robot') h.entities.delete(id);
  }
  tick(h, 3);
  assert.equal(robotBodies(h).length, 1, 'one body respawned from the row — no duplicate');
  assert.equal(restored.excavationRobots[0].entityId, robotBodies(h)[0].id, 'the row points at the respawned body');
  h.sys._normalize(h.state.sites);
  tick(h, 3);
  assert.equal(robotBodies(h).length, 1, 'a second normalize sweep spawns no twin');
  assert.equal(restored.excavationRobots.length, 1);

  // Old save: a site that never had robots stays byte-clean.
  const h2 = makeHarness();
  const { site: old } = buildFactorySite(h2);
  delete old.excavationRobots;
  h2.sys._normalize(h2.state.sites);
  assert.equal(old.excavationRobots, undefined, 'no robot state is stamped onto a robot-less site');
  assert.doesNotThrow(() => tick(h2, 3));
});

// ------------------------------------------------------- cap / wear / save edges

test('robots count against the site drone capacity — factories cannot print past it', () => {
  const h = makeHarness();
  const { site } = buildFactorySite(h);
  seedRobotInputs(h, site, 6);
  // Six belt commissions already hold every site drone slot (commission-shaped rows).
  site.drones = Array.from({ length: 6 }, (_, i) => ({
    id: `drone_${i + 1}_harvester`, kind: 'harvester', installedT: 0,
    targetAsteroidId: null, cargoGood: null, cargoU: 0, phase: 'idle', cycleCount: 0,
  }));
  tick(h, 240);
  assert.equal((site.excavationRobots || []).length, 0, 'no robot built at drone capacity');
  assert.equal(robotBodies(h).length, 0, 'no robot body aloft');
  const proj = h.sys.projection(site.id);
  const factory = proj.machines.find((m) => m.defId === 'sm_robot_factory');
  assert.equal(factory.status.limit, 'drone-capacity', 'the refusal reads on the factory status');
  assert.ok(
    (site.ledger || []).some((l) => /drone capacity full/.test(l.text || '')),
    'a readable refusal line lands in the site ledger',
  );
});

test('a robot wears out after its durability of dug ore and the factory rebuilds it at full build cost', () => {
  const h = makeHarness();
  const { site } = buildFactorySite(h);
  seedRobotInputs(h, site, 2);
  tickUntil(h, () => (site.excavationRobots || []).length >= 1, 220, 'first build');
  const first = site.excavationRobots[0];
  first.wearU = first.durabilityU - 1; // one more dug unit spends the hull
  assert.equal(h.auto.assignProgram(first.id, 43), true);
  tickUntil(h, () => siteStock(site, 'cmdty_ore_iron') >= 1, 180, 'the last dug unit');
  tick(h, 3);
  assert.equal((site.excavationRobots || []).length, 0, 'the worn-out row is spliced after delivering its ore');
  tickUntil(h, () => (site.excavationRobots || []).length >= 1 && site.excavationRobots[0].id !== first.id, 300, 'rebuild after wear-out');
  const replacement = site.excavationRobots[0];
  assert.equal(replacement.wearU, 0, 'the rebuild starts with a fresh hull');
  assert.equal(replacement.durabilityU, EXCAVATION_ROBOT.durabilityU);
});

test('digging pauses with a readable stock-full state instead of accumulating cargo past a full store', () => {
  const h = makeHarness();
  const { site } = buildFactorySite(h);
  seedRobotInputs(h, site, 1);
  tickUntil(h, () => (site.excavationRobots || []).length >= 1, 220, 'factory build');
  const robot = site.excavationRobots[0];
  const body = robotBodies(h)[0];
  assert.equal(h.auto.assignProgram(robot.id, 43), true);
  tickUntil(h, () => robot.phase === 'digging' && body.data.digging === true, 180, 'digging at the face');
  const rt = h.sys._runtime(site);
  const laneKey = rt.laneCompByMachine[factoryMachine(site).id];
  const store = rt.stores[laneKey];
  store.cmdty_ore_iron = (Number(rt.capacity[laneKey]) || 0) + 50; // lane store full
  robot.cargoU = 0.5;
  tick(h, 12);
  assert.equal(robot.stockFull, true, 'the robot reports stock full');
  assert.ok(Math.abs(robot.cargoU - 0.5) < 1e-9, `cargo stopped accumulating (${robot.cargoU})`);
});

test('a robot killed but not yet settled survives the save as lost, delivering its cargo backlog before the row goes', () => {
  const h = makeHarness();
  const { site } = buildFactorySite(h);
  seedRobotInputs(h, site, 1);
  tickUntil(h, () => (site.excavationRobots || []).length >= 1, 220, 'factory build');
  const robot = site.excavationRobots[0];
  robot.cargoU = 2.5;
  robot.cargoGood = 'cmdty_ore_iron';
  robot.shotDown = true; // killed; the settling step has not run when the save lands
  h.state.sites.byId[site.id] = JSON.parse(JSON.stringify(site));
  const restored = h.state.sites.byId[site.id];
  const stockBefore = siteStock(restored, 'cmdty_ore_iron');
  h.sys._normalize(h.state.sites);
  assert.equal(restored.excavationRobots[0].shotDown, true, 'shotDown persists through normalize');
  tick(h, 3);
  assert.equal(restored.excavationRobots, undefined, 'the lost row settles away — no resurrection on load');
  assert.ok(Math.max(siteStock(restored, 'cmdty_ore_iron'), siteStock(site, 'cmdty_ore_iron')) - stockBefore >= 2, 'whole-unit cargo backlog delivered to stock before the splice'); // harness runtime cache stays bound to the pre-save site object
  assert.equal(robotBodies(h).length, 0, 'the killed body does not respawn');
});

test('dismantling the factory mid-dig and mid-build leaves no orphan bodies and no double refund', () => {
  // mid-dig
  const h = makeHarness();
  const { site } = buildFactorySite(h);
  seedRobotInputs(h, site, 1);
  tickUntil(h, () => (site.excavationRobots || []).length >= 1, 220, 'factory build');
  const robot = site.excavationRobots[0];
  const body = robotBodies(h)[0];
  assert.equal(h.auto.assignProgram(robot.id, 43), true);
  tickUntil(h, () => robot.phase === 'digging' && body.data.digging === true, 180, 'digging before dismantle');
  const removed = h.sys.removeMachine(site.id, factoryMachine(site).id, { confirmSpill: true });
  assert.equal(removed.ok, true, JSON.stringify(removed));
  assert.equal((site.excavationRobots || []).length, 0, 'robot rows leave with the factory');
  assert.equal(body.alive, false, 'the digging body is retired');
  const controlAfterRemove = siteStock(site, 'cmdty_control_unit');
  tick(h, 150);
  assert.equal(robotBodies(h).length, 0, 'no orphan robot body after dismantle');
  assert.equal((site.excavationRobots || []).length, 0, 'no replacement robot for a gone factory');
  assert.equal(siteStock(site, 'cmdty_control_unit'), controlAfterRemove, 'salvage refunded exactly once');

  // mid-build
  const h2 = makeHarness();
  const { site: site2 } = buildFactorySite(h2);
  seedRobotInputs(h2, site2, 1);
  tickUntil(h2, () => !!factoryMachine(site2).job, 220, 'build job started');
  const removed2 = h2.sys.removeMachine(site2.id, factoryMachine(site2).id, { confirmSpill: true });
  assert.equal(removed2.ok, true, JSON.stringify(removed2));
  const control2 = siteStock(site2, 'cmdty_control_unit');
  tick(h2, 200);
  assert.equal((site2.excavationRobots || []).length, 0, 'no robot rolls out of a dismantled factory');
  assert.equal(robotBodies(h2).length, 0, 'no orphan body from the cancelled build');
  assert.equal(siteStock(site2, 'cmdty_control_unit'), control2, 'mid-build salvage refunded exactly once');
});
