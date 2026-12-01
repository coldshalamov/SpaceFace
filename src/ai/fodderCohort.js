// Cheap fodder cohort: a loose moving frame with shared flow, local separation,
// and a visible physics-coast after player impulses. Planning only — no position
// or velocity writes. Members track desired state through the canonical actuator.
// Neighbor scans use the existing spatial hash; steering weights are normalized
// so the result does not grow with neighbor count (§21A.14).

import {
  clamp,
  distance2,
  finite,
  saturate,
  wrapAngle,
} from './contracts.js';
import {
  COHORT_PHASE,
  COHORT_RECIPE_CRESCENT,
  COHORT_RECIPE_RIVER,
  getCohortRecipe,
  hullClearanceSpacing,
} from '../data/squadChoreography.js';
import { hasActiveSpatialHash } from '../core/spatialQuery.js';
import { playerFixFor } from './playerAwareness.js';

const COHORT_FIX_SCRATCH = {};

export {
  COHORT_PHASE,
  COHORT_RECIPE_CRESCENT,
  COHORT_RECIPE_RIVER,
};

export const STEERING_KEYS = Object.freeze([
  'flow',
  'slot',
  'separation',
  'alignment',
  'hazard',
  'pressure',
]);

export const PHASE_WEIGHTS = Object.freeze({
  [COHORT_PHASE.STREAM]: Object.freeze({
    flow: 0.38, slot: 0.12, separation: 0.32, alignment: 0.10, hazard: 0.12, pressure: 0.05,
  }),
  [COHORT_PHASE.PRESS]: Object.freeze({
    flow: 0.28, slot: 0.16, separation: 0.30, alignment: 0.08, hazard: 0.12, pressure: 0.14,
  }),
  [COHORT_PHASE.REFORM]: Object.freeze({
    flow: 0.24, slot: 0.28, separation: 0.30, alignment: 0.10, hazard: 0.12, pressure: 0.04,
  }),
});

const INTERCEPT_REF = 72;
const FRAME_MAX_ACCEL = 38;
const FRAME_MAX_YAW = 0.72;
const EPS = 1e-9;
const LOOKAHEAD_S = 0.55;
// Ballistic dodges publish a farther slot so the desired-state PD treats them as a course
// change instead of a station nudge (a thrown body closes 40+ WU in that same span).
const DODGE_LOOKAHEAD_S = 1.5;
// Thrown lights stay ballistic toward mass. Lookahead is short enough that an empty-space
// lateral shove (Motion Lab M11) does not limp the pack, and long enough that a shove into
// rock / well / the line ahead still reads as ammunition.
const AMMUNITION_LOOKAHEAD_S = 1.15;
const AMMUNITION_MIN_SPEED = 18;
const AMMUNITION_LATERAL_PAD = 6;
const WELL_KIND = 'well';

let forcedMutation = null;

export function forceFodderCohortMutation(spec = null) {
  if (spec == null || spec === false) {
    forcedMutation = null;
    return null;
  }
  forcedMutation = { ...spec };
  return forcedMutation;
}

export function isFodderCohortMutationForced() {
  return forcedMutation != null;
}

export function cohortRecipeFromEntity(entity) {
  const ai = entity && entity.data && entity.data.ai;
  // A pack-brain hull steers itself (src/ai/pack/packBrain.js); no cohort may also drive it.
  if (!ai || ai.packBrain === true) return null;
  // A role-problem hull (support screen, anchor, disruptor, elite ace) is a tactical stack
  // actor with its own verb. Its squad still gives it a formation; the fodder cohort must not
  // also submit a maneuver or the two drivers fight for the same hull every tick.
  if (entity.data && entity.data.counterVerb) return null;
  const id = ai.cohortRecipe || ai.fodderRecipe;
  return getCohortRecipe(id) ? id : null;
}

export function createFodderCohortDirector({ seed = 1 } = {}) {
  return new FodderCohortDirector(seed);
}

export class FodderCohortDirector {
  constructor(seed = 1) {
    this.seed = seed >>> 0;
    this.cohorts = new Map();
    this.byEntity = new Map();
    this.lastTick = -1;
    this.lastCost = emptyCost();
    this.queryScratch = [];
    this.fallbackScratch = [];
    this.neighborScratch = [];
    this.massScratch = [];
    this.componentScratch = {
      flow: { x: 0, z: 0 },
      slot: { x: 0, z: 0 },
      separation: { x: 0, z: 0 },
      alignment: { x: 0, z: 0 },
      hazard: { x: 0, z: 0 },
      pressure: { x: 0, z: 0 },
    };
    this.weightScratch = {
      flow: 0, slot: 0, separation: 0, alignment: 0, hazard: 0, pressure: 0,
    };
  }

  has(entityId) {
    return this.byEntity.has(entityId);
  }

  activeCohortCount() {
    return this.cohorts.size;
  }

  planFor(entityId) {
    const link = this.byEntity.get(entityId);
    return link ? link.plan : null;
  }

  inspect(cohortId = null) {
    if (cohortId != null) {
      const cohort = this.cohorts.get(cohortId);
      return cohort ? snapshotCohort(cohort) : null;
    }
    const out = {};
    for (const [id, cohort] of this.cohorts) out[String(id)] = snapshotCohort(cohort);
    return out;
  }

  forget(entityId) {
    const link = this.byEntity.get(entityId);
    if (!link) return;
    this.byEntity.delete(entityId);
    const cohort = this.cohorts.get(link.cohortId);
    if (!cohort) return;
    const rec = cohort.members.get(entityId);
    if (rec) rec.alive = false;
  }

  stepAll(tick, dt, groups, targetLookup, state) {
    this.lastTick = tick | 0;
    const live = new Set();
    resetCost(this.lastCost);
    // The mass list is cohort-independent (per-cohort exclusions are applied at
    // consumption), so it is built once per tick and shared by every cohort.
    if (groups && groups.length) collectMassBodies(this, state);
    for (const group of groups || []) {
      if (!group || group.id == null) continue;
      live.add(group.id);
      this._stepCohort(tick | 0, dt, group, targetLookup, state);
    }
    const retire = this.retireScratch || (this.retireScratch = []);
    retire.length = 0;
    for (const id of this.cohorts.keys()) {
      if (live.has(id)) continue;
      retire.push(id);
    }
    for (let i = 0; i < retire.length; i++) this._retire(retire[i]);
  }

  _retire(cohortId) {
    const cohort = this.cohorts.get(cohortId);
    if (!cohort) return;
    for (const id of cohort.members.keys()) this.byEntity.delete(id);
    this.cohorts.delete(cohortId);
  }

  _stepCohort(tick, dt, group, targetLookup, state) {
    const recipeId = group.recipeId || COHORT_RECIPE_RIVER;
    const recipe = getCohortRecipe(recipeId);
    if (!recipe) return;
    let cohort = this.cohorts.get(group.id);
    const members = Array.isArray(group.members) ? group.members : [];
    if (!cohort) {
      cohort = seedCohort(group.id, recipeId, recipe, members, tick, this.seed);
      this.cohorts.set(group.id, cohort);
    }
    syncMembers(cohort, members, recipe);
    const target = resolveTarget(group, members, targetLookup, cohort, state);
    const mutation = mutationSpec();
    stepCohort(this, cohort, recipe, target, tick, dt, state, mutation);
    publishPlans(this, cohort, recipe, tick);
  }
}

export function normalizeSteeringWeights(weights) {
  const out = {
    flow: 0, slot: 0, separation: 0, alignment: 0, hazard: 0, pressure: 0,
  };
  let sum = 0;
  for (let i = 0; i < STEERING_KEYS.length; i++) {
    const key = STEERING_KEYS[i];
    const w = weights && Number.isFinite(weights[key]) ? Math.max(0, weights[key]) : 0;
    out[key] = w;
    sum += w;
  }
  if (sum <= EPS) return out;
  for (let i = 0; i < STEERING_KEYS.length; i++) {
    const key = STEERING_KEYS[i];
    out[key] /= sum;
  }
  return out;
}

/**
 * Mean (not sum) of in-radius repulsion. Identical neighbors in the same place
 * do not grow the vector when the count rises — the result is O(1) in N.
 */
