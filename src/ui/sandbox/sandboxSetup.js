// src/ui/sandbox/sandboxSetup.js – the "do the thing" logic for the Sandbox testing screen.
//
// DESIGN INTENT (see plan + root AGENTS.md §6 single-writer contract):
//   The sandbox never pokes raw state. It boots the REAL new-game pipeline (game:new), then on
//   game:started drives every change through the canonical system writers: economy.grantCredits,
//   ships.grantModule / ships.fitModule / ships.unlockTech, factions.applyRep, world.enterSector,
//   helpers.spawnEntity, drill.begin. That keeps derived stats, single-writer ownership, and event
//   listeners consistent — so the feature you're testing is the feature that ships.
//
// Flow:
//   1. requestSandboxGame(bus, config) stashes the config, then emits game:new with only a validated
//      own uint32 seed when present; startNewGame builds the real NEW_GAME world before setup.
//   2. installSandboxGameStartedHook consumes Crucible setup on game:scenePrepared, before GPU
//      preparation. Ordinary sandbox setup consumes on game:started. Each pending request is
//      applied once; repeated launches reuse the listeners.
//   3. applySandboxSetup(ctx, config) runs the writers in dependency-safe order.

import { NEW_GAME } from '../../data/newGameDefaults.js';
import { FITTING_BY_ID } from '../../data/fittings.js';
import { WEAPON_BY_ID } from '../../data/weapons.js';
import { TECH_NODES } from '../../data/tech.js';
import { SHIP_BY_ID } from '../../data/ships.js';
import { FACTION_META } from '../../data/factions.js';
import { SECTOR_ZONES } from '../../data/sectorZones.js';
import {
  CERES_ACTIVITY_POCKETS_BY_ID,
  CERES_REFERENCE_ACCEPTANCE_ENTRY,
} from '../../data/sectorActivityPockets.js';
import { ZONE_TETHYS_ANVIL } from '../../data/authoredPlaces.js';
import { PQ019_FACILITIES, PQ019_HEIST_SECTOR_ID } from '../../data/heistFacilities.js';
import { sectorLocalToGlobalForSector } from '../../data/sectorCoordinates.js';
import { makeEnemySpawnSpec } from '../../systems/enemySpawnSpec.js';
import { buildSlotList } from '../../data/rigShelves.js';
import { makeShipEntitySpec } from '../../systems/shipSpec.js';
import { laneCommandSink, laneRpc, laneSpawnEntity, onLaneSpawnAck } from '../../core/simLaneCommands.js';
import { getCombatKernel } from '../../combat/kernel.js';
import { mulberry32 } from '../../core/rng.js';
import { validateCombatLabSetup } from '../../contracts/combatLabSetupSchema.js';
import { newPilotRunOf } from '../../data/swarmFeelProfile.js';
import { SWARM_RULESET } from '../../data/swarmMode.js';
import { swarmOpeningGuns, crucibleChallengeMutators, newPilotRunNumber, normalizeCrucibleRuleset } from '../crucibleLaunch.js';
import { loadCrucibleMeta } from '../../systems/survivalRecords.js';
import {
  clearQueuedChallenge, queueGhostPlayback, queuePracticeRun, queueSurvivalChallenge,
} from '../../systems/survivalMutators.js';
import { normalizeSwarmStake, swarmStakeFor } from '../../data/swarmStakes.js';
import { ownedUpgradeSteps } from '../../data/swarmScrap.js';
import { normalizeUpgradeSteps } from '../../data/swarmUpgrades.js';
import { swarmThreatPurseMult } from '../../data/swarmThreats.js';
import { swarmCheckpointPurseFor, swarmZoneIndexFor } from '../../data/swarmLadder.js';
import {
  COMBAT_LAB_ARENAS,
  COMBAT_LAB_ENEMY_PACKAGES,
} from '../../data/combatLabSetups.js';

// Module-scoped staging so the launch button (pure UI) and the game:started hook (pure logic)
// don't need a shared object threaded through ctx. One pending config at a time.
let pendingConfig = null;
let hookInstalled = false;

// Sandbox-local spawn-angle jitter: deliberately NOT state.rng — dev fixtures must never
// consume the sim's seeded draw stream (a main-lane draw would perturb sim determinism).
const _sandboxJitter = mulberry32(0x5a5bf1);

export const RECOVERY_SCENARIO_IDS = Object.freeze([
  'massline_long_line',
  'massline_short_line',
  'massline_moving_anchor',
  'physics_swarm',
  'ceres_reference_pocket',
  'planet_sling_course',
  'crime_interception',
  'visual_stress_scene',
]);

// R0 exposes the candidates; R1 uses repeatable live play to select the shipping framing. These
// values intentionally use the existing camera controller's public setZoom seam, so the Sandbox
// does not grow a second camera implementation.
export const SANDBOX_CAMERA_CANDIDATES = Object.freeze([
  Object.freeze({ id: 'current', label: 'Current framing (72 m)', zoom: 72 }),
  Object.freeze({ id: 'medium_wide', label: 'Medium-wide (96 m)', zoom: 96 }),
  Object.freeze({ id: 'wide_gameplay', label: 'Wide gameplay (120 m)', zoom: 120 }),
  Object.freeze({ id: 'physics_study', label: 'Physics-speed study (144 m)', zoom: 144 }),
]);

export const SANDBOX_PHYSICS_LOADOUTS = Object.freeze([
  Object.freeze({ id: 'starter', label: 'Current ship loadout', itemIds: Object.freeze([]) }),
  Object.freeze({
    id: 'impulse',
    label: 'Autocannon + Concussion',
    itemIds: Object.freeze(['wpn_autocannon_m', 'wpn_concussion_cannon_m']),
  }),
  Object.freeze({
    id: 'physics_toolkit',
    label: 'Concussion + force tools',
    itemIds: Object.freeze(['wpn_concussion_cannon_m', 'wpn_gravity_marker_s', 'wpn_momentum_sink_s']),
  }),
  Object.freeze({
    id: 'light_impulse',
    label: 'Light Concussion Kicker (S)',
    itemIds: Object.freeze(['wpn_concussion_cannon_s', 'wpn_gravity_marker_s', 'wpn_momentum_sink_s']),
  }),
]);

const ceresAcceptancePocket = CERES_ACTIVITY_POCKETS_BY_ID[
  CERES_REFERENCE_ACCEPTANCE_ENTRY.pocketId
];
if (!ceresAcceptancePocket?.activityAnchor?.zoneId) {
  throw new Error('Ceres acceptance entry requires a canonical activity-anchor zone');
}

/** Merge optional human-test controls into a preset without mutating the frozen preset record. */
export function buildSandboxLaunchConfig(baseConfig = {}, overrides = {}) {
  const out = { ...baseConfig };
  if (overrides.cameraCandidate) out.cameraCandidate = String(overrides.cameraCandidate);
  if (overrides.physicsLoadout) out.physicsLoadout = String(overrides.physicsLoadout);

  if (Number.isFinite(overrides.enemyCount)) {
    const count = Math.max(0, Math.min(20, Math.trunc(overrides.enemyCount)));
    if (out.physicsSwarm) {
      const authoredMediumCount = Math.max(
        0,
        Math.min(4, Math.trunc(out.physicsSwarm.mediumCount ?? 2)),
      );
      const mediumCount = Math.min(count, authoredMediumCount);
      out.physicsSwarm = {
        ...out.physicsSwarm,
        lightCount: count - mediumCount,
        mediumCount,
      };
    } else {
      out.spawnEnemies = count > 0
        ? [{ type: 'wasp_swarmer', count, distance: 260 }]
        : undefined;
    }
  }

  if (out.masslineRange || overrides.masslineEnabled) {
    out.masslineRange = {
      ...(out.masslineRange || {}),
      ...(Number.isFinite(overrides.lineLength)
        ? { distance: Math.max(60, Math.min(600, overrides.lineLength)) }
        : {}),
      ...(Number.isFinite(overrides.anchorMass)
        ? { mass: Math.max(1, Math.min(1_000_000, overrides.anchorMass)) }
        : {}),
    };
  }

  if (overrides.combatLabSetup != null) {
    const lab = validateCombatLabSetup(overrides.combatLabSetup);
    if (lab.ok && lab.value) {
      out.combatLabSetup = lab.value;
      out.seed = lab.value.seed;
      out.shipId = lab.value.hullId;
      const arena = COMBAT_LAB_ARENAS.find((entry) => entry.id === lab.value.arenaId);
      if (arena) {
        out.sectorId = arena.sectorId;
        out.spawnPos = { x: arena.spawnPos.x, z: arena.spawnPos.z };
      }
    }
  }

  // Crucible / Survival launch. Same validated setup shape as the Lab, but the run is scored and
  // the wave owner — not this config — decides what spawns. Never carries an enemy package.
  if (overrides.survivalSetup != null) {
    const survival = validateCombatLabSetup(overrides.survivalSetup);
    if (survival.ok && survival.value) {
      out.survivalSetup = survival.value;
      out.seed = survival.value.seed;
      out.shipId = survival.value.hullId;
      const arena = COMBAT_LAB_ARENAS.find((entry) => entry.id === survival.value.arenaId);
      if (arena) {
        out.sectorId = arena.sectorId;
        out.spawnPos = { x: arena.spawnPos.x, z: arena.spawnPos.z };
      }
      // Shared codes, the worker and menu previews must all warm the same course.
      out.survivalRuleset = normalizeCrucibleRuleset(overrides.survivalRuleset);
      // New-pilot ramp stamp: which of the pilot's first real runs this is,
      // read once here from settled history; the carry and the begin request only copy it.
      // A daily, weekly, ghost or practice run takes none, and a resumed run keeps the one
      // saved in its own telemetry.
      const retold = overrides.dailyDateKey || overrides.weeklyMutatorId
        || Number.isInteger(overrides.ghostHash) || overrides.practice === true;
      if (out.survivalRuleset === SWARM_RULESET && !retold && !overrides.swarmResume) {
        const number = newPilotRunOf(overrides.newPilot) || newPilotRunNumber(loadCrucibleMeta());
        if (number > 0) out.newPilot = number;
      }
      // The lasting upgrades the pilot owns, read once on the page so a step bought a moment ago is
      // on the ship. runSession.begin decides whether this run may use them.
      if (out.survivalRuleset === SWARM_RULESET) {
        out.swarmUpgrades = overrides.swarmUpgrades
          ? normalizeUpgradeSteps(overrides.swarmUpgrades) : ownedUpgradeSteps(loadCrucibleMeta());
        if (overrides.pastedCode === true) out.pastedCode = true;
        // The Foundry's staged level, as the play screen asked for it. This also runs in the worker, which
        // cannot see the page's address, so it only copies the number.
        if (overrides.foundryStages > 0) out.foundryStages = overrides.foundryStages;
      }
      // The swarm stake rides beside the setup the same way the ruleset does — it is a run
      // contract (purse + pressure + earn), not launch geometry, and unknown ids normalize
      // to the tuned baseline at consume time.
      if (typeof overrides.swarmStake === 'string' && overrides.swarmStake) {
        out.swarmStake = overrides.swarmStake;
      }
      if (Array.isArray(overrides.swarmThreats) && overrides.swarmThreats.length) {
        out.swarmThreats = overrides.swarmThreats.filter((id) => typeof id === 'string' && id);
      }
      if (overrides.swarmTerms) out.swarmTerms = { ...overrides.swarmTerms };
      if (overrides.luckSeed) out.luckSeed = overrides.luckSeed;
      // SAVE-AND-SOAK-1 Part B: the interrupted run's round-start record rides beside the
      // setup exactly like the stake — the door's Resume word sends it, runSession.begin
      // restores the run envelope from it. It carries its own validation downstream.
      if (overrides.swarmResume && typeof overrides.swarmResume === 'object') {
        out.swarmResume = overrides.swarmResume;
      }
      if (overrides.openingLesson === true) out.openingLesson = true;
      if (overrides.practice === true) out.practice = true;
      if (overrides.saucerFlight && out.practice && out.shipId === 'ship_saucer') out.saucerFlight = true;
      if (typeof overrides.dailyDateKey === 'string') out.dailyDateKey = overrides.dailyDateKey;
      if (typeof overrides.weeklyMutatorId === 'string') out.weeklyMutatorId = overrides.weeklyMutatorId;
      if (Array.isArray(overrides.challengeMutators)) {
        out.challengeMutators = crucibleChallengeMutators(overrides.challengeMutators);
      }
      if (typeof overrides.challengeRuleset === 'string') out.challengeRuleset = overrides.challengeRuleset;
      if (Number.isInteger(overrides.ghostHash)) out.ghostHash = overrides.ghostHash;
      if (overrides.zeroScrapOpening === true) out.zeroScrapOpening = true;
    }
  }
  return out;
}

