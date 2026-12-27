import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { SHIP_BY_ID } from '../src/data/ships.js';
import { fittedGunMounts, gunSteelMaterial, gunLensMaterial } from '../src/render/fittedGuns.js';
import { installLeviathanCrown } from '../src/render/ships/leviathanCrown.js';

const def = SHIP_BY_ID.get('ship_leviathan');
const player = { isPlayer: true, data: { defId: def.id, fittings: def.stockGuns } };
const preview = { data: { defId: def.id, showFittedGuns: true } };

function rig(t, entity) {
  const hull = new THREE.Group(), core = new THREE.Group();
  hull.scale.setScalar(def.collisionRadius);
  hull.position.set(137, -3, -212);
  hull.rotation.set(.12, 1.43, -.31);
  core.name = 'MOTION_HULL_CORE';
  core.scale.setScalar(.028150097);
  hull.add(core);
  const paint = new THREE.MeshStandardMaterial({ color: 0x6934bc });
  paint.userData = { forgeShip: 'leviathan', spacefaceSharedAsset: true,
    spacefaceHullWear: { strength: .45 } };
  const geometry = new THREE.BufferGeometry();
  const body = new THREE.Mesh(geometry, paint);
  body.name = 'LOD0_MOTION_HULL_CORE_Hull';
  core.add(body);
  const owned = [];
  const fit = () => installLeviathanCrown(hull, entity, owned);
  fit();
  hull.updateMatrixWorld(true);
  t.after(() => {
    for (const item of [paint, geometry, ...owned]) item.dispose();
  });
  return { hull, core, fit, owned, body, paint, art: core.children.slice(1) };
}

test('one moving ribcage and one iris share both static buffers and the active gun programs', t => {
  const { core, fit, owned, body, paint, art } = rig(t, player);
  const catalog = rig(t, preview);
  fit();
  assert.equal(core.children.length, 3);
  assert.equal(owned.length, 1);
  assert.ok(body.material !== paint && body.material.color.equals(paint.color));
  assert.equal(paint.userData.spacefaceHullWear.strength, .45);
  assert.ok(art[0].material === gunSteelMaterial && art[1].material === gunLensMaterial);
  let triangles = 0;
  for (const [i, part] of art.entries()) {
    assert.ok(part.parent === core && part.geometry === catalog.art[i].geometry);
    assert.equal(part.geometry.userData.spacefaceSharedAsset, true);
    assert.equal(part.geometry.attributes.color.normalized, true);
    triangles += part.geometry.index.count / 3;
  }
  assert.ok(triangles < 11000);
  const npc = rig(t, { data: { defId: def.id } });
  assert.equal(npc.art.length, 0);
  assert.ok(npc.paint === npc.body.material);
});

test('the eye presents to chase and overhead on a banked hull while the seven stock gun lanes stay clear', t => {
  const { hull, art } = rig(t, player);
  function hits(origin, forward) {
    const p = new THREE.Vector3(...origin).applyMatrix4(hull.matrixWorld);
    const d = new THREE.Vector3(...forward).transformDirection(hull.matrixWorld);
    return new THREE.Raycaster(p, d).intersectObjects(art, false);
  }
  for (const [x, y] of [[-1, 0], [0, 1], [-.792, .61]]) {
    const seen = hits([-.556 + x, .322 + y, .029], [-x, -y, 0]);
    assert.ok(seen[0]?.object === art[1], 'iris is behind an opaque rib or inverted');
  }
  const guns = fittedGunMounts(player);
  assert.equal(guns.length, 7);
  for (const gun of guns) {
    assert.equal(hits(gun.tip, [gun.forward[0], 0, gun.forward[1]]).length, 0, gun.defId);
  }
  for (const leaf of art) {
    leaf.geometry.computeBoundingBox();
    const { min, max } = leaf.geometry.boundingBox;
    assert.ok(min.z >= -.47 && max.z <= .47 && min.x > -.845, 'pod edges and torch bells stay clear');
  }
});
