import assert from 'node:assert/strict';
import * as THREE from 'three';
import {
  applyRealtimeCanopyPolicy,
  canopyOpacityForTransmission,
  configureRealtimeCanopyMaterials,
} from '../src/render/canopyMaterialPolicy.js';
import { createSurfaceResolver } from '../src/render/materials/registry.js';
import { createCrowdDraw, crowdProgramLayouts } from '../src/render/instanceLayer/bodyArchetypes.js';
import { sharedMaterialForProbe } from '../src/render/partsLibrary.js';

assert.equal(canopyOpacityForTransmission(0.6), 0.772);
assert.equal(canopyOpacityForTransmission(0), 0.78);

const root = new THREE.Group();
const canopy = new THREE.Mesh(
  new THREE.SphereGeometry(1, 8, 6),
  new THREE.MeshPhysicalMaterial({
    color: 0x163040,
    transmission: 0.6,
    ior: 1.4,
    thickness: 0.06,
    roughness: 0.1,
    clearcoat: 1,
    clearcoatRoughness: 0.08,
    opacity: 1,
  }),
);
canopy.userData.spacefaceTags = { canopy: true };
root.add(canopy);

const changed = configureRealtimeCanopyMaterials(root);
assert.equal(changed, 1);
assert.equal(canopy.material.transmission, 0);
assert.equal(canopy.material.transparent, true);
assert.equal(canopy.material.depthWrite, false);
assert.equal(canopy.material.opacity, 0.772);
assert.equal(canopy.material.clearcoat, 1, 'authored PBR clearcoat is preserved');
assert.equal(canopy.material.roughness, 0.1, 'authored roughness is preserved');
assert.equal(canopy.material.ior, 1.4, 'authored optical metadata is preserved');
assert.equal(canopy.material.thickness, 0.06, 'authored thickness is preserved');
assert.equal(canopy.material.userData.spacefaceCanopyOptics.strategy, 'environment-alpha-glass');
assert.equal(canopy.material.userData.spacefaceCanopyOptics.sourceTransmission, 0.6);
assert.equal(canopy.material.userData.spacefaceCanopyOptics.sourceIor, 1.4);
assert.equal(canopy.material.userData.spacefaceCanopyOptics.sourceThickness, 0.06);
assert.equal(configureRealtimeCanopyMaterials(root), 0, 'policy is idempotent after transmission is removed');

const hull = new THREE.MeshStandardMaterial({ color: 0xffffff });
assert.equal(applyRealtimeCanopyPolicy(hull), false, 'opaque hull materials are untouched');

// ---- Glass resolves through the same descriptor, keyed by its effective state ------------------
const geometry = new THREE.BoxGeometry(1, 1, 1);
const canopyMaterial = (color = 0x163040) => {
  const material = new THREE.MeshPhysicalMaterial({
    name: 'Material_Canopy',
    color,
    transmission: 0.6,
    ior: 1.4,
    thickness: 0.06,
    roughness: 0.1,
    clearcoat: 1,
    clearcoatRoughness: 0.08,
    opacity: 1,
    side: THREE.DoubleSide,
  });
  material.userData = { spacefaceCanopy: true, spacefaceMaterialRole: 'glass' };
  return material;
};
const rawGlass = canopyMaterial();
const glassSurface = createSurfaceResolver()(rawGlass, geometry);
assert.equal(glassSurface.direct, true, 'glass resolves through the descriptor as a direct draw');
assert.equal(glassSurface.material.source.transmission, 0, 'descriptor applies the canopy policy');
assert.equal(glassSurface.material.source.transparent, true);
assert.equal(glassSurface.material.source.depthWrite, false);
assert.equal(glassSurface.material.source.opacity, 0.772);
assert.equal(glassSurface.material.source.forceSinglePass, true, 'double-sided canopy stays single pass');
assert.equal(rawGlass.transmission, 0.6, 'resolving glass never mutates the borrowed source');

const keyOf = (patch) => {
  const material = canopyMaterial();
  Object.assign(material, patch);
  return createSurfaceResolver()(material, geometry).key;
};
const baseGlassKey = keyOf({});
assert.notEqual(keyOf({ opacity: 0.5 }), baseGlassKey, 'opacity keys the direct glass');
assert.notEqual(keyOf({ side: THREE.FrontSide }), baseGlassKey, 'side keys the direct glass');
assert.notEqual(keyOf({ color: 0x224466 }), baseGlassKey, 'effective tint keys the direct glass');
assert.notEqual(keyOf({ specularColor: new THREE.Color(0.8, 1.1, 1.4) }), baseGlassKey,
  'flight glass glint keys the direct glass');
// Alpha-blend glass outside the canopy conversion keeps its own depth policy.
const alphaGlass = (patch) => {
  const material = new THREE.MeshPhysicalMaterial({
    name: 'Material_Glass', color: 0x163040, transparent: true, opacity: 0.6, depthWrite: false,
  });
  material.userData = { spacefaceMaterialRole: 'glass' };
  Object.assign(material, patch);
  return createSurfaceResolver()(material, geometry).key;
};
assert.notEqual(alphaGlass({ depthWrite: true }), alphaGlass({}), 'depth policy keys the direct glass');
const map = new THREE.Texture();
const shiftedMap = map.clone();
shiftedMap.offset.x = 0.25;
const sampledA = canopyMaterial();
sampledA.transmissionMap = map;
const sampledB = canopyMaterial();
sampledB.transmissionMap = shiftedMap;
assert.notEqual(createSurfaceResolver()(sampledA, geometry).key,
  createSurfaceResolver()(sampledB, geometry).key, 'texture sampling keys the direct glass');

