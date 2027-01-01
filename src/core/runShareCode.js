// Crucible run share codes (PQ-160.02).
//
// The sim is deterministic: a seed plus the build the run launched with is enough for a second
// machine to reproduce the same run. Sharing is files and codes — never a service (PQ-160
// non-goal). This module is the pure codec: it turns a compact canonical payload into a
// checksummed, paste-able text block and back. It knows nothing about DOM, storage, or rendering.
//
//   Run code:    SFC1-<base64url payload>-<checksum8>
//   Ghost block: SFG1-<base64url payload>-<checksum8>   (ghost tape canonicalization stays owned
//                by systems/survivalRecords.js; this envelope only carries the canonical tape)
//
// The checksum is FNV-1a over the canonical payload text — the same hash family the lab and the
// ghost tape already use — so a corrupted or truncated paste fails closed instead of silently
// seeding a different run.

import { hash32 } from './rng.js';
import { isLuckSeed } from './runState.js';
import { normalizeLivingHull } from './livingHull.js';
import { SHIP_BY_ID } from '../data/ships.js';
import { FITTING_BY_ID } from '../data/fittings.js';
import { SECTOR_BY_ID } from '../data/sectors.js';
import { COMBAT_LAB_ARENAS } from '../data/combatLabSetups.js';
import { isRetiredSwarmRoom, SWARM_LADDER_ARENA_ORDER, SWARM_RETIRED_RULESET } from '../data/swarmLadder.js';
import { SWARM_STAKE_BY_ID } from '../data/swarmStakes.js';
import { normalizeThreatIds } from '../data/swarmThreats.js';
import { SURVIVAL_MUTATOR_BY_ID } from '../data/survivalMutators.js';


const BLACK_BOX_MAX_SAMPLES = 480;
const roundDec = (v, places) => { const f = 10 ** places; return Math.round(v * f) / f; };

/**
 * The wreck's black-box tape (AIR-01): the last seconds of the death as a short pose
 * track — the pilot's path (x,z) and the nearest other hull's path (bx,bz), quantized
 * so the same tape canonicalizes to the same text on every machine. Unknown content
 * must never become another ship's tape.
 */
export function normalizeBlackBoxTape(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
  const samples = Array.isArray(input.samples) ? input.samples : null;
  if (!samples || samples.length < 2 || samples.length > BLACK_BOX_MAX_SAMPLES) return null;
  const durationS = Number(input.durationS);
  const hullLength = Number(input.hullLength);
  if (!Number.isFinite(durationS) || durationS <= 0 || durationS > 60
    || !Number.isFinite(hullLength) || hullLength <= 0) return null;
  const clean = [];
  for (const sample of samples) {
    const x = Number(sample?.x), z = Number(sample?.z);
    const bx = Number(sample?.bx), bz = Number(sample?.bz);
    if (!Number.isFinite(x) || !Number.isFinite(z) || !Number.isFinite(bx) || !Number.isFinite(bz)) return null;
    clean.push({ x: roundDec(x, 1), z: roundDec(z, 1), bx: roundDec(bx, 1), bz: roundDec(bz, 1) });
  }
  const tape = { durationS: roundDec(durationS, 2), hullLength: roundDec(hullLength, 2), samples: clean };
  if (Number.isInteger(input.seed) && input.seed > 0 && input.seed <= 0xffffffff) tape.seed = input.seed;
  if (Number.isInteger(input.tick) && input.tick >= 0) tape.tick = input.tick;
  return tape;
}

