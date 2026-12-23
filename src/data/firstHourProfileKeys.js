// Every additive save key the first-hour programme introduces has one owner here.
//
// `store` names the record that owns the key:
//   crucible_meta — the Swarm meta record behind `sf.save.crucible_meta`, normalized by
//                   `migrateProfile` in src/systems/survivalRecords.js;
//   mission_save  — the Adventure mission bag (`state.missions`), normalized by
//                   `normalizeFirstHourMissionRows` in src/systems/missions.js;
//   profile       — the shared profile record in src/save/profileSettings.js.
//
// A row is additive: `default` is both the value a missing key receives and the shape
// validator (number = non-negative integer, object = plain object with those keys, empty
// object = open map with no fixed keys). No per-job migration and no save version bump:
// every older save loads and gains the row. A job that needs a new first-hour key adds one
// row here; it must not add a second normalizer. `saveOnly: true` marks progress a future
// system may write during play but no gameplay reads: the replay snapshot leaves it out of
// the canonical hash. A `mission_save` row without that flag is sim state and stays in.

const NO_DEEDS = Object.freeze({ relics: 0, wanted: 0, claims: 0, hulls: 0, deaths: 0, pitBosses: 0 });

const SEED_ROWS = Object.freeze([
  Object.freeze({ key: 'completedFirstHour', store: 'profile', default: false }),
  // How many times each enemy tell's answer chip has shown on this profile ({ FLYBY: 2, … }): the
  // fight glass names a kind's answer the first two times it attacks, then never (FX-HUD-FIGHT-TIER).
  Object.freeze({ key: 'tellsAnswered', store: 'profile', default: Object.freeze({}) }),
  // `ranks` is the build's own cards (`{cardId: rank}`), so the Adventure rig screen can price
  // what the pilot has yet to hold. A profile saved before it rode the record loads with none.
  Object.freeze({ key: 'bestSwarmBuild', store: 'profile', default: Object.freeze({ name: '', score: 0, ranks: Object.freeze({}), pending: false }) }),
  Object.freeze({ key: 'runsStarted', store: 'crucible_meta', default: 0 }),
  Object.freeze({
    key: 'verbsDone',
    store: 'crucible_meta',
    // The five number-row powers ride the same ledger so each Swarm lesson retires for good once
    // the pilot has done its verb twice (PLAY-TEACH-BY-DOING). Additive: an older profile fills 0.
    default: Object.freeze({ rope: 0, throw: 0, tab: 0, tk: 0, pull: 0, shove: 0, pin: 0, bomb: 0, plow: 0 }),
  }),
  Object.freeze({ key: 'toolsSeen', store: 'crucible_meta', default: Object.freeze({}) }),
  Object.freeze({
    key: 'episodes',
    store: 'mission_save',
    saveOnly: true,
    default: Object.freeze({}),
  }),
  // What this pilot has done, in either door. Read by every speaker in src/data/cast.
  Object.freeze({ key: 'pilotDeeds', store: 'crucible_meta', default: NO_DEEDS }),
  // What Madame Kiln last knew of those deeds, and how many of each list she has used. Read by Kiln.
  Object.freeze({ key: 'kilnSeen', store: 'crucible_meta', default: Object.freeze({ deeds: NO_DEEDS, used: NO_DEEDS }) }),
  // The same record for every Adventure speaker ({ kael: { deeds, used, pending? } }). Read by
  // src/systems/castNotices.js and the bar.
  Object.freeze({ key: 'castSeen', store: 'mission_save', saveOnly: true, default: Object.freeze({}) }),
]);

export const FIRST_HOUR_PROFILE_KEYS = SEED_ROWS;

const ROWS_BY_STORE = new Map();
for (const row of SEED_ROWS) {
  if (!ROWS_BY_STORE.has(row.store)) ROWS_BY_STORE.set(row.store, []);
  ROWS_BY_STORE.get(row.store).push(row);
}
for (const rows of ROWS_BY_STORE.values()) Object.freeze(rows);

/** The frozen rows owned by one store, in table order. */
export function firstHourRowsFor(store) {
  return ROWS_BY_STORE.get(store) || Object.freeze([]);
}

function cloneDefault(value) {
  if (Array.isArray(value)) return value.map(cloneDefault);
  if (value && typeof value === 'object') {
    const out = {};
    for (const key of Object.keys(value)) out[key] = cloneDefault(value[key]);
    return out;
  }
  return value;
}

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/**
 * One value against its default shape. Missing keys receive the default; a value of the
 * wrong shape is dropped to the default; a shaped object keeps its known keys and fills the
 * missing ones (unknown keys are dropped); an open map (`{}` default) keeps every entry.
 */
function normalizeAgainstDefault(fallback, value) {
  if (typeof fallback === 'boolean') return typeof value === 'boolean' ? value : fallback;
  if (typeof fallback === 'number') {
    return Number.isInteger(value) && value >= 0 ? value : fallback;
  }
  if (Array.isArray(fallback)) {
    return Array.isArray(value) ? cloneDefault(value) : cloneDefault(fallback);
  }
  if (isPlainObject(fallback)) {
    if (!isPlainObject(value)) return cloneDefault(fallback);
    const out = {};
    const keys = Object.keys(fallback);
    if (keys.length === 0) {
      for (const key of Object.keys(value)) {
        // Never let a corrupted save walk into the prototype chain.
        if (key === '__proto__') continue;
        out[key] = value[key];
      }
      return out;
    }
    for (const key of keys) out[key] = normalizeAgainstDefault(fallback[key], value[key]);
    return out;
  }
  return value === undefined ? fallback : value;
}

/**
 * Return a copy of `record` with every first-hour row this store owns filled from the table.
 * Pure: the caller's record is never mutated; defaults are cloned per record so no two saves
 * share a bag. Never throws: a non-object record becomes a fresh bag.
 */
export function applyFirstHourDefaults(store, record) {
  const target = isPlainObject(record) ? { ...record } : {};
  for (const row of firstHourRowsFor(store)) {
    target[row.key] = normalizeAgainstDefault(row.default, target[row.key]);
  }
  return target;
}
