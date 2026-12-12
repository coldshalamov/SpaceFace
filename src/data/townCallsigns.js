// fh2-d-radio-town-callsigns — each first-hour town names its ships in its own style.
//
// Pure data + pure readers, in the house style of src/data/pilotCallsigns.js and
// src/data/townRadioVoice.js: no DOM, no ambient randomness, no runtime state, no
// RNG draws. A callsign is a pure hash32 over (run seed, town, the ship's stable
// identity), so the same ship keeps one callsign across hails, rematerialisation
// and save/load — the traffic durable identity (world record / identity key) is
// the ship id, with the live entity id only as the fallback for unstamped hulls.
// pilotCallsigns.js keeps naming promoted pirate pilots (its own subject, with
// its own stamped record); traffic freighters, who had only the generic role
// desk name before, take the town callsign here — one naming path per subject,
// no second speaker system. Every callsign fits the comms name plate: at most
// fourteen characters, legible at the 12px floor. Neon clockwork throughout —
// lane numbers, berths, scales, plates and lists, never fantasy. Each town's
// pattern space is at least 2000 values (helios 2400, ceres 23976, tethys 5184,
// dione 57024, pallas 47520), and resolveTownCallsign below is the pure half of
// the collision guard: traffic keeps the last-12-hails window per town and the
// per-ship settled salt, so two different ships never answer to one plate name
// inside a hail window while the same ship keeps its name across hails.
import { hash32 } from '../core/rng.js';

export const TOWN_CALLSIGN_MAX_CHARS = 14;

const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';

// Ceres refinery work-line: ore and shift nicknames with their weighed tonnage
// (24 nicknames x tonnes 1-999 = 23976 values, longest "Crusher-999T" = 12 chars).
const CERES_NICKS = Object.freeze([
  'Scale', 'Ore', 'Shift', 'Tonne', 'Clamp', 'Bucket', 'Gantry', 'Sweep',
  'Belt', 'Kilo', 'Load', 'Sifter', 'Crusher', 'Mill', 'Slag', 'Ingot',
  'Furnace', 'Hopper', 'Press', 'Forge', 'Rotary', 'Anvil', 'Crude', 'Dross',
]);
// Dione working yard: the plate, the gram and the exact weight
// (24 nicknames x toll plates 01-99 x a plate letter = 57024 values).
const DIONE_NICKS = Object.freeze([
  'Plate', 'Gram', 'Weigh', 'Toll', 'Yard', 'Exact', 'Ticket', 'Ledger',
  'Bridge', 'Beam', 'Balance', 'Measure', 'Mass', 'Tare', 'Dock', 'Ramp',
  'Gate', 'Seal', 'Stamp', 'Tariff', 'Customs', 'Receipt', 'Invoice', 'Quay',
]);
// Pallas drift market: quiet short names, counted out loud on the open board
// (20 nicknames x counts 1-99 x a quiet letter = 47520 values).
const PALLAS_NICKS = Object.freeze([
  'Low', 'Hush', 'Drift', 'Quiet', 'Fringe', 'Dim', 'Soft', 'Still',
  'Calm', 'Slow', 'Faint', 'Pale', 'Mute', 'Idle', 'Grey', 'Thin',
  'Late', 'Far', 'Edge', 'Rim',
]);

function letterAt(hash, shift) {
  return LETTERS[(hash >>> shift) % LETTERS.length];
}

/** Style cards keyed by the town ids townRadioVoice.js owns. Each generator
 *  returns a callsign of at most TOWN_CALLSIGN_MAX_CHARS characters. */
export const TOWN_CALLSIGN_STYLES = Object.freeze({
  // Helios, the clean hub: H- plus a two-digit lane number and a letter.
  helios: Object.freeze({
    townId: 'helios',
    pattern: 'H-<lane><letter>',
    spaceSize: 100 * LETTERS.length,
    make(hash) {
      const lane = String((hash >>> 4) % 100).padStart(2, '0');
      return `H-${lane}${letterAt(hash, 16)}`;
    },
  }),
  // Ceres, the refinery: a work nickname and its tonnage suffix.
  ceres: Object.freeze({
    townId: 'ceres',
    pattern: '<nick>-<tonnes>T',
    spaceSize: CERES_NICKS.length * 999,
    make(hash) {
      const nick = CERES_NICKS[hash % CERES_NICKS.length];
      const tonnes = 1 + ((hash >>> 8) % 999);
      return `${nick}-${tonnes}T`;
    },
  }),
  // Tethys, freight dispatch: lane-and-berth tags from the junction yard.
  tethys: Object.freeze({
    townId: 'tethys',
    pattern: 'L<lane>-B<berth><letter>',
    spaceSize: 9 * 24 * LETTERS.length,
    make(hash) {
      const lane = 1 + (hash % 9);
      const berth = 1 + ((hash >>> 8) % 24);
      return `L${lane}-B${String(berth).padStart(2, '0')}${letterAt(hash, 16)}`;
    },
  }),
  // Dione, the working yard: a yard nickname, its toll-plate number and plate letter.
  dione: Object.freeze({
    townId: 'dione',
    pattern: '<nick>-<plate><letter>',
    spaceSize: DIONE_NICKS.length * 99 * LETTERS.length,
    make(hash) {
      const nick = DIONE_NICKS[hash % DIONE_NICKS.length];
      const plate = String(1 + ((hash >>> 8) % 99)).padStart(2, '0');
      return `${nick}-${plate}${letterAt(hash, 16)}`;
    },
  }),
  // Pallas, the drift market: a quiet short name, its count, and a low letter.
  pallas: Object.freeze({
    townId: 'pallas',
    pattern: '<nick>-<count>-<letter>',
    spaceSize: PALLAS_NICKS.length * 99 * LETTERS.length,
    make(hash) {
      const nick = PALLAS_NICKS[hash % PALLAS_NICKS.length];
      const count = 1 + ((hash >>> 8) % 99);
      return `${nick}-${count}-${letterAt(hash, 16)}`;
    },
  }),
});

