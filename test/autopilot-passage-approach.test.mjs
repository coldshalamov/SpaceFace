import test from 'node:test';
import assert from 'node:assert/strict';
import { createSimulation, SIM_DT } from '../src/core/sim.js';
import { flightKeyDownDescriptor, flightKeyUpDescriptor } from '../src/core/inputCapture.js';
import { physics } from '../src/core/physics.js';
import { spawn47aScenarioCast } from '../src/data/scenarios/47aLiveScene.js';
import { save } from '../src/save/saveSystem.js';
import { computeAutopilotGuidance, flightV3 } from '../src/systems/flightV3.js';
import { input } from '../src/systems/input.js';
import { makeShipEntitySpec } from '../src/systems/ships.js';
import { insertAsteroidFieldRock, physicalBodyCollisionRadius } from '../src/world/asteroidField.js';

const sector = 'sector_helios_prime';
function armTransfer(state, target) {
  state.nav.executor = { engaged: true, legIndex: 0, armedLegIndex: 0, legs: [{ target: { ...target } }] };
  state.nav.autopilot = { active: true, target, targetEntityId: null, status: 'armed', arrivalRadius: 120 };
  // Helios discoveries can put a local object on the HUD during an engaged leg.
  state.nav.waypoint = { pos: { x: 1040, z: -304 } };
}

function belt() {
  const player = { id: 1, type: 'ship', pos: { x: 0, z: 0 }, vel: { x: 175, z: 0 }, radius: 14 };
  const state = { simTime: 8, nav: {}, world: { currentSectorId: sector },
    entities: new Map([[1, player]]), entityList: [player], playerId: 1 };
  armTransfer(state, { x: 1500, z: 0 });
  const rock = insertAsteroidFieldRock(state, { homeSectorId: sector, radius: 32,
    pos: { x: 340, z: 95 }, vel: { x: 0, z: -10 }, lastExactT: 0 });
  const read = () => computeAutopilotGuidance(state, player, state.nav.autopilot.target, 1500, 120,
    state.nav.autopilot, { combatSpeed: 195, strafeAccel: 68 });
  return { state, rock, read };
}

test('a gate burn sees a drifting dormant rock before contact, without mutating or promoting it', () => {
  const { state, rock, read } = belt();
  const before = structuredClone(rock);
  const version = state.world.asteroidField.version;
  const course = read();
  assert.equal(course.avoiding, true);
  assert.ok(course.x > 0 && Math.abs(course.z) > 0.1 && course.courseSpeed > 0);
  assert.deepEqual(read(), course, 'the same physical situation keeps the same passing side');
  assert.equal(state.world.asteroidField.version, version);
  assert.deepEqual(rock, before);
  assert.equal(state.entities.size, 1);
  assert.deepEqual(state.nav.waypoint.pos, { x: 1040, z: -304 });
});

test('only the armed destination and the current sector authorize a transfer detour', () => {
  for (const change of [
    ({ state }) => { state.world.currentSectorId = 'sector_ceres_belt'; },
    ({ state }) => { state.nav.executor.engaged = false; },
    ({ state }) => { state.nav.executor.armedLegIndex = 1; },
    ({ state }) => { state.nav.autopilot.brakeSettled = true; },
    ({ state }) => { state.nav.autopilot._steerRoundTicks = 4; },
    ({ state }) => { state.nav.autopilot.target = { x: 1499, z: 0 }; },
    ({ rock }) => { rock.collides = false; },
    ({ rock }) => { rock.liveEntityId = 58; },
    ({ rock }) => { rock.alive = false; },
  ]) {
    const h = belt();
    change(h);
    const course = h.read();
    assert.equal(course.avoiding, false);
    assert.equal(course.courseSpeed, undefined);
  }
});

test('an incoming ship takes priority over a previous choice of passing side', () => {
  const h = belt();
  h.state.nav.autopilot._avoidanceSide = 1;
  const cutter = { id: 31, type: 'ship', alive: true, collides: true, radius: 20,
    pos: { x: 380, z: 145 }, vel: { x: -80, z: -60 } };
  h.state.entityList.push(cutter);
  h.state.entities.set(cutter.id, cutter);
  assert.ok(h.read().z < 0, 'pass below both the drifting rock and crossing pilot');
});

