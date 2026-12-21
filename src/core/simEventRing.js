// The sim event ring: one producer (the sim worker), one consumer (the main thread), and the
// producer never waits.
//
// TARGET.md sections 3-4 (Track A, step A2). The render table (renderTable.js, A1) carries poses,
// which are latest-wins. Events are not: every spawn, kill, impact and bus event must arrive once, in
// the order the simulation emitted it. This ring carries them without any acknowledgement protocol.
// The read index in the shared header is the only thing the consumer gives back, and the producer
// reads it only to know how much room is free. When room is short the producer does not wait: it
// appends the record to a private spill buffer that the worker posts once at the end of the step on
// its ordered message channel. Every record carries a sequence number; the consumer takes the ring
// head or the spill head, whichever holds exactly the next number, so order is never lost and a slow
// consumer never stalls the simulation (the owner's freeze bug was an ACK window that did).
//
// This module never touches the DOM or Three.js and imports nothing; both realms load it. It uses
// no wall time and no Math.random.
//
// Layout (one SharedArrayBuffer, or a plain ArrayBuffer for an in-page sim):
//   Int32 header (HEADER_INTS cells, see H_* below). The brief's four cells come first:
//     [writeIdx, readIdx, writeSeq, readSeq, magic, version, capacity, epoch, epochStartSeq,
//      producers, spilledRecords, encodeFailures, consumerEpoch, tornReads, reserved, reserved]
//   writeIdx / readIdx are monotonic u32 byte counters (wrap mod 2^32); capacity is a power of two,
//   so used = (writeIdx - readIdx) >>> 0 and position = counter & (capacity - 1). No full/empty
//   ambiguity.
//   Then `capacity` data bytes holding records, every record 8-byte aligned and contiguous: a record
//   that does not fit before the end is preceded by a PAD record filling the tail, and starts at 0.
//
// Record (little endian):
//   [0]  u32 length    whole record in bytes, multiple of 8, >= RECORD_HEADER_BYTES
//   [4]  u32 kind      EVENT_KIND
//   [8]  u32 seq       emission order, wraps mod 2^32
//   [12] u32 epoch     producer epoch (bumped when a new producer binds a used ring)
//   [16] f64 tick      sim tick the record belongs to
//   [24] u32 payloadBytes
//   [28] u32 reserved
//   [32] payload       see encodePayload
//   A PAD record is just [length, KIND_PAD] and is skipped.
//
// Payload: hot kinds (SPAWN, DESTROY, VITALS, IMPACT, DAMAGE, KILL, COMMAND_APPLIED) have a fixed
// field list (HOT_SCHEMA). Each listed field is binary: one tag byte (absent, null, undefined,
// false, true, f64, string, {x,z}, {x,y,z}) then its value, so ids stay full f64 safe integers, a
// hole stays a hole (the physics:impact receipt relies on that), and NaN / -0 survive. Keys outside
// the list, or listed keys whose value is some other shape (an object, an array), travel in a JSON
// tail. BUS_EVENT records carry the event type string and the whole payload as the JSON tail.
// JSON tail limits are JSON's: undefined-valued keys are dropped and non-finite numbers become null.
//
// Strings go through private, non-shared scratch buffers in both directions: browsers have refused
// SharedArrayBuffer-backed views in TextDecoder.decode (Node accepts them, so tests would not see
// it) and likewise refuse TextEncoder.encodeInto into a shared destination. A hot record that fits
// the contiguous free span at the producer cursor (writeIdx) is encoded there once, in place, and
// published by advancing that cursor; its string and JSON-tail bytes are encoded into the
// producer's private scratch and copied span-wise into the ring. Every other record (bus kinds, a
// record that wraps, exceeds the large-record bound, or fails to encode) keeps the scratch-writer
// path: encoded once into scratch, then placed by the ring copy or the spill fallback. A record
// already known to spill (no ring header, or a sticky spill already open) encodes directly at the
// spill cursor, with no copy. All paths run the same encodeRecord over the same bytes, so ring and
// spill records decode byte-identically.
//
// Epochs: a producer that binds a ring someone already produced into bumps the epoch and records the
// sequence its numbering starts from. When the consumer is waiting for a record the dead producer
// never posted (its spill died with it), it gives up on the old epoch, counts the skipped records,
// and continues from the new epoch's start. Spills are stamped with their epoch; stale ones drop.

export const SIM_EVENT_RING_MAGIC = 0x53455231; // 'SER1'
export const SIM_EVENT_RING_VERSION = 1;
export const SIM_EVENT_RING_DEFAULT_BYTES = 4 * 1024 * 1024;
export const SIM_EVENT_RING_MIN_BYTES = 256;
// Includes both ring records and in-flight transfer spills. Reserve the
// entire last turn on the ordered port before reporting exhaustion.
export const MAX_UNREAD_EVENT_RECORDS = 65536;
export const EVENT_READ_INTERVAL = 1024;
export const RECORD_HEADER_BYTES = 32;
/** A record larger than capacity / LARGE_RECORD_FRACTION goes to the spill even when it would fit. */
export const LARGE_RECORD_FRACTION = 4;

export const EVENT_KIND = Object.freeze({
  PAD: 0,
  SPAWN: 1,
  DESTROY: 2,
  VITALS: 3,
  IMPACT: 4,
  DAMAGE: 5,
  KILL: 6,
  COMMAND_APPLIED: 7,
  BUS_EVENT: 8,
  ENCODE_FAILED: 9,
});

/**
 * Hot-kind field lists. Order is part of the wire format (bump SIM_EVENT_RING_VERSION when changed).
 * Fields are taken from the emit sites: entityInfoBlock (laneSimulationService.js), the physics
 * impact receipt (_impactPayload), combat:damage (damage.js), entity:killed (combat.js, damage.js,
 * kernel.js) and what killFactKey (simLaneMain.js) needs for the kill claim (id, occupantGeneration,
 * simTime) plus an explicit claimId.
 */
