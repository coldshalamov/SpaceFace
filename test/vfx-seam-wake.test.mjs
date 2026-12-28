import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createRenderFrameMembrane } from '../src/render/frameCoordinates.js';
import { vfx } from '../src/render/vfx.js';

function rock(id, x) {
  return {
    id, type: 'asteroid', alive: true, pos: { x, z: -500 }, radius: 10, rot: 0,
    data: { seams: [{ localOffset: { x: 1, z: 0 } }] },
  };
}

function setup(rocks) {
  const player = { id: 1, pos: { x: 1000, z: -500 } };
  const state = {
    simTime: 4, playerId: player.id, camera: { focus: { x: 0, z: 0 } },
    world: { frameOrigin: { x: 1000, z: -500 } },
    render: { meshes: new Map() },
    entities: new Map(rocks.map(e => [e.id, e])),
    entityIndex: { __spacefaceEntityIndexV1: true, ready: true, version: 1, asteroids: rocks },
  };
  const owner = Object.assign(Object.create(vfx), {
    state, helpers: { player: () => player }, _scene: new THREE.Scene(),
    _tableVfxDrawWu: 300, _vfxSubsystemLast: {}, _t: 1, _ctmp: new THREE.Color(),
    _frameMembrane: createRenderFrameMembrane().reset(state), _spawnLocalXZ: { x: 0, z: 0 },
  });
  owner._initSeamMarkers();
  const mesh = owner._seamMarkers.mesh;
  function tick() {
    owner._runSeamMarkers(1 / 60);
    return mesh.count;
  }
  return { state, mesh, tick, owner };
}

test('a full seam pool pulses, drops hidden hosts and reuses tilted cuts without stale transforms', () => {
  const rocks = Array.from({ length: 52 }, (_, i) => {
    const body = rock(10 + i, 1000 + i * 3);
    body.data.seams.push({ localOffset: { x: 0, z: -2 } });
    return body;
  });
  const { state, mesh, tick, owner } = setup(rocks);
  for (const body of rocks) state.render.meshes.set(body.id, new THREE.Group());
  state.render.camera = { position: new THREE.Vector3(0, 90, 120) };
  assert.equal(tick(), 96);
  const data = mesh.instanceMatrix.array;
  assert.ok(data[13] > 0, 'on the camera-facing skin');
  const initial = data[0];
  owner._t += 0.1;
  assert.equal(tick(), 96);
  assert.notEqual(data[0], initial, 'a parked field still pulses');

  for (const model of state.render.meshes.values()) model.visible = false;
  assert.equal(tick(), 0);
  const last = rocks.at(-1);
  state.render.meshes.get(last.id).visible = true;
  state.render.camera = null;
  last.rot = Math.PI / 2;
  assert.equal(tick(), 2);
  const scale = Math.fround(0.9 * (0.82 + 0.18 * Math.sin(owner._t * 4.2)) * 1.2);
  // A quarter-turn takes the first cut from +X to +Z and the second from -Z to +X.
  assert.deepEqual(Array.from(data.slice(0, 16)), [
    0, 0, scale, 0, 0, 1, 0, 0, -scale, 0, 0, 0, 153, 0, 1, 1,
  ]);
  assert.equal(data[16], scale);
  assert.equal(data[28], 155);
  assert.equal(data[29], 0);
  assert.equal(data[30], 0);
  mesh.dispose();
});

test('seams follow the rebased camera and wake as soon as a visible model arrives', () => {
  const nearFocus = rock(10, 1600);
  const { state, mesh, tick } = setup([rock(11, 3000), nearFocus]);
  const reads = [];
  const owners = state.entities;
  state.entities = { get(id) { reads.push(id); return owners.get(id); } };
  assert.equal(tick(), 0);
  assert.deepEqual(reads, [], 'off-glass rocks need no owner lookup');
  state.camera.focus.x = 600;
  assert.equal(tick(), 0, 'wait for the rock to appear');
  assert.deepEqual(reads, [nearFocus.id]);
  state.render.meshes.set(nearFocus.id, new THREE.Group());
  assert.equal(tick(), 1, 'camera can lead the stationary player');
  assert.equal(mesh.instanceMatrix.array[12], 601);
  nearFocus.rot = Math.PI;
  assert.equal(tick(), 1);
  assert.equal(mesh.instanceMatrix.array[12], 599, 'the cut stays attached through a spin');
  state.camera.focus.x = 0;
  assert.equal(tick(), 0);
  mesh.dispose();
});

test('a parked empty view rechecks drift, index changes and a replacement sector with reused IDs', () => {
  const body = rock(10, 1400);
  const { state, mesh, tick } = setup([body]);
  state.render.meshes.set(body.id, new THREE.Group());
  assert.equal(tick(), 0);
  body.pos.x = 1000;
  state.simTime += 0.36;
  assert.equal(tick(), 1, 'a drifting body wakes without a membership change');
  body.pos.x = 1400;
  assert.equal(tick(), 0);
  body.pos.x = 1000;
  state.entityIndex.version++;
  assert.equal(tick(), 1, 'fresh membership wakes an empty view');
  body.pos.x = 1400;
  assert.equal(tick(), 0);
  const next = rock(10, 1120);
  state.entityIndex.asteroids = [next];
  state.entities.set(next.id, next);
  assert.equal(tick(), 1, 'new lane with the same version and length');
  assert.equal(mesh.instanceMatrix.array[12], 121);
  mesh.dispose();
});