/** Display names + config for each quick-setup card on the Sandbox screen. */
export const SCENARIO_PRESETS = Object.freeze([
  {
    id: 'drill',
    title: 'Drill Test',
    description: 'Spawn beside an asteroid and open the deep-drill minigame.',
    config: Object.freeze({
      unlockAllTech: true,
      grantAllModules: true,
      drillOnStart: true,
    }),
  },
  {
    id: 'arsenal',
    title: 'Full Arsenal',
    description: 'Every weapon and module, full tech tree, 500k credits, best gun auto-equipped.',
    config: Object.freeze({
      credits: 500_000,
      unlockAllTech: true,
      grantAllModules: true,
      autoEquipBestWeapon: true,
    }),
  },
  {
    id: 'combat',
    title: 'Combat Range',
    description: 'A solid loadout with a flight of hostile swarmers inbound.',
    config: Object.freeze({
      credits: 50_000,
      unlockAllTech: true,
      grantAllModules: true,
      autoEquipBestWeapon: true,
      spawnEnemies: Object.freeze([{ type: 'wasp_swarmer', count: 3, distance: 420 }]),
    }),
  },
  {
    id: 'freeplay',
    title: 'Free Play',
    description: 'Max credits, full tech, all factions friendly. Pick ship and sector below.',
    config: Object.freeze({
      credits: 500_000,
      unlockAllTech: true,
      grantAllModules: true,
      maxReputation: true,
    }),
  },
  {
    id: 'massline_long_line',
    title: 'Line — Long',
    description: 'Start latched to a distant heavy anchor. Check forward+turn yaw at a long radius.',
    config: Object.freeze({
      scenarioId: 'massline_long_line',
      unlockAllTech: true,
      masslineRange: Object.freeze({ distance: 220, mass: 1800, preAttach: true }),
      cameraCandidate: 'wide_gameplay',
    }),
  },
  {
    id: 'massline_short_line',
    title: 'Line — Short',
    description: 'Start latched close to a heavy anchor. Check fast swing yaw and raw-control release.',
    config: Object.freeze({
      scenarioId: 'massline_short_line',
      unlockAllTech: true,
      masslineRange: Object.freeze({ distance: 72, mass: 1800, preAttach: true }),
      cameraCandidate: 'medium_wide',
    }),
  },
  {
    id: 'massline_moving_anchor',
    title: 'Line — Moving Target',
    description: 'A crossing neutral target tests preview, natural acquisition and moving-body latch.',
    config: Object.freeze({
      scenarioId: 'massline_moving_anchor',
      unlockAllTech: true,
      masslineRange: Object.freeze({ distance: 170, mass: 260, movingTarget: true, preAttach: false }),
      cameraCandidate: 'wide_gameplay',
    }),
  },
  {
    // INF-039: the practice room. One heavy massline anchor, two inert targets, the default
    // physical kit — arranged so a swung throw carries into collision. Fixed seed, zero
    // grants: relaunching rebuilds the identical room, and nothing here can pay campaign
    // rewards (inert targets carry no bounty or loot) or file records (no survival run, no
    // results settle). Bounded on purpose: this is a room, not an editor.
    id: 'sling_practice',
    title: 'Sling Practice',
    description: 'One anchor, two targets, the physics kit. Rope, swing, and throw a target into collision — relaunch to reset. Nothing here pays or records.',
    config: Object.freeze({
      scenarioId: 'sling_practice',
      seed: 39039,
      shipId: 'ship_hornet',
      physicsLoadout: 'physics_toolkit',
      targetDrones: Object.freeze({ count: 2, distance: 260, shipId: 'ship_hornet' }),
      masslineRange: Object.freeze({ distance: 210, mass: 900 }),
      cameraCandidate: 'wide_gameplay',
    }),
  },
  {
    id: 'physics_swarm',
    title: 'Physics Combat Swarm',
    description: 'Ten disposable lights, two mediums and three collision anchors for force-first combat.',
    config: Object.freeze({
      scenarioId: 'physics_swarm',
      shipId: 'ship_hornet',
      credits: 100_000,
      unlockAllTech: true,
      grantAllModules: true,
      physicsLoadout: 'physics_toolkit',
      physicsSwarm: Object.freeze({ lightCount: 10, mediumCount: 2, anchorCount: 3 }),
      cameraCandidate: 'wide_gameplay',
    }),
  },
  {
    id: 'ceres_reference_pocket',
    title: 'Ceres Reference Pocket',
    description: 'Launch beside the refinery working pocket on the real Ceres route and systems.',
    config: Object.freeze({
      scenarioId: 'ceres_reference_pocket',
      sectorId: CERES_REFERENCE_ACCEPTANCE_ENTRY.sectorId,
      spawnAtZoneId: ceresAcceptancePocket.activityAnchor.zoneId,
      spawnAtZoneOffset: CERES_REFERENCE_ACCEPTANCE_ENTRY.entryOffset,
      shipId: CERES_REFERENCE_ACCEPTANCE_ENTRY.shipId,
      seed: CERES_REFERENCE_ACCEPTANCE_ENTRY.fixedSeed,
      unlockAllTech: true,
      physicsLoadout: CERES_REFERENCE_ACCEPTANCE_ENTRY.loadoutId,
      cameraCandidate: 'physics_study',
    }),
  },
  {
    id: 'planet_sling_course',
    title: 'Planet Sling Course',
    description: 'Start off The Anvil with two physical route anchors and the normal line controls.',
    config: Object.freeze({
      scenarioId: 'planet_sling_course',
      sectorId: 'sector_tethys_junction',
      planetSlingCourse: Object.freeze({ anchorCount: 2 }),
      cameraCandidate: 'physics_study',
    }),
  },
  {
    id: 'crime_interception',
    title: 'Crime Interception',
    description: 'Stage near the real Tethys launcher before a physical cargo capsule departs.',
    config: Object.freeze({
      scenarioId: 'crime_interception',
      sectorId: PQ019_HEIST_SECTOR_ID,
      crimeInterception: Object.freeze({ launchDelayS: 8 }),
      cameraCandidate: 'wide_gameplay',
    }),
  },
  {
    id: 'visual_stress_scene',
    title: 'Visual Stress Scene',
    description: 'A dense mixed combat cast, inert targets and terrain for ordinary-scale VFX review.',
    config: Object.freeze({
      scenarioId: 'visual_stress_scene',
      shipId: 'ship_hornet',
      credits: 100_000,
      unlockAllTech: true,
      grantAllModules: true,
      physicsLoadout: 'physics_toolkit',
      physicsSwarm: Object.freeze({ lightCount: 12, mediumCount: 2, anchorCount: 3 }),
      targetDrones: Object.freeze({ count: 4, distance: 190 }),
      cameraCandidate: 'physics_study',
    }),
  },
]);

