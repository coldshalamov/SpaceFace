// Activity ownership and membership events. Spawn, type and retirement producers do not run the classifier.
import { occupantLifeOf } from '../core/entity.js';
import { markFixedWall } from '../core/fixedWalls.js';
import { ActivityFactLedger } from './activityFactLedger.js';

const RUNTIMES = new WeakMap();
// entityIndex -> state, so core's type-lane sync (which holds only the index) can
// reach the state whose incremental activity owner must reclassify the flipped body.
const STATES_BY_INDEX = new WeakMap();
const PRESENTATION_MIRRORS = new WeakSet();

// Bind the exact entity table. It stays a mirror after a worker error, and the
// in-process boot fallback replaces it with its own authoritative table.
export function registerActivityPresentationMirror(entities) {
  PRESENTATION_MIRRORS.add(entities);
}

const EMPTY_OWNER_JOURNAL = Object.freeze([]);
function newActivityOwner() {
  return {
    seeded: false,
    sectorId: undefined,
    listRef: null,
    roster: null,
    records: new Map(),
    // What a pass walks: every record except walls at rest. Its order is simulation
    // order. A replacement goes to the end and is visited there even during a sweep.
    awake: [], order: 0,
    // Records at rest off the walked list. `soon` holds the walls the pilot could reach soon;
    // `pieces` holds still loose pieces, which the owner asks one short question each pass.
    parked: new Set(), soon: [], pieces: [],
    owners: new Map(),
    // Ordered producer journal: every membership/life cause keyed by the actual
    // body reference plus its occupant life, drained in append order at the next
    // owner pass. Pin facts are not journaled here — rebuildPinFacts diffs them
    // centrally into the pass-local journal instead (no parallel pin journal).
    journal: [],
    // Set when a producer cause could not be keyed by body+id at append time
    // (see journalOwnerLife): the next drain treats the tick as uncovered.
    journalUncoveredPending: false,
    passNo: 0, seedVisits: 0, reseeds: 0,
    // The projectile store owns ordinary gunfire. Count its live rows while
    // reading threats and retain only possible releases until the journal drains.
    boundShots: 0, unclaimed: [],
    facts: new ActivityFactLedger(),
    collisionPrev: new Set(), collisionNext: new Set(), forceParts: new Set(),
    touched: new Set(), candidates: [],
    lastMembership: null,
    sourceIndex: null,
    sourceEpoch: null,
    lastListLength: -1,
    lastTick: -1,
    quiet: { travel: 0, reach: 0, x: 0, z: 0, geometry: -1, horizon: 0, marks: 0 },
    // Counter semantics (honest scope): evaluated = full classifications in the
    // incremental sweep; recordVisits = records examined by that sweep (full
    // walk roster-wide, clean journal passes candidate-only — seed not counted,
    // classifyVisits owns seed); totalVisits = traversal charged at the
    // measured sites only: pin-fact roster scans in rebuildPinFacts (aiShips/
    // entityList, projectiles, Gyre hulls), affected bodies, physical interests,
    // damage maps and fact comparison (ActivityFactLedger.markChanged) in owner
    // passes and seed, removeActive indexOf searches (charged at full list
    // length), unclaimed row checks, the occupancy pre-retire, the producer settled-bit
    // examination, the discovery candidate scan, lane compaction, plus every
    // sweep visit recordVisits counts. A clean journal pass can therefore show
    // small recordVisits while totalVisits includes its roster pin scan.
    // Explicitly NOT measured here: tier-list insert/remove binary search and
    // splice shifts, candidate and seed sorts, the seed classifyWorld roster
    // walk (classifyVisits owns it), rebuildPinFacts' attachments walk and
    // damage-trace walk and the
    // presentation/lean lanes. journalEntries = appended producer entries
    // after consecutive-duplicate collapse; fullReconciles = passes whose
    // discovery ran because a journal cause was uncovered, occupancy/roster
    // accounting mismatched, or a released shot needed rediscovery.
    stats: { evaluated: 0, settled: 0, spawns: 0, despawns: 0, journalEntries: 0, fullReconciles: 0, recordVisits: 0, quiet: 0, totalVisits: 0 },
  };
}

function activityOwnerForEvent(state) {
  if (!state || typeof state !== 'object') return null;
  if (state.entities && PRESENTATION_MIRRORS.has(state.entities)) return null;
  const runtime = RUNTIMES.get(state);
  if (!runtime) return null;
  return runtime.owner || (runtime.owner = newActivityOwner());
}

/**
 * Append one ordered journal entry keyed by the actual body plus its occupant
 * life. Consecutive duplicates (same body, life and cause) collapse so a
 * producer that re-asks on every refresh cannot grow the journal unboundedly;
 * distinct causes for one body keep their order.
 */
function journalOwnerLife(owner, entity, cause) {
  if (!owner) return false;
  if (!entity || entity.id == null || (entity.alive === false && (cause === 'spawn' || cause === 'type'))) {
    // Unplaceable cause: fail closed. The next drain sees the pending flag
    // and runs full discovery instead of silently dropping the invalidation.
    owner.journalUncoveredPending = true;
    return false;
  }
  const life = occupantLifeOf(entity);
  const journal = owner.journal || (owner.journal = []);
  const last = journal[journal.length - 1];
  if (last && last.body === entity && last.life === life && last.cause === cause) return true;
  journal.push({ body: entity, id: entity.id, life, cause });
  owner.stats.journalEntries = (owner.stats.journalEntries | 0) + 1;
  return true;
}

// The drain validates occupant life before changing any activity record.
// A death is observable before deferred removal. Unreported flips retire at the next boundary.
export function noteActivityEntitySpawned(state, entity) {
  return journalOwnerLife(activityOwnerForEvent(state), entity, 'spawn');
}

export function noteActivityEntityRetired(state, entity) {
  return journalOwnerLife(activityOwnerForEvent(state), entity, 'retire');
}

export function noteActivityEntityDied(state, entity) {
  markFixedWall(entity);
  return journalOwnerLife(activityOwnerForEvent(state), entity, 'death');
}

export function noteActivityEntityTypeChanged(state, entity) {
  return journalOwnerLife(activityOwnerForEvent(state), entity, 'type');
}

/** Index-keyed entry for core's type-lane sync, which holds the index but not the state. */
export function noteActivityEntityTypeChangedForIndex(index, entity) {
  if (!index) return false;
  const state = STATES_BY_INDEX.get(index);
  if (!state) return false;
  // A missing body routes through the state-keyed feed, setting uncovered.
  return noteActivityEntityTypeChanged(state, entity);
}

/** True when `state` is the render lane's mirror of the worker's world (never the sim authority). */
export function isActivityPresentationMirror(state) {
  return !!(state && state.entities && PRESENTATION_MIRRORS.has(state.entities));
}

export {
  RUNTIMES, STATES_BY_INDEX, PRESENTATION_MIRRORS, EMPTY_OWNER_JOURNAL, newActivityOwner,
  journalOwnerLife,
};
