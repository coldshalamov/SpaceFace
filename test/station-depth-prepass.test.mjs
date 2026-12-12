import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import * as THREE from 'three';
import { buildPlacePropRootSteps } from '../src/render/partsLibrary.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { createRenderPackageLoader } from '../src/render/renderPackageLoader.js';
import { prepareRenderPackageBlueprint, assembleRenderPackageRecord } from '../src/render/assetLoader.js';
import { lookupAsset } from '../src/render/assetIndex.js';

test('station depth coverage uses the visible surface projection and follows its LOD', () => {
  const geometry = new THREE.BoxGeometry(160, 90, 100);
  const record = {
    url: 'assets/ships/release/parts/places/place_station_military.glb',
    assetId: 'place_station_military', slot: 'place',
    bounds: { size: [160, 90, 100], center: [0, 0, 0] },
    primitives: ['lod0', 'lod1'].map(lod => ({
      key: `${lod}:keep`, name: `${lod}_Keep`, geometry,
      material: new THREE.MeshStandardMaterial(),
      matrix: new THREE.Matrix4().makeTranslation(2.75, 3.125, -1.375),
      tags: { lod },
    })),
    markers: [],
  };
  const entity = {
    id: 88117, type: 'station', radius: 70,
    data: { placeId: 'place_station_military', archetypeGlb: 'place_station_military', placeScale: 1 },
  };
  const steps = buildPlacePropRootSteps(entity, record, new THREE.Scene(), null);
  let step = steps.next();
  while (!step.done) step = steps.next();
  const root = step.value.root;
  const depth = [], surfaces = [];
  root.traverse(o => {
    if (o.userData.spacefaceDepthPrepass) depth.push(o);
    else if (o.isMesh) surfaces.push(o);
  });
  assert.equal(depth.length, 2, 'each authored LOD retains its overdraw protection');
  for (const prepass of depth) {
    const source = surfaces.find(o => o.userData.spacefaceTags?.lod === prepass.userData.spacefaceTags.lod);
    assert.ok(source);
    assert.equal(prepass.geometry.getAttribute('position'), source.geometry.getAttribute('position'));
    assert.equal(prepass.material.colorWrite, false, 'the extra pass only establishes coverage');
    // Matrix-matrix-vector regrouping is algebraically equivalent, but rounds differently on
    // the GPU and makes the visible draw fail its own depth test in moving horizontal strips.
    assert.match(prepass.material.vertexShader, /#include <project_vertex>/,
      'depth uses the same ordered vertex projection as Three physical materials');
    assert.match(prepass.material.vertexShader, /#include <begin_vertex>/);
  }
  root.userData.updateLod('lod1');
  for (const prepass of depth) {
    assert.equal(prepass.visible, prepass.userData.spacefaceTags.lod === 'lod1');
  }
});

test('Helios batches matching flight-static depth lanes per LOD without changing color geometry', async t => {
  const dir = new URL('../assets/ships/release/render-packages/helios-trade-hub/', import.meta.url);
  const metadata = JSON.parse(readFileSync(new URL('render-package.json', dir)));
  const binding = lookupAsset(metadata.assetId);
  const bytes = readFileSync(new URL(metadata.render.uri, dir));
  const parser = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  // Use the shipped triangles and transforms. Omit texture fetches on the headless depth path.
  parser.register(({ json }) => ({
    name: 'headless-depth',
    loadMaterial(index) {
      const surface = json.materials[index];
      return Promise.resolve(new THREE.MeshStandardMaterial({
        transparent: surface.alphaMode === 'BLEND',
        alphaTest: surface.alphaMode === 'MASK' ? surface.alphaCutoff ?? 0.5 : 0,
        side: surface.doubleSided ? THREE.DoubleSide : THREE.FrontSide,
      }));
    },
  }));
  const loader = createRenderPackageLoader({
    loadGlb: () => parser.parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), ''),
    prepareDecoded: (decoded, meta, _, plan) => prepareRenderPackageBlueprint(binding, decoded, meta, { plan }),
  });
  t.after(() => loader.dispose());
  const pkg = await loader.load(metadata, { expectedContentHash: binding.hash, expectedRuntimeHash: binding.runtimeHash });
  const record = assembleRenderPackageRecord(pkg, binding.sourceUrl, metadata.assetId, binding);
  const entity = { id: 4, type: 'station', radius: 80,
    data: { stationId: 'station_helios', placeId: 'place_station_trade_hub', placeScale: 1 } };
  const boundary = new THREE.Group();
  boundary.userData.kind = 'station';
  const steps = buildPlacePropRootSteps(entity, record, new THREE.Scene(), boundary);
  let result;
  do { result = steps.next(); } while (!result.done);
  const { root } = result.value;
  const { sources, drawables } = root.userData.stationOpaqueDepthPrepass;
  assert.ok(drawables < sources, `expected fewer draws than ${sources} large surfaces, got ${drawables}`);
  const depth = [], surfaces = [];
  root.traverse(node => {
    if (node.userData.spacefaceDepthPrepass) depth.push(node);
    else if (node.isMesh && node.userData.spacefaceTags?.lod) surfaces.push(node);
  });
  assert.equal(surfaces.length, metadata.runtime.primitives.length);
  for (const lod of ['lod0', 'lod1', 'lod2']) {
    root.userData.updateLod(lod);
    const current = depth.filter(mesh => mesh.visible);
    assert.ok(current.length > 0);
    assert.ok(current.every(mesh => mesh.userData.spacefaceTags.lod === lod && !mesh.material.colorWrite));
    const depthPositions = current.map(mesh => mesh.geometry.attributes.position);
    assert.ok(depthPositions.every(position => position.normalized && position.array instanceof Int16Array));
    assert.ok(current.some(mesh => !pkg.resources.includes(mesh.geometry)), 'a combined buffer serves this LOD');
    root.updateMatrixWorld(true);
    for (const mesh of current) {
      const targets = surfaces.filter(leaf => leaf.userData.spacefaceTags.lod === lod
        && leaf.matrixWorld.equals(mesh.matrixWorld) && !leaf.material.transparent
        && !leaf.material.alphaTest && leaf.material.depthWrite && leaf.material.opacity === 1
        && leaf.geometry.boundingSphere?.radius * leaf.matrixWorld.getMaxScaleOnAxis() >= 40);
      let cursor = 0;
      const geometry = mesh.geometry;
      for (const leaf of targets) {
        const source = leaf.geometry;
        for (const i of [0, source.index.count >> 1, source.index.count - 1]) {
          const original = source.index.getX(i), copied = geometry.index.getX(cursor + i);
          assert.deepEqual(new THREE.Vector3().fromBufferAttribute(geometry.attributes.position, copied),
            new THREE.Vector3().fromBufferAttribute(source.attributes.position, original));
        }
        cursor += source.index.count;
      }
      assert.equal(geometry.index.count, cursor, 'all selected triangles retained');
    }
    t.diagnostic(`${lod} · ${surfaces.filter(mesh => mesh.visible).length} color lanes, ${current.length} depth draws`);
  }
});