export const HOT_SCHEMA = Object.freeze({
  [EVENT_KIND.SPAWN]: Object.freeze([
    'v', 'entityId', 'occupantGeneration', 'type', 'alive', 'team', 'factionId',
    'x', 'y', 'z', 'vx', 'vz', 'rot', 'radius',
    'callsign', 'name', 'trafficRole', 'role', 'presentationTier', 'sectorId',
    'isPlayer', 'visualRevision', 'farResident', 'fieldResident', 'dressingResident',
    'dressingSourceIdentity', 'promotedFieldRock', 'noMesh', 'fixedBody', 'bodyMassT',
  ]),
  [EVENT_KIND.DESTROY]: Object.freeze([
    'id', 'entityId', 'occupantGeneration', 'type', 'pos', 'radius', 'factionId', 'reason', 'simTime',
  ]),
  [EVENT_KIND.VITALS]: Object.freeze([
    'entityId', 'occupantGeneration', 'hull', 'hullMax', 'shield', 'shieldMax', 'alive',
  ]),
  [EVENT_KIND.IMPACT]: Object.freeze([
    'consequenceKernelVersion', 'backend', 'tick', 'aId', 'bId', 'pairKey', 'dp', 'trauma', 'impulse',
    'playerInvolved', 'playerCaused', 'playerDeltaV', 'causalActorId', 'pos', 'normal',
  ]),
  [EVENT_KIND.DAMAGE]: Object.freeze([
    'attackerId', 'targetId', 'amount', 'shieldDamage', 'armorDamage', 'hullDamage', 'subsystemDamage',
    'before', 'after', 'shieldHit', 'armorHit', 'hullHit', 'dominantLayer', 'brokeShield',
    'shieldAbsorbed', 'isPlayer', 'pos', 'approach', 'normal', 'factionId', 'factionLawful',
    'targetHostileToPlayer', 'subsystemId', 'weaponId', 'targetGeneration', 'tick', 'impactorId',
    'impactorGeneration', 'simTime',
  ]),
  [EVENT_KIND.KILL]: Object.freeze([
    'id', 'killerId', 'killerTeam', 'type', 'pos', 'factionId', 'factionLawful', 'bountyCr',
    'victimClass', 'impactorId', 'occupantGeneration', 'simTime', 'claimId',
  ]),
  [EVENT_KIND.COMMAND_APPLIED]: Object.freeze([
    'sequence', 'tick', 'lifecycleGeneration',
  ]),
});

/** Bus events that ride a hot kind. writeEvent routes them; the decoded record gets the type back. */
export const HOT_KIND_FOR_EVENT = Object.freeze({
  'entity:destroyed': EVENT_KIND.DESTROY,
  'physics:impact': EVENT_KIND.IMPACT,
  'combat:damage': EVENT_KIND.DAMAGE,
  'entity:killed': EVENT_KIND.KILL,
});
const EVENT_FOR_HOT_KIND = Object.freeze({
  [EVENT_KIND.DESTROY]: 'entity:destroyed',
  [EVENT_KIND.IMPACT]: 'physics:impact',
  [EVENT_KIND.DAMAGE]: 'combat:damage',
  [EVENT_KIND.KILL]: 'entity:killed',
});
const EMPTY_SCHEMA = Object.freeze([]);

// Private field -> slot lookup per frozen schema, derived once here from the declared
// order (never per event). Null-prototype so a payload key such as 'toString' cannot
// alias an Object.prototype member; slot 0 is a real hit, so callers test the slot
// against undefined, never truthiness.
function buildSlotLookup(schema) {
  const lookup = Object.create(null);
  for (let i = 0; i < schema.length; i++) lookup[schema[i]] = i;
  return Object.freeze(lookup);
}
const EMPTY_SLOT_BY_FIELD = buildSlotLookup(EMPTY_SCHEMA);
const HOT_SLOT_BY_FIELD = Object.create(null);
for (const kind of Object.keys(HOT_SCHEMA)) {
  HOT_SLOT_BY_FIELD[kind] = buildSlotLookup(HOT_SCHEMA[kind]);
}
Object.freeze(HOT_SLOT_BY_FIELD);

// Int32 header cells.
const H_WRITE_IDX = 0;
const H_READ_IDX = 1;
const H_WRITE_SEQ = 2;
const H_READ_SEQ = 3;
const H_MAGIC = 4;
const H_VERSION = 5;
const H_CAPACITY = 6;
const H_EPOCH = 7;
const H_EPOCH_START_SEQ = 8;
const H_PRODUCERS = 9;
const H_SPILLED = 10;
const H_ENCODE_FAILURES = 11;
const H_CONSUMER_EPOCH = 12;
const H_TORN = 13;
const HEADER_INTS = 16;
export const SIM_EVENT_RING_HEADER_BYTES = HEADER_INTS * 4; // 64: records stay 8-byte aligned.

// Record header offsets.
const R_LENGTH = 0;
const R_KIND = 4;
const R_SEQ = 8;
const R_EPOCH = 12;
const R_TICK = 16;
const R_PAYLOAD_BYTES = 24;

// Payload modes and field tags.
const MODE_OBJECT = 0; // schema fields, then optional JSON tail of leftover keys
const MODE_JSON = 1; // whole payload as JSON (non-plain-object payloads)
const MODE_UNDEFINED = 2;
const TAG_ABSENT = 0;
const TAG_NULL = 1;
const TAG_UNDEFINED = 2;
const TAG_FALSE = 3;
const TAG_TRUE = 4;
const TAG_NUMBER = 5;
const TAG_STRING = 6;
const TAG_XZ = 7;
const TAG_XYZ = 8;
const NO_TAIL = 0xFFFFFFFF;

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

function align8(n) { return (n + 7) & ~7; }

function isPowerOfTwo(n) { return n > 0 && (n & (n - 1)) === 0; }

function canShare() {
  return typeof SharedArrayBuffer === 'function';
}

/** Byte size of the backing buffer for a ring with `capacity` data bytes. */
export function simEventRingByteLength(capacity = SIM_EVENT_RING_DEFAULT_BYTES) {
  return SIM_EVENT_RING_HEADER_BYTES + capacity;
}

/**
 * Create and initialise a ring buffer. `capacity` (data bytes) must be a power of two.
 * `shared: false` (or no SharedArrayBuffer in this realm) gives a plain ArrayBuffer for an in-page
 * sim. `initialSeq` starts the sequence numbering elsewhere than 0 (tests cover the u32 wrap).
 */
export function createSimEventRingBuffer({
  capacity = SIM_EVENT_RING_DEFAULT_BYTES,
  shared = true,
  initialSeq = 0,
} = {}) {
  if (!isPowerOfTwo(capacity) || capacity < SIM_EVENT_RING_MIN_BYTES) {
    throw new RangeError(`sim event ring capacity must be a power of two >= ${SIM_EVENT_RING_MIN_BYTES}, got ${capacity}`);
  }
  const bytes = simEventRingByteLength(capacity);
  const buffer = shared && canShare() ? new SharedArrayBuffer(bytes) : new ArrayBuffer(bytes);
  const header = new Int32Array(buffer, 0, HEADER_INTS);
  header[H_MAGIC] = SIM_EVENT_RING_MAGIC;
  header[H_VERSION] = SIM_EVENT_RING_VERSION;
  header[H_CAPACITY] = capacity;
  header[H_WRITE_SEQ] = initialSeq | 0;
  header[H_READ_SEQ] = initialSeq | 0;
  header[H_EPOCH_START_SEQ] = initialSeq | 0;
  return buffer;
}

