import { validatePhysicsSavePayload } from './physicsSaveValidation.js';
import { fnv1a } from './checksum.js';
import { isSafeSlotThumbnail } from './slotStill.js';
import { createSaveBlobStore, createGenerationOperations } from './saveBlobStore.js';

const encodeSessions = new Map();
const validationSessions = new Map();

// A begin whose finish never arrives abandons its assembled payload for the worker's
// life — cap both maps so orphaned sessions can't accrete save-sized graphs (W138 F5).
// An evicted orphan's next part fails missing_session and the caller falls back.
const MAX_WORKER_SESSIONS = 4;
function capWorkerSessions(map) {
  while (map.size >= MAX_WORKER_SESSIONS) map.delete(map.keys().next().value);
}

// FB-093 — write-side bound mirrors the import limit object: same byte ceiling, one law.
export const SAVE_WRITE_MAX_BYTES = 12 * 1024 * 1024;
export const SAVE_GZIP_FORMAT = 'spaceface-save-gz';

// The storage/import ceiling is UTF-8 bytes, even when the envelope is later compressed.
// Stop at the ceiling without allocating another multi-MB encoded buffer.
function saveTextByteLength(value) {
  let bytes = 0;
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    if (code <= 0x7f) bytes++;
    else if (code <= 0x7ff) bytes += 2;
    else if (code >= 0xd800 && code <= 0xdbff && i + 1 < value.length
      && value.charCodeAt(i + 1) >= 0xdc00 && value.charCodeAt(i + 1) <= 0xdfff) {
      bytes += 4;
      i++;
    } else bytes += 3;
    if (bytes > SAVE_WRITE_MAX_BYTES) return SAVE_WRITE_MAX_BYTES + 1;
  }
  return bytes;
}

export function encodeSavePayload({ descriptor, data } = {}) {
  const dataJson = JSON.stringify(data);
  const checksum = fnv1a(dataJson);
  const envelope = { ...(descriptor || {}), checksum, data };
  return { json: JSON.stringify(envelope), checksum };
}

// A stored string can be a legacy plain envelope or a gzip wrapper — the wrapper keeps
// fmt/version/savedAt/checksum top-level so slot cards and quota reads stay synchronous;
// only `data` lives inside the compressed payload. Detection needs no decode.
export function isGzippedSaveText(raw) {
  if (typeof raw !== 'string' || raw.length < 16 || raw.charCodeAt(0) !== 123) return false;
  // The wrapper writes fmt first — gate on the head of the string so multi-MB legacy
  // saves never pay a full scan. The decode path re-parses authoritatively.
  return raw.slice(0, 96).indexOf('"' + SAVE_GZIP_FORMAT + '"') !== -1;
}

function bytesToBase64(bytes) {
  let binary = '';
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + CHUNK));
  }
  return btoa(binary);
}

function base64ToBytes(text) {
  const binary = atob(text);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

async function gzipText(json) {
  const stream = new Blob([json]).stream()
    .pipeThrough(new CompressionStream('gzip'));
  const buffer = await new Response(stream).arrayBuffer();
  return bytesToBase64(new Uint8Array(buffer));
}

async function gunzipText(payload) {
  const bytes = base64ToBytes(payload);
  const stream = new Blob([bytes]).stream()
    .pipeThrough(new DecompressionStream('gzip'));
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  const parts = [];
  let totalBytes = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      totalBytes += value.byteLength;
      if (totalBytes > SAVE_WRITE_MAX_BYTES) {
        try { await reader.cancel(); } catch { /* the size failure remains authoritative */ }
        const error = new Error('Decoded save exceeds the import byte ceiling');
        error.reason = 'import_too_large';
        throw error;
      }
      parts.push(decoder.decode(value, { stream: true }));
    }
    parts.push(decoder.decode());
    return parts.join('');
  } finally {
    reader.releaseLock();
  }
}

export function saveGzipAvailable() {
  return typeof CompressionStream === 'function'
    && typeof DecompressionStream === 'function'
    && typeof Blob === 'function' && typeof btoa === 'function' && typeof atob === 'function';
}

// Wrap an encoded envelope JSON string into the stored gzip form. The wrapper is itself JSON:
// compression markers and card metadata stay legible without a decode pass.
export async function gzipEnvelopeJson(json) {
  const env = JSON.parse(json);
  const payload = await gzipText(json);
  return JSON.stringify({
    fmt: SAVE_GZIP_FORMAT,
    gz: 1,
    version: env.version,
    savedAt: env.savedAt || null,
    checksum: env.checksum || null,
    payload,
  });
}

// Decode a stored string to the inner envelope JSON text (identity for legacy plain saves).
// FB-104 — an export bundle may carry the profile side bags as a `profile` sibling on the outer
// wrapper (the compressed payload stays the plain envelope); the field passes through untouched
// so the import lane can merge it after the envelope validates.
export async function decodeSaveEnvelopeText(raw) {
  if (!isGzippedSaveText(raw)) return { ok: true, text: raw };
  let outer;
  try { outer = JSON.parse(raw); } catch (error) { return { ok: false, reason: 'parse_failed' }; }
  if (!outer || outer.fmt !== SAVE_GZIP_FORMAT || typeof outer.payload !== 'string') {
    return { ok: false, reason: 'bad_format' };
  }
  if (!saveGzipAvailable()) return { ok: false, reason: 'gz_unsupported' };
  try {
    const text = await gunzipText(outer.payload);
    return outer.profile != null ? { ok: true, text, profile: outer.profile } : { ok: true, text };
  } catch (error) {
    return { ok: false, reason: error.reason || 'gz_decode_failed' };
  }
}

function readSaveVersion(version, currentVersion) {
  if (!Number.isFinite(version)) return { ok: false, reason: 'bad_format' };
  if (Number.isFinite(currentVersion) && version > currentVersion) return { ok: false, reason: 'newer_version' };
  const ver = version | 0;
  if (ver < 1 || ver !== version) return { ok: false, reason: 'bad_format' };
  return { ok: true, version: ver };
}

export function validateSaveJson(raw, currentVersion) {
  if (!raw) return { ok: false, reason: 'no_save' };
  let envelope;
  try { envelope = JSON.parse(raw); }
  catch (error) { return { ok: false, reason: 'parse_failed' }; }
  if (!envelope || envelope.fmt !== 'spaceface-save') return { ok: false, reason: 'bad_format' };
  const versionRead = readSaveVersion(envelope.version, currentVersion);
  if (!versionRead.ok) return versionRead;
  const version = versionRead.version;
  if (!envelope.data || typeof envelope.data !== 'object') return { ok: false, reason: 'no_data' };
  if (envelope.checksum && fnv1a(JSON.stringify(envelope.data)) !== envelope.checksum) {
    return { ok: false, reason: 'checksum' };
  }
  const player = envelope.data.entities && envelope.data.entities.player;
  if (!player || typeof player !== 'object') return { ok: false, reason: 'no_player' };
  if (player.type && player.type !== 'ship') return { ok: false, reason: 'invalid_player' };
  return {
    ok: true,
    version,
    savedAt: envelope.savedAt || null,
    checksum: envelope.checksum || null,
  };
}

// Gzip-aware twin: stored compressed envelopes decode inside the worker first. The sync
// validateSaveJson above stays for callers that only ever see plain text.
export async function validateSaveJsonAsync(raw, currentVersion) {
  const decoded = await decodeSaveEnvelopeText(raw);
  if (!decoded.ok) return { ok: false, reason: decoded.reason };
  return validateSaveJson(decoded.text, currentVersion);
}

// Write-side encode with the import limit object applied pre-write and gzip inside the
// worker when the platform supports it. Over-limit saves fail with the preflight reason —
// never a silent truncated write.
export async function encodeSavePayloadFinal({ descriptor, data } = {}) {
  const encoded = encodeSavePayload({ descriptor, data });
  const preflight = preflightSaveImport(JSON.parse(encoded.json));
  if (!preflight.ok) return { ok: false, reason: preflight.reason, limit: preflight.limit, actual: preflight.actual };
  const bytes = saveTextByteLength(encoded.json);
  if (bytes > SAVE_WRITE_MAX_BYTES) {
    return { ok: false, reason: 'save_size_limit', limit: SAVE_WRITE_MAX_BYTES, actual: bytes };
  }
  if (saveGzipAvailable()) {
    try {
      return { ok: true, json: await gzipEnvelopeJson(encoded.json), checksum: encoded.checksum, gz: true };
    } catch (error) { /* fall through to the legacy plain write */ }
  }
  return { ok: true, json: encoded.json, checksum: encoded.checksum, gz: false };
}

/**
 * Full load-lane prepare in the worker: parse, format/version check, checksum, and the player
 * sanity reads a title Continue used to run synchronously on the main thread. The returned
 * envelope crosses postMessage as a fresh structured clone — the main thread's clonePlain step
 * is redundant on this path and intentionally skipped.
 */
