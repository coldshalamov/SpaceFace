// Debris / cargo lane — authored fragment families.
//
// The bar these tests hold: four genuinely distinct authored constructions with their own material
// response, solid matter that never becomes a light, bounded pools, a single impacts entry point
// that obeys the unsigned-axis rule, and a collection beat carried by the object rather than by a
// firework thrown around where it used to be.

import assert from 'node:assert/strict';
import test from 'node:test';

import * as THREE from 'three';

import {
  FRAGMENT_ATLAS_SIZE,
  FRAGMENT_DETAIL,
  FRAGMENT_FAMILY,
  FRAGMENT_FAMILY_LIST,
  buildFragmentGeometry,
  createFragmentAtlas,
  createFragmentMaterial,
  fragmentBandRect,
  resolveFragmentFamily,
  sampleFragmentSurface,
} from '../src/render/vfx/fragmentFamilies.js';
import { createGpuParticlePool } from '../src/render/vfx/gpuParticlePool.js';
import { makeImpactRecord, createImpactRecord } from '../src/render/combat/impactEventRecord.js';
import {
  resolveIntakeAlignment,
  resolveIntakeStretch,
  resolveIntakeYaw,
  TRACTOR_INTAKE_RANGE_WU,
} from '../src/render/pickupMotionPresentation.js';
import { createPickupMotionTracker } from './helpers/pickupMotionHarness.mjs';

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

