// SFS1 | header bytes, gzip bytes, plain bytes (u32 big-endian) | UTF-8 JSON | gzip | SHA-256.
// Authenticate the entire frame before parsing its card or allocating the inflated payload.
const MAGIC = 0x53465331;
const PREFIX = 16, DIGEST = 32, MAX_HEADER = 256 * 1024, MAX_PLAIN = 64 * 1024 * 1024;
export const MAX_SFS_BYTES = PREFIX + MAX_HEADER + 12 * 1024 * 1024 + DIGEST;
const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: true });

export function validSaveName(name) {
  return typeof name === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,95}$/.test(name)
    && !/^(con|prn|aux|nul|com\d|lpt\d)$/i.test(name);
}

export function saveFolder({ kind, campaignId }) {
  if (kind === 'campaign' && validSaveName(campaignId)) return 'campaigns/' + campaignId;
  if ((kind === 'profile' || kind === 'swarm' || kind === 'quarantine') && campaignId === null) return kind;
  throw new Error('Invalid save scope');
}

function validateHeader(header) {
  saveFolder(header);
  const { schema, gameVersion, savedAt, generation, playtime, card } = header;
  if (!Number.isSafeInteger(schema) || schema < 1
      || typeof gameVersion !== 'string' || !gameVersion.trim()
      || !(typeof savedAt === 'string' ? Number.isFinite(Date.parse(savedAt)) : Number.isSafeInteger(savedAt) && savedAt >= 0)
      || !Number.isSafeInteger(generation) || generation < 0
      || !Number.isFinite(playtime) || playtime < 0
      || !card || typeof card !== 'object' || Array.isArray(card)) throw new Error('Invalid SFS header');
  return header;
}

function bytesOf(input) {
  if (input instanceof ArrayBuffer) return new Uint8Array(input);
  if (input instanceof Uint8Array) return input;
  throw new TypeError('Expected save bytes');
}

async function digest(bytes) {
  return new Uint8Array(await globalThis.crypto.subtle.digest('SHA-256', bytes));
}

export async function encodeSfs(header, payload) {
  const plain = bytesOf(payload);
  const json = encoder.encode(JSON.stringify(validateHeader(header)));
  if (json.length > MAX_HEADER || plain.length > MAX_PLAIN) throw new Error('SFS too large');
  // The Blob part is the entry snapshot: it copies `plain` synchronously before
  // the first await, so compression sees the bytes as of this call even if the
  // caller reuses its buffer afterwards, and the zlib feed chunking (hence the
  // gzip bytes) is unchanged. The compressed chunks are then collected as views
  // and written straight into the preallocated file -- Response.arrayBuffer()
  // assembled a second full-size gzip buffer that was copied into the file and
  // discarded.
  const reader = new Blob([plain]).stream().pipeThrough(new CompressionStream('gzip')).getReader();
  const chunks = [];
  let gzipLength = 0;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    chunks.push(value);
    gzipLength += value.length;
  }
  const size = PREFIX + json.length + gzipLength + DIGEST;
  if (size > MAX_SFS_BYTES) throw new Error('SFS too large');
  const file = new Uint8Array(size);
  const prefix = new DataView(file.buffer);
  prefix.setUint32(0, MAGIC);
  prefix.setUint32(4, json.length);
  prefix.setUint32(8, gzipLength);
  prefix.setUint32(12, plain.length);
  file.set(json, PREFIX);
  let offset = PREFIX + json.length;
  for (const chunk of chunks) { file.set(chunk, offset); offset += chunk.length; }
  file.set(await digest(file.subarray(0, -DIGEST)), size - DIGEST);
  return file;
}

export async function readSfsHeader(input) {
  const file = bytesOf(input);
  if (file.length < PREFIX + DIGEST || file.length > MAX_SFS_BYTES) throw new Error('Invalid SFS size');
  const prefix = new DataView(file.buffer, file.byteOffset, PREFIX);
  const length = prefix.getUint32(4);
  if (prefix.getUint32(0) !== MAGIC || length > MAX_HEADER || prefix.getUint32(12) > MAX_PLAIN
      || PREFIX + length + prefix.getUint32(8) + DIGEST !== file.length) throw new Error('Invalid SFS prefix');
  const hash = await digest(file.subarray(0, -DIGEST));
  if (!hash.every((byte, i) => byte === file[file.length - DIGEST + i])) throw new Error('SFS checksum mismatch');
  return validateHeader(JSON.parse(decoder.decode(file.subarray(PREFIX, PREFIX + length))));
}

export async function decodeSfs(input) {
  const file = bytesOf(input);
  const header = await readSfsHeader(file);
  const prefix = new DataView(file.buffer, file.byteOffset, PREFIX);
  const gzip = file.subarray(PREFIX + prefix.getUint32(4), -DIGEST);
  // Authenticated above; feed the caller's view straight to the inflater
  // instead of Blob-copying the whole compressed segment first. The write runs
  // beside the read loop: awaiting it alone could stall on backpressure before
  // any output is drained. Its rejection is recorded, never unhandled, and the
  // read loop's own error (or the overflow/truncation literals below) still wins.
  const stream = new DecompressionStream('gzip');
  const writer = stream.writable.getWriter();
  const reader = stream.readable.getReader();
  let writeError;
  const written = (async () => { await writer.write(gzip); await writer.close(); })()
    .catch(error => { writeError = error; });
  const payload = new Uint8Array(prefix.getUint32(12));
  let offset = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      if (offset + value.length > payload.length) {
        await reader.cancel();
        throw new Error('SFS payload overflow');
      }
      payload.set(value, offset);
      offset += value.length;
    }
  } finally {
    await written;
  }
  if (writeError) throw writeError;
  if (offset !== payload.length) throw new Error('Truncated SFS payload');
  return { header, payload };
}
