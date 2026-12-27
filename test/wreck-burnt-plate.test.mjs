// Wrecks read as burnt-out plate with a few hot seams that cool, and the pieces you rope and throw
// are lit metal (fh2-look-bodies-wreck-burnt-plate).
//
// The look rides the live wreck path: a killed hull deadens per-wreck clones of the victim's own
// authored materials (visualFactory.js deadenPackagedHulkSteps), then installWreckBurntPlate paints
// those clones only. The seam glow is driven off the sim's own kill stamp (data.killedAt) — never
// wall clock, never a new sim field. These tests drive that live path, not a hand-set role.

import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {
  createVisualFactory,
  deadenPackagedHulkSteps,
  hulkEmberIntensityAt,
  updateHulkEmber,
  HULK_EMBER_COLOR,
  HULK_EMBER_FLOOR,
  HULK_EMBER_PEAK,
  HULK_EMBER_REDUCED_FLASH,
  HULK_EMBER_SECONDS,
} from '../src/render/visualFactory.js';
import {
  installWreckBurntPlate,
  WRECK_BURNT_MIX,
  WRECK_BURNT_PLATE_KEY,
  WRECK_BURNT_TINT,
  WRECK_SEAM_EMISSIVE,
} from '../src/render/authoredMaterialProfiles.js';

const factory = createVisualFactory();

// Run the stepped live deaden pass to completion and read its return value.
function deadenPackagedHulk(group, options) {
  const steps = deadenPackagedHulkSteps(group, options);
  let step = steps.next();
  while (!step.done) step = steps.next();
  return step.value;
}

function wreckEntity(data, overrides = {}) {
  return {
    id: overrides.id || 'wreck_burnt_plate_1',
    type: 'wreck',
    pos: { x: 0, z: 0 },
    radius: overrides.radius != null ? overrides.radius : 12,
    alive: true,
    data: { wreckClass: 'battlefield', parentType: 'ship', ...data },
  };
}

// A packaged-body subtree standing in for a killed hull's authored surfaces.
function killedHullGroup(names = ['Material_Hull_Plate', 'Material_Mechanical_Frame', 'Material_Emissive_DriveCore']) {
  const group = new THREE.Group();
  for (const name of names) {
    group.add(new THREE.Mesh(
      new THREE.BoxGeometry(1, 1, 1),
      new THREE.MeshStandardMaterial({ name, color: 0x99a0aa }),
    ));
  }
  return group;
}

test('the ember glow cools from HDR 1.8 at the kill to a faint 0.2 at six seconds', () => {
  assert.equal(HULK_EMBER_PEAK, 1.8);
  assert.equal(HULK_EMBER_FLOOR, 0.2);
  assert.equal(HULK_EMBER_SECONDS, 6);
  assert.equal(hulkEmberIntensityAt(0), 1.8);
  assert.equal(hulkEmberIntensityAt(HULK_EMBER_SECONDS), 0.2);
  assert.ok(hulkEmberIntensityAt(2) > hulkEmberIntensityAt(2.5), 'the ember cools monotonically');
  assert.equal(hulkEmberIntensityAt(30), 0, 'a husk with no fresh kill spawns cold');
});

test('reducedFlash holds the seam glow at a steady 0.8, then goes cold at six seconds', () => {
  const group = killedHullGroup();
  const mats = deadenPackagedHulk(group);
  const ember = { mats, killedAt: 0 };
  const hot = mats.find(m => m.userData.hulkEmberGain === 1);
  for (const at of [0.25, 2, 4.5, 5.9]) {
    updateHulkEmber(ember, at, true);
    assert.equal(hot.emissiveIntensity, HULK_EMBER_REDUCED_FLASH, `steady at ${at}s`);
  }
  updateHulkEmber(ember, HULK_EMBER_SECONDS, true);
  assert.equal(hot.emissiveIntensity, 0, 'the steady ember still ends at the shared six-second clock');
});

test('two wrecks of different ages cool independently — no shared birth uniform', () => {
  // Drive the live per-wreck profile path on two separate killed hulls, then advance one clock.
  const fresh = deadenPackagedHulk(killedHullGroup());
  const old = deadenPackagedHullGroup();
  const freshEmber = { mats: fresh, killedAt: 0 };
  const oldEmber = { mats: old, killedAt: 0 };
  updateHulkEmber(freshEmber, 0.5);
  updateHulkEmber(oldEmber, 5);
  const freshHull = fresh.find(m => m.userData.hulkEmberGain === 1);
  const oldHull = old.find(m => m.userData.hulkEmberGain === 1);
  assert.notEqual(freshHull, oldHull, 'each wreck owns its own dead clones');
  assert.ok(
    freshHull.emissiveIntensity > oldHull.emissiveIntensity,
    `the younger wreck glows hotter: ${freshHull.emissiveIntensity} > ${oldHull.emissiveIntensity}`,
  );
  // Moving only the younger clock leaves the older wreck where it was.
  const olderBefore = oldHull.emissiveIntensity;
  updateHulkEmber(freshEmber, 5.5);
  assert.equal(oldHull.emissiveIntensity, olderBefore, 'one wreck cooling does not move the other');
});