/** The optional dead hull has its own version; unknown content must never become another ship. */
export function normalizeRunShareWreck(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)
    || (input.v !== 1 && input.v !== 2)
    || !SHIP_BY_ID.has(input.hullId) || !SECTOR_BY_ID.has(input.sectorId)
    || !Number.isFinite(input.pos?.x) || !Number.isFinite(input.pos?.z)
    || !Array.isArray(input.loadout) || input.loadout.length > 64) return null;
  const slots = new Set();
  const loadout = [];
  for (const entry of input.loadout) {
    if (!Number.isInteger(entry?.slotIndex) || entry.slotIndex < 0 || entry.slotIndex >= 64
      || slots.has(entry.slotIndex) || !FITTING_BY_ID.has(entry.defId)) return null;
    slots.add(entry.slotIndex);
    loadout.push({ slotIndex: entry.slotIndex, defId: entry.defId });
  }
  loadout.sort((a, b) => a.slotIndex - b.slotIndex);
  const wreck = {
    v: 1,
    sectorId: input.sectorId,
    pos: { x: input.pos.x, z: input.pos.z },
    hullId: input.hullId,
    livingHull: normalizeLivingHull(input.livingHull),
    loadout,
  };
  if (input.killReplay != null) {
    // Record version 2 exists to carry the black box; a malformed tape refuses the whole
    // wreck rather than silently shipping a hull that lost its recording.
    const tape = normalizeBlackBoxTape(input.killReplay);
    if (!tape) return null;
    wreck.v = 2;
    wreck.killReplay = tape;
  } else if (input.v === 2) return null;
  if (Number.isInteger(input.seed) && input.seed > 0 && input.seed <= 0xffffffff) wreck.seed = input.seed;
  return wreck;
}

export function runShareWreckId(wreck) {
  const canonical = stableShareJson(wreck);
  return `cross-run:${hash32(canonical).toString(16)}:${hash32('wreck:v1', canonical).toString(16)}`;
}

export const RUN_SHARE_PREFIX = 'SFC1';
export const GHOST_SHARE_PREFIX = 'SFG1';
export const SHARE_CODE_VERSION = 1;
const ORDINARY_SWARM_SHARE_VERSION = 2;

const B64_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
const B64_LOOKUP = (() => {
  const table = new Map();
  for (let i = 0; i < B64_ALPHABET.length; i += 1) table.set(B64_ALPHABET[i], i);
  return table;
})();

function utf8Encode(text) {
  if (typeof TextEncoder === 'function') return new TextEncoder().encode(text);
  const out = [];
  for (let i = 0; i < text.length; i += 1) {
    let code = text.charCodeAt(i);
    if (code < 0x80) { out.push(code); continue; }
    if (code >= 0xd800 && code <= 0xdbff && i + 1 < text.length) {
      const next = text.charCodeAt(i + 1);
      if (next >= 0xdc00 && next <= 0xdfff) {
        code = 0x10000 + ((code - 0xd800) << 10) + (next - 0xdc00);
        i += 1;
      }
    }
    if (code < 0x800) out.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f));
    else if (code < 0x10000) out.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f));
    else out.push(0xf0 | (code >> 18), 0x80 | ((code >> 12) & 0x3f), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f));
  }
  return Uint8Array.from(out);
}

function utf8Decode(bytes) {
  if (typeof TextDecoder === 'function') return new TextDecoder().decode(bytes);
  let out = '';
  for (let i = 0; i < bytes.length; i += 1) {
    const b = bytes[i];
    if (b < 0x80) { out += String.fromCharCode(b); continue; }
    if (b < 0xe0) { out += String.fromCharCode(((b & 0x1f) << 6) | (bytes[++i] & 0x3f)); continue; }
    if (b < 0xf0) {
      out += String.fromCharCode(((b & 0x0f) << 12) | ((bytes[++i] & 0x3f) << 6) | (bytes[++i] & 0x3f));
      continue;
    }
    const cp = ((b & 0x07) << 18) | ((bytes[++i] & 0x3f) << 12) | ((bytes[++i] & 0x3f) << 6) | (bytes[++i] & 0x3f);
    out += String.fromCharCode(0xd800 + ((cp - 0x10000) >> 10), 0xdc00 + ((cp - 0x10000) & 0x3ff));
  }
  return out;
}

function b64urlEncode(bytes) {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i];
    const b = i + 1 < bytes.length ? bytes[i + 1] : null;
    const c = i + 2 < bytes.length ? bytes[i + 2] : null;
    out += B64_ALPHABET[a >> 2];
    out += B64_ALPHABET[((a & 0x03) << 4) | (b == null ? 0 : b >> 4)];
    if (b != null) out += B64_ALPHABET[((b & 0x0f) << 2) | (c == null ? 0 : c >> 6)];
    if (c != null) out += B64_ALPHABET[c & 0x3f];
  }
  return out;
}

