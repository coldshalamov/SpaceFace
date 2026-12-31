// Swarm debris field (PQ-135) — the arena's other half.
//
// WHY THIS EXISTS
// ---------------
// The Crucible's whole weapon grammar is PHYSICAL: Throw picks a hull up and puts it into
// something, Tag makes every gravity field in the room pull harder on it, Bind takes its steering
// away. The reciprocal-damage and tumble-contact rules that make "flung him into an asteroid" a
// real kill are already shipped and already on in production (masslineImpactDamage.js).
//
// What was missing was something to fling things INTO. The arena's only geometry came through
// `encounter:telegraph`, and terrainAnchors caps that at THREE rocks in a 600wu bubble and refuses
// to add any if two are already present (terrainAnchors.js:20-21, :78). Three rocks is a landmark,
// not a hazard: you can play a whole wave without a wall ever being within throwing distance.
//
// So a swarm run gets a real debris field — a dozen-plus monoliths in a band around the fight —
// maintained around the player as the fight drifts.
//
// FIVE RULES
// ----------
//   * It only spawns ASTEROIDS, through helpers.spawnEntity, with the exact entity shape
//     terrainAnchors already uses (terrainAnchors.js:83-108). Ordinary asteroids are dynamic bowling bodies in
//     the live physics backend and already carry the tether-socket combat profile, so the massline
//     can latch them the moment they exist and collision asymmetry (§3.5) means they can bounce
//     the player but never hurt him.
//   * It never touches spawnBudget. That ledger counts SHIP slots; a rock is not a ship, and
//     spending hostile slots on scenery would thin the swarm to pay for the walls.
//   * It maintains a COUNT, not a layout. Rocks the player has left far behind are released
//     through the engine's ordinary `despawnAt` sweep, and the field tops back up near wherever
//     the fight has drifted to. The arena follows the player, exactly as the gates do.
//   * It never spawns on top of the player or inside another rock. A monolith materializing on
//     your hull is a death you did not cause.
//   * Deterministic: a seeded mulberry32 stream mixed off (run.seed, wave, index). No Math.random,
//     no wall clock.
//
// A cheap two-second drift check refreshes cover during flight; wave events seed each new round.
// The pressure-reservoir telegraph is also event-driven: census on destroy / wave start, and
// callbacks from swarmReinforceCount (which survivalWave already calls on the sim tick).

import { ENVIRONMENT_FAMILIES, environmentSurfaceData, environmentMaterialOf } from '../data/environmentMaterials.js';
import { entityIndexFresh, queryTypes } from '../core/entityQuery.js';

/**
 * The material families a room rolls. Each Swarm arena throws what belongs there
 * (src/data/swarmArenaMass.js: the Foundry's slag and ore, the Cryo Drift's ice, the Sluice's
 * slag and cooked rock, ...). An arena without a row keeps the old shared rotation. Until the
 * crystal asset is real its body is a raw placeholder octahedron, so NO Swarm arena rolls it;
 * restore it by adding it to an arena's row and deleting the guard in _spawnDebrisRock.
 */
export function environmentFamiliesFor(arenaId) {
  const mass = swarmArenaMassFor(arenaId);
  if (mass) return mass.families;
  return ENVIRONMENT_FAMILIES.filter(m => m !== 'crystal');
}

/** The authored rock substance a material is cast in for this arena (seeded fallback otherwise). */
export function arenaDebrisSubstance(arenaId, material, rng) {
  const mass = swarmArenaMassFor(arenaId);
  const authored = mass && mass.substances[material];
  if (authored) {
    // Keep the stream's draw count identical to the fallback path.
    if (rng) rng();
    return builtDebrisSubstance(authored);
  }
  return pickDebrisSubstance(material, rng);
}
import { ROCK_BODIES, ROCK_PLACE_SUBSTANCES, ROCK_SUBSTANCES, applyRockSubstance, authoredRockPlaceId } from '../data/rockSubstances.js';
import { FOUNDRY_ARENA_ID, SWARM_DEBRIS_FIGHT_RADIUS, SWARM_DEBRIS_MAX, SWARM_DEBRIS_OUTER, SWARM_VIEW_KEEP_RADIUS } from '../data/swarmArenaLayout.js';
import { FOUNDRY_MASS_MAX_RADIUS, swarmArenaMassFor } from '../data/swarmArenaMass.js';
import { ARENA_ROCK_BODY_IDS, SWARM_ARENA_LADDER, swarmArenaTierForRun, swarmArenaDebrisLayout, planOpeningThrowables, rockBodyIdsFor, themedRockBodyFor } from '../data/swarmArenaLadder.js';
import { SWARM_MAW_OFFCUT_TAG, swarmMawOffcutKeepThroughWave } from '../data/swarmMawOffcut.js';
import { swarmOpeningTerrainStage, planSwarmOpeningTerrain, planSwarmLessonObjects, SWARM_ANSWER_ROCK } from '../data/swarmOpeningTerrain.js';
import { swarmFloorKeepClear } from '../data/swarmFloor.js';
import { FOUNDRY_PARTITION_X } from '../data/foundryHall.js';
import { planFoundryRockStockpiles } from '../data/foundryArenaPlan.js';
import { activeFoundryHall, ensureFoundryHall, foundryFloorSpot } from './foundryHallRuntime.js';
import { mulberry32 } from '../core/rng.js';
import { ATTACHMENT_DEFS } from '../data/combatDefs.js';
import { primitiveBlocksSegment } from '../combat/lineOfSight.js';
import { clearanceFootprint, findSwarmLocalSeat, swarmPlacementIsClear, sweptDiscsOverlap } from './swarmSafety.js';
import { markFieldRockAtRest } from './spawnClearance.js';
import { activeSwarmSpaceLevel } from './swarmSpaceLevelRuntime.js';
import { planSpaceDebris, spaceDebrisCap, spaceDebrisPocketAt } from '../data/swarmSpaceLevels.js';
import { resolvePhysicsBodySpec, isDynamicPhysicsBodyEntity, queuePhysicsImpulse } from '../core/physicsAuthority.js';
import { articulatedColliderRadius } from '../core/articulatedColliderBounds.js';
import { hullEnvelopeWu, proxyOuterRadiusWu, proxyScaleFor, resolveCollisionProxyManifest } from '../data/collisionProxyManifests.js';
import { OPTIC_LATTICE_SPACING } from '../combat/opticField.js';
import { withBankStone } from '../core/surfaceContact.js';
import { asteroidColliderRadius } from '../data/asteroidColliders.js';
import { liveSwarmRun } from '../core/runState.js';
import { createBroodWaves } from './swarmBroodWaves.js';
import { SWARM_FORTIFY_SCHEMA_VERSION } from '../data/swarmFortify.js';
import { BANK_STONE_MIN_DISTANCE, BANK_STONE_MAX_DISTANCE } from './swarmBank.js';
import { OPENING_LESSON_RELEASE_TICKS } from './survivalWave.js';
import { BROOD_QUEEN_LOOT_ID, TENDRIL_HEAD_LOOT_ID } from '../data/swarmBrood.js';
import {
  SWARM_BREATH_SECONDS,
  SWARM_BREATH_TICKS,
  SWARM_SPAWN_CAP,
  SWARM_MIN_ARRIVAL_WU,
  bindSwarmPressureContext,
  noteSwarmPressureKills,
  resetSwarmPressureState,
  SWARM_ENCORE_WAVE,
} from '../data/swarmMode.js';
import {
  CRUCIBLE_REEF_LAYOUT_ID,
  CRUCIBLE_SLALOM_WELL_COUNT,
} from '../data/survivalMutators.js';
import { readRecentImpulseProvenance } from '../combat/impulseKernel.js';
import { haulKeepIds, pilotJustThrew } from '../combat/haulState.js';
import { gateBearing } from './waveMaterialization.js';
import { SURVIVAL_COHORT_TAG } from './waveMaterialization.js';
import { compileSwarmOptic } from '../data/swarmOpticArenas.js';
import { CRYO_ARENA_ID } from './cryoDriftArena.js';
import {
  LAGRANGE_ARENA_ID, isLagrangeShoved, lagrangeStarAimed, lagrangeStarThroat, markLagrangeRide, markLagrangeSlingshot, startLagrangeRide, stepLagrangeRide, stepLagrangeSlingshot,
  LAGRANGE_SLINGSHOT_OUTER_RADIUS,
} from './lagrangeCrucible.js';
import { stampPlayerThrow } from './collisionConsequences.js';
import { inheritFractureCredit } from './hullFracture.js';
import { rockBurst } from '../combat/coverBreak.js';
import { SIM_DT } from '../core/clock.js';
import { LAGRANGE_CORE } from '../data/lagrangeLevel.js';
import { crusherPhase, shutterPhase } from '../data/arenaModuleLibrary.js';

/** Marker on every rock this system creates, so teardown and census never touch sector terrain. */
export const SWARM_DEBRIS_TAG = 'swarmArenaDebris';
/** Optic lattices are a rigid stamp, not debris. Census must not release them as leftover cover. */
export const SWARM_OPTIC_TAG = 'swarmArenaOptic';

// ── The pilot's throw survives the buzzer ───────────────────────────────────
// _settleRoom rests the room between rounds; a body the PILOT threw is the bounded exception
// (see _settleRoom). These three numbers keep that exception rare, aimed and deterministic.

/** Impulse tags whose motion the pilot aimed — the throw family, or their own hull pushing. */
const THROW_CARRY_TAGS = new Set([
  'massline_throw', 'massline', 'rope_throw', 'massline_whip',
  'direct_contact', 'ram_plate', 'tow_flail',
]);

/** Provenance older than this reads stale at the boundary: 45 s of unclaimed flight. */
const THROW_CARRY_PROVENANCE_TICKS = 2700;

/** The carry stays rare: at most this many thrown bodies keep their speed into the next round. */
export const SWARM_CARRY_MAX_BODIES = 3;

const WELL_SOLID_TYPES = new Set(['asteroid', 'wreck', 'station']);
const ARENA_SOLID_TYPES = Object.freeze(['asteroid', 'station', 'wreck']);
const ARENA_HULL_TYPES = Object.freeze(['ship', 'drone']);
const ARENA_OPTIC_TYPES = Object.freeze(['asteroid', 'wreck', 'station', 'ship', 'drone']);
const _rideVel = { x: 0, z: 0 };
// A row is watched this far outside the band, so its way out is seen. Chosen, with how long the kick holds.
const ROW_SLING_MARGIN_WU = 200;
const ROW_SLING_FLING_S = 0.6;
const ARENA_LAGRANGE_TYPES = Object.freeze(['ship', 'drone', 'asteroid', 'wreck', 'debris', 'payload', 'prop']);
const _arenaTypeScratch = [];
const _arenaMapScratch = [];
const _arenaCohortScratch = [];
const _arenaRockScratch = [];

// ── Arena-law voice ─────────────────────────────────────────────────────────
// The room's law flips twice a player can feel: per wave, when the phase machine installs a
// new arenaPhase, and mid-wave, when the installed law's own machinery cycles (shutter slides,
// crusher jaws). survivalArena owns the install and emits
// the `survivalArena:installed` receipt — phase, authored note, installedAtSim, toySpecs — which
// is the one public seam this voice needs. The mid-wave flips reach no bus at all, so they are
// read back off the SAME pure clocks the room owner drives, keyed to the receipt's simTime.
// One `alert` line per change, on the same one-voice floor the pressure telegraph uses.

/** The install receipt's inert marker — a lawless room says nothing. */
const LAW_NOTE_INERT = 'inert room';

/** One world-terms line per machinery state. Warn on the bite, quiet on the rest. */
const LAW_PHASE_VOICE = Object.freeze({
  shutter: Object.freeze({
    warning: 'A shutter shudders — the lane is about to cut',
    surge: 'A SHUTTER SLIDES — the lane is cut',
    calm: 'The shutter eases back — the lane opens',
  }),
  crusher: Object.freeze({
    warning: 'The crusher arms — clear the jaws',
    surge: 'THE CRUSHER BITES — nothing between the jaws survives',
    calm: 'The crusher rests — the jaws hang open',
  }),
});

/** The law's internal phase at `elapsedS` — the same pure clock the room owner ticks. */
function lawPhaseOf(source, elapsedS) {
  const clock = source.kind === 'shutter' ? shutterPhase(source.toy, elapsedS)
    : source.kind === 'crusher' ? crusherPhase(source.toy, elapsedS)
      : null;
  return clock && typeof clock.phase === 'string' ? clock.phase : null;
}

/**
 * The teaching well is planted where it pulls nothing at rest. A well dropped over the optic
 * lattice or the debris field drags that furniture into motion before the player has touched a
 * key — the rocks fly, plow the room and the round "plays itself". Keep the authored distance,
 * walk the bearing round the pilot, and take the first disc with no solid crossing it.
 * No clear disc means no teaching well; never choose a least-bad occupied location.
 */
export function quietWellCenter(state, anchor, offset, radius) {
  const order = state?.entities && typeof state.entities.values === 'function' ? 'map' : 'list';
  const solids = queryTypes(state, ARENA_SOLID_TYPES, _arenaTypeScratch, order);
  const dist = Math.hypot(offset.x, offset.z);
  const base = Math.atan2(offset.z, offset.x);
  for (let k = 0; k < 16; k++) {
    const turn = (k % 2 === 0 ? 1 : -1) * Math.ceil(k / 2) * Math.PI / 8;
    const pos = { x: anchor.x + Math.cos(base + turn) * dist,
      z: anchor.z + Math.sin(base + turn) * dist };
    if (!solids.some(e => sweptDiscsOverlap(pos, radius, e, { clearance: 8 }))) return pos;
  }
  return null; // no quiet position is preferable to a free-running debris blender
}
/** Restamp only after the fight has left the lattice. Closer than this, the same rocks stay. */
const SWARM_OPTIC_RESTAMP = 520;
const SWARM_RELEASE_HOLD_EVERY_S = 0.5;

/**
 * How many monoliths the fight should be able to see. Tuned against the chase bubble: the visible
 * depth is roughly 93-125wu, so a dozen rocks spread over a 130-480wu band puts two or three in
 * frame at any heading — close enough that a Throw always has a wall, sparse enough that the room
 * still reads as open space rather than a cave.
 */
export const SWARM_DEBRIS_TARGET = 14;
/**
 * The band the monoliths sit in.
 *
 * Sized to the camera, and re-sized when the camera changed. The original 130-480 band was drawn
 * for the shipped chase distance; once the swarm camera stood further off to make the fight
 * visible, a screenshot showed the opposite problem — the rocks were now spread so wide that only
 * one or two were in frame at a time, and a wall you cannot see is a wall you will not use.
 *
 * A tighter band puts the same fourteen monoliths where the fight is: inside the framing, dense
 * enough that a Throw always has a target, still clear of the player by SAFE_RADIUS.
 */
export const SWARM_DEBRIS_INNER = 115;
export const SWARM_DEBRIS_SIZE_MIN = 16;
export const SWARM_DEBRIS_SIZE_MAX = 44;

/** Rocks further than this from the player are released to the engine's ordinary despawn sweep. */
export const SWARM_DEBRIS_KEEP_RADIUS = 900;

// A fresh rigid stamp must clear the bodies the native solver actually holds. A tiny gameplay
// radius can describe a long offset wreck or compound hull; it is not their contact footprint.
function opticPlacementFootprints(state, native, excluded = null) {
  const footprints = [];
  const order = state?.entities && typeof state.entities.values === 'function' ? 'map' : 'list';
  for (const entity of queryTypes(state, ARENA_OPTIC_TYPES, _arenaTypeScratch, order)) {
    if (!entity || entity === excluded || entity.alive === false || entity.collides === false || entity.physicsBody === false
      || !entity.pos || !WELL_SOLID_TYPES.has(entity.type) && entity.type !== 'ship' && entity.type !== 'drone') continue;
    const spec = resolvePhysicsBodySpec(entity);
    if (!spec || spec.material === 'sensor' || spec.material === 'massline_sensor') continue;
    const rec = native?.records.get(entity.id);
    if (rec?.entity === entity && rec.body.isEnabled() !== false) {
      if (rec.colliders.every(collider => collider.isSensor() || !collider.isEnabled())) continue;
      const pos = rec.body.translation(), vel = rec.body.linvel();
      let radius = articulatedColliderRadius(rec);
      if (excluded) {
        // Fracture is a new admission. Read current SDK geometry/offsets, not
        // a collector's historical shape/radius cache, and include contact skin.
        const colliders = rec.colliders.filter(c => c.isEnabled() && !c.isSensor());
        radius = articulatedColliderRadius({ colliders: colliders.map(c => ({
          shape: native.RAPIER.Shape.fromRaw(native.world.colliders.raw, c.handle),
          translationWrtParent: () => c.translationWrtParent(),
        })) }) + Math.max(0, ...colliders.map(c => c.contactSkin?.() || 0));
      }
      footprints.push({ alive: true, radius,
        pos: { x: pos.x + native._frameOrigin.x, z: pos.z + native._frameOrigin.z },
        vel: { x: vel.x, z: vel.z } });
    } else {
      const proxy = resolveCollisionProxyManifest(entity);
      // Conservative cold bounds include the same resolved compound as the next native sync.
      const radius = excluded ? fractureBodyRadius(entity) : Math.max(spec.radius, hullEnvelopeWu(entity), proxy ? proxyOuterRadiusWu(proxy, entity) : 0,
        spec.shape === 'capsule' ? spec.radius * 2 : spec.shape === 'cuboid' ? spec.radius * Math.SQRT2 : 0);
      footprints.push({ alive: true, radius, pos: entity.pos, vel: entity.vel });
    }
  }
  return footprints;
}

function fractureBodyRadius(entity) {
  const spec = resolvePhysicsBodySpec(entity);
  if (!spec) return Infinity;
  const proxy = resolveCollisionProxyManifest(entity);
  let radius = Math.max(spec.radius, hullEnvelopeWu(entity), proxy ? proxyOuterRadiusWu(proxy, entity) : 0,
    spec.shape === 'capsule' ? spec.radius * 2 : spec.shape === 'cuboid' ? spec.radius * Math.SQRT2 : 0);
  if (proxy) {
    const scale = proxyScaleFor(entity, proxy);
    for (const points of [proxy.compactHull, proxy.planarPolygon, ...(proxy.convexParts || []).map(p => p.points)]) {
      for (const p of points || []) radius = Math.max(radius, Math.hypot(p.x, p.z) * scale);
    }
  }
  return radius;
}

function fractureBirthPositions(state, native, parent, children) {
  const gap = 0.25, reaches = children.map(fractureBodyRadius);
  if (reaches.some(r => !Number.isFinite(r))) return null;
  const peers = opticPlacementFootprints(state, native, parent);
  const clear = positions => Math.hypot(positions[0].x - positions[1].x, positions[0].z - positions[1].z)
    >= reaches[0] + reaches[1] + gap
    && positions.every((pos, i) => !peers.some(peer => sweptDiscsOverlap(pos, reaches[i], peer, { clearance: gap })));
  const original = children.map(child => child.pos);
  if (clear(original)) return original;
  // Preserve already-clear authored births. For a blocked pair, rotate an
  // opposed pair locally; sample bounds are fixed and no existing body moves.
  const angle = Math.atan2(original[0].z - parent.pos.z, original[0].x - parent.pos.x);
  const distances = original.map(pos => Math.hypot(pos.x - parent.pos.x, pos.z - parent.pos.z));
  for (let ring = 0; ring < 3; ring++) for (let turn = 0; turn < 16; turn++) {
    const bearing = angle + turn * Math.PI / 8;
    const positions = distances.map((distance, i) => {
      const r = distance + ring * Math.max(...reaches) * 0.5, a = bearing + i * Math.PI;
      return { x: parent.pos.x + Math.cos(a) * r, z: parent.pos.z + Math.sin(a) * r };
    });
    if (clear(positions)) return positions;
  }
  return null;
}

