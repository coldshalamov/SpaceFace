// R022 (rcsImpulse trace sites) — fallback prefix-range publish, no shadow compare.
//
// Derivation (rcsImpulse.js after the range conversion):
//   - Sole writer is update()'s write loop (:656-691): per batch it packs slots at
//     w = writeCount++ (:660/:691), so every frame's writes are the contiguous prefix
//     [0, writeCount) of every attribute — item w at w*itemSize, no gaps <= capacity.
//     `if (batch.dynamics)` (:678) guards the one optional array; marks at :688-690 are
//     no-ops without an owner (dynamicBufferRanges.js markDynamicBufferItems :1095).
//   - Owner parity: on the ordinary route commitDynamicBufferOwner sets
//     activeComponents = activeCount*itemSize (:1133) and the coordinator publishes
//     exactly those component ranges + one version bump (publishBinding :350-375).
//     The fallback mirrors that unconditionally — clear, addUpdateRange(0,
//     writeCount*itemSize), needsUpdate — per attribute, never comparing values.
//   - Vendor (three 0.186.1, package.json): BufferAttribute version starts 0 and
//     needsUpdate increments it (three.core.js :17051/:17069-17073); addUpdateRange
//     pushes {start,count} (:17095-17099), clearUpdateRanges empties (:17104-17108).
//     WebGLAttributes.update (three.module.js :265-283): cache miss -> createBuffer
//     full bufferData of the current array (:66-75, ranges ignored, full array is
//     correct anyway); stale version -> updateBuffer, which bufferSubData's each
//     range (:203-204) then clears them (:208), or the whole array when no ranges
//     (:148-151). Backend size is fixed per attribute object (tier buffers), so the
//     :273-275 resize throw cannot fire here.
//   - Seams the range form absorbs: shrink/regrow — the range follows writeCount
//     every frame and the undrawn tail is invisible (mesh.count = writeCount), while
//     regrowth rewrites the whole prefix before publishing; tier swap — fresh
//     attribute objects start version 0 with no ranges and publish on first update;
//     NaN/-0 — written verbatim into the prefix and uploaded as-is, no compare to
//     go fail-open or sign-blind; quiet-empty frames skip publish with count 0 and
//     the group invisible, and the next fire (activeSlotCount > 0) leaves quiet.
//   - Bind-after-fallback window: a fallback publish leaves its range staged until
//     a draw clears it, and registerDynamicBufferOwner throws on pre-existing
//     ranges (requireDefaultUploadCallback, dynamicBufferRanges.js :139-141), so
//     bindDynamicBuffers clears every tier's attributes before registering — a
//     dormant tier's staged range would otherwise throw on swap-back via
//     replaceDynamicBufferAttribute (same check, :1154). Clearing is safe because
//     replace force-fulls the whole array (:1168, captureRanges :317-320).
//
// Honest seam: headless with real THREE attributes but no WebGLRenderer/draw, so
// version + updateRanges are the publish contract observed here; the GL upload
// itself is derived from the vendor lines above, not executed.

import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { KESTREL_RCS_RECIPE } from '../src/render/thruster/recipes/kestrelRecipes.js';
import { RcsImpulseSystem } from '../src/render/thruster/systems/rcsImpulse.js';
import { createDynamicBufferCoordinator } from '../src/render/dynamicBufferRanges.js';

const DT = 1 / 60;
const KEYS = ['instOffset', 'instAxis', 'instParams', 'instDynamics', 'instColor', 'instWarmth'];
const ITEM_SIZES = { instOffset: 3, instAxis: 4, instParams: 4, instDynamics: 4, instColor: 3, instWarmth: 1 };

function makeSystem(t) {
  // No scene/coordinator: exercises the no-owner fallback branch under test.
  const sys = new RcsImpulseSystem(THREE, KESTREL_RCS_RECIPE);
  t.after(() => sys.dispose());
  assert.ok(sys.layerBatches && sys.layerBatches.length);
  for (const batch of sys.layerBatches) assert.equal(batch.dynamicBufferOwner, null);
  return sys;
}

