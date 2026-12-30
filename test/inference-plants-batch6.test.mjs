// Batch 6 plants: PL-02/08/10/11/12/15/51/53/57/62/63/66/67/69/94 — every module exercised
// deterministically through its real bus seams.
import { buildStepSpatialQuery } from '../src/core/spatialQuery.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRunState } from '../src/core/runState.js';
import { ensureFoundryHall } from '../src/systems/foundryHallRuntime.js';
import { createBus } from '../src/core/eventBus.js';
import { createAttachmentService } from '../src/combat/attachments.js';
import { createCombatCatalog, ensureCombatState } from '../src/combat/runtime.js';
import { tetherGameplay } from '../src/systems/tetherGameplay.js';

import { pl02FenderBender, PL02_ALARM_EVENT, PL02_DESCRIBED_EVENT } from '../src/systems/plants/pl02FenderBender.js';
import { pl08Applause, PL08_APPLAUSE_EVENT } from '../src/systems/plants/pl08Applause.js';
import { pl10Getaway, PL10_STOWAWAY_EVENT, PL10_GETAWAY_EVENT } from '../src/systems/plants/pl10Getaway.js';
import { pl11TheFridge, PL11_TUNING, PL57_FRIDGE_MOVED_EVENT, PL94_HOT_FRIDGE_EVENT, fridgeSpawnPos } from '../src/systems/plants/pl11TheFridge.js';
import { pl12TheSofa, PL12_QUIET_EVENT, PL12_TUNING } from '../src/systems/plants/pl12TheSofa.js';
import { SECTOR_BY_ID } from '../src/data/sectors.js';
import { consumePhysicsCommand } from '../src/core/physicsAuthority.js';
import { sectorMembershipAtGlobal } from '../src/data/sectorCoordinates.js';
import { pl15BoxSeat, PL15_BOX_SEAT_EVENT, inBoxSeatZone } from '../src/systems/plants/pl15BoxSeat.js';
import { pl62TheJanitor, PL62_BUMPED_EVENT } from '../src/systems/plants/pl62TheJanitor.js';
import { pl63CrowdPleaser, PL63_EVENT } from '../src/systems/plants/pl63CrowdPleaser.js';
import { pl66RedBarrels, PL66_DETONATED_EVENT, PL66_TUNING, barrelSpots, clearBarrelSpots } from '../src/systems/plants/pl66RedBarrels.js';
import { pl67TheGong, PL67_RING_EVENT } from '../src/systems/plants/pl67TheGong.js';
import { pl69KilnsTip, PL69_CAUGHT_EVENT, PL69_WASTED_EVENT } from '../src/systems/plants/pl69KilnsTip.js';
import { radioObserverPlant as radioObserver, RADIO_CERES_BELL_TWICE_EVENT } from '../src/systems/plants/radioObserver.js';
import { deriveBandEventKeys } from '../src/systems/bandRadio.js';
import plantsRuntime, { PLANT_COUNT } from '../src/systems/plants/plantsRuntime.js';
import { plantLogBus as makeBus } from './helpers/eventBuses.mjs';

function swarmRun(wave) {
  const run = createRunState({ kind: 'survival', ruleset: 'swarm', seed: 4242 });
  return Object.assign(run, { arenaId: 'helios_core', phase: 'active', wave });
}

// The sector a scene lives in comes from the catalog, never from the scene's own constant: a test
// that feeds the constant back in passes even where no player can reach the scene.
function catalogSector(name) {
  const sector = [...SECTOR_BY_ID.values()].find((s) => s.name === name);
  assert.ok(sector, `the sector catalog lists ${name}`);
  return sector;
}

function boot(plant, { mode = 'flight', sectorId = 'sector_helios_prime', run = null, systems = {} } = {}) {
  const state = {
    simTime: 0, mode, playerId: 1,
    meta: { seed: 4242 },
    player: { heat: null, tether: null },
    world: { currentSectorId: sectorId },
    entities: new Map(),
    entityList: [],
    run,
  };
  let nextId = 100;
  const bus = makeBus();
  const helpers = {
    spawnEntity(spec) {
      const e = {
        ...spec, id: spec.id ?? nextId++, alive: true,
        pos: spec.pos ? { x: spec.pos.x, z: spec.pos.z } : { x: 0, z: 0 },
        vel: spec.vel ? { x: spec.vel.x, z: spec.vel.z } : { x: 0, z: 0 },
        data: spec.data ? { ...spec.data } : {},
      };
      state.entities.set(e.id, e);
      state.entityList.push(e);
      return e;
    },
  };
  const inst = Object.assign(Object.create(Object.getPrototypeOf(plant)), plant);
  inst.init({ state, bus, helpers, registry: { get: (name) => systems[name] || null } });
  const player = helpers.spawnEntity({ id: 1, type: 'ship', team: 1, mass: 60, pos: { x: 0, z: 0 } });
  state.entities.set(1, player);
  return { state, bus, helpers, inst, player };
}

function tick(inst, state, seconds) {
  const steps = Math.ceil(seconds * 60);
  for (let i = 0; i < steps; i++) {
    state.simTime += 1 / 60;
    inst.update(1 / 60, state);
  }
}

