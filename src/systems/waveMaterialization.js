// Survival wave materialization (PQ-133 / CRU-012).
//
// One seam that turns a PURE plan batch into live hostiles. It is the only place a Survival wave
// creates entities, and it always goes through the two canonical owners:
//   1. ctx.helpers.spawnBudget  — the single live-ship-cap authority (DEFAULT_MAX 24 / HARD_MAX 40).
//      Never setMax, never bypass, never spawn more than the granted count.
//   2. makeEnemySpawnSpec       — the canonical hostile spec builder in src/systems/combat.js.
//      Only live ENEMY_TYPES ids reach it; there is no Survival-only enemy construction path.
//
// Pure except for the two calls above plus helpers.spawnEntity. No bus, no state.run write, no DOM.
// Returns an explicit receipt so the caller can tell "admitted" from "the room was full" without
// counting entities.

import { mulberry32 } from '../core/rng.js';
import { queryTypes } from '../core/entityQuery.js';
import { findSwarmArrival } from './swarmSafety.js';
import { activeFoundryHall } from './foundryHallRuntime.js';
import { foundryStageArrival } from './foundryStageArrival.js';
import { prepareFoundryPressApproach, startFoundryPressApproach } from './foundryGate.js';
import { activeSwarmSpaceLevel } from './swarmSpaceLevelRuntime.js';
import { findClearSpawnPoint } from './spawnClearance.js';
import { makeEnemySpawnSpec } from './enemySpawnSpec.js';
import { stampCapitalHullStats } from '../missions/capitalBossSpawn.js';
import { requireCapitalBossEncounter } from '../data/encounters/capital-boss.js';
import { stampBoss } from './capitalBossRecord.js';
import { swarmDoctrineStamp, SWARM_MIN_ARRIVAL_WU } from '../data/swarmMode.js';
import { swarmCharacterFor, swarmCharacterStamp } from '../data/swarmCharacter.js';
import { swarmFeel, SWARM_FEEL_STAMP } from '../data/swarmFeelProfile.js';
import { swarmFortifyCorridorForGate } from '../data/swarmFortify.js';
import { contextualAttachmentWorlds } from './attachmentWorlds.js';
import { GATE_BEARINGS, gateBearing } from '../data/swarmArenaLayout.js';
import { isMasslineObstructed } from '../world/asteroidField.js';
import { LAGRANGE_BOSS_ROLE } from './lagrangeCrucible.js';
import { CRYO_BOSS_ROLE } from './cryoDriftArena.js';

export { GATE_BEARINGS, gateBearing } from '../data/swarmArenaLayout.js';

/** Ring radius for a gate. C1 engagement scale: enemies arrive inside the frame envelope. */
export const SURVIVAL_SPAWN_DISTANCE = 260;

/** Marker written onto every hostile this module creates. Reward owners branch on it. */
export const SURVIVAL_COHORT_TAG = 'survival';

// Half of one 45-degree gate sector, so bodies from one gate spread but never wander into the next.
const GATE_SPREAD_RAD = Math.PI / 8;
const RADIUS_JITTER = 0.18;
// SWARM-03: clumps, not streams. A Swarm batch lands as ONE throw-shaped group — bodies
// inside SWARM_CLUMP_RADIUS_WU of the pack centre — so a single impulse charge (blast
// radius ~105 wu) or one swung body can honestly take three. The gate bearing still
// decides WHICH side the pack arrives on, and depth jitter keeps the approach read;
// only the fan inside the batch is gone. Adventure/Crucible waves keep the sector fan.
export const SWARM_CLUMP_RADIUS_WU = 44;
const SWARM_CLUMP_DEPTH_JITTER = 0.10;

/** Deterministic per-batch stream. Same run seed + wave + package + batch => same placement. */
export function batchStreamSeed(seed, wave, packageIndex, batchIndex) {
  const label = `survival-wave-batch-v1|w${wave}|p${packageIndex}|b${batchIndex}`;
  let h = (seed >>> 0) ^ 0x9e3779b9;
  for (let i = 0; i < label.length; i++) {
    h = Math.imul(h ^ label.charCodeAt(i), 0x01000193);
  }
  return (h >>> 0) || 1;
}

/**
 * Enemy level for a wave. Always 1: §33 forbids HP inflation as the difficulty lever, and
 * FB-026 moved the arc's curve into composeArcWave package counts, bearings and batch gaps
 * (survivalActs.js). A level here would multiply hull/armor/shield/damage through
 * scaleCombatant — the exact knob the arc is not allowed to have.
 */
export function levelForWave(wave) {
  void wave;
  return 1;
}

function emptyReceipt(requested) {
  return { requested, granted: 0, admitted: 0, spawnedIds: [], rejected: requested };
}

function playerAnchor(ctx) {
  const state = ctx && ctx.state;
  const player = state && state.entities && state.playerId != null && typeof state.entities.get === 'function'
    ? state.entities.get(state.playerId)
    : null;
  const x = player && player.pos && Number.isFinite(player.pos.x) ? player.pos.x : 0;
  const z = player && player.pos && Number.isFinite(player.pos.z) ? player.pos.z : 0;
  return { x, z };
}