// Some optic recipes put large stone cells on the shared lattice. Their native circles can be
// wider than one lattice step, so a recipe that is visually a neat grid can launch with cells
// interpenetrating. Expand only the translated layout: the authored cell/material topology stays
// intact, and the same expanded bodies are used for both native admission and spawning.
function separateOpticLatticeBodies(bodies) {
  const list = Array.isArray(bodies) ? bodies : [];
  let scale = 1;
  for (let i = 0; i < list.length; i++) {
    const a = list[i];
    for (let j = i + 1; j < list.length; j++) {
      const b = list[j];
      const distance = Math.hypot(a.x - b.x, a.z - b.z);
      if (!(distance > 1e-6)) return null;
      const required = Math.max(0, Number(a.radius) || 0)
        + Math.max(0, Number(b.radius) || 0) + 8;
      if (distance < required) scale = Math.max(scale, required / distance);
    }
  }
  if (scale <= 1) return list;
  return list.map(body => ({ ...body, x: body.x * scale, z: body.z * scale }));
}

function opticLatticeOrigin(state, layout, anchor, native, initial) {
  const footprints = opticPlacementFootprints(state, native);
  const offsets = [];
  if (initial && layout.openingPreferredOffset) offsets.push(layout.openingPreferredOffset);
  offsets.push({ x: 0, z: 0 });
  // Whole-lattice translations retain every emitter, mirror and fuse relationship on the same
  // 64-unit grid. Search stays in the existing fight bubble, without moving earned debris.
  for (let ring = 1; ring <= 4; ring++) {
    const d = ring * OPTIC_LATTICE_SPACING;
    offsets.push({ x: d, z: 0 }, { x: -d, z: 0 }, { x: 0, z: d }, { x: 0, z: -d },
      { x: d, z: d }, { x: -d, z: d }, { x: d, z: -d }, { x: -d, z: -d });
  }
  if (initial && layout.openingFallbackOffsets) offsets.push(...layout.openingFallbackOffsets);
  for (const offset of offsets) {
    const origin = { x: anchor.x + layout.origin.x + offset.x, z: anchor.z + layout.origin.z + offset.z };
    // A displaced origin must not itself immediately trip the existing restamp boundary.
    if (Math.hypot(origin.x - anchor.x, origin.z - anchor.z) >= SWARM_OPTIC_RESTAMP) continue;
    if (layout.bodies.every(body => {
      const pos = { x: origin.x + body.x, z: origin.z + body.z };
      return Math.hypot(pos.x - anchor.x, pos.z - anchor.z) + body.radius <= SWARM_DEBRIS_KEEP_RADIUS
        && !footprints.some(other => sweptDiscsOverlap(pos, body.radius, other, { clearance: 8 }));
    })) return origin;
  }
  return null;
}

/**
 * SF-067 — cover that stays useful. A monolith is not an invulnerable wall: a hard impact
 * (thrown hull, heavy ram) wears its hull, and the wear is VISIBLE through `miningWear`, the
 * progressive shrink/darken hint the renderer already reads. At zero the rock does not vanish —
 * it fractures into two smaller remnant rocks that still collide, still anchor, and carry
 * `tetherPayload` so the massline can pick one up and throw it. A remnant that breaks again just
 * dies: one generation of leftovers, then the lane is clear.
 */
const SWARM_DEBRIS_WEAR_SPEED = 26;
const SWARM_DEBRIS_WEAR_DIV = 110;
const SWARM_DEBRIS_WEAR_TICK_GAP = 10;
const SWARM_DEBRIS_REMNANTS = 2;
const SWARM_DEBRIS_REMNANT_RATIO = 0.42;
const SWARM_DEBRIS_REMNANT_MASS_K = 5;

/**
 * Minimum gap between two rock SURFACES, so the field never fuses into one wall.
 *
 * Tightened with the band. It is a SURFACE gap, so 34 units is still a clear lane between two
 * monoliths — comfortably wider than the hull that has to fly through it — while letting the same
 * fourteen rocks fit the smaller area the new camera framing wants them in.
 */
export const SWARM_DEBRIS_SEPARATION = 34;
// Row 495 — the rolled environment family picks the matching rock substance, so the stamped
// body carries its Row 509 physics truth (restitution, break speed, density) and its authored
// skin at once. Slag rides the everyday-rock slot; a wreck-material slot stays a dead hull.
export const DEBRIS_SUBSTANCE_BY_MATERIAL = Object.freeze({
  rock: Object.freeze(['silicate', 'slag']),
  metal: Object.freeze(['metallic_ore', 'reef_metal']),
  crystal: Object.freeze(['crystal']),
  volatile: Object.freeze(['cooked_rock']),
  cryo: Object.freeze(['ice']),
});
function debrisSubstanceTable(material) {
  return DEBRIS_SUBSTANCE_BY_MATERIAL[material] || DEBRIS_SUBSTANCE_BY_MATERIAL.rock;
}

// A material with a physics stamp but no place GLB must use a built rock skin.
function builtDebrisSubstance(substance) {
  return ROCK_PLACE_SUBSTANCES.includes(substance) ? substance : 'silicate';
}

export function pickDebrisSubstance(material, rng) {
  const table = debrisSubstanceTable(material);
  const pick = table[Math.floor((rng ? rng() : 0) * table.length) % table.length];
  // Gate on the family-BUILT substance set, not ROCK_SUBSTANCES membership: a valid substance
  // without a place GLB (vethari_bone, bloom_husk, or a future env-material row) must fall back
  // to silicate rather than minting a placeId the census has never heard of.
  return builtDebrisSubstance(pick);
}
const DEBRIS_BOULDER_MIN = 14;
const DEBRIS_MONOLITH_MIN = 24;
/** ROCK_SIZE_CLASSES band for a spawn radius: <14 wu pebble, <24 wu boulder, else monolith. */
export function rockSizeClassForRadius(radius) {
  const r = Number(radius) || 0;
  return r < DEBRIS_BOULDER_MIN ? 'pebble' : r < DEBRIS_MONOLITH_MIN ? 'boulder' : 'monolith';
}

function debrisRockPlaceId(substance, sizeClass) {
  return `place_rock_${substance}_${sizeClass}`;
}

/** The collider family a themed rock body's substance answers to (same map the reef uses). */
function colliderTypeForRockSubstance(substance) {
  const env = ROCK_SUBSTANCES[substance] && ROCK_SUBSTANCES[substance].envMaterial;
  if (env === 'metal') return 'ast_metallic';
  if (env === 'crystal') return 'ast_crystalline';
  return TYPE_ID;
}

/** Whether a spawned body's place skin names one of this arena's themed rock bodies. */
function isThemedArenaRock(entity, arenaId) {
  const row = arenaId ? ARENA_ROCK_BODY_IDS[arenaId] : null;
  if (!row) return false;
  const placeId = entity && entity.data && entity.data.placeId;
  return typeof placeId === 'string' && placeId.startsWith('place_')
    && row.includes(placeId.slice('place_'.length));
}

const ROCK_BODY_SUBSTANCE = new Map(ROCK_BODIES.map((body) => [body.id, body.substance]));
/** The material family a themed body answers to (the same table the mass rotation reads). */
function themedBodyFamily(bodyId) {
  const substance = ROCK_BODY_SUBSTANCE.get(bodyId);
  for (const [family, substances] of Object.entries(DEBRIS_SUBSTANCE_BY_MATERIAL)) {
    if (substances.includes(substance)) return family;
  }
  return ROCK_SUBSTANCES[substance] ? ROCK_SUBSTANCES[substance].envMaterial : null;
}

function debrisSizeBand(layout) {
  return {
    min: Number.isFinite(layout?.sizeMinWu) ? layout.sizeMinWu : SWARM_DEBRIS_SIZE_MIN,
    max: Number.isFinite(layout?.sizeMaxWu) ? layout.sizeMaxWu : SWARM_DEBRIS_SIZE_MAX,
  };
}

const DEBRIS_REFILL_SHOULDER = Object.freeze({
  inner: 265, outer: 390, safeRadius: 120, separation: 32,
});

function debrisLadderTier(wave, ratingT) {
  return swarmArenaTierForRun({
    wave: Number.isInteger(wave) ? wave : 1,
    ratingT: Number(ratingT) || 0,
  });
}

/**
 * Reachable authored rock stock for a single ordinary Foundry refill batch.
 * Only call for an unmodified run. The authored opening court has its own plan.
 * Per-recipe limits overlap because all recipes share the layout's batch cap.
 */
export function planSwarmTerrainStock({ arenaId, wave } = {}) {
  if (typeof arenaId !== 'string' || !arenaId) return [];
  const waveTier = debrisLadderTier(wave, 0);
  const families = environmentFamiliesFor(arenaId);
  const sizeLimits = new Map();
  const tierLimits = [];
  // The live rating can rise or fall during a wave, so keep the greatest allowance
  // for each class from every ordinary tier the current wave can enter.
  for (const tier of SWARM_ARENA_LADDER) {
    if (tier.step < waveTier.step) continue;
    if (swarmOpeningTerrainStage({ arenaId, wave, lineTier: tier.ratingTierMin })) continue;
    const layout = swarmArenaDebrisLayout(tier) || debrisLayoutForArena(arenaId);
    const batchCap = Math.min(layout.target, SWARM_DEBRIS_MAX);
    // Missing families take one slot each before the indexed rotation's remaining tail.
    const familyLimit = 1 + Math.ceil((batchCap - 1) / families.length);
    tierLimits.push([tier, familyLimit]);
    for (const band of [layout, DEBRIS_REFILL_SHOULDER]) {
      const { min, max } = debrisSizeBand(band);
      const classes = [rockSizeClassForRadius(min)];
      for (const threshold of [DEBRIS_BOULDER_MIN, DEBRIS_MONOLITH_MIN]) {
        if (min < threshold && threshold < max) classes.push(rockSizeClassForRadius(threshold));
      }
      for (const sizeClass of classes) {
        sizeLimits.set(sizeClass, Math.max(sizeLimits.get(sizeClass) || 0, familyLimit));
      }
    }
  }
  const limits = new Map();
  // Themed rooms warm exactly the family bodies the spawner will mint there.
  if (rockBodyIdsFor(arenaId, null).length) {
    for (const [, familyLimit] of tierLimits) {
      // Warm the whole room row: the pocket planner can mint any size class the room's
      // authored pockets ask for, whatever cap the debris tier currently carries.
      for (const id of rockBodyIdsFor(arenaId, null)) {
        const placeId = `place_${id}`;
        limits.set(placeId, Math.max(limits.get(placeId) || 0, familyLimit));
      }
    }
    return Array.from(limits, ([placeId, refillLimit]) => ({ placeId, refillLimit }));
  }
  const mass = swarmArenaMassFor(arenaId);
  for (const material of new Set(families)) {
    if (material === 'debris') continue;
    const authored = mass && mass.substances[material];
    const substances = new Set((authored ? [authored] : debrisSubstanceTable(material)).map(builtDebrisSubstance));
    for (const substance of substances) {
      for (const [sizeClass, familyLimit] of sizeLimits) {
        const placeId = debrisRockPlaceId(substance, sizeClass);
        limits.set(placeId, (limits.get(placeId) || 0) + familyLimit);
      }
    }
  }
  return Array.from(limits, ([placeId, refillLimit]) => ({ placeId, refillLimit }));
}

/**
 * ROCK-01 — the mass the weight rule actually reads. `bodyMassT` prefers
 * `physicsBody.mass`, and physics derives an un-authored asteroid or wreck body from
 * its collider (`density * colliderR^3`, ~0.25 / 0.10): the spec `mass` the spawner
 * wrote never reached that number, so every debris rock read 5-50x the class-I
 * ceiling and the whole room answered TOO HEAVY.
 *
 * Pebble- and boulder-class debris now authors `physicsBody.mass` outright, inside
 * the Line ladder's bands: a pebble is class-I ammunition (Wasp weight), a boulder
 * class-II. Monoliths keep the density law — they stay cover, not ammunition. The
 * substance's `densityMult` positions a body inside its band, so metal still
 * out-weighs silicate and wreck ballast stays the lightest thing in the room.
 */
export const SWARM_DEBRIS_MASS_BANDS_T = Object.freeze({
  pebble: Object.freeze({ min: 12, max: 18 }),
  boulder: Object.freeze({ min: 60, max: 95 }),
});
const SUBSTANCE_DENSITY_MIN = Math.min(...Object.values(ROCK_SUBSTANCES).map((s) => s.densityMult));
const SUBSTANCE_DENSITY_MAX = Math.max(...Object.values(ROCK_SUBSTANCES).map((s) => s.densityMult));

/**
 * The live mass (t) a debris body of this radius should carry once physics
 * normalizes it — `null` for monolith class, whose cover mass keeps the
 * collider-density law untouched. `densityMult` is the stamped substance's; a
 * body with no substance (wreck ballast) rides `SUBSTANCE_DENSITY_MIN`, the
 * band floor — lightest by design.
 */
export function swarmDebrisLiveMassT(radius, densityMult) {
  const band = SWARM_DEBRIS_MASS_BANDS_T[rockSizeClassForRadius(radius)];
  if (!band) return null;
  const span = SUBSTANCE_DENSITY_MAX - SUBSTANCE_DENSITY_MIN;
  const t = span > 0 ? Math.max(0, Math.min(1,
    ((Number.isFinite(densityMult) ? densityMult : 1) - SUBSTANCE_DENSITY_MIN) / span)) : 1;
  return Math.round(band.min + t * (band.max - band.min));
}

export { FOUNDRY_ARENA_ID, SWARM_DEBRIS_MAX } from '../data/swarmArenaLayout.js';
// SWARM-ONE-ROUND-AUTHORITY-1 — the rounds whose question names the rock pile restock it at round start.
const ROUND_START_RESTOCK_ROUNDS = new Set([4, 5, SWARM_ENCORE_WAVE]);

/** Nothing spawns closer than this to the player, whatever the roll says. */
export const SWARM_DEBRIS_SAFE_RADIUS = 120;

/**
 * The Foundry's shops are landmarks (15_ARENA_FLOORS composition rules): whichever layout the room
 * uses (the ladder tier's or the arena default), the seeded ring keeps an apron clear around every
 * pad, so a rock never sits on the wall gun, Crate, Forge or Tap. Other arenas pass through.
 */
export function withShopAprons(layout, arenaId) {
  if (!layout) return layout;
  const keepClear = arenaId === FOUNDRY_ARENA_ID ? swarmFloorKeepClear(arenaId) : null;
  return keepClear && keepClear.length ? { ...layout, keepClear } : layout;
}

export function debrisLayoutForArena(arenaId) {
  if (arenaId === LAGRANGE_ARENA_ID) {
    return Object.freeze({
      id: 'wells',
      inner: 170,
      outer: 400,
      target: 8,
      safeRadius: 140,
      separation: 48,
    });
  }
  if (arenaId === CRYO_ARENA_ID) {
    return Object.freeze({
      id: 'thermal',
      inner: 80,
      outer: 240,
      target: 9,
      safeRadius: 110,
      separation: 36,
    });
  }
  return Object.freeze({
    id: 'banks',
    inner: SWARM_DEBRIS_INNER,
    outer: SWARM_DEBRIS_OUTER,
    target: SWARM_DEBRIS_TARGET,
    safeRadius: SWARM_DEBRIS_SAFE_RADIUS,
    separation: SWARM_DEBRIS_SEPARATION,
  });
}

/**
 * Reef is a tighter inner obstacle recipe — the INNER edge is the part that keeps it packed
 * against the fight, twice as close in as the default annulus lets anything spawn. The first
 * band (58-168) was too narrow to hold the authored sixteen: under the reef's surface-gap law,
 * sixteen 16-44 wu bodies need roughly a kilometre of rim the 168 edge could not give, so
 * placement honestly saturated near nine. Widening the OUTER edge to the default field's own
 * rim — still well inside the 400 wu fight census — lets the ring carry its ask even where an
 * optic lattice already holds part of the band: fifteen to sixteen placed across seeds.
 */
export const REEF_DEBRIS_INNER = 58;
export const REEF_DEBRIS_OUTER = 340;
export const REEF_DEBRIS_TARGET = 16;
/**
 * The reef packs at 0.7x the field separation, floored at the live spawn clearance —
 * swarmPlacementIsClear asks 24 wu of open water around every fresh rock — so a spot the plan
 * accepts is always a spot the field accepts. The bare 0.7x figure used to sit a hair under
 * that recheck and silently dropped an authored rock on some seeds.
 */
export const REEF_DEBRIS_SEPARATION = Math.max(24, SWARM_DEBRIS_SEPARATION * 0.7);
export const REEF_LAYOUT_ID = CRUCIBLE_REEF_LAYOUT_ID;

export const SLALOM_WELL_COUNT = CRUCIBLE_SLALOM_WELL_COUNT;
export const SLALOM_WELL_IDS = Object.freeze([
  'crucible_slalom_well_0',
  'crucible_slalom_well_1',
  'crucible_slalom_well_2',
]);
export const SLALOM_WELL_RADIUS = 240;
export const SLALOM_WELL_STRENGTH = 110;
export const SLALOM_WELL_FALLOFF = 1.2;
export const SLALOM_WELL_DISTANCE = 205;

/**
 * WRECK HOUSEKEEPING.
 *
 * Every kill leaves a salvage wreck, and a swarm run kills a lot: a walk to wave 13 finished with
 * 414 wrecks and 798 live entities, climbing about 35 a wave with nothing ever removing them. Frame
 * time was still flat at that point, but the curve has no top — by wave 40 it is well over a
 * thousand bodies, and this engine's known worst hitch is garbage collection on a bloated heap.
 *
 * Keep nearby wreckage for cover and Line play. The furthest ordinary surplus goes through
 * Core's lifetime sweep. It can still be on screen, so its destruction has a presentation
 * handoff that does not extend the physical deadline.
 */
export const SWARM_WRECK_KEEP = 40;
const SWARM_WRECK_RELEASE_S = 6;
const SWARM_WRECK_RELEASE_REASON = 'swarm-wreck-surplus';
const SWARM_SETTLE_SPEED = 6;
// A foundry rock whose center sits inside this of the pilot is welded, not in contact.
// Player-truth seed 4242 held one asteroid at distance 0 from sim 60 through the round-3
// thrust probe (Δv 2.6 u/s). The same run on 4b3b never came closer than 11 u.
const SWARM_EMBEDDED_DEBRIS_WU = 4;

const SWARM_DEBRIS_TTL_S = 900;
const SWARM_DEBRIS_RELEASE_S = 20;
// Attempts per rock before giving up on a spot. Raised with the tighter band: at twelve, a crowded
// annulus left the field one or two monoliths short of its target on some seeds, which is a
// silently thinner arena rather than an error anybody would notice.
const PLACEMENT_TRIES = 40;
const REEF_PLACEMENT_TRIES = 160;
const TYPE_ID = 'ast_common_rock';
const SOLID_TYPES = new Set(['asteroid', 'station', 'wreck']);

function debrisStreamSeed(seed, wave) {
  const label = `swarm-debris-v1|w${wave}`;
  let h = (seed >>> 0) ^ 0xc2b2ae35;
  for (let i = 0; i < label.length; i++) {
    h = Math.imul(h ^ label.charCodeAt(i), 0x01000193);
  }
  return (h >>> 0) || 1;
}

function scheduledSurplusRelease(entity) {
  const data = entity.data;
  const release = data?.despawnAtReason;
  return release?.reason === SWARM_WRECK_RELEASE_REASON && release.at === data.despawnAt ? release : null;
}

