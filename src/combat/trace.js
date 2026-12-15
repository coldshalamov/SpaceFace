const FNV_OFFSET = 0x811c9dc5;
const FNV_PRIME = 0x01000193;
const DEFAULT_CAPACITY = 4096;

// Only diagnostics hash every event. Normal play hashes the retained ring on read.
let combatTraceDigestEnabled = false;

export function setCombatTraceDigestEnabled(enabled) {
  const previous = combatTraceDigestEnabled;
  combatTraceDigestEnabled = enabled === true;
  return previous;
}

// ensureCombatTrace runs for every combatant on every tick (kernel prePhysics -> ensureCombatant ->
// ensureCombatState). Re-formatting the digest string on each call was ~0.9 s of main thread per 21 s
// of a busy Ceres scene (2026-09-13 profile). The digest is a pure function of hashU32, so it is only
// re-derived when hashU32 changed since this trace object last formatted it. The cache lives outside
// the trace, so serialized combat state is byte-identical.
const formattedDigestHash = new WeakMap();

export function ensureCombatTrace(combat, capacity = DEFAULT_CAPACITY) {
  if (!combat.trace || typeof combat.trace !== 'object') combat.trace = {};
  const trace = combat.trace;
  if (!Number.isInteger(trace.nextSeq) || trace.nextSeq < 1) trace.nextSeq = 1;
  if (!Number.isInteger(trace.capacity) || trace.capacity < 1) trace.capacity = capacity;
  if (!Array.isArray(trace.events)) trace.events = [];
  if (!Number.isInteger(trace.dropped) || trace.dropped < 0) trace.dropped = 0;
  if (!Number.isInteger(trace.hashU32)) trace.hashU32 = FNV_OFFSET;
  if (typeof trace.digest !== 'string' || formattedDigestHash.get(trace) !== trace.hashU32) {
    trace.digest = hex32(trace.hashU32);
    formattedDigestHash.set(trace, trace.hashU32);
  }
  return trace;
}

export function appendCombatTrace(combat, tick, kind, fields = {}) {
  const trace = ensureCombatTrace(combat);
  const digestOn = combatTraceDigestEnabled;
  const raw = { seq: trace.nextSeq++, tick: integerTick(tick), kind, ...fields };
  // Lazy canonical form: with the digest OFF (the shipped default) nobody hashes the event, so the
  // raw record is stored as-is and canonicalised only where a reader needs the canonical bytes
  // (readCombatTrace, digestRetainedEvents). In-sim readers use ids, kinds and ticks. With the digest ON
  // (golden runs) the event is canonicalised and hashed here exactly as before.
  let event = raw;
  if (digestOn) {
    if (isCanonicallyEncodable(raw)) {
      event = canonicalizeInPlace(raw) ? raw : canonicalize(raw);
      trace.hashU32 = fnv1a(canonicalJson(event) + '\n', trace.hashU32);
    } else {
      event = canonicalize(raw);
      trace.hashU32 = fnv1a(stableStringify(event) + '\n', trace.hashU32);
    }
  }
  if (digestOn) {
    trace.digest = hex32(trace.hashU32);
    formattedDigestHash.set(trace, trace.hashU32);
    event.digest = trace.digest;
  }
  trace.events.push(event);
  if (trace.events.length > trace.capacity) {
    const excess = trace.events.length - trace.capacity;
    trace.events.splice(0, excess);
    trace.dropped += excess;
  }
  return event;
}

// True when every node is a plain object, array, string, boolean, null or a number — the domain
// canonicalJson + canonicalizeInPlace handle exactly. Checked BEFORE any in-place mutation so the
// fallback below always sees pristine input.
function isCanonicallyEncodable(value) {
  if (value == null || typeof value === 'string' || typeof value === 'boolean') return true;
  if (typeof value === 'number') return true;
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) {
      if (!isCanonicallyEncodable(value[i])) return false;
    }
    return true;
  }
  if (typeof value === 'object') {
    for (const key of Object.keys(value)) {
      const item = value[key];
      if (item === undefined || typeof item === 'function' || item instanceof Map || item instanceof Set) continue;
      if (!isCanonicallyEncodable(item)) return false;
    }
    return true;
  }
  return false;
}