function b64urlDecode(text) {
  const remainder = text.length % 4;
  if (remainder === 1) return null;
  const lastValue = text.length ? B64_LOOKUP.get(text.at(-1)) : 0;
  const unusedBits = remainder === 2 ? 4 : remainder === 3 ? 2 : 0;
  if (unusedBits && (lastValue === undefined || (lastValue & ((1 << unusedBits) - 1)) !== 0)) {
    return null;
  }
  const out = [];
  let acc = 0;
  let bits = 0;
  for (let i = 0; i < text.length; i += 1) {
    const v = B64_LOOKUP.get(text[i]);
    if (v === undefined) return null;
    acc = (acc << 6) | v;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out.push((acc >> bits) & 0xff);
    }
  }
  return Uint8Array.from(out);
}

/** Canonical JSON: sorted object keys, no whitespace, so the checksum is machine-stable. */
export function stableShareJson(value) {
  if (value === null) return 'null';
  const kind = typeof value;
  if (kind === 'number') return Number.isFinite(value) ? JSON.stringify(value === 0 ? 0 : value) : 'null';
  if (kind === 'string' || kind === 'boolean') return JSON.stringify(value);
  if (kind !== 'object') return 'null';
  if (Array.isArray(value)) {
    let out = '[';
    for (let i = 0; i < value.length; i += 1) {
      if (i) out += ',';
      out += stableShareJson(value[i]);
    }
    return out + ']';
  }
  const keys = Object.keys(value).sort();
  let out = '{';
  let first = true;
  for (const key of keys) {
    const child = value[key];
    if (child === undefined) continue;
    if (!first) out += ',';
    first = false;
    out += JSON.stringify(key) + ':' + stableShareJson(child);
  }
  return out + '}';
}

function shareChecksum(prefix, payloadJson) {
  return hash32('spaceface-share-v1', prefix, payloadJson).toString(16).padStart(8, '0');
}

/**
 * Encode a payload object as `<PREFIX>-<base64url>-<checksum8>`. Returns null when the payload
 * cannot be represented (non-object input).
 */
export function encodeShareBlock(prefix, payload) {
  if (typeof prefix !== 'string' || !prefix) return null;
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return null;
  const json = stableShareJson(payload);
  return `${prefix}-${b64urlEncode(utf8Encode(json))}-${shareChecksum(prefix, json)}`;
}

/**
 * Decode a share block. Whitespace and line breaks inside the pasted text are stripped — a code
 * copied out of a wrapped chat line must still verify. Fails closed on a bad prefix, a malformed
 * payload, or a checksum mismatch.
 */
export function decodeShareBlock(text, expectedPrefix = null) {
  const raw = typeof text === 'string' ? text.replace(/\s+/g, '') : '';
  const firstDash = raw.indexOf('-');
  const lastDash = raw.lastIndexOf('-');
  if (firstDash <= 0 || lastDash <= firstDash + 1) {
    return { ok: false, error: 'not a share code' };
  }
  const prefix = raw.slice(0, firstDash);
  if (expectedPrefix && prefix !== expectedPrefix) {
    return { ok: false, error: `expected a ${expectedPrefix} code`, prefix };
  }
  const body = raw.slice(firstDash + 1, lastDash);
  const checksum = raw.slice(lastDash + 1);
  if (!/^[0-9a-fA-F]{8}$/.test(checksum)) {
    return { ok: false, error: 'checksum missing or malformed', prefix };
  }
  const bytes = b64urlDecode(body);
  if (!bytes) return { ok: false, error: 'payload is not valid base64url', prefix };
  let payload;
  try {
    payload = JSON.parse(utf8Decode(bytes));
  } catch {
    return { ok: false, error: 'payload is not valid JSON', prefix };
  }
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return { ok: false, error: 'payload is not an object', prefix };
  }
  const canonical = stableShareJson(payload);
  if (shareChecksum(prefix, canonical) !== checksum.toLowerCase()) {
    return { ok: false, error: 'checksum mismatch — the code is corrupted or truncated', prefix };
  }
  return { ok: true, prefix, payload };
}