export function restorePrepareSaveJson(raw, currentVersion) {
  if (!raw) return { ok: false, reason: 'no_save' };
  let envelope;
  try { envelope = JSON.parse(raw); }
  catch (error) { return { ok: false, reason: 'parse_failed' }; }
  if (!envelope || envelope.fmt !== 'spaceface-save') return { ok: false, reason: 'bad_format' };
  const versionRead = readSaveVersion(envelope.version, currentVersion);
  if (!versionRead.ok) return versionRead;
  if (!envelope.data || typeof envelope.data !== 'object') return { ok: false, reason: 'no_data' };
  if (envelope.checksum && fnv1a(JSON.stringify(envelope.data)) !== envelope.checksum) {
    return { ok: false, reason: 'checksum' };
  }
  const player = envelope.data.entities && envelope.data.entities.player;
  if (!player || typeof player !== 'object') return { ok: false, reason: 'no_player' };
  if (player.type && player.type !== 'ship') return { ok: false, reason: 'invalid_player' };
  const preflight = preflightSaveImport(envelope);
  if (!preflight.ok) return preflight;
  return { ok: true, version: versionRead.version, env: envelope, preflighted: true };
}

// Gzip-aware twin for the painted Continue lane: compressed envelopes decode inside the
// worker, then take the identical prepare path.
export async function restorePrepareSaveJsonAsync(raw, currentVersion) {
  const decoded = await decodeSaveEnvelopeText(raw);
  if (!decoded.ok) return { ok: false, reason: decoded.reason };
  const prepared = restorePrepareSaveJson(decoded.text, currentVersion);
  // FB-104 — a compressed export bundle carries its profile side bags on the outer wrapper;
  // attach them to the prepared envelope so the main-thread merge runs the same way a plain
  // import does (the field crosses postMessage inside the env clone).
  if (prepared.ok && decoded.profile != null && prepared.env && typeof prepared.env === 'object') {
    prepared.env.profile = decoded.profile;
  }
  return prepared;
}

// Full-envelope graph bound in the worker so the multi-MB walk never reaches the main thread.
// Import-free twin of saveSystem's preflightSaveImport — identical limits, reasons, and order.
const PREFLIGHT_MAX_DEPTH = 64;
const PREFLIGHT_MAX_NODES = 500_000;
const PREFLIGHT_MAX_COLLECTION_ITEMS = 50_000;
const PREFLIGHT_MAX_PERSISTENT_ENTITIES = 2_048;
export function preflightSaveImport(value) {
  const dataDescriptor = value && typeof value === 'object' ? Object.getOwnPropertyDescriptor(value, 'data') : null;
  if (dataDescriptor && !('value' in dataDescriptor)) return { ok: false, reason: 'physics_save_accessor' };
  const dataValue = dataDescriptor && dataDescriptor.value;
  const physicsDescriptor = dataValue && typeof dataValue === 'object' ? Object.getOwnPropertyDescriptor(dataValue, 'physics') : null;
  if (physicsDescriptor && !('value' in physicsDescriptor)) return { ok: false, reason: 'physics_save_accessor' };
  const nativeVerdict = validatePhysicsSavePayload(physicsDescriptor && physicsDescriptor.value);
  if (!nativeVerdict.ok) return nativeVerdict;

  const persistent = value && typeof value === 'object'
    && value.data && typeof value.data === 'object'
    && value.data.entities && typeof value.data.entities === 'object'
    ? value.data.entities.persistent
    : null;
  if (Array.isArray(persistent) && persistent.length > PREFLIGHT_MAX_PERSISTENT_ENTITIES) {
    return { ok: false, reason: 'import_persistent_entity_limit',
      limit: PREFLIGHT_MAX_PERSISTENT_ENTITIES, actual: persistent.length };
  }
  const active = new WeakSet();
  const stack = [{ value, depth: 0, exit: false }];
  let nodes = 0;
  while (stack.length) {
    const frame = stack.pop();
    const current = frame.value;
    if (frame.exit) {
      active.delete(current);
      continue;
    }
    if (frame.depth > PREFLIGHT_MAX_DEPTH) {
      return { ok: false, reason: 'import_depth_limit', limit: PREFLIGHT_MAX_DEPTH, actual: frame.depth };
    }
    nodes++;
    if (nodes > PREFLIGHT_MAX_NODES) {
      return { ok: false, reason: 'import_node_limit', limit: PREFLIGHT_MAX_NODES, actual: nodes };
    }
    if (current === null || typeof current !== 'object') continue;
    if (active.has(current)) {
      return { ok: false, reason: 'import_cycle', limit: PREFLIGHT_MAX_DEPTH, actual: frame.depth };
    }
    active.add(current);
    stack.push({ value: current, depth: frame.depth, exit: true });
    if (Array.isArray(current)) {
      if (current.length > PREFLIGHT_MAX_COLLECTION_ITEMS) {
        return { ok: false, reason: 'import_collection_limit',
          limit: PREFLIGHT_MAX_COLLECTION_ITEMS, actual: current.length };
      }
      for (let i = current.length - 1; i >= 0; i--) {
        stack.push({ value: current[i], depth: frame.depth + 1, exit: false });
      }
      continue;
    }
    const keys = Object.keys(current);
    if (keys.length > PREFLIGHT_MAX_COLLECTION_ITEMS) {
      return { ok: false, reason: 'import_collection_limit',
        limit: PREFLIGHT_MAX_COLLECTION_ITEMS, actual: keys.length };
    }
    for (let i = keys.length - 1; i >= 0; i--) {
      stack.push({ value: current[keys[i]], depth: frame.depth + 1, exit: false });
    }
  }
  return { ok: true, nodes };
}

// STANDING reads only factions[id].rep and conflicts[pairKey].state (buildSavePortrait →
// unwrapStandingBags), so the card keeps just those: a stored war save reads its houses
// and its front, not "No house stands with you", without posting the full faction records.
function cardStandingFromFactions(saved) {
  if (!saved || typeof saved !== 'object' || Array.isArray(saved)) return undefined;
  const reps = (bag) => {
    const out = {};
    for (const id of Object.keys(bag)) {
      const rec = bag[id];
      if (rec && typeof rec === 'object' && rec.rep !== undefined) out[id] = { rep: rec.rep };
    }
    return out;
  };
  if (saved.factions && typeof saved.factions === 'object') {
    const conflicts = {};
    const bag = saved.conflicts && typeof saved.conflicts === 'object' ? saved.conflicts : {};
    for (const key of Object.keys(bag)) {
      const rec = bag[key];
      if (rec && typeof rec === 'object' && rec.state !== undefined) conflicts[key] = { state: rec.state };
    }
    return { factions: reps(saved.factions), conflicts };
  }
  return saved.factions ? undefined : reps(saved); // legacy envelope: the flat rep bag
}

// Portrait-data projection for the Save/Load screen's lazy fill: everything
// buildSavePortrait + slotShipId read out of unwrapSaveData(env) — the heavy env.data
// fields nobody's card consumes (world tables, thumbnail) stay off postMessage, and the
// multi-MB JSON.parse happens on the worker instead of the settle task.
export function cardDataFromEnvelope(env) {
  const source = env && typeof env === 'object'
    ? (env.data && typeof env.data === 'object' && !Array.isArray(env.data) ? env.data : env)
    : null;
  if (!source || typeof source !== 'object') return null;
  if (!source.player && !source.missions && !source.story && !source.aceMemory) return null;
  return {
    player: source.player,
    story: source.story,
    missions: source.missions,
    aceMemory: source.aceMemory,
    meta: source.meta,
    factions: cardStandingFromFactions(source.factions),
  };
}

// JSON.parse + project only — no version/migration/normalize chain: the card reads the
// stored shape verbatim (the slot fill's own contract — migrations belong to load()).
export function peekCardDataJson(raw) {
  if (!raw || typeof raw !== 'string') return { ok: false, reason: 'no_save' };
  let env;
  try { env = JSON.parse(raw); } catch (error) {
    return { ok: false, reason: 'parse_failed' };
  }
  const cardData = cardDataFromEnvelope(env);
  return cardData ? { ok: true, cardData } : { ok: false, reason: 'bad_format' };
}

// Stored/exported slots may wrap that same envelope in gzip. Reuse the bounded
// public decoder; portrait projection still reads the stored shape without migration.
export async function peekCardDataJsonAsync(raw) {
  const decoded = await decodeSaveEnvelopeText(raw);
  return decoded.ok ? peekCardDataJson(decoded.text) : decoded;
}

export function handleSaveWorkerRequest(message) {
  const request = message || {};
  return handleSaveWorkerRequestCore(request, { asyncFinal: false });
}

