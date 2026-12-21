// S08 (LIFE-11): the codec hot path must not materialize a full-size assembly
// intermediate. Before S08, encodeSfs copied the compressed stream into a
// Response.arrayBuffer() buffer (gzip-length bytes) only to copy it into the
// output file, and decodeSfs Blob-copied the whole compressed segment before
// inflating it. Both are gone: encode writes stream chunks straight into the
// preallocated file view, decode feeds the caller's gzip view to the inflater.
//
// Derivation of expected bytes: there is no golden .sfs fixture in the repo
// (test/sfs-codec.test.mjs builds files through encodeSfs itself; the
// save-migrations fixtures are JSON envelopes upstream of this codec), and the
// builder does not run code. Expected bytes are therefore derived by
// `referenceOldFile` below, a replica of the BEFORE pipeline written from the
// snapshot in .devshots/ember-night/20261219T000100Z/S08/before/:
//   Blob([plain]) snapshot -> CompressionStream('gzip') -> Response.arrayBuffer()
//   -> u32BE prefix + header JSON + gzip -> SHA-256 (here node:crypto, the same
//   standardized digest WebCrypto computes) over prefix+JSON+gzip.
// The shipped encode keeps the Blob snapshot and the same zlib feed chunking,
// so its output must equal the replica byte-for-byte; the replica also serves
// as the previously-written ("old reader") fixture. Independent structural
// pins (magic, prefix lengths, sha256 recomputation, node:zlib gunzip) do not
// depend on that replica.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { gunzipSync } from 'node:zlib';
import { decodeSfs, encodeSfs, readSfsHeader } from '../src/save/store/sfsCodec.js';
import { fnv1a } from '../src/save/checksum.js';

const header = { kind: 'campaign', campaignId: 'home-42', schema: 32, gameVersion: '0.2.0',
  savedAt: '2026-12-14T23:00:00Z', generation: 4, playtime: 123.5, card: { title: 'Hélios ⚙' } };
const encoder = new TextEncoder();