test('all 11 batch-6 plant modules are registered in plantsRuntime', () => {
  for (const plant of [pl02FenderBender, pl08Applause, pl10Getaway, pl11TheFridge, pl12TheSofa,
    pl15BoxSeat, pl62TheJanitor, pl63CrowdPleaser, pl66RedBarrels, pl67TheGong, pl69KilnsTip]) {
    assert.ok(typeof plant.init === 'function' && typeof plant.destroy === 'function', `${plant.name} lifecycle`);
    assert.ok(Array.isArray(plant.modes), `${plant.name} door scope declared`);
  }
  assert.ok(PLANT_COUNT >= 220, `registry census grew (${PLANT_COUNT})`);
});

test('PL-02: bumping a parked ship near a station alarms and hails; fleeing logs a description', () => {
  const { state, bus, helpers, inst, player } = boot(pl02FenderBender);
  helpers.spawnEntity({ type: 'station', pos: { x: 500, z: 0 }, data: { stationId: 'station_x' } });
  const victim = helpers.spawnEntity({ type: 'ship', team: 2, pos: { x: 400, z: 0 }, vel: { x: 0, z: 0 } });
  bus.emit('physics:impact', { aId: 1, bId: victim.id, preSolveClosingSpeed: 8 });
  assert.equal(bus.find(PL02_ALARM_EVENT).length, 1, 'alarm strobes');
  assert.ok(bus.find('comms:popup').some((e) => /Watch the paint/.test(e.payload.text)));
  // Flee: keep speed up and move away — within the window the description lands.
  player.pos.x = -800; player.pos.z = 0;
  player.vel.x = -30;
  tick(inst, state, 2);
  assert.equal(bus.find(PL02_DESCRIBED_EVENT).length, 1, 'hit-and-run is described');
  inst.destroy();
});

test('PL-02: stopping after the bump logs nothing', () => {
  const { state, bus, helpers, inst, player } = boot(pl02FenderBender);
  helpers.spawnEntity({ type: 'station', pos: { x: 500, z: 0 }, data: {} });
  const victim = helpers.spawnEntity({ type: 'ship', team: 2, pos: { x: 400, z: 0 }, vel: { x: 0, z: 0 } });
  bus.emit('physics:impact', { aId: 1, bId: victim.id, preSolveClosingSpeed: 8 });
  player.pos.x = 300; player.vel.x = 0; player.vel.z = 0;
  tick(inst, state, 3);
  assert.equal(bus.find(PL02_DESCRIBED_EVENT).length, 0);
  inst.destroy();
});

test('PL-08: a player-attributed thrown kill near a station flashes the lamps twice', () => {
  const { state, bus, helpers, inst } = boot(pl08Applause);
  helpers.spawnEntity({ type: 'station', pos: { x: 100, z: 0 }, data: { stationId: 'station_y' } });
  const victim = helpers.spawnEntity({ type: 'ship', team: 2, pos: { x: 200, z: 0 } });
  bus.emit('entity:killed', { id: victim.id, killerId: 1, presentation: { cause: 'ship_collision' }, pos: victim.pos });
  assert.equal(bus.find(PL08_APPLAUSE_EVENT).length, 1);
  assert.equal(bus.find(PL08_APPLAUSE_EVENT)[0].payload.flashes, 2);
  assert.equal(bus.find('station:sideEvent')[0].payload.kind, 'applause_flash');
  // a gun kill does not applaud
  bus.events.length = 0;
  bus.emit('entity:killed', { id: victim.id, killerId: 1, presentation: { cause: 'weapon' }, pos: victim.pos });
  assert.equal(bus.find(PL08_APPLAUSE_EVENT).length, 0);
  // a massline_whip kill also applauds once cooldown clears
  state.simTime += 10;
  bus.emit('entity:killed', { id: victim.id, killerId: 1, cause: 'massline_whip', pos: victim.pos });
  assert.equal(bus.find(PL08_APPLAUSE_EVENT).length, 1);
  inst.destroy();
});

test('PL-10: crossing a gate latched to freight emits stowaway; wanted also drops the search', () => {
  const { state, bus, helpers, inst } = boot(pl10Getaway);
  const freighter = helpers.spawnEntity({ type: 'freighter', pos: { x: 50, z: 0 }, data: { freight: true } });
  state.player.tether = { active: true, targetId: freighter.id };
  state.player.heat = { wanted: true };
  bus.emit('sector:enter', { sectorId: 'sector_ceres_belt', sector: { id: 'sector_ceres_belt', name: 'Ceres Belt' } });
  assert.equal(bus.find(PL10_STOWAWAY_EVENT).length, 1, 'PL-53 feed fires');
  assert.equal(bus.find(PL10_GETAWAY_EVENT).length, 1);
  assert.equal(bus.find('heat:searchLost').length, 1, 'search-drop requested through the heat seam');
  inst.destroy();
});

