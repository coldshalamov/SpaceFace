import { stableId } from './contracts.js';
import { crossfireDisciplineFor } from './temperament.js';
import {
  OPTIC_MAX_FAMILY,
  OPTIC_MAX_GENERATION,
  OPTIC_RAY_COUNT,
  OPTIC_RAY_RADIUS,
  OPTIC_RAY_RANGE,
  opticHeadings,
  opticMaterialOf,
  traceOpticRay,
} from '../combat/opticField.js';
import { WEAPONS } from '../data/weapons.js';

export const FRIENDLY_FIRE_CORRIDOR_WU = 6;
const CLEAR = Object.freeze({ clear: true, blockerId: null, reason: null });
const CLEAR_OPTIC_ATTACK = Object.freeze({ lane: CLEAR, bank: null });

/**
 * Pure ballistic-lane gate. The firing adapter supplies its exact lead angle; this function checks
 * the finite segment from the shooter to the target range against allied ship/drone hulls. It does
 * not change targeting or maneuver state, so an obstructed pilot holds fire instead of jittering.
 */
export function assessFriendlyFireLane({ shooter, target, aimAngle, entities, corridor = FRIENDLY_FIRE_CORRIDOR_WU, seed = 1 } = {}) {
  if (!shooter || !shooter.pos || !target || !target.pos || !Number.isFinite(aimAngle)) return CLEAR;
  const dx = target.pos.x - shooter.pos.x;
  const dz = target.pos.z - shooter.pos.z;
  const targetRange = Math.hypot(dx, dz);
  if (!(targetRange > 1e-6)) return CLEAR;
  const dirX = Math.cos(aimAngle);
  const dirZ = Math.sin(aimAngle);
  const muzzleClear = Math.max(1, Number(shooter.radius) || 0);
  const laneEnd = targetRange + Math.max(0, Number(target.radius) || 0);
  const margin = Math.max(0, corridor);
  const source = Array.isArray(entities)
    ? entities
    : (entities && typeof entities.values === 'function' ? entities.values() : []);
  let blocker = null;
  let bestAlong = Infinity;
  // A reckless shooter only yields to its own wingmates. Resolve temperament
  // only if a hull actually crosses the firing lane.
  let reckless = null;
  for (const ally of source) {
    if (!ally || ally.alive === false || ally.id === shooter.id || ally.id === target.id) continue;
    if (ally.type !== 'ship' && ally.type !== 'drone') continue;
    if (ally.team == null || ally.team !== shooter.team) continue;
    const ax = ally.pos.x - shooter.pos.x;
    const az = ally.pos.z - shooter.pos.z;
    const along = ax * dirX + az * dirZ;
    if (along <= muzzleClear || along >= laneEnd || along > bestAlong) continue;
    const lateralSq = Math.max(0, ax * ax + az * az - along * along);
    const clearance = Math.max(0, Number(ally.radius) || 0) + margin;
    if (lateralSq > clearance * clearance) continue;
    if (reckless === null) reckless = crossfireDisciplineFor(shooter, seed) === 'reckless';
    if (reckless) {
      const shooterSquad = shooter.data?.ai?.squadId;
      if (shooterSquad == null || ally.data?.ai?.squadId !== shooterSquad) continue;
    }
    if (along < bestAlong || (along === bestAlong && stableId(ally.id) < stableId(blocker && blocker.id))) {
      blocker = ally;
      bestAlong = along;
    }
  }
  if (!blocker) return CLEAR;
  return Object.freeze({ clear: false, blockerId: blocker.id, reason: 'ally_in_lane' });
}

const WEAPON_DEF_BY_ID = new Map(WEAPONS.map((def) => [def.id, def]));
const OPTIC_HEADINGS = opticHeadings(OPTIC_RAY_COUNT);
export const OPTIC_SPLINTER_RETURN_REASON = 'optic_splinter_return';

/**
 * Does this mount's volley contain an energy bolt? Mirrors weapons.js's resolution
 * (`w.damageType || def.damageType || 'kinetic'`). A defensive-only mount cannot be part of an
 * offensive salvo, and hitscan/continuous beams never spawn a bolt entity, so neither can light
 * the lattice. Kinetic/explosive ships are unaffected by the gate — their rounds do not prism.
 */
