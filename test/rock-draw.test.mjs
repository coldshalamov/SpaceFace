// Procedural rocks: which surface each type draws with, what the leaf warm group mounts, and that
// every rock shape keeps its own upload record.
import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { readFileSync } from 'node:fs';
import jpeg from 'jpeg-js';
import { ROCK_TRIPLANAR_FAMILIES } from '../src/render/rockTriplanar.js';

import {
  asteroidLeafResources, asteroidVisualExemplarSpecs, buildAsteroidLeafWarmGroup, createVisualFactory,
} from '../src/render/visualFactory.js';
import { preloadRockSurfaceLibrary } from '../src/render/rockSurfaceLibrary.js';
import { buildAsteroidGeometry } from '../src/render/asteroidGeometry.js';
import { createAsteroidMotionTracker } from '../src/render/asteroidMotionPresentation.js';
import { THE_MILL } from '../src/data/environmentalMachinery.js';
import { geometryGpuResident, stampGeometryGpuResident } from '../src/render/gpuResidency.js';

// An asteroid only builds once the common-rock library is ready (the same precondition the other rock tests meet).
await preloadRockSurfaceLibrary(null, { loadTexture: async () => new THREE.Texture() });

const build = (spec) => {
  const root = createVisualFactory().build(spec);
  assert.notEqual(root.userData.visualBuildFailed, true, `${spec.data.typeId} must build`);
  return root;
};
const bodyMaterial = (typeId) => build({ id: 31, type: 'asteroid', radius: 12, data: { typeId } })
  .userData.asteroidInstanceBody.material;

test('Ceres millstones stay seated on the rotating pinch rim and reuse the rock finish', () => {
  const motion = createAsteroidMotionTracker();
  const ordinary = bodyMaterial('ast_common_rock');
  const bodies = [];
  for (let i = 0; i < THE_MILL.halves; i++) {
    const e = { id: 100 + i, type: 'asteroid', radius: THE_MILL.halfRadius,
      data: { typeId: 'ast_common_rock', siteAnchored: true, millId: THE_MILL.id, millHalf: i } };
    const root = build(e);
    const mesh = root.userData.asteroidInstanceBody;
    const g = mesh.geometry;
    bodies.push(g);
    assert.equal(mesh.userData.asteroidInstanceVariant, undefined);
    assert.equal(motion.updateAsteroidMotion(e, root, 50, .016), undefined);
    assert.equal(mesh.material.map, ordinary.map);
    assert.equal(mesh.material.normalMap, ordinary.normalMap);
    assert.equal(mesh.material.roughnessMap, ordinary.roughnessMap);
    assert.ok(g.index.count / 3 <= 684);
    const { position, sfGeologyPbr } = g.attributes;
    assert.ok(position.count <= 722);
    const rim = [], crown = [];
    for (let v = 0; v < position.count; v++) {
      const radius = Math.hypot(position.getX(v), position.getZ(v));
      assert.ok(radius <= 1.00001);
      if (radius > .999) rim.push(sfGeologyPbr.getY(v));
      if (position.getY(v) > .34) crown.push(sfGeologyPbr.getY(v));
    }
    assert.ok(rim.length && crown.length && Math.min(...rim) < Math.min(...crown));
    assert.ok(Math.max(...rim) - Math.min(...rim) > .4, 'only contact faces are ground smooth');
    assert.equal(mesh.rotation.x, i === 3 || i === 4 ? Math.PI : 0, 'each repeated core exposes its opposite face');
  }
  assert.equal(new Set(bodies).size, 4);
  assert.notEqual(bodies[0], bodies.at(-1));
});

test('metal, crystal, exotic and ice rocks share the one triplanar surface family', () => {
  const families = { ast_metallic: 'metal', ast_crystalline: 'crystal', ast_rare_exotic: 'exotic', ast_icy: 'ice' };
  const keys = new Set();
  for (const [typeId, family] of Object.entries(families)) {
    const material = bodyMaterial(typeId);
    assert.equal(material.userData.spacefaceTriplanarRock, family, `${typeId} rides its substance's triplanar set`);
    assert.equal(material.map, null, 'the triplanar surface needs no UV map');
    assert.equal(material.roughnessMap, null, 'its roughness comes from the shader');
    assert.ok(material.customProgramCacheKey().includes('spaceface-rock-triplanar'));
    keys.add(material.customProgramCacheKey());
  }
  assert.equal(keys.size, 1, 'one program for every triplanar rock');
});

test('the loose ice used for rope and sling draws with the prewarmed ice surface', () => {
  const material = bodyMaterial('ast_ice');
  assert.equal(material.userData.spacefaceTriplanarRock, 'ice');
  for (let variant = 0; variant < 5; variant++) {
    const loose = asteroidLeafResources('ast_ice', variant);
    const ice = asteroidLeafResources('ast_icy', variant);
    assert.equal(loose.geometry, ice.geometry);
    assert.equal(loose.material, ice.material);
  }
});

