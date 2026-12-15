import { validatePhysicsSavePayload } from './physicsSaveValidation.js';
import { fnv1a } from './checksum.js';
import { adventureSaveIssue } from './saveSlotIdentity.js';
import { isSafeSlotThumbnail } from './slotStill.js';
import { createSaveBlobStore } from './saveBlobStore.js';
import { CURRENT_VERSION } from '../data/saveVersion.js';

const encodeSessions = new Map();
const validationSessions = new Map();

export function discardSaveAssembly(id) {
  encodeSessions.delete(id);
  validationSessions.delete(id);
}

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
export function saveImportByteLength(value) {
  if (typeof value !== 'string') return Infinity;
  // UTF-16 units encode to 1-3 UTF-8 bytes (a surrogate pair spends two units on four), so
  // length <= bytes <= 3*length always: length over the cap fails and 3*length inside it
  // passes — the per-unit walk is only decisive inside the cap band.
  if (value.length > SAVE_IMPORT_MAX_BYTES) return SAVE_IMPORT_MAX_BYTES + 1;
  if (value.length * 3 <= SAVE_IMPORT_MAX_BYTES) return value.length;
  let bytes = 0;
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    if (code <= 0x7f) bytes += 1;
    else if (code <= 0x7ff) bytes += 2;
    else if (code >= 0xd800 && code <= 0xdbff
      && i + 1 < value.length
      && value.charCodeAt(i + 1) >= 0xdc00 && value.charCodeAt(i + 1) <= 0xdfff) {
      bytes += 4;
      i++;
    } else bytes += 3;
    // Callers only need to know whether the import crossed the configured ceiling. Returning a
    // lower-bound sentinel avoids allocating a second buffer for a hostile multi-gigabyte string.
    if (bytes > SAVE_IMPORT_MAX_BYTES) return SAVE_IMPORT_MAX_BYTES + 1;
  }
  return bytes;
}

// The checksum and envelope must use the exact same bytes. Only metadata is
// encoded here, in ordinary JSON property order (card stamps may follow data).
export function stringifySaveEnvelope(envelope, dataJson) {
  const fields = [];
  for (const key of Object.keys(envelope)) {
    const value = key === 'data' && dataJson !== undefined ? dataJson : JSON.stringify(envelope[key]);
    if (value !== undefined) fields.push(JSON.stringify(key) + ':' + value);
  }
  return '{' + fields.join(',') + '}';
}

