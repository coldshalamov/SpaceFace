// PQ-131.09 — cargo port + crates + courier selected source/release/package and live Works routes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import * as THREE from 'three';

import {
  CARGO_PORT_HOOKS,
  WORKS_PARTS,
  createWorksPartLoader,
} from '../src/ui/asteroid/worksPartLoader.js';
import {
  bindAuthoredCargoPort,
  cargoPortLightProfile,
  settleAuthoredWorksArrival,
} from '../src/ui/asteroid/asteroidRenderer3d.js';
import { lookupAsset } from '../src/render/assetIndex.js';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const SOURCE_PATH = 'assets/ships/parts/works/place_works_cargo_port.glb';
const RELEASE_PATH = 'assets/ships/release/parts/works/place_works_cargo_port.glb';
const PACKAGE_PATH = 'assets/ships/release/render-packages/works-cargo-port/render-package.json';
const HOOKS = ['crate_0', 'crate_1', 'crate_2', 'crate_3', 'crate_4', 'cradle', 'pod_root', 'pod_thruster'];

function pathOf(relative) { return resolve(ROOT, relative); }
function bytes(relative) { return readFileSync(pathOf(relative)); }
function json(relative) { return JSON.parse(readFileSync(pathOf(relative), 'utf8')); }
function sha256(payload) { return createHash('sha256').update(payload).digest('hex'); }
function glbJson(relative) {
  const payload = bytes(relative);
  assert.equal(payload.toString('ascii', 0, 4), 'glTF', `${relative} must be a GLB`);
  const jsonLength = payload.readUInt32LE(12);
  return JSON.parse(payload.subarray(20, 20 + jsonLength).toString('utf-8').replace(/\s+$/u, ''));
}
function nodeNames(gltf) {
  return new Set((gltf.nodes || []).map((node) => node.name || ''));
}
function translate(x, y, z) { return new THREE.Matrix4().makeTranslation(x, y, z); }

function makePortBlueprint() {
  const geometry = new THREE.BoxGeometry(0.08, 0.08, 0.08);
  const atlas = new THREE.DataTexture(new Uint8Array([64, 72, 76, 255]), 1, 1);
  atlas.needsUpdate = true;
  // The release atlas is also wired as a whole-surface emissive map by the glTF export.
  const staticMaterial = new THREE.MeshStandardMaterial({ color: 0x4b4540, map: atlas, emissive: 0xffffff, emissiveMap: atlas });
  const thrustMaterial = staticMaterial; // The release uses the same atlas on the thruster.
  const primitives = [
    { name: 'LOD0_cargo_port', geometry, material: staticMaterial, matrix: translate(0, 0, 0), tags: { lod: 'lod0' } },
    { name: 'LOD1_cargo_port', geometry, material: staticMaterial, matrix: translate(0, 0, 0), tags: { lod: 'lod1' } },
    ...HOOKS.flatMap((hook) => {
      const meshBase = hook === 'pod_root' ? 'pod'
        : (hook === 'pod_thruster' ? 'pod_thruster' : hook);
      const material = hook === 'pod_thruster' ? thrustMaterial : staticMaterial;
      return [['LOD0_', 'lod0'], ['LOD1_', 'lod1']].map(([lod, tag]) => ({
        name: `${lod}${meshBase}`, geometry, material, matrix: translate(0, 0, 0), tags: { lod: tag },
      }));
    }),
  ];
  return {
    assetId: 'place_works_cargo_port',
    primitives,
    markers: HOOKS.map((name) => ({ name, matrix: translate(0, 0, 0) })),
  };
}

function loaderFor(blueprint, leaseOverrides = {}) {
  const lease = {
    isActive: () => true,
    load: async () => blueprint,
    release: () => 0,
    ...leaseOverrides,
  };
  return createWorksPartLoader({
    renderer: {},
    lease,
    registry: { place_works_cargo_port: WORKS_PARTS.place_works_cargo_port },
  });
}