/* ------------------------------------------------------------------------- *
 * Run share spec: the whole launch identity of a Crucible run.
 *
 *   v  codec version (1)
 *   s  seed (uint32, 1..0xffffffff)
 *   r  ruleset ('swarm', 'block', …; the folded Gauntlet's 'scored' is refused, see below)
 *   a  arenaId
 *   k  starterId  — the door's starter package; resolves hull + loadout
 *   h  hullId     — kept alongside k so a build that retired the package can still reproduce
 *   l  loadout    — [[slotIndex, defId], …] sorted by slot
 *   m  mutators   — sorted unique challenge mutator ids
 *   d  dailyDateKey  (optional; the shared run settles onto that date's board)
 *   w  weeklyMutatorId (optional)
 *   g  ghostHash  (optional uint32 — the exporter's ghost tape hash; resolves only if the
 *      receiving machine also imported the ghost block)
 *   u  luckSeed (optional uint32, 1..0xffffffff, v1 only — the run's own luck: which cards, drops
 *      and crates it dealt. Absent means that luck came from the seed, as in every older code.)
 *   t  swarmStake (optional — the swarm's purse/pressure contract; swarm only)
 *   e  versioned dead hull (optional; exact global position, scars and final fitted modules)
 *   z  zeroScrapOpening (optional, v1 finished-run codes — the launch began at zero Scrap)
 *   q  swarmThreats (optional, v1 finished-run codes — the Threat wager the launch flew under)
 *   o  openingLesson (optional, v1 finished-run codes — the one-enemy opening)
 *      q/o/z let a settled run's code carry its opening rules beside the wreck and ghost
 *      fields above; codes written before them simply lack the keys and decode unchanged.
 *
 *   v=2 describes a bare Round 1 Swarm launch funded at zero. It adds q (Threat IDs) and
 *   o (optional one-enemy opening), and carries no prefit, dated challenge, ghost or wreck.
 *   Both versions also carry the build's sayable name (optional `buildName`, a plain string of
 *   at most 64 chars) when the writer knew one; the checksum covers it like every other field.
 *   Cosmetic only: a missing, blank, overlong or non-string name reads as no name and never
 *   changes comparability. On an old build a named v1 code still decodes (its field-picking
 *   normalizer ignores the extra key, so the name is silently dropped); an old build meeting a
 *   named v2 code refuses it (its strict v2 key set has no `buildName`) — accepted, since the
 *   name is cosmetic.
 * ------------------------------------------------------------------------- */

function asId(value) {
  return typeof value === 'string' && value ? value : null;
}

function asUint(value) {
  const n = Number(value);
  if (!Number.isInteger(n) || n <= 0) return null;
  return n > 0xffffffff ? 0xffffffff : n >>> 0;
}

function asHash(value) {
  const n = Number(value);
  if (!Number.isInteger(n) || n < 0) return null;
  return n >>> 0;
}

function asDateKey(value) {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : null;
}

/** Authored build names are short; anything past this is not a name anyone wrote. */
const BUILD_NAME_MAX_LENGTH = 64;

/** The build's sayable name, or null: a non-string, blank or overlong name is no name, never a refusal. */
function asBuildName(value) {
  if (typeof value !== 'string') return null;
  const name = value.trim();
  return name && name.length <= BUILD_NAME_MAX_LENGTH ? name : null;
}

const ORDINARY_SWARM_SHARE_KEYS = new Set(['v', 's', 'r', 'a', 'k', 'h', 't', 'm', 'q', 'o', 'buildName']);