export function meanNeighborSeparation(self, neighbors, radius, membersOnly = false) {
  let x = 0;
  let z = 0;
  let n = 0;
  const r = radius > EPS ? radius : 0;
  for (let i = 0; i < (neighbors ? neighbors.length : 0); i++) {
    const other = neighbors[i];
    if (!other) continue;
    if (membersOnly && other.member === false) continue;
    const dx = self.x - other.x;
    const dz = self.z - other.z;
    const dist = Math.hypot(dx, dz);
    if (dist < EPS || dist >= r) continue;
    const push = (r - dist) / r;
    x += (dx / dist) * push;
    z += (dz / dist) * push;
    n++;
  }
  if (!n) return { x: 0, z: 0, neighbors: 0 };
  return { x: x / n, z: z / n, neighbors: n };
}

/**
 * True when `origin` closing along `vel` would meet `target` within `lookS`.
 * Used so a thrown light stays ballistic into rock / well / the body ahead, and so a
 * body in that corridor goes limp — ammunition, not a dodge.
 */
export function isAmmunitionCourse(origin, vel, originRadius, target, targetRadius, lookS = AMMUNITION_LOOKAHEAD_S) {
  if (!origin || !vel || !target) return false;
  const spd = Math.hypot(finite(vel.x), finite(vel.z));
  if (spd < AMMUNITION_MIN_SPEED) return false;
  const ux = vel.x / spd;
  const uz = vel.z / spd;
  const dx = finite(target.x) - finite(origin.x);
  const dz = finite(target.z) - finite(origin.z);
  const along = dx * ux + dz * uz;
  const r0 = originRadius > 0 ? originRadius : 8;
  const r1 = targetRadius > 0 ? targetRadius : 8;
  const reach = spd * (lookS > 0 ? lookS : AMMUNITION_LOOKAHEAD_S) + r0 + r1;
  if (along < -r0 || along > reach) return false;
  const lat = Math.abs(dx * -uz + dz * ux);
  return lat <= r0 + r1 + AMMUNITION_LATERAL_PAD;
}

export function isInsideWell(pos, wells) {
  if (!pos || !wells || !wells.length) return false;
  for (let i = 0; i < wells.length; i++) {
    const well = wells[i];
    if (!well || well.well !== true) continue;
    const radius = well.radius > 0 ? well.radius : 0;
    if (radius <= EPS) continue;
    if (Math.hypot(finite(pos.x) - well.x, finite(pos.z) - well.z) < radius) return true;
  }
  return false;
}

export function composeDesiredVelocity(components, weights, speedCap) {
  const w = normalizeSteeringWeights(weights);
  let x = 0;
  let z = 0;
  for (let i = 0; i < STEERING_KEYS.length; i++) {
    const key = STEERING_KEYS[i];
    const c = components && components[key];
    if (!c) continue;
    x += w[key] * finite(c.x);
    z += w[key] * finite(c.z);
  }
  const cap = speedCap > 0 ? speedCap : 0;
  const mag = Math.hypot(x, z);
  if (cap > EPS && mag > cap) {
    const s = cap / mag;
    x *= s;
    z *= s;
  }
  return { x, z, weights: w, mag: Math.hypot(x, z) };
}

function mutationSpec() {
  return forcedMutation || null;
}

function emptyCost() {
  return {
    members: 0,
    neighborQueries: 0,
    neighborVisits: 0,
    maxNeighbors: 0,
    usedSpatialHash: false,
    allPairs: false,
    queryMode: 'none',
  };
}

function resetCost(cost) {
  cost.members = 0;
  cost.neighborQueries = 0;
  cost.neighborVisits = 0;
  cost.maxNeighbors = 0;
  cost.usedSpatialHash = false;
  cost.allPairs = false;
  cost.queryMode = 'none';
}

function seedCohort(id, recipeId, recipe, members, tick, seed) {
  const live = members.filter((e) => e && e.alive !== false && e.pos);
  const origin = centroid(live);
  const heading = averageHeading(live);
  const vel = averageVel(live);
  const gate = readGate(members, origin);
  const dirX = Math.cos(heading);
  const dirZ = Math.sin(heading);
  let px = origin.x;
  let pz = origin.z;
  if (recipe.shape === 'crescent') {
    px = gate.x;
    pz = gate.z;
  } else {
    const head = headCentroid(live, dirX, dirZ);
    px = head.x;
    pz = head.z;
  }
  return {
    id,
    recipeId,
    shape: recipe.shape,
    seed: seed >>> 0,
    bornTick: tick,
    originGate: { x: gate.x, z: gate.z },
    targetId: null,
    flowPath: {
      ax: gate.x,
      az: gate.z,
      bx: gate.x + dirX * 420,
      bz: gate.z + dirZ * 420,
      width: recipe.corridorWidth,
      dirX,
      dirZ,
    },
    phase: COHORT_PHASE.STREAM,
    phaseStartedTick: tick,
    densityTarget: recipe.densityTarget,
    speedBand: { min: recipe.speedBand.min, max: recipe.speedBand.max },
    disruption: { count: 0, until: -1 },
    reformPolicy: recipe.reformPolicy,
    position: { x: px, z: pz },
    velocity: { x: vel.x, z: vel.z },
    heading,
    angularVelocity: 0,
    integrity: 1,
    integrityMin: 1,
    members: new Map(),
    lastTarget: { id: null, x: 0, z: 0, vx: 0, vz: 0, radius: 8 },
    lastCost: emptyCost(),
    predicted: { x: 0, z: 0 },
  };
}

function headCentroid(entities, dirX, dirZ) {
  if (!entities.length) return { x: 0, z: 0 };
  let best = -Infinity;
  for (const e of entities) {
    const along = finite(e.pos.x) * dirX + finite(e.pos.z) * dirZ;
    if (along > best) best = along;
  }
  let x = 0;
  let z = 0;
  let n = 0;
  for (const e of entities) {
    const along = finite(e.pos.x) * dirX + finite(e.pos.z) * dirZ;
    if (along < best - 24) continue;
    x += finite(e.pos.x);
    z += finite(e.pos.z);
    n++;
  }
  return n ? { x: x / n, z: z / n } : { x: entities[0].pos.x, z: entities[0].pos.z };
}

function readGate(members, fallback) {
  for (const entity of members || []) {
    const ai = entity && entity.data && entity.data.ai;
    const gate = ai && ai.cohortGate;
    if (gate && Number.isFinite(gate.x) && Number.isFinite(gate.z)) {
      return { x: gate.x, z: gate.z };
    }
  }
  return { x: fallback.x, z: fallback.z };
}

function syncMembers(cohort, members, recipe) {
  const seen = cohort.syncSeenScratch || (cohort.syncSeenScratch = new Set());
  seen.clear();
  const ordered = members.slice().sort((a, b) => compareId(a && a.id, b && b.id));
  let liveCount = 0;
  for (let i = 0; i < ordered.length; i++) if (ordered[i] && ordered[i].id != null) liveCount++;
  const laneCount = laneCountFor(recipe, liveCount);
  let index = 0;
  for (let i = 0; i < ordered.length; i++) {
    const entity = ordered[i];
    if (!entity || entity.id == null) continue;
    seen.add(entity.id);
    let rec = cohort.members.get(entity.id);
    if (!rec) {
      rec = makeMember(entity.id, index, laneCount, recipe);
      cohort.members.set(entity.id, rec);
    }
    rec.lane = index % laneCount;
    rec.along = Math.floor(index / laneCount);
    rec.arcIndex = index;
    rec.memberIndex = index;
    rec.entity = entity;
    copyLive(rec, entity);
    index++;
  }
  for (const [id, rec] of cohort.members) {
    if (seen.has(id)) continue;
    rec.alive = false;
    rec.hullFraction = 0;
    rec.entity = null;
  }
  cohort.liveCount = index;
  cohort.laneCount = laneCount;
}

function laneCountFor(recipe, n) {
  if (recipe.shape === 'crescent') return Math.max(1, n);
  if (n <= 6) return 2;
  if (n <= 12) return 3;
  if (n <= 20) return 4;
  return 5;
}

