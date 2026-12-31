// Survival arena participation (CRU / PQ-133 follow-on).
//
// The ten-wave Survival ruleset authors an `arenaPhase` per wave, validates it, carries it into the
// pure plan and hashes it — and previously nothing consumed it. Ten waves therefore played identically:
// hostiles arrive from a compass gate and you kill them, in a room that never does anything. This
// system is the consumer that closed that gap. It reads `plan.arenaPhase` off `run:wavePlanned` and installs a
// ROOM for that wave, so the player can tell wave 5 from wave 8 by what the space is doing to them.
//
// Six rules shape the whole file:
//
//   * It only ever uses seams that already exist and are public. Three of them:
//       - `registry.get('fields').registerEnvironmental/unregisterExternal/hasExternal`
//         (src/systems/fields.js:499/504/512) — the ONE continuous-field kernel. No bespoke force
//         path is invented here; the same membrane that moves a player Well moves the room.
//       - bus `mines:placeRequest` (consumed at src/systems/mines.js:34) — physical, shootable,
//         armed-on-a-delay mines. Counterplay already exists; this file adds none of it.
//       - bus `encounter:telegraph` (consumed at src/systems/terrainAnchors.js:43) — 2-3 LARGE
//         cover rocks in the bubble. Ownership is released only by the paired `encounter:resolved`
//         (terrainAnchors.js:112), so teardown ALWAYS emits it or rocks accumulate forever.
//
//   * The FIELD_MAX_ACTIVE = 6 cap (src/data/fields.js:63) is never raised and never crowded out.
//     `registerEnvironmental` deliberately skips the cap check the player deploy path enforces
//     (fields.js:191), and `_enforceCap` (fields.js:418) can only evict entries in `rt.deployed` —
//     it can never evict an arena field. So an arena field silently steals a slot the player's
//     Well/Repulsor/Cone would otherwise get. The room therefore gets exactly TWO fixed slot ids
//     and no phase may ask for a third: 2 room + 3 player tools + 1 anchor-controller snare
//     (a wave-9 build-pressure swap, survivalWavePlanner.js:165) = exactly 6. Fixed ids also make
//     re-registration idempotent for free, because kernel `register` is upsert-by-id
//     (src/core/fields/fieldKernel.js:294) — the room can never occupy 3 kernel entries even if a
//     teardown were missed.
//
//   * It is calibrated to the AUTHORED ENVIRONMENTAL precedent, not to the player tools. The world
//     Cinder Sluice current is radius 620 / strength 150 (src/data/environmentalMachinery.js:40-41).
//     Player deploys are radius ~170-190 / strength 240-300 — punchy and 9 seconds long. A room is
//     wide and permanent, so it is wide and gentle: nothing here would dominate the summed
//     FIELD_MAX_ACCEL when a player field overlaps it.
//
//   * It NEVER writes state.run (runSession is the sole writer), never spawns a ship, never touches
//     spawnBudget, and never raises any cap. Its mines carry a non-null owner id so the per-owner
//     mine cap (mines.js:12/52) actually applies to them — a null owner would skip the cap check
//     entirely. That owner is deliberately a STRING, not an entity id: the room is not a ship, so
//     it can neither steal the player's own six mine slots nor exempt any hull from a trigger
//     (mines.js:158 compares ids, and a string never matches one). What spares friendlies is the
//     TEAM, which is read off the player rather than defaulted, because `teamOf` (mines.js:249)
//     silently answers "team 1" for an unknown owner — which would have quietly turned the room's
//     mines against the player instead of the hostiles wading through them.
//
//   * Determinism: shape comes from a seeded mulberry32 stream mixed off (run.seed, wave); position
//     comes from the player anchor at plan time, exactly as waveMaterialization.js:72-80 anchors the
//     gates ("the arena follows the player… without pinning world coordinates"). No Math.random, no
//     Date.now, no wall clock. Same seed + same wave => same room.
//
//   * Everything it installs is released on wave clear, run end, newGame and destroy, and its
//     bookkeeping is dropped whenever `fields._clearAll` empties the kernel underneath it
//     (sector enter/exit, new game, save load — fields.js:135-141). A field that outlives its run
//     is a defect, not a leftover.
//
// Event-driven for Helios: no work on a tick where no wave was planned. Authored toys (shutters,
// plates, crushers, currents, relays) are extra furniture, not a third field slot: the live room
// registers them on install and applies crusher/current force in update. The Powered Conveyor's
// cycle is a cheap no-op unless that trial is live.

import { C_CRASH as LIGHT_CRASH } from '../core/battle/battleLayout.js';
import { slowOf } from '../core/battle/packFront.js';
import { CRYO_HALF_X, CRYO_HALF_Z } from '../data/cryoLevel.js';
import { burnOf } from '../data/lightKinds.js';
import { plateTakesIt } from '../combat/ramBlade.js';
import { liveSurvivalRun } from '../core/runState.js';
import { entityIndexFresh, isFixedRoomWall, queryRoomSolid, queryTypes } from '../core/entityQuery.js';
import { Masks } from '../core/entity.js';
import { readPhysicsTelemetry, requestPhysicsTelemetry, writePhysicsControl, queuePhysicsImpulse, resolvePhysicsBodySpec } from '../core/physicsAuthority.js';
import { blastOfPacket, columnDrum, COVER_BREAK, coverBreakSpeed, faceNormal, pieceHeading } from '../combat/coverBreak.js';
import { stampPlayerThrow } from './collisionConsequences.js';
import { inheritFractureCredit, keepBreakupBody, pressWreck, reserveFracture } from './hullFracture.js';
import { ensureCombatant } from '../combat/runtime.js';
import { haulKeepIds, pilotJustThrew } from '../combat/haulState.js';
import { getCombatKernel } from '../combat/kernel.js';
import { HAUL_BALL_TAG, HAUL_THROW_TAG } from '../combat/killCausality.js';
import { burnsUp, burnUp } from '../combat/burnUp.js';
import { recordImpulseProvenance, resolveCollisionLaw, wallBankDeltaV, readRecentImpulseProvenance, readPlayerAssistChain, IMPULSE_PROVENANCE_MAX_AGE_TICKS, PLAYER_TERRAIN_CRUMPLE_LAW } from '../combat/impulseKernel.js';
import { resolveGovernedCombatSpeed } from '../core/flight/propulsionCatalog.js';
import { scalarHitToDamagePacket } from '../combat/damage.js';
import { holdHaulKnock } from '../combat/haulState.js';
import { deliverContinuousImpulseInto } from '../combat/physicalEffects.js';
import { CRYO_LOCK_DURATION_TICKS, CRYO_LOCK_STATUS_ID } from '../combat/cryoLock.js';
import { BURNING_STATUS_ID, resolveThermalShock } from '../combat/thermalShock.js';
import { isSwarmRuleset } from './survivalSwarm.js';
import { POWERED_CONVEYOR_RULESET } from '../data/survivalMutators.js';
import { resolveActionLabel } from '../data/inputBindingLabels.js';
import {
  ARENA_TOY_DT,
  ARENA_TOY_HAZARDS,
  ARENA_TOY_LIGHT_MASS,
  ARENA_TOY_LIGHT_RADIUS,
  ARENA_TOY_MAX,
  SHUTTER_MASS,
  SHUTTER_SERVO,
  crusherPhase,
  currentCarry,
  currentFields,
  listArenaToys,
  prepareCrusher,
  shutterCutsLine,
  shutterCommand,
  shutterJammed,
  shutterPhase,
  stepCrusherFrame,
} from '../data/arenaModuleLibrary.js';
import { SURVIVAL_ARENA_PHASES as CANONICAL_ARENA_PHASES } from '../data/survivalWaves.js';
import { FOUNDRY_ARENA_ID, SWARM_VIEW_KEEP_RADIUS, gateBearing, roomSolidId } from '../data/swarmArenaLayout.js';
import { plannedSwarmCourse } from '../data/swarmCourse.js';
import {
  ARENA_ROOM_OWNER, FOUNDRY_BILLET, FOUNDRY_CRANE, billetGoesThrough, isBilletStrike,
  alongBearing, foundryCraneTrolleyZ, planArenaFurnitureFrame, planFoundryToys, point,
  clearBlockShutterStarts, planPoweredConveyor, stepPoweredConveyor,
} from '../data/foundryArenaPlan.js';
import {
  foundryPlateShape, foundryPlateProxy, predictFoundryPlateContact,
} from '../data/foundryPlate.js';
import { activeFoundryHall, ensureFoundryHall, forgetFoundryHall, pilotReach } from './foundryHallRuntime.js';
import { FOUNDRY_HOT_CRANE } from '../data/foundryStages.js';
import {
  activeSwarmSpaceLevel,
  ensureSwarmSpaceLevel,
  forgetSwarmSpaceLevel,
} from './swarmSpaceLevelRuntime.js';
import { FOUNDRY_FLOOR_TOP_Y, foundryBreachId, foundryHallEnclosed } from '../data/foundryHall.js';
import { createPlateTheft, preparePlateTheftRoom } from './foundryPlateTheft.js';
import { foundryFurnitureProxy } from '../data/foundryFurniture.js';
import {
  CRYO_ARENA_ID,
  CRYO_PROP_HOME_EPS,
  CRYO_PROP_VENT_TICKS,
  createCryoRoomLineage,
  cryoZoneAt,
  planCryoInstall,
} from './cryoDriftArena.js';
import { readCryoWeatherCue } from './cryoWeatherRead.js';
import { LAGRANGE_ARENA_ID, planLagrangeInstall, planLagrangeSpaceInstall } from './lagrangeCrucible.js';
import { createLagrangeStar } from './lagrangeStar.js';
import { createFoundryLevel } from './foundryLevel.js';
import { createSwarmEventDirector, swarmEventFrame, bearingPoint } from './swarmEvents.js';
import { createSwarmLegendaryDirector } from './swarmLegendaries.js';
import { createSwarmCardTricks } from './swarmCardTricks.js';
import { createSwarmCallinsDirector } from './swarmCallins.js';
import { createFreightLaneDirector } from './freightLane.js';
import { createSwarmFloorDirector } from './swarmFloor.js';
import { createHazardTotemDirector } from './hazardTotems.js';
import { createLaunchTotemDirector } from './launchTotem.js';
import { isHostileToPlayer } from './scannerReadModel.js';
import { HAZARD_TOTEM_TAG } from '../data/hazardTotems.js';
import { emitFoundryPressCues } from './foundryGate.js';
import { swarmEventFor } from '../data/swarmEvents.js';
import { kilnSilentFor } from '../data/swarmJuice.js';
import { KILN_CRANE_LINE, KILN_SHOP_PRESS_LINE } from '../data/barks.js';
import { finite } from '../core/math.js';

const CRYO_LOCK_REFRESH_LEAD_TICKS = 30;
const BURNING_STATUS_DURATION_TICKS = 120;
const SHOCK_PAIR = Object.freeze([CRYO_LOCK_STATUS_ID, BURNING_STATUS_ID]);
// One crush receipt per body per half second: the jaws GRIND a hull held at crumple speed,
// they do not stack a full contact receipt every tick. Matches the tumble-rake receipt cadence.
const CRUSH_RECEIPT_COOLDOWN_TICKS = 30;
// R13-6: ids found qualifying in the start press bed this tick (reused, no per-tick allocation).
const _pressTrapSeenScratch = new Set();


export { CRYO_ARENA_ID, LAGRANGE_ARENA_ID };
export {
  ARENA_ROOM_OWNER, FOUNDRY_CRUSHER_WAVE_PERIOD, arenaStreamSeed,
} from '../data/foundryArenaPlan.js';

/** The rooms whose law is the room: Swarm's two zero-g space levels beside the Foundry. */
export const LAW_ARENA_IDS = Object.freeze([
  LAGRANGE_ARENA_ID,
  CRYO_ARENA_ID,
]);

/** The eight authored values in src/data/survivalWaves.js. Helios idle installs nothing; law arenas keep their law on idle. */
export const SURVIVAL_ARENA_PHASES = CANONICAL_ARENA_PHASES;

/**
 * The room's two kernel slots. FIXED ids, so the arena can occupy at most two entries of
 * FIELD_MAX_ACTIVE (6) no matter what happens to teardown, and a re-install of the same wave is an
 * upsert rather than a leak.
 */
export const ARENA_FIELD_SLOT_IDS = Object.freeze([
  'survival_arena_field_a',
  'survival_arena_field_b',
]);

/** Non-null so the per-owner mine cap applies. A string owner is not an entity id on purpose. */
export const ARENA_MINE_OWNER = 'survival-arena';

/** At most four of the six per-owner mine slots, so the room never fills its own cap. */
export const ARENA_MINE_MAX = 4;

const _arenaBodiesScratch = [];
const _arenaTypeScratch = [];
const _throatImpulseResult = { accepted: false, x: 0, y: 0, z: 0 };
const _throatScratch = [];

const ARENA_HULL_TYPES = Object.freeze(['ship', 'drone']);

function arenaDynamicBodies(state) {
  if (entityIndexFresh(state) && Array.isArray(state.entityIndex.physicsDynamics)) {
    return state.entityIndex.physicsDynamics;
  }
  const entities = state && state.entities;
  if (entities && typeof entities.values === 'function') return entities.values();
  return (state && state.entityList) || [];
}

// Same fallback domain as indexedTypeScan: the fresh lane, else entityList (never the Map).
function arenaIndexedTypeRows(state, lane) {
  if (entityIndexFresh(state) && Array.isArray(state.entityIndex[lane])) return state.entityIndex[lane];
  return (state && state.entityList) || [];
}
/**
 * May the room push this loose rock or wreck? Not a fixed one, and not one whose `physicsBody` is
 * `false`, like a ship aboard a haul: another system moves it, and asking for its spec gives it a body.
 */
function roomMayPush(entity) {
  return entity.physicsBody !== false && entity.physicsBody?.dynamic !== false;
}
// The Lagrange throat: a centre held inside the radius this long is consumed; the pilot pays a
// fraction of max hull per second instead; a towed totem is shoved back out at this acceleration.
const THROAT_DWELL_S = 0.25;
const THROAT_PILOT_HULL_PER_S = 0.2;
const THROAT_DRAIN_PULSE_S = 0.25;
const THROAT_TOTEM_PUSH = 300;
/** What the throat takes besides hulls: the index lane and the type in it. */
const THROAT_MATTER = Object.freeze([['asteroids', 'asteroid'], ['wrecks', 'wreck'], ['payloads', 'payload']]);
const _arenaProjectileScratch = [];

const ARENA_MINE_ARM_DELAY_S = 3;
const TAU = Math.PI * 2;



/**
 * The gate the wave leans on — the gate group of its largest scheduled batch, ties broken by the
 * earliest tick then the lowest package index. Pure read of the plan: the room's lane is the lane
 * the fight actually uses, not a second independent roll.
 */
export function dominantGate(plan) {
  const schedule = plan && Array.isArray(plan.schedule) ? plan.schedule : null;
  if (!schedule || schedule.length === 0) return 'front';
  let best = null;
  for (const entry of schedule) {
    if (!entry || typeof entry.gateGroup !== 'string') continue;
    const count = Number.isInteger(entry.count) ? entry.count : 0;
    const atTick = Number.isInteger(entry.atTick) ? entry.atTick : 0;
    const packageIndex = Number.isInteger(entry.packageIndex) ? entry.packageIndex : 0;
    if (
      best == null
      || count > best.count
      || (count === best.count && atTick < best.atTick)
      || (count === best.count && atTick === best.atTick && packageIndex < best.packageIndex)
    ) {
      best = { gateGroup: entry.gateGroup, count, atTick, packageIndex };
    }
  }
  return best ? best.gateGroup : 'front';
}

function finalizeInstall(out) {
  if (out.fields.length > ARENA_FIELD_SLOT_IDS.length) {
    out.fields.length = ARENA_FIELD_SLOT_IDS.length;
  }
  for (let i = 0; i < out.fields.length; i++) out.fields[i].id = ARENA_FIELD_SLOT_IDS[i];
  if (out.mines.length > ARENA_MINE_MAX) out.mines.length = ARENA_MINE_MAX;
  // Toys are extra furniture, not a third field slot. Never strip them here.
  return out;
}

function acceptedToys(install) {
  const toys = listArenaToys(install);
  const out = [];
  let budgeted = 0;
  for (let i = 0; i < toys.length; i++) {
    const toy = toys[i];
    if (!toy || typeof toy !== 'object') continue;
    if (toy.hazardType === 'radiation') continue;
    if (!ARENA_TOY_HAZARDS.includes(toy.hazardType)) continue;
    // The hall's shop jaws are fixed machinery, all twenty of them live. Counting them against
    // the loose-toy budget silently dropped fourteen jaws and round one's spilled crate.
    if (!toy.shop) {
      if (budgeted >= ARENA_TOY_MAX) continue;
      budgeted++;
    }
    out.push(toy);
  }
  return out;
}

function coneFieldBacksCurrent(fields, toy) {
  if (!Array.isArray(fields) || !toy) return false;
  const center = toy.center || toy.pos;
  if (!center) return false;
  for (let i = 0; i < fields.length; i++) {
    const field = fields[i];
    if (!field || field.kind !== 'cone') continue;
    const fc = field.center;
    if (!fc) continue;
    if (Math.hypot(fc.x - center.x, fc.z - center.z) <= 8) return true;
  }
  return false;
}

// Installation fixes a toy's role and field geometry for the round. Keep
// all props for rendering and contact ownership, but tick only machines.
// Rebuild when the opening lesson relinquishes the room to its fields.
function roomMachines(toys, fields, still) {
  const machines = [];
  let needsBodies = false, needsProjectiles = false;
  for (const toy of toys) {
    if (!toy) continue;
    switch (toy.kind) {
      case 'crusher':
        if (still && !toy.ram) continue;
        // fall through
      case 'escapement':
        if (toy.ram !== true || (toy.fieldKind === 'well' && toy.swallow === true)) needsBodies = true;
        break;
      case 'shutter':
        if (still) continue;
        needsProjectiles = true;
        break;
      case 'current':
        if (still || coneFieldBacksCurrent(fields, toy)) continue;
        needsBodies = true;
        break;
      case 'furnace':
        if (still || toy.effect !== 'reentry_burn') continue;
        needsBodies = true;
        break;
      case 'crane':
        if (still) continue;
        break;
      default: continue;
    }
    machines.push(toy);
  }
  return { toys, fields, still, machines, needsBodies, needsProjectiles };
}

function isLawArena(arenaId) {
  return LAW_ARENA_IDS.includes(arenaId);
}

const FOUNDRY_APPROACH_KEY = 'foundry-plate-approach';
const FOUNDRY_APPROACH_INTERVAL_TICKS = 4;
const FOUNDRY_APPROACH_HORIZON_S = 1.5;
/** Authored frame extent over the live toys — camera-law inputs; the renderer stays with its controller. */
function authoredRoomFrame(toys) {
  if (!Array.isArray(toys) || toys.length === 0) return null;
  let minX = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxZ = -Infinity;
  for (const toy of toys) {
    if (!toy || !toy.pos || !Number.isFinite(toy.pos.x) || !Number.isFinite(toy.pos.z)) continue;
    const reach = Math.max(
      0,
      Number.isFinite(toy.radius) ? toy.radius : 0,
      Number.isFinite(toy.halfWidth) ? toy.halfWidth : 0,
    );
    minX = Math.min(minX, toy.pos.x - reach);
    minZ = Math.min(minZ, toy.pos.z - reach);
    maxX = Math.max(maxX, toy.pos.x + reach);
    maxZ = Math.max(maxZ, toy.pos.z + reach);
  }
  if (!Number.isFinite(minX) || !Number.isFinite(maxX)) return null;
  return { minX, minZ, maxX, maxZ };
}

/**
 * PURE room description for one wave. No bus, no registry, no state.
 *
 * Helios keeps the eight-phase table. Law arenas keep their law on idle, because the law IS the
 * room. An unknown phase is inert on every arena — never a guess.
 *
 * Returns { phase, note, fields: [...], mines: [{x,z}], cover: boolean }.
 * `fields` is capped at ARENA_FIELD_SLOT_IDS.length and its entries already carry their slot id.
 */
export function planArenaInstall(args) {
  if (args && args.ruleset === POWERED_CONVEYOR_RULESET && args.arenaId === FOUNDRY_ARENA_ID
    && SURVIVAL_ARENA_PHASES.includes(args.arenaPhase)) {
    // Bring one bank into the flow. The offset leaves the pilot's starting
    // position in a quiet side pocket, even on a slow build.
    const install = planArenaInstallBody({ ...args, arenaPhase: 'idle', bossRoom: null });
    const at = args.anchor || { x: 0, z: 0 };
    const lane = gateBearing('front');
    const across = { x: -lane.z, z: lane.x };
    const center = point(at, across.x * ROOM_SOLID_PILOT_CLEARANCE * 2,
      across.z * ROOM_SOLID_PILOT_CLEARANCE * 2);
    const conveyor = planPoweredConveyor({ at: center, lane });
    const bank = install.toys.find(toy => toy.id === conveyor.bank.id);
    if (bank) Object.assign(bank, conveyor.bank);
    const current = conveyor.field;
    install.phase = args.arenaPhase;
    install.note = 'The conveyor feeds the tilted bank. Push a foe into the stream or hold the quiet side.';
    install.fields = [{ ...current, poweredStrength: current.strength, strength: 0 }];
    install.toys.push(conveyor.toy);
    return finalizeInstall(install);
  }
  const install = planArenaInstallBody(args);
  // The swarm event's pre-place is a merge AFTER the phase's own room: the event rides the
  // install the wave already asked for (a mine berth on a flood lane, a well the storm runs
  // hot). Authored caps still bind — slot ids are stamped here, caps kept.
  const swarmEvent = args && args.swarmEvent;
  if (!swarmEvent || !swarmEvent.install || !install) return install;
  const frame = swarmEventFrame({
    at: install.at || args.anchor || { x: 0, z: 0 },
    laneGate: args.laneGate,
    seed: args.seed,
    wave: args.wave,
  });
  const evInstall = swarmEvent.install;
  for (const spec of evInstall.fields || []) {
    if (!spec || install.fields.length >= ARENA_FIELD_SLOT_IDS.length) break;
    const field = { ...spec };
    delete field.bearing;
    delete field.dist;
    field.center = bearingPoint(frame, spec.bearing, spec.dist);
    if (spec.kind === 'cone') {
      const tip = bearingPoint(frame, spec.bearing, 1);
      field.dir = { x: tip.x - frame.at.x, z: tip.z - frame.at.z };
    }
    install.fields.push(field);
  }
  for (let i = 0; i < install.fields.length; i++) {
    if (install.fields[i] && install.fields[i].id == null) {
      install.fields[i].id = ARENA_FIELD_SLOT_IDS[i];
    }
  }
  for (const mine of evInstall.mines || []) {
    if (!mine || install.mines.length >= ARENA_MINE_MAX) break;
    install.mines.push({ x: mine.x, z: mine.z });
  }
  if (evInstall.cover === true) install.cover = true;
  if (typeof evInstall.note === 'string' && evInstall.note) {
    install.note = install.note ? `${install.note}; ${evInstall.note}` : evInstall.note;
  }
  return install;
}

