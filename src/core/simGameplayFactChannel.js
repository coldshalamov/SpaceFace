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

/**
 * The claim id of one kill: lifecycle | victim | occupant generation | emit sim time (4 places).
 * The same rule as the main lane's killFactKey (simLaneMain.js): ids are recycled, so a victim id
 * alone can die many times in one lifecycle, and both copies of one kill (the early gameplay fact
 * and the ordered event) carry the payload stamped at emit time. The worker stamps it on both so
 * the reader can claim a kill once by comparing strings. Null when the kill has no safe identity
 * (no victim, or neither an emit stamp nor a generation): such a kill is never suppressed.
 */
export function killFactClaimId(lifecycleGeneration, payload) {
  if (!payload || typeof payload !== 'object') return null;
  const victim = payload.id ?? payload.targetId ?? payload.entityId ?? payload.entity?.id ?? null;
  if (victim == null) return null;
  const emitted = Number.isFinite(payload.simTime) ? payload.simTime.toFixed(4) : null;
  if (emitted == null && payload.occupantGeneration == null) return null;
  return [lifecycleGeneration, victim, payload.occupantGeneration ?? '', emitted ?? ''].join('|');
}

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

// ---- The lean ordered channel (Track A, step A3) ----------------------------------------------
// Under SF_RENDER_PATH=lean the sim worker publishes three things and waits on none of them:
//   1. the render table (renderTable.js): every body's pose after every fixed step, latest wins;
//   2. the event ring (simEventRing.js): every spawn, retirement, vitals patch and bus event in
//      emission order, written once per worker turn from the turn's projected reply;
//   3. this ordered durable channel: one `leanDurable` message per turn that has rare ordered items
//      (save storage ops, domain updates, aux rows, settings and RPC acks, time effects, the applied
//      command watermark) plus the ring's spill batch. It rides the lane's existing reply path (the
//      shared reply ring when armed, postMessage otherwise) and is never merged or dropped.
// This section is the wire contract both realms share; it imports nothing and touches no DOM.
//
// Ring record payloads. Every record payload a lean turn writes is a shallow copy of the legacy
// value with up to three reserved keys added; restoreLeanPayload() removes them on the reader:
//   $e  the lane envelope. For a bus event: every envelope key of the legacy reply event except
//       t and p (m, es, s, lane, presentationOnly, nativeImpact, pictureCaptured,
//       shipAppearanceGeneration, ...). For a spawn: { lg: lifecycle, ag: admission generation,
//       jg: journal generation }. `w: 1` marks a wrapped payload (see $p).
//       A spawn with `jg: null` is not a birth: the pack holds no SPAWN for that id this turn, so
//       it refreshes the info of the body already live under that id (the player after a fit or
//       hull change, a weapon pad whose offer changed; the legacy reply sent these as spawnInfos
//       too). It is stamped with the turn's end tick. Never allocate a new life for it; a reader
//       with no live body for the id ignores it.
//   $p  the legacy payload itself when it was not a plain object (null, an array, a primitive, a
//       vitals patch that was not an object). The record payload is then { ...extra, $e, $p }.
//   $nf values the ring's JSON tail cannot carry, at any depth: { path: 'NaN' | 'Infinity' |
//       '-Infinity' | 'undefined' }, path = keys joined by U+001F ('' = the wrapped $p itself).
// entity:killed payloads also carry `claimId` (killFactClaimId), which the KILL schema encodes
// binary; the early gameplay fact carries the same id, so a reader claims each kill once.
//
// Control records (bus-event records with a `lane:` type, never replayed onto a bus):
//   lane:journalRebuild { lifecycleGeneration, generation, ids, generations } - the journal was
//       rebuilt: every body not listed (id + journal generation) is gone. Written before the
//       rebuild's spawn records.
//   lane:retired { lifecycleGeneration, ids, generations, types, ticks } - journal retirements in
//       journal order, written before the turn's spawn records.
//   lane:visual { lifecycleGeneration, ids, generations, visualRevisions, types, ticks } - every
//       VISUAL journal record of the turn, in journal order (ship:appearanceChanged, snare cores
//       and balls, collector knots, rig workshop, swarm-floor pad price and state changes). Written
//       after the turn's spawn records, where the legacy fold applied them. For each entry the
//       reader stores visualRevision on the body and marks it visual-dirty, but only when (id,
//       journal generation) is the life it presents: an entry for a life the same turn retired or
//       replaced is ignored. Poses are not here: the render table carries them.
//   lane:weaponVfxProjectiles { rows, simTime } - the reply's weaponVfxProjectiles (latest wins).
//   lane:durable { sequence, phase } - the turn's durable message `sequence` applies here, in three
//       places that match the legacy apply order (simLaneMain applyTickReply):
//       'open' is the turn's first record: save storage ops, then input publishes (legacy applied
//         both before the journal, spawns and vitals; LEAN_DURABLE_OPEN_KEYS);
//       'pre' sits after the vitals and before the turn's bus events: aux rows, domain updates,
//         time effects, settings acks, warm stubs (LEAN_DURABLE_PRE_KEYS);
//       'post' sits after the bus events: RPC, spawn and command acks, the command watermark,
//         diagnostics (LEAN_DURABLE_POST_KEYS).
//       A reader holds the ring at a marker until that message arrived.
// Record order inside one turn: durable open, journalRebuild, retired, spawns, visual,
// weaponVfxProjectiles, vitals, durable pre, bus events (emission order, each stamped with the
// tick of the step that queued it), durable post.
// A turn with only a command watermark ends with a binary COMMAND_APPLIED record.
// Rich domain updates, save operations and RPC results keep structured-clone
// semantics on the durable channel (including Map, Set and typed arrays).
//
// The durable message: { kind: 'leanDurable', sequence, lifecycleGeneration, tick, stateTick,
// simTime, clockAccumulator, commandSequence, ringEpoch, ringSeqStart, ringSeqEvents, ringSeqEnd,
// ...the non-empty LEAN_DURABLE_OPEN_KEYS / LEAN_DURABLE_PRE_KEYS / LEAN_DURABLE_POST_KEYS,
// spill? }. Sequences count up from 1 per worker init; `sequence: 0` is a message that only carries
// a spill (no marker waits on it). Save writes a durable message still owed when the worker is
// re-initialised or shut down are never dropped: they lead the next `ready` (or the `bye`)
// storageOps. `spill` is SimEventRingProducer.takeSpill()'s batch: hand it to SimEventRingConsumer
// acceptSpill() on arrival, before draining. A realm that cannot share memory inits the worker with
// eventRing { spillOnly: true }; every record then rides these spills and the ring order holds.
// The render table is written whenever the init carries a `renderTable` descriptor (both modes);
// a table in a plain ArrayBuffer is only visible to an in-page sim.

