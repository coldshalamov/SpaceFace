#!/usr/bin/env node
// Offline proof that palette color variants and scenario one-offs share program-family keys
// (the same identity performanceSceneMetrics uses via spacefaceProgramFamily / material.name).
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { sharedMaterialFor } from '../src/render/partsLibrary.js';
import { runMaterialSharingContractProbe } from './helpers/partsLibraryProbes.mjs';
import { computeLoadoutFingerprint } from '../src/render/flightRenderPackage.js';
import { MATERIAL_ABI_VERSION } from '../src/render/materialAbi.js';
import { build47aScenarioProp } from '../src/render/scenarioProps47a.js';
import { checkCrowdedMaterialKeys } from '../scripts/check-ship-material-sharing-contract.mjs';
import { collectPerformanceSceneStructure } from '../scripts/lib/performanceSceneMetrics.mjs';

function materialKey(material) {
  if (!material) return 'none';
  const family = material.userData && material.userData.spacefaceProgramFamily;
  const name = family || material.name || material.type || 'material';
  const transparent = material.transparent ? ':transparent' : ':opaque';
  const blending = material.blending != null ? `:blend${material.blending}` : '';
  return `${name}${transparent}${blending}`;
}

function collectKeys(root) {
  const keys = new Set();
  const byName = new Map();
  root.traverse((object) => {
    if (!object?.isMesh) return;
    const materials = Array.isArray(object.material) ? object.material : [object.material];
    for (const material of materials) {
      if (!material) continue;
      const key = materialKey(material);
      keys.add(key);
      if (!byName.has(material.name)) byName.set(material.name, material);
    }
  });
  return { keys, byName };
}

// --- SF_Shared palette color variants: distinct instances, shared program-family names ---
const probe = runMaterialSharingContractProbe();
assert.equal(probe.hullProgramFamilyShared, true, 'hull color variants share program-family name');
assert.equal(probe.mechanicalProgramFamilyShared, true, 'mechanical color variants share program-family name');
// eabe6f56b2 (DRAW-12, keeping individual finishes): a mapless hull keeps its own
// unmapped finish and program family instead of aliasing the textured hull instance.
assert.equal(probe.maplessHullCanonicalized, false, 'mapless hull no longer canonicalizes into textured');
assert.equal(probe.authoredHullRoleStamped, true, 'authored hulls stamp the shared hull role');
assert.equal(probe.authoredPaintSharesProgramFamily, true, 'a new paint must not mint a program family');

const map = new THREE.Texture();
const palette = { hull: '#657987' };
const authored = texture => sharedMaterialFor(new THREE.MeshStandardMaterial({ map: texture }), {}, palette);
const hull = authored(map);
assert.equal(hull.userData.spacefaceMaterialAbiVersion, MATERIAL_ABI_VERSION);
// The mapless sibling is a distinct finish in the unmapped family, not the textured instance.
const maplessHull = sharedMaterialFor(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.58, metalness: 0.18 }), {}, palette);
assert.notEqual(maplessHull, hull, 'mapless hull does not alias the textured hull');
assert.notEqual(maplessHull.userData.spacefaceProgramFamily, hull.userData.spacefaceProgramFamily,
  'mapless hull stays in the unmapped program family');
assert.equal(maplessHull.map, null);
assert.equal(hull.map, map);
assert.equal(computeLoadoutFingerprint({}), computeLoadoutFingerprint({
  materialAbiVersion: hull.userData.spacefaceMaterialAbiVersion,
}));
assert.notEqual(computeLoadoutFingerprint({}), computeLoadoutFingerprint({ materialAbiVersion: MATERIAL_ABI_VERSION + 1 }));
const moved = map.clone(), filtered = map.clone();
moved.repeat.y += 0.00001;
filtered.anisotropy = 2;
for (const changed of [moved, filtered]) {
  const bound = authored(changed);
  assert.notEqual(bound, hull, 'the parts library preserves the authored sampler before crowd admission');
  assert.equal(bound.map, changed);
  assert.equal(bound.userData.spacefaceProgramFamily, hull.userData.spacefaceProgramFamily);
}
const cutout = sharedMaterialFor(new THREE.MeshStandardMaterial({ alphaTest: 0.4 }), {}, palette);
assert.equal(cutout.alphaTest, 0.4, 'a matching tint cannot alias a mapless cutout to the opaque hull');
const special = new THREE.MeshStandardMaterial({ map });
special.onBeforeCompile = shader => { shader.uniforms.privateLamp = { value: 1 }; };
assert.equal(sharedMaterialFor(special, {}, palette).onBeforeCompile, special.onBeforeCompile,
  'a private shader survives the authored material pool');