export function firesEnergyVolley(weapons) {
  if (!Array.isArray(weapons)) return false;
  for (const w of weapons) {
    if (isOpticVolleyWeapon(w)) return true;
  }
  return false;
}

/**
 * Does this mount's hold contain an energy beam? A continuous beam prisms a diamond exactly
 * like a bolt — weapons.js stamps the burst's opticFamilyId and the lattice throws the ring
 * once per burst — so a beam-only battery belongs inside the awareness layer. Fixed beams
 * also follow the ship's aim angle (`_hardpointDir`), which makes them corridor-capable
 * where turrets and homing mounts are not.
 */
function isOpticBeamWeapon(w) {
  if (!w || w.defensiveOnly === true) return false;
  const def = WEAPON_DEF_BY_ID.get(w.defId || w.id || w.weaponId);
  const tracking = w.tracking || (def && def.tracking);
  if (tracking !== 'hitscan' && !(def && def.continuous) && w.continuous !== true) return false;
  const type = w.damageType || (def && def.damageType) || 'kinetic';
  return type === 'energy';
}

/** Energy bolt mounts or energy beam mounts — every shot that can light a lattice. */
export function firesPrismableSalvo(weapons) {
  if (!Array.isArray(weapons)) return false;
  for (const w of weapons) {
    if (isOpticVolleyWeapon(w) || isOpticBeamWeapon(w)) return true;
  }
  return false;
}

/**
 * Per-mount half of firesEnergyVolley. Callers steering a planned bearing need to know WHICH
 * mounts can field an energy bolt — a ship whose optic-capable battery is all turrets can never
 * aim a corridor, since a turret leads the target itself and ignores the ship's aim angle.
 */
function isOpticVolleyWeapon(w) {
  if (!w || w.defensiveOnly === true) return false;
  const def = WEAPON_DEF_BY_ID.get(w.defId || w.id || w.weaponId);
  const tracking = w.tracking || (def && def.tracking);
  if (tracking === 'hitscan' || (def && def.continuous) || w.continuous === true) return false;
  const type = w.damageType || (def && def.damageType) || 'kinetic';
  return type === 'energy';
}

/**
 * The resolved tracking mode of an optic-capable mount ('fixed', 'auto_turret', 'homing', …),
 * or null when the mount cannot field an energy bolt. Aims-side callers use it to tell mounts
 * that follow the ship's aim angle from mounts that solve their own.
 */
export function opticVolleyMountTracking(w) {
  if (!isOpticVolleyWeapon(w)) return null;
  const def = WEAPON_DEF_BY_ID.get(w.defId || w.id || w.weaponId);
  return w.tracking || (def && def.tracking) || 'fixed';
}

/**
 * The resolved tracking mode of a prismable mount ('fixed', 'hitscan', …) — bolts AND beams —
 * or null when the mount cannot light a lattice. Corridor-capable checks use this so a
 * beam-only battery reads as steerable instead of bolt-blind.
 */
export function opticPrismableMountTracking(w) {
  if (!isOpticVolleyWeapon(w) && !isOpticBeamWeapon(w)) return null;
  const def = WEAPON_DEF_BY_ID.get(w.defId || w.id || w.weaponId);
  return w.tracking || (def && def.tracking) || 'fixed';
}

/** The furthest a mount's shot can travel: bolt range, or the beam's ray length. */
function prismableShotRange(w) {
  if (!isOpticVolleyWeapon(w) && !isOpticBeamWeapon(w)) return 0;
  const def = WEAPON_DEF_BY_ID.get(w.defId || w.id || w.weaponId);
  const r = Number.isFinite(w.range) ? w.range : (def && Number.isFinite(def.range) ? def.range : 0);
  return r;
}

/**
 * Does this mount's barrel follow the ship's aim angle through its hardpoint gimbal? Fixed guns
 * and continuous beams release along `rot + facing ± gimbalArc` (weapons.js `_hardpointDir`), so a
 * committed corridor they can bear is realizable. Turrets and homing mounts solve their own
 * direction from the locked target — `aimAngle` never reaches them — and deploy mounts lay
 * payloads at the hull, so none of those can fly a committed line either.
 */
