// A hull breach tears a live shroud. A shield graze does not. Seed 4242.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createGameState } from '../src/core/gameState.js';
import { cloak, engageEntityCloak } from '../src/systems/cloak.js';

function rig() {
  const state = createGameState(4242);
  state.meta.seed = 4242;
  state.mode = 'flight';
  state.playerId = 1;
  state.simTime = 4;
  const events = [];
  const handlers = new Map();
  const bus = {
    on(type, fn) {
      const list = handlers.get(type) || [];
      list.push(fn);
      handlers.set(type, list);
      return () => {};
    },
    emit(type, payload) {
      events.push({ type, payload });
      for (const fn of handlers.get(type) || []) fn(payload);
    },
  };
  state.massline2 = { cloak: { available: true, active: true, energy: 0.7, radius: 320, baseRadius: 320 } };
  cloak.destroy();
  cloak.init({ state, bus });
  return { state, bus, events };
}

test('seed 4242: a hull strike tears the player shroud and a graze does not', () => {
  const { state, bus, events } = rig();
  bus.emit('combat:damage', { targetId: 1, hullDamage: 0 });
  assert.equal(state.massline2.cloak.active, true);
  assert.equal(events.some((e) => e.type === 'toast'), false);

  bus.emit('combat:damage', { targetId: 9, hullDamage: 12 });
  assert.equal(state.massline2.cloak.active, true);

  bus.emit('combat:damage', { targetId: 1, hullDamage: 6 });
  assert.equal(state.massline2.cloak.active, false);
  const torn = events.filter((e) => e.type === 'toast');
  assert.equal(torn.length, 1);
  assert.equal(torn[0].payload.text, 'Hull breach — the shroud tore');
  assert.equal(events.some((e) => e.type === 'cloak:dropped' && e.payload.reason === 'torn'), true);

  events.length = 0;
  bus.emit('combat:damage', { targetId: 1, hullDamage: 6 });
  assert.equal(events.some((e) => e.type === 'toast'), false);
});

test('seed 4242: a hull strike opens a cloaked ship the player can see again', () => {
  const { state, bus } = rig();
  const raider = { id: 4, alive: true, pos: { x: 80, y: 0, z: 0 }, data: {} };
  state.entities.set(4, raider);
  engageEntityCloak(raider, 320, state.simTime);
  assert.equal(raider.data.cloak.active, true);

  bus.emit('combat:damage', { targetId: 4, hullDamage: 0 });
  assert.equal(raider.data.cloak.active, true);

  bus.emit('combat:damage', { targetId: 4, hullDamage: 3 });
  assert.equal(raider.data.cloak.active, false);
  assert.equal(state.massline2.cloak.active, true);
});

import * as THREE from 'three';
import { createPhaseBlinkPresentation } from '../src/render/phaseBlinkPresentation.js';

test('moving shroud follows the presented hull and tears from the damaging side, leaving the locator', t => {
  const { state, bus } = rig();
  const scene = new THREE.Scene(), mesh = new THREE.Group();
  const hull = new THREE.Mesh(new THREE.BoxGeometry(16,2,6));
  const locator = new THREE.Sprite();
  mesh.userData.hull = hull;
  mesh.add(hull, locator);
  scene.add(mesh);
  const ship = { id: 1, alive: true, pos: { x: 0, z: 0 }, rot: 0, data: {} };
  state.entities.set(1,ship);
  const raider = { id: 4, alive: true, pos: { x: 80, z: 0 }, data: {} };
  state.entities.set(4,raider);
  engageEntityCloak(raider,320,state.simTime);
  const picture = createPhaseBlinkPresentation();
  picture.attach(scene,bus);
  t.after(() => { picture.dispose(); hull.geometry.dispose(); hull.material.dispose(); locator.material.dispose(); });
  picture.sync(state,mesh);
  const rim = scene.getObjectByName('SF_HullFold'), u = rim.material.uniforms;
  const start = u.uFold.value;
  ship.pos.x = 12;
  mesh.position.x = 11;
  state.simTime += .2;
  bus.emit('ship:phaseBlink',{ shipId: 4, from: raider.pos, to: { x: 130, z: 4 }, rot: 0 });
  picture.sync(state,mesh);
  assert.equal(rim.position.x,11);
  assert.ok(u.uFold.value > start);
  const mask = u.uMask.value.image;
  assert.ok(mask.data[64*128+64] > 0);
  assert.equal(mask.data[12*128+64],0);
  assert.ok(!scene.children.some(m => m.visible && m.position.x >= 80));
  bus.emit('combat:damage',{ targetId: 1, hullDamage: 5, pos: { x: 12, z: -3 } });
  picture.sync(state,mesh);
  assert.equal(u.uBreak.value,0);
  assert.ok(u.uOrigin.value.y < -.39);
  state.simTime += .1;
  picture.sync(state,mesh);
  assert.ok(u.uBreak.value > 0);
  assert.ok(mesh.visible && locator.visible && locator.parent === mesh);
});