function rangesOf(attr) {
  return attr.updateRanges.map((r) => ({ start: r.start, count: r.count }));
}

// Every attribute at `version`, staged range exactly [{0, writeCount*itemSize}]
// (or none at count 0), and draw state following writeCount.
function assertPublish(batch, version) {
  assert.equal(batch.mesh.count, batch.writeCount, `${batch.role}: mesh.count == writeCount`);
  assert.equal(batch.mesh.visible, batch.writeCount > 0, `${batch.role}: visible == writeCount>0`);
  for (const key of KEYS) {
    const attr = batch.attrs[key];
    assert.equal(attr.version, version, `${batch.role}:${key} version`);
    assert.deepEqual(rangesOf(attr),
      batch.writeCount > 0 ? [{ start: 0, count: batch.writeCount * ITEM_SIZES[key] }] : [],
      `${batch.role}:${key} ranges`);
  }
}

function firedBatch(sys) {
  return sys.layerBatches.find((b) => b.writeCount > 0);
}

test('R022 live publish: per-attribute [{0,count*size}] + version+1, CPU slot bytes landed', (t) => {
  const sys = makeSystem(t);
  sys.fire([3, 1, 0], [1, 0, 0], 1);
  sys.update(DT, {});
  for (const batch of sys.layerBatches) assertPublish(batch, 1);
  const busiest = firedBatch(sys);
  assert.ok(busiest, 'at least one layer batch received the jet');

  // CPU truth, slot 0: every attribute byte the range upload will carry.
  const slot0 = sys.pool.slots.find((s) => s.impulseIndex === 0 && s.layerIndex === busiest.layerIndex);
  assert.ok(slot0, 'pool slot 0 for the busiest layer');
  assert.deepEqual([...busiest.offset.slice(0, 3)], slot0.offset.map((v) => Math.fround(v)), 'slot0 offset landed');
  assert.deepEqual([...busiest.axisScale.slice(0, 3)], slot0.axis.map((v) => Math.fround(v)), 'slot0 axis xyz landed');
  assert.equal(busiest.axisScale[3], Math.fround(slot0.length), 'slot0 axis length (comp3) landed');
  assert.deepEqual([...busiest.params.slice(0, 4)],
    [slot0.width, slot0.envelope, slot0.phase, slot0.pulse].map((v) => Math.fround(v)), 'slot0 params landed');
  assert.deepEqual([...busiest.dynamics.slice(0, 4)],
    [sys.recipe.identity.flowCharacter.baseFlow, 0.5, 0.9, 1].map((v) => Math.fround(v)), 'slot0 dynamics landed');
  assert.deepEqual([...busiest.color.slice(0, 3)], slot0.color.map((v) => Math.fround(v)), 'slot0 colour landed');
  assert.equal(busiest.warmth[0], Math.fround(slot0.warmth || 0), 'slot0 warmth landed');

  // Second live tick: unconditional republish — version +1, same single prefix range.
  sys.update(DT, {});
  for (const batch of sys.layerBatches) assertPublish(batch, 2);

  // Jet B (tinted) -> item 1 in every batch: range grows to [0, 2*size), item-1 bytes land.
  sys.fire([6, 2, -1], [0, 0, 1], 1, { r: 1, g: 0.25, b: 0, warmth: 0.8 });
  sys.update(DT, {});
  assert.equal(sys.pool.activeSlotCount, 8, 'two jets x four layers');
  for (const batch of sys.layerBatches) {
    assert.equal(batch.writeCount, 2, `${batch.role}: two jets packed`);
    assertPublish(batch, 3);
    const bSlot = sys.pool.slots.find((s) => s.impulseIndex === 1 && s.layerIndex === batch.layerIndex);
    assert.ok(bSlot, `${batch.role}: pool slot for jet B in this layer`);
    assert.deepEqual([batch.offset[0], batch.offset[1], batch.offset[2]], [3, 1, 0], `${batch.role}: slot0 offset unchanged`);
    assert.deepEqual([...batch.offset.slice(3, 6)], [6, 2, -1], `${batch.role}: item-1 offset carries jet B origin`);
    assert.equal(batch.warmth[0], 0, `${batch.role}: slot0 warmth unchanged`);
    assert.equal(batch.warmth[1], Math.fround(0.8), `${batch.role}: item-1 warmth carries jet B tint`);
    assert.equal(batch.dynamics[4], Math.fround(sys.recipe.identity.flowCharacter.baseFlow),
      `${batch.role}: item-1 dynamics carries baseFlow`);
    assert.deepEqual([...batch.color.slice(3, 6)], bSlot.color.map((v) => Math.fround(v)),
      `${batch.role}: item-1 colour carries tinted blend`);
    assert.deepEqual([...batch.axisScale.slice(4, 7)], [0, 0, 1], `${batch.role}: item-1 axis carries jet B axis`);
    assert.equal(batch.axisScale[7], Math.fround(bSlot.length), `${batch.role}: item-1 axis length landed`);
    assert.deepEqual([...batch.params.slice(4, 8)],
      [bSlot.width, bSlot.envelope, bSlot.phase, bSlot.pulse].map((v) => Math.fround(v)), `${batch.role}: item-1 params landed`);
  }

  // Jet C (tinted) -> item 2: range [0, 3*size), item-2 bytes land in every attribute.
  sys.fire([-4, 5, 2], [0, 1, 0], 1, { r: 0.2, g: 0.9, b: 0.4, warmth: 0.6 });
  sys.update(DT, {});
  assert.equal(sys.pool.activeSlotCount, 12, 'three jets x four layers');
  for (const batch of sys.layerBatches) {
    assert.equal(batch.writeCount, 3, `${batch.role}: three jets packed`);
    assertPublish(batch, 4);
    const cSlot = sys.pool.slots.find((s) => s.impulseIndex === 2 && s.layerIndex === batch.layerIndex);
    assert.ok(cSlot, `${batch.role}: pool slot for jet C in this layer`);
    assert.deepEqual([...batch.offset.slice(6, 9)], [-4, 5, 2], `${batch.role}: item-2 offset carries jet C origin`);
    assert.equal(batch.warmth[2], Math.fround(0.6), `${batch.role}: item-2 warmth carries jet C tint`);
    assert.deepEqual([...batch.axisScale.slice(8, 11)], [0, 1, 0], `${batch.role}: item-2 axis carries jet C axis`);
    assert.equal(batch.axisScale[11], Math.fround(cSlot.length), `${batch.role}: item-2 axis length comp3 landed`);
    assert.equal(batch.dynamics[8], Math.fround(sys.recipe.identity.flowCharacter.baseFlow),
      `${batch.role}: item-2 dynamics carries baseFlow`);
    assert.deepEqual([...batch.color.slice(6, 9)], cSlot.color.map((v) => Math.fround(v)),
      `${batch.role}: item-2 colour carries tinted blend`);
    assert.deepEqual([...batch.params.slice(8, 12)],
      [cSlot.width, cSlot.envelope, cSlot.phase, cSlot.pulse].map((v) => Math.fround(v)), `${batch.role}: item-2 params landed`);
  }
});

