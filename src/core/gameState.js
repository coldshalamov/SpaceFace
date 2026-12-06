// createGameState() — the single flat state tree (ARCHITECTURE §3). Every field has one
// owning system. Systems populate their own subtrees in init()/newGame(); here we provide
// safe empty defaults so any system can read any field at boot without hitting `undefined`.
import { mulberry32 } from './rng.js';
import { SpatialHash } from './spatialHash.js';
import { createEntityTransforms } from './transformTable.js';
import { CURRENT_VERSION } from '../data/saveVersion.js';
import { AI_CONTRACT_VERSION } from '../ai/contracts.js';
import { AUDIO_DEFAULT_MUTE_VERSION, AUTO_FRAME_CAP_VERSION, GAME_MOTION_DEFAULT_VERSION, SHADOWS_DEFAULT_VERSION, STUNT_MOMENTS_DEFAULT_VERSION } from './graphicsProfileBootstrap.js';
import { createRunState } from './runState.js';
import { DEFAULT_VIDEO_FRAME_CAP } from '../render/adaptiveQuality.js';
import { DEFAULT_WORLD_RESOLUTION } from '../render/worldResolution.js';

// Heavy-fight pace ships on and has an explicit player opt-out in Accessibility.
export const ADAPTIVE_PACE_DEFAULT = true;
export const ADAPTIVE_PACE_ACCESSIBILITY_KEY = 'slowMotionInHeavyFights';