function attachHeader(buffer) {
  if (!buffer || typeof buffer.byteLength !== 'number' || buffer.byteLength < SIM_EVENT_RING_HEADER_BYTES) {
    throw new TypeError('sim event ring: not a ring buffer');
  }
  const header = new Int32Array(buffer, 0, HEADER_INTS);
  if (Atomics.load(header, H_MAGIC) !== SIM_EVENT_RING_MAGIC) throw new TypeError('sim event ring: bad magic');
  if (Atomics.load(header, H_VERSION) !== SIM_EVENT_RING_VERSION) throw new TypeError('sim event ring: version mismatch');
  const capacity = Atomics.load(header, H_CAPACITY);
  if (!isPowerOfTwo(capacity) || buffer.byteLength < SIM_EVENT_RING_HEADER_BYTES + capacity) {
    throw new TypeError('sim event ring: bad capacity');
  }
  return { header, capacity, data: new Uint8Array(buffer, SIM_EVENT_RING_HEADER_BYTES, capacity) };
}

// ---------------------------------------------------------------------------------------------
// Encoder: writes one record into a private growable byte buffer.

class ByteWriter {
  constructor(initial = 4096) {
    this.u8 = new Uint8Array(initial);
    this.view = new DataView(this.u8.buffer);
    this.pos = 0;
  }

  ensure(extra) {
    const need = this.pos + extra;
    if (need <= this.u8.length) return;
    let size = this.u8.length * 2;
    while (size < need) size *= 2;
    const next = new Uint8Array(size);
    next.set(this.u8.subarray(0, this.pos));
    this.u8 = next;
    this.view = new DataView(next.buffer);
  }

  u8w(v) { this.ensure(1); this.u8[this.pos++] = v; }
  u32(v) { this.ensure(4); this.view.setUint32(this.pos, v >>> 0, true); this.pos += 4; }
  f64(v) { this.ensure(8); this.view.setFloat64(this.pos, v, true); this.pos += 8; }

  // u32 byte length + UTF-8. encodeInto writes into this private (never shared) buffer.
  str(s) {
    this.ensure(4 + s.length * 3);
    const at = this.pos;
    this.pos += 4;
    const { written } = textEncoder.encodeInto(s, this.u8.subarray(this.pos));
    this.view.setUint32(at, written, true);
    this.pos += written;
  }
}

/** Thrown inside a bounded ring-segment encode when the record outgrows the segment. Caught by the
 * producer, which falls back to the exact-length scratch path. Never escapes #emit. */
const RING_SEGMENT_FULL = Symbol('sf.ring-segment-full');

/**
 * A ByteWriter-shaped writer over one bounded, unpublished span of the ring data at the producer
 * cursor. It never grows and never writes past `cap` (reset per attempt to the end of the
 * contiguous free span, capped at the large-record bound), so an aborted attempt has only touched
 * free bytes the consumer cannot see (H_WRITE_IDX is published only on success) and an unread
 * record is never overwritten. Numeric fields are written in place through the view; string and
 * JSON-tail bytes go through the producer's private (never shared) scratch — browsers refuse
 * TextEncoder.encodeInto into a SharedArrayBuffer-backed destination — and are copied span-wise.
 * One instance per producer, reused for every attempt; encoding is synchronous, as with the
 * scratch writers. `stringScratch` is a { u8 } holder owned by the producer and never exposed.
 */
class RingSegmentWriter {
  constructor(data, stringScratch) {
    this.u8 = data;
    this.view = new DataView(data.buffer, data.byteOffset, data.byteLength);
    this.stringScratch = stringScratch;
    this.pos = 0;
    this.cap = 0; // absolute offset in `data` past the last writable byte
  }

  reset(pos, cap) { this.pos = pos; this.cap = cap; }

  ensure(extra) {
    if (this.pos + extra > this.cap) throw RING_SEGMENT_FULL;
  }

  u8w(v) { this.ensure(1); this.u8[this.pos++] = v; }
  u32(v) { this.ensure(4); this.view.setUint32(this.pos, v >>> 0, true); this.pos += 4; }
  f64(v) { this.ensure(8); this.view.setFloat64(this.pos, v, true); this.pos += 8; }

  // u32 byte length + UTF-8, exactly as ByteWriter.str lays it out.
  str(s) {
    this.ensure(4 + s.length * 3);
    const at = this.pos;
    this.pos += 4;
    let scratch = this.stringScratch.u8;
    if (scratch.length < s.length * 3) {
      let size = Math.max(256, scratch.length);
      while (size < s.length * 3) size *= 2;
      scratch = new Uint8Array(size);
      this.stringScratch.u8 = scratch;
    }
    const { written } = textEncoder.encodeInto(s, scratch);
    this.u8.set(scratch.subarray(0, written), this.pos);
    this.view.setUint32(at, written, true);
    this.pos += written;
  }
}

function isPlainObject(value) {
  if (value === null || typeof value !== 'object') return false;
  return Object.getPrototypeOf(value) === Object.prototype;
}

function numberKeysExactly(obj, keys) {
  if (!isPlainObject(obj)) return false;
  let count = 0;
  for (const key in obj) {
    if (!Object.hasOwn(obj, key)) continue;
    count++;
    if (count > keys.length) return false;
  }
  if (count !== keys.length) return false;
  for (let i = 0; i < keys.length; i++) {
    if (!Object.hasOwn(obj, keys[i]) || typeof obj[keys[i]] !== 'number') return false;
  }
  return true;
}
const XZ_KEYS = ['x', 'z'];
const XYZ_KEYS = ['x', 'y', 'z'];

function fieldTag(payload, key) {
  if (!Object.hasOwn(payload, key)) return TAG_ABSENT;
  const v = payload[key];
  if (v === null) return TAG_NULL;
  if (v === undefined) return TAG_UNDEFINED;
  if (v === false) return TAG_FALSE;
  if (v === true) return TAG_TRUE;
  const t = typeof v;
  if (t === 'number') return TAG_NUMBER;
  if (t === 'string') return TAG_STRING;
  if (t === 'object') {
    if (numberKeysExactly(v, XZ_KEYS)) return TAG_XZ;
    if (numberKeysExactly(v, XYZ_KEYS)) return TAG_XYZ;
  }
  return TAG_ABSENT; // some other shape: it travels in the JSON tail
}