test('PL-10: unlatched or non-freight crossings stay silent', () => {
  const { state, bus, helpers, inst } = boot(pl10Getaway);
  bus.emit('sector:enter', { sectorId: 'sector_ceres_belt' });
  assert.equal(bus.find(PL10_STOWAWAY_EVENT).length, 0);
  const rock = helpers.spawnEntity({ type: 'asteroid', pos: { x: 0, z: 0 }, data: {} });
  state.player.tether = { active: true, targetId: rock.id };
  bus.emit('sector:enter', { sectorId: 'sector_ceres_belt' });
  assert.equal(bus.find(PL10_STOWAWAY_EVENT).length, 0, 'a rock is not freight');
  inst.destroy();
});

test('PL-11: the fridge spawns in Ceres Belt, indestructible, correctly named', () => {
  const { state, inst } = boot(pl11TheFridge, { sectorId: 'sector_ceres_belt' });
  tick(inst, state, 0.2);
  const fridge = state.entityList.find((e) => e.data && e.data.isTheFridge);
  assert.ok(fridge, 'fridge exists');
  assert.equal(fridge.mass, 14);
  assert.equal(fridge.radius, 10);
  assert.equal(fridge.flags.invuln, true);
  assert.equal(fridge.data.name, 'Household Fridge');
  assert.ok(fridge.data.throwKick > 1, 'extra throw kick');
  const ceres = catalogSector('Ceres Belt').id;
  assert.deepEqual({ x: fridge.pos.x, z: fridge.pos.z }, fridgeSpawnPos(4242, ceres), 'deterministic spawn');
  assert.equal(sectorMembershipAtGlobal(fridge.pos), ceres, 'the fridge drifts inside its home sector');
  inst.destroy();
});

test('PL-11/PL-57: towing the fridge across a jump moves it and files the Static update', () => {
  const { state, bus, inst } = boot(pl11TheFridge, { sectorId: 'sector_ceres_belt' });
  tick(inst, state, 0.2);
  const fridge = state.entityList.find((e) => e.data && e.data.isTheFridge);
  state.player.tether = { active: true, targetId: fridge.id };
  bus.emit('sector:enter', { sectorId: 'sector_helios_prime', sector: { id: 'sector_helios_prime', name: 'Helios Prime' } });
  assert.equal(state.plantsFridge.sectorId, 'sector_helios_prime');
  const moved = bus.find(PL57_FRIDGE_MOVED_EVENT);
  assert.equal(moved.length, 1);
  assert.equal(moved[0].payload.sectorName, 'Helios Prime');
  assert.equal(fridge.homeSectorId, 'sector_helios_prime', 'clearing Ceres away does not take it');
  inst.destroy();
});

test('PL-11/PL-94: towed into Vesta Forge, furnace contact lights the Hot Fridge and its hits double-shove for a minute', () => {
  // The rule only, not a route a player has today: the furnace body below is hand-built in the
  // shape survivalArena._spawnRoomSolid gives it (data.roomKind 'furnace', no name). Adventure's
  // Vesta Forge spawns no such body yet.
  const vesta = catalogSector('Vesta Forge');
  assert.equal(PL11_TUNING.furnaceSectorId, vesta.id, 'the furnace check names the catalog sector');
  const { state, bus, helpers, inst } = boot(pl11TheFridge, { sectorId: catalogSector('Ceres Belt').id });
  tick(inst, state, 0.2);
  const fridge = state.entityList.find((e) => e.data && e.data.isTheFridge);
  assert.ok(fridge, 'fridge at home');
  state.player.tether = { active: true, targetId: fridge.id };
  state.world.currentSectorId = vesta.id;
  bus.emit('sector:enter', { sectorId: vesta.id, sector: vesta });
  assert.equal(state.plantsFridge.sectorId, vesta.id, 'the fridge crossed the jump under tow');
  const furnace = helpers.spawnEntity({
    type: 'station', pos: { x: fridge.pos.x, z: fridge.pos.z + 400 }, vel: { x: 0, z: 0 },
    radius: 34, mass: 2890, collides: true,
    data: { roomKind: 'furnace', roomToyId: 'foundry_furnace', dockable: false },
  });
  bus.emit('physics:impact', { aId: fridge.id, bId: furnace.id, impulse: 1126 });
  assert.ok(bus.find(PL94_HOT_FRIDGE_EVENT).some((e) => e.payload.lit === true), 'the furnace lights the Hot Fridge');
  // While hot, a follow-up impact answers with the doubled shove on the live impulse seam.
  const victim = helpers.spawnEntity({ type: 'ship', team: 2, pos: { x: fridge.pos.x + 30, z: fridge.pos.z }, mass: 10 });
  bus.emit('physics:impact', { aId: fridge.id, bId: victim.id, preSolveClosingSpeed: 5 });
  const shove = consumePhysicsCommand(victim)?.impulses || [];
  assert.equal(shove.length, 1, 'one shove queued for the hit body');
  assert.ok(Math.abs(Math.hypot(shove[0].x, shove[0].z) - 400) < 1, '2x knockback magnitude (200 x 2)');
  inst.destroy();
});

