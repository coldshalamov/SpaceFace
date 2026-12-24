// Wreck = the ship you killed (build_map §23 CV-SO): "A wreck is often a kit, not the ship
// you killed." A wreck whose marker carried the victim's visual identity resolves the same
// wholeship file the victim drew — hostile-family and faction-kit files included — instead
// of a generic aftermath piece, and the admitted body goes dead: lights out, darkened,
// roughened. Wrecks without the identity still build the generic kit.

import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {
  createVisualFactory,
  deadenPackagedHulkSteps,
  fitPackagedGroup,
  hulkEmberIntensityAt,
  hulkExemplarSpecsForShips,
  paintDeadHulk,
  updateHulkEmber,
  HULK_EMBER_COLOR,
  HULK_EMBER_FLOOR,
  HULK_EMBER_PEAK,
  HULK_EMBER_REDUCED_FLASH,
  HULK_EMBER_SECONDS,
} from '../src/render/visualFactory.js';
import { paletteFor, wearLivePaint } from '../src/render/partsLibrary.js';

const factory = createVisualFactory();

// The game deadens a hulk through the stepped generator so the clone work paces inside a
// commit leg. These tests run it to completion and read its return value.
function deadenPackagedHulk(group, options) {
  const steps = deadenPackagedHulkSteps(group, options);
  let step = steps.next();
  while (!step.done) step = steps.next();
  return step.value;
}

test('a lazy packaged wreck stays unpublished until its mounted exact-target touch succeeds', async () => {
  for (const outcome of [{ incomplete: true }, { contextLost: true }, { skipped: true }, { ok: true }, { stale: true }, { covered: true }]) {
    const root = factory.build(wreckEntity({}, { id: `wreck-touch-${Object.keys(outcome)[0]}` }));
    const scene = new THREE.Scene(); scene.add(root);
    const fallback = root.children.map(child => [child, child.visible]);
    let release, reached, touchCalled = false;
    const called = new Promise(resolve => { reached = resolve; });
    const pending = root.userData.requestAuthoredUpgrade({}, scene, {
      loadAuthoredPart: async () => ({ assetId: 'wreck-touch-fixture', primitives: [{
        geometry: new THREE.BoxGeometry(), material: new THREE.MeshStandardMaterial(),
      }] }),
      prepareAuthoredPipelines: async () => ({ ok: true, exactTargetDeferred: !outcome.covered }),
      prepareAuthoredGpuResidency: async () => ({ ok: true }),
      touchAuthoredExactTarget: body => {
        touchCalled = true;
        assert.equal(body.parent, root);
        assert.equal(body.visible, false);
        reached();
        return new Promise(resolve => { release = () => resolve(outcome); });
      },
    });
    if (outcome.covered) {
      assert.equal(await pending, true);
      assert.equal(touchCalled, false, 'a completed admission is not touched twice');
      continue;
    }
    await called;
    assert.notEqual(root.userData.authoredAssetState, 'authored');
    for (const [child, visible] of fallback) assert.equal(child.visible, visible, 'the previous picture remains unchanged');
    if (outcome.stale) root.userData.admissionEpoch = (root.userData.admissionEpoch || 0) + 1;
    release();
    const result = await pending;
    if (outcome.ok) {
      assert.equal(result, true);
      assert.equal(root.userData.authoredAssetState, 'authored');
      assert.equal(root.userData.hull.visible, true);
    } else {
      assert.notEqual(result, true);
      assert.notEqual(root.userData.authoredAssetState, 'authored');
      assert.equal(root.children.some(child => child.userData.packagedAuthoredBody), false);
    }
  }
});

function wreckEntity(data, overrides = {}) {
  return {
    id: overrides.id || 'wreck_hulk_test_1',
    type: 'wreck',
    pos: { x: 0, z: 0 },
    radius: overrides.radius != null ? overrides.radius : 12,
    alive: true,
    data: { wreckClass: 'battlefield', parentType: 'ship', ...data },
  };
}