function makeMember(id, index, laneCount, recipe) {
  return {
    id,
    lane: index % laneCount,
    along: Math.floor(index / laneCount),
    arcIndex: index,
    memberIndex: index,
    alive: true,
    pos: { x: 0, z: 0 },
    vel: { x: 0, z: 0 },
    rot: 0,
    radius: 8,
    hullFraction: 1,
    slot: { x: 0, z: 0, vx: 0, vz: 0, heading: 0 },
    shapeSlot: { x: 0, z: 0, vx: 0, vz: 0 },
    slotError: 0,
    shapeError: 0,
    slotReady: false,
    disrupted: false,
    disruptedUntil: -1,
    coast: false,
    dodging: false,
    incomingId: null,
    breakFormation: false,
    speedFraction: recipe.cruiseSpeed / INTERCEPT_REF,
    faceTarget: false,
    neighborCount: 0,
    lastRelV: 0,
    ammunition: false,
    rejoinTick: null,
    live: { pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, rot: 0, radius: 8, hullFraction: 1 },
    entity: null,
    plan: null,
  };
}

function copyLive(rec, entity) {
  const pos = entity.pos || { x: 0, z: 0 };
  const vel = entity.vel || { x: 0, z: 0 };
  rec.alive = entity.alive !== false && !(entity.flags && entity.flags.disabled);
  if (entity.hull != null && entity.hull <= 0) rec.alive = false;
  rec.pos.x = finite(pos.x);
  rec.pos.z = finite(pos.z);
  rec.vel.x = finite(vel.x);
  rec.vel.z = finite(vel.z);
  rec.rot = finite(entity.rot);
  rec.radius = Math.max(4, finite(entity.radius, 8));
  const hullMax = Number.isFinite(entity.hullMax) && entity.hullMax > 0 ? entity.hullMax : 1;
  rec.hullFraction = rec.alive ? saturate(finite(entity.hull, hullMax) / hullMax) : 0;
  rec.live.pos.x = rec.pos.x;
  rec.live.pos.z = rec.pos.z;
  rec.live.vel.x = rec.vel.x;
  rec.live.vel.z = rec.vel.z;
  rec.live.rot = rec.rot;
  rec.live.radius = rec.radius;
  rec.live.hullFraction = rec.hullFraction;
}

function resolveTarget(group, members, targetLookup, cohort, state = null) {
  let id = group.targetId;
  if (id == null && typeof targetLookup === 'function') {
    for (const entity of members) {
      const combat = entity && entity.data && entity.data.combat;
      if (combat && combat.targetId != null) {
        id = combat.targetId;
        break;
      }
    }
  }
  const entity = id != null && typeof targetLookup === 'function' ? targetLookup(id) : null;
  // A cloaked player the cohort cannot see: the cohort's frame closes on the last known position
  // (the one shared rule, src/ai/playerAwareness.js), judged from the cohort's lead hull.
  if (entity && entity.pos && state && entity.id === state.playerId && members && members[0]) {
    const fix = playerFixFor(state, members[0], COHORT_FIX_SCRATCH);
    if (!fix.seen) {
      cohort.lastTarget.id = entity.id;
      cohort.lastTarget.x = fix.x;
      cohort.lastTarget.z = fix.z;
      cohort.lastTarget.vx = 0;
      cohort.lastTarget.vz = 0;
      cohort.lastTarget.radius = Math.max(4, finite(entity.radius, 8));
      cohort.targetId = entity.id;
      return cohort.lastTarget;
    }
  }
  if (entity && entity.pos) {
    cohort.lastTarget.id = entity.id;
    cohort.lastTarget.x = finite(entity.pos.x);
    cohort.lastTarget.z = finite(entity.pos.z);
    cohort.lastTarget.vx = finite(entity.vel && entity.vel.x);
    cohort.lastTarget.vz = finite(entity.vel && entity.vel.z);
    cohort.lastTarget.radius = Math.max(4, finite(entity.radius, 8));
    cohort.targetId = entity.id;
    return cohort.lastTarget;
  }
  if (cohort.lastTarget.id != null) return cohort.lastTarget;
  return null;
}

function stepCohort(director, cohort, recipe, target, tick, dt, state, mutation) {
  const step = Number.isFinite(dt) && dt > 0 ? dt : 1 / 60;
  writeShapeSlots(cohort, recipe, target);
  updateIntegrity(cohort);
  detectDisruption(cohort, recipe, tick, step, mutation, director.massScratch);
  advancePhase(cohort, recipe, target, tick, step);
  integrateFrame(cohort, recipe, target, step);
  writeShapeSlots(cohort, recipe, target);
  steerMembers(director, cohort, recipe, target, tick, step, state, mutation);
}

// Module scratch: hullClearanceSpacing only reads its input and this runs synchronously,
// so the radii list needs no per-call allocation (currentSpacing runs twice per cohort tick).
const SPACING_RADII_SCRATCH = [];
function currentSpacing(cohort, recipe) {
  SPACING_RADII_SCRATCH.length = 0;
  for (const rec of cohort.members.values()) {
    if (rec.alive) SPACING_RADII_SCRATCH.push(rec.radius);
  }
  const scale = recipe.shape === 'crescent' ? 1.05 : 1;
  return Math.max(recipe.densityTarget, hullClearanceSpacing(SPACING_RADII_SCRATCH, scale));
}

function writeShapeSlots(cohort, recipe, target) {
  const spacing = currentSpacing(cohort, recipe);
  const c = Math.cos(cohort.heading);
  const s = Math.sin(cohort.heading);
  const fwdX = c;
  const fwdZ = s;
  const rightX = -s;
  const rightZ = c;
  const cruise = recipe.cruiseSpeed;
  const n = Math.max(1, cohort.liveCount || 1);
  const lanes = Math.max(1, cohort.laneCount || 1);
  const mid = (lanes - 1) * 0.5;
  const laneSpacing = recipe.laneSpacing || spacing;
  const alongSpacing = recipe.alongSpacing || spacing;
  const arcSpan = recipe.arcSpan;
  const arcRadius = recipe.arcRadius;

  for (const rec of cohort.members.values()) {
    if (!rec.alive) continue;
    let ox;
    let oz;
    if (recipe.shape === 'crescent') {
      const u = n <= 1 ? 0.5 : rec.arcIndex / Math.max(1, n - 1);
      const ang = -arcSpan * 0.5 + arcSpan * u;
      const localFwd = -Math.cos(ang) * arcRadius;
      const localRight = Math.sin(ang) * arcRadius;
      ox = fwdX * localFwd + rightX * localRight;
      oz = fwdZ * localFwd + rightZ * localRight;
    } else {
      const rightOff = (rec.lane - mid) * laneSpacing;
      const backOff = -rec.along * alongSpacing;
      ox = fwdX * backOff + rightX * rightOff;
      oz = fwdZ * backOff + rightZ * rightOff;
    }
    rec.shapeSlot.x = cohort.position.x + ox;
    rec.shapeSlot.z = cohort.position.z + oz;
    rec.shapeSlot.vx = cohort.velocity.x;
    rec.shapeSlot.vz = cohort.velocity.z;
    rec.shapeError = distance2(rec.pos, rec.shapeSlot);
    rec.slotReady = true;
  }
  cohort.spacing = spacing;
  cohort.cruise = cruise;
}

function updateIntegrity(cohort) {
  let total = 0;
  let live = 0;
  let disrupted = 0;
  for (const rec of cohort.members.values()) {
    total++;
    if (!rec.alive) continue;
    live++;
    if (rec.disrupted) disrupted++;
  }
  const liveFrac = total ? live / total : 0;
  const disruptFrac = live ? disrupted / live : 0;
  const integrity = saturate(liveFrac * (1 - 0.32 * disruptFrac));
  cohort.integrity = integrity;
  if (integrity < cohort.integrityMin) cohort.integrityMin = integrity;
  cohort.disruption.count = disrupted;
}