function gameNewOptionsForSandboxConfig(config) {
  if (!config || typeof config !== 'object') return {};
  const out = {};
  const seed = config.seed;
  if (Object.prototype.hasOwnProperty.call(config, 'seed')
    && Number.isSafeInteger(seed) && seed >= 1 && seed <= 0xffffffff) out.seed = seed;
  // A Crucible/Swarm launch rides game:new marked so the sim-side boot knows before
  // game:scenePrepared that this is not an Adventure opening. Under the worker lane the boot
  // (and onboarding's scenePrepared staging) runs in the worker, which never sees this
  // module's pendingConfig — without the mark it stages the Training Derelict rescue opening
  // and the run lands in the Adventure tutorial instead of the armory.
  if (config.survivalSetup != null) {
    out.crucibleLaunch = true;
    // The worker owns hulls, fittings, research and the run wallet. Carry the
    // validated preparation inside the already-awaited native boot transaction.
    out.crucibleSetup = buildSandboxLaunchConfig({}, {
      survivalSetup: config.survivalSetup,
      survivalRuleset: config.survivalRuleset,
      swarmStake: config.swarmStake,
      swarmThreats: config.swarmThreats,
      swarmTerms: config.swarmTerms,
      luckSeed: config.luckSeed,
      openingLesson: config.openingLesson,
      practice: config.practice,
      saucerFlight: config.saucerFlight,
      dailyDateKey: config.dailyDateKey,
      weeklyMutatorId: config.weeklyMutatorId,
      challengeMutators: config.challengeMutators,
      challengeRuleset: config.challengeRuleset,
      ghostHash: config.ghostHash,
      // S4 quick-start: the worker lane never reads pendingConfig — the opt-out must ride
      // the serialized setup too or a one-press launch silently re-opens the armory.
      zeroScrapOpening: config.zeroScrapOpening,
      swarmResume: config.swarmResume,
      // The new-pilot stamp: carried so the worker lane reads the same answer
      // the main thread staged.
      newPilot: config.newPilot,
      swarmUpgrades: config.swarmUpgrades,
      pastedCode: config.pastedCode,
      foundryStages: config.foundryStages,
    });
  }
  // Sandbox writes belong to the simulation lane. In worker mode, carry the complete validated
  // preset in the awaited boot transaction instead of replaying writes through page read facades.
  if (laneCommandSink() && config.survivalSetup == null) {
    out.sandboxSetup = buildSandboxLaunchConfig(config);
  }
  return out;
}

/**
 * The sandbox front door used to emit no embark speculation: the picker spent menu dwell
 * warming nothing, so launch paid a wasted helios bootstrap plus the scenario's sector +
 * packages inside the loading window. Arm the renderer's embark warm with the config's
 * target — cfg.sectorId when the scenario retargets the sector, else the NEW_GAME default;
 * the same payload works for picker hover (real dwell warm) and request time (backstop).
 */
export function emitSandboxEmbarkSpeculation(bus, config) {
  if (!bus || typeof bus.emit !== 'function') return;
  const cfg = config && typeof config === 'object' ? config : {};
  const opts = gameNewOptionsForSandboxConfig(cfg);
  const selectedArenaId = cfg.survivalSetup?.arenaId ?? cfg.arenaId;
  const arena = COMBAT_LAB_ARENAS.find(entry => entry.id === selectedArenaId);
  bus.emit('game:embarkSpeculation', {
    sectorId: typeof cfg.sectorId === 'string' && cfg.sectorId
      ? cfg.sectorId
      : (NEW_GAME.startingSectorId || NEW_GAME.startSectorId || 'sector_helios_prime'),
    seed: Number.isSafeInteger(opts.seed) ? opts.seed : null,
    shipDefId: typeof cfg.shipId === 'string' ? cfg.shipId : null,
    ...(arena ? { arenaId: arena.id } : {}),
    ...((opts.crucibleSetup?.survivalRuleset ?? cfg.survivalRuleset) === SWARM_RULESET ? { swarmArenaOnly: true } : {}),
  });
}

/** Stash config, then trigger the standard new-game pipeline. The real NEW_GAME world boots with
 *  only a validated deterministic seed; applySandboxSetup mutates it on game:started. */
export function requestSandboxGame(bus, config) {
  pendingConfig = config || {};
  emitSandboxEmbarkSpeculation(bus, config);
  bus.emit('game:new', gameNewOptionsForSandboxConfig(config));
}

/** True between requestSandboxGame() and the launch that consumes it. The physics toy keys on this,
 *  not on a Sandbox screen merely being mounted: the screen is prewarmed hidden during menu dwell,
 *  so "a screen is mounted" is true for every ordinary New Game. */
export function hasPendingSandboxLaunch() {
  return pendingConfig != null;
}

/** True only when the pending launch is the physics toy itself: a Crucible run also rides
 *  requestSandboxGame() but carries `survivalSetup` — the scored arcade mode, never the lab. */
export function hasPendingPhysicsToyLaunch() {
  return pendingConfig != null && !pendingConfig.survivalSetup;
}

/** Idempotent installer for the game:started hook. Call once during UI init. Re-arms after each
 *  fire so repeated sandbox launches work without re-installing. Safe no-op if no config pending. */
export function installSandboxGameStartedHook(bus, ctxRef) {
  if (hookInstalled) return;
  hookInstalled = true;
  // ctxRef is a thunk because uiRoot's ctx is enriched after this hook arms; resolve at fire time.
  const resolveCtx = typeof ctxRef === 'function' ? ctxRef : () => ctxRef;
  const handler = (payload = {}) => {
    const cfg = pendingConfig;
    pendingConfig = null;
    if (!cfg) return; // a normal new game, not a sandbox launch
    // Worker newGameBoot applies Sandbox writes before publishing this receipt. Only the camera
    // selection remains page-owned; replaying simulation writes through read facades can silently
    // skip the hull/loadout and race the native boot transaction.
    if (laneCommandSink()) {
      if (cfg.survivalSetup) return;
      if (payload?.sandboxSetupApplied === true) {
        applyCameraCandidate(resolveCtx(), cfg.cameraCandidate);
        return;
      }
      console.error(`[sandbox] worker setup receipt missing for ${cfg.scenarioId || 'unnamed preset'}`);
      bus.emit('toast', { text: 'Sandbox setup did not reach the simulation owner', kind: 'error', ttl: 6 });
      return;
    }
    const apply = () => {
      try {
        applySandboxSetup(resolveCtx(), cfg);
      } catch (err) {
        console.error('[sandbox] setup failed', err);
        bus.emit('toast', { text: 'Sandbox setup failed: ' + (err && err.message), kind: 'error', ttl: 6 });
      }
    };
    // Worker lane: scenePrepared reaches main as a REPLAY of the worker's emit, and the lane
    // suppresses main→worker forwarding for the whole replay window (so replayed events don't
    // echo). Applied inline, the setup's run:beginRequested (and every other forwarded intent)
    // was silently dropped — the Crucible run never began and Swarm OPEN ARMORY fell into the
    // Adventure opening. Step out of the replay window first; in-process stays synchronous.
    if (laneCommandSink()) queueMicrotask(apply);
    else apply();
  };
  bus.on('game:started', handler);
  // Player-facing sandbox launches are complete before the shared loading gate: firing at
  // scenePrepared lands the configured sector + hull + lab package while the veil is up and
  // before the prepare gates measure, so they grade the sector the player actually enters.
  // The normal New Game route is a no-op (pendingConfig is null).
  bus.on('game:scenePrepared', handler);
  // A failed transition never reaches game:started. Clear its staged config here so a later
  // ordinary New Game cannot inherit the abandoned Sandbox request. Repeated failures are benign.
  bus.on('game:startFailed', () => { pendingConfig = null; });
}

// --------------------------------------------------------------------------------------------
// Writers. Each helper is defensive: if a system is missing or a call fails, we toast and continue
// rather than abort the whole setup — a partial sandbox is still more useful than a black screen.

function sys(ctx, name) {
  const r = ctx && ctx.registry;
  return (r && typeof r.get === 'function') ? r.get(name) : null;
}

function setCredits(ctx, target) {
  const economy = sys(ctx, 'economy');
  const cur = ctx.state.player.credits || 0;
  const delta = Math.max(0, Math.floor(target) - cur);
  if (delta > 0 && economy && typeof economy.grantCredits === 'function') {
    economy.grantCredits(delta, 'sandbox');
  }
}

function unlockAllTech(ctx, { silent = false } = {}) {
  const ships = sys(ctx, 'ships');
  if (!ships || typeof ships.unlockTech !== 'function') return;
  const p = ctx.state.player;
  const researched = new Set(p.researchedNodes || []);
  const remainingNodes = TECH_NODES.filter((node) => !researched.has(node.id));
  const remainingCreditCost = remainingNodes.reduce(
    (sum, node) => sum + ((node.cost && node.cost.credits) || 0),
    0,
  );
  const economy = sys(ctx, 'economy');
  // Provision exactly what the remaining research tree will charge. Because unlockTech routes
  // every charge back through economy, the balance present on entry (including a preset target)
  // is restored after the final unlock without Sandbox ever writing player.credits directly.
  if (remainingCreditCost > 0 && economy && typeof economy.grantCredits === 'function') {
    economy.grantCredits(remainingCreditCost, 'sandbox:tech-budget');
  }

  // unlockTech also enforces RP. RP is ships-owned, so top it up before walking the real tree.
  const totalRpNeeded = TECH_NODES.reduce((sum, n) => sum + ((n.cost && n.cost.rp) || 0), 0);
  if (typeof p.researchPoints === 'number') p.researchPoints += totalRpNeeded + 1000;
  // Loop until stable: prereqs can back-reference, so a single pass may miss leaves whose roots
  // only became available mid-pass. Bounded by node count.
  for (let pass = 0; pass < TECH_NODES.length + 1; pass++) {
    let progressed = false;
    for (const node of TECH_NODES) {
      if (p.researchedNodes.includes(node.id)) continue;
      // The production writer intentionally toasts rejected requests. Skip nodes whose
      // prerequisites are not ready yet so this bounded dependency walk does not surface a
      // false error before a later pass unlocks the same node successfully.
      if (typeof ships.researchable === 'function' && !ships.researchable(node.id)) continue;
      if (ships.unlockTech(node.id, { silent })) progressed = true;
    }
    if (!progressed) break;
  }
}

function grantAllModules(ctx) {
  const ships = sys(ctx, 'ships');
  if (!ships || typeof ships.grantModule !== 'function') return;
  const seen = new Set((ctx.state.player.moduleInventory || []).map((m) => m.defId));
  for (const def of FITTING_BY_ID.values()) {
    // Skip uniques/salvage-only defs that aren't meant to sit in inventory.
    if (def.unique || def.salvageOnly || def.purchasable === false) continue;
    if (seen.has(def.id)) continue;
    ships.grantModule({ defId: def.id, reason: 'sandbox' });
    seen.add(def.id);
  }
}

