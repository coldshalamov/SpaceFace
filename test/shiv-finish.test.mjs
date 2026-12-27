import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { installShivFinish } from '../src/render/ships/shivFinish.js';
import { installIllustratedSurface } from '../src/render/illustratedSurface.js';

function rig(t, weapon = true) {
  const hull = new THREE.Group();
  const geometry = new THREE.BufferGeometry();
  const map = new THREE.Texture();
  const armour = new THREE.MeshStandardMaterial({ map, color: 0xbe174c, roughness: .53 });
  armour.userData = { forgeShip: 'wasp', spacefaceSharedAsset: true,
    spacefaceHullWear: { texture: map, strength: .45 }, spacefaceHullTint: 'be174c' };
  installIllustratedSurface(armour);
  const body = new THREE.Mesh(geometry, armour);
  body.name = 'LOD0_Hull';
  const steel = new THREE.MeshStandardMaterial({ vertexColors: true });
  const mount = new THREE.Mesh(geometry, steel);
  mount.name = weapon ? 'FittedGun_Hardware' : 'Retro_Opaque_Port';
  const accent = new THREE.MeshBasicMaterial({ color: 0x51dfde });
  const rail = new THREE.Mesh(geometry, accent);
  rail.name = 'LOD0_Lights_Cyan';
  const socket = new THREE.Object3D();
  socket.name = 'SOCKET_Engine_Main';
  socket.position.set(-.85, 0, -.342);
  hull.add(body, mount, rail, socket);
  const owned = [];
  t.after(() => {
    for (const item of [geometry, map, armour, steel, accent, ...owned]) item.dispose();
  });
  return { hull, body, armour, rail, accent, socket, map, steel, owned,
    fit: entity => installShivFinish(hull, entity, owned) };
}

const player = { isPlayer: true, data: { defId: 'ship_wasp' } };
const preview = { data: { defId: 'ship_wasp', showFittedGuns: true } };

test('Shiv keeps the pilot paint, fitted sockets, cyan trim and the same two installed surface programs', t => {
  const { hull, body, armour, rail, accent, socket, map, steel, owned, fit } = rig(t);
  fit(player);
  fit(player);
  assert.equal(owned.length, 1);
  assert.ok(body.material === owned[0] && body.material !== armour);
  assert.ok(rail.material === accent);
  assert.ok(body.material.map === map && body.material.color.equals(armour.color));
  assert.equal(body.material.userData.spacefaceHullTint, 'be174c');
  assert.equal(body.material.customProgramCacheKey(), armour.customProgramCacheKey());
  const shader = { ...THREE.ShaderLib.standard, uniforms: {} };
  body.material.onBeforeCompile(shader);
  assert.ok(shader.uniforms.sfWearMap.value === map);
  assert.ok(shader.uniforms.sfWearStrength.value > armour.userData.spacefaceHullWear.strength);
  assert.equal(armour.userData.spacefaceHullWear.strength, .45);
  assert.ok(hull.getObjectByName('Shiv_27').material === steel);
  assert.equal(hull.children.length, 5);
  assert.deepEqual(socket.position.toArray(), [-.85, 0, -.342]);
});

test('bare catalog and armed player share one bounded static finish without guns as a dependency', t => {
  const pilot = rig(t), catalog = rig(t, false);
  pilot.fit(player);
  catalog.fit(preview);
  const fitted = catalog.hull.getObjectByName('Shiv_27');
  const g = fitted.geometry;
  assert.ok(fitted.material === catalog.steel);
  assert.ok(g === pilot.hull.getObjectByName('Shiv_27').geometry);
  assert.ok(g.userData.spacefaceSharedAsset);
  assert.ok(g.index.count / 3 <= 1200);
  assert.equal(g.groups.length, 0);
  g.computeBoundingBox();
  const { min, max } = g.boundingBox;
  assert.ok(min.x >= -.80 && max.x < .16, 'stays forward of the bells and behind the weapons');
  assert.ok(min.z > -.628 && max.z < .628 && min.z < -.60 && max.z > .60, 'stops before the wing lamps');
  for (const value of g.attributes.normal.array) assert.ok(Number.isFinite(value));
  for (const side of [1, -1]) {
    const ray = new THREE.Raycaster(new THREE.Vector3(-.693, .11, .5 * side),
      new THREE.Vector3(0, 0, -side), 0, .2);
    assert.equal(ray.intersectObject(fitted, false).length, 1, 'one visible surface on each gold fin stripe');
  }
});

test('the player livery leaves fleet, faction and unrelated ship materials untouched', t => {
  const { fit, armour, body, owned, hull } = rig(t);
  fit({ data: { defId: 'ship_wasp' } });
  fit({ isPlayer: true, data: { defId: 'ship_mule' } });
  armour.userData.forgeShip = 'other';
  fit(player);
  assert.equal(owned.length, 0);
  assert.ok(armour === body.material);
  assert.equal(hull.children.length, 4);
});