// The mass list is cohort-independent: per-cohort exclusions (own members, the
// cohort target) are applied where the shared list is consumed, so it is built
// once per stepAll instead of once per cohort.
function collectMassBodies(director, state) {
  const scratch = director.massScratch;
  let n = 0;
  const addHazard = (entity) => {
    if (!entity || !entity.pos || entity.alive === false) return;
    if (!isHazard(entity)) return;
    const slot = massSlot(scratch, n++);
    slot.x = finite(entity.pos.x);
    slot.z = finite(entity.pos.z);
    slot.radius = Math.max(4, finite(entity.radius, 8));
    slot.well = false;
    slot.id = entity.id;
  };
  // Collidables already exclude dressing FX and non-solid ghosts. Ships fail isHazard.
  const index = state && state.entityIndex;
  const collidables = index && index.__spacefaceEntityIndexV1 && index.ready === true
    ? index.collidables
    : null;
  const list = collidables || (state && state.entityList);
  for (let i = 0; i < (list ? list.length : 0); i++) addHazard(list[i]);
  const fields = state && state.fields;
  const snap = fields && (Array.isArray(fields.active) && fields.active.length
    ? fields.active
    : fields.snapshot);
  for (let i = 0; i < (snap ? snap.length : 0); i++) {
    const field = snap[i];
    if (!field || field.kind !== WELL_KIND) continue;
    const center = field.center || field;
    if (!Number.isFinite(center.x) || !Number.isFinite(center.z)) continue;
    const slot = massSlot(scratch, n++);
    slot.x = center.x;
    slot.z = center.z;
    slot.radius = Math.max(8, finite(field.radius, 0));
    slot.well = true;
    slot.id = null;
  }
  scratch.length = n;
}

function massSlot(scratch, index) {
  let slot = scratch[index];
  if (!slot) {
    slot = { x: 0, z: 0, radius: 8, well: false, id: null };
    scratch[index] = slot;
  }
  return slot;
}

function massAppliesToCohort(mass, cohort) {
  const id = mass.id;
  return id == null || (id !== cohort.targetId && !cohort.members.has(id));
}

function detectDisruption(cohort, recipe, tick, dt, mutation, masses) {
  const cancel = !!(mutation && mutation.cancelImpulses);
  const flowVx = cohort.velocity.x;
  const flowVz = cohort.velocity.z;
  const flowSpd = Math.hypot(flowVx, flowVz) || 1;
  const flowX = flowVx / flowSpd;
  const flowZ = flowVz / flowSpd;
  const settling = tick - (cohort.bornTick || 0) < 24;
  const massList = masses || [];

  for (const rec of cohort.members.values()) {
    if (!rec.alive) {
      rec.disrupted = true;
      rec.coast = false;
      rec.breakFormation = true;
      rec.ammunition = false;
      continue;
    }
    if (!rec.slotReady) continue;
    const relV = Math.hypot(rec.vel.x - flowVx, rec.vel.z - flowVz);
    const lateral = Math.abs((rec.pos.x - rec.shapeSlot.x) * -flowZ + (rec.pos.z - rec.shapeSlot.z) * flowX);
    rec.lateralError = lateral;
    const prevRelV = rec.lastRelV || 0;
    rec.lastRelV = relV;
    const velocitySpike = !settling && relV > 44 && relV > prevRelV + 16;
    if (velocitySpike && cancel) {
      rec.disrupted = true;
      rec.disruptedUntil = tick;
    } else if (velocitySpike && !rec.disrupted && !cancel) {
      const extra = saturate((relV - 44) / 60);
      const coastTicks = Math.round((recipe.coastMinS + extra * (recipe.coastMaxS - recipe.coastMinS)) / dt);
      rec.disrupted = true;
      rec.disruptedUntil = tick + clamp(coastTicks, 48, 96);
    }
    rec.coast = !cancel && rec.disrupted && tick < rec.disruptedUntil;
    rec.breakFormation = rec.coast;
    rec.ammunition = false;
  }

  if (!cancel) {
    for (const rec of cohort.members.values()) {
      if (!rec.alive || !rec.slotReady) continue;
      if (rec.disrupted && massOnCourseOrWell(rec, cohort, massList)) {
        rec.ammunition = true;
        rec.coast = true;
        rec.breakFormation = true;
        rec.disruptedUntil = Math.max(rec.disruptedUntil, tick + 2);
      }
    }
    for (const rec of cohort.members.values()) {
      if (!rec.alive || !rec.slotReady || rec.disrupted) continue;
      if (!incomingAmmunitionTowardMass(rec, cohort, massList)) continue;
      const coastTicks = Math.round(recipe.coastMinS / dt);
      rec.disrupted = true;
      rec.disruptedUntil = tick + clamp(coastTicks, 48, 96);
      rec.coast = true;
      rec.breakFormation = true;
      rec.ammunition = true;
    }
  }

  for (const rec of cohort.members.values()) {
    if (!rec.alive || !rec.slotReady) continue;
    const spd = Math.hypot(rec.vel.x, rec.vel.z);
    const align = spd > 0.5 ? (rec.vel.x * flowX + rec.vel.z * flowZ) / spd : 0;
    if (rec.disrupted && !rec.coast && (align > 0.42 || tick >= rec.disruptedUntil + 18)) {
      rec.disrupted = false;
      rec.disruptedUntil = -1;
      rec.ammunition = false;
      rec.rejoinTick = tick;
    }
  }

  let until = cohort.disruption.until;
  for (const rec of cohort.members.values()) {
    if (rec.alive && rec.coast && rec.disruptedUntil > until) until = rec.disruptedUntil;
  }
  cohort.disruption.until = until;
}

function massOnCourseOrWell(rec, cohort, masses) {
  if (isInsideWell(rec.pos, masses)) return true;
  for (let i = 0; i < masses.length; i++) {
    const mass = masses[i];
    if (!massAppliesToCohort(mass, cohort)) continue;
    if (isAmmunitionCourse(rec.pos, rec.vel, rec.radius, mass, mass.radius)) return true;
  }
  return false;
}

function incomingAmmunitionTowardMass(rec, cohort, masses) {
  if (!masses.length) return false;
  for (const other of cohort.members.values()) {
    if (!other.alive || other.id === rec.id || !other.coast) continue;
    if (!isAmmunitionCourse(other.pos, other.vel, other.radius, rec.pos, rec.radius)) continue;
    if (isInsideWell(rec.pos, masses)) return true;
    for (let i = 0; i < masses.length; i++) {
      const mass = masses[i];
      if (!massAppliesToCohort(mass, cohort)) continue;
      if (isAmmunitionCourse(other.pos, other.vel, other.radius, mass, mass.radius, AMMUNITION_LOOKAHEAD_S * 1.35)) {
        return true;
      }
    }
  }
  return false;
}

function advancePhase(cohort, recipe, target, tick, dt) {
  const age = (tick - cohort.phaseStartedTick) * dt;
  const dist = target
    ? Math.hypot(target.x - cohort.position.x, target.z - cohort.position.z)
    : Infinity;
  const standoff = recipe.standoff || 0;
  if (cohort.phase === COHORT_PHASE.STREAM) {
    if (cohort.integrity < 0.74) {
      enterPhase(cohort, COHORT_PHASE.REFORM, tick);
    } else if (standoff > 0 && dist <= standoff * 1.15) {
      enterPhase(cohort, COHORT_PHASE.PRESS, tick);
    }
  } else if (cohort.phase === COHORT_PHASE.PRESS) {
    if (cohort.integrity < 0.74) enterPhase(cohort, COHORT_PHASE.REFORM, tick);
    else if (standoff > 0 && dist > standoff * 1.55) enterPhase(cohort, COHORT_PHASE.STREAM, tick);
  } else if (cohort.phase === COHORT_PHASE.REFORM) {
    const settled = formationSettled(cohort);
    if ((settled && age >= 0.35) || age >= 2.4) {
      enterPhase(cohort, standoff > 0 && dist <= standoff * 1.15 ? COHORT_PHASE.PRESS : COHORT_PHASE.STREAM, tick);
    }
  }
}

function enterPhase(cohort, phase, tick) {
  if (cohort.phase === phase) return;
  cohort.phase = phase;
  cohort.phaseStartedTick = tick;
}

function formationSettled(cohort) {
  const spacing = cohort.spacing || 40;
  let n = 0;
  let ok = 0;
  for (const rec of cohort.members.values()) {
    if (!rec.alive || rec.coast) continue;
    n++;
    if (rec.shapeError <= spacing * 1.2) ok++;
  }
  return n >= 2 && ok >= Math.max(2, n - 1);
}