function autoEquipBestWeapon(ctx) {
  const ships = sys(ctx, 'ships');
  if (!ships || typeof ships.fitModule !== 'function') return;
  const owned = ctx.state.player.ownedShips[ctx.state.player.activeShipIndex];
  if (!owned) return;
  const shipDef = SHIP_BY_ID.get(owned.defId);
  if (!shipDef) return;
  const slots = buildSlotList(shipDef);
  const firstWeaponIdx = slots.findIndex((s) => s && s.type === 'weapon');
  if (firstWeaponIdx < 0) return;
  // Inventory weapons only (grantModule put them there). Highest DPS first; fitModule re-runs the
  // real fit blocker (slot type/size/budget/tech) so an unsuitable pick is skipped, not forced.
  const inv = ctx.state.player.moduleInventory || [];
  const candidates = inv
    .map((m) => ({ inst: m, def: WEAPON_BY_ID.get(m.defId) }))
    .filter((c) => c.def)
    .sort((a, b) => (b.def.dps || 0) - (a.def.dps || 0));
  for (const c of candidates) {
    if (ships.fitModule({ slotIndex: firstWeaponIdx, instanceId: c.inst.instanceId })) return;
  }
}

function maxReputation(ctx) {
  const factions = sys(ctx, 'factions');
  if (!factions || typeof factions.applyRep !== 'function') return;
  for (const f of FACTION_META) {
    const rec = ctx.state.factions && ctx.state.factions[f.id];
    const cur = (rec && typeof rec.rep === 'number') ? rec.rep : 0;
    // Allied tier ceiling; applyRep clamps + applies diminishing returns near the cap.
    const delta = 800 - cur;
    if (delta > 0) factions.applyRep(f.id, delta, 'sandbox');
  }
}

function enterSectorIfSet(ctx, sectorId) {
  if (!sectorId) return;
  const world = sys(ctx, 'world');
  if (!world || typeof world.enterSector !== 'function') return;
  world.enterSector(sectorId);
}

function relocatePlayer(ctx, sectorId, localPos, reason) {
  if (!sectorId || !localPos) return false;
  const world = sys(ctx, 'world');
  if (!world || typeof world.relocatePlayerInSector !== 'function') return false;
  const global = sectorLocalToGlobalForSector(localPos, sectorId);
  return !!world.relocatePlayerInSector({ x: global.x, z: global.z, heading: 0 }, { reason });
}

function relocateToZone(ctx, sectorId, zoneId, offset = {}) {
  const zones = SECTOR_ZONES[sectorId] || [];
  const zone = zones.find((item) => item && item.id === zoneId);
  if (!zone) return false;
  return relocatePlayer(ctx, sectorId, {
    x: zone.center.x + (Number(offset.x) || 0),
    z: zone.center.z + (Number(offset.z) || 0),
  }, `sandbox:${zoneId}`);
}

function applyCameraCandidate(ctx, candidateId) {
  if (!candidateId) return false;
  const candidate = SANDBOX_CAMERA_CANDIDATES.find((item) => item.id === candidateId);
  const camera = ctx.state.render && ctx.state.render.cameraCtrl;
  if (!candidate || !camera || typeof camera.setZoom !== 'function') return false;
  camera.setZoom(candidate.zoom);
  if (typeof camera.snapToPlayer === 'function') camera.snapToPlayer();
  return true;
}

/** Swap the player onto a different hull via the sanctioned buyShip(grant)+setActiveShip path.
 *  setActiveShip re-derives the live player entity onto the new hull (no manual respawn needed). */
function setShip(ctx, defId) {
  if (!defId) return;
  const ships = sys(ctx, 'ships');
  if (!ships || typeof ships.buyShip !== 'function') return;
  const p = ctx.state.player;
  const current = p.ownedShips[p.activeShipIndex];
  if (current && current.defId === defId) return; // already on it
  // grant=true skips credits + tech gate; the sandbox unlocks tech separately when requested, but
  // grant keeps ship choice unconditional for testing.
  ships.buyShip({ defId, setActive: true, grant: true });
}

function spawnEnemies(ctx, specs) {
  if (!specs || !specs.length) return;
  const helpers = ctx.helpers;
  if (!laneCommandSink() && (!helpers || typeof helpers.spawnEntity !== 'function')) return;
  const player = ctx.state.entities.get(ctx.state.playerId);
  const px = (player && player.pos && player.pos.x) || 0;
  const pz = (player && player.pos && player.pos.z) || 0;
  for (const spec of specs) {
    const count = Math.max(1, Math.min(20, spec.count || 1));
    const dist = Math.max(120, spec.distance || 400);
    const enemyType = spec.type || 'wasp_swarmer';
    for (let i = 0; i < count; i++) {
      const a = (Math.PI * 2 * i) / count + _sandboxJitter() * 0.5;
      const x = px + Math.cos(a) * dist;
      const z = pz + Math.sin(a) * dist;
      const entitySpec = makeEnemySpawnSpec(enemyType, 1, { x, z });
      if (entitySpec) {
        // Live-squad lever, verbatim from the encounter director (encounterDirector.js stamps
        // ai.spawnContext = sh.context; encounterScripts.js documents it as the sanctioned way to
        // make a spawned squad engage). Without it these swarmers can NEVER turn hostile — the
        // engagement authority denies fire on anything isHostileToPlayer rejects — so every
        // "hostile swarmers inbound" sandbox card was peacefully neutered.
        entitySpec.data.ai.spawnContext = 'encounter';
        if (!laneSpawnEntity(entitySpec)) helpers.spawnEntity(entitySpec);
      }
    }
  }
}

function startDrill(ctx) {
  const drillSys = sys(ctx, 'drill');
  const helpers = ctx.helpers;
  const bus = ctx.bus;
  if (!drillSys || typeof drillSys.begin !== 'function' || !helpers || !bus) return;
  if (ctx.state.mode === 'loading') {
    const player = ctx.state.entities.get(ctx.state.playerId);
    const clear = () => { offStarted(); offFailed(); offExit(); };
    const offStarted = bus.on('game:started', () => {
      clear();
      // Launch reconciliation closes its menu stack during game:started. Open Works after it.
      queueMicrotask(() => {
        if (ctx.state.mode === 'flight' && ctx.state.entities.get(ctx.state.playerId) === player) startDrill(ctx);
      });
    });
    const offFailed = bus.on('game:startFailed', clear);
    const offExit = bus.on('game:exitToMenu', clear);
    return;
  }
  // Spawn a drillable asteroid just ahead of the player, then begin + open the screen.
  const player = ctx.state.entities.get(ctx.state.playerId);
  const px = (player && player.pos && player.pos.x) || 0;
  const pz = (player && player.pos && player.pos.z) || 0;
  const spec = {
    type: 'asteroid',
    pos: { x: px + 220, z: pz },
    radius: 14, mass: 600, hull: 280, hullMax: 280,
    data: { typeId: 'ast_rock', oreHP: 280, oreHPMax: 280 },
  };
  const finish = (asteroidId) => {
    drillSys.begin(asteroidId);
    // Sandbox-only shortcut: production requests a live player tether from ui/input and lets the
    // fixed-tick tether owner settle it. This fixture has no tether, so it only drives uiRoot's
    // presentation handoff after drill.begin() has prepared the sandbox session.
    const attachmentId = `sandbox:drill:${asteroidId}`;
    bus.emit('drill:approachStarted', { asteroidId, attachmentId, sandbox: true });
    bus.emit('drill:approachCompleted', { asteroidId, attachmentId, sandbox: true });
  };
  // Worker lane: command the spawn, finish on the correlated ack.
  const token = laneSpawnEntity(spec);
  if (token) {
    onLaneSpawnAck(token, (id, ok) => { if (ok && id != null) finish(id); });
    return;
  }
  const asteroid = helpers.spawnEntity(spec);
  if (!asteroid) return;
  finish(asteroid.id);
}

// --------------------------------------------------------------------------------------------
// Batch A: specific-item pickers (per-weapon / per-module / per-enemy / target drones)

/** Find the first compatible empty slot index for a def on the active ship, or -1. */
function findEmptySlotFor(ctx, def) {
  const ships = sys(ctx, 'ships');
  const p = ctx.state.player;
  const owned = p.ownedShips[p.activeShipIndex];
  if (!owned || !ships) return -1;
  const shipDef = SHIP_BY_ID.get(owned.defId);
  if (!shipDef) return -1;
  const slots = buildSlotList(shipDef);
  for (const s of slots) {
    if (s.type !== def.slotType) continue;
    if (owned.fittings[s.index]) continue; // occupied
    // size check (S fits in M/L; matches moduleFitBlocker's fits() rule)
    const RANK = { S: 1, M: 2, L: 3 };
    if (RANK[s.size] < RANK[def.size]) continue;
    return s.index;
  }
  return -1;
}

/** Grant a specific def into inventory and, if a compatible slot is free, equip it. Returns true if
 *  equipped. Always grants to inventory regardless. Used by the per-weapon / per-module pickers. */
function grantAndEquip(ctx, defId) {
  const ships = sys(ctx, 'ships');
  if (!ships || typeof ships.grantModule !== 'function') return false;
  const def = FITTING_BY_ID.get(defId);
  if (!def) return false;
  // Don't double-grant if already in inventory.
  const inv = ctx.state.player.moduleInventory || [];
  let inst = inv.find((m) => m.defId === defId);
  if (!inst) {
    if (!ships.grantModule({ defId, reason: 'sandbox' })) return false;
    inst = inv.find((m) => m.defId === defId);
  }
  if (!inst) return false;
  const slotIdx = findEmptySlotFor(ctx, def);
  if (slotIdx < 0) return false; // granted to inventory, no free slot
  return !!ships.fitModule({ slotIndex: slotIdx, instanceId: inst.instanceId });
}

