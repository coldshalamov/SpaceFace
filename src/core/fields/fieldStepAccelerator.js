// Shared spatial membership, cached body profiles, and zero-allocation force pass
// for src/systems/fields.js. Preserves the exact iteration order and floating-point
// arithmetic order of the field kernel and physical-effects admission path.

import { hasActiveSpatialHash, queryNearbyEntities } from '../spatialQuery.js';
import { nowNs } from '../simStepProfiler.js';
import { COMBAT_TABLE_FLAGS } from '../combatTable.js';
import { FIELD_KINDS, FIELD_COUPLING, FIELD_MAX_ACCEL } from '../../data/fields.js';
import { fieldContainsPoint, fieldAffectsBody, sampleFieldAcceleration } from './fieldKernel.js';
import { FIELD_EMITTER_TYPE } from './fieldReadModel.js';
import { isAnchoredPhysicalBody, isPhysicalMissionBody } from '../physicalResponse.js';
import { isDynamicPhysicsBodyEntity, resolvePhysicsBodySpec } from '../physicsAuthority.js';
import { queryAsteroidField } from '../../world/asteroidField.js';
import { SAUCER_ID } from '../../data/saucer.js';
import { ATTACK_TRAITS } from '../../data/attackTraits.js';
import { MODULES } from '../../data/modules.js';
import { WEAPONS } from '../../data/weapons.js';
import { indexedShipLikeScan, indexedTypeScan } from '../../world/livingWorldViews.js';
import { readRecentImpulseProvenance, recordImpulseProvenance, refreshAssistChainRoot } from '../../combat/impulseKernel.js';
import { deliverContinuousImpulseInto, deliverPhysicalImpulseDetailed, queryPhysicalBodies } from '../../combat/physicalEffects.js';
import { isFloorLawBody } from '../../data/arenaFloorLaw.js';

const AMBIENT_TERRAIN_TYPES = new Set(['asteroid', 'wreck', 'debris', 'payload', 'cargo_pod']);
const AMBIENT_TERRAIN_DRIFT_CAP_WU_S = 14;
const AMBIENT_TERRAIN_CONE_DRIFT_CAP_WU_S = 24;
const LOOSE_GATHER_TYPES = new Set(['pickup', 'wreck', 'payload', 'mine']);
const NON_ENV_BODY_TYPES = new Set(['ship', 'drone', 'projectile', 'station', 'gate', 'planet', 'structure', 'fx']);
const INERT_PASS_MATERIALS = new Set(['token', 'precursor_composite', 'mineral']);
const COMBAT_TABLE_GATHER_MASK = COMBAT_TABLE_FLAGS.SHIP | COMBAT_TABLE_FLAGS.PROJECTILE | COMBAT_TABLE_FLAGS.WRECK;
const COMBAT_HASH_MIN_COUNT = 48;
const MAX_DENSE_SLOT_ID = 65536;
const BOOST_COUPLE = Number.isFinite(FIELD_COUPLING.boostCouple) ? FIELD_COUPLING.boostCouple : 0.28;

// Precomputed trait/module/weapon lookup sets for zero-alloc per-tick gates.
const ORBIT_TRAIT_IDS = new Set();
for (let i = 0; i < ATTACK_TRAITS.length; i++) {
  const trait = ATTACK_TRAITS[i];
  const stack = trait && trait.stack;
  if (!Array.isArray(stack)) continue;
  for (let j = 0; j < stack.length; j++) {
    const entry = stack[j];
    if (entry && String(entry.target || '').startsWith('propagation.orbit')) {
      ORBIT_TRAIT_IDS.add(trait.id);
      break;
    }
  }
}

function defHasOrbitTrait(def) {
  if (!def || !Array.isArray(def.attackTraits)) return false;
  const traits = def.attackTraits;
  for (let i = 0; i < traits.length; i++) {
    const entry = traits[i];
    let id = null;
    if (typeof entry === 'string') id = entry;
    else if (Array.isArray(entry)) id = typeof entry[0] === 'string' ? entry[0] : null;
    else if (entry && typeof entry === 'object') id = entry.id || entry.traitId || null;
    if (id && ORBIT_TRAIT_IDS.has(id)) return true;
  }
  return false;
}

const ORBIT_CARRYING_IDS = new Set(ORBIT_TRAIT_IDS);
const PULL_COLLECTOR_IDS = new Set();
for (let i = 0; i < MODULES.length; i++) {
  const def = MODULES[i];
  if (!def || !def.id) continue;
  if (defHasOrbitTrait(def)) ORBIT_CARRYING_IDS.add(def.id);
  if (def.mods && Number.isFinite(def.mods.pullCollector) && def.mods.pullCollector > 0) {
    PULL_COLLECTOR_IDS.add(def.id);
  }
}
for (let i = 0; i < WEAPONS.length; i++) {
  const def = WEAPONS[i];
  if (!def || !def.id) continue;
  if (defHasOrbitTrait(def)) ORBIT_CARRYING_IDS.add(def.id);
  if (def.mods && Number.isFinite(def.mods.pullCollector) && def.mods.pullCollector > 0) {
    PULL_COLLECTOR_IDS.add(def.id);
  }
}

/** Zero-allocation fast check matching collectorFitted(state) (maxFittedModuleMod(..., 'pullCollector', 0) > 0). */
export function isCollectorFittedFast(state) {
  if (!PULL_COLLECTOR_IDS.size) return false;
  const entities = state && state.entities;
  if (!entities || typeof entities.get !== 'function') return false;
  const player = entities.get(state.playerId);
  const fittings = player && player.data && player.data.fittings;
  if (!Array.isArray(fittings) || fittings.length === 0) return false;
  for (let i = 0; i < fittings.length; i++) {
    if (PULL_COLLECTOR_IDS.has(fittings[i])) return true;
  }
  return false;
}

/**
 * Exact zero-allocation gate matching orbitNodeRuntime.couldHaveOrbit across all live ships/drones.
 * Returns true if any alive ship or drone currently carries an orbit-granting trait/module/weapon
 * (or inline weapon attackTraits), so syncOrbitRuntime only runs when a host could exist or nodes live.
 */
export function anyShipCouldHaveOrbitFast(state) {
  if (!ORBIT_CARRYING_IDS.size) return false;
  const list = indexedShipLikeScan(state);
  for (let i = 0, len = list.length; i < len; i++) {
    const entity = list[i];
    if (!entity || entity.alive === false) continue;
    const type = entity.type;
    if (type !== 'ship' && type !== 'drone') continue;
    const data = entity.data;
    const fittings = (data && Array.isArray(data.fittings))
      ? data.fittings
      : (Array.isArray(entity.fittings) ? entity.fittings : null);
    if (fittings) {
      for (let j = 0, fl = fittings.length; j < fl; j++) {
        if (ORBIT_CARRYING_IDS.has(fittings[j])) return true;
      }
    }
    const weapons = data && data.weapons;
    if (Array.isArray(weapons) && weapons.length > 0) {
      const w0 = weapons[0];
      if (typeof w0 === 'string') {
        if (ORBIT_CARRYING_IDS.has(w0)) return true;
      } else if (w0 && typeof w0 === 'object') {
        const wid = w0.defId || w0.id;
        if (typeof wid === 'string' && ORBIT_CARRYING_IDS.has(wid)) return true;
        if (Array.isArray(w0.attackTraits) && w0.attackTraits.length > 0) return true;
      }
    }
  }
  return false;
}

function finite(value, fallback = 0) {
  return Number.isFinite(value) ? value : fallback;
}

