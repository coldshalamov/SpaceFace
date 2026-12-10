import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import * as THREE from 'three';
import { applyFrameOrigin, globalToFrame } from '../src/core/coordinates.js';
import {
  HARBOUR_UNDERLAY_BY_SECTOR, HARBOUR_UNDERLAY_PARTS,
  authoredGeometryForPart, buildHarbourUnderlay, harbourFadeAt, harbourUnderlayRow,
  planHarbourUnderlay, syncHarbourUnderlay, updateHarbourUnderlay,
} from '../src/render/harbourUnderlay.js';
import { withSectorLandmark } from '../src/render/sectorLandmarkBackground.js';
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
  assert.equal(plan.loops.length, 3);
  assert.equal(plan.tugs.length, 10);
  for (const loop of plan.loops) assert.ok(loop.y >= -120 && loop.y <= -40);
  for (const tug of plan.tugs) assert.ok(tug.speed >= 6 && tug.speed <= 14);

  const again = planHarbourUnderlay('sector_helios_prime');
  assert.deepEqual(again.instances, plan.instances, 'same sector id, same ring');
  assert.deepEqual(again.loops, plan.loops);
  assert.deepEqual(again.tugs, plan.tugs);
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
  assert.equal(cost.drawCalls, 4, 'three instanced parts plus one tug points draw');
  assert.equal(cost.instancedMeshes, 3);
  assert.equal(cost.pointLights, 0);
  for (const mesh of handle.meshes.values()) {
    assert.equal(mesh.count, 8);
    assert.equal(mesh.castShadow, false);
    assert.equal(mesh.receiveShadow, false);
  }
  assert.equal(handle.tugLights.isPoints, true);
  assert.equal(handle.tugGeometry.getAttribute('position').count, 10);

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
    fragmentShader: '#include <common>\n#include <fog_fragment>',
  };
  handle.material.onBeforeCompile(shader);
  assert.match(shader.vertexShader, /vUnderlayViewDist = length\( mvPosition\.xyz \)/);
  assert.match(shader.fragmentShader, /uUnderlayBg/);
  assert.match(shader.fragmentShader, /1400\.0/);
  assert.equal(shader.uniforms.uUnderlayBg, handle.fadeUniform);

  const tugBefore = [...handle.tugGeometry.getAttribute('position').array];
  const gantry = handle.meshes.get('place_maintenance_gantry');
  const matrixBefore = [...gantry.instanceMatrix.array];
  for (let i = 0; i < 4; i++) updateHarbourUnderlay(handle, 0.25, scene.fog.color);
  const tugAfter = [...handle.tugGeometry.getAttribute('position').array];
  assert.ok(tugBefore.some((v, i) => Math.abs(v - tugAfter[i]) > 0.1), 'tug lights travel their loops');
  const matrixAfter = [...gantry.instanceMatrix.array];
  const maxDelta = matrixBefore.reduce((m, v, i) => Math.max(m, Math.abs(v - matrixAfter[i])), 0);
  assert.ok(maxDelta > 1e-5, 'gantry instances sweep at 0.01 rad/s');

  const gone = syncHarbourUnderlay(scene, 'sector_ceres_belt', { previous: handle });
  assert.equal(gone, null, 'no underlay mounts outside Helios');
  assert.equal(handle.disposed, true);
  assert.equal(scene.getObjectByName('HarbourUnderlay_sector_helios_prime'), undefined);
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