function integrateFrame(cohort, recipe, target, dt) {
  const predX = target ? target.x + target.vx * 0.35 : cohort.position.x + cohort.flowPath.dirX * 80;
  const predZ = target ? target.z + target.vz * 0.35 : cohort.position.z + cohort.flowPath.dirZ * 80;
  cohort.predicted.x = predX;
  cohort.predicted.z = predZ;

  const gateX = cohort.originGate.x;
  const gateZ = cohort.originGate.z;
  const toGateX = gateX - cohort.position.x;
  const toGateZ = gateZ - cohort.position.z;
  const gateAhead = toGateX * cohort.flowPath.dirX + toGateZ * cohort.flowPath.dirZ;
  let aimX;
  let aimZ;
  if (recipe.shape === 'river' && gateAhead > 28) {
    aimX = gateX;
    aimZ = gateZ;
  } else {
    aimX = predX;
    aimZ = predZ;
  }
  const dx = aimX - cohort.position.x;
  const dz = aimZ - cohort.position.z;
  const dist = Math.hypot(dx, dz) || 1;
  const desiredHeading = Math.atan2(dz, dx);
  const headingErr = wrapAngle(desiredHeading - cohort.heading);
  const yaw = clamp(headingErr * 1.15, -FRAME_MAX_YAW, FRAME_MAX_YAW);
  cohort.angularVelocity = yaw;
  cohort.heading = wrapAngle(cohort.heading + yaw * dt);
  const dirX = Math.cos(cohort.heading);
  const dirZ = Math.sin(cohort.heading);
  cohort.flowPath.dirX = dirX;
  cohort.flowPath.dirZ = dirZ;
  cohort.flowPath.bx = predX;
  cohort.flowPath.bz = predZ;

  const anchored = liveAnchor(cohort, recipe, dirX, dirZ);
  let cruise = recipe.cruiseSpeed;
  if (recipe.shape === 'crescent') {
    const standoff = recipe.standoff || 240;
    if (dist < standoff) cruise *= saturate((dist - standoff * 0.45) / Math.max(standoff * 0.55, 1));
  }
  const follow = 3.2;
  cohort.position.x += (anchored.x - cohort.position.x) * saturate(follow * dt);
  cohort.position.z += (anchored.z - cohort.position.z) * saturate(follow * dt);
  const dvx = dirX * cruise - cohort.velocity.x;
  const dvz = dirZ * cruise - cohort.velocity.z;
  cohort.velocity.x += clamp(dvx * 2.2, -FRAME_MAX_ACCEL, FRAME_MAX_ACCEL) * dt;
  cohort.velocity.z += clamp(dvz * 2.2, -FRAME_MAX_ACCEL, FRAME_MAX_ACCEL) * dt;
  const spd = Math.hypot(cohort.velocity.x, cohort.velocity.z);
  const maxSpd = recipe.speedBand.max;
  if (spd > maxSpd && spd > EPS) {
    const s = maxSpd / spd;
    cohort.velocity.x *= s;
    cohort.velocity.z *= s;
  }
  cohort.position.x += cohort.velocity.x * dt * 0.35;
  cohort.position.z += cohort.velocity.z * dt * 0.35;
}

function liveAnchor(cohort, recipe, dirX, dirZ) {
  let x = 0;
  let z = 0;
  let n = 0;
  let best = -Infinity;
  for (const rec of cohort.members.values()) {
    if (!rec.alive || rec.coast) continue;
    x += rec.pos.x;
    z += rec.pos.z;
    n++;
    const along = rec.pos.x * dirX + rec.pos.z * dirZ;
    if (along > best) best = along;
  }
  if (!n) return { x: cohort.position.x, z: cohort.position.z };
  const cx = x / n;
  const cz = z / n;
  if (recipe.shape === 'crescent') {
    return { x: cx + dirX * recipe.arcRadius * 0.35, z: cz + dirZ * recipe.arcRadius * 0.35 };
  }
  let hx = 0;
  let hz = 0;
  let hn = 0;
  for (const rec of cohort.members.values()) {
    if (!rec.alive || rec.coast) continue;
    const along = rec.pos.x * dirX + rec.pos.z * dirZ;
    if (along < best - 28) continue;
    hx += rec.pos.x;
    hz += rec.pos.z;
    hn++;
  }
  return hn ? { x: hx / hn, z: hz / hn } : { x: cx, z: cz };
}

function steerMembers(director, cohort, recipe, target, tick, dt, state, mutation) {
  const hashOn = hasActiveSpatialHash(state && state.spatialHash);
  const fallback = director.fallbackScratch;
  fallback.length = 0;
  // One cohort-level radius query covers every member's neighborhood: any entity
  // within queryR of a member is within queryR + maxMemberDist of the centroid.
  // The per-member radius filter below then yields exactly the neighbor set a
  // per-member query would have returned.
  let cx = 0;
  let cz = 0;
  let cn = 0;
  for (const rec of cohort.members.values()) {
    if (rec.alive && rec.entity) fallback.push(rec.entity);
    if (rec.alive && !rec.coast && rec.pos) {
      cx += rec.pos.x;
      cz += rec.pos.z;
      cn++;
    }
  }
  const queryR = recipe.queryRadius;
  const queryR2 = queryR * queryR;
  const shared = director.queryScratch;
  shared.length = 0;
  if (hashOn && cn > 0) {
    cx /= cn;
    cz /= cn;
    let extent2 = 0;
    for (const rec of cohort.members.values()) {
      if (!rec.alive || rec.coast || !rec.pos) continue;
      const edx = rec.pos.x - cx;
      const edz = rec.pos.z - cz;
      const d2 = edx * edx + edz * edz;
      if (d2 > extent2) extent2 = d2;
    }
    state.spatialHash.queryRadius(cx, cz, queryR + Math.sqrt(extent2), shared);
  }
  const sepR = Math.max(recipe.separationRadius, cohort.spacing || recipe.densityTarget);
  const speedCap = recipe.speedBand.max;
  const cost = director.lastCost;
  const local = cohort.lastCost;
  resetCost(local);
  const noSep = !!(mutation && mutation.disableSeparation);
  const cancel = !!(mutation && mutation.cancelImpulses);
  const weights = weightsFor(cohort.phase, mutation);

  if (cn > 0) {
    cost.neighborQueries++;
    local.neighborQueries++;
  }
  if (hashOn && cn > 0) {
    cost.usedSpatialHash = true;
    local.usedSpatialHash = true;
    cost.queryMode = 'spatial_hash';
    local.queryMode = 'spatial_hash';
  } else if (cn > 0) {
    if (cost.queryMode === 'none') cost.queryMode = 'cohort_radius';
    if (local.queryMode === 'none') local.queryMode = 'cohort_radius';
  }
  const source = hashOn ? shared : fallback;

  for (const rec of cohort.members.values()) {
    if (!rec.alive) continue;
    cost.members++;
    local.members++;
    if (noSep) {
      rec.shapeSlot.x = cohort.position.x;
      rec.shapeSlot.z = cohort.position.z;
      rec.shapeError = distance2(rec.pos, rec.shapeSlot);
    }
    if (rec.coast) {
      rec.slot.x = rec.pos.x;
      rec.slot.z = rec.pos.z;
      rec.slot.vx = rec.vel.x;
      rec.slot.vz = rec.vel.z;
      rec.slot.heading = rec.rot;
      rec.slotError = rec.shapeError;
      rec.speedFraction = 0;
      rec.neighborCount = 0;
      continue;
    }

    const neighbors = director.neighborScratch;
    let visits = 0;
    for (let i = 0; i < source.length; i++) {
      const other = source[i];
      if (!other || other.id === rec.id || !other.pos) continue;
      const dx = rec.pos.x - other.pos.x;
      const dz = rec.pos.z - other.pos.z;
      if (dx * dx + dz * dz > queryR2) continue;
      let slot = neighbors[visits];
      if (!slot) {
        slot = { id: null, key: '', x: 0, z: 0, vx: 0, vz: 0, radius: 8, member: false, hazard: false, coast: false, dodging: false };
        neighbors[visits] = slot;
      }
      const inCohort = cohort.members.has(other.id);
      const memberRec = inCohort ? cohort.members.get(other.id) : null;
      slot.id = other.id;
      // Precomputed once per neighbor (O(n)) so the deterministic sort below pays no String()
      // coercion per comparison (O(n log n)). Ordering is exactly compareId order.
      slot.key = String(other.id);
      slot.x = other.pos.x;
      slot.z = other.pos.z;
      slot.vx = finite(other.vel && other.vel.x);
      slot.vz = finite(other.vel && other.vel.z);
      slot.radius = Math.max(4, finite(other.radius, 8));
      slot.member = inCohort;
      slot.coast = !!(memberRec && (memberRec.coast || memberRec.ammunition));
      slot.dodging = !!(memberRec && memberRec.dodging);
      slot.hazard = !inCohort && other.id !== cohort.targetId && isHazard(other);
      visits++;
    }
    neighbors.length = visits;
    neighbors.sort((a, b) => (a.key < b.key ? -1 : (a.key > b.key ? 1 : 0)));
    rec.neighborCount = visits;
    rec.dodging = false;
    cost.neighborVisits += visits;
    local.neighborVisits += visits;
    if (visits > cost.maxNeighbors) cost.maxNeighbors = visits;
    if (visits > local.maxNeighbors) local.maxNeighbors = visits;

    const desired = desiredForMember(
      director,
      rec,
      cohort,
      recipe,
      target,
      neighbors,
      weights,
      sepR,
      speedCap,
      noSep,
      cancel,
      tick,
    );
    // A ballistic dodge must read as a course change, not a station nudge: the desired-state
    // PD in the maneuver planner scales with slot distance, and the 0.55 s flow lookahead
    // leaves a ~12 WU nudge that the gains absorb while the thrown body closes (M11 5↔6).
    const look = desired.dodge ? DODGE_LOOKAHEAD_S : LOOKAHEAD_S;
    rec.slot.x = rec.pos.x + desired.x * look;
    rec.slot.z = rec.pos.z + desired.z * look;
    rec.slot.vx = desired.x;
    rec.slot.vz = desired.z;
    rec.slot.heading = Math.atan2(desired.z, desired.x);
    rec.slotError = rec.shapeError;
    rec.speedFraction = clamp(desired.mag / INTERCEPT_REF, 0.28, 1);
    rec.faceTarget = cohort.phase === COHORT_PHASE.PRESS;
  }
  cost.allPairs = false;
  local.allPairs = false;
}

