// L11 (LOAD-21): canonicalProgramSpecimenSignature + materialAbiShaderFeatures must
// produce byte-identical output after factoring immutable components, building each
// shared material/geometry component once instead of per draw.
//
// Before-output literals below are hand-derived from the pre-change parts construction
// (programCanon.js signature body): [type, customKey, 25 texture slots, env, 28 scalar
// components, defines?, 9 geometry attributes, morphs..., 8 object flags] joined by '|'.
// Counting seam: a counted customProgramCacheKey on a real material -- the factored
// material component calls it once per build and never on a validated cache hit.
import assert from 'node:assert/strict';
import test from 'node:test';

import * as THREE from 'three';

import {
  canonicalProgramSpecimenSignature,
  clearCanonicalProgramSpecimens,
} from '../src/render/programCanon.js';
import {
  materialAbiShaderFeatures,
  materialProgramFamilyKey,
  normalizeMaterialAbi,
} from '../src/render/materialAbi.js';
import { invalidateResidencyContextGeneration } from '../src/render/residencyManager.js';

const MAT_BASE = [
  'MeshStandardMaterial',
  '',
  ...Array(25).fill(''),
  '',
  1,
  0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
  0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
  '', '', '', '', '',
  0, 0,
];
const GEO_BASE = ['normal.3', 'uv.2', ...Array(7).fill('')];
const FLAGS_BASE = Array(8).fill(0);
const expectedSig = (mat = MAT_BASE, geo = GEO_BASE, flags = FLAGS_BASE) =>
  [...mat, ...geo, ...flags].join('|');

function fakeMaterial() {
  return { type: 'MeshStandardMaterial', blending: 1, side: 0, version: 1 };
}

function fakeGeometry() {
  return {
    attributes: { normal: { itemSize: 3 }, uv: { itemSize: 2 } },
    morphAttributes: {},
  };
}

test('before-literal: plain fake material/object mints the hand-derived signature', () => {
  assert.equal(MAT_BASE.length, 56);
  const material = fakeMaterial();
  const object = { geometry: fakeGeometry() };
  assert.equal(canonicalProgramSpecimenSignature(material, object), expectedSig());
  // Repeat draws return the identical bytes.
  assert.equal(canonicalProgramSpecimenSignature(material, object), expectedSig());
});

test('flip matrix: define, texture channel, scalar, skinning, instancing change and revert exactly', () => {
  const material = fakeMaterial();
  const plain = { geometry: fakeGeometry() };

  // Defines in-place (no version bump): JSON component inserted after the 56 material parts.
  material.defines = { SF_L11: 'on' };
  const withDefine = [...MAT_BASE, '{"SF_L11":"on"}'];
  assert.equal(canonicalProgramSpecimenSignature(material, plain), expectedSig(withDefine));
  material.defines = undefined;
  assert.equal(canonicalProgramSpecimenSignature(material, plain), expectedSig());

  // Texture slot channel: slot index 2 is 'map' (type, custom, slots...).
  material.map = { channel: 2 };
  const withMap = [...MAT_BASE];
  withMap[2] = 'map.2';
  assert.equal(canonicalProgramSpecimenSignature(material, plain), expectedSig(withMap));
  material.map = undefined;
  assert.equal(canonicalProgramSpecimenSignature(material, plain), expectedSig());

  // Scalar flip: index 30 is transparent (28 blending, 29 side, 30 transparent).
  material.transparent = true;
  const withTransparent = [...MAT_BASE];
  withTransparent[30] = 1;
  assert.equal(canonicalProgramSpecimenSignature(material, plain), expectedSig(withTransparent));
  material.transparent = false;
  assert.equal(canonicalProgramSpecimenSignature(material, plain), expectedSig());

  // Skinning toggle is an object flag (flags index 4).
  const skinned = { geometry: plain.geometry, isSkinnedMesh: true };
  assert.equal(
    canonicalProgramSpecimenSignature(material, skinned),
    expectedSig(MAT_BASE, GEO_BASE, [0, 0, 0, 0, 1, 0, 0, 0]),
  );

  // Instancing toggle (flags index 0), with and without instance colour (index 1).
  const instanced = { geometry: plain.geometry, isInstancedMesh: true };
  assert.equal(
    canonicalProgramSpecimenSignature(material, instanced),
    expectedSig(MAT_BASE, GEO_BASE, [1, 0, 0, 0, 0, 0, 0, 0]),
  );
  const instancedColor = {
    geometry: plain.geometry, isInstancedMesh: true, instanceColor: { itemSize: 3 },
  };
  assert.equal(
    canonicalProgramSpecimenSignature(material, instancedColor),
    expectedSig(MAT_BASE, GEO_BASE, [1, 'ic.3', 0, 0, 0, 0, 0, 0]),
  );
  assert.equal(canonicalProgramSpecimenSignature(material, plain), expectedSig());
});

