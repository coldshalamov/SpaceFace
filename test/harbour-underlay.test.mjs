import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import * as THREE from 'three';
import { applyFrameOrigin, globalToFrame } from '../src/core/coordinates.js';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  HARBOUR_SHOULDER_PLATE_URL, HARBOUR_SHOULDER_TINT, HARBOUR_UNDERLAY_BY_SECTOR, HARBOUR_UNDERLAY_PARTS,
  applyHarbourUnderlayGeometries, authoredGeometryForPart, buildHarbourUnderlay, configureShoulderPlateTexture, fitHarbourSpan, harbourFadeAt,
  harbourShoulderPlateCell, harbourUnderlayRow, loadHarbourUnderlayTemplates, planHarbourUnderlay, syncHarbourUnderlay,
  updateHarbourUnderlay,
} from '../src/render/harbourUnderlay.js';
import { withSectorLandmark } from '../src/render/sectorLandmarkBackground.js';
import { SpaceBackground } from '../src/render/spaceBackground.js';
import { countScene } from './helpers/sceneCost.mjs';

test('harbour underlay data row is Helios-only and its plan is a deterministic ring', () => {
  assert.deepEqual(Object.keys(HARBOUR_UNDERLAY_BY_SECTOR), ['sector_helios_prime']);
  const row = harbourUnderlayRow('sector_helios_prime');
  assert.equal(row.count, 24);
  assert.equal(row.parts.length, 3);
  assert.equal(HARBOUR_UNDERLAY_PARTS.place_maintenance_gantry.scale, 0.35);
  assert.equal(HARBOUR_UNDERLAY_PARTS.place_shuttle_dock.scale, 0.25);
  assert.equal(HARBOUR_UNDERLAY_PARTS.place_dock_interior.scale, 0.2);
  assert.equal(harbourUnderlayRow('sector_ceres_belt'), null);
  assert.equal(planHarbourUnderlay('sector_ceres_belt'), null);
  assert.equal(buildHarbourUnderlay('sector_ceres_belt'), null);

  const plan = planHarbourUnderlay('sector_helios_prime');
  assert.deepEqual(plan.centre, { x: 1280, z: -420 }, 'ring centres on the Helios Station anchor');
  assert.equal(plan.instances.length, 24);
  const perPart = {};
  for (const inst of plan.instances) {
    perPart[inst.partId] = (perPart[inst.partId] || 0) + 1;
    const radius = Math.hypot(inst.x - plan.centre.x, inst.z - plan.centre.z);
    assert.ok(radius >= row.radius[0] && radius <= row.radius[1], `radius ${radius} inside the ring band`);
    assert.ok(inst.y >= -120 && inst.y <= -40, `depth ${inst.y} is 40-120 WU below the plane`);
  }
  assert.deepEqual(perPart, {
    place_maintenance_gantry: 8, place_shuttle_dock: 8, place_dock_interior: 8,
  });
  const routes = plan.row.routes;
  assert.equal(routes.length, 3);
  assert.equal(routes.reduce((sum, r) => sum + (r.tug ? 0 : r.count), 0), 8);
  assert.equal(routes.find(r => r.tug).count, 2);
  for (const route of routes) {
    assert.ok(route.y >= -120 && route.y <= -40);
    assert.ok(Math.abs(route.speed) >= 6 && Math.abs(route.speed) <= 14);
  }

  const again = planHarbourUnderlay('sector_helios_prime');
  assert.deepEqual(again.instances, plan.instances, 'same sector id, same ring');
  assert.deepEqual(again.row.routes, routes);
});