// Cohort-independent hazard test. Ships are never hazards — the old
// team-branched check returned false for every ship — so the branch folds away.
// Per-cohort exclusions (target id, member ids) are applied by
// massAppliesToCohort where the shared list is consumed.
function isHazard(entity) {
  if (entity.alive === false) return false;
  if (entity.collides === false) return false;
  if (entity.type === 'asteroid' || entity.type === 'station' || entity.type === 'prop') return true;
  if (entity.type === 'ship') return false;
  return !!entity.collides;
}

function skipBallisticSeparation(self, other) {  if (!other || !self) return false;
  if (!other.coast && !self.coast && !self.ammunition) return false;
  const sx = finite(self.pos && self.pos.x);
  const sz = finite(self.pos && self.pos.z);
  const svx = finite(self.vel && self.vel.x);
  const svz = finite(self.vel && self.vel.z);
  if (other.coast) {
    // A thrown body that is leaving or receding must not be chased by the river's
    // separation (that reads as the shove propagating). One bearing down on self is
    // the opposite: standing in the path guaranteed hull-to-hull grinding, because
    // the thrown body itself is ballistic and cannot yield (M11 contacts 5↔6/6↔10).
    const toward = (sx - other.x) * other.vx + (sz - other.z) * other.vz;
    if (toward <= 0) return true;
  }
  if (self.coast || self.ammunition) {
    const toward = (other.x - sx) * svx + (other.z - sz) * svz;
    if (toward > 0) return true;
  }
  return false;
}

function weightsFor(phase, mutation) {
  const base = PHASE_WEIGHTS[phase] || PHASE_WEIGHTS[COHORT_PHASE.STREAM];
  if (!mutation) return base;
  const next = { ...base };
  if (mutation.disableSeparation) {
    next.separation = 0;
    next.slot = 0.55;
    next.alignment = 0.05;
    next.pressure = 0.08;
    next.flow = 0.22;
  }
  if (mutation.cancelImpulses) {
    next.slot = (next.slot || 0) + 0.55;
    next.flow = (next.flow || 0) + 0.35;
    next.alignment = (next.alignment || 0) + 0.12;
  }
  return next;
}