/** Apply a named physical-play loadout through ships-owned grant/unfit/fit operations. */
function applyPhysicsLoadout(ctx, loadoutId) {
  const loadout = SANDBOX_PHYSICS_LOADOUTS.find((item) => item.id === loadoutId);
  const ships = sys(ctx, 'ships');
  if (!loadout || !ships || loadout.itemIds.length === 0) return;
  const p = ctx.state.player;
  const owned = p.ownedShips[p.activeShipIndex];
  const shipDef = owned && SHIP_BY_ID.get(owned.defId);
  if (!owned || !shipDef) return;
  const slots = buildSlotList(shipDef);
  const RANK = { S: 1, M: 2, L: 3 };

  for (const defId of loadout.itemIds) {
    if (Array.isArray(owned.fittings) && owned.fittings.includes(defId)) continue;
    const def = FITTING_BY_ID.get(defId);
    if (!def) continue;
    const compatible = slots.filter((slot) => (
      slot.type === def.slotType && RANK[slot.size] >= RANK[def.size]
    ));
    if (compatible.length === 0) {
      grantAndEquip(ctx, defId); // inventory-only on this hull remains truthful
      continue;
    }
    const fittings = Array.isArray(owned.fittings) ? owned.fittings : [];
    const target = compatible.find((slot) => !fittings[slot.index]) || compatible[0];
    if (fittings[target.index] && typeof ships.unfitModule === 'function') {
      ships.unfitModule({ slotIndex: target.index });
    }
    grantAndEquip(ctx, defId);
  }
}

/** Spawn N inert target drones (team 2, no AI) — grappleable, shootable, passive. Arranged in a
 *  ring ahead of the player. Returns the spawned entities. */
function spawnTargetDrones(ctx, { count = 3, distance = 350, shipId = 'ship_kestrel', budgetOwner = null } = {}) {
  const helpers = ctx.helpers;
  if (!laneCommandSink() && (!helpers || typeof helpers.spawnEntity !== 'function')) return [];
  const player = ctx.state.entities.get(ctx.state.playerId);
  const px = (player && player.pos && player.pos.x) || 0;
  const pz = (player && player.pos && player.pos.z) || 0;
  const n = Math.max(1, Math.min(12, count));
  const dist = Math.max(100, distance);
  const spawned = [];
  for (let i = 0; i < n; i++) {
    const a = (Math.PI * 2 * i) / n;
    const spec = makeShipEntitySpec(shipId, {
      team: 2, // neutral/passive — grappleable + shootable, won't fight back
      factionId: 'faction_free',
      pos: { x: px + Math.cos(a) * dist, z: pz + Math.sin(a) * dist },
      // no ai → inert
    });
    const token = laneSpawnEntity(spec, budgetOwner ? { budgetOwner } : null);
    if (token) { spawned.push(token); continue; }
    const e = helpers.spawnEntity(spec);
    if (e) spawned.push(e);
  }
  return spawned;
}

function spawnCollisionAnchors(ctx, count = 3, distance = 210) {
  const helpers = ctx.helpers;
  const player = ctx.state.entities.get(ctx.state.playerId);
  if (!helpers || typeof helpers.spawnEntity !== 'function' || !player || !player.pos) return [];
  const n = Math.max(1, Math.min(6, Math.trunc(count) || 1));
  const spawned = [];
  for (let i = 0; i < n; i++) {
    const a = -0.72 + (i / Math.max(1, n - 1)) * 1.44;
    const radius = 18 + i * 4;
    const spec = {
      type: 'asteroid',
      pos: {
        x: player.pos.x + Math.cos(a) * (distance + i * 28),
        z: player.pos.z + Math.sin(a) * (distance + i * 28),
      },
      radius,
      mass: 1600 + i * 900,
      hull: 1200,
      hullMax: 1200,
      data: { typeId: i % 2 ? 'ast_common_rock' : 'ast_metallic', sandboxCollisionAnchor: true },
    };
    const token = laneSpawnEntity(spec);
    if (token) { spawned.push(token); continue; }
    const e = helpers.spawnEntity(spec);
    if (e) spawned.push(e);
  }
  return spawned;
}

function setupPhysicsSwarm(ctx, opts = {}) {
  const lightCount = Math.max(0, Math.min(20, Math.trunc(opts.lightCount ?? 10)));
  const mediumCount = Math.max(0, Math.min(4, Math.trunc(opts.mediumCount ?? 2)));
  if (lightCount > 0) spawnEnemies(ctx, [{ type: 'wasp_swarmer', count: lightCount, distance: 230 }]);
  if (mediumCount > 0) {
    const reavers = Math.ceil(mediumCount / 2);
    const corsairs = Math.floor(mediumCount / 2);
    spawnEnemies(ctx, [
      ...(reavers ? [{ type: 'reaver_pirate', count: reavers, distance: 285 }] : []),
      ...(corsairs ? [{ type: 'corsair_raider', count: corsairs, distance: 315 }] : []),
    ]);
  }
  spawnCollisionAnchors(ctx, opts.anchorCount ?? 3, 175);
}

function setupPlanetSlingCourse(ctx, opts = {}) {
  const sectorId = 'sector_tethys_junction';
  // The real planet runtime owns The Anvil. Start outside its atmosphere and add only two ordinary
  // physical route anchors; no Sandbox-only gravity, guidance, or flight behavior is introduced.
  relocatePlayer(ctx, sectorId, {
    x: ZONE_TETHYS_ANVIL.center.x - ZONE_TETHYS_ANVIL.radius - 210,
    z: ZONE_TETHYS_ANVIL.center.z,
  }, 'sandbox:planet_sling_course');
  spawnCollisionAnchors(ctx, opts.anchorCount ?? 2, 155);
}

function setupCrimeInterception(ctx, opts = {}) {
  const launcher = PQ019_FACILITIES.heist_launcher;
  relocatePlayer(ctx, PQ019_HEIST_SECTOR_ID, {
    x: launcher.localPos.x - 210,
    z: launcher.localPos.z + 65,
  }, 'sandbox:crime_interception');
  const owner = sys(ctx, 'heistFacilities');
  if (!owner) return;
  if (typeof owner.materializeForSector === 'function') owner.materializeForSector(PQ019_HEIST_SECTOR_ID);
  if (typeof owner.requestLaunchSchedule === 'function') {
    const delay = Math.max(1, Math.min(60, Number(opts.launchDelayS) || 8));
    owner.requestLaunchSchedule({
      scheduleId: `sandbox-crime-${ctx.state.tick | 0}`,
      launchAtSimT: (Number(ctx.state.simTime) || 0) + delay,
    });
  }
}

// --------------------------------------------------------------------------------------------
// Batch B: Massline Range — equip a grapple head + spawn a target + pre-attach the tether

const TETHER_DEF_ID = 'tether_standard';

/** Equip a specific massline head module (unfitting any existing head first — one-head limit). */
function equipMasslineHead(ctx, headDefId) {
  const ships = sys(ctx, 'ships');
  if (!ships || typeof ships.fitModule !== 'function') return false;
  const p = ctx.state.player;
  const owned = p.ownedShips[p.activeShipIndex];
  if (!owned) return false;
  // Unfit any existing massline head (moduleFitBlocker enforces one head at a time).
  for (let i = 0; i < owned.fittings.length; i++) {
    const fid = owned.fittings[i];
    if (!fid) continue;
    const fdef = FITTING_BY_ID.get(fid);
    if (fdef && fdef.mods && fdef.mods.masslineHeadId) {
      if (typeof ships.unfitModule === 'function') ships.unfitModule({ slotIndex: i });
    }
  }
  return grantAndEquip(ctx, headDefId);
}

/** Set up a default-Massline range. An advanced head is fitted only when the caller explicitly
 *  requests one; recovery scenarios exercise the shipping base tether rather than hidden tech. */
function setupMasslineRange(ctx, opts = {}) {
  const helpers = ctx.helpers;
  if (!helpers || typeof helpers.spawnEntity !== 'function') return;
  if (opts.headDefId) equipMasslineHead(ctx, opts.headDefId);

  // Spawn a grappleable target ahead of the player. Static ranges use the canonical heavy-rock
  // shape; the moving range uses an ordinary neutral production ship with initial velocity.
  const player = ctx.state.entities.get(ctx.state.playerId);
  const px = (player && player.pos && player.pos.x) || 0;
  const pz = (player && player.pos && player.pos.z) || 0;
  const distance = Math.max(60, opts.distance || 140);
  const mass = Math.max(1, Number(opts.mass) || 400);
  let targetSpec;
  if (opts.movingTarget) {
    targetSpec = makeShipEntitySpec('ship_mule', {
      team: 2,
      factionId: 'faction_dmc',
      pos: { x: px + distance, z: pz - distance * 0.45 },
      rot: Math.PI / 2,
    });
    targetSpec.vel = { x: 0, z: 42 };
    targetSpec.data = { ...targetSpec.data, sandboxMovingTarget: true };
  } else {
    targetSpec = {
      type: 'asteroid',
      pos: { x: px + distance, z: pz },
      radius: 10,
      mass,
      hull: 500,
      hullMax: 500,
      data: { typeId: 'ast_metallic', oreHP: 500, oreHPMax: 500, sandboxMasslineAnchor: true },
    };
  }
  // The kernel attach is sim-side: under a worker the spawn lands via command and the attach
  //  follows on the correlated ack as an rpc.
  const token = laneSpawnEntity(targetSpec);
  if (token) {
    if (opts.preAttach === false) return;
    onLaneSpawnAck(token, (id, ok) => {
      if (!ok || id == null) return;
      laneRpc('sandboxPreAttachTether', {
        defId: TETHER_DEF_ID,
        ownerId: ctx.state.playerId,
        targetId: id,
        sourceWorld: { x: px, y: 0, z: pz },
        targetWorld: { x: targetSpec.pos.x, y: 0, z: targetSpec.pos.z },
      });
    });
    return;
  }
  const target = helpers.spawnEntity(targetSpec);
  if (!target) return;

  // 3. Pre-attach the tether via the combat kernel's attachment service — the same API the live
  //    Latch action (tetherGameplay.js) and the lab runner (runScenario.js) use. tetherGameplay's
  //    _adoptExisting picks it up next tick, so the cable/HUD render automatically.
  if (opts.preAttach === false) return;
  try {
    const kernel = getCombatKernel(ctx);
    const attachments = kernel && kernel.attachments;
    if (attachments && typeof attachments.create === 'function') {
      attachments.create({
        defId: TETHER_DEF_ID,
        ownerId: ctx.state.playerId,
        targetId: target.id,
        sourceWorld: { x: px, y: 0, z: pz },
        targetWorld: { x: target.pos.x, y: 0, z: target.pos.z },
      });
    }
  } catch (err) {
    console.error('[sandbox] massline pre-attach failed', err);
  }
}