// Async protocol twin of handleSaveWorkerRequest: bounded+compressed encodes and gzip-aware
// validates/prepares. The sync export stays for harnesses that simulate the worker inline.
export function handleSaveWorkerRequestAsync(message) {
  const request = message || {};
  return handleSaveWorkerRequestCore(request, { asyncFinal: true });
}

function handleSaveWorkerRequestCore(request, { asyncFinal } = {}) {
  if (request.type === 'restore_prepare') {
    const started = workerNow();
    const done = (result) => ({ id: request.id, type: 'restored_prepare', result, workerCpuMs: workerNow() - started });
    if (asyncFinal) {
      return Promise.resolve().then(() => restorePrepareSaveJsonAsync(
        request.payload && request.payload.raw,
        request.payload && request.payload.currentVersion,
      )).then(done, () => done({ ok: false, reason: 'load_failed' }));
    }
    let result;
    try {
      result = restorePrepareSaveJson(
        request.payload && request.payload.raw,
        request.payload && request.payload.currentVersion,
      );
    } catch (error) {
      result = { ok: false, reason: 'load_failed' };
    }
    return done(result);
  }
  if (request.type === 'restore_prepare_meta') {
    const started = workerNow();
    let result;
    try {
      result = restorePrepareSaveJson(
        request.payload && request.payload.raw,
        request.payload && request.payload.currentVersion,
      );
    } catch (error) {
      result = { ok: false, reason: 'load_failed' };
    }
    // Meta lane: the caller only wants the verdict — the multi-MB envelope clone must not
    // cross postMessage for a slot nobody will load. The ~1 KB cardEnv projection still
    // crosses so the index consult builds the display card without re-parsing the blob.
    if (result && typeof result === 'object' && 'env' in result) {
      const cardEnv = cardEnvFromEnvelope(result.env);
      const { env: _env, ...meta } = result;
      void _env;
      result = cardEnv ? Object.assign(meta, { cardEnv }) : meta;
    }
    return { id: request.id, type: 'restored_prepare', result, workerCpuMs: workerNow() - started };
  }
  if (request.type === 'peek_card_data') {
    const started = workerNow();
    const done = (result) => ({ id: request.id, type: 'peeked_card_data', result, workerCpuMs: workerNow() - started });
    if (asyncFinal) {
      return peekCardDataJsonAsync(request.payload && request.payload.raw)
        .then(done, () => done({ ok: false, reason: 'parse_failed' }));
    }
    let result;
    try {
      result = peekCardDataJson(request.payload && request.payload.raw);
    } catch (error) {
      result = { ok: false, reason: 'parse_failed' };
    }
    return done(result);
  }
  if (request.type === 'validate_begin') {
    capWorkerSessions(validationSessions);
    validationSessions.set(request.id, {
      currentVersion: request.payload && request.payload.currentVersion,
      chunks: [],
    });
    return null;
  }
  if (request.type === 'validate_part') {
    const session = validationSessions.get(request.id);
    if (!session) return { id: request.id, type: 'error', reason: 'missing_validate_session' };
    session.chunks.push(String(request.payload && request.payload.chunk || ''));
    return null;
  }
  if (request.type === 'validate_finish') {
    const session = validationSessions.get(request.id);
    validationSessions.delete(request.id);
    if (!session) return { id: request.id, type: 'error', reason: 'missing_validate_session' };
    const started = workerNow();
    const done = (result) => ({ id: request.id, type: 'validated', result, workerCpuMs: workerNow() - started });
    if (asyncFinal) {
      return validateSaveJsonAsync(session.chunks.join(''), session.currentVersion).then(done);
    }
    return done(validateSaveJson(session.chunks.join(''), session.currentVersion));
  }
  if (request.type === 'encode_begin') {
    capWorkerSessions(encodeSessions);
    encodeSessions.set(request.id, { descriptor: request.payload && request.payload.descriptor || {}, data: {} });
    return null;
  }
  if (request.type === 'encode_part') {
    const session = encodeSessions.get(request.id);
    if (!session) return { id: request.id, type: 'error', reason: 'missing_encode_session' };
    session.data[request.payload && request.payload.key] = request.payload && request.payload.value;
    return null;
  }
  if (request.type === 'encode_finish') {
    const session = encodeSessions.get(request.id);
    encodeSessions.delete(request.id);
    if (!session) return { id: request.id, type: 'error', reason: 'missing_encode_session' };
    const started = workerNow();
    const done = (encoded) => ({ id: request.id, type: 'encoded', ...encoded, workerCpuMs: workerNow() - started });
    if (asyncFinal) return encodeSavePayloadFinal(session).then(done);
    return done(encodeSavePayload(session));
  }
  if (request.type === 'encode') {
    const started = workerNow();
    const done = (encoded) => ({ id: request.id, type: 'encoded', ...encoded, workerCpuMs: workerNow() - started });
    if (asyncFinal) return encodeSavePayloadFinal(request.payload).then(done);
    return done(encodeSavePayload(request.payload));
  }
  if (request.type === 'validate') {
    const started = workerNow();
    const done = (result) => ({ id: request.id, type: 'validated', result, workerCpuMs: workerNow() - started });
    if (asyncFinal) {
      return validateSaveJsonAsync(
        request.payload && request.payload.raw,
        request.payload && request.payload.currentVersion,
      ).then(done);
    }
    return done(validateSaveJson(request.payload && request.payload.raw, request.payload && request.payload.currentVersion));
  }
  if (request.type === 'rotate' || request.type === 'loadByPointer') {
    if (!asyncFinal) return { id: request.id, type: 'error', reason: 'store_async_only' };
    const store = moduleBlobStore();
    const p = request.payload || {};
    if (!store) return Promise.resolve({ id: request.id, type: request.type, ok: false, reason: 'idb_unavailable' });
    const work = request.type === 'rotate' ? store.rotateGeneration(p.slot, p.bytes, p.prevGeneration)
      : store.loadGeneration(p.slot, p);
    return work.then((result) => ({ id: request.id, type: request.type, ...result }));
  }
  if (request.type === 'store_put' || request.type === 'store_get'
    || request.type === 'store_delete' || request.type === 'store_list') {
    // IndexedDB blob store (module twin of the embedded worker's store below):
    // async-only — the synchronous twin has no event loop to wait on.
    if (!asyncFinal) return { id: request.id, type: 'error', reason: 'store_async_only' };
    const started = workerNow();
    const done = (response) => ({ id: request.id, ...response, workerCpuMs: workerNow() - started });
    const store = moduleBlobStore();
    if (!store) return Promise.resolve(done({ type: 'error', reason: 'idb_unavailable' }));
    const payload = request.payload || {};
    if (request.type === 'store_put') {
      return store.put({ key: payload.key, gen: payload.gen, buffer: payload.buffer, gz: payload.gz })
        .then((r) => done(r.ok ? { type: 'stored', receipt: r.receipt } : { type: 'error', reason: r.reason || 'store_put_failed' }),
          () => done({ type: 'error', reason: 'store_put_failed' }));
    }
    if (request.type === 'store_get') {
      return store.get(payload.key)
        .then((r) => done(r.ok
          ? { type: 'blob', ok: true, key: r.key, buffer: r.buffer, gz: r.gz, receipt: r.receipt }
          : { type: 'blob', ok: false, key: payload.key, reason: r.reason || 'missing' }),
          () => done({ type: 'blob', ok: false, key: payload.key, reason: 'store_get_failed' }));
    }
    if (request.type === 'store_delete') {
      return store.delete(payload.key)
        .then((r) => done({ type: 'stored_delete', key: payload.key, deleted: !!r.ok }),
          () => done({ type: 'error', reason: 'store_delete_failed' }));
    }
    return store.list()
      .then((r) => done({ type: 'blob_list', receipts: r.receipts || [] }),
        () => done({ type: 'error', reason: 'store_list_failed' }));
  }
  return { id: request.id, type: 'error', reason: 'unknown_request' };
}

// Module-twin store singleton, keyed to the realm's current indexedDB factory
// (a swapped factory — test harness — gets a fresh store over the new factory).
let _moduleBlobStore = null;
let _moduleBlobStoreIdb = null;
function moduleBlobStore() {
  const idb = typeof globalThis !== 'undefined' ? globalThis.indexedDB : undefined;
  if (!idb) return null;
  if (!_moduleBlobStore || _moduleBlobStoreIdb !== idb) {
    _moduleBlobStoreIdb = idb;
    _moduleBlobStore = createSaveBlobStore({ indexedDB: idb });
  }
  return _moduleBlobStore;
}

function workerNow() {
  // This is synchronous worker-task elapsed time, not CPU accounting. Node's Windows CPU clocks
  // advance in scheduler-sized (~15 ms) quanta and therefore report 0 for normal save payloads.
  // performance.now() matches the browser/Electron worker clock and keeps sub-millisecond work
  // observable; main-thread blocking is reported independently by saveSystem.
  return typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now() : Date.now();
}