test('Ceres metal, crystal and ice keep visible grain on a close pass', () => {
  for (const typeId of ['ast_metallic', 'ast_crystalline', 'ast_icy']) {
    const material = bodyMaterial(typeId);
    const shader = { ...THREE.ShaderLib.standard, uniforms: {} };
    material.onBeforeCompile(shader, null);
    const { sfTpTile, sfTpSat, sfTpContrast, sfTpFloor } = shader.uniforms;
    const family = ROCK_TRIPLANAR_FAMILIES[material.userData.spacefaceTriplanarRock];
    const scan = jpeg.decode(readFileSync(new URL('..' + family.files.baseColor, import.meta.url)));
    assert.ok(scan.width * sfTpTile.value >= 25, typeId + ' needs at least 25 texels per world unit');

    // A high-contrast grade on an already dark scan can replace almost every
    // grain with the pigment floor. Measure the actual scan in linear light.
    const linear = Array.from({ length: 256 }, (_, i) => new THREE.Color().setRGB(
      i / 255, i / 255, i / 255, THREE.SRGBColorSpace).r);
    let clipped = 0;
    for (let i = 0; i < scan.data.length; i += 4) {
      const r = linear[scan.data[i]], g = linear[scan.data[i+1]], b = linear[scan.data[i+2]];
      const luma = .2126 * r + .7152 * g + .0722 * b;
      const peak = luma + (Math.max(r, g, b) - luma) * sfTpSat.value;
      if ((peak - .16) * sfTpContrast.value + .16 <= sfTpFloor.value) clipped++;
    }
    assert.ok(clipped < scan.width * scan.height * .20, typeId + ' loses the scan in the shadows');
  }
});

test('common rock keeps the grain in proportion across the sloped faces of every bucket', () => {
  const x = new THREE.Vector3(), y = new THREE.Vector3(), point = new THREE.Vector3();
  const u = new THREE.Vector2(), v = new THREE.Vector2(), origin = new THREE.Vector2();
  for (let variant = 0; variant < 5; variant++) {
    const { geometry } = asteroidLeafResources('ast_common_rock', variant);
    const { position, uv } = geometry.attributes, indices = geometry.index.array;
    let worst = 1;
    for (let i = 0; i < indices.length; i += 3) {
      point.fromBufferAttribute(position, indices[i]);
      origin.fromBufferAttribute(uv, indices[i]);
      x.fromBufferAttribute(position, indices[i+1]).sub(point);
      y.fromBufferAttribute(position, indices[i+2]).sub(point);
      u.fromBufferAttribute(uv, indices[i+1]).sub(origin);
      v.fromBufferAttribute(uv, indices[i+2]).sub(origin);
      // Area-normalized stretch is r + 1/r, where r is the ratio of
      // the two principal texel densities. This is independent of shape.
      const area = Math.sqrt(x.lengthSq() * y.lengthSq() - x.dot(y) ** 2);
      const stretch = u.lengthSq() * y.lengthSq() + v.lengthSq() * x.lengthSq() - 2 * u.dot(v) * x.dot(y);
      worst = Math.max(worst, stretch / (area * Math.abs(u.cross(v))));
    }
    assert.ok(worst <= 2.25 + 1 / 2.25, 'stretched mineral grain on bucket ' + variant);
  }
});

test('a tinted common rock is warmed with the same program axes as a live tinted rock', () => {
  const spec = asteroidVisualExemplarSpecs().find((row) => row.id.endsWith('ast_common_rock:tinted'));
  assert.ok(spec, 'the survival exemplar list carries a tinted common rock');
  const warmMat = build(spec).userData.asteroidInstanceBody.material;
  const liveMat = build({
    id: 52, type: 'asteroid', radius: 12, data: { typeId: 'ast_common_rock', tint: '#ffcc88' },
  }).userData.asteroidInstanceBody.material;
  assert.equal(warmMat.map, null, 'tinted common rocks keep the flat tint + noise branch');
  assert.equal(liveMat.map, null);
  assert.equal(!!warmMat.roughnessMap, !!liveMat.roughnessMap, 'the warm exemplar carries the same roughness-map axis');
  assert.equal(warmMat.vertexColors, liveMat.vertexColors);
  assert.equal(warmMat.flatShading, liveMat.flatShading);

  let mounted = 0;
  buildAsteroidLeafWarmGroup().traverse((node) => {
    if (node.userData?.rosterPrewarmLeaf === 'asteroid:ast_common_rock:tinted') mounted += 1;
  });
  assert.equal(mounted, 1, 'the leaf warm group mounts the tinted common exemplar');
});

test('two rock shapes cut from one sphere keep their own upload record', () => {
  const def = { variant: 'metal', detail: 2, displace: 0.2 };
  const first = buildAsteroidGeometry('ast_metallic', def, 0, () => 0.25);
  const second = buildAsteroidGeometry('ast_metallic', def, 1, () => 0.75);
  assert.equal(first.userData.spacefaceGeology.variantIndex, 0, 'a later shape must not rewrite an earlier one');
  assert.equal(second.userData.spacefaceGeology.variantIndex, 1);
  stampGeometryGpuResident(first);
  assert.equal(geometryGpuResident(first), true);
  assert.equal(geometryGpuResident(second), false, 'uploading one shape proves nothing about the next');
});