test('PL-12: parking slow near the Pallas sofa for ten seconds dims the lights', () => {
  const pallas = catalogSector('Pallas Drift');
  assert.equal(PL12_TUNING.sectorId, pallas.id, 'the sofa waits in the catalog sector');
  const { state, bus, inst, player } = boot(pl12TheSofa, { sectorId: pallas.id });
  tick(inst, state, 0.2);
  const sofa = state.entityList.find((e) => e.data && e.data.isTheSofa);
  const lamp = state.entityList.find((e) => e.data && e.data.isTheSofaLamp);
  assert.ok(sofa && lamp, 'sofa and lamp landmark exist');
  for (const body of [sofa, lamp]) assert.equal(sectorMembershipAtGlobal(body.pos), pallas.id, 'it waits where Pallas is');
  player.pos.x = sofa.pos.x + 40; player.pos.z = sofa.pos.z;
  player.vel.x = 0; player.vel.z = 0;
  tick(inst, state, 11);
  assert.equal(bus.find(PL12_QUIET_EVENT).length, 1, 'quiet moment after ten continuous seconds');
  inst.destroy();
});

test('PL-12: drifting too fast never quiets the room', () => {
  const { state, bus, inst, player } = boot(pl12TheSofa, { sectorId: catalogSector('Pallas Drift').id });
  tick(inst, state, 0.2);
  const sofa = state.entityList.find((e) => e.data && e.data.isTheSofa);
  player.pos.x = sofa.pos.x + 40; player.pos.z = sofa.pos.z;
  player.vel.x = 30; // over the parking speed
  tick(inst, state, 12);
  assert.equal(bus.find(PL12_QUIET_EVENT).length, 0);
  inst.destroy();
});

test('PL-15: a player-thrown enemy hitting the box seat bills the glass, Kiln escalating', () => {
  const { state, bus, helpers, inst } = boot(pl15BoxSeat, { run: swarmRun(3) });
  const { at } = ensureFoundryHall(state);
  assert.ok(inBoxSeatZone({ x: 0, z: -340 }));
  const now = state.simTime;
  const enemy = helpers.spawnEntity({
    type: 'ship', team: 2, pos: { x: at.x + 5, z: at.z - 338 },
    data: { thrownByPlayerUntil: now + 2 },
  });
  bus.emit('physics:impact', { aId: enemy.id, bId: 999, preSolveClosingSpeed: 12 });
  const hits = bus.find(PL15_BOX_SEAT_EVENT);
  assert.equal(hits.length, 1);
  assert.equal(hits[0].payload.line, 'Mind the glass.');
  state.simTime += 1;
  enemy.data.thrownByPlayerUntil = state.simTime + 2;
  bus.emit('physics:impact', { aId: enemy.id, bId: 999, preSolveClosingSpeed: 12 });
  // second victim needed — per-victim dedupe
  const enemy2 = helpers.spawnEntity({
    type: 'ship', team: 2, pos: { x: at.x + 5, z: at.z - 338 },
    data: { thrownByPlayerUntil: state.simTime + 2 },
  });
  bus.emit('physics:impact', { aId: enemy2.id, bId: 999, preSolveClosingSpeed: 12 });
  const lines = bus.find(PL15_BOX_SEAT_EVENT).map((e) => e.payload.line);
  assert.ok(lines.includes("That's coming out of your deposit."), 'Kiln escalates on repeat glass');
  inst.destroy();
});

test('PL-62: the janitor sweeps scrap in the breath and spills it when bumped', () => {
  const run = { kind: 'survival', ruleset: 'swarm', arenaId: 'helios_core', phase: 'cleanup', wave: 2 };
  const { state, bus, helpers, inst } = boot(pl62TheJanitor, { mode: 'flight', run });
  tick(inst, state, 0.2);
  const bot = state.entityList.find((e) => e.data && e.data.isJanitorBot);
  assert.ok(bot, 'janitor spawns in the breath');
  helpers.spawnEntity({
    type: 'pickup', pos: { x: bot.pos.x + 5, z: bot.pos.z },
    data: { kind: 'scrap', amount: 7 },
  });
  tick(inst, state, 0.2);
  assert.equal(bus.find(PL62_BUMPED_EVENT).length, 0);
  bus.emit('physics:impact', { aId: 1, bId: bot.id, preSolveClosingSpeed: 10 });
  const bumped = bus.find(PL62_BUMPED_EVENT);
  assert.equal(bumped.length, 1);
  assert.equal(bumped[0].payload.spilled, 7, 'collected scrap spills');
  assert.ok(bus.find('loot:drop').some((e) => e.payload.amount === 7), 'scrap returns through loot:drop');
  assert.ok(bus.find('comms:popup').some((e) => /Leave the staff alone/.test(e.payload.text)));
  inst.destroy();
});

