// Batch 9 plants: PL-07/09/61/64/65/68/70 + Static radio hooks PL-111/PL-185 — every module
// exercised deterministically through its real bus seams.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRunState } from '../src/core/runState.js';
import { ensureFoundryHall } from '../src/systems/foundryHallRuntime.js';

import { pl61Stowaway, PL61_DISLODGED_EVENT, PL61_ARRIVED_EVENT } from '../src/systems/plants/pl61Stowaway.js';
import { pl64TheHeckler, PL64_SILENCED_EVENT } from '../src/systems/plants/pl64TheHeckler.js';
import { pl65LooseContainer, PL65_FREED_EVENT } from '../src/systems/plants/pl65LooseContainer.js';
import { pl68Leftovers, PL68_SNAPPED_EVENT } from '../src/systems/plants/pl68Leftovers.js';
import { pl70HadEnough, PL70_ESCAPED_EVENT, PL70_RETURNED_EVENT } from '../src/systems/plants/pl70HadEnough.js';
import { pl07Witness, PL07_WITNESSED_EVENT, PL07_STOPPED_EVENT, PL07_REPORTED_EVENT } from '../src/systems/plants/pl07Witness.js';
import { heat } from '../src/systems/heat.js';
import { pl09RecoveryTug, PL09_DISPATCHED_EVENT, PL09_BEAT_EVENT, PL09_CUT_EVENT } from '../src/systems/plants/pl09RecoveryTug.js';
import { deriveBandEventKeys } from '../src/systems/bandRadio.js';
import plantsRuntime, { PLANT_COUNT } from '../src/systems/plants/plantsRuntime.js';
import { createFreightLaneDirector, FREIGHT_FIRST_DEPART_S, FREIGHT_PERIOD_S } from '../src/systems/freightLane.js';
import { plantLogBus as makeBus } from './helpers/eventBuses.mjs';

// What the moment host does to a moment on New Game and on a load: tear it down and boot it again
// (test/plants-restart-owner drives the real paths).
function startOver(plant, ctx) {
  plant.destroy();
  plant.init(ctx);
}