function desiredForMember(
  director,
  rec,
  cohort,
  recipe,
  target,
  neighbors,
  weights,
  sepR,
  speedCap,
  noSep,
  cancel,
  tick,
) {
  const comps = director.componentScratch;
  const dirX = cohort.flowPath.dirX;
  const dirZ = cohort.flowPath.dirZ;
  const cruise = Math.max(recipe.speedBand.min, Math.min(speedCap, recipe.cruiseSpeed));

  comps.flow.x = dirX * cruise;
  comps.flow.z = dirZ * cruise;

  const sdx = rec.shapeSlot.x - rec.pos.x;
  const sdz = rec.shapeSlot.z - rec.pos.z;
  const sdist = Math.hypot(sdx, sdz);
  const slotPull = saturate(sdist / Math.max(cohort.spacing || sepR, 1));
  const slotScale = (cancel ? 1.35 : 0.85) * cruise;
  if (sdist > EPS) {
    comps.slot.x = (sdx / sdist) * slotPull * slotScale;
    comps.slot.z = (sdz / sdist) * slotPull * slotScale;
  } else {
    comps.slot.x = dirX * cruise * 0.2;
    comps.slot.z = dirZ * cruise * 0.2;
  }

  if (noSep) {
    comps.separation.x = 0;
    comps.separation.z = 0;
  } else {
    // Do not shove a ballistic body off its line, and do not step off an incoming
    // thrown neighbor — that is the chain. Empty-space formed neighbors still separate.
    let sx = 0;
    let sz = 0;
    let sn = 0;
    for (let i = 0; i < neighbors.length; i++) {
      const other = neighbors[i];
      if (!other || other.member === false) continue;
      if (skipBallisticSeparation(rec, other)) continue;
      const dx = rec.pos.x - other.x;
      const dz = rec.pos.z - other.z;
      const dist = Math.hypot(dx, dz);
      if (dist < EPS || dist >= sepR) continue;
      const push = (sepR - dist) / sepR;
      sx += (dx / dist) * push;
      sz += (dz / dist) * push;
      sn++;
    }
    if (sn > 0) {
      sx /= sn;
      sz /= sn;
      const sepMag = Math.hypot(sx, sz);
      if (sepMag > EPS) {
        const boost = Math.min(1, sepMag) * cruise;
        comps.separation.x = (sx / sepMag) * boost;
        comps.separation.z = (sz / sepMag) * boost;
      } else {
        comps.separation.x = 0;
        comps.separation.z = 0;
      }
    } else {
      comps.separation.x = 0;
      comps.separation.z = 0;
    }
  }

  let ax = 0;
  let az = 0;
  let an = 0;
  for (let i = 0; i < neighbors.length; i++) {
    const n = neighbors[i];
    if (!n.member) continue;
    const mag = Math.hypot(n.vx, n.vz);
    if (mag < 0.5) continue;
    ax += n.vx / mag;
    az += n.vz / mag;
    an++;
  }
  if (an > 0) {
    ax /= an;
    az /= an;
    const am = Math.hypot(ax, az) || 1;
    comps.alignment.x = (ax / am) * cruise;
    comps.alignment.z = (az / am) * cruise;
  } else {
    comps.alignment.x = comps.flow.x;
    comps.alignment.z = comps.flow.z;
  }

  const limp = rec.coast || rec.ammunition || rec.disrupted;
  let hx = 0;
  let hz = 0;
  let hn = 0;
  if (!limp) {
    for (let i = 0; i < neighbors.length; i++) {
      const n = neighbors[i];
      if (!n.hazard) continue;
      const dx = rec.pos.x - n.x;
      const dz = rec.pos.z - n.z;
      const dist = Math.hypot(dx, dz);
      const clear = sepR + n.radius;
      if (dist < EPS || dist >= clear) continue;
      const push = (clear - dist) / clear;
      hx += (dx / dist) * push;
      hz += (dz / dist) * push;
      hn++;
    }
  }
  if (hn > 0) {
    hx /= hn;
    hz /= hn;
    const hm = Math.hypot(hx, hz) || 1;
    comps.hazard.x = (hx / hm) * cruise;
    comps.hazard.z = (hz / hm) * cruise;
  } else {
    comps.hazard.x = 0;
    comps.hazard.z = 0;
  }

  const pred = cohort.predicted;
  const pdx = pred.x - rec.pos.x;
  const pdz = pred.z - rec.pos.z;
  const pdist = Math.hypot(pdx, pdz);
  if (pdist > EPS) {
    const pressure = recipe.pressureGain * cruise;
    comps.pressure.x = (pdx / pdist) * pressure;
    comps.pressure.z = (pdz / pdist) * pressure;
  } else {
    comps.pressure.x = 0;
    comps.pressure.z = 0;
  }

  const composed = composeDesiredVelocity(comps, weights, speedCap);
  let nearest = Infinity;
  let nx = 0;
  let nz = 0;
  // Incoming threats are tracked in two lanes. A coasting thrown body is ballistic —
  // it cannot yield and its line never moves — while a dodging flow-mate is steered
  // and will move again on its own avoidance. The escape basis keys on the ballistic
  // lane whenever one is inbound: keying on the raw soonest impact lets the tracked
  // threat rotate onto a dodging mate at the scrape, which spins the candidate frame
  // and the escape line chases the swing instead of opening the miss (M11 s5↔s6 —
  // the dodge pick flipped to the thrown body's own heading at the closest pass).
  // The mate lane applies only when no ballistic body is inbound, so the one-hop
  // lane-opening hop ahead of a thrown body still propagates.
  let coastT = Infinity;
  let coastDist = Infinity;
  let coastId = null;
  let coastEx = 0;
  let coastEz = 0;
  let coastClosing = 0;
  let coastVx = 0;
  let coastVz = 0;
  let dodgeT = Infinity;
  let dodgeDist = Infinity;
  let dodgeId = null;
  let dodgeEx = 0;
  let dodgeEz = 0;
  let dodgeClosing = 0;
  let dodgeVx = 0;
  let dodgeVz = 0;
  const svx = finite(rec.vel && rec.vel.x);
  const svz = finite(rec.vel && rec.vel.z);
  for (let i = 0; i < neighbors.length; i++) {
    const n = neighbors[i];
    if (!n.member) continue;
    if (skipBallisticSeparation(rec, n)) continue;
    const dx = rec.pos.x - n.x;
    const dz = rec.pos.z - n.z;
    const dist = Math.hypot(dx, dz);
    if (dist < EPS) continue;
    const ex = dx / dist;
    const ez = dz / dist;
    if (dist < nearest) {
      nearest = dist;
      nx = ex;
      nz = ez;
    }
    if (n.coast || n.dodging) {
      // Closing rate along the escape axis: positive while the thrown body eats the gap.
      // A neighbor already committed to its own dodge threatens the same way, so the dodge
      // propagates one hop and the lane opens instead of trading a grind for a squeeze.
      // The threat is the SOONEST impact, not the nearest body — a flow-mate pacing the
      // member at standstill closing must not mask a thrown body crossing the lane — and
      // the pick is hysteretic: several thrown bodies cross at similar times, and a
      // pick that flips between them zig-zags the dodge until it stalls (M11 s5↔s6↔s7).
      const closing = -((svx - n.vx) * ex + (svz - n.vz) * ez);
      if (closing > 0) {
        let tImp = dist / closing;
        if (rec.incomingId != null && n.id === rec.incomingId) tImp *= 0.7;
        if (n.coast) {
          if (tImp < coastT) {
            coastT = tImp;
            coastDist = dist;
            coastId = n.id;
            coastEx = ex;
            coastEz = ez;
            coastClosing = closing;
            coastVx = n.vx;
            coastVz = n.vz;
          }
        } else if (tImp < dodgeT) {
          dodgeT = tImp;
          dodgeDist = dist;
          dodgeId = n.id;
          dodgeEx = ex;
          dodgeEz = ez;
          dodgeClosing = closing;
          dodgeVx = n.vx;
          dodgeVz = n.vz;
        }
      }
    }
  }
  const hullFloor = Math.max(24, rec.radius * 2 + 4);
  // A thrown cohort body is ballistic and cannot yield, so the steering member owns the
  // clearance. The escape floor opens early in proportion to the closing speed — stream
  // separation's proximity scaling only bites inside ~24 WU, far too late against a
  // 72 WU/s shove crossing the river (M11 5↔6/6↔10 grinding pairs). The static nearest
  // neighbor and the incoming thrown body are tracked separately: the nearest ship in a
  // flowing river is usually a harmless flow-mate, not the threat on the collision line.
  let hullPushX = 0;
  let hullPushZ = 0;
  if (!noSep && nearest < hullFloor) {
    const extra = ((hullFloor - nearest) / hullFloor) * speedCap * 0.7;
    hullPushX = nx * extra;
    hullPushZ = nz * extra;
    composed.x += hullPushX;
    composed.z += hullPushZ;
  }
  // A full second of warning: the desired-state chain builds lateral velocity slowly, so
  // the dodge must open while the thrown body is still a lane away, not at the scrape.
  // Each lane's floor opens in proportion to its own closing speed and either one can
  // start the dodge; once a ballistic body is in-floor it owns the escape basis — a
  // steered mate will move again on its own avoidance, the thrown line never moves.
  const coastFloor = hullFloor + coastClosing * 1.0;
  const dodgeFloor = hullFloor + dodgeClosing * 1.0;
  const coastActive = coastId != null && coastDist < coastFloor;
  const dodgeActive = !coastActive && dodgeId != null && dodgeDist < dodgeFloor;
  if (!noSep && (coastActive || dodgeActive)) {
    const nearestIncomingId = coastActive ? coastId : dodgeId;
    const inx = coastActive ? coastEx : dodgeEx;
    const inz = coastActive ? coastEz : dodgeEz;
    const incomingVx = coastActive ? coastVx : dodgeVx;
    const incomingVz = coastActive ? coastVz : dodgeVz;
    // Dodge direction is chosen, not just "away": a raw away-vector can steer the member
    // onto the next thrown body or flow-mate (M11 6↔7). Evaluate a small deterministic
    // candidate set and keep the one with the best predicted clearance in 0.6 s.
    const dodge = pickBallisticDodge(rec, neighbors, inx, inz, incomingVx, incomingVz, speedCap);
    // The escape line commits the whole hull — it replaces the cruise blend rather than
    // adding to it. Folding the dodge into flow+slot demand bent the desired velocity
    // back along the river's +x axis while the shoved body crossed lanes on its own
    // +x drift, so the runner's x-tracked the threat and the pair ground hull-to-hull
    // (M11 5↔6/6↔10). The near-hull push stays additive: inside the ring it is the
    // push off the contact itself.
    composed.x = dodge.x * speedCap + hullPushX;
    composed.z = dodge.z * speedCap + hullPushZ;
    composed.dodge = true;
    rec.dodging = true;
    rec.incomingId = nearestIncomingId;
  } else if (rec.incomingId != null) {
    rec.incomingId = null;
  }
  const mag = Math.hypot(composed.x, composed.z);
  if (mag > speedCap && mag > EPS) {
    const s = speedCap / mag;
    composed.x *= s;
    composed.z *= s;
  }
  composed.mag = Math.hypot(composed.x, composed.z);
  return composed;
}

const DODGE_HORIZON_S = 0.6;
// The hull slews into the dive over the horizon; it never teleports to cruise speed.
// Scoring each candidate at the mean ramp velocity — not the end state — keeps
// flee-ahead headings from claiming a clearance the actuation cannot deliver
// (M11 5↔6: the +x+z diagonal read 30 WU clear while the hull was still building it).
const DODGE_RAMP_FRACTION = 0.6;
// Clearance a dodge candidate must keep against the thrown body itself to be eligible —
// below this the candidate is a last resort, ranked by threat clearance alone.
const THREAT_DODGE_FLOOR = 26;

/** Deterministic dodge selection: score each candidate heading by its worst predicted
 * clearance against cohort neighbors, each evaluated at the pair's own closest-approach
 * time inside the dodge horizon (a thrown body is only dangerous where the lines actually
 * cross). Thrown bodies ride their full ballistic velocity; steered flow mates ride half
 * (their own avoidance bends them too). Ties keep the earlier candidate. */