export const LEAN_DURABLE_KIND = 'leanDurable';
export const LEAN_ENVELOPE_KEY = '$e';
export const LEAN_WRAPPED_KEY = '$p';
export const LEAN_NONFINITE_KEY = '$nf';
export const LEAN_RECORD = Object.freeze({
  JOURNAL_REBUILD: 'lane:journalRebuild',
  RETIRED: 'lane:retired',
  VISUAL: 'lane:visual',
  WEAPON_VFX: 'lane:weaponVfxProjectiles',
  DURABLE: 'lane:durable',
});
/** Durable items a reader applies at the 'open' marker (before the journal, spawns and vitals), in this order. */
export const LEAN_DURABLE_OPEN_KEYS = Object.freeze([
  'storageOps', 'inputPublishes', 'inputPublishCount',
]);
/** Durable items a reader applies at the 'pre' marker (after vitals, before the turn's events), in this order. */
export const LEAN_DURABLE_PRE_KEYS = Object.freeze([
  'auxUpserts', 'auxRemovals', 'domainUpdates', 'timeEffectsSnapshot', 'settingsAcks', 'warmStubs',
]);
/** Durable items a reader applies at the 'post' marker (after the turn's events). */
export const LEAN_DURABLE_POST_KEYS = Object.freeze([
  'rpcAcks', 'spawnAcks', 'commandAcks', 'commandSequence',
  'clockDiagnostics', 'work', 'systemProfile', 'collectProbe', 'domainProbe', 'commandsProbe', 'commandProbe',
  'foldsApplied',
]);

function leanPlainObject(value) {
  return value !== null && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype;
}

function nonFiniteCode(value) {
  if (value === undefined) return 'undefined';
  if (typeof value !== 'number' || Number.isFinite(value)) return null;
  if (Number.isNaN(value)) return 'NaN';
  return value > 0 ? 'Infinity' : '-Infinity';
}

const PATH_SEPARATOR = '\u001f';
const MAX_WALK_DEPTH = 32;