function planArenaInstallBody({
  arenaPhase,
  arenaId = null,
  ruleset = null,
  wave = 1,
  seed = 1,
  anchor = null,
  laneGate = 'front',
  bossRoom = null,
  hall = null,
  machines = null,
} = {}) {
  const at = {
    x: anchor && Number.isFinite(anchor.x) ? anchor.x : 0,
    z: anchor && Number.isFinite(anchor.z) ? anchor.z : 0,
  };
  const phase = typeof arenaPhase === 'string' ? arenaPhase : 'idle';
  const empty = { phase, note: 'inert room', fields: [], mines: [], cover: false };
  if (!SURVIVAL_ARENA_PHASES.includes(phase)) return empty;
  if (phase === 'idle' && arenaId !== FOUNDRY_ARENA_ID && !isLawArena(arenaId)) return empty;
  const { spin, lean, lane, across } = planArenaFurnitureFrame({
    seed, wave, laneGate, arenaPhase: arenaId === FOUNDRY_ARENA_ID ? phase : null,
  });

  // Lagrange Rift owns its zero-g law (the core well and the shelf limb pull) in its level
  // file. Cryo keeps the shipped thermal module until its Cloud packet replaces it.
  if (arenaId === LAGRANGE_ARENA_ID && ruleset === 'swarm') {
    return decorateBossRoom(finalizeInstall(planLagrangeSpaceInstall({
      arenaPhase: phase, at, lane, across, lean, spin, wave, seed,
    })), bossRoom);
  }

  const out = { phase, note: '', fields: [], mines: [], cover: false };

  if (arenaId === LAGRANGE_ARENA_ID) {
    return decorateBossRoom(finalizeInstall(planLagrangeInstall({
      arenaPhase: phase, at, lane, across, lean, spin,
    })), bossRoom);
  }
  if (arenaId === CRYO_ARENA_ID) {
    return decorateBossRoom(finalizeInstall(planCryoInstall({
      arenaPhase: phase, at, lane, across, spin,
    })), bossRoom);
  }

  switch (phase) {
    case 'idle':
      out.note = 'three bank plates around the quiet room, and the arrival gate marked';
      break;

    // A slow shutter dropping on one wall: everything — hulls, shots, loose cargo — leans that way,
    // so the fight drifts off centre instead of orbiting a fixed point.
    case 'shutter_slow':
      out.note = 'a slow drag toward one wall';
      out.fields.push({
        kind: 'well',
        center: alongBearing(at, lean, 300),
        radius: 520,
        strength: 62,
        damping: 0.45,
        falloff: 1.25,
      });
      break;

    // The furnace is lit: the middle of the room shoves everything out of it. You fight on the rim
    // and nothing can camp the centre — including the hostiles.
    case 'furnace_active':
      out.note = 'the centre pushes everything out';
      out.fields.push({
        kind: 'repulsor',
        center: { x: at.x, z: at.z },
        radius: 430,
        strength: 105,
        damping: 0.4,
        falloff: 1.55,
      });
      break;

    // A hull plate has torn loose: the fight gets GEOMETRY (large tetherable rocks, spawned through
    // the shipped terrain-anchor seam) plus a soft sag that keeps the debris drifting one way.
    case 'loose_plate':
      out.note = 'cover rocks, and a slow sag pulling them one way';
      out.cover = true;
      out.fields.push({
        kind: 'well',
        center: alongBearing(at, lean, 340),
        radius: 470,
        strength: 34,
        damping: 1.0,
        falloff: 1.15,
      });
      break;

    // Two shutters working against each other: one flank pulls, the opposite flank pushes, so the
    // whole room rakes bodies across a diagonal and no formation holds its shape.
    case 'shutter_alternating':
      out.note = 'one flank pulls, the opposite flank shoves';
      out.fields.push({
        kind: 'well',
        center: alongBearing(at, lean, 300),
        radius: 400,
        strength: 120,
        falloff: 1.2,
      });
      out.fields.push({
        kind: 'repulsor',
        center: alongBearing(at, lean, -300),
        radius: 400,
        strength: 132,
        falloff: 1.2,
      });
      break;

    // The flood lane closes: a directed current runs ACROSS the gate the wave pours out of, raking
    // arrivals sideways, and the flanks of that lane are salted with mines so the center corridor
    // stays open for arrivals while shoves and throws pay into either mined berm.
    case 'shutter_lane_close': {
      out.note = 'a cross-current sweeps the arrival lane, and the mouth is mined';
      out.fields.push({
        kind: 'cone',
        center: alongBearing(at, lane, 300),
        dir: { x: across.x, z: across.z },
        radius: 560,
        strength: 95,
        falloff: 1.15,
        halfAngleRad: 0.5,
        edgeSoftRad: 0.14,
      });
      const flank = alongBearing(at, lane, 185);
      const flankOffsets = [-185, -125, 125, 185];
      for (let i = 0; i < ARENA_MINE_MAX; i++) {
        const offset = flankOffsets[i] ?? ((i - (ARENA_MINE_MAX - 1) / 2) * 62);
        out.mines.push(point(flank, across.x * offset, across.z * offset));
      }
      break;
    }

    // An absorbent screen: near-zero pull, steady velocity damping. Inside it loose drift cushions
    // down rather than accelerating across the floor, while committed charges stay readable.
    case 'absorbent_screen':
      out.note = 'the whole room drinks momentum';
      out.fields.push({
        kind: 'well',
        center: { x: at.x, z: at.z },
        radius: 620,
        strength: 10,
        damping: 1.15,
        falloff: 1.05,
      });
      break;

    // The boss room bites: a heavy central pull you have to fly against, a repulsor berm on one
    // flank, a mined ring at knife range and cover to break line of sight. The loudest room, still
    // inside the two-slot budget.
    case 'boss': {
      if (bossRoom === 'wing_bank') {
        out.note = 'bank stone on the wing\'s bearing — one bank catches them';
        out.cover = true;
        out.fields.push({
          kind: 'well',
          center: alongBearing(at, lane, 180),
          radius: 280,
          strength: 70,
          falloff: 1.2,
        });
        break;
      }
      if (bossRoom === 'screen_wall') {
        out.note = 'a screen wall between you and the brawlers — shove it';
        out.cover = true;
        out.fields.push({
          kind: 'repulsor',
          center: alongBearing(at, lane, 150),
          radius: 220,
          strength: 160,
          falloff: 1.3,
        });
        break;
      }
      if (bossRoom === 'hold_close') {
        out.note = 'the room holds you; close on the ghosts';
        out.fields.push({
          kind: 'well',
          center: { x: at.x, z: at.z },
          radius: 340,
          strength: 90,
          damping: 1.8,
          falloff: 1.15,
        });
        break;
      }
      // FB-120 — the Foreman's lane. A cross-current sweeps the pass corridor sideways (crossing
      // the committed run is free, chasing head-on up it is a fight against the rake), and the
      // repulsor at the lane's end is the mirror the pass banks off — overshoot rebounds toward
      // the stern side instead of meeting the prow's reversal. One plate breaks the head-on line.
      if (bossRoom === 'mirror_lane') {
        out.note = 'a mirrored lane — cross the committed pass, work the stern';
        out.cover = true;
        out.fields.push({
          kind: 'cone',
          center: alongBearing(at, lane, 200),
          dir: { x: across.x, z: across.z },
          radius: 540,
          strength: 130,
          falloff: 1.1,
          halfAngleRad: 0.55,
          edgeSoftRad: 0.15,
        });
        out.fields.push({
          kind: 'repulsor',
          center: alongBearing(at, lane, 380),
          radius: 300,
          strength: 175,
          falloff: 1.25,
        });
        break;
      }
      // FB-120 — the Regent's furnace. The centre shoves everyone to the rim (the crown's front
      // half is plate — nobody camps its face), a rim current runs a racetrack that carries an
      // orbiting fighter around behind it, and the gate-facing approach inside the furnace is
      // salted: taking the face costs, going around is free.
      if (bossRoom === 'crown_furnace') {
        out.note = 'the furnace wears a crown — the middle shoves, the rim is plate to bank off';
        out.fields.push({
          kind: 'repulsor',
          center: { x: at.x, z: at.z },
          radius: 360,
          strength: 190,
          falloff: 1.45,
        });
        out.fields.push({
          kind: 'cone',
          center: alongBearing(at, across, 330),
          dir: { x: -lane.x, z: -lane.z },
          radius: 480,
          strength: 110,
          falloff: 1.1,
          halfAngleRad: 0.5,
          edgeSoftRad: 0.14,
        });
        const arc = alongBearing(at, lane, 190);
        for (let i = 0; i < ARENA_MINE_MAX; i++) {
          const offset = (i - (ARENA_MINE_MAX - 1) / 2) * 58;
          out.mines.push(point(arc, across.x * offset, across.z * offset));
        }
        break;
      }
      // SWARM-07 B3 — the Queen's nest. A soft pull toward the rear of the arrival lane (the
      // nest draws the fight toward the sacs), a repulsor berm on the lean flank to throw the
      // flood into, and cover rocks for ammunition — the rocks the lunges get fed.
      if (bossRoom === 'brood_nest') {
        out.note = 'the nest pulls toward the sacs — cover to break the flood, rocks to throw back';
        out.cover = true;
        out.fields.push({
          kind: 'well',
          center: alongBearing(at, lane, -240),
          radius: 480,
          strength: 62,
          damping: 0.9,
          falloff: 1.2,
        });
        out.fields.push({
          kind: 'repulsor',
          center: alongBearing(at, lean, 300),
          radius: 320,
          strength: 140,
          falloff: 1.25,
        });
        break;
      }
      // SWARM-07 B3 — the Tendril's coil field. A slow cross-breeze rakes the weave lanes
      // sideways (dodging WITH the drift is free, fighting it costs) and the cover rocks are
      // the ammunition: feed the committed pass a stone and the weave answers for itself.
      if (bossRoom === 'coil_field') {
        out.note = 'the weave field — a slow cross-breeze, and rocks to feed the committed pass';
        out.cover = true;
        out.fields.push({
          kind: 'cone',
          center: alongBearing(at, lane, 60),
          dir: { x: across.x, z: across.z },
          radius: 560,
          strength: 78,
          falloff: 1.15,
          halfAngleRad: 0.62,
          edgeSoftRad: 0.16,
        });
        break;
      }
      // W-COLOSSI (row 547) — the Nest Carrier's berth. The nest's own draught pulls the fight
      // toward the belly side of the room (the wasps launch off the flanks, so the pull is the
      // same direction the doors want you) while a slow vent-breeze rakes the lane sideways —
      // ride the draught or fight it, and the cover rocks are ammunition.
      if (bossRoom === 'nest_berth') {
        out.note = 'the berth pulls toward the belly — a vent-breeze rakes the launch lanes';
        out.cover = true;
        out.fields.push({
          kind: 'well',
          center: alongBearing(at, lane, -180),
          radius: 460,
          strength: 70,
          damping: 0.8,
          falloff: 1.2,
        });
        out.fields.push({
          kind: 'cone',
          center: alongBearing(at, lane, 40),
          dir: { x: across.x, z: across.z },
          radius: 520,
          strength: 64,
          falloff: 1.15,
          halfAngleRad: 0.58,
          edgeSoftRad: 0.15,
        });
        break;
      }
      // W-COLOSSI (row 547) — the Casket Worm's grave. Two counter-breezes rake the derelict
      // field in opposite drifts: the weave lanes slide under you one way and back the other,
      // and the drifting cover is the ammunition the middle cut is asking for.
      if (bossRoom === 'casket_field') {
        out.note = 'the grave drifts two ways — rocks to feed the middle cut';
        out.cover = true;
        out.fields.push({
          kind: 'cone',
          center: alongBearing(at, lane, -80),
          dir: { x: across.x, z: across.z },
          radius: 540,
          strength: 70,
          falloff: 1.15,
          halfAngleRad: 0.6,
          edgeSoftRad: 0.16,
        });
        out.fields.push({
          kind: 'cone',
          center: alongBearing(at, lane, 180),
          dir: { x: -across.x, z: -across.z },
          radius: 540,
          strength: 70,
          falloff: 1.15,
          halfAngleRad: 0.6,
          edgeSoftRad: 0.16,
        });
        break;
      }
      // W-COLOSSI (row 547) — the Furnace Maw's feeding rim. One repulsor bank shoves the
      // whole face outward — nobody stands in the mouth for free — and the mouth arc behind
      // it is salted, so the only cheap way in is the rim orbit the radiators open when they
      // come off. Cover rocks are what the cavity gets fed.
      if (bossRoom === 'maw_feed') {
        out.note = 'the mouth shoves — the rim orbit is free, and the cavity eats what you feed it';
        out.cover = true;
        out.fields.push({
          kind: 'repulsor',
          center: alongBearing(at, lane, 170),
          radius: 300,
          strength: 165,
          falloff: 1.3,
        });
        const mouth = alongBearing(at, lane, 260);
        for (let i = 0; i < ARENA_MINE_MAX; i++) {
          const offset = (i - (ARENA_MINE_MAX - 1) / 2) * 56;
          out.mines.push(point(mouth, across.x * offset, across.z * offset));
        }
        break;
      }
      // W-COLOSSI (row 547) — the Yardmaster's yard. The magnet core drags the whole room
      // inward through a ring of floating scrap: riding the pull is free, fighting it costs,
      // and the cover rocks are the same ammunition the ball is wearing.
      if (bossRoom === 'wreck_magnet') {
        out.note = 'the magnet drags the whole yard inward — everything loose ends up inside the pile';
        out.cover = true;
        out.fields.push({
          kind: 'well',
          center: { x: at.x, z: at.z },
          radius: 520,
          strength: 88,
          damping: 0.9,
          falloff: 1.2,
        });
        for (let i = 0; i < ARENA_MINE_MAX; i++) {
          const angle = spin + (i / ARENA_MINE_MAX) * TAU;
          out.mines.push(point(at, Math.cos(angle) * 240, Math.sin(angle) * 240));
        }
        break;
      }
      // W-COLOSSI (row 547) — the Adjudicator's gate. Two repulsor berms stand off either
      // flank of the arrival lane like seal rails coming down, and the mouth of the corridor
      // between them is salted — the gate literally closes behind you, and the corridor it
      // leaves is the honest way in.
      if (bossRoom === 'seal_gate') {
        out.note = 'the gate is welding shut — rails on the flanks, mines at the mouth, one honest corridor';
        out.cover = true;
        out.fields.push({
          kind: 'repulsor',
          center: point(alongBearing(at, lane, 230), across.x * 190, across.z * 190),
          radius: 240,
          strength: 155,
          falloff: 1.3,
        });
        out.fields.push({
          kind: 'repulsor',
          center: point(alongBearing(at, lane, 230), -across.x * 190, -across.z * 190),
          radius: 240,
          strength: 155,
          falloff: 1.3,
        });
        const mouth = alongBearing(at, lane, 300);
        for (let i = 0; i < ARENA_MINE_MAX; i++) {
          const offset = (i - (ARENA_MINE_MAX - 1) / 2) * 60;
          out.mines.push(point(mouth, across.x * offset, across.z * offset));
        }
        break;
      }
      // W-COLOSSI (row 547) — the Hive-hulk's shaft. A long pull runs down the shaft on the
      // lane axis and a slow cross-breeze rakes it, mines seeding the far mouth — the shaft
      // is a clean kill-lane with no cover but the hulk itself, and every coupling node that
      // comes off is something to throw down it.
      if (bossRoom === 'hive_shaft') {
        out.note = 'the shaft pulls long and rakes crosswise — the hulk is the only cover';
        out.fields.push({
          kind: 'well',
          center: alongBearing(at, lane, 240),
          radius: 540,
          strength: 82,
          damping: 0.8,
          falloff: 1.25,
        });
        out.fields.push({
          kind: 'cone',
          center: alongBearing(at, lane, 20),
          dir: { x: across.x, z: across.z },
          radius: 500,
          strength: 58,
          falloff: 1.15,
          halfAngleRad: 0.55,
          edgeSoftRad: 0.15,
        });
        const throat = alongBearing(at, lane, 380);
        for (let i = 0; i < ARENA_MINE_MAX; i++) {
          const offset = (i - (ARENA_MINE_MAX - 1) / 2) * 60;
          out.mines.push(point(throat, across.x * offset, across.z * offset));
        }
        break;
      }
      out.note = 'a heavy central pull, a berm on one flank, a mined ring and cover';
      out.cover = true;
      out.fields.push({
        kind: 'well',
        center: { x: at.x, z: at.z },
        radius: 560,
        strength: 150,
        damping: 0.7,
        falloff: 1.35,
      });
      out.fields.push({
        kind: 'repulsor',
        center: alongBearing(at, lean, 330),
        radius: 360,
        strength: 150,
        falloff: 1.3,
      });
      for (let i = 0; i < ARENA_MINE_MAX; i++) {
        const angle = spin + (i / ARENA_MINE_MAX) * TAU;
        out.mines.push(point(at, Math.cos(angle) * 205, Math.sin(angle) * 205));
      }
      break;
    }

    // An arenaPhase this file does not know is an INERT room, never a guessed one. A silently
    // wrong room is worse than the honest nothing the ten waves already had.
    default:
      return empty;
  }

  // PQ-133.04 R3: every authored Foundry phase carries the bank-room furniture on top of its
  // phase fields (which stay exactly as authored below). Unknown phases returned early — inert.
  if (arenaId === FOUNDRY_ARENA_ID) {
    out.toys = planFoundryToys({ phase, at, lane, across, spin, wave, seed, hall, machines });
    if (!hall && ruleset === 'block') clearBlockShutterStarts(out.toys);
  }

  return decorateBossRoom(finalizeInstall(out), bossRoom);
}

function decorateBossRoom(install, bossRoom) {
  if (!install || !bossRoom) return install;
  if (bossRoom === 'wing_bank') install.cover = true;
  return install;
}

// The roster's own heavy boundary (impulseKernel PQ-140.01): a press kills anything lighter outright.
const HEAVY_HULL_MASS = 150;

// Seconds a later round's field law waits after the round is planned: the intro plus the arrivals.
const ROUND_FIELD_BREATH_S = 6;

// Ambient arena wells steer the room without grind-priming ships into sympathetic bombs or
// exit-tumbling ships on boundary crossing. Player-deployed Wells keep full grind & exit hitstun.
const AMBIENT_WELL_CONSEQUENCES = Object.freeze({ grindPriming: false, exitHitstun: false });