// BEFORE-pipeline replica (see header comment). Options let corrupt/oversize
// cases keep a *valid* digest over a deliberately wrong prefix field.
async function referenceOldFile(headerObj, payload, { plainLength = payload.length, gzipBytes = null } = {}) {
  const json = encoder.encode(JSON.stringify(headerObj));
  const gzip = gzipBytes ?? new Uint8Array(await new Response(
    new Blob([payload]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer());
  const size = 16 + json.length + gzip.length + 32;
  const file = new Uint8Array(size);
  const prefix = new DataView(file.buffer);
  prefix.setUint32(0, 0x53465331);
  prefix.setUint32(4, json.length);
  prefix.setUint32(8, gzip.length);
  prefix.setUint32(12, plainLength);
  file.set(json, 16);
  file.set(gzip, 16 + json.length);
  file.set(createHash('sha256').update(file.subarray(0, -32)).digest(), size - 32);
  return file;
}

function patternedBytes(length, seed = 0x1234abcd) {
  const out = new Uint8Array(length);
  let state = seed >>> 0;
  for (let i = 0; i < length; i++) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    out[i] = state >>> 24;
  }
  return out;
}

async function rejectsWithMessage(promise, message) {
  await assert.rejects(promise, error => error?.message === message);
}

function assertSentinels(backing, outside, byte) {
  for (const [from, to] of outside) {
    for (let i = from; i < to; i++) assert.equal(backing[i], byte, `backing[${i}]`);
  }
}

test('byte parity with the before pipeline: empty, small, long Unicode, large', async () => {
  const unicode = encoder.encode('Hélios ⚙ 😀🚀\u0000\uFFFE\u00e9-tail'.repeat(4000));
  const payloads = [
    new Uint8Array(0),
    new Uint8Array([0, 255, 3, 65]),
    unicode,
    patternedBytes(256 * 1024, 99),
  ];
  for (const payload of payloads) {
    const expected = await referenceOldFile(header, payload);
    const file = await encodeSfs(header, payload);
    // Exact wire bytes, including the gzip segment and the SHA-256 trailer.
    assert.deepEqual(file, expected);
    // Hand-derivable structure, independent of the replica:
    assert.equal(new TextDecoder().decode(file.subarray(0, 4)), 'SFS1');
    const prefix = new DataView(file.buffer, file.byteOffset, 16);
    const headerLength = prefix.getUint32(4);
    const gzipLength = prefix.getUint32(8);
    assert.equal(prefix.getUint32(12), payload.length);
    assert.equal(16 + headerLength + gzipLength + 32, file.length);
    assert.deepEqual(
      createHash('sha256').update(file.subarray(0, -32)).digest(),
      Buffer.from(file.subarray(-32)));
    assert.deepEqual(
      gunzipSync(Buffer.from(file.subarray(16 + headerLength, -32))),
      Buffer.from(payload));
    assert.deepEqual(JSON.parse(new TextDecoder().decode(file.subarray(16, 16 + headerLength))), header);
    assert.deepEqual(await readSfsHeader(file), header);
    assert.deepEqual(await decodeSfs(file), { header, payload });
  }
});

test('offset typed views encode and decode identically; outside bytes untouched', async () => {
  const payload = patternedBytes(4097, 7);
  const backing = new Uint8Array(payload.length + 128).fill(0xee);
  backing.set(payload, 37);
  const view = backing.subarray(37, 37 + payload.length);
  assert.equal(view.byteOffset, 37);
  const file = await encodeSfs(header, view);
  assert.deepEqual(file, await referenceOldFile(header, payload));
  assert.deepEqual(view, payload);
  assertSentinels(backing, [[0, 37], [37 + payload.length, backing.length]], 0xee);
  // Fresh exact-fit output: no aliasing of the caller's backing store.
  assert.equal(file.byteOffset, 0);
  assert.equal(file.buffer.byteLength, file.byteLength);
  assert.notEqual(file.buffer, backing.buffer);

  const fileBacking = new Uint8Array(file.length + 64).fill(0xab);
  fileBacking.set(file, 13);
  const fileView = fileBacking.subarray(13, 13 + file.length);
  assert.deepEqual(await readSfsHeader(fileView), header);
  const decoded = await decodeSfs(fileView);
  assert.deepEqual(decoded, { header, payload });
  assert.equal(decoded.payload.byteOffset, 0);
  assert.equal(decoded.payload.buffer.byteLength, decoded.payload.byteLength);
  assert.notEqual(decoded.payload.buffer, fileBacking.buffer);
  assert.deepEqual(fileView, file);
  assertSentinels(fileBacking, [[0, 13], [13 + file.length, fileBacking.length]], 0xab);

  // Whole-ArrayBuffer inputs take the same view path.
  assert.deepEqual(await encodeSfs(header, payload.buffer), file);
  assert.deepEqual(await decodeSfs(file.buffer), { header, payload });
});

test('encode, checksum and decode never mutate the caller source', async () => {
  const payload = patternedBytes(8192, 1234);
  const payloadBefore = payload.slice();
  const file = await encodeSfs(header, payload);
  const fileBefore = file.slice();
  assert.deepEqual(payload, payloadBefore);
  assert.deepEqual(await decodeSfs(file), { header, payload: payloadBefore });
  assert.deepEqual(file, fileBefore);
  assert.deepEqual(payload, payloadBefore);
});

test('corrupt inputs reject with the same literals, in the same order', async () => {
  const good = await encodeSfs(header, new Uint8Array([1, 2, 3, 4, 5]));
  const flip = index => { const bad = good.slice(); bad[index] ^= 1; return bad; };

  await assert.rejects(decodeSfs('not bytes'),
    error => error instanceof TypeError && error.message === 'Expected save bytes');
  await rejectsWithMessage(decodeSfs(new Uint8Array(47)), 'Invalid SFS size');
  await rejectsWithMessage(readSfsHeader(new Uint8Array(47)), 'Invalid SFS size');
  await rejectsWithMessage(decodeSfs(good.slice(0, -1)), 'Invalid SFS prefix');
  // Bad magic is a prefix fault: it must fire before the checksum check even
  // though the flip also breaks the digest (prefix -> digest order).
  await rejectsWithMessage(decodeSfs(flip(0)), 'Invalid SFS prefix');
  await rejectsWithMessage(readSfsHeader(flip(0)), 'Invalid SFS prefix');
  // Flips inside header JSON, gzip and the trailer itself all break the
  // whole-frame digest, which is verified before the card is parsed or any
  // byte is inflated: one literal, and it beats JSON/gzip errors.
  for (const index of [20, good.length - 40, good.length - 1]) {
    await rejectsWithMessage(decodeSfs(flip(index)), 'SFS checksum mismatch');
    await rejectsWithMessage(readSfsHeader(flip(index)), 'SFS checksum mismatch');
  }
  // Authenticated but not gzip: the inflater's platform error propagates
  // (same zlib rejection the Blob-fed reader produced on the same bytes).
  const notGzip = await referenceOldFile(header, new Uint8Array([1, 2, 3]),
    { gzipBytes: new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]) });
  const inflateError = await decodeSfs(notGzip).catch(error => error);
  assert.ok(inflateError, 'decodeSfs must reject non-gzip payload bytes');
  const inflateMessage = String(inflateError?.message ?? inflateError);
  assert.ok(!['Invalid SFS size', 'Invalid SFS prefix', 'SFS checksum mismatch',
    'SFS payload overflow', 'Truncated SFS payload'].includes(inflateMessage), inflateMessage);
  // Declared plain length disagrees with the inflated bytes (digest valid).
  const overflow = await referenceOldFile(header, new Uint8Array([1, 2, 3, 4, 5]), { plainLength: 3 });
  await rejectsWithMessage(decodeSfs(overflow), 'SFS payload overflow');
  const short = await referenceOldFile(header, new Uint8Array([1, 2, 3, 4, 5]), { plainLength: 9 });
  await rejectsWithMessage(decodeSfs(short), 'Truncated SFS payload');
  // Header validation order: saveFolder (scope) is checked before the numeric
  // field checks, so a doubly-invalid header reports the scope first.
  const badScope = await referenceOldFile({ ...header, campaignId: '../profile', generation: -1 },
    new Uint8Array([1]));
  await rejectsWithMessage(decodeSfs(badScope), 'Invalid save scope');
  const badGeneration = await referenceOldFile({ ...header, generation: -1 }, new Uint8Array([1]));
  await rejectsWithMessage(decodeSfs(badGeneration), 'Invalid SFS header');
  // Encode-side literals and order.
  await rejectsWithMessage(encodeSfs({ ...header, generation: -1 }, new Uint8Array()), 'Invalid SFS header');
  await rejectsWithMessage(encodeSfs({ ...header, campaignId: '../profile', generation: -1 }, new Uint8Array()),
    'Invalid save scope');
  await rejectsWithMessage(
    encodeSfs({ ...header, card: { title: 'x'.repeat(300 * 1024) } }, new Uint8Array()), 'SFS too large');
});

