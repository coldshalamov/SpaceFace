// A body whose program family has already linked this run does not need to be hidden while its
// own admission walks the compile lanes. Spawns used to latch pipelinesPending the moment they
// mounted, so a crowded round showed its bodies one compile beat at a time (600 ms+ undrawn on
// the T4). Bloom's per-material draw guard still skips any individual material that has not
// linked, so releasing the hide for a known family costs nothing but never shows a link stall.
//
// A family is (entity type, hull/pickup/payload identity). The ledger is fed by the roster
// prewarm and the between-round stock reserve (exemplars of the exact archetypes the run can
// field) and by the first live body of a family that finishes admission. When a family becomes
// known, every sibling still waiting on its own admission is released at once.

const FAMILY_FIELDS = ['defId', 'silhouette', 'lootTableId', 'enemyId', 'kind', 'payloadType', 'typeId'];

export function bodyAdmissionFamilyKey(entity) {
  if (!entity || typeof entity.type !== 'string') return null;
  const data = entity.data || {};
  let key = entity.type;
  let identified = false;
  for (const field of FAMILY_FIELDS) {
    const value = data[field];
    if (value === undefined || value === null || value === '') { key += '|'; continue; }
    identified = true;
    key += `|${String(value)}`;
  }
  return identified ? key : null;
}

/** Only hulls, drones and drops share a program family by archetype; rocks have their own lane. */
const FAMILY_TYPES = new Set(['ship', 'drone', 'pickup', 'payload', 'mine', 'vectormine']);

export function bodyFamilyApplies(entity) {
  return !!entity && FAMILY_TYPES.has(entity.type);
}

export function createBodyFamilyLedger() {
  let epoch = null;
  const admitted = new Set();
  const waiting = new Map();

  const sync = (nextEpoch) => {
    if (epoch === nextEpoch) return;
    epoch = nextEpoch;
    admitted.clear();
    waiting.clear();
  };

  const release = (subject) => {
    if (subject && subject.userData) subject.userData.sfFamilyAdmitted = true;
  };

  return {
    /** True when the family already linked in this epoch (generation + context). */
    isAdmitted(key, nextEpoch) {
      sync(nextEpoch);
      return key != null && admitted.has(key);
    },
    /** Track a body waiting on its own admission so a sibling's success can release it. */
    wait(key, nextEpoch, subject) {
      sync(nextEpoch);
      if (key == null || !subject) return;
      let set = waiting.get(key);
      if (!set) { set = new Set(); waiting.set(key, set); }
      set.add(subject);
    },
    forget(key, nextEpoch, subject) {
      sync(nextEpoch);
      const set = key == null ? null : waiting.get(key);
      if (!set) return;
      set.delete(subject);
      if (set.size === 0) waiting.delete(key);
    },
    /** The family linked: mark it known and release every sibling still latched. */
    noteAdmitted(key, nextEpoch) {
      sync(nextEpoch);
      if (key == null) return 0;
      admitted.add(key);
      const set = waiting.get(key);
      if (!set) return 0;
      let released = 0;
      for (const subject of set) { release(subject); released += 1; }
      waiting.delete(key);
      return released;
    },
    release,
    size() { return admitted.size; },
  };
}