function spawnIdOf(spawned) {
  if (spawned == null) return null;
  if (typeof spawned === 'object') return spawned.id != null ? spawned.id : null;
  return spawned;
}

// PQ-133.08: a law arena's boss wave fields a ROLE over the shared dreadnought hull — the
// arena module's `bossRole` is the contract (`hullId` + `role` identify the package exactly;
// neither alone does — `elite` chaff exists and the hull is arena-agnostic). The dressing kind
// rides on `data.bossDressing` so the render layer can hang its machinery without the shared
// enemy def gaining arena logic. Presentation-only; the boss fights identically without it.
const LAW_ARENA_BOSS_ROLES = Object.freeze({
  [LAGRANGE_BOSS_ROLE.law]: LAGRANGE_BOSS_ROLE,
  [CRYO_BOSS_ROLE.law]: CRYO_BOSS_ROLE,
});

export function lawArenaBossDressing(arenaId, enemyId, role) {
  const bossRole = typeof arenaId === 'string' ? LAW_ARENA_BOSS_ROLES[arenaId] : null;
  if (!bossRole || enemyId !== bossRole.hullId || role !== bossRole.role) return null;
  return { kind: bossRole.id, law: bossRole.law };
}

// FX-BOSS-HULL-ROUTE: a capital score may carry its own top-level `dressing` kind so the Pit
// (Swarm) fields the boss on its own hull while the same enemy def in Adventure keeps the hull
// its def/score already wears. Swarm capital requests only; Adventure and non-capital batches
// never consult the score, so their dressing is unchanged.
export function swarmScoreDressing(req, lookup = requireCapitalBossEncounter) {
  if (!req || req.bossMode !== 'swarm' || req.capitalBoss !== true
    || typeof req.capitalEncounterId !== 'string') return null;
  const { dressing } = lookup(req.capitalEncounterId) || {};
  return typeof dressing === 'string' ? { kind: dressing } : null;
}

/**
 * Materialize ONE scheduled batch.
 *
 * request: { ownerId, enemyId, level, count, gateGroup, distance, seed, wave, packageIndex,
 *            batchIndex, role, foundryDoorId }
 * receipt: { requested, granted, admitted, spawnedIds, rejected }
 *
 * `granted < requested` is the normal, expected outcome when ambient traffic already holds slots.
 * The caller must treat a partly-admitted (or fully rejected) batch as DISPATCHED — a Survival wave
 * that waits for bodies the cap will never allow strands the player in `active` forever.
 */
// Arrivals clear the field's rocks: a hull materialized inside a rock is shoved out by the
// solver on its first tick and dies of the impact before the player has touched anything.
const SPAWN_ROCK_CLEARANCE_WU = 24;
const SPAWN_HULL_CLEARANCE_WU = 14;
const SPAWN_OBSTACLE_TYPES = Object.freeze(['asteroid', 'ship', 'drone']);
const spawnObstacleScratch = [];

function spawnObstacleNeed(state, e) {
  if (!e || e.alive === false || !e.pos) return 0;
  // Hulls of the same batch are obstacles too: two bodies born a unit apart are thrown
  // apart at hundreds of u/s by the solver and pay out a pile-up the player never caused.
  const hull = (e.type === 'ship' || e.type === 'drone') && e.id !== state.playerId;
  if (e.type !== 'asteroid' && !hull) return 0;
  return (Number.isFinite(e.radius) ? e.radius : 10)
    + (hull ? SPAWN_HULL_CLEARANCE_WU : SPAWN_ROCK_CLEARANCE_WU);
}

const spawnObstacleNeeds = [];

function overlapsAnyObstacle(pos, rows, needs) {
  for (let i = 0; i < rows.length; i++) {
    const need = needs[i];
    if (need <= 0) continue;
    const e = rows[i];
    if (!e || !e.pos) continue;
    const dx = pos.x - e.pos.x;
    const dz = pos.z - e.pos.z;
    if (dx * dx + dz * dz < need * need) return true;
  }
  return false;
}