test('irrelevant field flips do not change the signature', () => {
  const material = fakeMaterial();
  const object = { geometry: fakeGeometry() };
  const before = canonicalProgramSpecimenSignature(material, object);
  material.opacity = 0.25;
  material.name = 'renamed';
  material.roughness = 0.9;
  material.color = { r: 1, g: 0, b: 0 };
  material.userData = { unrelated: true };
  material.version = 1;
  assert.equal(canonicalProgramSpecimenSignature(material, object), before);
  assert.equal(before, expectedSig());
});

test('null axes preserved', () => {
  assert.equal(canonicalProgramSpecimenSignature(null, {}), null);
  assert.equal(canonicalProgramSpecimenSignature(fakeMaterial(), null), null);
  const instancedMorph = {
    isInstancedMesh: true, morphTexture: {}, geometry: fakeGeometry(),
  };
  assert.equal(canonicalProgramSpecimenSignature(fakeMaterial(), instancedMorph), null);
});

function countedMaterial() {
  let calls = 0;
  const material = new THREE.MeshStandardMaterial();
  material.customProgramCacheKey = () => { calls += 1; return 'sf-l11-counted'; };
  return { material, calls: () => calls };
}

function geometryWith(extra = {}) {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(9), 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(9), 3));
  geometry.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(6), 2));
  for (const [name, itemSize] of Object.entries(extra)) {
    geometry.setAttribute(name, new THREE.BufferAttribute(new Float32Array(3 * itemSize), itemSize));
  }
  return geometry;
}

test('distinct meshes sharing one material build the material component once', () => {
  const { material, calls } = countedMaterial();
  const meshA = new THREE.Mesh(geometryWith(), material);
  const meshB = new THREE.Mesh(geometryWith(), material);
  const meshC = new THREE.Mesh(geometryWith({ tangent: 4 }), material);

  const sigA = canonicalProgramSpecimenSignature(material, meshA);
  assert.equal(calls(), 1);
  const sigB = canonicalProgramSpecimenSignature(material, meshB);
  assert.equal(sigB, sigA, 'distinct meshes, same material+axes: identical signature');
  assert.equal(calls(), 1, 'material component built once across meshes');
  for (let i = 0; i < 5; i += 1) canonicalProgramSpecimenSignature(material, meshA);
  assert.equal(calls(), 1, 'repeat draws stay at one build');

  const sigC = canonicalProgramSpecimenSignature(material, meshC);
  assert.notEqual(sigC, sigA, 'geometry axis still separates signatures');
  assert.ok(sigC.includes('tangent.4'));
  assert.equal(calls(), 1, 'geometry change does not rebuild the material component');
});

test('material revision bump rebuilds (same bytes); field+revision flip changes bytes and reverts', () => {
  const { material, calls } = countedMaterial();
  const mesh = new THREE.Mesh(geometryWith(), material);
  const base = canonicalProgramSpecimenSignature(material, mesh);
  assert.equal(calls(), 1);

  material.needsUpdate = true;
  assert.equal(canonicalProgramSpecimenSignature(material, mesh), base,
    'pure revision bump: version is not a signature component, bytes unchanged');
  assert.equal(calls(), 2, 'revision bump invalidates the factored component');

  material.vertexColors = true;
  material.needsUpdate = true;
  assert.notEqual(canonicalProgramSpecimenSignature(material, mesh), base);
  assert.equal(calls(), 3);

  material.vertexColors = false;
  material.needsUpdate = true;
  assert.equal(canonicalProgramSpecimenSignature(material, mesh), base,
    'reverting the field restores the prior key');
  assert.equal(calls(), 4);
});