function pickBallisticDodge(rec, neighbors, inx, inz, incomingVx, incomingVz, speedCap) {
  const svx = finite(rec.vel && rec.vel.x);
  const svz = finite(rec.vel && rec.vel.z);
  const rvx = inx ? -inx : 1;
  const rvz = inz ? -inz : 0;
  const rmag = Math.hypot(rvx, rvz) || 1;
  const fx = rvx / rmag;
  const fz = rvz / rmag;
  const candidates = [
    { x: inx, z: inz },
    { x: fz, z: -fx },
    { x: -fz, z: fx },
    { x: inx - fz, z: inz + fx },
    { x: inx + fz, z: inz - fx },
  ];
  // Perpendiculars to the incoming body's own velocity: the pure miss-distance moves for a
  // line crossing (the geometrically optimal single-threat dodge).
  const ivm = Math.hypot(incomingVx, incomingVz);
  if (ivm > EPS) {
    const ivx = incomingVx / ivm;
    const ivz = incomingVz / ivm;
    candidates.push({ x: -ivz, z: ivx }, { x: ivz, z: -ivx });
  }
  let best = null;
  let bestScore = -Infinity;
  let bestAny = null;
  let bestAnyScore = -Infinity;
  for (const cand of candidates) {
    const cmag = Math.hypot(cand.x, cand.z);
    if (cmag < EPS) continue;
    const cx = cand.x / cmag;
    const cz = cand.z / cmag;
    // Ramp blend toward the dive: the delivered hull takes most of the horizon to
    // trade its current velocity for the escape line, so the clearance model flies
    // the mean, not the endpoint.
    const diveVx = svx + (cx * speedCap - svx) * DODGE_RAMP_FRACTION;
    const diveVz = svz + (cz * speedCap - svz) * DODGE_RAMP_FRACTION;
    let score = Infinity;
    let threatClearance = Infinity;
    for (let i = 0; i < neighbors.length; i++) {
      const n = neighbors[i];
      if (!n.member) continue;
      // Thrown bodies ride their full ballistic velocity; steered flow mates only half
      // (their own avoidance bends them too).
      const ride = n.coast ? 1 : 0.5;
      const rx = rec.pos.x - n.x;
      const rz = rec.pos.z - n.z;
      const rvx2 = diveVx - n.vx * ride;
      const rvz2 = diveVz - n.vz * ride;
      const r2 = rvx2 * rvx2 + rvz2 * rvz2;
      let t = r2 > EPS ? -((rx * rvx2 + rz * rvz2) / r2) : 0;
      if (!(t > 0)) t = 0;
      if (t > DODGE_HORIZON_S) t = DODGE_HORIZON_S;
      const clearance = Math.hypot(rx + rvx2 * t, rz + rvz2 * t);
      if (clearance < score) score = clearance;
      if (n.coast && clearance < threatClearance) threatClearance = clearance;
    }
    // The thrown body cannot yield, so a candidate that fails IT is only eligible when
    // nothing else clears it either — fleeing along the threat's own velocity scores a
    // fine worst-case against far flow mates while the threat grinds the runner down
    // (M11 s5↔s6). The fallback still honors the worst case over everyone: ranked by
    // threat clearance alone, the runner trades the threat for the next flow mate.
    if (threatClearance >= THREAT_DODGE_FLOOR) {
      if (score > bestScore + EPS) {
        bestScore = score;
        best = { x: cx, z: cz };
      }
    }
    if (score > bestAnyScore + EPS) {
      bestAnyScore = score;
      bestAny = { x: cx, z: cz };
    }
  }
  return best || bestAny || { x: inx, z: inz };
}

function publishPlans(director, cohort, recipe, tick) {
  const bound = Math.max(90, (cohort.spacing || recipe.densityTarget) * 2.2);
  for (const rec of cohort.members.values()) {
    if (!rec.plan) {
      rec.plan = {
        squadId: cohort.id,
        recipeId: cohort.recipeId,
        tick: 0,
        phase: cohort.phase,
        role: 'fodder',
        socket: null,
        token: null,
        laneId: rec.lane,
        laneSide: 0,
        integrity: cohort.integrity,
        morphAborted: false,
        slot: rec.slot,
        slotVel: { x: rec.slot.vx, z: rec.slot.vz },
        bound,
        speedFraction: rec.speedFraction,
        faceTarget: rec.faceTarget,
        fireAuthorized: false,
        coast: rec.coast,
        disrupted: rec.disrupted,
        ammunition: rec.ammunition,
        dodge: false,
        breakFormation: rec.breakFormation,
        targetId: cohort.targetId,
        slotError: rec.slotError,
        shapeError: rec.shapeError,
        rejoinTick: null,
        live: rec.live,
        neighborCount: rec.neighborCount,
        usedSpatialHash: director.lastCost.usedSpatialHash,
        queryMode: director.lastCost.queryMode,
        reason: `fodder_cohort:${cohort.recipeId}:${cohort.phase}`,
      };
    }
    const plan = rec.plan;
    plan.tick = tick;
    plan.phase = cohort.phase;
    plan.laneId = rec.lane;
    plan.integrity = cohort.integrity;
    plan.slot = rec.slot;
    plan.slotVel.x = rec.slot.vx;
    plan.slotVel.z = rec.slot.vz;
    plan.bound = bound;
    plan.speedFraction = rec.speedFraction;
    plan.faceTarget = rec.faceTarget;
    plan.fireAuthorized = false;
    plan.coast = rec.coast;
    plan.disrupted = rec.disrupted;
    plan.ammunition = rec.ammunition;
    plan.dodge = !!rec.dodging;
    plan.breakFormation = rec.breakFormation;
    plan.targetId = cohort.targetId;
    plan.slotError = rec.slotError;
    plan.shapeError = rec.shapeError;
    plan.live = rec.live;
    plan.neighborCount = rec.neighborCount;
    plan.usedSpatialHash = director.lastCost.usedSpatialHash;
    plan.queryMode = director.lastCost.queryMode;
    plan.reason = `fodder_cohort:${cohort.recipeId}:${cohort.phase}`;
    director.byEntity.set(rec.id, { cohortId: cohort.id, plan });
  }
}

function snapshotCohort(cohort) {
  const members = {};
  for (const [id, rec] of cohort.members) {
    members[String(id)] = {
      lane: rec.lane,
      along: rec.along,
      phase: cohort.phase,
      disrupted: rec.disrupted,
      coast: rec.coast,
      ammunition: rec.ammunition,
      slotError: rec.slotError,
      shapeError: rec.shapeError,
      neighborCount: rec.neighborCount,
    };
  }
  return {
    id: cohort.id,
    recipeId: cohort.recipeId,
    shape: cohort.shape,
    phase: cohort.phase,
    integrity: cohort.integrity,
    integrityMin: cohort.integrityMin,
    heading: cohort.heading,
    disruption: { count: cohort.disruption.count, until: cohort.disruption.until },
    cost: { ...cohort.lastCost },
    members,
  };
}

function centroid(entities) {
  if (!entities.length) return { x: 0, z: 0 };
  let x = 0;
  let z = 0;
  for (const e of entities) {
    x += finite(e.pos.x);
    z += finite(e.pos.z);
  }
  return { x: x / entities.length, z: z / entities.length };
}

function averageVel(entities) {
  if (!entities.length) return { x: 0, z: 0 };
  let x = 0;
  let z = 0;
  for (const e of entities) {
    x += finite(e.vel && e.vel.x);
    z += finite(e.vel && e.vel.z);
  }
  return { x: x / entities.length, z: z / entities.length };
}

function averageHeading(entities) {
  if (!entities.length) return 0;
  let x = 0;
  let z = 0;
  for (const e of entities) {
    const rot = finite(e.rot);
    x += Math.cos(rot);
    z += Math.sin(rot);
  }
  if (Math.hypot(x, z) < EPS) return 0;
  return Math.atan2(z, x);
}

function compareId(a, b) {
  const as = String(a);
  const bs = String(b);
  if (as < bs) return -1;
  if (as > bs) return 1;
  return 0;
}
