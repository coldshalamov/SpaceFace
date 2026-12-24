// createGameState() — the single flat state tree (ARCHITECTURE §3). Every field has one
// owning system. Systems populate their own subtrees in init()/newGame(); here we provide
// safe empty defaults so any system can read any field at boot without hitting `undefined`.
import { EntityRoster } from './entity.js';
import { mulberry32 } from './rng.js';
import { createEntityTransforms } from './transformTable.js';
import { CURRENT_VERSION } from '../data/saveVersion.js';
import { AI_CONTRACT_VERSION } from '../ai/contracts.js';
import { createRunState } from './runState.js';
import { defaultSettings } from './defaultSettings.js';
import { OVERHEAD_TILT_DEG } from '../data/cameraFraming.js';

// The player record a New Game starts from. Exported so a save restore can lay a snapshot over the
// SAME defaults instead of over whatever the run being left had accumulated.
export function defaultPlayer() {
  return {
    credits: 0, debt: 0, bounty: 0,
    // WANTED heat (V2 §20b / cut-list #15): 0..1 scalar that rises with piracy/contraband/unprovoked
    // attacks and decays slowly over clean time. Drives bounty-hunter spawn pressure + the lawful
    // "playerWanted" AI flag so patrol_lawman enemies actually hunt a criminal player. Decoupled
    // from per-faction aggro so "the law is after me" is one legible number, not eight.
    heat: 0,
    heatZone: { active: false, center: { x: 0, z: 0 }, radius: 0, level: 0, outsideS: 0, clearAfterS: 0, sectorId: null },
    ownedShips: [], activeShipIndex: 0,
    moduleInventory: [], researchedNodes: [],
    // Pinned shipyard or Rig purchase target: { kind: 'module' | 'ship', id } | null.
    // Owned exclusively by systems/ships.js; older saves load over this default as null.
    shopGoal: null,
    droneTierCap: 1,
    efficiencyMods: { miningYieldMult: 1, shieldRegenMult: 1, energyRegenMult: 1, cargoCapMult: 1, tradeFeeMult: 1 },
    researchPoints: 0,
    salvageRights: 0,
    // CARGO-BUILD-1: the hold is a slot bag — slots[] is the record, items the derived mirror.
    // capVolume matches the starter hull's derived cargoCap (NEW_GAME.cargoCapacity=250); it stays
    // as the mass/volume readout floor until ships.js writes the real derived stats.
    cargo: { slots: [], slotCount: 12, items: {}, usedVolume: 0, usedMass: 0, capVolume: 250, capMass: 60 },
    targetId: null,
    // The scanner's hail mirror (scanner.js _contactHail setter): an entity id while a
    // hail is live, else null. Declared here so the fresh record, New Game replacement
    // and the save-restore rebuild all carry the key at null — never saved, never hashed.
    hailTargetId: null,
    fireGroups: { 1: [], 2: [] },
    boostActive: false,
    insurance: { rate: 0.6, deductibleCr: 500, insuredModules: false, lastStationId: null },
    magnetRange: 250,
    miningBeam: { tierId: 'beam_mk1', range: 220, dps: 18, directToCargo: true },
    // The beam's locked rock — written by mining.js _setLockTargetId on THIS record (never
    // the player entity's .data); the classify latch reads it here (D173).
    miningTargetId: null,
    stats: { lifetimeProfit: 0, tradesCount: 0, biggestSingleProfit: 0, smuggledValue: 0, kills: 0, missionsDone: 0, totalPassiveEarnedLifetime: 0, creditsEarned: 0 },
    // Contextual first-time hints (onboarding.js). Each flag starts false and flips to true once
    // the hint has been shown; persisted across saves so returning players aren't re-taught.
    hints: { firstFlight: false, firstCombat: false, firstShieldDrop: false, firstStation: false, firstGate: false, firstCargoFull: false },
    // PQ-011 anchor Mass Seed: the deploy cooldown (simTime seconds). Persisted so save/Continue
    // cannot launder it; the seed ENTITY itself is temporary and never serializes (normalize-away
    // policy in src/systems/massSeed.js). Old saves merge over this default (0 = ready).
    massSeed: { cooldownUntil: 0 },
    // The living pointer: a New Game starts with a plain dot (systems/pointerBond.js wakes it).
    pointerBond: { awake: false },
    // Strange cargo: where each odd thing the pilot has moved is now (systems/strangeCargo.js).
    strange: { rows: {}, told: {}, held: null, lit: null, deafUntil: 0, bodies: [] },
  };
}

