import test from 'node:test';
import assert from 'node:assert/strict';
import { combatSpawnableExemplarSpecs, createVisualFactory } from '../src/render/visualFactory.js';
import { installVisualOverrides } from '../src/render/visualOverrides.js';
import {
  CHARACTER_PROGRAM_HOLD,
  characterProgramHoldStats,
  isHeldCharacterMaterial,
  resetCharacterProgramHoldsForTest,
} from '../src/render/characters/characterProgramHold.js';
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
        m.toneMapped, !!m.map, !!m.normalMap, !!m.emissiveMap, (m.clearcoat || 0) > 0, (m.transmission || 0) > 0,
        o.receiveShadow, o.isInstancedMesh === true, Object.keys(o.geometry.attributes).sort(),
      ]));
    }
  });
  return [...out].sort();
}

const openingSpecs = () => combatSpawnableExemplarSpecs('opening-warm:spawnable:')
  .filter((spec) => spec.data && spec.data[CHARACTER_PROGRAM_HOLD] === true);

test('only the ordinary opening warm carries the story-character program holds', () => {
  const kinds = openingSpecs().map((spec) => (spec.data.morrow ? 'morrow' : spec.data.vesper ? 'vesper' : '?'));
  assert.deepEqual(kinds.sort(), ['morrow', 'vesper']);
  for (const prefix of ['crucible-warm:spawnable:', 'survival-roster-prewarm:spawnable:']) {
    assert.equal(combatSpawnableExemplarSpecs(prefix).some((spec) => spec.data && spec.data[CHARACTER_PROGRAM_HOLD]), false, prefix);
  }
});

test('the first opening exemplar per character holds its materials; later builds stay ordinary', () => {
  resetCharacterProgramHoldsForTest();
  const vf = factory();
  const [morrowSpec, vesperSpec] = openingSpecs().sort((a, b) => (a.data.morrow ? -1 : 1) - (b.data.morrow ? -1 : 1));
  const heldMorrow = vf.build(morrowSpec);
  const heldVesper = vf.build(vesperSpec);
  assert.equal(heldMorrow.name, 'MORROW_R07');
  assert.equal(heldVesper.name, 'VESPER_SV3');
  for (const root of [heldMorrow, heldVesper]) {
    for (const m of materials(root)) {
      assert.equal(isHeldCharacterMaterial(m), true, m.name);
      assert.equal(m.userData.spacefaceSharedAsset, true, m.name);
    }
  }
  const stats = characterProgramHoldStats();
  assert.ok(stats.morrow > 0 && stats.vesper > 0);
  const again = vf.build(openingSpecs().find((spec) => spec.data.morrow));
  assert.ok(materials(again).every((m) => !isHeldCharacterMaterial(m)));
  assert.deepEqual(characterProgramHoldStats(), stats);
  resetCharacterProgramHoldsForTest();
});

test('live Morrow and Vesper builds share every program recipe with the held exemplar', () => {
  resetCharacterProgramHoldsForTest();
  const vf = factory();
  const held = Object.fromEntries(openingSpecs().map((spec) => [spec.data.morrow ? 'morrow' : 'vesper', vf.build(spec)]));
  const liveMorrow = vf.build({ ...morrowEntitySpec(), id: 'live-morrow', alive: true, flags: {} });
  const liveVesper = vf.build({ ...vesperEntitySpec(), id: 'live-vesper', alive: true, flags: {} });
  assert.deepEqual(programFingerprints(liveMorrow), programFingerprints(held.morrow));
  assert.deepEqual(programFingerprints(liveVesper), programFingerprints(held.vesper));
  // Bells are separate bodies built from the same recipes; none may need a program the hold lacks.
  const heldVesperPrints = new Set(programFingerprints(held.vesper));
  for (const index of [0, 1, 2]) {
    const bell = vf.build({ ...vesperEntitySpec(undefined, index), id: `live-bell-${index}`, alive: true, flags: {} });
    for (const print of programFingerprints(bell)) assert.ok(heldVesperPrints.has(print), `bell ${index}: ${print.slice(0, 120)}`);
  }
  // Live materials remain per instance: the hold never lends its mutable emissive/uniform state.
  const heldSet = new Set(materials(held.morrow));
  assert.ok(materials(liveMorrow).every((m) => !heldSet.has(m)));
  resetCharacterProgramHoldsForTest();
});

test('character disposers and the shared teardown flag leave held materials alive', () => {
  resetCharacterProgramHoldsForTest();
  const vf = factory();
  for (const spec of openingSpecs()) {
    const root = vf.build(spec);
    const mats = materials(root);
    let disposed = 0;
    for (const m of mats) m.addEventListener('dispose', () => { disposed += 1; });
    if (spec.data.morrow) disposeMorrowVisual(root); else disposeVesperVisual(root);
    assert.equal(disposed, 0);
  }
  // An ordinary (unheld) build still frees its materials.
  const plain = vf.build({ ...morrowEntitySpec(), id: 'plain-morrow', alive: true, flags: {} });
  let freed = 0;
  for (const m of materials(plain)) m.addEventListener('dispose', () => { freed += 1; });
  disposeMorrowVisual(plain);
  assert.equal(freed, materials(plain).length);
  resetCharacterProgramHoldsForTest();
});