function resolveSpawnBudgetApi(ctx) {
  const r = ctx && ctx.registry;
  const registered = (r && typeof r.get === 'function') ? r.get('spawnBudget') : null;
  if (!registered) return null;
  if (typeof registered.request === 'function') return registered;
  if (registered.api && typeof registered.api.request === 'function') return registered.api;
  return null;
}

function spawnIdOf(spawned) {
  if (spawned == null) return null;
  if (typeof spawned === 'object' && spawned.id != null) return spawned.id;
  return spawned;
}

/** Apply a validated Combat Lab hull + slot-exact loadout through ships.buyShip / grantModule / fitModule. */
export function applyCombatLabSetup(ctx, validatedSetup) {
  const receipt = { hullApplied: false, fitted: [], notFitted: [] };
  if (!ctx || !ctx.state || !ctx.state.player || !validatedSetup || typeof validatedSetup !== 'object') {
    return receipt;
  }
  // Validate every definition and slot before replacing anything on the current ship.
  // Callers normally carry an already-validated setup; this is also the public owner seam.
  const validation = validateCombatLabSetup(validatedSetup);
  if (!validation.ok) return receipt;
  validatedSetup = validation.value;
  const ships = sys(ctx, 'ships');
  if (!ships || typeof ships.buyShip !== 'function') return receipt;

  const hullId = validatedSetup.hullId;
  const p = ctx.state.player;
  const current = Array.isArray(p.ownedShips) ? p.ownedShips[p.activeShipIndex] : null;
  if (current && current.defId === hullId) {
    receipt.hullApplied = true;
  } else if (hullId && ships.buyShip({ defId: hullId, setActive: true, grant: true })) {
    receipt.hullApplied = true;
  }
  if (!receipt.hullApplied) return receipt;

  const loadout = validatedSetup.loadout;
  const wanted = new Map(loadout.map(entry => [entry.slotIndex, entry.defId]));
  const active = p.ownedShips[p.activeShipIndex];
  // A setup is a complete fit, not an overlay on Adventure's starter equipment. A Hitch
  // otherwise keeps its free shield, engine and mining tools because no hull swap occurs.
  // Consume only mismatches through ships: matching item identities and existing spares stay,
  // while discarded boot equipment must not turn into free inventory in an arena run.
  for (let slotIndex = 0; slotIndex < (active.fittings || []).length; slotIndex++) {
    const defId = active.fittings[slotIndex];
    if (!defId || wanted.get(slotIndex) === defId) continue;
    if (typeof ships.takeFittedModuleInstance !== 'function'
      || !ships.takeFittedModuleInstance(p.activeShipIndex, slotIndex)) {
      receipt.notFitted.push({ slotIndex, defId: wanted.get(slotIndex) || null });
      return receipt;
    }
  }
  for (const entry of loadout) {
    if (!entry || typeof entry !== 'object') continue;
    const slotIndex = entry.slotIndex;
    const defId = entry.defId;
    if (!Number.isInteger(slotIndex) || slotIndex < 0 || typeof defId !== 'string') {
      receipt.notFitted.push({ slotIndex, defId });
      continue;
    }
    const owned = Array.isArray(p.ownedShips) ? p.ownedShips[p.activeShipIndex] : null;
    if (owned && Array.isArray(owned.fittings) && owned.fittings[slotIndex] === defId) {
      receipt.fitted.push({ slotIndex, defId });
      continue;
    }
    if (typeof ships.grantModule !== 'function' || !ships.grantModule({ defId, reason: 'combat-lab' })) {
      receipt.notFitted.push({ slotIndex, defId });
      continue;
    }
    const inv = p.moduleInventory || [];
    let inst = null;
    for (let i = inv.length - 1; i >= 0; i--) {
      if (inv[i] && inv[i].defId === defId) {
        inst = inv[i];
        break;
      }
    }
    let ok = false;
    if (typeof ships.fitModule === 'function') {
      ok = inst && inst.instanceId != null
        ? !!ships.fitModule({ slotIndex, instanceId: inst.instanceId })
        : !!ships.fitModule({ slotIndex, defId });
    }
    if (ok) receipt.fitted.push({ slotIndex, defId });
    else receipt.notFitted.push({ slotIndex, defId });
  }
  return receipt;
}

/** Put back the ships a resumed Swarm run had parked, each with the parts bolted to it, and its
 *  spares. The fresh boot already has its starting hull and the earned ones parked: those are not
 *  granted again, but they wear what the run left on them, not what a new game puts there. */
export function restoreSwarmHangar(ctx, kept) {
  const ships = sys(ctx, 'ships');
  const p = ctx?.state?.player;
  if (!kept || !ships || !Array.isArray(p?.ownedShips) || !Array.isArray(p.moduleInventory)) return;
  const held = p.moduleInventory.map((item) => item?.defId);
  for (const defId of kept.spares || []) {
    const at = held.indexOf(defId);
    if (at >= 0) held.splice(at, 1);
    else ships.grantModule({ defId, reason: 'combat-lab' });
  }
  const present = p.ownedShips.map((_, index) => index).filter((index) => index !== p.activeShipIndex);
  for (const { defId, loadout } of kept.parked || []) {
    const at = present.findIndex((index) => p.ownedShips[index]?.defId === defId);
    if (at < 0 && !ships.buyShip({ defId, grant: true })) continue;
    const shipIndex = at < 0 ? p.ownedShips.length - 1 : present.splice(at, 1)[0];
    const { fittings } = p.ownedShips[shipIndex];
    const wanted = new Map(loadout.map((part) => [part.slotIndex, part.defId]));
    for (let slotIndex = 0; slotIndex < fittings.length; slotIndex += 1) {
      if (fittings[slotIndex] && fittings[slotIndex] !== wanted.get(slotIndex)) ships.takeFittedModuleInstance(shipIndex, slotIndex);
    }
    for (const [slotIndex, partId] of wanted) {
      if (fittings[slotIndex] === partId || !ships.grantModule({ defId: partId, reason: 'combat-lab' })) continue;
      const { instanceId } = p.moduleInventory[p.moduleInventory.length - 1];
      ships.fitModule({ shipIndex, slotIndex, instanceId, swarmGrant: true });
    }
  }
}

/** Apply a scored arena preparation only within its native loading transaction. */
export function applyPreparedCrucibleSetup(ctx, config) {
  if (!ctx?.state || ctx.state.mode !== 'loading'
    || (ctx.state.run?.phase && ctx.state.run.phase !== 'inactive')) {
    return { ok: false, reason: 'crucible-not-preparing' };
  }
  const cfg = buildSandboxLaunchConfig({}, config || {});
  if (!cfg.survivalSetup) return { ok: false, reason: 'invalid-crucible-setup' };
  // The prepared path is the real arena launch (not a door test driving run systems alone):
  // it must have a world system to enter the arena, so a missing world fails closed here.
  const world = ctx.registry && typeof ctx.registry.get === 'function' ? ctx.registry.get('world') : null;
  if (!world || typeof world.enterSector !== 'function') {
    return { ok: false, reason: 'swarm-arena-entry-unavailable' };
  }
  const result = applySandboxSetup(ctx, cfg);
  if (result?.ok !== true) return result || { ok: false, reason: 'crucible-setup-incomplete' };
  const owned = ctx.state.player.ownedShips[ctx.state.player.activeShipIndex];
  const player = ctx.state.entities.get(ctx.state.playerId);
  if (owned?.defId !== cfg.survivalSetup.hullId || !player?.alive
    || ctx.state.run?.kind !== 'survival' || ctx.state.run.phase === 'inactive') {
    return { ok: false, reason: 'crucible-native-settlement-mismatch' };
  }
  return { ok: true, hullId: owned.defId, playerId: player.id,
    fitted: result.fitted, arenaId: cfg.survivalSetup.arenaId, phase: ctx.state.run.phase };
}

/** Spawn a Combat Lab enemy package through spawnBudget.request / bindEntity. Fail closed if the budget is missing. */
export function spawnBudgetedLabPackage(ctx, packageSpec) {
  // The admission loop (request → spawn → bind → release) is sim-owned end to end: under a
  // worker it runs as one rpc and the receipt returns with the ack.
  if (laneCommandSink()) return laneRpc('labBudgetPackage', { packageSpec });
  return applyBudgetedLabPackage(ctx, packageSpec);
}