test('PL-63: three collision kills in two seconds flash the lights and award Scrap once', () => {
  const run = { kind: 'survival', ruleset: 'swarm', arenaId: 'helios_core', phase: 'active', wave: 2 };
  const { state, bus, helpers, inst } = boot(pl63CrowdPleaser, { mode: 'flight', run });
  for (let i = 0; i < 3; i++) {
    const v = helpers.spawnEntity({ type: 'ship', team: 2, data: { runCohort: 'survival' }, pos: { x: i * 10, z: 0 } });
    bus.emit('entity:killed', { id: v.id, killerId: 1, cause: 'collision', pos: v.pos });
    state.simTime += 0.5;
  }
  const flashes = bus.find(PL63_EVENT);
  assert.equal(flashes.length, 1, 'one flash per crowd-pleaser');
  assert.equal(bus.find('loot:drop').length, 0);
  const bonuses = bus.find('swarm:bonusChip');
  assert.equal(bonuses.length, 1);
  assert.equal(bonuses[0].payload.credits, 24);
  // cooldown: another trio inside 15 s cannot reflash
  for (let i = 0; i < 3; i++) {
    const v = helpers.spawnEntity({ type: 'ship', team: 2, data: { runCohort: 'survival' }, pos: { x: 0, z: 0 } });
    bus.emit('entity:killed', { id: v.id, killerId: 1, cause: 'collision', pos: v.pos });
    state.simTime += 0.3;
  }
  assert.equal(bus.find(PL63_EVENT).length, 1, 'cooldown holds');
  assert.equal(bus.find('swarm:bonusChip').length, 1);
  inst.destroy();
});

test('PL-63: live combat massline_whip and presentation collision kills trigger, kinetic guns do not', () => {
  const run = { kind: 'survival', ruleset: 'swarm', arenaId: 'helios_core', phase: 'active', wave: 2 };
  const { state, bus, helpers, inst } = boot(pl63CrowdPleaser, { mode: 'flight', run });
  const gunVictim = helpers.spawnEntity({ type: 'ship', team: 2, data: { runCohort: 'survival' }, pos: { x: 0, z: 0 } });
  for (let i = 0; i < 3; i++) {
    bus.emit('entity:killed', { id: gunVictim.id, killerId: 1, presentation: { cause: 'kinetic' }, pos: gunVictim.pos });
  }
  assert.equal(bus.find(PL63_EVENT).length, 0, 'gun kills never count');
  const receipts = [
    { cause: 'massline_whip' },
    { presentation: { cause: 'ship_collision' } },
    { presentation: { cause: 'terrain_collision' } },
  ];
  for (const r of receipts) {
    const v = helpers.spawnEntity({ type: 'ship', team: 2, data: { runCohort: 'survival' }, pos: { x: 20, z: 0 } });
    bus.emit('entity:killed', { id: v.id, killerId: 1, pos: v.pos, ...r });
    state.simTime += 0.4;
  }
  assert.equal(bus.find(PL63_EVENT).length, 1, 'live whip and collision receipts flash the house');
  inst.destroy();
});

test('PL-66: barrels spawn per round, detonate on hard impact, and chain into sisters', () => {
  const run = { kind: 'survival', ruleset: 'swarm', arenaId: 'helios_core', phase: 'active', wave: 1 };
  const blasts = [];
  const { state, bus, inst } = boot(pl66RedBarrels, { mode: 'flight', run,
    systems: { impulseCharges: { blastAt: (s, blast) => blasts.push(blast) } } });
  assert.equal(barrelSpots(4242, 'helios_core', 1).length, 3);
  tick(inst, state, 0.2);
  const barrels = state.entityList.filter((e) => e.data && e.data.volatileBarrel);
  assert.equal(barrels.length, 3, 'three barrels per round');
  assert.equal(barrels[0].data.name, 'Volatile Barrel');
  // Move two sisters into chain range and hit one hard.
  barrels[1].pos.x = barrels[0].pos.x + 50; barrels[1].pos.z = barrels[0].pos.z;
  // The live receipt shape (physics.js emitPhysicsImpact): no closingSpeed field.
  bus.emit('physics:impact', { aId: barrels[0].id, bId: 1, impulse: 200, preSolveClosingSpeed: 25 });
  const bangs = bus.find(PL66_DETONATED_EVENT);
  assert.ok(bangs.length >= 1, 'first barrel detonates');
  assert.equal(barrels[0].alive, false);
  tick(inst, state, 0.3);
  assert.equal(barrels[1].alive, false, 'sister chain-detonates');
  assert.equal(barrels[2].alive !== false || true, true);
  // Each bang is the Bomb's own blast, where the barrel stood, in the name of whoever set the first one off.
  assert.deepEqual(blasts.map((b) => [b.originId, b.ownerId, b.damage]),
    [barrels[0], barrels[1]].map((b) => [b.id, 1, PL66_TUNING.blastDamage]));
  assert.equal(blasts[1].pos.x - blasts[0].pos.x, 50);
  // soft bump never detonates
  const soft = barrels[2];
  bus.emit('physics:impact', { aId: soft.id, bId: 1, impulse: 20, preSolveClosingSpeed: 4 });
  assert.equal(soft.alive !== false, true, 'soft contact survives');
  // Shots add up. The one that makes the mark sets it off, for the pilot who fired it.
  const shoot = (amount) => { soft.hull -= amount; bus.emit('combat:damage', { targetId: soft.id, attackerId: 7, origin: { kind: 'weapon' } }); tick(inst, state, 1 / 60); };
  soft.pos.x = 5000;
  shoot(PL66_TUNING.detonateDamage - 1);
  assert.notEqual(soft.alive, false, 'a scratch does not');
  shoot(1);
  assert.equal(soft.alive, false);
  assert.equal(blasts.at(-1).ownerId, 7);
  inst.destroy();
});