test('defines mutation without a version bump changes the key and reverts', () => {
  const { material, calls } = countedMaterial();
  const mesh = new THREE.Mesh(geometryWith(), material);
  const base = canonicalProgramSpecimenSignature(material, mesh);
  assert.equal(calls(), 1);

  const originalDefines = material.defines;
  material.defines = { ...(originalDefines || {}), SF_L11: '1' };
  const flipped = canonicalProgramSpecimenSignature(material, mesh);
  assert.notEqual(flipped, base);
  assert.ok(flipped.includes('"SF_L11":"1"'));
  assert.equal(calls(), 2);

  material.defines.SF_L11 = '2';
  const mutated = canonicalProgramSpecimenSignature(material, mesh);
  assert.notEqual(mutated, flipped);
  assert.ok(mutated.includes('"SF_L11":"2"'));
  assert.equal(calls(), 3, 'in-place defines mutation invalidates without a version bump');

  material.defines = originalDefines;
  assert.equal(canonicalProgramSpecimenSignature(material, mesh), base);
  assert.equal(calls(), 4);
});

test('device change rebuilds with identical bytes; specimen clear also invalidates', () => {
  const { material, calls } = countedMaterial();
  const mesh = new THREE.Mesh(geometryWith(), material);
  const base = canonicalProgramSpecimenSignature(material, mesh);
  assert.equal(calls(), 1);

  invalidateResidencyContextGeneration();
  assert.equal(canonicalProgramSpecimenSignature(material, mesh), base,
    'device generation is not a signature component, bytes unchanged');
  assert.equal(calls(), 2, 'device change invalidates the factored components');
  assert.equal(canonicalProgramSpecimenSignature(material, mesh), base);
  assert.equal(calls(), 2);

  clearCanonicalProgramSpecimens();
  assert.equal(canonicalProgramSpecimenSignature(material, mesh), base);
  assert.equal(calls(), 3, 'context-loss clear invalidates the factored components');
});

const ABI_BASE = 'standard|opaque|no-transmission|no-vertex-colors|no-alpha|no-map';

function fakeAbiMaterial() {
  return {
    isMeshStandardMaterial: true,
    type: 'MeshStandardMaterial',
    transparent: false,
    opacity: 1,
    transmission: 0,
    vertexColors: false,
    alphaTest: 0,
  };
}

test('abi features: before-literal and repeat/distinct-material identity', () => {
  const material = fakeAbiMaterial();
  assert.equal(materialAbiShaderFeatures(material), ABI_BASE);
  assert.equal(materialAbiShaderFeatures(material), ABI_BASE);
  assert.equal(materialAbiShaderFeatures(fakeAbiMaterial()), ABI_BASE);
  assert.equal(materialAbiShaderFeatures(null), ABI_BASE);
});

test('abi features flip matrix: maps, opacity, transmission, vertex colors, alpha, class; irrelevant stable', () => {
  const material = fakeAbiMaterial();
  const set = (patch) => { Object.assign(material, patch); return materialAbiShaderFeatures(material); };

  assert.equal(set({ map: {} }),
    'standard|opaque|no-transmission|no-vertex-colors|no-alpha|map');
  assert.equal(set({ normalMap: {}, envMap: {} }),
    'standard|opaque|no-transmission|no-vertex-colors|no-alpha|map,normal,env');
  material.map = undefined; material.normalMap = undefined; material.envMap = undefined;
  assert.equal(materialAbiShaderFeatures(material), ABI_BASE);

  assert.equal(set({ transparent: true }),
    'standard|transparent|no-transmission|no-vertex-colors|no-alpha|no-map');
  assert.equal(set({ transparent: false }), ABI_BASE);
  assert.equal(set({ opacity: 0.5 }),
    'standard|transparent|no-transmission|no-vertex-colors|no-alpha|no-map');
  assert.equal(set({ opacity: 1 }), ABI_BASE);

  assert.equal(set({ transmission: 0.7 }),
    'standard|opaque|transmission|no-vertex-colors|no-alpha|no-map');
  assert.equal(set({ transmission: 0 }), ABI_BASE);

  assert.equal(set({ vertexColors: true }),
    'standard|opaque|no-transmission|vertex-colors|no-alpha|no-map');
  assert.equal(set({ vertexColors: false }), ABI_BASE);

  assert.equal(set({ alphaTest: 0.5 }),
    'standard|opaque|no-transmission|no-vertex-colors|alpha-test:0.5|no-map');
  assert.equal(set({ alphaTest: 0 }), ABI_BASE);

  material.isMeshStandardMaterial = false;
  material.isMeshPhysicalMaterial = true;
  assert.equal(materialAbiShaderFeatures(material),
    'physical|opaque|no-transmission|no-vertex-colors|no-alpha|no-map');
  material.isMeshPhysicalMaterial = false;
  material.isMeshStandardMaterial = true;
  assert.equal(materialAbiShaderFeatures(material), ABI_BASE);

  material.roughness = 0.9;
  material.name = 'renamed';
  material.emissiveIntensity = 3;
  assert.equal(materialAbiShaderFeatures(material), ABI_BASE,
    'irrelevant fields do not change the feature string');
});