function defaultAutomation() {
  return {
    drones: [], traders: [], outposts: [], fleet: [],
    fleetCap: 0,
    balance: { activeRefByTier: [250, 600, 1400, 3200, 7000], passiveCapFrac: 0.45, overflowEff: 0.25, offlineEff: 0.6, offlineCapSec: 14400, distressGraceSec: 120 },
    accumulators: { creditBuffer: 0, upkeepDebt: 0 },
    meta: { lastTickTime: 0, totalPassiveEarnedLifetime: 0, lostAssetsLog: [], rngSeed: 0 },
  };
}

/**
 * The title chunk built the state first. Keep its ui, render and settings objects (the screen stack,
 * the loading presenter and the title's applied profile hold them) and fill in everything the game
 * adds around them.
 */
export function adoptTitleState(title, fresh) {
  const fillMissing = (into, from) => {
    for (const key of Object.keys(from)) {
      if (!(key in into)) { into[key] = from[key]; continue; }
      const a = into[key];
      const b = from[key];
      if (a && b && typeof a === 'object' && typeof b === 'object' && !Array.isArray(a) && Object.getPrototypeOf(a) === Object.prototype) fillMissing(a, b);
    }
  };
  for (const key of Object.keys(fresh)) {
    if (key === 'ui' || key === 'render' || key === 'settings') fillMissing(title[key], fresh[key]);
    else title[key] = fresh[key];
  }
  return title;
}