function playerLineOwnsWreck(state, entity) {
  const tether = state.player?.tether;
  if (tether?.active && tether.targetId === entity.id) {
    const link = state.combat?.attachments?.byId?.[tether.attachmentId];
    if (link?.state === 'active' && link.ownerId === state.playerId
        && link.targetId === entity.id && link.targetGeneration === entity.occupantGeneration) return true;
  }
  return false;
}

function liveCohortCount(state) {
  if (!state) return 0;
  const playerId = state.playerId;
  let n = 0;
  // A count needs no roster sort or scratch copy.
  const rows = entityIndexFresh(state) && Array.isArray(state.entityIndex.shipLike)
    ? state.entityIndex.shipLike
    : queryTypes(state, ARENA_HULL_TYPES, _arenaCohortScratch,
      typeof state.entities?.values === 'function' ? 'map' : 'list');
  for (const entity of rows) {
    if (!entity || entity.alive === false) continue;
    if (entity.id === playerId) continue;
    if (entity.type && entity.type !== 'ship' && entity.type !== 'drone') continue;
    if (!(entity.data && entity.data.runCohort === SURVIVAL_COHORT_TAG)) continue;
    // Let go at the end of an earlier round (foundryEndings): it is only on its way out.
    if (entity.data.letGo) continue;
    n += 1;
  }
  return n;
}

function liveSwarmDebris(entity) {
  return entity?.type === 'asteroid' && entity.alive !== false && entity.data?.[SWARM_DEBRIS_TAG] === true
    ? entity : null;
}

function spaceDebrisMaterial(material, ballast) {
  if (ballast) return 'debris';
  // Arena pocket data names ice; the live environmental family is cryo.
  return material === 'ice' ? 'cryo' : material || 'rock';
}

// Stock belongs to the room. A usable throw also needs a straight line to the pilot.
// Cache the fixed footprints once per installed room, in the same world frame as its stock.
const roomBlockers = new WeakMap();
function clearRopePath(room, from, to) {
  let blockers = roomBlockers.get(room);
  // A breached Foundry panel leaves the solids list immediately. The staged Foundry's walls can swap one for another.
  if (blockers?.length !== room.solids.length || blockers.version !== room.version) {
    blockers = room.solids.map(solid => {
      const { x, z } = solid.pos;
      if (solid.kind === 'setpiece') return { kind: 'circle', x, z, r: solid.radius };
      if (solid.normal) return { kind: 'obb', x, z, hx: solid.halfWidth, hz: solid.halfDepth,
        rot: Math.atan2(-solid.normal.x, solid.normal.z) };
      return { kind: 'obb', x, z, hx: solid.halfX, hz: solid.halfZ, rot: 0 };
    });
    blockers.version = room.version;
    roomBlockers.set(room, blockers);
  }
  return !blockers.some(shape => primitiveBlocksSegment(from, to, shape));
}

// A zero-g pocket is a parking place. A loose rock in play can also cross the circulating
// part of the room. Keep the whole disc inside the rim, out of the throat and off gate runways.
function spaceFightSpot(room, pos, radius) {
  const pad = radius + 24;
  const x = pos.x - room.at.x, z = pos.z - room.at.z;
  if (Math.hypot(x / (room.halfX - pad), z / (room.halfZ - pad)) > 1) return false;
  if (room.vortex && Math.hypot(pos.x - room.vortex.x, pos.z - room.vortex.z)
      <= lagrangeStarThroat(1) + pad) return false;
  return !room.gates.some(({ pos: gate, dir, runwayWu }) => {
    const dx = pos.x - gate.x, dz = pos.z - gate.z;
    return dx * dir.x + dz * dir.z < runwayWu + pad && Math.abs(dx * dir.z - dz * dir.x) < 60 + pad;
  });
}

/** Above this (WU/s) a pilot is on a run across the room: under every starter's cruise, which is what a boost comes down to once its tank is dry. */
const WING_RUN_WU_S = 150;

function fightRockSeat(state, room, pilot, radius, roundStart, running) {
  const pads = swarmFloorKeepClear(state.run.arenaId);
  const space = room.isSpaceLevel;
  const ship = !space && !roundStart && state.run?.wave === 1 && state.entities.get(state.playerId);
  const run = running || ship?.flags?.boosting === true;
  const keepClear = (run ? SWARM_MIN_ARRIVAL_WU : SWARM_DEBRIS_SAFE_RADIUS) + (roundStart ? 0 : radius);
  const options = {
    reach: SWARM_DEBRIS_OUTER, clearance: 24, skipHallPieces: !space, useSpaceLevelBoxes: space,
    inside(pos) {
      if (Math.hypot(pos.x - pilot.x, pos.z - pilot.z) < keepClear) return false;
      if (space ? !spaceFightSpot(room, pos, radius) : !foundryFloorSpot(state, room, pos.x, pos.z, radius)) return false;
      if (pads.some(pad => Math.hypot(pos.x - room.at.x - pad.x, pos.z - room.at.z - pad.z) < pad.radius + radius)) return false;
      return clearRopePath(room, pilot, pos);
    },
  };
  // At the bell, favor the wide axis of the chase view so the pilot sees the throw.
  // During pursuit, keep the entire collider out of the pilot's safety circle.
  if (roundStart) {
    const inward = pilot.x > room.at.x ? -1 : 1;
    for (const side of [inward, -inward]) {
      const pos = { x: pilot.x + side * keepClear, z: pilot.z };
      if (options.inside(pos) && swarmPlacementIsClear(state, pos, radius, options)) return pos;
    }
  }
  // Leave a throw beside the projected course, offscreen and clear of the
  // moving hull. A rock behind a ship on a run falls out of reach immediately.
  if (run) {
    const speed = Math.hypot(ship.vel.x, ship.vel.z);
    if (speed > 0) {
      const x = ship.vel.x / speed, z = ship.vel.z / speed;
      for (const side of [1, -1]) {
        const pos = { x: pilot.x + x * 240 - z * side * 160, z: pilot.z + z * 240 + x * side * 160 };
        if (options.inside(pos) && swarmPlacementIsClear(state, pos, radius, options)) return pos;
      }
    }
  }
  return findSwarmLocalSeat(state, pilot, radius, options);
}

function playerAnchor(state) {
  const player = state && state.entities && state.playerId != null
    && typeof state.entities.get === 'function'
    ? state.entities.get(state.playerId)
    : null;
  const x = player && player.pos && Number.isFinite(player.pos.x) ? player.pos.x : 0;
  const z = player && player.pos && Number.isFinite(player.pos.z) ? player.pos.z : 0;
  return { x, z };
}

/**
 * PURE placement. Given an anchor, the solids already nearby and a seeded stream, decide where the
 * missing rocks go. Exported so the layout can be tested without a game.
 *
 * `existing` is [{ x, z, radius }] — every solid body that could be collided with, not only ours,
 * so the field never grows into a station or a sector asteroid either.
 */
export function planSwarmDebris({ anchor, existing = [], want = 0, rng, layout = null } = {}) {
  const at = {
    x: anchor && Number.isFinite(anchor.x) ? anchor.x : 0,
    z: anchor && Number.isFinite(anchor.z) ? anchor.z : 0,
  };
  const roll = typeof rng === 'function' ? rng : () => 0.5;
  const inner = Number.isFinite(layout && layout.inner) ? layout.inner : SWARM_DEBRIS_INNER;
  const outer = Number.isFinite(layout && layout.outer) ? layout.outer : SWARM_DEBRIS_OUTER;
  const safe = Number.isFinite(layout && layout.safeRadius) ? layout.safeRadius : SWARM_DEBRIS_SAFE_RADIUS;
  const gap = Number.isFinite(layout && layout.separation) ? layout.separation : SWARM_DEBRIS_SEPARATION;
  // A closed room (FOUNDRY-HALL-1) hands its own admission: spots outside it are never chosen.
  const accept = layout && typeof layout.accept === 'function' ? layout.accept : null;
  const placed = existing.map((e) => ({ x: e.x, z: e.z, radius: e.radius || 0 }));
  // Authored no-build zones (shop aprons), given as offsets from the anchor. Never returned.
  for (const k of (layout && Array.isArray(layout.keepClear) ? layout.keepClear : [])) {
    if (Number.isFinite(k.x) && Number.isFinite(k.z)) placed.push({ x: at.x + k.x, z: at.z + k.z, radius: k.radius || 0 });
  }
  const out = [];
  const n = Math.max(0, Math.trunc(want));
  // Ladder tiers set their own size band. The outer shoulder keeps the default band.
  const { min: sizeMin, max: sizeMax } = debrisSizeBand(layout);

  for (let i = 0; i < n; i++) {
    const size = sizeMin + roll() * Math.max(0, sizeMax - sizeMin);
    let chosen = null;
    for (let attempt = 0; attempt < PLACEMENT_TRIES; attempt++) {
      // Golden-angle stride off the roll so successive rocks spread around the ring instead of
      // clustering wherever the stream happens to be warm.
      const angle = (roll() * Math.PI * 2) + i * 2.399963;
      const span = Math.max(8, outer - inner);
      // sqrt keeps the density even across the annulus rather than piling up at the inner edge.
      const dist = inner + Math.sqrt(roll()) * span;
      if (dist < safe + size) continue;
      const x = at.x + Math.cos(angle) * dist;
      const z = at.z + Math.sin(angle) * dist;
      if (accept && !accept(x, z, size)) continue;
      let clear = true;
      for (const other of placed) {
        const dx = x - other.x;
        const dz = z - other.z;
        const min = size + (other.radius || 0) + gap;
        if (dx * dx + dz * dz < min * min) { clear = false; break; }
      }
      if (!clear) continue;
      chosen = { x, z, radius: size, layoutId: layout && layout.id ? layout.id : 'banks' };
      break;
    }
    if (!chosen) continue;
    placed.push(chosen);
    out.push(chosen);
  }
  return out;
}

function runHasMutator(run, id) {
  return !!(run && Array.isArray(run.arenaMutators) && run.arenaMutators.includes(id));
}

/** PURE three-well triangle around the fight. Telemetry wellCount is 3; these are the bodies. */
export function planGravitySlalomWells({ anchor } = {}) {
  const at = {
    x: anchor && Number.isFinite(anchor.x) ? anchor.x : 0,
    z: anchor && Number.isFinite(anchor.z) ? anchor.z : 0,
  };
  const wells = [];
  for (let i = 0; i < SLALOM_WELL_COUNT; i++) {
    const angle = -Math.PI / 2 + (i * Math.PI * 2) / SLALOM_WELL_COUNT;
    wells.push({
      id: SLALOM_WELL_IDS[i],
      kind: 'well',
      center: {
        x: at.x + Math.cos(angle) * SLALOM_WELL_DISTANCE,
        z: at.z + Math.sin(angle) * SLALOM_WELL_DISTANCE,
      },
      radius: SLALOM_WELL_RADIUS,
      strength: SLALOM_WELL_STRENGTH,
      falloff: SLALOM_WELL_FALLOFF,
    });
  }
  return wells;
}

/** PURE reef obstacle recipe. Tighter inner ring than the default swarm debris field. */
export function planReefLayout({ anchor, existing = [], want = 0, rng, materials, accept = null } = {}) {
  const at = {
    x: anchor && Number.isFinite(anchor.x) ? anchor.x : 0,
    z: anchor && Number.isFinite(anchor.z) ? anchor.z : 0,
  };
  const roll = typeof rng === 'function' ? rng : () => 0.5;
  // Space by the same footprint the live recheck will measure: each rock's own
  // material collider (materials[i] is the stamp _topUp will spawn it with), and the
  // larger-of-native/authored footprint every existing body claims.
  const footprintOf = (body) => Number.isFinite(body && body.footprint)
    ? body.footprint : (body && body.radius) || 0;
  const placed = existing.map((e) => ({ x: e.x, z: e.z, footprint: footprintOf(e) }));
  const out = [];
  const n = Math.max(0, Math.trunc(want));
  for (let i = 0; i < n; i++) {
    const size = SWARM_DEBRIS_SIZE_MIN + roll() * (SWARM_DEBRIS_SIZE_MAX - SWARM_DEBRIS_SIZE_MIN);
    const material = materials && materials[i];
    const typeId = material === 'metal' ? 'ast_metallic' : material === 'crystal' ? 'ast_crystalline' : TYPE_ID;
    const selfFootprint = material ? asteroidColliderRadius(typeId, size) : size;
    let chosen = null;
    // The collider footprint law packs the ring tighter than the display-radius recipe
    // that authored the target, so the reef gets a deeper search than the ambient field.
    for (let attempt = 0; attempt < REEF_PLACEMENT_TRIES; attempt++) {
      const angle = (roll() * Math.PI * 2) + i * 2.399963;
      const span = REEF_DEBRIS_OUTER - REEF_DEBRIS_INNER;
      const dist = REEF_DEBRIS_INNER + Math.sqrt(roll()) * span;
      if (dist < SWARM_DEBRIS_SAFE_RADIUS * 0.55 + size) continue;
      const x = at.x + Math.cos(angle) * dist;
      const z = at.z + Math.sin(angle) * dist;
      if (typeof accept === 'function' && !accept(x, z, size)) continue;
      let clear = true;
      for (const other of placed) {
        const dx = x - other.x;
        const dz = z - other.z;
        const min = selfFootprint + other.footprint + REEF_DEBRIS_SEPARATION;
        if (dx * dx + dz * dz < min * min) { clear = false; break; }
      }
      if (!clear) continue;
      chosen = { x, z, radius: size, layoutId: REEF_LAYOUT_ID,
        ...(material ? { material } : {}) };
      break;
    }
    if (!chosen) continue;
    placed.push({ x: chosen.x, z: chosen.z, footprint: selfFootprint });
    out.push(chosen);
  }
  return out;
}

