import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { SHIPS, SHIP_BY_ID } from '../src/data/ships.js';
import { modelTruthShotOrigin, modelTruthSocketWorld } from '../src/data/modelTruth.js';
import { fittedGunSocketName } from '../src/data/playerGunMounts.js';
import { buildWeaponList } from '../src/systems/shipSpec.js';
import { rendererCoordinates } from '../src/render/rendererCoordinates.js';
import { fittedGunMounts, installFittedGuns } from '../src/render/fittedGuns.js';
import { releaseStaticBatchGeometryTree } from '../src/render/staticBatchGeometryCache.js';
import { WeaponVfxPresenter } from '../src/render/weapons/presenter.js';

function fit(t, defId, fittings, radius = SHIP_BY_ID.get(defId).collisionRadius) {
  const entity = { id: 74, type: 'ship', isPlayer: true, team: 0, pos: { x: 7, z: -19 }, rot: 1.71,
    radius, data: { defId } };
  const root = new THREE.Group(), hull = new THREE.Group();
  root.add(hull);
  hull.scale.setScalar(radius);
  root.position.set(entity.pos.x, 0, entity.pos.z);
  root.rotation.y = -entity.rot;
  const meshes = new Map([[entity.id, root]]);
  const pose = (id, name) => rendererCoordinates.socketWorldPose.call({ _meshes: meshes }, id, name);
  function refit(parts) {
    entity.data.fittings = parts;
    entity.data.weapons = buildWeaponList(SHIP_BY_ID.get(defId), parts, true, null, false);
    installFittedGuns(root, hull, entity);
    root.updateMatrixWorld(true);
  }
  refit(fittings);
  t.after(() => releaseStaticBatchGeometryTree(root));
  return { entity, root, hull, meshes, refit, pose };
}

test('actual occupied slots agree with the shot solver on a turned, resized player hull', t => {
  for (const def of SHIPS) {
    const parts = def.slots.weapon.map(() => 'wpn_pulse_laser_s');
    const { entity, root, pose } = fit(t, def.id, parts, def.collisionRadius * 1.23);
    const mounts = root.userData.fittedGuns;
    assert.equal(mounts.length, parts.length, def.id);
    assert.equal(new Set(mounts.map(m => m.tip.join('/'))).size, parts.length, def.id);
    for (const gun of entity.data.weapons) {
      const p = pose(entity.id, fittedGunSocketName(gun.slotIndex));
      const q = modelTruthShotOrigin(entity, gun);
      assert.ok(Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z) < 1e-5, def.id + ' ' + gun.slotIndex);
    }
    const draws = root.getObjectByName('FittedGuns').children.filter(o => o.isMesh);
    assert.equal(draws.length, 2, def.id);
    for (const mesh of draws) assert.ok(Number.isFinite(mesh.geometry.boundingSphere.radius));
  }
});

test('a refit changes real metal, retains sparse wings, and reuses one matching assembly', t => {
  const { root, entity, pose, hull, refit } = fit(t, 'ship_wasp', [null, 'wpn_autocannon_s']);
  const hardware = () => root.getObjectByName('FittedGun_Hardware').geometry;
  const first = hardware();
  assert.equal(root.userData.fittedGuns[0].slotIndex, 1);
  assert.equal(root.userData.fittedGuns[0].family, 'rotary');
  assert.equal(pose(entity.id, fittedGunSocketName(0)), null);
  refit(['wpn_pulse_laser_s', null]);
  assert.ok(pose(entity.id, fittedGunSocketName(0)));
  assert.equal(pose(entity.id, fittedGunSocketName(1)), null);
  assert.notEqual(hardware().index.count, first.index.count);
  refit([null, 'wpn_autocannon_s']);
  refit([null, 'wpn_autocannon_s']);
  assert.equal(hardware().id, first.id);
  assert.equal(hull.children.length, 1);
  refit([]);
  assert.equal(root.getObjectByName('FittedGuns'), undefined);
  entity.isPlayer = false;
  refit(['wpn_pulse_laser_s']);
  assert.equal(root.getObjectByName('FittedGuns'), undefined, 'traffic keeps its authored weapon geometry');
  assert.deepEqual(modelTruthShotOrigin(entity, { slotIndex: 0 }), modelTruthSocketWorld(entity, 'SOCKET_Weapon_Front'));
});