test('abi family key and normalize stamps unchanged', () => {
  assert.equal(materialProgramFamilyKey('opaque_hull'),
    'abi1|opaque_hull|standard|lit|standard|opaque|no-transmission|no-vertex-colors|no-alpha');
  const material = fakeAbiMaterial();
  material.userData = {};
  normalizeMaterialAbi(material, null);
  assert.equal(material.userData.spacefaceMaterialAbi, 'opaque_hull');
  assert.equal(material.userData.spacefaceProgramFamily,
    'abi1|opaque_hull|unmapped|lit|standard|opaque|no-transmission|no-vertex-colors|no-alpha|no-map');
  assert.equal(material.userData.spacefaceMaterialAbiVersion, 1);
  normalizeMaterialAbi(material, null);
  assert.equal(material.userData.spacefaceProgramFamily,
    'abi1|opaque_hull|unmapped|lit|standard|opaque|no-transmission|no-vertex-colors|no-alpha|no-map');
});

// --- L11 round-2 validation-flip pins (additive) -------------------------------
// Derivations from src/render/programCanon.js (current lines):
//  - Material build (271-315): parts = [type (274), customProgramCacheKey() (276-278),
//    25 texture slots (283-288), env (289-292), 28 scalars (294)] -> MAT_BASE indices
//    0 type, 1 custom, 2-26 slots, 27 env, 28-55 scalars. Env part is exactly
//    `env.${envMap.mapping}.${envMap.image && envMap.image.height || 0}` (290-292),
//    or '' when envMap is falsy.
//  - Material validation (328-333): envMap identity (329), then, when present,
//    mapping (331) and image height (332) against the cached entry.
//  - Geometry build (374-382): 9 attribute parts (369-373), then for each morph name
//    in Object.keys(morphAttributes).sort() order (375) one part
//    `morph.${name}.${Array.isArray(list) ? list.length : 0}` (379-381).
//  - Geometry validation (401-408): morph key count (402), hasOwnProperty for each
//    cached name (404-405), per-name list length (406-407).
//  - Count seam: a counted customProgramCacheKey below is invoked once per material
//    build (276-278) and never on a validated hit (357-358); validation only compares
//    its identity (321). There is no geometry count hook anywhere in
//    buildSpecimenGeometryComponent/specimenGeometryComponent (365-422), so a geometry
//    rebuild is proven by the signature bytes changing (a hit returns the cached
//    suffix verbatim) while the material count stays put.

function countedFakeMaterial() {
  let calls = 0;
  const material = fakeMaterial();
  material.customProgramCacheKey = () => { calls += 1; return 'sf-l11-counted'; };
  return { material, calls: () => calls };
}