test('Cargo port selected runtime carries the full hook set and no LOD2', () => {
  const gltf = glbJson(SOURCE_PATH);
  const names = nodeNames(gltf);
  for (const hook of HOOKS) assert.ok(names.has(hook), `missing hook ${hook}`);
  for (const hook of HOOKS) {
    const meshBase = hook === 'pod_root' ? 'pod'
      : (hook === 'pod_thruster' ? 'pod_thruster' : hook);
    assert.ok(names.has(`LOD0_${meshBase}`), `missing LOD0_${meshBase}`);
  }
  assert.equal([...names].some((name) => /^LOD2(?:_|$)/u.test(name)), false, 'LOD2 must not ship');
  assert.equal(gltf.asset.extras.spacefaceAsset.exportedLods.join(','), 'lod0,lod1');
  assert.equal(gltf.nodes.find((n) => n.name === 'pod_root').extras.spaceface.role, 'works_hook');
});

test('Cargo port release, manifest, package, and pilot bind to the selected runtime source', () => {
  const source = bytes(SOURCE_PATH);
  const release = bytes(RELEASE_PATH);
  assert.notDeepEqual(release, source);
  const releaseManifest = json('assets/ships/release/release_manifest.json');
  const row = releaseManifest.assets.find((asset) => asset.id === 'place_works_cargo_port');
  assert.ok(row, 'release manifest row missing');
  assert.equal(row.sourceSha256, sha256(source));
  assert.equal(row.releaseSha256, sha256(release));
  assert.equal(row.releaseBytes, release.length);
  const manifest = json('assets/ships/parts/parts_manifest.json');
  const part = manifest.parts.find((entry) => entry.id === 'place_works_cargo_port');
  assert.ok(part, 'parts manifest row missing');
  assert.deepEqual([...part.hooks].sort(), [...HOOKS].sort());
  const metadata = json(PACKAGE_PATH);
  assert.equal(metadata.assetId, 'sf.render.works-cargo-port');
  assert.ok(metadata.runtime.primitives.every((row2) => !/^LOD2/u.test(row2.name)));
  const pilot = lookupAsset('sf.render.works-cargo-port');
  assert.equal(pilot.key, 'works-cargo-port');
  assert.equal(pilot.runtimeAssetId, 'place_works_cargo_port');
  assert.equal(pilot.sourceUrl, 'assets/ships/release/parts/works/place_works_cargo_port.glb');
  assert.equal(pilot.sourceSha256, sha256(bytes(RELEASE_PATH)));
  assert.equal(pilot.assetId, 'sf.render.works-cargo-port');
});

