import { openGzipReader } from './store/sfsCodec.js';
import { validatePhysicsSavePayload } from './physicsSaveValidation.js';
import { fnv1a } from './checksum.js';
import { adventureSaveIssue } from './saveSlotIdentity.js';
import { OLDEST_SUPPORTED_SAVE_VERSION } from './saveVersionWindow.js';
import { isSafeSlotThumbnail } from './slotCardFields.js';
import { CURRENT_VERSION } from '../data/saveVersion.js';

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

// The snapshot's one serialization: JSON.stringify(data) plus its fnv1a checksum, factored
// out of encodeSavePayload so a multi-envelope writer (autosave retry comparisons plus the
// final write) renders every envelope from this pair instead of re-stringifying the data
// tree per candidate. Callers keep the pair per request — never a cross-request cache.
export function prepareSaveData(data) {
  const dataJson = JSON.stringify(data);
  return { data, dataJson, checksum: fnv1a(dataJson) };
}

// The envelope JSON is prefix + dataJson + suffix for every key order:
// fields before `data` join into the prefix, fields after it into the suffix,
// with the same undefined-skipping as stringifySaveEnvelope. Returning the
// partition lets a writer compare or assemble envelope bytes without
// re-joining (materializing) the multi-MB dataJson per candidate.
export function preparedEnvelopeParts(descriptor, prepared) {
  const envelope = { ...(descriptor || {}), checksum: prepared.checksum, data: prepared.data };
  const before = [];
  const after = [];
  let seenData = false;
  for (const key of Object.keys(envelope)) {
    if (key === 'data') { seenData = true; continue; }
    const value = JSON.stringify(envelope[key]);
    if (value !== undefined) (seenData ? after : before).push(JSON.stringify(key) + ':' + value);
  }
  return {
    prefix: '{' + before.join(',') + (before.length ? ',' : '') + '"data":',
    suffix: (after.length ? ',' + after.join(',') : '') + '}',
    checksum: prepared.checksum,
  };
}

export function encodePreparedSavePayload(descriptor, prepared) {
  if (typeof prepared?.dataJson !== 'string') {
    const envelope = { ...(descriptor || {}), checksum: prepared?.checksum, data: prepared?.data };
    return { json: stringifySaveEnvelope(envelope, prepared?.dataJson), checksum: prepared?.checksum };
  }
  const parts = preparedEnvelopeParts(descriptor, prepared);
  return { json: parts.prefix + prepared.dataJson + parts.suffix, checksum: parts.checksum };
}

export function encodeSavePayload({ descriptor, data } = {}) {
  return encodePreparedSavePayload(descriptor, prepareSaveData(data));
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
  const reader = openGzipReader(bytes);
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
  if (ver < OLDEST_SUPPORTED_SAVE_VERSION) return { ok: false, reason: 'older_version' };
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

// The writer thread's requests other than file I/O. Gzip-aware and bounded.
export async function handleSaveWorkerRequestAsync(message) {
  const { id, type, payload } = message || {};
  const started = workerNow();
  const reply = (replyType, body) => ({ id, type: replyType, ...body, workerCpuMs: workerNow() - started });
  if (type === 'restore_prepare' || type === 'restore_prepare_meta') {
    let result;
    try { result = await restorePrepareSaveJsonAsync(payload?.raw, payload?.currentVersion); }
    catch { result = { ok: false, reason: 'load_failed' }; }
    // The slot index needs only the portrait and verdict, never a second world graph.
    if (type === 'restore_prepare_meta' && result?.env) {
      const { env, ...meta } = result;
      const cardEnv = cardEnvFromEnvelope(env);
      result = cardEnv ? { ...meta, cardEnv } : meta;
    }
    return reply('restored_prepare', { result });
  }
  if (type === 'peek_card_data') {
    let result;
    try { result = await peekCardDataJsonAsync(payload?.raw); }
    catch { result = { ok: false, reason: 'parse_failed' }; }
    return reply('peeked_card_data', { result });
  }
  if (type === 'encode') return reply('encoded', await encodeSavePayloadFinal(payload));
  if (type === 'validate') {
    return reply('validated', { result: await validateSaveJsonAsync(payload?.raw, payload?.currentVersion) });
  }
  return { id, type: 'error', reason: 'unknown_request' };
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