// Tags of the record being encoded (schemas are at most this long).
const MAX_SCHEMA_FIELDS = 64;
const scratchTags = new Uint8Array(MAX_SCHEMA_FIELDS);

function writeJsonTail(w, value) {
  const json = JSON.stringify(value);
  if (json === undefined) w.u32(NO_TAIL);
  else w.str(json);
}

/** Encode `payload` against `schema` into w. Throws only from JSON.stringify (cycles, BigInt). */
function encodePayload(w, schema, slotByField, payload) {
  if (payload === undefined) { w.u8w(MODE_UNDEFINED); return; }
  if (!isPlainObject(payload)) {
    w.u8w(MODE_JSON);
    writeJsonTail(w, payload);
    return;
  }
  w.u8w(MODE_OBJECT);
  const n = schema.length;
  w.u8w(n);
  for (let i = 0; i < n; i++) {
    const tag = fieldTag(payload, schema[i]);
    scratchTags[i] = tag;
    w.u8w(tag);
  }
  for (let i = 0; i < n; i++) {
    const tag = scratchTags[i];
    if (tag === TAG_NUMBER) w.f64(payload[schema[i]]);
    else if (tag === TAG_STRING) w.str(payload[schema[i]]);
    else if (tag === TAG_XZ) { const v = payload[schema[i]]; w.f64(v.x); w.f64(v.z); }
    else if (tag === TAG_XYZ) { const v = payload[schema[i]]; w.f64(v.x); w.f64(v.y); w.f64(v.z); }
  }
  // One own-enumerable pass: a key rides the JSON tail when it has no slot in this
  // schema or its slot was tagged TAG_ABSENT (an unsupported shape in a known slot).
  // The tail object is allocated lazily on its first leftover key, filled in
  // iteration order, serialised and dropped (nothing per record is kept).
  let rest;
  for (const key in payload) {
    if (!Object.hasOwn(payload, key)) continue;
    const slot = slotByField[key];
    if (slot !== undefined && scratchTags[slot] !== TAG_ABSENT) continue;
    if (rest === undefined) rest = {};
    rest[key] = payload[key];
  }
  if (rest === undefined) { w.u32(NO_TAIL); return; }
  writeJsonTail(w, rest);
}

/** Encode one whole record at w.pos (w.pos is left at its padded end). Returns the record length. */
function encodeRecord(w, kind, seq, epoch, tick, type, payload) {
  const start = w.pos;
  w.ensure(RECORD_HEADER_BYTES);
  w.pos = start + RECORD_HEADER_BYTES;
  if (kind === EVENT_KIND.BUS_EVENT || kind === EVENT_KIND.ENCODE_FAILED) {
    w.str(typeof type === 'string' ? type : String(type));
    encodePayload(w, EMPTY_SCHEMA, EMPTY_SLOT_BY_FIELD, payload);
  } else {
    encodePayload(w, HOT_SCHEMA[kind], HOT_SLOT_BY_FIELD[kind], payload);
  }
  const payloadBytes = w.pos - start - RECORD_HEADER_BYTES;
  const length = align8(w.pos - start);
  w.ensure(length - (w.pos - start));
  w.u8.fill(0, w.pos, start + length);
  const v = w.view;
  v.setUint32(start + R_LENGTH, length, true);
  v.setUint32(start + R_KIND, kind, true);
  v.setUint32(start + R_SEQ, seq >>> 0, true);
  v.setUint32(start + R_EPOCH, epoch >>> 0, true);
  v.setFloat64(start + R_TICK, Number(tick), true);
  v.setUint32(start + R_PAYLOAD_BYTES, payloadBytes, true);
  v.setUint32(start + 28, 0, true);
  w.pos = start + length;
  return length;
}

// ---------------------------------------------------------------------------------------------
// Decoder: reads one record from a private (non-shared) byte buffer.

function readStr(view, u8, at) {
  const len = view.getUint32(at, true);
  return { value: textDecoder.decode(u8.subarray(at + 4, at + 4 + len)), next: at + 4 + len };
}

function readJsonTail(view, u8, at) {
  const len = view.getUint32(at, true);
  if (len === NO_TAIL) return { value: undefined, next: at + 4, none: true };
  const s = textDecoder.decode(u8.subarray(at + 4, at + 4 + len));
  return { value: JSON.parse(s), next: at + 4 + len, none: false };
}

function decodePayload(view, u8, at, schema) {
  const mode = u8[at++];
  if (mode === MODE_UNDEFINED) return undefined;
  if (mode === MODE_JSON) return readJsonTail(view, u8, at).value;
  if (mode !== MODE_OBJECT) throw new RangeError(`sim event ring: bad payload mode ${mode}`);
  const n = u8[at++];
  if (n !== schema.length) throw new RangeError('sim event ring: schema length mismatch');
  const tagsAt = at;
  at += n;
  const out = {};
  for (let i = 0; i < n; i++) {
    const tag = u8[tagsAt + i];
    const key = schema[i];
    switch (tag) {
      case TAG_ABSENT: break;
      case TAG_NULL: out[key] = null; break;
      case TAG_UNDEFINED: out[key] = undefined; break;
      case TAG_FALSE: out[key] = false; break;
      case TAG_TRUE: out[key] = true; break;
      case TAG_NUMBER: out[key] = view.getFloat64(at, true); at += 8; break;
      case TAG_STRING: { const r = readStr(view, u8, at); out[key] = r.value; at = r.next; break; }
      case TAG_XZ:
        out[key] = { x: view.getFloat64(at, true), z: view.getFloat64(at + 8, true) };
        at += 16;
        break;
      case TAG_XYZ:
        out[key] = { x: view.getFloat64(at, true), y: view.getFloat64(at + 8, true), z: view.getFloat64(at + 16, true) };
        at += 24;
        break;
      default: throw new RangeError(`sim event ring: bad field tag ${tag}`);
    }
  }
  const tail = readJsonTail(view, u8, at);
  if (!tail.none && tail.value && typeof tail.value === 'object') Object.assign(out, tail.value);
  return out;
}

