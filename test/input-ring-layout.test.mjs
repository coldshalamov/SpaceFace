// Parity for the frozen input ring layout: encode/decode round-trips every
// field, edge bits survive the multi-tick merge pattern the consumer applies,
// and the layout constants keep their frozen shapes.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  INPUT_RING_LAYOUT_VERSION,
  INPUT_VERBS,
  INPUT_VERB_COUNT,
  INPUT_VERB_BITS,
  INPUT_HOLD_VERBS,
  DEVICE_SAMPLE,
  DEVICE_SAMPLE_WORDS,
  INTENT_FRAME,
  INTENT_FRAME_WORDS,
  SUBTICKS_PER_TICK,
  inputVerbBit,
  subtickDiff,
  encodeDeviceSample,
  decodeDeviceSample,
  encodeIntentFrame,
  decodeIntentFrame,
} from '../src/core/inputRingLayout.js';

function sampleViews(words) {
  const buffer = new ArrayBuffer(words * 4);
  return { u32: new Uint32Array(buffer), f32: new Float32Array(buffer) };
}

test('layout freeze: version, sizes and verb inventory are stable', () => {
  assert.equal(INPUT_RING_LAYOUT_VERSION, 1);
  assert.equal(DEVICE_SAMPLE_WORDS, 12);
  assert.equal(INTENT_FRAME_WORDS, 16);
  // 31 boolean verbs fit one u32 with the sign bit reserved.
  assert.equal(INPUT_VERB_COUNT, 31);
  assert.equal(INPUT_VERBS.length, 31);
  // autopursuit is dead and must never come back as a bit.
  assert.equal(inputVerbBit('autopursuit'), -1);
  // No duplicates.
  assert.equal(new Set(INPUT_VERBS).size, INPUT_VERB_COUNT);
  for (const [name, bit] of Object.entries(INPUT_VERB_BITS)) {
    assert.ok(bit >= 0 && bit < 31, `${name} in range`);
  }
  assert.equal(INPUT_HOLD_VERBS.length, 6);
  assert.equal(SUBTICKS_PER_TICK, 1024);
});

test('device sample round-trips every field exactly', () => {
  const { u32, f32 } = sampleViews(DEVICE_SAMPLE_WORDS);
  const sample = {
    sequence: 0xdeadbeef,
    subtickTime: 0x80000001, // high bit set: modular timestamps must not sign-lose
    buttons: 0x4fffffff,
    pressEdges: 0x00000101,
    releaseEdges: 0x00002000,
    deviceId: 3,
    moveX: -32768,
    moveZ: 32767,
    turnIntent: -16384,
    reelDelta: 12000,
    pointerX: -1234.5,
    pointerZ: 98765.25,
  };
  encodeDeviceSample(u32, f32, 0, sample);
  const out = decodeDeviceSample(u32, f32, 0);
  assert.equal(out.sequence, sample.sequence);
  assert.equal(out.subtickTime, sample.subtickTime);
  assert.equal(out.buttons, sample.buttons);
  assert.equal(out.pressEdges, sample.pressEdges);
  assert.equal(out.releaseEdges, sample.releaseEdges);
  assert.equal(out.deviceId, sample.deviceId);
  assert.equal(out.moveX, sample.moveX);
  assert.equal(out.moveZ, sample.moveZ);
  assert.equal(out.turnIntent, sample.turnIntent);
  assert.equal(out.reelDelta, sample.reelDelta);
  assert.equal(out.pointerX, sample.pointerX);
  assert.equal(out.pointerZ, sample.pointerZ);
});

test('device samples at different ring offsets do not bleed into each other', () => {
  const { u32, f32 } = sampleViews(DEVICE_SAMPLE_WORDS * 2);
  const a = { sequence: 1, subtickTime: 100, buttons: 1, pressEdges: 1, releaseEdges: 0, deviceId: 0, moveX: 100, moveZ: -100, turnIntent: 5, reelDelta: -5, pointerX: 1.5, pointerZ: -1.5 };
  const b = { sequence: 2, subtickTime: 200, buttons: 2, pressEdges: 0, releaseEdges: 2, deviceId: 1, moveX: -200, moveZ: 200, turnIntent: -9, reelDelta: 9, pointerX: 2.5, pointerZ: -2.5 };
  encodeDeviceSample(u32, f32, 0, a);
  encodeDeviceSample(u32, f32, DEVICE_SAMPLE_WORDS, b);
  const ra = decodeDeviceSample(u32, f32, 0);
  const rb = decodeDeviceSample(u32, f32, DEVICE_SAMPLE_WORDS);
  assert.equal(ra.sequence, 1);
  assert.equal(rb.sequence, 2);
  assert.equal(ra.moveX, 100);
  assert.equal(rb.moveX, -200);
  assert.equal(ra.pointerX, 1.5);
  assert.equal(rb.pointerX, 2.5);
});