test('R022 count-0: no ranges, no bump; stale staged range cleared on empty publish', (t) => {
  const sys = makeSystem(t);
  sys.update(DT, {});
  for (const batch of sys.layerBatches) assertPublish(batch, 0);

  sys.fire([3, 1, 0], [1, 0, 0], 1);
  sys.update(DT, {});
  for (const batch of sys.layerBatches) assertPublish(batch, 1);

  // reset() publishes nothing (fallback zeroes count only): the live range stays staged.
  sys.reset();
  for (const batch of sys.layerBatches) {
    assert.equal(batch.mesh.count, 0, `${batch.role}: reset zeroes count`);
    assert.equal(batch.attrs.instOffset.updateRanges.length, 1, `${batch.role}: live range still staged after reset`);
  }
  // Empty publish: clears the staged range, adds none, bumps nothing.
  sys.update(DT, {});
  for (const batch of sys.layerBatches) assertPublish(batch, 1);
  // Quiet empty frame also bumps nothing and stages nothing.
  sys.update(DT, {});
  for (const batch of sys.layerBatches) assertPublish(batch, 1);
});

test('R022 foreign range: replaced exactly by the prefix range on next publish', (t) => {
  const sys = makeSystem(t);
  sys.fire([3, 1, 0], [1, 0, 0], 1);
  sys.update(DT, {});
  for (const batch of sys.layerBatches) assertPublish(batch, 1);

  // A departed owner (or any foreign writer) stages a stray tail range per attribute.
  for (const batch of sys.layerBatches) {
    for (const key of KEYS) {
      batch.attrs[key].addUpdateRange(5 * ITEM_SIZES[key], ITEM_SIZES[key]);
      assert.equal(batch.attrs[key].updateRanges.length, 2, `${batch.role}:${key}: foreign range staged`);
    }
  }
  sys.update(0, {});
  for (const batch of sys.layerBatches) assertPublish(batch, 2);
});

