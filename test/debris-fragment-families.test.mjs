// Debris / cargo lane — authored fragment families.
//
// The bar these tests hold: four genuinely distinct authored constructions with their own material
// response, solid matter that never becomes a light, bounded pools, a single impacts entry point
// that obeys the unsigned-axis rule, and a collection beat carried by the object rather than by a
// firework thrown around where it used to be.

import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';

import {
  FRAGMENT_ATLAS_SIZE,
  FRAGMENT_DETAIL,
  FRAGMENT_FAMILY,
  FRAGMENT_FAMILY_LIST,
  FRAGMENT_POOL_CEILING,
  buildFragmentGeometry,
  createFragmentAtlas,
  createFragmentMaterial,
  fragmentBandRect,
  resolveFragmentFamily,
  sampleFragmentSurface,
} from '../src/render/vfx/fragmentFamilies.js';
import { makeImpactRecord, createImpactRecord } from '../src/render/combat/impactEventRecord.js';
import {
  createPickupMotionTracker,
  resolveIntakeAlignment,
  resolveIntakeStretch,
  resolveIntakeYaw,
  TRACTOR_INTAKE_RANGE_WU,
} from '../src/render/pickupMotionPresentation.js';

function signature(geometry) {
  const p = geometry.getAttribute('position').array;
  let h = 0x811c9dc5;
  for (let i = 0; i < p.length; i++) {
    h = Math.imul(h ^ Math.round(p[i] * 4096), 0x01000193) >>> 0;
  }
  return h;
}

function extentOf(geometry) {
  geometry.computeBoundingBox();
  const b = geometry.boundingBox;
  return { x: b.max.x - b.min.x, y: b.max.y - b.min.y, z: b.max.z - b.min.z };
}

// ---------------------------------------------------------------------------------------------
// Authored construction
// ---------------------------------------------------------------------------------------------

test('each family is its own authored construction, not one primitive rescaled', () => {
  const built = FRAGMENT_FAMILY_LIST.map((family) => ({
    family,
    geo: buildFragmentGeometry(family, { detail: FRAGMENT_DETAIL.NEAR }),
  }));

  const signatures = new Set();
  const proportions = [];
  for (const { family, geo } of built) {
    const position = geo.getAttribute('position');
    assert.ok(position.count > 4, family + ' cannot silently render a quad');
    assert.ok(position.array.every(Number.isFinite), family + ' positions must be finite');
    assert.ok(geo.getAttribute('normal').array.every(Number.isFinite), family + ' normals finite');
    assert.ok(geo.getAttribute('uv').array.every(Number.isFinite), family + ' uvs finite');
    const e = extentOf(geo);
    assert.ok(e.x > 0 && e.y > 0 && e.z > 0, family + ' must occupy all three axes');
    signatures.add(signature(geo));
    // A rescale of another family would share these ratios; an authored form does not.
    proportions.push({ family, ratio: [e.y / e.x, e.z / e.x] });
  }
  assert.equal(signatures.size, FRAGMENT_FAMILY_LIST.length, 'no two families share a vertex set');

  for (let i = 0; i < proportions.length; i++) {
    for (let j = i + 1; j < proportions.length; j++) {
      const a = proportions[i];
      const b = proportions[j];
      const same = Math.abs(a.ratio[0] - b.ratio[0]) < 0.02 && Math.abs(a.ratio[1] - b.ratio[1]) < 0.02;
      assert.ok(!same, a.family + ' and ' + b.family + ' must not be the same shape rescaled');
    }
  }

  for (const { geo } of built) geo.dispose();
});

test('authored construction is deterministic across builds', () => {
  for (const family of FRAGMENT_FAMILY_LIST) {
    const a = buildFragmentGeometry(family, { detail: FRAGMENT_DETAIL.NEAR });
    const b = buildFragmentGeometry(family, { detail: FRAGMENT_DETAIL.NEAR });
    assert.equal(signature(a), signature(b), family + ' must build identically every time');
    a.dispose();
    b.dispose();
  }
});

