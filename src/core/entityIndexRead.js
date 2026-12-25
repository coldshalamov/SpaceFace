// One reader for the entity-index contract.
//
// entityIndex.js builds `state.entityIndex`; every other module answers "may I read the lanes yet,
// what membership version is this, and which lane did I ask for" here instead of repeating the
// marker + `ready` + `version` rule inline. Before this leaf the marker string appeared 233 times
// across 124 files and the version helper nine times, so a change to the contract silently turned
// every reader into a full entityList walk — correct but slower, and nothing raised an error.
//
// The module imports nothing (leaf): core owns the index, systems/UI/render read it through these
// functions, and coreSystem can import them without a cycle.
//
// Contract, exactly as entityIndex.js's ensureEntityIndex/repairEntityIndex/clearEntityIndex publish it:
// - `__spacefaceEntityIndexV1 === true` marks the object as an index. An object without the marker
//   is not an index; readers fall back to their entityList / entities walk.
// - `ready === true` means the lanes describe the live list. repairEntityIndex clears it when a lane
//   is missing and the next preStep rebuild sets it again; serving emptied buckets while unready
//   would diverge from the entityList domain the fallback readers use.
// - `version` is finite in every index entityIndex.js creates. It is the membership-version latch key.
//
// SF_QUERY_VERIFY=1 (or setEntityIndexReadVerify(true)) turns on the shape assertion: a marked
// index must carry a boolean `ready` and a finite `version`, and an object parked on
// state.entityIndex without the marker throws instead of silently disabling every lane reader.

function readVerifyEnv() {
  const proc = typeof process !== 'undefined' ? process : null;
  return !!(proc && proc.env && proc.env.SF_QUERY_VERIFY === '1');
}
let verifyContracts = readVerifyEnv();

/** Tests and the SF_QUERY_VERIFY harness flip the contract assertion without re-importing. */
export function setEntityIndexReadVerify(on) { verifyContracts = !!on; }

/**
 * True when `index` is an entity index (carries the marker). Takes the index object, not state —
 * for the rare caller that already holds one.
 */
export function entityIndexMarked(index) {
  return !!(index && index.__spacefaceEntityIndexV1 === true);
}

function verifyContract(index) {
  if (index.__spacefaceEntityIndexV1 !== true) {
    throw new Error('entityIndexRead: state.entityIndex exists without the entity-index marker; '
      + 'every lane reader would silently fall back to the full entityList walk (contract drift)');
  }
  if (index.ready !== true && index.ready !== false) {
    throw new Error(`entityIndexRead: entityIndex.ready must be a boolean, got ${typeof index.ready}`);
  }
  if (!Number.isFinite(index.version)) {
    throw new Error('entityIndexRead: entityIndex.version must be a finite number');
  }
}

/** The marked index object, or null when the state has no usable index. Ignores `ready`. */
export function entityIndexObject(state) {
  const index = state && state.entityIndex;
  if (!index) return null;
  if (verifyContracts) verifyContract(index);
  return index.__spacefaceEntityIndexV1 === true ? index : null;
}

/** True when the typed lanes are built and describe the live entity list. */
export function entityIndexReady(state) {
  const index = entityIndexObject(state);
  return !!(index && index.ready === true);
}

/**
 * Membership version of the index, or null when there is no index. Marker-only on purpose: the
 * version-latched caches that read this must see a number while a rebuild is republishing lanes,
 * exactly as the private copies it replaces did.
 */
export function entityIndexVersion(state) {
  const index = entityIndexObject(state);
  return index && Number.isFinite(index.version) ? index.version : null;
}

/**
 * The live lane array (ships, shipLike, bombs, payloads, stations, …) when the index is ready,
 * else null. Returns the live array — callers must not store or mutate it.
 */
export function entityIndexLane(state, lane) {
  if (typeof lane !== 'string') return null;
  const index = entityIndexObject(state);
  if (!index || index.ready !== true) return null;
  const list = index[lane];
  return Array.isArray(list) ? list : null;
}

/** A thing that exists and has not been marked dead. */
export const isAlive = (entity) => !!entity && entity.alive !== false;