async function launch(t) {
  const sim = createSimulation({ seed: 543, systems: [input, flightV3, physics] });
  t.after(() => sim.dispose());
  const { state } = sim;
  state.mode = 'flight';
  state.world.currentSectorId = sector;
  state.settings.gameplay.physicsBackend = 'rapier-dynamic';
  const player = sim.spawn(makeShipEntitySpec('ship_kestrel', {
    isPlayer: true, player: state.player, pos: { x: 0, z: 0 }, rot: 0,
  }));
  state.playerId = player.id;
  armTransfer(state, { x: 1500, z: 0 });
  const rock = insertAsteroidFieldRock(state, { homeSectorId: sector, radius: 39, pos: { x: 315, z: 0 } });
  const wreck = sim.spawn({ type: 'wreck', radius: 24, pos: { x: 520, z: 80 }, collides: true,
    physicsBody: { dynamic: false, radius: 24, material: 'prop' } });
  assert.equal(await sim.registry.get('physics').prepareBackend(state, { reset: true }), true);
  return { sim, state, player, rock, wreck };
}

test('the starter ship threads a dormant belt and live wreck, then brakes for the gate', async t => {
  const { sim, state, player, rock, wreck } = await launch(t);
  const hits = [];
  sim.bus.on('physics:impact', e => { if (e.aId === player.id || e.bId === player.id) hits.push(state.tick); });
  let clearance = Infinity;
  let avoided = false;
  for (let tick = 0; tick < 1100 && state.nav.autopilot.active; tick++) {
    sim.step(SIM_DT);
    avoided ||= state.nav.autopilot.status === 'avoiding';
    for (const o of [rock, wreck]) {
      const d = Math.hypot(player.pos.x - o.pos.x, player.pos.z - o.pos.z);
      clearance = Math.min(clearance, d - player.radius - physicalBodyCollisionRadius(o));
    }
  }
  assert.ok(avoided);
  assert.equal(state.nav.autopilot.status, 'arrived');
  assert.ok(Math.hypot(1500 - player.pos.x, player.pos.z) <= 122);
  assert.deepEqual(hits, []);
  assert.ok(clearance > 5, 'minimum physical gap ' + clearance);
  assert.equal(rock.liveEntityId, null);
});

test('manual thrust still takes the helm during a transfer dodge', async t => {
  const { sim, state } = await launch(t);
  for (let tick = 0; tick < 110 && state.nav.autopilot.status !== 'avoiding'; tick++) sim.step(SIM_DT);
  assert.equal(state.nav.autopilot.status, 'avoiding');
  const writer = Object.assign(Object.create(save), { state, bus: sim.bus });
  const saved = writer._serializeNav().autopilot;
  assert.equal(saved.active, true);
  assert.deepEqual(saved.target, state.nav.autopilot.target);
  assert.equal(saved.status, 'avoiding', 'thruster commands must not turn into a moving-ship replot');
  assert.equal('_avoidanceSide' in saved, false);
  assert.equal('courseSpeed' in saved, false);
  const keys = sim.registry.get('input');
  keys.ingestLaneDomEvent(flightKeyDownDescriptor(state, { code: 'KeyW' }));
  sim.step(SIM_DT);
  assert.equal(state.nav.autopilot.status, 'manual');
  keys.ingestLaneDomEvent(flightKeyUpDescriptor({ code: 'KeyW' }));
  sim.runTicks(5);
  assert.equal(state.nav.autopilot.active, false);
});

test('the passive Bourse carrier remains physically present and the starter flies around it', async t => {
  const sim = createSimulation({ seed: 543, systems: [input, flightV3, physics] });
  t.after(() => sim.dispose());
  const { state } = sim;
  state.mode = 'flight';
  state.world.currentSectorId = sector;
  state.settings.gameplay.physicsBackend = 'rapier-dynamic';
  const player = sim.spawn(makeShipEntitySpec('ship_kestrel', {
    isPlayer: true, player: state.player, pos: { x: 810, z: 220 }, rot: Math.PI,
  }));
  state.playerId = player.id;
  const { carrier } = spawn47aScenarioCast({ state, spawn: spec => sim.spawn(spec), liveColdStartSafe: true });
  assert.equal(carrier.collides, false);
  armTransfer(state, { x: -780, z: 220 });
  const backend = sim.registry.get('physics');
  assert.equal(await backend.prepareBackend(state, { reset: true }), true);
  assert.ok(backend._sg02.records.get(carrier.id)?.colliders.length);
  let gap = Infinity;
  for (let i = 0; i < 600 && player.pos.x > carrier.pos.x - 160; i++) {
    sim.step(SIM_DT);
    const d = Math.hypot(player.pos.x - carrier.pos.x, player.pos.z - carrier.pos.z);
    gap = Math.min(gap, d - carrier.radius - player.radius);
  }
  assert.ok(player.pos.x <= carrier.pos.x - 160, 'clear the stern without getting pinned');
  assert.ok(gap > 5, 'minimum physical gap ' + gap);
  assert.equal(carrier.collides, false);
});