function normalizeOrdinarySwarmShare(src) {
  const seed = src.s ?? src.seed;
  const ruleset = src.r ?? src.ruleset;
  const arenaId = src.a ?? src.arenaId;
  const hullId = src.h ?? src.hullId;
  const starterId = src.k ?? src.starterId;
  const stake = src.t ?? src.stake;
  const mutators = src.m ?? src.mutators ?? [];
  const threats = src.q ?? src.swarmThreats ?? [];
  const lesson = src.o ?? src.openingLesson ?? false;
  if (!Number.isInteger(seed) || seed < 1 || seed > 0xffffffff || ruleset !== 'swarm'
    || !SHIP_BY_ID.has(hullId) || starterId !== `hull:${hullId}` || !Object.hasOwn(SWARM_STAKE_BY_ID, stake)
    || !SWARM_LADDER_ARENA_ORDER.includes(arenaId)
    || !Array.isArray(mutators) || mutators.some(id => typeof id !== 'string' || !Object.hasOwn(SURVIVAL_MUTATOR_BY_ID, id))
    || !Array.isArray(threats) || threats.includes('thin_purse') || normalizeThreatIds(threats).length !== threats.length
    || typeof lesson !== 'boolean' || (lesson && mutators.length > 0)
    || (src.loadout != null && (!Array.isArray(src.loadout) || src.loadout.length))
    || src.dailyDateKey != null || src.weeklyMutatorId != null || src.ghostHash != null || src.wreck != null) return null;
  const buildName = asBuildName(src.buildName);
  return { v: ORDINARY_SWARM_SHARE_VERSION, s: seed, r: ruleset, a: arenaId, k: starterId, h: hullId, t: stake,
    ...(mutators.length ? { m: [...new Set(mutators)].sort() } : {}),
    ...(threats.length ? { q: threats.slice() } : {}),
    ...(lesson ? { o: true } : {}),
    ...(buildName ? { buildName } : {}) };
}

/**
 * A code written before the Swarm rooms cut (ruling 12-08) names a room or ruleset that no longer
 * launches. Replaying it anywhere else would be a different run under the same code, so it is
 * refused by name — never silently re-pointed — and no build writes one again.
 */
function retiredShareRefusal(src) {
  const arenaId = asId(src.a != null ? src.a : src.arenaId);
  if (isRetiredSwarmRoom(arenaId)) {
    const row = COMBAT_LAB_ARENAS.find(arena => arena.id === arenaId);
    const name = row && row.label ? row.label : arenaId;
    return `This code was flown in ${name}, a room Swarm has closed — the attempt is not comparable.`;
  }
  if (asId(src.r != null ? src.r : src.ruleset) === SWARM_RETIRED_RULESET) {
    return 'This code was flown in the Gauntlet, which folded into Swarm — the attempt is not comparable.';
  }
  return null;
}