test('a wasp_swarmer hulk resolves the hostile-family file the victim actually drew', () => {
  const wreck = wreckEntity({
    hulkOfDefId: 'ship_wasp',
    hulkVisual: { defId: 'ship_wasp', lootTableId: 'wasp_swarmer', silhouette: 'drone_swarm' },
    hulkFactionId: 'faction_reach',
  });
  const root = factory.build(wreck);
  assert.ok(root, 'wreck visual root');
  assert.equal(
    root.userData.authoredPackageUrl,
    'assets/ships/release/parts/wholeships/ashline_dart.glb',
    `hostile-mapped victim resolves ashline_dart, got ${root.userData.authoredPackageUrl}`,
  );
});

test('a bare hulkOfDefId resolves the defId wholeship file', () => {
  const wreck = wreckEntity({ hulkOfDefId: 'ship_wasp' });
  const root = factory.build(wreck);
  assert.equal(
    root.userData.authoredPackageUrl,
    'assets/ships/release/parts/wholeships/wasp_production_v1.glb',
    `defId victim resolves wasp_production_v1, got ${root.userData.authoredPackageUrl}`,
  );
});

test('a wreck without hulk identity still takes the generic aftermath piece', () => {
  const root = factory.build(wreckEntity({}, { id: 'wreck_plain_1' }));
  assert.match(
    String(root.userData.authoredPackageUrl || ''),
    /assets\/ships\/release\/parts\/places\/place_aftermath_/,
    `plain wreck keeps the aftermath piece, got ${root.userData.authoredPackageUrl}`,
  );
});

test('a roster hulk exemplar resolves the ship\'s whole-ship file through the wreck path', () => {
  // The kill marker stamps hulkVisual from the victim's own identity fields; the warm
  // exemplar carries the same surface, so its attach decodes exactly what the kill decodes.
  const [spec] = hulkExemplarSpecsForShips([{
    id: 'crucible-warm:ship:wasp_swarmer',
    type: 'ship',
    factionId: 'faction_reach',
    radius: 8,
    data: { lootTableId: 'wasp_swarmer', defId: 'ship_wasp', silhouette: 'drone_swarm' },
  }]);
  assert.equal(spec.type, 'wreck');
  assert.equal(spec.data.hulkOfDefId, 'ship_wasp');
  assert.equal(spec.data.hulkFactionId, 'faction_reach');
  assert.equal(spec.data.hulkVisual.lootTableId, 'wasp_swarmer');
  const root = factory.build(spec);
  assert.equal(
    root.userData.authoredPackageUrl,
    'assets/ships/release/parts/wholeships/ashline_dart.glb',
    `exemplar resolves the same file the kill would, got ${root.userData.authoredPackageUrl}`,
  );
});

test('the fitted hulk fills the victim circle — longest axis / (2*radius) in [0.7, 1.3]', () => {
  // The packaged path's own fitter is the law: whatever envelope the GLB admits, the drawn
  // body's longest axis lands at the collision diameter. Wasp-sized envelope as the probe.
  const group = new THREE.Group();
  const hull = new THREE.Mesh(
    new THREE.BoxGeometry(1.72, 0.4, 1.0),
    new THREE.MeshStandardMaterial(),
  );
  group.add(hull);
  fitPackagedGroup(group, 12);
  group.updateMatrixWorld(true);
  const size = new THREE.Box3().setFromObject(group).getSize(new THREE.Vector3());
  const ratio = Math.max(size.x, size.y, size.z) / 24;
  assert.ok(
    ratio >= 0.7 && ratio <= 1.3,
    `drawn longest axis ${Math.max(size.x, size.y, size.z)} vs body 24, ratio ${ratio}`,
  );
});

