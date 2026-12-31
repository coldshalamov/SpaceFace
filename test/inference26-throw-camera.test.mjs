// A thrown body is the camera's until .4 s after it lands. The chase camera's own framing holds the shot,
// for a wreck and for an enemy, in Swarm and in Adventure; the director takes no pair shot of its own.
import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';

import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { CAMERA_FRAMING_CONFIG } from '../src/data/cameraFraming.js';
import { createChaseCamera } from '../src/render/camera.js';
import { CameraDirectorMode } from '../src/render/cameraDirector.js';

const DT = 1 / 60;
const ENEMY = { type: 'ship', team: 1, hull: 100, data: { ai: { huntPlayer: true } } };
const WRECK = { type: 'wreck', team: 0, hull: 1, data: {} };

/** A ship at 120 with a body of 30 t on 80 of Rope beside it, a second into the tow. */
function towing({ swarm = false, body = ENEMY } = {}) {
  const state = createGameState(4242);
  const bodies = [];
  const add = (id, x, more) => {
    const entity = { id, alive: true, hullMax: 100, radius: 8, mass: 30, rot: 0, flags: {},
      pos: { x, z: 0 }, prevPos: { x, z: 0 }, vel: { x: 0, z: 120 }, ...more };
    state.entities.set(id, entity);
    state.entityList.push(entity);
    bodies.push(entity);
    return entity;
  };
  const player = add(1, 0, { type: 'ship', team: 0, hull: 100, maxSpeed: 195, data: {} });
  const load = add(2, 80, body);
  Object.assign(state, { mode: 'flight', playerId: 1, render: {}, input: { moveX: 0, moveZ: 0, actions: {} },
    run: swarm ? { kind: 'survival', ruleset: 'swarm', wave: 2, phase: 'active' } : { kind: 'adventure', phase: 'active' } });
  Object.assign(state.settings.video, { fov: 50, motionReduce: false });
  state.player.tether = { active: true, targetId: 2, restLength: 80 };
  const bus = createBus();
  const camera = createChaseCamera(state, { innerWidth: 1280, innerHeight: 720 }, null, bus);
  /** One picture: is the throw its shot, and are both bodies on the glass? */
  const picture = () => {
    for (const entity of bodies) for (const axis of ['x', 'z']) {
      entity.prevPos[axis] = entity.pos[axis];
      entity.pos[axis] += entity.vel[axis] * DT;
    }
    state.tick++;
    state.simTime += DT;
    camera.follow({ gameDt: DT, wallDt: DT, steerDt: DT }, 1);
    camera.obj.updateMatrixWorld(true);
    const seen = [player, load].every(({ pos }) => {
      const at = new THREE.Vector3(pos.x, 0, pos.z).project(camera.obj);
      return Math.abs(at.x) <= 1 && Math.abs(at.y) <= 1;
    });
    const { framing, director } = camera.zoomDiagnostics();
    assert.equal(director.mode, CameraDirectorMode.FOLLOW);
    return { seen, tail: framing.throwTailActive };
  };
  for (let i = 0; i < 60; i++) assert.ok(picture().seen, 'on the Rope both are in the picture');
  const letGo = () => {
    state.player.tether = { active: false, targetId: null, restLength: 0 };
    Object.assign(load.vel, { x: 200, z: 160 });
    bus.emit('tether:released', { targetId: 2, targetGeneration: null });
  };
  return { state, bus, player, load, picture, letGo };
}

test('let go, ship and load stay in the picture until .4 s after the hit', () => {
  for (const swarm of [false, true]) for (const body of [ENEMY, WRECK]) {
    const { bus, load, picture, letGo } = towing({ swarm, body });
    letGo();
    let held = 0;
    for (let i = 0; i < 60; i++) {
      if (i === 24) {
        bus.emit('combat:damage', { impactorId: 2, targetId: 3 });
        Object.assign(load.vel, { x: 10, z: 100 });
      }
      const { seen, tail } = picture();
      if (tail) assert.ok(seen, `${swarm ? 'Swarm' : 'Adventure'}, ${body.type}, frame ${i}: both are in the picture`);
      if (i >= 24 && tail) held++;
    }
    assert.ok(Math.abs(held * DT - 0.4) <= 2 * DT, `held ${(held * DT).toFixed(2)} s after the hit`);
  }
});

test('the shot belongs to the body let go: its own hit ends it, a knock from the pilot or another crash does not', () => {
  const { bus, picture, letGo } = towing();
  letGo();
  picture();
  for (const [impactorId, targetId] of [[2, 1], [1, 2], [7, 8]]) bus.emit('combat:damage', { impactorId, targetId });
  for (let i = 0; i < 30; i++) assert.ok(picture().tail);
  // Something may as well strike it as the other way round.
  bus.emit('combat:damage', { impactorId: 7, targetId: 2 });
  let held = 0;
  while (picture().tail) held++;
  assert.ok(Math.abs(held * DT - CAMERA_FRAMING_CONFIG.throwFraming.hitHoldS) <= 2 * DT);
});

test('a body that is gone the moment it lands leaves its place in the picture for the same .4 s', () => {
  const { state, bus, load, picture, letGo } = towing();
  letGo();
  for (let i = 0; i < 12; i++) picture();
  bus.emit('combat:damage', { impactorId: 2, targetId: 3 });
  state.entities.delete(2);
  load.vel = { x: 0, z: 0 };
  let held = 0;
  for (; ; held++) {
    const { seen, tail } = picture();
    if (!tail) break;
    assert.ok(seen, `frame ${held}`);
  }
  assert.ok(Math.abs(held * DT - 0.4) <= 2 * DT);
});

test('caught again it is a load on the Rope, not a throw', () => {
  const { state, picture, letGo } = towing();
  letGo();
  assert.ok(picture().tail);
  state.player.tether = { active: true, targetId: 2, restLength: 80 };
  assert.equal(picture().tail, false);
});