test('R022 tier swap: ranges publish on the new tier attributes, retired tier untouched', (t) => {
  const sys = makeSystem(t);
  sys.fire([0, 0, 0], [1, 0, 0], 1);
  sys.update(DT, {});
  for (const batch of sys.layerBatches) assertPublish(batch, 1);

  sys.setQualityTier('low');
  for (const batch of sys.layerBatches) {
    assert.equal(batch.attrs, batch.tierBuffers.low.attrs, `${batch.role}: low attrs installed`);
    for (const key of KEYS) {
      assert.equal(batch.attrs[key].version, 0, `${batch.role}:${key}: fresh low attribute at version 0`);
      assert.deepEqual(rangesOf(batch.attrs[key]), [], `${batch.role}:${key}: fresh low attribute has no ranges`);
    }
  }
  sys.update(0, { reducedMotion: true });
  for (const batch of sys.layerBatches) {
    assertPublish(batch, 1);
    // baseFlow scales by flowSpeedScale (0.08) under reducedMotion; Float32Array
    // stores Math.fround(0.336) = 0.33599999547004666, not the double literal.
    assert.equal(batch.dynamics[0], Math.fround(sys.recipe.identity.flowCharacter.baseFlow * 0.08),
      `${batch.role}: dynamics[0] carries the reduced baseFlow`);
    for (const key of KEYS) {
      const high = batch.tierBuffers.high.attrs[key];
      assert.equal(high.version, 1, `${batch.role}:${key}: retired high attribute untouched`);
      assert.deepEqual(rangesOf(high), [{ start: 0, count: ITEM_SIZES[key] }],
        `${batch.role}:${key}: retired high range left as staged`);
    }
  }
  sys.update(0, { reducedMotion: true });
  for (const batch of sys.layerBatches) assertPublish(batch, 2);

  // Swap back: high attributes republish their prefix range with one more bump.
  sys.setQualityTier('high');
  sys.update(0, {});
  for (const batch of sys.layerBatches) {
    assertPublish(batch, 2);
    for (const key of KEYS) {
      assert.equal(batch.tierBuffers.low.attrs[key].version, 2, `${batch.role}:${key}: retired low attribute untouched`);
    }
  }
});

test('R022 bind after fallback publish: does not throw, ranges cleared, owner path takes over', (t) => {
  const sys = makeSystem(t);
  sys.fire([3, 1, 0], [1, 0, 0], 1);
  sys.update(DT, {});
  for (const batch of sys.layerBatches) assertPublish(batch, 1);

  const scene = new THREE.Scene();
  const coordinator = createDynamicBufferCoordinator(scene);
  t.after(() => coordinator.dispose());
  let bound = 0;
  assert.doesNotThrow(() => { bound = sys.bindDynamicBuffers(scene); },
    'bind after fallback publish must clear staged ranges before registering');
  assert.equal(bound, sys.layerBatches.length, 'every batch bound');
  for (const batch of sys.layerBatches) {
    assert.ok(batch.dynamicBufferOwner, `${batch.role}: owner registered`);
    for (const key of KEYS) {
      assert.deepEqual(rangesOf(batch.attrs[key]), [], `${batch.role}:${key}: staged range cleared at bind`);
    }
  }

  // Owner path: update commits count and stages privately — no fallback bump/range.
  sys.update(DT, {});
  for (const batch of sys.layerBatches) {
    assert.equal(batch.writeCount, 1, `${batch.role}: jet still packed`);
    assert.equal(batch.mesh.count, 1, `${batch.role}: owner commit sets count`);
    for (const key of KEYS) {
      assert.equal(batch.attrs[key].version, 1, `${batch.role}:${key}: no fallback bump under owner`);
      assert.deepEqual(rangesOf(batch.attrs[key]), [], `${batch.role}:${key}: no public range under owner`);
    }
  }
});