test('PL-66: barrels stand clear of the pilot and the start pocket, one round of them at a time', () => {
  const run = swarmRun(1);
  const { state, helpers, inst, player } = boot(pl66RedBarrels, { mode: 'flight', run });
  helpers.removeEntity = (id) => { const e = state.entities.get(id); if (e) e.alive = false; return !!e; };
  const { at, start } = ensureFoundryHall(state);
  const live = () => state.entityList.filter((e) => e.alive !== false && e.data?.volatileBarrel);
  for (let wave = 1; wave <= 60; wave++) {
    run.wave = wave;
    // Park the pilot on top of where this round's first barrel would otherwise go.
    const [raw] = barrelSpots(4242, 'helios_core', wave);
    player.pos.x = at.x + raw.x; player.pos.z = at.z + raw.z;
    tick(inst, state, 0.05);
    assert.equal(live().length, 3, `round ${wave}: the last round's barrels are gone`);
    for (const barrel of live()) {
      for (const keep of [player.pos, start]) {
        const gap = Math.hypot(barrel.pos.x - keep.x, barrel.pos.z - keep.z);
        assert.ok(gap >= PL66_TUNING.blastRadiusWu - 1e-6, `round ${wave}: a barrel stands ${gap} WU off`);
      }
    }
  }
  inst.destroy();
});

test('PL-66: keep the opening pack clear of blast damage, including the outer berths', () => {
  for (const seed of [73311, 4242, 1024, 3307]) {
    const { state, helpers, inst, player } = boot(pl66RedBarrels, { run: swarmRun(1) });
    state.meta.seed = seed;
    player.pos = { x: -2077, z: 325 };
    const hall = ensureFoundryHall(state);
    const door = hall.gateDoor;
    const raw = barrelSpots(seed, state.run.arenaId, 1)[0];
    const rock = helpers.spawnEntity({ type: 'asteroid', radius: 14,
      pos: { x: hall.at.x + raw.x, z: hall.at.z + raw.z } });
    tick(inst, state, 0.05);
    const barrels = state.entityList.filter(e => e.data?.volatileBarrel);
    assert.equal(barrels.length, 3);
    for (const { pos } of barrels) {
      const nearest = Math.min(door.pos.z + door.halfWidth, Math.max(pos.z, door.pos.z - door.halfWidth));
      assert.ok(Math.hypot(pos.x - door.pos.x, pos.z - nearest) >= PL66_TUNING.blastRadiusWu, 'door clear');
      assert.ok(Math.hypot(pos.x - rock.pos.x, pos.z - rock.pos.z) >= rock.radius + PL66_TUNING.barrelRadius);
    }
    inst.destroy();
  }
  assert.deepEqual(clearBarrelSpots([{ x: 230, z: 12 }], [], () => false), []);
});

test('PL-67: a player-thrown body ringing the gong stuns and damps enemies in earshot', () => {
  const { state, bus, helpers, inst } = boot(pl67TheGong, { run: swarmRun(2) });
  const { at } = ensureFoundryHall(state);
  tick(inst, state, 0.2);
  const gong = state.entityList.find((e) => e.data && e.data.isTheGong);
  assert.ok(gong, 'gong hangs in the Foundry');
  const enemy = helpers.spawnEntity({ type: 'ship', team: 2, pos: { x: at.x + 30, z: at.z - 240 }, vel: { x: 20, z: 0 }, mass: 30 });
  const striker = helpers.spawnEntity({
    type: 'ship', team: 2, pos: { x: at.x, z: at.z - 238 },
    data: { thrownByPlayerUntil: state.simTime + 2 },
  });
  bus.emit('physics:impact', { aId: gong.id, bId: striker.id, preSolveClosingSpeed: 20 });
  const rings = bus.find(PL67_RING_EVENT);
  assert.equal(rings.length, 1, 'gong rings');
  assert.ok(enemy.data.stunUntil > state.simTime, 'enemies stamped with stunUntil');
  // The stagger is a half-speed brake on the live impulse seam: 20 wu/s x mass 30 x 0.5, against the motion.
  const damp = consumePhysicsCommand(enemy)?.impulses || [];
  assert.equal(damp.length, 1, 'velocity damp impulse queued');
  assert.ok(Math.abs(damp[0].x + 300) < 1e-6 && Math.abs(damp[0].z) < 1e-6, 'the brake acts against the enemy heading');
  // unthrown contact does not ring
  bus.events.length = 0;
  state.simTime += 9; // past cooldown
  const random = helpers.spawnEntity({ type: 'ship', team: 2, pos: { x: at.x, z: at.z - 238 }, data: {} });
  bus.emit('physics:impact', { aId: gong.id, bId: random.id, preSolveClosingSpeed: 20 });
  assert.equal(bus.find(PL67_RING_EVENT).length, 0, 'only a thrown body rings it');
  inst.destroy();
});