export function createGameState(seed, transforms = createEntityTransforms()) {
  seed = (seed >>> 0) || 1;
  return {
    meta: { version: CURRENT_VERSION, seed, playtimeS: 0, createdAt: '', lastSavedAt: '' },
    settings: defaultSettings(),
    mode: 'menu',          // 'menu' | 'flight' | 'paused'
    timeScale: 1,          // transient derived scalar; only core/timeEffects.js mutates after init

    // --- core sim runtime ---
    entities: new EntityRoster(),
    transforms,
    entityList: [],
    // Built by core init for full stepping states (ready on an empty list, reconciled once from
    // a hydrated list); presentation-only states keep it null and read entityList directly.
    entityIndex: null,
    nextEntityId: 1,
    freeIds: [],
    playerId: 0,
    accumulator: 0,
    simTime: 0,
    tick: 0,
    days: 0,
    rng: mulberry32(seed),
    input: { moveX: 0, moveZ: 0, turnIntent: 0, boost: false, brake: false, fire: false, fireGroup: null, autoFire: false, deployCountermeasure: false, aimWorld: { x: 0, z: 0 }, aimAngle: 0, mouseNdc: { x: 0, y: 0 }, pointerScreen: { x: 0, y: 0, active: false }, autoTargetVector: { active: false, screenX: 0, screenY: 0, worldX: 0, worldZ: 0, magnitude: 0 } },
    flight: { mode: 'manual', previousMode: 'manual', modeReason: 'boot', modeChangedTick: 0 },
    camera: { obj: null, tilt: OVERHEAD_TILT_DEG, zoom: 144, trauma: 0, shakeOffset: null, focus: null, lerp: 6.0, lookAhead: null },
    bounds: { radius: 2600, hardRadius: 3000, center: { x: 0, z: 0 } },

    // --- meta records ---
    player: defaultPlayer(),

    // --- run envelope (PQ-133 §27.1: orthogonal to state.mode) ---
    run: createRunState(),

    // --- subsystem trees (owners populate) ---
    combat: { beams: [], threatTables: new Map() },
    economy: { markets: {}, econEvents: [], econClock: { accumulator: 0, lastTickT: 0, ticksElapsed: 0 }, marketIntel: {} },
    factions: {},
    conflicts: {},
    missions: { boards: {}, active: [], completedLog: [], receipts: [], nextId: 1, config: null },
    careers: { origins: {} },
    scenario: {
      schemaVersion: 1,
      active: null,
      facts: {},
      actorBindings: {},
      unresolvedActorIds: [],
      enteredBeatIds: [],
    },
    // story: beatIndex/branch/flags/chainProgress are owned by missions.js; the narrative overlay
    // fields (phase/seenComms/ambientQueue/graffiti/endgame) are owned by story.js. Both systems
    // co-own state.story; safe empty defaults here so either can read at boot (§3).
    story: { beatIndex: 0, branch: null, flags: {}, chainProgress: 0,
             phase: 1, seenComms: {}, ambientQueue: [], ambientTimerS: 0, graffitiShown: {},
             endgameChoice: null, endgameOffered: false, endgameDeclined: [], persistentCargo: [] },
    crafting: { queues: {} },
    aiEncounter: { schemaVersion: AI_CONTRACT_VERSION, nextSeq: 1, commands: [] },
    world: {
      sectors: {}, currentSectorId: null,
      activeSector: { stations: [], fields: [], hazards: [], pois: [], gates: [] },
      discovery: {}, scanPings: {}, frontierRumors: { schemaVersion: 1, byId: {}, receipts: [] },
      entryPoint: { x: 0, z: 0, heading: 0 },
      coordinateSchema: 'global_v1', frameOrigin: { x: 0, z: 0 }, frameOriginSeq: 0,
      // Residency arrivals slice across ticks (1 neighbor materialization per world tick —
      // ARRIVAL_RESIDENCY_BUDGET) instead of landing inside one step. The presentation lane
      // always set this on its own state; the worker lane's sim state never received it, so
      // every worker-lane enter materialized the whole plan inline — the multi-hundred-ms
      // single step behind the freeze family (owner bug 2026-11-21).
      sliceArrival: true,
    },
    jump: { state: 'IDLE', targetSectorId: null, via: null, chargeT: 0, chargeNeeded: 0, cooldownT: 0 },
    fuel: { current: 100, max: 100 },
    nav: { route: null, autoTravel: false, waypoint: null, autopilot: { active: false, target: null, targetEntityId: null, label: '', arrivalRadius: 36, status: 'idle' } },
    automation: defaultAutomation(),
    // Offscreen statistical simulation (ADR-0002 / V2 §33). Owned solely by systems/sectorSim.js.
    // `sectors[id] = { drift:{security,enemyDensity}|null, lastEnterSimT, lastDay }` is the per-sector
    // drift overlay + away-clock; `meta` carries the seeded-RNG continuation seed + offline baseline.
    sectorSim: { sectors: {}, meta: { rngSeed: 0, lastTickSimT: 0, lastWallT: 0, lossLog: [] } },
    // PQ-014/SF-15/W06 - live NPC job runtime. Owned SOLELY by systems/npcJobsRuntime.js, which
    // drives the pure src/systems/npcJobs.js kernel. `byId[jobId] = { job, kind, sectorId,
    // worldRecordId, entityId, lastAdvanceSimT }`: the kernel record plus the runtime-only sidecar
    // meta the kernel does not carry (restoreJob reconstructs only kernel fields). Empty bag = no
    // live jobs; the whole feature is a strict no-op when no producer has assigned one.
    npcJobs: { byId: {} },
    interventions: [],
    interventionMeta: { rngSeed: 0 },
    drill: null,
    claims: { bodies: [] },
    traffic: { freighters: [] },
    ui: {
      // Dock session fields are declared here so run resets that Object.assign(fresh.ui) clear
      // them like `docked` — a quit-while-docked New Game must not leak the last berth's id or
      // range latch into the fresh run (capitalBossRuntime reads dockedStationId!=null as docked).
      screenStack: [], docked: false, dockedStationId: null, dockInRange: false, dockInRangeStationId: null,
      activeStationTab: 'market', radarRange: 4000, toasts: [], alerts: [],
      trackedMissionId: null,
      // One-shot map-authority open payload (mapAuthority.js → galaxyMap.onShow). Not gameplay-critical;
      // cleared on consume. Defaults null so saves without the field hydrate cleanly.
      mapOpenIntent: null,
    },

    // --- static catalogs (filled from src/data/* at boot; NOT serialized) ---
    content: {},

    // --- transient runtime (NEVER serialized) ---
    render: {}, vfx: {}, audioRuntime: {}, perfRuntime: null,
    save: {
      lastAutosaveAt: 0, dirty: false, currentSlot: null,
      // SF-281 — durable receipt of the last slot-write attempt. Toasts fade; this record
      // lets any surface tell pending / durable / failed persistence apart without
      // re-deriving it from transient events. Only real write outcomes land here — a
      // superseded autosave is a cancellation, never a failure, and load errors belong
      // to the save:error receipt instead.
      pendingWrite: null,
      lastWriteOk: null,
      lastWriteFailure: null,
      consecutiveWriteFailures: 0,
    },
  };
}