// Mutant walk (morph block): a validation-drop mutant (geometry validation always
// accepts the WeakMap hit, 416-417) returns the baseline suffix at the first add and
// never reaches the expected morph parts -> killed at step 1. Dropping only the count
// check (402): from the test start the baseline entry has morphNames=[] (388), so at
// the first add (zeta, below) the validation loop (403) iterates zero cached names
// and returns true (409) -> the stale baseline suffix is returned -> killed at the
// first-add assert, and the [zeta] entry is never established. Dropping only
// the per-name length check (407) lets beta length 2->3 validate -> killed at the
// push. Dropping only hasOwnProperty (405): the length-2 alpha->beta rename survives
// because a missing name reads length 0 !== cached 2 and so rebuilds correctly; the
// length-0 gamma->delta rename below is the kill -- the missing gamma reads length
// 0 === cached 0, so the mutant returns stale morph.gamma.0 instead of morph.delta.0.
// A build-drop mutant (no morph parts, 379-381) fails every morph literal even
// after a legitimate rebuild. Rename (same count, same length-2 list) changes bytes
// only because the cached-name lookup (404-407) misses alpha under the new keys.
test('morph flips on one signed geometry: add/sort, rename, length, remove, morphless control', () => {
  const { material, calls } = countedFakeMaterial();
  // Custom part: build 276-278 -> String(customProgramCacheKey() || '') at index 1.
  const matCounted = [...MAT_BASE];
  matCounted[1] = 'sf-l11-counted';
  const geometry = fakeGeometry(); // morphAttributes: {} (test fixture, line ~49)
  const object = { geometry };
  const sign = () => canonicalProgramSpecimenSignature(material, object);
  const morphlessControl = { geometry: fakeGeometry() };

  // Baseline: morph {} contributes no parts (374-382 loop over zero sorted keys).
  const baseline = sign();
  assert.equal(baseline, expectedSig(matCounted));
  assert.equal(calls(), 1);
  assert.equal(canonicalProgramSpecimenSignature(material, morphlessControl),
    expectedSig(matCounted), 'morphless control starts at the baseline bytes');

  // Add one morph (count 0->1): part appended after the 9 geometry attributes (381).
  geometry.morphAttributes.zeta = [{}];
  assert.equal(sign(), expectedSig(matCounted, [...GEO_BASE, 'morph.zeta.1']));
  assert.equal(calls(), 1, 'geometry rebuild has no counter and does not rebuild the material');
  assert.equal(canonicalProgramSpecimenSignature(material, morphlessControl),
    expectedSig(matCounted), 'morphless control unchanged by the other geometry flip');

  // Add a second morph inserted after zeta: sorted order (375) puts alpha first.
  const alphaList = [{}, {}];
  geometry.morphAttributes.alpha = alphaList;
  assert.equal(sign(), expectedSig(matCounted, [...GEO_BASE, 'morph.alpha.2', 'morph.zeta.1']));
  assert.equal(calls(), 1);

  // Rename alpha -> beta reusing the same length-2 list: sorted beta,zeta (375).
  delete geometry.morphAttributes.alpha;
  geometry.morphAttributes.beta = alphaList;
  assert.equal(sign(), expectedSig(matCounted, [...GEO_BASE, 'morph.beta.2', 'morph.zeta.1']));
  assert.equal(calls(), 1);

  // Length-0 rename: add gamma=[] then rename gamma -> delta=[] (same count,
  // same length 0). Correct code fails hasOwnProperty (405) for gamma and
  // rebuilds morph.delta.0; dropping only (405) reads the missing gamma as
  // length 0 === cached 0 and returns the stale morph.gamma.0 suffix.
  geometry.morphAttributes.gamma = [];
  assert.equal(sign(), expectedSig(matCounted, [...GEO_BASE, 'morph.beta.2', 'morph.gamma.0', 'morph.zeta.1']));
  assert.equal(calls(), 1, 'geometry rebuild does not rebuild the material component');
  delete geometry.morphAttributes.gamma;
  geometry.morphAttributes.delta = [];
  assert.equal(sign(), expectedSig(matCounted, [...GEO_BASE, 'morph.beta.2', 'morph.delta.0', 'morph.zeta.1']),
    'length-0 rename rebuilds to morph.delta.0, not the stale morph.gamma.0');
  assert.equal(calls(), 1, 'material custom calls() unchanged across the length-0 rename: geometry-side rebuild only');
  // Remove delta so the beta push/removal sequence below stays exact.
  delete geometry.morphAttributes.delta;
  assert.equal(sign(), expectedSig(matCounted, [...GEO_BASE, 'morph.beta.2', 'morph.zeta.1']));
  assert.equal(calls(), 1);

  // Length change only: same names/count, beta list 2 -> 3 (379 length, 407 check).
  alphaList.push({});
  assert.equal(sign(), expectedSig(matCounted, [...GEO_BASE, 'morph.beta.3', 'morph.zeta.1']));
  assert.equal(calls(), 1);

  // Remove beta (count 2->1): only the zeta part remains.
  delete geometry.morphAttributes.beta;
  assert.equal(sign(), expectedSig(matCounted, [...GEO_BASE, 'morph.zeta.1']));
  assert.equal(calls(), 1);

  // Remove the last morph: bytes revert exactly to the signed baseline.
  delete geometry.morphAttributes.zeta;
  assert.equal(sign(), baseline);
  assert.equal(sign(), expectedSig(matCounted));
  assert.equal(canonicalProgramSpecimenSignature(material, morphlessControl),
    expectedSig(matCounted), 'morphless control unchanged throughout');
  assert.equal(calls(), 1);
});

