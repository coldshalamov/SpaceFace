// Tiny latest-urgent gameplay-fact ring beside the pose table. Reliable replies remain the
// lossless fallback; this shared ring exists so a kill fact can be observed by the render-frame
// reader even when ordinary message tasks are starved by continuous presentation work.

export const GAMEPLAY_FACT_MAGIC = 0x47465431; // 'GFT1'
export const GAMEPLAY_FACT_VERSION = 2;
// Sized for a fight: a dense wave can kill dozens of bodies between two slow presented frames,
// and an overwritten slot would leave that kill to the late reliable copy.
export const GAMEPLAY_FACT_SLOT_COUNT = 128;
export const GAMEPLAY_FACT_SLOT_BYTES = 8192;
const CONTROL_INTS = 4;
const CONTROL_BYTES = CONTROL_INTS * Int32Array.BYTES_PER_ELEMENT;
const SLOT_HEADER_INTS = 4;
const SLOT_HEADER_BYTES = SLOT_HEADER_INTS * Int32Array.BYTES_PER_ELEMENT;
const C_MAGIC = 0;
const C_VERSION = 1;
const C_WRITE_SEQ = 2;
const C_WRITE_ERRORS = 3;
const encoder = typeof TextEncoder === 'function' ? new TextEncoder() : null;
const decoder = typeof TextDecoder === 'function' ? new TextDecoder() : null;

const sabAvailable = () => typeof SharedArrayBuffer === 'function'
  && (typeof globalThis === 'undefined' || globalThis.crossOriginIsolated !== false);

function byteLength() {
  return CONTROL_BYTES + GAMEPLAY_FACT_SLOT_COUNT * GAMEPLAY_FACT_SLOT_BYTES;
}

function bind(buffer) {
  if (typeof SharedArrayBuffer !== 'function' || !(buffer instanceof SharedArrayBuffer) || buffer.byteLength !== byteLength()) return null;
  const control = new Int32Array(buffer, 0, CONTROL_INTS);
  if (Atomics.load(control, C_MAGIC) !== GAMEPLAY_FACT_MAGIC
      || Atomics.load(control, C_VERSION) !== GAMEPLAY_FACT_VERSION) return null;
  return { buffer, control, bytes: new Uint8Array(buffer) };
}

export function createSharedGameplayFactChannel() {
  if (!sabAvailable() || !encoder || !decoder) return null;
  const sab = new SharedArrayBuffer(byteLength());
  const control = new Int32Array(sab, 0, CONTROL_INTS);
  Atomics.store(control, C_MAGIC, GAMEPLAY_FACT_MAGIC);
  Atomics.store(control, C_VERSION, GAMEPLAY_FACT_VERSION);
  return { sab };
}

export function createGameplayFactWriter(descriptor) {
  const ring = bind(descriptor?.sab);
  if (!ring || !encoder) return null;
  let sequence = 0;
  let errors = 0;
  return {
    write(fact) {
      let encoded;
      try { encoded = encoder.encode(JSON.stringify(fact)); } catch { encoded = null; }
      if (!encoded || encoded.length > GAMEPLAY_FACT_SLOT_BYTES - SLOT_HEADER_BYTES) {
        errors++;
        Atomics.store(ring.control, C_WRITE_ERRORS, errors);
        return false;
      }
      sequence++;
      const slot = sequence % GAMEPLAY_FACT_SLOT_COUNT;
      const base = CONTROL_BYTES + slot * GAMEPLAY_FACT_SLOT_BYTES;
      ring.bytes.fill(0, base + SLOT_HEADER_BYTES, base + SLOT_HEADER_BYTES + encoded.length);
      ring.bytes.set(encoded, base + SLOT_HEADER_BYTES);
      const header = new Int32Array(ring.buffer, base, SLOT_HEADER_INTS);
      Atomics.store(header, 1, encoded.length);
      Atomics.store(header, 2, Number.isSafeInteger(fact?.lifecycleGeneration) ? fact.lifecycleGeneration : 0);
      Atomics.store(header, 3, Number.isSafeInteger(fact?.tick) ? fact.tick : 0);
      // Release: the payload bytes are visible before this sequence becomes visible.
      Atomics.store(header, 0, sequence);
      Atomics.store(ring.control, C_WRITE_SEQ, sequence);
      return true;
    },
    stats: () => ({ sequence, errors }),
  };
}

export function createGameplayFactReader(descriptor) {
  const ring = bind(descriptor?.sab);
  if (!ring || !decoder) return null;
  let readSequence = 0;
  let overwritten = 0;
  let malformed = 0;
  return {
    read() {
      const writeSequence = Atomics.load(ring.control, C_WRITE_SEQ);
      if (writeSequence <= readSequence) return [];
      // Slots are only an acceleration layer. If a long stall overwrote a prefix, skip it here;
      // the reliable FIFO copy still carries those facts losslessly.
      if (writeSequence - readSequence > GAMEPLAY_FACT_SLOT_COUNT) {
        overwritten += writeSequence - readSequence - GAMEPLAY_FACT_SLOT_COUNT;
        readSequence = writeSequence - GAMEPLAY_FACT_SLOT_COUNT;
      }
      const out = [];
      while (readSequence < writeSequence) {
        const sequence = readSequence + 1;
        const slot = sequence % GAMEPLAY_FACT_SLOT_COUNT;
        const base = CONTROL_BYTES + slot * GAMEPLAY_FACT_SLOT_BYTES;
        const header = new Int32Array(ring.buffer, base, SLOT_HEADER_INTS);
        const visible = Atomics.load(header, 0);
        const length = Atomics.load(header, 1);
        if (visible === sequence && length > 0 && length <= GAMEPLAY_FACT_SLOT_BYTES - SLOT_HEADER_BYTES) {
          const copy = ring.bytes.slice(base + SLOT_HEADER_BYTES, base + SLOT_HEADER_BYTES + length);
          // Acquire-side validation: a slot overwritten after the length read is not a fact.
          if (Atomics.load(header, 0) === sequence) {
            try { out.push(JSON.parse(decoder.decode(copy))); } catch { malformed++; }
          }
        }
        readSequence = sequence;
      }
      return out;
    },
    stats: () => ({ readSequence, overwritten, malformed }),
  };
}
