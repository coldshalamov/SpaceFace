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
//   * It is calibrated to the AUTHORED ENVIRONMENTAL precedent, not to the player tools. The Cinder
//     Sluice current is radius 620 / strength 150 (src/data/environmentalMachinery.js:40-41).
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
// registers them on install and applies crusher/current force in update. Cinder machinery is a
// cheap no-op unless that law is live.

import { liveSurvivalRun } from '../core/runState.js';
import { entityIndexLane } from '../core/entityIndexRead.js';
import { isFixedRoomWall, queryRoomSolid } from '../core/entityQuery.js';
import { Masks } from '../core/entity.js';
import { readPhysicsTelemetry, requestPhysicsTelemetry, writePhysicsControl, queuePhysicsImpulse, resolvePhysicsBodySpec } from '../core/physicsAuthority.js';
import { keepBreakupBody, pressWreck } from './hullFracture.js';
import { ensureCombatant } from '../combat/runtime.js';
import { getCombatKernel } from '../combat/kernel.js';
import { terrainCrumpleDamage, playerTerrainCrumpleDamage, playerTerrainBounceSpeed, readRecentImpulseProvenance, readPlayerAssistChain, IMPULSE_PROVENANCE_MAX_AGE_TICKS, TERRAIN_CRUMPLE_LAW, PLAYER_TERRAIN_CRUMPLE_LAW } from '../combat/impulseKernel.js';
import { scalarHitToDamagePacket } from '../combat/damage.js';
import { deliverContinuousImpulseInto } from '../combat/physicalEffects.js';
import { CRYO_LOCK_DURATION_TICKS, CRYO_LOCK_STATUS_ID } from '../combat/cryoLock.js';
import { BURNING_STATUS_ID, resolveThermalShock } from '../combat/thermalShock.js';
import { isSwarmRuleset } from './survivalSwarm.js';
import { POWERED_CONVEYOR_RULESET } from '../data/survivalMutators.js';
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
  listArenaToys,
  shutterCutsLine,
  shutterCommand,
  shutterJammed,
  shutterPhase,
  stepCrusher,
} from '../data/arenaModuleLibrary.js';
import { SURVIVAL_ARENA_PHASES as CANONICAL_ARENA_PHASES } from '../data/survivalWaves.js';
import { FOUNDRY_ARENA_ID, gateBearing } from '../data/swarmArenaLayout.js';
import {
  ARENA_ROOM_OWNER, FOUNDRY_BILLET, isBilletStrike,
  alongBearing, foundryCraneTrolleyZ, planArenaFurnitureFrame, planFoundryFurniture, planFoundryToys, point,
} from '../data/foundryArenaPlan.js';
import {
  foundryPlateShape, foundryPlateProxy, predictFoundryPlateContact,
} from '../data/foundryPlate.js';
import { activeFoundryHall, ensureFoundryHall, forgetFoundryHall } from './foundryHallRuntime.js';
import {
  activeSwarmSpaceLevel,
  ensureSwarmSpaceLevel,
  forgetSwarmSpaceLevel,
} from './swarmSpaceLevelRuntime.js';
import { foundryBreachId, foundryHallEnclosed } from '../data/foundryHall.js';
import { indexedTypeScan } from '../world/livingWorldViews.js';
import { createPlateTheft, preparePlateTheftRoom } from './foundryPlateTheft.js';
import { foundryFurnitureProxy } from '../data/foundryFurniture.js';
import { CINDER_ARENA_ID, planCinderInstall, stepCinderMachinery } from './cinderSluiceArena.js';
import {
  CRYO_ARENA_ID,
  CRYO_PROP_HOME_EPS,
  CRYO_PROP_VENT_TICKS,
  applyCryoDrift,
  createCryoRoomLineage,
  cryoZoneAt,
  planCryoInstall,
} from './cryoDriftArena.js';
import { readCryoWeatherCue } from './cryoWeatherRead.js';
import { LAGRANGE_ARENA_ID, planLagrangeInstall, planLagrangeSpaceInstall } from './lagrangeCrucible.js';
import {
  STORM_ARENA_ID,
  STORM_DISCHARGE_DAMAGE,
  STORM_DISCHARGE_FIRST_S,
  STORM_DISCHARGE_MAX_EXTRAS,
  STORM_DISCHARGE_PERIOD_S,
  STORM_DISCHARGE_PLAYER_WIRE_S,
  STORM_DISCHARGE_RADIUS,
  STORM_DISCHARGE_WARNING_S,
  STORM_ISLAND_RADIUS,
  STORM_RELAY_COUNT,
  STORM_RELAY_ORBIT,
  STORM_RELAY_PERIOD,
  conductAlongGraph,
  buildConductivityGraph,
  createStormLineage,
  dischargeBiteTargets,
  placeStormRelays,
  planStormInstall,
  selectDischargeOrigin,
  stormGraphNodes,
  stormRelayGuide,
} from './stormLatticeArena.js';
import { MILL_ARENA_ID, planMillInstall } from './asteroidMillArena.js';
import { HIVE_ARENA_ID, planHiveInstall } from './theHiveArena.js';
import { orbitNodePose } from '../combat/orbitNodes.js';
import { createSwarmEventDirector, swarmEventFrame, bearingPoint } from './swarmEvents.js';
import { createSwarmLegendaryDirector } from './swarmLegendaries.js';
import { createSwarmCallinsDirector } from './swarmCallins.js';
import { createFreightLaneDirector } from './freightLane.js';
import { createSwarmFloorDirector } from './swarmFloor.js';
import { createHazardTotemDirector } from './hazardTotems.js';
import { isHostileToPlayer } from './scannerReadModel.js';
import { HAZARD_TOTEM_TAG } from '../data/hazardTotems.js';
import { emitFoundryPressCues } from './foundryGate.js';
import { swarmEventFor } from '../data/swarmEvents.js';
import { KILN_CRANE_LINE } from '../data/barks.js';

const CRYO_LOCK_REFRESH_LEAD_TICKS = 30;
const BURNING_STATUS_DURATION_TICKS = 120;
// One crush receipt per body per half second: the jaws GRIND a hull held at crumple speed,
// they do not stack a full contact receipt every tick. Matches the tumble-rake receipt cadence.
const CRUSH_RECEIPT_COOLDOWN_TICKS = 30;
// R13-6: ids found qualifying in the start press bed this tick (reused, no per-tick allocation).
const _pressTrapSeenScratch = new Set();


/** Axis-aligned half extents of a Foundry level piece (machines carry them; wall plates derive them). */
function foundryHallBoxOf(toy) {
  if (Number.isFinite(toy.halfX) && Number.isFinite(toy.halfZ)) return { hx: toy.halfX, hz: toy.halfZ };
  const w = Number(toy.halfWidth) || Number(toy.radius) || 0;
  const d = Number(toy.halfDepth) || w;
  const alongX = !toy.normal || Math.abs(toy.normal.z) > 0.5;
  return alongX ? { hx: w, hz: d } : { hx: d, hz: w };
}
function finiteOf(value, fallback = 0) {
  return Number.isFinite(value) ? value : fallback;
}

export { CINDER_ARENA_ID, CRYO_ARENA_ID, LAGRANGE_ARENA_ID, STORM_ARENA_ID, MILL_ARENA_ID, HIVE_ARENA_ID };
export {
  ARENA_ROOM_OWNER, FOUNDRY_CRUSHER_WAVE_PERIOD, arenaStreamSeed,
} from '../data/foundryArenaPlan.js';

export const LAW_ARENA_IDS = Object.freeze([
  LAGRANGE_ARENA_ID,
  CINDER_ARENA_ID,
  CRYO_ARENA_ID,
  STORM_ARENA_ID,
  MILL_ARENA_ID,
  HIVE_ARENA_ID,
]);