test('mounted Helios scene pays four draws, moves its tugs and sweeps its gantries', t => {
  const scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(0x102030, 0.0004);
  const handle = syncHarbourUnderlay(scene, 'sector_helios_prime', {
    backgroundColor: scene.fog.color,
  });
  t.after(() => handle.dispose());
  assert.ok(handle, 'Helios mounts an underlay');
  assert.equal(handle.group.parent, scene);
  assert.deepEqual({ x: handle.group.position.x, z: handle.group.position.z }, { x: 1280, z: -420 });

  const cost = countScene(scene);
  assert.equal(cost.drawCalls, 4, 'the landmarks and traffic share the fourth draw');
  assert.equal(cost.instancedMeshes, 4);
  assert.equal(cost.pointLights, 0);
  for (const mesh of handle.meshes.values()) {
    assert.equal(mesh.count, 8);
    assert.equal(mesh.castShadow, false);
    assert.equal(mesh.receiveShadow, false);
  }
  const { traffic, mesh } = handle.details;
  assert.equal(traffic.length, 10);
  assert.equal(mesh.isInstancedMesh, true);

  // Fade wiring: material off scene fog, linear 1400-2400 mix after the fog chunk.
  assert.equal(harbourFadeAt(0), 0);
  assert.equal(harbourFadeAt(1400), 0);
  assert.equal(harbourFadeAt(1900), 0.5);
  assert.equal(harbourFadeAt(2400), 1);
  assert.equal(harbourFadeAt(9999), 1);
  assert.equal(handle.material.fog, false);
  assert.match(handle.material.customProgramCacheKey(), /harbour-underlay/);
  const bg = handle.fadeUniform.value;
  assert.ok(Math.abs(bg.r - 0x10 / 255) < 0.02 && Math.abs(bg.g - 0x20 / 255) < 0.02
    && Math.abs(bg.b - 0x30 / 255) < 0.02, 'fade uniform carries the background colour');
  const shader = {
    uniforms: {},
    vertexShader: '#include <common>\n#include <project_vertex>',
    fragmentShader: '#include <common>\n#include <map_fragment>\n#include <fog_fragment>',
  };
  handle.material.onBeforeCompile(shader);
  assert.match(shader.vertexShader, /vUnderlayViewDist = length\( mvPosition\.xyz \)/);
  assert.match(shader.fragmentShader, /uUnderlayBg/);
  assert.match(shader.fragmentShader, /1400\.0/);
  assert.equal(shader.uniforms.uUnderlayBg, handle.fadeUniform);
  // Shoulder plate: strip coordinates in, the shared plate multiplied in after the map chunk (so the
  // vertex tint that follows still applies), masked to the shoulder pieces.
  assert.match(shader.vertexShader, /attribute vec3 shoulderUv;/);
  assert.match(shader.fragmentShader,
    /#include <map_fragment>\ndiffuseColor\.rgb \*= mix\( vec3\( 1\.0 \), texture2D\( uShoulderPlate, vShoulderUv\.xy \)\.rgb, vShoulderUv\.z \);/);
  assert.equal(shader.uniforms.uShoulderPlate, harbourShoulderPlateCell(), 'one plate cell for every harbour material');
  assert.match(handle.material.customProgramCacheKey(), /v2$/, 'the shoulder shader has its own program key');

  const before = mesh.instanceMatrix.array.slice();
  const gantry = handle.meshes.get('place_maintenance_gantry');
  const matrixBefore = [...gantry.instanceMatrix.array];
  for (let i = 0; i < 4; i++) updateHarbourUnderlay(handle, 0.25, scene.fog.color);
  for (const craft of traffic) {
    const i = craft.first * 16 + 12;
    const after = mesh.instanceMatrix.array;
    assert.ok(Math.hypot(before[i] - after[i], before[i + 2] - after[i + 2]) > 0.1,
      'each hull travels its own circuit');
  }
  const matrixAfter = [...gantry.instanceMatrix.array];
  const maxDelta = matrixBefore.reduce((m, v, i) => Math.max(m, Math.abs(v - matrixAfter[i])), 0);
  assert.ok(maxDelta > 1e-5, 'gantry instances sweep at 0.01 rad/s');

  const gone = syncHarbourUnderlay(scene, 'sector_ceres_belt', { previous: handle });
  assert.equal(gone, null, 'no underlay mounts outside Helios');
  assert.equal(handle.disposed, true);
  assert.equal(scene.getObjectByName('HarbourUnderlay_sector_helios_prime'), undefined);
});

test('the flight view culls fixed docks, retains motion and recovers every row across authored part swaps', t => {
  const scene = new THREE.Scene();
  const handle = syncHarbourUnderlay(scene, 'sector_helios_prime');
  t.after(() => handle.dispose());
  const background = Object.create(SpaceBackground.prototype);
  background._harbourUnderlay = handle;
  const docks = handle.meshes.get('place_shuttle_dock');
  const gantry = handle.meshes.get('place_maintenance_gantry');
  const full = docks.instanceMatrix.array.slice();
  const view = new THREE.OrthographicCamera(-30, 30, 30, -30, 1, 1000);
  view.up.set(0, 0, -1);
  const aim = (x, z) => {
    view.position.set(x, 300, z);
    view.lookAt(x, 0, z);
    scene.updateMatrixWorld(true);
    background.applyStaticSectorVisibility(view);
  };
  aim(10000, 10000);
  assert.equal(countScene(scene).drawCalls, 2, 'only gantries and tugs remain submitted outside the harbour');
  const before = gantry.instanceMatrix.array.slice();
  updateHarbourUnderlay(handle, 0.25);
  assert.notDeepEqual(gantry.instanceMatrix.array, before);
  assert.equal(gantry.count, 8);
  const target = new THREE.Vector3().setFromMatrixPosition(new THREE.Matrix4().fromArray(full, 7 * 16));
  const seeTarget = () => {
    aim(handle.group.position.x + target.x, handle.group.position.z + target.z);
    assert.ok(docks.count > 0 && docks.count < 8);
    assert.deepEqual(docks.instanceMatrix.array.slice((docks.count - 1) * 16, docks.count * 16), full.slice(7 * 16));
  };
  seeTarget();
  applyHarbourUnderlayGeometries(handle, { place_shuttle_dock: new THREE.BoxGeometry(12, 3, 4) });
  seeTarget();
  updateHarbourUnderlay(handle, 0, null, { x: -4096, z: 0 });
  aim(10000, 10000);
  assert.equal(docks.count, 0);
  seeTarget();
  background.applyStaticSectorVisibility(null);
  assert.equal(docks.count, 8);
  assert.deepEqual(docks.instanceMatrix.array, full);
});

test('harbour root lands at the station frame-local position after a rebase to x=-4096', t => {
  const scene = new THREE.Scene();
  // Live shape: the background passes state.world.frameOrigin on mount and
  // on every per-frame update; world.js rebases it in place via
  // applyFrameOrigin, which bumps frameOriginSeq.
  const state = { world: { frameOrigin: { x: 0, z: 0 }, frameOriginSeq: 0 } };
  const handle = syncHarbourUnderlay(scene, 'sector_helios_prime', {
    frameOrigin: state.world.frameOrigin,
  });
  t.after(() => handle.dispose());
  const stationGlobal = planHarbourUnderlay('sector_helios_prime').centre;
  const atOrigin = (origin) => globalToFrame(stationGlobal, origin);
  assert.deepEqual(
    { x: handle.group.position.x, z: handle.group.position.z },
    atOrigin(state.world.frameOrigin),
    'mount at a zero origin sits on the station',
  );

  // The Ceres-arrival rebase: origin snaps to x=-4096 in place.
  assert.equal(applyFrameOrigin(state, { x: -4096, z: 0 }), true);
  updateHarbourUnderlay(handle, 1 / 60, null, state.world.frameOrigin);
  assert.deepEqual(
    { x: handle.group.position.x, z: handle.group.position.z },
    atOrigin(state.world.frameOrigin),
    'the per-frame update reprojects the root onto the station in the rebased frame',
  );
  assert.equal(handle.group.position.x, 5376, '1280 - (-4096): not left 4096 WU behind the station');
  assert.deepEqual(handle.frameOrigin, { x: -4096, z: 0 });

  // The copied origin insulates the mounted root from later in-place shifts.
  state.world.frameOrigin.x = 9999;
  assert.equal(handle.group.position.x, 5376);

  // Mounting (and re-syncing a live handle) after the rebase lands frame-local too.
  const reused = syncHarbourUnderlay(scene, 'sector_helios_prime', {
    previous: handle, frameOrigin: { x: -4096, z: 0 },
  });
  assert.equal(reused, handle);
  assert.equal(handle.group.position.x, 5376);

  const freshScene = new THREE.Scene();
  const fresh = syncHarbourUnderlay(freshScene, 'sector_helios_prime', {
    frameOrigin: { x: -4096, z: 2048 },
  });
  t.after(() => fresh.dispose());
  assert.deepEqual(
    { x: fresh.group.position.x, z: fresh.group.position.z },
    atOrigin({ x: -4096, z: 2048 }),
    'a harbour mounted after the rebase sits on the station, not at global coordinates',
  );
});

test('landmark recipe carries the row and authored templates swap in when decoded', async t => {
  const recipe = { id: 'test-recipe', structures: [] };
  const heliosRecipe = withSectorLandmark(recipe, 'sector_helios_prime');
  assert.equal(heliosRecipe.harbourUnderlay, harbourUnderlayRow('sector_helios_prime'));
  assert.equal(withSectorLandmark(recipe, 'sector_ceres_belt').harbourUnderlay, null);

  const lod0 = new THREE.BoxGeometry(10, 10, 10);
  const lod1 = new THREE.BoxGeometry(4, 4, 4);
  const material = new THREE.MeshStandardMaterial({ color: 0x8899aa });
  t.after(() => { lod0.dispose(); lod1.dispose(); material.dispose(); });
  const merged = authoredGeometryForPart({
    primitives: [
      { name: 'LOD0_Hull', tags: { lod: 'lod0' }, geometry: lod0, material },
      { name: 'LOD1_Hull', tags: { lod: 'lod1' }, geometry: lod1, material },
    ],
  }, 0x93a7ba);
  assert.ok(merged, 'authored record merges to one geometry');
  t.after(() => merged.dispose());
  assert.equal(merged.index, null, 'merged geometry is non-indexed');
  assert.equal(merged.getAttribute('position').count, 36, 'only the LOD0 primitive survives');
  const colors = merged.getAttribute('color');
  assert.ok(colors, 'material colour baked to vertex colours');
  assert.ok(Math.abs(colors.getX(0) - material.color.r) < 1e-6);
  assert.equal(authoredGeometryForPart(null), null);
  assert.equal(authoredGeometryForPart({ primitives: [] }), null);

  // Live producer shape: sync with a loadPart feeding prepared-part records;
  // stand-ins show first, authored geometry replaces them on settle.
  const scene = new THREE.Scene();
  const sizes = { place_maintenance_gantry: 20, place_shuttle_dock: 12, place_dock_interior: 8 };
  const handle = syncHarbourUnderlay(scene, 'sector_helios_prime', {
    loadPart: async (part) => ({
      primitives: [{
        name: 'LOD0_Hull', tags: { lod: 'lod0' },
        geometry: new THREE.BoxGeometry(sizes[part.file.includes('gantry') ? 'place_maintenance_gantry'
          : part.file.includes('shuttle') ? 'place_shuttle_dock' : 'place_dock_interior'], 4, 4),
        material,
      }],
    }),
  });
  t.after(() => handle.dispose());
  const standIn = handle.meshes.get('place_maintenance_gantry').geometry;
  for (let i = 0; i < 5; i++) await new Promise((resolve) => setImmediate(resolve));
  assert.equal(handle.authoredParts.size, 3, 'all three authored parts swapped in');
  assert.notEqual(handle.meshes.get('place_maintenance_gantry').geometry, standIn);
  handle.meshes.get('place_maintenance_gantry').geometry.computeBoundingBox();
  const box = handle.meshes.get('place_maintenance_gantry').geometry.boundingBox;
  assert.ok(Math.abs((box.max.x - box.min.x) - 150) < 1e-4,
    'authored gantry fitted to the harbour span envelope (raw authored places are dressing-sized, ~19 WU, and would vanish at the brief scales)');
  assert.equal(countScene(scene).drawCalls, 4, 'authored swap keeps the four-draw cost');
});

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

function shoulderVertices(geometry) {
  const strip = geometry.getAttribute('shoulderUv');
  const out = [];
  for (let i = 0; i < strip.count; i++) if (strip.getZ(i) > 0.5) out.push(i);
  return out;
}

test('the Helios dock shoulder is hazard plate on strip coordinates, the rest keeps its paint', async t => {
  assert.ok(existsSync(join(ROOT, HARBOUR_SHOULDER_PLATE_URL)), 'the shoulder strip ships');
  const sampled = configureShoulderPlateTexture(new THREE.Texture());
  assert.equal(sampled.colorSpace, THREE.SRGBColorSpace);
  assert.equal(sampled.wrapS, THREE.RepeatWrapping, 'the strip repeats along the shoulder');
  assert.equal(sampled.wrapT, THREE.ClampToEdgeWrapping, 'and clamps across it');
  assert.equal(sampled.generateMipmaps, true);
  assert.equal(sampled.minFilter, THREE.LinearMipmapLinearFilter, 'trilinear');
  assert.ok(sampled.anisotropy > 1, 'anisotropic at the chase camera\'s grazing angle');
  sampled.dispose();

  // Live mount: the stand-in shuttle dock the harbour shows until (or instead of) its authored part.
  const scene = new THREE.Scene();
  const tint = new THREE.Color(HARBOUR_SHOULDER_TINT);
  const handle = syncHarbourUnderlay(scene, 'sector_helios_prime', { backgroundColor: new THREE.Color(0x102030) });
  t.after(() => handle.dispose());
  for (const [partId, mesh] of handle.meshes) {
    const geometry = mesh.geometry;
    assert.equal(geometry.getAttribute('uv'), undefined, `${partId}: no unsampled atlas uv`);
    assert.equal(geometry.getAttribute('shoulderUv').count, geometry.getAttribute('position').count);
    if (partId !== 'place_shuttle_dock') assert.equal(shoulderVertices(geometry).length, 0, `${partId} has no shoulder`);
  }
  const dock = handle.meshes.get('place_shuttle_dock').geometry;
  const shoulder = shoulderVertices(dock);
  assert.ok(shoulder.length >= 48, 'both side rails carry the plate');
  assert.ok(shoulder.length < dock.getAttribute('position').count, 'the cradle, bay and guides keep their paint');
  const strip = dock.getAttribute('shoulderUv');
  const normal = dock.getAttribute('normal');
  const colour = dock.getAttribute('color');
  let maxU = 0;
  for (const i of shoulder) {
    assert.ok(Math.abs(colour.getX(i) - tint.r) < 1e-6 && Math.abs(colour.getZ(i) - tint.b) < 1e-6,
      'the plate keeps a vertex tint');
    assert.ok(strip.getY(i) >= -1e-6 && strip.getY(i) <= 1 + 1e-6, 'v stays inside the strip');
    if (normal.getY(i) > 0.9) maxU = Math.max(maxU, strip.getX(i));
  }
  assert.ok(Math.abs(maxU - Math.round(maxU)) < 1e-4 && maxU >= 1, `the rail top ends on a whole repeat (u ${maxU})`);

  // Authored parts, loaded the live way (loadHarbourUnderlayTemplates over each part row): the
  // shuttle dock's own hazard-stripe trim takes the plate, a plain primitive keeps its baked paint, and
  // the gantry's and dock hall's Material_Warning paint stays paint — the plate is the dock's alone.
  const plain = new THREE.MeshStandardMaterial({ color: 0x8899aa });
  const hazard = new THREE.MeshStandardMaterial({ color: 0xd99e1a });
  hazard.name = 'esk_hazard_stripe';
  const warning = new THREE.MeshStandardMaterial({ color: 0xd9a21a });
  warning.name = 'Material_Warning';
  t.after(() => { plain.dispose(); hazard.dispose(); warning.dispose(); });
  const hull = new THREE.BoxGeometry(40, 6, 40);
  const lip = new THREE.BoxGeometry(48, 2, 4).translate(0, 4, 22);
  t.after(() => { hull.dispose(); lip.dispose(); });
  const records = {
    'places/place_shuttle_dock.glb': [plain, hazard],
    'places/place_maintenance_gantry.glb': [plain, warning],
    'places/place_dock_interior.glb': [plain, warning],
  };
  const templates = await loadHarbourUnderlayTemplates('sector_helios_prime', async (part) => ({
    primitives: [
      { name: 'deck', geometry: hull, material: records[part.file][0] },
      { name: 'shoulder_lip', geometry: lip, material: records[part.file][1] },
    ],
  }));
  t.after(() => { for (const geometry of Object.values(templates)) geometry.dispose(); });
  assert.deepEqual(Object.keys(templates).sort(), Object.keys(HARBOUR_UNDERLAY_PARTS).sort());
  const hullCount = 36;
  const merged = templates.place_shuttle_dock;
  assert.equal(merged.getAttribute('position').count, hullCount * 2, 'trim and plain primitives merge to one geometry');
  const marked = shoulderVertices(merged);
  assert.equal(marked.length, hullCount, 'exactly the dock\'s hazard trim is shoulder');
  assert.ok(marked.every((i) => i >= hullCount));
  const mergedColour = merged.getAttribute('color');
  assert.ok(Math.abs(mergedColour.getX(0) - plain.color.r) < 1e-6, 'plain paint is untouched');
  assert.ok(Math.abs(mergedColour.getX(hullCount) - tint.r) < 1e-6, 'the hazard trim is tinted for the plate');
  for (const partId of ['place_maintenance_gantry', 'place_dock_interior']) {
    const geometry = templates[partId];
    assert.equal(shoulderVertices(geometry).length, 0, `${partId}: its warning paint never takes the dock plate`);
    assert.ok(Math.abs(geometry.getAttribute('color').getX(hullCount) - warning.color.r) < 1e-6,
      `${partId}: the warning piece keeps its own paint`);
  }
});

test('authored harbour parts arrive quantized and placed by their matrix, and keep their size', t => {
  // The live record (assetLoader.loadAuthoredPart) carries KHR_mesh_quantization storage: normalized
  // int16 positions in -1..1 whose dequantization is the primitive's matrix. Before this widening the
  // span fit clamped inside -1..1 and every authored harbour part shrank to half a world unit.
  const box = new THREE.BoxGeometry(2, 2, 2).toNonIndexed();
  const raw = box.getAttribute('position');
  const quantized = new Int16Array(raw.count * 3);
  for (let i = 0; i < raw.count * 3; i++) quantized[i] = Math.round(raw.array[i] * 32767);
  box.setAttribute('position', new THREE.BufferAttribute(quantized, 3, true));
  const matrix = new THREE.Matrix4().compose(
    new THREE.Vector3(30, 0, 0), new THREE.Quaternion(), new THREE.Vector3(10, 2, 4));
  const material = new THREE.MeshStandardMaterial({ color: 0x8899aa });
  t.after(() => { box.dispose(); material.dispose(); });
  const geometry = authoredGeometryForPart({
    primitives: [{ name: 'rendersfrendershuttle-dockstatic-opaque-lane1', tags: { lod: 'lod0' },
      geometry: box, material, matrix }],
  }, 0x8299ad);
  t.after(() => geometry.dispose());
  assert.ok(geometry.getAttribute('position').array instanceof Float32Array, 'positions widened to float');
  assert.equal(geometry.getAttribute('position').normalized, false);
  geometry.computeBoundingBox();
  const placed = geometry.boundingBox;
  assert.ok(Math.abs(placed.min.x - 20) < 1e-3 && Math.abs(placed.max.x - 40) < 1e-3, 'matrix placed and scaled the primitive');
  assert.ok(Math.abs(placed.max.z - 4) < 1e-3);
  fitHarbourSpan(geometry, 150);
  geometry.computeBoundingBox();
  const fitted = geometry.boundingBox;
  assert.ok(Math.abs((fitted.max.x - fitted.min.x) - 150) < 1e-3, 'the span fit reaches the harbour envelope');
});

test('a batched shoulder material is projected island by island', t => {
  // A render package batches every primitive of one material: two separate alloy bars arrive as one
  // primitive. Each bar gets its own strip, edge to edge across its own width.
  const bars = mergeGeometries([
    new THREE.BoxGeometry(40, 2, 4).translate(0, 0, -20),
    new THREE.BoxGeometry(4, 2, 24).translate(30, 6, 10),
  ]).toNonIndexed();
  const alloy = new THREE.MeshStandardMaterial({ color: 0x6b6e76 });
  alloy.name = 'esk_struct_alloy';
  t.after(() => { bars.dispose(); alloy.dispose(); });
  const geometry = authoredGeometryForPart({
    primitives: [{ name: 'rendersfrendershuttle-dockstatic-opaque-lane1_3', geometry: bars, material: alloy }],
  }, 0x8299ad, HARBOUR_UNDERLAY_PARTS.place_shuttle_dock.shoulderMaterials);
  t.after(() => geometry.dispose());
  const position = geometry.getAttribute('position');
  const normal = geometry.getAttribute('normal');
  const strip = geometry.getAttribute('shoulderUv');
  const spans = new Map();
  for (let i = 0; i < position.count; i++) {
    assert.equal(strip.getZ(i), 1, 'every alloy vertex is shoulder');
    if (normal.getY(i) < 0.9) continue;
    const bar = position.getX(i) > 25 ? 'cross' : 'long';
    const span = spans.get(bar) || { v: [Infinity, -Infinity], u: -Infinity };
    span.v = [Math.min(span.v[0], strip.getY(i)), Math.max(span.v[1], strip.getY(i))];
    span.u = Math.max(span.u, strip.getX(i));
    spans.set(bar, span);
  }
  for (const [bar, span] of spans) {
    assert.ok(Math.abs(span.v[0]) < 1e-6 && Math.abs(span.v[1] - 1) < 1e-6, `${bar} bar: v runs across its own width`);
    assert.ok(Math.abs(span.u - Math.round(span.u)) < 1e-6 && span.u >= 1, `${bar} bar: whole repeats (u ${span.u})`);
  }
  assert.equal(spans.size, 2);
});