function positive(value, fallback) {
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

function compareEntityIds(a, b) {
  if (Number.isFinite(a) && Number.isFinite(b)) return a - b;
  const sa = String(a);
  const sb = String(b);
  return sa < sb ? -1 : sa > sb ? 1 : 0;
}

function compareSlotsByDist(a, b) {
  return (a.sortDistSq - b.sortDistSq) || compareEntityIds(a.id, b.id);
}

function compareSlotsByDistNumericId(a, b) {
  return (a.sortDistSq - b.sortDistSq) || (a.id - b.id);
}

function commodityMaterialCategory(id) {
  if (typeof id !== 'string' || !id) return null;
  if (id === 'cmdty_gate_handshake') return 'token';
  if (id === 'cmdty_unclassified_composite') return 'precursor_composite';
  if (id.startsWith('cmdty_ore_') || id.startsWith('cmdty_gem_')
    || id === 'cmdty_silicate' || id === 'cmdty_ice_water' || id === 'cmdty_volatiles') return 'mineral';
  return null;
}

function readMaterialCategoryFast(entity) {
  if (!entity) return null;
  if (typeof entity.materialCategory === 'string' && entity.materialCategory) return entity.materialCategory;
  const data = entity.data;
  if (data) {
    if (typeof data.materialCategory === 'string' && data.materialCategory) return data.materialCategory;
    if (data.machineToken) return 'token';
  }
  const commodity = (data && data.commodityId) || entity.commodityId;
  if (commodity) {
    const fromCommodity = commodityMaterialCategory(commodity);
    if (fromCommodity) return fromCommodity;
  }
  if (entity.type === 'asteroid') return 'mineral';
  return null;
}

function fieldExcludesMaterialFast(field, entity) {
  const category = readMaterialCategoryFast(entity);
  if (typeof category !== 'string' || !category) return false;
  const list = field.filters && field.filters.excludeMaterials;
  if (Array.isArray(list)) return list.includes(category);
  return INERT_PASS_MATERIALS.has(category);
}

function readOwnerIdFast(entity) {
  const data = entity && entity.data;
  if (data) {
    if (data.cargoIdentity && data.cargoIdentity.ownerId != null) return data.cargoIdentity.ownerId;
    if (data.playerJettisonOrigin && data.playerJettisonOrigin.ownerId != null) return data.playerJettisonOrigin.ownerId;
    if (data.ownerId != null) return data.ownerId;
  }
  return entity && entity.ownerId != null ? entity.ownerId : null;
}

function fieldAffectsSlot(field, slot, entity) {
  if (!slot.anchored && !slot.dynamic) return false;
  const filters = field.filters;
  if (!filters) return true;
  if (Array.isArray(filters.types) && !filters.types.includes(slot.type)) return false;
  if (filters.includeId != null && slot.id !== filters.includeId) return false;
  if (Number.isSafeInteger(filters.includeGeneration) && slot.gen !== filters.includeGeneration) return false;
  if (filters.excludeId != null && slot.id === filters.excludeId) return false;
  if (Array.isArray(filters.excludeIds) && filters.excludeIds.includes(slot.id)) return false;
  if (Array.isArray(filters.excludeTeams) && slot.team != null) {
    const st = String(slot.team);
    let matched = false;
    for (let i = 0; i < filters.excludeTeams.length; i++) {
      if (String(filters.excludeTeams[i]) === st) { matched = true; break; }
    }
    if (matched) return false;
  }
  if (Array.isArray(filters.excludeOwnerIds)) {
    const oid = readOwnerIdFast(entity);
    if (oid != null) {
      const so = String(oid);
      let matched = false;
      for (let i = 0; i < filters.excludeOwnerIds.length; i++) {
        if (String(filters.excludeOwnerIds[i]) === so) { matched = true; break; }
      }
      if (matched) return false;
    }
  }
  return true;
}

function fieldEnergisesBodyFast(field, isShipOrDrone, playerId) {
  if (!field) return false;
  if (field.ownerId != null) {
    return playerId != null && field.ownerId === playerId;
  }
  if (isShipOrDrone) return false;
  return field.tag !== 'environmental' && field.tag !== 'external';
}

function createEntitySlot() {
  return {
    entity: null,
    id: null,
    gen: null,
    pb: null,
    pbRev: -2,
    pbMass: undefined,
    pbDyn: undefined,
    pbAR: undefined,
    pbFR: undefined,
    dataRef: null,
    type: null,
    mass: undefined,
    radius: undefined,
    team: undefined,
    isPlayerFlag: false,
    defId: undefined,
    eligible: false,
    forceable: false,
    anchored: false,
    dynamic: false,
    isAmbientTerrain: false,
    isShipOrDrone: false,
    isSaucer: false,
    isEnvBody: false,
    envResponse: 1,
    hullMass: 1,
    baseCouple: 1,
    authoredResponse: 1,
    profile: {
      mass: 1,
      radius: 0,
      type: null,
      anchored: false,
      team: null,
      id: null,
      occupantGeneration: null,
      ownerId: null,
      dynamic: true,
      kinematic: false,
      materialCategory: null,
      coated: false,
      fieldResponseMult: 1,
      boosting: false,
      hitchedTo: null,
      physicsMassScale: 1,
      primed: false,
    },
    affectedPass: 0,
    affectedIndex: -1,
    sortDistSq: 0,
    fbPass: 0,
    fbTick: -1,
    fbGen: null,
    fbAx: 0,
    fbAz: 0,
    fbFields: [],
    feedback: { ax: 0, az: 0, tick: -1, pass: 0, generation: null, fields: null },
  };
}

function createFieldMeta() {
  return {
    field: null,
    env: 0,
    envSq: 0,
    cx: 0,
    cz: 0,
    R: 0,
    R2: 0,
    sign: -1,
    strength: 0,
    damping: 0,
    falloff: 1.5,
    frameX: 0,
    frameZ: 0,
    lockStrength: 0,
    maxAffected: Infinity,
    isRadialSimple: false,
    isSimpleWellOrRepulsor: false,
    isPin: false,
    isMaterialSelective: false,
    passiveEnv: false,
    hasDamping: false,
    isCone: false,
    hasFilters: false,
    energisesShip: false,
    energisesOther: false,
    hasOwner: false,
    evidenceRow: null,
  };
}

function isPrimedLightFast(chargesSys, hasIsPrimed, hasArmedOn, chargesList, chargesListLen, state, entity) {
  if (hasIsPrimed && chargesSys.isPrimed(entity, state)) return true;
  if (hasArmedOn && chargesSys._armedChargeOn(state, entity.id)) return true;
  if (chargesListLen === 0) return false;
  const eid = entity.id;
  for (let i = 0; i < chargesListLen; i++) {
    const charge = chargesList[i];
    if (!charge || charge.alive === false || charge.type !== 'charge') continue;
    const data = charge.data;
    if (data && data.armed && data.hostId === eid) return true;
  }
  return false;
}

function syncProfileForComplexPath(slot, entity, state, mass, fieldResponseMult, boosting, hitchedTo, physicsMassScale, primed, hasBoundaryField, runtime, tick) {
  const p = slot.profile;
  p.mass = mass;
  p.radius = slot.radius;
  p.type = slot.type;
  p.anchored = slot.anchored;
  p.team = slot.team;
  p.id = slot.id;
  p.occupantGeneration = slot.gen;
  p.ownerId = readOwnerIdFast(entity);
  p.dynamic = slot.dynamic;
  p.kinematic = !slot.dynamic;
  p.materialCategory = hasBoundaryField ? readMaterialCategoryFast(entity) : null;
  let coated = false;
  if (hasBoundaryField && state.combat && state.combat.statuses && runtime && runtime.statuses) {
    const goo = runtime.statuses.status_goo;
    if (goo && goo.stacks > 0 && (goo.expiresTick == null || goo.expiresTick > tick)) coated = true;
  }
  p.coated = coated;
  p.fieldResponseMult = fieldResponseMult;
  p.boosting = boosting;
  p.hitchedTo = hitchedTo;
  p.physicsMassScale = physicsMassScale;
  p.primed = primed;
  return p;
}

function computeCouple(slot, mass, hitchMass, fieldResponseMult, boosting) {
  const type = slot.type;
  if (type === 'projectile') return FIELD_COUPLING.projectileCouple;
  if (type === 'pickup') return FIELD_COUPLING.pickupCouple;
  let base;
  if (hitchMass === 0) {
    base = slot.baseCouple;
  } else if (slot.anchored) {
    base = 0.08;
  } else if (slot.isEnvBody) {
    base = slot.envResponse;
  } else {
    const m = mass > FIELD_COUPLING.refMass ? mass : FIELD_COUPLING.refMass;
    const ratio = FIELD_COUPLING.refMass / m;
    base = ratio < FIELD_COUPLING.minShipCouple ? FIELD_COUPLING.minShipCouple : (ratio > 1 ? 1 : ratio);
  }
  let scale;
  if (fieldResponseMult === 1) scale = base;
  else if (fieldResponseMult < 1) scale = base * fieldResponseMult;
  else {
    const boosted = Math.min(base * fieldResponseMult, FIELD_COUPLING.markedCap);
    scale = Math.max(base, boosted);
  }
  if (boosting) {
    scale = Math.max(FIELD_COUPLING.minShipCouple, scale * BOOST_COUPLE);
  }
  return scale;
}

function sampleSimpleRadialInto(fm, posX, posZ, velSample, couple, out, receipts = null) {
  let sx = 0;
  let sz = 0;
  if (couple > 0 && fm.strength > 0 && fm.R > 0) {
    const dx = posX - fm.cx;
    const dz = posZ - fm.cz;
    const r = Math.hypot(dx, dz);
    if (r < fm.R) {
      const t = 1 - r / fm.R;
      const clamped = t < 0 ? 0 : (t > 1 ? 1 : t);
      const fall = Math.pow(clamped, fm.falloff);
      if (fall > 0) {
        let rawAx = 0;
        let rawAz = 0;
        if (r < 1e-4) {
          if (fm.damping > 0 && velSample) {
            const ux = finite(velSample.x) - fm.frameX;
            const uz = finite(velSample.z) - fm.frameZ;
            rawAx = -ux * fm.damping * fall;
            rawAz = -uz * fm.damping * fall;
          }
        } else {
          const inv = 1 / r;
          const ux = dx * inv;
          const uz = dz * inv;
          const a = fm.strength * fall;
          rawAx = ux * a * fm.sign;
          rawAz = uz * a * fm.sign;
          if (fm.damping > 0 && velSample) {
            const rvx = finite(velSample.x) - fm.frameX;
            const rvz = finite(velSample.z) - fm.frameZ;
            rawAx += -rvx * fm.damping * fall;
            rawAz += -rvz * fm.damping * fall;
          }
        }
        // Preserve +0 (0 + (-0) === +0) matching sampleFieldAcceleration's accumulator.
        sx = 0 + rawAx * couple;
        sz = 0 + rawAz * couple;
      }
    }
  }
  const mag = Math.hypot(sx, sz);
  if (mag > FIELD_MAX_ACCEL) {
    const k = FIELD_MAX_ACCEL / mag;
    sx *= k;
    sz *= k;
  }
  if (receipts) {
    const row = receipts.entries[0] || (receipts.entries[0] = {});
    row.field = fm.field;
    row.ax = sx;
    row.az = sz;
    receipts.count = 1;
    receipts.entries.length = 1;
  }
  out.ax = sx;
  out.az = sz;
}

export function createFieldStepAccelerator() {
  const slots = new Array(4096);
  const slowSlots = new WeakMap();
  let seenArr = new Int32Array(4096);
  const seenSlow = new Set();
  let seenStamp = 0;

  const rawScratch = [];
  const compactScratch = [];
  const unionSlots = [];
  const perFieldSlots = [];
  const fieldMetas = [];
  const fieldMetaByField = new Map();

  // Flat affected arrays: zero Map/Iterator/destructuring churn per step.
  const affectedEntities = [];
  const affectedSlots = [];
  const affectedFields = [];
  const affectedFieldMetas = [];
  let affectedCount = 0;
  let affectedPass = 0;

  const unionCenterScratch = { x: 0, z: 0 };
  const impulseOptsScratch = { scaleEnvironment: false, continuous: true, dt: 0 };
  const deliveredScratch = { accepted: false, x: 0, y: 0, z: 0 };
  const resultScratch = { queries: 0, affected: 0, accelSum: 0 };
  const metaSummaryScratch = {
    count: 0,
    minFx: Infinity,
    maxFx: -Infinity,
    minFz: Infinity,
    maxFz: -Infinity,
    hasAnyWell: false,
    hasClusterWell: false,
    hasTumbleField: false,
    hasBoundaryField: false,
    hasAnyPinField: false,
    hasAnyEnergisingField: false,
    hasAnyOwnerField: false,
    hasAnyActiveWellDelta: false,
    hasAnyThermal: false,
  };
  const membershipOutScratch = { queries: 0, phT: 0 };

  function growSeenArr(id) {
    let nextLen = seenArr.length;
    while (nextLen <= id) nextLen *= 2;
    const next = new Int32Array(nextLen);
    next.set(seenArr);
    seenArr = next;
    return seenArr;
  }

  function nextSeenStamp() {
    seenStamp++;
    if (seenStamp > 0x7fffffff) {
      seenArr.fill(0);
      seenStamp = 1;
    }
    if (seenSlow.size > 0) seenSlow.clear();
    return seenStamp;
  }

  function peekSlot(entity) {
    if (!entity) return null;
    const id = entity.id;
    let slot = null;
    if (typeof id === 'number' && id >= 0 && id < slots.length && (id | 0) === id) {
      slot = slots[id];
    } else {
      slot = slowSlots.get(entity);
    }
    return slot && slot.entity === entity && slot.gen === entity.occupantGeneration ? slot : null;
  }

  function resolveSlot(entity) {
    const id = entity.id;
    let slot = null;
    if (typeof id === 'number' && id >= 0 && (id | 0) === id && id < MAX_DENSE_SLOT_ID) {
      if (id >= slots.length) {
        let nextLen = slots.length;
        while (nextLen <= id) nextLen *= 2;
        slots.length = nextLen;
      }
      slot = slots[id];
      if (!slot) slot = slots[id] = createEntitySlot();
    } else {
      slot = slowSlots.get(entity);
      if (!slot) {
        slot = createEntitySlot();
        slowSlots.set(entity, slot);
      }
    }

    const pb = entity.physicsBody;
    const pbObj = pb && typeof pb === 'object' ? pb : null;
    const pbRev = pbObj ? (pbObj.revision ?? -1) : (pb === false ? -3 : -1);
    const pbMass = pbObj ? pbObj.mass : undefined;
    const pbDyn = pbObj ? pbObj.dynamic : undefined;
    const pbAR = pbObj ? pbObj.anchorRecoil : undefined;
    const pbFR = pbObj ? pbObj.fieldResponseMult : undefined;
    const data = entity.data || null;
    const type = entity.type;
    const eMass = entity.mass;
    const eRadius = entity.radius;
    const eTeam = entity.team;
    const isPlayerFlag = entity.isPlayer === true;
    const defId = data ? data.defId : undefined;
    const gen = entity.occupantGeneration;

    if (
      slot.entity === entity
      && slot.gen === gen
      && slot.pb === pb
      && slot.pbRev === pbRev
      && slot.pbMass === pbMass
      && slot.pbDyn === pbDyn
      && slot.pbAR === pbAR
      && slot.pbFR === pbFR
      && slot.dataRef === data
      && slot.type === type
      && slot.mass === eMass
      && slot.radius === eRadius
      && slot.team === eTeam
      && slot.isPlayerFlag === isPlayerFlag
      && slot.defId === defId
      && type !== 'fx'
    ) {
      return slot;
    }

    // Identity changed (id reuse / fresh entity): retire any old feedback or pass stamps.
    if (slot.entity !== entity || slot.gen !== gen) {
      slot.affectedPass = 0;
      slot.affectedIndex = -1;
      slot.fbPass = 0;
      slot.fbTick = -1;
      slot.fbFields.length = 0;
    }

    // Match physicalEffects.eligible(entity, true) exact logic and normalization side-effects.
    let isElig = false;
    let anchoredPhys = false;
    if (entity.alive !== false && entity.pos && pb !== false && type !== 'planet'
      && (type !== 'fx' || isPhysicalMissionBody(entity))) {
      anchoredPhys = isAnchoredPhysicalBody(entity);
      if (anchoredPhys) {
        isElig = true;
      } else {
        const spec = resolvePhysicsBodySpec(entity);
        isElig = !!(spec && spec.dynamic);
      }
    }

    // Re-read physicsBody AFTER resolvePhysicsBodySpec (which may have normalized entity.physicsBody).
    const livePb = entity.physicsBody;
    const livePbObj = livePb && typeof livePb === 'object' ? livePb : null;
    const dyn = isDynamicPhysicsBodyEntity(entity);
    const isForceable = isElig
      && type !== FIELD_EMITTER_TYPE
      && type !== 'massSeed'
      && (type !== 'fx' || isPhysicalMissionBody(entity))
      && (dyn || anchoredPhys);
    const profileAnchored = anchoredPhys && (!livePbObj || livePbObj.anchorRecoil !== false);
    const hullMass = positive(livePbObj && livePbObj.mass, positive(eMass, 1));
    // couplingScale reads the kernel PROFILE, not the entity. That profile carries type and
    // radius but no mission-fx data, so even a physical mission fx follows the ordinary fx
    // (non-environmental) mass class there. Keep the admission special-case above, but mirror
    // the profile classification here exactly.
    const isEnvBody = !NON_ENV_BODY_TYPES.has(type);
    const rNum = Number(eRadius);
    const envResponse = Math.max(0.55, Math.min(1.25, 16 / (Number.isFinite(rNum) && rNum > 0 ? rNum : 16)));
    let baseCouple;
    if (type === 'projectile') baseCouple = FIELD_COUPLING.projectileCouple;
    else if (type === 'pickup') baseCouple = FIELD_COUPLING.pickupCouple;
    else if (profileAnchored) baseCouple = 0.08;
    else if (isEnvBody) baseCouple = envResponse;
    else {
      const m = hullMass > FIELD_COUPLING.refMass ? hullMass : FIELD_COUPLING.refMass;
      const ratio = FIELD_COUPLING.refMass / m;
      baseCouple = ratio < FIELD_COUPLING.minShipCouple ? FIELD_COUPLING.minShipCouple : (ratio > 1 ? 1 : ratio);
    }
    const rawFR = livePbObj && livePbObj.fieldResponseMult;
    const authoredResponse = Number.isFinite(rawFR) ? (rawFR > 0 ? rawFR : 0) : 1;

    slot.entity = entity;
    slot.id = id;
    slot.gen = gen;
    slot.pb = livePb;
    slot.pbRev = livePbObj ? (livePbObj.revision ?? -1) : (livePb === false ? -3 : -1);
    slot.pbMass = livePbObj ? livePbObj.mass : undefined;
    slot.pbDyn = livePbObj ? livePbObj.dynamic : undefined;
    slot.pbAR = livePbObj ? livePbObj.anchorRecoil : undefined;
    slot.pbFR = livePbObj ? livePbObj.fieldResponseMult : undefined;
    slot.dataRef = data;
    slot.type = type;
    slot.mass = eMass;
    slot.radius = eRadius;
    slot.team = eTeam;
    slot.isPlayerFlag = isPlayerFlag;
    slot.defId = defId;
    slot.eligible = isElig;
    slot.forceable = isForceable;
    slot.anchored = profileAnchored;
    slot.dynamic = dyn;
    slot.isAmbientTerrain = AMBIENT_TERRAIN_TYPES.has(type);
    slot.isShipOrDrone = type === 'ship' || type === 'drone';
    slot.isSaucer = isPlayerFlag && defId === SAUCER_ID;
    slot.isEnvBody = isEnvBody;
    slot.envResponse = envResponse;
    slot.hullMass = hullMass;
    slot.baseCouple = baseCouple;
    slot.authoredResponse = authoredResponse;
    return slot;
  }

  function clearAffected() {
    for (let i = 0; i < affectedCount; i++) {
      affectedEntities[i] = null;
      affectedSlots[i] = null;
      affectedFields[i].length = 0;
      affectedFieldMetas[i].length = 0;
    }
    affectedCount = 0;
    affectedPass++;
  }

  function reset() {
    clearAffected();
    for (let i = 0; i < slots.length; i++) {
      const s = slots[i];
      if (!s) continue;
      s.entity = null;
      s.pb = null;
      s.dataRef = null;
      s.affectedPass = 0;
      s.fbPass = 0;
      s.fbFields.length = 0;
      s.feedback.pass = 0;
      s.feedback.tick = -1;
      s.feedback.fields = null;
    }
    rawScratch.length = 0;
    compactScratch.length = 0;
    unionSlots.length = 0;
    perFieldSlots.length = 0;
    fieldMetaByField.clear();
  }

  function admitToAffected(slot, entity, fm, affectedIds, sys) {
    let mf;
    let mm;
    if (slot.affectedPass !== affectedPass) {
      const idx = affectedCount++;
      slot.affectedPass = affectedPass;
      slot.affectedIndex = idx;
      affectedEntities[idx] = entity;
      affectedSlots[idx] = slot;
      mf = affectedFields[idx];
      if (!mf) mf = affectedFields[idx] = [];
      else mf.length = 0;
      mm = affectedFieldMetas[idx];
      if (!mm) mm = affectedFieldMetas[idx] = [];
      else mm.length = 0;
      affectedIds.add(entity.id);
    } else {
      const idx = slot.affectedIndex;
      mf = affectedFields[idx];
      mm = affectedFieldMetas[idx];
    }
    mf.push(fm.field);
    mm.push(fm);
    if (fm.isPin) sys._considerMassState(fm.field, entity);
  }

  // Backward-compatible Map-like read view exposed as fields._affected.
  const affectedView = {
    get size() { return affectedCount; },
    has(entity) {
      const s = peekSlot(entity);
      return !!(s && s.affectedPass === affectedPass);
    },
    get(entity) {
      const s = peekSlot(entity);
      return (s && s.affectedPass === affectedPass) ? affectedFields[s.affectedIndex] : undefined;
    },
    clear() { clearAffected(); },
    *keys() {
      for (let i = 0; i < affectedCount; i++) yield affectedEntities[i];
    },
    *values() {
      for (let i = 0; i < affectedCount; i++) yield affectedFields[i];
    },
    *entries() {
      for (let i = 0; i < affectedCount; i++) yield [affectedEntities[i], affectedFields[i]];
    },
    [Symbol.iterator]() { return this.entries(); },
    forEach(cb, thisArg) {
      for (let i = 0; i < affectedCount; i++) {
        cb.call(thisArg, affectedFields[i], affectedEntities[i], this);
      }
    },
  };

  function prepareFieldMetas(sys, fieldsList, playerId, tick) {
    let count = 0;
    let minFx = Infinity;
    let maxFx = -Infinity;
    let minFz = Infinity;
    let maxFz = -Infinity;
    let hasAnyWell = false;
    let hasClusterWell = false;
    let hasTumbleField = false;
    let hasBoundaryField = false;
    let hasAnyPinField = false;
    let hasAnyEnergisingField = false;
    let hasAnyOwnerField = false;
    let hasAnyActiveWellDelta = false;
    let hasAnyThermal = false;

    const swarmRun = !!(sys.state && sys.state.run && sys.state.run.kind === 'survival' && sys.state.run.ruleset === 'swarm');
    const evidenceRows = sys._evidenceRows;
    fieldMetaByField.clear();

    for (let i = 0, len = fieldsList.length; i < len; i++) {
      const f = fieldsList[i];
      if (!f) continue;
      if (f.thermal) { hasAnyThermal = true; continue; }
      const kind = f.kind;
      if (kind === FIELD_KINDS.WELL) {
        hasAnyWell = true;
        if (f.tag == null && f.strength > 0) hasClusterWell = true;
        const playerOwned = playerId != null && f.ownerId != null && f.ownerId === playerId;
        if (((playerOwned || !swarmRun) && f.wellConsequences?.exitHitstun !== false)
          || (playerOwned && f.wellConsequences?.grindPriming !== false)) {
          hasAnyActiveWellDelta = true;
        }
      } else if (kind === FIELD_KINDS.CONE || kind === FIELD_KINDS.REPULSOR) {
        hasTumbleField = true;
      } else if (kind === FIELD_KINDS.BOUNDARY) {
        hasBoundaryField = true;
      }
      if (!f.center) continue;
      const r = finite(f.radius, 0);
      const isSlab = kind === FIELD_KINDS.SHEET || kind === FIELD_KINDS.LANE;
      const hw = isSlab ? finite(f.halfWidth, 0) : 0;
      const env = isSlab ? Math.hypot(r, hw) : r;
      if (!(env > 0)) continue;

      let fm = fieldMetas[count];
      if (!fm) fm = fieldMetas[count] = createFieldMeta();
      count++;
      const cx = finite(f.center.x, 0);
      const cz = finite(f.center.z, 0);
      fm.field = f;
      fm.env = env;
      fm.envSq = isSlab ? (r * r + hw * hw + 1) : (env * env);
      fm.cx = cx;
      fm.cz = cz;
      fm.R = r;
      fm.R2 = r * r;
      fm.sign = kind === FIELD_KINDS.WELL ? -1 : 1;
      fm.strength = f.strength;
      fm.damping = f.damping;
      fm.falloff = f.falloff;
      fm.frameX = f.frame ? finite(f.frame.x, 0) : 0;
      fm.frameZ = f.frame ? finite(f.frame.z, 0) : 0;
      fm.lockStrength = f.lockStrength || 0;
      fm.maxAffected = Number.isFinite(f.maxAffected) ? f.maxAffected : Infinity;
      const innerR = f.innerRadius || 0;
      fm.isRadialSimple = innerR <= 0
        && kind !== FIELD_KINDS.SHEET && kind !== FIELD_KINDS.LANE && kind !== FIELD_KINDS.CONE;
      fm.isSimpleWellOrRepulsor = innerR <= 0
        && (kind === FIELD_KINDS.WELL || kind === FIELD_KINDS.REPULSOR);
      fm.isPin = f.tag == null && f.ownerId != null
        && (kind === FIELD_KINDS.WELL || kind === FIELD_KINDS.REPULSOR);
      if (fm.isPin) hasAnyPinField = true;
      fm.isMaterialSelective = kind === FIELD_KINDS.PLANE || kind === FIELD_KINDS.BOUNDARY;
      fm.passiveEnv = kind !== FIELD_KINDS.LANE
        && (f.ownerId != null ? (playerId == null || f.ownerId !== playerId) : f.tag === 'environmental');
      fm.hasDamping = f.damping > 0;
      fm.isCone = kind === FIELD_KINDS.CONE;
      fm.hasFilters = !!f.filters;
      fm.energisesShip = fieldEnergisesBodyFast(f, true, playerId);
      fm.energisesOther = fieldEnergisesBodyFast(f, false, playerId);
      if (fm.energisesShip || fm.energisesOther) hasAnyEnergisingField = true;
      fm.hasOwner = f.ownerId != null;
      if (fm.hasOwner) hasAnyOwnerField = true;

      // Refresh per-field evidence row once per tick (instead of WeakMap.get per body).
      let row = evidenceRows.get(f);
      if (!row) {
        row = {
          kind: 'field',
          tick: 0,
          provenance: {
            actorId: null,
            tag: `field_${kind}`,
            field: { id: null, ownerId: null, x: 0, z: 0, radius: 0 },
          },
        };
        evidenceRows.set(f, row);
      }
      const p = row.provenance;
      const pf = p.field;
      row.tick = tick;
      p.actorId = f.ownerId;
      pf.id = f.id;
      pf.ownerId = f.ownerId;
      pf.x = f.center.x;
      pf.z = f.center.z;
      pf.radius = f.radius;
      fm.evidenceRow = row;
      fieldMetaByField.set(f, fm);

      if (cx - env < minFx) minFx = cx - env;
      if (cx + env > maxFx) maxFx = cx + env;
      if (cz - env < minFz) minFz = cz - env;
      if (cz + env > maxFz) maxFz = cz + env;
    }

    metaSummaryScratch.count = count;
    metaSummaryScratch.minFx = minFx;
    metaSummaryScratch.maxFx = maxFx;
    metaSummaryScratch.minFz = minFz;
    metaSummaryScratch.maxFz = maxFz;
    metaSummaryScratch.hasAnyWell = hasAnyWell;
    metaSummaryScratch.hasClusterWell = hasClusterWell;
    metaSummaryScratch.hasTumbleField = hasTumbleField;
    metaSummaryScratch.hasBoundaryField = hasBoundaryField;
    metaSummaryScratch.hasAnyPinField = hasAnyPinField;
    metaSummaryScratch.hasAnyEnergisingField = hasAnyEnergisingField;
    metaSummaryScratch.hasAnyOwnerField = hasAnyOwnerField;
    metaSummaryScratch.hasAnyActiveWellDelta = hasAnyActiveWellDelta;
    metaSummaryScratch.hasAnyThermal = hasAnyThermal;
    return metaSummaryScratch;
  }

  function gatherSingleField(sys, state, fm, hasCompactRocks, outSlots) {
    outSlots.length = 0;
    const field = fm.field;
    const fcx = fm.cx;
    const fcz = fm.cz;
    const env = fm.env;
    const envSq = fm.envSq;
    const R2 = fm.R2;
    const isRadialSimple = fm.isRadialSimple;
    const isPin = fm.isPin;

    if (hasCompactRocks) {
      compactScratch.length = 0;
      queryAsteroidField(state, field.center, env, compactScratch);
      if (compactScratch.length > 0) {
        // Compact rocks present in field reach: delegate to queryPhysicalBodies so promotion
        // budget and promotion ordering stay bit-identical.
        compactScratch.length = 0;
        const cands = sys._collectFieldCandidates(field, state, sys._queryOut);
        for (let i = 0, len = cands.length; i < len; i++) {
          const e = cands[i];
          if (isPin) sys._noteFamilyPin(field, e);
          const slot = resolveSlot(e);
          if (slot.forceable) outSlots.push(slot);
        }
        return;
      }
    }

    const entities = state.entities && typeof state.entities.get === 'function' ? state.entities : null;
    const hash = state.spatialHash;
    const hasHash = hasActiveSpatialHash(hash);
    const raw = queryNearbyEntities(state, field.center, env, rawScratch);
    const stamp = nextSeenStamp();

    function visit(e) {
      if (!e || e.alive === false || !e.pos) return;
      const eid = e.id;
      if (typeof eid === 'number' && eid >= 0 && (eid | 0) === eid && eid < MAX_DENSE_SLOT_ID) {
        if (eid >= seenArr.length) growSeenArr(eid);
        if (seenArr[eid] === stamp) return;
        seenArr[eid] = stamp;
      } else {
        if (seenSlow.has(eid)) return;
        seenSlow.add(eid);
      }
      const ex = e.pos.x;
      const ez = e.pos.z;
      const dx = ex - fcx;
      const dz = ez - fcz;
      const distSq = dx * dx + dz * dz;
      if (isRadialSimple) {
        if (!(distSq < R2)) return;
      } else {
        if (distSq > envSq) return;
        if (!fieldContainsPoint(field, ex, ez)) return;
      }
      if (isPin) sys._noteFamilyPin(field, e, true);
      const body = entities ? entities.get(eid) : e;
      if (!body || body.alive === false || !body.pos) return;
      const slot = resolveSlot(body);
      if (!slot.eligible || !slot.forceable) return;
      if (body === e) {
        slot.sortDistSq = distSq;
      } else {
        const bdx = body.pos.x - fcx;
        const bdz = body.pos.z - fcz;
        slot.sortDistSq = bdx * bdx + bdz * bdz;
      }
      outSlots.push(slot);
    }

    for (let i = 0, len = raw.length; i < len; i++) visit(raw[i]);
    rawScratch.length = 0;

    if (hasHash) {
      const table = state.combatTable;
      if (table) {
        if (table._hashScratch && table._hashScratch.length) table._hashScratch.length = 0;
        if (table.count > 0 && entities && (table.count < COMBAT_HASH_MIN_COUNT || !table.rowById)) {
          const n = table.count;
          const flags = table.flags;
          const ids = table.id;
          const xs = table.x;
          const zs = table.z;
          const seenLen = seenArr.length;
          for (let i = 0; i < n; i++) {
            if ((flags[i] & COMBAT_TABLE_GATHER_MASK) === 0) continue;
            const id = ids[i];
            if (id < seenLen && seenArr[id] === stamp) continue;
            const dx = xs[i] - fcx;
            const dz = zs[i] - fcz;
            if (dx * dx + dz * dz > envSq) continue;
            const e = entities.get(id);
            if (e) visit(e);
          }
        }
      }
      const index = state.entityIndex;
      if (index && index.__spacefaceEntityIndexV1) {
        visitLoose(index.pickups, stamp, visit);
        visitLoose(index.wrecks, stamp, visit);
        visitLoose(index.payloads, stamp, visit);
        visitLoose(index.mines, stamp, visit);
      } else if (state.entityList) {
        visitLoose(state.entityList, stamp, visit);
      }
    }

    if (outSlots.length > 1) outSlots.sort(compareSlotsByDist);
  }

  function visitLoose(list, stamp, visit) {
    if (!list) return;
    const seenLen = seenArr.length;
    for (let i = 0, len = list.length; i < len; i++) {
      const e = list[i];
      if (!e || e.alive === false || !e.pos) continue;
      const eid = e.id;
      if (typeof eid === 'number' && eid >= 0 && eid < seenLen && (eid | 0) === eid && seenArr[eid] === stamp) {
        continue;
      }
      if (!LOOSE_GATHER_TYPES.has(e.type) && !(e.data && e.data.majorDebris)) continue;
      visit(e);
    }
  }

  function gatherUnionFields(sys, state, fieldCount, ux, uz, ur, hasCompactRocks, outUnionSlots) {
    outUnionSlots.length = 0;
    unionCenterScratch.x = ux;
    unionCenterScratch.z = uz;

    if (hasCompactRocks) {
      compactScratch.length = 0;
      queryAsteroidField(state, unionCenterScratch, ur, compactScratch);
      if (compactScratch.length > 0) {
        compactScratch.length = 0;
        const unionOut = sys._unionQueryOut || (sys._unionQueryOut = []);
        const unionOpts = {
          sort: false,
          contains: (e) => {
            const ex = e.pos.x;
            const ez = e.pos.z;
            for (let fi = 0; fi < fieldCount; fi++) {
              const fm = fieldMetas[fi];
              const dx = ex - fm.cx;
              const dz = ez - fm.cz;
              if (fm.isRadialSimple) {
                if (dx * dx + dz * dz < fm.R2) return true;
              } else if (dx * dx + dz * dz <= fm.envSq && fieldContainsPoint(fm.field, ex, ez)) {
                return true;
              }
            }
            return false;
          },
        };
        queryPhysicalBodies(state, unionCenterScratch, ur, sys.helpers, unionOut, unionOpts);
        for (let i = 0, len = unionOut.length; i < len; i++) {
          const slot = resolveSlot(unionOut[i]);
          if (slot.eligible) outUnionSlots.push(slot);
        }
        unionOut.length = 0;
        return;
      }
    }

    const entities = state.entities && typeof state.entities.get === 'function' ? state.entities : null;
    const hash = state.spatialHash;
    const hasHash = hasActiveSpatialHash(hash);
    const raw = queryNearbyEntities(state, unionCenterScratch, ur, rawScratch);
    const stamp = nextSeenStamp();
    const urSq = ur * ur;

    function visitUnion(e) {
      if (!e || e.alive === false || !e.pos) return;
      const eid = e.id;
      if (typeof eid === 'number' && eid >= 0 && (eid | 0) === eid && eid < MAX_DENSE_SLOT_ID) {
        if (eid >= seenArr.length) growSeenArr(eid);
        if (seenArr[eid] === stamp) return;
        seenArr[eid] = stamp;
      } else {
        if (seenSlow.has(eid)) return;
        seenSlow.add(eid);
      }
      const ex = e.pos.x;
      const ez = e.pos.z;
      let insideAny = false;
      for (let fi = 0; fi < fieldCount; fi++) {
        const fm = fieldMetas[fi];
        const dx = ex - fm.cx;
        const dz = ez - fm.cz;
        if (fm.isRadialSimple) {
          if (dx * dx + dz * dz < fm.R2) { insideAny = true; break; }
        } else if (dx * dx + dz * dz <= fm.envSq && fieldContainsPoint(fm.field, ex, ez)) {
          insideAny = true;
          break;
        }
      }
      if (!insideAny) return;
      const body = entities ? entities.get(eid) : e;
      if (!body || body.alive === false || !body.pos) return;
      const slot = resolveSlot(body);
      if (!slot.eligible) return;
      outUnionSlots.push(slot);
    }

    for (let i = 0, len = raw.length; i < len; i++) visitUnion(raw[i]);
    rawScratch.length = 0;

    if (hasHash) {
      const table = state.combatTable;
      if (table) {
        if (table._hashScratch && table._hashScratch.length) table._hashScratch.length = 0;
        if (table.count > 0 && entities && (table.count < COMBAT_HASH_MIN_COUNT || !table.rowById)) {
          const n = table.count;
          const flags = table.flags;
          const ids = table.id;
          const xs = table.x;
          const zs = table.z;
          const seenLen = seenArr.length;
          for (let i = 0; i < n; i++) {
            if ((flags[i] & COMBAT_TABLE_GATHER_MASK) === 0) continue;
            const id = ids[i];
            if (id < seenLen && seenArr[id] === stamp) continue;
            const dx = xs[i] - ux;
            const dz = zs[i] - uz;
            if (dx * dx + dz * dz > urSq) continue;
            const e = entities.get(id);
            if (e) visitUnion(e);
          }
        }
      }
      const index = state.entityIndex;
      if (index && index.__spacefaceEntityIndexV1) {
        visitLoose(index.pickups, stamp, visitUnion);
        visitLoose(index.wrecks, stamp, visitUnion);
        visitLoose(index.payloads, stamp, visitUnion);
        visitLoose(index.mines, stamp, visitUnion);
      } else if (state.entityList) {
        visitLoose(state.entityList, stamp, visitUnion);
      }
    }
  }

  function runMembershipPass(sys, state, rt, fieldsList, metaSummary, affectedIds, hasAnyCombo, ph, phOn, phT) {
    const fieldCount = metaSummary.count;
    const queryRadius = sys.helpers && sys.helpers.queryRadius;
    const hasQueryRadiusFn = typeof queryRadius === 'function';
    const af = state.world && state.world.asteroidField;
    const hasCompactRocks = !!(af && Array.isArray(af.rocks) && af.rocks.length > 0);
    const maxUnionSpanWu = 4000;
    const useBatch = fieldCount >= 2
      && (metaSummary.maxFx - metaSummary.minFx) <= maxUnionSpanWu
      && (metaSummary.maxFz - metaSummary.minFz) <= maxUnionSpanWu;

    let queries = 0;

    if (useBatch) {
      const ux = (metaSummary.minFx + metaSummary.maxFx) * 0.5;
      const uz = (metaSummary.minFz + metaSummary.maxFz) * 0.5;
      const ur = Math.hypot((metaSummary.maxFx - metaSummary.minFx) * 0.5, (metaSummary.maxFz - metaSummary.minFz) * 0.5);
      if (phOn) { ph.record('fields.prep', nowNs() - phT); phT = nowNs(); }
      gatherUnionFields(sys, state, fieldCount, ux, uz, ur, hasCompactRocks, unionSlots);
      if (phOn) { ph.record('fields.query', nowNs() - phT); phT = nowNs(); }
      if (hasQueryRadiusFn) queries += fieldCount;

      const uLen = unionSlots.length;
      for (let i = 0; i < fieldCount; i++) {
        const fm = fieldMetas[i];
        const field = fm.field;
        const fcx = fm.cx;
        const fcz = fm.cz;
        const envSq = fm.envSq;
        const R2 = fm.R2;
        const isRadialSimple = fm.isRadialSimple;
        const isPin = fm.isPin;
        perFieldSlots.length = 0;

        for (let k = 0; k < uLen; k++) {
          const slot = unionSlots[k];
          const e = slot.entity;
          const ex = e.pos.x;
          const ez = e.pos.z;
          const dx = ex - fcx;
          const dz = ez - fcz;
          const distSq = dx * dx + dz * dz;
          if (isRadialSimple) {
            if (!(distSq < R2)) continue;
          } else {
            if (distSq > envSq || !fieldContainsPoint(field, ex, ez)) continue;
          }
          if (isPin) sys._noteFamilyPin(field, e, true);
          slot.sortDistSq = distSq;
          perFieldSlots.push(slot);
        }

        const maxAffected = fm.maxAffected;
        if (perFieldSlots.length > maxAffected) {
          perFieldSlots.sort(compareSlotsByDistNumericId);
        }

        let fieldAffected = 0;
        const isMatSel = fm.isMaterialSelective;
        const hasFilters = fm.hasFilters;
        for (let j = 0, pLen = perFieldSlots.length; j < pLen; j++) {
          const slot = perFieldSlots[j];
          if (!slot.forceable) continue;
          const e = slot.entity;
          if (isMatSel && fieldExcludesMaterialFast(field, e)) {
            sys._noteInertFieldPass(e, field, state);
            continue;
          }
          if (hasFilters) {
            if (!fieldAffectsSlot(field, slot, e)) continue;
          } else if (!slot.anchored && !slot.dynamic) {
            continue;
          }
          admitToAffected(slot, e, fm, affectedIds, sys);
          fieldAffected++;
          if (fieldAffected >= maxAffected) break;
        }
      }
      unionSlots.length = 0;
      perFieldSlots.length = 0;
    } else {
      // Single field or widely separated fields: query once per field.
      for (let i = 0, len = fieldsList.length; i < len; i++) {
        const field = fieldsList[i];
        if (!field || field.thermal) continue;
        const fm = fieldMetaByField.get(field);
        if (hasQueryRadiusFn) queries++;
        if (!fm) continue;
        gatherSingleField(sys, state, fm, hasCompactRocks, perFieldSlots);
        let fieldAffected = 0;
        const maxAffected = fm.maxAffected;
        const isMatSel = fm.isMaterialSelective;
        const hasFilters = fm.hasFilters;
        for (let j = 0, pLen = perFieldSlots.length; j < pLen; j++) {
          const slot = perFieldSlots[j];
          const e = slot.entity;
          if (isMatSel && fieldExcludesMaterialFast(field, e)) {
            sys._noteInertFieldPass(e, field, state);
            continue;
          }
          if (hasFilters) {
            if (!fieldAffectsSlot(field, slot, e)) continue;
          } else if (!slot.anchored && !slot.dynamic) {
            continue;
          }
          admitToAffected(slot, e, fm, affectedIds, sys);
          fieldAffected++;
          if (fieldAffected >= maxAffected) break;
        }
      }
      perFieldSlots.length = 0;
    }

    if (hasAnyCombo) {
      for (let i = 0; i < affectedCount; i++) {
        sys._noteFieldComboTouches(state, rt, affectedEntities[i], affectedFields[i]);
      }
    }

    membershipOutScratch.queries = queries;
    membershipOutScratch.phT = phT;
    return membershipOutScratch;
  }

  function runForcePass(sys, state, rt, fieldsList, metaSummary, dt, now, pass, leanDelivery) {
    const playerId = state.playerId;
    const playerTether = state.player && state.player.tether;
    const tetheredId = playerTether && playerTether.active ? playerTether.targetId : null;
    const conveyorRuleset = !!(state.run && state.run.ruleset === 'powered_conveyor');
    const tick = state.tick;
    const tickInt = tick | 0;
    const energisedUntil = now + 3;

    const hasMassStates = sys._massStateFields.size > 0;
    const hitches = rt.hitches;
    let hasAnyHitch = false;
    if (hitches) {
      for (const _k in hitches) { hasAnyHitch = true; break; }
    }
    const deployed = rt.deployed;
    let hasAnyPressureFront = false;
    if (metaSummary.hasTumbleField && deployed) {
      for (const fid in deployed) {
        const dep = deployed[fid];
        const p = dep && dep.swarmFeelPhases;
        if (p && p.punchPressure > 0 && Number.isFinite(p.punchS) && p.punchS > 0) {
          hasAnyPressureFront = true;
          break;
        }
      }
    }

    const hasTumbleField = metaSummary.hasTumbleField;
    const hasActiveWellDelta = metaSummary.hasAnyActiveWellDelta;
    const hasClusterWell = metaSummary.hasClusterWell;
    const hasClusterWatch = hasClusterWell || !!(rt.cluster && rt.cluster.actionTick != null);
    const hasBoundaryField = metaSummary.hasBoundaryField;
    const hasAnyEnergisingField = metaSummary.hasAnyEnergisingField;
    const hasAnyOwnerField = metaSummary.hasAnyOwnerField;

    const combatEntities = state.combat && state.combat.entities ? state.combat.entities : null;
    const chargesSys = sys.registry && typeof sys.registry.get === 'function' ? sys.registry.get('impulseCharges') : null;
    const hasChargesIsPrimed = !!(chargesSys && typeof chargesSys.isPrimed === 'function');
    const hasChargesArmedOn = !!(chargesSys && typeof chargesSys._armedChargeOn === 'function');
    const chargesList = indexedTypeScan(state, 'charges');
    const chargesListLen = chargesList.length;

    const accel = sys._accel;
    const impulse = sys._impulseScratch;
    const evidenceAmbiguous = sys._evidenceAmbiguous;
    impulseOptsScratch.dt = dt;

    let appliedCount = 0;
    let accelSum = 0;

    for (let i = 0; i < affectedCount; i++) {
      const e = affectedEntities[i];
      const slot = affectedSlots[i];
      const mf = affectedFields[i];
      const mm = affectedFieldMetas[i];
      const mfLen = mf.length;

      if (hasMassStates) {
        const massStateField = sys._massStateFields.get(e);
        if (massStateField) sys._refreshMassState(state, e, massStateField);
      }

      // Dynamic per-tick body properties (combat status, hitchMass, boost, primed).
      const runtime = combatEntities ? combatEntities[slot.id] : null;
      const fieldResponse = runtime && runtime.multipliers && runtime.multipliers.fieldCoupling;
      const massScale = runtime && runtime.physicsResponse && runtime.physicsResponse.massScale;
      const physicsMassScale = (Number.isFinite(massScale) && massScale > 0) ? massScale : 1;
      const data = e.data;
      const rawHitchMass = data ? data.hitchMass : 0;
      const hitchMass = (rawHitchMass > 0 && Number.isFinite(rawHitchMass)) ? rawHitchMass : 0;
      const profileMass = slot.hullMass + hitchMass;
      const fieldResponseMult = slot.isSaucer
        ? 0
        : (Number.isFinite(fieldResponse) ? (fieldResponse > 0 ? fieldResponse : 0) : 1) * slot.authoredResponse;
      const boosting = !!(e.flags && e.flags.boosting);
      let hitchedTo = null;
      if (hasAnyHitch) {
        const h = hitches[slot.id];
        if (h && h.sourceId != null) hitchedTo = h.sourceId;
      }

      let primed = false;
      if (slot.isShipOrDrone && slot.id !== playerId) {
        primed = isPrimedLightFast(chargesSys, hasChargesIsPrimed, hasChargesArmedOn, chargesList, chargesListLen, state, e);
      }

      // Passive environmental / ambient terrain classification.
      let passiveEnv;
      let envHasDamping;
      let envHasCone;
      if (mfLen === 1) {
        const fm0 = mm[0];
        passiveEnv = fm0.passiveEnv;
        envHasDamping = fm0.hasDamping;
        envHasCone = fm0.isCone;
      } else {
        passiveEnv = true;
        envHasDamping = false;
        envHasCone = false;
        for (let fi = 0; fi < mfLen; fi++) {
          const fm = mm[fi];
          if (!fm.passiveEnv) passiveEnv = false;
          if (fm.hasDamping) envHasDamping = true;
          if (fm.isCone) envHasCone = true;
        }
      }

      const ambientTerrain = passiveEnv && !conveyorRuleset && slot.isAmbientTerrain;
      const playerHandledTerrain = ambientTerrain && (
        (tetheredId != null && slot.id === tetheredId)
        || (playerId != null && readRecentImpulseProvenance(e, tick)?.actorId === playerId)
      );

      const floorLawAmbient = ambientTerrain && isFloorLawBody(e);

      const velSample = ((slot.isShipOrDrone && !primed)
        || (ambientTerrain && !playerHandledTerrain && envHasDamping))
        ? e.vel : null;

      // Sample acceleration: fast inlined path for single simple radial field, kernel otherwise.
      let profile = null;
      if (mfLen === 1 && mm[0].isSimpleWellOrRepulsor && !(mm[0].field.innerDamping > 0)
        && !(mm[0].lockStrength > 0 && hitchedTo != null)) {
        const couple = computeCouple(slot, profileMass, hitchMass, fieldResponseMult, boosting);
        sampleSimpleRadialInto(mm[0], e.pos.x, e.pos.z, velSample, couple, accel, sys._wellContributions);
      } else {
        profile = syncProfileForComplexPath(
          slot, e, state, profileMass, fieldResponseMult, boosting, hitchedTo,
          physicsMassScale, primed, hasBoundaryField, runtime, tickInt,
        );
        sampleFieldAcceleration(e.pos, velSample, mf, now, profile, accel, sys._wellContributions);
      }

      if (hasAnyPressureFront) {
        if (!profile) {
          profile = syncProfileForComplexPath(
            slot, e, state, profileMass, fieldResponseMult, boosting, hitchedTo,
            physicsMassScale, primed, hasBoundaryField, runtime, tickInt,
          );
        }
        sys._applyPressureFront(state, rt, e, mf, profile, dt, now);
      }

      let ax = accel.ax;
      let az = accel.az;
      if (floorLawAmbient) {
        // FLOOR-GRAVITY-1: zero-g ambient drift never slides or wakes floor bodies.
        ax = 0;
        az = 0;
        accel.ax = 0;
        accel.az = 0;
      }
      if (ambientTerrain && !playerHandledTerrain && (ax !== 0 || az !== 0)) {
        const amag = Math.hypot(ax, az);
        if (amag > 1e-6) {
          const driftCap = envHasCone ? AMBIENT_TERRAIN_CONE_DRIFT_CAP_WU_S : AMBIENT_TERRAIN_DRIFT_CAP_WU_S;
          const vx = finite(e.vel && e.vel.x);
          const vz = finite(e.vel && e.vel.z);
          const ux = ax / amag;
          const uz = az / amag;
          const vAlong = vx * ux + vz * uz;
          if (vAlong >= driftCap) {
            ax = 0;
            az = 0;
          } else if (dt > 0 && vAlong + amag * dt > driftCap) {
            const capped = Math.max(0, (driftCap - vAlong) / dt);
            ax = ux * capped;
            az = uz * capped;
          }
          accel.ax = ax;
          accel.az = az;
        }
      }
      if (ax === 0 && az === 0) continue;

      const mass = slot.hullMass * physicsMassScale;
      const impX = ax * mass * dt;
      const impZ = az * mass * dt;
      impulse.x = impX;
      impulse.y = 0;
      impulse.z = impZ;

      let evidence;
      if (mfLen === 1) {
        evidence = mm[0].evidenceRow;
      } else {
        evidenceAmbiguous.tick = tick;
        evidence = evidenceAmbiguous;
      }

      let deliveredX;
      let deliveredZ;
      if (leanDelivery) {
        const delivered = deliverContinuousImpulseInto(state, e, impulse, evidence, dt, deliveredScratch);
        if (!delivered.accepted) continue;
        deliveredX = delivered.x;
        deliveredZ = delivered.z;
      } else {
        const delivered = deliverPhysicalImpulseDetailed(state, e, impulse, evidence, impulseOptsScratch);
        if (!delivered.accepted) continue;
        deliveredX = delivered.impulse.x;
        deliveredZ = delivered.impulse.z;
      }

      if (hasAnyEnergisingField && data && slot.id !== playerId) {
        const isShip = slot.isShipOrDrone;
        for (let fi = 0; fi < mfLen; fi++) {
          const fm = mm[fi];
          if (isShip ? fm.energisesShip : fm.energisesOther) {
            const f = fm.field;
            data.energisedUntil = energisedUntil;
            data.energisedHop = 0;
            data.energisedBy = f.ownerId != null ? f.ownerId : null;
            if (playerId != null && f.ownerId === playerId) {
              refreshAssistChainRoot(e, playerId, 'power_field', now, tickInt);
            }
            break;
          }
        }
      }

      // Record accepted-field feedback directly on the cached entity slot (zero WeakMap).
      slot.fbAx = deliveredX / (mass * dt);
      slot.fbAz = deliveredZ / (mass * dt);
      slot.fbTick = tick;
      slot.fbPass = pass;
      slot.fbGen = slot.gen;
      const fbFields = slot.fbFields;
      if (mfLen === 1) {
        const f0 = mf[0];
        if (fbFields.length !== 1 || fbFields[0] !== f0) {
          fbFields.length = 1;
          fbFields[0] = f0;
        }
      } else {
        fbFields.length = mfLen;
        for (let fi = 0; fi < mfLen; fi++) fbFields[fi] = mf[fi];
      }
      const feedback = slot.feedback;
      feedback.ax = slot.fbAx;
      feedback.az = slot.fbAz;
      feedback.tick = tick;
      feedback.pass = pass;
      feedback.generation = slot.gen;
      feedback.fields = fbFields;

      if (hasAnyOwnerField && evidence.provenance && evidence.provenance.actorId != null) {
        recordImpulseProvenance(e, {
          ...evidence.provenance,
          magnitude: Math.hypot(impX, impZ),
          appliedTick: tick,
        });
      }

      if (hasTumbleField) {
        if (!profile) {
          profile = syncProfileForComplexPath(
            slot, e, state, profileMass, fieldResponseMult, boosting, hitchedTo,
            physicsMassScale, primed, hasBoundaryField, runtime, tickInt,
          );
        }
        sys._applyFieldTumble(e, mf, profile, accel, dt, state);
      }
      if (hasActiveWellDelta && slot.isShipOrDrone && slot.id !== playerId) {
        if (!profile) {
          profile = syncProfileForComplexPath(
            slot, e, state, profileMass, fieldResponseMult, boosting, hitchedTo,
            physicsMassScale, primed, hasBoundaryField, runtime, tickInt,
          );
        }
        sys._accumulateWellDelta(e, mf, profile, accel, dt, state, sys._wellContributions);
      }
      if (hasClusterWatch) {
        if (!profile) {
          profile = syncProfileForComplexPath(
            slot, e, state, profileMass, fieldResponseMult, boosting, hitchedTo,
            physicsMassScale, primed, hasBoundaryField, runtime, tickInt,
          );
        }
        sys._noteWellClusterBody(e, hasClusterWell ? fieldsList : null, profile, accel, state);
      }

      appliedCount++;
      accelSum += Math.hypot(ax, az);
    }

    resultScratch.affected = appliedCount;
    resultScratch.accelSum = accelSum;
    return resultScratch;
  }

  return {
    affectedView,
    peekSlot,
    resolveSlot,
    clearAffected,
    reset,
    prepareFieldMetas,
    runMembershipPass,
    runForcePass,
    resultScratch,
  };
}