export function mountFollowsAimAngle(w) {
  if (!w || w.defensiveOnly === true || w.facing === 'turret') return false;
  const def = WEAPON_DEF_BY_ID.get(w.defId || w.id || w.weaponId);
  const tracking = w.tracking || (def && def.tracking) || 'fixed';
  return tracking !== 'auto_turret' && tracking !== 'homing' && tracking !== 'deploy';
}

function opticLaneIterable(entities) {
  if (Array.isArray(entities)) return entities;
  if (entities && typeof entities.values === 'function') return entities.values();
  return [];
}

/** Anything a bolt or splinter can strike: a live colliding body with a real hull circle. */
function splinterBody(entity) {
  return !!entity
    && entity.alive !== false
    && entity.type !== 'projectile'
    && entity.collides !== false
    && !!entity.pos
    && (Number(entity.radius) || 0) > 0;
}

/**
 * Replay one prism cascade the way `settleOpticContact` resolves it: the struck diamond throws
 * the eight-way ring once per family, each splinter dies on the first body it meets, and chained
 * diamonds re-prism under the generation/family caps. Returns the Set of `bodies` indexes a live
 * splinter corridor lands on. Pure — no spend bookkeeping, no clocks.
 */
function opticCascadeHits(bodies, originIndex) {
  const hits = new Set();
  if (originIndex < 0) return hits;
  const visited = new Set();
  const queue = [{ index: originIndex, rayGeneration: 1 }];
  let spawned = 0;
  for (let cursor = 0; cursor < queue.length; cursor++) {
    const { index, rayGeneration } = queue[cursor];
    if (visited.has(index)) continue;
    visited.add(index);
    // planOpticContact emits the first `count` headings of the ring and spends them from the
    // family budget — a dried-up family prisms nothing further down the chain.
    const count = Math.min(OPTIC_HEADINGS.length, Math.max(0, OPTIC_MAX_FAMILY - spawned));
    if (count <= 0) break;
    spawned += count;
    // Mirror the grammar's own emit exactly: a partial ring re-derives headings at `count`,
    // not the first count of the fixed eight.
    const headings = opticHeadings(count);
    for (let h = 0; h < count; h++) {
      const hit = traceOpticRay(bodies, index, headings[h]);
      if (hit < 0) continue;
      hits.add(hit);
      if (rayGeneration < OPTIC_MAX_GENERATION) {
        const hitEntity = bodies[hit].entity;
        const hitMaterial = opticMaterialOf(hitEntity);
        if (hitMaterial && hitMaterial.response === 'prism' && !visited.has(hit)) {
          queue.push({ index: hit, rayGeneration: rayGeneration + 1 });
        }
      }
    }
  }
  return hits;
}

/** True when `entity` is the shooter or a same-team hull a splinter must never land on. */
function cascadeThreatensOwnSide(entity, shooter) {
  if (!entity || entity === shooter) return true;
  return (entity.type === 'ship' || entity.type === 'drone')
    && entity.team != null && entity.team === shooter.team;
}

