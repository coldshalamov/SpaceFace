// The SAB input ring (engine.wire-input-ring-core): single producer (the main
// lane's sampler), single consumer (the sim worker), one SharedArrayBuffer,
// Atomics head/tail, never a blocking wait and never an acknowledgement.
//
// Overrun rule: a producer that outruns the consumer drops the oldest samples
// first — but a latched edge is never lost. The edge bits of every dropped
// sample fold into the oldest surviving sample, so a press or release that
// happened during the gap still reaches the consumer exactly once.
//
// Memory layout (u32 words): INPUT_RING_HEADER_WORDS of header, then capacity
// slots of DEVICE_SAMPLE_WORDS each. Head and tail are monotonic cursors; the
// slot index is cursor & (capacity - 1), so capacity must be a power of two.

import {
  INPUT_RING_LAYOUT_VERSION,
  INPUT_RING_HEADER,
  INPUT_RING_HEADER_WORDS,
  DEVICE_SAMPLE,
  DEVICE_SAMPLE_WORDS,
  encodeDeviceSample,
  decodeDeviceSample,
} from './inputRingLayout.js';

export function inputRingBytes(capacity) {
  return (INPUT_RING_HEADER_WORDS + capacity * DEVICE_SAMPLE_WORDS) * 4;
}

function assertPowerOfTwo(capacity) {
  if (!Number.isSafeInteger(capacity) || capacity < 2 || (capacity & (capacity - 1)) !== 0) {
    throw new Error(`input ring capacity must be a power of two >= 2, got ${capacity}`);
  }
}

// Shared init: both sides must agree on the buffer. The producer side creates
// it with createInputRingBuffer; the consumer receives it in the init message.
export function createInputRingBuffer(capacity) {
  assertPowerOfTwo(capacity);
  const sab = new SharedArrayBuffer(inputRingBytes(capacity));
  const u32 = new Uint32Array(sab);
  u32[INPUT_RING_HEADER.VERSION] = INPUT_RING_LAYOUT_VERSION;
  u32[INPUT_RING_HEADER.CAPACITY] = capacity;
  Atomics.store(u32, INPUT_RING_HEADER.HEAD, 0);
  Atomics.store(u32, INPUT_RING_HEADER.TAIL, 0);
  Atomics.store(u32, INPUT_RING_HEADER.DROPPED, 0);
  return sab;
}

function ringViews(sab) {
  const buffer = sab instanceof SharedArrayBuffer ? sab : sab;
  return { u32: new Uint32Array(buffer), f32: new Float32Array(buffer) };
}

function slotWordOffset(capacity, cursor) {
  return INPUT_RING_HEADER_WORDS + (cursor & (capacity - 1)) * DEVICE_SAMPLE_WORDS;
}

// ---- producer ----------------------------------------------------------------
export function createInputRingProducer(sab) {
  const { u32, f32 } = ringViews(sab);
  if (u32[INPUT_RING_HEADER.VERSION] !== INPUT_RING_LAYOUT_VERSION) {
    throw new Error('input ring layout version mismatch');
  }
  const capacity = u32[INPUT_RING_HEADER.CAPACITY];

  // Write one device sample. Never blocks. When the ring is full the oldest
  // samples drop; their press/release edge bits fold forward into the oldest
  // survivor so no edge is ever lost. Returns true (the sample always lands —
  // the ring is lossy only for level-only samples).
  function writeSample(sample) {
    const head = Atomics.load(u32, INPUT_RING_HEADER.HEAD);
    const tail = Atomics.load(u32, INPUT_RING_HEADER.TAIL);
    const used = head - tail;
    if (used >= capacity) {
      // Full: drop the oldest. One slot must free for the new sample.
      let dropCount = used - capacity + 1;
      let carriedPress = 0;
      let carriedRelease = 0;
      let newTail = tail;
      for (let i = 0; i < dropCount; i++) {
        const victimOffset = slotWordOffset(capacity, newTail);
        carriedPress = (carriedPress | u32[victimOffset + DEVICE_SAMPLE.PRESS_EDGES]) >>> 0;
        carriedRelease = (carriedRelease | u32[victimOffset + DEVICE_SAMPLE.RELEASE_EDGES]) >>> 0;
        newTail++;
      }
      // Fold the carried edges into the oldest surviving sample, if any.
      if ((carriedPress | carriedRelease) !== 0 && newTail < head) {
        const survivorOffset = slotWordOffset(capacity, newTail);
        const p = survivorOffset + DEVICE_SAMPLE.PRESS_EDGES;
        const r = survivorOffset + DEVICE_SAMPLE.RELEASE_EDGES;
        u32[p] = (u32[p] | carriedPress) >>> 0;
        u32[r] = (u32[r] | carriedRelease) >>> 0;
      } else if ((carriedPress | carriedRelease) !== 0) {
        // Every survivor was dropped too (the ring was one-deep full): the
        // edges ride the incoming sample instead.
        sample = {
          ...sample,
          pressEdges: (sample.pressEdges | carriedPress) >>> 0,
          releaseEdges: (sample.releaseEdges | carriedRelease) >>> 0,
        };
      }
      Atomics.add(u32, INPUT_RING_HEADER.DROPPED, dropCount);
      Atomics.store(u32, INPUT_RING_HEADER.TAIL, newTail);
    }
    encodeDeviceSample(u32, f32, slotWordOffset(capacity, head), sample);
    // Release-store the head after the payload: the consumer's acquire-load of
    // head orders the sample reads after the writes.
    Atomics.store(u32, INPUT_RING_HEADER.HEAD, head + 1);
    return true;
  }

  return { writeSample, capacity };
}

// ---- consumer ----------------------------------------------------------------
export function createInputRingConsumer(sab) {
  const { u32, f32 } = ringViews(sab);
  if (u32[INPUT_RING_HEADER.VERSION] !== INPUT_RING_LAYOUT_VERSION) {
    throw new Error('input ring layout version mismatch');
  }
  const capacity = u32[INPUT_RING_HEADER.CAPACITY];
  const scratch = {};

  // Drain every pending sample in sequence order. `each` receives the decoded
  // sample (a reused scratch object — copy what you keep). Returns the count.
  function drain(each) {
    const head = Atomics.load(u32, INPUT_RING_HEADER.HEAD);
    let tail = Atomics.load(u32, INPUT_RING_HEADER.TAIL);
    let count = 0;
    while (tail < head) {
      decodeDeviceSample(u32, f32, slotWordOffset(capacity, tail), scratch);
      each(scratch);
      tail++;
      count++;
    }
    if (count > 0) Atomics.store(u32, INPUT_RING_HEADER.TAIL, tail);
    return count;
  }

  function pending() {
    return Atomics.load(u32, INPUT_RING_HEADER.HEAD) - Atomics.load(u32, INPUT_RING_HEADER.TAIL);
  }

  function dropped() {
    return Atomics.load(u32, INPUT_RING_HEADER.DROPPED);
  }

  return { drain, pending, dropped, capacity };
}
