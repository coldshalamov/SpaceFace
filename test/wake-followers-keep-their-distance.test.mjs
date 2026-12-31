// Two strangers follow you about: a rookie who copies your wake, and an unmarked hull that paces you
// "never closing". At full throttle they flew into a parked ship at 165 WU/s and carried it off.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createBus } from '../src/core/eventBus.js';
import { resolvePropulsionProfile } from '../src/core/flight/propulsionCatalog.js';
import { shadowPilotPlant, SHADOW_PILOT_TUNING } from '../src/systems/plants/shadowPilotPlant.js';
import { measuringHullPlant, MEASURING_HULL_TUNING } from '../src/systems/plants/measuringHullPlant.js';

const TICK = 1 / 60;
const FOLLOWERS = [
  { name: 'the rookie', plant: shadowPilotPlant, plId: SHADOW_PILOT_TUNING.plId, offset: SHADOW_PILOT_TUNING.wakeOffsetWu },
  { name: 'the measuring hull', plant: measuringHullPlant, plId: MEASURING_HULL_TUNING.plId, offset: MEASURING_HULL_TUNING.paceOffsetWu },
];

// Seeds are tried until the stranger turns up. His ship then answers its helm with its own thrust.
function meet({ plant, plId }) {
  for (let seed = 1; seed < 200; seed += 1) {
    const entities = new Map();
    const pilot = { id: 'p1', type: 'ship', alive: true, isPlayer: true, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, rot: 0, radius: 14, data: {} };
    entities.set(pilot.id, pilot);
    const state = { mode: 'flight', simTime: 300, tick: 0, playerId: pilot.id, entities, entityList: [pilot],
      entityIndex: { stations: [] }, world: { currentSectorId: 's1' }, meta: { seed } };
    const bus = createBus();
    let ship = null;
    plant.init({ state, bus, helpers: {
      spawnEntity(spec) {
        ship = { id: 'stranger', alive: true, ...spec, pos: { ...spec.pos }, vel: { x: 0, z: 0 }, rot: 0, data: { ...spec.data } };
        entities.set(ship.id, ship);
        return ship;
      },
      removeEntity(id) { entities.delete(id); },
    } });
    bus.emit('sector:enter', { sectorId: 's1' });
    if (ship?.data.plants?.[plId]) return { state, bus, pilot, ship, plant };
    plant.destroy();
  }
  throw new Error(`${plId} never turned up`);
}

function fly({ state, pilot, ship, plant }, seconds, watch = () => {}) {
  const engine = resolvePropulsionProfile(ship, state);
  for (let i = 0; i < Math.round(seconds * 60); i += 1) {
    state.simTime += TICK;
    state.tick += 1;
    if (state.tick % 10 === 0) plant.update(TICK * 10);
    const helm = ship.data.intent;
    if (helm) {
      const turn = Math.atan2(Math.sin(helm.aimAngle - ship.rot), Math.cos(helm.aimAngle - ship.rot));
      ship.rot += Math.max(-3 * TICK, Math.min(3 * TICK, turn));
      const c = Math.cos(ship.rot), s = Math.sin(ship.rot);
      const ahead = helm.moveZ * (helm.moveZ < 0 ? engine.reverseAccel : engine.mainAccel);
      const right = helm.moveX * engine.strafeAccel;
      ship.vel.x += (c * ahead - s * right) * TICK;
      ship.vel.z += (s * ahead + c * right) * TICK;
    }
    for (const body of [pilot, ship]) { body.pos.x += body.vel.x * TICK; body.pos.z += body.vel.z * TICK; }
    watch(Math.hypot(ship.pos.x - pilot.pos.x, ship.pos.z - pilot.pos.z));
  }
}

