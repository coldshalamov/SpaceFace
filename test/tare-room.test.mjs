import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import { rooms } from '../src/features/tare/rooms.js';
import { stone } from '../src/render/opening/well/galleries.js';
import { prisonRopes } from '../src/render/opening/well/ropes.js';

test('Well has two hundred recessed drawers and the molten bed goes dark with the Hearth', () => {
  const root = new T.Group();
  const steel = new T.MeshStandardMaterial();
  const k = {
    rock: steel, wall: steel, trim: steel, hatch: steel, white: new T.MeshBasicMaterial(),
    stencil: new T.Texture(), sinter: new T.Texture(),
  };
  const site = { rooms: rooms.filter(room => room.id === 'well') };
  const update = stone(root, k, site);
  assert.equal(root.getObjectByName('Tare well').userData.drawers, 200);
  const fire = root.getObjectByProperty('isPointLight', true);
  update(site, 1);
  assert.ok(fire.intensity > 0);
  site.out = 2;
  update(site, 4);
  assert.equal(fire.intensity, 0);
  root.updateMatrixWorld();
  root.traverse(m => {
    if (m.isInstancedMesh) assert.ok(m.instanceMatrix.array.every(Number.isFinite));
  });
});

test('two catches share one Rope surface and releasing both clears the strip', () => {
  const root = new T.Group();
  const site = { pilot: { pos: { x: 0, z: -230 } }, state: { settings: {} }, guards: [],
    lines: [-30, 30].map(x => ({ b: { pos: { x, z: -285 } }, runtime: { restLength: 70 }, pull: .9 })) };
  const draw = prisonRopes(root, site);
  const camera = new T.PerspectiveCamera();
  camera.position.y = 230;
  camera.updateMatrixWorld();
  draw(2, camera);
  assert.equal(root.children.length, 1);
  const rope = root.children[0];
  assert.ok(rope.geometry.drawRange.count > 0);
  assert.ok(rope.geometry.attributes.position.array.every(Number.isFinite));
  site.lines.length = 0;
  draw(3, camera);
  assert.equal(rope.visible, false);
  assert.equal(rope.geometry.drawRange.count, 0);
});