// Rounds finite numbers to 1e6 (normalizing -0 to 0), stringifies non-finite numbers, and deletes
// undefined/function values — the same transformations canonicalize applies to plain-object and
// array nodes. Returns false if anything non-encodable is met (caller falls back; nothing was
// mutated before the pre-scan guaranteed this cannot happen on the hot path).
function canonicalizeInPlace(value) {
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) {
      const item = value[i];
      if (typeof item === 'number') value[i] = roundCanonical(item);
      else if (item && (typeof item === 'object') && !canonicalizeInPlace(item)) return false;
    }
    return true;
  }
  if (value && typeof value === 'object') {
    for (const key of Object.keys(value)) {
      const item = value[key];
      if (item === undefined || typeof item === 'function') {
        delete value[key];
      } else if (typeof item === 'number') {
        value[key] = roundCanonical(item);
      } else if (item instanceof Map || item instanceof Set) {
        return false;
      } else if (item && typeof item === 'object') {
        if (!canonicalizeInPlace(item)) return false;
      }
    }
    return true;
  }
  return false;
}

function roundCanonical(value) {
  if (!Number.isFinite(value)) return String(value);
  const rounded = Math.round(value * 1e6) / 1e6;
  return Object.is(rounded, -0) ? 0 : rounded;
}

// Byte-identical to JSON.stringify(canonicalize(value)) for values that passed
// isCanonicallyEncodable: sorted plain-object keys, canonical numbers/strings, arrays in order,
// undefined/function values absent (already deleted by canonicalizeInPlace).
function canonicalJson(value) {
  // Array holes and explicit undefined items stringify as null (JSON semantics), exactly like
  // JSON.stringify over canonicalize's mapped arrays.
  if (value === undefined) return 'null';
  if (value == null || typeof value === 'string' || typeof value === 'boolean') {
    return JSON.stringify(value);
  }
  if (typeof value === 'number') return JSON.stringify(value);
  if (Array.isArray(value)) {
    let out = '[';
    for (let i = 0; i < value.length; i++) {
      if (i > 0) out += ',';
      out += canonicalJson(value[i]);
    }
    return out + ']';
  }
  const keys = Object.keys(value).sort();
  let out = '{';
  let first = true;
  for (const key of keys) {
    const item = value[key];
    if (item === undefined || typeof item === 'function') continue;
    if (!first) out += ',';
    first = false;
    out += JSON.stringify(key) + ':' + canonicalJson(item);
  }
  return out + '}';
}

export function readCombatTrace(combat, options = {}) {
  const trace = ensureCombatTrace(combat);
  const sinceSeq = Number.isInteger(options.sinceSeq) ? options.sinceSeq : 0;
  const kinds = options.kinds ? new Set(options.kinds) : null;
  const actorId = options.actorId;
  const targetId = options.targetId;
  const limit = Number.isInteger(options.limit) && options.limit >= 0 ? options.limit : trace.capacity;
  const out = [];
  for (const event of trace.events) {
    if (event.seq <= sinceSeq) continue;
    if (kinds && !kinds.has(event.kind)) continue;
    if (actorId != null && event.actorId !== actorId) continue;
    if (targetId != null && event.targetId !== targetId) continue;
    out.push(event);
    if (out.length >= limit) break;
  }
  return {
    schemaVersion: 1,
    nextSeq: trace.nextSeq,
    dropped: trace.dropped,
    digest: combatTraceDigestEnabled ? trace.digest : digestRetainedEvents(trace.events),
    events: out.map((event) => canonicalize(event)),
  };
}

// A target counts as recently damaged by its attacker for this long after the hit (3 s).
const RECENT_DAMAGE_TICKS = 180;
// One cursor on the finite trace. Each new damage receipt is read once for every caller,
// including a hit appended between two reads on one tick.
const RECENT_DAMAGE_BY_TRACE = new WeakMap();