test('latched edges survive the multi-tick wake merge pattern', () => {
  // The worker drains samples in sequence order and OR-merges edge bits into the
  // tick's intent frame. The layout must carry independent edges across samples
  // without loss: press in an early sample, release in a later one, both survive.
  const { u32, f32 } = sampleViews(DEVICE_SAMPLE_WORDS * 3);
  const fireBit = INPUT_VERB_BITS.fire;
  const throwBit = INPUT_VERB_BITS.throwArm;
  const base = { sequence: 0, subtickTime: 0, buttons: 0, pressEdges: 0, releaseEdges: 0, deviceId: 0, moveX: 0, moveZ: 0, turnIntent: 0, reelDelta: 0, pointerX: 0, pointerZ: 0 };
  encodeDeviceSample(u32, f32, 0, { ...base, sequence: 1, pressEdges: (1 << fireBit) >>> 0 });
  encodeDeviceSample(u32, f32, DEVICE_SAMPLE_WORDS, { ...base, sequence: 2, pressEdges: (1 << throwBit) >>> 0, buttons: (1 << throwBit) >>> 0 });
  encodeDeviceSample(u32, f32, DEVICE_SAMPLE_WORDS * 2, { ...base, sequence: 3, releaseEdges: (1 << throwBit) >>> 0, buttons: 0 });
  let mergedPress = 0;
  let mergedRelease = 0;
  for (let i = 0; i < 3; i++) {
    const s = decodeDeviceSample(u32, f32, DEVICE_SAMPLE_WORDS * i, {});
    mergedPress = (mergedPress | s.pressEdges) >>> 0;
    mergedRelease = (mergedRelease | s.releaseEdges) >>> 0;
  }
  assert.ok(mergedPress & (1 << fireBit), 'fire press survived the wake');
  assert.ok(mergedPress & (1 << throwBit), 'throw press survived the wake');
  assert.ok(mergedRelease & (1 << throwBit), 'throw release survived the wake');
});

test('intent frame round-trips every field', () => {
  const { u32, f32 } = sampleViews(INTENT_FRAME_WORDS);
  const frame = {
    tick: 123456,
    moveX: -30000,
    moveZ: 30000,
    aimX: -55.25,
    aimZ: 120.5,
    aimAngleFixed: -16384,
    assistMode: 2,
    verbLevels: 0x15555555,
    verbPress: 0x00010101,
    verbRelease: 0x00002020,
    holdTicks: [255, 0, 12, 7, 200, 3],
    pointerX: 42.5,
    pointerZ: -42.5,
    flags: 0x3,
  };
  encodeIntentFrame(u32, f32, 0, frame);
  const out = decodeIntentFrame(u32, f32, 0);
  assert.equal(out.tick, frame.tick);
  assert.equal(out.moveX, frame.moveX);
  assert.equal(out.moveZ, frame.moveZ);
  assert.equal(out.aimX, frame.aimX);
  assert.equal(out.aimZ, frame.aimZ);
  assert.equal(out.aimAngleFixed, frame.aimAngleFixed);
  assert.equal(out.assistMode, frame.assistMode);
  assert.equal(out.verbLevels, frame.verbLevels);
  assert.equal(out.verbPress, frame.verbPress);
  assert.equal(out.verbRelease, frame.verbRelease);
  assert.deepEqual(out.holdTicks, frame.holdTicks);
  assert.equal(out.pointerX, frame.pointerX);
  assert.equal(out.pointerZ, frame.pointerZ);
  assert.equal(out.flags, frame.flags);
});

test('subtick arithmetic is modular across the wrap', () => {
  // b is one subtick after a across the u32 wrap.
  assert.equal(subtickDiff(0xffffffff, 0), 1);
  assert.equal(subtickDiff(100, 1098 + SUBTICKS_PER_TICK), 1098 + SUBTICKS_PER_TICK - 100);
});