for (const follower of FOLLOWERS) {
  test(`${follower.name} keeps clear of a pilot who parks, flies off and stops dead`, () => {
    const scene = meet(follower);
    let nearest = Infinity, gap = 0;
    const watch = (d) => { nearest = Math.min(nearest, d); gap = d; };
    fly(scene, 25, watch);
    assert.ok(Math.abs(gap - follower.offset) < 15, `beside a parked pilot it settles at its distance (${gap.toFixed(0)})`);
    scene.pilot.vel.x = -70; // straight at the follower
    fly(scene, 20, watch);
    assert.ok(gap < follower.offset + 60, `it falls in behind and stays there (${gap.toFixed(0)})`);
    scene.pilot.vel.x = 0;
    fly(scene, 15, watch);
    assert.ok(nearest > 40, `it never comes within ramming distance (${nearest.toFixed(0)})`);
    scene.plant.destroy();
  });
}

for (const follower of FOLLOWERS) {
  test(`${follower.name} is not taken off your Line when his part is over`, () => {
    const scene = meet(follower);
    fly(scene, 5);
    scene.state.combat = { attachments: { byId: { line: { ownerId: 'p1', targetId: 'stranger' } } } };
    if (scene.plant === shadowPilotPlant) scene.bus.emit('dock:range', { inRange: true, stationId: 'st' });
    else scene.plant._loseThem(scene.plant._memory.get('enc'), scene.state.simTime, 'broke_off');
    fly(scene, 5);
    assert.ok(scene.state.entities.has('stranger'), 'on the Line he stays');
    scene.state.combat.attachments.byId = {};
    fly(scene, 2);
    assert.equal(scene.state.entities.has('stranger'), false, 'let go, he leaves');
    scene.plant.destroy();
  });
}

test('a stranger whose time runs out stays while your Line has him', () => {
  const scene = meet(FOLLOWERS[1]);
  scene.state.combat = { attachments: { byId: { line: { ownerId: 'p1', targetId: 'stranger' } } } };
  scene.state.simTime += MEASURING_HULL_TUNING.strangerTtlS;
  fly(scene, 3);
  assert.ok(scene.state.entities.has('stranger'));
  scene.state.combat.attachments.byId = {};
  fly(scene, 2);
  assert.equal(scene.state.entities.has('stranger'), false);
  scene.plant.destroy();
});

test('the rookie you leave behind brakes instead of flying on for good', () => {
  const scene = meet(FOLLOWERS[0]);
  fly(scene, 5);
  scene.pilot.vel.x = 100;
  fly(scene, 0.5);
  assert.ok(scene.ship.data.intent.moveZ > 0, 'he is under way');
  scene.pilot.pos.x += 5000;
  fly(scene, 1);
  assert.equal(scene.ship.data.intent.brake, true);
  assert.equal(scene.ship.data.intent.moveZ, 0);
  scene.plant.destroy();
});

test('when a ship opens fire on you the rookie hides on your far side, and a rock is no threat', () => {
  const scene = meet(FOLLOWERS[0]);
  fly(scene, 15);
  const shooter = { id: 'gun', type: 'ship', alive: true, pos: { x: -400, z: 0 }, vel: { x: 0, z: 0 }, data: {} };
  const rock = { id: 'rock', type: 'asteroid', alive: true, pos: { x: 300, z: 0 }, vel: { x: 0, z: 0 }, data: {} };
  scene.state.entities.set(shooter.id, shooter).set(rock.id, rock);
  assert.ok(scene.ship.pos.x < -60, 'he starts between you and the gun');
  scene.bus.emit('combat:damage', { targetId: 'rock', attackerId: 'p1' });
  fly(scene, 4);
  assert.ok(scene.ship.pos.x < -60, 'shooting a rock scares nobody');
  let nearest = Infinity;
  for (let i = 0; i < 12; i += 1) {
    scene.bus.emit('combat:damage', { targetId: 'p1', attackerId: 'gun' });
    fly(scene, 1, (d) => { nearest = Math.min(nearest, d); });
  }
  assert.ok(scene.ship.pos.x > 60, `you are between him and the gun (${scene.ship.pos.x.toFixed(0)})`);
  assert.ok(nearest > 40, `he went round you, not through you (${nearest.toFixed(0)})`);
  scene.plant.destroy();
});