export const swarmArena = {
  name: 'swarmArena',
  id: 'swarmArena',

  init(ctx) {
    this.destroy();
    this.state = ctx.state;
    this.bus = ctx.bus || null;
    this.helpers = ctx.helpers || null;
    this.registry = ctx.registry || null;
    this._unsubs = [];
    this._slingshotPasses = new WeakMap();
    this._ids = [];
    this._opticIds = [];
    this._opticAnchor = null;
    this._wellIds = [];
    this._lessonWellStrength = null;
    this._pressureAlive = null;
    this._pressureWave = 0;
    this._lastTerrainAnchor = null;
    this._nextTerrainCheck = 0;
    this._nextReleaseHold = 0;
    this._terrainRetry = false;
    this._lessonRockId = null;
    this._wallWave = 0;
    this._beatHold = null;
    // The live law-room receipt and the last room signature this voice already named.
    this._law = null;
    this._lawAnnounced = null;
    resetSwarmPressureState();
    // The room's second population. The arena plans and places the Brood; its bodies are rows the battle
    // system owns (helpers.broodRows), which flies them, lets them hurt and tells of their deaths.
    const rows = () => this.helpers?.broodRows || null;
    this._brood = createBroodWaves({
      state: () => this.state,
      emit: (name, payload) => this.bus?.emit(name, payload),
      fortify: () => {
        const owner = this.registry?.get?.('swarmFortify');
        return typeof owner?.getArrivalGuards === 'function' ? owner.getArrivalGuards() : null;
      },
      spawn: (kindId, x, z, member) => rows()?.spawn(kindId, x, z, member) || null,
      aim: (ticket, dx, dz) => rows()?.aim(ticket, dx, dz),
      steady: (ticket) => rows()?.steady(ticket),
      chain: (ticket, lead, tie) => rows()?.chain(ticket, lead, tie),
      kill: (ticket) => rows()?.kill(ticket),
      phase: (ticket) => rows()?.phase(ticket) ?? -1,
      pos: (ticket) => rows()?.pos(ticket) || null,
      holdFire: (ticket) => rows()?.holdFire(ticket),
      live: () => rows()?.live() || [],
      clear: () => rows()?.clear(),
      anger: (x, z) => rows()?.anger(x, z),
      disc: (x, z, speed, share, wall, beyond) => rows()?.disc(x, z, speed, share, wall, beyond) ?? 0,
    });
    bindSwarmPressureContext({
      getAlive: () => liveCohortCount(this.state),
      onHoldStart: (p) => this._onPressureHoldStart(p),
      onSpend: (p) => this._onPressureSpend(p),
    });
    if (!this.bus || typeof this.bus.on !== 'function') return;
    this._priorCap = null;
    this._unsubs.push(this.bus.on('run:wavePlanned', (p) => this._onWavePlanned(p)));
    this._unsubs.push(this.bus.on('run:waveStarted', (p) => this._onWaveStarted(p)));
    this._unsubs.push(this.bus.on('tether:latched', (p) => this._preserveLatchedWreck(p)));
    this._unsubs.push(this.bus.on('entity:destroyed', () => this._onPressureDestroyed()));
    this._unsubs.push(this.bus.on('physics:impact', (p) => this._onDebrisImpact(p)));
    this._unsubs.push(this.bus.on('run:openingLessonReleased', () => this._onOpeningLessonReleased()));
    // PRI-11a — the Brood's round-one hold ends on the wave owner's single release
    // event; the arena never times the beat itself.
    this._unsubs.push(this.bus.on('swarm:openingBeatEnded', (p) => this._onOpeningBeatEnded(p)));
    this._unsubs.push(this.bus.on('run:ended', () => this._onRunBoundary('run_ended')));
    // A victory hands the next run to us through run:started without run:ended — the same
    // holds/law state must clear on both edges or it leaks into the new run.
    this._unsubs.push(this.bus.on('run:started', () => this._onRunBoundary('run_started')));
    // The room owner's install/release pair is the law-phase seam: the receipt carries the
    // wave's arenaPhase, its authored note, the install simTime and the live toy specs.
    this._unsubs.push(this.bus.on('survivalArena:installed', (p) => this._onLawInstalled(p)));
    this._unsubs.push(this.bus.on('survivalArena:released', () => { this._law = null; }));
    // B-BLOOM aggression — the relay/hit seam: a hit on the brood's relay node (the Queen
    // champion, or the Tendril's head) forwards to the engine, and the authored aggression
    // cascade turns the linked brood on the hitter. The engine owns the law (which ids are
    // relays, the reach, the window); this listener is only the arena's forwarding hand.
    this._unsubs.push(this.bus.on('combat:damage', (p) => this._onBroodRelayHit(p)));
  },

  destroy() {
    for (const off of this._unsubs || []) if (typeof off === 'function') off();
    this._unsubs = [];
    this._law = null;
    this._lawAnnounced = null;
    bindSwarmPressureContext(null);
    resetSwarmPressureState();
    this._pressureAlive = null;
    if (this._brood) this._brood.clear('destroyed');
  },

  _onRunBoundary(reason) {
    this._slingshotPasses = new WeakMap();
    // Both housekeeping stamps belong to one run, and so does the anchor the last top-up census
    // ran at. "Play again" carries simTime back to 0 and reuses the arena, so a deadline left over
    // from the finished run would keep the terrain top-up and the in-view release hold silent
    // until the new clock passed the old run's end, and a stale anchor would skip the top-up
    // whenever the pilot respawns near where the last run ended.
    this._nextTerrainCheck = 0;
    this._nextReleaseHold = 0;
    this._lastTerrainAnchor = null;
    this._broodHeldUntil = null;
    this._beatHold = null;
    this._lessonHoldS = null;
    this._law = null;
    this._lawAnnounced = null;
    if (this._brood) this._brood.clear(reason);
    this._release(reason);
  },

  newGame() {
    this._ids = [];
    this._opticIds = [];
    this._opticAnchor = null;
    this._lastTerrainAnchor = null;
    this._nextTerrainCheck = 0;
    this._nextReleaseHold = 0;
    this._terrainRetry = false;
    this._lessonRockId = null;
    this._wallWave = 0;
    this._broodHeldUntil = null;
    this._beatHold = null;
    this._lessonHoldS = null;
    this._law = null;
    this._lawAnnounced = null;
    if (this._brood) this._brood.clear('new_game');
    this._releaseWells();
    this._restoreCapacity();
    this._pressureAlive = null;
    this._pressureWave = 0;
    resetSwarmPressureState();
  },

  /** Whether what this source hits counts for the pilot: himself, a living hull on his side, a working fortify base. */
  creditsBroodHit(ownerId) {
    const state = this.state, owner = state.entities?.get?.(ownerId);
    if (ownerId === state.playerId) return true;
    if ((owner?.type === 'ship' || owner?.type === 'drone') && owner.alive !== false) {
      const team = state.entities.get(state.playerId)?.team;
      return team != null && owner.team === team;
    }
    const mark = owner?.data?.swarmFortify;
    const run = liveSwarmRun(state);
    if (!(run && owner?.alive === true && owner.hull > 0 && owner.ownerId === state.playerId
      && owner.type === 'beacon' && mark?.schemaVersion === SWARM_FORTIFY_SCHEMA_VERSION
      && Number.isInteger(mark.runWave) && mark.runWave > 0 && mark.runWave <= run.wave
      && Number.isInteger(mark.runToken) && mark.runToken > 0
      && mark.operational === true && mark.offline !== true)) return false;
    if (mark.deviceId === 'kinetic_turret') return true;
    if (mark.deviceId !== 'tesla_pair' || typeof mark.pairId !== 'string' || !mark.pairId
      || (mark.endpointIndex !== 0 && mark.endpointIndex !== 1)) return false;
    return (state.entityList || []).some((endpoint) => {
      const other = endpoint?.data?.swarmFortify;
      return endpoint !== owner && endpoint?.alive === true && endpoint.hull > 0 && endpoint.type === 'beacon'
        && endpoint.ownerId === state.playerId && other?.schemaVersion === SWARM_FORTIFY_SCHEMA_VERSION
        && other.deviceId === 'tesla_pair' && other.pairId === mark.pairId && other.endpointIndex === 1 - mark.endpointIndex
        && other.operational === true && other.offline !== true;
    });
  },

  /** Refresh only after a meaningful drift, at most once per two simulation seconds. */
  update() {
    const state = this.state;
    // SWARM-07 B1 — the Brood step runs on the same fixed tick as the room's own housekeeping.
    // The engine re-gates on the live swarm run, the active phase and flight mode itself.
    const run = liveSwarmRun(state);
    if (this._broodHeldUntil != null && run && run.phase === 'active' && state.mode === 'flight'
      && (state.simTime || 0) >= this._broodHeldUntil) {
      this._broodHeldUntil = null;
      this._wakeLessonWell();
      if (this._brood) this._brood.spawnWave(state);
    }
    // PRI-11a — the beat's release is the owner's event; this poll is the backstop for a
    // release that asked while the room was between phases, so the hold still lifts on
    // the owner's own word rather than on a clock kept here.
    if (this._beatHold && !this._openingBeatBlocksBrood()) {
      this._releaseBeatBrood();
    }
    // The room only counts on while a round is being fought.
    if (run && run.phase === 'active' && state.mode === 'flight') this._brood?.step(state);
    if (run?.telemetry?.saucerFlight) return;
    // Core's lifetime clock keeps moving through the short, still-visible inter-wave phases.
    // Preserve drawn debris there too; terminal runs keep their ordinary release deadlines.
    if (run && state.mode === 'flight' && run.phase !== 'ended' && run.phase !== 'victory') {
      this._holdInViewReleases(state);
    }
    if (!run || run.phase !== 'active' || state.mode !== 'flight') return;
    if (run.arenaId === LAGRANGE_ARENA_ID) this._lagrangeSlingshotTick(state);
    // The law's own machinery flips mid-wave off the same pure clocks — name each new state once.
    this._lawPhaseTick(state);
    if ((state.simTime || 0) < (this._nextTerrainCheck || 0)) {
      // A run into a wing can cross a Rope length or more between terrain
      // checks. Only inspect loose stock while crossing the hall sideways.
      if (run.wave === 1 && run.arenaId === FOUNDRY_ARENA_ID && state.tick % 30 === 0) {
        const player = state.entities.get(state.playerId);
        const hall = player && activeFoundryHall(state);
        const speed = hall ? Math.hypot(player.vel.x, player.vel.z) : 0;
        if (speed > WING_RUN_WU_S
          && (Math.abs(player.vel.x) > WING_RUN_WU_S || Math.abs(player.pos.x - hall.at.x) > FOUNDRY_PARTITION_X / 2)) {
          this._supplyFight(run, run.wave, { ahead: speed / 2 }); // what he will have flown by the next look
        }
      }
      return;
    }
    this._nextTerrainCheck = (state.simTime || 0) + 2;
    const spaceLevel = activeSwarmSpaceLevel(state);
    const anchor = spaceLevel ? { x: spaceLevel.at.x, z: spaceLevel.at.z } : playerAnchor(state);
    if (!spaceLevel && !this._terrainRetry && this._lastTerrainAnchor
      && Math.hypot(anchor.x - this._lastTerrainAnchor.x,
        anchor.z - this._lastTerrainAnchor.z) < 260) return;
    this._topUp(run, run.wave);
    this._supplyFight(run, run.wave);
  },

  /** Rows passing the star are slung as any body is. Only the pass: a thrown one goes round as a full body. */
  _slingRows(state, level) {
    const pack = this.helpers?.pack;
    if (!pack) return;
    const center = { x: level.at.x + LAGRANGE_CORE.x, z: level.at.z + LAGRANGE_CORE.z };
    const proxies = this._rowProxies ||= new Map();
    pack.visit(center, LAGRANGE_SLINGSHOT_OUTER_RADIUS + ROW_SLING_MARGIN_WU, (t, i) => {
      // Half the rows a step: the pass is measured by the angle gone round, which loses nothing by it.
      if ((i + state.tick) & 1) return;
      const gen = t.world.mark.GEN[i];
      let body = proxies.get(i);
      if (!body || body.gen !== gen) proxies.set(i, body = { gen, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 } });
      body.pos.x = t.x(i);
      body.pos.z = t.z(i);
      body.vel.x = t.world.body.VX[i];
      body.vel.z = t.world.body.VZ[i];
      const dv = stepLagrangeSlingshot(this._slingshotPasses, body, level.at, 1400);
      // Flung for a moment, or its own top speed would take the kick straight back.
      if (dv) t.push(i, dv.x, dv.z, ROW_SLING_FLING_S, false);
    });
  },

  _lagrangeSlingshotTick(state) {
    const level = activeSwarmSpaceLevel(state);
    if (!level || !state.entities) return;
    this._slingRows(state, level);
    const now = state.simTime || 0, rope = state.player?.tether;
    const heldId = rope?.active ? rope.targetId : null;
    for (const body of queryTypes(state, ARENA_LAGRANGE_TYPES, _arenaMapScratch, 'map')) {
      if (!body || body.alive === false || !body.pos || !body.vel
        || !ARENA_LAGRANGE_TYPES.includes(body.type)
        || !isDynamicPhysicsBodyEntity(body)) continue;
      if (isLagrangeShoved(body, now)) { this._slingshotPasses.delete(body); continue; }
      const thrown = body.id !== heldId && Number(body.data?.thrownByPlayerUntil) >= now;
      if (thrown && this._lagrangeRideStep(state, level, body, now)) continue;
      const pass = this._slingshotPasses.get(body);
      // Back on the Rope: letting go once more is a new ride.
      if (pass && body.id === heldId) { pass.ride = null; pass.spent = false; }
      // One lap a throw, wherever it goes from there.
      if (pass?.spent && thrown) continue;
      const dv = stepLagrangeSlingshot(this._slingshotPasses, body, level.at, body.id === state.playerId ? 900 : 1400);
      if (!dv) continue;
      const mass = resolvePhysicsBodySpec(body).mass;
      if (!queuePhysicsImpulse(body, { x: dv.x * mass, z: dv.z * mass }, { tick: state.tick })) continue;
      this._lagrangeSlung(body, now, thrown || body.id === state.playerId);
    }
  },

  /** `round`: it has been all the way round the star, not only past it. */
  _lagrangeSlung(body, now, heard, round = false) {
    markLagrangeSlingshot(body, now);
    this.bus?.emit('lagrange:slingshot', { entityId: body.id, round, pos: { x: body.pos.x, z: body.pos.z } });
    if (heard) this.bus?.emit('audio:cue', { id: 'massline.slingshotApex' });
  },

  /** What the pilot let go in the band goes once round the core, and stays his throw all the way. */
  _lagrangeRideStep(state, level, body, now) {
    const passes = this._slingshotPasses;
    const dx = body.pos.x - level.at.x - LAGRANGE_CORE.x, dz = body.pos.z - level.at.z - LAGRANGE_CORE.z;
    let pass = passes.get(body);
    if (pass?.spent) return false;
    if (!pass?.ride) {
      const ride = startLagrangeRide(dx, dz, body.vel.x, body.vel.z);
      if (!ride) return false;
      if (!pass) passes.set(body, pass = { angle: ride.angle, travel: 0, ride: null, spent: false });
      pass.ride = ride;
      this.bus?.emit('lagrange:ride', { entityId: body.id, pos: { x: body.pos.x, z: body.pos.z }, from: ride.from, way: ride.way });
    }
    const went = stepLagrangeRide(pass.ride, dx, dz, body.vel.x, body.vel.z, SIM_DT, _rideVel,
      lagrangeStarAimed(state, level.vortex));
    if (went !== 'round') { pass.ride = null; pass.spent = true; }
    if (!went) return false;
    const mass = resolvePhysicsBodySpec(body).mass;
    queuePhysicsImpulse(body, { x: (_rideVel.x - body.vel.x) * mass, z: (_rideVel.z - body.vel.z) * mass }, { tick: state.tick });
    markLagrangeRide(body, state.tick);
    // A living ship gets its helm back when the throw runs out; dead weight is thrown until it lands.
    if (body.type !== 'ship' && body.type !== 'drone' && body.data.thrownByPlayerUntil - now < 2) stampPlayerThrow(state, body);
    if (went === 'slung') this._lagrangeSlung(body, now, true, true);
    else markLagrangeSlingshot(body, now);
    return true;
  },

  /**
   * A released rock, wreck or structure leaves the room off camera. The despawn sweep removes a body
   * the tick its deadline passes; inside the pilot's view that read as terrain blinking out of
   * existence (player-truth m1-active: 16 rocks and 4 structures removed on screen). While a body
   * whose deadline is close still sits within the view radius, its deadline steps forward; once the
   * fight has moved on it goes through the ordinary sweep. The intentionally selected surplus
   * wrecks have their own retirement path.
   */
  _holdInViewReleases(state) {
    const now = Number.isFinite(state.simTime) ? state.simTime : 0;
    if (now < (this._nextReleaseHold || 0)) return;
    this._nextReleaseHold = now + SWARM_RELEASE_HOLD_EVERY_S;
    if (!state.entities || typeof state.entities.values !== 'function') return;
    const anchor = playerAnchor(state);
    const r2 = SWARM_VIEW_KEEP_RADIUS * SWARM_VIEW_KEEP_RADIUS;
    const horizon = now + SWARM_RELEASE_HOLD_EVERY_S * 2;
    for (const e of queryTypes(state, ARENA_SOLID_TYPES, _arenaMapScratch, 'map')) {
      if (!e || e.alive === false || !e.pos || !e.data || !SOLID_TYPES.has(e.type)) continue;
      const due = e.data.despawnAt;
      if (!Number.isFinite(due) || due > horizon || scheduledSurplusRelease(e)) continue;
      const dx = e.pos.x - anchor.x;
      const dz = e.pos.z - anchor.z;
      if (dx * dx + dz * dz < r2) e.data.despawnAt = horizon;
    }
  },

  _preserveLatchedWreck(receipt) {
    const state = this.state;
    if (!liveSwarmRun(state)) return;
    const entity = state.entities.get(receipt?.targetId);
    if (!entity?.alive || entity.type !== 'wreck' || !playerLineOwnsWreck(state, entity)) return;
    const release = scheduledSurplusRelease(entity);
    if (!release) return;
    delete entity.data.despawnAtReason;
    if (release.previousAt == null) delete entity.data.despawnAt;
    else entity.data.despawnAt = release.previousAt;
  },

  /** Live rocks this system owns, for tests and the lab overlay. */
  debrisCount() {
    const state = this.state;
    if (!state || !state.entities || typeof state.entities.get !== 'function') return 0;
    let n = 0;
    for (const id of this._ids || []) {
      const entity = state.entities.get(id);
      if (entity && entity.alive !== false) n++;
    }
    return n;
  },

  /** The Domino director asks for the radial shove; only the battle table may move its rows. */
  applyLegendaryShove(request) {
    const center = request && (request.center || request);
    if (!center || !Number.isFinite(center.x) || !Number.isFinite(center.z)) return 0;
    return this.helpers?.broodRows?.shove(center) || 0;
  },

  _onWavePlanned(payload) {
    const run = liveSwarmRun(this.state);
    if (!run) return;
    // FOUNDRY-HALL-1: the Foundry's closed hall is fixed the first time a round is planned.
    // survivalArena asks for the same hall on the same event; whichever runs first fixes it.
    ensureFoundryHall(this.state);
    const wave = payload && Number.isInteger(payload.wave) ? payload.wave : run.wave;
    // A new plan retires any beat hold the last wave left — the owner will re-arm it
    // here only if this wave actually owes the opening beat.
    this._beatHold = null;
    // SWARM-07 B1 — plan the wave's Brood cohort (spawn happens when the wave goes live).
    if (this._brood) this._brood.prepareWave(run, wave);
    this._pressureWave = wave;
    // Consecutive waves of the same run carry remaining hold time and stored pressure.
    // Reset only on a new run's opener; teardown / newGame / run:ended already reset.
    if (wave <= 1) resetSwarmPressureState();
    this._pressureAlive = liveCohortCount(this.state);
    this._raiseCapacity();
    if (run.telemetry?.saucerFlight) {
      // The disc gets the entire cohort at first control, without the opener's lesson hold.
      this._broodHeldUntil = this._lessonHoldS = null;
      return;
    }
    const carried = wave > 1
      ? this._pickCarriedThrows(this.state, this.state.tick || 0, SWARM_SETTLE_SPEED)
      : null;
    this._cullWrecks(wave, carried);
    // Wave 1 stays in motion. Seed 4242 idle: settling the opener, then again
    // every 0.4s until the pilot acted, parked foundry rocks under 6 u/s (max
    // 5.8). The lesson wasp rammed that field at sim 31.167. Master settles
    // only wave > 1, left those rocks up to 44 u/s, and the same wasp lived
    // the 45s hold. Later rounds still settle so leftover 12–16 u/s rocks do
    // not enter the next breath.
    if (wave > 1) this._settleRoom(carried);
    // Give the answer the first vacant debris seat. Never evict a live throw to make it fit.
    if (SWARM_ANSWER_ROCK[wave]) this._installLessonObjects(run, wave);
    this._topUp(run, wave, { roundStart: true });
    this._installSlalomWells(run);
    const lesson = payload && payload.plan && payload.plan.openingLesson;
    this._lessonHoldS = lesson && wave <= 1 && Number.isFinite(lesson.holdTicks) && lesson.holdTicks > 0
      ? lesson.holdTicks / 60
      : null;
    if (lesson && wave <= 1) this._installOpeningLesson(lesson);
    // §33 row 485 — wave 1's authored opening pocket: at least three pebble-class throwables
    // inside a short fly of the pilot, so a stranger's first throw is nearly unavoidable.
    if (wave <= 1) this._installOpeningPocket(run);
    // Rounds 3 and 4: the one object their verb needs (swarmCourseTwists reads `lessonObject`).
    if (wave === 3 || wave === 4) this._installLessonObjects(run, wave);
    this._supplyFight(run, wave, { roundStart: true });
    const massGap = payload && payload.plan && payload.plan.swarm && payload.plan.swarm.massGap;
    if (massGap) this._installMassGapWall(massGap, wave);
    // The lesson well plants last: it is the piece built to walk to a quiet bearing, and it
    // can only walk around furniture that already exists. Planted before the pocket it could
    // not see a pebble arriving inside its disc — and the wake revalidation would then keep
    // the lesson's own tool asleep for the whole hold.
    if (lesson && wave <= 1) this._plantOpeningLessonWell(lesson);
  },

  _onWaveStarted() {
    const run = liveSwarmRun(this.state);
    if (!run) return;
    if (run.telemetry?.saucerFlight) {
      this._brood?.spawnWave(this.state);
      return;
    }
    // SWARM-07 B1 — the fight goes live; the planned cohort arrives around the pilot. The
    // opening lesson holds the brood with the rest of the pack: one hull on the field means one.
    const now = this.state && Number.isFinite(this.state.simTime) ? this.state.simTime : 0;
    if (this._lessonHoldS != null) {
      this._broodHeldUntil = now + this._lessonHoldS;
      this._lessonHoldS = null;
    } else if (this._brood && this._openingBeatBlocksBrood()) {
      // PRI-11a — round one's three stand alone first: the Brood waits on the wave
      // owner's word that the opening beat is over, not on a clock of its own.
      this._beatHold = { wave: run.wave, runToken: Number.isInteger(run.retireToken) ? run.retireToken : null };
    } else if (this._brood) {
      this._prepareBankStone(run, now);
      this._brood.spawnWave(this.state);
    }
    // The planning settle runs before the draft; the last round's fields and ricochets keep working
    // through it, so rocks were still sliding 12–16 u/s when the next pack arrived and killed four
    // hulls in its first second (player-truth m4-active, round 2). The opener is the exception:
    // parking it is what the lesson hull rammed. Settle again only as a later round opens.
    if (Number.isInteger(run.wave) && run.wave > 1) this._settleRoom();
    if (ROUND_START_RESTOCK_ROUNDS.has(run.wave)) {
      const hall = activeFoundryHall(this.state);
      if (hall) this._topUpHallStockpiles(run, run.wave, hall, { roundStart: true });
    }
    this._pressureAlive = liveCohortCount(this.state);
  },

  // If this wave can run the Bank but its existing rocks cannot make the first pass,
  // put one ordinary, capped arena pebble in a clear pocket before Brood admission.
  // A blocked or full room gets the unchanged ordinary wave instead.
  _prepareBankStone(run, now) {
    if (activeSwarmSpaceLevel(this.state)) return null;
    const state = this.state, brood = this._brood;
    if (!state?.entities || !brood?.canPrepareBank(state) || brood.planBank(state)
      || typeof this.helpers?.spawnEntity !== 'function') return null;
    const player = state.entities.get(state.playerId);
    if (!player?.pos || !Number.isFinite(player.pos.x) || !Number.isFinite(player.pos.z)) return null;
    let existing = 0;
    for (const entity of queryTypes(state, 'asteroid', _arenaTypeScratch, 'map')) {
      if (entity?.alive !== false && entity?.data?.[SWARM_DEBRIS_TAG]) existing++;
    }
    if (existing >= SWARM_DEBRIS_MAX) return null;
    const radius = 6, nativeRadius = asteroidColliderRadius(TYPE_ID, radius);
    const distance = (BANK_STONE_MIN_DISTANCE + BANK_STONE_MAX_DISTANCE) / 2;
    const heading = Number.isFinite(player.rot) ? player.rot : 0;
    for (let i = 0; i < 16; i++) {
      const angle = heading + i * Math.PI / 8;
      const pos = { x: player.pos.x + Math.cos(angle) * distance, z: player.pos.z + Math.sin(angle) * distance };
      const hall = activeFoundryHall(state);
      if (hall && !foundryFloorSpot(state, hall, pos.x, pos.z, nativeRadius)) continue;
      if (!swarmPlacementIsClear(state, pos, nativeRadius, { clearance: 24, skipHallPieces: !!hall })) continue;
      const candidate = { id: 'bank-preview', type: 'asteroid', alive: true, collides: true, pos, radius,
        mass: radius * radius * 40, physicsBody: { radius: nativeRadius, dynamic: true },
        data: { [SWARM_DEBRIS_TAG]: true } };
      if (brood.planBank(state, candidate)?.rockId !== candidate.id) continue;
      const rng = mulberry32(debrisStreamSeed(Number.isInteger(run.seed) ? run.seed : 1, run.wave) ^ 0x3fa1287d);
      const id = this._spawnDebrisRock(pos.x, pos.z, radius, rng, now, { material: 'rock', bankOpportunity: true });
      if (id == null) return null;
      this._ids.push(id);
      this._emit('swarmArena:debris', { wave: run.wave, added: 1, total: this._ids.length, layoutId: 'bank_opportunity' });
      return id;
    }
    return null;
  },

  _installOpeningPocket(run) {
    // Space levels are stocked by their authored calm pockets, not a pilot-relative opener.
    if (activeSwarmSpaceLevel(this.state)) return;
    const state = this.state;
    const helpers = this.helpers;
    if (!state || !helpers || typeof helpers.spawnEntity !== 'function') return;
    const hall = activeFoundryHall(state);
    let spots = hall?.openingRocks;
    if (!spots) {
      const anchor = playerAnchor(state);
      const player = state && state.entities && state.playerId != null
        && typeof state.entities.get === 'function'
        ? state.entities.get(state.playerId)
        : null;
      const headingRad = player && Number.isFinite(player.rot) ? player.rot : 0;
      const tier = swarmArenaTierForRun({
        wave: 1,
        ratingT: Number(state.rockCore && state.rockCore.ratingT) || 0,
      });
      const existing = queryTypes(state, ARENA_SOLID_TYPES, _arenaTypeScratch, 'list')
        .filter((e) => e && e.alive !== false && e.pos && SOLID_TYPES.has(e.type))
        .map((e) => ({ x: e.pos.x, z: e.pos.z, radius: e.radius || 0 }));
      spots = planOpeningThrowables({ anchor, headingRad, tier, existing });
    }
    if (!spots.length) return;
    const now = Number.isFinite(state.simTime) ? state.simTime : 0;
    const rng = mulberry32(debrisStreamSeed(
      Number.isInteger(run.seed) ? run.seed : 1,
      1,
    ));
    const footprints = opticPlacementFootprints(state, this.registry?.get?.('physics')?._sg02);
    const reserved = [];
    for (const spot of spots) {
      const radius = asteroidColliderRadius(TYPE_ID, spot.radiusWu);
      if (hall && !foundryFloorSpot(state, hall, spot.x, spot.z, radius)) continue;
      // Same authored proposals, but the actual collider must clear both the live map and
      // native compounds (including their offsets and motion), not just display radii.
      // An unknown native bound refuses admission rather than becoming a zero-radius body.
      if (footprints.some(body => !Number.isFinite(body.radius)
        || sweptDiscsOverlap(spot, radius, body, { clearance: 8 }))
        || !swarmPlacementIsClear(state, spot, radius, { clearance: 8, reserved })) continue;
      const id = this._spawnDebrisRock(spot.x, spot.z, spot.radiusWu, rng, now, { openingPocket: true, stockpileId: 'gate_court' });
      if (id == null || id === false) continue;
      // The helper may publish the map after this batch; reserve accepted geometry now.
      reserved.push({ alive: true, pos: { x: spot.x, z: spot.z }, radius, vel: { x: 0, z: 0 } });
      // Run end must own these bodies before the next terrain census, too.
      this._ids.push(id);
    }
  },

  /** A round opens with usable loose mass, using the same geometry and budget as its room. */
  _installLessonObjects(run, wave) {
    const state = this.state;
    const hall = activeFoundryHall(state);
    const answer = SWARM_ANSWER_ROCK[wave];
    const space = answer && wave !== 5 && activeSwarmSpaceLevel(state);
    if ((!hall && !space) || !this.helpers?.spawnEntity) return;
    const anchor = playerAnchor(state);
    const existing = [];
    if (answer) {
      for (const id of this._ids) {
        const body = liveSwarmDebris(state.entities.get(id));
        if (!body?.pos) continue;
        const { x, z } = body.pos;
        if (body.radius >= 10 && body.physicsBody?.mass <= 20 && Math.hypot(x - anchor.x, z - anchor.z) <= 190) return;
        existing.push({ x, z, radius: body.radius });
      }
      if (existing.length >= (space ? spaceDebrisCap(space) : SWARM_DEBRIS_MAX)) return;
    } else {
      for (const e of queryTypes(state, ARENA_SOLID_TYPES, _arenaTypeScratch, 'list')) {
        if (e && e.alive !== false && e.pos && SOLID_TYPES.has(e.type))
          existing.push({ x: e.pos.x, z: e.pos.z, radius: e.radius || 0 });
      }
    }
    const footprints = opticPlacementFootprints(state, this.registry?.get?.('physics')?._sg02);
    const accept = (x, z, r, material) => {
      if (!(hall ? foundryFloorSpot(state, hall, x, z, r) : space.fieldSpot(x, z, r))) return false;
      const radius = asteroidColliderRadius(material === 'metal' ? 'ast_metallic' : TYPE_ID, r);
      const pos = { x, z };
      return !footprints.some(body => !Number.isFinite(body.radius) || sweptDiscsOverlap(pos, radius, body, { clearance: 8 }))
        && swarmPlacementIsClear(state, pos, radius, { clearance: 8 });
    };
    const spots = planSwarmLessonObjects({ wave, anchor, laneAt: hall?.freightLane?.at, existing, layout: { accept } });
    if (!spots.length) return;
    const now = Number.isFinite(state.simTime) ? state.simTime : 0;
    const rng = mulberry32(debrisStreamSeed(Number.isInteger(run.seed) ? run.seed : 1, 1000 + wave));
    for (const spot of spots) {
      if (!answer && this._ids.length >= SWARM_DEBRIS_MAX) break;
      const id = this._spawnDebrisRock(spot.x, spot.z, spot.radius, rng, now,
        { material: spot.material, lessonObject: spot.lessonObject });
      if (id == null || id === false) continue;
      this._ids.push(id);
    }
  },

  _onOpeningLessonReleased() {
    this._wakeLessonWell();
    if (this._broodHeldUntil == null) return;
    const now = this.state && Number.isFinite(this.state.simTime) ? this.state.simTime : 0;
    this._broodHeldUntil = Math.min(this._broodHeldUntil, now + OPENING_LESSON_RELEASE_TICKS / 60);
  },

  /**
   * PRI-11a — the wave owner decides when the opening beat is over; the Brood asks
   * rather than keeping a second clock. With no owner answering, admission stays
   * exactly what it was before the beat existed.
   */
  _openingBeatBlocksBrood() {
    const run = liveSwarmRun(this.state);
    if (!run) return false;
    const owner = this.registry && typeof this.registry.get === 'function'
      ? this.registry.get('survivalWave')
      : null;
    return !!(owner && typeof owner.openingBeatOpen === 'function'
      && owner.openingBeatOpen(run.wave));
  },

  /**
   * The hold's release is the ordinary wave-start admission, deferred to the beat's
   * end: same bank-stone preparation, same spawnWave call, still gated on a live
   * fight so a receipt that lands between phases does not admit a crowd into the
   * armory. Returns true only when the Brood actually launched.
   */
  _releaseBeatBrood() {
    const state = this.state;
    const run = liveSwarmRun(state);
    if (!this._brood || !run || run.phase !== 'active' || !state || state.mode !== 'flight') return false;
    this._beatHold = null;
    const now = Number.isFinite(state.simTime) ? state.simTime : 0;
    this._prepareBankStone(run, now);
    this._brood.spawnWave(state);
    return true;
  },

  _onOpeningBeatEnded(payload) {
    const hold = this._beatHold;
    if (!hold) return;
    const wave = payload && Number.isInteger(payload.wave) ? payload.wave : null;
    if (wave != null && wave !== hold.wave) return;
    // A release stamped by an older run — or signed by no run at all — can never free
    // this run's hold: the same wave-plus-token law the first-action seam keeps. The
    // owner's genuine quiet is still caught by the update backstop above.
    if (hold.runToken != null && (!payload || payload.runToken !== hold.runToken)) return;
    this._releaseBeatBrood();
  },

  _onPressureDestroyed() {
    if (!liveSwarmRun(this.state)) return;
    const alive = liveCohortCount(this.state);
    const prev = this._pressureAlive;
    this._pressureAlive = alive;
    if (Number.isInteger(prev) && alive < prev) {
      noteSwarmPressureKills(prev - alive);
    }
  },

  // B-BLOOM aggression's forwarding hand: one hit receipt on a relay entity reaches the
  // brood engine's relayHit seam. Cheap by construction — one Map lookup and one string
  // read for every combat hit, and the engine re-validates the live run before arming.
  _onBroodRelayHit(payload) {
    const brood = this._brood;
    if (!brood || typeof brood.relayHit !== 'function') return;
    const targetId = payload && payload.targetId;
    if (targetId == null) return;
    const entity = this.state && this.state.entities
      && typeof this.state.entities.get === 'function' ? this.state.entities.get(targetId) : null;
    if (!entity || entity.alive === false || !entity.data) return;
    const relayLootId = entity.data.lootTableId;
    if (relayLootId !== BROOD_QUEEN_LOOT_ID && relayLootId !== TENDRIL_HEAD_LOOT_ID) return;
    brood.relayHit({
      relayLootId,
      x: entity.pos && Number.isFinite(entity.pos.x) ? entity.pos.x : null,
      z: entity.pos && Number.isFinite(entity.pos.z) ? entity.pos.z : null,
    });
  },

  _onPressureHoldStart(payload) {
    const run = liveSwarmRun(this.state);
    const wave = this._pressureWave
      || (run && Number.isInteger(run.wave) ? run.wave : 0);
    const stored = payload && Number.isInteger(payload.stored) ? payload.stored : 0;
    const tick = this.state && Number.isFinite(this.state.tick) ? this.state.tick : null;
    this._emit('swarm:pressureTelegraph', {
      wave,
      etaTicks: SWARM_BREATH_TICKS,
      etaSeconds: SWARM_BREATH_SECONDS,
      stored,
      tick,
    });
    // One-voice floor: `alert` with a finite ttl is already routed through the arbiter.
    this._emit('alert', {
      key: 'swarm-pressure-inbound',
      sev: 'warn',
      text: 'INBOUND — a group is on a bearing',
      ttl: 4,
    });
  },

  _onPressureSpend(payload) {
    const run = liveSwarmRun(this.state);
    const wave = this._pressureWave
      || (run && Number.isInteger(run.wave) ? run.wave : 0);
    const count = payload && Number.isInteger(payload.count) ? payload.count : 0;
    const tick = this.state && Number.isFinite(this.state.tick) ? this.state.tick : null;
    this._emit('swarm:pressureSpend', { wave, count, tick });
  },

  /**
   * Let go of the battlefield the fight has moved on from. Never deletes an entity by hand — it
   * sets the same `despawnAt` deadline the engine's own sweep reads (coreSystem.js), so a wreck
   * somebody is mid-salvage on in some other mode is never yanked out from under them.
   */
  // Between rounds the room comes to rest. A rock or wreck thrown in the last fight would otherwise still
  // be flying through the next round's opening breath, before the pilot has touched anything.
  // The stop is a counter-impulse through the physics port, so Rapier stays the authority.
  //
  // THE EXCEPTION IS THE PILOT'S OWN THROW. The settle exists because ANONYMOUS leftover drift
  // killed four hulls in a next round's first second (player-truth m4-active, round 2) — drift
  // nobody aimed is unfair. A body the pilot personally threw is aimed: they spent the round
  // winding it up through the well, they know where it is, and the buzzer erasing it throws
  // away the one thing they earned. The newest impulse provenance on the body (the kernel's
  // own record — read-only here) names the thrower; a bounded few of those keep their speed
  // into the next round and become its terrain. Everything else still settles.
  //
  // A latched foundry rock whose center has collapsed onto the pilot is not furniture to park.
  // Seed 4242 head gate: from sim 60 the same asteroid shared the player's position through
  // the round-3 probe, and 1.2 s of thrust from rest made 2.6 u/s. Centers inside
  // SWARM_EMBEDDED_DEBRIS_WU are that weld. A graze stays (4b3b's closest rock was 11 u).
  //
  // What is on the pilot's Rope, and all of a throw still in the air, is his and not the room's: neither
  // stop reaches it, and nobody has to be told it is there.
  _settleRoom(carriedIds = null) {
    const physics = this.helpers && this.helpers.combatPhysics;
    const entities = this.state && this.state.entities;
    if (!physics || (typeof physics.settlePassiveBody !== 'function' && typeof physics.applyImpulse !== 'function')) return;
    if (!entities || typeof entities.values !== 'function') return;
    const kept = haulKeepIds(this.state);
    this._releaseEmbeddedDebris(entities, kept);
    const tick = Number.isInteger(this.state.tick) ? this.state.tick : 0;
    if (carriedIds) {
      for (const id of carriedIds) if (!entities.get(id)?.alive) carriedIds.delete(id);
    } else {
      carriedIds = this._pickCarriedThrows(this.state, tick, SWARM_SETTLE_SPEED);
    }
    for (const e of queryTypes(this.state, ['asteroid', 'wreck'], _arenaMapScratch, 'map')) {
      if (!e || (e.type !== 'asteroid' && e.type !== 'wreck') || e.alive === false || !e.vel) continue;
      if (carriedIds.has(e.id)) continue;
      if (typeof physics.settlePassiveBody === 'function') {
        // Field response can change solver mass without changing the authored spec. The native
        // owner samples that mass and velocity, then publishes its post-impulse mirror now:
        // run:waveStarted happens after physics in the production update order.
        physics.settlePassiveBody({ entityId: e.id, occupantGeneration: e.occupantGeneration,
          entity: e, entities,
          minSpeed: SWARM_SETTLE_SPEED, reason: 'swarm_round_settle', tick,
          provenance: { actorId: null, tag: 'swarm_round_settle' } });
        continue;
      }
      const vx = Number.isFinite(e.vel.x) ? e.vel.x : 0;
      const vz = Number.isFinite(e.vel.z) ? e.vel.z : 0;
      if (vx * vx + vz * vz < SWARM_SETTLE_SPEED * SWARM_SETTLE_SPEED) continue;
      // The stop is sized on the body the solver actually holds, not the entity's display mass.
      const spec = resolvePhysicsBodySpec(e);
      const mass = spec && spec.mass > 0 ? spec.mass : (Number.isFinite(e.mass) && e.mass > 0 ? e.mass : 0);
      if (mass <= 0) continue;
      physics.applyImpulse({
        entityId: e.id,
        impulse: { x: -vx * mass, z: -vz * mass },
        point: null,
        reason: 'swarm_round_settle',
        tick,
        provenance: { actorId: null, tag: 'swarm_round_settle' },
      });
    }
    const thrown = [...carriedIds].filter(id => !kept.has(id));
    if (thrown.length > 0) {
      const run = liveSwarmRun(this.state);
      const wave = this._pressureWave
        || (run && Number.isInteger(run.wave) ? run.wave : 0);
      this._emit('swarmArena:debrisCarried', {
        count: thrown.length,
        ids: thrown,
        wave,
        tick,
      });
      // One-voice floor, same arbiter as the pressure telegraph: the round opens with the
      // room telling the pilot their throw is still live — the moment is named, not silent.
      this._emit('alert', {
        key: 'swarm-throw-carried',
        sev: 'info',
        text: 'YOUR THROW IS STILL IN HERE — it kept its speed',
        ttl: 4,
      });
    }
  },

  /**
   * Which thrown bodies keep their momentum across the round boundary.
   *
   * A body carries when its newest impulse provenance names the pilot with a throw-class tag
   * (the massline throw family, or the pilot's own hull pushing it) and it is still moving
   * faster than the settle floor. Bounded and deterministic: the fastest few wins, ties break
   * on id — never insertion order, never a roll. Provenance older than one long round's worth
   * of ticks reads stale: the room tidies what the pilot has not claimed in 45 s.
   *
   * The set also holds what the pilot still has (haulKeepIds). Those need no speed and no provenance and
   * take no place among the few. Nor does what he threw a moment ago: a haul that has just burst is eight
   * ships and one throw, and stopping all but three of them would freeze the rest in mid-air before his eyes.
   * What Lagrange's star has blown out is the whole room, aimed by nobody, and is stopped like the rest.
   */
  _pickCarriedThrows(state, tick, settleSpeed) {
    const entities = state && state.entities;
    const playerId = state && state.playerId != null ? state.playerId : null;
    const kept = haulKeepIds(state);
    const carried = new Set(kept);
    if (playerId == null || typeof entities?.values !== 'function') return carried;
    const candidates = [];
    for (const e of queryTypes(state, ['asteroid', 'wreck'], _arenaMapScratch, 'map')) {
      if (!e || (e.type !== 'asteroid' && e.type !== 'wreck') || e.alive === false || !e.vel || kept.has(e.id)) continue;
      const vx = Number.isFinite(e.vel.x) ? e.vel.x : 0;
      const vz = Number.isFinite(e.vel.z) ? e.vel.z : 0;
      const speedSq = vx * vx + vz * vz;
      if (speedSq < settleSpeed * settleSpeed) continue;
      if (pilotJustThrew(state, e) && !isLagrangeShoved(e, state.simTime)) { carried.add(e.id); continue; }
      const record = readRecentImpulseProvenance(e, tick, THROW_CARRY_PROVENANCE_TICKS);
      if (!record || record.actorId !== playerId) continue;
      if (!THROW_CARRY_TAGS.has(record.tag)) continue;
      candidates.push({ id: e.id, speedSq });
    }
    candidates.sort((a, b) => (b.speedSq - a.speedSq) || ((a.id < b.id) ? -1 : (a.id > b.id) ? 1 : 0));
    for (let i = 0; i < candidates.length && i < SWARM_CARRY_MAX_BODIES; i++) {
      carried.add(candidates[i].id);
    }
    return carried;
  },

  // Centers this close are one body, not two hulls in contact. See _settleRoom.
  _releaseEmbeddedDebris(entities, kept) {
    const helpers = this.helpers;
    const state = this.state;
    if (!helpers || typeof helpers.removeEntity !== 'function' || !state) return;
    const player = state.entities && typeof state.entities.get === 'function'
      ? state.entities.get(state.playerId)
      : null;
    if (!player || player.alive === false || !player.pos) return;
    const px = player.pos.x;
    const pz = player.pos.z;
    if (!Number.isFinite(px) || !Number.isFinite(pz)) return;
    const limit2 = SWARM_EMBEDDED_DEBRIS_WU * SWARM_EMBEDDED_DEBRIS_WU;
    const doomed = [];
    for (const e of queryTypes(state, ['asteroid', 'wreck'], _arenaMapScratch, 'map')) {
      if (!e || e === player || e.alive === false || !e.pos) continue;
      if ((e.type !== 'asteroid' && e.type !== 'wreck') || kept.has(e.id)) continue;
      const dx = e.pos.x - px;
      const dz = e.pos.z - pz;
      if (dx * dx + dz * dz >= limit2) continue;
      doomed.push(e.id);
    }
    for (const id of doomed) helpers.removeEntity(id, { reason: 'swarm_embedded_debris' });
  },

  _cullWrecks(wave, carried = null) {
    const state = this.state;
    if (!state || !Array.isArray(state.entityList)) return;
    const anchor = playerAnchor(state);
    const now = Number.isFinite(state.simTime) ? state.simTime : 0;
    const deadline = now + SWARM_WRECK_RELEASE_S;
    // Anything already on a release clock is ON ITS WAY OUT and must not be counted as part of the
    // battlefield being kept. Counting them was a real under-cull: the excess was computed over
    // everything, the loop then skipped the already-marked ones, and each pass released far fewer
    // than it meant to — a walk to wave 13 held at ~145 wrecks instead of the intended forty.
    const standing = [];
    const wreckRows = entityIndexFresh(state) && Array.isArray(state.entityIndex.wrecks)
      ? state.entityIndex.wrecks : (state.entityList || []);
    for (const entity of wreckRows) {
      if (!entity || entity.alive === false || entity.type !== 'wreck' || !entity.pos) continue;
      if (entity.data?.[SWARM_DEBRIS_TAG]) continue; // Authored conductive cover uses the terrain lifetime.
      // PRI-11c — the Maw's kept offcut holds its lifetime through the round after its fight: it is never
      // counted against the cap while its window runs, and once the window closes it takes
      // the same release deadline every other released wreck does — the ordinary sweep.
      if (entity.data?.[SWARM_MAW_OFFCUT_TAG] === true) {
        if (Number.isInteger(wave) && wave <= swarmMawOffcutKeepThroughWave(entity)) continue;
        if (!(Number.isFinite(entity.data.despawnAt) && entity.data.despawnAt <= deadline)) {
          entity.data.despawnAt = deadline;
        }
        continue;
      }
      if (carried?.has(entity.id) || playerLineOwnsWreck(state, entity)) continue;
      const already = entity.data && Number.isFinite(entity.data.despawnAt)
        && entity.data.despawnAt <= deadline;
      if (already) continue;
      const dx = entity.pos.x - anchor.x;
      const dz = entity.pos.z - anchor.z;
      standing.push({ entity, distSq: dx * dx + dz * dz });
    }
    if (standing.length <= SWARM_WRECK_KEEP) return;
    // Preserve the closest reusable cover first. A surplus hull may still be on screen.
    standing.sort((a, b) => b.distSq - a.distSq);
    const excess = standing.length - SWARM_WRECK_KEEP;
    let released = 0;
    for (let i = 0; i < excess; i++) {
      const entity = standing[i].entity;
      if (!entity.data) entity.data = {};
      entity.data.despawnAtReason = {
        at: deadline, reason: SWARM_WRECK_RELEASE_REASON, previousAt: entity.data.despawnAt,
      };
      entity.data.despawnAt = deadline;
      released++;
    }
    if (released > 0) {
      this._emit('swarmArena:wrecksReleased', {
        released, kept: SWARM_WRECK_KEEP, standing: standing.length,
      });
    }
  },

  /**
   * THE ROOM'S CAPACITY.
   *
   * How many hulls the arena holds is a property of the arena, so this owner sets it — through the
   * shipped `setMax` seam, which exists for exactly this and clamps itself to spawnBudget's own
   * HARD_MAX. Nothing here moves that wall.
   *
   * The default cap of 24 is sized for a sector carrying ambient freight, patrols and mission
   * spawns alongside a fight. A Crucible run has none of those — freight is sealed out — so the
   * same budget can hold a genuine swarm instead of a squad. The previous ceiling is remembered
   * and restored when the run ends, so the campaign gets its own number back untouched.
   */
  _raiseCapacity() {
    const budget = this.helpers && this.helpers.spawnBudget;
    if (!budget || typeof budget.setMax !== 'function' || typeof budget.max !== 'function') return;
    const current = budget.max();
    if (current >= SWARM_SPAWN_CAP) return;
    if (this._priorCap == null) this._priorCap = current;
    budget.setMax(SWARM_SPAWN_CAP);
    this._emit('swarmArena:capacity', { max: budget.max(), restoreTo: this._priorCap });
  },

  _restoreCapacity() {
    const budget = this.helpers && this.helpers.spawnBudget;
    const prior = this._priorCap;
    this._priorCap = null;
    if (prior == null || !budget || typeof budget.setMax !== 'function') return;
    budget.setMax(prior);
  },

  // Give a fight that has left the piles one class-I throw. Use the same live census
  // after planning and during pursuit, including when the room has no vacant slots.
  _supplyFight(run, wave, { roundStart = false, ahead = 0 } = {}) {
    const state = this.state;
    const room = activeFoundryHall(state) || activeSwarmSpaceLevel(state);
    if (!room || !this.helpers?.spawnEntity) return;
    const pilot = state.entities.get(state.playerId)?.pos;
    if (!pilot) return;
    const reach = ATTACHMENT_DEFS.find(def => def.id === 'tether_standard').maxLength - ahead;
    // Zero-g stock belongs to the pockets, including vacancies reserved for a full
    // launch batch. Only the hall has unassigned slots for fresh pebbles.
    const reuse = room.isSpaceLevel || this._ids.length >= SWARM_DEBRIS_MAX;
    let spare = null;
    let sparePocket = null;
    let farthest = 0;
    for (const id of this._ids) {
      const rock = state.entities.get(id);
      if (!rock?.pos || rock.alive === false || rock.collides === false
        || !(rock.physicsBody?.mass > 0 && rock.physicsBody.mass <= 20)) continue;
      const distance = Math.hypot(rock.pos.x - pilot.x, rock.pos.z - pilot.z);
      if (distance <= reach && clearRopePath(room, pilot, rock.pos)) return;
      if (!reuse || distance <= SWARM_VIEW_KEEP_RADIUS || rock.carry || rock.data.craneHeld || rock.data.lessonObject
        || playerLineOwnsWreck(state, rock) || Math.hypot(rock.vel?.x ?? 0, rock.vel?.z ?? 0) >= SWARM_SETTLE_SPEED
        || readRecentImpulseProvenance(rock, state.tick, THROW_CARRY_PROVENANCE_TICKS)?.actorId === state.playerId) continue;
      const pocket = room.isSpaceLevel && spaceDebrisPocketAt(room, rock.pos.x, rock.pos.z, clearanceFootprint(rock));
      // Prefer an aisle or cove over the fixed launch stock.
      const launch = !!pocket?.spots || rock.data.stockpileId === 'gate_court';
      const spareLaunch = !!sparePocket?.spots || spare?.data.stockpileId === 'gate_court';
      if (spare && (launch !== spareLaunch ? launch : distance <= farthest)) continue;
      spare = rock;
      sparePocket = pocket;
      farthest = distance;
    }

    if (reuse && !spare) return;
    const size = 12;
    const radius = reuse ? clearanceFootprint(spare) : asteroidColliderRadius('ast_metallic', size);
    const seat = fightRockSeat(state, room, pilot, radius, roundStart, ahead > 0);
    if (!seat) return;
    if (reuse) {
      // Retain the same entity, wear and stockpile membership. The physics owner
      // consumes noInterp on its next sync, so the old pose cannot snap back.
      if (sparePocket && !sparePocket.spots) spare.data.stockpileId = sparePocket.id;
      spare.pos.x = seat.x;
      spare.pos.z = seat.z;
      if (spare.prevPos) {
        spare.prevPos.x = seat.x;
        spare.prevPos.z = seat.z;
      }
      (spare.flags ??= {}).noInterp = true;
      return;
    }
    const rng = mulberry32(debrisStreamSeed(run.seed, wave));
    const id = this._spawnDebrisRock(seat.x, seat.z, size, rng, state.simTime, { material: 'rock' });
    if (id == null) return;
    this._ids.push(id);
    this._emit('swarmArena:debris', { wave, added: 1, total: this._ids.length, layoutId: 'fight' });
  },

  _topUpHallStockpiles(run, wave, hall, opts = null) {
    const state = this.state;
    if (!state || !this.helpers || typeof this.helpers.spawnEntity !== 'function') return;
    const now = Number.isFinite(state.simTime) ? state.simTime : 0;
    const pilot = playerAnchor(state);
    const forceRestock = Boolean(opts && opts.roundStart) && ROUND_START_RESTOCK_ROUNDS.has(wave);
    const piles = planFoundryRockStockpiles(hall);
    const pileById = new Map(piles.map((p) => [p.id, p]));
    const counts = new Map();
    const nearCounts = new Map();
    const surviving = [];
    for (const entity of queryTypes(state, 'asteroid', _arenaMapScratch, 'map')) {
      if (!liveSwarmDebris(entity)) continue;
      surviving.push(entity.id);
      const id = entity.data && entity.data.stockpileId;
      if (id) {
        counts.set(id, (counts.get(id) || 0) + 1);
        const pile = pileById.get(id);
        if (pile && entity.pos && Math.hypot(entity.pos.x - pile.x, entity.pos.z - pile.z) <= 400) {
          nearCounts.set(id, (nearCounts.get(id) || 0) + 1);
        }
      }
    }
    const loose = surviving.length;
    this._ids = surviving;
    const rng = mulberry32(debrisStreamSeed(
      Number.isInteger(run.seed) ? run.seed : 1,
      Number.isInteger(wave) ? wave : 1,
    ));
    let added = 0;
    for (const pile of piles) {
      const present = forceRestock ? (nearCounts.get(pile.id) || 0) : (counts.get(pile.id) || 0);
      if (present > 0) continue;
      if (!forceRestock && Math.hypot(pilot.x - pile.x, pilot.z - pile.z) <= 600) continue;
      for (const spot of pile.spots) {
        if (loose + added >= SWARM_DEBRIS_MAX) break;
        const typeId = spot.material === 'metal' ? 'ast_metallic' : TYPE_ID;
        const colliderRadius = asteroidColliderRadius(typeId, spot.radius);
        if (!foundryFloorSpot(state, hall, spot.x, spot.z, colliderRadius)) continue;
        if (!swarmPlacementIsClear(state, spot, colliderRadius, { clearance: 24, skipHallPieces: true })) continue;
        const id = this._spawnDebrisRock(spot.x, spot.z, spot.radius, rng, now,
          { stockpileId: pile.id, stockpileIndex: spot.index, material: spot.material });
        if (id == null) continue;
        this._ids.push(id);
        added++;
      }
    }
    if (added > 0) {
      this._emit('swarmArena:debris', {
        wave,
        added,
        total: this._ids.length,
        layoutId: 'foundry_stockpiles',
      });
    }
  },

  _topUp(run, wave, opts = null) {
    const state = this.state;
    const helpers = this.helpers;
    if (!state || !helpers || typeof helpers.spawnEntity !== 'function') return;
    this._syncOpticLattice(run);
    // FOUNDRY-HALL-1: in the Foundry level the loose mass is topped up around the fight like
    // anywhere else, but only on floor the level admits — never behind a wall or partition, on the
    // freight strip or in a door's mouth.
    const hall = activeFoundryHall(state);
    const spaceLevel = activeSwarmSpaceLevel(state);
    const pilot = playerAnchor(state);
    const anchor = spaceLevel ? spaceLevel.at : pilot;
    const openingStock = opts?.roundStart && (this._lastTerrainAnchor !== anchor || wave === SWARM_ENCORE_WAVE);
    if (hall) {
      this._topUpHallStockpiles(run, wave, hall, opts);
      return;
    }
    const accept = hall ? (x, z, r) => foundryFloorSpot(state, hall, x, z, r)
      : spaceLevel ? (x, z, r) => spaceLevel.fieldSpot(x, z, r) : null;
    this._lastTerrainAnchor = anchor;
    const keepSq = SWARM_DEBRIS_KEEP_RADIUS * SWARM_DEBRIS_KEEP_RADIUS;
    const reef = runHasMutator(run, 'reef');
    // Wreck Ballast changes the pocket's live family while keeping its quotas.
    const ballast = runHasMutator(run, 'wreck_ballast');
    // §33 row 485 — the ladder tier (deepest rung the wave band or line rating unlocks) owns the
    // debris room's band and size; authored arena layouts stay the fallback and the reef override.
    const ladderTier = debrisLadderTier(wave, state.rockCore?.ratingT);
    const baseLayout = withShopAprons((reef ? null : swarmArenaDebrisLayout(ladderTier)) || debrisLayoutForArena(run && run.arenaId), run && run.arenaId);
    const layout = accept ? { ...baseLayout, accept } : baseLayout;
    // The fight band follows the room this tier actually builds. The fixed census radius (400)
    // sat inside the wider ladder rooms (outer 391 / 459 / 544): rocks the top-up placed past it
    // were never counted, so the field kept spawning toward the cap. Same 60 WU margin as before.
    const fightRadius = spaceLevel
      ? Math.hypot(spaceLevel.halfX, spaceLevel.halfZ) + 120
      : Math.max(
        SWARM_DEBRIS_FIGHT_RADIUS,
        (Number(layout && layout.outer) || 0) + (SWARM_DEBRIS_FIGHT_RADIUS - SWARM_DEBRIS_OUTER),
      );
    const fightSq = fightRadius * fightRadius;
    const now = Number.isFinite(state.simTime) ? state.simTime : 0;

    // Census: every solid the field must not grow into, and how many of OUR rocks are still in
    // reach. Rocks the fight has left behind are released rather than counted — otherwise a run
    // that drifts across the sector would stop topping up while flying through empty space.
    const nearbySolids = [];
    const occupiedOpeningSlots = [];
    const occupiedPockets = spaceLevel ? new Map() : null;
    let mine = 0;
    let openingPocketCount = 0;
    const surviving = [];
    const index = state.entityIndex;
    const indexed = entityIndexFresh(state);
    const solidLists = indexed
      ? [index.asteroids, index.stations, index.wrecks]
      : [state.entityList || []];
    for (const list of solidLists) {
      if (!list) continue;
      for (const entity of list) {
      if (!entity || entity.alive === false || !entity.pos) continue;
      if (!SOLID_TYPES.has(entity.type)) continue;
      const dx = entity.pos.x - anchor.x;
      const dz = entity.pos.z - anchor.z;
      const distSq = dx * dx + dz * dz;
      const inReach = !spaceLevel && distSq <= keepSq;
      const inFight = distSq <= fightSq;
      const ours = !!(entity.data && entity.data[SWARM_DEBRIS_TAG]);
      const footprint = inReach || (spaceLevel && ours) ? clearanceFootprint(entity) : 0;
      if (inReach) {
        nearbySolids.push({ x: entity.pos.x, z: entity.pos.z, radius: entity.radius || 0,
          footprint });
        // Counted only if it is close enough to be part of the fight — see SWARM_DEBRIS_FIGHT_RADIUS.
        if (ours && inFight) {
          mine++;
          if (entity.data.openingPocket || entity.data.openingLesson) openingPocketCount++;
        }
      }
      if (ours) {
        surviving.push(entity.id);
        if (spaceLevel) {
          const { x, z } = entity.pos;
          const radius = footprint;
          const pocket = spaceDebrisPocketAt(spaceLevel, x, z, radius);
          // A themed rock is the room's family whatever pocket it rests in; the pocket's own
          // material still decides for ballast and unthemed debris.
          if (pocket && spaceLevel.fieldSpot(x, z, radius)
            && (pocket.spots || isThemedArenaRock(entity, run && run.arenaId)
              || environmentMaterialOf(entity) === spaceDebrisMaterial(pocket.material, ballast))) {
            occupiedPockets.set(pocket.id, (occupiedPockets.get(pocket.id) ?? 0) + 1);
          } else if (entity.data.stockpileId) {
            // A cove pebble out in the fight still spends its cove slot. Replacing it
            // would consume one of the fixed launch pocket's reserved seats.
            const id = entity.data.stockpileId;
            occupiedPockets.set(id, (occupiedPockets.get(id) ?? 0) + 1);
          }
        }
        if (Number.isInteger(entity.data.openingTerrainSlot)) {
          occupiedOpeningSlots.push(entity.data.openingTerrainSlot);
        }
        if (!entity.data) continue;
        if (inFight) {
          // Back in the fight after a wobble: cancel the release rather than letting a rock the
          // player has returned to vanish under them.
          entity.data.despawnAt = now + SWARM_DEBRIS_TTL_S;
        } else {
          entity.data.despawnAt = Math.min(
            Number.isFinite(entity.data.despawnAt) ? entity.data.despawnAt : Infinity,
            now + SWARM_DEBRIS_RELEASE_S,
          );
        }
      }
    }
    }
    this._ids = surviving;

    // A zero-g level's cover is its authored resting pockets, not a generated opening court.
    const openingStage = spaceLevel ? null : swarmOpeningTerrainStage({
      arenaId: run.arenaId, wave, lineTier: ladderTier.ratingTierMin,
      altered: reef || ballast || (Array.isArray(run.arenaMutators) && run.arenaMutators.length > 0),
    });
    const target = reef ? REEF_DEBRIS_TARGET
      : Math.min(layout.target, openingStage ? openingStage.count : layout.target)
        + (openingStage ? openingPocketCount : 0);
    // A thrown body still takes a room slot until it retires. Coverage of a
    // pocket and the loose-body cap are separate limits.
    const want = spaceLevel ? spaceDebrisCap(spaceLevel) - surviving.length
      : Math.min(target - mine, SWARM_DEBRIS_MAX - mine, SWARM_DEBRIS_MAX * 2 - surviving.length);
    this._terrainRetry = !spaceLevel && mine < target && want <= 0;
    if (want <= 0) return;

    const rng = mulberry32(debrisStreamSeed(
      Number.isInteger(run.seed) ? run.seed : 1,
      Number.isInteger(wave) ? wave : 1,
    ));
    const spawnedIds = [];
    const placementOptions = { clearance: 24, skipHallPieces: !!hall, useSpaceLevelBoxes: !!spaceLevel };
    const presentMaterials = !spaceLevel && new Set(queryTypes(state, ['asteroid', 'wreck'], _arenaRockScratch, 'list')
      .filter(e => e.alive !== false && e.data?.[SWARM_DEBRIS_TAG]
        && Math.hypot(e.pos.x - anchor.x, e.pos.z - anchor.z) <= fightRadius).map(environmentMaterialOf));
    const families = spaceLevel ? [] : environmentFamiliesFor(run && run.arenaId);
    const missingMaterials = spaceLevel ? [] : families.filter(m => !presentMaterials.has(m));
    // The reef planner spaces by the footprints the live recheck below will measure —
    // which means each spot's own material collider. Hand it the exact material sequence
    // the spawn loop's rotation will stamp, so a spot the plan accepts is one the field
    // accepts (321e6d287a99 moved the recheck onto collider footprints).
    const reefMaterials = reef && !spaceLevel
      ? Array.from({ length: want }, (_, i) => ballast ? 'debris'
          : (missingMaterials[i] || families[i % families.length]))
      : null;
    // First rooms are authored courts, not a random ring. Later waves and all
    // variant arenas retain the existing seeded planner. No random fallback may
    // close the court's flight lane when a native body blocks an authored slot.
    const spots = spaceLevel
      ? planSpaceDebris(spaceLevel, {
        occupied: occupiedPockets, want, rng,
        // A fixed ore seat must also clear the wider metallic member of the room's rock family.
        radiusFor: (size, pocket, material) => asteroidColliderRadius(
          !ballast && (material === 'metal' || (pocket.spots && material === 'rock')) ? 'ast_metallic' : TYPE_ID,
          size),
        canFillPocket: pocket => openingStock || Math.hypot(pilot.x - pocket.x, pilot.z - pocket.z) > 600,
        accept: (spot, radius) => swarmPlacementIsClear(state, spot, radius, placementOptions),
      })
      : openingStage
      ? planSwarmOpeningTerrain({ stage: openingStage, anchor, existing: nearbySolids,
        occupiedSlots: occupiedOpeningSlots, want, layout })
      : reef
      ? planReefLayout({ anchor, existing: nearbySolids, want, rng, materials: reefMaterials, accept })
      : planSwarmDebris({
        anchor,
        existing: nearbySolids,
        want,
        rng,
        layout,
      });
    // Keep at least one class-I choice in each rolled cove. A run of boulders
    // would otherwise leave the fixed launch pile as the room's only light mass.
    if (spaceLevel) {
      for (const pocket of spaceLevel.debrisPockets) {
        if (pocket.spots) continue;
        const batch = spots.filter(spot => spot.pocketId === pocket.id);
        if (batch.length && batch.every(spot => rockSizeClassForRadius(spot.radius) !== 'pebble')) {
          batch[0].radius = 12;
        }
      }
    }
    if (openingStage && spots.length < want) this._terrainRetry = true;
    if (!spaceLevel && !openingStage && spots.length < Math.min(want, missingMaterials.length)) {
      // Tight arena lanes can exhaust their placement search. Their missing toys sit on
      // a safe outer shoulder rather than silently disappearing from this arena's grammar.
      spots.push(...planSwarmDebris({ anchor, existing: nearbySolids.concat(spots),
        want: Math.min(want, missingMaterials.length) - spots.length, rng,
        layout: accept ? { ...DEBRIS_REFILL_SHOULDER, accept } : DEBRIS_REFILL_SHOULDER }));
    }
    let materialIndex = 0;
    for (const spot of spots.slice(0, want)) {
      // An authored slot's material stands only where this arena casts it; otherwise the slot
      // takes the arena's own rotation (the Foundry's court is slag and ore, never ice).
      const slotMaterial = spot.material && families.includes(spot.material) ? spot.material : null;
      const material = spaceLevel ? spaceDebrisMaterial(spot.material, ballast) : ballast
        ? 'debris'
        : slotMaterial || missingMaterials[materialIndex] || families[materialIndex % families.length];
      const typeId = material === 'metal' ? 'ast_metallic' : material === 'crystal' ? 'ast_crystalline' : TYPE_ID;
      const colliderRadius = asteroidColliderRadius(typeId, spot.radius);
      // FOUNDRY-HALL-1: nothing is placed outside the hall's walls, ever.
      if (hall && !foundryFloorSpot(state, hall, spot.x, spot.z, colliderRadius)) continue;
      // Zero-g levels: loose matter only rests where the authored room says it may.
      if (spaceLevel && !spaceLevel.fieldSpot(spot.x, spot.z, colliderRadius)) continue;
      // The old terrain-only census missed hulls crossing the replenishment site.
      // Recheck against the LIVE map (including this batch's accepted rocks) and their native
      // physics footprints. Display radius can be smaller than the calibrated rock collider.
      if (!swarmPlacementIsClear(state, spot, colliderRadius, placementOptions)) {
        this._terrainRetry = true;
        continue;
      }
      materialIndex++;
      const id = this._spawnDebrisRock(spot.x, spot.z, spot.radius, rng, now,
        { ...(reef ? { reefLayoutId: REEF_LAYOUT_ID } : {}), material,
          ...(openingStage ? { openingTerrainSlot: spot.openingTerrainSlot } : {}) });
      if (id != null) spawnedIds.push(id);
    }
    if (spawnedIds.length === 0) return;
    this._ids = this._ids.concat(spawnedIds);
    this._emit('swarmArena:debris', {
      wave,
      added: spawnedIds.length,
      total: this._ids.length,
      layoutId: openingStage ? openingStage.id : reef ? REEF_LAYOUT_ID : layout.id,
    });
  },

  /**
   * SF-067 — the fight deforms the cover it hides behind. Only a tagged debris rock takes wear,
   * only a real hit chips it (a brush under the speed floor is a nudge, not damage), and only
   * once per few ticks so a hull grinding along the face chips rather than dissolves. Wear is
   * mirrored into `miningWear` so the rock visibly darkens/shrinks before it lets go.
   */
  _onDebrisImpact(payload) {
    const state = this.state;
    // Check the receipt and its endpoints before validating the entire run. Most crowd impacts
    // cannot wear the arena's tagged cover.
    const speed = Number(payload && payload.preSolveClosingSpeed);
    const dp = Number(payload && payload.dp);
    if (!(speed >= SWARM_DEBRIS_WEAR_SPEED) || !(dp > 0)) return;
    const ents = state?.entities;
    if (!ents || typeof ents.get !== 'function') return;
    const a = liveSwarmDebris(ents.get(payload.aId));
    const b = liveSwarmDebris(ents.get(payload.bId));
    if (!a && !b) return;
    const run = liveSwarmRun(state);
    // Only a live fight wears cover — paused phases (draft/refit/cleanup/ended) leave it alone.
    if (!run || run.phase !== 'active') return;
    const tick = Number.isFinite(payload.tick)
      ? Math.max(0, Math.trunc(payload.tick))
      : (Number.isFinite(state.tick) ? Math.max(0, Math.trunc(state.tick)) : 0);
    for (const rock of [a, b]) {
      if (!rock) continue;
      const d = rock.data;
      if (['crystal', 'volatile', 'debris'].includes(environmentMaterialOf(rock))) continue;
      // A rock in its tick-gap skips, but the impact's OTHER rock still earns its check.
      if (Number.isFinite(d._debrisWornTick) && tick - d._debrisWornTick < SWARM_DEBRIS_WEAR_TICK_GAP) {
        continue;
      }
      d._debrisWornTick = tick;
      const hullBefore = Math.max(0, Number(rock.hull) || 0);
      const hullMax = Math.max(1, Number(rock.hullMax) || hullBefore || 1);
      const hullAfter = hullBefore - dp / SWARM_DEBRIS_WEAR_DIV;
      const oreBefore = d.oreHP, wearBefore = d.miningWear;
      rock.hull = Math.max(0, hullAfter);
      // oreHP is the field the renderer's fracture-progress reads — keep it paired with hull.
      d.oreHP = Math.max(0, Math.round(hullAfter));
      d.miningWear = Math.min(1, Math.max(0, 1 - hullAfter / hullMax));
      if (hullAfter <= 0 && this._fractureDebris(rock) === false) {
        rock.hull = hullBefore;
        if (oreBefore === undefined) delete d.oreHP; else d.oreHP = oreBefore;
        if (wearBefore === undefined) delete d.miningWear; else d.miningWear = wearBefore;
      }
      return;
    }
  },

  /**
   * A worn-through monolith leaves two smaller rocks where it stood — still solid, still tagged
   * so census and teardown own them exactly like the parent, and `tetherPayload`-legal so the
   * rope can pick one up. A remnant (isChunk) that breaks again just dies; leftovers do not
   * recurse.
   */
  _fractureDebris(rock) {
    const state = this.state;
    const d = (rock && rock.data) || {};
    const rng = state && typeof state.rng === 'function' ? state.rng : null;
    const helpers = this.helpers;
    const ids = [];
    if (!d.isChunk && rng && helpers && typeof helpers.spawnEntity === 'function'
      && rock.pos && Number.isFinite(rock.pos.x) && Number.isFinite(rock.pos.z)) {
      const now = Number.isFinite(state.simTime) ? state.simTime : 0;
      const parentRadius = Math.max(1, Number(rock.radius) || Number(d.size) || 8);
      const parentDensityMult = ROCK_SUBSTANCES[d.substance] ? ROCK_SUBSTANCES[d.substance].densityMult : 1;
      const children = [];
      for (let i = 0; i < SWARM_DEBRIS_REMNANTS; i++) {
        const ang = rng() * Math.PI * 2;
        const radius = Math.max(6, parentRadius * (SWARM_DEBRIS_REMNANT_RATIO + rng() * 0.08));
        const dist = parentRadius * 0.55 + radius;
        const oreHP = Math.max(40, Math.round(parentRadius * 10));
        // Remnant live mass is written for the rope, not the wall: the same class-band law the
        // arena spawner authors, inheriting the parent's substance, so a worn monolith's
        // pebble and boulder chunks are throwables too — not TOO HEAVY cover. The spec `mass`
        // keeps its authored r²·5 intent; the weight rule reads physicsBody.mass.
        const remnantMassT = swarmDebrisLiveMassT(radius, parentDensityMult);
        const remnantData = withBankStone({
          typeId: TYPE_ID,
          tier: 0,
          tierCap: 0,
          oreHP,
          oreHPMax: oreHP,
          yieldU: 2,
          size: radius,
          [SWARM_DEBRIS_TAG]: true,
          terrainAnchor: true,
          terrainAnchorEncounterIds: [],
          // Inherit the parent's clock — a drift-released rock must not leave orphans behind.
          despawnAt: Math.min(
            now + SWARM_DEBRIS_TTL_S,
            Number.isFinite(d.despawnAt) ? d.despawnAt : Infinity,
          ),
          isChunk: true,
          tetherPayload: true,
        });
        // A remnant keeps the parent's substance contract and asks for the family body at
        // its own radius — the same authored geology stamp the spawner writes.
        applyRockSubstance(remnantData, d.substance);
        if (ROCK_SUBSTANCES[d.substance]) {
          // Same surface family the spawner stamped, so the remnant resolves its stock recipe.
          Object.assign(remnantData, environmentSurfaceData(ROCK_SUBSTANCES[d.substance].envMaterial, remnantData));
        }
        const remnantPlaceId = authoredRockPlaceId(d.substance, radius);
        if (remnantPlaceId) {
          remnantData.authoredGeologySkin = true;
          remnantData.placeId = remnantPlaceId;
          remnantData.placeTargetRadius = radius;
        }
        children.push({
          type: 'asteroid',
          pos: {
            x: rock.pos.x + Math.cos(ang) * dist,
            z: rock.pos.z + Math.sin(ang) * dist,
          },
          vel: { x: 0, z: 0 },
          radius,
          physicsBody: remnantMassT != null
            ? { radius: asteroidColliderRadius(TYPE_ID, radius), mass: remnantMassT }
            : { radius: asteroidColliderRadius(TYPE_ID, radius) },
          mass: Math.round(radius * radius * SWARM_DEBRIS_REMNANT_MASS_K),
          angVel: (rng() - 0.5) * 0.3,
          hull: oreHP,
          hullMax: oreHP,
          collides: true,
          data: remnantData,
        });
      }
      const positions = fractureBirthPositions(state, this.registry?.get?.('physics')?._sg02, rock, children);
      if (!positions) return false;
      // The pieces keep the rock's flight and burst apart, and a rock the pilot threw is still thrown.
      const burst = rockBurst(positions, rock.pos);
      const vx = Number(rock.vel?.x) || 0, vz = Number(rock.vel?.z) || 0;
      for (let i = 0; i < children.length; i++) {
        const spawned = helpers.spawnEntity({ ...children[i], pos: positions[i],
          vel: { x: vx + burst[i].x, z: vz + burst[i].z } });
        if (spawned?.data) inheritFractureCredit(state, rock, [spawned]);
        const id = spawned && typeof spawned === 'object' ? spawned.id : spawned;
        if (id != null) {
          ids.push(id);
          this._ids.push(id);
          this._emit('asteroid:chunked', {
            parentId: rock.id,
            chunkId: id,
            minerId: null,
            massU: 0,
            bulkCore: false,
            commodityId: null,
            count: SWARM_DEBRIS_REMNANTS,
            pos: { x: Number(rock.pos?.x) || 0, z: Number(rock.pos?.z) || 0 },
          });
        }
      }
    }
    d.miningWear = 1;
    rock.alive = false;
    this._emit('swarmArena:debrisFractured', {
      id: rock.id,
      remnantIds: ids,
      tick: Number.isFinite(state && state.tick) ? state.tick : null,
    });
    this._emit('asteroid:destroyed', {
      id: rock.id,
      typeId: TYPE_ID,
      pos: rock.pos ? { x: rock.pos.x, z: rock.pos.z } : null,
    });
    return true;
  },

  /**
   * One debris monolith: same spec everywhere the system makes cover — the ambient field top-up,
   * the mass-gap wall, and (by tag, not by shape) SF-067 wear and fracture. Returns the id.
   */
  _spawnDebrisRock(x, z, size, rng, now, extraData, { requireClear = false } = {}) {
    const helpers = this.helpers;
    if (!helpers || typeof helpers.spawnEntity !== 'function') return null;
    const oreHP = Math.round(360 + size * 14);
    // Same crystal hold-out as environmentFamiliesFor above: a caller that still hands the
    // family to a debris rock — an opening station, a reef recipe, a mutator — gets ordinary
    // rock instead, so no Swarm debris body can mint the placeholder substance, typeId or skin.
    // Delete with that filter when the crystal asset is real.
    const material = extraData?.material === 'crystal' ? 'rock' : extraData?.material || 'rock';
    // FOUNDRY-HALL-1: the Foundry's loose mass rests just over its floor (24 WU under the play
    // plane), so no body there is cast bigger than the floor allows (FOUNDRY_MASS_BODIES).
    if (activeFoundryHall(this.state)) size = Math.min(size, FOUNDRY_MASS_MAX_RADIUS);
    const arenaId = this.state && this.state.run ? this.state.run.arenaId : null;
    // fh2-look-world-arena-rock-themes — the room's own rock family. Wreck ballast stays dead
    // hull scrap. Every other loose body picks a themed body of its spawned size class and
    // takes that body's substance, place skin and collider family. The room's whole row is
    // read here: a space room's pocket planner can mint a boulder at wave 1 even while the
    // debris tier caps at a pebble.
    const sizeClass = rockSizeClassForRadius(size);
    const themedIds = material === 'debris' ? [] : rockBodyIdsFor(arenaId, null);
    // One draw stands in for the old substance pick on every branch, so the seeded stream
    // does not shift. The same roll picks the themed family, or the fallback substance when
    // a size class has no themed body.
    const themedRoll = themedIds.length ? (rng ? rng() : 0) : null;
    // A requested material is cast in a body of its own family whenever the room has one.
    // The theme row is the room's look, not a second material authority: a metal slot that
    // rolled any themed body would silently delete the metal opportunity (the Foundry's
    // opener lost its metal this way). A family with no body of this size class keeps the
    // room's ordinary look, never an unthemed body.
    const familyIds = themedIds.filter((id) => themedBodyFamily(id) === material);
    const themedBody = themedRoll == null ? null
      : themedRockBodyFor(familyIds, sizeClass, themedRoll)
        || themedRockBodyFor(themedIds, sizeClass, themedRoll);
    // Row 495: the debris field wears the hand-made rock family. The rolled env material
    // picks the matching substance (slag rides the everyday-rock slot; wreck-material slots
    // stay dead hulls) and the stamped substance answers density, restitution and break
    // behaviour while the place skin makes the body itself authored, not displaced noise.
    const substance = themedBody ? themedBody.substance
      : material === 'debris' ? null
      : arenaDebrisSubstance(arenaId, material, themedRoll == null ? rng : () => themedRoll);
    const typeId = themedBody ? colliderTypeForRockSubstance(themedBody.substance)
      : material === 'metal' ? 'ast_metallic' : TYPE_ID;
    const angVel = (rng() - 0.5) * 0.12;
    const pos = { x, z };
    const colliderRadius = asteroidColliderRadius(typeId, size);
    // An occupied growth site stays open for this ring. Roll its appearance first so that
    // rejecting one site does not reroll later nubs or shift the seeded sac berths.
    if (requireClear && !swarmPlacementIsClear(this.state, pos, Math.max(size, colliderRadius))) return null;
    const placeId = themedBody ? `place_${themedBody.id}`
      : substance ? debrisRockPlaceId(substance, sizeClass) : null;
    // What a rock does matches what it looks like: a themed body stamps its surface (reflectivity,
    // conductivity, optics, tint, volatile and cryo reserves) from its OWN family, never from the
    // rolled slot. The wreck-vs-asteroid decision below stays on the rolled material.
    // Keyed on the stamped substance (themed or fallback) so the surface family always matches
    // the substance's prepared render stock.
    const bodyFamily = substance && ROCK_SUBSTANCES[substance]
      ? ROCK_SUBSTANCES[substance].envMaterial : material;
    const data = environmentSurfaceData(bodyFamily, {
      typeId,
      tier: 0,
      tierCap: 0,
      oreHP,
      oreHPMax: oreHP,
      yieldU: Math.round(6 + size * 0.4),
      size,
      // Both marks on purpose: ours for census and teardown, terrainAnchor so the massline's
      // existing anchor logic treats these exactly like the rocks it already knows.
      // THROW-02/doc 12: the room's cover is ammunition — every debris rock arms the throw
      // (wreck ballast included); the line-class weight rule still says TOO HEAVY.
      [SWARM_DEBRIS_TAG]: true,
      terrainAnchor: true,
      terrainAnchorEncounterIds: [],
      despawnAt: now + SWARM_DEBRIS_TTL_S,
      ...(placeId ? { authoredGeologySkin: true, placeId, placeTargetRadius: size } : {}),
      ...(extraData || {}),
    });
    // applyRockSubstance owns the substance stamp — restitution, break speed, impact VFX and
    // the density that scales the thrown mass come through it, exactly like field rocks.
    const densityMult = substance ? applyRockSubstance(data, substance) : 1;
    // ROCK-01: the weight rule reads physicsBody.mass, which physics would otherwise derive
    // from collider volume and land every rock over class I. Pebbles and boulders author the
    // number on both fields — pebble = class-I ammunition, boulder = class-II — with the
    // substance's density keeping the in-band order (wreck ballast takes the floor).
    // A monolith keeps the derived density law: cover, not ammunition.
    const liveMassT = swarmDebrisLiveMassT(size, substance ? densityMult : SUBSTANCE_DENSITY_MIN);
    const spawned = helpers.spawnEntity({
      type: material === 'debris' ? 'wreck' : 'asteroid',
      pos,
      vel: { x: 0, z: 0 },
      radius: size,
      physicsBody: liveMassT != null ? { radius: colliderRadius, mass: liveMassT } : { radius: colliderRadius },
      mass: liveMassT != null ? liveMassT : Math.round(size * size * 40 * densityMult),
      angVel,
      hull: oreHP,
      hullMax: oreHP,
      collides: true,
      data: withBankStone(data),
    });
    // R11 item 1: born at rest — zero linear velocity (kept by the spec above) and the
    // dormant sleep stamp, so the cover does not integrate until something touches it.
    // Wreck-material debris is the same loose rock — ballast included.
    if (spawned && typeof spawned === 'object' && (spawned.type === 'asteroid' || spawned.type === 'wreck')) {
      markFieldRockAtRest(spawned, { simTime: now });
    }
    return spawned && typeof spawned === 'object' ? spawned.id : spawned;
  },

  /**
   * SF-062 — the mass-gap wall. A chord of monoliths stands on one bearing from the fight's
   * anchor with exactly the plan's two slots left open, so the room has a corridor and two
   * navigable paths around it. The rocks are ordinary debris: they wear, fracture, and sling
   * exactly like the field the top-up owns. Installs once per planned wave.
   */
  _installMassGapWall(massGap, wave) {
    if (activeSwarmSpaceLevel(this.state)) return;
    if (!massGap || this._wallWave === wave) return;
    const state = this.state;
    if (!state || !Number.isFinite(massGap.distance) || !Number.isInteger(massGap.rocks)) return;
    const hall = activeFoundryHall(state);
    const anchor = playerAnchor(state);
    const bearing = gateBearing(massGap.gate);
    // The chord runs perpendicular to its gate bearing, centered on the wall line.
    const perp = { x: -bearing.z, z: bearing.x };
    const size = Number.isFinite(massGap.rockRadius) ? massGap.rockRadius : 26;
    const spacing = size * 2.4;
    const slotX = (i) => anchor.x + bearing.x * massGap.distance + perp.x * ((i - (massGap.rocks - 1) / 2) * spacing);
    const slotZ = (i) => anchor.z + bearing.z * massGap.distance + perp.z * ((i - (massGap.rocks - 1) / 2) * spacing);
    // A slot reads blocked when an ambient rock already fills its corridor — the field debris
    // skips this machinery, so the wall has to check the room it is landing in. Snapshot the
    // blockers once: a wall rock must never read its own chordmates as ambient geometry.
    const blockers = [];
    const blockersDomain = entityIndexFresh(state) && Array.isArray(state.entityIndex.asteroids)
      ? state.entityIndex.asteroids : (state.entityList || []);
    for (const e of blockersDomain) {
      if (!e || e.alive === false || e.type !== 'asteroid' || !e.pos) continue;
      blockers.push({ x: e.pos.x, z: e.pos.z, r: Number.isFinite(e.radius) ? e.radius : 0 });
    }
    const occupied = (i) => {
      const sx = slotX(i), sz = slotZ(i);
      for (const b of blockers) {
        // The rock's disc overlapping this slot's own footprint is what makes it blocked —
        // one slot over is the corridor's neighbor, not the corridor.
        const r = b.r + size;
        const dx = b.x - sx, dz = b.z - sz;
        if (dx * dx + dz * dz < r * r) return true;
      }
      return false;
    };
    // A planned gap must be genuinely navigable: when ambient geometry already fills it, the
    // gap shifts to the nearest open slot on the same side of the chord rather than promising
    // a corridor that is not there.
    const planned = Array.isArray(massGap.gapSlots) ? massGap.gapSlots : [];
    const gaps = new Set();
    for (const g of planned) {
      if (!Number.isInteger(g) || !occupied(g)) {
        if (Number.isInteger(g)) gaps.add(g);
        continue;
      }
      const lo = g < 4 ? 1 : 5, hi = g < 4 ? 3 : 7;
      let best = null;
      for (let d = 1; d <= hi - lo; d++) {
        for (const i of [g - d, g + d]) {
          if (i < lo || i > hi || gaps.has(i) || planned.includes(i) || occupied(i)) continue;
          best = i;
          break;
        }
        if (best != null) break;
      }
      gaps.add(best == null ? g : best);
    }
    const rng = mulberry32(debrisStreamSeed(
      Number.isInteger(state.run && state.run.seed) ? state.run.seed : 1,
      Number.isInteger(wave) ? wave : 1,
    ) ^ 0x5f062);
    const now = Number.isFinite(state.simTime) ? state.simTime : 0;
    const ids = [];
    for (let i = 0; i < massGap.rocks; i++) {
      if (gaps.has(i)) continue;
      if (hall && !foundryFloorSpot(state, hall, slotX(i), slotZ(i), size)) continue;
      // An ambient rock sharing a wall slot is fine — it merges into the chord and the solver
      // separates any overlap. Only the two gap slots carry the navigability contract.
      const id = this._spawnDebrisRock(slotX(i), slotZ(i), size, rng, now);
      if (id != null) ids.push(id);
    }
    if (ids.length === 0) return;
    this._wallWave = wave;
    this._ids = this._ids.concat(ids);
    // The banner announced the shape at wave start; the drop itself gets its own beat so the
    // room changing underfoot is a felt event, not a silent edit.
    this._emit('toast', { text: 'The wall is closing — mind the gaps.', kind: 'warn', ttl: 3.5 });
    this._emit('swarmArena:massGapWall', {
      wave,
      gate: massGap.gate,
      rocks: ids.length,
      gaps: [...gaps],
      ids: ids.slice(),
    });
  },

  _fieldsSystem() {
    return this.registry && typeof this.registry.get === 'function'
      ? this.registry.get('fields')
      : null;
  },

  _installOpeningLesson(lesson) {
    if (activeSwarmSpaceLevel(this.state)) return;
    if (!lesson) return;
    const anchor = playerAnchor(this.state);
    const rock = lesson.rock || {};
    const radius = Number.isFinite(rock.radius) ? rock.radius : 6;
    const helpers = this.helpers;
    const existingRock = this._lessonRockId != null && this.state && this.state.entities
      && typeof this.state.entities.get === 'function'
      ? this.state.entities.get(this._lessonRockId)
      : null;
    const rockLive = !!(existingRock && existingRock.alive !== false);
    if (!rockLive && helpers && typeof helpers.spawnEntity === 'function') {
      const size = radius;
      const oreHP = Math.round(360 + size * 14);
      const lessonRng = mulberry32(debrisStreamSeed(
        Number.isInteger(this.state?.run?.seed) ? this.state.run.seed : 1,
        1,
      ) ^ 0x1e55);
      const lessonSubstance = pickDebrisSubstance('rock', lessonRng);
      const lessonData = environmentSurfaceData(
        ROCK_SUBSTANCES[lessonSubstance] ? ROCK_SUBSTANCES[lessonSubstance].envMaterial : 'rock', {
        typeId: TYPE_ID,
        tier: 0,
        tierCap: 0,
        oreHP,
        oreHPMax: oreHP,
        yieldU: Math.round(6 + size * 0.4),
        size,
        [SWARM_DEBRIS_TAG]: true,
        terrainAnchor: true,
        terrainAnchorEncounterIds: [],
        openingLesson: true,
        // defaultDynamic only promotes asteroids that carry this flag, so the rope can throw it.
        tetherPayload: true,
        // THROW-02: the taught rock is ammunition like every other loose arena rock.
      });
      // The taught rock wears the same authored family body the debris spawner stamps —
      // its own substance at its own radius, admitted through the same queue. The mass
      // keeps the pre-substance density contract: THROW-02 needs class-I ammunition, not
      // the heavier live mass slag's density would author.
      applyRockSubstance(lessonData, lessonSubstance);
      const lessonPlaceId = authoredRockPlaceId(lessonSubstance, size);
      if (lessonPlaceId) {
        lessonData.authoredGeologySkin = true;
        lessonData.placeId = lessonPlaceId;
        lessonData.placeTargetRadius = size;
      }
      // Light enough to be the body that moves — the taught rock is class-I ammunition
      // like every other loose pebble. Debris-derived mass would make an immovable wall.
      const lessonMassT = swarmDebrisLiveMassT(size, 1);
      const spawned = helpers.spawnEntity({
        type: 'asteroid',
        pos: {
          x: anchor.x + (Number.isFinite(rock.x) ? rock.x : 78),
          z: anchor.z + (Number.isFinite(rock.z) ? rock.z : 16),
        },
        vel: { x: 0, z: 0 },
        radius: size,
        physicsBody: lessonMassT != null
          ? { radius: asteroidColliderRadius(TYPE_ID, size), mass: lessonMassT }
          : { radius: asteroidColliderRadius(TYPE_ID, size) },
        mass: lessonMassT != null ? lessonMassT : 220,
        angVel: 0,
        hull: oreHP,
        hullMax: oreHP,
        collides: true,
        data: withBankStone(lessonData),
      });
      markFieldRockAtRest(spawned, { simTime: this.state && this.state.simTime });
      const id = spawned && typeof spawned === 'object' ? spawned.id : spawned;
      if (id != null) {
        this._lessonRockId = id;
        this._ids = this._ids.concat(id);
      }
    }
  },

  _plantOpeningLessonWell(lesson) {
    if (activeSwarmSpaceLevel(this.state)) return;
    if (!lesson) return;
    const anchor = playerAnchor(this.state);
    const well = lesson.well || {};
    const system = this._fieldsSystem();
    if (system && typeof system.registerEnvironmental === 'function'
      && !(this._wellIds || []).includes('swarm-opening-lesson-well')) {
      const id = 'swarm-opening-lesson-well';
      const createdAt = this.state && Number.isFinite(this.state.simTime) ? this.state.simTime : 0;
      const wellRadius = Number.isFinite(well.radius) ? well.radius : 96;
      const offset = { x: Number.isFinite(well.x) ? well.x : -24,
        z: Number.isFinite(well.z) ? well.z : 108 };
      const center = quietWellCenter(this.state, anchor, offset, wellRadius);
      if (!center) return;
      const record = system.registerEnvironmental({
        id,
        kind: 'well',
        center,
        radius: wellRadius,
        // Planted asleep: an awake well drags whatever furniture lands near it into motion before
        // the pilot has touched a key. It wakes with the pack, at the lesson release.
        strength: 0,
        falloff: Number.isFinite(well.falloff) ? well.falloff : 1.35,
        createdAt,
      });
      if (record != null) {
        this._wellIds = this._wellIds.concat(id);
        this._lessonWellStrength = Number.isFinite(well.strength) ? well.strength : 90;
        this._lessonWellPlacement = { center, radius: wellRadius };
      }
    }
  },

  _wakeLessonWell() {
    const strength = this._lessonWellStrength;
    this._lessonWellStrength = null;
    if (!Number.isFinite(strength)) return;
    const system = this._fieldsSystem();
    const placement = this._lessonWellPlacement;
    this._lessonWellPlacement = null;
    if (!placement) return;
    // Revalidate on activation: the furniture can have moved since the sleeping well was planted.
    const order = this.state?.entities && typeof this.state.entities.values === 'function' ? 'map' : 'list';
    const bodies = queryTypes(this.state, ARENA_SOLID_TYPES, _arenaTypeScratch, order);
    for (const entity of bodies) {
      if (entity && WELL_SOLID_TYPES.has(entity.type)
        && sweptDiscsOverlap(placement.center, placement.radius, entity, { clearance: 8 })) return;
    }
    if (system && typeof system.updateExternal === 'function') {
      system.updateExternal('swarm-opening-lesson-well', { strength });
    }
  },

  _installSlalomWells(run) {
    this._releaseWells();
    if (activeSwarmSpaceLevel(this.state)) return;
    if (!runHasMutator(run, 'gravity_slalom')) return;
    const system = this._fieldsSystem();
    if (!system || typeof system.registerEnvironmental !== 'function') return;
    const createdAt = this.state && Number.isFinite(this.state.simTime) ? this.state.simTime : 0;
    const wells = planGravitySlalomWells({ anchor: playerAnchor(this.state) });
    const ids = [];
    for (const spec of wells) {
      const record = system.registerEnvironmental({ ...spec, createdAt });
      if (record === null || record === undefined) continue;
      ids.push(spec.id);
    }
    this._wellIds = ids;
    if (ids.length > 0) {
      this._emit('swarmArena:slalom', { wellCount: ids.length, wellIds: ids.slice() });
    }
  },

  _releaseWells() {
    this._lessonWellPlacement = null;
    this._lessonWellStrength = null;
    const ids = this._wellIds || [];
    this._wellIds = [];
    if (ids.length === 0) return;
    const system = this._fieldsSystem();
    if (!system || typeof system.unregisterExternal !== 'function') return;
    for (const id of ids) system.unregisterExternal(id);
  },

  /** Hand the field back to the engine's ordinary despawn sweep. Never deletes entities directly. */
  /**
   * One lattice per fight, player-relative. It stays put while the player is still in it.
   * After the fight drifts past SWARM_OPTIC_RESTAMP, the old stamp is released and a new
   * one is built on the same recipe so the room follows without stretching the grid.
   */
  _syncOpticLattice(run) {
    const state = this.state;
    const helpers = this.helpers;
    if (!state || !helpers || typeof helpers.spawnEntity !== 'function') return;
    // FOUNDRY-HALL-1: in the hall the fuse is a machine bolted to the floor at its authored seat
    // from the start pocket (south of the pilot's start, across the furnace hearth) — stamped
    // once and never restamped around a moving fight.
    const hall = activeFoundryHall(state);
    const space = activeSwarmSpaceLevel(state);
    const anchor = space ? { x: space.at.x, z: space.at.z }
      : hall ? { x: hall.start.x, z: hall.start.z } : playerAnchor(state);
    const ids = this._opticIds || [];
    if ((hall || space) && ids.length) return;
    if (ids.length && this._opticAnchor) {
      const drifted = Math.hypot(anchor.x - this._opticAnchor.x, anchor.z - this._opticAnchor.z);
      if (drifted < SWARM_OPTIC_RESTAMP) return;
    } else if (ids.length) {
      return;
    }
    const authored = compileSwarmOptic(run && run.arenaId);
    if (!authored || !authored.bodies || !authored.bodies.length) return;
    const bodies = separateOpticLatticeBodies(authored.bodies);
    if (!bodies) return;
    // Keep the compiler's authored recipe immutable. One cloned, safely spaced geometry drives
    // both origin admission and body placement below.
    const layout = bodies === authored.bodies ? authored : { ...authored, bodies };
    const origin = opticLatticeOrigin(state, layout, anchor, this.registry?.get?.('physics')?._sg02, ids.length === 0);
    if (!origin) return; // Keep the prior coherent stamp and retry when the fight leaves room.
    const spawned = [];
    for (let i = 0; i < layout.bodies.length; i++) {
      const body = layout.bodies[i];
      const ent = helpers.spawnEntity({
        type: 'asteroid',
        pos: {
          x: origin.x + body.x,
          z: origin.z + body.z,
        },
        vel: { x: 0, z: 0 },
        radius: body.radius,
        physicsBody: { radius: body.radius },
        mass: 200 + body.radius * 40,
        angVel: 0,
        hull: 1e6,
        hullMax: 1e6,
        collides: true,
        data: {
          typeId: body.typeId,
          tint: body.tint,
          opticMaterial: body.material,
          opticStructureId: layout.id,
          opticCell: `${body.ix},${body.iz}`,
          surfaceMaterial: body.surfaceMaterial,
          size: body.radius,
          [SWARM_OPTIC_TAG]: true,
        },
      });
      if (ent && ent.id != null) {
        markFieldRockAtRest(ent, { simTime: state.simTime });
        spawned.push(ent.id);
      }
    }
    if (spawned.length !== layout.bodies.length) {
      // A refused birth cannot publish half a fuse or retire the still-coherent old stamp.
      for (const id of spawned) {
        const entity = state.entities?.get?.(id);
        if (entity?.data?.[SWARM_OPTIC_TAG] && entity.data.opticStructureId === layout.id) entity.alive = false;
      }
      return;
    }
    this._releaseOpticIds();
    this._opticIds = spawned;
    this._opticAnchor = origin;
    if (spawned.length) {
      this._emit('swarmArena:optic', { arenaId: run.arenaId, id: layout.id, count: spawned.length, origin: { ...origin } });
    }
  },

  _releaseOpticIds() {
    const state = this.state;
    const ids = this._opticIds || [];
    this._opticIds = [];
    this._opticAnchor = null;
    if (!state || !state.entities || typeof state.entities.get !== 'function') return;
    const now = Number.isFinite(state.simTime) ? state.simTime : 0;
    for (let i = 0; i < ids.length; i++) {
      const entity = state.entities.get(ids[i]);
      if (!entity || !entity.data) continue;
      entity.data.despawnAt = Math.min(
        Number.isFinite(entity.data.despawnAt) ? entity.data.despawnAt : Infinity,
        now + SWARM_DEBRIS_RELEASE_S,
      );
    }
  },

  /**
   * The room-law receipt doubles as this voice's seam. The wave opener names the bodies and the
   * objective; it never names the space — so a new phase installs its authored `note` verbatim,
   * once per distinct room. A re-plan of the same phase is not a change and stays quiet, and an
   * inert room has nothing to say at all. Mid-wave machinery is read back in update() off the
   * receipt's own installedAtSim + toySpecs.
   */
  _onLawInstalled(payload) {
    const run = liveSwarmRun(this.state);
    if (!run || !payload || typeof payload !== 'object') return;
    const phase = typeof payload.arenaPhase === 'string' ? payload.arenaPhase : '';
    const note = typeof payload.note === 'string' ? payload.note : '';
    const wave = Number.isInteger(payload.wave) ? payload.wave
      : (Number.isInteger(run.wave) ? run.wave : 0);
    const at = Number.isFinite(payload.installedAtSim) ? payload.installedAtSim
      : (Number.isFinite(this.state && this.state.simTime) ? this.state.simTime : 0);
    const sources = [];
    const toys = Array.isArray(payload.toySpecs) ? payload.toySpecs : [];
    for (const toy of toys) {
      if (!toy || (toy.kind !== 'shutter' && toy.kind !== 'crusher')) continue;
      sources.push({ key: `${toy.kind}:${toy.id != null ? toy.id : sources.length}`, kind: toy.kind, toy });
    }
    const law = { wave, arenaId: payload.arenaId || null, phase, note, at, sources, last: new Map(), told: new Set() };
    this._law = law;
    // The baseline is the phase each source holds at install: the install line already named
    // the room, so the first tick never re-announces the state the room opened in.
    for (const src of sources) law.last.set(src.key, lawPhaseOf(src, 0));
    // survivalAnnounce already speaks the cryo note verbatim when it names north/south — that
    // compass line IS this announce there; emitting again would be two voices on one fact.
    const compassSpoken = payload.arenaId === CRYO_ARENA_ID && /\b(north|south)\b/.test(note);
    const signature = `${law.arenaId}:${phase}:${note}`;
    if (note && note !== LAW_NOTE_INERT && !compassSpoken && this._lawAnnounced !== signature) {
      this._lawAnnounced = signature;
      this._emit('swarmArena:lawPhase', { verb: 'install', wave, arenaId: law.arenaId, phase, note });
      this._emit('alert', { key: `swarm-law-room-w${wave}`, sev: 'info', text: note, ttl: 5 });
    }
  },

  /**
   * Mid-wave law flips. The room owner drives its machinery on pure clocks keyed to the
   * install's simTime — recompute the same clocks and name each state ONCE per wave, so the
   * room's surge is a named event the first time it happens, not a metronome line forever.
   */
  _lawPhaseTick(state) {
    const law = this._law;
    if (!law || law.sources.length === 0) return;
    if (Number.isInteger(state && state.run && state.run.wave) && state.run.wave !== law.wave) {
      this._law = null;
      return;
    }
    const now = Number.isFinite(state && state.simTime) ? state.simTime : 0;
    const elapsed = now - law.at;
    if (!Number.isFinite(elapsed) || elapsed < 0) return;
    for (const src of law.sources) {
      const phase = lawPhaseOf(src, elapsed);
      if (!phase || law.last.get(src.key) === phase) continue;
      law.last.set(src.key, phase);
      const toldKey = `${src.kind}:${phase}`;
      if (law.told.has(toldKey)) continue;
      law.told.add(toldKey);
      const line = LAW_PHASE_VOICE[src.kind] && LAW_PHASE_VOICE[src.kind][phase];
      if (!line) continue;
      this._emit('swarmArena:lawPhase', {
        verb: 'phase', wave: law.wave, arenaId: law.arenaId, phase, source: src.kind,
      });
      this._emit('alert', {
        key: `swarm-law-w${law.wave}-${toldKey}`,
        sev: phase === 'calm' ? 'info' : 'warn',
        text: line,
        ttl: 4,
      });
    }
  },

  _release(reason) {
    this._lessonRockId = null;
    this._wallWave = 0;
    this._restoreCapacity();
    this._releaseWells();
    this._releaseOpticIds();
    const state = this.state;
    const ids = this._ids || [];
    this._ids = [];
    if (!state || !state.entities || typeof state.entities.get !== 'function' || ids.length === 0) {
      return;
    }
    const now = Number.isFinite(state.simTime) ? state.simTime : 0;
    let released = 0;
    for (const id of ids) {
      const entity = state.entities.get(id);
      if (!entity || !entity.data) continue;
      entity.data.despawnAt = Math.min(
        Number.isFinite(entity.data.despawnAt) ? entity.data.despawnAt : Infinity,
        now + SWARM_DEBRIS_RELEASE_S,
      );
      released++;
    }
    if (released > 0) this._emit('swarmArena:released', { reason, released });
  },

  _emit(event, payload) {
    if (this.bus && typeof this.bus.emit === 'function') this.bus.emit(event, payload);
  },
};
