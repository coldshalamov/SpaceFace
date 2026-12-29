// Entity ids can be reused within a flight. Identify the journal's kill
// claim by its life and emit time, even when the display skips poses.
export function killFactClaimId(lifecycleGeneration, payload) {
  if (!payload || typeof payload !== 'object') return null;
  const victim = payload.id ?? payload.targetId ?? payload.entityId ?? payload.entity?.id ?? null;
  if (victim == null) return null;
  const emitted = Number.isFinite(payload.simTime) ? payload.simTime.toFixed(4) : null;
  if (emitted == null && payload.occupantGeneration == null) return null;
  return [lifecycleGeneration, victim, payload.occupantGeneration ?? '', emitted ?? ''].join('|');
}

// ---- The lean ordered channel (Track A, step A3) ----------------------------------------------
// The sim worker publishes three things and waits on none of them:
//   1. the render table (renderTable.js): every body's pose after every fixed step, latest wins;
//   2. the event ring (simEventRing.js): every spawn, retirement, vitals patch and bus event in
//      emission order, written once per worker turn from the turn's projected reply;
//   3. this ordered durable channel: one `leanDurable` message per turn that has rare ordered items
//      (domain updates, aux rows, settings and RPC acks, time effects, the applied
//      command watermark) plus the ring's spill batch. It travels by postMessage and is never merged or dropped.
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
//       '-Infinity' | 'undefined' | missing array indices }. Keys join with U+001F ('' = $p itself).
// entity:killed payloads also carry `claimId` (killFactClaimId), which the KILL schema encodes
// as binary data. Only the ordered journal dispatches the gameplay claim.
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
//       'open' applies input publishes before the journal, spawns and vitals (LEAN_DURABLE_OPEN_KEYS);
//       'pre' sits after the vitals and before the turn's bus events: aux rows, domain updates,
//         time effects, settings acks, warm stubs (LEAN_DURABLE_PRE_KEYS);
//       'post' sits after the bus events: RPC, spawn and command acks, the command watermark,
//         diagnostics (LEAN_DURABLE_POST_KEYS).
//       A reader holds the ring at a marker until that message arrived.
// Record order inside one turn: durable open, journalRebuild, retired, spawns, visual,
// weaponVfxProjectiles, vitals, durable pre, bus events (emission order, each stamped with the
// tick of the step that queued it), durable post.
// A turn with only a command watermark ends with a binary COMMAND_APPLIED record.
// Rich domain updates and RPC results keep structured-clone
// semantics on the durable channel (including Map, Set and typed arrays).
//
// The durable message: { kind: 'leanDurable', sequence, lifecycleGeneration, tick, stateTick,
// simTime, clockAccumulator, commandSequence, ringEpoch, ringSeqStart, ringSeqEvents, ringSeqEnd,
// ...the non-empty LEAN_DURABLE_OPEN_KEYS / LEAN_DURABLE_PRE_KEYS / LEAN_DURABLE_POST_KEYS,
// spill? }. Sequences count up from 1 per worker init; `sequence: 0` is a message that only carries
// a spill (no marker waits on it). `spill` is SimEventRingProducer.takeSpill()'s batch: hand it to SimEventRingConsumer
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
  'inputPublishes', 'inputPublishCount',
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

function fieldPath(path, depth) {
  let key = path[0];
  for (let i = 1; i <= depth; i++) {
    key = key === '' ? String(path[i]) : key + PATH_SEPARATOR + path[i];
  }
  return key;
}

// Share one key stack across nested fields of a payload. Most vectors and
// arrays contain only ordinary values, so encode a path only on actual loss.
function lostValues(value, path, depth, lost) {
  const code = nonFiniteCode(value);
  if (code !== null) {
    (lost ??= {})[fieldPath(path, depth)] = code;
    return lost;
  }
  if (value === null || typeof value !== 'object' || depth >= MAX_WALK_DEPTH) return lost;
  const next = depth + 1;
  if (Array.isArray(value)) {
    // JSON turns both an absent slot and an explicit undefined into null.
    // Share the path across all empty slots of a preallocated history.
    let missing;
    for (let i = 0; i < value.length; i++) {
      const item = value[i];
      if (item === undefined && !Object.hasOwn(value, i)) {
        (missing ??= []).push(i);
        continue;
      }
      path[next] = i;
      lost = lostValues(item, path, next, lost);
    }
    if (missing) (lost ??= {})[fieldPath(path, depth)] = missing;
  } else if (leanPlainObject(value)) {
    for (const key in value) {
      if (!Object.hasOwn(value, key)) continue;
      path[next] = key;
      lost = lostValues(value[key], path, next, lost);
    }
  }
  return lost;
}

/**
 * The record payload for one legacy value. A plain object: a shallow copy plus `extra` keys, with
 * `envelope` under $e when given. Anything else: { ...extra, $e: { ...envelope, w: 1 }, $p: value }.
 * Values JSON cannot carry (NaN, +-Infinity, undefined, sparse slots) are listed under $nf by path
 * so restoreLeanPayload puts them back. Never mutates its input.
 */
export function leanPayload(value, envelope = null, extra = null) {
  let out;
  let lost = null;
  if (leanPlainObject(value)) {
    out = {};
    let path;
    for (const key in value) {
      if (!Object.hasOwn(value, key)) continue;
      const field = value[key];
      out[key] = field;
      if (field !== null && typeof field === 'object') {
        (path ??= [])[0] = key;
        lost = lostValues(field, path, 0, lost);
      } else {
        const code = nonFiniteCode(field);
        if (code !== null) (lost ??= {})[key] = code;
      }
    }
    if (extra) for (const key in extra) if (Object.hasOwn(extra, key)) out[key] = extra[key];
    if (envelope) out[LEAN_ENVELOPE_KEY] = envelope;
  } else {
    out = {};
    if (extra) for (const key in extra) if (Object.hasOwn(extra, key)) out[key] = extra[key];
    out[LEAN_ENVELOPE_KEY] = envelope ? { ...envelope, w: 1 } : { w: 1 };
    out[LEAN_WRAPPED_KEY] = value;
    lost = lostValues(value, [''], 0, null);
  }
  if (lost) out[LEAN_NONFINITE_KEY] = lost;
  return out;
}

const NONFINITE_VALUES = Object.freeze({ NaN, Infinity, '-Infinity': -Infinity, undefined });

function restoreValue(current, code) {
  if (!Array.isArray(code)) return NONFINITE_VALUES[code];
  if (Array.isArray(current)) {
    for (const index of code) if (Number.isInteger(index)) delete current[index];
  }
  return current;
}

function restorePaths(root, lost, wrapped) {
  for (const path in lost) {
    if (!Object.hasOwn(lost, path)) continue;
    const code = lost[path];
    if (!Array.isArray(code) && !Object.hasOwn(NONFINITE_VALUES, code)) continue;
    if (path === '' && wrapped) { root = restoreValue(root, code); continue; }
    const keys = path.split(PATH_SEPARATOR);
    let parent = root;
    for (let i = 0; i < keys.length - 1 && parent !== null && typeof parent === 'object'; i++) parent = parent[keys[i]];
    if (parent !== null && typeof parent === 'object') {
      const key = keys[keys.length - 1];
      parent[key] = restoreValue(parent[key], code);
    }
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