test('tumbling hull plates are closed and keep raw steel at the tear on both faces', () => {
  const bare = fragmentBandRect('metal', 'bare');
  for (const [detail, budget] of [['near', 112], ['far', 40]]) {
    const geo = buildFragmentGeometry('metal', { detail });
    const { position: p, uv } = geo.attributes;
    assert.ok(p.count / 3 <= budget);
    assert.equal(geo.groups.length, 0, 'one instanced material');
    const edges = new Set();
    const area = [0, 0], exposed = [0, 0];
    const point = i => [p.getX(i), p.getY(i), p.getZ(i)].join(',');
    for (let i = 0; i < p.count; i += 3) {
      for (let j = 0; j < 3; j++) {
        const a = point(i + j), b = point(i + (j + 1) % 3);
        if (!edges.delete(b + '/' + a)) edges.add(a + '/' + b);
      }
      // Signed XZ projection separates the skin and back and ignores the thin side walls.
      const span = (p.getX(i + 1) - p.getX(i)) * (p.getZ(i + 2) - p.getZ(i))
        - (p.getZ(i + 1) - p.getZ(i)) * (p.getX(i + 2) - p.getX(i));
      const face = span < 0 ? 0 : 1;
      area[face] += Math.abs(span);
      if (uv.getY(i) >= bare.v0 && uv.getY(i) <= bare.v1) exposed[face] += Math.abs(span);
    }
    assert.equal(edges.size, 0, 'every edge has an oppositely wound neighbour');
    for (const face of [0, 1]) {
      assert.ok(exposed[face] / area[face] < 0.15, 'no full-face silver cap');
      if (detail === 'near') assert.ok(exposed[face] > 0, 'the ripped lip catches light');
    }
    geo.dispose();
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

test('broken rims and side walls use two dimensions of the atlas at both distances', () => {
  for (const family of FRAGMENT_FAMILY_LIST) {
    for (const detail of Object.values(FRAGMENT_DETAIL)) {
      const geo = buildFragmentGeometry(family, { detail });
      const { position: p, normal, uv } = geo.attributes;
      for (let i = 0; i < uv.count; i += 3) {
        const cross = (uv.getX(i+1) - uv.getX(i)) * (uv.getY(i+2) - uv.getY(i))
          - (uv.getX(i+2) - uv.getX(i)) * (uv.getY(i+1) - uv.getY(i));
        assert.ok(Math.abs(cross) > 1e-6, family + ' ' + detail + ' collapsed UV at ' + i);
        if (family === 'stone') {
          const dot = p.getX(i) * normal.getX(i) + p.getY(i) * normal.getY(i) + p.getZ(i) * normal.getZ(i);
          assert.ok(dot > 0, 'the spalled block presents its outer faces to the light');
        }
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
// Runtime behaviour
// ---------------------------------------------------------------------------------------------

test('mining and collision share one opaque stone draw, cargo keeps its authored panel', (t) => {
  const scene = new THREE.Scene();
  const pool = createGpuParticlePool(scene, { fragments: true });
  t.after(() => pool.dispose());
  const deck = pool.fragments;
  pool.advance(1);
  pool.commit();
  assert.equal(deck.count(), 0);
  const draws = scene.children.length;
  deck.spawnMiningEjecta(1, 0, 2, 1, 0, 0, 6);
  deck.spawnCollisionSpall(1, 0, 2, 0, 0, 1, 5);
  deck.spawnExplosion(10, 0, 10, 30, { cargoShare: 0.6 });
  pool.advance(0.05);
  pool.commit();
  assert.equal(scene.children.length, draws);
  assert.equal(pool.families.stone.mesh.count, 11);
  assert.ok(pool.families.cargo.mesh.count > 0);
  assert.ok(pool.families.metal.mesh.count > 0);
  const atlas = deck.atlas;
  for (const f of deck.families) {
    assert.equal(f.mesh.isInstancedMesh, true);
    assert.equal(f.material.isMeshStandardMaterial, true);
    assert.equal(f.material.map, atlas.albedo);
    assert.equal(f.material.roughnessMap, atlas.surface);
    assert.equal(f.material.emissiveIntensity, 0);
    assert.equal(f.material.transparent, false);
    assert.ok(f.geometry.attributes.position.count > 6);
    assert.equal(f.material.visible, f.mesh.count > 0);
    assert.equal(f.mesh.userData.entity, undefined);
  }
  pool.advance(2.5);
  pool.commit();
  assert.equal(deck.count(), 0);
  assert.ok(deck.families.every(f => f.mesh.count === 0 && !f.material.visible));
});

test('the signed face ejects outward, while a solver axis throws balanced halves', (t) => {
  const pool = createGpuParticlePool(new THREE.Scene(), { fragments: true });
  t.after(() => pool.dispose());
  const rec = createImpactRecord();
  const deck = pool.fragments;
  for (const axisSigned of [true, false]) {
    makeImpactRecord(rec, {
      x: 5, y: 0, z: 9, nx: 1, ny: 0, nz: 0, axisSigned, severity: 0.8,
      materialId: 'hull', radiusWU: 3, simTime: 2,
    });
    assert.ok(deck.emitFromImpact(rec) > 0);
    pool.advance(0.1);
    pool.commit();
    const count = pool.liveCount('metal');
    let right = 0;
    for (let i = 0; i < count; i++) if (pool.evaluate('metal', i).x > 5) right++;
    assert.equal(right, axisSigned ? count : count / 2);
    pool.clear();
  }
  makeImpactRecord(rec, { x: 0, y: 0, z: 0, nx: 1, ny: 0, nz: 0, axisSigned: true,
    severity: 0.7, materialId: 'ice', radiusWU: 2, simTime: 3 });
  const ice = deck.emitFromImpact(rec);
  assert.ok(ice > 0);
  assert.equal(pool.liveCount('ice'), ice);
  makeImpactRecord(rec, { x: 0, y: 0, z: 0, nx: 0, ny: 1, nz: 0, axisSigned: true,
    severity: 1, materialId: 'shield', radiusWU: 4, simTime: 4 });
  assert.equal(deck.emitFromImpact(rec), 0);
  for (const bad of [null, undefined, {}, { materialId: 'hull', severity: NaN }]) {
    assert.equal(deck.emitFromImpact(bad), 0);
  }
  assert.equal(deck.count(), ice);
});

// ---------------------------------------------------------------------------------------------
// Collection: the object arriving
// ---------------------------------------------------------------------------------------------

test('intake alignment is bounded, monotone and absent until the last stretch', () => {
  assert.equal(resolveIntakeAlignment(9999), 0);
  assert.equal(resolveIntakeAlignment(TRACTOR_INTAKE_RANGE_WU), 0);
  assert.equal(resolveIntakeAlignment(Number.NaN), 0);
  assert.equal(resolveIntakeAlignment(0), 1);
  let previous = 0;
  for (let d = TRACTOR_INTAKE_RANGE_WU; d >= 0; d -= 1) {
    const a = resolveIntakeAlignment(d);
    assert.ok(a >= previous - 1e-9, 'alignment hardens as the drop closes');
    assert.ok(a >= 0 && a <= 1, 'alignment bounded');
    previous = a;
  }
});

test('the intake squeezes across the throat and draws out along the approach', () => {
  const idle = resolveIntakeStretch(0);
  assert.equal(idle.transverse, 1);
  assert.equal(idle.along, 1);
  const deep = resolveIntakeStretch(1);
  assert.ok(deep.transverse < 1, 'squeezed across the throat');
  assert.ok(deep.along > 1, 'drawn out along the approach');
  assert.ok(deep.transverse > 0.5 && deep.along < 1.6, 'anisotropy stays believable');
  const out = { transverse: 0, along: 0 };
  assert.equal(resolveIntakeStretch(0.5, out), out, 'out-param reused, no per-frame allocation');
  // The yaw points the body's local +Z at the collector.
  const yaw = resolveIntakeYaw(1, 0);
  assert.ok(Math.abs(Math.sin(yaw) - 1) < 1e-9 && Math.abs(Math.cos(yaw)) < 1e-9);
});

test('a collected drop settles, turns to the scoop and is drawn in, with no firework', () => {
  const tracker = createPickupMotionTracker();
  const player = { pos: { x: 0, z: 0 } };
  const mesh = {
    userData: {},
    children: [],
    rotation: { x: 0, y: 0, z: 0 },
    position: { x: 0, y: 0, z: 0 },
    scale: { x: 1, y: 1, z: 1, set(x, y, z) { this.x = x; this.y = y; this.z = z; }, setScalar(v) { this.x = v; this.y = v; this.z = v; } },
  };

  // Far out: the drop tumbles freely on all three axes.
  const far = { id: 'far-drop', pos: { x: 260, z: 0 } };
  for (let i = 0; i < 30; i++) tracker.updatePickupMotion(far, mesh, i * 0.016, 0.016, player);
  assert.notEqual(mesh.rotation.x, 0, 'free tumble uses pitch');
  assert.notEqual(mesh.rotation.z, 0, 'free tumble uses roll');

  // At the scoop: pitch and roll are handed to the intake and the body faces the collector.
  const close = { id: 'close-drop', pos: { x: 7, z: 0 } };
  const closeMesh = {
    userData: {},
    children: [],
    rotation: { x: 0, y: 0, z: 0 },
    position: { x: 0, y: 0, z: 0 },
    scale: { x: 1, y: 1, z: 1, set(x, y, z) { this.x = x; this.y = y; this.z = z; }, setScalar(v) { this.x = v; this.y = v; this.z = v; } },
  };
  for (let i = 0; i < 90; i++) tracker.updatePickupMotion(close, closeMesh, i * 0.016, 0.016, player);
  assert.ok(Math.abs(closeMesh.rotation.x) < 0.2, 'the chaotic pitch settles into the intake');
  assert.ok(Math.abs(closeMesh.rotation.z) < 0.2, 'the chaotic roll settles into the intake');
  const expectedYaw = resolveIntakeYaw(-7, 0);
  const delta = Math.atan2(Math.sin(closeMesh.rotation.y - expectedYaw), Math.cos(closeMesh.rotation.y - expectedYaw));
  assert.ok(Math.abs(delta) < 0.25, 'the body has turned to face the scoop');
  assert.ok(closeMesh.scale.z > closeMesh.scale.x, 'drawn in lengthwise, not shrunk in place');
  assert.ok(closeMesh.scale.x > 0.1, 'compression never inverts the body');

  tracker.prune(new Set());
});
