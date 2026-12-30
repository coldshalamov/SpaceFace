import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import * as THREE from 'three';

import {
  ROCK_SURFACE_ASSETS,
  ROCK_SURFACE_TEXTURE_REPEAT,
  finishQuarriedStone,
  getReadyRockSurfaceTextures,
  preloadRockSurfaceLibrary,
} from '../src/render/rockSurfaceLibrary.js';
import { createVisualFactory } from '../src/render/visualFactory.js';
import { entityVisualCullRadius, isOnLiveCameraView } from '../src/render/renderer.js';
import { COMMON_ROCK_UV_TRANSFORMS } from '../src/render/objectSpaceGeology.js';

function attributeFingerprint(attribute) {
  let hash = 0x811c9dc5;
  const step = Math.max(1, Math.floor(attribute.count / 257));
  for (let index = 0; index < attribute.count; index += step) {
    for (let channel = 0; channel < attribute.itemSize; channel++) {
      const value = attribute.array[index * attribute.itemSize + channel];
      const quantized = Math.round(value * 1e5) | 0;
      hash ^= quantized; hash = Math.imul(hash, 0x01000193);
    }
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

test('quarry pockets, saw cuts and bedding reuse the loaded scan and one packed ORM', () => {
  const maps = { baseColor: new THREE.Texture(), normal: new THREE.Texture(), orm: new THREE.Texture() };
  const face = (name, cool = false) => finishQuarriedStone(new THREE.MeshStandardMaterial({ name }), maps, cool);
  const saw = face('Material_Stone_quarry'), deep = face('Material_Stone_deep');
  const bed = face('Material_Stone_strata'), south = face('Material_Stone_strata', true);
  for (const mat of [saw, deep, bed, south]) {
    assert.equal(mat.map, maps.baseColor);
    assert.equal(mat.normalMap, maps.normal);
    for (const slot of ['aoMap', 'roughnessMap', 'metalnessMap']) assert.equal(mat[slot], maps.orm);
  }
  assert.ok(saw.color.r > deep.color.r && saw.normalScale.x > deep.normalScale.x);
  assert.ok(bed.color.r > bed.color.b && south.color.r < bed.color.r && south.color.b > bed.color.b);
  assert.equal(face('Material_Stone_vein').map, null);
  assert.equal(finishQuarriedStone(new THREE.MeshStandardMaterial({ name: 'Material_Stone' }), {}).map, null);
});

test('common-rock runtime maps are sourced from the packaged release tree', () => {
  for (const [role, assetUrl] of Object.entries(ROCK_SURFACE_ASSETS)) {
    assert.match(assetUrl, /^\/assets\/ships\/release\//,
      `${role} must not load from a Blender or candidate authoring directory`);
    const sourcePath = fileURLToPath(new URL(`..${assetUrl}`, import.meta.url));
    assert.equal(existsSync(sourcePath), true,
      `${role} packaged source is missing: ${sourcePath}`);
  }
});

test('failed GPU initialization leaves no false-ready rock textures and retry reloads', async () => {
  const isolated = await import('../src/render/rockSurfaceLibrary.js?preload-retry-contract');
  let loads = 0;
  let initCalls = 0;
  const loadTexture = async () => {
    loads++;
    return new THREE.Texture();
  };
  const renderer = {
    initTexture() {
      initCalls++;
      if (initCalls === 1) throw new Error('synthetic GPU upload failure');
    },
  };

  await assert.rejects(
    isolated.preloadRockSurfaceLibrary(renderer, { loadTexture }),
    /synthetic GPU upload failure/,
  );
  assert.equal(isolated.getReadyRockSurfaceTextures(), null,
    'a failed GPU upload must not publish decoded textures as ready');

  const retried = await isolated.preloadRockSurfaceLibrary(renderer, { loadTexture });
  assert.equal(loads, 6, 'retry must decode all three maps again');
  assert.equal(initCalls, 4, 'retry must initialize all three replacement textures');
  assert.equal(isolated.getReadyRockSurfaceTextures(), retried);
});

test('a stalled rock load can be replaced, and landing late does not swap the maps in use', async () => {
  const isolated = await import('../src/render/rockSurfaceLibrary.js?stalled-load-contract');
  const renderer = { initTexture() {} };
  let land;
  const stall = new Promise((resolve) => { land = resolve; });
  const late = [];
  const stalled = isolated.preloadRockSurfaceLibrary(renderer, {
    loadTexture: async () => {
      await stall;
      const texture = new THREE.Texture();
      texture.addEventListener('dispose', () => late.push(texture));
      return texture;
    },
  });
  const loadTexture = async () => new THREE.Texture();
  assert.equal(isolated.preloadRockSurfaceLibrary(renderer, { loadTexture }), stalled);
  isolated.forgetStalledRockSurfaceLoad();
  const fresh = await isolated.preloadRockSurfaceLibrary(renderer, { loadTexture });
  land();
  assert.equal(await stalled, fresh, 'everyone gets the same maps');
  assert.equal(isolated.getReadyRockSurfaceTextures(), fresh);
  assert.equal(late.length, 3, 'the spare maps are released');
});

test('common-rock PBR maps are decoded and GPU-warmed before publication', async () => {
  const loaded = [];
  const initialized = [];
  const textures = await preloadRockSurfaceLibrary({ initTexture: (texture) => initialized.push(texture) }, {
    loadTexture: async (url) => {
      loaded.push(url);
      return new THREE.Texture();
    },
  });

  assert.deepEqual(loaded, [
    ROCK_SURFACE_ASSETS.baseColor,
    ROCK_SURFACE_ASSETS.normal,
    ROCK_SURFACE_ASSETS.orm,
  ]);
  assert.equal(textures.baseColor.colorSpace, THREE.SRGBColorSpace);
  assert.equal(textures.normal.colorSpace, THREE.NoColorSpace);
  assert.equal(textures.orm.colorSpace, THREE.NoColorSpace);
  assert.equal(textures.orm.channel, 0);
  assert.equal(textures.baseColor.wrapS, THREE.RepeatWrapping);
  assert.equal(textures.baseColor.wrapT, THREE.RepeatWrapping);
  assert.equal(textures.baseColor.anisotropy, 8);
  assert.deepEqual(textures.baseColor.repeat.toArray(), [
    ROCK_SURFACE_TEXTURE_REPEAT,
    ROCK_SURFACE_TEXTURE_REPEAT,
  ]);
  assert.equal(textures.baseColor.minFilter, THREE.LinearMipmapLinearFilter);
  assert.equal(textures.baseColor.magFilter, THREE.LinearFilter);
  assert.equal(textures.baseColor.generateMipmaps, true);
  assert.equal(textures.baseColor.userData.spacefaceSurfaceRole, 'micro-base-color');
  assert.equal(textures.normal.userData.spacefaceSurfaceRole, 'micro-regolith-normal');
  assert.equal(textures.orm.userData.spacefaceSurfaceRole, 'micro-packed-orm');
  assert.deepEqual(initialized, [textures.baseColor, textures.normal, textures.orm]);
  assert.equal(getReadyRockSurfaceTextures(), textures);

  const asteroid = createVisualFactory().build({
    id: 17,
    type: 'asteroid',
    radius: 12,
    data: { typeId: 'ast_common_rock' },
  });
  const body = asteroid.userData.asteroidInstanceBody;
  assert(body && body.isMesh, 'common-rock body remains eligible for the batched live path');
  assert.equal(body.material.map, textures.baseColor);
  assert.equal(body.material.normalMap, textures.normal);
  assert.equal(body.material.roughnessMap, textures.orm);
  assert.equal(body.material.metalnessMap, textures.orm);
  assert.equal(body.material.flatShading, false);
  assert.equal(body.material.vertexColors, true);
  assert.equal(body.material.emissive.getHex(), 0, 'common rock must not use a molten emissive blanket');
  assert.equal(body.material.emissiveIntensity, 0);
  assert.equal(body.material.userData.spacefacePbrAttribute, 'sfGeologyPbr');
  assert.deepEqual(body.material.userData.spacefaceMaterialRoles, [
    'matrix',
    'fracture',
    'regolith',
    'ferrite',
  ]);
  assert(body.geometry.getAttribute('color'), 'macro geology is carried per deterministic variant');
  const pbr = body.geometry.getAttribute('sfGeologyPbr');
  assert(pbr && pbr.itemSize === 4 && pbr.count === body.geometry.getAttribute('position').count,
    'each shared vertex carries AO, roughness, metalness, and normal strength');
  assert.equal(body.geometry.userData.spacefaceGeology.schema, 'spaceface.commonRockGeology.v4');
  assert.deepEqual(body.geometry.userData.spacefaceGeology.pbrAttributeChannels,
    ['ao', 'roughness', 'metalness', 'normalStrength']);
  assert.deepEqual(body.geometry.userData.spacefaceGeology.materialRoles, [
    'matrix',
    'fracture',
    'regolith',
    'ferrite',
  ]);
  assert(body.geometry.getAttribute('position').count > 500,
    'macro silhouette no longer exposes the old low-poly faceted shell');
  const positions = body.geometry.getAttribute('position');
  const normals = body.geometry.getAttribute('normal');
  let normalDeviation = 0;
  for (let i = 0; i < positions.count; i++) {
    const px = positions.getX(i), py = positions.getY(i), pz = positions.getZ(i);
    const length = Math.hypot(px, py, pz) || 1;
    const dot = Math.max(-1, Math.min(1,
      normals.getX(i) * px / length + normals.getY(i) * py / length + normals.getZ(i) * pz / length));
    normalDeviation += Math.acos(dot);
  }
  normalDeviation /= positions.count;
  assert(normalDeviation > 0.015,
    `macro strata and fractures must affect grazing light instead of retaining sphere normals: ${normalDeviation}`);

  const shader = {
    vertexShader: THREE.ShaderLib.standard.vertexShader,
    fragmentShader: THREE.ShaderLib.standard.fragmentShader,
  };
  body.material.onBeforeCompile(shader);
  assert.match(shader.vertexShader, /attribute vec4 sfGeologyPbr/);
  assert.match(shader.fragmentShader, /mapN\.xy \*= normalScale \* vSfGeologyPbr\.a/);
  assert.match(shader.fragmentShader, /roughnessFactor = clamp\(mix/);
  assert.match(shader.fragmentShader, /metalnessFactor = clamp\(mix/);
  assert.match(shader.fragmentShader, /sfMineralExposure = smoothstep\(0\.10, 0\.55, vSfGeologyPbr\.b\)/,
    'mineral sheen follows the attached geological substance field');
  assert.match(shader.fragmentShader, /reflectedLight\.indirectDiffuse \*= vSfGeologyPbr\.r/);
  assert.throws(() => body.material.onBeforeCompile({
    vertexShader: '#include <common>',
    fragmentShader: shader.fragmentShader,
  }), /common-rock PBR shader contract changed: missing vertex position hook/,
  'Three.js shader-chunk drift must fail visibly instead of silently dropping geology PBR');
});

test('five common-rock buckets reuse stable geometry/material identities and preserve gameplay scale', () => {
  const factory = createVisualFactory();
  const geometriesByVariant = new Map();
  const materialsByVariant = new Map();
  for (let id = 1; id <= 128; id++) {
    const radius = 6 + id % 9;
    const asteroid = factory.build({ id, type: 'asteroid', radius, data: { typeId: 'ast_common_rock' } });
    const body = asteroid.userData.asteroidInstanceBody;
    const variant = body.userData.asteroidInstanceVariant;
    if (materialsByVariant.has(variant)) {
      assert.equal(body.material, materialsByVariant.get(variant),
        `variant ${variant} reuses one instancing-compatible material`);
    } else {
      materialsByVariant.set(variant, body.material);
    }
    assert.deepEqual(body.scale.toArray(), [radius, radius, radius], 'visual work does not rewrite gameplay radius');
    if (geometriesByVariant.has(variant)) {
      assert.equal(body.geometry, geometriesByVariant.get(variant), `variant ${variant} reuses cached geometry`);
    } else {
      geometriesByVariant.set(variant, body.geometry);
    }
  }
  assert.equal(geometriesByVariant.size, 5);
  assert.equal(materialsByVariant.size, 5, 'each displacement bucket keeps its own material');
  assert.deepEqual([...geometriesByVariant.keys()].sort(), [0, 1, 2, 3, 4]);
  const geometries = [...geometriesByVariant.entries()].sort(([a], [b]) => a - b);
  assert.equal(new Set(geometries.map(([, geometry]) => (
    attributeFingerprint(geometry.getAttribute('position'))
  ))).size, 5, 'the five buckets must not collapse to the same rounded-potato geometry');
  assert.equal(new Set(geometries.map(([, geometry]) => (
    attributeFingerprint(geometry.getAttribute('uv'))
  ))).size, 5, 'the shared texture must not retain the same whorl orientation in every bucket');
  for (const [variant, geometry] of geometries) {
    assert.deepEqual(geometry.userData.spacefaceGeology.uvTransform, COMMON_ROCK_UV_TRANSFORMS[variant]);
  }
});

test('authored world bounds expand render culling without changing gameplay radius', () => {
  const mesh = new THREE.Group();
  const hull = new THREE.Group();
  hull.userData.visualBounds = { size: [776, 211, 674] };
  mesh.userData.hull = hull;
  const radius = entityVisualCullRadius({ radius: 72 }, mesh);
  assert(radius > 500);
  assert.equal(entityVisualCullRadius({ radius: 72 }, new THREE.Group()), 72);
  // A station culls at its drawn dock envelope even before any mesh exists:
  // entity.radius is the small collision proxy, not the visible footprint.
  const station = { type: 'station', radius: 34, data: { dockRadius: 90 } };
  assert.equal(entityVisualCullRadius(station), 90);
  assert.equal(entityVisualCullRadius({ type: 'station', radius: 34, data: {} }), 34);
  assert.equal(entityVisualCullRadius({ type: 'asteroid', radius: 30, data: { placeRadius: 55 } }), 55);
});

test('an authored root without visualBounds culls at its measured drawn envelope', () => {
  // station_helios draws 549x420 WU half-extents against a 90 WU dock radius — a hull
  // whose centre leaves the glass must still cull at the size it actually draws at.
  const station = { type: 'station', radius: 42, data: { dockRadius: 90 } };
  const root = new THREE.Group();
  const body = new THREE.Mesh(new THREE.BoxGeometry(1100, 10, 900), new THREE.MeshBasicMaterial());
  root.add(body);
  root.userData.authoredAssetState = 'authored';
  const measured = entityVisualCullRadius(station, root);
  assert.ok(measured >= 500,
    `measured ${measured.toFixed(0)} must cover the drawn body, not just the dock radius`);
  // Same call again hits the cache, not a re-measure.
  assert.equal(entityVisualCullRadius(station, root), measured);
  // A pending substrate must not define the size: loading roots keep the presence radius.
  root.userData.authoredAssetState = 'loading';
  assert.equal(entityVisualCullRadius(station, root), 90);
  // The stamp includes the asset state — landing the authored body re-measures.
  root.userData.authoredAssetState = 'authored';
  assert.equal(entityVisualCullRadius(station, root), measured);
  // And an asset-state change with a different envelope invalidates instead of
  // serving the stale measurement.
  root.clear();
  root.add(new THREE.Mesh(new THREE.BoxGeometry(100, 10, 100), new THREE.MeshBasicMaterial()));
  root.userData.authoredAssetState = 'authored:refit';
  const remeasured = entityVisualCullRadius(station, root);
  assert.ok(remeasured < measured && remeasured >= 90,
    `remeasured ${remeasured.toFixed(0)} should follow the smaller refit envelope`);
});

test('the live-camera frustum counts a centre-off-screen body whose limb still shows', () => {
  const camera = new THREE.PerspectiveCamera(50, 16 / 9, 1, 5000);
  camera.position.set(0, 125, -72); // the 60-degree tilt chase view at zoom 144
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld();
  const projView = new THREE.Matrix4().multiplyMatrices(
    camera.projectionMatrix,
    camera.matrixWorldInverse,
  );
  const frustum = new THREE.Frustum().setFromProjectionMatrix(projView);
  assert.equal(isOnLiveCameraView(frustum, { x: 0, y: 0, z: 0 }, 10), true,
    'the look-at origin is on view');
  assert.equal(isOnLiveCameraView(frustum, { x: 600, y: 0, z: 0 }, 20), false,
    'a small rock far off the rectangle is genuinely off view');
  assert.equal(isOnLiveCameraView(frustum, { x: 600, y: 0, z: 0 }, 550), true,
    'a helios-sized hull centred off the frustum still counts while a limb shows');
  assert.equal(isOnLiveCameraView(null, { x: 0, y: 0, z: 0 }, 10), false,
    'no camera -> the rectangle test decides alone');
});

// The opening never holds the boot for a slow rock-map decode: it seats what has landed, a bare
// material is keyed apart, and it is re-skinned in place the moment the library arrives.
test('opening GPU admission seats the rock maps, and rocks that went out bare are re-skinned when they land', () => {
  const source = readFileSync(new URL('../src/render/renderer.js', import.meta.url), 'utf8');
  assert.match(source, /import \{ preloadRockSurfaceLibrary \} from '\.\/rockSurfaceLibrary\.js'/);
  assert.match(source, /this\.rockSurfaceLibraryReady = preloadRockSurfaceLibrary\(renderer\)/);
  assert.match(source, /state\.render\.rockSurfaceLibraryReady = this\.rockSurfaceLibraryReady/);
  const resources = readFileSync(new URL('../src/render/openingGpuResources.js', import.meta.url), 'utf8');
  assert.match(resources, /seatReadyRockSurfaceTextures\(\)/);
  assert.match(source, /upgradeBareRockMaterials/, 'the renderer imports the bare-rock re-skin');
  const readyCallback = source.match(/this\.rockSurfaceLibraryReady\.then\((?:async\s+)?\(\) => \{([\s\S]*?)\n\s*\}\)\.catch/);
  assert.ok(readyCallback, 'rock publication owns a completion callback');
  // The paced continuation can prewarm roots and yield before visiting live meshes.
  // Scope the assertion to that callback rather than its old synchronous character budget.
  assert.match(readyCallback[1], /for \(const mesh of this\._meshes\.values\(\)\) \{\s*const swapped = upgradeBareRockMaterials\(mesh\)/,
    'every live rock that published bare is re-skinned when the library lands');
  const factory = readFileSync(new URL('../src/render/visualFactory.js', import.meta.url), 'utf8');
  assert.match(factory, /astmat:\$\{typeId\}:\$\{tint \?\? 'def'\}\$\{variantKey\}\$\{bare \? ':bare' : ''\}/,
    'a bare common-rock material is cached under its own key so the textured one can still be built');
});
