import test from 'node:test';
import assert from 'node:assert/strict';
import { combatSpawnableExemplarSpecs, createVisualFactory } from '../src/render/visualFactory.js';
import { installVisualOverrides } from '../src/render/visualOverrides.js';
import {
  OPENING_CAST_PROGRAM_HOLD,
  isHeldOpeningCastMaterial,
  openingCastProgramHoldStats,
  openingSiteMachineKinds,
  resetOpeningCastProgramHoldsForTest,
} from '../src/render/openingCastProgramHold.js';
import { disposeMorrowVisual } from '../src/render/characters/morrowModel.js';
import { disposeVesperVisual } from '../src/render/characters/vesperModel.js';
import { morrowEntitySpec } from '../src/systems/morrow.js';
import { vesperEntitySpec } from '../src/systems/vesper.js';

const factory = () => installVisualOverrides(createVisualFactory());

function materials(root) {
  const out = new Set();
  root.traverse((o) => { for (const m of (Array.isArray(o.material) ? o.material : o.material ? [o.material] : [])) out.add(m); });
  return [...out];
}

// Everything three's program cache key reads from a material or its draw that differs by recipe.
function programFingerprints(root) {
  const out = new Set();
  root.traverse((o) => {
    if (!o.isMesh) return;
    for (const m of (Array.isArray(o.material) ? o.material : [o.material])) {
      out.add(JSON.stringify([
        m.type, m.vertexShader || null, m.fragmentShader || null, m.defines || null,
        typeof m.customProgramCacheKey === 'function' ? m.customProgramCacheKey() : null,
        m.onBeforeCompile ? String(m.onBeforeCompile) : null, m.side, m.vertexColors, m.flatShading,
        m.toneMapped, !!m.map, !!m.normalMap, !!m.emissiveMap, !!m.roughnessMap, !!m.metalnessMap,
        (m.clearcoat || 0) > 0, (m.transmission || 0) > 0,
        o.receiveShadow, o.isInstancedMesh === true, Object.keys(o.geometry.attributes).sort(),
      ]));
    }
  });
  return [...out].sort();
}

const kindOf = (spec) => (spec.data.morrow ? 'morrow' : spec.data.vesper ? 'vesper' : `machine:${spec.data.machine.kind}`);
const openingSpecs = () => combatSpawnableExemplarSpecs('opening-warm:spawnable:')
  .filter((spec) => spec.data && spec.data[OPENING_CAST_PROGRAM_HOLD] === true);

test('only the ordinary opening warm carries the opening-cast program holds', () => {
  assert.deepEqual(openingSiteMachineKinds(), ['surveyor_prism']);
  assert.deepEqual(openingSpecs().map(kindOf).sort(), ['machine:surveyor_prism', 'morrow', 'vesper']);
  for (const prefix of ['crucible-warm:spawnable:', 'survival-roster-prewarm:spawnable:']) {
    assert.equal(combatSpawnableExemplarSpecs(prefix).some((spec) => spec.data && spec.data[OPENING_CAST_PROGRAM_HOLD]), false, prefix);
  }
});

test('the first opening exemplar per kind holds its materials; later builds stay ordinary', () => {
  resetOpeningCastProgramHoldsForTest();
  const vf = factory();
  const roots = Object.fromEntries(openingSpecs().map((spec) => [kindOf(spec), vf.build(spec)]));
  assert.equal(roots.morrow.name, 'MORROW_R07');
  assert.equal(roots.vesper.name, 'VESPER_SV3');
  assert.equal(roots['machine:surveyor_prism'].userData.machineKind, 'surveyor_prism');
  for (const root of Object.values(roots)) {
    for (const m of materials(root)) {
      assert.equal(isHeldOpeningCastMaterial(m), true, m.name);
      assert.equal(m.userData.spacefaceSharedAsset, true, m.name);
    }
  }
  const stats = openingCastProgramHoldStats();
  assert.deepEqual(Object.keys(stats).sort(), ['machine:surveyor_prism', 'morrow', 'vesper']);
  for (const spec of openingSpecs()) {
    const again = vf.build(spec);
    assert.ok(materials(again).every((m) => !isHeldOpeningCastMaterial(m)), kindOf(spec));
  }
  assert.deepEqual(openingCastProgramHoldStats(), stats);
  resetOpeningCastProgramHoldsForTest();
});