export function encodeSavePayload({ descriptor, data } = {}) {
  const dataJson = JSON.stringify(data);
  const checksum = fnv1a(dataJson);
  const envelope = { ...(descriptor || {}), checksum, data };
  return { json: stringifySaveEnvelope(envelope, dataJson), checksum };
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
export async function gzipEnvelopeJson(json, env = JSON.parse(json)) {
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

export function readSaveVersion(version, currentVersion = CURRENT_VERSION) {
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
  const reason = adventureSaveIssue(envelope);
  if (reason) return { ok: false, reason };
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
  const envelope = { ...descriptor, checksum: null, data };
  const preflight = preflightSaveImport(envelope);
  if (!preflight.ok) return { ok: false, reason: preflight.reason, limit: preflight.limit, actual: preflight.actual };
  const encoded = encodeSavePayload({ descriptor, data });
  envelope.checksum = encoded.checksum;
  const bytes = saveImportByteLength(encoded.json);
  if (bytes > SAVE_WRITE_MAX_BYTES) {
    return { ok: false, reason: 'save_size_limit', limit: SAVE_WRITE_MAX_BYTES, actual: bytes };
  }
  if (saveGzipAvailable()) {
    try {
      return { ok: true, json: await gzipEnvelopeJson(encoded.json, envelope), checksum: encoded.checksum, gz: true };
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
  const reason = adventureSaveIssue(envelope);
  if (reason) return { ok: false, reason };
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

// One import and write bound for the host, the worker and the fallback.
export const SAVE_IMPORT_MAX_BYTES = SAVE_WRITE_MAX_BYTES;
export const SAVE_IMPORT_MAX_DEPTH = 64;
// Market data for all 35 authored stations is about 206k nodes / 1.33 MiB by itself. A full
// sector snapshot with physics is about 249k nodes / 2.93 MiB. Keep bounded headroom for player
// progress; bytes, depth, collection and persistent-entity limits remain independent.
export const SAVE_IMPORT_MAX_NODES = 500_000;
export const SAVE_IMPORT_MAX_COLLECTION_ITEMS = 50_000;
export const SAVE_IMPORT_MAX_PERSISTENT_ENTITIES = 2_048;
export const SAVE_IMPORT_LIMITS = Object.freeze({
  maxBytes: SAVE_IMPORT_MAX_BYTES,
  maxDepth: SAVE_IMPORT_MAX_DEPTH,
  maxNodes: SAVE_IMPORT_MAX_NODES,
  maxCollectionItems: SAVE_IMPORT_MAX_COLLECTION_ITEMS,
  maxPersistentEntities: SAVE_IMPORT_MAX_PERSISTENT_ENTITIES,
});

export function importLimitFailure(reason, limit, actual) {
  return { ok: false, reason, limit, actual };
}

/**
 * Bound the object graph before checksum work, migrations, or clonePlain recursion. JSON.parse
 * creates acyclic data, but loadEnvelope() also accepts an already-parsed envelope, so active
 * ancestry is tracked to reject a cycle rather than letting the clone recurse forever.
 */
export function preflightSaveImport(value, options = SAVE_IMPORT_LIMITS) {
  const dataDescriptor = value && typeof value === 'object' ? Object.getOwnPropertyDescriptor(value, 'data') : null;
  if (dataDescriptor && !('value' in dataDescriptor)) return { ok: false, reason: 'physics_save_accessor' };
  const dataValue = dataDescriptor && dataDescriptor.value;
  const physicsDescriptor = dataValue && typeof dataValue === 'object' ? Object.getOwnPropertyDescriptor(dataValue, 'physics') : null;
  if (physicsDescriptor && !('value' in physicsDescriptor)) return { ok: false, reason: 'physics_save_accessor' };
  const nativeVerdict = validatePhysicsSavePayload(physicsDescriptor && physicsDescriptor.value);
  if (!nativeVerdict.ok) return nativeVerdict;

  const source = options && typeof options === 'object' ? options : SAVE_IMPORT_LIMITS;
  const maxDepth = Number.isSafeInteger(source.maxDepth) && source.maxDepth >= 0
    ? source.maxDepth : SAVE_IMPORT_MAX_DEPTH;
  const maxNodes = Number.isSafeInteger(source.maxNodes) && source.maxNodes >= 1
    ? source.maxNodes : SAVE_IMPORT_MAX_NODES;
  const maxCollectionItems = Number.isSafeInteger(source.maxCollectionItems)
    && source.maxCollectionItems >= 0
    ? source.maxCollectionItems : SAVE_IMPORT_MAX_COLLECTION_ITEMS;
  const maxPersistentEntities = Number.isSafeInteger(source.maxPersistentEntities)
    && source.maxPersistentEntities >= 0
    ? source.maxPersistentEntities : SAVE_IMPORT_MAX_PERSISTENT_ENTITIES;

  const persistent = value && typeof value === 'object'
    && value.data && typeof value.data === 'object'
    && value.data.entities && typeof value.data.entities === 'object'
    ? value.data.entities.persistent
    : null;
  if (Array.isArray(persistent) && persistent.length > maxPersistentEntities) {
    return importLimitFailure('import_persistent_entity_limit', maxPersistentEntities, persistent.length);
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
    if (frame.depth > maxDepth) return importLimitFailure('import_depth_limit', maxDepth, frame.depth);
    nodes++;
    if (nodes > maxNodes) return importLimitFailure('import_node_limit', maxNodes, nodes);
    if (current === null || typeof current !== 'object') continue;
    if (active.has(current)) return importLimitFailure('import_cycle', maxDepth, frame.depth);
    active.add(current);
    stack.push({ value: current, depth: frame.depth, exit: true });

    if (Array.isArray(current)) {
      if (current.length > maxCollectionItems) {
        return importLimitFailure('import_collection_limit', maxCollectionItems, current.length);
      }
      for (let i = current.length - 1; i >= 0; i--) {
        stack.push({ value: current[i], depth: frame.depth + 1, exit: false });
      }
      continue;
    }

    const keys = Object.keys(current);
    if (keys.length > maxCollectionItems) {
      return importLimitFailure('import_collection_limit', maxCollectionItems, keys.length);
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
  if (request.type === 'restore_prepare' || request.type === 'restore_prepare_meta') {
    const started = workerNow();
    const done = (result) => {
      // The slot index needs only the portrait and verdict, never a second world graph.
      if (request.type === 'restore_prepare_meta' && result?.env) {
        const { env, ...meta } = result;
        const cardEnv = cardEnvFromEnvelope(env);
        result = cardEnv ? { ...meta, cardEnv } : meta;
      }
      return { id: request.id, type: 'restored_prepare', result, workerCpuMs: workerNow() - started };
    };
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
  if (request.type === 'encode_player_begin') {
    const session = encodeSessions.get(request.id);
    if (!session) return { id: request.id, type: 'error', reason: 'missing_encode_session' };
    const payload = request.payload || {};
    const ownedShipsLength = Number.isSafeInteger(payload.ownedShipsLength)
      ? Math.max(0, payload.ownedShipsLength) : 0;
    const moduleInventoryLength = Number.isSafeInteger(payload.moduleInventoryLength)
      ? Math.max(0, payload.moduleInventoryLength) : 0;
    const base = payload.base || {};
    const order = Array.isArray(payload.order) ? payload.order : null;
    const player = {};
    if (order) {
      // Rebuild in the serialized record's own key order — the sync lane keeps the two
      // collections at their in-place positions, so end-of-record assembly here would
      // fork the bytes (and the checksum) between encode lanes for identical state.
      for (let index = 0; index < order.length; index++) {
        const key = order[index];
        if (key === 'ownedShips') player.ownedShips = new Array(ownedShipsLength);
        else if (key === 'moduleInventory') player.moduleInventory = new Array(moduleInventoryLength);
        else if (Object.prototype.hasOwnProperty.call(base, key)) player[key] = base[key];
      }
      for (const key in base) {
        if (!Object.prototype.hasOwnProperty.call(player, key)) player[key] = base[key];
      }
    } else {
      Object.assign(player, base);
    }
    if (!Object.prototype.hasOwnProperty.call(player, 'ownedShips')) {
      player.ownedShips = new Array(ownedShipsLength);
    }
    if (!Object.prototype.hasOwnProperty.call(player, 'moduleInventory')) {
      player.moduleInventory = new Array(moduleInventoryLength);
    }
    session.data.player = player;
    return null;
  }
  if (request.type === 'encode_player_part') {
    const session = encodeSessions.get(request.id);
    if (!session || !session.data.player) return { id: request.id, type: 'error', reason: 'missing_player_encode_session' };
    const payload = request.payload || {};
    if (payload.collection !== 'ownedShips' && payload.collection !== 'moduleInventory') {
      return { id: request.id, type: 'error', reason: 'invalid_player_collection' };
    }
    const target = session.data.player[payload.collection];
    const start = Number.isSafeInteger(payload.start) ? Math.max(0, payload.start) : 0;
    const items = Array.isArray(payload.items) ? payload.items : [];
    for (let index = 0; index < items.length && start + index < target.length; index++) {
      target[start + index] = items[index];
    }
    return null;
  }
  if (request.type === 'encode_bag_begin') {
    const session = encodeSessions.get(request.id);
    if (!session) return { id: request.id, type: 'error', reason: 'missing_encode_session' };
    const payload = request.payload || {};
    const length = Number.isSafeInteger(payload.length) ? Math.max(0, payload.length) : 0;
    session.data[payload.key] = payload.kind === 'object' ? {} : new Array(length);
    return null;
  }
  if (request.type === 'encode_bag_part') {
    const session = encodeSessions.get(request.id);
    if (!session) return { id: request.id, type: 'error', reason: 'missing_encode_session' };
    const payload = request.payload || {};
    const target = session.data[payload.key];
    const items = Array.isArray(payload.items) ? payload.items : [];
    if (Array.isArray(target)) {
      const start = Number.isSafeInteger(payload.start) ? Math.max(0, payload.start) : 0;
      for (let index = 0; index < items.length && start + index < target.length; index++) {
        target[start + index] = items[index];
      }
    } else if (target && typeof target === 'object') {
      for (let index = 0; index < items.length; index++) {
        const pair = items[index];
        // Serialized payloads are JSON-safe by contract, but a dropped unsafe key on a
        // corrupted capture must not become a prototype write on the bag object.
        if (Array.isArray(pair)
            && pair[0] !== '__proto__' && pair[0] !== 'constructor' && pair[0] !== 'prototype') {
          target[pair[0]] = pair[1];
        }
      }
    }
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
  if (request.type === 'rotate' || request.type === 'loadByPointer' || request.type === 'deleteGenerations') {
    if (!asyncFinal) return { id: request.id, type: 'error', reason: 'store_async_only' };
    const store = moduleBlobStore();
    const p = request.payload || {};
    if (!store) return Promise.resolve({ id: request.id, type: request.type, ok: false, reason: 'idb_unavailable' });
    let work;
    if (request.type === 'rotate') {
      // Encoded autosaves already carry gzip when supported. Encode their exact
      // envelope bytes here, with no compression or SHA work in the display realm.
      const bytes = typeof p.raw === 'string' ? new TextEncoder().encode(p.raw).buffer : p.bytes;
      work = store.rotateGeneration(p.slot, bytes, p.prevGeneration);
    } else if (request.type === 'deleteGenerations') {
      work = store.deleteGenerations(p.slot, p.generation);
    } else work = store.loadGeneration(p.slot, p);
    return work.then((result) => ({ id: request.id, type: request.type, ...result }));
  }
  if (request.type === 'store_put' || request.type === 'store_get'
    || request.type === 'store_delete' || request.type === 'store_list') {
    // IndexedDB blob store:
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
      const deletion = Array.isArray(payload.keys)
        ? store.deleteBlobs(payload.keys, payload.allAdventure === true)
        : store.delete(payload.key);
      return deletion
        .then((r) => done({ type: 'stored_delete', key: payload.key, deleted: !!r.ok }),
          () => done({ type: 'error', reason: 'store_delete_failed' }));
    }
    return store.list()
      .then((r) => done({ type: 'blob_list', receipts: r.receipts || [] }),
        () => done({ type: 'error', reason: 'store_list_failed' }));
  }
  return { id: request.id, type: 'error', reason: 'unknown_request' };
}

// Worker store singleton, keyed to the realm's current indexedDB factory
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
    slot: env.slot,
    summary: env.summary,
    version: env.version,
    savedAt: env.savedAt,
    playtimeS: env.playtimeS,
    label: env.label,
    // Read-side bound: thumbnail sits beside checksum — a crafted envelope must not make the
    // slot card fetch a remote URL or decode an unbounded still.
    thumbnail: isSafeSlotThumbnail(env.thumbnail) ? env.thumbnail : undefined,
    data: {
      ...cardDataFromEnvelope(env),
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
      nav: data.nav,
    },
  };
}