/** Decode the record at `at` in (view, u8). `length` must already be validated. */
function decodeRecord(view, u8, at, spilled) {
  const kind = view.getUint32(at + R_KIND, true);
  const seq = view.getUint32(at + R_SEQ, true);
  const epoch = view.getUint32(at + R_EPOCH, true);
  const tick = view.getFloat64(at + R_TICK, true);
  let p = at + RECORD_HEADER_BYTES;
  let type = null;
  let payload;
  if (kind === EVENT_KIND.BUS_EVENT || kind === EVENT_KIND.ENCODE_FAILED) {
    const r = readStr(view, u8, p);
    type = r.value;
    payload = decodePayload(view, u8, r.next, EMPTY_SCHEMA);
  } else {
    const schema = HOT_SCHEMA[kind];
    if (!schema) throw new RangeError(`sim event ring: unknown kind ${kind}`);
    type = EVENT_FOR_HOT_KIND[kind] || null;
    payload = decodePayload(view, u8, p, schema);
  }
  return { kind, seq, epoch, tick, type, payload, spilled };
}

/** Decode every record in a byte run (a spill batch, or a test's encoded bytes). */
export function decodeSimEventRecords(bytes) {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const view = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  const out = [];
  let at = 0;
  while (at + 8 <= u8.length) {
    const length = view.getUint32(at + R_LENGTH, true);
    if (length < RECORD_HEADER_BYTES || (length & 7) || at + length > u8.length) {
      throw new RangeError(`sim event ring: bad record length ${length} at ${at}`);
    }
    out.push(decodeRecord(view, u8, at, true));
    at += length;
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// Producer (sim worker side). Never waits on anything.

export class SimEventRingProducer {
  /**
   * @param {SharedArrayBuffer|ArrayBuffer|null} buffer ring buffer, or null for spill-only mode (a
   *   worker that cannot share memory posts every record in its end-of-step spill).
   * @param {{ initialSeq?: number, stickySpill?: boolean }} [options]
   */
  constructor(buffer, { initialSeq = 0, stickySpill = true } = {}) {
    this.stickySpill = stickySpill !== false;
    this.writer = new ByteWriter(4096);
    this.spill = new ByteWriter(4096);
    this.spillFirstSeq = 0;
    this.spillCount = 0;
    this.spilledTotal = 0;
    this.encodeFailures = 0;
    this.recordsWritten = 0;
    this.transferReadSeq = initialSeq >>> 0;
    this.overflows = 0;
    this.ringBytesWritten = 0;
    this.directRingWrites = 0;
    if (buffer) {
      const { header, capacity, data } = attachHeader(buffer);
      this.header = header;
      this.capacity = capacity;
      this.mask = capacity - 1;
      this.data = data;
      this.largeRecord = capacity / LARGE_RECORD_FRACTION;
      // A producer binding a ring that was produced into starts a new epoch: the consumer then knows
      // records the old producer spilled but never posted are gone, and resumes from epochStartSeq.
      const previousProducers = Atomics.add(header, H_PRODUCERS, 1);
      this.seq = Atomics.load(header, H_WRITE_SEQ) >>> 0;
      if (previousProducers > 0) {
        Atomics.store(header, H_EPOCH_START_SEQ, this.seq | 0);
        Atomics.add(header, H_EPOCH, 1);
      }
      this.epoch = Atomics.load(header, H_EPOCH) >>> 0;
      this.writeIdx = Atomics.load(header, H_WRITE_IDX) >>> 0;
      // The one in-place ring writer and its private string scratch, owned by this producer.
      this.ringWriter = new RingSegmentWriter(data, { u8: new Uint8Array(256) });
    } else {
      this.header = null;
      this.capacity = 0;
      this.mask = 0;
      this.data = null;
      this.largeRecord = 0;
      this.seq = initialSeq >>> 0;
      this.epoch = 0;
      this.writeIdx = 0;
    }
  }

  /** Write a hot-kind record (EVENT_KIND.SPAWN ... COMMAND_APPLIED). Returns the record's seq. */
  writeRecord(kind, tick, payload) {
    if (!HOT_SCHEMA[kind]) throw new RangeError(`sim event ring: ${kind} is not a hot kind`);
    return this.#emit(kind, tick, null, payload);
  }

  /** Write a bus event as a BUS_EVENT record (type string + JSON payload). Returns its seq. */
  writeBusEvent(type, tick, payload) {
    return this.#emit(EVENT_KIND.BUS_EVENT, tick, type, payload);
  }

  /** Write a bus event, routing the hot ones (HOT_KIND_FOR_EVENT) to their binary layout. */
  writeEvent(type, tick, payload) {
    const hot = Object.hasOwn(HOT_KIND_FOR_EVENT, type) ? HOT_KIND_FOR_EVENT[type] : 0;
    if (hot) return this.#emit(hot, tick, null, payload);
    return this.#emit(EVENT_KIND.BUS_EVENT, tick, type, payload);
  }

  #emit(kind, tick, type, payload) {
    const seq = this.seq;
    // Records already known to spill — no ring header to try, or a sticky spill already open —
    // encode straight into the spill writer at its current end, so their bytes are never copied
    // through `writer`. A hot record that is not already known to spill first tries to encode
    // once, in place, at the producer cursor in the ring (#tryDirectRing). Everything else keeps
    // the scratch-writer path: #tryRing first, with #toSpill as the fallback when the ring
    // cannot take the record.
    const directSpill = !this.header || (this.stickySpill && this.spillCount > 0);
    if (!directSpill && this.header && HOT_SCHEMA[kind]) {
      const direct = this.#tryDirectRing(kind, tick, type, payload, seq);
      if (direct.state === 'ring') {
        this.seq = (seq + 1) >>> 0;
        this.recordsWritten++;
        Atomics.store(this.header, H_WRITE_SEQ, this.seq | 0);
        return seq;
      }
      if (direct.state === 'failed') {
        // The in-place attempt hit the same encode error the scratch path would: count it once
        // and place the ENCODE_FAILED record (encoded into scratch, then ring or spill) so the
        // record keeps its place in the order instead of throwing into the sim.
        this.encodeFailures++;
        Atomics.add(this.header, H_ENCODE_FAILURES, 1);
        const label = kind === EVENT_KIND.BUS_EVENT ? String(type) : `kind:${kind}`;
        const length = encodeRecord(this.#scratchFrom(0), EVENT_KIND.ENCODE_FAILED, seq,
          this.epoch, tick, label,
          { error: String(direct.err && direct.err.message || direct.err) });
        this.#finishScratchRecord(length, seq);
        return seq;
      }
      // 'overflow': the record outgrows the contiguous span or the large-record bound. Fall
      // through to the scratch path, which encodes at exact length and then wraps, copies or
      // spills by the same placement rules as before.
    }
    const w = directSpill ? this.spill : this.#scratchFrom(0);
    const start = w.pos;
    let length;
    try {
      length = encodeRecord(w, kind, seq, this.epoch, tick, type, payload);
    } catch (err) {
      // Never throw into the sim. The record keeps its place in the order as ENCODE_FAILED, so the
      // consumer sees what was lost instead of a silent gap. Rewind to the selected start offset
      // (for a direct spill that preserves every earlier spill record) before encoding it.
      this.encodeFailures++;
      if (this.header) Atomics.add(this.header, H_ENCODE_FAILURES, 1);
      w.pos = start;
      const label = kind === EVENT_KIND.BUS_EVENT ? String(type) : `kind:${kind}`;
      length = encodeRecord(w, EVENT_KIND.ENCODE_FAILED, seq, this.epoch, tick, label,
        { error: String(err && err.message || err) });
    }
    this.seq = (seq + 1) >>> 0;
    this.recordsWritten++;
    if (directSpill) {
      this.#recordSpill(seq);
      return seq;
    }
    this.#finishScratchRecord(length, seq, /* alreadyCounted */ true);
    return seq;
  }

  /** The producer's one scratch writer, rewound to `pos` for a fresh encode. */
  #scratchFrom(pos) {
    this.writer.pos = pos;
    return this.writer;
  }

  // Publish a record already encoded into the scratch writer: seq/counters first, then the ring
  // copy (H_WRITE_IDX inside #tryRing) or the spill copy, with H_WRITE_SEQ stored last either
  // way. `alreadyCounted` is set by the scratch path of #emit, which bumps seq/recordsWritten
  // before its direct-spill branch; the direct-ring failure path reaches here uncounted.
  #finishScratchRecord(length, seq, alreadyCounted = false) {
    if (!alreadyCounted) {
      this.seq = (seq + 1) >>> 0;
      this.recordsWritten++;
    }
    if (this.#tryRing(length)) {
      Atomics.store(this.header, H_WRITE_SEQ, this.seq | 0);
      return;
    }
    this.#toSpill(length, seq);
  }

  // Encode a hot record once, in place, in the contiguous free span at the producer cursor.
  // The writable bound is min(free bytes, bytes to the ring end, the large-record bound), so a
  // record that succeeds here would exactly have been ring-placed by #tryRing — same placement,
  // same counters, no scratch encode or span copy for the record body. H_WRITE_IDX is stored
  // last, after every byte is in place (the consumer only reads up to the published index).
  // Returns { state: 'ring' }, { state: 'overflow' } (the bounded encode outgrew the span or
  // was refused by a string bound; the caller re-encodes into scratch), or { state: 'failed',
  // err } (a real encode failure, counted by the caller).
  #tryDirectRing(kind, tick, type, payload, seq) {
    const readIdx = Atomics.load(this.header, H_READ_IDX) >>> 0; // free-space check only, never waited on
    const writeIdx = this.writeIdx;
    const free = this.capacity - ((writeIdx - readIdx) >>> 0);
    const pos = writeIdx & this.mask;
    const tail = this.capacity - pos;
    const limit = Math.min(free, tail, this.largeRecord);
    if (limit < RECORD_HEADER_BYTES) return { state: 'overflow' };
    const w = this.ringWriter;
    w.reset(pos, pos + limit);
    let length;
    try {
      length = encodeRecord(w, kind, seq, this.epoch, tick, type, payload);
    } catch (err) {
      if (err === RING_SEGMENT_FULL) return { state: 'overflow' };
      return { state: 'failed', err };
    }
    this.writeIdx = (writeIdx + length) >>> 0;
    this.ringBytesWritten += length;
    this.directRingWrites++;
    // Publish last: every byte above is visible to a consumer that loads this index.
    Atomics.store(this.header, H_WRITE_IDX, this.writeIdx | 0);
    return { state: 'ring' };
  }

  // Spill bookkeeping shared by the direct path (bytes already in `spill`) and the copied path
  // (#toSpill), executed exactly once per spilled record: first-seq stamp, counters, then the
  // header publish. H_WRITE_SEQ is stored only after the spill record is recorded, because a
  // consumer that loads it must find the record already counted and in place. takeSpill stays
  // the only producer of independent transferable spill bytes; the active spill writer buffer
  // is never exposed or transferred.
  #recordSpill(seq) {
    if (this.spillCount === 0) this.spillFirstSeq = seq;
    this.spillCount++;
    this.spilledTotal++;
    if (this.header) {
      Atomics.add(this.header, H_SPILLED, 1);
      Atomics.store(this.header, H_WRITE_SEQ, this.seq | 0);
    }
  }

  #tryRing(length) {
    if (!this.header || length > this.largeRecord) return false;
    const readIdx = Atomics.load(this.header, H_READ_IDX) >>> 0; // free-space check only, never waited on
    const writeIdx = this.writeIdx;
    const free = this.capacity - ((writeIdx - readIdx) >>> 0);
    const pos = writeIdx & this.mask;
    const tail = this.capacity - pos;
    const src = this.writer.u8;
    if (length <= tail) {
      if (length > free) return false;
      this.data.set(src.subarray(0, length), pos);
      this.writeIdx = (writeIdx + length) >>> 0;
    } else {
      if (tail + length > free) return false;
      // PAD fills the tail (always >= 8 bytes: positions are 8-aligned), the record starts at 0.
      this.data.set(src.subarray(0, length), 0);
      writePad(this.data, pos, tail);
      this.writeIdx = (writeIdx + tail + length) >>> 0;
    }
    this.ringBytesWritten += length;
    // Publish last: every byte above is visible to a consumer that loads this index.
    Atomics.store(this.header, H_WRITE_IDX, this.writeIdx | 0);
    return true;
  }

  #toSpill(length, seq) {
    const s = this.spill;
    s.ensure(length);
    s.u8.set(this.writer.u8.subarray(0, length), s.pos);
    s.pos += length;
    this.#recordSpill(seq);
  }

  /** True when records are waiting in the spill for the end-of-step post. */
  hasSpill() { return this.spillCount > 0; }

  /**
   * Take the spill for posting on the ordered channel: { epoch, firstSeq, count, bytes } with
   * `bytes` a fresh ArrayBuffer (transferable), or null when nothing spilled. Call once per step.
   */
  takeSpill() {
    if (this.spillCount === 0) return null;
    const batch = {
      epoch: this.epoch,
      firstSeq: this.spillFirstSeq,
      count: this.spillCount,
      bytes: this.spill.u8.buffer.slice(0, this.spill.pos),
    };
    this.spill.pos = 0;
    this.spillCount = 0;
    return batch;
  }

  // Shared consumers already publish the next sequence on every read.
  // Transfer consumers report it in batches, independently of frame rate.
  noteTransferRead(next) {
    if (!this.header && Number.isSafeInteger(next)
        && ((next - this.transferReadSeq) >>> 0) <= ((this.seq - this.transferReadSeq) >>> 0)) {
      this.transferReadSeq = next >>> 0;
    }
  }

  unreadRecords() {
    const read = this.header ? Atomics.load(this.header, H_READ_SEQ) : this.transferReadSeq;
    return (this.seq - read) >>> 0;
  }

  /** Producer-side counters. readIdx is read for diagnostics only. */
  diagnostics() {
    const readIdx = this.header ? Atomics.load(this.header, H_READ_IDX) >>> 0 : 0;
    return {
      epoch: this.epoch,
      nextSeq: this.seq,
      recordsWritten: this.recordsWritten,
      unreadRecords: this.unreadRecords(),
      overflows: this.overflows,
      spilledTotal: this.spilledTotal,
      spillPending: this.spillCount,
      encodeFailures: this.encodeFailures,
      ringBytesWritten: this.ringBytesWritten,
      directRingWrites: this.directRingWrites,
      ringUsedBytes: this.header ? (this.writeIdx - readIdx) >>> 0 : 0,
      capacity: this.capacity,
    };
  }
}