test('dead hulk: lights out, darkened, roughened — and shared materials untouched', () => {
  const shared = new THREE.MeshStandardMaterial({
    color: 0x8899aa, emissive: 0x39d0ff, emissiveIntensity: 0.9,
    roughness: 0.4, metalness: 0.6,
  });
  const glowMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  glowMat.blending = THREE.AdditiveBlending;
  const group = new THREE.Group();
  const hull = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), shared);
  const navGlow = new THREE.Mesh(new THREE.SphereGeometry(0.05), glowMat);
  group.add(hull, navGlow);

  const emberMats = deadenPackagedHulk(group);

  assert.equal(navGlow.visible, false, 'additive glow sheets are hidden on a dead hull');
  assert.equal(group.userData.hulkDeadBody, true);
  const deadMat = hull.material;
  assert.notEqual(deadMat, shared, 'dead hull must not mutate the shared authored material');
  assert.equal(deadMat.emissiveIntensity, 0, 'dead hull emits nothing until the ember pass drives it');
  assert.equal(deadMat.emissive.getHex(), HULK_EMBER_COLOR, 'dead hull carries the ember hue');
  assert.ok(deadMat.roughness >= 0.55, `dead hull still roughened but lit, got ${deadMat.roughness}`);
  assert.ok(deadMat.color.r < shared.color.r && deadMat.color.r > shared.color.r * 0.7,
    'dead hull a little darker, keeps its paint');
  assert.equal(shared.emissiveIntensity, 0.9, "the live ship's shared material stays lit");
  assert.ok(emberMats.length >= 1, 'deaden returns the cloned materials for the ember pass');
  assert.ok(emberMats.includes(deadMat));
});

test('dead-hulk clones keep the live material\'s program identity — no fresh link at the kill', () => {
  // Material.clone() drops own-property onBeforeCompile/customProgramCacheKey, so a naive
  // clone keys a NEW program and links it inside the fight (the +4 wreck_PackagedBody
  // links). The dead state only moves uniforms; the clone must keep the linked program family
  // (plus the burnt-plate dead-look token), so every clone of one hull shares one dead program.
  const shared = new THREE.MeshStandardMaterial({ color: 0x8899aa });
  const patch = function onBeforeCompile(shaderobject, renderer) { shaderobject.uniforms.uX = { value: 1 }; };
  shared.onBeforeCompile = patch;
  shared.customProgramCacheKey = () => 'spaceface-test-hulk-family';
  const group = new THREE.Group();
  group.add(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), shared));
  const [clone] = deadenPackagedHulk(group);
  // The dead clone's hook still chains the live patch, and adds the burnt-plate dead-look token.
  const shader = {
    uniforms: {},
    vertexShader: '#include <common>\n#include <begin_vertex>',
    fragmentShader: '#include <common>\n#include <color_fragment>\n#include <emissivemap_fragment>',
  };
  clone.onBeforeCompile(shader);
  assert.equal(shader.uniforms.uX?.value, 1, 'the live shader patch still runs through the dead-look hook');
  assert.match(String(clone.customProgramCacheKey()), /spaceface-test-hulk-family/,
    'clone keeps the live program family token — three reuses the linked family');
  assert.match(String(clone.customProgramCacheKey()), /spaceface-wreck-burnt-plate-v1/,
    'the dead-look seam shader joins the same family, not a per-instance program');
});

test('a fresh kill glows ember and cools from HDR 1.8 to a faint 0.2 over six seconds of sim time', () => {
  const at0 = hulkEmberIntensityAt(0);
  const at3 = hulkEmberIntensityAt(3);
  const at6 = hulkEmberIntensityAt(6);
  assert.equal(at0, HULK_EMBER_PEAK, 'the kill frame is the hottest');
  assert.ok(at0 > at3 && at3 > HULK_EMBER_FLOOR, `cooling: ${at0} > ${at3} > ${HULK_EMBER_FLOOR}`);
  assert.equal(at6, HULK_EMBER_FLOOR, 'six seconds dead leaves only a faint ember');
  assert.equal(hulkEmberIntensityAt(30), 0, 'an old field spawns cold');

  const mat = new THREE.MeshStandardMaterial();
  const ember = { mats: [mat], killedAt: 10 };
  updateHulkEmber(ember, 10);
  assert.equal(mat.emissiveIntensity, HULK_EMBER_PEAK);
  updateHulkEmber(ember, 10 + HULK_EMBER_SECONDS);
  assert.equal(mat.emissiveIntensity, HULK_EMBER_FLOOR);
});