// Lane-neutral body: also invoked worker-side via the 'labBudgetPackage' rpc handler.
export function applyBudgetedLabPackage(ctx, packageSpec) {
  const empty = (requested) => ({
    requested,
    admitted: 0,
    spawnedIds: [],
    rejected: requested,
  });

  const entries = packageSpec && Array.isArray(packageSpec.entries) ? packageSpec.entries : [];
  const queue = [];
  for (const entry of entries) {
    if (!entry || typeof entry !== 'object') continue;
    const count = Math.max(0, Math.min(20, Math.trunc(entry.count || 0)));
    const enemyId = entry.enemyId;
    const level = Number.isInteger(entry.level) && entry.level >= 1 ? entry.level : 1;
    for (let i = 0; i < count; i++) queue.push({ enemyId, level });
  }
  const requested = queue.length;
  if (requested <= 0) return { requested: 0, admitted: 0, spawnedIds: [], rejected: 0 };

  const budget = resolveSpawnBudgetApi(ctx);
  if (!budget || typeof budget.request !== 'function') return empty(requested);

  const maxConcurrent = Number.isInteger(packageSpec.maxConcurrent) && packageSpec.maxConcurrent >= 0
    ? packageSpec.maxConcurrent
    : requested;
  const want = Math.min(requested, maxConcurrent);
  const ownerId = `combat-lab:${packageSpec.id != null ? String(packageSpec.id) : 'package'}`;
  const grant = Math.max(0, budget.request(want, ownerId) | 0);
  if (grant <= 0) return empty(requested);

  const helpers = ctx && ctx.helpers;
  if (!helpers || typeof helpers.spawnEntity !== 'function') {
    if (typeof budget.releaseSome === 'function') budget.releaseSome(ownerId, grant);
    return empty(requested);
  }

  const player = ctx.state && ctx.state.entities && ctx.state.playerId != null
    ? ctx.state.entities.get(ctx.state.playerId)
    : null;
  const px = (player && player.pos && Number.isFinite(player.pos.x)) ? player.pos.x : 0;
  const pz = (player && player.pos && Number.isFinite(player.pos.z)) ? player.pos.z : 0;
  const dist = Math.max(120, Number(packageSpec.spawnDistance) || 400);
  const seed = Number.isInteger(packageSpec.seed) && packageSpec.seed >= 0 && packageSpec.seed <= 0xffffffff
    ? packageSpec.seed >>> 0
    : 1;
  const rng = mulberry32(seed);

  const spawnedIds = [];
  let boundCount = 0;
  const toSpawn = Math.min(grant, queue.length);
  try {
    for (let i = 0; i < toSpawn; i++) {
      const item = queue[i];
      const a = ((Math.PI * 2 * i) / requested) + rng() * 0.5;
      const pos = { x: px + Math.cos(a) * dist, z: pz + Math.sin(a) * dist };
      const entitySpec = makeEnemySpawnSpec(item.enemyId, item.level, pos);
      if (!entitySpec) continue;
      entitySpec.data = entitySpec.data || {};
      entitySpec.data.ai = entitySpec.data.ai || {};
      entitySpec.data.ai.spawnContext = 'encounter';
      const spawned = helpers.spawnEntity(entitySpec);
      const id = spawnIdOf(spawned);
      if (id == null) continue;
      const bound = typeof budget.bindEntity === 'function' && !!budget.bindEntity(id, ownerId);
      if (!bound) {
        // Spawned but unbound: not admitted. The reserved slot stays unused and is
        // released in finally. The entity is left in the world; this module is not
        // the entity lifecycle owner and does not despawn it. Counted in rejected.
        continue;
      }
      spawnedIds.push(id);
      boundCount += 1;
    }
  } catch (err) {
    // A throw mid-loop must not starve later spawns. Drop this grant, including
    // slots already bound here. Spawned entities stay in the world but are not
    // admitted — this function is not the entity lifecycle owner.
    boundCount = 0;
    spawnedIds.length = 0;
    throw err;
  } finally {
    const unused = grant - boundCount;
    if (unused > 0 && typeof budget.releaseSome === 'function') {
      budget.releaseSome(ownerId, unused);
    }
  }

  return {
    requested,
    admitted: boundCount,
    spawnedIds,
    rejected: requested - boundCount,
  };
}