function clearOfRocks(state, pos) {
  const entities = state && state.entities;
  if (!entities || typeof entities.values !== 'function') return pos;
  const player = entities.get(state.playerId);
  const ring = player && player.pos ? Math.hypot(pos.x - player.pos.x, pos.z - player.pos.z) : 0;
  // One obstacle snapshot for the whole shove: nothing spawns, dies or moves while it
  // runs (only `pos` moves), so re-querying the lane per pass — and per push-out step
  // below — could only re-read the same rows and needs.
  const rows = queryTypes(state, SPAWN_OBSTACLE_TYPES, spawnObstacleScratch, 'map');
  const needs = spawnObstacleNeeds;
  needs.length = rows.length;
  for (let i = 0; i < rows.length; i++) needs[i] = spawnObstacleNeed(state, rows[i]);
  for (let pass = 0; pass < 4; pass++) {
    let moved = false;
    for (let i = 0; i < rows.length; i++) {
      const e = rows[i];
      const need = needs[i];
      if (need <= 0) continue;
      const dx = pos.x - e.pos.x;
      const dz = pos.z - e.pos.z;
      const d2 = dx * dx + dz * dz;
      if (d2 >= need * need) continue;
      const d = Math.sqrt(d2);
      pos.x = e.pos.x + (d > 1e-6 ? dx / d : 1) * need;
      pos.z = e.pos.z + (d > 1e-6 ? dz / d : 0) * need;
      moved = true;
    }
    if (!moved) break;
  }
  // A shove never brings the arrival inside its gate ring: it steps back out along its bearing.
  if (ring > 0) {
    const rx = pos.x - player.pos.x;
    const rz = pos.z - player.pos.z;
    const r = Math.hypot(rx, rz);
    if (r > 1e-6 && r < ring) {
      const ux = rx / r;
      const uz = rz / r;
      let out = ring;
      pos.x = player.pos.x + ux * out;
      pos.z = player.pos.z + uz * out;
      for (let step = 0; step < 40 && overlapsAnyObstacle(pos, rows, needs); step++) {
        out += 4;
        pos.x = player.pos.x + ux * out;
        pos.z = player.pos.z + uz * out;
      }
    }
  }
  return pos;
}

// S1 — apply the Swarm feel profile to one spawn spec. Three jobs, all stamped only when
// swarmFeel(ctx.state) resolved non-null, so Adventure specs are byte-identical to before:
//   1. data[SWARM_FEEL_STAMP] — the contact owner's per-entity gate for the bowling-pin and
//      Swarm tumble rules; the stamp crosses the worker lane with the entity.
//   2. physicsBody.contact — the profile's bouncy enemy material, merged through the
//      per-entity override path so shared PHYSICS_MATERIALS never move.
//   3. fodder rewrite — hull scaled, shield and armor zeroed for the fodder band (C1/C2).
export function applySwarmFeelSpec(spec, enemyId, feel, characterRow) {
  spec.data = spec.data || {};
  spec.data[SWARM_FEEL_STAMP] = true;
  // The first cell clears the lid slowly. The pilot can see and shoot it
  // before it accelerates to the authored speed at the edge of the arena.
  if (enemyId === 'picket') Object.assign(spec.data.weapons[0], {
    picketRack: true, lockTimeS: 0.55, projSpeedMin: 90, turnRate: 1.4,
  });
  // In the arena, only the visible missile rack should raise a missile warning.
  // Keep the occasional launchers on the Adventure loadouts.
  if (enemyId !== 'picket' && spec.data.weapons?.some(w => w?.occasional && w.defId === 'wpn_missile_rack_m')) {
    spec.data.weapons = spec.data.weapons.filter(w => !w?.occasional || w.defId !== 'wpn_missile_rack_m');
  }
  spec.physicsBody = {
    ...(spec.physicsBody || {}),
    contact: {
      ...((spec.physicsBody && spec.physicsBody.contact) || {}),
      restitution: feel.contact.enemyRestitution,
      restitutionCombine: feel.contact.enemyCombine,
    },
  };
  if (feel.fodder.ids.includes(enemyId)) {
    const baseHull = Number.isFinite(spec.hull) && spec.hull > 0 ? spec.hull : 1;
    const minHull = Number.isFinite(feel.fodder.minHull) && feel.fodder.minHull > 0 ? feel.fodder.minHull : 1;
    const hull = Math.max(minHull, Math.round(baseHull * feel.fodder.hullMult));
    spec.hull = hull;
    spec.hullMax = hull;
    spec.shield = feel.fodder.shield;
    spec.shieldMax = feel.fodder.shield;
    spec.shieldRegenRate = 0;
    spec.armorHp = feel.fodder.armor;
    spec.armorMax = feel.fodder.armor;
    spec.armorFlat = 0;
  }
  // S7 task 2 — the character sheet's body numbers land through the same profile gate:
  // radius, mass and the doctrine cruise are the sheet's, never the adventure def's, so a
  // dart reads fast and a wall reads heavy. Silhouette/hue/scale ride the data stamp for
  // Lane S; abilityId/tellId name the behaviour the doctrine and tell owners already own.
  // A batch shares one enemy id, so the materializer resolves the sheet row once and
  // hands it in; direct callers keep the per-spec lookup.
  const row = characterRow !== undefined ? characterRow : swarmCharacterFor(enemyId);
  if (row) {
    spec.radius = row.radius;
    spec.mass = row.mass;
    spec.maxSpeed = row.speed;
    if (Number.isFinite(spec.combatSpeed) && spec.combatSpeed > row.speed) {
      spec.combatSpeed = row.speed;
    }
    spec.data.swarmCharacter = swarmCharacterStamp(row);
    // S7 — cohort telegraphs hold the 0.6 s tell floor: the doctrine executor reads the
    // flattened flag and stretches every cue beat it owns for this hull only.
    if (spec.data.ai && typeof spec.data.ai === 'object') spec.data.ai.swarmTellFloor = true;
  }
  return spec;
}

