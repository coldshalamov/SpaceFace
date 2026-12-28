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

import { isPowerChargeEntity } from '../core/pickupKind.js';
import { volatileClassOf } from '../data/commodityVolatileClasses.js';

const FAMILY_FIELDS = ['defId', 'silhouette', 'lootTableId', 'enemyId', 'kind', 'payloadType', 'typeId'];

// buildVolatilePod varies the warning band's vertex colours, sharing the
// pressure shell and containment materials across all stamped commodities.
export function adventureVolatileCargoExemplar() {
  const commodityId = 'cmdty_fuel_cells';
  const hazard = volatileClassOf(commodityId);
  return {
    id: 'opening-spawn-warm:payload:volatile', type: 'payload', alive: true, radius: 3,
    pos: { x: 0, z: 0 }, prevPos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, rot: 0, flags: {},
    data: {
      kind: 'cargo', payloadType: 'jettisoned_cargo', jettisonedCargo: true, commodityId,
      volatileClass: hazard.id, volatileLamp: hazard.lamp,
    },
  };
}

// A dumped hold, a volatile bottle and the Candle Fleet cache can all carry
// kind='cargo', payloadType='jettisoned_cargo'. Only like bodies share admission.
export function cargoPayloadVisualId(data) {
  const type = data.payloadType;
  if (type !== 'jettisoned_cargo' && type !== 'yard_freight') return null;
  if (data.kind !== 'cargo' && data.kind !== 'payload') return null;
  if (data.authoredPayloadAssetId) return `${type}:authored:${data.authoredPayloadAssetId}`;
  if (data.packagedPropFile) {
    const file = String(data.packagedPropFile);
    const slot = data.packagedPropSlot || (file.startsWith('pods/') ? 'pod' : 'place');
    return `${type}:${slot}:${file}`;
  }
  if (data.assetRef) return `${type}:asset:${data.assetRef}`;
  if (data.distressBeacon || data.rescuePriority) return `${type}:rescue`;
  if (data.volatileClass || data.volatileLamp) {
    const hazard = volatileClassOf(data.commodityId);
    if (type === 'jettisoned_cargo' && data.kind === 'cargo' && data.jettisonedCargo === true
        && hazard && hazard.id === data.volatileClass && hazard.lamp === data.volatileLamp
        && !data.packagedPropSlot && !data.hazardTotem && !data.foldAberrant
        && !data.homesteadModule && !data.supplyCargo && !data.rigWorkshop && !data.lanternWardId) {
      return 'jettisoned_cargo:volatile';
    }
    return `${type}:other-volatile:${data.volatileClass}:${data.volatileLamp}`;
  }
  return `${type}:tow`;
}

// combat.js adds kind='payload' to live drops. The spawnable warm builds the same
// visuals without that tag. Each authored Brood remain has its own builder.
export function combatPayloadVisualId(data) {
  if (data.kind && data.kind !== 'payload') return null;
  if (data.payloadType === 'charge_cell') return 'charge_cell';
  if (data.payloadType === 'brood_remains' && data.broodRemain?.kind) {
    return `brood_remains:${data.broodRemain.kind}`;
  }
  return null;
}

// Swarm supply uses the same repair cell and plain gem as the spawnable warm.
// Floor shops instead fit a gun or replace the gem with a packaged fixture.
function pickupVisualKind(entity, data) {
  if (data.kind === 'swarm_floor_pad') {
    const pad = data.swarmFloorPad;
    return pad?.kind === 'wall_gun'
      ? `swarm_floor_pad:${data.packagedPropFile}:${pad.defId}`
      : `swarm_floor_pad:${data.packagedPropSlot}:${data.packagedPropFile}`;
  }
  if (data.kind !== 'swarm_repair' && data.kind !== 'swarm_supply_pod') return data.kind;
  if (data.volatileClass || data.volatileLamp || data.packagedPropFile || data.assetRef
      || isPowerChargeEntity(entity)) return data.kind;
  if (data.kind === 'swarm_repair') return 'repair_canister';
  if (data.commodityId || data.swarmRepair || data.repairCanister || data.freightCustodyPod
      || data.swarmDrop) return data.kind;
  return 'commodity';
}

export function bodyAdmissionFamilyKey(entity) {
  if (!entity || typeof entity.type !== 'string') return null;
  const data = entity.data || {};
  const payload = entity.type === 'payload' && (combatPayloadVisualId(data) || cargoPayloadVisualId(data));
  const kind = payload ? null : entity.type === 'pickup' ? pickupVisualKind(entity, data) : data.kind;
  let key = entity.type;
  let identified = false;
  for (const field of FAMILY_FIELDS) {
    const value = field === 'kind' ? kind
      : payload && field === 'payloadType' ? payload : data[field];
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
