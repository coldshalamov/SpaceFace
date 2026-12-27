import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';

import { buildComposedShip } from '../src/render/partsLibrary.js';

test('paired drives follow climb speed before draw while the solid resonator stays fixed', () => {
  const hardware = new THREE.MeshStandardMaterial({ color: 0x303742 });
  hardware.userData.spacefaceDriveFinish = 'hardware';
  const lens = new THREE.MeshStandardMaterial({ color: 0x524064, emissive: 0x371953 });
  lens.userData.spacefaceDriveFinish = 'solid-emitter';
  const exhaust = new THREE.MeshStandardMaterial({ emissive: 0x3d9bf3 });
  const geometry = new THREE.BoxGeometry(1, 1, 1);
  const primitives = [
    ['LOD0_Hull', null, new THREE.MeshStandardMaterial()],
    ['HOOK_DRIVE_FAN', 'fan', hardware],
    ['HOOK_DRIVE_CORE', 'core', hardware],
    ['HOOK_DRIVE_PLUME', 'plume', exhaust],
    ['HOOK_DRIVE_PLUME_S', 'plume', lens],
    ['HOOK_DRIVE_FAN_S', 'fan', hardware],
    ['HOOK_DRIVE_CORE_S', 'core', hardware, new THREE.Matrix4().makeScale(1.5, 1, 1)],
    ['HOOK_DRIVE_PLUME_P', 'plume', exhaust.clone(), new THREE.Matrix4().makeScale(2, 1, 1).setPosition(-2, 0, 1)],
  ].map(([name, drive, material, matrix = new THREE.Matrix4()]) => ({
    key: name, name, geometry, material, matrix, tags: { lod: 'lod0', drive },
  }));
  const record = {
    url: 'assets/ships/release/parts/wholeships/kestrel.glb',
    assetId: 'SF_K0_KESTREL_BORROWED_TIME_V4',
    slot: 'hull',
    bounds: { min: [-0.5, -0.5, -0.5], max: [0.5, 0.5, 0.5], size: [1, 1, 1], center: [0, 0, 0] },
    primitives,
    markers: [],
  };
  const scene = new THREE.Scene();
  const ship = { id: 'drive-finish-fixture', type: 'ship', radius: 12, isPlayer: true, team: 0,
    alive: true, vel: { x: 80, z: 0 }, data: { defId: 'ship_kestrel', fittings: ['drive_gravimetric_s'] } };
  const library = new Map([['hull', [record]]]);
  const compose = () => {
    const owner = new THREE.Group();
    scene.add(owner);
    return buildComposedShip(ship, library, scene, owner, { requiredWholeShip: true });
  };
  const first = compose();
  const cached = compose();
  assert.ok(first && cached.fromFlightTemplateCache);
  for (const result of [first, cached]) {
    const mounted = name => result.root.getObjectByName(`Hull_${name}`);
    const mountedLens = mounted('HOOK_DRIVE_PLUME_S');
    const mountedExhaust = mounted('HOOK_DRIVE_PLUME');
    const mountedCore = mounted('HOOK_DRIVE_CORE');
    assert.equal(mountedCore.material.color.getHex(), hardware.color.getHex());
    assert.equal(mountedLens.material.color.getHex(), lens.color.getHex());
    assert.ok(Math.max(...mountedLens.material.emissive.toArray()) < 0.1, 'the fitting keeps the authored emission strength');
    const fan = mounted('HOOK_DRIVE_FAN');
    const trailingFan = mounted('HOOK_DRIVE_FAN_S');
    const trailingCore = mounted('HOOK_DRIVE_CORE_S');
    const trailingPlume = mounted('HOOK_DRIVE_PLUME_P');
    const front = () => trailingPlume.position.x + trailingPlume.scale.x * 0.5;
    const nozzle = front();
    const coreRatio = trailingCore.scale.x / mountedCore.scale.x;
    const plumeRatio = trailingPlume.scale.x / mountedExhaust.scale.x;
    fan.visible = false;
    const climb = { vel: { x: 0, y: 135, z: 0 } };
    result.root.userData.updateDriveState(climb, 1);
    const start = fan.rotation.x;
    result.root.userData.updateDriveState(climb, 1.1);
    assert.notEqual(fan.rotation.x, start);
    assert.equal(trailingFan.rotation.x, fan.rotation.x);
    assert.equal(fan.visible, false);
    assert.ok(Math.abs(trailingCore.scale.x - mountedCore.scale.x * coreRatio) < 1e-8);
    assert.ok(Math.abs(trailingPlume.scale.x - mountedExhaust.scale.x * plumeRatio) < 1e-8);
    assert.ok(Math.abs(front() - nozzle) < 1e-8);
    assert.ok(Math.abs(trailingPlume.material.opacity - 0.65) < 1e-8);
    const held = trailingFan.rotation.x;
    result.root.userData.updateDriveState(climb, 1.1);
    assert.equal(trailingFan.rotation.x, held);
    assert.equal(mountedLens.material.transparent, false);
    assert.equal(mountedLens.material.depthWrite, true);
    assert.equal(mountedLens.material.opacity, 1);
    assert.deepEqual(mountedLens.scale.toArray(), [1, 1, 1]);
    assert.equal(mountedExhaust.material.transparent, true);
    assert.equal(mountedExhaust.material.depthWrite, false);
    result.releaseFlightTemplate?.('drive-finish-test');
  }
});
