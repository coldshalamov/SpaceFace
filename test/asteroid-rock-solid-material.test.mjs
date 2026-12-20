import { resolveSurfaceDescriptor } from '../src/render/materials/registry.js';
import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';

import { deriveAuthoredRuntimeTable } from '../src/render/assetLoader.js';
import { applyAuthoredMaterialProfile } from '../src/render/authoredMaterialProfiles.js';

// helios-rock-b (place_asteroid_rock_b) ships one rock facet as a glossy dark-blue
// "Material_Canopy" on LOD*_CANOPY nodes. Node-name canopy classification built that
// chunk as transparent cockpit glass, so a solid rock near Helios read see-through
// and icy. A rock asset's chunks are stone: opaque geology with the triplanar
// diffuse and the Look's rock rim, never glass.

function canopyChunkMaterial() {
  // The state makeCanopyMaterial leaves behind on a MeshPhysicalMaterial clone.
  const material = new THREE.MeshPhysicalMaterial({
    color: 0x2a3d42, roughness: 0.06, metalness: 0,
    transmission: 0.9, transparent: true, opacity: 0.85, depthWrite: false,
  });
  material.name = 'Material_Canopy';
  material.userData = { spacefaceCanopy: true };
  return material;
}

test('a rock asset profile rebuilds its canopy chunk as opaque solid geology', () => {
  const chunk = canopyChunkMaterial();
  // The shipping package table declares this chunk role 'glass'; the rock asset wins.
  assert.equal(applyAuthoredMaterialProfile(chunk, 'glass', { assetId: 'SF_PLACE_HELIOS_ROCK_B' }), true);
  assert.equal(chunk.userData.spacefaceMaterialRole, 'geology');
  assert.equal(chunk.transparent, false, 'rock is opaque, not a hologram');
  assert.equal(chunk.opacity, 1);
  assert.equal(chunk.depthWrite, true);
  assert.equal(chunk.transmission, 0);
  assert.equal(chunk.userData.spacefaceCanopy, undefined);
  assert.ok(chunk.roughness >= 0.8, `stone roughness, got ${chunk.roughness}`);
  assert.equal(chunk.userData.spacefaceTriplanarRock, 'silicate',
    'the chunk wears the rock family diffuse instead of bare glass tint');
  assert.equal(chunk.userData.spacefaceSharedMaterialRole, 'rock');
  assert.ok(chunk.userData.spacefaceIllustratedSurface,
    'the Look surface (rock fill + rim) is installed on the rebuilt stone');
});

test('the rock ice-ceramic chunk is stone too, and rock lamps stay signal', () => {
  const ice = new THREE.MeshStandardMaterial({ color: 0x5a7078, roughness: 0.7, metalness: 0 });
  ice.name = 'Material_Ceramic_ice';
  applyAuthoredMaterialProfile(ice, 'ceramic', { assetId: 'place_asteroid_rock_b' });
  assert.equal(ice.userData.spacefaceMaterialRole, 'geology');
  assert.equal(ice.transparent, false);

  const lamp = new THREE.MeshStandardMaterial({ color: 0x0a4a52, emissive: 0x19d8ff, emissiveIntensity: 1.4 });
  lamp.name = 'Material_Emissive_Cyan';
  applyAuthoredMaterialProfile(lamp, 'signal', { assetId: 'SF_PLACE_HELIOS_ROCK_C' });
  assert.equal(lamp.userData.spacefaceMaterialRole, 'signal',
    'a lamp embedded in a rock is still a lamp, not stone');
});

test('deriving the runtime table for a rock asset never flags its facet as canopy', () => {
  const scene = new THREE.Group();
  const facet = new THREE.Mesh(new THREE.BoxGeometry(2, 2, 2), canopyChunkMaterial());
  facet.name = 'LOD0_CANOPY';
  const stone = new THREE.Mesh(new THREE.BoxGeometry(2, 2, 2),
    new THREE.MeshStandardMaterial({ color: 0x6b665e, roughness: 0.92 }));
  stone.material.name = 'Material_Stone';
  stone.name = 'LOD0_Stone';
  scene.add(facet, stone);

  const table = deriveAuthoredRuntimeTable(scene, {
    url: 'assets/ships/release/render-packages/helios-rock-b/render.glb',
    slot: 'place', assetId: 'SF_PLACE_HELIOS_ROCK_B',
  });
  const canopyPrimitive = table.primitives.find((entry) => entry.name === 'LOD0_CANOPY');
  assert.ok(canopyPrimitive, 'the facet is still a shipped primitive');
  assert.equal(canopyPrimitive.canopy, false, 'rock facet is not built as canopy glass');
  assert.notEqual(canopyPrimitive.tags.canopy, true);
  const facetProfile = table.materialProfiles.find((entry) => entry.planIndex === canopyPrimitive.planIndex);
  assert.equal(facetProfile?.role, 'geology', 'the declared profile is stone, not glass');
});

test('a ship canopy keeps its glass classification untouched', () => {
  const chunk = canopyChunkMaterial();
  applyAuthoredMaterialProfile(chunk, 'glass', { assetId: 'SF_WASP_PRODUCTION_V1' });
  assert.equal(chunk.userData.spacefaceMaterialRole, 'glass');
  assert.equal(chunk.transparent, true, 'ship glass stays glass');

  const scene = new THREE.Group();
  const canopy = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), canopyChunkMaterial());
  canopy.name = 'LOD0_CANOPY';
  scene.add(canopy);
  const table = deriveAuthoredRuntimeTable(scene, {
    url: 'fixture-ship.glb', slot: 'cockpit', assetId: 'SF_WASP_PRODUCTION_V1',
  });
  assert.equal(table.primitives[0].canopy, true);
});

test('a converted canopy and matching physical stone resolve as one silicate surface', () => {
  const facet = canopyChunkMaterial();
  const stone = new THREE.MeshPhysicalMaterial({ color: 0x2a3d42, roughness: 0.06, metalness: 0 });
  stone.name = 'Material_Stone';
  const options = { assetId: 'SF_PLACE_HELIOS_ROCK_B' };
  applyAuthoredMaterialProfile(facet, 'glass', options);
  applyAuthoredMaterialProfile(stone, 'geology', options);
  const surface = resolveSurfaceDescriptor(facet);
  assert.equal(surface.family, 'silicate');
  assert.equal(surface.glass, false);
  assert.equal(surface, resolveSurfaceDescriptor(stone));
  for (const body of [facet, stone]) {
    assert.equal(body.transparent, false);
    assert.equal(body.depthWrite, true);
    const tokens = body.customProgramCacheKey().split('|');
    assert.ok(tokens.includes('spaceface-rock-triplanar-v1'));
    assert.ok(tokens.includes(body.userData.spacefaceIllustratedSurface));
    const shader = { ...THREE.ShaderLib.physical, uniforms: {} };
    body.onBeforeCompile(shader, {});
    assert.ok(shader.uniforms.sfTpFlatColor && shader.uniforms.sfFrost);
  }
  const ship = canopyChunkMaterial();
  applyAuthoredMaterialProfile(ship, 'glass', { assetId: 'SF_WASP_PRODUCTION_V1' });
  assert.equal(resolveSurfaceDescriptor(ship).glass, true);
  assert.notEqual(resolveSurfaceDescriptor(ship), surface);
});