function writePad(data, pos, length) {
  const v = new DataView(data.buffer, data.byteOffset + pos, 8);
  v.setUint32(R_LENGTH, length, true);
  v.setUint32(R_KIND, EVENT_KIND.PAD, true);
}

// ---------------------------------------------------------------------------------------------
// Consumer (main thread side). Takes exactly the next seq from the ring head or the spill head.

export class SimEventRingConsumer {
  /** @param {SharedArrayBuffer|ArrayBuffer|null} buffer ring buffer, or null for spill-only mode. */
  constructor(buffer, { initialSeq = 0 } = {}) {
    this.scratch = new Uint8Array(4096);
    this.scratchView = new DataView(this.scratch.buffer);
    this.spills = []; // [{ epoch, view, u8, at, remaining }]
    this.delivered = 0;
    this.tornReads = 0;
    this.duplicateDrops = 0;
    this.staleSpillDrops = 0;
    this.epochSkippedRecords = 0;
    this.lastTornReason = null;
    this.waitingForSeq = null;
    this.decodeFailures = 0;
    this.lastDecodeError = null;
    if (buffer) {
      const { header, capacity, data } = attachHeader(buffer);
      this.header = header;
      this.capacity = capacity;
      this.mask = capacity - 1;
      this.data = data;
      this.readIdx = Atomics.load(header, H_READ_IDX) >>> 0;
      this.nextSeq = Atomics.load(header, H_READ_SEQ) >>> 0;
      this.epoch = Atomics.load(header, H_CONSUMER_EPOCH) >>> 0;
    } else {
      this.header = null;
      this.capacity = 0;
      this.mask = 0;
      this.data = null;
      this.readIdx = 0;
      this.nextSeq = initialSeq >>> 0;
      this.epoch = 0;
    }
    this.headLength = 0; // validated length of the ring head record copied into scratch
  }