function defaultSettings() {
  return {
    uiScale: 1,
    showDamageNumbers: true,
    // RC-GLASS 474: the glass preset (clean | hauler | fighter) — which instruments stay lit;
    // persisted with the rest of settings, so it survives reload.
    glassPreset: 'clean',
    audio: {
      master: 0.55,
      sfx: 0.7,
      music: 0.32,
      // PQ-158.00: the designed sample library is the default voice — new games start unmuted.
      // Stored profiles keep the player's own choice (graphicsProfileBootstrap owns that migration).
      muted: false,
      muteOnFocusLoss: false,
      mono: false,
      nightMode: false,
      // FB-100: the voice gate (barkDirector reads `audio.voice !== 0`) and the five channel
      // buses (audioSystem falls back to 0.7 when absent) are real keys now — same values as
      // the fallbacks they replace, so the shipped mix is unchanged.
      voice: 1,
      engine: 0.7,
      ambient: 0.7,
      combat: 0.7,
      ui: 0.7,
      comms: 0.7,
      defaultMuteVersion: AUDIO_DEFAULT_MUTE_VERSION,
    },
    // renderScale raised from 0.85 after a matched A/B on the 60fps target hardware
    // (Intel iGPU, ANGLE/D3D11, 1920x1080, 20s warmup so authored admission had settled): baseline
    // p95 16.80ms max 17.20ms vs full-res p95 16.80ms max 17.00ms. Identical — the frame is
    // vsync-locked with headroom at 44-108 draw calls, so 85% resolution was quality given away for
    // perf that was never needed. Evidence: .devshots/gfx/ab2-a-base.json vs ab2-b-quality.json.
    // shadows default OFF (2026-09-21 owner report): at the ~1 WU/texel the neighbourhood ortho
    // affords, sun shadow-maps read as crawling miscolored clumps, not depth. The pooled contact
    // shadow carries grounding; the toggle/Quality preset still live-applies the opt-in pass.
    // shadowsDefaultVersion stamps the migration policy (graphicsProfileBootstrap owns it).
    video: { resolution: DEFAULT_WORLD_RESOLUTION, renderScale: 1.0, bloom: true, bloomStrength: 0.40, bloomThreshold: 1.0, vsync: true, fov: 50, particleQuality: 'medium', engineTrails: true, pixelRatioCap: 2, motionReduce: false, shadows: false, shadowsDefaultVersion: SHADOWS_DEFAULT_VERSION, autoFrameCapVersion: AUTO_FRAME_CAP_VERSION, nocturne: true, nocturneShadows: false, nocturneAtmosphere: true, nocturneQuality: 'auto', energyMaterials: true, renderGraph: false, dynamicResolution: false, qualityMode: 'manual', chaseClose: false, qualityPreset: 'medium', frameCap: DEFAULT_VIDEO_FRAME_CAP, bloomLevels: 2, postFx: true, sharpen: false, screenShake: 100, brightness: 1, hudScale: 1, hudOpacity: 1, arcadeEffects: 'full' },
    // Capture is strictly opt-in: while this is off the flight-clip recorder never installs —
    // no captureStream, no MediaRecorder, no per-frame present hook in flight (the recorder
    // killed the renderer on machines without a power-efficient encoder). The logbook's
    // stills come from the sim-side pose tape instead.
    capture: { recordFlightClips: false },
    gameplay: {
      // 300s default: the worker-lane autosave captures in one synchronous task,
      // which stalls sim ticks for its full duration on mature saves. Until the
      // capture is sliced, a longer interval trades a staler recovery point for
      // materially fewer blocking pauses per session — the user-authorized
      // playability tradeoff. Still selectable Off/60/120/300 in Settings.
      autosaveIntervalS: 300,
      tutorialHints: true,
      // OVH-06a / R10: no floating damage numbers by default - damage is read on the hull. The
      // toggle (Settings -> Gameplay) stays for pilots who want them.
      damageNumbers: false,
      difficulty: 'standard',
      pauseOnFocusLoss: true,
      physicsBackend: 'rapier-dynamic',
      aiBackend: 'sg06-tactical',
      flightBackend: 'v3',
      // Explicit runtime profile (Phase 2). Never inferred from host environment.
      runtimeProfile: 'production',
      // R17 (2026-11-20): new profiles fly the scheme a stranger expects — the ship faces the cursor,
      // W/S thrust and brake, A/D strafe. Pilot (A/D turn) stays one Settings row away.
      controlScheme: 'helm-assist',
      controlSchemeV2: true,
      orbitAssistStrength: 'standard',
      // FB-001: the pursuit-slot chase assist, re-surfaced as an opt-in assisted-flight option.
      // Default off so the default route, its feel, and every golden stay exactly as shipped;
      // flightV3 gates on strict `=== true` for the same reason.
      pursuitSlotAssist: false,
      // VERB-17: auto-target aim correction. Full is the authored solution (the behaviour
      // everything shipped with); off is zero correction. Persisted like the orbit assist.
      targetAssistStrength: 'full',
      masslineReleaseAssist: 'snap',
      stuntMoments: 'flow',
      stuntMomentsDefaultVersion: STUNT_MOMENTS_DEFAULT_VERSION,
      gameSpeed: 1,
      // FB-019: three-state hit pips (shield ring / armor chevron / hull cross) at the impact
      // point. A control receipt independent of damage numbers — they stay on when numbers are
      // off; this key turns the pips themselves.
      hitPips: true,
    },
    controls: {
      bindings: null,       // null = use input.js DEFAULT_BINDINGS; populated on first rebind
      masslineBindingProfile: 'space-v1', // new profiles: Space primary + persistent F alias
      flightMode: 'assisted',
      // CONTROLLER-1: 'twinstick' is the shipping pad scheme — left stick is a world-frame
      // drive vector, right stick aims and steers the nose. 'drive' remains as the legacy
      // wheel-like opt-out (left stick = yaw + throttle); old saves normalize to it and the
      // one-shot pad-connect toast points those profiles at the default. schemeSuggested is
      // that toast's latch.
      // FB-004: curve/feel tuning. 'linear' + deadzoneRight = deadzone + sensitivity 1 reproduces
      // the shipped numbers exactly; 'expo' softens the center without losing the edges, and the
      // right stick's deadzone is its own axis so aim jitter never tunes out fly precision.
      gamepad: {
        enabled: true, deadzone: 0.12, invertY: false, scheme: 'twinstick', schemeSuggested: false,
        curve: 'linear', deadzoneRight: 0.12, sensitivityAim: 1, sensitivityFly: 1,
        // FB-002/B117: which face-button vocabulary prompts print — 'xb' A/B/X/Y, 'ds'
        // DualShock shapes, 'fh' Field Hardware circled letters. Speech and prompt chips
        // both read this one address.
        glyphSet: 'xb',
      },
      // FB-004: pointer aim gets the same tuning maturity — a sensitivity multiplier on the
      // normalized cursor axis and an invert for players who read screen-up as world-down.
      mouse: { sensitivity: 1, invertY: false },
    },
    // Accessibility (V2 §9/§12). motionReduce lives under video (feel/vfx read it there); uiScale is the
    // root field above. These are the net-new a11y fields driven by src/ui/accessibility.js.
    accessibility: {
      colorblindMode: 'none', highContrast: false, flashReduce: false, dyslexiaFont: false,
      // Full by default: the OS reduced-motion hint is an explicit opt-in (System), never a silent
      // one — Windows "Animation effects: off" is a desktop tweak, not a request to strip combat feel.
      motionPreference: 'full', motionAsked: false, motionPrompted: false, motionDefaultVersion: GAME_MOTION_DEFAULT_VERSION, captions: false, audioCues: true, captionSize: 'medium', captionBackground: true,
      slowMotionInHeavyFights: true,
      // FB-005: rumble is its own accessibility axis — 'off' | 'low' | 'full'. Reduce-motion is
      // vestibular and deliberately does NOT silence it; a calmer screen often wants more haptic
      // feedback, not less. Profile-scoped (never inside a save slot).
      haptics: 'full',
      // FB-113: per-verb set of hold verbs that toggle on press instead of requiring a sustained
      // hold — boost, brake, bulletTime, tether (Massline hold), reelIn, reelOut. Empty = off.
      holdToToggle: {},
    },
  };
}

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
    droneTierCap: 1,
    efficiencyMods: { miningYieldMult: 1, shieldRegenMult: 1, energyRegenMult: 1, cargoCapMult: 1, tradeFeeMult: 1 },
    researchPoints: 0,
    salvageRights: 0,
    // CARGO-BUILD-1: the hold is a slot bag — slots[] is the record, items the derived mirror.
    // capVolume matches the starter hull's derived cargoCap (NEW_GAME.cargoCapacity=250); it stays
    // as the mass/volume readout floor until ships.js writes the real derived stats.
    cargo: { slots: [], slotCount: 12, items: {}, usedVolume: 0, usedMass: 0, capVolume: 250, capMass: 60 },
    targetId: null,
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