// Card-lane projection of a prepared envelope: exactly the fields slotCardFromEnvelopeData
// reads — fmt/version/savedAt/playtimeS/label/thumbnail plus the player ship pick, the current
// sector's name row, and meta/missions/story/nav — minus the multi-MB remainder (entities, the
// other world.sectors rows). Posted with the meta verdict so the slot-index consult builds its
// display card off the worker's parse instead of re-parsing the blob on the main thread.
export function cardEnvFromEnvelope(env) {
  const data = env && env.data;
  if (!env || typeof env !== 'object' || !data || typeof data !== 'object') return null;
  const player = data.player && typeof data.player === 'object' ? data.player : {};
  const ships = Array.isArray(player.ownedShips) ? player.ownedShips : [];
  const world = data.world && typeof data.world === 'object' ? data.world : {};
  const sectorId = typeof world.currentSectorId === 'string' ? world.currentSectorId : '';
  const sector = sectorId && world.sectors && typeof world.sectors === 'object'
    ? world.sectors[sectorId] : null;
  const liteSectors = {};
  if (sectorId && sector && typeof sector === 'object') {
    liteSectors[sectorId] = { name: sector.name, id: sector.id };
  }
  return {
    fmt: env.fmt,
    version: env.version,
    savedAt: env.savedAt,
    playtimeS: env.playtimeS,
    label: env.label,
    // Read-side bound: thumbnail sits beside checksum — a crafted envelope must not make the
    // slot card fetch a remote URL or decode an unbounded still.
    thumbnail: isSafeSlotThumbnail(env.thumbnail) ? env.thumbnail : undefined,
    data: {
      player: {
        credits: player.credits,
        activeShipIndex: player.activeShipIndex,
        heat: player.heat,
        bounty: player.bounty,
        livingHull: player.livingHull,
        // Full ship records — the slot portrait reads fittings/livingHull off the active
        // ship, so a defId-only projection degrades the card (W140-G2). Still KB-scale.
        ownedShips: ships,
      },
      world: { currentSectorId: sectorId, sectors: liteSectors },
      meta: data.meta,
      missions: data.missions,
      story: data.story,
      nav: data.nav,
      aceMemory: data.aceMemory,
      factions: cardStandingFromFactions(data.factions),
    },
  };
}