/** Normalize a loose spec into the canonical share payload. Null when no usable seed or a retired room. */
export function normalizeRunShareSpec(input) {
  const src = input && typeof input === 'object' ? input : {};
  if (retiredShareRefusal(src)) return null;
  if (src.v === ORDINARY_SWARM_SHARE_VERSION) {
    // buildName is exempt from the non-null rule: a corrupt one reads as absent
    // inside normalizeOrdinarySwarmShare and never refuses the whole code.
    return Object.keys(src).every(key => ORDINARY_SWARM_SHARE_KEYS.has(key)
      && (key === 'buildName' || src[key] != null))
      ? normalizeOrdinarySwarmShare(src) : null;
  }
  if (src.v == null && src.zeroScrapOpening === true) return normalizeOrdinarySwarmShare(src);
  const seed = asUint(src.s != null ? src.s : src.seed);
  if (seed == null) return null;
  const spec = { v: SHARE_CODE_VERSION, s: seed };
  const ruleset = asId(src.r != null ? src.r : src.ruleset);
  if (ruleset) spec.r = ruleset;
  const arenaId = asId(src.a != null ? src.a : src.arenaId);
  if (arenaId) spec.a = arenaId;
  const starterId = asId(src.k != null ? src.k : src.starterId);
  if (starterId) spec.k = starterId;
  const hullId = asId(src.h != null ? src.h : src.hullId);
  if (hullId) spec.h = hullId;
  const loadoutIn = src.l != null ? src.l : src.loadout;
  if (Array.isArray(loadoutIn) && loadoutIn.length) {
    const pairs = [];
    for (const entry of loadoutIn) {
      const slot = Array.isArray(entry) ? entry[0] : (entry && entry.slotIndex);
      const defId = Array.isArray(entry) ? entry[1] : (entry && entry.defId);
      if (!Number.isInteger(slot) || slot < 0 || typeof defId !== 'string' || !defId) continue;
      pairs.push([slot, defId]);
    }
    pairs.sort((a, b) => (a[0] - b[0]) || a[1].localeCompare(b[1]));
    if (pairs.length) spec.l = pairs;
  }
  const mutatorsIn = src.m != null ? src.m : src.mutators;
  if (Array.isArray(mutatorsIn) && mutatorsIn.length) {
    const seen = new Set();
    const list = [];
    for (const item of mutatorsIn) {
      const id = asId(item);
      if (!id || seen.has(id)) continue;
      seen.add(id);
      list.push(id);
    }
    list.sort();
    if (list.length) spec.m = list;
  }
  const dailyDateKey = asDateKey(src.d != null ? src.d : src.dailyDateKey);
  if (dailyDateKey) spec.d = dailyDateKey;
  const weeklyMutatorId = asId(src.w != null ? src.w : src.weeklyMutatorId);
  if (weeklyMutatorId) spec.w = weeklyMutatorId;
  const ghostHash = asHash(src.g != null ? src.g : src.ghostHash);
  if (ghostHash != null) spec.g = ghostHash;
  const luckSeed = src.u != null ? src.u : src.luckSeed;
  if (luckSeed != null) {
    // Another number would be another game under the same code, so never squeeze it into range.
    if (!isLuckSeed(luckSeed)) return null;
    spec.u = luckSeed;
  }
  const stake = asId(src.t != null ? src.t : src.stake);
  if (stake) spec.t = stake;
  const wreckIn = src.e != null ? src.e : src.wreck;
  if (wreckIn != null) {
    const wreck = normalizeRunShareWreck(wreckIn);
    if (!wreck) return null;
    spec.e = wreck;
  }
  // A settled run's opening rules ride the same envelope as the wreck/ghost fields: the
  // launch remembered slowly-funded zero-Scrap, the one-enemy lesson and the Threat wager,
  // and a pasted code must reopen the Round 1 that was actually flown. Absent keys (every
  // code written before this) enter no field and decode exactly as before.
  if (src.z === true || src.zeroScrapOpening === true) spec.z = true;
  const threatsIn = src.q != null ? src.q : src.swarmThreats;
  if (threatsIn != null) {
    const threats = normalizeThreatIds(threatsIn);
    if (threats.length) spec.q = threats;
  }
  if ((src.o != null ? src.o : src.openingLesson) === true) spec.o = true;
  // The finished-run envelope carries the build's sayable name too. An absent,
  // blank, overlong or non-string name simply enters no field.
  const buildName = asBuildName(src.buildName);
  if (buildName) spec.buildName = buildName;
  return spec;
}

/** Encode a run share spec. Null when the spec has no usable seed. */
export function encodeRunShareCode(spec) {
  const normalized = normalizeRunShareSpec(spec);
  if (!normalized) return null;
  return encodeShareBlock(RUN_SHARE_PREFIX, normalized);
}

/** Decode a run share code into a normalized spec: { ok, spec } or { ok:false, error }. */
export function decodeRunShareCode(code) {
  const res = decodeShareBlock(code, RUN_SHARE_PREFIX);
  if (!res.ok) return { ok: false, error: res.error || 'invalid run code' };
  const retired = retiredShareRefusal(res.payload);
  if (retired) return { ok: false, retired: true, error: retired };
  // NXB-020: the codec version IS the ruleset-compatibility id. A code from a different
  // envelope version must fail closed as non-comparable — never silently re-versioned
  // into a run the writer did not mean.
  const version = Number(res.payload && res.payload.v);
  if (res.payload.v === ORDINARY_SWARM_SHARE_VERSION) {
    const spec = normalizeRunShareSpec(res.payload);
    if (!spec) return { ok: false, error: 'This zero-Scrap code has unsupported starting rules — the attempt is not comparable.' };
    return { ok: true, spec };
  }
  if (version !== SHARE_CODE_VERSION) {
    return {
      ok: false,
      error: `code was written by codec v${Number.isInteger(version) ? version : '?'} — this build reads v${SHARE_CODE_VERSION} and v${ORDINARY_SWARM_SHARE_VERSION}; the attempt is not comparable`,
    };
  }
  if (res.payload.e != null && !normalizeRunShareWreck(res.payload.e)) {
    return { ok: false, error: 'This wreck code uses an unsupported ship record. Use a code from this version of the game.' };
  }
  const spec = normalizeRunShareSpec(res.payload);
  if (!spec) return { ok: false, error: 'code carries no run seed' };
  return { ok: true, spec };
}