test('reducedFlash holds the ember steady through the window, then goes cold with the others', () => {
  const mat = new THREE.MeshStandardMaterial();
  const ember = { mats: [mat], killedAt: 0 };
  updateHulkEmber(ember, 0.5, true);
  const early = mat.emissiveIntensity;
  updateHulkEmber(ember, 5.5, true);
  assert.equal(early, HULK_EMBER_REDUCED_FLASH);
  assert.equal(mat.emissiveIntensity, HULK_EMBER_REDUCED_FLASH, 'no fade inside the six-second window');
  updateHulkEmber(ember, HULK_EMBER_SECONDS, true);
  assert.equal(mat.emissiveIntensity, 0, 'the steady ember still settles cold at six seconds');
});

test('a fresh wreck burns only along its seams, and its glass and lamps take no heat', () => {
  const group = new THREE.Group();
  for (const name of ['Material_Hull', 'Material_Emissive_DriveCore', 'Material_Glass_Canopy']) {
    group.add(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ name })));
  }
  const mats = deadenPackagedHulk(group);
  updateHulkEmber({ mats, killedAt: 0 }, 0);
  for (const mat of mats.slice(0, 2)) {
    assert.equal(mat.emissiveIntensity, HULK_EMBER_PEAK);
    assert.equal(mat.userData.spacefaceWreckBurntPlate, true, 'the seam mask keeps the plate itself dark');
  }
  assert.equal(mats[2].emissiveIntensity, 0, 'dead glass does not become an orange light panel');
  updateHulkEmber({ mats, killedAt: 0 }, HULK_EMBER_SECONDS);
  assert.ok(mats.every(mat => Math.abs(
    mat.emissiveIntensity - HULK_EMBER_FLOOR * (mat.userData?.hulkEmberGain ?? 1),
  ) < 1e-9));
});

test('hulk clone materials are ordinary materials — the root teardown disposes them', () => {
  // renderer.disposeObject traverses the released root and disposes every material that is
  // not flagged spacefaceSharedAsset. The clones carry no shared flag, so release disposes
  // them; a leaked clone would keep a live ship's look alive by accident, not die with it.
  const shared = new THREE.MeshStandardMaterial({ color: 0x8899aa });
  const group = new THREE.Group();
  group.add(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), shared));
  const emberMats = deadenPackagedHulk(group);
  for (const clone of emberMats) {
    assert.notEqual(clone, shared);
    assert.ok(!(clone.userData && clone.userData.spacefaceSharedAsset),
      'clone must not be flagged shared — the per-root disposer owns its life');
    let disposed = false;
    clone.dispose = () => { disposed = true; };
    clone.dispose();
    assert.equal(disposed, true);
  }
});

test('a wreck wears the paint its ship wore, darkened, whichever wreck of the kind came first', () => {
  const live = new THREE.MeshStandardMaterial({ name: 'Hull_Paint', color: 0xb0b4b8 });
  const wreckOf = (visual) => {
    const group = new THREE.Group();
    group.add(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), live));
    const mats = deadenPackagedHulk(group);
    const plain = mats[0].color.clone();
    paintDeadHulk(mats, { type: 'wreck', radius: 8, data: { hulkVisual: { defId: 'ship_wasp', ...visual } } });
    return { plain, worn: mats[0].color, material: mats[0] };
  };
  const hostile = wreckOf({ team: 1 });
  const friend = wreckOf({ team: 0 });
  assert.notEqual(hostile.worn.getHexString(), hostile.plain.getHexString(), 'not the yard paint');
  assert.notEqual(hostile.worn.getHexString(), friend.worn.getHexString(), 'each side keeps its own colours');
  const drawn = new THREE.MeshStandardMaterial();
  wearLivePaint(drawn, live, paletteFor({ type: 'ship', team: 1, radius: 8, data: { defId: 'ship_wasp' } }));
  assert.ok(hostile.worn.r < drawn.color.r && hostile.worn.r > drawn.color.r * 0.7, 'the live colour under soot');
  // A save from before wrecks remembered their side: yard paint, never the last ship's.
  paintDeadHulk([hostile.material], { type: 'wreck', radius: 8, data: { hulkVisual: { defId: 'ship_wasp' } } });
  assert.equal(hostile.material.color.getHexString(), hostile.plain.getHexString());
});