test('Cargo port hierarchy binds, stages five crates, and isolates only the thruster materials', async () => {
  const blueprint = makePortBlueprint();
  const originalAtlasMaterial = blueprint.primitives[0].material;
  const loader = loaderFor(blueprint);
  const group = await loader.loadWorksPart('place_works_cargo_port');
  assert.ok(group, 'loader returned no group');
  const authored = bindAuthoredCargoPort(group);
  assert.equal(authored.group, group);
  assert.equal(group.scale.x, 1);
  // Authored +Y is the crown axis and must face the overhead board camera.
  const seatUp = new THREE.Vector3(0, 1, 0).applyQuaternion(group.quaternion);
  assert.ok(seatUp.distanceTo(new THREE.Vector3(0, 0, 1)) < 1e-9);
  // Hooks inherit the seat, but keep their authored orientation for launch and redock.
  const pod = authored.dyn.pod;
  const authoredPodPose = pod.quaternion.clone();
  assert.ok(authoredPodPose.angleTo(new THREE.Quaternion()) < 1e-9);
  // Five-stage stack: stage 2 shows crate_0..1 and hides the rest.
  authored.dyn.setCrateStage(2);
  const visibility = authored.dyn.crates.map((c) => c.visible);
  assert.deepEqual(visibility, [true, true, false, false, false]);
  authored.dyn.setCrateStage(5);
  assert.deepEqual(authored.dyn.crates.map((c) => c.visible), [true, true, true, true, true]);
  authored.dyn.setCrateStage(0);
  assert.deepEqual(authored.dyn.crates.map((c) => c.visible), [false, false, false, false, false]);
  // The structure shares one corrected shell, while the thruster remains independently driven.
  const structure = [];
  const thrusterShells = [];
  group.traverse((node) => {
    if (!node.isMesh) return;
    const rows = Array.isArray(node.material) ? node.material : [node.material];
    for (const material of rows) {
      if (/^LOD[01]_pod_thruster$/u.test(node.name)) thrusterShells.push(material);
      else structure.push(material);
    }
  });
  assert.equal(thrusterShells.length, 2);
  assert.ok(thrusterShells.every((m) => m.userData?.worksInstanceOwned === true));
  assert.ok(structure.length > 2 && structure.every((m) => m === structure[0]));
  assert.equal(structure[0].emissiveMap, null);
  assert.equal(structure[0].emissive.getHex(), 0);
  assert.ok(structure[0].map, 'the color atlas remains in use');
  assert.equal(originalAtlasMaterial.emissiveMap, originalAtlasMaterial.map, 'cached blueprint remains untouched');
  // The thruster is the only mutable surface; the port has no lamp (documented no-op).
  authored.dyn.setThruster(2.4);
  authored.dyn.setLamp(0x7cd9a2, 1);
  assert.ok(thrusterShells.every((m) => m.emissiveIntensity === 2.4));
  assert.equal(structure[0].emissiveIntensity, 0);
  assert.ok(authored.dyn.pod, 'berthed courier pod_root must be exposed');
  const bell = group.getObjectByName('pod_thruster');
  assert.equal(bell.parent, pod);
  const scene = new THREE.Scene();
  scene.add(group);
  pod.position.set(-.22, .18, .04);
  const berth = pod.parent, position = pod.position.clone();
  for (let i = 0; i < 2; i++) {
    const lift = authored.dyn.launch(scene);
    assert.equal(pod.parent, scene);
    lift.fly(.48, 1, 12, 3);
    assert.ok(pod.position.y > 3 && pod.visible);
    assert.equal(bell.parent, pod);
    lift.dock();
    assert.equal(pod.parent, berth);
    assert.ok(position.distanceTo(pod.position) < 1e-8);
    assert.equal(pod.visible, false);
    assert.ok(thrusterShells.every(m => m.emissiveIntensity === 0));
  }
  loader.releaseWorksPart(group);
});

test('Cargo port late arrival releases without mounting', async () => {
  const loader = loaderFor(makePortBlueprint());
  let installed = 0;
  let released = 0;
  const settled = await settleAuthoredWorksArrival({
    loader: { releaseWorksPart: () => { released += 1; } },
    group: makePortBlueprint(),
    isLive: () => false,
    install: () => { installed += 1; },
    onInstallError: () => {},
  });
  assert.equal(settled, null, 'stale arrival must not install');
  assert.equal(installed, 0);
  assert.equal(released, 1, 'the stale group must be released, not leaked');
});

test('Cargo port berth light profile distinguishes active, standby, settling, and fault states', () => {
  const staged = cargoPortLightProfile('staged', { hasCargo: true, hasPod: true });
  const standby = cargoPortLightProfile('idle', { hasCargo: false, hasPod: false });
  const noPower = cargoPortLightProfile('no-power', { hasCargo: true, hasPod: true });
  const noNet = cargoPortLightProfile('no-network', { hasCargo: true, hasPod: true });
  const settling = cargoPortLightProfile('idle', { settling: true });
  assert.ok(staged.lightIntensity > standby.lightIntensity, 'active/staged berth is brighter than standby');
  assert.ok(standby.lightIntensity > noPower.lightIntensity, 'standby berth is brighter than faulted');
  assert.ok(noPower.lightIntensity > 0 && noNet.lightIntensity > 0, 'faulted berth remains legible in its pocket');
  assert.notEqual(noNet.colorHex, staged.colorHex, 'disconnected port signals coral fault');
  assert.ok(staged.floodLensIntensity > standby.floodLensIntensity && standby.floodLensIntensity > noPower.floodLensIntensity);
  assert.ok(settling.lightIntensity >= staged.lightIntensity, 'placement settle flashes brightly');
});
