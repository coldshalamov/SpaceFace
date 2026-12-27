import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'meshoptimizer';
import { fitCrewHabitat } from '../src/render/crewHabitatFittings.js';
import { readRenderPackage } from './fixtures/render-package-surface.mjs';

test('the two berth signs share one collar, with the real windows and green bulb still seated', async () => {
  const { bytes } = readRenderPackage('habitat-pod');
  const parser = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  parser.register(() => ({ name: 'KHR_texture_basisu', loadTexture: async () => new THREE.Texture() }));
  const { scene } = await parser.parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length), '');
  scene.traverse(mesh => {
    if (mesh.isMesh) mesh.material.userData.spacefaceAuthoredMaterialName = mesh.material.name;
  });

  const signs = [];
  for (const id of ['steps_home_a', 'steps_home_b']) {
    const home = scene.clone();
    const meshes = [];
    home.traverse(mesh => { if (mesh.isMesh) meshes.push(mesh); });
    const shell = meshes.find(m => m.material.name === 'esk_paint_civic_bone');
    const green = meshes.find(m => m.material.name === 'esk_light_nav_green');
    const panes = meshes.filter(m => m.material.name === 'esk_light_cabin');
    fitCrewHabitat(home, { data: { lanternWardSceneryId: id } });
    home.updateMatrixWorld(true);
    const cap = new THREE.Box3().setFromObject(shell, true);
    const bulb = new THREE.Box3().setFromObject(green, true);
    const point = (x, y, z) => new THREE.Vector3(x, y, z);
    const center = bulb.getCenter(new THREE.Vector3());
    const [rib] = new THREE.Raycaster(point(center.x, 4, center.z), point(0, -1, 0)).intersectObject(shell);
    assert.ok(bulb.min.y < rib.point.y && bulb.max.y > rib.point.y + .12);
    for (const x of [-3, -1.5, 0, 1.5, 3]) {
      const ray = new THREE.Raycaster(point(x, .5, 4), point(0, 0, -1));
      const [window] = ray.intersectObjects(panes);
      const [backing] = ray.intersectObject(shell);
      assert.ok(window.distance < backing.distance && backing.distance - window.distance < .15);
      const row = (backing.uv.y * 128) % 64;
      assert.ok(row > 23 && row < 34, 'cabin row sits over its recess');
    }
    const [roof] = new THREE.Raycaster(point(-1.7, 4, 0), point(0, -1, 0)).intersectObject(shell);
    const { data, width } = shell.material.map.image;
    const u = Math.floor(roof.uv.x * width), v = Math.floor(roof.uv.y * width) % width;
    signs.push({ shell, cap, ink: data[4 * (u + width * v)] });
  }
  const [a, b] = signs;
  assert.equal(a.shell.geometry.uuid, b.shell.geometry.uuid);
  assert.equal(a.shell.material.uuid, b.shell.material.uuid);
  assert.ok(a.cap.min.distanceTo(b.cap.min) < .001 && a.cap.max.distanceTo(b.cap.max) < .001);
  assert.ok(Math.abs(a.ink - b.ink) > 100, 'opposite rolls expose different paint');
});