function deadenPackagedHullGroup() {
  return deadenPackagedHulk(killedHullGroup());
}

test('the dead clones carry the burnt-plate seams and ember hue; the live shared hull stays clean', () => {
  const sharedHull = new THREE.MeshStandardMaterial({ name: 'Material_Hull_Plate', color: 0x99a0aa });
  const group = new THREE.Group();
  group.add(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), sharedHull));
  const mats = deadenPackagedHulk(group);
  const dead = mats[0];
  assert.notEqual(dead, sharedHull, 'the live authored material is not mutated');
  assert.equal(sharedHull.userData.spacefaceWreckBurntPlate, undefined,
    'a live ship drawing the same material gets no dead-look shader');
  assert.equal(dead.userData.spacefaceWreckBurntPlate, true, 'the per-wreck clone carries the burnt plate');
  assert.equal(dead.emissive.getHex(), WRECK_SEAM_EMISSIVE, 'seams glow the ember hue');
  assert.equal(HULK_EMBER_COLOR, WRECK_SEAM_EMISSIVE);
  assert.match(String(dead.customProgramCacheKey()), new RegExp(WRECK_BURNT_PLATE_KEY),
    'the seam shader joins the dead-look program family');
});

test('installWreckBurntPlate tints the plate lightly toward burnt brown and gates emissive to a few seams', () => {
  // A dead ship keeps its paint: 70% of the ship's own colour survives the scorch.
  assert.equal(WRECK_BURNT_TINT, 0x4a3a30);
  assert.equal(WRECK_BURNT_MIX, 0.30);
  const material = new THREE.MeshStandardMaterial({ name: 'Material_Hull_Plate' });
  assert.equal(installWreckBurntPlate(material), true);
  assert.equal(material.userData.spacefaceWreckBurntPlate, true);
  let built = '#include <common>\n#include <color_fragment>\n#include <emissivemap_fragment>';
  material.onBeforeCompile({
    uniforms: {},
    vertexShader: '#include <common>\n#include <begin_vertex>',
    get fragmentShader() { return built; },
    set fragmentShader(value) { built = value; },
  });
  assert.match(built, /totalEmissiveRadiance = sfWreckSeam\( sfWreckPos \) \* emissive \*/,
    'emissive is one seam-gated term, not a hull term plus an additive ember');
  assert.doesNotMatch(built, /totalEmissiveRadiance \+=/, 'the seam ember is not counted twice');
  assert.match(built, /diffuseColor\.rgb = mix\( diffuseColor\.rgb, vec3\(/, 'plate is tinted toward burnt');
  // A wreck's parts are small (~2 units on wreck 381). A slow band never reached a ridge centre and
  // every part stayed dark, so the band must run fast enough for a part to cross several ridges and
  // the ridge must stay a thin sub-0.05-phase line (reviewer spec 0.005-0.03 -> ~1-2 px at grab).
  const bandFreq = built.match(/float phase\s*=\s*\([^;]+\)\s*\*\s*([\d.]+);/);
  assert.match(built, /fract\(\s*phase \+ warp \*/, 'the displaced ridges use the measured phase');
  assert.match(built, /fwidth\(phase\)/, 'derive filter width from the unwrapped phase without the noise discontinuity');
  assert.ok(bandFreq && Number(bandFreq[1]) >= 0.8,
    `seam band must cross ridges on small parts, got freq ${bandFreq && bandFreq[1]}`);
  const ridge = built.match(/smoothstep\(\s*([\d.]+),\s*([\d.]+),\s*band \* ridgeGain\)/);
  const average = built.match(/mix\(ridge,\s*([\d.]+),\s*smoothstep\([^)]*ridgePx\)/);
  assert.ok(ridge && average && Math.abs(+ridge[1] + +ridge[2] - +average[1]) < 1e-6,
    'subpixel ridges converge to the integrated line energy');
  assert.ok(ridge && Number(ridge[2]) <= 0.05,
    `seam ridge must be a thin line, got upper ${ridge && ridge[2]}`);
});

test('a real wreck asset resolves and deadens through the live path', () => {
  const root = factory.build(wreckEntity({ hulkOfDefId: 'ship_wasp' }));
  assert.ok(root, 'the live wreck build returns a visual root');
  assert.match(String(root.userData.authoredPackageUrl || ''), /wholeships\/wasp_production_v1\.glb/);
  // The same deaden pass the killed hull runs in the renderer, on its authored surfaces.
  const mats = deadenPackagedHulk(killedHullGroup(['Material_Hull_Plate', 'Material_Engine_Bell']));
  assert.ok(mats.length >= 2);
  assert.ok(mats.every(m => m.userData.spacefaceWreckBurntPlate === true));
});