test('a lone Shiv battery caps the other probe without adding a muzzle or charging it', t => {
  const gun = 'wpn_concussion_cannon_s';
  const { root, entity, refit, pose } = fit(t, 'ship_wasp', [gun]);
  const metal = () => root.getObjectByName('FittedGun_Hardware').geometry;
  const glass = () => root.getObjectByName('FittedGun_Lenses').geometry;
  const single = metal(), contacts = glass();
  assert.ok(single.boundingBox.min.z < -0.29 && single.boundingBox.max.z > 0.29);
  assert.ok(contacts.boundingBox.max.z < 0);
  assert.equal(pose(entity.id, fittedGunSocketName(1)), null);
  refit([null, gun]);
  assert.ok(glass().boundingBox.min.z > 0);
  assert.equal(pose(entity.id, fittedGunSocketName(0)), null);
  refit([gun, gun]);
  assert.ok(metal().index.count < 2 * single.index.count, 'second battery displaces the fairing');
  assert.equal(glass().index.count, 2 * contacts.index.count);
  assert.equal(root.getObjectByName('FittedGuns').children.filter(o => o.isMesh).length, 2);
});

test('Atlas bow fire clears the bridge and tracks the physical barrel through refits', t => {
  const { root, entity, refit, pose } = fit(t, 'ship_atlas', ['wpn_concussion_cannon_m']);
  for (const id of ['wpn_concussion_cannon_m', 'wpn_pulse_laser_s']) {
    refit([id]);
    const p = modelTruthShotOrigin(entity, entity.data.weapons[0]);
    const actual = pose(entity.id, fittedGunSocketName(0));
    const world = root.localToWorld(new THREE.Vector3(0.89, 0.168, 0).multiplyScalar(entity.radius));
    assert.ok(world.distanceTo(p) < 1e-5);
    assert.ok(world.distanceTo(actual) < 1e-5);
    const shell = root.getObjectByName('FittedGun_Hardware').geometry;
    assert.ok(Math.abs(shell.boundingBox.max.x - 0.89) < 1e-5);
  }
});

test('Ranger keeps its dorsal fire line while the barrel clears the radar dish', t => {
  const { root, entity, pose } = fit(t, 'ship_ranger', [null, null, 'wpn_flak_turret_s']);
  const tip = root.localToWorld(new THREE.Vector3(0.038, 0.301, 0).multiplyScalar(entity.radius));
  assert.ok(tip.distanceTo(modelTruthShotOrigin(entity, entity.data.weapons[0])) < 1e-5);
  assert.ok(tip.distanceTo(pose(entity.id, fittedGunSocketName(2))) < 1e-5);
  const metal = root.getObjectByName('FittedGun_Hardware').geometry.attributes.position;
  for (let i = 0; i < metal.count; i++) {
    if (metal.getX(i) > -0.075) assert.ok(metal.getY(i) > 0.265, 'forebarrel above dish rim');
  }
});

test('the catalogue reads the selected fit, with intrinsic Saucer emitters left in the native ring', t => {
  const { root, refit } = fit(t, 'ship_saucer', []);
  assert.equal(root.getObjectByName('FittedGuns'), undefined);
  refit([null, 'wpn_railgun_m', null]);
  assert.deepEqual(root.userData.fittedGuns.map(m => [m.family, m.slotIndex]), [['rail', 1]]);
  const preview = { data: { defId: 'ship_colossus', showFittedGuns: true,
    fittings: ['wpn_missile_rack_m', 'wpn_concussion_cannon_s', 'wpn_beam_laser_m', 'wpn_plasma_cannon_m'] } };
  assert.deepEqual(fittedGunMounts(preview).map(m => m.family), ['launcher', 'concussion', 'beam', 'plasma']);
});

test('a swept ignition starts on the correct raised wingtip and follows its ship', t => {
  const { root, entity, pose, meshes } = fit(t, 'ship_wasp', [null, 'wpn_autocannon_s']);
  const presenter = new WeaponVfxPresenter({ scene: new THREE.Scene(), helpers: { socketWorldPose: pose } });
  t.after(() => presenter.dispose());
  presenter.state = { playerId: entity.id, entities: new Map([[entity.id, entity]]), render: { meshes }, settings: {} };
  presenter.handleFire({ ownerId: entity.id, weaponId: 'wpn_autocannon_s', hardpointIdx: 1 },
    { x: 4, z: 2 }, entity.rot, null, false);
  const shot = presenter.discharges.slots.find(s => s.alive);
  assert.ok(shot?.attached);
  const tip = pose(entity.id, fittedGunSocketName(1));
  assert.ok(Math.hypot(shot.x - tip.x, shot.y - tip.y, shot.z - tip.z) < 1e-5);
  root.position.x += 10;
  root.updateMatrixWorld(true);
  presenter.discharges.update(0.008, slot => presenter._resolveSurfacePose(slot));
  assert.ok(Math.abs(shot.x - tip.x - 10) < 1e-5);
});