// Mutant walk (env block): a validation-drop mutant returns the cached prefix at the
// first envMap add -> killed there. Dropping only the identity check (329) still
// catches the add via mapping (331, 301 vs cached undefined) but lets the removal
// validate (the `if (envMap)` block 330-333 is skipped for null) -> killed at removal.
// Dropping only mapping (331): identity and height unchanged on the same envMap
// object, so the 303 flip would return env.301.64 -> killed at the mapping flip.
// Dropping only height (332): same walk at the height flip -> killed there. A
// build-drop mutant (env part omitted, 290-292) fails the first env literal. No
// needsUpdate/version bump is used, so each calls() increment is attributable only
// to the env validation lines (328-333), never to the version check (320).
test('envMap flips on one signed material: add, mapping, height, remove', () => {
  const { material, calls } = countedFakeMaterial();
  const matCounted = [...MAT_BASE];
  matCounted[1] = 'sf-l11-counted'; // build 276-278, index 1
  assert.equal(matCounted[27], '', 'env part index 27 is empty without envMap (289-292)');
  const object = { geometry: fakeGeometry() };
  const sign = () => canonicalProgramSpecimenSignature(material, object);
  const withEnvPart = (part) => {
    const mat = [...matCounted];
    mat[27] = part; // 0 type, 1 custom, 2-26 slots (283-288), 27 env (290-292)
    return expectedSig(mat);
  };

  // Baseline, no envMap: env part '' (292).
  const baseline = sign();
  assert.equal(baseline, expectedSig(matCounted));
  assert.equal(calls(), 1);
  assert.equal(sign(), baseline);
  assert.equal(calls(), 1, 'repeat sign is a validated cache hit');

  // Add envMap {mapping, image.height}: part `env.301.64` per template 290-292.
  const envMap = { mapping: 301, image: { height: 64 } };
  material.envMap = envMap;
  assert.equal(sign(), withEnvPart('env.301.64'));
  assert.equal(calls(), 2, 'envMap identity flip (329) rebuilds the material component');

  // Mapping flip only, same envMap object and height: `env.303.64` (331 check).
  envMap.mapping = 303;
  assert.equal(sign(), withEnvPart('env.303.64'));
  assert.equal(calls(), 3, 'mapping-only flip (331) rebuilds');

  // Height flip only, same envMap/image objects: `env.303.128` (332 check).
  envMap.image.height = 128;
  assert.equal(sign(), withEnvPart('env.303.128'));
  assert.equal(calls(), 4, 'height-only flip (332) rebuilds');
  assert.equal(sign(), withEnvPart('env.303.128'));
  assert.equal(calls(), 4, 'repeat sign is a validated cache hit');

  // Remove envMap: bytes revert exactly to the no-env baseline (292 '').
  material.envMap = undefined;
  assert.equal(sign(), baseline);
  assert.equal(sign(), expectedSig(matCounted));
  assert.equal(calls(), 5, 'envMap removal (329) rebuilds');
});
