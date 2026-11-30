import { simCoreFlag } from '../core/simCoreFlags.js';

const FNV_OFFSET = 0x811c9dc5;
const FNV_PRIME = 0x01000193;
const DEFAULT_CAPACITY = 4096;

// SIM-WASTE-1: the ring is the gameplay record; the running FNV digest is a diagnostic. On the
// busy path (several appends per tick in a wave) encoding every event to JSON only to hash it was
// 2.2 % of worker CPU. `combatTraceDigest` ON keeps the cumulative contract for golden runs and
// the focused trace tests; OFF stores the canonical event and derives a digest over the retained
// ring when a reader asks, so the read model still gets a valid 8-hex value.
function traceDigestEnabled() {
  return simCoreFlag('combatTraceDigest') === true;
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
  const digestOn = traceDigestEnabled();
  const raw = { seq: trace.nextSeq++, tick: integerTick(tick), kind, ...fields };
  // Perf: the hot path (a busy wave appends several events per tick) previously cloned the whole
  // event through canonicalize() only to stringify the clone. canonicalJson produces the byte-
  // identical string from the event itself, rounding numbers and skipping undefined/function
  // values in place — the stored/returned event is then the same canonical shape callers and
  // readers observed before (canonicalize's output was already the rounded, key-sorted view).
  // Events carrying Map/Set or other exotic nodes bail to the original clone path unchanged.
  let event;
  if (isCanonicallyEncodable(raw)) {
    event = canonicalizeInPlace(raw) ? raw : canonicalize(raw);
    if (digestOn) {
      const encoded = canonicalJson(event) + '\n';
      trace.hashU32 = fnv1a(encoded, trace.hashU32);
    }
  } else {
    event = canonicalize(raw);
    if (digestOn) {
      const encoded = stableStringify(event) + '\n';
      trace.hashU32 = fnv1a(encoded, trace.hashU32);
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
    digest: traceDigestEnabled() ? trace.digest : digestRetainedEvents(trace.events),
    events: out.map((event) => canonicalize(event)),
  };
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
    let encoded;
    if (event.digest === undefined && isCanonicallyEncodable(event)) {
      encoded = canonicalJson(event) + '\n';
    } else {
      const { digest: _digest, ...payload } = event;
      encoded = stableStringify(payload) + '\n';
    }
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