test('live bodies share every program recipe with the held exemplar and keep their own materials', () => {
  resetOpeningCastProgramHoldsForTest();
  const vf = factory();
  const held = Object.fromEntries(openingSpecs().map((spec) => [kindOf(spec), vf.build(spec)]));
  const live = {
    morrow: vf.build({ ...morrowEntitySpec(), id: 'live-morrow', alive: true, flags: {} }),
    vesper: vf.build({ ...vesperEntitySpec(), id: 'live-vesper', alive: true, flags: {} }),
    // Same data shape precursorMachines.js spawns.
    'machine:surveyor_prism': vf.build({ id: 'live-prism', type: 'machine', pos: { x: 480, z: -220 }, rot: 1.2, radius: 12,
      collides: false, physicsBody: false, hull: 400, factionId: 'faction_verge_layers', alive: true, flags: {},
      data: { name: 'x', scanLabel: 'x', scannerSignalKind: 'anomaly',
        machine: { kind: 'surveyor_prism', siteId: 'helios_unanswered_survey', phase: 0.4, t: 0, interrogated: false, anchor: { x: 480, z: -220 }, sweepT: 0 } } }),
  };
  for (const kind of Object.keys(live)) {
    assert.deepEqual(programFingerprints(live[kind]), programFingerprints(held[kind]), kind);
    const heldSet = new Set(materials(held[kind]));
    assert.ok(materials(live[kind]).every((m) => !heldSet.has(m)), kind);
  }
  // Bells are separate bodies built from the same recipes; none may need a program the hold lacks.
  const heldVesperPrints = new Set(programFingerprints(held.vesper));
  for (const index of [0, 1, 2]) {
    const bell = vf.build({ ...vesperEntitySpec(undefined, index), id: `live-bell-${index}`, alive: true, flags: {} });
    for (const print of programFingerprints(bell)) assert.ok(heldVesperPrints.has(print), `bell ${index}: ${print.slice(0, 120)}`);
  }
  resetOpeningCastProgramHoldsForTest();
});

test('character disposers and the shared teardown flag leave held materials alive', () => {
  resetOpeningCastProgramHoldsForTest();
  const vf = factory();
  for (const spec of openingSpecs().filter((s) => s.type === 'drone')) {
    const root = vf.build(spec);
    let disposed = 0;
    for (const m of materials(root)) m.addEventListener('dispose', () => { disposed += 1; });
    if (spec.data.morrow) disposeMorrowVisual(root); else disposeVesperVisual(root);
    assert.equal(disposed, 0, kindOf(spec));
  }
  // An ordinary (unheld) build still frees its materials.
  const plain = vf.build({ ...morrowEntitySpec(), id: 'plain-morrow', alive: true, flags: {} });
  let freed = 0;
  for (const m of materials(plain)) m.addEventListener('dispose', () => { freed += 1; });
  disposeMorrowVisual(plain);
  assert.equal(freed, materials(plain).length);
  resetOpeningCastProgramHoldsForTest();
});

test('the holding exemplar shows its hidden story parts to the compile; live builds keep them hidden', async () => {
  resetOpeningCastProgramHoldsForTest();
  const specs = combatSpawnableExemplarSpecs('opening-warm:spawnable:');
  const morrowSpec = specs.find((s) => /cast:morrow$/.test(s.id));
  assert.ok(morrowSpec, 'the opening warm carries the Morrow hold spec');
  const vf = factory();
  const exemplar = vf.build(morrowSpec);
  const hiddenInExemplar = [];
  exemplar.traverse((o) => { if (o !== exemplar && o.visible === false) hiddenInExemplar.push(o.name); });
  assert.deepEqual(hiddenInExemplar, [], 'curtains / return front compile with the exemplar');
  const field = exemplar.getObjectByName('Morrow_opt_in_field');
  assert.ok(field && field.userData.openingCastHoldShownForCompile);
  const live = vf.build(morrowEntitySpec());
  assert.equal(live.getObjectByName('Morrow_opt_in_field').visible, false, 'a live Morrow is untouched');
  resetOpeningCastProgramHoldsForTest();
});