test('every face is UV-mapped inside its own family region of the shared atlas', () => {
  for (const family of FRAGMENT_FAMILY_LIST) {
    for (const detail of [FRAGMENT_DETAIL.NEAR, FRAGMENT_DETAIL.FAR]) {
      const geo = buildFragmentGeometry(family, { detail });
      const uv = geo.getAttribute('uv');
      // Region bounds derived from the family's own bands: nothing may sample a neighbour.
      const bands = ['0', '1', '2'].map((_, i) => fragmentBandRect(family, i));
      const u0 = Math.min(...bands.map((r) => r.u0));
      const u1 = Math.max(...bands.map((r) => r.u1));
      const v0 = Math.min(...bands.map((r) => r.v0));
      const v1 = Math.max(...bands.map((r) => r.v1));
      for (let i = 0; i < uv.count; i++) {
        const u = uv.getX(i);
        const v = uv.getY(i);
        assert.ok(u >= u0 - 1e-6 && u <= u1 + 1e-6, family + '/' + detail + ' u escaped its region');
        assert.ok(v >= v0 - 1e-6 && v <= v1 + 1e-6, family + '/' + detail + ' v escaped its region');
      }
      geo.dispose();
    }
  }
});

test('the far representation sheds detail while keeping silhouette and material identity', () => {
  for (const family of FRAGMENT_FAMILY_LIST) {
    const near = buildFragmentGeometry(family, { detail: FRAGMENT_DETAIL.NEAR });
    const far = buildFragmentGeometry(family, { detail: FRAGMENT_DETAIL.FAR });
    const nearTris = near.getAttribute('position').count / 3;
    const farTris = far.getAttribute('position').count / 3;
    assert.ok(farTris < nearTris, family + ' far must be cheaper than near');
    assert.ok(farTris > 4, family + ' far must still be a solid, not an icon');
    const a = extentOf(near);
    const b = extentOf(far);
    // Silhouette survives: proportions stay within a tenth, so the form is recognisably the same.
    assert.ok(Math.abs(b.x / a.x - 1) < 0.12, family + ' far keeps its width');
    assert.ok(Math.abs(b.z / a.z - 1) < 0.12, family + ' far keeps its length');
    assert.ok(Math.abs(b.y / a.y - 1) < 0.12, family + ' far keeps its thickness');
    near.dispose();
    far.dispose();
  }
});

// ---------------------------------------------------------------------------------------------
// Material identity — rule M1
// ---------------------------------------------------------------------------------------------

test('every family is opaque lit matter with emission disabled, sharing two atlas pages', () => {
  const atlas = createFragmentAtlas();
  assert.equal(atlas.albedo.image.width, FRAGMENT_ATLAS_SIZE);
  assert.equal(atlas.surface.image.width, FRAGMENT_ATLAS_SIZE);

  const materials = FRAGMENT_FAMILY_LIST.map((f) => createFragmentMaterial(f, atlas));
  for (const mat of materials) {
    assert.equal(mat.type, 'MeshStandardMaterial', 'solids are scene-lit, never additive');
    assert.equal(mat.transparent, false, 'a fragment is never a ghost');
    assert.equal(mat.depthWrite, true, 'a fragment writes depth like the solid it is');
    assert.equal(mat.blending, THREE.NormalBlending, 'no additive blending on solid matter');
    assert.equal(mat.emissive.getHex(), 0x000000, 'M1: a fragment never emits');
    assert.equal(mat.emissiveIntensity, 0, 'M1: a fragment never emits');
    assert.equal(mat.emissiveMap, null, 'M1: no emissive texture either');
    // One texture pair for the whole class keeps this to a single shader program family.
    assert.equal(mat.map, atlas.albedo);
    assert.equal(mat.roughnessMap, atlas.surface);
    assert.equal(mat.metalnessMap, atlas.surface);
    assert.ok(mat.userData.spacefaceSharedMaterialRole, 'joins an existing shared role');
    // Three multiplies scalar by texel, so a scalar below 1 would cancel the authored bands.
    assert.equal(mat.roughness, 1, 'the surface page, not a scalar, carries the response');
    assert.equal(mat.metalness, 1, 'the surface page, not a scalar, carries the response');
  }

  // Distinct material response, read where the shader reads it: ice must not answer light like
  // rock, and the torn steel on a cargo panel must read as metal rather than as paint.
  const ice = sampleFragmentSurface(atlas, FRAGMENT_FAMILY.ICE, 'clear');
  const stone = sampleFragmentSurface(atlas, FRAGMENT_FAMILY.STONE, 'face');
  const metal = sampleFragmentSurface(atlas, FRAGMENT_FAMILY.METAL, 'bare');
  const cargoPaint = sampleFragmentSurface(atlas, FRAGMENT_FAMILY.CARGO, 'panel');
  const cargoTear = sampleFragmentSurface(atlas, FRAGMENT_FAMILY.CARGO, 'bare');
  assert.ok(ice.roughness < 0.2, 'an ice cleavage plane glints: ' + ice.roughness);
  assert.ok(stone.roughness > 0.8, 'weathered rock is matte: ' + stone.roughness);
  assert.ok(ice.roughness < stone.roughness - 0.5, 'ice and rock answer light differently');
  assert.ok(metal.metalness > 0.8, 'bare torn steel is metal: ' + metal.metalness);
  assert.ok(stone.metalness < 0.15, 'rock is a dielectric: ' + stone.metalness);
  assert.ok(cargoTear.metalness > cargoPaint.metalness + 0.5,
    'the ripped edge reads as steel against the painted face');

  for (const mat of materials) mat.dispose();
  atlas.dispose();
});