test('research station belt heights clear the deck at Veil, Haumea, Triton and Shadow Cache', () => {
  const recordFor = (key, placeId) => {
    const { runtime: { bounds } } = JSON.parse(readFileSync(new URL(
      `../assets/ships/release/render-packages/${key}/render-package.json`, import.meta.url,
    )));
    const geometry = new THREE.BoxGeometry(...bounds.size).translate(...bounds.center);
    return {
      url: `assets/ships/release/parts/places/${placeId}.glb`, assetId: placeId, slot: 'place', bounds,
      primitives: [{ key: `lod0:${key}`, geometry, material: new THREE.MeshStandardMaterial(),
        matrix: new THREE.Matrix4(), tags: { lod: 'lod0' } }],
      markers: [],
    };
  };
  const research = recordFor('research', 'place_station_research');
  const frontier = recordFor('var-station-kit-frontier-v01', 'var_station_kit_frontier_v01');
  const archive = recordFor('var-station-kit-archive-v01', 'var_station_kit_archive_v01');
  const atStation = (stationId, overlayRecord = frontier, factionId = 'faction_free') => {
    const entity = { id: stationId, type: 'station', factionId, radius: 34,
      data: { stationId, factionId, archetypeGlb: research.assetId, dockRadius: 72 } };
    const steps = buildPlacePropRootSteps(entity, research, new THREE.Scene(), null, { overlayRecord });
    let step = steps.next();
    while (!step.done) step = steps.next();
    const root = step.value.root;
    const kit = root.getObjectByName('StationKitEnvelopeFit');
    assert.ok(kit);
    const scale = root.userData.visualBounds.size[0] / research.bounds.size[0];
    // The Frontier QuiltRail is the top edge of its opaque wall in authored Y units.
    const railY = kit.position.y / scale + 26 * kit.scale.y;
    const bottom = kit.position.y / scale + overlayRecord.bounds.min[1] * kit.scale.y;
    const top = kit.position.y / scale + overlayRecord.bounds.max[1] * kit.scale.y;
    return { x: kit.scale.x, z: kit.scale.z, railY, bottom, top };
  };

  const defaultFit = atStation('station_bolus_rib');
  assert.ok(defaultFit.railY > 0);
  for (const id of ['station_veil', 'station_haumea_rift', 'station_triton']) {
    const fit = atStation(id);
    assert.equal(fit.x, defaultFit.x);
    assert.equal(fit.z, defaultFit.z);
    assert.ok(fit.railY < 0, id);
    assert.ok(fit.bottom >= research.bounds.min[1], id);
    assert.ok(fit.top <= research.bounds.max[1], id);
  }
  const archiveDefault = atStation('station_archive_control', archive, 'faction_archive');
  const shadowCache = atStation('station_orcus_shadow', archive, 'faction_archive');
  assert.equal(shadowCache.x, archiveDefault.x);
  assert.equal(shadowCache.z, archiveDefault.z);
  assert.ok(shadowCache.bottom >= research.bounds.min[1]);
  assert.ok(shadowCache.top <= research.bounds.max[1]);
  assert.ok(shadowCache.top < archiveDefault.top && shadowCache.top > atStation('station_veil').top);
});