// The refusal historically orders intersecting hull centers. The bank planner orders the
// entry surface, which can be earlier even for a hull whose center lies beyond the target.
// Rank both in one walk without changing either rule or its equal-distance tie order.
function scanOpticLane(shooter, target, aimAngle, entities, weapons, checkReturn, checkBank) {
  if (!shooter?.pos || !target?.pos || !Number.isFinite(aimAngle)) return null;
  const origin = shooter.pos;
  const targetRange = Math.hypot(target.pos.x - origin.x, target.pos.z - origin.z);
  if (!(targetRange > 1e-6)) return null;
  const muzzleClear = Math.max(1, Number(shooter.radius) || 0);
  let laneEnd = 0;
  if (checkReturn) {
    // The bolt covers the target's far edge. The beam always covers its own authored reach.
    for (const weapon of weapons) {
      if (isOpticVolleyWeapon(weapon)) {
        laneEnd = Math.max(laneEnd, targetRange + Math.max(0, Number(target.radius) || 0));
      } else if (isOpticBeamWeapon(weapon)) {
        laneEnd = Math.max(laneEnd, prismableShotRange(weapon));
      }
    }
  }
  const rankCenters = laneEnd > muzzleClear;
  const targetEntry = checkBank ? targetRange - ((Number(target.radius) || 0) + OPTIC_RAY_RADIUS) : 0;
  const rankEntries = checkBank && !(targetEntry <= muzzleClear);
  if (!rankCenters && !rankEntries) return null;
  const dirX = Math.cos(aimAngle);
  const dirZ = Math.sin(aimAngle);
  let firstOptic = null;
  let firstOpticAlong = Infinity;
  let firstSolidAlong = Infinity;
  let firstEntrySolid = null;
  let firstEntry = Infinity;
  for (const entity of opticLaneIterable(entities)) {
    if (entity === shooter || entity === target || !splinterBody(entity)) continue;
    const bx = entity.pos.x - origin.x;
    const bz = entity.pos.z - origin.z;
    const along = bx * dirX + bz * dirZ;
    if (along <= muzzleClear) continue;
    const rankCenter = rankCenters && !(along >= laneEnd || along >= firstSolidAlong);
    if (!rankCenter && !rankEntries) continue;
    const lateralSq = Math.max(0, bx * bx + bz * bz - along * along);
    const reach = (Number(entity.radius) || 0) + OPTIC_RAY_RADIUS;
    const reachSq = reach * reach;
    if (lateralSq > reachSq) continue;
    if (rankCenter) {
      firstSolidAlong = along;
      if (opticMaterialOf(entity)) {
        firstOptic = entity;
        firstOpticAlong = along;
      }
    }
    if (rankEntries) {
      const entry = along - Math.sqrt(reachSq - lateralSq);
      if (entry <= muzzleClear || entry >= targetEntry) continue;
      if (entry < firstEntry) {
        firstEntry = entry;
        firstEntrySolid = entity;
      }
    }
  }
  return { firstOptic: firstOpticAlong > firstSolidAlong ? null : firstOptic, firstEntrySolid };
}

/** Production firing adapter uses both rules on the same roster and firing corridor. */
export function assessOpticAttack({ shooter, target, aimAngle, entities, weapons, state, readBodies } = {}) {
  if (!firesPrismableSalvo(weapons)) return CLEAR_OPTIC_ATTACK;
  if (readBodies) entities = readBodies(state);
  const result = scanOpticLane(shooter, target, aimAngle, entities, weapons, true, true);
  if (!result) return CLEAR_OPTIC_ATTACK;
  // One flat corpus serves both rulings of this decision. It is built only when a ruling
  // actually consumes it (a prism first on the center-ordered lane, or a non-prism first on
  // the entry-ordered lane the bank planner replays), and it dies with the call — the next
  // decision re-stamps from live entities, so a moved occluder or a revived target is seen.
  const firstMaterial = result.firstOptic ? opticMaterialOf(result.firstOptic) : null;
  const entryMaterial = result.firstEntrySolid ? opticMaterialOf(result.firstEntrySolid) : null;
  const needsCorpus = (firstMaterial && firstMaterial.response === 'prism')
    || (result.firstEntrySolid && !(entryMaterial && entryMaterial.response === 'prism'));
  const corpus = needsCorpus ? opticLaneCorpus(entities) : null;
  const lane = opticReturnOnFirstContact(shooter, entities, result.firstOptic, corpus);
  const bank = lane.clear || target?.type === 'projectile'
    ? opticBankOnBlockedLane(shooter, target, entities, weapons, result.firstEntrySolid, corpus) : null;
  return { lane, bank };
}

/** Check whether the center-ordered first hit returns splinters to the shooter or its allies. */
export function assessOpticSplinterReturn({ shooter, target, aimAngle, entities, weapons } = {}) {
  if (!firesPrismableSalvo(weapons)) return CLEAR;
  const result = scanOpticLane(shooter, target, aimAngle, entities, weapons, true, false);
  return opticReturnOnFirstContact(shooter, entities, result?.firstOptic);
}