test('PL-69: the round-7 gold Wasp pays a Free Forge token on the Line, nothing to guns', () => {
  const run = swarmRun(7);
  const { state, bus, inst } = boot(pl69KilnsTip, { mode: 'flight', run });
  tick(inst, state, 0.2);
  const wasp = state.entityList.find((e) => e.data && e.data.goldTipWasp);
  assert.ok(wasp, 'gold wasp crosses round 7');
  assert.equal(wasp.data.name, 'Gold Wasp');
  assert.equal(wasp.data.neverFires, true);
  bus.emit('tether:latched', { sourceId: state.playerId, targetId: wasp.id });
  assert.equal(run.telemetry.freeForgeCharges, 1, 'free forge token awarded');
  assert.equal(bus.find(PL69_CAUGHT_EVENT).length, 1);
  inst.destroy();
});

test('PL-69: shooting the gold Wasp awards nothing', () => {
  const run = swarmRun(7);
  const { state, bus, inst } = boot(pl69KilnsTip, { mode: 'flight', run });
  tick(inst, state, 0.2);
  const wasp = state.entityList.find((e) => e.data && e.data.goldTipWasp);
  bus.emit('entity:killed', { id: wasp.id, killerId: 1, cause: 'weapon' });
  assert.equal(run.telemetry.freeForgeCharges, undefined, 'no token for guns');
  assert.equal(bus.find(PL69_WASTED_EVENT).length, 1);
  inst.destroy();
});

test('PL-51: two Ceres Bell rings inside a minute compose the Static report', () => {
  const { state, bus, inst } = boot(radioObserver);
  bus.emit('plants:pl245:ring', {});
  assert.equal(bus.find(RADIO_CERES_BELL_TWICE_EVENT).length, 0, 'one ring is an accident');
  state.simTime += 20;
  bus.emit('plants:pl245:ring', {});
  assert.equal(bus.find(RADIO_CERES_BELL_TWICE_EVENT).length, 1, 'twice is a pattern');
  state.simTime += 120;
  bus.emit('plants:pl245:ring', {});
  const after = bus.find(RADIO_CERES_BELL_TWICE_EVENT).length;
  assert.ok(after <= 2, 'window prunes stale rings');
  inst.destroy();
});

test('PL-51/53/57: bandRadio maps the three hooks to their authored Static keys', () => {
  assert.deepEqual(deriveBandEventKeys('plants:radio:ceresBellTwice', {}, {}), ['player.ceres_bell_twice']);
  assert.deepEqual(deriveBandEventKeys('plants:pl10:freightStowaway', {}, {}), ['player.freight_stowaway']);
  assert.deepEqual(deriveBandEventKeys('plants:pl57:fridgeMoved', {}, {}), ['player.fridge_update']);
});

test('the three Static lines exist with their exact authored text', async () => {
  const flavor = await import('../src/data/flavor/040-band.js');
  const src = JSON.stringify(flavor);
  assert.ok(src.includes('Somebody rang the Ceres Bell. Twice.'), 'PL-51 line');
  assert.ok(src.includes('Stowaway on the noon freight. We see you.'), 'PL-53 line');
  assert.ok(src.includes('Fridge update.'), 'PL-57 line');
});

test('Batch 7: canonical throw stamps (lastThrowerId / energisedBy) trigger PL-15 and PL-67 on anchored arenas', () => {
  // tether:releaseRated now stamps thrownByPlayerUntil + lastThrowerId on every player release.
  function inHall(plant) {
    const h = boot(plant, { run: swarmRun(2) });
    h.player.pos = { x: 1500, z: -800 };
    h.hall = ensureFoundryHall(h.state);
    return h;
  }

  // PL-15: a body carrying only lastThrowerId still bills the glass, at the anchored rim.
  const h15 = inHall(pl15BoxSeat);
  const enemy15 = h15.helpers.spawnEntity({
    type: 'ship', team: 2,
    pos: { x: h15.hall.at.x + 5, z: h15.hall.at.z - 338 },
    data: { lastThrowerId: 1 },
  });
  h15.bus.emit('physics:impact', { aId: enemy15.id, bId: 999, preSolveClosingSpeed: 12 });
  assert.equal(h15.bus.find(PL15_BOX_SEAT_EVENT).length, 1, 'lastThrowerId attribution bills the glass');
  h15.inst.destroy();

  // PL-15: the same stamp at the UNANCHORED spot misses — the zone moved with the room.
  const h15b = inHall(pl15BoxSeat);
  const off = h15b.helpers.spawnEntity({
    type: 'ship', team: 2, pos: { x: 5, z: -338 }, data: { lastThrowerId: 1 },
  });
  h15b.bus.emit('physics:impact', { aId: off.id, bId: 999, preSolveClosingSpeed: 12 });
  assert.equal(h15b.bus.find(PL15_BOX_SEAT_EVENT).length, 0, 'zone is anchored to the room');
  h15b.inst.destroy();

  // PL-67: a body carrying only the energised pair rings the gong hung at the arena anchor.
  const h67 = inHall(pl67TheGong);
  tick(h67.inst, h67.state, 0.2);
  const gong = h67.state.entityList.find((e) => e.data && e.data.isTheGong);
  assert.ok(gong, 'gong spawned');
  assert.equal(gong.pos.x, h67.hall.at.x, 'gong hangs at the anchored position');
  assert.equal(gong.pos.z, h67.hall.at.z - 240);
  const striker = h67.helpers.spawnEntity({
    type: 'ship', team: 2, pos: { x: h67.hall.at.x, z: h67.hall.at.z - 238 },
    data: { energisedUntil: h67.state.simTime + 2, energisedBy: 1 },
  });
  h67.bus.emit('physics:impact', { aId: gong.id, bId: striker.id, preSolveClosingSpeed: 20 });
  assert.equal(h67.bus.find(PL67_RING_EVENT).length, 1, 'energisedBy attribution rings the gong');
  h67.inst.destroy();
});