/** Apply a sandbox config to the just-started game, via real writers, in dependency-safe order. */
export function applySandboxSetup(ctx, config) {
  if (!ctx || !ctx.state || !ctx.state.player) return;
  const cfg = config || {};
  const launchRuleset = cfg.survivalSetup ? normalizeCrucibleRuleset(cfg.survivalRuleset) : null;
  const swarmArenaOnly = launchRuleset === SWARM_RULESET;

  // 1. Credits first (tech unlock + ship/module paths can charge credits).
  if (typeof cfg.credits === 'number') setCredits(ctx, cfg.credits);

  // 2. Tech (must precede grant/fit/ship so requiresTech gates pass; also grants RP unlock-all needs).
  if (cfg.unlockAllTech) unlockAllTech(ctx);

  // 3. Ship swap (after tech so the hull isn't gated; before modules so they land on the new hull).
  setShip(ctx, cfg.shipId);

  // 4. Modules into inventory.
  if (cfg.grantAllModules) grantAllModules(ctx);

  // 5. Auto-equip a primary weapon (after inventory is populated).
  if (cfg.autoEquipBestWeapon) autoEquipBestWeapon(ctx);

  // 5b. Named physical-play loadout. Ships remains the only fitting writer; incompatible items
  //     are granted to inventory rather than forced into an illegal slot.
  if (cfg.physicsLoadout) applyPhysicsLoadout(ctx, cfg.physicsLoadout);

  // 6. Reputation (independent of the above).
  if (cfg.maxReputation) maxReputation(ctx);

  // 7. Sector (materializes a fresh sector; do this before spawning enemies/drill so they land in
  //    the right place and aren't evicted by the sector swap).
  if (!swarmArenaOnly) enterSectorIfSet(ctx, cfg.sectorId);

  // 7b. Scenario staging uses world's public same-sector relocation seam. No raw physics pose
  //     mutation and no alternate travel/gameplay path.
  if (cfg.spawnAtZoneId && cfg.sectorId) {
    relocateToZone(ctx, cfg.sectorId, cfg.spawnAtZoneId, cfg.spawnAtZoneOffset);
  }

  // 7c. Combat Lab setup: hull/loadout through ships writers, then a budgeted enemy package.
  // Validate here, not only in the builder — requestSandboxGame stages an arbitrary config
  // and the game:started hook passes it straight through.
  if (cfg.combatLabSetup) {
    const lab = validateCombatLabSetup(cfg.combatLabSetup);
    if (!lab.ok || !lab.value) {
      if (ctx.bus && typeof ctx.bus.emit === 'function') {
        const detail = lab.issues && lab.issues[0] && lab.issues[0].message
          ? lab.issues[0].message
          : 'invalid setup';
        ctx.bus.emit('toast', {
          text: 'Combat Lab setup invalid: ' + detail,
          kind: 'error',
          ttl: 6,
        });
      }
    } else {
      const setup = lab.value;
      applyCombatLabSetup(ctx, setup);
      const arena = COMBAT_LAB_ARENAS.find((entry) => entry.id === setup.arenaId);
      const sectorId = cfg.sectorId || (arena && arena.sectorId);
      const spawnPos = (cfg.spawnPos && Number.isFinite(cfg.spawnPos.x) && Number.isFinite(cfg.spawnPos.z))
        ? cfg.spawnPos
        : (arena && arena.spawnPos);
      if (sectorId && spawnPos) {
        relocatePlayer(ctx, sectorId, spawnPos, `sandbox:combat-lab:${setup.arenaId}`);
      }
      const enemyPackage = COMBAT_LAB_ENEMY_PACKAGES.find((entry) => (
        entry.id === setup.enemyPackageId
      ));
      if (enemyPackage) {
        spawnBudgetedLabPackage(ctx, {
          id: enemyPackage.id,
          entries: enemyPackage.entries,
          maxConcurrent: enemyPackage.maxConcurrent,
          spawnDistance: enemyPackage.spawnDistance,
          seed: setup.seed,
        });
      }
      // LD-1: begin AFTER game:started / applied setup. Never write state.run; runSession is
      // the sole writer and accepts a begin only from phase inactive (a fresh New Game).
      if (ctx.bus && typeof ctx.bus.emit === 'function') {
        ctx.bus.emit('run:beginRequested', {
          kind: 'lab',
          ruleset: null,
          seed: setup.seed,
          arenaId: setup.arenaId,
        });
      }
    }
  }

  // 7d. Crucible / Survival: hull + loadout through ships writers, player into the arena, then
  // hand the run to runSession. Nothing is spawned here — survivalWave materializes every wave
  // from the pure plan, so the first thing the player meets is wave 1, not a stray lab package.
  if (cfg.survivalSetup) {
    const survival = validateCombatLabSetup(cfg.survivalSetup);
    if (!survival.ok || !survival.value) {
      if (ctx.bus && typeof ctx.bus.emit === 'function') {
        const detail = survival.issues && survival.issues[0] && survival.issues[0].message
          ? survival.issues[0].message
          : 'invalid setup';
        ctx.bus.emit('toast', { text: 'Swarm setup invalid: ' + detail, kind: 'error', ttl: 6 });
      }
    } else {
      const setup = survival.value;
      // Order matters, and each step is load-bearing:
      //
      // 1. The run's arsenal is POSSIBILITY, not campaign research (§12.2: meta progression
      //    unlocks possibility, never permanent stats). Without this, moduleFitBlocker's research
      //    gate silently refuses every tier-2+ weapon: a fresh game fits NONE of the Physics
      //    Toolkit, and the draft pool would collapse to two tier-1 guns. Walking the real tech
      //    tree through ships.unlockTech is credit-neutral by construction. It runs BEFORE the run
      //    begins so no campaign-economy traffic happens inside a live run.
      unlockAllTech(ctx, { silent: true });
      // 2. Begin the run NEXT, before anything that can trigger an autosave. save's autosave
      //    listens to sector:enter, which the arena relocation below emits — and a campaign
      //    autosave is only suppressed once state.run is a live survival run. Beginning here is
      //    what stops an arena position and a run loadout from landing in the Adventure slot.
      //    runSession accepts a begin only from phase inactive, i.e. only off a real New Game.
      if (ctx.bus && typeof ctx.bus.emit === 'function') {
        // The queue is local to the simulation. survivalRun consumes it synchronously on run:started.
        if (cfg.swarmResume) {
          clearQueuedChallenge(); // The checkpoint owns its saved mutators.
        } else if (cfg.challengeMutators?.length || cfg.dailyDateKey || cfg.weeklyMutatorId) {
          queueSurvivalChallenge({
            seed: setup.seed,
            ruleset: cfg.challengeRuleset || launchRuleset,
            mutators: cfg.challengeMutators || [],
            dailyDateKey: cfg.dailyDateKey,
            weeklyMutatorId: cfg.weeklyMutatorId,
            ghostHash: cfg.ghostHash,
            practice: cfg.practice === true,
          });
        } else {
          clearQueuedChallenge();
          if (cfg.ghostHash != null) queueGhostPlayback(cfg.ghostHash);
          if (cfg.practice === true) queuePracticeRun();
        }
        ctx.bus.emit('run:beginRequested', {
          kind: 'survival',
          ruleset: launchRuleset,
          saucerFlight: cfg.saucerFlight === true,
          hullId: setup.hullId,
          newPilot: launchRuleset === SWARM_RULESET ? cfg.newPilot : undefined,
          upgrades: launchRuleset === SWARM_RULESET ? cfg.swarmUpgrades : undefined,
          pastedCode: cfg.pastedCode === true,
          // The queued rules reach the run only after it has begun, so the level's own check gets them here.
          ...(cfg.foundryStages ? { foundryStages: cfg.foundryStages, challengeMutators: cfg.challengeMutators } : {}),
          seed: setup.seed,
          arenaId: setup.arenaId,
          openingLesson: cfg.openingLesson === true,
          practice: cfg.practice === true,
          dailyDateKey: cfg.dailyDateKey,
          weeklyMutatorId: cfg.weeklyMutatorId,
          ghostHash: cfg.ghostHash,
          zeroScrapOpening: cfg.zeroScrapOpening === true && setup.wave === 1,
          swarmStake: launchRuleset === SWARM_RULESET && typeof cfg.swarmStake === 'string'
            ? cfg.swarmStake
            : undefined,
          threats: launchRuleset === SWARM_RULESET && Array.isArray(cfg.swarmThreats)
            ? cfg.swarmThreats
            : undefined,
          swarmTerms: launchRuleset === SWARM_RULESET ? cfg.swarmTerms : undefined,
          luckSeed: launchRuleset === SWARM_RULESET ? cfg.luckSeed : undefined,
          // SWARM-04: a checkpoint start enters mid-ladder. The schema-validated wave is the
          // ladder's bought entry point — anything ≤1 is an ordinary opening, so the field
          // only travels when a checkpoint is actually picked.
          startWave: launchRuleset === SWARM_RULESET && Number.isInteger(setup.wave) && setup.wave > 1
            ? setup.wave
            : undefined,
          // SAVE-AND-SOAK-1 Part B: the interrupted run's round-start record — begin() restores
          // wallet, build, mutators, pilot and the wave boundary from it. Absent stays absent.
          resume: launchRuleset === SWARM_RULESET && cfg.swarmResume && typeof cfg.swarmResume === 'object'
            ? cfg.swarmResume
            : undefined,
        });
        // The purse is the difficulty you bought at the door: it lands in the run wallet
        // through the wallet's own award seam, only
        // if the begin landed. begin() is synchronous, so the accepted run is already visible:
        // kind survival at phase loadout with this seed. A refused begin (a live run in the way)
        // must not credit a foreign wallet. A resume launch carries its wallet inside the
        // record — a stake or checkpoint purse on top would pay the same purse twice.
        if (!cfg.saucerFlight && launchRuleset === SWARM_RULESET && !(cfg.swarmResume && typeof cfg.swarmResume === 'object')) {
          const run = ctx.state && ctx.state.run;
          // SWARM-06: Thin Purse takes its factor off the stake purse before the floor ever
          // sees it — the wager's own blurb ("the stake purse halves") is the contract.
          const purse = Math.round(
            swarmStakeFor(cfg.swarmStake).purse * swarmThreatPurseMult(cfg.swarmThreats));
          if (purse > 0 && run && !run.telemetry?.zeroScrapOpening && run.kind === 'survival' && run.phase === 'loadout'
            && run.seed === (setup.seed >>> 0)) {
            ctx.bus.emit('run:awardRequested', {
              credits: purse,
              reason: 'swarm:stake:' + normalizeSwarmStake(cfg.swarmStake),
            });
          }
          // SWARM-04: the checkpoint's purse, "sized to a typical run's purse at that point"
          // (§6.2). The floor sells the build — a bought Round 11
          // with a Round-1 wallet would be a restart in disguise. Same award seam as the stake.
          const startWave = Number.isInteger(setup.wave) ? setup.wave : 1;
          const checkpointPurse = startWave > 1
            ? swarmCheckpointPurseFor(swarmZoneIndexFor(startWave))
            : 0;
          const runAfterStake = ctx.state && ctx.state.run;
          if (checkpointPurse > 0 && runAfterStake && runAfterStake.kind === 'survival'
            && runAfterStake.phase === 'loadout' && runAfterStake.seed === (setup.seed >>> 0)) {
            ctx.bus.emit('run:awardRequested', {
              credits: checkpointPurse,
              reason: `swarm:checkpoint:w${startWave}`,
            });
          }
        }
      }
      // 3. Hull and fittings through the ships writers.
      // Bare codes, checkpoints and older retries take the hull's first compatible gun.
      // The Saucer's integral weapons need no fitted module.
      const bare = swarmArenaOnly && setup.hullId !== 'ship_saucer' && !setup.loadout.length;
      const starter = bare || (swarmArenaOnly && cfg.zeroScrapOpening && !cfg.swarmResume)
        ? swarmOpeningGuns(setup.hullId).find(gun => bare || setup.loadout.some(row =>
          row.defId === gun.defId && row.slotIndex === gun.slotIndex)) : null;
      if (bare && !starter) return { ok: false, reason: 'crucible-loadout-incomplete' };
      const kit = bare ? { ...setup, loadout: [{ slotIndex: starter.slotIndex, defId: starter.defId }] } : setup;
      const fitted = applyCombatLabSetup(ctx, kit);
      if (!fitted.hullApplied || fitted.notFitted.length) {
        return { ok: false, reason: 'crucible-loadout-incomplete', ...fitted };
      }
      if (cfg.swarmResume) restoreSwarmHangar(ctx, cfg.swarmResume.ship);
      // The free gun stays unsellable even when moved to spares.
      if (starter && !cfg.swarmResume) {
        const { slotIndex, defId, offerId } = starter;
        const player = ctx.state.player;
        const instanceId = player.ownedShips[player.activeShipIndex].fittedInstances?.[slotIndex]?.instanceId;
        ctx.bus.emit('run:modifierRecordRequested', {
          record: { kind: 'catalog', offerId, defId, slotIndex, replaced: null, wave: setup.wave,
            startingEquipment: true, instanceId },
          wave: ctx.state.run.wave,
        });
      }
      // 4. Player into the arena, using the picked sector only for its backdrop and coordinates.
      const arena = COMBAT_LAB_ARENAS.find((entry) => entry.id === setup.arenaId);
      const sectorId = cfg.sectorId || (arena && arena.sectorId);
      // Fail closed only when a world system is installed and refuses the arena entry.
      // Door tests that drive the run systems without a world system still launch.
      const worldSys = sys(ctx, 'world');
      if (swarmArenaOnly && worldSys
        && !worldSys.enterSector?.(sectorId, { arenaOnly: true, noTeleport: true })) {
        return { ok: false, reason: 'swarm-arena-entry-unavailable' };
      }
      const spawnPos = (cfg.spawnPos && Number.isFinite(cfg.spawnPos.x) && Number.isFinite(cfg.spawnPos.z))
        ? cfg.spawnPos
        : (arena && arena.spawnPos);
      if (sectorId && spawnPos) {
        relocatePlayer(ctx, sectorId, spawnPos, `crucible:survival:${setup.arenaId}`);
      }
      // 5. The loadout IS ready. Without this receipt survivalRun sits in `loadout` forever and
      //    no wave ever plans.
      if (ctx.bus && typeof ctx.bus.emit === 'function') {
        ctx.bus.emit('run:loadoutReady', { source: 'crucible:launch', arenaId: setup.arenaId });
        ctx.bus.emit('run:openingPrepareRequested', { source: 'crucible:launch' });
      }
      return { ok: true, fitted: fitted.fitted };
    }
  }

  // 8. Enemies (placed relative to the player in the now-current sector).
  if (cfg.spawnEnemies) spawnEnemies(ctx, cfg.spawnEnemies);

  // 8b. Recovery scenarios compose existing systems inside the camera-scale test pocket.
  if (cfg.physicsSwarm) setupPhysicsSwarm(ctx, cfg.physicsSwarm);
  if (cfg.planetSlingCourse) setupPlanetSlingCourse(ctx, cfg.planetSlingCourse);
  if (cfg.crimeInterception) setupCrimeInterception(ctx, cfg.crimeInterception);
  if (cfg.targetDrones) spawnTargetDrones(ctx, cfg.targetDrones);

  // 9. Drill (spawns asteroid + begins + opens screen). Last so it isn't disrupted by sector swap.
  if (cfg.drillOnStart) startDrill(ctx);

  // 10. Massline Range (equip head + spawn target + pre-attach tether). After sector swap so the
  //     target lands in the right place; after module grant so the head is in inventory.
  if (cfg.masslineRange) setupMasslineRange(ctx, cfg.masslineRange);

  // 11. Camera selection is presentation-owned and snaps only after any authored relocation.
  if (cfg.cameraCandidate) applyCameraCandidate(ctx, cfg.cameraCandidate);

  if (cfg.survivalSetup) return;
  const scenario = SCENARIO_PRESETS.find((item) => item.id === cfg.scenarioId);
  ctx.bus.emit('toast', {
    text: scenario ? `Sandbox: ${scenario.title} ready` : 'Sandbox ready',
    kind: 'success',
    ttl: 2,
  });
}

// --------------------------------------------------------------------------------------------
// Live (in-flight) actions — used by the fine-tune panel's "do it now" buttons, which mutate a
// running game directly rather than relaunching. Each is a thin wrapper over the writers above so
// the single-writer contract still holds.

/** Give a specific weapon/module and equip it if a slot is free. For the per-item picker. */
export function giveAndEquipItem(ctx, defId) {
  const ok = grantAndEquip(ctx, defId);
  const def = FITTING_BY_ID.get(defId);
  toast(ctx, ok
    ? 'Equipped ' + ((def && def.name) || defId)
    : 'Granted ' + ((def && def.name) || defId) + ' to inventory (no free slot)');
}

/** Spawn a specific enemy type near the player. For the per-enemy picker. */
export function spawnEnemyNow(ctx, enemyTypeId, count = 1) {
  spawnEnemies(ctx, [{ type: enemyTypeId, count, distance: 400 }]);
  toast(ctx, 'Spawned ' + count + ' × ' + enemyTypeId);
}

/** Spawn inert target drones near the player for weapon/massline practice. */
export function spawnTargetsNow(ctx, count = 3, opts = {}) {
  const spawned = spawnTargetDrones(ctx, { count, distance: 350, budgetOwner: opts.budgetOwner || null });
  toast(ctx, 'Spawned ' + spawned.length + ' target drone' + (spawned.length === 1 ? '' : 's'));
  return spawned;
}

function toast(ctx, text) {
  if (ctx && ctx.bus) ctx.bus.emit('toast', { text, kind: 'info', ttl: 2 });
}
