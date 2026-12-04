import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';

import { buildComposedShip } from '../src/render/partsLibrary.js';

test('a solid resonator lens stays opaque and fixed when the installed drive pulses', () => {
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
  ].map(([name, drive, material]) => ({
    key: name, name, geometry, material, matrix: new THREE.Matrix4(), tags: { lod: 'lod0', drive },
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
    result.root.userData.updateDriveState(ship, 1);
    mounted('HOOK_DRIVE_FAN').onBeforeRender();
    assert.equal(mountedLens.material.transparent, false);
    assert.equal(mountedLens.material.depthWrite, true);
    assert.equal(mountedLens.material.opacity, 1);
    assert.deepEqual(mountedLens.scale.toArray(), [1, 1, 1]);
    assert.equal(mountedExhaust.material.transparent, true);
    assert.equal(mountedExhaust.material.depthWrite, false);
    result.releaseFlightTemplate?.('drive-finish-test');
  }
});