const CINDER_CYCLE_PHASES = new Set([
  'idle',
  'shutter_slow',
  'furnace_active',
  'shutter_alternating',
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
const _throatImpulseResult = { accepted: false, x: 0, y: 0, z: 0 };
const _throatScratch = [];
// The Lagrange throat: a centre held inside the radius this long is consumed; the pilot pays a
// fraction of max hull per second instead; a towed totem is shoved back out at this acceleration.
const THROAT_DWELL_S = 0.25;
const THROAT_PILOT_HULL_PER_S = 0.2;
const THROAT_DRAIN_PULSE_S = 0.25;
const THROAT_TOTEM_PUSH = 300;
const _arenaProjectileScratch = [];
const _heldBodyScratch = new Set();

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
  for (let i = 0; i < toys.length && out.length < ARENA_TOY_MAX; i++) {
    const toy = toys[i];
    if (!toy || typeof toy !== 'object') continue;
    if (toy.hazardType === 'radiation') continue;
    if (!ARENA_TOY_HAZARDS.includes(toy.hazardType)) continue;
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

function isLawArena(arenaId) {
  return arenaId === LAGRANGE_ARENA_ID
    || arenaId === CINDER_ARENA_ID
    || arenaId === CRYO_ARENA_ID
    || arenaId === STORM_ARENA_ID
    || arenaId === MILL_ARENA_ID
    || arenaId === HIVE_ARENA_ID;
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
    // Keep the proven bank room and replace only its law. The offset leaves the pilot's
    // starting position in a quiet side pocket; the current never cages a slow build.
    const install = planArenaInstallBody({ ...args, arenaPhase: 'idle', bossRoom: null });
    const at = args.anchor || { x: 0, z: 0 };
    const lane = gateBearing('front');
    const across = { x: -lane.z, z: lane.x };
    const center = point(at, across.x * ROOM_SOLID_PILOT_CLEARANCE * 2,
      across.z * ROOM_SOLID_PILOT_CLEARANCE * 2);
    const sluice = planCinderInstall({ arenaPhase: 'idle', at: center, lane, across });
    const current = sluice.fields[0];
    install.phase = args.arenaPhase;
    install.note = 'Powered conveyor: warning, downstream surge, then calm. Carry foes into the plates or hold the quiet sides. No rig required.';
    install.fields = [{ ...current, poweredStrength: current.strength, strength: 0 }];
    install.toys.push({ ...sluice.toys[0], id: 'powered_conveyor', poweredCycle: true });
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
  if (!isLawArena(arenaId) && phase === 'idle') {
    // PQ-133.04 R3: Foundry idle is no longer empty — wave one installs the authored bank room
    // (three reflective plates plus gate posts marking the arrival lane). Every other non-law
    // arena keeps the honest nothing.
    if (arenaId === FOUNDRY_ARENA_ID) {
      return decorateBossRoom(finalizeInstall({
        phase,
        note: 'three bank plates around the quiet room, and the arrival gate marked',
        fields: [],
        mines: [],
        cover: false,
        toys: planFoundryFurniture({ arenaPhase: phase, at, wave, seed, laneGate, hall, machines }),
      }), bossRoom);
    }
    return empty;
  }
  if (isLawArena(arenaId) && !SURVIVAL_ARENA_PHASES.includes(phase)) return empty;

  const { spin, lean, lane, across } = planArenaFurnitureFrame({ seed, wave, laneGate });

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
  if (arenaId === CINDER_ARENA_ID) {
    return decorateBossRoom(finalizeInstall(planCinderInstall({
      arenaPhase: phase, at, lane, across, spin,
    })), bossRoom);
  }
  if (arenaId === CRYO_ARENA_ID) {
    return decorateBossRoom(finalizeInstall(planCryoInstall({
      arenaPhase: phase, at, lane, across, spin,
    })), bossRoom);
  }
  if (arenaId === STORM_ARENA_ID) {
    return decorateBossRoom(finalizeInstall(planStormInstall({
      arenaPhase: phase, at, lane, across, spin, simTime: 0,
    })), bossRoom);
  }
  if (arenaId === MILL_ARENA_ID) {
    return decorateBossRoom(finalizeInstall(planMillInstall({
      arenaPhase: phase, at, lane, across, lean, spin,
    })), bossRoom);
  }
  if (arenaId === HIVE_ARENA_ID) {
    return decorateBossRoom(finalizeInstall(planHiveInstall({
      arenaPhase: phase, at, lane, across, lean, spin,
    })), bossRoom);
  }

  switch (phase) {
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

function playerTeam(state) {
  const player = state && state.entities && state.playerId != null
    && typeof state.entities.get === 'function'
    ? state.entities.get(state.playerId)
    : null;
  return player && player.team != null ? player.team : 0;
}

// Decorate-once id sorts (fh2-engine-sim-34): the String(id) key is computed
// once per element into reused scratch, never per comparison. The order is the
// identical lexicographic String(id) order (stable for equal keys), so every
// toy pass and discharge sees the same sequence the old comparator produced.
const _arenaIdSortKeys = [];
const _arenaIdSortOrder = [];
const _arenaIdSortValues = [];
const _arenaSortDists = [];

function sortArenaBodiesById(list) {
  const n = list.length;
  if (n < 2) return list;
  const keys = _arenaIdSortKeys;
  const order = _arenaIdSortOrder;
  const values = _arenaIdSortValues;
  keys.length = n;
  order.length = n;
  values.length = n;
  for (let i = 0; i < n; i++) {
    values[i] = list[i];
    order[i] = i;
    keys[i] = String(list[i].id);
  }
  order.sort((a, b) => {
    const ka = keys[a];
    const kb = keys[b];
    return ka < kb ? -1 : ka > kb ? 1 : 0;
  });
  for (let i = 0; i < n; i++) list[i] = values[order[i]];
  return list;
}

function liveArenaBodies(state) {
  const list = _arenaBodiesScratch;
  list.length = 0;
  const shipLike = entityIndexLane(state, 'shipLike');
  if (shipLike) {
    for (let i = 0; i < shipLike.length; i++) {
      const entity = shipLike[i];
      if (!entity || entity.alive === false || !entity.pos) continue;
      list.push(entity);
    }
  } else if (state && state.entities && typeof state.entities.values === 'function') {
    for (const entity of state.entities.values()) {
      if (!entity || entity.alive === false || !entity.pos) continue;
      if (entity.type && entity.type !== 'ship' && entity.type !== 'drone') continue;
      list.push(entity);
    }
  } else if (state && Array.isArray(state.entityList)) {
    for (let i = 0; i < state.entityList.length; i++) {
      const entity = state.entityList[i];
      if (!entity || entity.alive === false || !entity.pos) continue;
      if (entity.type && entity.type !== 'ship' && entity.type !== 'drone') continue;
      list.push(entity);
    }
  }
  sortArenaBodiesById(list);
  return list;
}

function bodySnapshot(entity) {
  const vel = entity && entity.vel && typeof entity.vel === 'object' ? entity.vel : null;
  const vx = Number.isFinite(entity && entity.vx) ? entity.vx : (vel && Number.isFinite(vel.x) ? vel.x : 0);
  const vz = Number.isFinite(entity && entity.vz) ? entity.vz : (vel && Number.isFinite(vel.z) ? vel.z : 0);
  return {
    id: entity && entity.id,
    pos: entity && entity.pos,
    vx,
    vz,
    statuses: Array.isArray(entity && entity.statuses) ? entity.statuses : [],
  };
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

function toyBodyOf(entity) {
  const snap = bodySnapshot(entity);
  return {
    pos: entity && entity.pos,
    vel: { x: snap.vx, z: snap.vz },
    vx: snap.vx,
    vz: snap.vz,
    mass: Number.isFinite(entity && entity.mass) ? entity.mass : ARENA_TOY_LIGHT_MASS,
    radius: Number.isFinite(entity && entity.radius) ? entity.radius : ARENA_TOY_LIGHT_RADIUS,
  };
}

function liveProjectiles(state) {
  const list = _arenaProjectileScratch;
  list.length = 0;
  const indexed = state && state.entityIndex && Array.isArray(state.entityIndex.projectiles)
    ? state.entityIndex.projectiles
    : null;
  const source = indexed || (state && Array.isArray(state.entityList) ? state.entityList : null);
  if (source) {
    for (let i = 0; i < source.length; i++) {
      const entity = source[i];
      if (!entity || entity.alive === false || entity.type !== 'projectile' || !entity.pos) continue;
      list.push(entity);
    }
  } else if (state && state.entities && typeof state.entities.values === 'function') {
    for (const entity of state.entities.values()) {
      if (!entity || entity.alive === false || entity.type !== 'projectile' || !entity.pos) continue;
      list.push(entity);
    }
  }
  sortArenaBodiesById(list);
  return list;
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
    // The swarm event director is hosted under this slot — it telegraphs and spends through
    // the same seams this system already owns, ticking inside this update() before fields run.
    this._swarmEvents = createSwarmEventDirector(ctx);
    this._swarmEvents.init();
    // Row-270 — the room legendary director is hosted on the same slot for the same reason:
    // a Heart field registered here is felt by this tick's field pass, a Domino impulse queued
    // here is solved by this tick's physics pass, and death callbacks stay enqueue-only.
    this._legendaries = createSwarmLegendaryDirector(ctx);
    this._legendaries.init();
    // SEED-SW-01..07 — the call-in director rides the same fixed slot: the bomb edge is resolved
    // here, and the wave teardown removes every called body with the room.
    this._callins = createSwarmCallinsDirector(ctx);
    this._callins.init();
    // A01-02 — the Foundry freight lane is ambient room machinery on the same slot: it arms on
    // helios_core installs, drives its string through this tick's physics pass, and tears down
    // with the room.
    this._freight = createFreightLaneDirector(ctx);
    this._freight.init();
    // A01-04 — the floor's buyable pads ride the same slot: they arm on helios_core installs,
    // buy through the run purse on fly-through, and tear down with the room.
    this._floor = createSwarmFloorDirector(ctx);
    this._floor.init();
    // HAZARD-TOW-1 — towable hazards (the Arc Coil) spawn with the Foundry hall and persist across rounds.
    this._hazards = createHazardTotemDirector(ctx);
    this._hazards.init();
    this._plateTheft = createPlateTheft(ctx);
    this._plateTheftPlan = null;
    if (!this.bus || typeof this.bus.on !== 'function') return;
    this._unsubs.push(this.bus.on('run:modifierRecorded', (p) => this._onCallinRecorded(p)));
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
    this._unsubs.push(this.bus.on('run:waveCleared', () => this._teardown('wave_cleared')));
    this._unsubs.push(this.bus.on('run:openingLessonReleased', () => {
      const deferred = this._deferredFields;
      this._deferredFields = null;
      if (deferred) this._installFields(deferred);
    }));
    this._unsubs.push(this.bus.on('run:ended', () => this._teardown('run_ended')));
    // Mines report themselves as they land; this is the only way to know WHICH entities are ours.
    // `mines.releaseAll` would also take the player's own mines, so it is never called from here.
    this._unsubs.push(this.bus.on('mines:placed', (p) => this._onMinePlaced(p)));
    this._unsubs.push(this.bus.on('tether:attached', (p) => this._observeStormLine(p)));
    this._unsubs.push(this.bus.on('tether:broken', (p) => this._observeStormLine(p)));
    this._unsubs.push(this.bus.on('tether:rebound', (p) => this._observeStormLine(p)));
    this._unsubs.push(this.bus.on('survivalArena:stormPresented', (p) => this._onStormPresented(p)));
    // fields._clearAll (sector change / new game / save load) empties the kernel under us. Drop the
    // bookkeeping so teardown never reports releasing something the kernel no longer holds.
    const forget = () => {
      this._forgetFields();
      if (this._lawId === POWERED_CONVEYOR_RULESET) this._teardown('world_changed');
    };
    this._unsubs.push(this.bus.on('sector:enter', forget));
    this._unsubs.push(this.bus.on('sector:exit', forget));
    this._unsubs.push(this.bus.on('save:loaded', forget));
    this._unsubs.push(this.bus.on('save:restoring', () => this._resetStormDischarge()));
    this._unsubs.push(this.bus.on('save:loaded', () => this._resetStormDischarge()));
  },

  destroy() {
    if (this._swarmEvents) this._swarmEvents.destroy();
    if (this._legendaries) this._legendaries.destroy();
    if (this._callins) this._callins.destroy();
    if (this._freight) this._freight.destroy();
    if (this._floor) this._floor.destroy();
    if (this._hazards) this._hazards.destroy();
    if (this._plateTheft) this._plateTheft.destroy();
    this._teardown('destroy');
    for (const off of this._unsubs || []) if (typeof off === 'function') off();
    this._unsubs = [];
  },

  newGame() {
    this._teardown('new_game');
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
      relayPositions: this._relayLive && this._relayLive.size
        ? Object.fromEntries([...this._relayLive].map(([k, v]) => [k, { ...v }]))
        : null,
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
    // The legendary director ticks ahead of the survival gate on purpose: when the run is gone
    // it must still run once to release its field and drop its pending shoves.
    if (this._legendaries) this._legendaries.update(_dt, st);
    if (this._callins) this._callins.update(_dt, st);
    if (this._hazards) this._hazards.update(_dt, st);
    this._meltSpentBillets();
    if (!liveSurvivalRun(st)) {
      if (this._dischargePending) this._resetStormDischarge();
      return;
    }
    if (this._cycleMachinery) {
      const system = this._fieldsSystem();
      if (system && typeof system.updateExternal === 'function') {
        const elapsed = simTimeOf(st) - (this._installedAt || 0);
        const cycle = stepCinderMachinery(elapsed);
        // The surge factor rides INSIDE the per-tick write — a one-shot patch would die on the
        // next machinery update, and the authored strength coming back is the window's calm.
        const strength = cycle.strength === 0 ? 0
          : this._authoredStrength * this._surgeScale(ARENA_FIELD_SLOT_IDS[0]);
        const applied = system.updateExternal(ARENA_FIELD_SLOT_IDS[0], { strength });
        if (applied && this._lawId === POWERED_CONVEYOR_RULESET && this._conveyorPhase !== cycle.phase) {
          this._conveyorPhase = cycle.phase;
          if (cycle.phase === 'surge') this._emit('audio:cue', { id: 'sfx_field_deploy_cone', gain: 0.4 });
          this._emit('toast', { text: `Conveyor ${cycle.phase}: ${cycle.phase === 'surge'
            ? 'downstream carries; the sides stay quiet' : cycle.phase === 'warning'
              ? 'pulse incoming; watch the workpiece' : 'power off; momentum remains'}`, kind: 'info', ttl: 2 });
        }
      }
    } else if (this._lawId === CRYO_ARENA_ID) {
      this._tickCryo(st);
    } else if (this._lawId === STORM_ARENA_ID) {
      this._tickStorm(st);
    }
    this._releaseRoundFields(st);
    if (this._swarmEvents) this._swarmEvents.update(_dt, st);
    if (this._freight) this._freight.update(_dt, st);
    if (this._floor) this._floor.update(_dt, st);
    if (this._plateTheft) this._plateTheft.update(_dt);
    this._tickToys(_dt, st);
    this._tickPlayerSlams(st);
    this._updateFoundryApproach(st);
    this._containHallScrap(st);
    this._containSpace(st, _dt);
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
    for (const e of indexedTypeScan(state, 'wrecks')) {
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
    for (const type of ['asteroids', 'wrecks']) {
      for (const entity of indexedTypeScan(state, type)) {
        if (!entity || entity.alive === false || !entity.pos || entity.data?.roomOwner === ARENA_ROOM_OWNER) continue;
        if (!(entity.physicsBody?.dynamic !== false)) continue;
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
    for (const entity of indexedTypeScan(state, 'physicsDynamics')) {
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
    for (const toy of level.solids || []) {
      const entity = this._spawnRoomSolid(toy, `space-level-${toy.id}`, { clearPilot: false });
      if (!entity || entity.id == null) continue;
      record.ids.push(entity.id);
      record.solids.set(String(toy.id), entity);
    }
    this._emit('survivalArena:spaceLevelBuilt', {
      arenaId: level.arenaId,
      at: { x: level.at.x, z: level.at.z },
      solids: record.ids.length,
      gates: (level.gates || []).map((gate) => ({ id: gate.id, gate: gate.gate, pos: { ...gate.pos } })),
    });
  },

  _adoptSpaceLevelSolids() {
    const record = this._space;
    if (!record) return;
    for (const [toyId, entity] of record.solids) {
      if (entity && entity.alive !== false && !this._roomSolids.has(toyId)) this._roomSolids.set(toyId, entity);
    }
  },

  _releaseSpaceLevel(reason) {
    const record = this._space;
    if (!record) return 0;
    this._space = null;
    this._setSpaceBoundaryAlert(false);
    const state = this.state;
    let n = 0;
    for (const id of record.ids) {
      const solid = state && state.entities && typeof state.entities.get === 'function' ? state.entities.get(id) : null;
      if (!solid || solid.alive === false) continue;
      if (!solid.data || solid.data.roomOwner !== ARENA_ROOM_OWNER) continue;
      solid.alive = false;
      n++;
    }
    for (const [toyId, entity] of record.solids) {
      if (this._roomSolids && this._roomSolids.get(toyId) === entity) this._roomSolids.delete(toyId);
    }
    if (state && activeSwarmSpaceLevel(state) === record.level) forgetSwarmSpaceLevel(state);
    if (n > 0) this._emit('survivalArena:spaceLevelReleased', { reason, solids: n });
    return n;
  },

  // ---- install --------------------------------------------------------------

  /** SEED-SW-04..07 / S5 — a bought call-in charge queues for the player's Q press. */
  _onCallinRecorded(payload) {
    const record = payload && payload.record;
    if (!record || record.kind !== 'swarm_callin') return;
    const called = record.callinId === 'turret_drop' || record.callinId === 'drone_wing'
      || record.callinId === 'shield_dome' || record.callinId === 'decoy';
    if (!called || !this._callins) return;
    this._callins.queueCallin(record.callinId);
  },

  _onWavePlanned(payload) {
    const currentRun = liveSurvivalRun(this.state);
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
    const plan = payload && payload.plan;
    if (!plan || plan.ok === false) return;
    const phase = plan.arenaPhase;
    if (typeof phase !== 'string' || phase.length === 0) return;
    const wave = payload && Number.isInteger(payload.wave) ? payload.wave : run.wave;
    const seed = Number.isInteger(run.seed) ? run.seed : 1;
    // FOUNDRY-HALL-1: a Foundry Swarm run is one fixed, closed hall. It is placed the first
    // time a round is planned and every later round is installed in the same room.
    if (this._hall && this._hall.hall !== activeFoundryHall(state)) this._releaseHall('hall_replaced');
    // Zero-g space levels are the open-space sibling of the Foundry hall: fixed once per run,
    // never re-anchored onto the pilot. The Foundry hall must never be created here.
    const spaceLevel = ensureSwarmSpaceLevel(state);
    if (spaceLevel && this._space && this._space.level !== spaceLevel) this._releaseSpaceLevel('space_replaced');
    const hall = spaceLevel ? null : ensureFoundryHall(state);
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
      machines: plan.roomMachines || null,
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
    this._cycleMachinery = conveyor || (run.arenaId === CINDER_ARENA_ID && CINDER_CYCLE_PHASES.has(phase));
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
    this._stormAt = run.arenaId === STORM_ARENA_ID
      ? { x: install.at ? install.at.x : playerAnchor(state).x, z: install.at ? install.at.z : playerAnchor(state).z }
      : null;
    if (this._stormAt) this._stormRoomGeneration = (this._stormRoomGeneration || 0) + 1;
    this._relayLive = new Map();
    this._resetStormDischarge();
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
    if (hall) this._adoptHallSolids();
    if (spaceLevel) this._adoptSpaceLevelSolids();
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
      });
    }
    this._emit('survivalArena:installed', {
      wave,
      arenaId: run.arenaId,
      stormRoomGeneration: this._stormAt ? this._stormRoomGeneration : null,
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
    const retainAnchors = reason === 'wave_cleared'
      && liveSurvivalRun(this.state)?.ruleset === 'swarm';
    const released = {
      fields: this._releaseFields(),
      mines: this._releaseMines(),
      cover: this._releaseCover(retainAnchors),
      solids: this._releaseRoom(reason),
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
    const shock = resolveThermalShock({
      ...bodySnapshot(target), statuses: [lock.statusId, BURNING_STATUS_ID],
    }, { lineage: createCryoRoomLineage(state.tick), sourcePos: parcel.pos });
    if (!shock?.ok) return false;
    this._spendCryoShock(target, runtime, kernel, shock, state.tick);
    return true;
  },

  _tickCryo(state) {
    const room = this._cryoRoom;
    const ctx = this.ctx;
    if (!room || !ctx || !ctx.state || ctx.state !== state) return;
    this._syncCryoProps(state);
    const bodies = liveArenaBodies(state);
    const lineage = createCryoRoomLineage(Number.isInteger(state && state.tick) ? state.tick : 0);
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
      if (wantsHot && zone !== 'shock' && !burning && !hasPending(BURNING_STATUS_ID)) {
        kernel.statuses.schedule(entity, runtime, {
          id: BURNING_STATUS_ID,
          stacks: 1,
          durationTicks: BURNING_STATUS_DURATION_TICKS,
        }, { attackerId: CRYO_ARENA_ID });
      }

      const statusIds = [];
      if (cryo && cryo.expiresTick > tick) {
        for (let stack = 0; stack < Math.max(1, Math.trunc(cryo.stacks || 1)); stack++) statusIds.push(CRYO_LOCK_STATUS_ID);
      }
      if (burning && burning.expiresTick > tick) {
        for (let stack = 0; stack < Math.max(1, Math.trunc(burning.stacks || 1)); stack++) statusIds.push(BURNING_STATUS_ID);
      }
      const result = applyCryoDrift({ ...bodySnapshot(entity), statuses: statusIds }, room, { lineage, friendly });
      const hasCanonicalCryo = !!(cryo && cryo.expiresTick > tick);
      const hasCanonicalBurning = !!(burning && burning.expiresTick > tick);
      // D4 extinguishes active Burning under Cryo Lock. The room's plume and portable heat
      // supply the hot side of the reaction directly while the canonical Cryo Lock is active.
      const heatAcceptsBurn = !(Array.isArray(runtime.immunityTags)
        && runtime.immunityTags.includes('thermal_immune'));
      const hotSidePresent = heatAcceptsBurn && (hasCanonicalBurning || wantsHot);
      if (alreadyShockedThisExposure || !hasCanonicalCryo || !hotSidePresent
        || !result.shock || !result.shock.ok) continue;

      this._spendCryoShock(entity, runtime, kernel, result.shock, tick);
    }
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

  _tickToys(dt, state) {
    const toys = this._toys;
    if (!toys || toys.length === 0) return;
    // The opening lesson is a still room: the crushers and currents that shove bodies arrive
    // with the room's fields, when the lesson releases the pack — not before the first key.
    const roomStill = this._deferredFields != null;
    const step = Number.isFinite(dt) && dt > 0 ? dt : ARENA_TOY_DT;
    const elapsed = simTimeOf(state) - (this._installedAt || 0);
    const fields = this._installedFields || [];
    const bodies = liveArenaBodies(state);
    const projectiles = liveProjectiles(state);
    const foundry = this._hall;
    if (foundry && state.run?.phase === 'active' && foundry.machineStartedAt == null) {
      // The start press is a machine, not a wave law: its clock starts when the round is live so
      // the first warning lands 12 s after first control (CX-181 §2 A).
      foundry.machineStartedAt = simTimeOf(state);
      this._emit('foundry:machineClock', { startedAt: foundry.machineStartedAt });
    }

    for (let i = 0; i < toys.length; i++) {
      const toy = toys[i];
      if (!toy) continue;
      const reentryFurnace = toy.kind === 'furnace' && toy.effect === 'reentry_burn';
      if (roomStill && ((toy.kind === 'crusher' && !toy.ram) || toy.kind === 'shutter' || toy.kind === 'current' || reentryFurnace)) continue;
      if (toy.kind === 'crane') {
        if (foundry && !roomStill && state.run?.phase === 'active' && Number.isFinite(foundry.machineStartedAt)) {
          this._tickCrane(toy, state, foundry);
        }
        continue;
      }
      // The Escapement is a hall ram on its own beat: the crusher law, kept out of the press voice.
      if (toy.kind === 'crusher' || toy.kind === 'escapement') {
        const ram = toy.ram === true;
        const radial = toy.fieldKind === 'well';
        const nativePull = radial || ram;
        const index = state.entityIndex;
        const foundryPress = toy.id === 'foundry_start_press_ram' && foundry;
        // The start press and the Escapement are hall machines: they rest until the round is live
        // and then run on the hall's machine clock, the one the Foundry set draws them on.
        const hallMachine = foundryPress || (toy.kind === 'escapement' && foundry);
        if (hallMachine && foundry.machineStartedAt == null) continue;
        const crusherElapsed = hallMachine ? simTimeOf(state) - foundry.machineStartedAt : elapsed;
        // R13-6: the start press also bites what enters its bed (the trap keeps its own clock).
        const pressClock = foundryPress && toy.trap
          ? this._tickPressTrap(toy, foundry, state, crusherElapsed) : undefined;
        const pressPhase = crusherPhase(toy, crusherElapsed, pressClock).phase;
        // LOOK-6: the press speaks on its own phase edges (audio-only, out of the replay hash).
        if (toy.pressId != null) emitFoundryPressCues(toy, pressPhase, this.bus);
        if (ram && pressPhase !== 'surge') continue;
        const swallows = radial && toy.swallow === true;
        let candidates = ram ? (entityIndexLane(state, 'physicsDynamics')
          || state.entities.values()) : bodies;
        if (swallows) {
          // The throat pulls and eats loose rocks and wrecks by the same law as hulls.
          const all = _throatScratch;
          all.length = 0;
          for (let b = 0; b < bodies.length; b++) all.push(bodies[b]);
          for (const [lane, type] of [['asteroids', 'asteroid'], ['wrecks', 'wreck']]) {
            for (const rock of indexedTypeScan(state, lane)) {
              if (!rock || rock.type !== type || rock.alive === false || !rock.pos || rock.data?.roomOwner === ARENA_ROOM_OWNER
                || rock.physicsBody?.dynamic === false) continue;
              all.push(rock);
            }
          }
          candidates = all;
        }
        const ramReachSq = ram ? (toy.radius + toy.anvilRadius) ** 2 : 0;
        for (const entity of candidates) {
          if (ram && (!entity?.pos || entity.alive === false || entity.type === 'projectile'
              || entity.type === 'fx' || entity.type === 'pickup'
              || (entity.pos.x - toy.pos.x) ** 2 + (entity.pos.z - toy.pos.z) ** 2 > ramReachSq)) continue;
          const body = toyBodyOf(entity);
          if (nativePull) {
            const spec = resolvePhysicsBodySpec(entity);
            if (!spec?.dynamic || entity.flags?.docked || (entity.id === state.playerId && state.ui?.docked)) continue;
            body.mass = spec.mass;
            if (Number.isFinite(entity.vel?.x) && Number.isFinite(entity.vel.z)) body.vel = entity.vel;
          }
          const next = stepCrusher(toy, body, crusherElapsed, step, pressClock);
          if (nativePull) {
            const dvx = next.vel.x - body.vel.x;
            const dvz = next.vel.z - body.vel.z;
            if (dvx !== 0 || dvz !== 0) {
              // The native owner applies the pull. It must not replace the
              // pilot's previous throw provenance with room attribution.
              deliverContinuousImpulseInto(state, entity, {
                x: dvx * body.mass, z: dvz * body.mass,
              }, { kind: 'arena_throat' }, step, _throatImpulseResult);
            }
          } else {
            writeVel(entity, next.vel.x, next.vel.z);
          }
          // The verdict the room used to throw away: surge-phase jaws meeting a body at
          // crumple speed. The bite is the terrain-crumple law's own reading, credited to
          // whoever set the body moving — the hazard is a weapon the physics aims. The ram
          // is the same law with a body: surge + a centre inside `anvilRadius` (CX-181 §2 A).
          if (swallows) this._throatStep(entity, toy, step, state);
          else if (next.crushed) this._crushBody(entity, toy, next, state);
        }
      } else if (reentryFurnace && this.ctx) {
        // An annulus around the planetoid, including both authored edges.
        // The lip marker's circle is presentation data.
        const kernel = getCombatKernel(this.ctx);
        const innerSq = toy.innerRadius ** 2;
        const outerSq = toy.outerRadius ** 2;
        for (const entity of bodies) {
          const distanceSq = (entity.pos.x - toy.sourceCenter.x) ** 2 + (entity.pos.z - toy.sourceCenter.z) ** 2;
          if (!(distanceSq >= innerSq && distanceSq <= outerSq)) continue;
          const runtime = ensureCombatant(state, entity, kernel.catalog);
          if (!runtime || runtime.statuses?.[BURNING_STATUS_ID]
            || runtime.pendingStatuses?.some(status => status?.id === BURNING_STATUS_ID)) continue;
          // One ordinary exposure burns at the status's own periodic cadence,
          // and only an expired burn can be reacquired while still inside.
          kernel.statuses.schedule(entity, runtime, {
            id: BURNING_STATUS_ID, stacks: 1, durationTicks: BURNING_STATUS_DURATION_TICKS,
          }, { attackerId: LAGRANGE_ARENA_ID });
        }
      } else if (toy.kind === 'current' && !coneFieldBacksCurrent(fields, toy)) {
        for (let b = 0; b < bodies.length; b++) {
          const entity = bodies[b];
          const body = toyBodyOf(entity);
          const acc = currentCarry(toy, body);
          writeVel(entity, body.vx + acc.ax * step, body.vz + acc.az * step);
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
        // Non-authoritative law-arena shutters keep the predictive cut.
        for (let p = 0; p < projectiles.length; p++) {
          const shot = projectiles[p];
          if (shot.alive === false) continue;
          const vel = toyBodyOf(shot).vel;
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
      // PQ-133.04 R3 Stage A: the room plate branch is GONE. Plates are authored room solids
      // whose bank acceptance lives in the combat kernel (resolveLiveAttackHit -> resolveRicochet
      // over a physics-issued receipt); the room neither reflects shots nor emits bank feedback.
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
    const origin = Number.isFinite(toy.cycleOriginS) ? toy.cycleOriginS - foundry.machineStartedAt : null;
    let clock = origin == null ? undefined : {
      originS: origin, trap: !toy.forgeStroke,
      tellS: toy.forgeStroke ? toy.cycle.warningS : trap.tellS,
      surgeS: toy.forgeStroke ? toy.cycle.surgeS : trap.surgeS,
    };
    const inside = toy.trapInside || (toy.trapInside = new Set());
    const seen = _pressTrapSeenScratch;
    seen.clear();
    const playerId = state.playerId;
    const team = playerTeam(state);
    const tick = state.tick | 0;
    const anvilX = finiteOf(toy.anvil && toy.anvil.x, 0);
    const anvilZ = finiteOf(toy.anvil && toy.anvil.z, 0);
    const minSpeedSq = trap.minSpeedWuS * trap.minSpeedWuS;
    const trapRun = liveSurvivalRun(state);
    const swarmRoom = !!(trapRun && isSwarmRuleset(trapRun.ruleset));
    const candidates = entityIndexLane(state, 'physicsDynamics')
      || state.entities.values();
    let tripped = false;
    let bedPlayerActorId = null;
    for (const entity of candidates) {
      if (!entity?.pos || entity.alive === false || entity.id === playerId
          || entity.type === 'projectile' || entity.type === 'fx' || entity.type === 'pickup'
          || entity.flags?.docked) continue;
      if (Math.abs(entity.pos.x - anvilX) > trap.bedHalfX || Math.abs(entity.pos.z - anvilZ) > trap.bedHalfZ) continue;
      // The native velocity first, as the ram's own pull reads it; `vx/vz` can be a stale mirror.
      const vel = entity.vel;
      const nativeVel = Number.isFinite(vel?.x) && Number.isFinite(vel.z);
      const vx = nativeVel ? vel.x : finiteOf(entity.vx, 0);
      const vz = nativeVel ? vel.z : finiteOf(entity.vz, 0);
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
    clock = { originS: now - foundry.machineStartedAt, trap: !toy.forgeStroke,
      tellS: toy.forgeStroke ? toy.cycle.warningS : trap.tellS,
      surgeS: toy.forgeStroke ? toy.cycle.surgeS : trap.surgeS };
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
  _tickCrane(toy, state, foundry) {
    const now = simTimeOf(state);
    const crane = this._crane ??= { body: null, loads: [], serial: 0,
      nextAt: foundry.machineStartedAt + toy.firstS, departedAt: now, releaseAt: now, warned: false };
    const load = crane.body;
    if (load?.data.craneHeld) {
      const lines = load.alive !== false ? getCombatKernel(this.ctx)?.attachments?.listForEntity(load.id, true) : null;
      const stolen = !!lines?.some(line => line.targetId === load.id && line.targetGeneration === load.occupantGeneration
        && (line.controllerId ?? line.ownerId) === state.playerId);
      if (!stolen && load.alive !== false && now < crane.releaseAt) {
        const seatZ = toy.pos.z + foundryCraneTrolleyZ(now - crane.departedAt, toy.stockZ, 0);
        if (Math.abs(load.pos.z - seatZ) > 1e-3) load.pos.z = seatZ;
        // The stencil lights for the last `warnS` of the hold, where the billet will land.
        if (!crane.warned && now >= crane.releaseAt - toy.warnS) this._warnCrane(crane);
        return;
      }
      load.data.craneHeld = false;
      if (stolen) delete load.data.craneClearance;
      crane.nextAt = now + toy.restS;
      this._emit('foundry:craneRelease', { entityId: load.id, stolen: !!stolen, x: load.pos.x, z: load.pos.z, at: now });
      return;
    }
    if (now < crane.nextAt) return;
    // The trolley takes on the next billet inside the hoist house and sets off down the rail.
    this._reclaimCraneLoad(crane, toy);
    const stock = { x: toy.pos.x, z: toy.pos.z + toy.stockZ };
    const body = this._spawnRoomSolid({ ...FOUNDRY_BILLET, pos: stock, craneClearance: toy.clearance },
      `survival-room-w${this._wave}-billet-${++crane.serial}`, { clearPilot: false });
    if (!body) { crane.nextAt = now + 1; return; }
    this._roomIds.push(body.id);
    this._roomSolids.set(FOUNDRY_BILLET.id, body);
    crane.loads.push(body);
    crane.body = body;
    crane.departedAt = now;
    crane.releaseAt = now + toy.travelS + toy.holdS;
    crane.warned = false;
    this._emit('foundry:craneLoad', { entityId: body.id, x: stock.x, z: stock.z, dropX: toy.pos.x,
      dropZ: toy.pos.z, departAt: now, arriveAt: now + toy.travelS, wave: this._wave });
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
      const onDrop = Math.hypot(old.pos.x - toy.pos.x, old.pos.z - toy.pos.z) < 2 * toy.radius;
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
    if (hall && !hall.craneLineSaid) {
      hall.craneLineSaid = true;
      this._emit('voice:say', { channel: 'objective', id: 'foundry:crane:first', text: KILN_CRANE_LINE,
        ttl: 4, speakerName: 'Kiln' });
    }
  },

  // The billet comes down hard: the crane's own drop, or a throw landing. Every hull its footprint
  // lands on, out to that hull's own edge, takes the billet's verdict, and then the billet is spent.
  // A billet on a line never lands a blow by settling; its blows on a line are strikes (_onBilletStrike).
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
    for (const entity of state.entities.values()) {
      if (!entity || entity.alive === false || (entity.type !== 'ship' && entity.type !== 'drone') || !entity.pos) continue;
      const dx = entity.pos.x - landing.x, dz = entity.pos.z - landing.z;
      const reach = billet.radius + finiteOf(entity.radius, 0);
      if (dx * dx + dz * dz <= reach * reach && this._billetBlow(billet, entity, state.playerId)) landed = true;
    }
    if (landed) this._spendBillet(billet);
  },

  // A pilot's line swings or throws the billet into a hull. This is the Line's own whip read
  // (masslineImpacts follows only the pilot's line and the throw it just let go, so the pilot who
  // last held the billet is the pilot), judged by isBilletStrike: the billet itself moving at
  // `strikeSpeed` or faster and meeting a live ship or drone at that speed. A hull that drives into
  // a slow billet is not struck by it. The blow spends the billet.
  _onBilletStrike(hit) {
    const state = this.state;
    if (state?.run?.arenaId !== FOUNDRY_ARENA_ID || !hit) return;
    const billet = state.entities?.get(hit.targetId);
    const entity = state.entities?.get(hit.victimId);
    if (!isBilletStrike(hit, billet, entity) || billet.data.billetSpent) return;
    if (this._billetBlow(billet, entity, state.playerId, hit.approach)) this._spendBillet(billet);
  },

  /**
   * The billet's one verdict on a hostile ship or drone, credited to `attackerId`: a boss loses
   * `bossHullShare` of its hull and fights on; any other hull is flattened. It replaces the Line's
   * own whip packet and the contact's craft damage for the same strike (isBilletStrike), so it never
   * stacks. The verdict lands whole at the hull's centre: plate arcs and armoured prows read a contact
   * point, and this blow is authored, never shed. `approach` is the way the billet came in.
   */
  _billetBlow(billet, entity, attackerId, approach = null) {
    const state = this.state;
    const player = state.entities.get(state.playerId);
    if (!player || !entity || entity.alive === false || (entity.type !== 'ship' && entity.type !== 'drone')
      || !(entity.data?.runCohort === 'survival' || isHostileToPlayer(entity, player.team ?? 0, state))) return false;
    const kernel = getCombatKernel(this.ctx);
    if (!kernel || typeof kernel.routeDamage !== 'function') return false;
    const life = finiteOf(entity.hull, 0) + finiteOf(entity.armorHp, 0) + finiteOf(entity.shield, 0);
    const damage = entity.data?.boss != null
      ? finiteOf(entity.hullMax, 0) * FOUNDRY_BILLET.bossHullShare : life * 2 + 25;
    const packet = scalarHitToDamagePacket({ damage, damageType: 'kinetic', pos: { x: entity.pos.x, z: entity.pos.z },
      approach: Number.isFinite(approach?.x) && Number.isFinite(approach?.z) ? { x: approach.x, z: approach.z } : { x: 1, z: 0 },
      source: { kind: 'foundry_machine', hullId: String(billet.id) } });
    kernel.routeDamage({ attackerId, targetId: entity.id, packet,
      origin: { kind: 'foundry_machine', id: String(billet.id) } });
    return true;
  },

  /**
   * The crusher's bite. `crush` is stepCrusher's verdict: surge phase, inside the anvil's
   * reach, closing at crumple speed. The damage is terrainCrumpleDamage — the SAME reading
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
      Math.ceil(finiteOf(toy.cycle?.surgeS, 0) / ARENA_TOY_DT)) : CRUSH_RECEIPT_COOLDOWN_TICKS;
    if (Number.isFinite(last) && tick - last < cooldown) return;
    const bodySpec = resolvePhysicsBodySpec(entity);
    const mass = bodySpec && Number.isFinite(bodySpec.mass) ? bodySpec.mass
      : (Number.isFinite(entity.mass) ? entity.mass : 1);
    let damage = swallow ? 1 : terrainCrumpleDamage(crush.speed, mass);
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
    const lawCap = TERRAIN_CRUMPLE_LAW.maxDamage
      * Math.min(1, Math.max(TERRAIN_CRUMPLE_LAW.massFloor, TERRAIN_CRUMPLE_LAW.refMass / mass));
    if (entity.id !== state.playerId && entity.data.boss == null && (swallow
      || (mass < HEAVY_HULL_MASS && (toy?.ram === true || damage >= lawCap * 0.5)))) {
      const life = finiteOf(entity.hull, 0) + finiteOf(entity.armorHp, 0) + finiteOf(entity.shield, 0);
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
    const anvilX = finiteOf(toy && toy.anvil && toy.anvil.x, 0);
    const anvilZ = finiteOf(toy && toy.anvil && toy.anvil.z, 0);
    const dx = anvilX - finiteOf(entity.pos && entity.pos.x, 0);
    const dz = anvilZ - finiteOf(entity.pos && entity.pos.z, 0);
    const len = Math.hypot(dx, dz);
    const approach = len > 1e-6
      ? { x: dx / len, z: dz / len }
      : { x: finiteOf(crush.vel && crush.vel.x, 1), z: finiteOf(crush.vel && crush.vel.z, 0) };
    const packet = scalarHitToDamagePacket({
      damage,
      damageType: 'kinetic',
      pos: { x: finiteOf(entity.pos && entity.pos.x, 0), z: finiteOf(entity.pos && entity.pos.z, 0) },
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
      pos: { x: finiteOf(entity.pos && entity.pos.x, 0), z: finiteOf(entity.pos && entity.pos.z, 0) },
      damage,
      speed: crush.speed,
      attackerId,
      t: simTimeOf(state),
      tick,
    });
    return true;
  },

  /**
   * The Lagrange throat's verdict on one body this tick. Always on, no timer. A hostile hull or
   * loose rock whose centre stays inside the throat for THROAT_DWELL_S is consumed (a hull through
   * `_crushBody`, so the kill is credited and paid like any room kill; a rock silently). The pilot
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
      const hullMax = finiteOf(entity.hullMax, 0);
      if (!kernel || typeof kernel.routeDamage !== 'function' || !(hullMax > 0)) return;
      // One pulse every THROAT_DRAIN_PULSE_S (same hull per second): one hit voice and one flash per
      // pulse instead of one per tick, and flat armour is paid once per pulse.
      const owed = finiteOf(data.throatDrainS, 0) + dt;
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
    const swallowAt = { x: finiteOf(entity.pos && entity.pos.x, 0), z: finiteOf(entity.pos && entity.pos.z, 0), scale: finiteOf(entity.radius, 1) };
    const dwell = finiteOf(data.throatDwellS, 0) + dt;
    data.throatDwellS = dwell;
    if (dwell < THROAT_DWELL_S) return;
    if (entity.type === 'asteroid' || entity.type === 'wreck') {
      const remove = this.ctx && this.ctx.helpers && this.ctx.helpers.removeEntity;
      if (typeof remove === 'function') remove(entity.id, { reason: 'lagrange_swallowed' });
      else entity.alive = false;
      this._emit('lagrange:swallowed', { id: entity.id, mass, cause: 'environment', x: swallowAt.x, z: swallowAt.z, scale: swallowAt.scale });
      return;
    }
    const player = state.entities.get(state.playerId);
    if (!player || entity.team === player.team) return;
    if (this._crushBody(entity, toy, { speed: 0, vel: entity.vel, swallow: true }, state)) {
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
          && speed * speed * Math.min(100, body.mass || 1) >= 320000 * panel.hull / panel.hullMax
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
      pos: { x: finiteOf(impact.pos?.x, player.pos.x), z: finiteOf(impact.pos?.z, player.pos.z) },
      approach: { x: direction * finiteOf(impact.normal?.x, 0), z: direction * finiteOf(impact.normal?.z, 0) },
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
        // The solver has already bounced the rammer. Spend the broken welds'
        // resistance once and carry some of the incoming momentum through.
        const body = h.body;
        if (!body.alive || !body.vel) continue;
        const along = h.x * body.vel.x + h.z * body.vel.z;
        const impulse = Math.max(0, Math.min(235, h.speed * 0.55) - along) * resolvePhysicsBodySpec(body).mass;
        if (impulse > 0) queuePhysicsImpulse(body, { x: h.x * impulse, y: 0, z: h.z * impulse },
          { tick: h.tick, kind: 'foundry_breach', actorId: body.id });
      }
      hall.hits.clear();
    }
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
    let nearest = Infinity;
    let warning = null;
    for (const plate of this._roomSolids.values()) {
      if (!plate.alive || !plate.collides || plate.data?.roomDynamic !== false || !plate.data.foundryPlate) continue;
      const hit = predictFoundryPlateContact(plate, pilot, FOUNDRY_APPROACH_HORIZON_S);
      if (!hit || hit.closingSpeed <= minimum || hit.timeToContactS >= nearest) continue;
      nearest = hit.timeToContactS;
      // DEMO-SWARM-UX-2: plain words — 'Bank plate' / 'Rim' are internal names for the wall.
      warning = 'Wall ahead — turn';
    }
    this._setFoundryApproach(warning);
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
    for (const toy of hall.solids) {
      const entity = this._spawnRoomSolid(toy, `survival-room-w0-${toy.id}`, { clearPilot: false, hall });
      if (!entity || entity.id == null) continue;
      record.ids.push(entity.id);
      record.solids.set(String(toy.id), entity);
      if (toy.breach) record.patches.set(entity.id, entity);
    }
    this._emit('survivalArena:hallBuilt', {
      at: { x: hall.at.x, z: hall.at.z }, solids: record.ids.length,
      doors: hall.doors.map((door) => ({ id: door.id, gate: door.gate, pos: { x: door.pos.x, z: door.pos.z } })),
    });
  },

  breakCover(panel, actorId, hit, ram = null) {
    const record = this._hall;
    const state = this.state;
    if (!record || record.patches.get(panel.id) !== panel || !panel.alive
        || state.entities.get(panel.id) !== panel) return false;
    const { roomToyId: id, foundryBreach: spec } = panel.data;
    const { radius, offset, alongX } = spec;
    const origin = state.entities.get(actorId)?.pos || hit?.pos;
    const dx = ram?.x ?? (origin ? panel.pos.x - origin.x : 0);
    const dz = ram?.z ?? (origin ? panel.pos.z - origin.z : 0);
    const length = Math.hypot(dx, dz);
    const nx = length ? dx / length : alongX ? 0 : 1;
    const nz = length ? dz / length : alongX ? 1 : 0;
    const speed = ram ? Math.min(115, ram.speed * 0.42) : 42;
    record.patches.delete(panel.id);
    record.solids.delete(id);
    this._roomSolids.delete(id);
    const index = record.hall.solids.findIndex(s => s.id === id);
    if (index >= 0) record.hall.solids.splice(index, 1);
    panel.hull = 0;
    panel.alive = false;
    // Two real, re-throwable masses per opening. Their seats live in the
    // original machinery draw. No chip bodies and no recurring debris spawner.
    for (const side of [-1, 1]) {
      const mass = radius === 17 ? 85 : 45;
      const solidId = foundryBreachId(id, side);
      const body = this.ctx.helpers.spawnEntity({
        type: 'wreck', id: solidId, _noMesh: true, radius, mass, hull: 90, hullMax: 90,
        pos: { x: panel.pos.x + (alongX ? side * offset : 0), z: panel.pos.z + (alongX ? 0 : side * offset) },
        vel: { x: nx * speed + (alongX ? side * 19 : 0), z: nz * speed + (alongX ? 0 : side * 19) },
        rot: 0, angVel: side * 2.6, collides: true,
        collisionMask: Masks.SHIP | Masks.STATION | Masks.ASTEROID | Masks.DRONE | Masks.WRECK | Masks.PAYLOAD,
        physicsBody: { schemaVersion: 1, shape: 'capsule', radius, mass, inertiaY: mass * radius * radius * 0.5,
          dynamic: true, ccd: true, material: 'debris', useMeasuredSkin: false, revision: 0 },
        data: { roomOwner: ARENA_ROOM_OWNER, roomSolidId: solidId, roomDynamic: true,
          label: 'Sheared steel', scanLabel: 'SHEARED STEEL', shearedSteel: true, masslineTetherable: true, majorDebris: true },
      });
      if (body) record.ids.push(body.id);
    }
    this._emit('survivalArena:breach', { id, actorId, pos: { ...panel.pos }, rammed: !!ram });
    return true;
  },

  /** The hall's solids join the round's solid ledger for slams and wall warnings (never its release). */
  _adoptHallSolids() {
    const record = this._hall;
    if (!record) return;
    for (const [toyId, entity] of record.solids) {
      if (entity && entity.alive !== false && !this._roomSolids.has(toyId)) this._roomSolids.set(toyId, entity);
    }
  },

  _releaseHall(reason) {
    const record = this._hall;
    this._hall = null;
    if (!record) return 0;
    const state = this.state;
    let n = 0;
    for (const id of record.ids) {
      const solid = state && state.entities && typeof state.entities.get === 'function' ? state.entities.get(id) : null;
      if (!solid || solid.alive === false || !solid.data || solid.data.roomOwner !== ARENA_ROOM_OWNER) continue;
      solid.alive = false;
      n++;
    }
    for (const [toyId, entity] of record.solids) {
      if (this._roomSolids && this._roomSolids.get(toyId) === entity) this._roomSolids.delete(toyId);
    }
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
    const vx = finiteOf(player.vel.x, 0), vz = finiteOf(player.vel.z, 0);
    for (const [toyId, solid] of solids) {
      if (!solid || solid.alive === false || !solid.pos) continue;
      if (!solid.data || solid.data.roomDynamic === true) continue;
      if (solid.data.roomKind === 'toll'
        && Math.abs(player.pos.z - solid.pos.z) < solid.radius * 0.71 - Math.max(1, finiteOf(player.radius, 8))) continue;
      const dx = solid.pos.x - player.pos.x;
      const dz = solid.pos.z - player.pos.z;
      const dist = Math.hypot(dx, dz);
      const reach = Math.max(4, finiteOf(solid.radius, 8)) + Math.max(1, finiteOf(player.radius, 8)) + 2;
      if (dist > reach) continue;
      const closing = dist > 1e-6 ? (vx * dx + vz * dz) / dist : 0;
      if (closing <= PLAYER_TERRAIN_CRUMPLE_LAW.threshold) continue;
      this._applyPlayerSlam(state, run, player, toyId, closing,
        { x: finiteOf(player.pos.x, 0), z: finiteOf(player.pos.z, 0) }, { x: dx / dist, z: dz / dist });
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
    // SWARM-SURVIVE-1 — the pilot's own wall law. Hostiles still take terrainCrumpleDamage;
    // a pilot's wall hit starts above cruise, scales with impact speed and is capped at a
    // share of the pilot's hull, so a boost slam stings and a glance is free.
    const hullCeiling = Number.isFinite(player.hullMax) && player.hullMax > 0
      ? player.hullMax : (Number.isFinite(player.hull) ? player.hull : 0);
    const stake = run && run.telemetry ? run.telemetry.swarmStake : null;
    const damage = playerTerrainCrumpleDamage(closing, hullCeiling, stake);
    const bounce = playerTerrainBounceSpeed(closing);
    if (!(damage > 0) && !(bounce > 0)) return;
    data.arenaSlamAt = tick;
    // A readable rebound away from the surface. The native solver already resolves the
    // contact; this is the pilot's own push-back so a head-on boost reads as a bounce,
    // and the compatibility backend gets the same answer.
    if (bounce > 0 && Number.isFinite(mass) && mass > 0) {
      const surfaceId = toyId != null ? String(toyId) : 'solid';
      queuePhysicsImpulse(player, {
        x: -approach.x * mass * bounce, y: 0, z: -approach.z * mass * bounce,
      }, { tick, kind: 'arena_slam_bounce', actorId: surfaceId });
    }
    if (!(damage > 0)) return;
    const kernel = this.ctx ? getCombatKernel(this.ctx) : null;
    const routeDamage = kernel && typeof kernel.routeDamage === 'function' ? kernel.routeDamage
      : (this.ctx && this.ctx.helpers && typeof this.ctx.helpers.routeCombatDamage === 'function'
        ? this.ctx.helpers.routeCombatDamage : null);
    if (!routeDamage) return;
    const provenance = readRecentImpulseProvenance(player, tick);
    const attackerId = provenance && provenance.actorId != null ? provenance.actorId : run.arenaId || 'survival_arena';
    const surfaceId = toyId != null ? String(toyId) : 'solid';
    const packet = scalarHitToDamagePacket({
      damage, damageType: 'kinetic', pos, approach, source: { kind: 'arena_slam', hullId: surfaceId },
    });
    routeDamage({ attackerId, targetId: player.id, packet, origin: { kind: 'arena_slam', id: surfaceId } });
    this._emit('combat:crushed', { entityId: player.id, toyId: toyId ?? null,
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
    if (jammed) {
      writePhysicsControl(entity, {
        mode: 'shutter_hold',
        force: { x: 0, y: 0, z: 0 },
        source: 'survival-arena',
        maxSpeed: SHUTTER_SERVO.maxSpeed,
      });
      return;
    }
    const command = shutterCommand(toy, elapsed, entity);
    writePhysicsControl(entity, {
      mode: command.mode,
      force: { x: command.force.x, y: 0, z: command.force.z },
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
      const entity = this._spawnRoomSolid(toy, `survival-room-w${w}-${toy.id}`,
        { machineDormant: deferredMachine });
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
    const plate = toy.kind === 'plate' ? foundryPlateShape(toy) : null;
    const radius = plate ? plate.radius : Math.max(4, Number.isFinite(toy.radius) ? toy.radius : 16);
    const furnitureProxy = plate || toy.packagedPropFile || toy.collisionProxyManifest
      ? null : foundryFurnitureProxy({ kind: toy.kind, radius });
    const lawRadius = plate ? plate.referenceRadius : radius;
    // FB-022: a toy may author its own mass (prop class); shutters keep SHUTTER_MASS.
    const mass = dynamic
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
        ...(plate ? { collisionProxyManifest: foundryPlateProxy(plate) } : {}),
        ...(furnitureProxy ? { collisionProxyManifest: furnitureProxy } : {}),
        ...(toy.collisionProxyManifest ? { collisionProxyManifest: toy.collisionProxyManifest } : {}),
      },
      data: {
        roomOwner: ARENA_ROOM_OWNER,
        roomSolidId: solidId,
        roomToyId: toy.id,
        ...(toy.breach ? { foundryBreach: toy.breach } : {}),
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
        } : {}),
        ...(toy.craneClearance ? { craneHeld: true, craneClearance: toy.craneClearance } : {}),
        ...(toy.packagedPropFile ? { packagedPropFile: toy.packagedPropFile, packagedPropSlot: 'place', packagedPropRadius: radius } : {}),
        ...(plate ? { foundryPlate: { referenceRadius: plate.referenceRadius,
          halfWidth: plate.halfWidth, halfDepth: plate.halfDepth, halfHeight: plate.halfHeight } } : {}),
        ...(toy.nocturne ? { nocturne: toy.nocturne } : {}),
        ...(hall && toy.hallPiece ? { foundryHallPiece: toy.hallPiece, foundryHallSide: toy.side,
          // The piece's axis-aligned footprint, so steering avoids its real surface instead of a
          // circumscribed disc (a long wall or press as a disc sealed every lane in a bay).
          foundryHallBox: foundryHallBoxOf(toy) } : {}),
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

  /** Tag-checked release: only entities carrying our roomOwner tag ever die here. */
  _releaseRoom(reason) {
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
    const ids = this._roomIds || [];
    this._roomIds = [];
    this._roomSolids = new Map();
    const state = this.state;
    if (ids.length === 0 || !state || !state.entities || typeof state.entities.get !== 'function') {
      return 0;
    }
    let n = 0;
    for (const id of ids) {
      const solid = state.entities.get(id);
      if (!solid || solid.alive === false) continue;
      if (!solid.data || solid.data.roomOwner !== ARENA_ROOM_OWNER) continue;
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

  /**
   * FB-022: the relays are live bodies. While a body lives, the law follows IT — the occupancy
   * field and the graph node sit where the Massline dragged the relay, not where the orbit
   * would have put it. A free relay that has left its band gets a bounded servo pull back
   * through the SG-02 membrane; a tethered relay is the player's, untouched. A dead relay's
   * marker stays at its last live position — the wreck is the truth.
   */
  _tickStorm(state) {
    const at = this._stormAt;
    if (!at) return;
    const system = this._fieldsSystem();
    const host = { x: at.x, z: at.z };
    const simTime = simTimeOf(state);
    const poses = placeStormRelays(at, simTime);
    const held = this._heldBodyIds(state);
    for (let i = 0; i < STORM_RELAY_COUNT; i++) {
      const pose = poses[i] || orbitNodePose(host, i, STORM_RELAY_COUNT, STORM_RELAY_ORBIT, simTime, STORM_RELAY_PERIOD);
      const posePos = pose.pos || pose;
      const body = this._roomSolids.get(`relay_${i}`);
      const alive = body && body.alive !== false && body.pos
        && Number.isFinite(body.pos.x) && Number.isFinite(body.pos.z);
      // The marker sits at the body whenever a body exists — live relay at its dragged spot,
      // dead relay at its wreck. Only a never-materialized relay rides the pure pose.
      const pos = body && body.pos && Number.isFinite(body.pos.x) ? body.pos : posePos;
      if (alive) {
        if (this._relayLive) this._relayLive.set(`relay_${i}`, { x: pos.x, z: pos.z });
        const guide = stormRelayGuide(pos, body.vel, posePos, body.mass);
        if (held.has(body.id)) {
          writePhysicsControl(body, { mode: 'relay_held', force: { x: 0, y: 0, z: 0 }, source: 'survival-arena' });
        } else {
          writePhysicsControl(body, {
            mode: guide.mode,
            force: guide.force,
            source: 'survival-arena',
            maxSpeed: guide.maxSpeed,
          });
        }
      }
      if (system && typeof system.updateExternal === 'function') {
        system.updateExternal(ARENA_FIELD_SLOT_IDS[i], {
          center: { x: pos.x, z: pos.z },
          strength: 0,
        });
      }
    }
    this._tickStormDischarge(state, at);
  },

  /** Reset transient discharge state on a new room, restore, or teardown. */
  _resetStormDischarge() {
    if (this._dischargePending) this._emit('survivalArena:stormCancel', {
      wave: this._wave, roomGeneration: this._stormRoomGeneration, serial: this._dischargePending.serial,
    });
    this._relayWiredAt = new Map();
    this._dischargeElapsed = 0;
    this._dischargeLastAt = null;
    this._dischargeNextAt = STORM_DISCHARGE_FIRST_S;
    this._dischargePending = null;
    if (!Number.isSafeInteger(this._dischargeSerial)) this._dischargeSerial = 0;
  },

  _onStormPresented(payload) {
    const pending = this._dischargePending;
    const now = simTimeOf(this.state);
    if (!pending || payload?.wave !== this._wave
      || payload.roomGeneration !== this._stormRoomGeneration || payload.serial !== pending.serial) return;
    if (payload.available === false) {
      this._dischargePending = null;
      this._dischargeNextAt = this._dischargeElapsed + STORM_DISCHARGE_PERIOD_S;
      this._emit('survivalArena:stormCancel', { wave: this._wave,
        roomGeneration: this._stormRoomGeneration, serial: pending.serial });
      return;
    }
    if (pending.presentedAt != null
      || this.state?.mode !== 'flight' || !['active', 'cleanup'].includes(this.state.run?.phase)
      || now + STORM_DISCHARGE_WARNING_S > pending.expiresAtSim) return;
    pending.presentedAt = now;
    if (this._dischargeLastAt === now) pending.fireAt = this._dischargeElapsed + STORM_DISCHARGE_WARNING_S;
  },

  // The accepted attachment owner, endpoint lives and controller are the only source of
  // player wiring credit. A HUD held-id and another actor's cable are not possession.
  _rememberStormLine(state, attachment, broken = false) {
    if (!attachment || !['tether_standard', 'attachment_massline'].includes(attachment.defId)) return;
    if (broken ? attachment.state !== 'broken' : attachment.state !== 'active') return;
    const player = state.entities?.get(state.playerId);
    const target = state.entities?.get(attachment.targetId);
    if (!player || player.alive === false || !target || target.alive === false
      || !Number.isSafeInteger(player.occupantGeneration) || !Number.isSafeInteger(target.occupantGeneration)) return;
    const playerOwns = attachment.ownerId === player.id && attachment.ownerGeneration === player.occupantGeneration
      && (attachment.controllerId == null || (attachment.controllerId === player.id
        && attachment.controllerGeneration === player.occupantGeneration));
    const playerControls = attachment.controllerId === player.id
      && attachment.controllerGeneration === player.occupantGeneration;
    if (attachment.targetGeneration !== target.occupantGeneration) return;
    for (const [id, relay] of this._roomSolids || []) {
      if (!String(id).startsWith('relay_') || relay !== target) continue;
      if (!playerOwns && !playerControls) {
        // A new accepted hand on the same relay supersedes an earlier player's release.
        this._relayWiredAt.delete(id);
        break;
      }
      this._relayWiredAt.set(id, { at: simTimeOf(state), playerId: player.id,
        playerLife: player.occupantGeneration, relayId: relay.id, relayLife: relay.occupantGeneration });
      break;
    }
  },

  _observeStormLine(payload) {
    const state = this.state;
    if (!this._stormAt || this._phase !== 'furnace_active' || state?.mode !== 'flight'
      || !['active', 'cleanup'].includes(state.run?.phase) || !payload?.attachmentId) return;
    const attachments = this.ctx && getCombatKernel(this.ctx)?.attachments;
    const attachment = attachments?.get(payload.attachmentId);
    if (!attachment) return;
    if (attachment.state === 'active' && !attachments.physicsContract(attachment.id)) return;
    this._rememberStormLine(state, attachment, attachment.state === 'broken');
  },

  _stormPlayerWiring(state) {
    const attachments = this.ctx && getCombatKernel(this.ctx)?.attachments;
    if (!attachments || state.playerId == null) return;
    const owned = attachments.listForEntity(state.playerId, true);
    const controlled = attachments.listControlledBy(state.playerId, true);
    for (const attachment of owned.concat(controlled)) {
      if (attachments.physicsContract(attachment.id)) this._rememberStormLine(state, attachment);
    }
    for (const [id, relay] of this._roomSolids || []) {
      if (!String(id).startsWith('relay_') || !relay || state.entities?.get(relay.id) !== relay) continue;
      for (const attachment of attachments.listForEntity(relay.id, true)) {
        if (attachment.targetId !== relay.id || !attachments.physicsContract(attachment.id)) continue;
        const player = state.entities?.get(state.playerId);
        const controls = attachment.controllerId != null ? attachment.controllerId === player?.id
          && attachment.controllerGeneration === player?.occupantGeneration
          : attachment.ownerId === player?.id && attachment.ownerGeneration === player?.occupantGeneration;
        if (!controls) this._relayWiredAt.delete(id);
      }
    }
  },

  _stormRelayCredited(state, id, now) {
    const record = this._relayWiredAt.get(id);
    const player = state.entities?.get(state.playerId);
    const relay = this._roomSolids?.get(id);
    return !!(record && player && player.alive !== false && relay && relay.alive !== false
      && state.entities?.get(relay.id) === relay && record.playerId === player.id
      && record.playerLife === player.occupantGeneration && record.relayId === relay.id
      && record.relayLife === relay.occupantGeneration && now >= record.at
      && now - record.at <= STORM_DISCHARGE_PLAYER_WIRE_S);
  },

  // Only actual current relay bodies and current hull lives enter the graph. A dead,
  // removed or replaced relay is insulating; never substitute its old orbital pose.
  _stormDischargeGraph(state, at, extras) {
    const relays = new Map();
    let live = 0;
    for (let i = 0; i < STORM_RELAY_COUNT; i++) {
      const id = `relay_${i}`;
      const body = this._roomSolids?.get(id);
      const valid = body && body.alive !== false && state.entities?.get(body.id) === body
        && Number.isSafeInteger(body.occupantGeneration) && body.occupantGeneration > 0
        && Number.isFinite(body.pos?.x) && Number.isFinite(body.pos?.z);
      if (valid) live++;
      relays.set(id, valid ? { pos: body.pos, conductive: true }
        : { pos: at, conductive: false });
    }
    if (!live) return null;
    const hulls = [];
    for (const entry of extras) {
      const e = entry.entity;
      if (!e || e.alive === false || state.entities?.get(e.id) !== e
        || e.occupantGeneration !== entry.life || !Number.isFinite(e.pos?.x) || !Number.isFinite(e.pos?.z)) continue;
      hulls.push({ id: e.id, kind: 'hull', conductive: true, score: 4,
        pos: { x: e.pos.x, z: e.pos.z } });
    }
    return buildConductivityGraph(stormGraphNodes(at, simTimeOf(state), hulls, relays), { at, discharge: true });
  },

  /** Warn a bounded, committed graph before damage; no elapsed fight time while paused. */
  _tickStormDischarge(state, at) {
    const run = state.run;
    if (this._phase !== 'furnace_active' || run?.arenaId !== STORM_ARENA_ID || run.wave !== this._wave
      || !['active', 'cleanup'].includes(run.phase)) {
      if (this._dischargePending || this._dischargeElapsed) this._resetStormDischarge();
      return;
    }
    if (state.mode !== 'flight') { this._dischargeLastAt = null; return; }
    const now = simTimeOf(state);
    if (this._dischargeLastAt != null && now >= this._dischargeLastAt) {
      this._dischargeElapsed += now - this._dischargeLastAt;
    }
    this._dischargeLastAt = now;
    const elapsed = this._dischargeElapsed;
    if (this._dischargePending) {
      if (now >= this._dischargePending.expiresAtSim) {
        const pending = this._dischargePending;
        this._dischargePending = null;
        this._dischargeNextAt = elapsed + STORM_DISCHARGE_PERIOD_S;
        this._emit('survivalArena:stormCancel', { wave: this._wave,
          roomGeneration: this._stormRoomGeneration, serial: pending.serial });
        return;
      }
      if (this._dischargePending.fireAt == null) {
        if (this._dischargePending.presentedAt == null) return;
        this._dischargePending.fireAt = elapsed + STORM_DISCHARGE_WARNING_S;
      }
      if (elapsed < this._dischargePending.fireAt) return;
      const pending = this._dischargePending;
      this._dischargePending = null;
      this._dischargeNextAt = elapsed + STORM_DISCHARGE_PERIOD_S;
      this._resolveStormDischarge(state, at, pending);
      return;
    }
    if (elapsed < this._dischargeNextAt - STORM_DISCHARGE_WARNING_S) return;
    this._stormPlayerWiring(state);
    const candidates = (state.entityList || []).filter(e => e && e.alive !== false
      && (e.type === 'ship' || e.type === 'drone') && state.entities?.get(e.id) === e
      && Number.isSafeInteger(e.occupantGeneration) && Number.isFinite(e.pos?.x) && Number.isFinite(e.pos?.z)
      && Math.hypot(e.pos.x - at.x, e.pos.z - at.z) >= STORM_ISLAND_RADIUS);
    const stormCount = candidates.length;
    if (stormCount > 1) {
      const dists = _arenaSortDists;
      const keys = _arenaIdSortKeys;
      const order = _arenaIdSortOrder;
      const values = _arenaIdSortValues;
      dists.length = stormCount;
      keys.length = stormCount;
      order.length = stormCount;
      values.length = stormCount;
      for (let i = 0; i < stormCount; i++) {
        const e = candidates[i];
        values[i] = e;
        order[i] = i;
        dists[i] = (e.pos.x - at.x) ** 2 + (e.pos.z - at.z) ** 2;
        keys[i] = String(e.id);
      }
      order.sort((a, b) => {
        const d = dists[a] - dists[b];
        if (d) return d;
        const ka = keys[a];
        const kb = keys[b];
        return ka < kb ? -1 : ka > kb ? 1 : 0;
      });
      for (let i = 0; i < stormCount; i++) candidates[i] = values[order[i]];
    }
    const extras = candidates.slice(0, STORM_DISCHARGE_MAX_EXTRAS)
      .map(entity => ({ entity, life: entity.occupantGeneration }));
    const graph = this._stormDischargeGraph(state, at, extras);
    const origin = selectDischargeOrigin(graph);
    if (!origin) { this._dischargeNextAt = elapsed + STORM_DISCHARGE_PERIOD_S; return; }
    const tick = state.tick | 0;
    const walk = conductAlongGraph(graph, origin.id, createStormLineage({ lineageProcBudget: 16, tick }), { tick });
    if (!walk.hops.length) { this._dischargeNextAt = elapsed + STORM_DISCHARGE_PERIOD_S; return; }
    const points = new Map();
    for (const hop of walk.hops) for (const id of [hop.fromId, hop.toId]) {
      const node = graph.nodesById.get(id);
      if (node?.pos) points.set(id, { x: node.pos.x, z: node.pos.z });
    }
    const serial = ++this._dischargeSerial;
    const relayLives = new Map();
    for (const [id, entity] of this._roomSolids) if (String(id).startsWith('relay_') && entity) {
      relayLives.set(id, { entity, life: entity.occupantGeneration });
    }
    this._dischargePending = { serial, fireAt: null, expiresAtSim: now + 4, extras,
      originId: origin.id, hops: walk.hops, points, relayLives };
    this._emit('survivalArena:stormWarning', {
      wave: this._wave, roomGeneration: this._stormRoomGeneration, serial,
      atSim: now, expiresAtSim: now + 4, warningS: STORM_DISCHARGE_WARNING_S,
      segments: walk.hops.map(hop => {
        const a = points.get(hop.fromId), b = points.get(hop.toId);
        return { ax: a.x, az: a.z, bx: b.x, bz: b.z };
      }),
      nodes: [origin.id, ...walk.hops.map(hop => hop.toId)]
        .map(id => ({ ...points.get(id), radius: STORM_DISCHARGE_RADIUS })),
    });
    this._emit('audio:cue', { id: 'sfx_doctrine_ranged_charge', position: { x: at.x, z: at.z }, gain: 0.5 });
  },

  _resolveStormDischarge(state, at, pending) {
    this._stormPlayerWiring(state);
    const graph = this._stormDischargeGraph(state, at, pending.extras);
    const now = simTimeOf(state);
    const wave = this._wave, roomGeneration = this._stormRoomGeneration, run = state.run;
    const kernel = this.ctx && getCombatKernel(this.ctx);
    if (!graph || !kernel?.routeDamage) {
      this._emit('survivalArena:stormCancel', { wave: this._wave, roomGeneration: this._stormRoomGeneration, serial: pending.serial });
      return;
    }
    const candidates = (state.entityList || []).filter(e => e && e.alive !== false
      && (e.type === 'ship' || e.type === 'drone') && state.entities?.get(e.id) === e
      && Number.isFinite(e.pos?.x) && Number.isFinite(e.pos?.z)
      && Math.hypot(e.pos.x - at.x, e.pos.z - at.z) >= STORM_ISLAND_RADIUS);
    const bitten = new Set();
    let bites = 0, playerBites = 0, hops = 0, playerWire = false;
    const segments = [], nodes = [];
    for (const hop of [{ fromId: pending.originId, toId: pending.originId }, ...pending.hops]) {
      if (state.run !== run || this._wave !== wave || this._stormRoomGeneration !== roomGeneration
        || this._phase !== 'furnace_active' || !['active', 'cleanup'].includes(run.phase)) break;
      let staleRelay = false;
      for (const id of [hop.fromId, hop.toId]) {
        if (!String(id).startsWith('relay_')) continue;
        const saved = pending.relayLives.get(id), current = this._roomSolids.get(id);
        if (!saved || saved.entity !== current || saved.life !== current?.occupantGeneration) staleRelay = true;
      }
      if (staleRelay) break;
      const from = graph.nodesById.get(hop.fromId), node = graph.nodesById.get(hop.toId);
      const warnedFrom = pending.points.get(hop.fromId), warned = pending.points.get(hop.toId);
      if (!from || !node || !warnedFrom || !warned || from.conductive === false || node.conductive === false
        || (hop.fromId !== hop.toId && !graph.neighbors.get(hop.fromId)?.includes(hop.toId))
        || Math.hypot(from.pos.x - warnedFrom.x, from.pos.z - warnedFrom.z) > STORM_DISCHARGE_RADIUS
        || Math.hypot(node.pos.x - warned.x, node.pos.z - warned.z) > STORM_DISCHARGE_RADIUS) break;
      if (this._stormRelayCredited(state, hop.fromId, now) || this._stormRelayCredited(state, hop.toId, now)) playerWire = true;
      nodes.push({ x: node.pos.x, z: node.pos.z, radius: STORM_DISCHARGE_RADIUS });
      if (hop.fromId !== hop.toId) {
        hops++;
        segments.push({ ax: from.pos.x, az: from.pos.z, bx: node.pos.x, bz: node.pos.z });
      }
      const targets = dischargeBiteTargets(warned, candidates, { excludeIds: bitten });
      for (const body of targets) {
        if (state.run !== run || this._wave !== wave || this._phase !== 'furnace_active') break;
        if (Math.hypot(body.pos.x - node.pos.x, body.pos.z - node.pos.z) > STORM_DISCHARGE_RADIUS) continue;
        bitten.add(body.id);
        const attackerId = playerWire && body.id !== state.playerId ? state.playerId : STORM_ARENA_ID;
        const packet = scalarHitToDamagePacket({ damage: STORM_DISCHARGE_DAMAGE, damageType: 'kinetic',
          pos: { x: node.pos.x, z: node.pos.z }, source: { kind: 'storm_discharge', nodeId: hop.toId } });
        const result = kernel.routeDamage({ attackerId, targetId: body.id, packet,
          origin: { kind: 'storm_discharge', id: hop.toId } });
        if (result?.totalApplied > 0) { bites++; if (attackerId === state.playerId) playerBites++; }
      }
    }
    this._emit('survivalArena:stormResolve', { wave, roomGeneration,
      serial: pending.serial, hops, atSim: now, segments, nodes });
    this._emit('swarm:stormDischarge', { hops, bites, playerBites, at: { x: at.x, z: at.z }, t: now, tick: state.tick | 0 });
  },
  /** Entity ids currently held by an active Massline attachment (attachment targetIds). */
  _heldBodyIds(state) {
    const byId = state && state.combat && state.combat.attachments
      ? state.combat.attachments.byId
      : null;
    const held = _heldBodyScratch;
    held.clear();
    if (!byId || typeof byId !== 'object') return held;
    for (const id in byId) {
      if (!Object.prototype.hasOwnProperty.call(byId, id)) continue;
      const attachment = byId[id];
      if (attachment && attachment.state === 'active' && attachment.targetId != null) {
        held.add(attachment.targetId);
      }
    }
    return held;
  },

  /** The director's overdrive factor for an installed field — 1 while nothing runs hot. */
  _surgeScale(fieldId) {
    const dir = this._swarmEvents;
    return dir && typeof dir.fieldStrengthScale === 'function'
      ? dir.fieldStrengthScale(fieldId) : 1;
  },

  _reset() {
    this._resetStormDischarge();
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
    this._stormAt = null;
    this._relayLive = new Map();
    this._cryoShocked = new Set();
    this._spaceBoundaryAlert = false;
    this._crane = null;
    this._spentBillets = null;
    this._roomIds = [];
    this._roomSolids = new Map();
    this._pendingRoomImpact = null;
    this._toys = [];
    this._installedFields = [];
    this._plateTheftRunToken = null;
  },

  _emit(event, payload) {
    if (this.bus && typeof this.bus.emit === 'function') this.bus.emit(event, payload);
  },
};