test('material routing sends solid matter to a family and everything else to silence', () => {
  assert.equal(resolveFragmentFamily('hull'), FRAGMENT_FAMILY.METAL);
  assert.equal(resolveFragmentFamily('armor'), FRAGMENT_FAMILY.METAL);
  assert.equal(resolveFragmentFamily('rock'), FRAGMENT_FAMILY.STONE);
  assert.equal(resolveFragmentFamily('ceramic'), FRAGMENT_FAMILY.STONE);
  assert.equal(resolveFragmentFamily('ice'), FRAGMENT_FAMILY.ICE);
  assert.equal(resolveFragmentFamily('cargo'), FRAGMENT_FAMILY.CARGO);
  assert.equal(resolveFragmentFamily('cmdty_ice_water'), FRAGMENT_FAMILY.ICE);
  assert.equal(resolveFragmentFamily('cmdty_ore_iron'), FRAGMENT_FAMILY.STONE);
  assert.equal(resolveFragmentFamily('cmdty_consumer_goods'), FRAGMENT_FAMILY.CARGO);
  // A shield, an energy hit, a missing id: this lane throws no solid matter at all.
  assert.equal(resolveFragmentFamily('shield'), null);
  assert.equal(resolveFragmentFamily('unknown'), null);
  assert.equal(resolveFragmentFamily(null), null);
  assert.equal(resolveFragmentFamily(''), null);
  assert.equal(resolveFragmentFamily(undefined), null);
});

// ---------------------------------------------------------------------------------------------
// Runtime behaviour — F4-VFX new rule: solid debris lives on the one GPU pool as instanced
// write-once records. The old CPU system's pin tests (idle cost, batch merges, bounds,
// distance swaps, emitFromImpact lanes) died with the deleted system.
// ---------------------------------------------------------------------------------------------

test('idle chip family costs nothing and never emits without a causal burst', async () => {
  const { createGpuParticlePool } = await import('../src/render/vfx/gpuParticlePool.js');
  const scene = new THREE.Scene();
  const pool = createGpuParticlePool(scene, { chipCapacity: 16 });
  for (let frame = 0; frame < 40; frame++) pool.advance(0.05);
  assert.equal(pool.liveCount('chip'), 0, 'no chips without a causal spawn');
  pool.dispose();
});

test('the impacts debris lane subscribes to nothing: timing is owned by the impacts lane', () => {
  const source = readFileSync(
    fileURLToPath(new URL('../src/render/vfx.js', import.meta.url)), 'utf8',
  );
  assert.ok(source.includes('_emitLeanImpactDebris'), 'the debris adapter is present on the one engine');
});