test('previously written files decode identically and re-encode byte-identically', async () => {
  const payload = encoder.encode(JSON.stringify(
    { slot: 'quick', data: { note: 'héllo ⚙ 😀', n: 42, blob: [0, 255, 3] } }));
  const oldFile = await referenceOldFile(header, payload);
  assert.deepEqual(await readSfsHeader(oldFile), header);
  assert.deepEqual(await decodeSfs(oldFile), { header, payload });
  assert.deepEqual(await encodeSfs(header, payload), oldFile);
});

test('hot path materializes no full-size assembly intermediate (counting seam)', async () => {
  // Seam: wrap the two globals the BEFORE code used to assemble intermediates.
  // A factory returning a real instance keeps `new` semantics for the caller
  // while counting every construction and the bytes handed to Blob. This
  // counts JS-visible full-size parts only; the compressor's own working
  // buffers are the producer, not an assembly intermediate. Pins:
  //   - encode Response constructions: 1 before (full gzip assembly) -> 0 after.
  //   - decode Blob part bytes: gzipLength before (segment copy) -> 0 after.
  //   - encode Blob part bytes: payload.length both before and after -- the
  //     retained entry snapshot (synchronous copy at the call, unchanged zlib
  //     feed); structural pin, stated as such.
  const RealBlob = globalThis.Blob;
  const RealResponse = globalThis.Response;
  let blobPartBytes = 0;
  let responses = 0;
  globalThis.Blob = function (parts = [], options) {
    for (const part of parts) blobPartBytes += part?.byteLength ?? String(part).length;
    return new RealBlob(parts, options);
  };
  globalThis.Response = function (body, init) {
    responses += 1;
    return new RealResponse(body, init);
  };
  try {
    const payload = patternedBytes(256 * 1024, 99);
    const file = await encodeSfs(header, payload);
    assert.equal(responses, 0);
    assert.equal(blobPartBytes, payload.length);
    blobPartBytes = 0;
    responses = 0;
    const decoded = await decodeSfs(file);
    assert.equal(blobPartBytes, 0);
    assert.equal(responses, 0);
    assert.deepEqual(decoded.payload, payload);
  } finally {
    globalThis.Blob = RealBlob;
    globalThis.Response = RealResponse;
  }
});

// checksum.js contract: FNV-1a 32-bit over UTF-16 code units of the data JSON
// string (charCodeAt), hex output. Values are derived by an independent
// BigInt reimplementation of the same spec -- this pins the unit semantics:
// a byte-wise rewrite would change hashes for non-ASCII data and break every
// stored envelope checksum. '' iterates zero times, so its value is the raw
// offset basis with no arithmetic to dispute.
function fnv1aReference(str) {
  let h = 0x811c9dc5n;
  for (let i = 0; i < str.length; i++) {
    h ^= BigInt(str.charCodeAt(i));
    h = (h * 0x01000193n) & 0xffffffffn;
  }
  return h.toString(16).padStart(8, '0');
}

test('fnv1a checksums are unchanged, code unit by code unit', () => {
  assert.equal(fnv1a(''), '811c9dc5');
  for (const value of ['a', 'héllo ⚙ 😀', 'x'.repeat(100000),
    JSON.stringify({ data: [1, 2, 3], note: '⚙\u0000é' })]) {
    assert.equal(fnv1a(value), fnv1aReference(value));
  }
});