export function createGameState(seed) {
  seed = (seed >>> 0) || 1;
  return {
    meta: { version: CURRENT_VERSION, seed, playtimeS: 0, createdAt: '', lastSavedAt: '' },
    settings: defaultSettings(),
    mode: 'menu',          // 'menu' | 'flight' | 'paused'
    timeScale: 1,          // transient derived scalar; only core/timeEffects.js mutates after init

    // --- core sim runtime ---
    entities: new Map(),
    transforms: createEntityTransforms(),
    entityList: [],
    nextEntityId: 1,
    freeIds: [],
    playerId: 0,
    spatialHash: new SpatialHash(64),
    accumulator: 0,
    simTime: 0,
    tick: 0,
    days: 0,
    rng: mulberry32(seed),
    input: { moveX: 0, moveZ: 0, turnIntent: 0, boost: false, brake: false, fire: false, fireGroup: null, autoFire: false, deployCountermeasure: false, aimWorld: { x: 0, z: 0 }, aimAngle: 0, mouseNdc: { x: 0, y: 0 }, pointerScreen: { x: 0, y: 0, active: false }, autoTargetVector: { active: false, screenX: 0, screenY: 0, worldX: 0, worldZ: 0, magnitude: 0 }, autoTargetPath: { active: false, drawing: false, cursorX: 0, cursorY: 0, pointIndex: 1, points: [] } },
    flight: { mode: 'manual', previousMode: 'manual', modeReason: 'boot', modeChangedTick: 0 },
    camera: { obj: null, tilt: 60, zoom: 144, trauma: 0, shakeOffset: null, focus: null, lerp: 6.0, lookAhead: null },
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