function simTimeOf(state) {
  return Number.isFinite(state && state.simTime)
    ? state.simTime
    : Math.max(0, Number(state && state.tick) || 0) / 60;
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

function pressClockFor(toy, foundry) {
  if (!Number.isFinite(toy.cycleOriginS)) return undefined;
  const { forgeStroke, cycle, trap } = toy;
  return {
    originS: toy.cycleOriginS - foundry.machineStartedAt, trap: !forgeStroke,
    tellS: forgeStroke ? cycle.warningS : trap.tellS,
    surgeS: forgeStroke ? cycle.surgeS : trap.surgeS,
  };
}

function playerTeam(state) {
  const player = state && state.entities && state.playerId != null
    && typeof state.entities.get === 'function'
    ? state.entities.get(state.playerId)
    : null;
  return player && player.team != null ? player.team : 0;
}

// Keep a permutation, never the prior occupants. A spawn, death, reorder
// or ID change rebuilds the lexical order. Replacements with the same ID
// always use the new entity, including mixed 2 / "2" ties in roster order.
const arenaIds = [], arenaOrder = [], arenaRows = [], arenaKeys = [];
function sortArenaBodiesById(list) {
  const n = list.length;
  if (n < 2) return list;
  let changed = n !== arenaIds.length;
  for (let i = 0; i < n; i++) {
    if (arenaIds[i] !== list[i].id) changed = true;
    arenaRows[i] = list[i];
  }
  if (changed) {
    arenaIds.length = arenaOrder.length = arenaKeys.length = n;
    for (let i = 0; i < n; i++) {
      arenaIds[i] = list[i].id;
      arenaKeys[i] = String(list[i].id);
      arenaOrder[i] = i;
    }
    arenaOrder.sort((i, j) => {
      const a = arenaKeys[i], b = arenaKeys[j];
      return a < b ? -1 : a > b ? 1 : 0;
    });
  }
  for (let i = 0; i < n; i++) list[i] = arenaRows[arenaOrder[i]];
  arenaRows.length = 0;
  return list;
}

// The toys use String(id) order, not roster order. A numeric lane has
// unique sort keys, so gather once directly from it. For mixed IDs keep the
// roster tie-break (e.g. 2 and "2") and the unindexed Map/list fallback.
function snapshotToyBodies(state, shots) {
  const list = shots ? _arenaProjectileScratch : _arenaBodiesScratch;
  list.length = 0;
  const indexed = entityIndexFresh(state);
  const lane = indexed && (shots ? state.entityIndex.projectiles : state.entityIndex.shipLike);
  if (Array.isArray(lane)) {
    let numeric = true;
    for (const e of lane) {
      if (!e || e.alive === false || !e.pos) continue;
      if (!Number.isSafeInteger(e.id)) { numeric = false; break; }
      list.push(e);
    }
    if (numeric) return list;
  }
  list.length = 0;
  const order = !indexed && typeof state.entities?.values === 'function' ? 'map' : 'list';
  const rows = queryTypes(state, shots ? 'projectile' : ARENA_HULL_TYPES, _arenaTypeScratch, order);
  for (const e of rows) if (e.pos) list.push(e);
  rows.length = 0;
  return list;
}

function liveArenaBodies(state) {
  return sortArenaBodiesById(snapshotToyBodies(state, false));
}

// Only synchronous reads use this scratch. A toy can change a body's velocity
// before the very next toy sees it, so refresh the values on every visit.
const toyBody = { pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, mass: 0, radius: 0 };
function toyVelocity(entity, native = false) {
  const vel = entity.vel;
  const out = toyBody.vel;
  if (native && Number.isFinite(vel?.x) && Number.isFinite(vel.z)) {
    out.x = vel.x;
    out.z = vel.z;
  } else {
    out.x = finite(entity.vx, finite(vel?.x));
    out.z = finite(entity.vz, finite(vel?.z));
  }
  return out;
}

function bodySnapshot(entity, statuses) {
  const vel = toyVelocity(entity);
  return { id: entity.id, pos: entity.pos, vx: vel.x, vz: vel.z, statuses };
}

function writeVel(entity, vx, vz) {
  if (!entity) return;
  if (!entity.vel || typeof entity.vel !== 'object') entity.vel = { x: vx, z: vz };
  else {
    entity.vel.x = vx;
    entity.vel.z = vz;
  }
  entity.vx = vx;
  entity.vz = vz;
}

function toyBodyOf(entity, spec) {
  toyBody.pos.x = entity.pos?.x;
  toyBody.pos.z = entity.pos?.z;
  toyBody.mass = spec ? spec.mass : finite(entity.mass, ARENA_TOY_LIGHT_MASS);
  toyBody.radius = finite(entity.radius, ARENA_TOY_LIGHT_RADIUS);
  toyVelocity(entity, !!spec);
  return toyBody;
}

// A room solid is immovable. Stamped over the pilot (a later round's room is laid out around wherever
// the ship sits), it pinned the ship inside a fixed body: thrust built speed for a few frames, then the
// solver snapped the hull back to rest - the owner's round-2 "could not move" (player-truth m2-active,
// station solid at 2 u from the ship). Keep authored solids clear of the ship; when a toy starts exactly
// at the pilot, put it aft of current motion (or facing if stationary). The old +X tie-break placed the
// centered furnace in the first thrust path, where its camera projection covered the ship after takeoff.
// 64u remains the spawn-view margin; it is not a substitute for choosing a safe side of the pilot.
export const ROOM_SOLID_PILOT_CLEARANCE = 64;
function clearOfPilot(state, at, radius) {
  const pos = { x: at.x, z: at.z };
  const player = state && state.entities && typeof state.entities.get === 'function'
    ? state.entities.get(state.playerId)
    : null;
  if (!player || player.alive === false || !player.pos) return pos;
  const need = radius + (Number.isFinite(player.radius) ? player.radius : 10) + ROOM_SOLID_PILOT_CLEARANCE;
  const dx = pos.x - player.pos.x;
  const dz = pos.z - player.pos.z;
  const d = Math.hypot(dx, dz);
  if (d >= need) return pos;
  const vx = player.vel && Number.isFinite(player.vel.x) ? player.vel.x : 0;
  const vz = player.vel && Number.isFinite(player.vel.z) ? player.vel.z : 0;
  const speed = Math.hypot(vx, vz);
  const heading = Number.isFinite(player.rot) ? player.rot : 0;
  const fallback = speed > 0.5
    ? { x: -vx / speed, z: -vz / speed }
    : { x: -Math.cos(heading), z: -Math.sin(heading) };
  const ux = d > 1e-3 ? dx / d : fallback.x;
  const uz = d > 1e-3 ? dz / d : fallback.z;
  return { x: player.pos.x + ux * need, z: player.pos.z + uz * need };
}

/** R11: a ship of the round that chases the pilot through a room's fire is not lit by it; one he puts there is. */
function roomBurns(state, entity) {
  return entity.data?.runCohort !== 'survival'
    || readRecentImpulseProvenance(entity, state.tick | 0)?.actorId === state.playerId
    || readPlayerAssistChain(entity, state, { observeOnly: true }) != null;
}

// Each director registers in this order, ahead of the room listeners.
// Their update sites below stay explicit: some must release on an inactive run.
const ROOM_DIRECTORS = [
  ['_swarmEvents', createSwarmEventDirector],
  ['_legendaries', createSwarmLegendaryDirector],
  ['_cardTricks', createSwarmCardTricks],
  ['_callins', createSwarmCallinsDirector],
  ['_freight', createFreightLaneDirector],
  ['_floor', createSwarmFloorDirector],
  ['_hazards', createHazardTotemDirector],
  ['_launch', createLaunchTotemDirector],
];

export const survivalArena = {
  name: 'survivalArena',

  init(ctx) {
    this.destroy();
    this.state = ctx.state;
    this.bus = ctx.bus || null;
    this.registry = ctx.registry || null;
    this.ctx = ctx;
    this._unsubs = [];
    this._hall = null;
    this._space = null;
    this._reset();
    if (ctx.helpers) (ctx.helpers.lightAreas ||= new Map()).set('survivalArena', (put, putField, state) => {
      // The hall's unbacked currents and surging jaws, as this tick's machines left them.
      if (liveSurvivalRun(state)) for (const field of this._rowFields || []) putField(field, false);
    });
    for (const [key, create] of ROOM_DIRECTORS) {
      this[key] = create(ctx);
      this[key].init();
    }
    this._plateTheft = createPlateTheft(ctx);
    this._plateTheftPlan = null;
    this.foundryLevel = createFoundryLevel(this);
    this._freight.onShutterInWay(() => this.foundryLevel.raiseShutter());
    if (!this.bus || typeof this.bus.on !== 'function') return;
    this._unsubs.push(this.bus.on('run:wavePlanned', (p) => this._onWavePlanned(p)));
    this._unsubs.push(this.bus.on('swarm:floorPadBought', (sale) => {
      if (sale?.padId !== 'foundry-forge' || sale.kind !== 'forge' || !this._hall) return;
      const press = this._toys.find(toy => toy.id === 'foundry_start_press_ram');
      if (press) press.forgePending = true;
    }));
    this._unsubs.push(this.bus.on('physics:floorLanding', (p) => this._onBilletLanding(p)));
    this._unsubs.push(this.bus.on('tether:whipImpact', (p) => this._onBilletStrike(p)));
    this._unsubs.push(this.bus.on('physics:impact', (p) => this._onNativeRoomImpact(p)));
    this._unsubs.push(this.bus.on('physics:contactsCompleted', (p) => this._settleNativeRoomImpact(p)));
    this._unsubs.push(this.bus.on('run:waveCleared', (p) => {
      this._teardown('wave_cleared');
      this.foundryLevel.endRound(p?.wave ?? this.state.run?.wave);
    }));
    this._unsubs.push(this.bus.on('run:openingLessonReleased', () => {
      const deferred = this._deferredFields;
      this._deferredFields = null;
      if (deferred) this._installFields(deferred);
    }));
    this._unsubs.push(this.bus.on('run:ended', () => {
      this._teardown('run_ended');
      this.foundryLevel.forget();
    }));
    this._unsubs.push(this.bus.on('run:waveProgress', (p) => this.foundryLevel.noteProgress(p)));
    this._unsubs.push(this.bus.on('detonator:detonated', (p) => this.foundryLevel.noteBlast(p)));
    this._unsubs.push(this.bus.on('wreck:settled', (p) => this.foundryLevel.noteWreck(p)));
    // Mines report themselves as they land; this is the only way to know WHICH entities are ours.
    // `mines.releaseAll` would also take the player's own mines, so it is never called from here.
    this._unsubs.push(this.bus.on('mines:placed', (p) => this._onMinePlaced(p)));
    // fields._clearAll (sector change / new game / save load) empties the kernel under us. Drop the
    // bookkeeping so teardown never reports releasing something the kernel no longer holds.
    const forget = () => {
      this._forgetFields();
      if (this._lawId === POWERED_CONVEYOR_RULESET) this._teardown('world_changed');
    };
    this._unsubs.push(this.bus.on('sector:enter', forget));
    this._unsubs.push(this.bus.on('sector:exit', forget));
    this._unsubs.push(this.bus.on('save:loaded', forget));
  },

  destroy() {
    for (const [key] of ROOM_DIRECTORS) this[key]?.destroy();
    if (this._plateTheft) this._plateTheft.destroy();
    this._teardown('destroy');
    for (const off of this._unsubs || []) if (typeof off === 'function') off();
    this._unsubs = [];
  },

  newGame() {
    this._teardown('new_game');
    this.foundryLevel?.forget();
    this._plateTheftPlan = null;
  },

  diagnostics() {
    const toys = this._toys || [];
    return Object.freeze({
      wave: this._wave,
      phase: this._phase,
      note: this._note,
      lawId: this._lawId,
      fieldIds: (this._fieldIds || []).slice(),
      mineIds: (this._mineIds || []).slice(),
      coverEncounterId: this._encounterId,
      toyIds: toys.map((toy) => toy.id),
      toyCount: toys.length,
      hall: this._hall ? { at: { ...this._hall.hall.at }, solids: this._hall.ids.length } : null,
      plateTheft: this._plateTheft?.diagnostics() || null,
      toys: toys.map((toy) => ({
        id: toy.id,
        kind: toy.kind,
        verb: toy.verb,
        hazardType: toy.hazardType,
      })),
      // FB-022: live prop positions — the law follows the bodies, and so must anyone asking.
      propBodies: (this._roomSolids ? [...this._roomSolids] : [])
        .filter(([, e]) => e && e.data && e.data.propRole)
        .map(([toyId, e]) => ({
          toyId,
          propRole: e.data.propRole,
          alive: e.alive !== false,
          pos: e.pos ? { x: e.pos.x, z: e.pos.z } : null,
        })),
    });
  },

  // Law ticks plus authored toys. Helios with no toys stays a no-op. Toys are not a third
  // field slot — crushers and unmatched currents apply force here; shutters cut shots;
  // plates bank shots. A missing law id, or no live Survival run, is an immediate no-op.
  update(_dt, state) {
    const st = state || this.state;
    // Last step's currents and jaws; _tickToys puts back the ones still running.
    this._rowFields = [];
    // The legendary director ticks ahead of the survival gate on purpose: when the run is gone
    // it must still run once to release its field and drop its pending shoves.
    if (this._legendaries) this._legendaries.update(_dt, st);
    if (this._cardTricks) this._cardTricks.update();
    if (this._callins) this._callins.update(_dt, st);
    if (this._hazards) this._hazards.update(_dt, st);
    if (this._launch) this._launch.update(_dt);
    this._meltSpentBillets();
    if (!liveSurvivalRun(st)) return;
    if (this._cycleMachinery) {
      const system = this._fieldsSystem();
      if (system && typeof system.updateExternal === 'function') {
        const elapsed = simTimeOf(st) - (this._installedAt || 0);
        const cycle = stepPoweredConveyor(elapsed);
        // The surge factor rides INSIDE the per-tick write — a one-shot patch would die on the
        // next machinery update, and the authored strength coming back is the window's calm.
        const strength = cycle.strength === 0 ? 0
          : this._authoredStrength * this._surgeScale(ARENA_FIELD_SLOT_IDS[0]);
        const applied = system.updateExternal(ARENA_FIELD_SLOT_IDS[0], { strength });
        if (applied && this._lawId === POWERED_CONVEYOR_RULESET && this._conveyorPhase !== cycle.phase) {
          this._conveyorPhase = cycle.phase;
          if (cycle.phase === 'surge') this._emit('audio:cue', { id: 'sfx_field_deploy_cone', gain: 0.4 });
          const cue = cycle.phase === 'surge' ? 'Send a foe into the flow. The sides stay quiet.'
            : cycle.phase === 'calm' ? 'Power off. Cargo keeps moving.'
              : this._wave === 1 && elapsed < cycle.periodS
                ? resolveActionLabel(st, 'tether', { empty: 'Line' }) + ' to rope the stone or watch it bank.'
                : 'Line up a shot at the tilted plate.';
          this._emit('toast', { text: `Conveyor ${cycle.phase} · ${cue}`, kind: 'info', ttl: 2 });
        }
      }
    } else if (this._lawId === CRYO_ARENA_ID) {
      this._tickCryo(st);
    }
    this._releaseRoundFields(st);
    this.foundryLevel?.update(st);
    if (this._swarmEvents) this._swarmEvents.update(_dt, st);
    if (this._freight) this._freight.update(_dt, st);
    if (this._floor) this._floor.update(_dt, st);
    if (this._plateTheft) this._plateTheft.update(_dt);
    this._tickToys(_dt, st);
    if (this._lawId === LAGRANGE_ARENA_ID) this._lagrangeStar().tick(st, activeSwarmSpaceLevel(st), _dt);
    this._tickPlayerSlams(st);
    this._updateFoundryApproach(st);
    this._containHallScrap(st);
    this._containSpace(st, _dt);
  },

  /** The star this room is running. It goes with the round (_reset); how full it is stays on the run. */
  _lagrangeStar() {
    if (!Object.hasOwn(this, '_star') || !this._star) this._star = createLagrangeStar(this);
    return this._star;
  },

  /**
   * FOUNDRY-HALL-1: torn-off hull chips are presentation-weight debris that does not take part
   * in solid contacts, so on their own they drift straight through steel. In the closed hall a
   * chip that reaches the wall line is scrapped there instead of sailing on behind the wall.
   */
  _containHallScrap(state) {
    if (!this._hall || (state.tick | 0) % 6 !== 0) return;
    const hall = this._hall.hall;
    const remove = this.ctx && this.ctx.helpers && this.ctx.helpers.removeEntity;
    for (const e of arenaIndexedTypeRows(state, 'wrecks')) {
      if (!e || e.alive === false || e.type !== 'wreck' || !e.pos || !e.data) continue;
      if (e.data.collisionTearOff !== true && !e.data.fracturePiece) continue;
      if (foundryHallEnclosed(hall, e.pos.x, e.pos.z, 0)) continue;
      if (e.data.markerId || keepBreakupBody(state, e)) continue;
      if (typeof remove === 'function') remove(e.id, { reason: 'foundry_wall_scrap' });
      else e.alive = false;
    }
  },

  // ---- zero-g space levels -------------------------------------------------

  /**
   * Soft open-space containment. A pilot who leaves the buoyed rectangle is pushed back by a
   * bounded inward impulse through the one physics-authority seam — never teleported, never
   * heading-overwritten (R23). The alert names the boundary in plain words.
   */
  _containSpace(state, dt) {
    const level = activeSwarmSpaceLevel(state);
    if (!level) {
      this._setSpaceBoundaryAlert(false);
      return;
    }
    const safeDt = Number.isFinite(dt) && dt > 0 ? Math.min(dt, 0.05) : 1 / 60;
    if (level.arenaId === LAGRANGE_ARENA_ID) {
      this._containLagrangeGates(state, level, safeDt);
      return;
    }
    const player = state.entities && typeof state.entities.get === 'function'
      ? state.entities.get(state.playerId) : null;
    if (player && player.alive !== false && player.pos) {
      const limitX = Math.max(200, level.halfX - 120);
      const limitZ = Math.max(200, level.halfZ - 120);
      const dx = player.pos.x - level.at.x;
      const dz = player.pos.z - level.at.z;
      const overX = Math.abs(dx) - limitX;
      const overZ = Math.abs(dz) - limitZ;
      const out = overX > 0 || overZ > 0;
      this._setSpaceBoundaryAlert(out);
      if (out) {
        const nx = overX > 0 ? (dx > 0 ? -1 : 1) : 0;
        const nz = overZ > 0 ? (dz > 0 ? -1 : 1) : 0;
        const len = Math.hypot(nx, nz) || 1;
        const over = Math.max(overX, overZ);
        const spec = resolvePhysicsBodySpec(player);
        const mass = spec && Number.isFinite(spec.mass) ? spec.mass
          : (Number.isFinite(player.mass) ? player.mass : 1);
        // Restore 140 WU/s² plus a small speed-dependent brake; capped so a boost out is a
        // firm turn-back, not a wall.
        const accel = Math.min(320, 140 + Math.max(0, over) * 1.5);
        queuePhysicsImpulse(player, {
          x: (nx / len) * mass * accel * safeDt,
          y: 0,
          z: (nz / len) * mass * accel * safeDt,
        }, { tick: state.tick | 0, kind: 'space_boundary_restore', actorId: 'space_level' });
      }
    }
    if (((state.tick | 0) % 15) !== 0) return;
    // Loose dynamic debris is kept inside the same rectangle. This is a gentle turn-back, not
    // an ownership write: the body keeps its spin, its contacts and its mass.
    for (const lane of ['asteroids', 'wrecks']) {
      for (const entity of arenaIndexedTypeRows(state, lane)) {
        if (!entity || entity.alive === false || !entity.pos || entity.data?.roomOwner === ARENA_ROOM_OWNER) continue;
        if (!roomMayPush(entity)) continue;
        const dx = entity.pos.x - level.at.x;
        const dz = entity.pos.z - level.at.z;
        const overX = Math.abs(dx) - level.halfX;
        const overZ = Math.abs(dz) - level.halfZ;
        if (overX <= 0 && overZ <= 0) continue;
        const nx = overX > 0 ? (dx > 0 ? -1 : 1) : 0;
        const nz = overZ > 0 ? (dz > 0 ? -1 : 1) : 0;
        const len = Math.hypot(nx, nz) || 1;
        const mass = Number.isFinite(entity.mass) && entity.mass > 0 ? entity.mass : 1;
        const accel = Math.min(260, 90 + Math.max(overX, overZ));
        queuePhysicsImpulse(entity, {
          x: (nx / len) * mass * accel * safeDt,
          y: 0,
          z: (nz / len) * mass * accel * safeDt,
        }, { tick: state.tick | 0, kind: 'space_boundary_debris', actorId: 'space_level' });
      }
    }
  },

  /** The plates handle contact around the rim. The Jump-Rings leave their inbound lanes open. */
  _containLagrangeGates(state, level, dt) {
    let alert = false;
    for (const entity of arenaIndexedTypeRows(state, 'physicsDynamics')) {
      if (!entity || entity.alive === false || !entity.pos || entity.physicsBody?.dynamic === false) continue;
      if (entity.type !== 'ship' && entity.type !== 'drone'
        && entity.type !== 'asteroid' && entity.type !== 'wreck') continue;
      const pilot = entity.id === state.playerId;
      for (const gate of level.gates) {
        const dx = entity.pos.x - gate.pos.x;
        const dz = entity.pos.z - gate.pos.z;
        const { x, z } = gate.dir;
        // The open seam between the two plates is wider than the marked arrival runway.
        if (Math.abs(dx * z - dz * x) > gate.runwayWu + 120) continue;
        const outside = -(dx * x + dz * z);
        const outwardSpeed = -(entity.vel.x * x + entity.vel.z * z);
        const crossing = outside >= 0 || outside + outwardSpeed * dt >= 0;
        if (pilot && (crossing || (this._spaceBoundaryAlert && outside >= -60))) alert = true;
        if (!crossing) continue;
        const spec = resolvePhysicsBodySpec(entity);
        if (!spec?.dynamic) continue;
        // Catch a fast throw in the step that would cross the mouth, then keep restoring any
        // body already beyond it. The impulse leaves tangential and inbound motion free.
        const accel = Math.min(320, 140 + Math.max(0, outside) * 1.5);
        const impulse = spec.mass * (Math.max(0, outwardSpeed) * 1.2 + accel * dt);
        queuePhysicsImpulse(entity, { x: x * impulse, y: 0, z: z * impulse },
          { tick: state.tick | 0, kind: 'space_boundary_restore', actorId: 'space_level' });
        break;
      }
    }
    this._setSpaceBoundaryAlert(alert);
  },

  _setSpaceBoundaryAlert(active) {
    if (active === this._spaceBoundaryAlert) return;
    this._spaceBoundaryAlert = active;
    const key = 'space-boundary';
    this._emit('alert', active
      ? { key, sev: 'warn', text: 'Deep space — turn back', ttl: null }
      : { key, action: 'clear' });
  },

  _materializeSpaceLevel(level) {
    if (!level) return;
    if (this._space && this._space.level === level) return;
    if (this._space) this._releaseSpaceLevel('space_replaced');
    const record = { level, ids: [], solids: new Map() };
    this._space = record;
    this._buildShell(record);
    this._emit('survivalArena:spaceLevelBuilt', {
      arenaId: level.arenaId,
      at: { x: level.at.x, z: level.at.z },
      solids: record.ids.length,
      gates: (level.gates || []).map((gate) => ({ id: gate.id, gate: gate.gate, pos: { ...gate.pos } })),
    });
  },

  _buildShell(record) {
    this._standSolids(record, (record.hall || record.level).solids || []);
  },

  _standSolids(record, pieces) {
    const { hall } = record;
    for (const toy of pieces) {
      const id = hall ? roomSolidId(0, toy.id) : `space-level-${toy.id}`;
      const entity = this._spawnRoomSolid(toy, id, { clearPilot: false, hall });
      if (entity?.id == null) continue;
      record.ids.push(entity.id);
      record.solids.set(String(toy.id), entity);
      if (hall && toy.breach) record.patches.set(entity.id, entity);
    }
  },

  // Wave machines take precedence over the persistent shell in the slam
  // ledger. Releasing that shell must never retire another owner's body.
  _adoptSolids(record) {
    if (!record) return;
    for (const [key, solid] of record.solids) {
      if (solid && solid.alive !== false && !this._roomSolids.has(key)) this._roomSolids.set(key, solid);
    }
  },

  _retireSolids(record) {
    let n = 0;
    for (const id of record.ids) {
      const solid = this.state?.entities?.get?.(id);
      if (!solid || solid.alive === false || solid.data?.roomOwner !== ARENA_ROOM_OWNER) continue;
      solid.alive = false;
      n++;
    }
    for (const [key, solid] of record.solids) {
      if (this._roomSolids?.get(key) === solid) this._roomSolids.delete(key);
    }
    return n;
  },

  _releaseSpaceLevel(reason) {
    const record = this._space;
    if (!record) return 0;
    this._space = null;
    this._setSpaceBoundaryAlert(false);
    const state = this.state;
    const n = this._retireSolids(record);
    if (state && activeSwarmSpaceLevel(state) === record.level) forgetSwarmSpaceLevel(state);
    if (n > 0) this._emit('survivalArena:spaceLevelReleased', { reason, solids: n });
    return n;
  },

  // ---- install --------------------------------------------------------------

  _onWavePlanned(payload) {
    const currentRun = liveSurvivalRun(this.state);
    const plan = payload?.plan;
    const wave = Number.isInteger(payload?.wave) ? payload.wave : currentRun?.wave;
    const course = plannedSwarmCourse(currentRun, payload);
    if (plan?.waveId != null && !course) return;
    if (payload?.plan?.systemEvent?.id === 'foundry_plate_theft') {
      if (!currentRun || !['wave_intro', 'active'].includes(currentRun.phase)
        || payload.wave !== currentRun.wave) return;
      const previous = this._plateTheftPlan;
      if (previous && previous.token === currentRun.retireToken
        && previous.seed === currentRun.seed) return;
    }
    // A replayed wave-20 receipt cannot replace the bank that the pilot moved or
    // the escort stole. The normal next-wave/run teardown still releases it.
    if (payload?.wave === this._wave && this._plateTheft?.diagnostics()
      && this._plateTheftRunToken === this.state?.run?.retireToken) return;
    // Re-entrant: wave N+1 can never stack its room on top of wave N's.
    this._teardown('rearm');
    const state = this.state;
    const run = liveSurvivalRun(state);
    if (!run) return;
    if (!plan || plan.ok === false) return;
    const phase = plan.arenaPhase;
    if (typeof phase !== 'string' || phase.length === 0) return;
    const seed = Number.isInteger(run.seed) ? run.seed : 1;
    // FOUNDRY-HALL-1: a Foundry Swarm run is one fixed, closed hall. It is placed the first
    // time a round is planned and every later round is installed in the same room.
    if (this._hall && this._hall.hall !== activeFoundryHall(state)) this._releaseHall('hall_replaced');
    // Zero-g space levels are the open-space sibling of the Foundry hall: fixed once per run,
    // never re-anchored onto the pilot. The Foundry hall must never be created here.
    const spaceLevel = ensureSwarmSpaceLevel(state);
    if (spaceLevel && this._space && this._space.level !== spaceLevel) this._releaseSpaceLevel('space_replaced');
    const hall = spaceLevel ? null : ensureFoundryHall(state);
    if (hall) this.foundryLevel?.startStage(wave);
    // The hall persists, but each round owns the press's warmup/warning/surge clock.
    if (hall && this._hall) this._hall.machineStartedAt = null;
    const roomAnchor = spaceLevel ? spaceLevel.at : hall ? hall.at : playerAnchor(state);

    const laneGate = dominantGate(plan);
    const install = planArenaInstall({
      arenaPhase: phase,
      arenaId: run.arenaId,
      ruleset: run.ruleset,
      wave,
      seed,
      anchor: roomAnchor,
      laneGate,
      hall,
      machines: plan.roomMachines ?? course?.room.machines ?? null,
      bossRoom: plan.swarm && plan.swarm.bossRoom ? plan.swarm.bossRoom : null,
      // The seeded event card — an event round pre-places the objects the event needs, so the
      // mid-wave spend lands on a room already shaped for it (the inevitability is placement).
      swarmEvent: run.ruleset === 'swarm'
        ? swarmEventFor({ arenaId: run.arenaId, wave, seed })
        : null,
    });
    if (hall) install.at = { x: hall.at.x, z: hall.at.z };
    if (spaceLevel) install.at = { x: spaceLevel.at.x, z: spaceLevel.at.z };
    const screenGate = plan.packages?.find(pkg => pkg.enemyId === 'pd_screen_escort')?.gateGroup;
    const contestedPlateId = preparePlateTheftRoom(install, {
      run, plan, anchor: hall ? hall.at : playerAnchor(state), bearing: gateBearing(screenGate || laneGate),
    });

    this._wave = wave;
    this._phase = install.phase;
    this._note = install.note;
    this._arenaId = run.arenaId;
    const conveyor = run.ruleset === POWERED_CONVEYOR_RULESET && run.arenaId === FOUNDRY_ARENA_ID;
    this._lawId = conveyor ? POWERED_CONVEYOR_RULESET : (isLawArena(run.arenaId) ? run.arenaId : null);
    this._installedAt = simTimeOf(state);
    this._cycleMachinery = conveyor;
    this._authoredStrength = 0;
    this._cryoRoom = run.arenaId === CRYO_ARENA_ID ? install : null;
    // FB-022: each prop pocket remembers its docked spot and its vented charge. The pocket
    // rides the live body while the body is away — a bounded window, not a moved law.
    this._cryoVents = new Map();
    if (this._cryoRoom && this._cryoRoom.props) {
      for (const role of ['coolant', 'heat']) {
        const spot = this._cryoRoom.props[role] && this._cryoRoom.props[role][0];
        if (spot) {
          this._cryoVents.set(role, {
            toyId: role === 'coolant' ? 'coolant_tank' : 'heat_manifold',
            home: { x: spot.x, z: spot.z },
            charge: CRYO_PROP_VENT_TICKS,
            weatherRead: { alive: true, docked: true, active: true, charge: CRYO_PROP_VENT_TICKS },
            weatherSeen: new Set(),
          });
        }
      }
    }
    this._cryoShocked = new Set();
    if (this._cycleMachinery) {
      const cone = install.fields.find((f) => f.kind === 'cone') || install.fields[0];
      this._authoredStrength = conveyor ? cone.poweredStrength
        : (cone && Number.isFinite(cone.strength) ? cone.strength : 0);
    }
    this._installedFields = Array.isArray(install.fields) ? install.fields.slice() : [];
    // The opening lesson is a still room: one hostile, one rock, nothing drifting. The room's
    // law (a sag, a shove) arrives with the pack — otherwise it drags the furniture into the
    // lone hostile before the pilot has touched a key and the round plays itself.
    // Every later Swarm round opens the same way: the room's law waits out the arrival breath, so a rock
    // the field would sling is not already flying into the next pack before the pilot can see it.
    this._deferredUntil = null;
    if (plan.openingLesson && wave <= 1) this._deferredFields = install.fields;
    else if (wave > 1 && run.ruleset === 'swarm' && Array.isArray(install.fields) && install.fields.length > 0) {
      this._deferredFields = install.fields;
      this._deferredUntil = simTimeOf(state) + ROUND_FIELD_BREATH_S;
    } else this._installFields(install.fields);
    this._installMines(install.mines);
    // The closed hall's walls and machines ARE the cover: no loose cover rocks are scattered
    // around the pilot (they would land wherever the pilot stood, walls included).
    this._installCover(!hall && !spaceLevel && (install.cover || run.ruleset === 'swarm'), wave);
    this._installToys(install);
    // The hall is built once per run, before the round's own machines, and never shoved aside
    // for the pilot: a wall piece moved off its seat would open a gap in the room.
    if (hall) this._materializeHall(hall);
    // The zero-g level's static hulls are built once per run and persist across waves.
    if (spaceLevel) this._materializeSpaceLevel(spaceLevel);
    this._materializeRoom(this._toys, wave);
    if (hall) this._adoptSolids(this._hall);
    if (spaceLevel) this._adoptSolids(this._space);
    if (contestedPlateId) {
      this._plateTheftRunToken = run.retireToken;
      this._plateTheftPlan = { token: run.retireToken, seed: run.seed };
      this._plateTheft?.arm(this._roomSolids.get(contestedPlateId), install.plateTheftExit);
    }
    if (conveyor && wave === 1) this._installConveyorWorkpiece(install.fields[0]);
    // The event director inherits the room it will spend through: the frame the install placed
    // against, and the field specs it may later surge (their authored strengths are the calm it
    // restores, not a re-read).
    if (this._swarmEvents) {
      this._swarmEvents.setFrame(swarmEventFrame({
        at: install.at || playerAnchor(state) || { x: 0, z: 0 },
        laneGate,
        seed,
        wave,
      }));
      this._swarmEvents.setInstalledFields(this._installedFields);
    }
    // The director selects Foundry traffic, Exchange traffic or the Cryo delivery.
    // In the hall it runs through its own portals, tunnel to tunnel.
    if (this._freight) {
      this._freight.arm({
        arenaId: run.arenaId,
        at: hall ? hall.freightLane.at : install.at || playerAnchor(state) || { x: 0, z: 0 },
        ...(hall ? { halfLength: hall.freightLane.halfLength } : {}),
        installedAt: this._installedAt,
        wave,
        seed,
      });
    }
    // A01-04 — the wall-gun pads and THE CRATE are Foundry furniture, not a wave law: they arm
    // on every helios_core install beside the lane and self-clear on any other arenaId.
    if (this._floor) {
      this._floor.arm({
        arenaId: run.arenaId,
        at: install.at || playerAnchor(state) || { x: 0, z: 0 },
        installedAt: this._installedAt,
        wave,
        seed,
        rooms: this.foundryLevel.shopRooms(wave),
      });
    }
    this._emit('survivalArena:installed', {
      wave,
      arenaId: run.arenaId,
      ...(plan.waveId ? { waveId: plan.waveId } : {}),
      lawId: this._lawId,
      arenaPhase: install.phase,
      note: install.note,
      fields: this._fieldIds.length,
      mines: install.mines.length,
      cover: install.cover,
      toys: this._toys.length,
      toyIds: this._toys.map((toy) => toy.id),
      // PQ-133.04 R3: authored room solids (count + frame extent). Camera-law inputs only —
      // the renderer consumer stays with its controller.
      solids: this._roomIds.length,
      frame: authoredRoomFrame(this._toys),
      // PQ-133.08: the render layer's room dressing needs the finalized geometry, not counts —
      // field specs carry kind/center/strength so a pylon can stand where the force is, and toy
      // specs carry a/b/pos/anvil/dir/cycle so the shutter bars, crusher jaws and current mouths
      // animate on the SAME authored clocks the sim is ticking (`installedAtSim` anchors them).
      fieldSpecs: this._installedFields.map((spec) => ({ ...spec })),
      toySpecs: this._toys.map((toy) => ({ ...toy })),
      installedAtSim: this._installedAt,
      ...(hall ? { foundryMachineStartedAt: this._hall.machineStartedAt ?? null } : {}),
      // PQ-133.09: the cryo/storm rooms carry authored shape BEYOND fields+toys — the thermal
      // quadrant map, prop positions, the insulated island's radius, the storm pylon ring and
      // the relay seed poses. Passing the finished install's own keys keeps the render layer
      // in phase with the law instead of re-deriving (or guessing) the room.
      // Zero-g space levels need the renderer to anchor its stage on the same fixed room and
      // to omit every deck plane. Null on every other arena.
      spaceLevel: spaceLevel ? {
        at: { x: spaceLevel.at.x, z: spaceLevel.at.z },
        halfX: spaceLevel.halfX,
        halfZ: spaceLevel.halfZ,
        omitDeck: true,
        floorGravity: false,
        token: spaceLevel.token,
        arenaId: spaceLevel.arenaId,
      } : null,
      roomSpec: {
        at: install.at ? { x: install.at.x, z: install.at.z } : null,
        thermal: install.thermal ? { ...install.thermal } : null,
        islandRadius: Number.isFinite(install.islandRadius) ? install.islandRadius : null,
        fieldRadius: Number.isFinite(install.fieldRadius) ? install.fieldRadius : null,
        props: install.props ? {
          coolant: (install.props.coolant || []).map((p) => ({ x: p.x, z: p.z })),
          heat: (install.props.heat || []).map((p) => ({ x: p.x, z: p.z })),
        } : null,
        pylons: Array.isArray(install.pylons)
          ? install.pylons.map((n) => ({ id: n.id, pos: { x: n.pos.x, z: n.pos.z } }))
          : null,
        relays: Array.isArray(install.relays)
          ? install.relays.map((n) => ({ id: n.id, pos: { x: n.pos.x, z: n.pos.z }, phase: n.phase }))
          : null,
      },
    });
  },

  _fieldsSystem() {
    return this.registry && typeof this.registry.get === 'function'
      ? this.registry.get('fields')
      : null;
  },

  _installFields(specs) {
    if (!specs || specs.length === 0) return;
    const system = this._fieldsSystem();
    if (!system || typeof system.registerEnvironmental !== 'function') return;
    const createdAt = simTimeOf(this.state);
    for (const spec of specs) {
      // Ambient arena wells (loose_plate, shutter_slow, absorbent_screen, etc.) steer the room
      // without grind-priming ships into sympathetic bombs or exit-tumbling ships on boundary crossing.
      // Player-deployed Wells keep full grind priming and exit hitstun.
      const record = system.registerEnvironmental({
        ...spec,
        ...(spec.kind === 'well' && !spec.wellConsequences ? { wellConsequences: AMBIENT_WELL_CONSEQUENCES } : {}),
        createdAt,
      });
      if (record === null || record === undefined) continue;
      if (!this._fieldIds.includes(spec.id)) this._fieldIds.push(spec.id);
    }
  },

  _installMines(spots) {
    if (!spots || spots.length === 0) return;
    if (!this.bus || typeof this.bus.emit !== 'function') return;
    const team = playerTeam(this.state);
    for (const spot of spots) {
      if (!Number.isFinite(spot.x) || !Number.isFinite(spot.z)) continue;
      this.bus.emit('mines:placeRequest', {
        ownerId: ARENA_MINE_OWNER,
        pos: { x: spot.x, z: spot.z },
        team,
        armDelayS: ARENA_MINE_ARM_DELAY_S,
      });
    }
  },

  _onMinePlaced(payload) {
    if (!payload || payload.ownerId !== ARENA_MINE_OWNER) return;
    if (payload.mineId == null) return;
    if (!this._mineIds.includes(payload.mineId)) this._mineIds.push(payload.mineId);
  },

  _installToys(install) {
    this._toys = acceptedToys(install);
  },

  _installCover(wanted, wave) {
    if (!wanted) return;
    if (!this.bus || typeof this.bus.emit !== 'function') return;
    const state = this.state;
    const anchor = playerAnchor(state);
    // Distinct kind/shape so the many `encounter:*` consumers (world.js:2573 frontier rumours,
    // prospectorLadderFsm:563 claim threats, claims.js defence receipts) all fall through their own
    // guards. This is cover geometry, not a scripted encounter.
    const encounterId = `survival-arena-w${Number.isInteger(wave) ? wave : 0}`;
    this._encounterId = encounterId;
    this.bus.emit('encounter:telegraph', {
      encounterId,
      kind: 'survival_arena',
      shape: 'survival_arena',
      arcadeLayout: state?.run?.ruleset === 'swarm',
      arenaSeed: state?.run?.seed,
      pos: { x: anchor.x, z: anchor.z },
      sectorId: (state && state.world && state.world.currentSectorId) || null,
    });
  },

  // ---- teardown -------------------------------------------------------------

  _teardown(reason) {
    this._setFoundryApproach(null);
    // FOUNDRY-HALL-1: the hall outlives its rounds. Between rounds of the same run it stays
    // standing, and it stays behind the Run Over screen too (the room does not vanish under a
    // dying pilot); a new game, a new run, a destroyed system or a reset world takes it down.
    const keepHall = (reason === 'wave_cleared' || reason === 'rearm' || reason === 'run_ended')
      && this._hall && this._hall.hall === activeFoundryHall(this.state);
    if (!keepHall) this._releaseHall(reason);
    // The zero-g level's static hulls outlive their rounds for the same reason the hall does.
    const keepSpace = (reason === 'wave_cleared' || reason === 'rearm' || reason === 'run_ended')
      && this._space && this._space.level === activeSwarmSpaceLevel(this.state);
    if (!keepSpace) this._releaseSpaceLevel(reason);
    if (this._plateTheft) this._plateTheft.clear(reason);
    // The director calms first: a surge mid-window restores authored strengths onto fields that
    // still exist, and its own pulse field unregisters before the room's ledger clears.
    if (this._swarmEvents) this._swarmEvents.teardown(reason);
    // The legendary director calms with the room: pending shoves and the Heart well release on
    // wave clear / run end / new game. Purchases are untouched — they live on the run record.
    if (this._legendaries) this._legendaries.teardown(reason);
    if (this._callins) this._callins.teardown(reason);
    if (this._freight) this._freight.teardown(reason);
    if (this._floor) this._floor.teardown(reason);
    // NXB-019 — a swarm wave clear is a preparation interval: the cover the player displaced
    // and the wrecks/supplies it left are the next round's terrain, not trash. Fields, mines
    // and room solids are per-wave law and still release; anchor rocks retain their bodies
    // (ownership releases so the next install re-adopts or tops up honestly).
    const betweenRounds = reason === 'wave_cleared'
      && liveSurvivalRun(this.state)?.ruleset === 'swarm';
    const released = {
      fields: this._releaseFields(),
      mines: this._releaseMines(),
      cover: this._releaseCover(betweenRounds),
      solids: this._releaseRoom(reason, betweenRounds),
    };
    const had = released.fields > 0 || released.mines > 0 || released.cover || released.solids > 0;
    const phase = this._phase;
    const wave = this._wave;
    const arenaId = this._arenaId;
    this._reset();
    if (had) {
      this._emit('survivalArena:released', {
        wave, arenaPhase: phase, reason, arenaId, ...released,
      });
    }
  },

  _releaseFields() {
    const ids = this._fieldIds || [];
    if (ids.length === 0) return 0;
    const system = this._fieldsSystem();
    let n = 0;
    if (system && typeof system.unregisterExternal === 'function') {
      for (const id of ids) if (system.unregisterExternal(id)) n++;
    }
    this._fieldIds = [];
    return n;
  },

  /** Kernel already emptied by fields._clearAll — drop the ids without pretending to release them. */
  _forgetFields() {
    this._fieldIds = [];
  },

  _releaseMines() {
    const ids = this._mineIds || [];
    this._mineIds = [];
    const state = this.state;
    if (ids.length === 0 || !state || !state.entities || typeof state.entities.get !== 'function') {
      return 0;
    }
    let n = 0;
    for (const id of ids) {
      const mine = state.entities.get(id);
      if (!mine || mine.alive === false) continue;
      // Only ever our own mines: never `mines.releaseAll`, which would take the player's too.
      const owner = mine.ownerId != null ? mine.ownerId : (mine.data && mine.data.ownerId);
      if (owner !== ARENA_MINE_OWNER) continue;
      mine.alive = false;
      n++;
    }
    return n;
  },

  _releaseCover(retainAnchors = false) {
    const encounterId = this._encounterId;
    this._encounterId = null;
    if (!encounterId) return false;
    if (!this.bus || typeof this.bus.emit !== 'function') return false;
    // MANDATORY pair: terrainAnchors only releases rock ownership on this event (terrainAnchors.js
    // :112). Without it the cover rocks keep their 900s TTL and accumulate across waves.
    // NXB-019 — under the swarm ruleset a wave clear is a preparation interval, not the end of
    // the room: ownership still releases (the next wave's telegraph re-adopts what survives in
    // the bubble and tops up what was destroyed), but the bodies keep their authored TTL
    // instead of taking the 45 s aftermath sweep. Run end, newGame and destroy resolve without
    // the flag — those genuinely sweep the room.
    this.bus.emit('encounter:resolved', {
      encounterId,
      kind: 'survival_arena',
      shape: 'survival_arena',
      outcome: 'cleared',
      retainAnchors: retainAnchors === true,
      sectorId: (this.state && this.state.world && this.state.world.currentSectorId) || null,
    });
    return true;
  },

  /**
   * FB-022: the coolant tank and heat manifold are live bodies; the pocket rides the body.
   * At its dock a prop's pocket is the authored room; displaced, it vents a bounded charge —
   * a thrown tank cools a window of a hot quadrant, then is spent inert debris. A dead body's
   * pocket is gone. The occupancy field marker follows the pocket.
   */
  _syncCryoProps(state) {
    const room = this._cryoRoom;
    if (!room || !room.props || !this._cryoVents) return;
    const system = this._fieldsSystem();
    let slot = 0;
    for (const [role, vent] of this._cryoVents) {
      const slotId = ARENA_FIELD_SLOT_IDS[slot++];
      const body = this._roomSolids.get(vent.toyId);
      const alive = body && body.alive !== false && body.pos
        && Number.isFinite(body.pos.x) && Number.isFinite(body.pos.z);
      if (!alive) {
        room.props[role] = [];
        this._readCryoWeather(vent, role, { alive: false, docked: false, active: false, charge: vent.charge });
        continue;
      }
      const dx = body.pos.x - vent.home.x;
      const dz = body.pos.z - vent.home.z;
      const displaced = dx * dx + dz * dz > CRYO_PROP_HOME_EPS * CRYO_PROP_HOME_EPS;
      if (role === 'heat') {
        room.props[role] = [{ x: body.pos.x, z: body.pos.z, radius: body.data?.hazardReach || 90 }];
      } else if (!displaced) {
        vent.charge = CRYO_PROP_VENT_TICKS;
        room.props[role] = [{ x: vent.home.x, z: vent.home.z }];
      } else if (vent.charge > 0) {
        vent.charge -= 1;
        room.props[role] = [{ x: body.pos.x, z: body.pos.z }];
      } else {
        room.props[role] = [];
      }
      this._readCryoWeather(vent, role, { alive: true, docked: !displaced,
        active: room.props[role].length > 0, charge: vent.charge });
      if (system && typeof system.updateExternal === 'function') {
        const center = room.props[role][0] || vent.home;
        system.updateExternal(slotId, { center: { x: center.x, z: center.z } });
      }
    }
  },

  /**
   * PRI-11e — the room reports what its portable weather just did, once per transition per
   * installed prop: a tank leaving its berth is the cold front, the pocket ending is the
   * front passed. The cue is a fact receipt; the announcer (swarmJuice) owns the words.
   */
  _readCryoWeather(vent, role, current) {
    const seen = vent.weatherSeen || (vent.weatherSeen = new Set());
    const cue = readCryoWeatherCue(vent.weatherRead, current, role, seen);
    vent.weatherRead = current;
    if (!cue) return;
    seen.add(cue.id);
    this._emit('swarm:cryoWeather', { cue: cue.id, role, wave: this._wave });
  },

  cryoRoomForWave(wave) {
    return this._wave === wave && this._cryoRoom?.active ? this._cryoRoom : null;
  },

  // A released container can supply the cold half of one real impact. Use
  // the same immune gate, exposure latch, proc cost and response as the plume.
  deliverCryoParcel(target, parcel, lock) {
    const room = this.cryoRoomForWave(12);
    const state = this.state;
    if (!room || !target?.pos || !parcel?.pos || !lock || lock.expiresTick <= state.tick
      || lock.statusId !== CRYO_LOCK_STATUS_ID || this._cryoShocked.has(target.id)
      || (target.type !== 'ship' && target.type !== 'drone')) return false;
    const friendly = target.id === state.playerId || target.isPlayer === true
      || !isHostileToPlayer(target, state.entities.get(state.playerId)?.team ?? 0, state);
    const zone = cryoZoneAt(room, target.pos, friendly);
    const burning = state.combat?.entities?.[target.id]?.statuses?.[BURNING_STATUS_ID];
    if (zone !== 'hot' && zone !== 'shock' && !(burning?.expiresTick > state.tick)) return false;
    const kernel = getCombatKernel(this.ctx);
    const runtime = ensureCombatant(state, target, kernel.catalog);
    if (!runtime || runtime.immunityTags?.includes('thermal_immune')) return false;
    const shock = resolveThermalShock(bodySnapshot(target, [lock.statusId, BURNING_STATUS_ID]), {
      lineage: createCryoRoomLineage(state.tick, state), sourcePos: parcel.pos,
    });
    if (!shock?.ok) return false;
    this._spendCryoShock(target, runtime, kernel, shock, state.tick);
    return true;
  },

  _tickCryo(state) {
    const room = this._cryoRoom;
    const ctx = this.ctx;
    if (!room || !ctx || !ctx.state || ctx.state !== state) return;
    this._syncCryoProps(state);
    this._chillRows(room);
    const bodies = liveArenaBodies(state);
    const lineage = createCryoRoomLineage(state?.tick, state);
    const kernel = getCombatKernel(ctx);
    const tick = Number.isInteger(state.tick) ? state.tick : 0;
    for (let i = 0; i < bodies.length; i++) {
      const entity = bodies[i];
      const player = state.entities.get(state.playerId);
      const friendly = entity.id === state.playerId || entity.isPlayer === true
        || !isHostileToPlayer(entity, player?.team ?? 0, state);
      const zone = cryoZoneAt(room, entity.pos, friendly);
      const wantsHot = zone === 'hot' || zone === 'shock';
      if (!wantsHot) this._cryoShocked?.delete(entity.id);
      if (zone === 'outside' || zone === 'insulated') {
        if (zone === 'insulated') {
          const runtime = state.combat?.entities?.[entity.id];
          const active = runtime?.statuses?.[CRYO_LOCK_STATUS_ID];
          const pending = runtime?.pendingStatuses;
          const fromRoom = active?.attackerId === CRYO_ARENA_ID || (!active && pending?.some(status =>
            status?.id === CRYO_LOCK_STATUS_ID && status.attackerId === CRYO_ARENA_ID));
          // Warm islands restore room-chilled grip. External Cryo Locks keep their owner.
          if (fromRoom && !pending?.some(status => status?.id === CRYO_LOCK_STATUS_ID && status.attackerId !== CRYO_ARENA_ID)) {
            kernel.statuses.clear(entity, runtime, CRYO_LOCK_STATUS_ID, 'cryo_insulated');
          }
        }
        continue;
      }
      // A resolved shock consumes its source statuses once for this stay in the overlap.
      // Re-applying both every tick would turn a single thermal reaction into an impulse loop.
      const alreadyShockedThisExposure = !!(this._cryoShocked && this._cryoShocked.has(entity.id));
      if (zone === 'shock' && alreadyShockedThisExposure) continue;

      const runtime = ensureCombatant(state, entity, kernel.catalog);
      if (!runtime) continue;
      const cryo = runtime.statuses && runtime.statuses[CRYO_LOCK_STATUS_ID];
      const burning = runtime.statuses && runtime.statuses[BURNING_STATUS_ID];
      const hasPending = (id) => Array.isArray(runtime.pendingStatuses)
        && runtime.pendingStatuses.some((status) => status && status.id === id);
      const wantsCold = zone === 'cold' || zone === 'shock';
      if (wantsCold && !hasPending(CRYO_LOCK_STATUS_ID)
        && (!cryo || cryo.expiresTick <= tick + CRYO_LOCK_REFRESH_LEAD_TICKS)) {
        kernel.statuses.schedule(entity, runtime, {
          id: CRYO_LOCK_STATUS_ID,
          stacks: 1,
          durationTicks: CRYO_LOCK_DURATION_TICKS,
        }, { attackerId: CRYO_ARENA_ID });
      }
      // Burning stacks are gameplay damage. Refresh only after expiry so standing in one hot
      // pocket cannot build three stacks just by ticking the arena system. The hot/cold overlap
      // does not schedule a burn: D4 would refuse it behind the cold, and the overlap's own
      // reaction is resolved below from the room's geometry.
      if (wantsHot && zone !== 'shock' && !burning && !hasPending(BURNING_STATUS_ID) && roomBurns(state, entity)) {
        kernel.statuses.schedule(entity, runtime, {
          id: BURNING_STATUS_ID,
          stacks: 1,
          durationTicks: BURNING_STATUS_DURATION_TICKS,
        }, { attackerId: CRYO_ARENA_ID });
      }

      // The zone already supplies its side of the reaction. The kernel owns
      // the live stacks, so the shock resolver only needs the pair's presence.
      // Resolve before the immunity and prior-lock gates: a reaction still
      // spends the room's shared lineage budget even when no kick is applied.
      const locked = cryo?.expiresTick > tick;
      if ((!wantsCold && !locked) || (!wantsHot && !(burning?.expiresTick > tick))) continue;
      const shock = resolveThermalShock(bodySnapshot(entity, SHOCK_PAIR), { lineage, sourcePos: room.at });
      if (!shock?.ok || alreadyShockedThisExposure || !locked
        || (Array.isArray(runtime.immunityTags) && runtime.immunityTags.includes('thermal_immune'))) continue;
      this._spendCryoShock(entity, runtime, kernel, shock, tick);
    }
  },

  /** The room's cold slows the light enemies; its heat burns the ones the pilot put there. */
  _chillRows(room) {
    const flame = burnOf({ statuses: [{ id: BURNING_STATUS_ID }] });
    this._rows()?.visit(room.at, Math.hypot(CRYO_HALF_X, CRYO_HALF_Z), (t, i) => {
      const zone = cryoZoneAt(room, { x: t.x(i), z: t.z(i) });
      if (zone === 'cold' || zone === 'shock') t.mire(i, slowOf(CRYO_LOCK_STATUS_ID));
      else if (zone === 'hot' && t.claimed(i)) t.burn(i, flame.seconds, flame.heat);
    });
  },

  _spendCryoShock(entity, runtime, kernel, shock, tick) {
    kernel.statuses.clear(entity, runtime, CRYO_LOCK_STATUS_ID, 'thermal_shock');
    kernel.statuses.clear(entity, runtime, BURNING_STATUS_ID, 'thermal_shock');
    const bodySpec = resolvePhysicsBodySpec(entity);
    const mass = bodySpec && Number.isFinite(bodySpec.mass) ? bodySpec.mass : 1;
    const impulse = shock.impulse;
    const shoved = impulse && queuePhysicsImpulse(entity, { x: impulse.x * mass, y: 0, z: impulse.z * mass }, {
      tick, kind: 'cryo_thermal_shock', actorId: CRYO_ARENA_ID,
    });
    const subsystemPulse = shock.subsystemPulse;
    if (subsystemPulse) {
      kernel.pulseSubsystem(entity.id, subsystemPulse.id, subsystemPulse.pulse, { attackerId: CRYO_ARENA_ID });
    }
    if (this._cryoShocked) this._cryoShocked.add(entity.id);
    if (shoved) {
      this._emit('swarm:cryoWeather', { cue: 'thermal_shock', wave: this._wave, entityId: entity.id,
        position: { x: entity.pos.x, z: entity.pos.z }, radius: entity.radius, direction: impulse });
    }
  },

  _releaseRoundFields(state) {
    if (!this._deferredFields || !Number.isFinite(this._deferredUntil)) return;
    if (simTimeOf(state) < this._deferredUntil) return;
    const machineStartedAt = this._hall && this._hall.machineStartedAt;
    if (this._hall && (!Number.isFinite(machineStartedAt) || simTimeOf(state) - machineStartedAt < 6)) return;
    const deferred = this._deferredFields;
    this._deferredFields = null;
    this._deferredUntil = null;
    for (const toy of this._toys || []) {
      if (!toy || toy.id == null) continue;
      const solid = this._roomSolids && this._roomSolids.get(String(toy.id));
      if (solid && solid.data) delete solid.data.roomMachineDormant;
    }
    this._installFields(deferred);
  },

  /** The room's prop bodies; rows run into them as into any solid. */
  roomProps() {
    return [...(this._roomSolids?.values() || [])].filter((e) => e?.type === 'prop');
  },

  /** The light enemies' door, only while there are any. */
  _rows() {
    const pack = this.ctx?.helpers?.pack;
    return pack?.any() ? pack : null;
  },

  /** What a jaw does to the rows: the same verdict as a hull, and in Swarm only for what the pilot put there. */
  _crushRows(frame, toy, step, state) {
    const run = liveSurvivalRun(state);
    const swarm = !!run && isSwarmRuleset(run.ruleset);
    const reach = (toy.radius || 0) + (toy.anvilRadius || 0);
    this._rows()?.visit(toy.pos, reach, (t, i) => {
      const b = t.world.body;
      const body = { pos: { x: t.x(i), z: t.z(i) }, vel: { x: b.VX[i], z: b.VZ[i] }, mass: 1 / (b.INVM[i] || 1), radius: b.RAD[i] };
      if (!stepCrusherFrame(frame, body, step, false)?.crushed) return;
      const sprung = toy.trapAttackerId === state.playerId && frame.clock.trap === true;
      if (swarm && !t.claimed(i) && !sprung) return;
      t.hit(i, b.HULL[i] + b.SHIELD[i], LIGHT_CRASH, sprung);
    });
  },

  _tickToys(dt, state) {
    this._rowFields = [];
    const toys = this._toys;
    if (!toys || toys.length === 0) return;
    // The opening lesson is a still room: the crushers and currents that shove bodies arrive
    // with the room's fields, when the lesson releases the pack — not before the first key.
    const roomStill = this._deferredFields != null;
    const step = Number.isFinite(dt) && dt > 0 ? dt : ARENA_TOY_DT;
    const elapsed = simTimeOf(state) - (this._installedAt || 0);
    const foundry = this._hall;
    let plan = this._machines;
    if (!plan || plan.toys !== toys || plan.still !== roomStill || plan.fields !== this._installedFields) {
      this._machines = plan = roomMachines(toys, this._installedFields, roomStill);
    }
    // Snapshot before any callback can destroy a shutter or spawn a shot.
    const { machines, needsBodies, needsProjectiles } = plan;
    _arenaBodiesScratch.length = _arenaProjectileScratch.length = 0;
    const bodies = needsBodies ? liveArenaBodies(state) : _arenaBodiesScratch;
    const projectiles = needsProjectiles ? snapshotToyBodies(state, true) : _arenaProjectileScratch;
    let shotsSorted = false;
    // The swallow branch truncates and refills _throatScratch within its own iteration;
    // clear it every tick so a no-swallow tick cannot pin the last swallow room's entities.
    _throatScratch.length = 0;
    if (foundry && state.run?.phase === 'active' && foundry.machineStartedAt == null) {
      // The start press is a machine, not a wave law: its clock starts when the round is live so
      // the first warning lands 12 s after first control (CX-181 §2 A).
      foundry.machineStartedAt = simTimeOf(state);
      this._emit('foundry:machineClock', { startedAt: foundry.machineStartedAt });
    }

    for (const toy of machines) {
      if (toy.kind === 'crane') {
        if (foundry && state.run?.phase === 'active' && Number.isFinite(foundry.machineStartedAt)) {
          this._tickCrane(toy, state, foundry);
        }
        continue;
      }
      // The Escapement is a hall ram on its own beat: the crusher law, kept out of the press voice.
      if (toy.kind === 'crusher' || toy.kind === 'escapement') {
        const ram = toy.ram === true;
        const radial = toy.fieldKind === 'well';
        const nativePull = radial || ram;
        const foundryPress = toy.hallPress === true && foundry;
        // The presses and the Escapement are hall machines: they rest until the round is live
        // and then run on the hall's machine clock, the one the Foundry set draws them on.
        const hallMachine = foundryPress || (toy.kind === 'escapement' && foundry);
        if (hallMachine && foundry.machineStartedAt == null) continue;
        const crusherElapsed = hallMachine ? simTimeOf(state) - foundry.machineStartedAt : elapsed;
        // R13-6: the start press also bites what enters its bed (the trap keeps its own clock).
        const pressClock = foundryPress && toy.trap
          ? this._tickPressTrap(toy, foundry, state, crusherElapsed) : undefined;
        const clock = crusherPhase(toy, crusherElapsed, pressClock);
        // LOOK-6: the press speaks on its own phase edges (audio-only, out of the replay hash).
        if (toy.pressId != null) emitFoundryPressCues(toy, clock.phase, this.bus);
        if (ram && clock.phase !== 'surge') continue;
        const frame = prepareCrusher(toy, crusherElapsed, clock);
        const swallows = radial && toy.swallow === true;
        let candidates = ram ? arenaDynamicBodies(state) : bodies;
        if (swallows) {
          // The throat pulls and eats loose rocks and wrecks by the same law as hulls.
          const all = _throatScratch;
          all.length = 0;
          for (let b = 0; b < bodies.length; b++) all.push(bodies[b]);
          for (const [lane, type] of THROAT_MATTER) {
            for (const rock of arenaIndexedTypeRows(state, lane)) {
              if (!rock || rock.type !== type
                || rock.alive === false || !rock.pos || rock.data?.roomOwner === ARENA_ROOM_OWNER
                || !roomMayPush(rock)) continue;
              all.push(rock);
            }
          }
          candidates = all;
        }
        if (this._rows() && clock.phase === 'surge') {
          if (!ram && frame.fields) this._rowFields.push(frame.fields[0]);
          this._crushRows(frame, toy, step, state);
        }
        const ramReachSq = ram ? (toy.radius + toy.anvilRadius) ** 2 : 0;
        for (const entity of candidates) {
          // A ship aboard a haul has no body: asking for its spec would give it one.
          if (ram && (!entity?.pos || entity.alive === false || entity.physicsBody === false
              || entity.type === 'projectile' || entity.type === 'fx' || entity.type === 'pickup'
              || (entity.pos.x - toy.pos.x) ** 2 + (entity.pos.z - toy.pos.z) ** 2 > ramReachSq)) continue;
          const spec = nativePull ? resolvePhysicsBodySpec(entity) : null;
          if (nativePull && (!spec?.dynamic || entity.flags?.docked || (entity.id === state.playerId && state.ui?.docked))) continue;
          const body = toyBodyOf(entity, spec);
          const next = stepCrusherFrame(frame, body, step, nativePull);
          if (next && nativePull) {
            const dvx = next.vel.x - body.vel.x;
            const dvz = next.vel.z - body.vel.z;
            if (dvx !== 0 || dvz !== 0) {
              // The native owner applies the pull. It must not replace the
              // pilot's previous throw provenance with room attribution.
              deliverContinuousImpulseInto(state, entity, {
                x: dvx * body.mass, z: dvz * body.mass,
              }, { kind: 'arena_throat' }, step, _throatImpulseResult);
            }
          } else if (next) {
            writeVel(entity, next.vel.x, next.vel.z);
          }
          // The verdict the room used to throw away: surge-phase jaws meeting a body at
          // crumple speed. The bite is the terrain-crumple law's own reading, credited to
          // whoever set the body moving — the hazard is a weapon the physics aims. The ram
          // is the same law with a body: surge + a centre inside `anvilRadius` (CX-181 §2 A).
          if (swallows) this._throatStep(entity, toy, step, state);
          else if (next?.crushed) this._crushBody(entity, toy, next, state);
        }
      } else if (toy.kind === 'furnace' && this.ctx) {
        // An annulus around the planetoid, including both authored edges.
        // The lip marker's circle is presentation data.
        const kernel = getCombatKernel(this.ctx);
        const innerSq = toy.innerRadius ** 2;
        const outerSq = toy.outerRadius ** 2;
        // Rows burn by the room's rule for its own cohort: only what the pilot put here.
        const flame = burnOf({ statuses: [{ id: BURNING_STATUS_ID }] });
        this._rows()?.visit(toy.sourceCenter, toy.outerRadius, (t, i) => {
          const distanceSq = (t.x(i) - toy.sourceCenter.x) ** 2 + (t.z(i) - toy.sourceCenter.z) ** 2;
          if (distanceSq >= innerSq && distanceSq <= outerSq && t.claimed(i)) t.burn(i, flame.seconds, flame.heat);
        });
        for (const entity of bodies) {
          const distanceSq = (entity.pos.x - toy.sourceCenter.x) ** 2 + (entity.pos.z - toy.sourceCenter.z) ** 2;
          if (!(distanceSq >= innerSq && distanceSq <= outerSq)) continue;
          if (!roomBurns(state, entity)) continue;
          if (burnsUp(state, entity)) burnUp(kernel, state, entity, { kind: 'planet_reentry', id: LAGRANGE_ARENA_ID });
          if (entity.alive === false) continue;
          const runtime = ensureCombatant(state, entity, kernel.catalog);
          if (!runtime || runtime.statuses?.[BURNING_STATUS_ID]
            || runtime.pendingStatuses?.some(status => status?.id === BURNING_STATUS_ID)) continue;
          // One ordinary exposure burns at the status's own periodic cadence,
          // and only an expired burn can be reacquired while still inside.
          kernel.statuses.schedule(entity, runtime, {
            id: BURNING_STATUS_ID, stacks: 1, durationTicks: BURNING_STATUS_DURATION_TICKS,
          }, { attackerId: LAGRANGE_ARENA_ID });
        }
      } else if (toy.kind === 'current') {
        const activeFields = currentFields(toy);
        if (activeFields) this._rowFields.push(activeFields[0]);
        for (let b = 0; b < bodies.length; b++) {
          const entity = bodies[b];
          const body = toyBodyOf(entity);
          const acc = currentCarry(toy, body, activeFields);
          writeVel(entity, body.vel.x + acc.ax * step, body.vel.z + acc.az * step);
        }
      } else if (toy.kind === 'shutter') {
        // PQ-133.04 Stage C: a MATERIALIZED shutter is an authoritative dynamic physics body.
        // The room commands it through the SG-02 membrane and never touches its pose, never
        // predictively deletes shots — contact truth belongs to physics and its receipt owners.
        const solidEntity = toy.id != null ? this._roomSolids.get(String(toy.id)) : null;
        if (solidEntity && solidEntity.alive !== false) {
          this._commandShutter(toy, solidEntity, elapsed, state);
          continue;
        }
        if (!shotsSorted) {
          sortArenaBodiesById(projectiles);
          shotsSorted = true;
        }
        for (let p = 0; p < projectiles.length; p++) {
          const shot = projectiles[p];
          if (shot.alive === false) continue;
          const vel = toyVelocity(shot);
          const speed = Math.hypot(vel.x, vel.z);
          if (!(speed > 0)) continue;
          const look = Math.max(speed * step, 40);
          const inv = 1 / speed;
          const to = {
            x: shot.pos.x + vel.x * inv * look,
            z: shot.pos.z + vel.z * inv * look,
          };
          if (shutterCutsLine(toy, shot.pos, to)) shot.alive = false;
        }
      }
    }
  },

  /**
   * R13-6: the start press's trap. Returns the press's phase clock — undefined
   * until the first trap, then the cycle restarted at the trap stamp with the trap's short tell and
   * surge as its first stroke (crusherPhase / stepCrusher take it as their `clock`).
   *
   * From `trap.armS` into the live round, outside a warning or a surge, the trap trips when a body
   * starts qualifying inside the press bed (the machine's full footprint around the anvil): moving
   * at `trap.minSpeedWuS` or more, and either a hostile ship/drone or any body whose fresh impulse
   * provenance names the pilot. The pilot never trips it. "Starts qualifying" is an edge kept on
   * the toy, so a hull loitering in the bed fires one stroke, not a stroke every second. The state
   * lives on the toy record and is driven by state.simTime only.
   */
  _tickPressTrap(toy, foundry, state, machineElapsed) {
    const trap = toy.trap;
    const now = simTimeOf(state);
    let clock = pressClockFor(toy, foundry);
    const inside = toy.trapInside || (toy.trapInside = new Set());
    const seen = _pressTrapSeenScratch;
    seen.clear();
    const playerId = state.playerId;
    const team = playerTeam(state);
    const tick = state.tick | 0;
    const anvilX = finite(toy.anvil && toy.anvil.x, 0);
    const anvilZ = finite(toy.anvil && toy.anvil.z, 0);
    const minSpeedSq = trap.minSpeedWuS * trap.minSpeedWuS;
    const trapRun = liveSurvivalRun(state);
    const swarmRoom = !!(trapRun && isSwarmRuleset(trapRun.ruleset));
    const candidates = arenaDynamicBodies(state);
    let tripped = false;
    let bedPlayerActorId = null;
    for (const entity of candidates) {
      if (!entity || entity.type === 'projectile' || entity.type === 'fx' || entity.type === 'pickup') continue;
      const pos = entity.pos;
      if (!pos || Math.abs(pos.x - anvilX) > trap.bedHalfX || Math.abs(pos.z - anvilZ) > trap.bedHalfZ
          || entity.alive === false || entity.id === playerId || entity.flags?.docked) continue;
      // The native velocity first, as the ram's own pull reads it; `vx/vz` can be a stale mirror.
      const vel = entity.vel;
      const nativeVel = Number.isFinite(vel?.x) && Number.isFinite(vel.z);
      const vx = nativeVel ? vel.x : finite(entity.vx, 0);
      const vz = nativeVel ? vel.z : finite(entity.vz, 0);
      if (vx * vx + vz * vz < minSpeedSq) continue;
      const provenance = playerId != null
        ? readRecentImpulseProvenance(entity, tick, trap.provenanceTicks, true) : null;
      const playerCaused = provenance?.actorId === playerId;
      const hostile = (entity.type === 'ship' || entity.type === 'drone')
        && (entity.team != null ? entity.team : 0) !== team;
      if (!hostile && !playerCaused) continue;
      // R11: in Swarm only player-moved hulls die in a hazard, so the press never slams on a
      // hostile it would not kill.
      if (swarmRoom && !playerCaused
        && readPlayerAssistChain(entity, state, { observeOnly: true }) == null) continue;
      if (playerCaused) bedPlayerActorId = playerId;
      seen.add(entity.id);
      if (!inside.has(entity.id)) tripped = true;
    }
    // A light enemy the pilot sent into the bed springs it too (outside Swarm, any that is fast enough).
    this._rows()?.visit({ x: anvilX, z: anvilZ }, Math.hypot(trap.bedHalfX, trap.bedHalfZ), (t, i) => {
      const b = t.world.body;
      if (Math.abs(t.x(i) - anvilX) > trap.bedHalfX || Math.abs(t.z(i) - anvilZ) > trap.bedHalfZ
        || b.VX[i] * b.VX[i] + b.VZ[i] * b.VZ[i] < minSpeedSq || (swarmRoom && !t.claimed(i))) return;
      if (t.claimed(i)) bedPlayerActorId = playerId;
      const id = `light:${i}:${t.world.mark.GEN[i]}`;
      seen.add(id);
      if (!inside.has(id)) tripped = true;
    });
    inside.clear();
    for (const id of seen) inside.add(id);
    if ((!tripped && !toy.forgePending) || machineElapsed < trap.armS) return clock;
    if (crusherPhase(toy, machineElapsed, clock).phase !== 'calm') return clock;
    // Never truncate a stroke already in progress. The Forge buys a full, dangerous
    // stroke at the first calm, with exactly the lamp and warning the pilot knows.
    toy.forgeStroke = !!toy.forgePending;
    toy.forgePending = false;
    toy.trapAtS = toy.forgeStroke ? null : now;
    toy.cycleOriginS = now;
    // The trap's kill credit belongs to the pilot when anything the pilot threw or whipped is in
    // the bed inside the provenance window — the victim itself, or the separate body that sprang
    // the trap. An uncaused trip explicitly clears the prior stroke's credit.
    toy.trapAttackerId = toy.forgeStroke ? null : bedPlayerActorId;
    toy.trapAttackerTick = tick;
    clock = pressClockFor(toy, foundry);
    // The renderer's press and lamp follow the restarted clock; the hall's other machines keep
    // `machineStartedAt`.
    this._emit('foundry:machineClock', {
      startedAt: now, trapTellS: clock.tellS, trapSurgeS: clock.surgeS,
      machineStartedAt: foundry.machineStartedAt,
    });
    return clock;
  },

  // The bridge crane, on the hall's machine clock. The trolley leaves the hoist house at the rail's
  // far end with a billet clamped under it, carries it down the rail to the drop (the room moves the
  // clamped body; the physics owner carries a gameplay move of a floor body across the floor and the
  // clamp keeps its height), hangs it, and lets go. The whistle, clamp and floor stencil follow this
  // body, including when the pilot ropes it off the trolley anywhere along the run: the pilot's line
  // on the clamped load opens the jaws on the next tick, so the rope snatches the billet and never
  // pulls against the trolley. A snatched billet is no longer the crane's drop: it leaves the
  // clearance with the clamp and comes down to the ships' plane on the line (the physics owner's carry).
  //
  // In a staged round with the hot crane the loads are white-hot (billetGoesThrough). The first keeps the
  // clock above. After that there is no rest: one leaves as soon as none is in play (_hotLoadInPlay) and the
  // trolley is home, and it drops at the near end of the rail. `toZ` is where along the rail a load is let go.
  _tickCrane(toy, state, foundry) {
    const now = simTimeOf(state);
    const crane = this._crane ??= { body: null, loads: [], taken: new WeakSet(), serial: 0, toZ: 0, homeAt: now,
      nextAt: foundry.machineStartedAt + toy.firstS, departedAt: now, releaseAt: now, warned: false };
    const hot = !!this.foundryLevel?.stage()?.room.includes('hot_crane');
    const load = crane.body;
    if (load?.data.craneHeld) {
      const lines = load.alive !== false ? getCombatKernel(this.ctx)?.attachments?.listForEntity(load.id, true) : null;
      const stolen = !!lines?.some(line => line.targetId === load.id && line.targetGeneration === load.occupantGeneration
        && (line.controllerId ?? line.ownerId) === state.playerId);
      if (!stolen && load.alive !== false && now < crane.releaseAt) {
        const seatZ = toy.pos.z + foundryCraneTrolleyZ(now - crane.departedAt, toy.stockZ, crane.toZ);
        if (Math.abs(load.pos.z - seatZ) > 1e-3) load.pos.z = seatZ;
        // The stencil lights for the last `warnS` of the hold, where the billet will land.
        if (!crane.warned && now >= crane.releaseAt - toy.warnS) this._warnCrane(crane);
        return;
      }
      load.data.craneHeld = false;
      if (stolen) {
        delete load.data.craneClearance;
        crane.taken.add(load);
      }
      crane.homeAt = now + toy.travelS * (toy.pos.z + toy.stockZ - load.pos.z) / toy.stockZ;
      crane.nextAt = hot ? crane.homeAt : now + toy.restS;
      this._emit('foundry:craneRelease', { entityId: load.id, stolen: !!stolen, x: load.pos.x, z: load.pos.z, at: now });
      return;
    }
    const call = this._craneCall;
    if (now < (call ? crane.homeAt : crane.nextAt) || (hot && !call && this._hotLoadInPlay(crane, state))) return;
    // The trolley takes on the next billet inside the hoist house and sets off down the rail.
    const near = call ? call.near : hot && crane.serial > 0;
    crane.toZ = near ? FOUNDRY_HOT_CRANE.nearDropZ - FOUNDRY_CRANE.z : 0;
    this._reclaimCraneLoad(crane, toy);
    const stock = { x: toy.pos.x, z: toy.pos.z + toy.stockZ };
    const whiteHot = call?.hot ?? hot;
    const body = this._spawnRoomSolid({ ...FOUNDRY_BILLET, pos: stock, craneClearance: toy.clearance,
      ...(whiteHot && { burnsThrough: FOUNDRY_HOT_CRANE.spentBy }) },
      roomSolidId(this._wave, `billet-${++crane.serial}`), { clearPilot: false });
    if (!body) { crane.nextAt = crane.homeAt = now + 1; return; }
    this._craneCall = null;
    this._roomIds.push(body.id);
    this._roomSolids.set(FOUNDRY_BILLET.id, body);
    crane.loads.push(body);
    crane.body = body;
    crane.departedAt = now;
    const travelS = toy.travelS * (toy.stockZ - crane.toZ) / toy.stockZ;
    crane.releaseAt = now + travelS + toy.holdS;
    crane.warned = false;
    this._emit('foundry:craneLoad', { entityId: body.id, x: stock.x, z: stock.z, dropX: toy.pos.x,
      dropZ: toy.pos.z + crane.toZ, departAt: now, arriveAt: now + travelS, wave: this._wave,
      ...(whiteHot && { whiteHot }) });
  },

  /**
   * Send a load now, whatever the crane's clock says: it leaves as soon as the clamp is empty and the trolley
   * is home. `near` lets it go at the near end of the rail, and `hot` makes it white-hot (else it is what the
   * round's crane brings). One call waits at a time and the newest stands. False when this room has no crane.
   */
  callCrane({ near = false, hot } = {}) {
    if (!this._toys.some(toy => toy.kind === 'crane')) return false;
    this._craneCall = { near, hot };
    return true;
  },

  /**
   * Is a white-hot load still the pilot's to use? On his Rope it is. Off it, it is until it is spent, or lost:
   * gone, behind a shut wall, or taken once and then left further off than he can see (FOUNDRY_HOT_CRANE.lostAt).
   * One he has never touched waits for him where it was let go.
   */
  _hotLoadInPlay(crane, state) {
    const pilot = state.entities.get(state.playerId);
    if (!pilot) return true;
    const rope = state.player.tether;
    const joined = pilotReach(state);
    let inPlay = false;
    for (const load of crane.loads) {
      if (load.alive === false || load.data.billetSpent) continue;
      if (rope?.active && rope.targetId === load.id) {
        crane.taken.add(load);
        inPlay = true;
      } else if ((!joined || joined(load.pos)) && (!crane.taken.has(load)
        || Math.hypot(load.pos.x - pilot.pos.x, load.pos.z - pilot.pos.z) <= FOUNDRY_HOT_CRANE.lostAt)) inPlay = true;
    }
    return inPlay;
  },

  /**
   * As the trolley sets off, the crane clears its drop and its deck: a billet still lying on the
   * drop melts down where it lies (the next load never lands on it), and past `maxLoads` on the deck
   * the oldest melts too. Only loose billets: never one on a line or on the clamp.
   */
  _reclaimCraneLoad(crane, toy) {
    const loads = crane.loads;
    for (let i = loads.length - 1; i >= 0; i--) if (loads[i].alive === false) loads.splice(i, 1);
    const lines = getCombatKernel(this.ctx).attachments;
    for (let i = 0; i < loads.length;) {
      const old = loads[i];
      const onDrop = Math.hypot(old.pos.x - toy.pos.x, old.pos.z - toy.pos.z - crane.toZ) < 2 * toy.radius;
      if ((onDrop || loads.length >= toy.maxLoads) && !old.data.craneHeld
        && lines.listForEntity(old.id, true).length === 0) {
        this._meltBillet(old);
      } else i++;
    }
  },

  /**
   * A billet melts down where it lies: the body leaves the room and `foundry:billetReclaimed` tells
   * the Foundry set to sink it glowing into the deck under a slag flash and the audio to melt it.
   * The one path for the crane clearing its deck and for a billet spent on its blow.
   */
  _meltBillet(billet) {
    if (!billet || billet.alive === false) return;
    billet.alive = false;
    const loads = this._crane?.loads;
    const at = loads ? loads.indexOf(billet) : -1;
    if (at >= 0) loads.splice(at, 1);
    const slot = this._roomIds.indexOf(billet.id);
    if (slot >= 0) this._roomIds.splice(slot, 1);
    if (this._roomSolids.get(FOUNDRY_BILLET.id) === billet) this._roomSolids.delete(FOUNDRY_BILLET.id);
    this._emit('foundry:billetReclaimed', { entityId: billet.id, x: billet.pos.x, z: billet.pos.z,
      radius: billet.radius, wave: this._wave });
  },

  /**
   * One billet, one blow: a billet that has landed its blow is spent. It melts at the room's next
   * tick, never inside the bus dispatch that delivered the blow (the Line's other readers of the same
   * receipt and the rest of a drop's footprint still see the body they were handed). A spent billet
   * lands no second blow.
   */
  _spendBillet(billet) {
    if (billet.data.billetSpent) return;
    billet.data.billetSpent = true;
    (this._spentBillets ??= []).push(billet);
  },

  _meltSpentBillets() {
    const spent = this._spentBillets;
    if (!spent || spent.length === 0) return;
    this._spentBillets = null;
    for (const billet of spent) this._meltBillet(billet);
  },

  /** The drop warning: the floor stencil and siren, and Kiln's line the first time in a run. */
  _warnCrane(crane) {
    const body = crane.body;
    crane.warned = true;
    this._emit('foundry:craneWarning', { entityId: body.id, x: body.pos.x, z: body.pos.z,
      radius: body.radius, releaseAt: crane.releaseAt, wave: this._wave });
    // Once per hall: the hall record outlives its rounds and is rebuilt only for a new run.
    const hall = this._hall;
    if (hall && !hall.craneLineSaid && !kilnSilentFor(this.state, this._wave)) {
      hall.craneLineSaid = true;
      this._emit('voice:say', { channel: 'objective', id: 'foundry:crane:first', text: KILN_CRANE_LINE,
        ttl: 4, speakerName: 'Kiln' });
    }
  },

  // The billet comes down hard: the crane's own drop, or a throw landing. Every hull its footprint
  // lands on, out to that hull's own edge, takes the billet's verdict, and then the billet is spent.
  // A billet on a line never lands a blow by settling; its blows on a line are strikes (_onBilletStrike).
  // A white-hot one flattens the small ones and is spent only by a hull it does not go through.
  _onBilletLanding(landing) {
    const state = this.state;
    if (state?.run?.arenaId !== FOUNDRY_ARENA_ID || !landing) return;
    const billet = state.entities?.get(landing.entityId);
    if (!billet || billet.alive === false || billet.type !== 'prop' || billet.data?.propRole !== 'billet'
      || billet.data.craneHeld || billet.data.billetSpent
      || getCombatKernel(this.ctx)?.attachments?.listForEntity(billet.id, true)?.length) return;
    if (billet === this._crane?.body && billet.data.craneClearance != null) {
      delete billet.data.craneClearance;
      this._emit('foundry:craneDrop', { entityId: billet.id, x: landing.x, z: landing.z,
        speed: landing.speed, radius: billet.radius, wave: this._wave });
    }
    let landed = false;
    const hullOrder = state.entities && typeof state.entities.values === 'function' ? 'map' : 'list';
    for (const entity of queryTypes(state, ARENA_HULL_TYPES, _arenaTypeScratch, hullOrder)) {
      if (!entity || entity.alive === false || (entity.type !== 'ship' && entity.type !== 'drone') || !entity.pos) continue;
      const dx = entity.pos.x - landing.x, dz = entity.pos.z - landing.z;
      const reach = billet.radius + finite(entity.radius, 0);
      const through = billetGoesThrough(billet, entity);
      if (dx * dx + dz * dz <= reach * reach && this._billetBlow(billet, entity, state.playerId) && !through) landed = true;
    }
    this._rows()?.visit({ x: landing.x, z: landing.z }, billet.radius, (t, i) => {
      t.hit(i, t.world.body.HULL[i] + t.world.body.SHIELD[i], LIGHT_CRASH, true);
      if (!billet.data.burnsThrough) landed = true;
    });
    if (landed) this._spendBillet(billet);
  },

  // A pilot's line swings or throws the billet into a hull. This is the Line's own whip read
  // (masslineImpacts follows only the pilot's line and the throw it just let go, so the pilot who
  // last held the billet is the pilot), judged by isBilletStrike: the billet itself moving at
  // `strikeSpeed` or faster and meeting a live ship or drone at that speed. A hull that drives into
  // a slow billet is not struck by it. The blow spends the billet, unless it goes on through that hull. Most of
  // those die first by the haul's own rule, which gives the load its speed back (collisionConsequences._haulBreak).
  _onBilletStrike(hit) {
    const state = this.state;
    if (state?.run?.arenaId !== FOUNDRY_ARENA_ID || !hit) return;
    const billet = state.entities?.get(hit.targetId);
    const entity = state.entities?.get(hit.victimId);
    if (!isBilletStrike(hit, billet, entity) || billet.data.billetSpent) return;
    const ballTag = hit.slung === true ? HAUL_THROW_TAG : HAUL_BALL_TAG;
    const through = billetGoesThrough(billet, entity);
    if (this._billetBlow(billet, entity, state.playerId, hit.approach, ballTag) && !through) this._spendBillet(billet);
  },

  /**
   * The billet's one verdict on a hostile ship or drone, credited to `attackerId`: a boss loses
   * `bossHullShare` of its hull and fights on; any other hull is flattened. It replaces the Line's
   * own whip packet and the contact's craft damage for the same strike (isBilletStrike), so it never
   * stacks. The verdict lands whole at the hull's centre: plate arcs and armoured prows read a contact
   * point, and this blow is authored, never shed. `approach` is the way the billet came in, and
   * `ballTag` is there when it came in on the pilot's Rope or let go of it: his ball, not the room's drop.
   */
  _billetBlow(billet, entity, attackerId, approach = null, ballTag = null) {
    const state = this.state;
    const player = state.entities.get(state.playerId);
    if (!player || !entity || entity.alive === false || (entity.type !== 'ship' && entity.type !== 'drone')
      || !(entity.data?.runCohort === 'survival' || isHostileToPlayer(entity, player.team ?? 0, state))) return false;
    const kernel = getCombatKernel(this.ctx);
    if (!kernel || typeof kernel.routeDamage !== 'function') return false;
    const life = finite(entity.hull, 0) + finite(entity.armorHp, 0) + finite(entity.shield, 0);
    const damage = entity.data?.boss != null
      ? finite(entity.hullMax, 0) * FOUNDRY_BILLET.bossHullShare : life * 2 + 25;
    const packet = scalarHitToDamagePacket({ damage, damageType: 'kinetic', pos: { x: entity.pos.x, z: entity.pos.z },
      approach: Number.isFinite(approach?.x) && Number.isFinite(approach?.z) ? { x: approach.x, z: approach.z } : { x: 1, z: 0 },
      source: { kind: 'foundry_machine', hullId: String(billet.id) } });
    kernel.routeDamage({ attackerId, targetId: entity.id, packet,
      origin: { kind: 'foundry_machine', id: String(billet.id), ...(ballTag ? { tag: ballTag } : null) } });
    return true;
  },

  /**
   * The crusher's bite. `crush` is stepCrusher's verdict: surge phase, inside the anvil's
   * reach, closing at crumple speed. The damage is resolveCollisionLaw's hostile crumple — the SAME reading
   * the collision law gives a hull meeting terrain at that speed — routed through the combat
   * kernel with the last shover's impulse provenance as the attacker, so a hull the pilot
   * threw into the jaws is the pilot's kill, and one the room itself closed is nobody's
   * bounty. In an Adventure room the player is exempt, exactly as collisionConsequences
   * exempts the player from the terrain-crumple path: the jaws still shove the pilot
   * around, they never crumple them. In a Swarm run the jaws are the signature hazard
   * the spec names — friend and foe — and a pilot drifted in at crumple speed takes the
   * same mass-scaled reading as everything else the room catches.
   */
  _crushBody(entity, toy, crush, state) {
    if (!entity || entity.alive === false) return false;
    // A haul is knocked, never crushed (src/systems/haul.js), and the stroke that takes its last ship
    // spares the bare core for as long as it presses on it, also from the scrap it drags onto it.
    if (crush?.swallow !== true
      && (entity._haul === 'core' || (toy.sparedId === entity.id && toy.sparedAt === state.tick - 1))) {
      toy.sparedId = entity.id;
      toy.sparedAt = state.tick;
      if (entity._haul === 'core') {
        const { x, z } = toy.anvil || toy.pos;
        this._emit('haul:machine', { coreId: entity.id, coreGeneration: entity.occupantGeneration ?? null, x, z });
      } else holdHaulKnock(state, entity);
      return false;
    }
    if (entity.type === 'wreck' && toy.ram && crush?.crushed && this.ctx) {
      return pressWreck(this.ctx, entity, toy, crush.speed);
    }
    // R13-6: a trap-fired stroke is aimed at what tripped it; only the ambient cycle, with its full
    // tell, threatens the pilot.
    if (crush && crush.trap === true && entity.id === state.playerId) return;
    const run = liveSurvivalRun(state);
    if (entity.id === state.playerId && !(run && isSwarmRuleset(run.ruleset))) return;
    if (entity.type !== 'ship' && entity.type !== 'drone') return;
    const tick = state.tick | 0;
    const data = entity.data || (entity.data = {});
    const last = Number(data.crusherCrushAt);
    const swallow = crush && crush.swallow === true;
    const cooldown = swallow ? 0 : toy?.ram ? Math.max(CRUSH_RECEIPT_COOLDOWN_TICKS,
      Math.ceil(finite(toy.cycle?.surgeS, 0) / ARENA_TOY_DT)) : CRUSH_RECEIPT_COOLDOWN_TICKS;
    if (Number.isFinite(last) && tick - last < cooldown) return;
    const bodySpec = resolvePhysicsBodySpec(entity);
    const mass = bodySpec && Number.isFinite(bodySpec.mass) ? bodySpec.mass
      : (Number.isFinite(entity.mass) ? entity.mass : 1);
    const crumpleHit = swallow ? null : resolveCollisionLaw({ closingSpeed: crush.speed, mass });
    let damage = swallow ? 1 : crumpleHit.damage;
    if (!(damage > 0)) return;
    if (swallow && (entity.id === state.playerId || entity.data.boss != null)) return;
    // Kill credit follows the player's causal truth, not merely the body the jaws met: the victim
    // itself may carry the pilot's throw, and a trap stroke may have been sprung by a separate
    // rock or hull the pilot sent into the bed. `_tickPressTrap` stamps that second case on the
    // toy for the stroke. Anything else is the arena's kill, never a bonus the room cannot explain.
    const provenance = readRecentImpulseProvenance(entity, tick);
    const victimPlayerCaused = provenance?.actorId === state.playerId;
    const trapPlayerCaused = crush.trap === true && toy?.trapAttackerId != null
      && toy.trapAttackerId === state.playerId
      && (!Number.isFinite(toy.trapAttackerTick) || tick - toy.trapAttackerTick <= IMPULSE_PROVENANCE_MAX_AGE_TICKS);
    // R11: in Swarm a machine kills only what the pilot put under it, with any verb (a throw, a whip, the
    // rope, telekinesis, a field, a sprung trap). A hull flying in under its own power, however fast, is
    // shoved, never killed: the machines are the pilot's weapon.
    if (run && isSwarmRuleset(run.ruleset) && entity.id !== state.playerId && !victimPlayerCaused
      && !trapPlayerCaused && readPlayerAssistChain(entity, state, { observeOnly: true }) == null) return;
    // The machine takes him. The crumple law caps a mid hull's reading below its hull (a Reaver
    // is 120 hull against a 108 cap), so a body caught under a surging jaw would walk out. Any
    // non-heavy hostile (not the pilot, not a boss) the press stamps, or any jaw meets at full crumple speed, is killed outright.
    const lawCap = crumpleHit ? crumpleHit.cap : 0;
    if (entity.id !== state.playerId && entity.data.boss == null && (swallow
      || (mass < HEAVY_HULL_MASS && (toy?.ram === true || damage >= lawCap * 0.5)))) {
      const life = finite(entity.hull, 0) + finite(entity.armorHp, 0) + finite(entity.shield, 0);
      damage = Math.max(damage, life * 2 + 25);
    }
    const kernel = this.ctx ? getCombatKernel(this.ctx) : null;
    const routeDamage = kernel && typeof kernel.routeDamage === 'function' ? kernel.routeDamage
      : (this.ctx && this.ctx.helpers && typeof this.ctx.helpers.routeCombatDamage === 'function'
        ? this.ctx.helpers.routeCombatDamage : null);
    if (!routeDamage) return;
    data.crusherCrushAt = tick;
    const attackerId = victimPlayerCaused || trapPlayerCaused ? state.playerId
      : (state.run && state.run.arenaId) || 'survival_arena';
    const anvilX = finite(toy && toy.anvil && toy.anvil.x, 0);
    const anvilZ = finite(toy && toy.anvil && toy.anvil.z, 0);
    const dx = anvilX - finite(entity.pos && entity.pos.x, 0);
    const dz = anvilZ - finite(entity.pos && entity.pos.z, 0);
    const len = Math.hypot(dx, dz);
    const approach = len > 1e-6
      ? { x: dx / len, z: dz / len }
      : { x: finite(crush.vel && crush.vel.x, 1), z: finite(crush.vel && crush.vel.z, 0) };
    const packet = scalarHitToDamagePacket({
      damage,
      damageType: 'kinetic',
      pos: { x: finite(entity.pos && entity.pos.x, 0), z: finite(entity.pos && entity.pos.z, 0) },
      approach,
      source: { kind: 'crusher_jaws', hullId: toy && toy.id != null ? String(toy.id) : 'crusher' },
    });
    const routed = routeDamage({
      attackerId,
      targetId: entity.id,
      packet,
      origin: { kind: 'crusher_jaws', id: toy && toy.id != null ? String(toy.id) : 'crusher' },
    });
    this._emit('combat:crushed', {
      entityId: entity.id,
      toyId: toy && toy.id != null ? toy.id : null,
      // The lethal receipt names its machine: `lethal` is read after routing, so only a
      // bite that actually took the hull qualifies as a machine kill downstream — a
      // wounding bite never does. A kernel-held hit has not landed yet (`deferred`).
      machineId: toy && toy.id != null ? toy.id : null,
      lethal: entity.alive === false,
      deferred: routed?.deferred === true,
      pos: { x: finite(entity.pos && entity.pos.x, 0), z: finite(entity.pos && entity.pos.z, 0) },
      damage,
      speed: crush.speed,
      attackerId,
      t: simTimeOf(state),
      tick,
    });
    if (toy?.shop && entity.id !== state.playerId && this._hall && !this._hall.shopLineSaid
        && !kilnSilentFor(state, this._wave)) {
      this._hall.shopLineSaid = true;
      this._emit('voice:say', { channel: 'objective', id: 'foundry:shopPress:first',
        text: KILN_SHOP_PRESS_LINE, ttl: 4, speakerName: 'Kiln' });
    }
    return true;
  },

  /**
   * The Lagrange throat's verdict on one body this tick. Always on, no timer. What the pilot threw in is
   * consumed on the spot; any other hostile hull or loose rock once its centre has been inside for
   * THROAT_DWELL_S (a hull through `_crushBody`, so the kill is credited and paid like any room kill).
   * All of it feeds the star (lagrangeStar.js). A crate goes only if he threw it. The pilot
   * is never consumed: inside the throat the hull drains instead. A towed hazard totem is never
   * lost: it is shoved back out and never pays.
   */
  _throatStep(entity, toy, dt, state) {
    if (!entity || entity.alive === false || !entity.pos) return;
    const dx = entity.pos.x - toy.pos.x;
    const dz = entity.pos.z - toy.pos.z;
    const dist = Math.hypot(dx, dz);
    const data = entity.data || (entity.data = {});
    const inside = dist <= toy.radius;
    if (!inside) { if (data.throatDwellS) data.throatDwellS = 0; if (data.throatDrainS) data.throatDrainS = 0; return; }
    const mass = Number.isFinite(entity.mass) ? entity.mass : 1;
    if (typeof data[HAZARD_TOTEM_TAG] === 'string') {
      const out = dist > 1e-6 ? { x: dx / dist, z: dz / dist } : { x: 1, z: 0 };
      deliverContinuousImpulseInto(state, entity, {
        x: out.x * THROAT_TOTEM_PUSH * mass * dt, z: out.z * THROAT_TOTEM_PUSH * mass * dt,
      }, { kind: 'arena_throat' }, dt, _throatImpulseResult);
      return;
    }
    if (entity.id === state.playerId) {
      const kernel = this.ctx ? getCombatKernel(this.ctx) : null;
      const hullMax = finite(entity.hullMax, 0);
      if (!kernel || typeof kernel.routeDamage !== 'function' || !(hullMax > 0)) return;
      // One pulse every THROAT_DRAIN_PULSE_S (same hull per second): one hit voice and one flash per
      // pulse instead of one per tick, and flat armour is paid once per pulse.
      const owed = finite(data.throatDrainS, 0) + dt;
      if (owed < THROAT_DRAIN_PULSE_S - 1e-9) { data.throatDrainS = owed; return; }
      data.throatDrainS = owed - THROAT_DRAIN_PULSE_S;
      kernel.routeDamage({
        attackerId: (state.run && state.run.arenaId) || 'survival_arena',
        targetId: entity.id,
        packet: scalarHitToDamagePacket({
          damage: hullMax * THROAT_PILOT_HULL_PER_S * THROAT_DRAIN_PULSE_S,
          damageType: 'kinetic',
          pos: { x: entity.pos.x, z: entity.pos.z },
          approach: { x: dx !== 0 || dz !== 0 ? -dx : 1, z: -dz },
          source: { kind: 'crusher_jaws', hullId: String(toy.id) },
        }),
        origin: { kind: 'crusher_jaws', id: String(toy.id) },
      });
      return;
    }
    const star = this._lagrangeStar(), thrown = star.takesNow(state, entity);
    if (entity.type === 'payload' && !star.byPilot(state, entity)) return;
    const dwell = finite(data.throatDwellS, 0) + dt;
    data.throatDwellS = dwell;
    if (dwell < THROAT_DWELL_S && !thrown) return;
    if (entity.type === 'asteroid' || entity.type === 'wreck' || entity.type === 'payload') {
      star.swallowHaul(state, entity);
      star.matterTaken(state, [entity]);
      return;
    }
    const player = state.entities.get(state.playerId);
    if (!player || entity.team === player.team || data.swallowedTick >= state.tick - 30) return;
    star.swallowHaul(state, entity);
    const his = star.drags(state, entity);
    const swallowAt = { x: finite(entity.pos.x, 0), z: finite(entity.pos.z, 0), scale: finite(entity.radius, 1) };
    if (this._crushBody(entity, toy, { speed: 0, vel: entity.vel, swallow: true }, state)) {
      data.swallowedTick = state.tick;
      star.hullTaken(state, entity, his);
      this._emit('lagrange:swallowed', { id: entity.id, mass, cause: 'environment', x: swallowAt.x, z: swallowAt.z, scale: swallowAt.scale });
    }
  },

  /**
   * S9 — the room is friend AND foe. Static room furniture (plates, pylons, shutter rails,
   * machinery housings — anything the install stamped `roomDynamic: false`) is terrain-class
   * for the pilot in a Swarm run: meet it at crumple closing speed and the collision law's own
   * reading applies. The native collider owns that contact. A plate's bounding circle extends
   * beyond its face, so proximity alone cannot qualify. Capture the receipt's scalars before
   * the pool reuses it and let the native contact batch finish before routing any damage.
   */
  _onNativeRoomImpact(impact) {
    const state = this.state;
    this.foundryLevel?.noteImpact(impact);
    const hall = this._hall;
    if (hall && impact?.tick === state.tick && impact.preSolveClosingSpeed >= 72) {
      const a = hall.patches.get(impact.aId);
      const panel = a || hall.patches.get(impact.bId);
      if (panel) {
        const body = state.entities.get(a ? impact.bId : impact.aId);
        const speed = impact.preSolveClosingSpeed;
        if (body?.alive && body.type !== 'projectile' && body.physicsBody?.dynamic !== false
          && body.occupantGeneration === (a ? impact.bGeneration : impact.aGeneration)
          && panel.occupantGeneration === (a ? impact.aGeneration : impact.bGeneration)
          && speed * speed * Math.min(100, body.mass || 1) >= 320000 * (panel.data.foundryBreach.tough || 1) * panel.hull / panel.hullMax
          && speed > (hall.hits.get(panel)?.speed || 0)) {
          const sign = a ? -1 : 1;
          hall.hits.set(panel, { body, tick: state.tick, speed, life: body.occupantGeneration,
            x: sign * impact.normal.x, z: sign * impact.normal.z });
        }
      }
    }
    if (impact?.backend !== 'rapier-dynamic' || !impact.playerInvolved || impact.tick !== state?.tick
      || this._pendingRoomImpact?.tick === impact.tick
      || !Number.isFinite(impact.preSolveClosingSpeed)
      || impact.preSolveClosingSpeed <= PLAYER_TERRAIN_CRUMPLE_LAW.threshold) return;
    const run = state.run;
    if (state.mode !== 'flight' || run?.phase !== 'active' || !isSwarmRuleset(run.ruleset)) return;
    const playerIsA = impact.aId === state.playerId;
    if (!playerIsA && impact.bId !== state.playerId) return;
    const player = state.entities.get(state.playerId);
    const solid = state.entities.get(playerIsA ? impact.bId : impact.aId);
    const toyId = solid?.data?.roomToyId;
    if (!player?.pos || !solid || toyId == null || solid.data.roomDynamic !== false
      || this._roomSolids.get(String(toyId)) !== solid) return;
    const playerLife = playerIsA ? impact.aGeneration : impact.bGeneration;
    const solidLife = playerIsA ? impact.bGeneration : impact.aGeneration;
    if (!Number.isSafeInteger(playerLife) || player.occupantGeneration !== playerLife
      || !Number.isSafeInteger(solidLife) || solid.occupantGeneration !== solidLife) return;
    const direction = playerIsA ? 1 : -1;
    this._pendingRoomImpact = {
      run, player, solid, playerLife, solidLife, toyId, tick: impact.tick,
      closing: impact.preSolveClosingSpeed,
      pos: { x: finite(impact.pos?.x, player.pos.x), z: finite(impact.pos?.z, player.pos.z) },
      approach: { x: direction * finite(impact.normal?.x, 0), z: direction * finite(impact.normal?.z, 0) },
    };
  },

  _settleNativeRoomImpact(completed) {
    // Contact receipts are pooled. Wait for the native batch before changing
    // membership, and spend only the strongest hit on each independent panel.
    const hall = this._hall;
    if (hall?.hits.size && completed?.tick === this.state.tick) {
      for (const [panel, h] of hall.hits) {
        if (h.tick !== completed.tick || this.state.entities.get(h.body.id) !== h.body
            || h.life !== h.body.occupantGeneration || !this.breakCover(panel, h.body.id, null, h)) continue;
        this._carryThrough(h, 'foundry_breach');
      }
      hall.hits.clear();
    }
    if (completed) this.foundryLevel?.settleImpacts(completed);
    const hit = this._pendingRoomImpact;
    if (!hit || completed?.backend !== 'rapier-dynamic' || completed.tick !== hit.tick) return;
    this._pendingRoomImpact = null;
    const state = this.state;
    if (state.mode !== 'flight' || state.run !== hit.run || state.run.phase !== 'active'
      || state.tick !== hit.tick || state.playerId !== hit.player.id
      || state.entities.get(hit.player.id) !== hit.player || hit.player.occupantGeneration !== hit.playerLife
      || state.entities.get(hit.solid.id) !== hit.solid || hit.solid.occupantGeneration !== hit.solidLife
      || hit.solid.alive === false || this._roomSolids.get(String(hit.toyId)) !== hit.solid) return;
    this._applyPlayerSlam(state, hit.run, hit.player, hit.toyId, hit.closing, hit.pos, hit.approach);
  },

  // The solver has already bounced the rammer. Spend the broken welds'
  // resistance once and carry some of the incoming momentum through.
  _carryThrough({ body, x, z, speed, tick }, kind) {
    if (!body.alive || !body.vel) return;
    const along = x * body.vel.x + z * body.vel.z;
    const impulse = Math.max(0, Math.min(235, speed * 0.55) - along) * resolvePhysicsBodySpec(body).mass;
    if (impulse > 0) queuePhysicsImpulse(body, { x: x * impulse, y: 0, z: z * impulse }, { tick, kind, actorId: body.id });
  },

  _updateFoundryApproach(state) {
    const run = state.run;
    if (state.mode !== 'flight' || run.phase !== 'active' || run.arenaId !== FOUNDRY_ARENA_ID
      || run.ruleset !== 'swarm' || state.settings?.gameplay?.physicsBackend !== 'rapier-dynamic') {
      this._setFoundryApproach(null);
      return;
    }
    if (state.tick % FOUNDRY_APPROACH_INTERVAL_TICKS !== 0) return;
    const pilot = state.entities.get(state.playerId);
    const minimum = PLAYER_TERRAIN_CRUMPLE_LAW.threshold;
    const speedSq = pilot?.vel ? pilot.vel.x * pilot.vel.x + pilot.vel.z * pilot.vel.z : 0;
    if (!pilot?.alive || !(speedSq > minimum * minimum)) {
      this._setFoundryApproach(null);
      return;
    }
    // The projected pilot sweep must overlap the slab on both axes. The
    // sum of half-extents bounds any yaw, leaving exact corner hits to the predictor.
    const reachX = Math.abs(pilot.vel.x) * FOUNDRY_APPROACH_HORIZON_S + pilot.radius;
    const reachZ = Math.abs(pilot.vel.z) * FOUNDRY_APPROACH_HORIZON_S + pilot.radius;
    for (const plate of this._roomSolids.values()) {
      if (!plate.alive || !plate.collides || plate.data?.roomDynamic !== false || !plate.data.foundryPlate) continue;
      const shape = plate.data.foundryPlate;
      const pad = shape.halfWidth + shape.halfDepth;
      if (!plate.pos || !pilot.pos || Math.abs(plate.pos.x - pilot.pos.x) > pad + reachX
          || Math.abs(plate.pos.z - pilot.pos.z) > pad + reachZ) continue;
      const hit = predictFoundryPlateContact(plate, pilot, FOUNDRY_APPROACH_HORIZON_S);
      if (!hit || hit.closingSpeed <= minimum) continue;
      // Every plate gives the same warning, so the first predicted hit is enough.
      return this._setFoundryApproach('Wall ahead — turn');
    }
    this._setFoundryApproach(null);
  },

  _setFoundryApproach(text) {
    if ((this._foundryApproachText || null) === text) return;
    this._foundryApproachText = text;
    const key = FOUNDRY_APPROACH_KEY;
    this._emit('alert', text ? { key, sev: 'warn', text, ttl: null } : { key, action: 'clear' });
  },

  /**
   * FOUNDRY-HALL-1 — build the run's hall once: the closed wall line, the blast-door seals and
   * the freight tunnels. Static room plates (they bank shots and bodies like any bank plate),
   * deterministic ids under wave 0, never displaced for the pilot, and kept across rounds.
   */
  _materializeHall(hall) {
    if (!hall) return;
    if (this._hall && this._hall.hall === hall) return;
    if (this._hall) this._releaseHall('hall_replaced');
    const record = { hall, ids: [], solids: new Map(), patches: new Map(), hits: new Map() };
    this._hall = record;
    this._buildShell(record);
    this._emit('survivalArena:hallBuilt', {
      arenaId: hall.arenaId,
      at: { x: hall.at.x, z: hall.at.z }, solids: record.ids.length,
      // The staged level's walls as the hall opens. Every change after this is a foundry:wall.
      ...(hall.walls && { walls: hall.walls }),
      doors: hall.doors.map((door) => ({ id: door.id, gate: door.gate, pos: { x: door.pos.x, z: door.pos.z } })),
    });
  },

  breakCover(panel, actorId, packet, ram = null) {
    const record = this._hall;
    const state = this.state;
    if (!record || record.patches.get(panel.id) !== panel || !panel.alive
        || state.entities.get(panel.id) !== panel) return false;
    const { roomToyId: id, foundryBreach: spec } = panel.data;
    this._sweepOldSteel(state);
    const admission = reserveFracture(state, 2, { removals: 1 });
    if (!admission) return false;
    const { radius, offset, alongX } = spec;
    // A blast throws the steel off the face it went off against. A ram carries it along. A shot pushes it
    // straight away from the gun.
    const blast = ram ? null : blastOfPacket(packet);
    const origin = blast || state.entities.get(actorId)?.pos || packet?.hit?.pos || panel.pos;
    const push = ram ? { x: ram.x, z: ram.z } : faceNormal(panel.pos, panel.data.foundryHallBox, origin);
    const speed = coverBreakSpeed({ blast, ramSpeed: ram?.speed });
    const specs = [];
    // Two real, re-throwable masses per opening. Their seats live in the
    // original machinery draw. No chip bodies and no recurring debris spawner.
    for (const side of [-1, 1]) {
      const mass = panel.mass / 2;
      const solidId = foundryBreachId(id, side);
      const pos = { x: panel.pos.x + (alongX ? side * offset : 0), z: panel.pos.z + (alongX ? 0 : side * offset) };
      const way = blast ? pieceHeading(push, pos, blast) : push;
      const part = blast ? 0 : side * 19;
      const seat = spec.column ? columnDrum(panel.pos, spec, side, FOUNDRY_FLOOR_TOP_Y, way, speed) : {
        pos, vel: { x: way.x * speed + (alongX ? part : 0), z: way.z * speed + (alongX ? 0 : part) } };
      specs.push({
        type: 'wreck', _noMesh: true, radius, mass, hull: 90, hullMax: 90,
        ...seat,
        rot: 0, angVel: spec.column ? 0 : side * 2.6, collides: true,
        collisionMask: Masks.SHIP | Masks.STATION | Masks.ASTEROID | Masks.DRONE | Masks.WRECK | Masks.PAYLOAD,
        physicsBody: { schemaVersion: 1, shape: 'capsule', radius, mass, inertiaY: mass * radius * radius * 0.5,
          dynamic: true, ccd: true, material: 'debris', useMeasuredSkin: false, revision: 0 },
        data: { roomOwner: ARENA_ROOM_OWNER, roomSolidId: solidId, roomDynamic: true, arenaShardOf: panel.id,
          label: 'Sheared steel', scanLabel: 'SHEARED STEEL', shearedSteel: true, masslineTetherable: true, majorDebris: true },
      });
    }
    const pair = admission.commit(this.ctx.helpers, specs, pieces => {
      this.registry?.get?.('tetherGameplay')?.carryRadialSockets(panel, pieces);
      record.patches.delete(panel.id);
      record.solids.delete(id);
      this._roomSolids.delete(id);
      const index = record.hall.solids.findIndex(s => s.id === id);
      if (index >= 0) record.hall.solids.splice(index, 1);
      panel.hull = 0;
      panel.alive = false;
      for (const piece of pieces) record.ids.push(piece.id);
      // A new body starts in the flight plane. A drum starts at its own height in the column.
      if (spec.column) pieces.forEach((piece, i) => { piece.pos.y = piece.prevPos.y = specs[i].pos.y; });
      inheritFractureCredit(state, ram?.body ?? panel, pieces);
      // Steel the pilot blew loose is a throw of theirs, for what it hits and who gets the kill.
      if (actorId === state.playerId) for (const piece of pieces) {
        stampPlayerThrow(state, piece);
        recordImpulseProvenance(piece, { actorId, tag: blast ? 'impulse_charge' : ram ? 'boost_ram' : 'weapon_breach',
          appliedTick: state.tick, magnitude: piece.mass * speed });
      }
    });
    if (!pair) return false;
    this._emit('survivalArena:breach', { id, actorId, pos: { x: panel.pos.x, z: panel.pos.z }, radius: radius + offset,
      dirX: push.x, dirZ: push.z, alongX: !!alongX, speed, rammed: !!ram, blasted: !!blast });
    this._emit('emergent:audio', { id: 'sfx_emergent_crumple', x: panel.pos.x, z: panel.pos.z,
      gain: blast ? 1.1 : 0.85, impulse: panel.mass * speed });
    return true;
  },

  // Loose steel shares one small budget with every other breakup. Old pieces nobody can see or is
  // hauling make room, so the last wall in the hall breaks as readily as the first.
  _sweepOldSteel(state) {
    const steel = state.entityList.filter(e => e.alive !== false && e.data?.shearedSteel);
    let extra = steel.length + 2 - COVER_BREAK.liveSteel;
    if (extra <= 0) return;
    const pilot = playerAnchor(state), kept = haulKeepIds(state);
    for (const piece of steel) {
      if (extra <= 0) return;
      if (kept.has(piece.id) || Math.hypot(piece.pos.x - pilot.x, piece.pos.z - pilot.z) < SWARM_VIEW_KEEP_RADIUS) continue;
      piece.alive = false;
      extra--;
    }
  },

  _releaseHall(reason) {
    const record = this._hall;
    this._hall = null;
    if (!record) return 0;
    const state = this.state;
    const n = this._retireSolids(record);
    if (state && activeFoundryHall(state) === record.hall) forgetFoundryHall(state);
    if (n > 0) this._emit('survivalArena:hallReleased', { reason, solids: n });
    return n;
  },

  // The compatibility solver uses circular ship sweeps without native contact completions.
  _tickPlayerSlams(state) {
    if (state.settings?.gameplay?.physicsBackend === 'rapier-dynamic') return;
    const run = liveSurvivalRun(state);
    if (!run || !isSwarmRuleset(run.ruleset)) return;
    const solids = this._roomSolids;
    if (!solids || solids.size === 0) return;
    const player = state.entities && typeof state.entities.get === 'function'
      ? state.entities.get(state.playerId) : null;
    if (!player || player.alive === false || !player.pos || !player.vel) return;
    const vx = finite(player.vel.x, 0), vz = finite(player.vel.z, 0);
    for (const [toyId, solid] of solids) {
      if (!solid || solid.alive === false || !solid.pos) continue;
      if (!solid.data || solid.data.roomDynamic === true) continue;
      if (solid.data.roomKind === 'toll'
        && Math.abs(player.pos.z - solid.pos.z) < solid.radius * 0.71 - Math.max(1, finite(player.radius, 8))) continue;
      const dx = solid.pos.x - player.pos.x;
      const dz = solid.pos.z - player.pos.z;
      const reach = Math.max(4, finite(solid.radius, 8)) + Math.max(1, finite(player.radius, 8)) + 2;
      if (Math.abs(dx) > reach || Math.abs(dz) > reach) continue;
      const dist = Math.hypot(dx, dz);
      if (dist > reach) continue;
      const closing = dist > 1e-6 ? (vx * dx + vz * dz) / dist : 0;
      if (closing <= PLAYER_TERRAIN_CRUMPLE_LAW.threshold) continue;
      this._applyPlayerSlam(state, run, player, toyId, closing,
        { x: finite(player.pos.x, 0), z: finite(player.pos.z, 0) }, { x: dx / dist, z: dz / dist });
      return;
    }
  },

  _applyPlayerSlam(state, run, player, toyId, closing, pos, approach) {
    if (player.alive === false) return;
    const tick = state.tick | 0;
    const data = player.data || (player.data = {});
    const last = Number(data.arenaSlamAt);
    if (Number.isFinite(last) && tick - last < CRUSH_RECEIPT_COOLDOWN_TICKS) return;
    const bodySpec = resolvePhysicsBodySpec(player);
    const mass = bodySpec && Number.isFinite(bodySpec.mass) ? bodySpec.mass
      : (Number.isFinite(player.mass) ? player.mass : 1);
    // WALL-BANK — the pilot's own wall law, one reading by class. Hostiles take the
    // 'hostile' class of the same function; the pilot's wall hit starts above cruise,
    // scales with impact speed and is capped at a share of the pilot's hull, so a
    // boost slam stings and a glance is free. The rebound is the Foundry's 'banks'
    // law: 60% of the closing (normal) speed, capped at the pilot's governed combat
    // speed in this hall.
    const hullCeiling = Number.isFinite(player.hullMax) && player.hullMax > 0
      ? player.hullMax : (Number.isFinite(player.hull) ? player.hull : 0);
    const stake = run && run.telemetry ? run.telemetry.swarmStake : null;
    const combatSpeed = resolveGovernedCombatSpeed(player, state, 0)
      || (Number.isFinite(player.maxSpeed) && player.maxSpeed > 0 ? player.maxSpeed : 0);
    const hit = resolveCollisionLaw({
      victimClass: 'pilot', closingSpeed: closing, hullMax: hullCeiling, stake, capSpeed: combatSpeed,
    });
    const damage = plateTakesIt(state) ? 0 : hit.damage;
    const bounce = hit.bounceSpeed;
    if (!(damage > 0) && !(bounce > 0)) return;
    data.arenaSlamAt = tick;
    // A readable rebound away from the surface. The native solver has already answered
    // the contact, so the push only makes up what is still owed; the compatibility
    // backend (no solve before this) gets the whole bank.
    const surfaceId = toyId != null ? String(toyId) : 'solid';
    const push = state.settings?.gameplay?.physicsBackend === 'rapier-dynamic'
      ? wallBankDeltaV(bounce, player.vel, -approach.x, -approach.z) : bounce;
    if (push > 0 && Number.isFinite(mass) && mass > 0) {
      queuePhysicsImpulse(player, {
        x: -approach.x * mass * push, y: 0, z: -approach.z * mass * push,
      }, { tick, kind: 'wall_bank', actorId: surfaceId });
    }
    if (bounce > 0) {
      this._emit('combat:wallBank', { entityId: player.id, surfaceId: toyId ?? null,
        pos: { x: finite(pos && pos.x, 0), z: finite(pos && pos.z, 0) },
        normal: { x: -finite(approach && approach.x, 0), z: -finite(approach && approach.z, 0) },
        speed: closing, bounceSpeed: bounce, mass, tick });
    }
    const provenance = readRecentImpulseProvenance(player, tick);
    const attackerId = provenance && provenance.actorId != null ? provenance.actorId : run.arenaId || 'survival_arena';
    if (damage > 0) {
      const kernel = this.ctx ? getCombatKernel(this.ctx) : null;
      const routeDamage = kernel && typeof kernel.routeDamage === 'function' ? kernel.routeDamage
        : (this.ctx && this.ctx.helpers && typeof this.ctx.helpers.routeCombatDamage === 'function'
          ? this.ctx.helpers.routeCombatDamage : null);
      if (!routeDamage) return;
      const packet = scalarHitToDamagePacket({
        damage, damageType: 'kinetic', pos, approach, source: { kind: 'arena_slam', hullId: surfaceId },
      });
      routeDamage({ attackerId, targetId: player.id, packet, origin: { kind: 'arena_slam', id: surfaceId } });
    }
    // Recipe 12: the crush receipt carries the contact point, the bearing out of the
    // surface and the bank speed. No `lethal`, `deferred` or `machineId` for the pilot:
    // those score a machine KILL (kill word, crusher tally), and this hull is the player's.
    this._emit('combat:crushed', { entityId: player.id, toyId: toyId ?? null,
      pos: { x: finite(pos && pos.x, 0), z: finite(pos && pos.z, 0) },
      // `normal` is the away-from-surface bearing (the bank direction), matching the
      // Adventure pilot emit in collisionConsequences; `approach` points into the wall.
      normal: { x: -finite(approach && approach.x, 0), z: -finite(approach && approach.z, 0) },
      bounceSpeed: bounce,
      damage, speed: closing, attackerId, t: simTimeOf(state), tick });
  },

  /**
   * Command one materialized shutter toward its authored pose. ONLY channel: writePhysicsControl
   * (consumed by sg02DynamicBodyOwner in its next _stepFixed). The jam verdict reads measured
   * telemetry against sim time and is deterministic; a jammed shutter is held, never pushed.
   */
  _commandShutter(toy, entity, elapsed, state) {
    const clock = shutterPhase(toy, elapsed);
    const jammed = shutterJammed(readPhysicsTelemetry(entity), {
      tick: state && Number.isInteger(state.tick) ? state.tick : null,
      phase: clock.phase,
      phaseElapsedS: clock.phaseElapsedS,
    });
    const command = jammed ? null : shutterCommand(toy, elapsed, entity, clock);
    writePhysicsControl(entity, {
      mode: command?.mode ?? 'shutter_hold',
      force: command?.force,
      source: 'survival-arena',
      maxSpeed: SHUTTER_SERVO.maxSpeed,
    });
  },

  /**
   * PQ-133.04 R3 Stage B: materialize the room's solid toys as immovable 'station' bodies
   * (the shutters dynamic) through helpers.spawnEntity — capability-guarded like _installFields,
   * never through spawnBudget. Deterministic ids `survival-room-w{wave}-{toyId}`; idempotent by
   * the data tag, so a missed teardown can never double a solid.
   */
  _installConveyorWorkpiece(field) {
    const spawn = this.ctx && this.ctx.helpers && this.ctx.helpers.spawnEntity;
    if (typeof spawn !== 'function' || !field) return;
    const body = this.ctx.helpers.spawnEntity({
      type: 'asteroid',
      pos: point(field.center, field.dir.x * 160, field.dir.z * 160),
      vel: { x: 0, z: 0 }, rot: 0, angVel: 0,
      radius: ARENA_TOY_LIGHT_RADIUS, mass: ARENA_TOY_LIGHT_MASS,
      hull: 40, hullMax: 40, collides: true,
      collisionMask: Masks.SHIP | Masks.ASTEROID | Masks.STATION | Masks.PROJECTILE,
      physicsBody: {
        schemaVersion: 1, radius: ARENA_TOY_LIGHT_RADIUS, mass: ARENA_TOY_LIGHT_MASS,
        inertiaY: ARENA_TOY_LIGHT_MASS * ARENA_TOY_LIGHT_RADIUS ** 2,
        dynamic: true, ccd: true, material: 'debris', revision: 0,
      },
      data: { roomOwner: ARENA_ROOM_OWNER, roomSolidId: 'conveyor-workpiece',
        conveyorWorkpiece: true, majorDebris: true },
    });
    if (body && body.id != null) this._roomIds.push(body.id);
  },

  _materializeRoom(toys, wave) {
    if (!Array.isArray(toys) || toys.length === 0) return;
    const w = Number.isInteger(wave) ? wave : 0;
    for (const toy of toys) {
      if (!toy || toy.solid !== true) continue;
      const deferredMachine = this._deferredFields != null
        && (toy.kind === 'furnace' || toy.kind === 'shutter' || (toy.kind === 'crusher' && !toy.ram));
      const entity = this._takeBackProp(toy, roomSolidId(w, toy.id)) || this._spawnRoomSolid(toy, roomSolidId(w, toy.id),
        { machineDormant: deferredMachine, clearPilot: toy.propRole !== 'spill_crate' && toy.propRole !== 'flywheel' });
      if (entity && entity.id != null) {
        this._roomIds.push(entity.id);
        if (toy.id != null) this._roomSolids.set(String(toy.id), entity);
        // E2: the jammed-shutter rule reads this body's measured post-solve state
        // (`readPhysicsTelemetry`); declare the interest once, at admission.
        if (toy.dynamic === true) requestPhysicsTelemetry(entity);
      }
    }
  },

  /**
   * Cryo's Heat Core is the one of its kind: the room's heat follows its body. The one the pilot carried or
   * threw out of the last round is the room's again, where it is, and no second is set up beside it. One he
   * threw out of his sight goes, and a new one stands at its dock.
   */
  _takeBackProp(toy, solidId) {
    const { state } = this;
    if (toy.kind !== 'prop' || !state.entityList) return null;
    const body = state.entityList.find(e => e.alive !== false && e.data?.roomToyId === toy.id && e.data.roomOwner == null);
    if (!body) return null;
    const pilot = playerAnchor(state);
    if (Math.hypot(body.pos.x - pilot.x, body.pos.z - pilot.z) > SWARM_VIEW_KEEP_RADIUS && !haulKeepIds(state).has(body.id)) {
      body.alive = false;
      return null;
    }
    body.data.roomOwner = ARENA_ROOM_OWNER;
    body.data.roomSolidId = solidId;
    return body;
  },

  /**
   * One room solid through helpers.spawnEntity. Idempotent by its data tag. A round's toy is
   * kept clear of the pilot; a hall piece (`clearPilot: false`) keeps its seat, because a wall
   * moved aside would open a gap in the room.
   */
  _spawnRoomSolid(toy, solidId, { clearPilot = true, hall = null, machineDormant = false } = {}) {
    const helpers = this.ctx && this.ctx.helpers;
    if (!helpers || typeof helpers.spawnEntity !== 'function') return null;
    const state = this.state;
    if (!state) return null;
    if (queryRoomSolid(state, solidId)) return null;
    const dynamic = toy.dynamic === true;
    const plate = toy.kind === 'plate' ? (hall ? toy : foundryPlateShape(toy)) : null;
    const radius = plate ? plate.radius : Math.max(4, Number.isFinite(toy.radius) ? toy.radius : 16);
    const proxy = toy.collisionProxyManifest ?? (plate ? foundryPlateProxy(plate)
      : toy.packagedPropFile ? null : foundryFurnitureProxy({ kind: toy.kind, radius }));
    const lawRadius = plate ? plate.referenceRadius : radius;
    // FB-022: a toy may author its own mass (prop class); shutters keep SHUTTER_MASS.
    // A welded patch carries the two end plates. Its anchored contact
    // supplies the launch impulse when the weld gives way.
    const mass = toy.breach ? toy.breach.mass : dynamic
      ? Math.max(1, Number.isFinite(toy.mass) ? toy.mass : SHUTTER_MASS)
      : Math.max(400, Math.round(lawRadius * lawRadius * 2.5));
    const hull = toy.breach?.hull ?? (100000 + Math.round(lawRadius * 40));
    const pos = clearPilot ? clearOfPilot(state, toy.pos, radius) : { x: toy.pos.x, z: toy.pos.z };
    const solid = {
      type: toy.entityType || 'station',
      id: solidId,
      // FOUNDRY-HALL-1: the level's walls and machines are drawn by the Foundry set as a few
      // instanced draws; their bodies carry no per-entity mesh.
      ...(hall && toy.hall ? { _noMesh: true } : {}),
      // A space setpiece is drawn by the arena stage as one merged authored body; its collider
      // entity must not mint a second generic mesh.
      ...(toy.setpieceId ? { _noMesh: true } : {}),
      pos,
      ...(plate ? { rot: plate.rot } : Number.isFinite(toy.rot) ? { rot: toy.rot } : {}),
      vel: { x: 0, z: 0 },
      angVel: 0,
      radius,
      mass,
      hull,
      hullMax: hull,
      collides: true,
      collisionMask: Masks.SHIP | Masks.STATION | Masks.ASTEROID | Masks.PROJECTILE
        | Masks.DRONE | Masks.PAYLOAD,
      physicsBody: {
        schemaVersion: 1,
        radius,
        mass,
        inertiaY: Math.max(8, Math.round(mass * lawRadius * lawRadius * 0.4)),
        dynamic,
        ccd: false,
        material: 'station',
        revision: 0,
        ...(proxy ? { collisionProxyManifest: proxy } : {}),
      },
      data: {
        roomOwner: ARENA_ROOM_OWNER,
        roomSolidId: solidId,
        roomToyId: toy.id,
        ...(toy.breach ? { foundryBreach: toy.breach } : {}),
        ...(toy.wallId !== undefined && { foundryInnerWall: true }),
        roomKind: toy.kind,
        roomDynamic: dynamic,
        ...(machineDormant ? { roomMachineDormant: true } : {}),
        // Room furniture is never a berth: the interact key must not fly the pilot at a wall.
        dockable: false,
        ...(toy.entityType === 'asteroid' ? { masslineTetherable: true, majorDebris: true } : {}),
        ...(toy.propRole === 'billet' ? {
          masslineTetherable: true, combatProfileId: 'combat_profile_tether_anchor',
          // Keep the drop on the clock even when the pilot is in the opposite bay.
          foundryHallPiece: 'obstacle',
          ...(toy.burnsThrough && { burnsThrough: toy.burnsThrough }),
        } : {}),
        ...(toy.propRole === 'spill_crate' || toy.propRole === 'flywheel' || toy.propRole === 'gate_lamp' ? {
          masslineTetherable: true, majorDebris: true, combatProfileId: 'combat_profile_tether_anchor',
        } : {}),
        ...(toy.craneClearance ? { craneHeld: true, craneClearance: toy.craneClearance } : {}),
        ...(toy.packagedPropFile ? { packagedPropFile: toy.packagedPropFile, packagedPropSlot: 'place', packagedPropRadius: radius } : {}),
        ...(plate ? { foundryPlate: { referenceRadius: plate.referenceRadius,
          halfWidth: plate.halfWidth, halfDepth: plate.halfDepth, halfHeight: plate.halfHeight } } : {}),
        ...(toy.nocturne ? { nocturne: toy.nocturne } : {}),
        ...(hall && toy.hallPiece ? { foundryHallPiece: toy.hallPiece, foundryHallSide: toy.side,
          // The piece's axis-aligned footprint, so steering avoids its real surface instead of a
          // circumscribed disc (a long wall or press as a disc sealed every lane in a bay).
          foundryHallBox: { hx: toy.halfX, hz: toy.halfZ } } : {}),
        ...(toy.levelBox ? { levelSolidBox: { ...toy.levelBox } } : {}),
        ...(toy.setpieceId ? { spaceSetpieceId: toy.setpieceId } : {}),
        propRole: typeof toy.propRole === 'string' ? toy.propRole : null,
        surfaceMaterial: typeof toy.material === 'string' && toy.material
          ? toy.material
          : 'station',
      },
    };
    if (isFixedRoomWall(solid)) solid.physicsBody.anchorRecoil = false;
    return helpers.spawnEntity(solid);
  },

  /**
   * Tag-checked release: only entities carrying our roomOwner tag ever die here. Between two rounds of
   * Swarm what the pilot has on his Rope, or threw a moment ago, is let out of the room instead: a loose
   * body like any other from then on.
   */
  _releaseRoom(reason, betweenRounds = false) {
    const load = this._crane?.body;
    if (load?.data.craneHeld) {
      load.data.craneHeld = false;
      // The round takes the load with its room; the Foundry set sends the trolley home with it.
      this._emit('foundry:craneRelease', { entityId: load.id, cancelled: true, at: simTimeOf(this.state) });
    }
    if (this._crane?.loads.length) {
      // Every billet the crane brought this round goes with the room, off whatever line holds it.
      const lines = getCombatKernel(this.ctx).attachments;
      for (const billet of this._crane.loads) {
        for (const line of lines.listForEntity(billet.id, true)) lines.breakAttachment(line, 'room_released');
      }
    }
    const billets = this._crane?.loads;
    const ids = this._roomIds || [];
    this._roomIds = [];
    this._roomSolids = new Map();
    const state = this.state;
    if (ids.length === 0 || !state || !state.entities || typeof state.entities.get !== 'function') {
      return 0;
    }
    const kept = betweenRounds ? haulKeepIds(state) : null;
    let n = 0;
    for (const id of ids) {
      const solid = state.entities.get(id);
      if (!solid || solid.alive === false) continue;
      if (!solid.data || solid.data.roomOwner !== ARENA_ROOM_OWNER) continue;
      // The room's machines (type station) go with the room whatever hangs on them, and so do the crane's billets.
      if (kept && (kept.has(id) || pilotJustThrew(state, solid)) && solid.type !== 'station' && !billets?.includes(solid)) {
        delete solid.data.roomOwner;
        delete solid.data.roomSolidId;
        continue;
      }
      solid.alive = false;
      if (reason === 'wave_cleared' && Number.isInteger(this._wave) && this._wave > 0
        && typeof solid.data.roomSolidId === 'string'
        && solid.data.roomSolidId.startsWith(`survival-room-w${this._wave}-`)) {
        this._emit('entity:retired', { id: solid.id, occupantGeneration: solid.occupantGeneration,
          type: solid.type, pos: { x: solid.pos.x, z: solid.pos.z }, reason: 'survival-room-wave-cleared',
          owner: ARENA_ROOM_OWNER, roomSolidId: solid.data.roomSolidId, wave: this._wave, simTime: state.simTime });
      }
      n++;
    }
    return n;
  },

  /** The director's overdrive factor for an installed field — 1 while nothing runs hot. */
  _surgeScale(fieldId) {
    const dir = this._swarmEvents;
    return dir && typeof dir.fieldStrengthScale === 'function'
      ? dir.fieldStrengthScale(fieldId) : 1;
  },

  _reset() {
    this._star = null;
    this._fieldIds = [];
    this._deferredFields = null;
    this._deferredUntil = null;
    this._mineIds = [];
    this._encounterId = null;
    this._phase = null;
    this._note = '';
    this._wave = 0;
    this._lawId = null;
    this._arenaId = null;
    this._installedAt = 0;
    this._cycleMachinery = false;
    this._conveyorPhase = null;
    this._authoredStrength = 0;
    this._cryoRoom = null;
    this._cryoVents = new Map();
    this._cryoShocked = new Set();
    this._spaceBoundaryAlert = false;
    this._crane = null;
    this._craneCall = null;
    this._spentBillets = null;
    this._roomIds = [];
    this._roomSolids = new Map();
    this._pendingRoomImpact = null;
    this._toys = [];
    this._machines = null;
    this._rowFields = [];
    this._installedFields = [];
    this._plateTheftRunToken = null;
  },

  _emit(event, payload) {
    if (this.bus && typeof this.bus.emit === 'function') this.bus.emit(event, payload);
  },
};