test('Drift refinery belt sits below the berth flight plane while staying inside the refinery hull bounds', () => {
  const recordFor = (key, placeId) => {
    const { runtime: { bounds } } = JSON.parse(readFileSync(new URL(
      `../assets/ships/release/render-packages/${key}/render-package.json`, import.meta.url,
    )));
    const geometry = new THREE.BoxGeometry(...bounds.size).translate(...bounds.center);
    return {
      url: `assets/ships/release/parts/places/${placeId}.glb`, assetId: placeId, slot: 'place', bounds,
      primitives: [{ key: `lod0:${key}`, geometry, material: new THREE.MeshStandardMaterial(),
        matrix: new THREE.Matrix4(), tags: { lod: 'lod0' } }],
      markers: [],
    };
  };
  const refinery = recordFor('ceres-refinery', 'place_station_refinery');
  const drift = recordFor('var-station-kit-drift-v01', 'var_station_kit_drift_v01');
  const atStation = (stationId) => {
    const entity = { id: stationId, type: 'station', factionId: 'faction_dmc', radius: 34,
      data: { stationId, factionId: 'faction_dmc', archetypeGlb: refinery.assetId, dockRadius: 72 } };
    const steps = buildPlacePropRootSteps(entity, refinery, new THREE.Scene(), null, { overlayRecord: drift });
    let step = steps.next();
    while (!step.done) step = steps.next();
    const root = step.value.root;
    const kit = root.getObjectByName('StationKitEnvelopeFit');
    assert.ok(kit);
    const scale = root.userData.authoredWorldScale;
    // ClaimRail (y=25.2) is the top of the continuous Drift wall; pylon fins reach y=27.0.
    const railY = kit.position.y / scale + 25.2 * kit.scale.y;
    const finTopY = kit.position.y / scale + 27.0 * kit.scale.y;
    const bottom = kit.position.y / scale + drift.bounds.min[1] * kit.scale.y;
    const top = kit.position.y / scale + drift.bounds.max[1] * kit.scale.y;
    return { x: kit.scale.x, y: kit.scale.y, z: kit.scale.z, railY, finTopY, bottom, top };
  };

  const control = atStation('station_drift_refinery_control');
  assert.ok(control.railY > 0, 'unlisted control retains the canonical envelope stretch');
  for (const id of ['station_ceres', 'station_expanse', 'station_hyperion_cut']) {
    const fit = atStation(id);
    assert.equal(fit.x, control.x, `${id} keeps horizontal X fit`);
    assert.equal(fit.z, control.z, `${id} keeps horizontal Z fit`);
    assert.ok(fit.railY < -2, `${id} ClaimRail clears the berth flight plane (${fit.railY})`);
    assert.ok(fit.finTopY < 0, `${id} perimeter pylon fins stay below the flight plane (${fit.finTopY})`);
    assert.ok(fit.bottom >= refinery.bounds.min[1], `${id} stays above refinery ventral bound`);
    assert.ok(fit.top <= refinery.bounds.max[1], `${id} stays below refinery crown bound`);
  }
});