function opticReturnOnFirstContact(shooter, entities, firstOptic, corpus = null) {
  if (!firstOptic) return CLEAR;
  const material = opticMaterialOf(firstOptic);
  if (!material || material.response !== 'prism') return CLEAR;

  // The shot prisms `firstOptic`. Map every lane-solid body into the flat {x,z,radius} shape the
  // optic tracer consumes, then walk the cascade exactly like the family book: each diamond
  // fires once, splinters under OPTIC_MAX_GENERATION re-prism the next diamond they meet.
  // `corpus` is the caller's per-decision share (assessOpticAttack); null builds our own.
  corpus = corpus || opticLaneCorpus(entities);
  const bodies = corpus.bodies;
  const originIndex = corpus.indexOf.get(firstOptic) ?? -1;
  const hits = opticCascadeHits(bodies, originIndex);
  for (const hit of hits) {
    if (cascadeThreatensOwnSide(bodies[hit].entity, shooter)) {
      return Object.freeze({
        clear: false,
        blockerId: firstOptic.id != null ? firstOptic.id : null,
        reason: OPTIC_SPLINTER_RETURN_REASON,
      });
    }
  }
  return CLEAR;
}

/**
 * Per-lane flat-corpus scratch, plus a per-tick memo: the splinter scan replays over the same
 * body set once per armed shooter per tick, so the row array and the indexOf Map are pooled
 * per iterable and the whole corpus is stamped once per tick instead of twice per shooter.
 * The memo key is the iterable's `sig()` — aiFireIntent's pooled shelved wrapper carries one
 * that reads the live `state.tick`, `entityIndex.version`, and `asteroidField.version`, so a
 * mid-pass spawn (which bumps the version) invalidates exactly when membership does. Iterables
 * without a sig (plain arrays in headless calls/tests) rebuild every call like before. Every
 * row is still re-stamped from the live entity on each rebuild — poses stay current and the
 * splinterBody re-test keeps membership identical to a fresh walk.
 */
const OPTIC_LANE_SCRATCH = new WeakMap();
const OPTIC_CORPUS_MEMO = new WeakMap();

function opticLaneScratch(entities) {
  const keyable = entities && (typeof entities === 'object' || typeof entities === 'function');
  let scratch = keyable ? OPTIC_LANE_SCRATCH.get(entities) : null;
  if (!scratch) {
    scratch = { rows: [], spare: [], indexOf: new Map() };
    if (keyable) OPTIC_LANE_SCRATCH.set(entities, scratch);
  }
  return scratch;
}

/** Flat {x,z,radius,entity} rows + the entity→row Map — the shapes the optic tracers consume. */
function opticLaneCorpus(entities) {
  const scratch = opticLaneScratch(entities);
  const keyable = entities && (typeof entities === 'object' || typeof entities === 'function');
  const sig = entities && typeof entities.sig === 'function' ? entities.sig() : null;
  const memo = keyable && sig ? OPTIC_CORPUS_MEMO.get(entities) : null;
  if (memo && memo.sig === sig) return memo;
  const bodies = scratch.rows;
  const spare = scratch.spare;
  let n = 0;
  for (const entity of opticLaneIterable(entities)) {
    if (!splinterBody(entity)) continue;
    let row;
    if (n < bodies.length) {
      row = bodies[n];
    } else {
      row = spare.length ? spare.pop() : null;
      if (!row) row = { x: 0, z: 0, radius: 0, entity: null };
      bodies.push(row);
    }
    row.x = entity.pos.x;
    row.z = entity.pos.z;
    row.radius = Number(entity.radius) || 0;
    row.entity = entity;
    n++;
  }
  for (let i = n; i < bodies.length; i++) spare.push(bodies[i]);
  bodies.length = n;
  const indexOf = scratch.indexOf;
  indexOf.clear();
  for (let i = 0; i < n; i++) indexOf.set(bodies[i].entity, i);
  const corpus = { sig, bodies, indexOf };
  if (keyable && sig) OPTIC_CORPUS_MEMO.set(entities, corpus);
  return corpus;
}

/**
 * Optic bank shot — the offensive half of the same grammar. When the firing lane dies on a
 * body that is not the target and not a prism (a stone wall, a plain rock, a station — anything
 * that eats the bolt cold), the shooter looks for a diamond it CAN reach whose ring lands on
 * the target. A candidate must clear three proofs: the shooter→cell lane puts the cell first
 * (a bolt that strikes anything else en route never prisms it), the replayed cascade hits the
 * target, and no corridor lands on the shooter or a same-team hull — the bank inherits the
 * splinter-return refusal instead of routing around it. A prism already first on the direct
 * lane needs no override: the aimed shot lands on the lattice and the gate above has already
 * judged its cascade. The nearest reachable cell wins; equal distances keep collidable-index
 * order, which is deterministic for a fixed spawn pass.
 */