/**
 * True while the trace still shows `attackerId` routing damage into `targetId` inside the
 * recent-damage window. The fire gate (an unaware ship may answer the player that just hit it)
 * and the Adventure senses (your own gunfire gives you away) read this one verdict.
 */
export function recentlyDamagedBy(state, targetId, attackerId) {
  const trace = state?.combat?.trace;
  const events = trace?.events;
  if (!events?.length) return false;
  const tick = Number.isInteger(state.tick) ? state.tick : 0;
  const next = trace.nextSeq;
  // Minimal or restored traces may not yet have an append watermark. Never
  // reuse a verdict for these, even if the number of events has not changed.
  const ordered = Number.isInteger(next) && events[events.length - 1]?.seq === next - 1;
  let index = ordered && RECENT_DAMAGE_BY_TRACE.get(events);
  if (!index || next < index.next || next >= index.rotateAt) {
    // Rebuild at most once per ring of appends. Limits retained keys (including
    // retired pilots) to two rings without a cleanup walk on every shot.
    index = { next: 0, rotateAt: next + (trace.capacity || events.length), hits: new Map() };
    if (ordered) RECENT_DAMAGE_BY_TRACE.set(events, index);
  }
  if (!ordered || next !== index.next) {
    const first = ordered ? Math.max(0, events.length - (next - index.next)) : 0;
    for (let i = first; i < events.length; i++) {
      const event = events[i];
      if (event?.kind !== 'damage.routed') continue;
      let attackers = index.hits.get(event.targetId);
      if (!attackers) index.hits.set(event.targetId, attackers = new Map());
      attackers.set(event.actorId, event);
    }
    index.next = next;
  }
  const hit = index.hits.get(targetId)?.get(attackerId);
  if (!hit || (ordered && hit.seq <= (trace.dropped || 0))) return false;
  return !Number.isInteger(hit.tick) || tick - hit.tick <= RECENT_DAMAGE_TICKS;
}

// On-demand ring digest: the same FNV-1a encoding the eager path uses, over the events that are
// still retained. The eager cumulative value includes already-dropped events; a diagnostic that
// asks while the lean path is active gets the truthful digest of the ring it can read. Events
// written by the eager path carry their own `digest` field, which was never part of the hash
// input, so it is excluded here too.
function digestRetainedEvents(events) {
  let hash = FNV_OFFSET;
  for (let i = 0; i < events.length; i++) {
    const event = events[i];
    if (!event || typeof event !== 'object') continue;
    const { digest: _digest, ...payload } = event;
    const encoded = stableStringify(payload) + '\n';
    hash = fnv1a(encoded, hash);
  }
  return hex32(hash);
}

export function canonicalize(value) {
  if (value == null || typeof value === 'string' || typeof value === 'boolean') return value;
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return String(value);
    const rounded = Math.round(value * 1e6) / 1e6;
    return Object.is(rounded, -0) ? 0 : rounded;
  }
  if (Array.isArray(value)) return value.map(canonicalize);
  if (value instanceof Map) {
    return [...value.entries()]
      .sort(([a], [b]) => compareText(String(a), String(b)))
      .map(([key, item]) => [canonicalize(key), canonicalize(item)]);
  }
  if (value instanceof Set) return [...value].map(canonicalize).sort(compareCanonical);
  if (typeof value === 'object') {
    const out = {};
    for (const key of Object.keys(value).sort()) {
      if (value[key] !== undefined && typeof value[key] !== 'function') out[key] = canonicalize(value[key]);
    }
    return out;
  }
  return String(value);
}

export function stableStringify(value) {
  return JSON.stringify(canonicalize(value));
}

function fnv1a(text, seed) {
  let hash = seed >>> 0;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, FNV_PRIME) >>> 0;
  }
  return hash >>> 0;
}

function hex32(value) {
  return (value >>> 0).toString(16).padStart(8, '0');
}

function integerTick(value) {
  return Number.isInteger(value) && value >= 0 ? value : 0;
}

function compareCanonical(a, b) {
  const aa = stableStringify(a);
  const bb = stableStringify(b);
  return aa < bb ? -1 : aa > bb ? 1 : 0;
}

function compareText(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}