const CHALLENGE_CODE_MAX = 512;

/**
 * A seed is not a replay. Comparable means the rules, arena, starter and mutators match.
 * Invalid or oversized text is refused without a spec the caller could apply.
 */
export function compareChallengeCodes(left, right) {
  const oversized = (typeof left === 'string' && left.length > CHALLENGE_CODE_MAX)
    || (typeof right === 'string' && right.length > CHALLENGE_CODE_MAX);
  if (oversized) return { ok: false, comparable: false, label: 'invalid', mutated: false };
  const a = decodeRunShareCode(left);
  const b = decodeRunShareCode(right);
  if (!a.ok || !b.ok) return { ok: false, comparable: false, label: 'invalid', mutated: false };
  const af = runShareSpecFields(a.spec);
  const bf = runShareSpecFields(b.spec);
  const sameRules = af.ruleset === bf.ruleset
    && af.arenaId === bf.arenaId
    && af.starterId === bf.starterId
    && JSON.stringify(af.mutators) === JSON.stringify(bf.mutators)
    && JSON.stringify(af.loadout) === JSON.stringify(bf.loadout)
    && af.zeroScrapOpening === bf.zeroScrapOpening
    && (!af.zeroScrapOpening || (af.stake === bf.stake && af.openingLesson === bf.openingLesson
      && JSON.stringify(af.swarmThreats) === JSON.stringify(bf.swarmThreats)));
  if (!af.ruleset || !bf.ruleset) {
    return { ok: true, comparable: false, label: 'non-comparable', reason: 'seed_is_not_replay', mutated: false };
  }
  return {
    ok: true,
    comparable: sameRules,
    label: sameRules ? 'comparable' : 'non-comparable',
    mutated: false,
  };
}

/** Long-form field names for callers that want the door's vocabulary. */
export function runShareSpecFields(spec) {
  const s = spec && typeof spec === 'object' ? spec : {};
  const zeroScrapOpening = s.v === ORDINARY_SWARM_SHARE_VERSION || s.z === true;
  return {
    seed: Number.isInteger(s.s) ? s.s >>> 0 : null,
    ruleset: asId(s.r),
    arenaId: asId(s.a),
    starterId: asId(s.k),
    hullId: asId(s.h),
    loadout: Array.isArray(s.l) ? s.l.map((pair) => ({ slotIndex: pair[0], defId: pair[1] })) : [],
    mutators: Array.isArray(s.m) ? s.m.slice() : [],
    dailyDateKey: asDateKey(s.d),
    weeklyMutatorId: asId(s.w),
    ghostHash: asHash(s.g),
    stake: asId(s.t),
    ...(isLuckSeed(s.u) ? { luckSeed: s.u } : {}),
    ...(zeroScrapOpening ? {
      zeroScrapOpening: true, swarmThreats: Array.isArray(s.q) ? s.q.slice() : [], openingLesson: s.o === true,
    } : {}),
    ...(!zeroScrapOpening && Array.isArray(s.q) && s.q.length ? { swarmThreats: s.q.slice() } : {}),
    ...(!zeroScrapOpening && s.o === true ? { openingLesson: true } : {}),
    ...(asBuildName(s.buildName) ? { buildName: asBuildName(s.buildName) } : {}),
    ...(s.e != null ? { wreck: normalizeRunShareWreck(s.e) } : {}),
  };
}