// ---- Two differently tinted canopies never share mutable values --------------------------------
const palette = { hull: '#C8D8F0', accent: '#A0C4FF', thruster: '#88AAFF', dark: '#1A3A8F' };
const warmCanopy = sharedMaterialForProbe(canopyMaterial(0x163040), { canopy: true }, palette);
const coolCanopy = sharedMaterialForProbe(canopyMaterial(0x402030), { canopy: true }, palette);
const twinCanopy = sharedMaterialForProbe(canopyMaterial(0x163040), { canopy: true }, palette);
assert.notEqual(warmCanopy, coolCanopy, 'differently tinted direct glass keeps its own material');
assert.equal(twinCanopy, warmCanopy, 'identical canopies still share one material');
const fineTint = canopyMaterial(0x163040);
fineTint.color.r += 0.00001;
assert.notEqual(sharedMaterialForProbe(fineTint, { canopy: true }, palette), warmCanopy,
  'sub-byte linear tint differences cannot share a mutable direct material');
assert.equal(warmCanopy.color.getHex(), 0x163040);
assert.equal(coolCanopy.color.getHex(), 0x402030);
for (const material of [warmCanopy, coolCanopy]) {
  assert.equal(material.transmission, 0, 'shared glass is already in its live policy state');
  assert.equal(material.transparent, true);
  assert.equal(material.depthWrite, false);
  assert.equal(material.opacity, 0.772);
}
warmCanopy.opacity = 0.5;
warmCanopy.color.setHex(0x112233);
assert.equal(coolCanopy.opacity, 0.772, 'one canopy mutation leaves the other tint untouched');
assert.equal(coolCanopy.color.getHex(), 0x402030);
assert.equal(warmCanopy.opacity, 0.5);

// ---- An animated glass variant keeps its own hook and remains independently mutable -------------
const animatedCanopy = canopyMaterial(0x163040);
animatedCanopy.onBeforeCompile = shader => { shader.uniforms.sfGlassPulse = { value: 1 }; };
const animatedShared = sharedMaterialForProbe(animatedCanopy, { canopy: true }, palette);
const plainShared = sharedMaterialForProbe(canopyMaterial(0x163040), { canopy: true }, palette);
assert.notEqual(animatedShared, plainShared, 'an animated glass variant stays independently mutable');
assert.equal(animatedShared.onBeforeCompile, animatedCanopy.onBeforeCompile);
assert.equal(sharedMaterialForProbe(animatedCanopy, { canopy: true }, palette), animatedShared,
  'a private hook shares only with its own source and does not grow the pool per fitting');
plainShared.color.setHex(0x0a1a20);
assert.equal(animatedShared.color.getHex(), 0x163040);

// ---- Transparent glass stays a sorted direct draw in the crowd path -----------------------------
const scene = new THREE.Scene();
const crowd = createCrowdDraw(scene);
const glassRootA = new THREE.Group(), glassRootB = new THREE.Group();
glassRootA.userData.kind = 'ship';
glassRootB.userData.kind = 'ship';
const glassLeafA = new THREE.Mesh(geometry, warmCanopy);
const glassLeafB = new THREE.Mesh(geometry, coolCanopy);
glassLeafA.renderOrder = 2;
glassLeafB.renderOrder = 1;
glassRootA.add(glassLeafA);
glassRootB.add(glassLeafB);
scene.add(glassRootA, glassRootB);
crowd.bind(glassRootA, null, 1, 1, 'ship');
crowd.bind(glassRootB, null, 2, 1, 'ship');
assert.equal(crowd.sync([glassRootA, glassRootB]).instances, 0,
  'transparent glass never enters the instanced carrier');
assert.equal(scene.children.filter(mesh => mesh.isInstancedMesh || mesh.isBatchedMesh).length, 0);
assert.equal(glassLeafA.material, warmCanopy);
assert.equal(glassLeafB.material, coolCanopy);
assert.equal(glassLeafA.layers.mask, 1);
assert.equal(glassLeafB.layers.mask, 1);
assert.equal(glassLeafA.renderOrder, 2, 'transparent draw order is preserved');
assert.equal(glassLeafB.renderOrder, 1);
crowd.dispose();

// ---- Package warmup derives the live glass pipeline through the same descriptor -----------------
const warmRoot = new THREE.Group();
warmRoot.userData.kind = 'ship';
const packageGlass = canopyMaterial(0x163040);
warmRoot.add(new THREE.Mesh(geometry, packageGlass));
const packageWarm = crowdProgramLayouts([warmRoot], { packages: true });
assert.equal(packageWarm.draws.length, 1);
assert.equal(packageWarm.draws[0].isMesh, true);
assert.equal(packageWarm.draws[0].isInstancedMesh, undefined);
assert.equal(packageWarm.draws[0].material.transmission, 0);
assert.equal(packageWarm.draws[0].material.opacity, 0.772);
assert.equal(packageWarm.draws[0].material.transparent, true);
assert.equal(packageWarm.draws[0].material.depthWrite, false);
assert.equal(packageGlass.transmission, 0.6, 'package warmup leaves the borrowed glass untouched');
packageWarm.dispose();
const liveWarm = crowdProgramLayouts([warmRoot]);
assert.equal(liveWarm.draws.length, 0, 'live composed glass is already direct and needs no carrier');
liveWarm.dispose();
geometry.dispose();

console.log('canopy-material-policy: PASS');