/** Every value at any depth the ring's JSON tail would change: { path: code }, or null. */
function lostValues(value, rootPath) {
  let lost = null;
  const walk = (v, path, depth) => {
    const code = nonFiniteCode(v);
    if (code !== null) { (lost ??= {})[path] = code; return; }
    if (v === null || typeof v !== 'object' || depth >= MAX_WALK_DEPTH) return;
    const prefix = path === '' ? '' : path + PATH_SEPARATOR;
    if (Array.isArray(v)) {
      for (let i = 0; i < v.length; i++) walk(v[i], prefix + i, depth + 1);
    } else if (leanPlainObject(v)) {
      for (const key in v) if (Object.hasOwn(v, key)) walk(v[key], prefix + key, depth + 1);
    }
  };
  walk(value, rootPath, 0);
  return lost;
}

/**
 * The record payload for one legacy value. A plain object: a shallow copy plus `extra` keys, with
 * `envelope` under $e when given. Anything else: { ...extra, $e: { ...envelope, w: 1 }, $p: value }.
 * Values JSON cannot carry (NaN, +-Infinity, undefined, at any depth) are listed under $nf by path
 * so restoreLeanPayload puts them back. Never mutates its input.
 */
export function leanPayload(value, envelope = null, extra = null) {
  let out;
  let lost;
  if (leanPlainObject(value)) {
    out = {};
    for (const key in value) if (Object.hasOwn(value, key)) out[key] = value[key];
    lost = null;
    for (const key in value) {
      if (!Object.hasOwn(value, key)) continue;
      const found = lostValues(value[key], key);
      if (found) lost = lost ? Object.assign(lost, found) : found;
    }
    if (extra) for (const key in extra) if (Object.hasOwn(extra, key)) out[key] = extra[key];
    if (envelope) out[LEAN_ENVELOPE_KEY] = envelope;
  } else {
    out = {};
    if (extra) for (const key in extra) if (Object.hasOwn(extra, key)) out[key] = extra[key];
    out[LEAN_ENVELOPE_KEY] = envelope ? { ...envelope, w: 1 } : { w: 1 };
    out[LEAN_WRAPPED_KEY] = value;
    lost = lostValues(value, '');
  }
  if (lost) out[LEAN_NONFINITE_KEY] = lost;
  return out;
}

const NONFINITE_VALUES = Object.freeze({ NaN, Infinity, '-Infinity': -Infinity, undefined });

function restorePaths(root, lost, wrapped) {
  for (const path in lost) {
    if (!Object.hasOwn(lost, path) || !Object.hasOwn(NONFINITE_VALUES, lost[path])) continue;
    const value = NONFINITE_VALUES[lost[path]];
    if (path === '' && wrapped) { root = value; continue; }
    const keys = path.split(PATH_SEPARATOR);
    let parent = root;
    for (let i = 0; i < keys.length - 1 && parent !== null && typeof parent === 'object'; i++) parent = parent[keys[i]];
    if (parent !== null && typeof parent === 'object') parent[keys[keys.length - 1]] = value;
  }
  return root;
}

/**
 * Reader side: strip the reserved keys from a decoded record payload, in place, and put back what
 * JSON could not carry. Returns { payload, envelope } where payload is the legacy value (the
 * wrapped $p when there was one). `extraKeys` (e.g. ['claimId'], ['entityId']) are taken off the
 * payload and returned on the envelope.
 */
export function restoreLeanPayload(decoded, extraKeys = null) {
  if (!leanPlainObject(decoded)) return { payload: decoded, envelope: null };
  let envelope = leanPlainObject(decoded[LEAN_ENVELOPE_KEY]) ? decoded[LEAN_ENVELOPE_KEY] : null;
  delete decoded[LEAN_ENVELOPE_KEY];
  const lost = leanPlainObject(decoded[LEAN_NONFINITE_KEY]) ? decoded[LEAN_NONFINITE_KEY] : null;
  delete decoded[LEAN_NONFINITE_KEY];
  if (extraKeys) {
    for (const key of extraKeys) {
      if (!Object.hasOwn(decoded, key)) continue;
      (envelope ??= {})[key] = decoded[key];
      delete decoded[key];
    }
  }
  if (envelope && envelope.w === 1) {
    const wrapped = decoded[LEAN_WRAPPED_KEY];
    return { payload: lost ? restorePaths(wrapped, lost, true) : wrapped, envelope };
  }
  if (lost) restorePaths(decoded, lost, false);
  return { payload: decoded, envelope };
}