  /** Queue a spill batch received on the ordered channel (from SimEventRingProducer.takeSpill). */
  acceptSpill(batch) {
    if (!batch || !batch.bytes || !(batch.count > 0)) return;
    const u8 = batch.bytes instanceof Uint8Array ? batch.bytes : new Uint8Array(batch.bytes);
    this.spills.push({
      epoch: batch.epoch >>> 0,
      u8,
      view: new DataView(u8.buffer, u8.byteOffset, u8.byteLength),
      at: 0,
      remaining: batch.count,
    });
  }

  /**
   * Deliver records in emission order to onRecord({ kind, seq, epoch, tick, type, payload, spilled }).
   * Stops when the next seq is not available yet (it is in a spill still in flight), on a torn
   * record, or after maxRecords. Returns the number delivered.
   */
  drain(onRecord, maxRecords = Infinity) {
    let delivered = 0;
    while (delivered < maxRecords) {
      const rec = this.#takeNext();
      if (!rec) break;
      delivered++;
      this.delivered++;
      onRecord(rec);
    }
    return delivered;
  }

  /** Drain everything available into an array. */
  drainAll(maxRecords = Infinity) {
    const out = [];
    this.drain((rec) => out.push(rec), maxRecords);
    return out;
  }

  #takeNext() {
    for (;;) {
      const ring = this.#peekRing(); // 1 = head copied to scratch, 0 = empty, -1 = torn
      if (ring < 0) return null;
      const sp = this.#peekSpill();
      const sv = this.scratchView;
      const ringSeq = ring ? sv.getUint32(R_SEQ, true) : 0;
      const ringEpoch = ring ? sv.getUint32(R_EPOCH, true) : 0;
      if (ring && ringEpoch === this.epoch && ringSeq === this.nextSeq) {
        let rec = null;
        try { rec = decodeRecord(sv, this.scratch, 0, false); } catch (err) { this.#decodeFailed(err); }
        this.#consumeRing();
        if (!rec) { this.#advance(null); continue; } // counted and skipped, never a permanent stall
        return this.#advance(rec);
      }
      if (sp && sp.epoch === this.epoch) {
        const spSeq = sp.view.getUint32(sp.at + R_SEQ, true);
        if (spSeq === this.nextSeq) {
          let rec = null;
          try { rec = decodeRecord(sp.view, sp.u8, sp.at, true); } catch (err) { this.#decodeFailed(err); }
          this.#consumeSpill(sp);
          if (!rec) { this.#advance(null); continue; }
          return this.#advance(rec);
        }
        if (((spSeq - this.nextSeq) | 0) < 0) { // already delivered: a duplicate
          this.duplicateDrops++;
          this.#consumeSpill(sp);
          continue;
        }
      }
      if (ring && ringEpoch === this.epoch && ((ringSeq - this.nextSeq) | 0) < 0) {
        this.#torn('ring record behind the read sequence');
        return null;
      }
      // Nothing holds nextSeq. If a newer producer epoch exists, the old epoch's missing records
      // died with their producer: move to the newest epoch's start and drop older leftovers.
      if (this.#maybeAdvanceEpoch(ring, ringEpoch, sp)) continue;
      // Wait: the spill carrying nextSeq is still in flight. Never skipped on a timer.
      if (ring || sp || (this.header && (Atomics.load(this.header, H_WRITE_SEQ) >>> 0) !== this.nextSeq)) {
        this.waitingForSeq = this.nextSeq;
      }
      return null;
    }
  }

  #advance(rec) {
    this.waitingForSeq = null;
    this.nextSeq = (this.nextSeq + 1) >>> 0;
    if (this.header) Atomics.store(this.header, H_READ_SEQ, this.nextSeq | 0);
    return rec;
  }

  #maybeAdvanceEpoch(ring, ringEpoch, sp) {
    const headerEpoch = this.header ? Atomics.load(this.header, H_EPOCH) >>> 0 : this.epoch;
    const spillNewer = sp && ((sp.epoch - this.epoch) | 0) > 0;
    // Stale leftovers of an older epoch: drop them first.
    if (sp && ((sp.epoch - this.epoch) | 0) < 0) { this.staleSpillDrops++; this.#consumeSpill(sp); return true; }
    if (ring && ((ringEpoch - this.epoch) | 0) < 0) { this.epochSkippedRecords++; this.#consumeRing(); return true; }
    if (headerEpoch !== this.epoch && ((headerEpoch - this.epoch) | 0) > 0) {
      // Records still in the ring for the current epoch are delivered before this point (they
      // would hold nextSeq); a gap with a newer epoch published means the gap is never filled.
      const startSeq = Atomics.load(this.header, H_EPOCH_START_SEQ) >>> 0;
      this.epochSkippedRecords += Math.max(0, (startSeq - this.nextSeq) | 0);
      this.epoch = headerEpoch;
      this.nextSeq = startSeq;
      Atomics.store(this.header, H_CONSUMER_EPOCH, this.epoch | 0);
      Atomics.store(this.header, H_READ_SEQ, this.nextSeq | 0);
      return true;
    }
    if (!this.header && spillNewer) {
      // Spill-only mode: the newer batch's first record starts the new epoch.
      this.epoch = sp.epoch;
      this.nextSeq = sp.view.getUint32(sp.at + R_SEQ, true);
      return true;
    }
    return false;
  }

  // Copy the ring head into private scratch and validate it. 1 = record ready, 0 = empty, -1 torn.
  #peekRing() {
    if (!this.header) return 0;
    if (this.headLength) return 1;
    for (;;) {
      const writeIdx = Atomics.load(this.header, H_WRITE_IDX) >>> 0;
      const used = (writeIdx - this.readIdx) >>> 0;
      if (used === 0) return 0;
      const pos = this.readIdx & this.mask;
      const contiguous = Math.min(used, this.capacity - pos);
      if (contiguous < 8 || used > this.capacity) return this.#torn('index out of range');
      const d = this.data;
      const length = (d[pos] | (d[pos + 1] << 8) | (d[pos + 2] << 16) | (d[pos + 3] << 24)) >>> 0;
      const kind = (d[pos + 4] | (d[pos + 5] << 8) | (d[pos + 6] << 16) | (d[pos + 7] << 24)) >>> 0;
      if (kind === EVENT_KIND.PAD) {
        if (length !== this.capacity - pos || length > used) return this.#torn('bad pad length');
        this.readIdx = (this.readIdx + length) >>> 0;
        Atomics.store(this.header, H_READ_IDX, this.readIdx | 0);
        continue;
      }
      if (length < RECORD_HEADER_BYTES || (length & 7) || length > contiguous) {
        return this.#torn(`bad record length ${length}`);
      }
      if (this.scratch.length < length) {
        let size = this.scratch.length * 2;
        while (size < length) size *= 2;
        this.scratch = new Uint8Array(size);
        this.scratchView = new DataView(this.scratch.buffer);
      }
      this.scratch.set(d.subarray(pos, pos + length), 0);
      const payloadBytes = this.scratchView.getUint32(R_PAYLOAD_BYTES, true);
      if (RECORD_HEADER_BYTES + payloadBytes > length) return this.#torn('payload past record end');
      this.headLength = length;
      return 1;
    }
  }

  #consumeRing() {
    this.readIdx = (this.readIdx + this.headLength) >>> 0;
    this.headLength = 0;
    // The only acknowledgement: frees the bytes for the producer's next free-space check.
    Atomics.store(this.header, H_READ_IDX, this.readIdx | 0);
  }

  #peekSpill() {
    for (;;) {
      while (this.spills.length && this.spills[0].remaining <= 0) this.spills.shift();
      if (!this.spills.length) return null;
      const sp = this.spills[0];
      // A batch whose count overstates its bytes: count it and drop the rest of the batch.
      if (sp.at + RECORD_HEADER_BYTES > sp.u8.length) {
        this.#torn('spill batch shorter than its count');
        sp.remaining = 0;
        continue;
      }
      return sp;
    }
  }

  #decodeFailed(err) {
    // A record with a valid length but a body this realm cannot read (a stale bundle's schema, a
    // bad tag, unparseable JSON). One lost, counted record beats an event stream that never moves.
    this.decodeFailures++;
    this.lastDecodeError = String(err && err.message || err);
  }