// Blob-backed source keeps browser, minified bundle, and Electron on one path. This literal is
// intentionally self-contained: Function#toString output is not closure-safe after minification.
export const SAVE_WORKER_SOURCE = String.raw`
'use strict';
function validatePhysicsSavePayload(payload) {
  const fail = reason => ({ ok: false, reason: 'physics_save_' + reason });
  const own = (o, k) => Object.getOwnPropertyDescriptor(o, k);
  if (payload == null) return { ok: true, legacy: true };
  if (typeof payload !== 'object' || Array.isArray(payload)) return fail('shape');
  const schemaDescriptor = own(payload, 'schema');
  if (schemaDescriptor && !('value' in schemaDescriptor)) return fail('accessor');
  const schema = schemaDescriptor ? schemaDescriptor.value : undefined;
  if (schema !== 4 && own(payload, 'attestations')) return fail('mixed_format');
  const MAX_NODES = 200000, MAX_CHARS = 12 * 1024 * 1024, MAX_BODIES = 2048;
  let nodes = 0, chars = 0;
  const active = new Set();
  function visit(v, depth) {
    if (++nodes > MAX_NODES) throw Error('nodes');
    if (depth > 62) throw Error('depth');
    if (v === null || typeof v === 'boolean') return;
    if (typeof v === 'string') { chars += v.length; if (chars > MAX_CHARS) throw Error('bytes'); return; }
    if (typeof v === 'number') { if (!Number.isFinite(v)) throw Error('type'); return; }
    if (typeof v !== 'object') throw Error('type');
    if (active.has(v)) throw Error('cycle');
    const array = Array.isArray(v), proto = Object.getPrototypeOf(v);
    if (array ? proto !== Array.prototype : proto !== Object.prototype && proto !== null) throw Error('prototype');
    const keys = Reflect.ownKeys(v);
    if (keys.some(k => typeof k !== 'string')) throw Error('symbol');
    if (array ? (v.length > 50000 || keys.length !== v.length + 1) : keys.length > 50000) throw Error('collection');
    active.add(v);
    for (const k of keys) {
      if (array && k === 'length') continue;
      const d = own(v, k);
      if (!d || !('value' in d) || !d.enumerable || k === '__proto__' || k === 'constructor' || k === 'prototype') throw Error('descriptor');
      if (!array) chars += k.length;
      visit(d.value, depth + 1);
    }
    active.delete(v);
  }
  try { visit(payload, 0); } catch (error) { return fail(error.message || 'invalid'); }
  if (schema !== 5) {
    if (schema === 3 || schema === 4) {
      const bodies = payload.bodies;
      if (bodies != null && (typeof bodies !== 'object' || Array.isArray(bodies) || Object.keys(bodies).length > MAX_BODIES)) return fail('count');
    }
    return { ok: true, legacy: true };
  }
  const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);
  const num = v => typeof v === 'number' && Number.isFinite(v);
  const nat = v => Number.isSafeInteger(v) && v >= 0;
  const only = (o, allowed) => Object.keys(o).every(k => allowed.includes(k));
  if (!only(payload, ['schema', 'backend', 'tick', 'accumulator', 'frameOrigin', 'frameOriginSeq', 'bodyOrder', 'bodies', 'attachmentOrder', 'attachments', 'anchoredRecoil', 'coreFlightAttitude'])) return fail('shape');
  if (payload.backend !== 'rapier-dynamic' || !nat(payload.tick) || !num(payload.accumulator) || payload.accumulator < 0
    || !nat(payload.frameOriginSeq) || !isObject(payload.frameOrigin) || !num(payload.frameOrigin.x) || !num(payload.frameOrigin.z)) return fail('header');
  const order = payload.bodyOrder, bodies = payload.bodies;
  if (!Array.isArray(order) || !isObject(bodies)) return fail('shape');
  if (order.length > MAX_BODIES || Object.keys(bodies).length !== order.length || new Set(order).size !== order.length) return fail('count');
  const allowed = ['x', 'z', 'vx', 'vz', 'yaw', 'wy', 'sleeping', 'sleepAllowed', 'sourceLife', 'entityType', 'stableKey', 'isPlayer', 'massScale', 'inertiaScale', 'tumble', 'contactEpisode', 'floor'];
  for (const id of order) {
    const d = typeof id === 'string' ? own(bodies, id) : null;
    if (!d) return fail('body_order');
    const row = d.value;
    if (!isObject(row) || !only(row, allowed)) return fail('body_shape');
    if (!['x', 'z', 'vx', 'vz', 'yaw', 'wy'].every(k => num(row[k])) || typeof row.sleeping !== 'boolean') return fail('body_state');
    if (!(row.sleepAllowed === null || typeof row.sleepAllowed === 'boolean')) return fail('body_state');
    if (!(row.sourceLife === null || nat(row.sourceLife))) return fail('body_state');
    if (!(row.entityType === undefined || (typeof row.entityType === 'string' && row.entityType.length <= 80))
      || !(row.stableKey === undefined || (typeof row.stableKey === 'string' && row.stableKey.length <= 240))) return fail('body_state');
    if (row.isPlayer !== undefined && row.isPlayer !== true) return fail('body_state');
    if (row.tumble !== undefined && row.tumble !== true) return fail('body_state');
    for (const k of ['massScale', 'inertiaScale']) if (row[k] !== undefined && !(num(row[k]) && row[k] > 0)) return fail('body_state');
    const c = row.contactEpisode;
    if (c !== undefined) {
      if (!isObject(c) || !only(c, ['lastTick', 'cumulativeDeltaV', 'impulseAgeTicks'])
        || !(c.lastTick === null || nat(c.lastTick)) || !num(c.cumulativeDeltaV) || c.cumulativeDeltaV < 0
        || (c.impulseAgeTicks !== undefined && !nat(c.impulseAgeTicks))) return fail('contact_episode');
    }
    const f = row.floor;
    if (f !== undefined) {
      if (!isObject(f) || !only(f, ['y', 'vy', 'q', 'w']) || !num(f.y) || !num(f.vy)
        || !Array.isArray(f.q) || f.q.length !== 4 || !f.q.every(num)
        || !Array.isArray(f.w) || f.w.length !== 3 || !f.w.every(num)) return fail('floor');
    }
  }
  const attachmentOrder = payload.attachmentOrder, attachments = payload.attachments;
  if (attachmentOrder !== undefined || attachments !== undefined) {
    if (!Array.isArray(attachmentOrder) || !isObject(attachments)) return fail('attachment_shape');
    if (attachmentOrder.length > MAX_BODIES || Object.keys(attachments).length !== attachmentOrder.length
      || new Set(attachmentOrder).size !== attachmentOrder.length) return fail('attachment_count');
    const allowedAttachment = ['attachmentId', 'defId', 'ownerId', 'targetId', 'sourceSocketId', 'targetSocketId',
      'sourceAnchorLocal', 'targetAnchorLocal', 'restLength', 'break', 'spring', 'forceScale', 'reelRevision', 'springState', 'tick'];
    for (const id of attachmentOrder) {
      const d = typeof id === 'string' ? own(attachments, id) : null;
      if (!d) return fail('attachment_order');
      const row = d.value;
      if (!isObject(row) || !only(row, allowedAttachment)) return fail('attachment_shape');
      if (row.attachmentId !== id || typeof row.defId !== 'string' || row.defId.length > 120
        || typeof row.ownerId !== 'string' || typeof row.targetId !== 'string'
        || !Object.hasOwn(bodies, row.ownerId) || !Object.hasOwn(bodies, row.targetId)) return fail('attachment_identity');
      for (const k of ['sourceSocketId', 'targetSocketId']) {
        if (!(row[k] === null || (typeof row[k] === 'string' && row[k].length <= 120))) return fail('attachment_identity');
      }
      for (const k of ['sourceAnchorLocal', 'targetAnchorLocal']) {
        const a = row[k];
        if (!(a === null || (isObject(a) && only(a, ['x', 'y', 'z']) && num(a.x) && num(a.z)
          && (a.y === undefined || num(a.y))))) return fail('attachment_anchor');
      }
      if (!num(row.restLength) || row.restLength < 0 || !num(row.forceScale)
        || !nat(row.reelRevision) || !nat(row.tick)
        || !isObject(row.break) || !isObject(row.spring)
        || !(row.springState === null || isObject(row.springState))) return fail('attachment_state');
    }
  }
  return { ok: true, legacy: false };
}
function fnv1a(value) {
  let hash = 0x811c9dc5;
  for (let index = 0; index < value.length; index++) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}
function encodeSavePayload(input) {
  const descriptor = input && input.descriptor;
  const data = input && input.data;
  const dataJson = JSON.stringify(data);
  const checksum = fnv1a(dataJson);
  return { json: JSON.stringify(Object.assign({}, descriptor || {}, { checksum, data })), checksum };
}
var SAVE_WRITE_MAX_BYTES = ${SAVE_WRITE_MAX_BYTES};
function saveTextByteLength(value) {
  var bytes = 0;
  for (var i = 0; i < value.length; i++) {
    var code = value.charCodeAt(i);
    if (code <= 0x7f) bytes++;
    else if (code <= 0x7ff) bytes += 2;
    else if (code >= 0xd800 && code <= 0xdbff && i + 1 < value.length
      && value.charCodeAt(i + 1) >= 0xdc00 && value.charCodeAt(i + 1) <= 0xdfff) {
      bytes += 4;
      i++;
    } else bytes += 3;
    if (bytes > SAVE_WRITE_MAX_BYTES) return SAVE_WRITE_MAX_BYTES + 1;
  }
  return bytes;
}
var SAVE_GZIP_FORMAT = 'spaceface-save-gz';
function saveGzipAvailable() {
  return typeof CompressionStream === 'function'
    && typeof DecompressionStream === 'function'
    && typeof Blob === 'function' && typeof btoa === 'function' && typeof atob === 'function';
}
function bytesToBase64(bytes) {
  var binary = '';
  var CHUNK = 0x8000;
  for (var i = 0; i < bytes.length; i += CHUNK) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + CHUNK));
  }
  return btoa(binary);
}
function base64ToBytes(text) {
  var binary = atob(text);
  var bytes = new Uint8Array(binary.length);
  for (var i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}
function gzipText(json) {
  var stream = new Blob([json]).stream().pipeThrough(new CompressionStream('gzip'));
  return new Response(stream).arrayBuffer().then(function (buffer) {
    return bytesToBase64(new Uint8Array(buffer));
  });
}
function gunzipText(payload) {
  var stream = new Blob([base64ToBytes(payload)]).stream().pipeThrough(new DecompressionStream('gzip'));
  var reader = stream.getReader();
  var decoder = new TextDecoder();
  var parts = [];
  var totalBytes = 0;
  function readNext() {
    return reader.read().then(function (chunk) {
      if (chunk.done) {
        parts.push(decoder.decode());
        return parts.join('');
      }
      totalBytes += chunk.value.byteLength;
      if (totalBytes > SAVE_WRITE_MAX_BYTES) {
        var error = new Error('Decoded save exceeds the import byte ceiling');
        error.reason = 'import_too_large';
        return reader.cancel().catch(function () {}).then(function () { throw error; });
      }
      parts.push(decoder.decode(chunk.value, { stream: true }));
      return readNext();
    });
  }
  return readNext().finally(function () { reader.releaseLock(); });
}
function isGzippedSaveText(raw) {
  return typeof raw === 'string' && raw.length >= 16 && raw.charCodeAt(0) === 123
    && raw.slice(0, 96).indexOf('"spaceface-save-gz"') !== -1;
}
function gzipEnvelopeJson(json) {
  var env = JSON.parse(json);
  return gzipText(json).then(function (payload) {
    return JSON.stringify({
      fmt: SAVE_GZIP_FORMAT, gz: 1, version: env.version,
      savedAt: env.savedAt || null, checksum: env.checksum || null, payload: payload,
    });
  });
}
function decodeSaveEnvelopeText(raw) {
  if (!isGzippedSaveText(raw)) return Promise.resolve({ ok: true, text: raw });
  var outer;
  try { outer = JSON.parse(raw); } catch (error) { return Promise.resolve({ ok: false, reason: 'parse_failed' }); }
  if (!outer || outer.fmt !== SAVE_GZIP_FORMAT || typeof outer.payload !== 'string') {
    return Promise.resolve({ ok: false, reason: 'bad_format' });
  }
  if (!saveGzipAvailable()) return Promise.resolve({ ok: false, reason: 'gz_unsupported' });
  return gunzipText(outer.payload).then(function (text) {
    // FB-104 — profile side bags ride on the outer wrapper of a compressed export bundle.
    return outer.profile != null ? { ok: true, text: text, profile: outer.profile } : { ok: true, text: text };
  }, function (error) {
    return { ok: false, reason: error.reason || 'gz_decode_failed' };
  });
}
// FB-093 — bounded, worker-side compressed encode: the import limit object applies pre-write;
// over-limit saves fail with a named reason, never a silent truncated write. Plain JSON stays
// the fallback when the platform lacks CompressionStream.
function encodeSavePayloadFinal(input) {
  var encoded;
  try { encoded = encodeSavePayload(input); }
  catch (error) { return Promise.resolve({ ok: false, reason: 'stringify_failed' }); }
  var envelope;
  try { envelope = JSON.parse(encoded.json); } catch (error) { return Promise.resolve({ ok: false, reason: 'stringify_failed' }); }
  var bound = preflightSaveImport(envelope);
  if (!bound.ok) return Promise.resolve({ ok: false, reason: bound.reason, limit: bound.limit, actual: bound.actual });
  var bytes = saveTextByteLength(encoded.json);
  if (bytes > SAVE_WRITE_MAX_BYTES) {
    return Promise.resolve({ ok: false, reason: 'save_size_limit', limit: SAVE_WRITE_MAX_BYTES, actual: bytes });
  }
  if (!saveGzipAvailable()) {
    return Promise.resolve({ ok: true, json: encoded.json, checksum: encoded.checksum, gz: false });
  }
  return gzipEnvelopeJson(encoded.json).then(function (json) {
    return { ok: true, json: json, checksum: encoded.checksum, gz: true };
  }, function () {
    return { ok: true, json: encoded.json, checksum: encoded.checksum, gz: false };
  });
}
function readSaveVersion(version, currentVersion) {
  if (!Number.isFinite(version)) return { ok: false, reason: 'bad_format' };
  if (Number.isFinite(currentVersion) && version > currentVersion) return { ok: false, reason: 'newer_version' };
  const ver = version | 0;
  if (ver < 1 || ver !== version) return { ok: false, reason: 'bad_format' };
  return { ok: true, version: ver };
}
function validateSaveJson(raw, currentVersion) {
  if (!raw) return { ok: false, reason: 'no_save' };
  let envelope;
  try { envelope = JSON.parse(raw); } catch (error) { return { ok: false, reason: 'parse_failed' }; }
  if (!envelope || envelope.fmt !== 'spaceface-save') return { ok: false, reason: 'bad_format' };
  const versionRead = readSaveVersion(envelope.version, currentVersion);
  if (!versionRead.ok) return versionRead;
  const version = versionRead.version;
  if (!envelope.data || typeof envelope.data !== 'object') return { ok: false, reason: 'no_data' };
  if (envelope.checksum && fnv1a(JSON.stringify(envelope.data)) !== envelope.checksum) {
    return { ok: false, reason: 'checksum' };
  }
  const player = envelope.data.entities && envelope.data.entities.player;
  if (!player || typeof player !== 'object') return { ok: false, reason: 'no_player' };
  if (player.type && player.type !== 'ship') return { ok: false, reason: 'invalid_player' };
  return { ok: true, version, savedAt: envelope.savedAt || null, checksum: envelope.checksum || null };
}
function restorePrepareSaveJson(raw, currentVersion) {
  if (!raw) return { ok: false, reason: 'no_save' };
  var envelope;
  try { envelope = JSON.parse(raw); } catch (error) { return { ok: false, reason: 'parse_failed' }; }
  if (!envelope || envelope.fmt !== 'spaceface-save') return { ok: false, reason: 'bad_format' };
  var versionRead = readSaveVersion(envelope.version, currentVersion);
  if (!versionRead.ok) return versionRead;
  if (!envelope.data || typeof envelope.data !== 'object') return { ok: false, reason: 'no_data' };
  if (envelope.checksum && fnv1a(JSON.stringify(envelope.data)) !== envelope.checksum) {
    return { ok: false, reason: 'checksum' };
  }
  var player = envelope.data.entities && envelope.data.entities.player;
  if (!player || typeof player !== 'object') return { ok: false, reason: 'no_player' };
  if (player.type && player.type !== 'ship') return { ok: false, reason: 'invalid_player' };
  var preflight = preflightSaveImport(envelope);
  if (!preflight.ok) return preflight;
  return { ok: true, version: versionRead.version, env: envelope, preflighted: true };
}
// Gzip-aware twins: stored compressed envelopes decode inside the worker first, then run the
// identical validate/prepare path on the inner plain JSON.
function validateSaveJsonAsync(raw, currentVersion) {
  return decodeSaveEnvelopeText(raw).then(function (decoded) {
    if (!decoded.ok) return { ok: false, reason: decoded.reason };
    return validateSaveJson(decoded.text, currentVersion);
  });
}
function restorePrepareSaveJsonAsync(raw, currentVersion) {
  return decodeSaveEnvelopeText(raw).then(function (decoded) {
    if (!decoded.ok) return { ok: false, reason: decoded.reason };
    var prepared = restorePrepareSaveJson(decoded.text, currentVersion);
    // FB-104 — surface the bundle's profile side bags on the prepared envelope so the main
    // thread merges them after validation, the same as a plain-text import.
    if (prepared.ok && decoded.profile != null && prepared.env && typeof prepared.env === 'object') {
      prepared.env.profile = decoded.profile;
    }
    return prepared;
  });
}
var PREFLIGHT_MAX_DEPTH = 64;
var PREFLIGHT_MAX_NODES = 500000;
var PREFLIGHT_MAX_COLLECTION_ITEMS = 50000;
var PREFLIGHT_MAX_PERSISTENT_ENTITIES = 2048;
// Import-free twin of saveSystem's preflightSaveImport — identical limits, reasons, and order.
function preflightSaveImport(value) {
  const dataDescriptor = value && typeof value === 'object' ? Object.getOwnPropertyDescriptor(value, 'data') : null;
  if (dataDescriptor && !('value' in dataDescriptor)) return { ok: false, reason: 'physics_save_accessor' };
  const dataValue = dataDescriptor && dataDescriptor.value;
  const physicsDescriptor = dataValue && typeof dataValue === 'object' ? Object.getOwnPropertyDescriptor(dataValue, 'physics') : null;
  if (physicsDescriptor && !('value' in physicsDescriptor)) return { ok: false, reason: 'physics_save_accessor' };
  const nativeVerdict = validatePhysicsSavePayload(physicsDescriptor && physicsDescriptor.value);
  if (!nativeVerdict.ok) return nativeVerdict;

  var persistent = value && typeof value === 'object'
    && value.data && typeof value.data === 'object'
    && value.data.entities && typeof value.data.entities === 'object'
    ? value.data.entities.persistent
    : null;
  if (Array.isArray(persistent) && persistent.length > PREFLIGHT_MAX_PERSISTENT_ENTITIES) {
    return { ok: false, reason: 'import_persistent_entity_limit',
      limit: PREFLIGHT_MAX_PERSISTENT_ENTITIES, actual: persistent.length };
  }
  var active = new WeakSet();
  var stack = [{ value: value, depth: 0, exit: false }];
  var nodes = 0;
  while (stack.length) {
    var frame = stack.pop();
    var current = frame.value;
    if (frame.exit) {
      active.delete(current);
      continue;
    }
    if (frame.depth > PREFLIGHT_MAX_DEPTH) {
      return { ok: false, reason: 'import_depth_limit', limit: PREFLIGHT_MAX_DEPTH, actual: frame.depth };
    }
    nodes++;
    if (nodes > PREFLIGHT_MAX_NODES) {
      return { ok: false, reason: 'import_node_limit', limit: PREFLIGHT_MAX_NODES, actual: nodes };
    }
    if (current === null || typeof current !== 'object') continue;
    if (active.has(current)) {
      return { ok: false, reason: 'import_cycle', limit: PREFLIGHT_MAX_DEPTH, actual: frame.depth };
    }
    active.add(current);
    stack.push({ value: current, depth: frame.depth, exit: true });
    if (Array.isArray(current)) {
      if (current.length > PREFLIGHT_MAX_COLLECTION_ITEMS) {
        return { ok: false, reason: 'import_collection_limit',
          limit: PREFLIGHT_MAX_COLLECTION_ITEMS, actual: current.length };
      }
      for (var i = current.length - 1; i >= 0; i--) {
        stack.push({ value: current[i], depth: frame.depth + 1, exit: false });
      }
      continue;
    }
    var keys = Object.keys(current);
    if (keys.length > PREFLIGHT_MAX_COLLECTION_ITEMS) {
      return { ok: false, reason: 'import_collection_limit',
        limit: PREFLIGHT_MAX_COLLECTION_ITEMS, actual: keys.length };
    }
    for (var j = keys.length - 1; j >= 0; j--) {
      stack.push({ value: current[keys[j]], depth: frame.depth + 1, exit: false });
    }
  }
  return { ok: true, nodes: nodes };
}
function now() {
  // Synchronous worker-task elapsed time. Do not use process/thread CPU clocks here: on Windows
  // their scheduler-quantized readings hide ordinary sub-15 ms encodes as zero.
  return typeof performance !== 'undefined' ? performance.now() : Date.now();
}
// Import-free twin of the host-side cardEnvFromEnvelope: exactly the envelope fields the slot
// card builder reads, posted with the meta verdict so the index consult builds its card off
// this parse instead of re-parsing the blob on the main thread.
function cardEnvFromEnvelope(env) {
  var data = env && env.data;
  if (!env || typeof env !== 'object' || !data || typeof data !== 'object') return null;
  var player = data.player && typeof data.player === 'object' ? data.player : {};
  var ships = Array.isArray(player.ownedShips) ? player.ownedShips : [];
  var world = data.world && typeof data.world === 'object' ? data.world : {};
  var sectorId = typeof world.currentSectorId === 'string' ? world.currentSectorId : '';
  var sector = sectorId && world.sectors && typeof world.sectors === 'object'
    ? world.sectors[sectorId] : null;
  var liteSectors = {};
  if (sectorId && sector && typeof sector === 'object') {
    liteSectors[sectorId] = { name: sector.name, id: sector.id };
  }
  return {
    fmt: env.fmt,
    version: env.version,
    savedAt: env.savedAt,
    playtimeS: env.playtimeS,
    label: env.label,
    // Import-free twin of the read-side bound in slotStill.isSafeSlotThumbnail.
    thumbnail: (function (v) {
      if (typeof v !== 'string' || v.indexOf('data:image/') !== 0) return undefined;
      var comma = v.indexOf(',');
      if (comma < 0) return undefined;
      return Math.ceil((v.length - comma - 1) * 3 / 4) <= 24576 ? v : undefined;
    })(env.thumbnail),
    data: {
      player: {
        credits: player.credits,
        activeShipIndex: player.activeShipIndex,
        heat: player.heat,
        bounty: player.bounty,
        livingHull: player.livingHull,
        // Full ship records — the slot portrait reads fittings/livingHull off the active
        // ship, so a defId-only projection degrades the card (W140-G2). Still KB-scale.
        ownedShips: ships,
      },
      world: { currentSectorId: sectorId, sectors: liteSectors },
      meta: data.meta,
      missions: data.missions,
      story: data.story,
      nav: data.nav,
      aceMemory: data.aceMemory,
      factions: cardStandingFromFactions(data.factions),
    },
  };
}
// STANDING twin: only factions[id].rep + conflicts[pairKey].state ride the card.
function cardStandingFromFactions(saved) {
  if (!saved || typeof saved !== 'object' || Array.isArray(saved)) return undefined;
  var reps = function (bag) {
    var out = {};
    Object.keys(bag).forEach(function (id) {
      var rec = bag[id];
      if (rec && typeof rec === 'object' && rec.rep !== undefined) out[id] = { rep: rec.rep };
    });
    return out;
  };
  if (saved.factions && typeof saved.factions === 'object') {
    var conflicts = {};
    var bag = saved.conflicts && typeof saved.conflicts === 'object' ? saved.conflicts : {};
    Object.keys(bag).forEach(function (key) {
      var rec = bag[key];
      if (rec && typeof rec === 'object' && rec.state !== undefined) conflicts[key] = { state: rec.state };
    });
    return { factions: reps(saved.factions), conflicts: conflicts };
  }
  return saved.factions ? undefined : reps(saved);
}
// Portrait-data projection for the Save/Load screen's lazy fill — the heavy env.data
// fields nobody's card consumes (world tables, thumbnail) stay off postMessage.
function cardDataFromEnvelope(env) {
  var source = env && typeof env === 'object'
    ? (env.data && typeof env.data === 'object' && !Array.isArray(env.data) ? env.data : env)
    : null;
  if (!source || typeof source !== 'object') return null;
  if (!source.player && !source.missions && !source.story && !source.aceMemory) return null;
  return {
    player: source.player,
    story: source.story,
    missions: source.missions,
    aceMemory: source.aceMemory,
    meta: source.meta,
    factions: cardStandingFromFactions(source.factions),
  };
}
function peekCardDataJson(raw) {
  if (!raw || typeof raw !== 'string') return { ok: false, reason: 'no_save' };
  var env;
  try { env = JSON.parse(raw); } catch (error) {
    return { ok: false, reason: 'parse_failed' };
  }
  var cardData = cardDataFromEnvelope(env);
  return cardData ? { ok: true, cardData: cardData } : { ok: false, reason: 'bad_format' };
}
function peekCardDataJsonAsync(raw) {
  return decodeSaveEnvelopeText(raw).then(function (decoded) {
    return decoded.ok ? peekCardDataJson(decoded.text) : decoded;
  });
}
// IndexedDB blob store — the embedded twin of saveBlobStore.js's factory. The
// worker is the only realm that touches IndexedDB: blobs are transferable
// gzipped ArrayBuffers, put verifies by reading the bytes back, and the receipt
// (key/gen/bytes/checksum) is written last, after verification. A blob with no
// receipt is an orphan a crash left behind; reads require both records.
var __saveBlobDbPromise = null;
var SAVE_BLOB_DB_NAME = 'spaceface-save-blobs';
var SAVE_BLOB_MAX_BYTES = 12 * 1024 * 1024;
function saveBlobClassify(key) {
  if (typeof key !== 'string' || !key) return null;
  if (key === 'sf.recovery.index') return 'older';
  var slot = null;
  if (key.indexOf('sf.recovery.') === 0) slot = key.slice('sf.recovery.'.length);
  else if (key.indexOf('sf.save.') === 0) slot = key.slice('sf.save.'.length);
  else return null;
  if (!slot || slot.indexOf('deleted.') === 0) return null;
  if (slot === 'index' || slot === 'achievements' || slot === 'crucible_meta' || slot === 'crucible_resume') return null;
  if (slot === '__proto__' || slot === 'constructor' || slot === 'prototype') return null;
  if (!/^[A-Za-z0-9._-]+$/.test(slot)) return null;
  return key.indexOf('sf.recovery.') === 0 ? 'recovery' : 'primary';
}
function saveBlobFnv(bytes) {
  var hash = 0x811c9dc5;
  for (var i = 0; i < bytes.length; i++) {
    hash ^= bytes[i];
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}
function saveBlobRequestToPromise(request) {
  return new Promise(function (resolve, reject) {
    request.onsuccess = function () { resolve(request.result); };
    request.onerror = function () { reject(request.error || new Error('indexeddb_request_failed')); };
  });
}
function saveBlobTxToPromise(tx) {
  return new Promise(function (resolve, reject) {
    tx.oncomplete = function () { resolve(); };
    tx.onerror = function () { reject(tx.error || new Error('indexeddb_transaction_failed')); };
    tx.onabort = function () { reject(tx.error || new Error('indexeddb_transaction_aborted')); };
  });
}
function saveBlobOpen() {
  if (typeof indexedDB === 'undefined') return Promise.reject(new Error('idb_unavailable'));
  if (!__saveBlobDbPromise) {
    __saveBlobDbPromise = new Promise(function (resolve, reject) {
      var request = indexedDB.open(SAVE_BLOB_DB_NAME, 1);
      request.onupgradeneeded = function (event) {
        var db = event.target.result;
        if (!db.objectStoreNames.contains('blobs')) db.createObjectStore('blobs');
        if (!db.objectStoreNames.contains('receipts')) db.createObjectStore('receipts');
      };
      request.onsuccess = function () { resolve(request.result); };
      request.onerror = function () { __saveBlobDbPromise = null; reject(request.error || new Error('idb_open_failed')); };
    });
  }
  return __saveBlobDbPromise;
}
function saveBlobPut(payload) {
  var key = payload && payload.key;
  var gen = payload && payload.gen;
  var buffer = payload && payload.buffer;
  var gz = !!(payload && payload.gz);
  if (saveBlobClassify(key) === null || !Number.isSafeInteger(gen) || gen < 0
    || !buffer || typeof buffer.byteLength !== 'number') {
    return Promise.resolve({ ok: false, reason: 'bad_store_put' });
  }
  var bytes = new Uint8Array(buffer);
  if (bytes.byteLength > SAVE_BLOB_MAX_BYTES) return Promise.resolve({ ok: false, reason: 'import_too_large' });
  var checksum = saveBlobFnv(bytes);
  var blobBuffer = bytes.buffer;
  return saveBlobOpen().then(function (db) {
    var tx = db.transaction(['blobs'], 'readwrite');
    tx.objectStore('blobs').put({ key: key, buffer: blobBuffer, gz: gz }, key);
    return saveBlobTxToPromise(tx).then(function () { return db; });
  }).then(function (db) {
    var readTx = db.transaction(['blobs'], 'readonly');
    return saveBlobRequestToPromise(readTx.objectStore('blobs').get(key)).then(function (stored) {
      if (!stored || saveBlobFnv(new Uint8Array(stored.buffer)) !== checksum) {
        var cleanupTx = db.transaction(['blobs'], 'readwrite');
        cleanupTx.objectStore('blobs').delete(key);
        return saveBlobTxToPromise(cleanupTx).catch(function () {}).then(function () {
          return { ok: false, reason: 'verify_failed' };
        });
      }
      var receipt = { key: key, gen: gen, bytes: bytes.byteLength, checksum: checksum, gz: gz, verified: true };
      var receiptTx = db.transaction(['receipts'], 'readwrite');
      receiptTx.objectStore('receipts').put(receipt, key);
      return saveBlobTxToPromise(receiptTx).then(function () {
        return { ok: true, receipt: receipt };
      });
    });
  });
}
function saveBlobGet(key) {
  if (saveBlobClassify(key) === null) return Promise.resolve({ ok: false, reason: 'bad_store_key', key: key });
  return saveBlobOpen().then(function (db) {
    var tx = db.transaction(['blobs', 'receipts'], 'readonly');
    var blobPromise = saveBlobRequestToPromise(tx.objectStore('blobs').get(key));
    var receiptPromise = saveBlobRequestToPromise(tx.objectStore('receipts').get(key));
    return Promise.all([blobPromise, receiptPromise]).then(function (pair) {
      var blob = pair[0];
      var receipt = pair[1];
      if (!blob || !receipt) return { ok: false, reason: 'missing', key: key };
      if (saveBlobFnv(new Uint8Array(blob.buffer)) !== receipt.checksum) {
        return { ok: false, reason: 'verify_failed', key: key };
      }
      return { ok: true, key: key, buffer: blob.buffer, gz: !!blob.gz, receipt: receipt };
    });
  });
}
function saveBlobDelete(key) {
  if (saveBlobClassify(key) === null) return Promise.resolve({ ok: false, reason: 'bad_store_key', key: key });
  return saveBlobOpen().then(function (db) {
    var tx = db.transaction(['blobs', 'receipts'], 'readwrite');
    tx.objectStore('blobs').delete(key);
    tx.objectStore('receipts').delete(key);
    return saveBlobTxToPromise(tx).then(function () { return { ok: true, key: key, deleted: true }; });
  });
}
function saveBlobList() {
  return saveBlobOpen().then(function (db) {
    var tx = db.transaction(['receipts'], 'readonly');
    return saveBlobRequestToPromise(tx.objectStore('receipts').getAll()).then(function (receipts) {
      return {
        ok: true,
        receipts: (Array.isArray(receipts) ? receipts : []).filter(function (receipt) {
          return receipt && saveBlobClassify(receipt.key) !== null && Number.isSafeInteger(receipt.gen);
        }),
      };
    });
  });
}
var createGenerationOperations = ${createGenerationOperations.toString()};
var generationStore = createGenerationOperations(saveBlobOpen, function (slot) {
  return typeof slot === 'string' && !!slot && slot !== 'index'
    && slot !== '__proto__' && slot !== 'constructor' && slot !== 'prototype'
    && slot !== 'achievements' && slot !== 'crucible_meta' && slot !== 'crucible_resume';
}, SAVE_BLOB_MAX_BYTES);
self.addEventListener('message', function (event) {
  const request = event.data || {};
  try {
    self.__saveEncodeSessions = self.__saveEncodeSessions || new Map();
    self.__saveValidationSessions = self.__saveValidationSessions || new Map();
    // Same orphan bound as the module sessions — a begin without finish must not pin
    // its assembled payload in the worker forever (W138 F5).
    if (!self.__capWorkerSessions) {
      self.__capWorkerSessions = function (map) {
        while (map.size >= 4) map.delete(map.keys().next().value);
      };
    }
    if (request.type === 'validate_begin') {
      self.__capWorkerSessions(self.__saveValidationSessions);
      self.__saveValidationSessions.set(request.id, {
        currentVersion: request.payload && request.payload.currentVersion,
        chunks: [],
      });
      return;
    }
    if (request.type === 'validate_part') {
      const session = self.__saveValidationSessions.get(request.id);
      if (!session) throw new Error('missing_validate_session');
      session.chunks.push(String(request.payload && request.payload.chunk || ''));
      return;
    }
    if (request.type === 'validate_finish') {
      const session = self.__saveValidationSessions.get(request.id);
      self.__saveValidationSessions.delete(request.id);
      if (!session) throw new Error('missing_validate_session');
      const started = now();
      validateSaveJsonAsync(session.chunks.join(''), session.currentVersion).then(function (result) {
        self.postMessage({
          id: request.id,
          type: 'validated',
          result: result,
          workerCpuMs: now() - started,
        });
      });
      return;
    }
    if (request.type === 'encode_begin') {
      self.__capWorkerSessions(self.__saveEncodeSessions);
      self.__saveEncodeSessions.set(request.id, { descriptor: request.payload && request.payload.descriptor || {}, data: {} });
      return;
    }
    if (request.type === 'encode_part') {
      const session = self.__saveEncodeSessions.get(request.id);
      if (!session) throw new Error('missing_encode_session');
      session.data[request.payload && request.payload.key] = request.payload && request.payload.value;
      return;
    }
    if (request.type === 'encode_finish') {
      const session = self.__saveEncodeSessions.get(request.id);
      self.__saveEncodeSessions.delete(request.id);
      if (!session) throw new Error('missing_encode_session');
      const started = now();
      encodeSavePayloadFinal(session).then(function (encoded) {
        self.postMessage(Object.assign({ id: request.id, type: 'encoded' }, encoded, {
          workerCpuMs: now() - started,
        }));
      });
      return;
    }
    if (request.type === 'peek_card_data') {
      var startedPeek = now();
      var postPeek = function (peekResult) {
        self.postMessage({
          id: request.id,
          type: 'peeked_card_data',
          result: peekResult,
          workerCpuMs: now() - startedPeek,
        });
      };
      peekCardDataJsonAsync(request.payload && request.payload.raw).then(postPeek, function () {
        postPeek({ ok: false, reason: 'parse_failed' });
      });
      return;
    }
    if (request.type === 'restore_prepare' || request.type === 'restore_prepare_meta') {
      var startedPrepare = now();
      restorePrepareSaveJsonAsync(
        request.payload && request.payload.raw,
        request.payload && request.payload.currentVersion,
      ).then(function (prepared) {
        var result = prepared;
        // Meta lane: verdict only — the multi-MB envelope clone must not cross postMessage for a
        // slot nobody will load. The ~1 KB cardEnv projection still crosses so the consult
        // builds the display card without re-parsing the blob on the main thread.
        if (request.type === 'restore_prepare_meta'
            && prepared && typeof prepared === 'object' && prepared.env !== undefined) {
          var meta = {};
          for (var mk in prepared) {
            if (mk !== 'env') meta[mk] = prepared[mk];
          }
          var cardEnv = cardEnvFromEnvelope(prepared.env);
          result = cardEnv ? Object.assign(meta, { cardEnv: cardEnv }) : meta;
        }
        self.postMessage({
          id: request.id,
          type: 'restored_prepare',
          result: result,
          workerCpuMs: now() - startedPrepare,
        });
      }, function () {
        self.postMessage({
          id: request.id,
          type: 'restored_prepare',
          result: { ok: false, reason: 'load_failed' },
          workerCpuMs: now() - startedPrepare,
        });
      });
      return;
    }
    if (request.type === 'rotate' || request.type === 'loadByPointer') {
      var generationPayload = request.payload || {};
      var generationWork = request.type === 'rotate'
        ? generationStore.rotateGeneration(generationPayload.slot, generationPayload.bytes, generationPayload.prevGeneration)
        : generationStore.loadGeneration(generationPayload.slot, generationPayload);
      generationWork.then(function (result) {
        var message = Object.assign({ id: request.id, type: request.type }, result);
        self.postMessage(message, message.buffer ? [message.buffer] : []);
      });
      return;
    }
    if (request.type === 'store_put' || request.type === 'store_get'
      || request.type === 'store_delete' || request.type === 'store_list') {
      var startedStore = now();
      var storePayload = request.payload || {};
      var postStore = function (message) {
        message.workerCpuMs = now() - startedStore;
        try {
          self.postMessage(message, message.buffer ? [message.buffer] : []);
        } catch (error) {
          self.postMessage(message);
        }
      };
      var storeWork = null;
      if (request.type === 'store_put') {
        storeWork = saveBlobPut(storePayload).then(function (result) {
          postStore(result.ok
            ? { id: request.id, type: 'stored', receipt: result.receipt }
            : { id: request.id, type: 'error', reason: result.reason || 'store_put_failed' });
        }, function () {
          postStore({ id: request.id, type: 'error', reason: 'store_put_failed' });
        });
      } else if (request.type === 'store_get') {
        storeWork = saveBlobGet(storePayload.key).then(function (result) {
          postStore(result.ok
            ? { id: request.id, type: 'blob', ok: true, key: result.key, buffer: result.buffer, gz: result.gz, receipt: result.receipt }
            : { id: request.id, type: 'blob', ok: false, key: storePayload.key, reason: result.reason || 'missing' });
        }, function () {
          postStore({ id: request.id, type: 'blob', ok: false, key: storePayload.key, reason: 'store_get_failed' });
        });
      } else if (request.type === 'store_delete') {
        storeWork = saveBlobDelete(storePayload.key).then(function (result) {
          postStore({ id: request.id, type: 'stored_delete', key: storePayload.key, deleted: !!result.ok });
        }, function () {
          postStore({ id: request.id, type: 'error', reason: 'store_delete_failed' });
        });
      } else {
        storeWork = saveBlobList().then(function (result) {
          postStore({ id: request.id, type: 'blob_list', receipts: result.receipts });
        }, function () {
          postStore({ id: request.id, type: 'error', reason: 'store_list_failed' });
        });
      }
      void storeWork;
      return;
    }
    const started = now();
    if (request.type === 'encode') {
      encodeSavePayloadFinal(request.payload).then(function (encoded) {
        self.postMessage(Object.assign({ id: request.id, type: 'encoded' }, encoded, {
          workerCpuMs: now() - started,
        }));
      });
      return;
    }
    if (request.type === 'validate') {
      validateSaveJsonAsync(request.payload && request.payload.raw, request.payload && request.payload.currentVersion).then(function (result) {
        self.postMessage({
          id: request.id,
          type: 'validated',
          result: result,
          workerCpuMs: now() - started,
        });
      });
      return;
    }
    self.postMessage({ id: request.id, type: 'error', reason: 'unknown_request' });
  } catch (error) {
    self.postMessage({ id: request.id, type: 'error', reason: 'worker_failed' });
  }
});`;

if (typeof WorkerGlobalScope !== 'undefined'
  && typeof self !== 'undefined'
  && self instanceof WorkerGlobalScope) {
  self.addEventListener('message', (event) => {
    try {
      Promise.resolve(handleSaveWorkerRequestAsync(event.data)).then((response) => {
        if (response) self.postMessage(response);
      }).catch(() => {
        self.postMessage({ id: event.data && event.data.id, type: 'error', reason: 'worker_failed' });
      });
    }
    catch (error) {
      self.postMessage({ id: event.data && event.data.id, type: 'error', reason: 'worker_failed' });
    }
  });
}