export function townCallsignStyleFor(townId) {
  const key = String(townId || '').toLowerCase();
  return Object.hasOwn(TOWN_CALLSIGN_STYLES, key) ? TOWN_CALLSIGN_STYLES[key] : null;
}

/** The ship's stable identity for callsign hashing: its durable world record
 *  or identity key when stamped (traffic stamps both), else its entity id. */
export function shipCallsignKey(entityOrId) {
  if (entityOrId == null) return '';
  if (typeof entityOrId === 'string' || typeof entityOrId === 'number') return String(entityOrId);
  const data = entityOrId.data || {};
  const durable = data.worldRecordId || data.identityKey || entityOrId.worldRecordId || entityOrId.identityKey;
  if (typeof durable === 'string' && durable) return durable;
  if (durable != null && durable !== '') return String(durable);
  return entityOrId.id != null ? String(entityOrId.id) : '';
}

/**
 * The town-styled callsign for one ship: deterministic on (seed, townId,
 * ship identity) — the same ship mints the same callsign on any tick, in any
 * context, before or after a save boundary. Null for an unknown town or a
 * ship with no identity (no town voice, so no town callsign).
 */
export function townCallsign(seed, shipIdentity, townId, salt = 0) {
  const style = townCallsignStyleFor(townId);
  const key = shipCallsignKey(shipIdentity);
  if (!style || !key) return null;
  // Salt 0 keeps the original hash inputs exactly, so every unsalted ship (and
  // every town whose pattern did not widen) keeps its established callsign. A
  // positive salt is the collision guard below rehashing the same ship.
  const attempt = Number.isFinite(salt) && salt > 0 ? salt | 0 : 0;
  const hash = attempt > 0
    ? hash32((seed >>> 0) || 1, 'town-callsign', style.townId, key, `salt-${attempt}`)
    : hash32((seed >>> 0) || 1, 'town-callsign', style.townId, key);
  const callsign = style.make(hash);
  return callsign.length <= TOWN_CALLSIGN_MAX_CHARS ? callsign : callsign.slice(0, TOWN_CALLSIGN_MAX_CHARS);
}

/** Hails of one town inside which two different ships never share a callsign. */
export const TOWN_CALLSIGN_HAIL_WINDOW = 12;
/** Salted rehash attempts the guard may try before it keeps the last candidate. */
export const TOWN_CALLSIGN_MAX_ATTEMPTS = 4;

/**
 * The uniqueness guard, pure: given the town's recent voiced hails
 * ([{ townId, shipKey, callsign }], the traffic radio's last hails) and this
 * ship's previously settled salt, return the first candidate (from the
 * preferred salt upward, at most TOWN_CALLSIGN_MAX_ATTEMPTS tries) that no
 * DIFFERENT ship voiced inside the last TOWN_CALLSIGN_HAIL_WINDOW hails of
 * this town. Deterministic on (seed, town, ship, window, preferred salt): no
 * RNG draw, no wall time. The caller (traffic) voices the result and
 * remembers the settled salt per ship, so a salted ship keeps its salted name
 * on later hails. Returns { callsign, salt } or null like townCallsign.
 */
export function resolveTownCallsign(seed, shipIdentity, townId, recentVoiced = [], preferredSalt = 0) {
  const style = townCallsignStyleFor(townId);
  const key = shipCallsignKey(shipIdentity);
  if (!style || !key) return null;
  const window = (Array.isArray(recentVoiced) ? recentVoiced : [])
    .filter((row) => row && row.townId === style.townId && row.callsign)
    .slice(-TOWN_CALLSIGN_HAIL_WINDOW);
  const start = Number.isFinite(preferredSalt) && preferredSalt > 0 ? preferredSalt | 0 : 0;
  let chosen = null;
  for (let attempt = 0; attempt < TOWN_CALLSIGN_MAX_ATTEMPTS; attempt++) {
    const salt = start + attempt;
    const callsign = townCallsign(seed, key, style.townId, salt);
    chosen = { callsign, salt };
    const clash = window.some((row) => row.callsign === callsign && String(row.shipKey) !== key);
    if (!clash) break;
  }
  return chosen;
}

/** Town callsign for a live traffic entity (its durable identity stamps it). */
export function townCallsignForEntity(entity, townId, seed = 1) {
  return townCallsign(seed, entity, townId);
}

export default TOWN_CALLSIGN_STYLES;