test('R022 bind clears dormant tiers: publish-high -> swap-low -> bind -> swap-high does not throw', (t) => {
  const sys = makeSystem(t);
  sys.fire([3, 1, 0], [1, 0, 0], 1);
  sys.update(DT, {});
  for (const batch of sys.layerBatches) assertPublish(batch, 1);

  // Swap to low with no owner yet: installs low by reference, writes no attribute,
  // so the dormant high attributes keep their fallback-staged range.
  sys.setQualityTier('low');
  for (const batch of sys.layerBatches) {
    assert.equal(batch.attrs, batch.tierBuffers.low.attrs, `${batch.role}: low attrs installed`);
    for (const key of KEYS) {
      assert.deepEqual(rangesOf(batch.tierBuffers.high.attrs[key]),
        [{ start: 0, count: ITEM_SIZES[key] }],
        `${batch.role}:${key}: dormant high range still staged before bind`);
    }
  }

  const scene = new THREE.Scene();
  const coordinator = createDynamicBufferCoordinator(scene);
  t.after(() => coordinator.dispose());
  let bound = 0;
  assert.doesNotThrow(() => { bound = sys.bindDynamicBuffers(scene); },
    'bind with a dormant staged range must not throw');
  assert.equal(bound, sys.layerBatches.length, 'every batch bound');
  for (const batch of sys.layerBatches) {
    assert.ok(batch.dynamicBufferOwner, `${batch.role}: owner registered`);
    for (const tier of ['high', 'medium', 'low']) {
      for (const key of KEYS) {
        assert.deepEqual(rangesOf(batch.tierBuffers[tier].attrs[key]), [],
          `${batch.role}:${tier}:${key}: ranges empty after bind`);
      }
    }
  }

  // Swap-back replaces each high attribute through the owner, which throws on
  // pre-existing public ranges. Cleared at bind, the swap must not throw.
  assert.doesNotThrow(() => sys.setQualityTier('high'),
    'swap-back to high after bind must not throw on dormant ranges');
  for (const batch of sys.layerBatches) {
    assert.equal(batch.attrs, batch.tierBuffers.high.attrs, `${batch.role}: high attrs reinstalled`);
  }
});

test('R022 capacity-count range: a full batch publishes [{0, capacity*size}]', (t) => {
  const sys = makeSystem(t);
  const capacity = sys.layerBatches[0].capacity;
  assert.equal(capacity, sys.pool.maxImpulses,
    'batch capacity is maxImpulses (one slot per impulse per layer)');
  for (let i = 0; i < capacity; i++) sys.fire([i, 0, 0], [1, 0, 0], 1);
  sys.update(DT, {});
  assert.equal(sys.pool.activeSlotCount, sys.pool.capacity,
    'capacity jets across all layers fill the pool');
  for (const batch of sys.layerBatches) {
    assert.equal(batch.capacity, capacity, `${batch.role}: capacity`);
    assert.equal(batch.writeCount, capacity, `${batch.role}: packed to capacity`);
    assertPublish(batch, 1);
    for (const key of KEYS) {
      assert.deepEqual(rangesOf(batch.attrs[key]),
        [{ start: 0, count: capacity * ITEM_SIZES[key] }],
        `${batch.role}:${key}: full-capacity prefix range`);
    }
  }
});