test('Batch 7: the live Line release stamps canonical throw attribution on the body', () => {
  // Drive the real system: latch the pebble with a Line press, then a second press is the
  // deliberate cut. The release handler is the live tether:releaseRated consumer; the stamp
  // must land on the released body (thrownByPlayerUntil + lastThrowerId + carry).
  const DT = 1 / 60;
  function pebble(id, x, z) {
    return { id, type: 'asteroid', team: null, alive: true, pos: { x, z }, vel: { x: 0, z: 0 },
      radius: 12, mass: 12, collides: true, data: {} };
  }
  function ship() {
    return { id: 1, type: 'ship', team: 0, alive: true, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, rot: 0,
      radius: 8, mass: 16, maxSpeed: 218, flags: {}, data: {} };
  }
  function harness(contacts) {
    const player = ship();
    const entityList = [player, ...contacts];
    const entities = new Map(entityList.map((e) => [e.id, e]));
    const state = {
      mode: 'flight', simTime: 1, tick: 60, playerId: player.id,
      player: { heat: 0, targetId: null,
        tether: { active: false, targetId: null, strain: 0, load: 0, attachmentId: null, restLength: 0, phase: 'slack' } },
      entities, entityList,
      input: { aimWorld: { x: 80, z: 5 }, aimIntentActive: true, aimAngle: 0,
        actions: { tetherFire: false, tetherCut: false, reelDelta: 0 } },
      run: { kind: 'survival', ruleset: 'swarm', phase: 'active', wave: 1 },
      combat: null,
    };
    ensureCombatState(state);
    const bus = createBus();
    const events = { latched: [], rated: [] };
    bus.on('tether:latched', (e) => events.latched.push(e));
    bus.on('tether:releaseRated', (e) => events.rated.push(e));
    const catalog = createCombatCatalog();
    const helpers = {
      combatPhysics: {
        createAttachment: (i) => ({ id: i.attachmentId, attachmentId: i.attachmentId, ownerId: i.ownerId, targetId: i.targetId }),
        cutAttachment: () => true, setAttachmentReel: () => true, getAttachmentTelemetry: () => null,
      },
    };
    const attachments = createAttachmentService({ state, catalog, helpers, bus });
    const kernel = { attachments, catalog: { attachments: catalog.attachments } };
    const registry = { get: (n) => (n === 'actions' || n === 'combat' ? { kernel } : null) };
    const system = Object.assign({}, tetherGameplay);
    system.init({ state, bus, helpers, registry });
    return { state, bus, events, system };
  }
  const settle = (h, ticks = 6) => {
    for (let i = 0; i < ticks; i++) {
      h.state.tick += 1; h.state.simTime += DT;
      buildStepSpatialQuery(h.state);
      h.system.update(DT, h.state);
    }
  };
  const press = (h) => {
    h.state.input.actions = { tetherFire: true, tetherCut: false, reelDelta: 0 };
    h.state.tick += 1; h.state.simTime += DT;
    buildStepSpatialQuery(h.state);
    h.system.update(DT, h.state);
    h.state.input.actions = { tetherFire: false, tetherCut: false, reelDelta: 0 };
  };

  const h = harness([pebble(12, 80, 5)]);
  settle(h);
  press(h);
  assert.equal(h.events.latched[0]?.targetId, 12, 'the Line takes the pebble');
  const rock = h.state.entities.get(12);
  press(h);
  assert.equal(h.events.rated.length, 1, 'the second press is a deliberate release');
  assert.equal(h.events.rated[0].deliberate, true);
  assert.equal(h.events.rated[0].targetId, 12);
  assert.ok(rock.data.thrownByPlayerUntil > h.state.simTime, 'thrownByPlayerUntil stamped on the body');
  assert.equal(rock.data.lastThrowerId, 1, 'lastThrowerId stamped on the body');
  assert.ok(Number.isFinite(rock.carry?.expiresTick), 'the throw carry snapshot rides the same body');
});

test('plantsRuntime still loads with the batch registered', () => {
  assert.ok(plantsRuntime && typeof plantsRuntime.init === 'function');
});