function boot(plant, { mode = 'flight', sectorId = 'sector_helios_prime', run = null, registryGet = null } = {}) {
  const state = {
    simTime: 0, mode, playerId: 1,
    meta: { seed: 4242 },
    player: { heat: null, tether: null, lineHeadId: null },
    world: { currentSectorId: sectorId },
    entities: new Map(),
    entityList: [],
    run,
    ui: {},
    combat: { attachments: { byId: {} } },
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
  inst.init({ state, bus, helpers, registry: { get: registryGet || (() => null) } });
  const player = helpers.spawnEntity({ id: 1, type: 'ship', team: 1, mass: 60, pos: { x: 0, z: 0 } });
  state.entities.set(1, player);
  const hall = ensureFoundryHall(state);
  return { state, bus, helpers, inst, player, hall };
}

function tick(inst, state, seconds) {
  const steps = Math.ceil(seconds * 60);
  for (let i = 0; i < steps; i++) {
    state.simTime += 1 / 60;
    inst.update(1 / 60, state);
  }
}

function swarmRun(wave = 2) {
  const run = createRunState({ kind: 'survival', ruleset: 'swarm', seed: 4242 });
  return Object.assign(run, { arenaId: 'helios_core', phase: 'active', wave });
}

test('all 7 batch-9 plant modules are registered in plantsRuntime', () => {
  for (const plant of [pl61Stowaway, pl64TheHeckler, pl65LooseContainer, pl68Leftovers,
    pl70HadEnough, pl07Witness, pl09RecoveryTug]) {
    assert.ok(typeof plant.init === 'function' && typeof plant.destroy === 'function', `${plant.name} lifecycle`);
    assert.ok(Array.isArray(plant.modes), `${plant.name} door scope declared`);
    assert.ok(plantsRuntime.children.includes(plant), `${plant.name} wired into plantsRuntime`);
  }
  assert.ok(PLANT_COUNT >= 229, `registry census grew (${PLANT_COUNT})`);
});

// ─── PL-61 Stowaway ───
test('PL-61: stowaway rides the freight and hops off behind the player', () => {
  const h = boot(pl61Stowaway, { run: swarmRun() });
  const container = h.helpers.spawnEntity({
    type: 'container', pos: { x: -200, z: 0 }, vel: { x: 40, z: 0 },
    data: { freightContainer: true },
  });
  tick(h.inst, h.state, 0.2);
  const wasp = h.state.entityList.find((e) => e.data && e.data.pl61Stowaway);
  assert.ok(wasp, 'stowaway wasp spawned riding the container');
  assert.equal(wasp.pos.x, container.pos.x, 'shadows the container pose');
  // Freight crosses past the player (player at x=0, container moving +x).
  container.pos.x = 100;
  tick(h.inst, h.state, 0.1);
  assert.equal(h.bus.find(PL61_ARRIVED_EVENT).length, 1, 'stowaway arrived behind the player');
  h.inst.destroy();
});

test('PL-61: a player-driven shove dislodges the stowaway early, spun outward', () => {
  const h = boot(pl61Stowaway, { run: swarmRun() });
  const container = h.helpers.spawnEntity({
    type: 'container', pos: { x: -200, z: 0 }, vel: { x: 40, z: 0 },
    data: { freightContainer: true },
  });
  tick(h.inst, h.state, 0.2);
  const wasp = h.state.entityList.find((e) => e.data && e.data.pl61Stowaway);
  h.bus.emit('physics:impact', { aId: 1, bId: container.id, preSolveClosingSpeed: 15 });
  assert.equal(h.bus.find(PL61_DISLODGED_EVENT).length, 1, 'dislodged early');
  assert.equal(h.bus.find(PL61_ARRIVED_EVENT).length, 0, 'no double arrival');
  assert.ok(Math.hypot(wasp.vel.x, wasp.vel.z) > 10, 'spun outward');
  h.inst.destroy();
});

// ─── PL-64 The heckler ───
test('PL-64: an enemy hull through the heckler silences it; next round it returns taped up', () => {
  const h = boot(pl64TheHeckler, { run: swarmRun() });
  tick(h.inst, h.state, 0.2);
  const drone = h.state.entityList.find((e) => e.data && e.data.pl64Heckler);
  assert.ok(drone, 'heckler on the rail');
  assert.deepEqual(drone.pos, { x: h.hall.at.x + 240, z: h.hall.at.z - 330 }, 'rail position anchored');
  const enemy = h.helpers.spawnEntity({ type: 'ship', team: 2, pos: { x: drone.pos.x - 5, z: drone.pos.z } });
  h.bus.emit('physics:impact', { aId: drone.id, bId: enemy.id, preSolveClosingSpeed: 12 });
  assert.equal(h.bus.find(PL64_SILENCED_EVENT).length, 1, 'silenced');
  assert.equal(drone.alive, false);
  assert.equal(h.state.run.telemetry.pl64TapedUp, true, 'taped-up return persisted on the run');
  h.state.run.wave = 3;
  tick(h.inst, h.state, 0.2);
  const back = h.state.entityList.find((e) => e.alive && e.data?.pl64Heckler);
  assert.ok(back, 'drone returned next round');
  assert.equal(back.data.tapedUp, true, 'taped up');
  assert.ok(h.bus.find('toast').some((e) => /Taped up/.test(e.payload.text)), 'the taped-up line');
  h.inst.destroy();
});

test('PL-64: a player-thrown rock also silences it (canonical attribution)', () => {
  const h = boot(pl64TheHeckler, { run: swarmRun() });
  tick(h.inst, h.state, 0.2);
  const drone = h.state.entityList.find((e) => e.data && e.data.pl64Heckler);
  const rock = h.helpers.spawnEntity({
    type: 'asteroid', pos: { x: drone.pos.x - 2, z: drone.pos.z },
    data: { thrownByPlayerUntil: h.state.simTime + 3, lastThrowerId: 1 },
  });
  h.bus.emit('physics:impact', { aId: rock.id, bId: drone.id, preSolveClosingSpeed: 14 });
  assert.equal(h.bus.find(PL64_SILENCED_EVENT).length, 1);
  h.inst.destroy();
});

// ─── PL-65 Loose container ───
test('PL-65: the tenth string pops loose under a hard bump and spills volatile barrels', () => {
  const h = boot(pl65LooseContainer, { run: swarmRun() });
  const container = h.helpers.spawnEntity({
    type: 'container', pos: { x: 50, z: 50 }, vel: { x: 0, z: 0 },
    data: { freightContainer: true, stringIndex: 20 },
  });
  tick(h.inst, h.state, 0.1);
  assert.equal(container.data.looseContainer, true, 'every tenth string carries the loose one');
  h.bus.emit('physics:impact', { aId: 1, bId: container.id, preSolveClosingSpeed: 12 });
  assert.equal(h.bus.find(PL65_FREED_EVENT).length, 1, 'latch popped');
  const barrels = h.state.entityList.filter((e) => e.data && e.data.volatileBarrel === true);
  assert.equal(barrels.length, 3, 'three live volatile barrels');
  assert.ok(barrels.every((b) => b.data.pl66Barrel === true), 'they chain with PL-66');
  // Once only.
  h.bus.emit('physics:impact', { aId: 1, bId: container.id, preSolveClosingSpeed: 12 });
  assert.equal(h.bus.find(PL65_FREED_EVENT).length, 1);
  h.inst.destroy();
});

test('PL-65: a Massline yank on the container pops it too; non-tenth strings stay latched', () => {
  const h = boot(pl65LooseContainer, { run: swarmRun() });
  const ordinary = h.helpers.spawnEntity({
    type: 'container', pos: { x: 0, z: 0 }, data: { freightContainer: true, stringIndex: 7 },
  });
  const tenth = h.helpers.spawnEntity({
    type: 'container', pos: { x: 60, z: 0 }, data: { freightContainer: true, stringIndex: 30 },
  });
  tick(h.inst, h.state, 0.1);
  assert.equal(ordinary.data.looseContainer, undefined, 'seventh string stays latched');
  h.bus.emit('tether:releaseRated', { targetId: tenth.id });
  assert.equal(h.bus.find(PL65_FREED_EVENT).length, 1, 'yank pops the latch');
  h.inst.destroy();
});

test('PL-65: the tenth string the freight lane really sends carries one sprung latch, every run', () => {
  const h = boot(pl65LooseContainer, { run: swarmRun(4) });
  const lane = createFreightLaneDirector({ state: h.state, bus: h.bus, helpers: h.helpers });
  lane.init();
  const loose = () => h.state.entityList.filter((e) => e.alive !== false && e.data.looseContainer === true);
  for (const runNumber of [1, 2]) {
    h.bus.emit('run:started', {});
    lane.arm({ arenaId: 'helios_core', installedAt: 0, wave: 4, seed: 1 });
    for (let k = 0; k < 10; k++) {
      assert.equal(loose().length, 0, `run ${runNumber}: no latch is sprung after ${k} strings`);
      h.state.simTime = FREIGHT_FIRST_DEPART_S + k * FREIGHT_PERIOD_S;
      lane.update(1 / 60, h.state);
      h.inst.update(1 / 60, h.state);
    }
    assert.equal(loose().length, 1, `run ${runNumber}: one car of the tenth string`);
    assert.equal(loose()[0].data.freightIndex, 2);
    if (runNumber === 1) {
      h.bus.emit('run:ended', {});
      lane.teardown('run_ended');
    }
  }
  h.bus.emit('tether:releaseRated', { targetId: loose()[0].id });
  assert.equal(h.state.entityList.filter((e) => e.data.volatileBarrel === true).length, 3, 'three live barrels');
  h.inst.destroy();
});

test('PL-65: a ship that inherits a retired car\'s id spills nothing', () => {
  const h = boot(pl65LooseContainer, { run: swarmRun() });
  const car = h.helpers.spawnEntity({ type: 'container', pos: { x: 50, z: 0 }, data: { stringIndex: 10 } });
  tick(h.inst, h.state, 0.1);
  assert.equal(car.data.looseContainer, true);
  h.state.entities.set(car.id, { id: car.id, type: 'ship', alive: true, pos: { x: 0, z: 0 }, data: {} });
  h.bus.emit('tether:releaseRated', { targetId: car.id });
  assert.equal(h.bus.find(PL65_FREED_EVENT).length, 0);
  h.inst.destroy();
});

test('PL-65: a later tenth-string car that reuses a popped car\'s id still has its latch', () => {
  const h = boot(pl65LooseContainer, { run: swarmRun() });
  const first = h.helpers.spawnEntity({ type: 'container', pos: { x: 50, z: 0 }, data: { stringIndex: 10 } });
  tick(h.inst, h.state, 0.1);
  h.bus.emit('tether:releaseRated', { targetId: first.id });
  assert.equal(h.bus.find(PL65_FREED_EVENT).length, 1);
  // The car leaves the lane and the twentieth string's car is born on its number.
  h.state.entityList.splice(h.state.entityList.indexOf(first), 1);
  const next = h.helpers.spawnEntity({ id: first.id, type: 'container', pos: { x: 90, z: 0 }, data: { stringIndex: 20 } });
  tick(h.inst, h.state, 0.1);
  assert.equal(next.data.looseContainer, true, 'the new car is marked');
  h.bus.emit('tether:releaseRated', { targetId: next.id });
  assert.equal(h.bus.find(PL65_FREED_EVENT).length, 2, 'and spills');
  h.inst.destroy();
});

// ─── PL-68 Leftovers ───
test('PL-68: the Iron Maw jaw stays on the floor and snaps on fast bodies, three times then spent', () => {
  const h = boot(pl68Leftovers, { run: swarmRun() });
  const maw = h.helpers.spawnEntity({
    type: 'ship', team: 2, pos: { x: 100, z: 100 },
    data: { enemyTypeId: 'iron_maw_boss' },
  });
  h.bus.emit('entity:killed', { id: maw.id });
  const jaw = h.state.entityList.find((e) => e.data && e.data.pl68IronMawJaw);
  assert.ok(jaw, 'the jaw stays on the floor');
  assert.equal(jaw.pos.x, 100, 'at the death spot');
  assert.equal(jaw.data.jawArmed, true);
  assert.equal(jaw.data.tetherable, true, 'a trap you can carry');

  let snaps = 0;
  for (let round = 0; round < 4; round++) {
    const enemy = h.helpers.spawnEntity({
      type: 'ship', team: 2, pos: { x: 100 + round * 4, z: 100 }, vel: { x: 30, z: 0 }, hull: 200, hullMax: 200,
    });
    h.state.simTime += 3; // past the re-arm window
    tick(h.inst, h.state, 0.1);
    snaps = h.bus.find(PL68_SNAPPED_EVENT).length;
    if (snaps >= 3) break;
  }
  assert.equal(snaps, 3, 'three snaps land');
  assert.equal(jaw.data.jawArmed, false, 'springs spent after the third');
  assert.ok(h.bus.find('combat:hullImpact').length >= 1, 'crush damage routes through the hull-impact seam');
  h.inst.destroy();
});

test('PL-68: slow or friendly bodies never trip the jaw', () => {
  const h = boot(pl68Leftovers, { run: swarmRun() });
  const maw = h.helpers.spawnEntity({
    type: 'ship', team: 2, pos: { x: 0, z: 0 }, data: { defId: 'iron-maw' },
  });
  h.bus.emit('entity:killed', { id: maw.id });
  const jaw = h.state.entityList.find((e) => e.data && e.data.pl68IronMawJaw);
  h.helpers.spawnEntity({
    type: 'ship', team: 2, pos: { x: 2, z: 0 }, vel: { x: 2, z: 0 }, // too slow
  });
  tick(h.inst, h.state, 0.2);
  assert.equal(h.bus.find(PL68_SNAPPED_EVENT).length, 0, 'slow bodies pass');
  h.inst.destroy();
});

test('PL-68: live Iron Maw identity stamps spawn the jaw and route a real damage packet', () => {
  for (const data of [{ capitalBodyId: 'iron_maw' }, { capitalBossEncounterId: 'capital_boss_hulk' }]) {
    const h = boot(pl68Leftovers, { run: swarmRun() });
    const routed = [];
    h.helpers.routeCombatDamage = (req) => { routed.push(req); return { ok: true }; };
    const maw = h.helpers.spawnEntity({ type: 'ship', team: 2, pos: { x: 40, z: -20 }, data });
    h.bus.emit('entity:killed', { id: maw.id });
    const jaw = h.state.entityList.find((e) => e.data && e.data.pl68IronMawJaw);
    assert.ok(jaw, `jaw spawns for ${Object.keys(data)[0]}`);
    const enemy = h.helpers.spawnEntity({
      type: 'ship', team: 2, pos: { x: 45, z: -20 }, vel: { x: 25, z: 0 }, hull: 200, hullMax: 200,
    });
    tick(h.inst, h.state, 0.1);
    assert.equal(routed.length, 1, 'routes damage through helpers.routeCombatDamage');
    assert.equal(routed[0].attackerId, jaw.id);
    assert.equal(routed[0].targetId, enemy.id);
    assert.equal(routed[0].packet?.channels?.kinetic, 85);
    assert.equal(routed[0].origin?.kind, 'collision');
    assert.ok(h.bus.find('audio:cue').length >= 1, 'live audio:cue emitted');
    h.inst.destroy();
  }
});

// ─── PL-70 Had enough ───
test('PL-70: the last wounded small hull flees, escapes through the gate, and the wave is not stuck', () => {
  const h = boot(pl70HadEnough, { run: swarmRun() });
  const last = h.helpers.spawnEntity({
    type: 'ship', team: 2, mass: 30, hull: 20, hullMax: 60,
    pos: { x: h.hall.at.x, z: h.hall.at.z - 100 }, vel: { x: 0, z: 0 },
  });
  tick(h.inst, h.state, 0.5);
  assert.equal(last.data.pl70Fleeing, true, 'it breaks off');
  assert.ok(last.vel.z < 0, 'steered toward the north gate');
  // March it to the gate — the plant steers velocity; in the live sim physics integrates the
  // position, so the bare harness integrates it the same way here.
  for (let i = 0; i < 40 && last.alive !== false; i++) {
    for (let step = 0; step < 30; step++) {
      last.pos.x += last.vel.x / 60;
      last.pos.z += last.vel.z / 60;
    }
    tick(h.inst, h.state, 0.5);
  }
  const escaped = h.bus.find(PL70_ESCAPED_EVENT);
  assert.equal(escaped.length, 1, 'it escaped through the gate');
  assert.equal(last.alive, false, 'retired cleanly — wave-clear accounting can complete');
  assert.ok(h.bus.find('entity:retired').some((e) => e.payload.cause === 'plants:pl70:escaped'));
  const survivor = h.state.run.telemetry.pl70ScarfSurvivor;
  assert.ok(survivor && survivor.scarf === true, 'scarf ledger stored on the run');
  assert.ok(['Patch', 'Soot', 'Tins', 'Brim', 'Rivet'].includes(survivor.name), 'deterministic name pool');
  assert.equal(survivor.escapedWave, 2);
  h.inst.destroy();
});

test('PL-70: the scarf survivor returns on the next boss wave wearing the scarf', () => {
  const run = swarmRun(5);
  run.telemetry.pl70ScarfSurvivor = { name: 'Soot', scarf: true, escapedWave: 2 };
  const h = boot(pl70HadEnough, { run });
  tick(h.inst, h.state, 0.2);
  const scarf = h.state.entityList.find((e) => e.data && e.data.pl70Scarf === true);
  assert.ok(scarf, 'it is back');
  assert.equal(scarf.data.displayName, 'Soot');
  assert.deepEqual(scarf.pos, { x: h.hall.at.x, z: h.hall.at.z - 400 });
  assert.equal(h.bus.find(PL70_RETURNED_EVENT).length, 1);
  assert.ok(h.bus.find('toast').some((e) => /Soot is back\. Wearing a scarf\./.test(e.payload.text)));
  h.inst.destroy();
});

test('PL-70: healthy or heavy last hostiles never break', () => {
  const h = boot(pl70HadEnough, { run: swarmRun() });
  h.helpers.spawnEntity({
    type: 'ship', team: 2, mass: 30, hull: 55, hullMax: 60, pos: { x: 0, z: -100 }, vel: { x: 0, z: 0 },
  });
  tick(h.inst, h.state, 0.5);
  assert.equal(h.bus.find(PL70_ESCAPED_EVENT).length, 0, 'a healthy hull fights on');
  assert.equal(h.state.entityList.find((e) => e.team === 2).data.pl70Fleeing, undefined);
  h.inst.destroy();
});

// ─── PL-07 Witness ───
// The real heat owner raises and publishes, so the plant reads the packet the game sends.
function commitCrime(h) {
  const law = Object.assign(Object.create(heat), { state: h.state, bus: h.bus, _lastEmit: -1e9 });
  h.state.player.heat = 0;
  law._raise(0.2, 'unprovoked hit');
}
test('PL-07: the bus witnesses, the window runs, and an unstopped report settles as a fine at the dock', () => {
  const h = boot(pl07Witness, { sectorId: 'sector_ceres_belt' });
  const busEntity = h.helpers.spawnEntity({
    type: 'ship', pos: { x: 300, z: 0 }, data: { transitBus: true, name: "Late Benny's bus" },
  });
  commitCrime(h);
  assert.equal(h.bus.find(PL07_WITNESSED_EVENT).length, 1, 'the bus witnessed it');
  tick(h.inst, h.state, 19);
  assert.equal(h.bus.find(PL07_REPORTED_EVENT).length, 1, 'unstopped, Benny calls it in');
  assert.ok(h.bus.find('comms:popup').some((e) => /Saw that from the lane — dock knows\./.test(e.payload.text)), 'the exact line');
  assert.equal(h.state.world.pl07PendingFine, 140, 'pending fine recorded, bounded');
  // It settles at the next dock through the economy seam — never a direct wallet write.
  h.bus.emit('dock:docked', { stationId: 'station_x' });
  assert.equal(h.state.world.pl07PendingFine, 0);
  const charges = h.bus.find('economy:chargeCredits');
  assert.equal(charges.length, 1);
  assert.equal(charges[0].payload.amount, 140);
  assert.equal(charges[0].payload.reason, 'witness_fine');
  h.inst.destroy();
});

test('PL-07: holding the bus on the Line inside the window stops the report', () => {
  const h = boot(pl07Witness, { sectorId: 'sector_ceres_belt' });
  const busEntity = h.helpers.spawnEntity({
    type: 'ship', pos: { x: 300, z: 0 }, data: { transitBus: true },
  });
  commitCrime(h);
  assert.equal(h.bus.find(PL07_WITNESSED_EVENT).length, 1);
  // Player puts the bus on their Massline before the window lapses.
  h.state.combat.attachments.byId = { att1: { ownerId: 1, targetId: busEntity.id } };
  tick(h.inst, h.state, 1);
  assert.equal(h.bus.find(PL07_STOPPED_EVENT).length, 1, 'held — the report never leaves');
  tick(h.inst, h.state, 20);
  assert.equal(h.bus.find(PL07_REPORTED_EVENT).length, 0);
  assert.equal(h.state.world.pl07PendingFine, undefined);
  h.inst.destroy();
});

test('PL-07: an open report does not follow the pilot into another game', () => {
  for (const door of ['New Game', 'a load']) {
    const h = boot(pl07Witness, { sectorId: 'sector_ceres_belt' });
    h.helpers.spawnEntity({ type: 'ship', pos: { x: 300, z: 0 }, data: { transitBus: true } });
    commitCrime(h);
    assert.equal(h.bus.find(PL07_WITNESSED_EVENT).length, 1);
    startOver(h.inst, { state: h.state, bus: h.bus, helpers: h.helpers, registry: { get: () => null } });
    tick(h.inst, h.state, 19);
    assert.equal(h.bus.find(PL07_REPORTED_EVENT).length, 0, door);
    h.inst.destroy();
  }
});

test('PL-07: no bus in range means no witness', () => {
  const h = boot(pl07Witness, { sectorId: 'sector_ceres_belt' });
  commitCrime(h);
  assert.equal(h.bus.find(PL07_WITNESSED_EVENT).length, 0);
  h.inst.destroy();
});

// ─── PL-09 The recovery tug ───
function fakeNpcJobs(state) {
  return {
    granted: [],
    released: [],
    requestTowAssist(workerId, targetId, destPos, opts) {
      this.granted.push({ workerId, targetId, destPos, opts });
      return { granted: true, jobId: `job:wreck-rec-${workerId}`, claimId: `claim-${workerId}`, targetId, feeCr: 0 };
    },
    releaseControl(jobId, claimId) { this.released.push({ jobId, claimId }); },
    towAssistState(jobId) {
      return this.granted.length && !this.released.length ? { phase: 'approach', targetId: 0 } : null;
    },
  };
}

test('PL-09: an aged lane wreck dispatches a real leased tug — numeric ids, never a string-id mint', () => {
  const npc = fakeNpcJobs();
  const h = boot(pl09RecoveryTug, {
    sectorId: 'sector_ceres_belt',
    registryGet: (name) => (name === 'npcJobsRuntime' ? npc : null),
  });
  const wreck = h.helpers.spawnEntity({
    type: 'wreck', pos: { x: 500, z: 500 }, data: { wreck: true, killedAtS: -20 },
  });
  const worker = h.helpers.spawnEntity({
    type: 'ship', team: 0, pos: { x: 700, z: 500 }, data: {},
  });
  tick(h.inst, h.state, 2.5);
  assert.equal(npc.granted.length, 1, 'one lease requested through npcJobsRuntime');
  assert.equal(typeof npc.granted[0].workerId, 'number', 'numeric entity id, never a bare string');
  assert.equal(npc.granted[0].targetId, wreck.id);
  assert.equal(h.bus.find(PL09_DISPATCHED_EVENT).length, 1);
  h.inst.destroy();
});

test('PL-09: the tug leaves landmarks and booked ships alone, and gives each wreck one try', () => {
  const npc = fakeNpcJobs();
  const h = boot(pl09RecoveryTug, {
    sectorId: 'sector_ceres_belt',
    registryGet: (name) => (name === 'npcJobsRuntime' ? npc : null),
  });
  h.helpers.spawnEntity({
    type: 'wreck', pos: { x: 500, z: 500 }, data: { placeId: 'place_dead_hulk', worldOneOff: true },
  });
  const booked = h.helpers.spawnEntity({
    type: 'ship', team: 0, pos: { x: 600, z: 500 }, data: { ceresActivityJobOwned: true },
  });
  tick(h.inst, h.state, 2.5);
  assert.equal(npc.granted.length, 0, 'a wreck the map placed is not towed away');
  const loose = h.helpers.spawnEntity({
    type: 'wreck', pos: { x: 520, z: 500 }, data: { wreck: true, killedAtS: -20 },
  });
  tick(h.inst, h.state, 2.5);
  assert.equal(npc.granted.length, 0, 'the booked Ceres hauler is not borrowed');
  booked.data.ceresActivityJobOwned = false;
  tick(h.inst, h.state, 2.5);
  assert.deepEqual(npc.granted.map((g) => g.targetId), [loose.id]);
  // The tow ends by itself: delivered, or out of time.
  npc.towAssistState = () => null;
  tick(h.inst, h.state, 10);
  assert.equal(npc.granted.length, 1, 'the same wreck is not towed again');
  h.inst.destroy();
});

test('PL-09: claiming the wreck first beats the tug and sends it home cleanly', () => {
  const npc = fakeNpcJobs();
  const h = boot(pl09RecoveryTug, {
    sectorId: 'sector_ceres_belt',
    registryGet: (name) => (name === 'npcJobsRuntime' ? npc : null),
  });
  const wreck = h.helpers.spawnEntity({
    type: 'wreck', pos: { x: 500, z: 500 }, data: { wreck: true, killedAtS: -20 },
  });
  h.helpers.spawnEntity({ type: 'ship', team: 0, pos: { x: 700, z: 500 }, data: {} });
  tick(h.inst, h.state, 2.5);
  assert.equal(h.bus.find(PL09_DISPATCHED_EVENT).length, 1);
  // Player latches the wreck before the tug arrives.
  h.state.combat.attachments.byId = { att9: { ownerId: 1, targetId: wreck.id } };
  tick(h.inst, h.state, 0.2);
  assert.equal(h.bus.find(PL09_BEAT_EVENT).length, 1, 'beatTug fired — feeds Static PL-111');
  assert.equal(npc.released.length, 1, 'the lease is released — the tug goes home');
  h.inst.destroy();
});

test('PL-09: cutting the tow line drops the wreck free and the tug retreats', () => {
  const npc = fakeNpcJobs();
  const h = boot(pl09RecoveryTug, {
    sectorId: 'sector_ceres_belt',
    registryGet: (name) => (name === 'npcJobsRuntime' ? npc : null),
  });
  const wreck = h.helpers.spawnEntity({
    type: 'wreck', pos: { x: 500, z: 500 }, data: { wreck: true, killedAtS: -20 },
  });
  const worker = h.helpers.spawnEntity({ type: 'ship', team: 0, pos: { x: 700, z: 500 }, data: {} });
  tick(h.inst, h.state, 2.5);
  h.bus.emit('tether:cut', { ownerId: worker.id, targetId: wreck.id });
  assert.equal(h.bus.find(PL09_CUT_EVENT).length, 1, 'lineCut fired — feeds Static PL-185');
  assert.equal(npc.released.length, 1, 'the tug retreats to dock');
  h.inst.destroy();
});

test('PL-09: fresh wrecks and swarm runs never dispatch', () => {
  const npc = fakeNpcJobs();
  const h = boot(pl09RecoveryTug, {
    sectorId: 'sector_ceres_belt',
    registryGet: (name) => (name === 'npcJobsRuntime' ? npc : null),
  });
  h.helpers.spawnEntity({ type: 'wreck', pos: { x: 500, z: 500 }, data: { wreck: true, killedAtS: 0 } });
  h.helpers.spawnEntity({ type: 'ship', team: 0, pos: { x: 700, z: 500 }, data: {} });
  tick(h.inst, h.state, 3);
  assert.equal(npc.granted.length, 0, 'a fresh wreck is nobody’s business yet');
  h.inst.destroy();

  const npc2 = fakeNpcJobs();
  const h2 = boot(pl09RecoveryTug, {
    sectorId: 'sector_ceres_belt',
    run: { kind: 'survival', ruleset: 'swarm', phase: 'active' },
    registryGet: (name) => (name === 'npcJobsRuntime' ? npc2 : null),
  });
  h2.helpers.spawnEntity({ type: 'wreck', pos: { x: 500, z: 500 }, data: { wreck: true, killedAtS: -30 } });
  h2.helpers.spawnEntity({ type: 'ship', team: 0, pos: { x: 700, z: 500 }, data: {} });
  tick(h2.inst, h2.state, 3);
  assert.equal(npc2.granted.length, 0, 'swarm lanes have no recovery service');
  h2.inst.destroy();
});

// ─── Static radio hooks PL-111 / PL-185 ───
test('PL-111 and PL-185 map to the exact Static lines through the bandRadio seam', async () => {
  assert.deepEqual(deriveBandEventKeys('plants:pl111:beatTug', {}), ['player.beat_tug']);
  assert.deepEqual(deriveBandEventKeys('plants:pl185:lineCut', {}), ['player.line_cut']);
  const flavor = (await import('node:fs')).readFileSync(
    new URL('../src/data/flavor/040-band.js', import.meta.url), 'utf8');
  assert.ok(flavor.includes("eventKey: 'player.beat_tug', text: 'Today, the tug came second.'"),
    'exact PL-111 line authored');
  assert.ok(flavor.includes("eventKey: 'player.line_cut', text: 'A line was cut out there. Neat work.'"),
    'exact PL-185 line authored');
});