  #consumeSpill(sp) {
    const length = sp.view.getUint32(sp.at + R_LENGTH, true);
    if (length < RECORD_HEADER_BYTES || (length & 7) || sp.at + length > sp.u8.length) {
      this.#torn('bad spill record length');
      sp.remaining = 0;
      return;
    }
    sp.at += length;
    sp.remaining--;
  }

  #torn(reason) {
    this.tornReads++;
    this.lastTornReason = reason;
    if (this.header) Atomics.add(this.header, H_TORN, 1);
    return -1;
  }

  /** Consumer-side counters. waitingForSeq is set when the next record is not available yet. */
  diagnostics() {
    const writeSeq = this.header ? Atomics.load(this.header, H_WRITE_SEQ) >>> 0 : null;
    const behind = writeSeq == null ? 0 : (writeSeq - this.nextSeq) >>> 0;
    return {
      epoch: this.epoch,
      nextSeq: this.nextSeq,
      delivered: this.delivered,
      pendingSpillBatches: this.spills.length,
      waitingForSeq: this.waitingForSeq,
      recordsBehind: behind,
      tornReads: this.tornReads,
      lastTornReason: this.lastTornReason,
      decodeFailures: this.decodeFailures,
      lastDecodeError: this.lastDecodeError,
      duplicateDrops: this.duplicateDrops,
      staleSpillDrops: this.staleSpillDrops,
      epochSkippedRecords: this.epochSkippedRecords,
      producerSpilled: this.header ? Atomics.load(this.header, H_SPILLED) : null,
      producerEncodeFailures: this.header ? Atomics.load(this.header, H_ENCODE_FAILURES) : null,
    };
  }
}

/** Convenience: a fresh ring with its producer and consumer (in-page sims and tests). */
export function createSimEventRing(options = {}) {
  const buffer = createSimEventRingBuffer(options);
  return {
    buffer,
    producer: new SimEventRingProducer(buffer, options),
    consumer: new SimEventRingConsumer(buffer, options),
  };
}
