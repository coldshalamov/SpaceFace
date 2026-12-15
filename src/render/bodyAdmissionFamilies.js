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
  // Releasing a refitted player on an NPC sibling's shader receipt would
  // bypass its exact mounted-child and muzzle admission.
  return !!entity && !entity.isPlayer && FAMILY_TYPES.has(entity.type);
}

export const WRECK_PACKAGED_FILES = Object.freeze([
  'places/place_aftermath_aft_engine_section.glb',
  'places/place_aftermath_aft_cockpit_section.glb',
  'places/place_aftermath_aft_cargo_module.glb',
  'places/place_aftermath_wreck_corvette_turret.glb',
  'places/place_aftermath_aft_weapon_spar.glb',
  'places/place_aftermath_aft_pressure_tank.glb',
]);

// Wreck bodies that name one authored part (data.fractureVisual.partId) instead of a hull.
// Row 547 W-COLOSSI widened the whitelist past the armor slab: a colossus plate names the
// piece its silhouette actually reads as — a door is a cargo module, an emitter is a turret,
// a coupling node is an engine section — never a hash-picked aftermath piece.
export const WRECK_PART_FILES = Object.freeze({
  place_aftermath_aft_armor_slab: 'places/place_aftermath_aft_armor_slab.glb',
  place_aftermath_aft_cargo_module: 'places/place_aftermath_aft_cargo_module.glb',
  place_aftermath_aft_cockpit_section: 'places/place_aftermath_aft_cockpit_section.glb',
  place_aftermath_aft_engine_section: 'places/place_aftermath_aft_engine_section.glb',
  place_aftermath_aft_pressure_tank: 'places/place_aftermath_aft_pressure_tank.glb',
  place_aftermath_aft_radiator_panel: 'places/place_aftermath_aft_radiator_panel.glb',
  place_aftermath_aft_weapon_spar: 'places/place_aftermath_aft_weapon_spar.glb',
  place_aftermath_wreck_corvette_turret: 'places/place_aftermath_wreck_corvette_turret.glb',
});

// ANI-08: overkill-fractured hulls resolve authored fragment GLBs keyed by the victim's def —
// a forward-canopy shear tears the authored nose shell off, the remainder is the aft mass —
// instead of the whole-ship hulk or a generic aftermath piece. Entries are gated per seam id:
// a 'Port Stabilizer Break' offcut is a lateral spar piece, and drawing a bow silhouette for
// it reads as the wrong hull section; ungated seams fall back to generic resolution. Each
// entry also carries its authored share of the victim's envelope so pieces fit by length,
// not the mass-derived collision radius. Fragment files carry a sealed motion bank, so the
// same resolution also opts the entity into the node-graph attach path.
export const WRECK_FRAGMENT_FILES = Object.freeze({
  ship_wasp: Object.freeze({
    seam: Object.freeze({
      light_forward_canopy: Object.freeze({
        file: 'places/place_wasp_frag_bow.glb',
        lengthShare: 0.453,
      }),
    }),
    remainder: Object.freeze({
      '*': Object.freeze({
        file: 'places/place_wasp_frag_aft.glb',
        lengthShare: 0.747,
      }),
    }),
  }),
});

// Both the sector bank and the live wreck builder read this one table.
const fractureFiles = new Map(Object.entries(WRECK_FRAGMENT_FILES).map(([defId, table]) => [
  defId, Object.freeze([...new Set([...Object.values(table.seam || {}),
    ...Object.values(table.remainder || {})].map(entry => entry.file))]),
]));

export function fractureFragmentFilesForDef(defId) {
  return fractureFiles.get(defId) || null;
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
