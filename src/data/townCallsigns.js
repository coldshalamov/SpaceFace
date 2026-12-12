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
// lane numbers, berths, scales, plates and lists, never fantasy.
import { hash32 } from '../core/rng.js';

export const TOWN_CALLSIGN_MAX_CHARS = 14;

const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';

// Ceres refinery work-line: ore and shift nicknames with their weighed tonnage.
const CERES_NICKS = Object.freeze([
  'Scale', 'Ore', 'Shift', 'Tonne', 'Clamp', 'Bucket', 'Gantry', 'Sweep',
]);
// Dione working yard: the plate, the gram and the exact weight.
const DIONE_NICKS = Object.freeze([
  'Plate', 'Gram', 'Weigh', 'Toll', 'Yard', 'Exact', 'Ticket', 'Ledger',
]);
// Pallas drift market: quiet short names, counted low.
const PALLAS_NICKS = Object.freeze([
  'Low', 'Hush', 'Drift', 'Quiet', 'Fringe', 'Dim', 'Soft', 'Still',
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
    make(hash) {
      const lane = String((hash >>> 4) % 100).padStart(2, '0');
      return `H-${lane}${letterAt(hash, 16)}`;
    },
  }),
  // Ceres, the refinery: a work nickname and its tonnage suffix.
  ceres: Object.freeze({
    townId: 'ceres',
    pattern: '<nick>-<tonnes>T',
    make(hash) {
      const nick = CERES_NICKS[hash % CERES_NICKS.length];
      const tonnes = 1 + ((hash >>> 8) % 48);
      return `${nick}-${tonnes}T`;
    },
  }),
  // Tethys, freight dispatch: lane-and-berth tags from the junction yard.
  tethys: Object.freeze({
    townId: 'tethys',
    pattern: 'L<lane>-B<berth><letter>',
    make(hash) {
      const lane = 1 + (hash % 9);
      const berth = 1 + ((hash >>> 8) % 24);
      return `L${lane}-B${String(berth).padStart(2, '0')}${letterAt(hash, 16)}`;
    },
  }),
  // Dione, the working yard: a yard nickname and its plate letter.
  dione: Object.freeze({
    townId: 'dione',
    pattern: '<nick>-<plate>',
    make(hash) {
      const nick = DIONE_NICKS[hash % DIONE_NICKS.length];
      return `${nick}-${letterAt(hash, 8)}`;
    },
  }),
  // Pallas, the drift market: a quiet short name and a low count.
  pallas: Object.freeze({
    townId: 'pallas',
    pattern: '<nick>-<count>',
    make(hash) {
      const nick = PALLAS_NICKS[hash % PALLAS_NICKS.length];
      const count = 1 + ((hash >>> 8) % 9);
      return `${nick}-${count}`;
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
export function townCallsign(seed, shipIdentity, townId) {
  const style = townCallsignStyleFor(townId);
  const key = shipCallsignKey(shipIdentity);
  if (!style || !key) return null;
  const hash = hash32((seed >>> 0) || 1, 'town-callsign', style.townId, key);
  const callsign = style.make(hash);
  return callsign.length <= TOWN_CALLSIGN_MAX_CHARS ? callsign : callsign.slice(0, TOWN_CALLSIGN_MAX_CHARS);
}

/** Town callsign for a live traffic entity (its durable identity stamps it). */
export function townCallsignForEntity(entity, townId, seed = 1) {
  return townCallsign(seed, entity, townId);
}

export default TOWN_CALLSIGN_STYLES;