// --- Scenario props: many semantic names, few program families ---
const refs = [
  'asset.slice.47a_spindle',
  'asset.slice.bourse_carrier_wreck',
  'asset.slice.civilian_pod',
  'asset.slice.kessler_handoff_beacon',
];
const scenarioKeys = new Set();
const scenarioNames = new Set();
for (const assetRef of refs) {
  const root = build47aScenarioProp({
    id: `${assetRef}_matkey`,
    type: assetRef.includes('beacon') ? 'beacon' : assetRef.includes('wreck') ? 'wreck' : 'payload',
    radius: assetRef.includes('beacon') ? 80 : 10,
    data: { assetRef },
  });
  assert.ok(root, `expected prop for ${assetRef}`);
  const { keys, byName } = collectKeys(root);
  for (const key of keys) scenarioKeys.add(key);
  for (const name of byName.keys()) scenarioNames.add(name);
  // Every mesh material should publish a program family (or zone basic).
  root.traverse((object) => {
    if (!object?.isMesh || !object.material) return;
    const mats = Array.isArray(object.material) ? object.material : [object.material];
    for (const mat of mats) {
      assert.ok(
        mat.userData?.spacefaceProgramFamily,
        `${object.name} material ${mat.name} missing spacefaceProgramFamily`,
      );
    }
  });
}

// Semantic debug names stay (batching tests + art readability).
assert.ok(scenarioNames.has('Spindle_Signal_Pulse'));
assert.ok(scenarioNames.has('CivilianPod_Distress_Red'));
assert.ok(scenarioNames.has('HandoffBeacon_Quiet_Violet'));

// Program-family collapse: 4 props with ~12+ named materials map into a handful of families.
assert.ok(
  scenarioKeys.size <= 6,
  `scenario program families should be <=6, got ${scenarioKeys.size}: ${[...scenarioKeys].join(', ')}`,
);
assert.ok(scenarioNames.size >= 10, 'semantic material names should still be present for debug');

// Expected families present.
const familyList = [...scenarioKeys].join(' ');
assert.match(familyList, /SF_Scenario_standard/);
assert.match(familyList, /SF_Scenario_glow/);

// Use the real metrics collector at the exact ceiling, then add a fiftieth family.
// The list of examples is shorter than either count.
const scene = new THREE.Scene();
const geometry = new THREE.BoxGeometry();
const addFamily = name => scene.add(new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ name })));
const capture = () => collectPerformanceSceneStructure({ state: { render: { scene } } });
for (let i = 0; i < 49; i++) addFamily('family_' + i);
const atLimit = capture();
assert.equal(checkCrowdedMaterialKeys(atLimit), 49);
assert.equal(checkCrowdedMaterialKeys({ visibleMaterialKeys: atLimit.visibleMaterialKeys }), null);
addFamily('one_too_many');
assert.throws(() => checkCrowdedMaterialKeys(capture()), /50 exceed the ceiling of 49/);

console.log('material-program-family-keys:');
console.log(`  probe hull/mechanical program-family share: ok`);
console.log(`  scenario semantic names: ${scenarioNames.size}`);
console.log(`  scenario program-family keys: ${scenarioKeys.size} (${[...scenarioKeys].join(', ')})`);
console.log('PASS');
