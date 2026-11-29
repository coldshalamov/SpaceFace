// S1 Phase-B stage-C — node-only v8.serialize codec for the SAB envelope rings.
//
// JSON is the universal default (browser realms, readable dumps); on node both
// sides of the worker lane can ride v8.serialize instead — the same serializer
// postMessage itself uses, so BigInt (arrivalNs), typed arrays, and nested
// reply objects encode natively and ~3-6x faster than JSON for the heavy
// tickDone payloads (domainUpdates, entityVitals, spawnInfos). Codec code 1
// stamps the cell head; readers dispatch on the flag.
//
// Browser callers never import this file — src/core/wholeSimBrowserWorker.js
// keeps the JSON codec (structured clone has no to-buffer API in workers).

import v8 from 'node:v8';

export const SAB_V8_CODEC = Object.freeze({
  code: 1,
  prepare(msg, budget, scope = 'cell') {
    const bytes = v8.serialize(msg); // Buffer — a Uint8Array subclass
    if (bytes.byteLength > budget) {
      throw new Error(`sab envelope: v8 payload ${bytes.byteLength} exceeds ${budget}-byte ${scope}`);
    }
    return bytes;
  },
  into(msg, dest) {
    const bytes = this.prepare(msg, dest.byteLength);
    dest.set(bytes, 0);
    return bytes.byteLength;
  },
  from(buf) {
    // Aligned decoded columns can borrow the input buffer. Own the bytes if
    // they came from a recyclable SAB cell; a private reassembled span is safe.
    const input = buf.buffer instanceof ArrayBuffer
      ? Buffer.from(buf.buffer, buf.byteOffset, buf.byteLength)
      : Buffer.from(buf);
    return v8.deserialize(input);
  },
});