export function planOpticBankShot({ shooter, target, aimAngle, entities, weapons } = {}) {
  if (!firesPrismableSalvo(weapons)) return null;
  const result = scanOpticLane(shooter, target, aimAngle, entities, weapons, false, true);
  return opticBankOnBlockedLane(shooter, target, entities, weapons, result?.firstEntrySolid);
}

function opticBankOnBlockedLane(shooter, target, entities, weapons, firstSolid, corpus = null) {
  if (!firstSolid) return null;
  const firstMaterial = opticMaterialOf(firstSolid);
  if (firstMaterial && firstMaterial.response === 'prism') return null;

  // A certified corridor is only worth the volley if a bolt can physically reach the cell:
  // bound candidates by the furthest-ranging optic-capable mount (range-less mounts fall back
  // to the grammar's own ray cap).
  let maxBoltRange = 0;
  for (const w of weapons || []) {
    const r = prismableShotRange(w);
    if (r > maxBoltRange) maxBoltRange = r;
  }
  const boltReach = maxBoltRange > 0 ? Math.min(maxBoltRange, OPTIC_RAY_RANGE) : OPTIC_RAY_RANGE;
  const muzzleClear = Math.max(1, Number(shooter.radius) || 0);

  // Direct fire is a wasted bolt. The replay needs the flat body set — build it only now,
  // unless the caller already stamped this decision's share (assessOpticAttack).
  corpus = corpus || opticLaneCorpus(entities);
  const bodies = corpus.bodies;
  const indexOf = corpus.indexOf;
  const targetIndex = indexOf.get(target);
  if (targetIndex == null) return null; // a bank can only bank onto a body the sim can see

  let best = null;
  let bestDist = Infinity;
  for (let i = 0; i < bodies.length; i++) {
    const cell = bodies[i];
    if (cell.entity === firstSolid || cell.entity === shooter || cell.entity === target) continue;
    const material = opticMaterialOf(cell.entity);
    if (!material || material.response !== 'prism') continue;
    const px = cell.x - shooter.pos.x;
    const pz = cell.z - shooter.pos.z;
    const dist = Math.hypot(px, pz);
    if (!(dist > muzzleClear) || dist > boltReach || dist >= bestDist) continue;

    // The bolt must reach this cell: the cell must be the first contact on the corridor —
    // entry-distance ordering, so a body leaning over the approach from just past the cell's
    // center cannot sneak a shadow lane.
    const cDirX = px / dist;
    const cDirZ = pz / dist;
    const cellEntry = dist - (cell.radius + OPTIC_RAY_RADIUS);
    let blocked = false;
    for (let j = 0; j < bodies.length; j++) {
      if (j === i) continue;
      const other = bodies[j];
      if (other.entity === shooter) continue;
      const ox = other.x - shooter.pos.x;
      const oz = other.z - shooter.pos.z;
      const oalong = ox * cDirX + oz * cDirZ;
      const olateralSq = Math.max(0, ox * ox + oz * oz - oalong * oalong);
      const oreach = other.radius + OPTIC_RAY_RADIUS;
      if (olateralSq > oreach * oreach) continue;
      const oentry = oalong - Math.sqrt(oreach * oreach - olateralSq);
      if (oentry <= muzzleClear) continue;
      if (oentry < cellEntry) { blocked = true; break; }
    }
    if (blocked) continue;

    const hits = opticCascadeHits(bodies, i);
    if (!hits.has(targetIndex)) continue;
    let unsafe = false;
    for (const hit of hits) {
      if (cascadeThreatensOwnSide(bodies[hit].entity, shooter)) { unsafe = true; break; }
    }
    if (unsafe) continue;
    best = { index: i, dist };
    bestDist = dist;
  }
  if (!best) return null;
  const cell = bodies[best.index];
  return Object.freeze({
    aimAngle: Math.atan2(cell.z - shooter.pos.z, cell.x - shooter.pos.x),
    opticId: cell.entity.id != null ? cell.entity.id : null,
  });
}
