// Shared spatial membership, cached body profiles, and zero-allocation force pass
// for src/systems/fields.js. Keeps field priority and force arithmetic in the kernel.

import { queryStepRadius } from '../spatialQuery.js';
import { nowNs } from '../simStepProfiler.js';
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
import { deliverContinuousImpulseInto } from '../../combat/physicalEffects.js';
import { isFloorLawBody } from '../../data/arenaFloorLaw.js';

const AMBIENT_TERRAIN_TYPES = new Set(['asteroid', 'wreck', 'debris', 'payload', 'cargo_pod']);
const AMBIENT_TERRAIN_DRIFT_CAP_WU_S = 14;
const AMBIENT_TERRAIN_CONE_DRIFT_CAP_WU_S = 24;
const LOOSE_GATHER_TYPES = new Set(['pickup', 'wreck', 'payload', 'mine', 'debris', 'cargo_pod']);
const NON_ENV_BODY_TYPES = new Set(['ship', 'drone', 'projectile', 'station', 'gate', 'planet', 'structure', 'fx']);
const INERT_PASS_MATERIALS = new Set(['token', 'precursor_composite', 'mineral']);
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

export function queryFieldBodies(state, center, radius, out) {
  queryStepRadius(state, center, radius, out);
  // Use the partition published for this tick. A post-classification birth
  // invalidates the roster version, but the other bodies retain their stamps.
  if (state.activityRuntime?.classifiedTick !== (state.tick | 0)) return out;
  let write = 0;
  for (let i = 0; i < out.length; i++) {
    const body = out[i];
    if ((body.collides && body._physicsPartition !== 0)
      || LOOSE_GATHER_TYPES.has(body.type)
      || body.data?.majorDebris
      || body.type === 'ship' || body.type === 'drone' || body.type === 'projectile') {
      out[write++] = body;
    }
  }
  out.length = write;
  return out;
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
            field: { id: null, ownerId: null, kind: null, x: 0, z: 0, radius: 0 },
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
      pf.kind = kind;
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

  // Compact-rock delegate trigger, checked at this field's turn in the
  // membership loop exactly as the old per-field gather checked it: a delegate
  // gather for an earlier field can promote a rock (removing its compact
  // record), and that promotion must be visible to later fields' checks.
  function hasCompactRockInField(state, fm) {
    compactScratch.length = 0;
    queryAsteroidField(state, fm.field.center, fm.env, compactScratch);
    return compactScratch.length > 0;
  }

  // Compact-rock delegate gather, verbatim from the old per-field path:
  // queryPhysicalBodies owns promotion budget and ordering, pin notes carry no
  // knownInside flag, and no distSq/maxAffected sort happens here.
  function gatherDelegateField(sys, state, fm, outSlots) {
    outSlots.length = 0;
    const field = fm.field;
    const env = fm.env;
    const isPin = fm.isPin;
    compactScratch.length = 0;
    const cands = sys._collectFieldCandidates(field, state, sys._queryOut, env);
    for (let i = 0, len = cands.length; i < len; i++) {
      const e = cands[i];
      if (isPin) sys._noteFamilyPin(field, e);
      const slot = resolveSlot(e);
      if (slot.forceable) outSlots.push(slot);
    }
  }

  // Per-field gather over the selected source: the shared union list when
  // the union gate passed, else a fresh per-field rawScratch query (the old
  // path for widely separated fields). After selection both run the old
  // sequence: fresh pos reads per field (a body moved mid-pass keeps old
  // semantics), the union-only envelope reject against the CURRENT center
  // (<= env*env; fm snapshot centers feed only the radial test below), pin
  // note, slot resolve, maxAffected sort. Raw clears after its loop;
  // unionSlots is shared and clears only at pass end.
  function gatherFieldCandidates(sys, state, fm, useUnion, outSlots) {
    outSlots.length = 0;
    const field = fm.field;
    const fcx = fm.cx;
    const fcz = fm.cz;
    const env = fm.env;
    const R2 = fm.R2;
    const isRadialSimple = fm.isRadialSimple;
    const isPin = fm.isPin;

    let candidates;
    let ccx;
    let ccz;
    let env2;
    if (useUnion) {
      const center = field.center;
      // The per-field broadphase returned nothing for a non-finite center
      // (collectStepCandidates finite-pose gate); replicate exactly.
      if (!center || !Number.isFinite(center.x) || !Number.isFinite(center.z)) return;
      ccx = center.x;
      ccz = center.z;
      env2 = env * env;
      candidates = unionSlots;
    } else {
      candidates = queryFieldBodies(state, field.center, env, rawScratch);
    }

    for (let i = 0, len = candidates.length; i < len; i++) {
      const e = candidates[i];
      const ex = e.pos.x;
      const ez = e.pos.z;
      if (useUnion) {
        const bdx = ex - ccx;
        const bdz = ez - ccz;
        if (!(bdx * bdx + bdz * bdz <= env2)) continue;
      }
      const dx = ex - fcx;
      const dz = ez - fcz;
      const distSq = dx * dx + dz * dz;
      if (isRadialSimple ? !(distSq < R2) : !fieldContainsPoint(field, ex, ez)) continue;
      if (isPin) sys._noteFamilyPin(field, e, true);
      const slot = resolveSlot(e);
      if (!slot.forceable) continue;
      slot.sortDistSq = distSq;
      outSlots.push(slot);
    }
    if (!useUnion) rawScratch.length = 0;

    if (outSlots.length > fm.maxAffected) outSlots.sort(compareSlotsByDist);
  }

  // Fused union broadphase: one spatial query covering every field envelope,
  // into the existing unionSlots scratch (previously only reset() touched it).
  // Bounds come from CURRENT field centers at membership time plus the
  // prepare-time fm.env radii — the per-field broadphase read field.center at
  // gather time, so a center moved between prepareFieldMetas and this pass
  // keeps the old candidate set. The union disc (bounds circumcircle) is used
  // only when it is no larger than the summed per-field discs; widely
  // separated fields keep their cheaper per-field queries. `force` rebuilds
  // after an intervening delegate gather without re-deciding the gate.
  function buildUnionCandidates(state, fieldsList, force) {
    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    let sumEnv2 = 0;
    let fmCount = 0;
    for (let i = 0, len = fieldsList.length; i < len; i++) {
      const field = fieldsList[i];
      if (!field || field.thermal) continue;
      const fm = fieldMetaByField.get(field);
      if (!fm) continue;
      const c = field.center;
      if (!c || !Number.isFinite(c.x) || !Number.isFinite(c.z)) continue;
      fmCount++;
      if (c.x - fm.env < minX) minX = c.x - fm.env;
      if (c.x + fm.env > maxX) maxX = c.x + fm.env;
      if (c.z - fm.env < minZ) minZ = c.z - fm.env;
      if (c.z + fm.env > maxZ) maxZ = c.z + fm.env;
      sumEnv2 += fm.env * fm.env;
    }
    if (fmCount < 2) return false;
    const halfW = (maxX - minX) / 2;
    const halfH = (maxZ - minZ) / 2;
    const radius = Math.hypot(halfW, halfH);
    if (!force && !(radius * radius <= sumEnv2)) return false;
    unionCenterScratch.x = (minX + maxX) / 2;
    unionCenterScratch.z = (minZ + maxZ) / 2;
    // Epsilon covers float rounding of the circumcircle so a body exactly on
    // a field envelope at a bounds corner is never lost; the per-field
    // envelope reject in gatherFieldCandidates restores exact candidate sets.
    const unionRadius = radius * (1 + 1e-9) + 1e-9;
    queryFieldBodies(state, unionCenterScratch, unionRadius, unionSlots);
    return true;
  }

  function runMembershipPass(sys, state, rt, fieldsList, metaSummary, affectedIds, hasAnyCombo, ph, phOn, phT, constrainedIds) {
    const fieldCount = metaSummary.count;
    const af = state.world && state.world.asteroidField;
    const hasCompactRocks = !!(af && Array.isArray(af.rocks) && af.rocks.length > 0);
    let queries = 0;
    {
      // Overlapping fields share one union broadphase query; compact-rock
      // delegate fields keep their exact interleaved gather (a delegate
      // between raw fields invalidates the union snapshot, since promotion
      // spawns are visible to later per-field queries). Widely separated
      // fields keep per-field queries. Admits stay in field order either way.
      let unionChecked = false;
      let unionUsable = false;
      let unionDirty = true;
      for (let i = 0, len = fieldsList.length; i < len; i++) {
        const field = fieldsList[i];
        if (!field || field.thermal) continue;
        const fm = fieldMetaByField.get(field);
        if (!fm) continue;
        queries++;
        if (hasCompactRocks && hasCompactRockInField(state, fm)) {
          gatherDelegateField(sys, state, fm, perFieldSlots);
          unionDirty = true;
        } else {
          if (!unionChecked) {
            unionUsable = buildUnionCandidates(state, fieldsList, false);
            unionChecked = true;
            unionDirty = false;
          } else if (unionUsable && unionDirty) {
            unionSlots.length = 0;
            unionUsable = buildUnionCandidates(state, fieldsList, true);
            unionDirty = false;
          }
          gatherFieldCandidates(sys, state, fm, unionUsable, perFieldSlots);
        }
        let fieldAffected = 0;
        const maxAffected = fm.maxAffected;
        const isMatSel = fm.isMaterialSelective;
        const hasFilters = fm.hasFilters;
        for (let j = 0, pLen = perFieldSlots.length; j < pLen; j++) {
          const slot = perFieldSlots[j];
          const e = slot.entity;
          // A constrained body must not consume a free body's force slot.
          if (constrainedIds && constrainedIds.has(e.id)) continue;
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
      // Release union candidate refs with the pass, matching rawScratch's
      // per-gather clearing: a skipped step must never expose stale candidates.
      unionSlots.length = 0;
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

  function runForcePass(sys, state, rt, fieldsList, metaSummary, dt, now, pass) {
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

    let contacts = hasAnyPressureFront ? [] : null;
    const focusId = state.player?.targetId;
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

      const startContact = contacts?.length ?? 0;
      if (hasAnyPressureFront) {
        if (!profile) {
          profile = syncProfileForComplexPath(
            slot, e, state, profileMass, fieldResponseMult, boosting, hitchedTo,
            physicsMassScale, primed, hasBoundaryField, runtime, tickInt,
          );
        }
        sys._applyPressureFront(state, rt, e, mf, profile, dt, now, contacts);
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

      const delivered = deliverContinuousImpulseInto(state, e, impulse, evidence, dt, deliveredScratch);
      if (!delivered.accepted) continue;

      // Take a bounded visual sample before the solver reuses its contribution rows.
      // A new field speaks immediately. Stagger sustained loads across six ticks.
      if (rt.deployed && ((contacts?.length ?? 0) < 48 || slot.id === focusId) && slot.id !== playerId) {
        const parts = sys._wellContributions;
        for (let j = 0; j < parts.count; j++) {
          const { field, ax: px, az: pz } = parts.entries[j];
          const cast = rt.deployed[field.id];
          if (!cast || (field.kind !== FIELD_KINDS.WELL && field.kind !== FIELD_KINDS.REPULSOR)
            || (!px && !pz) || (cast.deployedAt !== now && (tickInt + i) % 6 !== 0)) continue;
          const scale = (delivered.x * ax + delivered.z * az) / (mass * (ax * ax + az * az));
          if (!(scale > 0)) continue;
          contacts ??= [];
          let hit;
          for (let k = startContact; k < contacts.length; k++) {
            if (contacts[k].fieldId === field.id) { hit = contacts[k]; break; }
          }
          if (hit) {
            hit.dx += px * scale;
            hit.dz += pz * scale;
          } else if (contacts.length < (slot.id === focusId ? 52 : 48)) {
            contacts.push({ fieldId: field.id, kind: field.kind, targetId: slot.id,
              generation: slot.gen, dx: px * scale, dz: pz * scale });
          }
        }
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
      slot.fbAx = delivered.x / (mass * dt);
      slot.fbAz = delivered.z / (mass * dt);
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

    if (contacts?.length) sys.bus.emit('fields:contacts', { tick, contacts });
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