export function materializeWaveBatch(ctx, request) {
  const req = request || {};
  const requested = Number.isInteger(req.count) && req.count > 0 ? req.count : 0;
  if (requested <= 0) return { requested: 0, granted: 0, admitted: 0, spawnedIds: [], rejected: 0 };

  const budget = ctx && ctx.helpers && ctx.helpers.spawnBudget;
  if (!budget || typeof budget.request !== 'function') return emptyReceipt(requested);
  if (req.swarm === true && typeof budget.bindEntity !== 'function') return emptyReceipt(requested);
  const helpers = ctx && ctx.helpers;
  if (!helpers || typeof helpers.spawnEntity !== 'function') return emptyReceipt(requested);

  const ownerId = req.ownerId != null ? String(req.ownerId) : 'survival-wave';
  const granted = Math.max(0, budget.request(requested, ownerId) | 0);
  if (granted <= 0) return emptyReceipt(requested);

  const fortify = req.swarm === true && typeof ctx?.registry?.get === 'function'
    ? ctx.registry.get('swarmFortify') : null;
  const ingressPolicy = fortify && typeof fortify.getIngressPolicy === 'function'
    ? fortify.getIngressPolicy() : null;
  const fixedAnchor = ingressPolicy?.gateGroupPolicy === 'fortify-three-corridor-v1'
    ? ingressPolicy.anchor : null;
  const fortifiedIngress = req.swarm === true && fixedAnchor
    && Number.isFinite(fixedAnchor.x) && Number.isFinite(fixedAnchor.z);
  // Only the authored wall batch may use the room's original planning anchor.
  // Fortify still owns its corridors. Arrival admission below continues checking
  // the CURRENT pilot, so crossing the chord cannot cause a close-range spawn.
  const roomAnchor = req.swarm === true && req.wall === true
    && Number.isFinite(req.roomAnchor?.x) && Number.isFinite(req.roomAnchor?.z)
    ? req.roomAnchor : null;
  const anchor = fortifiedIngress ? fixedAnchor : roomAnchor || playerAnchor(ctx);
  const distance = Number.isFinite(req.distance) && req.distance > 0
    ? req.distance
    : SURVIVAL_SPAWN_DISTANCE;
  const ingressGroup = fortifiedIngress
    ? (swarmFortifyCorridorForGate(req.gateGroup, req.wave) || req.gateGroup)
    : req.gateGroup;
  const bearing = gateBearing(ingressGroup);
  const baseAngle = Math.atan2(bearing.z, bearing.x)
    + (fortifiedIngress && Number.isFinite(anchor.rotation) ? anchor.rotation : 0);
  const level = Number.isInteger(req.level) && req.level >= 1 ? req.level : levelForWave(req.wave);
  const rng = mulberry32(batchStreamSeed(
    Number.isInteger(req.seed) ? req.seed : 1,
    Number.isInteger(req.wave) ? req.wave : 1,
    Number.isInteger(req.packageIndex) ? req.packageIndex : 0,
    Number.isInteger(req.batchIndex) ? req.batchIndex : 0,
  ));

  const feel = swarmFeel(ctx && ctx.state);
  const bossDressing = lawArenaBossDressing(req.arenaId, req.enemyId, req.role) ?? swarmScoreDressing(req);
  // Batch-invariant facts, resolved once for the whole batch: every body shares the
  // enemy id, the feel profile and the gate door, and the pilot/hall/level reads below
  // stay live-object reads (pos is re-read per seat), never copies. Re-resolving them
  // per hull only re-answered the same questions granted-times.
  const doctrine = swarmDoctrineStamp(req.enemyId, {
    swarm: req.swarm === true,
    champion: req.champion === true,
  });
  const characterRow = feel ? swarmCharacterFor(req.enemyId) : null;
  const batchPlayer = req.swarm === true
    ? (ctx.state?.entities?.get?.(ctx.state?.playerId) || null) : null;
  const batchHall = req.swarm === true ? activeFoundryHall(ctx.state) : null;
  const batchSpaceLevel = req.swarm === true ? activeSwarmSpaceLevel(ctx.state) : null;
  // Null unless this is a round of the staged Foundry level.
  const staged = foundryStageArrival(ctx.state, batchHall, batchPlayer, req);
  const inFile = req.dartFile || staged?.file === true;
  const batchDoorId = staged?.doorId ? staged.doorId : req.dartLesson === true || typeof req.foundryDoorId === 'string'
    ? (typeof req.foundryDoorId === 'string' ? req.foundryDoorId : batchHall?.gateDoor?.id)
    : null;
  // Capital hull actor and boss stamp name are likewise batch facts; resolved lazily on
  // their first stamp so a batch whose specs all fail keeps the old no-lookup path.
  let capitalHullSeen = false;
  let capitalHullActor = null;
  let capitalHullEncounter = null;
  let bossNameSeen = false;
  let bossNameStamp = '';
  const spawnedIds = [];
  const reserved = [];
  let ingressPose = null;
  let arrival = null;
  let deferred = 0;
  // SWARM-03: a swarm batch of 2+ arrives as one clump — same gate, same distance band,
  // one tight pack instead of the sector fan. Deterministic: the same batch stream draws
  // the clump centre first, then each body's offset inside it.
  const clumped = req.swarm === true && granted > 1 && !inFile;
  // C01-05 — a caller may pin exact arrival seats (the freight riders land ON the moving
  // containers). Pinned seats skip the clump fan and the open-arrival search: the seat is
  // the receipt, not a safety suggestion, and it may carry its own entry velocity.
  const reqPositions = Array.isArray(req.positions) ? req.positions : null;
  let clumpX = 0;
  let clumpZ = 0;
  if (clumped) {
    const clumpAngle = baseAngle + (rng() - 0.5) * GATE_SPREAD_RAD;
    // E4: the whole clump — centre plus the pack's own radius — stays outside the
    // 1.3-screen materialisation line. Depth jitter slides along the bearing, never under it.
    const clumpDist = Math.max(SWARM_MIN_ARRIVAL_WU + SWARM_CLUMP_RADIUS_WU,
      distance * (1 + (rng() - 0.5) * 2 * SWARM_CLUMP_DEPTH_JITTER));
    clumpX = anchor.x + Math.cos(clumpAngle) * clumpDist;
    clumpZ = anchor.z + Math.sin(clumpAngle) * clumpDist;
  }
  try {
    for (let i = 0; i < granted; i++) {
      let pos;
      const pinned = reqPositions && reqPositions[i]
        && Number.isFinite(reqPositions[i].x) && Number.isFinite(reqPositions[i].z)
        ? reqPositions[i] : null;
      if (pinned) {
        pos = { x: pinned.x, z: pinned.z };
      } else if (inFile || req.dartLead) {
        const depth = distance + i * 54;
        pos = { x: anchor.x + bearing.x * depth, z: anchor.z + bearing.z * depth };
      } else if (clumped) {
        const a = rng() * Math.PI * 2;
        const r = Math.sqrt(rng()) * SWARM_CLUMP_RADIUS_WU;
        pos = { x: clumpX + Math.cos(a) * r, z: clumpZ + Math.sin(a) * r };
      } else {
        // Spread deterministically across the gate sector so a six-body batch is an arriving
        // formation, not a stack of coincident hulls at one point.
        const lane = granted === 1 ? 0 : (i / (granted - 1)) * 2 - 1;
        const angle = baseAngle + lane * GATE_SPREAD_RAD + (rng() - 0.5) * GATE_SPREAD_RAD * 0.5;
        // E4: a lone swarm body (or a scored fan) never materialises inside the line either —
        // the jitter swings around the ring, never under it. The minimum ring gets a hair
        // of outward epsilon: hypot() and origin subtraction can round an exact 215-WU ring
        // below 215; the strict safety check would then reject this same seeded point on
        // every retry. Keep that check strict and move only the proposed minimum ring outward.
        const radius = Math.max(req.swarm === true ? SWARM_MIN_ARRIVAL_WU + 1e-6 : 0,
          distance * (1 + (rng() - 0.5) * 2 * RADIUS_JITTER));
        pos = {
          x: anchor.x + Math.cos(angle) * radius,
          z: anchor.z + Math.sin(angle) * radius,
        };
      }
      const spec = makeEnemySpawnSpec(req.enemyId, level, pos);
      if (!spec) continue;
      // A score-backed champion is the body its score was written for, not the stock row it
      // borrows a model from: stamp hull, shield, armour, mass, radius and speed from the
      // score's own capital hull actor BEFORE the seat search reads the radius.
      if (req.capitalBoss === true && typeof req.capitalEncounterId === 'string') {
        if (!capitalHullSeen) {
          capitalHullSeen = true;
          capitalHullEncounter = requireCapitalBossEncounter(req.capitalEncounterId);
          capitalHullActor = capitalHullEncounter.actors
            .find((actor) => actor && actor.role === 'capital_hull') || null;
        }
        if (capitalHullActor) {
          // Tidal Engine owns its body and radius even when an inherited capital score drives it.
          // The Iron Maw flies twice its Adventure size in Swarm (swarmHull); the two room
          // champions that borrow this fight keep their own size.
          const swarmHull = req.swarm === true && bossDressing?.kind !== 'tidal_engine'
            && bossDressing?.kind !== 'manifold_warden' ? capitalHullEncounter?.swarmHull : null;
          const actor = bossDressing?.kind === 'tidal_engine'
            ? { ...capitalHullActor, bodyId: null, radius: spec.radius }
            : swarmHull ? { ...capitalHullActor, radius: swarmHull.radius, mass: swarmHull.mass }
              : capitalHullActor;
          stampCapitalHullStats(spec, actor);
          if (swarmHull) spec.data.capitalLaneWidth = swarmHull.laneWidth;
        }
      }
      if (req.swarm !== true && !pinned) {
        // R11 shared admission: live bodies + dormant field rocks + 2 s paths, then a
        // bounded deterministic walk through the batch stream. The legacy shove stays as
        // the exhaustion fallback — it is never a worse seat than the one it replaces.
        const clear = findClearSpawnPoint(ctx && ctx.state, {
          x: pos.x, z: pos.z,
          radius: Number.isFinite(spec.radius) ? spec.radius : 10,
          vel: spec.vel || null,
          rng,
        });
        if (clear) {
          spec.pos.x = clear.x;
          spec.pos.z = clear.z;
        } else {
          clearOfRocks(ctx && ctx.state, spec.pos);
        }
      }
      if (pinned && (Number.isFinite(pinned.vx) || Number.isFinite(pinned.vz))) {
        spec.vel = { x: Number.isFinite(pinned.vx) ? pinned.vx : 0, z: Number.isFinite(pinned.vz) ? pinned.vz : 0 };
      }
      if (feel) applySwarmFeelSpec(spec, req.enemyId, feel, characterRow);
      let pressApproach = null;
      if (req.swarm === true && !pinned) {
        const player = batchPlayer;
        // The one reserve for Iron Maw's first warning must admit an ordinary line.
        // Reject blocked approaches in the same swept gate search that seats stock arrivals.
        const lineTarget = req.requireClearMassline && player?.pos ? { ...spec } : null;
        const clearLine = lineTarget ? (candidate) => {
          if (Math.hypot(candidate.x - player.pos.x, candidate.z - player.pos.z) < SWARM_MIN_ARRIVAL_WU) return false;
          lineTarget.pos = candidate;
          return !isMasslineObstructed({ state: ctx.state, player, target: lineTarget,
            ...contextualAttachmentWorlds(player, lineTarget, candidate) });
        } : null;
        // Never behind a wall that stands between the ship and the pilot.
        const require = staged ? (seat) => staged.joined(seat) && (!clearLine || clearLine(seat)) : clearLine;
        // `ingress`: in the Foundry's closed hall the pack is seated at that side's blast door.
        const radius = Number.isFinite(spec.radius) ? spec.radius : 10;
        const seatOptions = { anchor, velocity: spec.vel, reserved,
          clusterCenter: clumped ? { x: clumpX, z: clumpZ } : null,
          clusterRadius: SWARM_CLUMP_RADIUS_WU, require, ingress: true, gate: ingressGroup,
          // The Foundry brings a capital in by the door nearest the pilot. The open rooms' rings are
          // 1,500 WU out, so there it arrives where every other pack does.
          capital: req.capitalBoss === true && !!batchHall, openingBay: req.openingBay === true,
          // The first of them comes in at the gate, so the flare and its line stay true.
          orbitIndex: req.openingBay === true ? i - 1 : null,
          flank: req.foundryFlank === true && !fortifiedIngress && !staged,
          fileIndex: req.dartLead ? -1 : inFile ? i : null };
        const route = req.foundryPressRoute;
        let open = null;
        if (route && !fortifiedIngress) {
          const approach = prepareFoundryPressApproach(ctx.state, route, radius);
          if (approach) {
            open = findSwarmArrival(ctx.state, pos, radius, {
              ...seatOptions, foundryDoorId: route.doorId,
              require: (seat) => approach.clear(seat, approach.points[0]) && (!require || require(seat)),
            });
            if (open) pressApproach = approach;
          }
        }
        if (batchDoorId) open = findSwarmArrival(ctx.state, pos, radius, { ...seatOptions, foundryDoorId: batchDoorId });
        if (staged?.gate) {
          open = findSwarmArrival(ctx.state, pos, radius, { ...seatOptions,
            require: (seat) => staged.bay(seat, radius) && require(seat) });
          // The bay is full: follow its ships out in half a second, never through a far door.
          if (!open && staged.busy()) { deferred++; continue; }
        }
        open ??= findSwarmArrival(ctx.state, pos, radius, seatOptions);
        // E4: the blocked-arrival search may legally settle closer than the materialisation
        // line (its own floor is hull-clearance, not the screen). A slot that cannot offer a
        // spot outside the line defers — the batch retries next window, it does not pop in.
        if (!open || (player && player.pos
          && Math.hypot(open.x - player.pos.x, open.z - player.pos.z) < SWARM_MIN_ARRIVAL_WU)) {
          deferred++;
          continue;
        }
        spec.pos = { x: open.x, z: open.z };
        if (open.openingCrossing) {
          open.openingCrossing.until = ctx.state.simTime + 4;
          (spec.data ||= {}).openingCrossing = open.openingCrossing;
        }
        if (open.starOrbit === true) (spec.data ||= {}).starOrbit = true;
      }
      spec.data = spec.data || {};
      // Initial pose is spawn-owned. The eight-arm rig and the first locked tell share +X
      // forward, without a runtime transform correction fighting the native helm.
      const platedBruiser = req.swarm === true && req.enemyId === 'bruiser_brawler'
        && req.wave === 4 && Number.isFinite(req.weaponDamageMult);
      if (spec.data.ironKraken || req.dartLesson === true || req.openingBay === true || req.dartLead || inFile || platedBruiser) {
        spec.rot = Math.atan2(anchor.z - spec.pos.z, anchor.x - spec.pos.x);
      }
      if (req.dartLesson === true) spec.data.dartLessonUntilTick = (ctx.state.tick >>> 0) + 4 * 60;
      spec.data.ai = spec.data.ai || {};
      // CW-AI item 6 — a Swarm gate group fights as a flight, not twenty soloists. A lightweight
      // wing id lets the existing auto-squad recipes split the group into four-ship frames.
      // Role-problem clusters keep their authored squadId (autoSquadKeyFor prefers it) and fodder
      // cohorts keep their recipe grouping (gatherCohorts reads squadId, not wingId).
      if (req.swarm === true && !spec.data.ai.wingId) {
        const flightGroup = typeof ingressGroup === 'string' && ingressGroup ? ingressGroup : 'gate';
        spec.data.ai.wingId = `swarm:${Number.isInteger(req.wave) ? req.wave : 0}:${flightGroup}`;
      }
      spec.data.ai.spawnContext = 'encounter';
      // No arrival fire hold: an arrival enters outside the materialisation line through a visible
      // gate, and its own tell is what announces its first shot.
      // A run cohort hunts the pilot until the round resolves. Adventure surrender,
      // pirate morale and a spawn-point leash otherwise strand the final few enemies.
      const playerId = ctx.state?.playerId;
      spec.data.ai.forcePlayerTarget = true;
      spec.data.ai.huntPlayer = true;
      spec.data.ai.moraleImmune = true;
      spec.data.ai.surrenderImmune = true;
      spec.data.ai.activity = { ...spec.data.ai.activity, kind: 'attack_run',
        reason: 'survival_pursuit', targetId: playerId ?? null, anchor: null };
      spec.data.combat = { ...spec.data.combat, targetId: playerId ?? null };
      // Cohort stamp travels with the body. Reward owners read it off the victim rather than
      // asking a global "is a run live?" question that would also capture ambient traffic.
      spec.data.runCohort = SURVIVAL_COHORT_TAG;
      // Adventure's opening wasps use a softened teaching gun. Arena packs get a
      // readable pulse burst that can threaten a stationary pilot, without hidden damage.
      if (req.enemyId === 'wasp_swarmer') {
        for (const weapon of spec.data.weapons || []) {
          if (weapon.id === 'wpn_pulse_laser_s') {
            weapon.dmg = 8;
            weapon.rof = 3.6;
            weapon.dps = weapon.dmg * weapon.rof;
          }
        }
      }
      if (doctrine) spec.data.ai.combatDoctrineId = doctrine;
      // FB-023 — a hull that patrols lawful space under `lawful_wanted_only` is an ARENA
      // combatant here: the Crucible has no WANTED axis, so the lawful latch would spawn it
      // inert. Restamped on the COHORT copy only — the open-route def and its wanted-status
      // policing are untouched, and engagementAuthority still validates the fight end to end
      // (motive, trigger, telegraph, response window all still required).
      if (req.swarm === true && spec.data.ai.lawful === true) {
        spec.data.ai.lawful = false;
        spec.data.ai.roe = 'weapons_free';
        spec.data.ai.motive = 'arena_contract';
        spec.data.ai.engagementTrigger = 'authorized_hostile_spawn';
      }
      // FB-024 — a capital champion's body enters the `capital_boss` doctrine family so the
      // score's committed-bearing choreography is what it flies if orders ever lapse.
      if (req.capitalBoss === true) spec.data.missionTag = 'capital_boss';
      // FB-027 — the champion is a bounty hunter under the crucible's own contract. The stamp
      // routes it through the SAME trick path a bounty mark runs (bountyHunt's normalize +
      // startHunterTrickTelegraph): telegraph, counter window, activation, cooldown.
      if (typeof req.trickId === 'string' && req.trickId) {
        spec.data.bountyHunt = {
          role: 'hunter',
          contractId: typeof req.trickContractId === 'string' && req.trickContractId
            ? req.trickContractId
            : `swarm:champion:w${Number.isInteger(req.wave) ? req.wave : 0}`,
          trickId: req.trickId,
        };
        spec.data.contractTargetId = playerId ?? null;
      }
      spec.data.runWave = Number.isInteger(req.wave) ? req.wave : 0;
      if (req.swarm === true && req.enemyId === 'warden_escort' && Number.isInteger(req.wardenPair)) {
        spec.data.swarmWardPair = req.wardenPair;
      }
      if (req.swarm === true && typeof req.gateGroup === 'string' && GATE_BEARINGS[req.gateGroup]) {
        spec.data.swarmGateGroup = fortifiedIngress ? ingressGroup : req.gateGroup;
        if (fortifiedIngress) {
          spec.data.swarmSourceGateGroup = req.gateGroup;
          spec.data.swarmIngressPose = {
            x: spec.pos.x,
            z: spec.pos.z,
            heading: Math.atan2(anchor.z - spec.pos.z, anchor.x - spec.pos.x),
          };
        }
      }
      if (typeof req.role === 'string') spec.data.runRole = req.role;
      if (Number.isFinite(req.weaponDamageMult)) {
        spec.data.weaponDamageMult = Math.max(0, Math.min(1, req.weaponDamageMult));
        if (platedBruiser) spec.data.weaponPlateFrontOnly = true;
      }
      // THE BOSS RECORD travels with the body: every system that must know "is this hull a
      // boss" (bar, music, stagger, death, reward, rim) reads data.boss, stamped here once.
      if (bossDressing) spec.data.bossDressing = bossDressing;
      if (req.champion === true || req.capitalBoss === true || bossDressing) {
        const scoreId = req.capitalBoss === true && typeof req.capitalEncounterId === 'string'
          ? req.capitalEncounterId : null;
        if (!bossNameSeen) {
          bossNameSeen = true;
          bossNameStamp = req.bossName || (scoreId ? (requireCapitalBossEncounter(scoreId).score || {}).name : '');
        }
        stampBoss(spec, {
          kind: req.champion === true || bossDressing ? 'swarm' : 'capital',
          name: bossNameStamp,
          wave: Number.isInteger(req.wave) ? req.wave : 0,
          fightId: scoreId && typeof req.bossFightId === 'string' ? req.bossFightId : null,
          scoreId,
          mode: req.bossMode || (req.swarm === true ? 'swarm' : 'adventure'),
        });
      }
      if (staged) {
        // The count of a stage is dealt, so its Reaver calls nobody.
        delete spec.data.reinforcements;
        if (staged.guard) spec.data.foundryGuard = staged.guard;
        if (staged.late) spec.data.paysNothing = true;
      }
      const spawned = helpers.spawnEntity(spec);
      const id = spawnIdOf(spawned);
      if (id == null) continue;
      const bound = typeof budget.bindEntity === 'function' && !!budget.bindEntity(id, ownerId);
      // Roll back through the lifecycle owner, never leave an uncounted attacker alive.
      if (!bound) {
        if (typeof helpers.removeEntity === 'function') helpers.removeEntity(id);
        else {
          // Minimal/headless adapters may lack the removal port. The ordinary despawn sweep
          // owns disposal; quarantine the failed admission until that sweep, without a kill.
          const orphan = ctx.state?.entities?.get?.(id) || spawned;
          if (orphan && typeof orphan === 'object') {
            orphan.alive = false;
            orphan.data = orphan.data || {};
            orphan.data.despawnAt = Number.isFinite(ctx.state?.simTime) ? ctx.state.simTime : 0;
          }
        }
        continue;
      }
      if (pressApproach) startFoundryPressApproach(ctx.state, ctx.state.entities?.get(id), pressApproach);
      if (fortifiedIngress && !ingressPose) ingressPose = { ...spec.data.swarmIngressPose };
      // E4: the group's true entry point, for the gate flare and the arrival receipt —
      // the clump centre when the pack is throw-shaped, else the first hull's own spot.
      if (req.swarm === true && !arrival) {
        // In the Foundry's closed hall the pack was seated at a blast door, not at the clump
        // centre: the flare and the receipt name the door mouth the pack actually came out of.
        // A zero-g level seats each body inside its Jump-Ring runway, so the receipt is the
        // body's real gate seat rather than the open-ring clump centre.
        arrival = clumped && !batchHall && !batchSpaceLevel
          ? { x: clumpX, z: clumpZ } : { x: spec.pos.x, z: spec.pos.z };
      }
      spawnedIds.push(id);
      reserved.push(spec);
    }
  } finally {
    const unbound = granted - spawnedIds.length;
    if (unbound > 0 && typeof budget.releaseSome === 'function') {
      budget.releaseSome(ownerId, unbound);
    }
  }

  return {
    requested,
    granted,
    admitted: spawnedIds.length,
    spawnedIds,
    rejected: requested - spawnedIds.length,
    ...(req.swarm === true && arrival ? { arrival, gateGroup: ingressGroup } : {}),
    ...(fortifiedIngress ? {
      gateGroup: ingressGroup,
      sourceGateGroup: req.gateGroup,
      ingressPose: ingressPose ? { ...ingressPose, origin: { x: anchor.x, z: anchor.z } } : null,
    } : {}),
    ...(deferred > 0 ? { deferred, reason: 'unsafe_arrival' } : {}),
  };
}
