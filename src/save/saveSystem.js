import { appendStoresToManifest } from '../systems/shipStores.js';
import { normalizeGearCollection } from '../systems/stationGear.js';
import { freeProjectileSlot, projectileStoreFor } from '../core/projectileFlight.js';
import { normalizeJunoRivalCreditedIds, normalizeJunoRivalLedger } from '../missions/junoRivalLedger.js';
import { normalizeChampionBountyLedger } from '../missions/championBountyLedger.js';
import { isDetachedCapitalPlate } from '../combat/capitalPlatePersistence.js';
import { AUTO_SLOTS, slotAddress, slotName } from './saveSlots.js';
import { createCampaignQueue } from './store/saveIoWorker.js';
import { cinderglassJobFlagsForSave } from '../features/cinderglassJob/physical.js';
import { normalizeSurveyMemory } from '../data/surveyCartography.js';
import { preMigrationSaveIssue, savedContentIssue } from './saveContentCheck.js';
import {
  adventureSaveIssue,
  buildSlotSummary,
  compareOccupiedSlotNewestFirst,
  isUnsafePlainKey,
  isSaveSlotId as isSaveSlotIdPure,
  selectLatestOccupiedSlot as selectLatestOccupiedSlotPure,
} from './saveSlotIdentity.js';
import { FMT, navString, normalizeMissionSavePayload, slotCardFromEnvelopeData } from './slotCard.js';
export { slotCardFromEnvelopeData, resolveSlotModeWord } from './slotCard.js';
export { runMigrations } from './migrations.js';
import { readOrchardSaveSection, orchardHistoryFitsTick } from '../data/anvilOrchard.js';
import { PLANET_SITE } from '../data/planets.js';
import { configureRacingCorridorSession } from '../world/racingCorridor.js';
// The simulation owns capture and restore. Adventure storage is exclusively SFS.
// Replay and import still use the versioned JSON envelope inside that file.
import { fnv1a } from './checksum.js';
import { restoredTacticalBindings } from './tacticalBindings.js';
import { normalizeShipjack } from '../shipjack/model.js';
import { DEFAULT_CONFIG as CHRONICLER_CONFIG, MAX_RETAINED_FACTS } from '../chronicler/schema.js';
import {
  PROVENANCE_CHAIN_CAP, PROVENANCE_NODE_CAP, PROVENANCE_OPEN_INCIDENT_CAP,
} from '../systems/provenanceLedger.js';
import { FENCES } from '../data/fences.js';
import { runMigrations, CURRENT_VERSION, migrateDrillSection } from './migrations.js';
import { createScreenMemory } from '../ui/screenMemory.js';
import { normalizeWatchlist } from './watchlist.js';
import { AI_CONTRACT_VERSION } from '../ai/contracts.js';
import { captureEntropy, restoreEntropy } from './sectionRegistry.js';
import { NEW_GAME } from '../data/newGameDefaults.js';
import { starterBuoySavedMass } from '../missions/starterWorkday.js';
import { restoreCombatState, restoreCombatStateSteps, resolveWorldJobCombatRef, hasPendingCeresWorkfleetAttachments,
  resumeCeresWorkfleetAttachments, cancelPendingCeresWorkfleetAttachments, restoreCinderTowAttachment,
  ceresWorkfleetEntityRef, ceresWorkfleetRefKey, resolveCeresWorkfleetEntityRef, ceresWorkfleetHostileAttachmentOwners, ceresWorkfleetIncomingSavedOwnerIds } from '../combat/persistence.js';
import { resolveCapitalBossRoleBinding } from '../missions/capitalBossSpawn.js';
import { isHostileToPlayer } from '../systems/scannerReadModel.js';
import { haulOwnBody } from '../combat/haulState.js';
import { pendingStuntBodyIds } from '../combat/stuntEvidence.js';
import { pendingProjectileBodyIds } from '../combat/stuntProjectileEvidence.js';
import { stationLifeSaveProjection } from '../systems/stationContactLoadBoundary.js';
import { isLaneInfrastructureBody } from '../systems/travelLanes.js';
import { fittingsFromDefaultModules, makeShipEntitySpec } from '../systems/ships.js';
import { createTimeEffects } from '../core/timeEffects.js';
import { laneCommandSink } from '../core/simLaneCommands.js';
import { beginFocusLossSaveWrite, endFocusLossSaveWrite } from '../core/focusLossHold.js';
import { stampIronmanLatch } from './ironmanChoice.js';
import { defaultPlayer } from '../core/gameState.js';
import {
  normalizeGlassPreset,
  normalizeRacingRigSetting,
  normalizeSteeringViewSetting,
  profileSettingsSnapshot as pickProfileSettings,
} from './profileSettings.js';
import { isSafeSlotThumbnail } from './slotCardFields.js';
import { clearEntityRuntime, worldLedgerHoldsId, scrubRestoredNumericFields } from '../core/entity.js';
import { entityIndexMarked } from '../core/entityIndexRead.js';
import { assignPilotSeat } from '../systems/shipControlTransfer.js';
import { resetEntityTransforms } from '../core/transformTable.js';
import { indexedWorldRecordEntity, registerEntityWorldRecordId } from '../world/livingWorldViews.js';
import { RESTORED_ROCK_LIFE_BASE } from '../core/runIdentity.js';
import { dropAsteroidFieldStableKeys } from '../world/asteroidField.js';
import { stableEntityKeyOf, legacyStableEntityKeyOf } from '../core/stableEntityIdentity.js';
import { createCatalogStationRestore, restoredCatalogStation, isRestoredCatalogStation, bindRestoredCatalogStation, stampCatalogWitness, hasCatalogWitness } from './catalogStationRestore.js';
import {
  buildNewGamePlusCandidate,
  buildNewGamePlusOverlay,
  completedEndingChoiceFromStory,
} from '../core/newGamePlus.js';
import { COORDINATE_SCHEMA, applyFrameOrigin, deriveFrameOrigin } from '../core/coordinates.js';
import { isCatchupPresentationSkip } from '../core/catchupPolicy.js';
import { shouldSkipFullTickSystems } from '../core/presentationFreeze.js';
import { DEFAULT_AUTOSAVE_INTERVAL_S } from '../core/defaultSettings.js';

import { ORBIT_ASSIST_STRENGTH } from '../core/flight/orbitAssist.js';
import { HOLD_TO_TOGGLE_ACTIONS } from '../systems/input.js';
import {
  SAVE_JOURNAL_EVENT,
  acknowledgeSaveSnapshotBoundary,
  captureSaveSnapshotBoundary,
  createSaveDirtyJournal,
  shouldSerializeDuringPresent,
} from './saveDirtyJournal.js';
import {
  MASSLINE_BINDING_PROFILE_LEGACY,
  MASSLINE_BINDING_PROFILE_SPACE,
  PROFILE_SETTINGS_KEY,
  mergeProfileSettings,
  migrateDefaultMutedAudioProfile,
  migrateDefaultShadowsProfile,
  migrateGameMotionDefault,
  migrateOneSetOfKeysProfile,
  migrateCaptureDefaultProfile,
  migrateDamageNumbersProfile,
  readProfileSettings,
} from '../core/graphicsProfileBootstrap.js';
import { POWER_VERBS, savedCodesForPower } from '../data/powerVerbBindings.js';
import {
  decodeSaveEnvelopeText,
  readSaveVersion,
  preflightSaveImport,
  importLimitFailure,
  SAVE_IMPORT_MAX_BYTES,
  SAVE_IMPORT_MAX_PERSISTENT_ENTITIES,
  saveImportByteLength,
  isGzippedSaveText,
} from './saveWorker.js';
import {
  ACHIEVEMENTS_STORAGE_KEY,
  parseAchievementBag,
  saveAchievementBag,
} from '../systems/achievements.js';
import {
  CRUCIBLE_META_STORAGE_KEY,
  loadCrucibleMeta,
  mergeCrucibleProfiles,
  parseCrucibleMeta,
  saveCrucibleMeta,
} from '../systems/survivalRecords.js';
import { playerProfile } from './store/playerProfile.js';
import STORAGE_KEYS from './storageKeys.json' with { type: 'json' };
import { saveProjection, prepareSaveSections, bindSectionRestore } from './registry.js';
import { registerBaseSaveSections, validSalvage, salvageCloneRoutePresent } from './sectionTable.js';
import { afterContinueShipbreakingYard } from '../features/shipbreakingYard/save.js';
import { wallNowMs as nowMs } from '../core/wallNow.js';
import { positive } from '../core/math.js';

const LS_PREFIX = STORAGE_KEYS.savePrefix;
const AUTOSAVE_SLOT = 'auto';
// Import limits are deliberately generous relative to current saves (which are normally well
// below 1 MiB) while bounding parser, migration, and restore work before any recursive operation.
// The byte ceiling matches the loopback store's request ceiling, and the entity ceiling leaves
// ample room for player-owned persistent actors without allowing a save to manufacture an
// unbounded live entity population during restore.
export { SAVE_IMPORT_MAX_BYTES, SAVE_IMPORT_MAX_PERSISTENT_ENTITIES };
export { SAVE_IMPORT_MAX_DEPTH, SAVE_IMPORT_MAX_NODES, SAVE_IMPORT_MAX_COLLECTION_ITEMS,
  SAVE_IMPORT_LIMITS } from './saveWorker.js';
// UTF-8 allowances per retained record, including its JSON keys and graph references.
// Reserve 1 MiB for the focused soak's non-memory state; this is not a cap on possessions
// or the physics snapshot. The independent import/write ceiling still covers the full save.
const SAVE_MEMORY_MAX_BYTES = Object.freeze({
  chronicler: (MAX_RETAINED_FACTS + CHRONICLER_CONFIG.maxPending) * 1024
    + CHRONICLER_CONFIG.maxSeen * 128 + CHRONICLER_CONFIG.maxProfiles * 1024
    + CHRONICLER_CONFIG.maxLegends * 1024,
  provenance: PROVENANCE_CHAIN_CAP * (PROVENANCE_NODE_CAP * 1024 + 512)
    + PROVENANCE_OPEN_INCIDENT_CAP * 256,
  fences: FENCES.length * 1024,
});
const SAVE_MEMORY_TEXT_ENCODER = new TextEncoder();
export const SAVE_MEMORY_SOAK_MAX_BYTES = 1024 * 1024
  + SAVE_MEMORY_MAX_BYTES.chronicler + SAVE_MEMORY_MAX_BYTES.provenance + SAVE_MEMORY_MAX_BYTES.fences;
// Restore-route persistent respawn batch: spawn order is unchanged; the window only bounds
// how much spawn work runs between presentation yields inside the chunked restore.
const RESTORE_PERSISTENT_SPAWN_BATCH = 16;
// Entities cleared per restore yield — a dispose-mesh fan-out sits behind each destroy emit.
const RESTORE_ENTITY_CLEAR_BATCH = 16;
const AUTOSAVE_DEBOUNCE_MS = 10000; // ≤1 autosave write per 10s (§4.5)
// Unload-home cadence: in calm flight a fresh snapshot lands through the ordinary autosave
// writer every 30 s of playtime, so closing the window or quitting loses at most ~30 s of calm
// progress (the interval autosave alone defaults to two minutes). Cadence is sim
// playtime, never wall time, so replays stay deterministic run to run.
const UNLOAD_HOME_PUSH_PLAYTIME_S = 30;
// Autosave policy (CX-145 "Saves"): every automatic autosave, forced ones included, waits for a
// calm second: no hostile within 1,000 world units, not mid-dock, not in a raid. A blocked job
// retries once per second (one scan per attempt, never per frame) with no cap, so it writes at the
// first calm second however long the fight lasts. Exit-to-menu and tab-close saves bypass this.
const AUTOSAVE_CALM_RADIUS_WU = 1000;
const AUTOSAVE_CALM_RETRY_MS = 1000;
const AUTOSAVE_PAYMENT_MIN_CR = 5000; // a payment or purchase of at least this many credits saves
const AUTOSAVE_TARGET_SLICE_MS = 8;
const AUTOSAVE_HARD_SLICE_MS = 12;
// Resume the next restore slice in a separate task after the arming one — a
// callback resolving inline lands the whole next generator leg inside the task
// that armed it (same class of seam compilePresentSlice's background post
// closes on the render side; cloned here because the save layer stays
// render-free). One mechanism owns the resume in every realm: the scheduler's
// background postTask where the realm has it (main and sim worker alike),
// else a zero timer. No competing timer is armed against it.
function postRestoreTask(callback) {
  let fired = false;
  const fire = () => {
    if (fired) return;
    fired = true;
    callback();
  };
  const sched = typeof globalThis.scheduler === 'object' && globalThis.scheduler
    ? globalThis.scheduler
    : null;
  const postTask = sched && typeof sched.postTask === 'function'
    ? sched.postTask.bind(sched)
    : null;
  if (!postTask) {
    setTimeout(fire, 0);
    return;
  }
  try {
    // A rejected post (aborted before it ran) falls back to the zero timer;
    // a callback that threw has already fired, so the fallback is a no-op.
    Promise.resolve(postTask(fire, { priority: 'background' }))
      .catch(() => setTimeout(fire, 0));
  } catch (_) {
    setTimeout(fire, 0);
  }
}
const SAVE_WORKER_TIMEOUT_MS = 4000;
// Match the desktop shell's quit deadline (electron/main.cjs). Never start
// another durability cycle after the shell has handed control back.
const EXIT_SAVE_DEADLINE_MS = 30_000;
const DEFAULT_FLIGHT_MODE = 'assisted';
const DEFAULT_PHYSICS_BACKEND = 'rapier-dynamic';
const DEFAULT_AI_BACKEND = 'sg06-tactical';
const DEFAULT_CONTROL_SCHEME = 'pilot'; // OWNER 12-11: keyboard flies, mouse aims; the pointer never steers
const DEFAULT_MASSLINE_RELEASE_ASSIST = 'snap';
const DEFAULT_ORBIT_ASSIST_STRENGTH = 'standard';
const DEFAULT_TARGET_ASSIST_STRENGTH = 'full';
const VALID_FLIGHT_MODES = new Set(['assisted', 'drift', 'newtonian']);
const VALID_CONTROL_SCHEMES = new Set(['pilot', 'classic']);
const VALID_MASSLINE_RELEASE_ASSISTS = new Set(['arm', 'snap', 'off']);
// The auto-target assist's domain lives in combat/autoTargetMode.js (TARGET_ASSIST_SCALES).
// Deliberately hand-written rather than imported: that module pulls in flightV3, and the save
// layer must not gain a flight import edge to read a four-value list. `test/verb-17-target-
// assist-strength.test.mjs` asserts the two agree, so drift reds a test instead of silently
// clamping a legal value. The fallback matches targetAssistScale's own fail-open to full, which
// is the safe direction: an unknown strength keeps the assist on rather than turning it off.
const VALID_TARGET_ASSIST_STRENGTHS = new Set(['full', 'standard', 'light', 'off']);
// DERIVED, not hand-written like the three above: this is a flight-kernel domain, and a
// hand-written copy silently clamps a legal value the day ORBIT_ASSIST_STRENGTH grows one.
// orbitAssist.js has no imports of its own, so reading its frozen table here costs nothing.
const VALID_ORBIT_ASSIST_STRENGTHS = new Set(Object.keys(ORBIT_ASSIST_STRENGTH));
const DEFAULT_START_SECTOR = NEW_GAME.startingSectorId || NEW_GAME.startSectorId || 'sector_helios_prime';
// 'activity' stays on the skip list for the GENERIC entity cloner: it is non-enumerable anyway,
// and plainEntity persists it through the explicit residency-stamp mirror below.
const TRANSIENT_ENTITY_SAVE_KEYS = new Set([
  'mesh',
  'view',
  'prevPos',
  'prevRot',
  'bank',
  'bankVel',
  'activity',
]);
// `boosting` is NOT transient: it is sim state (thrust engaged), and dropping it made a
// mid-boost save silently kill the burn on restore — the held input could neither continue
// nor re-edge, which is exactly the desync the 47a reload check reproduces. `noInterp`/`docked`
// stay transient (presentation latch / re-derived at dock arbitration).
const TRANSIENT_ENTITY_FLAGS = new Set(['noInterp', 'docked']);
const TRANSIENT_PLAYER_FLAGS = new Set(['invuln']);

export const save = {
  name: 'save',

  init(ctx) {
    this._cancelCeresAttachmentRestore();
    this._cancelCeresEntityReferenceRestore();
    this.state = ctx.state;
    this.bus = ctx.bus;
    this.helpers = ctx.helpers;
    this.registry = ctx.registry;
    this._ephemeralRacing = false;     // lifetime-owned, never serialized into a campaign
    this._temporaryCampaignState = null;
    this._erasedPlayer = null;
    this._loggedTemporarySave = false;
    this._retainTemporaryCampaignState();
    this._restoring = false;           // guards autosave re-entrancy during load / boot enterSector
    this._pendingRunTransition = null; // latest load/new-game request queued by restore event re-entry
    this._pendingRunTransitionSuperseded = null;
    this._newerWriteNotices = new Set();
    this._lastAutosaveAt = -Infinity;  // wall-clock ms of last successful autosave (first is eligible)
    this._lastAutosavePlaytime = 0;    // meta.playtimeS at last interval autosave
    this._failedAutosavePlaytimeS = null;
    this._lastUnloadHomePlaytimeS = null; // playtimeS anchor of the last unload-home push (null = unanchored)
    this._lastUnloadHomeAttemptPlaytimeS = null; // last due attempt, so the calm scan retries at most 1/s
    this._playerDead = false;          // set by player:death, cleared by player:respawn (autosave gate)
    this._autosavePending = null;      // accepted/coalesced job waiting beyond the current event stack
    this._autosaveInFlight = false;    // prevents forced triggers from starting concurrent writes
    this._autosaveGeneration = 0;      // invalidates stale worker/task completions
    this._runEpoch = 0;                // invalidates every stage when a new run starts
    this._activeAutosaveJob = null;    // terminal receipt owner before the transaction starts
    this._quitPreparation = null;
    this._activePacedSave = null;      // in-flight saveAsync job; a new paced write supersedes it
    this._saveClient = ctx.helpers?.saveClient ?? null;
    this._profile = ctx.helpers?.playerProfile ?? playerProfile();
    this._activeSaveRequests = new Set();
    this._saveWorkerRequestId = 0;
    this._restoreSequence = 0;         // unique transient freeze owner for overlapping visual gates
    this._loadPressSeq = 0;            // fences a failed restore tail against a newer load/new-game press
    this._restoreSessionPressSeq = null; // _loadPressSeq snapshot taken when this restore session opened
    this._loadPressSettled = 0;        // newest press that already settled failed (its receipt published)
    this._lastSupersededRollback = null; // {pressSeq, throughSequence} of the latest failure-tail rollback bump
    this._rollbackCaptureActive = false; // strict serializer mode for the pre-load rollback copy
    this._rollbackInProgress = false;  // prevents a failed rollback from recursively retrying itself
    this._campaignId = null;
    this._slotEpochs = new Map();
    this._directCampaignIo = this._saveClient ? null : createCampaignQueue();
    this._dirtyJournal = createSaveDirtyJournal();
    this._modulePages = new WeakMap();
    this._capturePins = new Set();
    this._openingAutosaveRequested = false;
    this._lastUnloadHomePlaytimeS = null;
    this._lastUnloadHomeAttemptPlaytimeS = null;
    this._saveStepOpen = false;
    this._stepWrites = null;

    const bus = this.bus;
    this._loadProfileSettings();
    // UI / input route F5/F9 and menu buttons through these (§4.4).
    // A run is ephemeral by contract, so F5 must not be able to write it over a campaign slot.
    // The pause brief used to instruct exactly that keypress, which made this the one advertised
    // route into campaign contamination.
    bus.on('game:save', (p) => {
      if (this._campaignSaveSuppressed()) {
        bus.emit('toast', {
          text: 'Temporary flight: campaign save slots are protected. Local circuit records are kept.',
          kind: 'info',
          ttl: 4,
        });
        return false;
      }
      // Worker lane: the forwarded game:save runs the sim realm's own save —
      // its bytes relay back and persist here. Serializing the mirror facade
      // on main would stall the frame and produce a dead-state envelope.
      if (laneCommandSink && laneCommandSink()) return false;
      return this.saveAsync((p && p.slot) || 'quick', {
        reason: 'manual',
        label: p && p.label,
        thumbnail: p && p.thumbnail,
      });
    });
    bus.on('game:load', (p) => {
      // A request is not a departure. Missing/corrupt saves and refused rollback captures
      // leave the active run playable. The validated restore boundary below owns its one
      // run:endRequested receipt, immediately before save:restoring clears the run.
      if (laneCommandSink && laneCommandSink()) return false;
      // The press is stamped here, when the player makes it. A deferred restore carries this
      // stamp, so a newer press made while it waits for its paint supersedes it.
      const pressSeq = this._noteLoadPress();
      const load = () => this.load(p?.slot || 'latest', { backup: p?.restoreBackup === true, savedAt: p?.savedAt, continued: p?.continued === true, pressSeq });
      const defer = this.helpers && this.helpers.deferLoadedGameRestore;
      if (typeof defer === 'function' && defer(load, p) === true) return;
      return load();
    });
    bus.on('settings:changed', (payload) => {
      if (!payload || payload.persist !== false) this._writeProfileSettings();
    });
    // Systems that own durable records can publish a small dirty fact without forcing a live
    // serializer into the render/presentation callback. The payload is copied at the eventual
    // boundary; the complete versioned envelope remains the compatibility path for now.
    bus.on('save:dirty', (payload) => {
      if (!payload || payload.kind == null) return;
      this.recordDirty(payload.kind, payload.payload);
    });
    // Death/respawn gate autosave (combat signals via events, not a state.player.dead field).
    bus.on('player:death', () => { this._playerDead = true; });
    bus.on('player:respawn', () => { this._playerDead = false; });
    const clearPlayerDeathGate = () => { this._playerDead = false; };
    bus.on('save:loaded', clearPlayerDeathGate);
    bus.on('game:started', clearPlayerDeathGate);
    // runSession clears its envelope before the Exit save listener runs. Keep the live
    // temporary state's protection independently of that envelope, including in the menu.
    bus.on('run:started', () => this._retainTemporaryCampaignState());
    // Registered during system init, before main installs its new-game bootstrap listener, so old
    // run work is invalidated synchronously at the route boundary.
    bus.on('game:new', (opts) => {
      this._noteLoadPress();
      // New Game owns the screen from its press: no failed load may hand a displaced mode back over it.
      this._restoreModeBeforeLoading = null;
      this._retainTemporaryCampaignState();
      this._ephemeralRacing = opts?.racingSession === true;
      this._retainTemporaryCampaignState();
      this._epochOpenedByNew = true;
      this._beginRunEpoch('game:new');
    });
    bus.on('game:newGame', (opts) => {
      const held = this._temporaryCampaignState;
      // The public request can be canceled before resetRunState runs. Only its post-reset
      // alias, with all campaign bags replaced, may release the discarded arcade state.
      if (held && this.state.player !== held.player && this.state.economy !== held.economy
        && this.state.world !== held.world) this._temporaryCampaignState = null;
      this._ephemeralRacing = opts?.racingSession === true;
      this._retainTemporaryCampaignState(opts?.crucibleLaunch === true);
      this._currentFile = null;
      this._campaignId = this._campaignSaveSuppressed() ? null : crypto.randomUUID();
      // Public New Game already opened the epoch on `game:new`. The live route now also emits
      // the legacy `game:newGame` alias so VFX/title listeners reset; a second bump would
      // orphan the autosave generation started by `game:new`.
      if (this._epochOpenedByNew) return;
      this._beginRunEpoch('game:newGame');
    });
    bus.on('game:started', () => {
      this._epochOpenedByNew = false;
    });
    bus.on('save:loaded', () => {
      this._erasedPlayer = null;
      this._epochOpenedByNew = false;
      this._ephemeralRacing = false;
    });
    bus.on('save:restoring', () => {
      configureRacingCorridorSession(this.state, false);
    });
    bus.on('race:launchFailed', () => {
      if (!this._ephemeralRacing || this.state?.mode !== 'menu') return;
      this._epochOpenedByNew = false;
      this._beginRunEpoch('race:launchFailed');
      // The menu still holds the discarded temporary entities. Keep F5/direct writes
      // suppressed until a real New Game or loaded campaign replaces those entities.
    });

    // Autosave triggers (§4.5): major progression milestones. Debounced ≤1/10s unless forced.
    bus.on('dock:docked', () => this.requestAutosave('dock'));
    bus.on('dock:undocked', () => this.requestAutosave('undock', { force: true }));
    bus.on('jump:arrive', () => this.requestAutosave('jump', { force: true }));
    bus.on('mission:completed', () => this.requestAutosave('mission'));
    bus.on('mission:failed', () => this.requestAutosave('mission'));
    bus.on('mission:expired', () => this.requestAutosave('mission'));
    // A payment or purchase of AUTOSAVE_PAYMENT_MIN_CR or more is a checkpoint; smaller trades are not.
    bus.on('economy:tradeCompleted', (p) => {
      if ((Number(p && p.total) || 0) >= AUTOSAVE_PAYMENT_MIN_CR) this.requestAutosave('payment');
    });
    bus.on('ship:purchased', (p) => {
      // The free Saucer is issued once per pilot, so the hull must reach the save with the claim.
      if (p?.free || (Number(p && p.price) || 0) >= AUTOSAVE_PAYMENT_MIN_CR) this.requestAutosave('payment');
    });
    bus.on('module:purchased', (p) => {
      if ((Number(p && p.price) || 0) >= AUTOSAVE_PAYMENT_MIN_CR) this.requestAutosave('payment');
    });
    bus.on('story:beatAdvanced', () => this.requestAutosave('story'));
    // First-autosave opening (Adventure only): the opening beat ends (tutorial finished) —
    // one autosave, once per run, through the ordinary writer so the existing calm gate holds
    // it until the room is quiet and the existing receipt says Progress saved. Quitting in the
    // first minutes then costs nothing. Swarm has no subscription here, on purpose: a survival
    // run is campaign-suppressed (PQ-133) and its pilot banking already persists through
    // survivalRecords' own crucible store (writeSwarmResume pilot points/nodes/banked at the
    // draft-open after a wave clear; saveCrucibleMeta unlocks on the record path).
    bus.on('tutorial:finished', () => this._requestOpeningAutosave());
    // HUD placement is a setting (the settings store writes it); it records its journal entry for
    // the next save but never triggers one by itself.
    bus.on('hud:layoutChanged', (payload) => {
      this.recordDirty(SAVE_JOURNAL_EVENT.PLAYER, {
        reason: 'hud_layout',
        key: payload && payload.key != null ? String(payload.key) : null,
      });
    });
    bus.on('player:respawn', () => this.requestAutosave('respawn', { force: true }));
    bus.on('game:exitToMenu', () => this.requestExitAutosave({ paced: true }));
  },

  slotEpoch(slot) {
    return this._slotEpochs?.get(slot) || 0;
  },

  // Capture before the first callback or wait. A later save to a different
  // slot doesn't supersede this one. A new run, restore or same-slot write does.
  _writeOwner(slot) {
    return { slot, slotEpoch: this.slotEpoch(slot), runEpoch: this._runEpoch,
      restoreSequence: this._restoreSequence };
  },

  _writeOwnerCurrent(owner) {
    return owner.runEpoch === this._runEpoch && owner.restoreSequence === this._restoreSequence
      && (owner.slotEpoch == null || owner.slotEpoch === this.slotEpoch(owner.slot));
  },

  bumpSlotEpoch(slot) {
    if (!this._slotEpochs) this._slotEpochs = new Map();
    const next = this.slotEpoch(slot) + 1;
    this._slotEpochs.set(slot, next);
    return next;
  },

  async drainProfileWrites() {
    return this._profile?.flush?.() ?? { ok: true };
  },

  prepareForQuit() {
    if (this._quitPreparation) return this._quitPreparation;
    const state = this.state;
    const campaign = state && (state.mode === 'flight' || state.mode === 'paused')
      && !this._campaignAutosaveSuppressed() && !this._restoring && !this._playerDead
      && !this._saveJumpInProgress();
    const time = campaign ? createTimeEffects(state) : null;
    // Hold the world at the last committed tick. IO callbacks may still add
    // dirty facts. They must either reach disk or keep the window open.
    const source = 'save:quit';
    time?.set(source, { scale: 0 });
    const preparation = this._drainQuit(campaign, state).finally(() => {
      time?.clear(source);
      if (this._quitPreparation === preparation) this._quitPreparation = null;
    });
    this._quitPreparation = preparation;
    return preparation;
  },

  async _drainQuit(campaign, state) {
    const deadline = nowMs() + EXIT_SAVE_DEADLINE_MS;
    const queued = this._stepWrites?.at(-1);
    const pending = queued?.promise ?? this._activePacedSave?.promise;
    let exit = campaign && (queued?.options.reason === 'exit_to_menu'
      ? queued.promise : this.requestExitAutosave({ paced: true }));
    const checkpoint = this.registry?.get?.('survivalRun')?.checkpointForQuit?.();
    if (pending && !(await pending)) return { ok: false, reason: 'pending-save-failed' };
    for (;;) {
      if (campaign) {
        if (!(await exit)) return { ok: false, reason: 'exit-save-failed' };
        // The writer already persisted every fact up to publication. A
        // completion listener posting a new fact must not feed itself forever.
        if (this.state !== state || this._dirtyJournal?.pending > 0) {
          return { ok: false, reason: 'changed-during-quit' };
        }
      }
      const profile = await this.drainProfileWrites();
      if (checkpoint === false && profile?.ok) return { ok: false, reason: 'pending-save-failed' };
      if (!campaign || !profile?.ok || !this._dirtyJournal?.pending) return profile;
      if (this.state !== state || nowMs() >= deadline) return { ok: false, reason: 'changed-during-quit' };
      exit = this.requestExitAutosave({ paced: true });
    }
  },

  // The lane drains commands before stepping. A save requested anywhere in that
  // interval belongs to the first committed tick, including a paused command-only turn.
  beginSaveStep() {
    this._saveStepOpen = true;
  },

  finishSaveStep() {
    this._saveStepOpen = false;
    const writes = this._stepWrites;
    this._stepWrites = null;
    if (writes) {
      // A manual slot and a same-turn quit share one projection, with separate receipts.
      const batch = {};
      for (const request of writes) {
        request.resolve(this._writeOwnerCurrent(request) && this.saveAsync(request.slot, request.options, batch));
      }
    }
    const pending = this._autosavePending;
    if (pending?.atStepEnd) {
      pending.atStepEnd = false;
      this._flushAutosave(pending);
    }
  },

  _cancelStepWrites() {
    if (this._stepWrites) for (const request of this._stepWrites) request.resolve(false);
    this._stepWrites = null;
  },

  quarantineAuthority() {
    this._saveStepOpen = false;
    this._cancelStepWrites();
    this._abortCaptures();
    this._runEpoch++;
    this._autosavePending = null;
  },

  // Interval autosave is the periodic job; playtime accrual is core's (§ core.preStep).
  update(dt, state) {
    const st = state || this.state;
    if (!st || this._restoring || st.mode !== 'flight') return;
    // Only the immediate trip from Pause to the title/desktop is suppressed.
    if (this._erasedPlayer) {
      this._erasedPlayer = null;
      this._lastAutosavePlaytime = st.meta?.playtimeS || 0;
      this._lastUnloadHomePlaytimeS = this._lastAutosavePlaytime;
    }
    if (isCatchupPresentationSkip(st) || shouldSerializeDuringPresent()) return;
    // A failed capture leaves the interval overdue. Don't recapture the whole world every
    // step, or let the unload-home timer do it instead. New checkpoint events bypass this.
    if (this._failedAutosavePlaytimeS != null) {
      const elapsed = st.meta?.playtimeS - this._failedAutosavePlaytimeS;
      if (elapsed >= 0 && elapsed < AUTOSAVE_DEBOUNCE_MS / 1000) return;
      this._failedAutosavePlaytimeS = null;
    }
    const intervalS = (st.settings?.gameplay && st.settings.gameplay.autosaveIntervalS) || 0;
    if (intervalS > 0 && st.meta && (st.meta.playtimeS - this._lastAutosavePlaytime) >= intervalS) {
      this.requestAutosave('interval');
    }
    // The unload-home push is a periodic write like the interval autosave, so the player's
    // Off setting (interval 0) disables it too; the unload-time exit save is separate.
    if (intervalS > 0) this._maybePushUnloadHome(st);
  },

  /**
   * Unload-home push (fh2 …37): a calm-flight snapshot through the ordinary autosave writer
   * every UNLOAD_HOME_PUSH_PLAYTIME_S of playtime since the last successful autosave write of
   * any kind. The writer commits it early because a page unload may interrupt an exit save.
   * The calm gate is checked here before queueing and again in `_flushAutosave`, so a push
   * never starts mid-fight. Returns true when a job was accepted.
   */
  _maybePushUnloadHome(st) {
    const playtimeS = st && st.meta && st.meta.playtimeS;
    if (!Number.isFinite(playtimeS)) return false;
    if (this._lastUnloadHomePlaytimeS == null || playtimeS < this._lastUnloadHomePlaytimeS) {
      // Re-anchor (first flight, or a load rewound playtime): the attempt stamp belongs to the
      // old timeline — keeping it would reject every push until playtime climbs back past it.
      this._lastUnloadHomePlaytimeS = playtimeS;
      this._lastUnloadHomeAttemptPlaytimeS = null;
      return false;
    }
    const lastWriteS = Math.max(this._lastAutosavePlaytime || 0, this._lastUnloadHomePlaytimeS);
    if (playtimeS - lastWriteS < UNLOAD_HOME_PUSH_PLAYTIME_S) return false;
    // Due: retry at most once per second of playtime, so a long fight does not pay a calm
    // scan per tick. The accepted job's own flush re-checks the gate before writing.
    if (this._lastUnloadHomeAttemptPlaytimeS != null
      && playtimeS - this._lastUnloadHomeAttemptPlaytimeS < 1) return false;
    this._lastUnloadHomeAttemptPlaytimeS = playtimeS;
    if (this._campaignAutosaveSuppressed()) return false;
    if (this._playerDead || this._restoring) return false;
    if (!this._autosaveCalm().ok) return false;
    if (!this.requestAutosave('unload-home', { force: true })) return false;
    this._lastUnloadHomePlaytimeS = playtimeS;
    return true;
  },

  /** Record a durable mutation for the next save boundary; never serializes live state here. */
  recordDirty(kind, payload = null) {
    return !!(this._dirtyJournal && this._dirtyJournal.record(kind, payload));
  },

  // One strong reference per outstanding write, including both writers of a
  // shared step. A queued callback holds only its job, so abort can drop the
  // snapshot immediately even if the writer has not reconnected.
  _releaseCapture(job) {
    this._capturePins?.delete(job);
    job.capture = null;
  },

  _abortCaptures(slot = null) {
    for (const job of this._capturePins || []) {
      if (slot && job.slot !== slot) continue;
      job.superseded = true;
      this._releaseCapture(job);
    }
  },

  // Has the journal moved since this capture sealed its boundary? The boundary
  // stamps the journal triple (generation epoch, throughSequence, dropped) and
  // every mutation attempt moves one of them, so staleness is the triple compare.
  _captureStale(capture) {
    const boundary = capture?.snapshotBoundary;
    const journal = this._dirtyJournal;
    if (!boundary || !journal) return false;
    return boundary.generation !== journal.generation
      || boundary.throughSequence !== journal.sequence
      || boundary.dropped !== journal.dropped;
  },

  // A paced write seals its snapshot, then may await a prior write or a reconnect
  // (and the exit retry awaits the failed attempt itself). A dirty fact recorded in
  // that window is conserved in the journal but absent from the sealed data; writing
  // the seal and succeeding would then lose it on reopen — quit has no later flush.
  // Recapture once, right before dispatch, when the stamped triple moved. When it
  // did not move, the sealed capture is reused untouched (batch and retry included):
  // identical immutable work is never recaptured.
  _refreshCapture(job, options, batch, serializerTimings, state) {
    if (batch) {
      delete batch.snapshotBoundary;
      delete batch.data;
      delete batch.descriptor;
    }
    job.liveQuickCapture = { serializerTimings };
    beginFocusLossSaveWrite(state);
    try {
      this._captureSnapshot(job, options, { serializerTimings }, batch);
    } finally {
      job.liveQuickCapture = null;
      endFocusLossSaveWrite(state);
    }
  },

  // Seal everything the writer needs in this turn. A retry reuses this exact payload.
  _captureSnapshot(job, options = {}, capture = {}, batch = null) {
    const { slot } = job;
    const snapshotBoundary = batch?.snapshotBoundary ?? captureSaveSnapshotBoundary(this._dirtyJournal, this.state);
    const data = batch?.data ?? this.serializeData(capture.serializerTimings);
    // Only the ordered writer pins these bounded active copies. Rollback
    // normalizes its private cargo record in place before restoring it.
    freezeInventoryPage(data.cargo);
    freezeInventoryPage(data.player?.ownedShips);
    const descriptor = batch?.descriptor ? { ...batch.descriptor, slot } : this._saveDescriptor(slot, data);
    if (batch) Object.assign(batch, { snapshotBoundary, data, descriptor });
    const { label, thumbnail } = options;
    Object.assign(capture, {
      snapshotBoundary, data, descriptor,
      options: {
        label: label === undefined ? undefined : String(label),
        thumbnail: thumbnail === undefined || isSafeSlotThumbnail(thumbnail) ? thumbnail : null,
      },
    });
    job.capture = capture;
    (this._capturePins ??= new Set()).add(job);
  },

  _saveDescriptor(slot, data) {
    const state = this.state;
    const playtimeS = Math.floor(state.meta.playtimeS || 0);
    return {
      fmt: FMT, version: CURRENT_VERSION, savedAt: new Date().toISOString(), playtimeS,
      slot: slot || state.save.currentSlot || 'quick',
      ...(state.run?.kind === 'survival' && state.run.phase !== 'inactive' ? { mode: 'swarm' } : {}),
      summary: buildSlotSummary({ data, state, playtimeS: state.meta.playtimeS }),
    };
  },

  /**
   * Serialize route starts against the synchronous destructive restore phase. Callers retain
   * responsibility for starting immediately when this returns false. While restoring, only the
   * latest callback survives so a burst of reentrant load/new-game requests has one clear winner.
   */
  deferRunTransition(callback, onSuperseded = null) {
    if (typeof callback !== 'function') {
      throw new TypeError('deferred run transition callback must be a function');
    }
    if (!this._restoring) return false;
    const previousSuperseded = this._pendingRunTransitionSuperseded;
    this._pendingRunTransition = callback;
    this._pendingRunTransitionSuperseded = typeof onSuperseded === 'function' ? onSuperseded : null;
    if (previousSuperseded) previousSuperseded();
    return true;
  },

  _takePendingRunTransition() {
    const callback = this._pendingRunTransition;
    this._pendingRunTransition = null;
    this._pendingRunTransitionSuperseded = null;
    return callback;
  },

  // ── serialization ─────────────────────────────────────────────────────────────────────────

  // Readers share one projection's save-local world bindings.
  _saveCapturePlan() {
    const state = this.state;
    const links = worldCaptureLinks();
    const { rows, children } = saveProjection(this);
    return rows.map(section => [section.key, () => {
      const value = captureSaveSection(section, this, state, links);
      if (section.key === 'world') {
        for (const child of children) foldNestedSection(this, state, value, child);
      }
      return value;
    }, section.phase]);
  },

  /**
   * The physics section: the owner's body records (schema 5) plus entity-side recoil. A pure read of
   * tables the owner already keeps, so it costs about a millisecond and the same on every save (R27).
   */
  _serializeNativePhysics() {
    const timings = this._activePacedSave?.liveQuickCapture?.serializerTimings;
    const started = timings ? workNowMs() : 0;
    const physics = this._callSerialize('physics');
    if (timings) timings.push({ key: 'physics.export', ms: workNowMs() - started });
    return physics;
  },

  capture() {
    try { return { ok: true, data: this.serializeData() }; }
    catch (error) { return { ok: false, failedSections: error.failedSections || [] }; }
  },

  _reportCaptureFailure(error, slot) {
    if (!error?.failedSections?.length) return;
    this.bus?.emit('save:failed', { slot, failedSections: error.failedSections,
      section: error.failedSections[0], textKey: 'save.sectionFailed' });
  },

  serializeData(timings = null, phases = null) {
    let plan;
    try {
      plan = this._saveCapturePlan();
      if (!Array.isArray(plan) || !plan.length) throw new Error('Empty save projection');
    } catch (cause) {
      throw Object.assign(new Error('Invalid save projection', { cause }), { code: 'invalid_capture_plan' });
    }
    const data = {};
    for (const row of plan) {
      if (!Array.isArray(row) || typeof row[0] !== 'string' || !row[0]
          || typeof row[1] !== 'function' || Object.hasOwn(data, row[0])) {
        throw Object.assign(new Error('Invalid save section'), { code: 'invalid_capture_plan' });
      }
      const [key, read, phase] = row;
      const before = timings ? workNowMs() : 0;
      data[key] = read();
      if (timings) timings.push({ key, ms: workNowMs() - before });
      if (phases && phase) phases.push(...[].concat(phase));
    }
    if (typeof __SPACEFACE_DEV__ !== 'undefined' && __SPACEFACE_DEV__) {
      assertSaveCaptureDetached(this.state, data);
    }
    return data;
  },

  // Tools can inspect phase labels, but the first next() seals every section.
  *_serializeDataSteps() {
    const phases = [];
    const data = this.serializeData(null, phases);
    yield* phases;
    return data;
  },

  _frozenTickBoundary() {
    const state = this.state;
    return !!(state && (state.mode === 'paused' || shouldSkipFullTickSystems(state)));
  },

  _serializeEntropy() {
    return captureEntropy(this);
  },

  /** Assemble the full versioned envelope around a serialized data payload. */
  serialize(slot, encoding = null) {
    const data = this.serializeData();
    const json = safeStringify(data);
    if (encoding) encoding.dataJson = json;
    return { ...this._saveDescriptor(slot, data), checksum: fnv1a(json), data };
  },

  _serializeMeta() {
    const m = this.state.meta;
    return {
      version: CURRENT_VERSION,
      seed: m.seed,
      playtimeS: Math.floor(m.playtimeS || 0),
      createdAt: m.createdAt || '',
      lastSavedAt: new Date().toISOString(),
    };
  },

  _restoreEntropy(entropy) {
    restoreEntropy(this, entropy);
  },

  // player meta record (core/ships/economy fields) — credits/cargo/combat config live here (§3.5).
  // Cargo gets its own key (§4.5), so it is dropped from the player blob to avoid duplication.
  _serializePlayer() {
    // Rollback transfers the detached inventory straight back to gameplay.
    const player = serializePlayerRecord(this.state, this._rollbackCaptureActive ? null : this._modulePages);
    if (player.shipjack) this.registry?.get('shipjack')?.projectFleetVessels(player.shipjack);
    return player;
  },

  _serializeCargo() {
    const c = this.state.player.cargo || {};
    // One manifest on disk. Cargo separates stores from freight when the hold is restored.
    const out = {
      items: clonePlain(c.items || {}),
      capVolume: c.capVolume,
      capMass: c.capMass,
    };
    if (Array.isArray(c.slots)) out.slots = appendStoresToManifest(clonePlain(c.slots), c.items);
    if (Number.isFinite(c.slotCount)) out.slotCount = c.slotCount;
    if (Array.isArray(c.richLots) && c.richLots.length) out.richLots = clonePlain(c.richLots);
    // Hull-burst overhaul slice D: the salvage bay rides the cargo record as an OPTIONAL key (absent = empty), so old
    // saves load unchanged and a save without one is byte-identical to before.
    const bay = this.state.player.salvageBay;
    if (bay && bay.items && Object.keys(bay.items).length) {
      out.salvageBay = { items: clonePlain(bay.items) };
      if (Array.isArray(bay.slots)) out.salvageBay.slots = clonePlain(bay.slots);
    }
    // W-CAST-HANDS row 542 (Drift): the fractional sun-sublimation progress rides the cargo record
    // as an OPTIONAL key (absent = nothing ever melted), so a save without one is byte-identical.
    if (c.moisture && typeof c.moisture === 'object' && Object.keys(c.moisture).length) out.moisture = clonePlain(c.moisture);
    return out;
  },

  _serializeMissions() {
    return { missions: clonePlain(this.state.missions), story: clonePlain(this.state.story) };
  },

  _serializeAutomation() {
    return clonePlain(this.state.automation);
  },

  _serializeCrafting() {
    return clonePlain(this.state.crafting || { queues: {} });
  },

  // ── J4 screen state memory (build map §11.12) ──────────────────────────────────────────────
  //
  // Per-screen UI bags (active tab, filters, layer set, zoom, selection, scroll) so the map, ship
  // and station open where the player left them. Lives on state.ui, which core/simSnapshot.js's
  // ALLOW-LIST does not include — so it cannot drift the 47a replay hashes.
  //
  // The cap and eviction policy §11.12's trap demands are declared in src/ui/screenMemory.js and
  // enforced on the WRITE path, so this serializer cannot be handed an unbounded bag. It re-screens
  // anyway: the save file is the wrong place to discover something slipped through.
  _serializeScreenMemory() {
    return createScreenMemory(this.state).serialize();
  },

  /** Restore the bags. Must run AFTER the transient state.ui reset (docked / dockedStationId /
   *  trackedMissionId are nulled on load), or that pass would run against a half-built ui object. */
  _restoreScreenMemory(raw) {
    // SFQ-B228: not a registry system, so the wrapper cannot fetch it — annotate inline.
    try {
      createScreenMemory(this.state).deserialize(raw);
    } catch (err) {
      throw this._annotateRegion(err, 'screenMemory');
    }
  },

  /** PQ-183.01 watch list. normalizeWatchlist re-screens every field, so a hand-edited save
   *  cannot smuggle an unbounded or mistyped bag into state.ui. */
  _serializeWatchlist() {
    return normalizeWatchlist(this.state && this.state.ui && this.state.ui.watchlist);
  },
  _restoreWatchlist(raw) {
    if (!this.state.ui || typeof this.state.ui !== 'object') this.state.ui = {};
    this.state.ui.watchlist = normalizeWatchlist(raw);
  },

  /** The worldNews bag — chart memory + world-beat dedupe keys. Plain JSON, bounded on write. */
  _serializeWorldNews() {
    const bag = this.state.worldNews;
    if (!bag || typeof bag !== 'object') return null;
    const pickMap = (value) => (value && typeof value === 'object' && !Array.isArray(value))
      ? clonePlain(value)
      : null;
    return {
      schemaVersion: 1,
      markers: Array.isArray(bag.markers)
        ? clonePlain(bag.markers.filter((row) => row && row.id).slice(-48))
        : [],
      starved: pickMap(bag.starved) || {},
      sectorSnap: pickMap(bag.sectorSnap),
      claimLegs: pickMap(bag.claimLegs),
      // Older bulletins can carry nested details. The writer may encode
      // them after flight resumes, so detach the bounded rows at capture.
      dockLines: Array.isArray(bag.dockLines) ? clonePlain(bag.dockLines.slice(-12)) : [],
      lastDigest: Number.isFinite(bag.lastDigest) ? bag.lastDigest : null,
      legendDay: Number.isFinite(bag.legendDay) ? bag.legendDay : null,
    };
  },

  /** Replace the previous timeline's chart memory. An absent or invalid section starts an empty bag. */
  _restoreWorldNews(raw) {
    const state = this.state;
    state.worldNews = {};
    if (!raw || typeof raw !== 'object') return;
    const bag = state.worldNews;
    if (Array.isArray(raw.markers)) {
      bag.markers = raw.markers
        .filter((row) => row && typeof row === 'object' && typeof row.id === 'string')
        .slice(-48)
        .map((row) => clonePlain(row));
    }
    if (raw.starved && typeof raw.starved === 'object' && !Array.isArray(raw.starved)) {
      bag.starved = clonePlain(raw.starved);
    }
    if (raw.sectorSnap && typeof raw.sectorSnap === 'object') bag.sectorSnap = clonePlain(raw.sectorSnap);
    if (raw.claimLegs && typeof raw.claimLegs === 'object') bag.claimLegs = clonePlain(raw.claimLegs);
    if (Array.isArray(raw.dockLines)) bag.dockLines = raw.dockLines.slice(-12);
    if (Number.isFinite(raw.lastDigest)) bag.lastDigest = raw.lastDigest;
    if (Number.isFinite(raw.legendDay)) bag.legendDay = raw.legendDay;
    // The chart lives on the page, outside the worker's state. Stage only the
    // restored fields there until save:restoreCommitted accepts this load.
    this.bus?.emit('save:worldNewsRestored', bag);
  },

  _serializeSignalInvestigation() {
    const snapshot = this._callSerialize('scanner');
    if (snapshot) return snapshot;
    // Scanner owns this saved namespace; headless/absent-owner captures use the same shelf.
    return { ...clonePlain(this.state.signalInvestigation || {}),
      wreckSurvey: this._callSerialize('scanReveal') || normalizeSurveyMemory(this.state.scanReveal) };
  },

  _restoreSignalInvestigation(data) {
    if (this.registry?.get?.('scanner')) this._callDeserialize('scanner', data);
    else {
      this.state.signalInvestigation = clonePlain(data || {});
      this._callDeserialize('scanReveal', data?.wreckSurvey);
    }
  },

  _serializeNav(links) {
    return sanitizeNavState(navWithStableEntityIdentity(this.state, links));
  },

  _serializeBoundedMemory(key) {
    const owner = key === 'provenance' ? 'provenanceLedger' : key;
    const snapshot = this._callSerialize(owner) || clonePlain(this.state[key] || {});
    if (this._rollbackCaptureActive) return snapshot;
    // Owners return detached snapshots. Never invoke the live archive's pruning policy here.
    const fields = key === 'chronicler'
      ? [['stories', 'updatedAt'], ['seen'], ['recallKeys'], ['profiles', 'lastAt'],
        ['legends', 'formedAt'], ['pending', 't']]
      : [['chains', 't', -1]]; // Provenance stores newest first, including same-tick chains.
    trimSaveMemory(snapshot, SAVE_MEMORY_MAX_BYTES[key], fields, () => {
      if (key === 'chronicler') {
        if (!snapshot.stories?.some(s => s.id === snapshot.activeWanted)) snapshot.activeWanted = null;
      } else {
        const ids = new Set((snapshot.chains || []).map(c => c.id));
        for (const [id, info] of Object.entries(snapshot.openIncidents || {})) {
          if (!ids.has(info.chainId)) delete snapshot.openIncidents[id];
        }
      }
    });
    return snapshot;
  },

  /** Campaign-director durable subset. Never live encounters/squads/entity ids (§ownership). */
  _serializeEncounterDirector() {
    const d = this.state.encounterDirector;
    if (!d || typeof d !== 'object') return {};
    const nestVisit = this.helpers?.captureNestVisit ? this.helpers.captureNestVisit() : d.nestVisit;
    const snapshot = clonePlain({
      ...(nestVisit !== undefined ? { nestVisit } : {}),
      named: d.named || {},
      receipts: Array.isArray(d.receipts) ? d.receipts.slice(-12) : [],
      cooldowns: d.cooldowns || {},
      stats: d.stats || {},
    });
    this.registry?.get('encounterDirector')?.projectEncounterStats(snapshot.stats);
    const fences = snapshot.stats.fences;
    if (fences?.byId && !this._rollbackCaptureActive) {
      const rows = Object.entries(fences.byId).sort((a, b) =>
        (a[1]?.lastChangeEpoch || 0) - (b[1]?.lastChangeEpoch || 0)
        || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
      for (const [id] of rows) {
        if (SAVE_MEMORY_TEXT_ENCODER.encode(JSON.stringify(fences)).byteLength <= SAVE_MEMORY_MAX_BYTES.fences) break;
        delete fences.byId[id];
      }
    }
    return snapshot;
  },

  _serializeFlight() {
    const flight = this.state.flight || {};
    const mode = flight.mode === 'cruise' || flight.mode === 'lane' ? flight.mode : 'manual';
    return {
      mode,
      previousMode: 'manual',
      modeReason: 'save',
      modeChangedTick: Number.isFinite(flight.modeChangedTick) ? flight.modeChangedTick : 0,
    };
  },

  _serializeSettings() {
    // H15: runtimeProfile is a build-time/runtime selection, not save state.
    // Exclude it so a legacy save cannot relabel a production runtime (or vice versa).
    const settings = clonePlain(this.state.settings);
    if (settings && settings.gameplay && Object.prototype.hasOwnProperty.call(settings.gameplay, 'runtimeProfile')) {
      delete settings.gameplay.runtimeProfile;
    }
    stampIronmanLatch(settings, this.state && this.state.simTime);
    return settings;
  },

  _readProfileSettings() {
    return readProfileSettings(this._profile);
  },

  _loadProfileSettings() {
    const profile = migrateDefaultShadowsProfile(migrateGameMotionDefault(migrateDefaultMutedAudioProfile(
      migrateDamageNumbersProfile(migrateCaptureDefaultProfile(migrateOneSetOfKeysProfile(this._readProfileSettings()))),
    )));
    if (!profile) return false;
    this.state.settings = sanitizeRestoredSettings(mergeProfileSettings(this.state.settings, profile));
    return true;
  },

  _writeProfileSettings() {
    if (!this._profile) return false;
    try {
      const payload = {
        version: 1,
        updatedAt: new Date().toISOString(),
        settings: profileSettingsSnapshot(this.state.settings),
      };
      const raw = JSON.stringify(payload);
      this._profile.setItem(PROFILE_SETTINGS_KEY, raw);
      return true;
    } catch (err) {
      this.bus && this.bus.emit && this.bus.emit('save:error', { slot: 'settings', reason: 'settings_write_failed' });
      return false;
    }
  },

  // Adventure saves are the regenerated sector plus a bounded stable-identity delta. Ambient
  // stations/asteroids/NPCs still regenerate; the entity rows below carry only actors play has
  // made durable (world records, job/mission bindings, touched resources, engaged hostiles) plus
  // the few finite physical bodies called out inline. Positions as {x,z}, no mesh.
  _serializeEntities(links) {
    const state = this.state;
    let player = null;
    const persistent = [];
    const ceresWorkfleetRefs = new Map();
    const stuntBodies = pendingStuntBodyIds(state);
    const ceresHostileOwners = ceresWorkfleetHostileAttachmentOwners(state);
    for(const id of pendingProjectileBodyIds(state))stuntBodies.add(id);
    const keepHeight = state.depthBoxes?.length > 0;
    for (const live of state.entityList) {
      const e = links?.carriers.get(live.id) || live;
      const isPlayer = e.id === state.playerId;
      // A defeated wreck must still serialize. Skipping it writes player:null and poisons the slot.
      if (!isPlayer && !e.alive && !stuntBodies.has(e.id)) continue;
      const finiteRef = !isPlayer && ceresWorkfleetEntityRef(e);
      if (finiteRef) {
        ceresWorkfleetRefs.set(ceresWorkfleetRefKey(finiteRef), { saveId: String(e.id),
          saveEntityId: e.id, occupantGeneration: e.occupantGeneration ?? null, ref: finiteRef });
        continue;
      }
      // Live projectiles ride the persistent list without being flagged persistent: the
      // ballistic flight budget keeps a round collidable for many seconds, so a save/continue
      // that dropped every in-flight shot would silently lose real combat state. Restore keeps
      // their finite ttl and leaves them transient.
      const liveProjectile = e.type === 'projectile';
      // A live gyre ball is the same class: a player-launched in-flight damage dealer
      // carrying its own data.despawnAt deadline (plus gyreLaunchMeta kill credit) — a
      // continue that dropped it would silently lose a 2400t bowling ball mid-flight.
      // (Held/mid-hold clumps are intentionally NOT serialized: a save is allowed to
      // interrupt the beam — the snagged body resumes its authored life on continue.)
      const gyreBall = !!(e.data && e.data.gyreLaunched);
      // A torn plate is finite physical salvage. Save its current body, not a fresh
      // recipe from the score's attached:false receipt; keep sector retirement intact.
      const capitalPlate = isDetachedCapitalPlate(e);
      // The Helios–Tethys chain's beacons and haulers are live lane furniture the sector
      // rebuild never regenerates, and their owner only runs on the calendar clock. Without a
      // row they vanish on Continue and return one beacon per 30-tick run under new ids.
      const laneBody = !isPlayer && isLaneInfrastructureBody(e);
      // Even an untouched belt rock must return with its planted charge. The
      // ordinary persistent row supplies the saved-id bridge on load.
      // A half-crushed rock must resume its accumulated time in the Mill.
      const deltaActor = !isPlayer && (e.id === links?.drillAsteroidId
        || (e.type === 'asteroid' && Number(e.data?.millPinchS) > 0)
        || adventureDeltaEntityPersistent(state, e));
      // Finite world-owned actors (missions, onboarding cast, pickups, plant story props,
      // optic cells, ecology/machine props, reactive/spectrum bodies) carry live state the
      // sector rebuild cannot regenerate byte-identically. Save them as transient rows so
      // Continue reclaims their ids and their owners adopt rather than respawn them.
      const transientWorldBody = !isPlayer && persistent.length < SAVE_IMPORT_MAX_PERSISTENT_ENTITIES
        && isTransientSavedEntity(e);
      if (!isPlayer && !liveProjectile && !gyreBall && !capitalPlate && !laneBody && !deltaActor && !transientWorldBody && !(e.flags && e.flags.persistent) && !stuntBodies.has(e.id) && !ceresHostileOwners.has(e.id)) continue;
      // Validation metadata for dependent saved cognition, never authority to reuse a live life.
      const row = plainEntity(e, isPlayer, keepHeight);
      if ('_projectedWorldRecordId' in e) row.projectedWorldRecordId = e._projectedWorldRecordId;
      row.occupantGeneration = e.occupantGeneration ?? null;
      if (isPlayer && e._flightFrame && typeof e._flightFrame === 'object') {
        const frameTravel = {};
        if (Number.isFinite(e._flightFrame.travelCap)) frameTravel.travelCap = e._flightFrame.travelCap;
        if (Number.isFinite(e._flightFrame.travelCeiling)) frameTravel.travelCeiling = e._flightFrame.travelCeiling;
        if (Object.keys(frameTravel).length) row._flightFrameTravel = frameTravel;
      }
      const own = haulOwnBody(state, live);
      if (own) {
        const { despawnAt, ...body } = own;
        Object.assign(row, clonePlain(body));
        if (row.data) row.data.despawnAt = despawnAt;
      }
      const stableEntityKey = stableEntityKeyOf(e);
      if (stableEntityKey) row.stableEntityKey = stableEntityKey;
      if (isPlayer) player ??= row;
      else persistent.push(row);
    }
    for (const entry of this._ceresEntityReferenceRestore?.pending?.values() || []) {
      const key = ceresWorkfleetRefKey(entry.ref);
      if (!ceresWorkfleetRefs.has(key)) ceresWorkfleetRefs.set(key, { saveId: entry.alias, ref: clonePlain(entry.ref) });
    }
    return {
      player,
      persistent,
      ceresWorkfleetRefs: [...ceresWorkfleetRefs.values()],
      simTime: state.simTime,
      tick: state.tick,
      // Entity-id allocator state. freeIds order is load-bearing: allocateEntityId pops from
      // the tail, so a save/continue that resumes with a different recycle list assigns
      // different ids to the same post-load spawns and the sim hash diverges.
      freeIds: Array.isArray(state.freeIds) ? state.freeIds.slice() : [],
      nextEntityId: Number.isSafeInteger(state.nextEntityId) ? state.nextEntityId : null,
      nextOccupantGeneration: Number.isSafeInteger(state.nextOccupantGeneration) ? state.nextOccupantGeneration : null,
    };
  },

  _callSerialize(name, ...args) {
    const sys = this.registry && this.registry.get && this.registry.get(name);
    if (sys && typeof sys.serialize === 'function') {
      const snapshot = sys.serialize(...args);
      return sys.saveSnapshotOwned === true ? snapshot : clonePlain(snapshot);
    }
    return null;
  },

  _hasPlayerEntity() {
    const state = this.state;
    return !!(state && state.playerId != null && state.entities
      && typeof state.entities.get === 'function' && state.entities.get(state.playerId));
  },

  // Synchronous callers ask whether the request was accepted. Only the worker
  // receipt resolves durability and publishes save:completed.
  save(slot = 'quick', options = {}) {
    if (this._campaignSaveSuppressed() || !this._hasPlayerEntity() || this._restoring || this._saveJumpInProgress()) return false;
    this._lastSaveDurability = this.saveAsync(slot, options);
    return true;
  },

  saveAsync(slot, options = {}, batch = null) {
    if (this._campaignSaveSuppressed()) return Promise.resolve(false);
    slot ||= 'quick';
    this._campaignId ??= crypto.randomUUID();
    try {
      const target = slotAddress(slot, this._campaignId);
      if (target.campaignId !== this._campaignId || (AUTO_SLOTS.includes(target.slot) && target.slot !== 'auto'))
        throw new Error('Wrong campaign');
      slot = target.slot;
    } catch {
      this.bus.emit('save:error', { slot, reason: 'invalid_slot' });
      return Promise.resolve(false);
    }
    const reason = options.reason || (slot === AUTOSAVE_SLOT ? 'autosave' : 'manual');
    const autosave = !!options.autosave || slot === AUTOSAVE_SLOT;
    const started = nowMs();
    if (this._refuseSaveBoundary({ slot, reason, autosave, started })) return Promise.resolve(false);
    if (!autosave && this._autosavePending) this._autosavePending = null;
    if (!this._hasPlayerEntity()) {
      const timing = this._saveTiming({ slot, reason, autosave, started, ok: false, failure: 'no_player' });
      this._recordSaveTiming(timing);
      this._emitSaveTimingError(timing);
      return Promise.resolve(false);
    }
    if (this._saveStepOpen) {
      const writes = this._stepWrites ??= [];
      const receipt = Promise.withResolvers();
      writes.push({ ...this._writeOwner(slot), options, ...receipt });
      return receipt.promise;
    }

    const state = this.state;
    const prior = reason === 'exit_to_menu' || (batch && batch.lastSlot && batch.lastSlot !== slot)
      ? this._activePacedSave?.promise : null;
    if (batch) batch.lastSlot = slot;
    const job = { ...this._writeOwner(slot), reason, autosave, started, superseded: false, prior };
    if (!prior && this._activePacedSave) {
      this._activePacedSave.superseded = true;
      this._releaseCapture(this._activePacedSave);
    }
    this._activePacedSave = job;
    if (autosave) this._cancelActiveAutosave('superseded');
    this.bus.emit('save:started', { slot, reason, autosave });
    if (this._activePacedSave !== job || this.state !== state || job.runEpoch !== this._runEpoch
        || job.restoreSequence !== this._restoreSequence) {
      if (this._activePacedSave === job) this._activePacedSave = null;
      return Promise.resolve(false);
    }
    this._noteWritePending(slot, reason, autosave);
    job.pendingWrite = state.save?.pendingWrite;
    beginFocusLossSaveWrite(state);
    const chain = this._runPacedSaveChain(job, options, batch);
    // Exposed so callers/tests that need the write's settlement can await it —
    // the emit-driven routes deliberately ignore it (the receipts carry the outcome).
    job.promise = chain;
    return chain;
  },

  async _runPacedSaveChain(job, options, batch) {
    const { slot, reason, autosave, started } = job;
    // The serialized realm is captured once — init()/run teardowns rebind this.state
    // and this.bus, and the chain must keep reading the state it snapshotted.
    const state = this.state;
    let holdsFocusLoss = true;
    const samples = [];
    const serializerTimings = [];
    const abortReason = () => {
      if (this.state !== state || job.runEpoch !== this._runEpoch
          || job.restoreSequence !== this._restoreSequence) return 'stale';
      if (job.superseded || !this._writeOwnerCurrent(job)) return 'superseded';
      if (this._restoring) return 'restoring';
      return null;
    };
    const fail = (failure, write = null, extra = {}) => {
      // A stale-epoch abort owes no receipt: the realm that heard save:started is
      // already torn down — the new session must not inherit a save:error it never made.
      if (failure === 'stale') {
        if (job.pendingWrite && state.save?.pendingWrite === job.pendingWrite) {
          state.save.pendingWrite = null;
        }
        return false;
      }
      const timing = this._saveTiming({
        slot, reason, autosave, started, ok: false, failure,
        blockingSamples: samples.length ? samples : null,
        serializerTimings,
        ...extra,
      });
      this._publishSaveResult(slot, null, write || { ok: false, reason: failure }, timing);
      // The superseding job already re-emitted save:started/_noteWritePending — the
      // aborted chain's terminal receipt must not leave the durable pending row cleared.
      if (failure === 'superseded' && this._activePacedSave && this._activePacedSave !== job) {
        const active = this._activePacedSave;
        this._noteWritePending(active.slot, active.reason, active.autosave);
      }
      return false;
    };
    try {
      const initialFailure = abortReason();
      if (initialFailure) return fail(initialFailure);
      if (this._saveJumpInProgress()) return fail('jump_in_progress');
      const captureStarted = workNowMs();
      try {
        job.liveQuickCapture = { serializerTimings };
        this._captureSnapshot(job, options, {}, batch);
      } catch (err) {
        const rr = abortReason();
        if (rr) return fail(rr);
        this._reportCaptureFailure(err, slot);
        console.error('[save] serialize failed', err);
        return fail(err.code === 'invalid_capture_plan' ? err.code : 'serialize_failed');
      } finally {
        job.liveQuickCapture = null;
        endFocusLossSaveWrite(state);
        holdsFocusLoss = false;
      }
      const serializeMs = workNowMs() - captureStarted;
      const physicsMs = serializerTimings.reduce((total, sample) => total + sample.ms, 0);
      serializerTimings.push({ key: 'otherSaveReaders', ms: Math.max(0, serializeMs - physicsMs) });
      samples.push({ phase: 'serialize', ms: serializeMs });
      if (job.prior && !(await job.prior)) return fail('pending-save-failed');
      const t = nowMs();
      // A queued write can outlive its original journal boundary. Reuse
      // sealed bytes if still current. Only an exit has no later autosave
      // that could carry changes arriving during the write itself.
      const exiting = reason === 'exit_to_menu';
      let retryWorker = exiting;
      let write;
      for (;;) {
        if (this._saveClient?.reconnecting) await this._saveClient.reconnecting;
        const before = abortReason();
        if (before) return fail(before);
        if (exiting && nowMs() - started >= EXIT_SAVE_DEADLINE_MS) return fail('exit-save-timeout');
        try {
          const refreshStarted = workNowMs();
          if (this._captureStale(job.capture)) {
            // A new snapshot needs a legal save boundary of its own.
            if (this._saveJumpInProgress()) return fail('jump_in_progress');
            if (!this._hasPlayerEntity()) return fail('no_player');
            this._refreshCapture(job, options, batch, serializerTimings, state);
            samples.push({ phase: 'serialize', ms: workNowMs() - refreshStarted });
            const stale = abortReason();
            if (stale) return fail(stale);
          }
        } catch (err) {
          const stale = abortReason();
          if (stale) return fail(stale);
          this._reportCaptureFailure(err, slot);
          return fail(err.code === 'invalid_capture_plan' ? err.code : 'serialize_failed');
        }
        const capture = job.capture;
        write = await this._writeSnapshot(capture.descriptor, capture.data, capture.options);
        const after = abortReason();
        if (after) return fail(after);
        if (retryWorker && write.reason === 'save_worker_failed') {
          retryWorker = false;
          continue;
        }
        if (!exiting || !write.ok || !this._captureStale(capture)) break;
      }
      const { descriptor, snapshotBoundary } = job.capture;
      const timing = this._saveTiming({ slot, reason, autosave, started, serializeMs,
        writeMs: nowMs() - t, workerRoundtripMs: nowMs() - t, bytes: write.bytes,
        ok: write.ok, failure: write.reason, blockingSamples: samples, serializerTimings });
      if (!this._publishSaveResult(slot, descriptor, write, timing)) return false;
      acknowledgeSaveSnapshotBoundary(this._dirtyJournal, snapshotBoundary);
      return true;
    } finally {
      this._releaseCapture(job);
      if (holdsFocusLoss) endFocusLossSaveWrite(state);
      if (this._activePacedSave === job) this._activePacedSave = null;
    }
  },

  async _campaignRequest(payload) {
    if (!this._saveClient) {
      const store = this.helpers?.saveFileStore;
      if (!store) throw new Error('Campaign storage unavailable');
      return this._directCampaignIo(store, payload);
    }
    return new Promise((resolve, reject) => {
      if (!this._requestSaveWorker('file', payload, response => resolve(response.result), reject,
        { timeoutMs: 30000 })) reject(new Error('save_worker_failed'));
    });
  },

  async _writeSnapshot(descriptor, data, options = {}) {
    if (this._campaignSaveSuppressed()) return { ok: false, reason: 'temporary_session' };
    this._campaignId ??= crypto.randomUUID();
    try {
      const card = slotCardFromEnvelopeData(descriptor.slot, { ...descriptor, data });
      const { label, thumbnail } = options;
      return await this._campaignRequest({ op: 'write', campaignId: this._campaignId,
        slot: descriptor.slot, descriptor, data, card, options: { label, thumbnail } });
    } catch (error) {
      const reason = error.message === 'save_worker_failed' ? 'save_worker_failed'
        : error.message === 'Newer save schema' ? 'newer_version'
        : /quota/i.test(error.message) ? 'quota' : error.message === 'superseded' ? 'superseded' : 'write_failed';
      return { ok: false, reason };
    }
  },

  _saveTiming({ slot, reason, autosave, started, serializeMs = 0, writeMs = 0, stringifyMs = 0, storageMs = 0, indexMs = 0, backupMs = 0, readbackMs = 0, verifyMs = 0, workerSetupMs = 0, workerDispatchMs = 0, workerRoundtripMs = 0, captureStartedAtMs = null, captureEndedAtMs = null, bytes = 0, ok = true, failure = null, blockingSlicesMs = null, blockingSamples = null, serializerTimings = null, slowSerializer = null }) {
    const elapsedMs = roundSaveMs(nowMs() - started);
    const samples = Array.isArray(blockingSamples)
      ? blockingSamples.map((entry) => ({
        phase: String(entry && entry.phase || 'unattributed'),
        ms: Number(entry && entry.ms),
      })).filter((entry) => Number.isFinite(entry.ms) && entry.ms >= 0)
      : (Array.isArray(blockingSlicesMs)
        ? blockingSlicesMs.map((ms) => ({ phase: 'unattributed', ms: Number(ms) }))
        : [{ phase: 'elapsed', ms: elapsedMs }]);
    const slices = samples.map(({ ms }) => ms);
    const totalBlockingMs = slices.reduce((sum, value) => sum + value, 0);
    const maxBlockingSliceMs = slices.length ? Math.max(...slices) : 0;
    const maxBlockingSample = samples.reduce((best, entry) => (
      !best || entry.ms > best.ms ? entry : best
    ), null);
    const measuredSerializers = Array.isArray(serializerTimings)
      ? serializerTimings.filter((entry) => entry && Number.isFinite(Number(entry.ms))) : [];
    const maxSerializer = measuredSerializers.reduce((best, entry) => (
      !best || Number(entry.ms) > Number(best.ms) ? entry : best
    ), null);
    const observedTargetMet = maxBlockingSliceMs <= AUTOSAVE_TARGET_SLICE_MS;
    const observedHardLimitMet = maxBlockingSliceMs <= AUTOSAVE_HARD_SLICE_MS;
    return {
      slot,
      reason: ok ? reason : (failure || reason),
      trigger: reason,
      autosave: !!autosave,
      ok: !!ok,
      failure,
      // Elapsed includes safe idle/task gaps; CPU and max slice expose actual main-thread cost.
      elapsedMs,
      // Backward-compatible field name. This is the sum of synchronous wall/block observations,
      // not OS CPU accounting (high-resolution sync wall clock). Worker round-trip gaps are never included.
      totalCpuMs: totalBlockingMs,
      totalBlockingMs,
      maxBlockingSliceMs,
      maxBlockingPhase: maxBlockingSample ? maxBlockingSample.phase : 'none',
      observedTargetMet,
      observedHardLimitMet,
      blockingSamples: samples.map(({ phase, ms }) => ({ phase, ms })),
      maxSerializerMs: maxSerializer ? Number(maxSerializer.ms) : 0,
      slowSerializer: slowSerializer
        || (maxSerializer && Number(maxSerializer.ms) > AUTOSAVE_HARD_SLICE_MS
          ? maxSerializer.key : null),
      serializerTimings: measuredSerializers.map((entry) => ({
        key: String(entry.key), ms: Number(entry.ms),
      })),
      serializeMs: roundSaveMs(serializeMs),
      writeMs: roundSaveMs(writeMs),
      stringifyMs: roundSaveMs(stringifyMs),
      storageMs: roundSaveMs(storageMs),
      indexMs: roundSaveMs(indexMs),
      backupMs: roundSaveMs(backupMs),
      readbackMs: roundSaveMs(readbackMs),
      verifyMs: roundSaveMs(verifyMs),
      workerSetupMs: roundSaveMs(workerSetupMs),
      workerDispatchMs: roundSaveMs(workerDispatchMs),
      workerRoundtripMs: roundSaveMs(workerRoundtripMs),
      captureStartedAtMs: Number.isFinite(Number(captureStartedAtMs))
        ? roundSaveMs(Number(captureStartedAtMs)) : null,
      captureEndedAtMs: Number.isFinite(Number(captureEndedAtMs))
        ? roundSaveMs(Number(captureEndedAtMs)) : null,
      bytes: Math.max(0, bytes | 0),
    };
  },

  _pushAutosaveSlice(owner, phase, ms) {
    const value = Number(ms);
    if (!owner || !Number.isFinite(value) || value < 0) return;
    const slices = Array.isArray(owner.blockingSlices) ? owner.blockingSlices : owner.slices;
    if (Array.isArray(slices)) slices.push(value);
    if (!Array.isArray(owner.blockingSamples)) owner.blockingSamples = [];
    owner.blockingSamples.push({ phase, ms: value });
  },

  _publishSaveResult(slot, envelope, write, timing) {
    this._recordSaveTiming(timing);
    if (!write?.ok) {
      timing.hadPrevious = !!write?.hadPrevious;
      this._emitSaveTimingError(timing);
      return false;
    }
    this._erasedPlayer = null;
    this._currentFile = write.slot;
    this.state.save.currentSlot = slot;
    this.state.meta.lastSavedAt = envelope.savedAt;
    this._noteWriteOutcome(slot, timing);
    if (write.backupSavedAt) this.bus.emit('save:backup', {
      slot, source: 'previous_generation', savedAt: write.backupSavedAt,
    });
    this.bus.emit('save:completed', { ...timing, savedAt: envelope.savedAt,
      campaignId: this._campaignId, fileSlot: write.slot });
    return true;
  },

  _recordSaveTiming(timing) {
    const perf = this.state && this.state.perfRuntime;
    if (perf && typeof perf.recordSave === 'function') perf.recordSave(timing);
  },

  _saveJumpInProgress() {
    const jump = this.state?.jump;
    // World serializes a confirmed Ashfall ending as its committed return, including the fare.
    return (jump?.state === 'CHARGING' || jump?.state === 'JUMPING')
      && !(jump._unfiled === true && jump._unfiledConfirmed === true);
  },

  _refuseSaveBoundary({ slot, reason, autosave, started }, { pending = false } = {}) {
    const failure = this._restoring ? 'restoring' : this._saveJumpInProgress() ? 'jump_in_progress' : null;
    if (!failure) return false;
    const timing = this._saveTiming({ slot, reason, autosave, started, ok: false, failure });
    this._recordSaveTiming(timing);
    this._emitSaveTimingError(timing, { clearPending: pending || failure !== 'jump_in_progress' });
    return true;
  },

  // SF-281 — durable write receipt on state.save. The toast fades; pending/durable/failed must
  // remain readable on the state record so any surface (pause sheet, save browser, HUD) can
  // tell "saving now" from "saved" from "save failed" without replaying events. Only real write
  // outcomes land here: load errors stay on their own save:error payload, and a superseded
  // autosave is a cancellation — the slot keeps its previous generation, nothing was lost.
  _noteWritePending(slot, trigger, autosave) {
    const bag = this.state && this.state.save;
    if (!bag || typeof bag !== 'object') return;
    bag.pendingWrite = {
      slot: slot || 'quick',
      trigger: trigger || null,
      autosave: !!autosave,
      at: nowMs(),
      simTime: Number.isFinite(this.state.simTime) ? this.state.simTime : null,
    };
  },

  _noteWriteOutcome(slot, timing, { clearPending = true } = {}) {
    const bag = this.state && this.state.save;
    if (!bag || typeof bag !== 'object' || !timing) return;
    // A superseded write is a recorded cancellation, not an outcome: the receipt belongs to a
    // dead writer and must neither clear the live writer's pending marker nor stamp a failure.
    if (timing.failure === 'superseded') return;
    if (timing.autosave) this._failedAutosavePlaytimeS = timing.ok ? null : this.state.meta?.playtimeS;
    if (clearPending && bag.pendingWrite && bag.pendingWrite.slot === slot) bag.pendingWrite = null;
    const at = nowMs();
    const simTime = Number.isFinite(this.state.simTime) ? this.state.simTime : null;
    if (timing.ok) {
      bag.lastWriteOk = {
        slot,
        trigger: timing.trigger || null,
        autosave: timing.autosave === true,
        bytes: Number.isFinite(timing.bytes) ? timing.bytes : 0,
        at,
        simTime,
      };
      bag.lastWriteFailure = null;
      bag.consecutiveWriteFailures = 0;
      return;
    }
    bag.lastWriteFailure = {
      slot,
      trigger: timing.trigger || null,
      reason: timing.failure || 'save_failed',
      autosave: timing.autosave === true,
      at,
      simTime,
    };
    bag.consecutiveWriteFailures = (Number.isSafeInteger(bag.consecutiveWriteFailures)
      ? bag.consecutiveWriteFailures : 0) + 1;
  },

  // Save-error emissions on the write path carry _saveTiming receipts; record the durable
  // outcome BEFORE subscribers run so a listener that reads state.save inside its save:error
  // handler sees the settled result rather than a stale pending row.
  _emitSaveTimingError(timing, options) {
    this._noteWriteOutcome(timing && timing.slot, timing, options);
    if (timing?.failure === 'newer_version') {
      if (this._newerWriteNotices.has(timing.slot)) return;
      this._newerWriteNotices.add(timing.slot);
    }
    if (this.bus && typeof this.bus.emit === 'function') this.bus.emit('save:error', timing);
  },

  async listSlots() {
    const cards = await this._campaignRequest({ op: 'list', campaignId: this._campaignId });
    const current = this._campaignId + ':' + this._currentFile;
    if (cards[current]) cards[current].current = true;
    return cards;
  },

  async _readCampaign(id, { backup = false, savedAt, op = 'read' } = {}) {
    const address = slotAddress(id, this._campaignId);
    const result = await this._campaignRequest({ op, ...address, backup, savedAt });
    if (op !== 'read' || !result?.ok) return result;
    return this._prepareValidatedEnvelope(result);
  },

  async _prepareValidatedEnvelope(prepared) {
    const { env, version } = prepared;
    const data = env.data;
    // FND-LIFE-65 repair-4: the worker/campaign lane structured-clones instead of
    // clonePlain, so the clone-route discard cannot happen here — but refusal must
    // still be lane-consistent: a raw salvage section the other lanes refuse
    // (nested clone markers, malformed shapes) refuses here too, pre-migration.
    if (env && rawSalvageRefusal(env)) return { ok: false, reason: 'invalid_salvage' };
    await this._restoreFrameYield();
    if (!runMigrations(data, version)) return { ok: false, reason: 'migration_failed' };
    const contentIssue = savedContentIssue(data);
    if (contentIssue) return { ok: false, reason: contentIssue };
    await this._restoreFrameYield();
    const normalized = normalizeRestorableData(this, data);
    if (!normalized.ok) return { ok: false, reason: normalized.reason };
    return { ...prepared, data };
  },

  async slotCardData(id, backup = false) {
    const result = await this._readCampaign(id, { op: 'preview', backup });
    return result.ok ? result.data : null;
  },

  async deleteSlot(id) {
    try {
      const address = slotAddress(id, this._campaignId);
      if (address.campaignId === this._campaignId) {
        this.bumpSlotEpoch(address.slot);
        if (address.slot === AUTOSAVE_SLOT) this._cancelActiveAutosave('superseded');
        this._abortCaptures(address.slot);
      }
      await this._campaignRequest({ op: 'delete', ...address });
      this.bus.emit('save:deleted', { slot: address.campaignId + ':' + address.slot });
      return true;
    } catch { return false; }
  },

  async eraseAdventureSaves() {
    this._cancelStepWrites();
    this._cancelActiveAutosave('superseded');
    this._abortCaptures();
    if (this._activePacedSave) this._activePacedSave.superseded = true;
    try {
      await this._campaignRequest({ op: 'erase' });
      this._erasedPlayer = this.state.player;
      this._campaignId = null;
      this.bus.emit('save:deleted', { allAdventure: true });
      return true;
    } catch { return false; }
  },

  async getNewGamePlusCandidateAsync(slot = 'latest') {
    const requested = slot && slot !== 'latest' ? String(slot) : null;
    const candidates = requested
      ? [{ slot: requested }]
      : Object.values(await this.listSlots())
        .filter((meta) => completedEndingChoiceFromStory({
          endgameChoice: meta && meta.endingChoice,
          endgameResolved: true,
        }))
        .sort(compareOccupiedSlotNewestFirst);
    for (const meta of candidates) {
      const prepared = await this._prepareNewGamePlusSlotAsync(meta && meta.slot);
      if (!prepared) continue;
      const candidate = buildNewGamePlusCandidate(prepared.data, {
        slot: prepared.slot,
        savedAt: prepared.env && prepared.env.savedAt,
      });
      if (candidate) return candidate;
    }
    return null;
  },

  async _prepareNewGamePlusSlotAsync(slot) {
    try {
      const card = (await this.listSlots())[slot];
      const prepared = await this._readCampaign(slot, { backup: card?.integrity === 'recovery' });
      return prepared.ok ? { ...prepared, slot } : null;
    } catch { return null; }
  },

  async prepareNewGamePlusAsync(selection = {}) {
    const slot = selection && selection.slot ? String(selection.slot) : null;
    if (!slot) return null;
    const prepared = await this._prepareNewGamePlusSlotAsync(slot);
    if (!prepared) return null;
    return buildNewGamePlusOverlay(prepared.data, selection, {
      slot: prepared.slot,
      savedAt: prepared.env && prepared.env.savedAt,
    });
  },

  // ── autosave ───────────────────────────────────────────────────────────────────────────────

  /**
   * True while an ephemeral scored run owns the live state.
   *
   * PQ-133 ruling 2: a run must never mutate the Adventure save. It is not enough to suppress
   * AUTOsaves — a Crucible session holds a starter hull, an arena position, drafted run weapons in
   * ownedShips[].fittings, and the entire tech tree unlocked at launch. Writing ANY of that to a
   * slot produces a file that looks like an ordinary Adventure (state.run is never serialized), so
   * Continue would later drop the player into a stranded arena with permanent unlocks.
   *
   * `lab` counts too: a Combat Lab session is the same ephemeral state by another name.
   */
  _campaignSaveSuppressed() {
    const run = this.state?.run;
    const temporary = this._temporaryCampaignState
      || (run && run.phase !== 'inactive' && (run.kind === 'survival' || run.kind === 'lab'));
    if (temporary && !this._loggedTemporarySave) {
      this._loggedTemporarySave = true;
      console.info('[save] Adventure slots protected during temporary flight');
    }
    return !!temporary || this._ephemeralRacing === true;
  },

  _retainTemporaryCampaignState(force = false) {
    const state = this.state;
    const run = state?.run;
    const temporaryRun = run && run.phase !== 'inactive' && (run.kind === 'survival' || run.kind === 'lab');
    // Dedicated circuit launches replace the campaign.
    if (!state || (!force && !temporaryRun && this._ephemeralRacing !== true)) return;
    this._temporaryCampaignState = { player: state.player, economy: state.economy, world: state.world };
  },

  _campaignAutosaveSuppressed() {
    return (!!this._erasedPlayer && this._erasedPlayer === this.state?.player) || this._campaignSaveSuppressed();
  },

  requestExitAutosave(options = {}) {
    if (this._campaignAutosaveSuppressed()) return false;
    if (this._restoring) return false;
    const state = this.state;
    if (!state) return false;
    if (this._playerDead) return false;
    const jump = state.jump;
    if (jump && (jump.state === 'CHARGING' || jump.state === 'JUMPING')) return false;
    // Already at the menu with nothing to write (a second exit request in the same click).
    if (state.mode === 'menu') return false;

    // A queued autosave is strictly older than the state we are about to write, so drop it
    // instead of paying for a second full write a few frames later. Its already-scheduled
    // callback carries the stale token and becomes a no-op, same as the manual-save supersede.
    if (this._autosavePending) this._autosavePending = null;

    return options.paced === true
      ? this.saveAsync(AUTOSAVE_SLOT, { reason: 'exit_to_menu' })
      : this.save(AUTOSAVE_SLOT, { reason: 'exit_to_menu' });
  },

  /** Debounced autosave to slot 'auto'. Never mid-jump, never while restoring / dead / not flying. */
  requestAutosave(_reason, options = {}) {
    if (this._campaignAutosaveSuppressed()) return false;
    const state = this.state;
    if (this._restoring) return false;
    if (state.mode !== 'flight') return false;
    if (this._playerDead) return false; // death/respawn pending (combat signals via events)
    const pending = this._autosavePending;
    if (pending || this._autosaveInFlight) {
      // A forced checkpoint (undock/jump/respawn) must not be swallowed by a non-forced job waiting
      // for a calm second: promote the pending job in place. Object identity is what the flush
      // chain checks, so the promoted job rides the already-scheduled hop. Force never skips the
      // calm gate; it only skips the debounce and wins this promotion.
      if (pending && !pending.force && options.force && !this._autosaveInFlight) {
        pending.force = true;
        pending.reason = _reason || pending.reason;
        return true;
      }
      return false;
    }
    const now = nowMs();
    if (!options.force && now - this._lastAutosaveAt < AUTOSAVE_DEBOUNCE_MS) return false;
    const job = {
      ...this._writeOwner(AUTOSAVE_SLOT),
      reason: _reason || 'autosave',
      force: !!options.force,
      requestedAt: now,
      requestedSimTime: Number.isFinite(state.simTime) ? state.simTime : 0,
    };
    this._autosavePending = job;
    try {
      if (this._saveStepOpen) job.atStepEnd = true;
      else this._scheduleAutosaveWork(() => this._flushAutosave(job));
      return true;
    } catch (err) {
      this._autosavePending = null;
      const timing = this._saveTiming({
        slot: AUTOSAVE_SLOT,
        reason: job.reason,
        autosave: true,
        started: job.requestedAt,
        ok: false,
        failure: 'schedule_failed',
      });
      this._recordSaveTiming(timing);
      this._emitSaveTimingError(timing);
      return false;
    }
  },

  /** Once-per-run opening autosave; the guard latches only on an accepted request. */
  _requestOpeningAutosave() {
    if (this._openingAutosaveRequested) return false;
    if (!this.requestAutosave('opening', { force: true })) return false;
    this._openingAutosaveRequested = true;
    return true;
  },

  _scheduleAutosaveWork(callback, retry = false, delayMs = undefined) {
    return setTimeout(callback, Number.isFinite(delayMs) ? delayMs : (retry ? 120 : 0));
  },

  /**
   * Calm gate for every automatic autosave: { ok, why }. Cheapest checks first, then ONE pass over
   * the entities (no allocation) for a live hostile ship or drone within AUTOSAVE_CALM_RADIUS_WU.
   * Never throws: partial hosts (no player, no entity table) read as calm so a forced job still runs.
   */
  _autosaveCalm() {
    const state = this.state;
    if (!state) return { ok: true, why: null };
    const phase = state.dockingCorridor && state.dockingCorridor.phase;
    if (phase === 'corridor' || phase === 'capture') return { ok: false, why: 'mid_dock' };
    const ob = state.onboarding;
    if (ob && ob.raid && ob.raid.active && !ob.finished) return { ok: false, why: 'raid' };
    if (!this._hasPlayerEntity() || !state.entities || typeof state.entities.values !== 'function') {
      return { ok: true, why: null };
    }
    const player = state.entities.get(state.playerId);
    const pos = player && player.pos;
    if (!pos) return { ok: true, why: null };
    const px = pos.x;
    const pz = pos.z;
    const limit = AUTOSAVE_CALM_RADIUS_WU * AUTOSAVE_CALM_RADIUS_WU;
    const playerId = state.playerId;
    for (const e of state.entities.values()) {
      if (!e || e.id === playerId || e.alive === false || !e.pos) continue;
      if (e.type !== 'ship' && e.type !== 'drone') continue;
      const dx = e.pos.x - px;
      const dz = e.pos.z - pz;
      if (dx * dx + dz * dz > limit) continue;
      if (isHostileToPlayer(e, player.team, state)) return { ok: false, why: 'hostile' };
    }
    return { ok: true, why: null };
  },

  _flushAutosave(job) {
    if (!job || this._autosavePending !== job || this._autosaveInFlight) return false;
    if (this._saveStepOpen) {
      job.atStepEnd = true;
      return true;
    }
    if (!this._writeOwnerCurrent(job) || this._campaignAutosaveSuppressed()) {
      if (this._autosavePending === job) this._autosavePending = null;
      return false;
    }
    const state = this.state;
    const jumpBusy = state.jump && (state.jump.state === 'CHARGING' || state.jump.state === 'JUMPING');
    if (this._restoring || this._playerDead || jumpBusy || state.mode === 'paused') {
      this._scheduleAutosaveWork(() => this._flushAutosave(job), true);
      return false;
    }
    if (state.mode !== 'flight') {
      this._autosavePending = null;
      return false;
    }

    // Calm gate: every automatic autosave (forced ones too) waits for a calm second.
    if (!this._autosaveCalm().ok) {
      this._scheduleAutosaveWork(() => this._flushAutosave(job), true, AUTOSAVE_CALM_RETRY_MS);
      return false;
    }

    this._autosavePending = null;
    this._autosaveInFlight = true;
    this._activeAutosaveJob = job;
    job.generation = ++this._autosaveGeneration;
    this.bus.emit('save:started', { slot: AUTOSAVE_SLOT, reason: job.reason, autosave: true });
    if (!this._autosaveJobCurrent(job)) return false;
    this._noteWritePending(AUTOSAVE_SLOT, job.reason, true);
    if (!this._hasPlayerEntity()) {
      const timing = this._saveTiming({
        slot: AUTOSAVE_SLOT, reason: job.reason, autosave: true, started: job.requestedAt,
        ok: false, failure: 'no_player', blockingSlicesMs: [0],
      });
      this._autosaveInFlight = false;
      this._activeAutosaveJob = null;
      return this._publishSaveResult(AUTOSAVE_SLOT, null, { ok: false }, timing);
    }


    const capture = {
      blockingSamples: [], serializerTimings: [], captureStartedAtMs: workNowMs(),
    };
    try {
      this._captureSnapshot(job, {}, capture);
    } catch (error) {
      this._reportCaptureFailure(error, AUTOSAVE_SLOT);
      return this._failAutosave(job, error.code === 'invalid_capture_plan' ? error.code : 'serialize_failed',
        capture, workNowMs() - capture.captureStartedAtMs);
    }
    capture.captureEndedAtMs = workNowMs();
    capture.serializeMs = capture.captureEndedAtMs - capture.captureStartedAtMs;
    this._pushAutosaveSlice(capture, 'capture', capture.serializeMs);
    // Only detached data crosses this hop, even when the writer is reconnecting.
    try {
      this._scheduleAutosaveWork(() => this._startAutosaveEncoding(job));
    } catch {
      return this._failAutosave(job, 'schedule_failed', capture);
    }
    return true;
  },

  async _startAutosaveEncoding(job) {
    if (!this._autosaveJobCurrent(job)) return false;
    try {
      if (this._saveClient?.reconnecting) await this._saveClient.reconnecting;
    } catch {
      return this._autosaveJobCurrent(job) && this._failAutosave(job, 'save_worker_failed', job.capture);
    }
    if (!this._autosaveJobCurrent(job)) return false;
    const capture = job.capture;
    const { descriptor, data } = capture;
    const started = nowMs();
    const pending = this._writeSnapshot(descriptor, data);
    capture.workerDispatchMs = nowMs() - started;
    this._pushAutosaveSlice(capture, 'snapshot_dispatch', capture.workerDispatchMs);
    const write = await pending;
    if (!this._autosaveJobCurrent(job)) return false;
    const elapsed = nowMs() - started;
    const timing = this._saveTiming({ ...capture, slot: AUTOSAVE_SLOT, reason: job.reason,
      autosave: true, started: job.requestedAt, writeMs: elapsed, workerRoundtripMs: elapsed,
      bytes: write.bytes, ok: write.ok, failure: write.reason });
    this._autosaveInFlight = false;
    this._activeAutosaveJob = null;
    this._releaseCapture(job);
    if (!this._publishSaveResult(AUTOSAVE_SLOT, descriptor, write, timing)) return false;
    acknowledgeSaveSnapshotBoundary(this._dirtyJournal, capture.snapshotBoundary);
    this.state.save.lastAutosaveAt = this._lastAutosaveAt = nowMs();
    this._lastAutosavePlaytime = descriptor.playtimeS;
    return true;
  },

  _beginRunEpoch(_reason = 'run') {
    this._loggedTemporarySave = false;
    if (this.state && this.state.save) this.state.save.lastRecovery = null;
    this._cancelCeresEntityReferenceRestore();
    this._cancelCeresAttachmentRestore();
    this._cancelActiveAutosave('superseded');
    this._failedAutosavePlaytimeS = null;
    if (this._activePacedSave) this._activePacedSave.superseded = true;
    const current = Number.isSafeInteger(this._runEpoch) ? this._runEpoch : 0;
    this._runEpoch = current + 1;
    this._autosaveGeneration = (Number.isSafeInteger(this._autosaveGeneration)
      ? this._autosaveGeneration : 0) + 1;
    this._openingAutosaveRequested = false;
    this._autosavePending = null;
    if (this._dirtyJournal) {
      if (typeof this._dirtyJournal.reset === 'function') this._dirtyJournal.reset();
      else if (typeof this._dirtyJournal.clear === 'function') this._dirtyJournal.clear();
    }
    this._cancelSaveRequests();
    return this._runEpoch;
  },

  _beginRestoreSequence() {
    this._cancelCeresEntityReferenceRestore();
    this._cancelCeresAttachmentRestore();
    this._cancelActiveAutosave('superseded');
    this._failedAutosavePlaytimeS = null;
    this._openingAutosaveRequested = false;
    const previous = Number.isSafeInteger(this._restoreSequence) ? this._restoreSequence : 0;
    this._restoreSequence = previous + 1;
    this._cancelSaveRequests();
    return this._restoreSequence;
  },

  _cancelActiveAutosave(reason = 'superseded') {
    const job = this._activeAutosaveJob || this._autosavePending;
    this._autosavePending = null;
    if (!job) return false;
    if (this._autosaveInFlight || this._activeAutosaveJob === job) {
      return this._failAutosave(job, reason, job.capture || null);
    }
    const timing = this._saveTiming({
      slot: AUTOSAVE_SLOT,
      reason: job.reason,
      autosave: true,
      started: job.requestedAt,
      ok: false,
      failure: reason,
      blockingSlicesMs: [0],
    });
    this._recordSaveTiming(timing);
    this._emitSaveTimingError(timing);
    return false;
  },

  _autosaveJobCurrent(job) {
    return !!(job && !job.superseded && this._autosaveInFlight
      && job.generation === this._autosaveGeneration
      && job.runEpoch === this._runEpoch);
  },

  _openSaveRequest() {
    const request = this._saveClient?.openRequest(++this._saveWorkerRequestId);
    if (!request) return null;
    this._activeSaveRequests.add(request);
    return request;
  },

  _releaseSaveRequest(request) {
    this._activeSaveRequests.delete(request);
    request.close();
  },

  _cancelSaveRequests() {
    this._abortCaptures();
    for (const request of [...this._activeSaveRequests || []]) request.supersede();
  },

  _requestSaveWorker(type, payload, onResult, onFailure, options = {}) {
    const worker = this._openSaveRequest();
    if (!worker) return false;
    const id = this._saveWorkerRequestId;
    const roundtripStartedAtMs = nowMs();
    let settled = false;
    const finish = (callback, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      this._releaseSaveRequest(worker);
      if (typeof options.onRoundtrip === 'function') {
        try { options.onRoundtrip(Math.max(0, nowMs() - roundtripStartedAtMs)); } catch (error) {}
      }
      callback(value);
    };
    const timeout = setTimeout(() => finish(onFailure, new Error('save_worker_timeout')),
      Number.isFinite(options.timeoutMs) && options.timeoutMs > 0 ? options.timeoutMs : SAVE_WORKER_TIMEOUT_MS);
    worker.supersede = () => finish(onFailure, new Error('superseded'));
    worker.onmessage = (event) => {
      const message = event && event.data;
      if (!message || message.id !== id || message.type === 'error') {
        finish(onFailure, new Error(message && message.reason || 'save_worker_failed'));
        return;
      }
      finish(onResult, message);
    };
    worker.onerror = () => finish(onFailure, new Error('save_worker_failed'));
    try { worker.postMessage({ id, type, payload }); }
    catch (error) { finish(onFailure, error); }
    return true;
  },

  _failAutosave(job, failure, capture, finalSliceMs = 0) {
    const timing = this._saveTiming({
      slot: AUTOSAVE_SLOT,
      reason: job.reason,
      autosave: true,
      started: job.requestedAt,
      serializeMs: capture && capture.serializeMs || 0,
      ok: false,
      failure,
      blockingSlicesMs: [...(capture && capture.blockingSlices || []), finalSliceMs],
      blockingSamples: [
        ...(capture && capture.blockingSamples || []),
        { phase: failure || 'autosave_failure', ms: finalSliceMs },
      ],
      serializerTimings: capture && capture.serializerTimings,
      slowSerializer: capture && capture.slowSerializer,
      workerSetupMs: capture && capture.workerSetupMs,
      workerDispatchMs: capture && capture.workerDispatchMs,
      workerRoundtripMs: capture && capture.workerRoundtripMs,
      captureStartedAtMs: capture && capture.captureStartedAtMs,
      captureEndedAtMs: capture && capture.captureEndedAtMs,
    });
    this._autosaveInFlight = false;
    if (this._activeAutosaveJob === job) this._activeAutosaveJob = null;
    if (job) this._releaseCapture(job);
    return this._publishSaveResult(AUTOSAVE_SLOT, null, { ok: false, reason: failure }, timing);
  },

  // ── load (read a slot) ──────────────────────────────────────────────────────────────────────

  _publishRecovery(receipt) {
    // The save screen is mounted lazily. Keep the last accepted load's receipt
    // on transient save state so title Continue can explain its repair later.
    if (this.state && this.state.save) this.state.save.lastRecovery = { ...receipt };
    this.bus.emit('save:recovered', receipt);
  },

  load(slot, options) { return this.loadAsync(slot, options); },

  restoreBackup(slot) { return this.loadAsync(slot, { backup: true }); },

  // LIFE-34B pin consumption (SAVE-S2 on the live route): an attempt opened
  // on revision R loads exactly R or refuses when an autosave moved the
  // slot. The pin mints at slot selection from the selected card's header
  // (generation + recovery source, presence explicit — an absent slot is
  // distinct from a present null-generation one) and resolves by headers
  // only before restore opens. A caller may supply its own pin via
  // options.revisionPin (the worker restore directive forwards it); the
  // load mints one itself when none arrives.
  _loadRevisionPin(slot, card, backup, campaignId, supplied) {
    if (supplied && typeof supplied === 'object') {
      return Object.freeze({
        slot: typeof supplied.slot === 'string' ? supplied.slot : null,
        campaignId: supplied.campaignId ?? null,
        present: supplied.present === true
          || (supplied.present === undefined && supplied.generation != null),
        generation: supplied.generation ?? null,
        recovery: supplied.recovery === true,
      });
    }
    return Object.freeze({
      slot, campaignId, present: !!card,
      generation: card?.generation ?? null,
      recovery: backup === true || card?.integrity === 'recovery',
    });
  },

  async _resolveLoadRevisionPin(pin, slot, campaignId, backup) {
    if (!pin || pin.slot !== slot) return false;
    if (pin.campaignId != null && pin.campaignId !== campaignId) return false;
    let cards;
    try {
      cards = await this._campaignRequest({ op: 'list', campaignId });
    } catch {
      cards = await this.listSlots();
    }
    const card = cards?.[campaignId + ':' + slot];
    const present = !!card;
    if (present !== pin.present) return false;
    if (!present) return true;
    if ((card.generation ?? null) !== (pin.generation ?? null)) return false;
    return (backup === true || card.integrity === 'recovery') === pin.recovery;
  },

  async loadAsync(slot = 'quick', options = {}) {
    // A bus press arrives already stamped; a direct call is its own press.
    const pressSeq = Number.isSafeInteger(options?.pressSeq) ? options.pressSeq : this._noteLoadPress();
    // A deferred press overtaken while it waited for its paint does nothing and reports nothing.
    if (this._successorLoadPressed(pressSeq, true)) return true;
    const request = { acceptSeq: this._restoreSequence, acceptEpoch: this._runEpoch, acceptPressSeq: pressSeq };
    const stale = () => this._restoreRequestStale(request);
    let reason = 'load_failed';
    try {
      const latest = slot === 'latest';
      const cards = await this.listSlots();
      if (stale()) return true;
      if (latest) slot = selectLatestOccupiedSlot(cards);
      if (!slot) {
        // A successor press during the scan owns the veil: this superseded try
        // settles handled without publishing its stale receipt over it. With no
        // press since entry the sequence still matches and the receipt publishes.
        if (this._successorLoadPressed(pressSeq, true)) return true;
        // A future or damaged campaign is excluded from Continue. Say which it is,
        // rather than telling the player no save exists.
        const reasons = new Set(Object.values(cards).map(card => card.reason));
        this._handBackDisplacedMode();
        this.bus.emit('save:error', { slot: 'latest', reason: reasons.has('newer_version') ? 'newer_version'
          : reasons.has('damaged') ? 'damaged' : 'no_save' });
        return false;
      }
      const address = slotAddress(slot, this._campaignId);
      const card = cards[address.campaignId + ':' + address.slot];
      const backup = options?.backup || card?.integrity === 'recovery';
      const pin = this._loadRevisionPin(address.slot, card, backup, address.campaignId, options?.revisionPin);
      const prepared = await this._readCampaign(slot, { backup, savedAt: options?.savedAt });
      if (stale()) return true;
      if (prepared.ok) {
        // A successor press during the scan owns the veil — same fence as the
        // no-save tail above and the failure tail below. Without it this
        // finishing op emits envelopePrepared over the successor and opens a
        // session whose bump silently consumes the successor's pre-open
        // stamp as seq-stale (nowhere for a rollback record to rebase it).
        if (this._successorLoadPressed(pressSeq, true)) return true;
        // Resolve the pinned revision by headers only, before restore opens:
        // a concurrent autosave that moved the slot fails this attempt
        // cleanly (save:error below, old world intact) instead of loading
        // bytes the attempt never opened.
        const pinned = await this._resolveLoadRevisionPin(pin, address.slot, address.campaignId, backup)
          .catch(() => false);
        if (stale()) return true;
        if (!pinned) {
          reason = 'save_changed';
        } else {
          if (this._successorLoadPressed(pressSeq, true)) return true;
          // A damaged file has no date to compare, so name one from the campaign being continued.
          const skipped = (latest || options?.continued) && (Object.values(cards).filter(row => row.reason
            && compareOccupiedSlotNewestFirst(row, card) < 0).sort(compareOccupiedSlotNewestFirst)[0]
            || Object.values(cards).find(row => row.reason === 'damaged' && row.campaignId === address.campaignId));
          this.bus.emit('save:envelopePrepared', { slot, data: prepared.data });
          const ok = await this._restorePreparedEnvelopeAsync(prepared, slot, {
            ...request, campaignId: address.campaignId, recovered: prepared.recovery,
            ...(skipped && { skippedNewer: { slot: skipped.slot, reason: skipped.reason } }),
          });
          if (ok && prepared.recovery && request.acceptEpoch === this._runEpoch
            && this._restoreSequence === request.acceptSeq + 1) {
            this._publishRecovery({ slot, source: 'previous_generation', promoted: false,
              recoveredSavedAt: prepared.env.savedAt, recoveredVersion: prepared.env.version });
          }
          return ok;
        }
      } else {
        reason = prepared.reason;
      }
    } catch (error) {
      if (stale()) return true;
      if (error.message === 'Damaged save') reason = 'checksum';
      else if (!this._campaignId && slot === 'quick') reason = 'no_save';
    }
    if (this._successorLoadPressed(pressSeq, true)) return true;
    this._handBackDisplacedMode();
    this.bus.emit('save:error', { slot, reason });
    return false;
  },

  _prepareEnvelopeStringAsync(raw) {
    if (!raw) return Promise.resolve({ ok: false, reason: 'no_save' });
    if (typeof raw !== 'string') return Promise.resolve({ ok: false, reason: 'parse_failed' });
    const bytes = saveImportByteLength(raw);
    if (bytes > SAVE_IMPORT_MAX_BYTES) {
      return Promise.resolve(importLimitFailure('import_too_large', SAVE_IMPORT_MAX_BYTES, bytes));
    }
    const prepareWithoutWorker = async () => {
      if (!isGzippedSaveText(raw)) return this._prepareEnvelopeStringYielded(raw);
      const decoded = await decodeSaveEnvelopeText(raw);
      if (!decoded.ok) return decoded;
      const prepared = await this._prepareEnvelopeStringYielded(decoded.text);
      if (prepared.ok) {
        if (decoded.profile != null && prepared.env && typeof prepared.env === 'object') {
          prepared.env.profile = decoded.profile;
        }
      }
      return prepared;
    };
    if (typeof this._requestSaveWorker !== 'function') {
      // No-worker lane still paints between the envelope's graph walks.
      return prepareWithoutWorker();
    }
    return new Promise((resolve) => {
      let settled = false;
      const settle = (value) => {
        if (settled) return;
        settled = true;
        resolve(value);
      };
      const accepted = this._requestSaveWorker('restore_prepare',
        { raw, currentVersion: CURRENT_VERSION },
        (message) => settle(message && message.result ? message.result : null),
        () => settle(null),
        // A wedged worker otherwise costs the full 4s encode-sized deadline before the sync
        // fallback even starts — a healthy parse+checksum roundtrip needs well under 2s.
        { timeoutMs: 2500 });
      if (!accepted) settle(null);
    }).then(async (prepared) => {
      if (!prepared) return prepareWithoutWorker();
      if (!prepared.ok) return { ok: false, reason: prepared.reason || 'load_failed' };
      try {
        return await this._prepareValidatedEnvelope(prepared);
      } catch (err) {
        return { ok: false, reason: 'load_failed', error: err };
      }
    });
  },

  /** Parse + validate + migrate a raw JSON string, then restore. Shared by load() and import. */
  loadEnvelopeFromString(raw, slot, options = {}) {
    // FB-093 — a compressed string cannot decode synchronously; the async lane restores it
    // with the same save:error/save:loaded contract and resolves to the same bool.
    if (typeof raw === 'string' && isGzippedSaveText(raw)) {
      return this._loadEnvelopeFromStringAsync(raw, slot, options);
    }
    // Keep the O(1) rejects synchronous — importString still answers literal `false`
    // for them (byte-cap/pre-parse pins). The deep walks (parse → preflight →
    // checksum → migrate → normalize) ride the same sliced async lane the gzip leg
    // and slot loads already take, so a multi-MB plain import no longer bricks the
    // Save/Load click before deferLoadedGameRestore can even paint progress.
    if (!raw || typeof raw !== 'string' || saveImportByteLength(raw) > SAVE_IMPORT_MAX_BYTES) {
      const prepared = this._prepareEnvelopeString(raw);
      this.bus.emit('save:error', {
        slot,
        reason: prepared.reason,
        ...(prepared.limit != null ? { limit: prepared.limit } : {}),
        ...(prepared.actual != null ? { actual: prepared.actual } : {}),
      });
      return false;
    }
    return this._loadEnvelopeFromStringAsync(raw, slot, options);
  },

  async _loadEnvelopeFromStringAsync(raw, slot, options = {}) {
    // NXI-234, same stamp the Continue lane applies: the worker decode spans real frames, and a
    // newer restore may commit inside that window. A candidate stamped before that commit must
    // not overwrite the newer run — the guard lives at the destructive boundary so the same
    // check also fires when this request was queued mid-restore and drained later.
    // An import is a press-like act (the save screen's chosen file/slot), so it
    // notes its own press exactly like loadAsync: a second press during the
    // scan fences this attempt's emit, while an unpressed failure still owns
    // its receipt on sequence equality.
    const pressSeq = this._noteLoadPress();
    const acceptSeq = this._restoreSequence;
    const acceptEpoch = this._runEpoch;
    const request = { acceptSeq, acceptEpoch, acceptPressSeq: pressSeq };
    const prepared = await this._prepareEnvelopeStringAsync(raw);
    if (this._restoreRequestStale(request)) return prepared.ok && options.requireCommit !== true;
    if (!prepared.ok) {
      if (prepared.reason === 'superseded') return false;
      if (!this._successorLoadPressed(pressSeq, true)) {
        this._handBackDisplacedMode();
        this.bus.emit('save:error', {
          slot,
          reason: prepared.reason,
          ...(prepared.limit != null ? { limit: prepared.limit } : {}),
          ...(prepared.actual != null ? { actual: prepared.actual } : {}),
        });
      }
      return false;
    }
    // Success twin of the failure fence above and the loadAsync fence at its
    // scan tail: a successor press during the prepare scan owns the veil, so
    // this finishing import must not open over it — its open bump would
    // seq-stale-drop the successor's pre-open stamp with no rollback record
    // (success leaves none) to rebase it.
    if (this._successorLoadPressed(pressSeq, true)) return options.requireCommit !== true;
    return this._restorePreparedEnvelopeAsync(prepared, slot, {
      ...request, campaignId: options.campaignId, importProfile: prepared.env?.profile, requireCommit: options.requireCommit === true,
    });
  },

  /** Validate an already-parsed envelope and restore it (atomic: validate before destructive work). */
  loadEnvelope(env, slot) {
    slot = slot || (env && env.slot) || 'quick';
    const prepared = this._prepareEnvelope(env);
    if (!prepared.ok) {
      this.bus.emit('save:error', {
        slot,
        reason: prepared.reason,
        ...(prepared.limit != null ? { limit: prepared.limit } : {}),
        ...(prepared.actual != null ? { actual: prepared.actual } : {}),
      });
      return false;
    }
    return this._restorePreparedEnvelope(prepared, slot, { importProfile: prepared.env?.profile });
  },

  /** Pure validation/migration preparation shared by normal load, recovery, and write verification. */
  _prepareEnvelopeString(raw) {
    if (!raw) return { ok: false, reason: 'no_save' };
    if (typeof raw !== 'string') return { ok: false, reason: 'parse_failed' };
    const bytes = saveImportByteLength(raw);
    if (bytes > SAVE_IMPORT_MAX_BYTES) {
      return importLimitFailure('import_too_large', SAVE_IMPORT_MAX_BYTES, bytes);
    }
    if (isGzippedSaveText(raw)) {
      return { ok: false, reason: 'compressed_envelope' };
    }
    let env;
    try { env = JSON.parse(raw); }
    catch (err) { return { ok: false, reason: 'parse_failed' }; }
    return this._prepareEnvelope(env);
  },

  /**
   * Yielded fallback twin of _prepareEnvelopeString for _prepareEnvelopeStringAsync's no-worker
   * lane: same sequence (parse → preflight → checksum → clone+migrate → normalize) with a frame
   * yield between the object-graph walks so the loading shell paints on a mature save. Parse and
   * checksum stay atomic — the walks around them are where the yields pay.
   */
  async _prepareEnvelopeStringYielded(raw) {
    if (!raw) return { ok: false, reason: 'no_save' };
    if (typeof raw !== 'string') return { ok: false, reason: 'parse_failed' };
    const bytes = saveImportByteLength(raw);
    if (bytes > SAVE_IMPORT_MAX_BYTES) {
      return importLimitFailure('import_too_large', SAVE_IMPORT_MAX_BYTES, bytes);
    }
    if (isGzippedSaveText(raw)) {
      return { ok: false, reason: 'compressed_envelope' };
    }
    let env;
    try { env = JSON.parse(raw); }
    catch (err) { return { ok: false, reason: 'parse_failed' }; }
    return this._prepareEnvelopeYielded(env);
  },

  async _prepareEnvelopeYielded(env) {
    try {
      if (!env || env.fmt !== FMT) return { ok: false, reason: 'bad_format' };
      const versionRead = readSaveVersion(env.version);
      if (!versionRead.ok) return versionRead;
      const ver = versionRead.version;
      if (!env.data || typeof env.data !== 'object') return { ok: false, reason: 'no_data' };

      await this._restoreFrameYield();
      const preflight = preflightSaveImport(env);
      if (!preflight.ok) return preflight;

      if (env.checksum) {
        const computed = fnv1a(safeStringify(env.data));
        if (computed !== env.checksum) return { ok: false, reason: 'checksum' };
      }
      const reason = adventureSaveIssue(env) || preMigrationSaveIssue(env.data);
      if (reason) return { ok: false, reason };
      if (rawSalvageRefusal(env)) return { ok: false, reason: 'invalid_salvage' };
      await this._restoreFrameYield();
      let data = clonePlain(env.data);
      if (!runMigrations(data, ver)) return { ok: false, reason: 'migration_failed' };
      const contentIssue = savedContentIssue(data);
      if (contentIssue) return { ok: false, reason: contentIssue };
      await this._restoreFrameYield();
      const normalized = normalizeRestorableData(this, data);
      if (!normalized.ok) return { ok: false, reason: normalized.reason };
      return { ok: true, env, data, version: ver };
    } catch (err) {
      return { ok: false, reason: 'load_failed', error: err };
    }
  },

  _prepareEnvelope(env, { detached = false } = {}) {
    try {
      if (!env || env.fmt !== FMT) return { ok: false, reason: 'bad_format' };
      const versionRead = readSaveVersion(env.version);
      if (!versionRead.ok) return versionRead;
      const ver = versionRead.version;
      if (!env.data || typeof env.data !== 'object') return { ok: false, reason: 'no_data' };

      // Bound the complete parsed graph before checksum serialization, migrations, or clonePlain
      // recursion. No restore has started at this point, so a rejected envelope leaves live state
      // untouched even when it contains an oversized persistent-entity list.
      const preflight = preflightSaveImport(env);
      if (!preflight.ok) return preflight;

      // Checksum is over the stored (pre-migration) data shape; verify before migrating.
      if (env.checksum) {
        const computed = fnv1a(safeStringify(env.data));
        if (computed !== env.checksum) return { ok: false, reason: 'checksum' };
      }

      // Caller-owned imports still need isolation. Rollback already owns this snapshot.
      const reason = !detached && (adventureSaveIssue(env) || preMigrationSaveIssue(env.data));
      if (reason) return { ok: false, reason };
      if (rawSalvageRefusal(env)) return { ok: false, reason: 'invalid_salvage' };
      const data = detached ? env.data : clonePlain(env.data);
      if (!runMigrations(data, ver)) return { ok: false, reason: 'migration_failed' };
      const contentIssue = savedContentIssue(data);
      if (contentIssue) return { ok: false, reason: contentIssue };
      const normalized = normalizeRestorableData(this, data, { rollback: detached });
      if (!normalized.ok) return { ok: false, reason: normalized.reason };
      return { ok: true, env, data, version: ver };
    } catch (err) {
      return { ok: false, reason: 'load_failed', error: err };
    }
  },

  // Press sequence fences a failed restore's tail against a newer press: a load/new-game
  // request landing while a restore runs increments this counter in the press task itself
  // (before any await can defer it), so the tail can tell "superseded mid-restore" apart
  // from a genuine failure of the current owner. Equality is the only read — counts differ.
  _noteLoadPress() {
    this._loadPressSeq = (Number.isSafeInteger(this._loadPressSeq) ? this._loadPressSeq : 0) + 1;
    return this._loadPressSeq;
  },

  // `stamped`: the caller holds its own press stamp, so the counter alone decides. A queued
  // transition is not evidence of a newer press there: an older New Game still waiting behind
  // a restore must not silence the newest Continue (the Continue replaces it in the queue).
  _successorLoadPressed(pressSeq, stamped = false) {
    if (Number.isSafeInteger(pressSeq) && (this._loadPressSeq ?? 0) !== pressSeq) return true;
    return !stamped && this._pendingRunTransition != null;
  },

  // A superseded failure leaves the displaced pre-'loading' mode for the newer press, which
  // inherits it at session open or hands it back from its own failure. Once the newest press
  // has itself settled failed, nobody else will, so an older failure hands the mode back.
  _modeOwnedBySuccessor(pressSeq) {
    return this._successorLoadPressed(pressSeq) && this._loadPressSettled !== this._loadPressSeq;
  },

  // The newest press settled failed: hand the displaced mode back now, unless an older
  // session is still open (its own failure tail hands it back, seeing this press settled).
  _handBackDisplacedMode() {
    this._loadPressSettled = this._loadPressSeq;
    if (!this._restoring) this._restoreStrandedLoadMode();
  },

  // A stamped claim (loadAsync / import lane) carries the press it noted at
  // entry, so its failure tail fences against its own press — never the
  // session singleton a later successor's session may have overwritten.
  // Unstamped internal claims keep the session snapshot taken at open.
  _claimPressSeq(options) {
    if (options && Number.isSafeInteger(options.acceptPressSeq)) return options.acceptPressSeq;
    return Number.isSafeInteger(this._restoreSessionPressSeq) ? this._restoreSessionPressSeq : null;
  },

  // Restore sequence fences loads against other loads; run epoch fences them against New
  // Game and temporary launches. Both are needed because new-game does not open a restore.
  _restoreRequestStale(options = {}) {
    const seqStale = options.acceptSeq != null && options.acceptSeq !== this._restoreSequence;
    const epochStale = options.acceptEpoch != null && options.acceptEpoch !== this._runEpoch;
    if (!seqStale || epochStale) return epochStale;
    // Rebase across a failure-tail rollback bump: the only session that
    // opened since this claim was stamped is the rollback serving a failure
    // this claim's press superseded (recorded in _handleLoadFailure*). The
    // claim is still the latest press and no session has opened since the
    // rollback, so the bump does not make it stale. A committed successor
    // necessarily pressed later (counter moved past the claim) or opened
    // without a rollback record, so it still fences the claim here.
    const record = this._lastSupersededRollback;
    return !(record && Number.isSafeInteger(record.pressSeq)
      && Number.isSafeInteger(options.acceptPressSeq)
      && options.acceptPressSeq === this._loadPressSeq
      && options.acceptPressSeq > record.pressSeq
      && options.acceptSeq < record.throughSequence
      && this._restoreSequence === record.throughSequence);
  },

  // Stamped-claim fence for the post-scan awaits (rollback capture, locale):
  // sequence equality alone misses a successor press that landed pre-open
  // during the await, while no session has bumped the sequence yet. A
  // rebased successor is still the latest press, so it passes; unstamped
  // claims keep their sequence-only semantics. The press clause fences any
  // press newer than this claim's stamp UNLESS the claim already won the
  // deferral queue as the latest press (queueWonAsLatest, captured at defer
  // time): a press landing during that claim's own await/scan/yield, before
  // it ever queued, fences it here; a press landing during its queue wait
  // must not retroactively fence the queue winner — it fences at its own
  // seq gates once the winner commits (its acceptSeq predates the winner's
  // open bump, with no rollback record to rebase across a plain success).
  _stampedClaimSuperseded(options) {
    return this._restoreRequestStale(options)
      || (options?.queueWonAsLatest !== true
        && Number.isSafeInteger(options?.acceptPressSeq)
        && this._loadPressSeq !== options.acceptPressSeq);
  },

  _commitImportedProfile(result, slot, options, request) {
    // A parsed candidate owns no profile writes. Commit only after its world finished,
    // including native reconciliation; a successor may run before the await resumes.
    if (options.rollback === true || result?.restored !== true || result.superseded === true || result.queued
      || request.acceptEpoch !== this._runEpoch
      || this._restoreSequence > request.acceptSeq + 1) return false;
    if (options.campaignId) {
      this._campaignId = options.campaignId;
      this._currentFile = slotAddress(slot, options.campaignId).slot;
    }
    if (options.importProfile != null) this._importProfileSideBags({ profile: options.importProfile }, slot);
    return true;
  },

  _restorePreparedEnvelope(prepared, slot, options = {}) {
    const rollbackAttempt = options.rollback === true;
    // No _rollbackInProgress drop here: a rollback session holds _restoring,
    // so the defer queue below owns successors arriving mid-rollback, and a
    // successor drained by the rollback's own close must not re-block on the
    // flag its _handleLoadFailure finally has not cleared yet.

    // NXI-234: a request stamped before a newer restore committed is stale — it resolves
    // handled without touching the newer world. Checked on every entry, including the
    // deferred re-run below, because the queue only survives until a session closes.
    if (!rollbackAttempt && this._restoreRequestStale(options)) {
      return options.requireCommit !== true;
    }

    // SFQ-B223: a load arriving inside the restore window defers whole — the deferred call
    // re-runs this full path, so its rollback snapshot reads the now-restored world instead
    // of being captured half-restored here and discarded. Rollback restores are internal and
    // must never defer.
    if ((this._restoring || this._rollbackInProgress) && !rollbackAttempt) {
      const queued = this.deferRunTransition(() => {
        if (!this._restoring) this._rollbackInProgress = false;
        try {
          return this._restorePreparedEnvelope(prepared, slot, options);
        } catch (error) {
          console.error('[save] deferred restore failed', error);
          if (!this._successorLoadPressed(this._claimPressSeq(options))) {
            this.bus.emit('save:error', { slot, reason: 'load_failed' });
          }
          return { restored: false, slot, error: true };
        }
      });
      // Same drop window as the async twin: queued only while _restoring, so
      // a rollback-tail arrival must fall through rather than report handled
      // for a restore that will never run.
      if (queued) return true;
    }

    let rollbackSnapshot = null;
    if (!rollbackAttempt && this._hasPlayerEntity()) {
      try {
        rollbackSnapshot = this._captureRollbackSnapshot();
      } catch (err) {
        console.error('[save] rollback snapshot failed', err);
        if (options.emitError !== false && !this._successorLoadPressed(this._claimPressSeq(options))) {
          this._handBackDisplacedMode();
          this.bus.emit('save:error', {
            slot,
            reason: 'restore_prepare_failed',
            rollback: 'unavailable',
            error: restoreErrorMessage(err),
          });
        }
        return false;
      }
    } else if (!rollbackAttempt) {
      // Loading from the title/menu has no live player run to preserve. The target restore remains
      // allowed, but a later failure is reported as having no rollback target rather than trying to
      // manufacture a synthetic player save for an otherwise empty state.
      rollbackSnapshot = { notNeeded: true };
    }

    const commitRequest = { acceptSeq: this._restoreSequence, acceptEpoch: this._runEpoch };
    try {
      const result = this._restore(prepared.data, slot, {
        ...options,
        rollbackSnapshot,
      });
      // A nested restore may be intentionally queued by the active route. It has not failed and
      // the existing deferral contract still reports the outer request as accepted.
      if (result && result.queued) return true;
      // Same one step later: the outer destructive error was superseded by a drained newer route,
      // so there is no failure to report. Returning false here would misread a legitimate preemption
      // as a failed load (and the lab harness would file it as infra).
      if (result && result.restored === false) return result.superseded === true;
      this._commitImportedProfile(result, slot, options, commitRequest);
      return true;
    } catch (err) {
      return this._handleLoadFailure(err, slot, options, rollbackSnapshot, rollbackAttempt);
    }
  },

  // Shared failure tail for both envelope restore lanes: report, then one rollback attempt
  // against the pre-restore snapshot when one exists. Rollback rides the caller's own lane —
  // the async Continue path's second failure chunks the rollback the same as the first.
  _handleLoadFailure(err, slot, options, rollbackSnapshot, rollbackAttempt) {
    const marker = rollbackSnapshot;
    if (marker && marker.deferred === true) {
      if (!marker.resolved && marker.error) {
        return this._deferredCaptureFailure(slot, options, marker.error);
      }
      rollbackSnapshot = marker.resolved;
    }
    const failure = this._beginLoadFailure(err, slot, options, rollbackSnapshot, rollbackAttempt);
    if (failure === null) return false;
    let rollbackError = null;
    this._rollbackInProgress = true;
    // The rollback session bumps _restoreSequence at open. Record the bump
    // (predicted +1; the rollback session stamps the actual value into this
    // record at open — see _openRestoreSession) so _restoreRequestStale can
    // rebase a press-successor of this failure across it instead of dropping
    // it. Never correct the record after _restore returns: the rollback
    // session's close drains a deferred successor synchronously, and that
    // successor's own open bump would be recorded instead of the rollback's.
    const rollbackRecord = { pressSeq: failure.pressSeq, throughSequence: this._restoreSequence + 1 };
    this._lastSupersededRollback = rollbackRecord;
    try {
      const rollbackResult = this._restore(rollbackSnapshot.data, rollbackSnapshot.slot, {
        rollback: true,
        emitError: false,
        rollbackSnapshot: null,
        supersededRollbackRecord: rollbackRecord,
      });
      if (!rollbackResult || rollbackResult.restored !== true) {
        throw new Error('rollback_restore_incomplete');
      }
    } catch (rollbackErr) {
      rollbackError = rollbackErr;
    } finally {
      this._rollbackInProgress = false;
    }
    // An open that failed before stamping its bump leaves only the predicted
    // throughSequence on the record: invalidate it so a later unrelated bump
    // to the same value cannot rebase a stale claim across this failure.
    if (!rollbackRecord.stamped && this._lastSupersededRollback === rollbackRecord) {
      this._lastSupersededRollback = null;
    }
    this._endLoadFailure(failure, rollbackError);
    return false;
  },

  // Async twin: identical contract, but the rollback restore awaits a frame boundary between
  // chunks so a double-failure on the Continue lane stays paintable instead of re-running the
  // whole restore as one uninterruptible block behind the veil.
  async _handleLoadFailureAsync(err, slot, options, rollbackSnapshot, rollbackAttempt) {
    const marker = rollbackSnapshot;
    if (marker && marker.deferred === true) {
      if (!marker.resolved && marker.error) {
        return this._deferredCaptureFailure(slot, options, marker.error);
      }
      rollbackSnapshot = marker.resolved;
    }
    const failure = this._beginLoadFailure(err, slot, options, rollbackSnapshot, rollbackAttempt);
    if (failure === null) return false;
    let rollbackError = null;
    this._rollbackInProgress = true;
    // Same open-stamp contract as the sync twin: the rollback session stamps
    // this record at open, before its close-drain can bump past it.
    const rollbackRecord = { pressSeq: failure.pressSeq, throughSequence: this._restoreSequence + 1 };
    this._lastSupersededRollback = rollbackRecord;
    try {
      const rollbackResult = await this._restoreAsync(rollbackSnapshot.data, rollbackSnapshot.slot, {
        rollback: true,
        emitError: false,
        rollbackSnapshot: null,
        supersededRollbackRecord: rollbackRecord,
      });
      if (!rollbackResult || rollbackResult.restored !== true) {
        throw new Error('rollback_restore_incomplete');
      }
    } catch (rollbackErr) {
      rollbackError = rollbackErr;
    } finally {
      this._rollbackInProgress = false;
    }
    // Same open-stamp invalidation as the sync twin: a prediction whose
    // session never opened must not survive to rebase a later claim.
    if (!rollbackRecord.stamped && this._lastSupersededRollback === rollbackRecord) {
      this._lastSupersededRollback = null;
    }
    this._endLoadFailure(failure, rollbackError);
    return false;
  },

  // A deferred rollback capture that refused inside the opened session reports the same
  // pre-destructive receipt the eager capture arm emits: the restore closed before any
  // chunk ran, so the world is intact and there is nothing to roll back to.
  _deferredCaptureFailure(slot, options, captureError) {
    console.error('[save] rollback snapshot failed', captureError);
    if (!this._successorLoadPressed(this._claimPressSeq(options)) && options.emitError !== false) {
      this._handBackDisplacedMode();
      this.bus.emit('save:error', {
        slot,
        reason: 'restore_prepare_failed',
        rollback: 'unavailable',
        error: restoreErrorMessage(captureError),
      });
    }
    return false;
  },

  // Reports the no-rollback case and returns null, else captures the pre-'loading'-flip mode
  // before the nested rollback session resets the channel at open — a rollback that also
  // fails still owes the player their mode back.
  _beginLoadFailure(err, slot, options, rollbackSnapshot, rollbackAttempt) {
    console.error('[save] load failed', err);
    const pressSeq = this._claimPressSeq(options);
    const successorPressed = this._successorLoadPressed(pressSeq);
    if (rollbackAttempt || !rollbackSnapshot || rollbackSnapshot.notNeeded) {
      if (!successorPressed) this._loadPressSettled = this._loadPressSeq;
      this._restoreStrandedLoadMode(this._modeOwnedBySuccessor(pressSeq));
      if (!successorPressed && options.emitError !== false) {
        this.bus.emit('save:error', {
          slot,
          reason: 'load_failed',
          rollback: rollbackAttempt ? 'failed' : 'not_needed',
          error: restoreErrorMessage(err),
          ...(this._temporaryCampaignState ? { temporarySession: true } : null),
          // SFQ-B228: the damaged save region, when the restore walk could name one.
          ...(err && err.region ? { region: err.region } : null),
        });
      }
      return null;
    }
    const strandedMode = this._restoreModeBeforeLoading;
    this._restoreModeBeforeLoading = null;
    return { err, slot, options, strandedMode, pressSeq, runEpoch: this._runEpoch };
  },

  _endLoadFailure(failure, rollbackError) {
    const { err, slot, options, strandedMode } = failure;
    // Re-checked here, after the rollback await: a press landing during the rollback
    // supersedes this failure exactly as one landing during the restore does.
    const successorPressed = this._successorLoadPressed(failure.pressSeq);
    if (!successorPressed) this._loadPressSettled = this._loadPressSeq;
    // A failed rollback leaves mode 'loading' stranded exactly like the no-rollback case —
    // the nested session discarded the outer capture at open, so hand the local copy back.
    // A New Game started meanwhile (epoch moved) owns the screen. A newer load that has not
    // settled inherits the mode instead (its open keeps the channel while mode is 'loading').
    if (rollbackError && strandedMode != null && this.state.mode === 'loading'
      && failure.runEpoch === this._runEpoch) {
      if (this._restoring || this._modeOwnedBySuccessor(failure.pressSeq)) {
        if (this._restoreModeBeforeLoading == null) this._restoreModeBeforeLoading = strandedMode;
      } else {
        this._restoreModeBeforeLoading = null;
        this.state.mode = strandedMode;
        this.bus.emit('mode:changed', { mode: strandedMode, previousMode: 'loading' });
      }
    }
    if (!successorPressed && options.emitError !== false) {
      const payload = {
        slot,
        reason: 'load_failed',
        rollback: rollbackError ? 'failed' : 'restored',
        error: restoreErrorMessage(err),
        ...(this._temporaryCampaignState ? { temporarySession: true } : null),
        // SFQ-B228: the damaged save region, when the restore walk could name one.
        ...(err && err.region ? { region: err.region } : null),
        // INF-091: a failed Continue-load still names the dead newer slot it resolved past.
        ...(options.skippedNewer ? { skippedNewer: options.skippedNewer } : null),
      };
      if (rollbackError) payload.rollbackError = restoreErrorMessage(rollbackError);
      this.bus.emit('save:error', payload);
    }
  },

  // A chunk-level throw after the 'loading' flip leaves state.mode stranded — the veil
  // gate holds forever and the title stage is suppressed permanently. Without a rollback
  // (title-screen Continue) nothing else recovers it, so hand the mode back here.
  // `ownedBySuccessor`: a newer press owns the veil, so the mode stays with the channel for it.
  _restoreStrandedLoadMode(ownedBySuccessor = false) {
    if (ownedBySuccessor) return;
    const strandedMode = this._restoreModeBeforeLoading;
    this._restoreModeBeforeLoading = null;
    if (strandedMode != null && this.state.mode === 'loading') {
      this.state.mode = strandedMode;
      this.bus.emit('mode:changed', { mode: strandedMode, previousMode: 'loading' });
    }
  },

  // Async twin of _restorePreparedEnvelope for the Continue lane: same rollback contract,
  // same result semantics — the only differences are the chunked _restoreAsync drive and an
  // optionally pre-captured rollback snapshot (captured during the worker roundtrip).
  async _restorePreparedEnvelopeAsync(prepared, slot, options = {}) {
    const rollbackAttempt = options.rollback === true;
    // No _rollbackInProgress drop here (sync twin carries the full note):
    // mid-rollback successors queue below instead of being lost.

    // NXI-234: the worker prepare is the slow leg — a newer load may have committed while it
    // ran. Bail before capturing a rollback snapshot over a world this load must not touch.
    if (!rollbackAttempt && this._restoreRequestStale(options)) {
      return options.requireCommit !== true;
    }

    // SFQ-B223, same rule the sync twin applies: a load arriving inside the restore window
    // defers whole — the deferred call re-runs this full path, so its rollback snapshot reads
    // the now-restored world instead of a half-restored one captured here. Rollback restores
    // are internal and must never defer.
    if ((this._restoring || this._rollbackInProgress) && !rollbackAttempt) {
      let complete = null;
      const pending = options.requireCommit === true ? new Promise(resolve => { complete = resolve; }) : null;
      // Queue-win token, captured NOW at defer time: this claim is the queue
      // winner only if it is still the latest press at this instant. A press
      // already newer than its stamp means it never won as latest — the
      // re-run's press clause must still fence it. A press landing later,
      // during the queue wait, must not fence a winner captured as latest.
      const queueWonAsLatest = Number.isSafeInteger(options.acceptPressSeq)
        && this._loadPressSeq === options.acceptPressSeq;
      const queued = this.deferRunTransition(async () => {
        if (!this._restoring) this._rollbackInProgress = false;
        try {
          const accepted = await this._restorePreparedEnvelopeAsync(prepared, slot, { ...options, deferredReRun: true, queueWonAsLatest });
          if (complete) complete(accepted === true);
          return accepted;
        } catch (error) {
          console.error('[save] deferred restore failed', error);
          if (!this._successorLoadPressed(this._claimPressSeq(options))) {
            this.bus.emit('save:error', { slot, reason: 'load_failed' });
          }
          if (complete) complete(false);
          return { restored: false, slot, error: true };
        }
      }, complete ? () => {
        options.onDeferredSuperseded?.();
        complete(false);
      } : null);
      // Slot requests report that the route was handled. Import's UI success means
      // committed: wait for the winning queued restore, or settle false if replaced.
      if (queued) return pending || true;
      // deferRunTransition only queues while _restoring: in the rollback-tail
      // window (_rollbackInProgress set, its session already closed) the
      // callback is dropped, and a requireCommit pending would never settle.
      // Fall through instead — the rollback world is closed, so the capture
      // below reads exactly the state a drained re-run would read.
    }

    let rollbackSnapshot = null;
    let rollbackSnapshotError = null;
    if (!rollbackAttempt) {
      if (Object.prototype.hasOwnProperty.call(options, 'rollbackSnapshot')) {
        rollbackSnapshot = options.rollbackSnapshot;
        rollbackSnapshotError = options.rollbackSnapshotError || null;
      } else if (this._hasPlayerEntity()) {
        if (this._frozenTickBoundary()) {
          try {
            rollbackSnapshot = await this._captureRollbackSnapshotAsync();
          } catch (err) {
            rollbackSnapshotError = err;
          }
        } else {
          // Same deferral contract as loadAsync's live-sim lane — the atomic capture
          // used to run here on this task regardless of caller.
          rollbackSnapshot = { deferred: true };
        }
      } else {
        rollbackSnapshot = { notNeeded: true };
      }
      if (rollbackSnapshotError) {
        // Only a committed successor (sequence-stale) settles this capture
        // failure handled. A merely-pressed successor fences the emit below
        // (via _successorLoadPressed) but this claim still settles failed,
        // mirroring the sync capture site and _deferredCaptureFailure.
        if (this._restoreRequestStale(options)) return options.requireCommit !== true;
        console.error('[save] rollback snapshot failed', rollbackSnapshotError);
        if (options.emitError !== false && !this._successorLoadPressed(this._claimPressSeq(options))) {
          this._handBackDisplacedMode();
          this.bus.emit('save:error', {
            slot,
            reason: 'restore_prepare_failed',
            rollback: 'unavailable',
            error: restoreErrorMessage(rollbackSnapshotError),
          });
        }
        return false;
      }
    }

    if (!rollbackAttempt && this._stampedClaimSuperseded(options)) return options.requireCommit !== true;
    const commitRequest = { acceptSeq: this._restoreSequence, acceptEpoch: this._runEpoch };
    try {
      // Test seams stub the synchronous _restore twin alone; honoring it keeps those
      // contracts identical across sync/async lanes (a stubbed _restoreAsync wins first).
      const restoreLane = this._restoreAsync !== CANONICAL_SAVE_RESTORE_ASYNC
        ? this._restoreAsync
        : this._restore !== CANONICAL_SAVE_RESTORE ? this._restore : this._restoreAsync;
      const result = await restoreLane.call(this, prepared.data, slot, {
        ...options,
        rollbackSnapshot,
      });
      if (result && result.queued) return options.requireCommit !== true;
      if (result && result.restored === false) return options.requireCommit !== true && result.superseded === true;
      const committed = this._commitImportedProfile(result, slot, options, commitRequest);
      return options.requireCommit === true ? committed : true;
    } catch (err) {
      try {
        return await this._handleLoadFailureAsync(err, slot, options, rollbackSnapshot, rollbackAttempt);
      } catch (handleErr) {
        // The failure tail itself threw (a throwing listener on its emits, a
        // stubbed _beginLoadFailure): the route still settles failed here,
        // never rejects out of the envelope into the loadAsync/import
        // caller. The receipt is the plain fenced load_failed the deferred
        // wrapper emits for the same escape — no _begin/_end payload keys.
        console.error('[save] load failure handling failed', handleErr);
        if (options.emitError !== false && !this._successorLoadPressed(this._claimPressSeq(options))) {
          this._handBackDisplacedMode();
          this.bus.emit('save:error', { slot, reason: 'load_failed' });
        }
        return false;
      }
    }
  },

  /** Capture a fully prepared, independent envelope before the first destructive restore step. */
  _captureRollbackSnapshot() {
    const state = this.state;
    const slot = state && state.save && state.save.currentSlot
      ? state.save.currentSlot
      : 'quick';
    const previousStrict = this._rollbackCaptureActive;
    this._rollbackCaptureActive = true;
    let data;
    try {
      // The rollback copy is consumed in memory and never written, so it carries no checksum:
      // _prepareEnvelope only verifies env.checksum when one is present, and a checksum over
      // self-produced data is a tautology. serialize() remains the write-path envelope builder.
      data = this.serializeData();
    } finally {
      this._rollbackCaptureActive = previousStrict;
    }
    if (!data || typeof data !== 'object') throw new Error('rollback_snapshot_empty');
    const prepared = this._prepareEnvelope({
      fmt: FMT,
      version: CURRENT_VERSION,
      savedAt: new Date().toISOString(),
      playtimeS: Math.floor((state && state.meta && state.meta.playtimeS) || 0),
      slot,
      data,
    }, { detached: true });
    if (!prepared.ok) throw new Error('rollback_snapshot_invalid:' + prepared.reason);
    return { data: prepared.data, slot };
  },

  // Validation may yield, but rollback takes the same atomic projection as a slot.
  async _captureRollbackSnapshotAsync() {
    const state = this.state;
    const slot = state?.save?.currentSlot || 'quick';
    const previousStrict = this._rollbackCaptureActive;
    this._rollbackCaptureActive = true;
    let data;
    try {
      data = this.serializeData();
    } finally {
      this._rollbackCaptureActive = previousStrict;
    }
    if (!data || typeof data !== 'object') throw new Error('rollback_snapshot_empty');
    const env = {
      fmt: FMT,
      version: CURRENT_VERSION,
      savedAt: new Date().toISOString(),
      playtimeS: Math.floor((state && state.meta && state.meta.playtimeS) || 0),
      slot,
      data,
    };
    try {
      const versionRead = readSaveVersion(env.version);
      if (!versionRead.ok) throw new Error('rollback_snapshot_invalid:' + (versionRead.reason || 'version'));
      const ver = versionRead.version;
      // The O(world-graph) validator walk must not fuse to the capture tail in
      // the same task — yield before it like _prepareEnvelopeStringAsync does.
      await this._restoreFrameYield();
      const preflight = preflightSaveImport(env);
      if (!preflight.ok) throw new Error('rollback_snapshot_invalid:' + preflight.reason);
      const migrated = env.data;
      if (!runMigrations(migrated, ver)) throw new Error('rollback_snapshot_invalid:migration_failed');
      await this._restoreFrameYield();
      const normalized = normalizeRestorableData(this, migrated, { rollback: true });
      if (!normalized.ok) throw new Error('rollback_snapshot_invalid:' + normalized.reason);
      return { data: migrated, slot };
    } catch (err) {
      if (err && /^rollback_snapshot_/.test(err.message)) throw err;
      throw new Error('rollback_snapshot_invalid:' + (err && err.message ? err.message : 'load_failed'));
    }
  },

  // Destructive restore. Pre-conditions: data validated + migrated. Order = deps-first (§4.5):
  // pause → clear old mission runtime/transient entities → restore meta/player/cargo/economy/factions/world
  // → spawn the saved player → re-enter the sector (regenerates NPCs/stations/asteroids) →
  // re-apply player pose → restore persistent entities → remap semantic combat state →
  // restore missions/automation/settings → rebuild rng → save:loaded → unpause.
  _restore(data, slot, options = {}) {
    if (this._restoring) {
      const marker = { queued: true, stale: true, slot };
      this.deferRunTransition(() => {
        try {
          return this._restore(data, slot, options);
        } catch (error) {
          console.error('[save] deferred restore failed', error);
          if (!this._successorLoadPressed(this._claimPressSeq(options))) {
            this.bus.emit('save:error', { slot, reason: 'load_failed' });
          }
          return { restored: false, slot, error: true };
        }
      });
      return marker;
    }

    // NXI-234: last gate before the destructive session — a request whose captured generation
    // no longer matches was superseded by a newer committed restore while it waited.
    if (options.rollback !== true && this._restoreRequestStale(options)) {
      return { restored: false, superseded: true, stale: true, slot };
    }

    const deferredMarker = options.rollbackSnapshot && options.rollbackSnapshot.deferred === true
      ? options.rollbackSnapshot : null;
    const s = this._openRestoreSession(data, slot, deferredMarker
      ? Object.assign({}, options, { deferRestoringEmit: true }) : options);
    if (s && s.openFailed === true) {
      if (s.hadPendingRunTransition) {
        return { restored: false, superseded: true, stale: true, slot, drained: s.drainedRunTransition };
      }
      throw s.error;
    }
    if (deferredMarker) {
      // The capture must serialize live state BEFORE the session's save:restoring emit —
      // its listeners wipe tensionDirector.policy, predation bindings, and free-id order,
      // and a rollback that snapshots after them restores the post-wipe world. The sync
      // drive can't pace the capture across frames — the identical atomic capture still
      // lands inside the frozen session, before the first destructive chunk.
      const marker = deferredMarker;
      try {
        marker.resolved = this._captureRollbackSnapshot();
        options.rollbackSnapshot = marker.resolved;
      } catch (error) {
        marker.error = error;
        options.rollbackSnapshot = null;
        return this._closeRestoreSession(s, error);
      }
      this._firePendingRestoringEmit(s);
    }
    const it = this._restoreChunks(s);
    let restoreError = null;
    try {
      while (!it.next().done) { /* chunk boundaries are synchronous in this lane */ }
    } catch (error) {
      restoreError = error;
    }
    return this._closeRestoreSession(s, restoreError);
  },

  // The worker-backed Continue lane runs the identical chunk sequence but awaits a frame
  // boundary between chunks, so the loading shell keeps painting through the sector rebuild
  // instead of freezing behind it. load() drives the same generator with no yields — same
  // code, same order, only the scheduling differs.
  async _restoreAsync(data, slot, options = {}) {
    if (options.rollback !== true && typeof this.helpers?.prepareLocale === 'function') {
      const sequence = this._restoreSequence;
      // Stamped claims fence on _stampedClaimSuperseded: stale-or-successor-
      // press, rebasing across a rollback bump (see _restoreRequestStale's
      // record conjunct — a rebased successor is still the latest press, so
      // the press clause passes it): a raw sequence mismatch here would drop
      // that successor, while stale alone would miss a press that landed
      // pre-open during this await. The raw snapshot only fences unstamped
      // claims, which carry no stamp for the rebase to recognize.
      const supersededDuringLocale = () => this._stampedClaimSuperseded(options)
        || (options.acceptSeq == null && sequence !== this._restoreSequence);
      if (this._restoreRequestStale(options)) {
        return { restored: false, superseded: true, stale: true, slot };
      }
      const profile = this._readProfileSettings?.();
      // Match the existing settings restore precedence: the profile wins over the slot.
      const locale = profile?.locale || data?.settings?.locale || this.state.settings?.locale || 'en-US';
      try {
        await this.helpers.prepareLocale(locale);
      } catch (error) {
        // A rejection after a successor committed is superseded exactly like
        // a resolve then (supersededDuringLocale above). A genuine rejection
        // rethrows into _handleLoadFailureAsync, where _beginLoadFailure
        // fences on this claim's acceptPressSeq.
        if (supersededDuringLocale()) {
          return { restored: false, superseded: true, stale: true, slot };
        }
        throw error;
      }
      if (supersededDuringLocale()) {
        return { restored: false, superseded: true, stale: true, slot };
      }
    }
    if (this._restoring) {
      const marker = { queued: true, stale: true, slot };
      // Same queue-win token as the envelope lane, recaptured at THIS defer:
      // the locale leg above already fenced any press landing during its
      // await, so a claim reaching here was latest when its fence passed —
      // but a re-run of an envelope-deferred claim can be superseded while
      // it waits here, and then it must not keep an older win token.
      const queueWonAsLatest = Number.isSafeInteger(options.acceptPressSeq)
        && this._loadPressSeq === options.acceptPressSeq;
      this.deferRunTransition(() => {
        try {
          // The deferred continuation inherits this lane's pacing contract: the close
          // that drains it can run after the veil cleared, so re-entering the SYNC
          // _restore there would pay the whole generator inside one live-flight frame.
          // Same chunk sequence, just frame-gated like the original request.
          return this._restoreAsync(data, slot, { ...options, deferredReRun: true, queueWonAsLatest }).catch((error) => {
            console.error('[save] deferred restore failed', error);
            if (!this._successorLoadPressed(this._claimPressSeq(options))) {
              this.bus.emit('save:error', { slot, reason: 'load_failed' });
            }
            return { restored: false, slot, error: true };
          });
        } catch (error) {
          console.error('[save] deferred restore failed', error);
          if (!this._successorLoadPressed(this._claimPressSeq(options))) {
            this.bus.emit('save:error', { slot, reason: 'load_failed' });
          }
          return { restored: false, slot, error: true };
        }
      });
      return marker;
    }

    // NXI-234: last gate before the destructive session — a request whose captured generation
    // no longer matches was superseded by a newer committed restore while it waited.
    if (options.rollback !== true && this._restoreRequestStale(options)) {
      return { restored: false, superseded: true, stale: true, slot };
    }

    const deferredMarker = options.rollbackSnapshot && options.rollbackSnapshot.deferred === true
      ? options.rollbackSnapshot : null;
    const s = this._openRestoreSession(data, slot, deferredMarker
      ? Object.assign({}, options, { deferRestoringEmit: true }) : options);
    if (s && s.openFailed === true) {
      if (s.hadPendingRunTransition) {
        return { restored: false, superseded: true, stale: true, slot, drained: s.drainedRunTransition };
      }
      throw s.error;
    }
    if (deferredMarker) {
      // A live-sim caller deferred its O(world) rollback capture to this point — the
      // session's scale-0 freeze + _restoring-gated writes hold the sim still between
      // yields, so the same sliced walk pays it across frames and still completes before
      // the first destructive chunk. It must also land BEFORE the session's save:restoring
      // emit: that event's listeners mutate exactly the fields the capture serializes
      // (tensionDirector.policy, ai predation bindings, free-id order), so a snapshot
      // taken after it restores the post-wipe world, not the one the player left.
      // The marker must resolve to real snapshot data (or a refusal) before the generator
      // runs, or a later chunk failure would consume the marker itself as rollback data.
      const marker = deferredMarker;
      try {
        marker.resolved = await this._captureRollbackSnapshotAsync();
        options.rollbackSnapshot = marker.resolved;
      } catch (error) {
        marker.error = error;
        options.rollbackSnapshot = null;
        return this._closeRestoreSession(s, error);
      }
      this._firePendingRestoringEmit(s);
    }
    const it = this._restoreChunks(s);
    let restoreError = null;
    // Chunks pay a frame boundary only once the last one is at least a frame old — a
    // sub-millisecond chunk costs a whole rAF otherwise (~9+N fixed waits ≈ 160-400 ms of
    // pure scheduling on every Continue), while a heavy chunk still yields at paint cadence.
    let lastRealYieldAt = -Infinity;
    try {
      for (;;) {
        const r = it.next();
        if (r.done) break;
        const t = nowMs();
        if (lastRealYieldAt === -Infinity || t - lastRealYieldAt >= RESTORE_YIELD_SLICE_MS) {
          await this._restoreFrameYield();
          lastRealYieldAt = nowMs();
        }
      }
    } catch (error) {
      restoreError = error;
    }
    this.helpers?.onOperationSlice?.();
    return this._closeRestoreSession(s, restoreError);
  },

  // The Continue bar otherwise sits at its 0.05 seed through the whole chunked restore leg
  // (the async lane already paints a frame between chunks — these emits give that paint real
  // numbers). Same event as the rest of the boot timeline; the sync lane emits identically.
  _reportRestoreProgress(progress, detail) {
    if (!this.bus || typeof this.bus.emit !== 'function') return;
    this.bus.emit('game:loadingProgress', {
      id: 'restoring-save',
      progress,
      label: 'Restoring flight state',
      detail,
      transition: 'continue',
    });
  },

  // The restore slice boundary: the chunk driver spends at most
  // RESTORE_YIELD_SLICE_MS of work between yields, and this resumes the next
  // slice in a separate background task so the loading card paints and worker
  // mirrors post between slices in every realm (main lane and sim worker).
  // Exactly one mechanism resumes the slice — no rAF/timer race.
  _restoreFrameYield() {
    // This task boundary also serves save RPCs, including rollback capture.
    this.helpers?.onOperationSlice?.();
    return new Promise((resolve) => postRestoreTask(resolve));
  },

  _openRestoreSession(data, slot, options) {
    const state = this.state;
    const runEpoch = this._runEpoch;
    // save:restoring resets state.run even when this attempt later fails or rolls back.
    this._retainTemporaryCampaignState();
    this._restoring = true;
    this._restoreSessionPressSeq = Number.isSafeInteger(this._loadPressSeq) ? this._loadPressSeq : 0;
    let timeEffects = null;
    let restoreSource = null;
    try {
    // Recovery rebuilds the previous world inside the failed load. It must never
    // reserve a second title transition or publish a success for that attempt.
    const admitting = options?.rollback !== true;
    const finalizeLoadedGame = admitting && this.helpers && typeof this.helpers.finalizeLoadedGame === 'function'
      ? this.helpers.finalizeLoadedGame
      : null;
    const beginLoadedGameTransition = this.helpers
      && typeof this.helpers.beginLoadedGameTransition === 'function'
      ? this.helpers.beginLoadedGameTransition
      : null;
    // Reserve ownership before any restore event can synchronously start a newer route.
    // The token travels to the async visual finalizer so stale completions become no-ops.
    const transitionToken = admitting && beginLoadedGameTransition ? beginLoadedGameTransition() : null;
    // Per-session channel for the mid-restore 'loading' flip: a chunk-level throw must hand
    // the pre-flip mode back to the failure path, or the veil gate stays armed forever.
    // Opening while still 'loading' means this session displaced a predecessor that never
    // handed its mode back (superseded mid-restore): inherit that mode, since this walk will
    // not flip (and so not record) it again.
    if (state.mode !== 'loading') this._restoreModeBeforeLoading = null;
    timeEffects = createTimeEffects(state); // fixtures may call _restore without init()
    this._beginRestoreSequence();
    restoreSource = `save:restore:${this._restoreSequence}`;
    // A failure-tail rollback stamps its rebase record with the sequence its
    // own session opened at — now, before any chunk or close-drain successor
    // can bump past it. The handler must not correct the record after restore
    // returns: _closeRestoreSession drains a deferred successor synchronously,
    // and that successor's open would otherwise be recorded as the rollback's.
    if (options?.rollback === true && options.supersededRollbackRecord) {
      options.supersededRollbackRecord.throughSequence = this._restoreSequence;
      options.supersededRollbackRecord.stamped = true;
    }
    // A sector:enter tail pending at restore start drains during the restore's early yields
    // while the last live serial still sits on state.world — mint a fresh epoch now so every
    // pre-restore payload mismatches the enterEpoch guards from the first yield onward (the
    // world object itself survives deserialize; only its bags are reset).
    state.enterSerialSeq = (Number(state.enterSerialSeq) || 0) + 1;
    if (state.world && typeof state.world === 'object') state.world.enterSerial = state.enterSerialSeq;
    let pendingRestoringEmit = null;
    if (options && options.deferRestoringEmit === true) {
      // A deferred rollback capture is about to serialize live state inside this frozen
      // session — hold the emit until it resolves: save:restoring listeners wipe exactly
      // the fields the capture reads. The caller fires it via _firePendingRestoringEmit
      // before the first restore chunk; a capture failure closes without it.
      pendingRestoringEmit = { slot, source: restoreSource };
    } else {
      this._emitRestoreStarted({ slot, source: restoreSource }, options);
    }
    // sector:exit slicing is restore-scoped: the world-restore chunk's departure emit
    // parks its listener tail on the bus and the restore's own yields + frame-leftover
    // drains retire it across painted beats. Inside a restore the sim is frozen and
    // exit listeners observe departure only, so the order hazard that forbids exit
    // slicing on live ticks does not apply here. Cleared in _closeRestoreSession.
    if (typeof this.bus.setEmitSliceBudget === 'function') {
      this.bus.setEmitSliceBudget('sector:exit', 8);
      // mode:changed slicing is restore-scoped for the same reason: its ~8
      // listener files are UI/reset-class (veil, pause sync, HUD refresh, radial
      // close, contact-hail/auto-aim reset) — none writes state a later restore
      // leg reads back, and the tails drain at the restore's own yields.
      this.bus.setEmitSliceBudget('mode:changed', 8);
    }
    timeEffects.reset();
    timeEffects.set(restoreSource, { scale: 0 });
    const entityIdRemap = new Map();
    // Exposed on state so the renderer's keep-GPU reattach can translate its retained mesh set
    // (keyed by pre-restore ids) onto the freshly spawned ids instead of rebuilding every boundary.
    state.sessionEntityIdRemap = entityIdRemap;
    // The persistent envelope is authoritative for the durable hulls it carries: publish their
    // worldRecordIds for the sector regen's rematerialize pass, which would otherwise spawn a
    // record-shell twin beside every envelope respawn (D136 — each twin then stamps persistent
    // and the duplicate set re-serializes, compounding every save→load cycle). Cleared in
    // _closeRestoreSession.
    const envelopeRecordIds = new Set();
    const savedPersistentList = data.entities && data.entities.persistent;
    if (Array.isArray(savedPersistentList)) {
      for (const saved of savedPersistentList) {
        const recordId = saved && saved.data && saved.data.worldRecordId;
        if (recordId != null && !ceresWorkfleetEntityRef(saved)) envelopeRecordIds.add(recordId);
      }
    }
    state.restoreEnvelopeRecordIds = envelopeRecordIds.size ? envelopeRecordIds : null;
    state.restoreEnvelopeStations = createCatalogStationRestore(savedPersistentList, data);
    state.restoreGateIds = new Map();
    state.restoreStationPosIds = new Map();
    state.restoreChunkReservedIds = new Set();
    state.restoreRuntimeStamps = new Map();
    for (const saved of savedPersistentList || []) {
      const d = saved && saved.data;
      if (!d) continue;
      if (Number.isSafeInteger(saved.id)) {
        const subset = {};
        for (const key of SAVED_RUNTIME_STAMP_KEYS) {
          if (key in d) subset[key] = clonePlain(d[key]);
        }
        subset._stableKey = stableEntityKeyOf(saved);
        subset._occupantGeneration = Number.isSafeInteger(saved.occupantGeneration) ? saved.occupantGeneration : null;
        state.restoreRuntimeStamps.set(saved.id, subset);
      }
      if (saved.type !== 'station') continue;
      if (d.isGate) {
        state.restoreGateIds.set(`${d.homeSectorId || ''}|${d.gateTo || ''}|${d.isWormhole === true ? 1 : 0}`, saved.id);
        state.restoreChunkReservedIds.add(saved.id);
      } else if (d.stationId == null && saved.pos) {
        state.restoreStationPosIds.set(`${d.homeSectorId || ''}|${Math.round(saved.pos.x)},${Math.round(saved.pos.z)}`, saved.id);
        state.restoreChunkReservedIds.add(saved.id);
      } else if (d.stationId != null) {
        // A named station claims its own number when its sector is built; a rock laid down before a
        // neighbouring sector's turn must not have taken it.
        state.restoreChunkReservedIds.add(saved.id);
      }
    }
    const savedPlayerRow = data.entities && data.entities.player;
    if (savedPlayerRow && savedPlayerRow.data && Number.isSafeInteger(savedPlayerRow.id)) {
      const subset = {};
      for (const key of SAVED_RUNTIME_STAMP_KEYS) {
        if (key in savedPlayerRow.data) subset[key] = clonePlain(savedPlayerRow.data[key]);
      }
      subset._stableKey = stableEntityKeyOf(savedPlayerRow);
      subset._occupantGeneration = Number.isSafeInteger(savedPlayerRow.occupantGeneration) ? savedPlayerRow.occupantGeneration : null;
      state.restoreRuntimeStamps.set(savedPlayerRow.id, subset);
    }
    const reserved = (savedPersistentList || []).filter((s) => s && Number.isSafeInteger(s.id) && s.id > 0 && s.id < Number.MAX_SAFE_INTEGER).map((s) => s.id);
    const savedStationRows = data.entities && Array.isArray(data.entities.stations) ? data.entities.stations : [];
    for (const s of savedStationRows) {
      if (s && Number.isSafeInteger(s.id) && s.id > 0 && s.id < Number.MAX_SAFE_INTEGER) reserved.push(s.id);
    }
    state.restoreReservedEntityIds = reserved.length ? new Set(reserved) : null; // keep saved ids out of sector rebuild
    state.restoreInProgress = true;
    this._restoreStableEntityCarriers = new Map();
    return {
      data, slot, options, state, timeEffects, restoreSource, runEpoch,
      entityIdRemap, finalizeLoadedGame, transitionToken,
      flightAdmissionPending: admitting && (!!finalizeLoadedGame || this.helpers?.deferFlightAdmission === true),
      pendingRestoringEmit,
      finalizerPending: false,
    };
    } catch (error) {
      // The gate was taken before the session existed, so no close can clean up after a
      // mid-open fault: release it here or every later save refuses as 'restoring' and
      // every later load queues a transition no epilogue ever drains. Budget arms and the
      // scale-0 freeze may already be installed — disarm them with the same contract
      // _closeRestoreSession applies, then surface the failure marker.
      if (typeof this.bus.setEmitSliceBudget === 'function') {
        try { this.bus.setEmitSliceBudget('sector:exit', 0); } catch (_) { /* budget disarm is best-effort */ }
        try { this.bus.setEmitSliceBudget('mode:changed', 0); } catch (_) { /* budget disarm is best-effort */ }
      }
      if (timeEffects && restoreSource) {
        try { timeEffects.clear(restoreSource); } catch (_) { /* freeze release is best-effort */ }
      }
      const pendingRunTransition = this._takePendingRunTransition();
      this._restoring = false;
      // Record-id deferral is restore-scoped (cleared in _closeRestoreSession): a publish that
      // ran before the fault must not suppress record rematerialize for the rest of the run.
      delete state.restoreEnvelopeRecordIds;
      delete state.restoreEnvelopeStations;
      delete state.restoreReservedEntityIds;
      delete state.restoreGateIds;
      delete state.restoreStationPosIds;
      delete state.restoreChunkReservedIds;
      delete state.restoreRuntimeStamps;
      delete state.restoreInProgress;
      let drainedRunTransition = null;
      if (pendingRunTransition) {
        try { drainedRunTransition = pendingRunTransition(); }
        catch (drainError) {
          console.error('[save] deferred run transition failed', drainError);
          this.bus.emit('save:error', { reason: 'deferred_transition_failed' });
        }
      }
      return { openFailed: true, error, hadPendingRunTransition: !!pendingRunTransition, drainedRunTransition };
    }
  },

  // Fires a save:restoring emit _openRestoreSession held for a deferred rollback capture —
  // the listeners' pre-wipe mutations then run between the capture and the first restore
  // chunk, exactly where the eager path always had them.
  _firePendingRestoringEmit(s) {
    if (!s || !s.pendingRestoringEmit) return;
    const pending = s.pendingRestoringEmit;
    s.pendingRestoringEmit = null;
    this._emitRestoreStarted(pending, s.options);
  },

  _emitRestoreStarted(payload, options = {}) {
    const run = this.state?.run;
    if (options.rollback !== true && run && (run.kind === 'survival' || run.kind === 'lab')
      && !['inactive', 'ended', 'victory'].includes(run.phase)) {
      // Validation and rollback capture succeeded. Settle through the run owner before
      // save:restoring retires it; an attempted F9 never earns this receipt by itself.
      this.bus.emit('run:endRequested', {
        outcome: 'aborted', reason: 'load_during_run',
        tick: Number.isFinite(this.state.tick) ? this.state.tick : 0,
      });
    }
    this.bus.emit('save:restoring', payload);
  },

  // Destructive restore. Pre-conditions: data validated + migrated. Order = deps-first (§4.5):
  // pause → clear old mission runtime/transient entities → restore meta/player/cargo/economy/factions/world
  // → spawn the saved player → re-enter the sector (regenerates NPCs/stations/asteroids) →
  // re-apply player pose → restore persistent entities → remap semantic combat state →
  // restore missions/automation/settings → rebuild rng → save:loaded → unpause.
  // Yield points sit at phase boundaries only: the async lane never suspends inside a step,
  // so every observable event still fires in the same order as the sync lane.
  *_restoreChunks(s) {
    const {
      data, slot, options, state, timeEffects, restoreSource,
      entityIdRemap, finalizeLoadedGame, transitionToken,
      flightAdmissionPending,
    } = s;
    const { restore, extensions } = bindSectionRestore(this, s);
    try {
      yield* extensions('start');
      // 1. meta (seed/version/playtime) first — enterSector & rng depend on meta.seed.
      restore('meta');
      // Clock must land before spawn/enterSector. Leaving the outgoing run's simTime in place
      // expires freshly rematerialized TTL entities, and a late overwrite cannot un-do that.
      this._restoreSimClock(data);
      // Construction must not use the outgoing run's RNG positions.
      restore('entropy');
      restore('runIds');

      // 2. Drop live-run mission runtime before restore events fire. entity:destroyed/sector:enter
      // listeners must not fail or spawn targets for missions from the pre-load game.
      this._clearMissionRuntimeForRestore();

      // 3. clear ALL transient entities (dispose meshes via entity:destroyed) and reset id allocator.
      yield* this._clearEntitiesChunked();
      this._reportRestoreProgress(0.08, 'Clearing the last flight');
      yield 'cleared';

      // Spawn enrichment must read the incoming run, never the outgoing sector's losses.
      yield* restore('lossLedger');
      yield 'loss-ledger-restored';

      // 4. restore non-spatial subtrees (deps first).
      restore('player');
      yield 'player-restored';
      restore('cargo');
      yield 'cargo-restored';
      // A run of back-to-back subsystem restores is still one async-lane slice point per
      // call — the driver skips the real frame yield inside RESTORE_YIELD_SLICE_MS, so
      // cheap sections stay in-frame while a heavy one (solstice/factions) can't freeze
      // the loading paint in a single ~8-call brick.
      restore('morrow');
      yield 'morrow-restored';
      restore('vesper');
      yield 'vesper-restored';
      restore('bracket');
      yield 'bracket-restored';
      restore('ravel');
      yield 'ravel-restored';
      restore('solstice');
      yield 'solstice-restored';
      restore('rubric');
      yield 'rubric-restored';
      restore('ruckus');
      yield 'ruckus-restored';
      restore('ruud');
      yield 'ruud-restored';
      restore('docket');
      yield 'docket-restored';
      restore('salvage');
      yield 'salvage-restored';
      // Pro-experience outfit table: normalize records only here — post-restore outfit job
      // rebinding waits for the feature's own save:loaded subscription (INTEGRATION.md §3).
      restore('salvageOutfits');
      yield 'salvage-outfits-restored';
      // Before enterSector: the sector replan re-derives points/entities and the promotion
      // listener must already see durable pod records (stripped stays stripped, oxygen keeps
      // its clock). Absent key (pre-pod saves) → deserialize seeds an empty table.
      restore('survivorPod');
      yield 'survivor-pods-restored';
      // PORT-PRO-FIVE BLACKBOX RUNS: the wreck ledger/custody must restore before
      // enterSector replans the site and before _spawnPersistentEntities reconstructs
      // its saved bodies — a later call would let outgoing cleanup delete restored cargo.
      // Absent slice (pre-feature saves) seeds an empty ledger via deserialize(undefined).
      restore('derelictExpedition');
      yield 'derelict-expedition-restored';
      // PORT-PRO-FIVE GLASSWAKE: stage the storm ledger early; its own save:loaded
      // listener consumes the envelope after persistent actors respawn, using
      // sessionEntityIdRemap for generation-aware custody. Absent slice (old saves)
      // stages an empty expedition.
      restore('stormChase');
      yield 'storm-chase-restored';
      yield* restore('economy');
      restore('economyContracts');
      yield 'economy-contracts-restored';
      restore('factions');
      // Absent on older saves — the verge deserialize heals a missing bag to fresh state.
      restore('vergeCourt');
      // Absent on older saves — the frontier deserialize heals a missing bag to fresh state.
      restore('frontier');
      // Absent on older saves — the helix deserialize heals a missing bag to a fresh docket.
      restore('helix');
      // Absent on older saves — the vael deserialize heals a missing bag to a fresh ledger.
      restore('vael');
      // Absent on older saves — each deserialize heals a missing bag to a fresh book.
      restore('meridian');
      restore('archive');
      restore('tallyho');
      // Absent on older saves — each deserialize heals a missing bag to a fresh ledger.
      restore('choir');
      restore('concord');
      restore('fulfillment');
      yield 'deserialized-factions';
      // World resource compaction precedes npcJobs deserialization. Give it the incoming
      // saved jobs so it does not protect the outgoing run's sources during sector rebuild.
      yield* restore('world');
      yield 'deserialized-world';
      restore('reactiveMatter');
      restore('spectrum');
      restore('mercyService');
      restore('wreckCourt');
      yield 'deserialized-physical-play';
      // Stash the SG-02 world snapshot: a fresh backend owner adopts it (boot-load, harness
      // reset); a live owner keeps its own world and the stash is dropped.
      restore('physics');
      // Regional/POI aftermath must restore before enterSector publishes its gameplay inputs.
      restore('regionalEcology');
      yield 'deserialized-regional-ecology';
      restore('livingPoiBehaviors');
      yield 'deserialized-living-poi';
      restore('signalInvestigation');
      yield 'deserialized-scanner';
      // The long incident/encounter tail is the restore's biggest contiguous un-sliced
      // block — each call below is its own slice point under the same driver cadence.
      yield* restore('recoveryEncounters');
      yield 'recovery-encounters-restored';
      restore('latchNine');
      yield 'latch-nine-restored';
      restore('scissorwake');
      yield 'scissorwake-restored';
      restore('lastShift');
      yield 'last-shift-restored';
      restore('redKite');
      yield 'red-kite-restored';
      restore('sableVenn');
      yield 'sable-venn-restored';
      restore('ilexArk');
      yield 'ilex-ark-restored';
      restore('kilnback');
      yield 'kilnback-restored';
      restore('mothlight');
      yield 'mothlight-restored';
      restore('palletJack');
      yield 'pallet-jack-restored';
      restore('secondRinse');
      yield 'second-rinse-restored';
      restore('towlineTable');
      yield 'towline-table-restored';
      restore('borrowedSun');
      yield 'borrowed-sun-restored';
      restore('borrowedVoice');
      this._reportRestoreProgress(0.12, 'Restoring pilot, cargo and economy');
      yield 'deserialized-core';

      // 5. spawn the saved player entity (fresh id) and adopt it.
      const savedPlayer = data.entities && data.entities.player;
      this._spawnPlayer(savedPlayer, entityIdRemap);
      // K1 presence is semantic run state. Restore it after the current player has a fresh id but
      // before world re-entry emits sector:enter and rematerializes route/presence actors.
      // Restore the singleton terminal garden before sector entry; saved live bodies adopt on save:loaded.
      restore('understoryGardens');
      restore('factionPresence');
      yield 'deserialized-faction-presence';
      restore('bandRadio');
      yield 'deserialized-band-radio';
      restore('v2Flavor');
      yield 'deserialized-v2-flavor';

      // 6. Rebuild cargo caches before deriving ship stats. usedMass is not persisted and
      // may still describe the outgoing hold; deriving first would temporarily change the
      // saved body mass/inertia, then invalidate it again when save:loaded settles cargo.
      const cargoSys = this.registry.get('cargo');
      if (cargoSys && typeof cargoSys.recompute === 'function') {
        cargoSys.recompute();
      }
      // 7. re-derive ship stats from restored fittings/research (sets caps, weapons, cargo cap).
      const shipsSys = this.registry.get('ships');
      if (shipsSys && typeof shipsSys.recomputeActiveShip === 'function') {
        shipsSys.recomputeActiveShip();
      }
      // 8. re-apply saved ABSOLUTE hull/shield/cap (recompute preserves fractions → would drift).
      this._applySavedVitals(savedPlayer);
      yield 'pre-sector-enter';

      // Industrial-disaster crisis restores after player/economy, before enterSector —
      // live bodies wait for save:loaded (feature saveAdapter contract). An invalid
      // section refuses the whole restore through the existing verdict path.
      restore('industrialDisasters');
      yield 'industrial-disasters-restored';

      // Recovery sites are transient. Clear both lists before sector:enter can
      // materialize a pending loss in the very sector this save opens in.
      this.state.interventions = [];
      this.state.pendingInterventions = [];

      // 9. regenerate the saved sector's contents around the player.
      // world.deserialize already restored durable world.records and cleared residency bags.
      // enterSector → _applyResidencyPlan rematerializes FULL/REDUCED from records exactly once.
      // Continue restores the serialized durable bag before adopting any newer cached sectorSim
      // recipe epoch; a later ordinary promotion may reconcile that cache normally.
      const worldSys = this.registry.get('world');
      const sectorId = state.world.currentSectorId;
      state.rebuildingRockLife = RESTORED_ROCK_LIFE_BASE;
      // Continue used to call enterSector while the main menu was still the live mode. The renderer
      // then took the in-flight sector-prewarm path instead of the loading compile path, and the
      // prewarm finally-hook could stampede authored upgrades after flight had already started.
      // Keyed on deferred admission, not on a local finalizer: the sim worker restores for a page
      // that owns the finalizer, and its sector:enter must carry 'loading' too.
      if (flightAdmissionPending && state.mode !== 'loading') {
        const previousMode = state.mode;
        state.mode = 'loading';
        this._restoreModeBeforeLoading = previousMode;
        if (previousMode !== state.mode) {
          this.bus.emit('mode:changed', { mode: state.mode, previousMode });
        }
      }
      // Rebuild allocation must follow the boot sequence: skipping reserved saved
      // ids shifts every regenerated body after the first reserved hole. Clear the
      // reservation for the rebuild itself (dressing takes its boot ids; saved rows
      // reclaim theirs at respawn), then restore it for later slice spawns.
      const restoreReservedDuringBuild = state.restoreReservedEntityIds;
      state.restoreReservedEntityIds = false;
      if (worldSys && typeof worldSys.enterSectorChunked === 'function' && sectorId) {
        // Chunked twin: the whole catalog regen (stations|fields|gates|poi|dressing|
        // enemies|records) yields at phase boundaries so the loading shell paints between
        // spawn bricks — spawn order and the sector:enter emit tail are identical to the
        // sync lane. Enter-side yields pass through as restore paint points.
        for (const _ of worldSys.enterSectorChunked(sectorId, { restoreDurableRecords: true, sliceNeighbors: true, restoredSession: true })) {
          this._reportRestoreProgress(0.16, 'Opening your save');
          yield 'sector-materialize-step';
        }
      } else if (worldSys && typeof worldSys.enterSector === 'function' && sectorId) {
        worldSys.enterSector(sectorId, { restoreDurableRecords: true, sliceNeighbors: true, restoredSession: true });
      }
      state.restoreReservedEntityIds = restoreReservedDuringBuild;
      // enterSector's _placePlayer clobbers position → re-apply the saved pose now.
      this._applySavedPose(savedPlayer);
      this._reportRestoreProgress(0.17, 'Opening your save');
      yield 'sector-entered';
      // The restore plan deferred non-membership materialization onto _pendingResidency (the
      // membership sector already ran synchronously with durable records). Drain one plan entry
      // per restore yield so a mature save's neighbor materialization spreads across frames
      // instead of landing inside this chunk — plan order is preserved, so the post-drain state
      // is identical to the synchronous plan before later chunks read neighbor sectors.
      delete state.rebuildingRockLife;

      // The frame is runtime-only. Derive it from the restored global player pose before any
      // persistent actor or physics body can be created at an unnecessarily large local offset.
      const loadedPlayer = state.entities.get(state.playerId);
      if (loadedPlayer && loadedPlayer.pos) {
        const loadedOrigin = deriveFrameOrigin(loadedPlayer.pos, { x: 0, z: 0 });
        applyFrameOrigin(state, loadedOrigin);
      }

      // Shipbreaking-yard records restore before saved entities/combat are rebuilt —
      // hydration stays suspended until exact originals exist again (feature save contract).
      yield* restore('shipbreakingYard');

      yield* restore('entities');
      // Neighbor materialization runs only after saved rows have reclaimed their ids,
      // so regenerated neighbor bodies cannot take a saved body's number (or twin it).
      if (worldSys && typeof worldSys._drainResidencyQueueChunks === 'function') {
        for (const _ of worldSys._drainResidencyQueueChunks()) {
          this._reportRestoreProgress(0.18, 'Setting up the space around you');
          yield 'residency-drained';
        }
      } else if (worldSys && typeof worldSys._drainResidencyQueue === 'function') {
        while (worldSys._pendingResidency && worldSys._pendingResidency.length) {
          worldSys._drainResidencyQueue();
          this._reportRestoreProgress(0.18, 'Setting up the space around you');
          yield 'residency-drained';
        }
      }

      // 11. clear stale entity-id references (the saved targets belong to entities that no longer exist).
      this._clearStaleTargets();

      // 12. restore semantic SG-03 combat state after all save-restored actor ids are remapped.
      yield* restore('combat');
      yield 'combat-ledger-restored';
      // FND-LIFE-64: pirate toll/yield outcomes rebind onto the just-restored hulls
      // through the session remap and re-stamp their outcome before the first tick —
      // a paid deal stays paid, a refused attack stays hostile, a yield offer stays
      // answerable. Absent key (pre-v34 slot) reaches deserialize as undefined →
      // fresh bag, exactly like claims. Yield labels mirror the restore paint points.
      restore('pirateParley');
      yield 'pirate-parley-restored';
      restore('pirateDisengage');
      yield 'pirate-disengage-restored';
      // Rig Workshop: after persistent entity ids and the combat ledger are remapped,
      // before deferred native reconciliation / save:loaded. Corrupt or conflicting
      // machine identity throws into the session rollback path (feature integration).
      restore('rigWorkshop');
      yield 'rig-workshop-restored';
      // Each afterContinue re-derives session state from the restored world —
      // splitting the run lets a dense save's per-system reconciles paint between.
      this.registry.get('lastShift')?.afterContinue?.();
      yield 'after-continue-lastShift';
      this.registry.get('redKite')?.afterContinue?.();
      yield 'after-continue-redKite';
      this.registry.get('ilexArk')?.afterContinue?.();
      yield 'after-continue-ilexArk';
      this.registry.get('kilnback')?.afterContinue?.();
      yield 'after-continue-kilnback';
      this.registry.get('mothlight')?.afterContinue?.();
      yield 'after-continue-mothlight';
      this.registry.get('palletJack')?.afterContinue?.();
      yield 'after-continue-palletJack';
      this.registry.get('secondRinse')?.afterContinue?.();
      yield 'after-continue-secondRinse';
      this.registry.get('towlineTable')?.afterContinue?.();
      yield 'after-continue-towlineTable';
      afterContinueShipbreakingYard(this);
      yield 'after-continue-shipbreakingYard';
      this.registry.get('borrowedSun')?.afterContinue?.();
      yield 'after-continue-borrowedSun';
      this.registry.get('borrowedVoice')?.afterContinue?.();
      yield 'after-continue-applied';
      // PQ-205.03: the bomb rack bag (fitted cells, sockets, hangar stock, cooldowns,
      // selection). No entity ids inside — live bomb actors are transient and never persist.
      // Missing key (pre-rack save) leaves the owner to apply its starter-kit default.
      restore('bombs');
      // FB-015: deployables re-stage after entities + combat attachments — charge plates
      // respawn with remapped owner/host refs, primed chains rebind to persistent hulls, the
      // web timer ledger claims its restored attachment ids, and a saved snare holds its
      // geometry until save:loaded re-stages the anchor line. Old saves without these keys
      // leave both systems at their natural reset.
      // The save rows are named data.charges/data.snares; the OWNERS register as
      // impulseCharges/masslineSnares. Deserialize resolves registry names — passing the
      // data key looked up nothing and silently dropped every deployed network on load.
      restore('charges');
      yield 'impulse-charges-restored';
      restore('snares');
      this._reportRestoreProgress(0.21, 'Restoring combat memory');
      yield 'combat-restored';

      // 13. restore missions/automation/settings.
      yield* restore('missions');
      yield 'missions-scalars-restored';
      restore('careerOrigins');
      yield 'career-origins-restored';
      restore('careerLadders');
      restore('scenario');
      yield 'missions-restored';
      const missionsSys = this.registry && this.registry.get && this.registry.get('missions');
      if (missionsSys && sectorId && typeof missionsSys.spawnTargetsForSectorChunked === 'function') {
        yield* missionsSys.spawnTargetsForSectorChunked(sectorId);
      } else if (missionsSys && typeof missionsSys.spawnTargetsForSector === 'function' && sectorId) {
        missionsSys.spawnTargetsForSector(sectorId);
      }
      yield 'mission-targets-spawned';
      restore('automation');
      yield 'automation-restored';
      restore('crafting');
      this._reportRestoreProgress(0.215, 'Restoring automation');
      yield 'crafting-restored';
      // Offscreen sim state restores last (after world/factions/economy) so its drift overlay can
      // read the restored sector owners + faction power. runOfflineCatchup fires on save:loaded below.
      yield* restore('sectorSim');
      yield 'sector-sim-restored';
      // §34 world-pressure bag (v19): absent key (older saves) restores the fresh
      // bag — tide flat at the sea floor, no audits filed, Slow Gray at the start index.
      yield* restore('worldPressure');
      yield* restore('lineProgression');
      yield 'world-pressure-restored';
      // PQ-014 live NPC jobs. All hulls were cleared above, so every restored job comes back VIRTUAL
      // and re-links to its rematerialized hull by worldRecordId on the next sector enter. Absent in
      // pre-v12 saves → migration seeds an empty bag → the runtime starts with no jobs.
      yield* restore('npcJobs');
      this.registry?.get?.('world')?.finishResourceBodyRestore?.();
      yield 'jobs-restored';
      // Replace outgoing-run traffic causality after world/job restore; absent or malformed input
      // clears the compact record instead of retaining a same-process handoff.
      yield* restore('traffic');
      // Claimed bases (after world so sectorId/poiId resolve to real sectors/POIs).
      yield* restore('claims');
      yield 'claims-restored';
      // Long Berth before crew: the yard's dock:docked homecoming listener on crew
      // only matters in play, but ordering keeps the home slice ahead of the roster
      // either way (v20).
      yield* restore('longBerth');
      yield 'long-berth-restored';
      yield* restore('crew');
      yield 'crew-restored';
      yield* restore('sites');
      this._resumeCeresEntityReferences();
      this._resumeCeresAttachmentRestore();
      yield* restore('formations');
      this._reportRestoreProgress(0.22, 'Restoring world memory');
      yield 'deserialized-tail';
      yield* restore('aceMemory');
      yield 'ace-memory-restored';
      yield* restore('provenance');
      yield* restore('aftermathWrecks');
      // Pending kill cases + priced incidents must land before any post-load wreck resolution;
      // absent key (pre-docket saves) clears both ledgers — an honest empty case file.
      yield* restore('lawSecurity');
      yield 'law-security-restored';
      yield* restore('fieldDepletion');
      // FND-LIFE-64: rumour heat + counter-intel receipts land in the ledger tail,
      // before save:loaded, so a repeated intel emit after Continue dedupes on the
      // restored receipt instead of replaying its route danger/convoy deltas.
      restore('pirateRumor');
      yield 'pirate-rumor-restored';
      // Interleave frame releases between independent deserializes: each group above owns a
      // disjoint ledger, so a yield here can't reorder anything the sim observes — it only keeps
      // the restore progress ring painting instead of freezing inside a long await window.
      yield 'deserialized-ledgers';
      // Genie 01: world memory. deserialize() validates a detached candidate and re-derives its
      // graph BEFORE adopting; null/absent starts an empty archive (old saves migrate cleanly).
      yield* restore('chronicler');
      yield 'chronicler-restored';
      // The chart's own memory (witnessed wreck marks, courier pins, world-beat dedupe keys).
      // A save without this section starts with an empty bag.
      restore('worldNews');
      yield 'world-news-restored';
      // FB-114: the first-hour rail restores BEFORE save:loaded so onboarding's handler
      // can resume the saved beat (restage cast, re-present the line) instead of running
      // the returning-pilot path. Absent key (pre-rail saves) resets to the pre-begin
      // baseline — a live session's rail must not bleed into the loaded game.
      restore('onboarding');
      // Station-yard service jobs (repair/refuel booked before the save). Restores the parked
      // player block only — NPC client traffic is re-derived from the seeded schedule, and the
      // job stays parked until the player re-docks at that yard (ui.docked clears on load).
      restore('stationServices');
      yield 'station-services-restored';
      // PULSE-MAIL / PULSE-TIME history. After the sector re-entry above, so the trigger events
      // enterSector fires land in the outgoing log instead of the restored one. An absent key
      // (older saves) hands undefined to the owners, which reset to a fresh log: the previous
      // run's delivered letters and spoken announcements must not bleed into the loaded game.
      restore('mail');
      restore('calendar');
      yield 'mail-calendar-restored';
      // Campaign-director durable state. Staged here so the director's save:loaded handler can
      // durable-merge it (named captains persist; transients rebuild). Absent in old saves → null
      // → the director starts fresh (migration-safe absence handling).
      restore('encounterDirector');
      restore('tensionDirector');
      // Nemesis packet: restore both slices through their owners BEFORE the save:loaded emission
      // so the owners' reconcile handlers run against the restored entity/world state. Unknown
      // future schema versions throw inside normalize (fail loudly, never erase a campaign);
      // absent slices (old saves) initialize an empty arc / empty deployment ledger.
      this._reportRestoreProgress(0.23, 'Restoring the campaign directors');
      yield 'deserialized-campaign';
      restore('nemesis');
      yield 'nemesis-restored';
      restore('nemesisDeployment');
      yield 'deserialized-nemesis';
      restore('enemyMind');
      // Packet 09: capital boss fights restore AFTER world + persistent entities + combat + the
      // mission owner (ledgers/target ids reconciled above), never before. Restore puts the saved
      // score records back at the same saved tick; rematerialized runtime ids are then resolved
      // per fight through the durable role keys and the overlay rebinds (new runtime ids cancel
      // stale world-space geometry and grant the resume warmup). Absent slice (old saves) is a
      // no-op; a present slice without its owner is a hard error rather than silent loss.
      yield* restore('capitalBoss');
      // PORT-PRO-FIVE SWITCHBACK: rebinding waits for save:loaded; absent slice (old saves)
      // stages an empty raid ledger.
      restore('convoyRaid');
      // PORT-PRO-FIVE TOWJAW: the adapter rebinding waits for the first fixed tick
      // after native entity owners have restored their bodies; absent slice no-ops.
      restore('towjaw');
      // Close the transient drill session and rebuild SG-06 from fielded ships.
      this.state.drill = null;
      this._reconcileReinforcementLatches(entityIdRemap);
      yield 'deserialized-transients';
      this._reportRestoreProgress(0.235, 'Restoring flight deck state');
      yield 'deserialized-flight';
      restore('flight');
      yield 'flight-restored';
      restore('nav');
      // The mission restore already refreshed navigation while nothing was tracked, which picks the
      // first active job. The saved mission course names the job the player actually tracked: put
      // that selection back before save:loaded so Continue keeps it.
      this._restoreTrackedMissionFromNav();
      yield 'nav-restored';
      restore('settings');
      restore('uiScreenMemory');
      restore('uiWatchlist');
      yield 'settings-restored';
      this._reconcileFlightReadyAfterLoad();
      yield 'deserialized-flight-inputs';

      yield* restore('fields');
      yield 'fields-restored';
      restore('kineticCatalysts');
      restore('environmentMaterials');
      yield 'environment-materials-restored';
      const restoreStunts = () => {
        restore('stunts');
        if (this._ceresEntityReferenceRestore) this._ceresEntityReferenceRestore.observersReady = true;
      };
      // The site's normal save:loaded handler creates its semantic bodies. Wait for that
      // frozen event drain, then restore this owner exactly once before gameplay can resume.
      const deferredStunts = !!this._ceresEntityReferenceRestore?.pending.size;
      if (!deferredStunts) restoreStunts();
      // 15. finalize.
      state.meta.version = CURRENT_VERSION;
      state.save.currentSlot = options.campaignId ? slotName(slot) : slot;
      state.save.lastRecovery = null;
      const previousMode = state.mode;
      state.mode = flightAdmissionPending ? 'loading' : 'flight';
      if (previousMode !== state.mode) {
        this.bus.emit('mode:changed', { mode: state.mode, previousMode });
      }

      // GOLD-LEDGER (row 444): the evidence board restores AFTER its evidence sources (story in
      // the missions bag, scanner clues, site records) so the re-validation reads what the
      // restored state actually earned — an unfound page drops, and its links go with it.
      restore('shipLedger');
      yield 'ship-ledger-restored';
      this._reportRestoreProgress(0.24, 'Priming the flight deck');
      // Spawn notifications have drained. Rebind speakers before load listeners can speak.
      restore('barkDirector');
      yield* extensions('pre-loaded');
      yield 'pre-loaded';
      // A mature save's save:loaded reconcile (economy reseed, traffic relink, navigation
      // restore, UI closeAll) used to land as one monolithic task ahead of the visual gates.
      // Slice it like sector:enter and drain the tail across the restore's own frame yields —
      // listener order is preserved; the veil stays up the whole time.
      if (typeof this.bus.setEmitSliceBudget === 'function') {
        this.bus.setEmitSliceBudget('save:loaded', 8);
      }
      const cargoItems = {};
      const restoredItems = state.player?.cargo?.items;
      if (restoredItems && typeof restoredItems === 'object' && !Array.isArray(restoredItems)) {
        for (const [id, quantity] of Object.entries(restoredItems).sort(([a], [b]) => a.localeCompare(b))) {
          if (typeof quantity === 'number' && Number.isFinite(quantity)) cargoItems[id] = quantity;
        }
      }
      Object.freeze(cargoItems);
      const restoredEconomy = Object.freeze({
        credits: Number.isFinite(state.player?.credits) ? state.player.credits : 0,
        cargoItems,
      });
      this.bus.emit('save:loaded', {
        slot,
        visualGatePending: flightAdmissionPending,
        recovered: options.recovered === true,
        // Detached primitives capture the applied restore boundary; later gameplay pickups or
        // credit receipts cannot mutate this observation through the live player mirror.
        restoredEconomy,
        // INF-091: Continue resolved past a dead newer slot — the receipt names it explicitly
        // instead of silently downgrading. Absent for named loads.
        ...(options.skippedNewer ? { skippedNewer: options.skippedNewer } : null),
        // Genie 02: arc snapshot for the tension director's save:loaded handler (schema-checked,
        // clock-guarded; non-exact resets are emitted as tension:reset, never silently dropped).
        tensionDirector: data.tensionDirector || null,
        tacticalAI: restore('tacticalAI'),
        patrolPursuits: data.lawSecurity?.patrolPursuits,
        tacticalAIEntityBindings: restoredTacticalBindings(this.state, data, entityIdRemap),
      });
      // Time-aware drain: a fixed batch of 12 listeners could stack several heavy reconciles
      // into one over-frame slice. Drain small batches and hand a yield back whenever a slice's
      // worth of work has run — cheap tails still finish without a single extra frame, heavy
      // ones paint between batches (the driver's own 16ms gate dedupes any extra yield).
      let saveLoadedDrainSince = nowMs();
      let saveLoadedDrainGuard = 0;
      let saveLoadedRearms = 0;
      while (typeof this.bus.pendingEmitSliceCount === 'function') {
        const pendingBefore = this.bus.pendingEmitSliceCount();
        if (!Number.isSafeInteger(pendingBefore) || pendingBefore < 0) {
          throw this._annotateRegion(new Error('save_loaded_drain_invalid'), 'saveLoaded');
        }
        if (pendingBefore === 0) break;
        // A paced drain may run only one listener. Listener count grows with the game,
        // so an iteration limit must never silently declare a partial restore complete.
        // Bound pathological re-arming/stalled buses separately and fail before physics.
        if (++saveLoadedDrainGuard > 65536 || saveLoadedRearms >= 64) {
          throw this._annotateRegion(new Error('save_loaded_drain_incomplete'), 'saveLoaded');
        }
        // Count AND wall-clock budget: one heavyweight listener would otherwise stretch a
        // count-only slice past the paint deadline — stop the batch after it instead.
        const ran = this.bus.drainEmitSlice(4, RESTORE_YIELD_SLICE_MS);
        const pendingAfter = this.bus.pendingEmitSliceCount();
        if (!Number.isSafeInteger(pendingAfter) || pendingAfter < 0
            || (pendingAfter > 0 && (!Number.isFinite(ran) || ran <= 0))) {
          throw this._annotateRegion(new Error('save_loaded_drain_stalled'), 'saveLoaded');
        }
        if (pendingAfter >= pendingBefore) saveLoadedRearms += 1;
        if (nowMs() - saveLoadedDrainSince >= RESTORE_YIELD_SLICE_MS) {
          yield 'save-loaded-drained';
          saveLoadedDrainSince = nowMs();
        }
      }
      this._resumeCeresEntityReferences();
      if (deferredStunts) restoreStunts();
      this._resumeCeresAttachmentRestore();
      this._restorePlayerTetherReference(data.combat, entityIdRemap);
      // The native world adopt is the epilogue's one unbounded span — yield first so
      // the async lane can paint between the resume chain and the whole-census WASM
      // rebuild instead of stacking them inside one generator step before veil lift.
      yield 'physics-restored';
      if (this.state !== state || this._runEpoch !== s.runEpoch) {
        s.superseded = true;
        return;
      }
      // The stepped twin lets the native-world adopt's JS legs + per-body fallback
      // mints pace across presented beats; the WASM adopt itself stays one step.
      // Sync callers (fixtures, older paths) keep the atomic completeRestore.
      const physicsSystem = this.registry?.get?.('physics');
      const completeRestoreContext = {
        entityIdRemap,
        pendingBodyRefs: [...(this._ceresEntityReferenceRestore?.pending?.values() || [])].map(entry => entry.alias),
      };
      if (typeof physicsSystem?.completeRestoreSteps === 'function') {
        const nativeResult = yield* physicsSystem.completeRestoreSteps(completeRestoreContext);
        if (nativeResult === 'superseded') {
          s.superseded = true;
          return;
        }
      } else {
        physicsSystem?.completeRestore?.(completeRestoreContext);
      }
      if (this.state !== state || this._runEpoch !== s.runEpoch) {
        s.superseded = true;
        return;
      }
      // A queued route drains in _closeRestoreSession. Never expose a transient
      // pilot to the finalizer between native adoption and that hand-off.
      if (this._pendingRunTransition) return;
      const restoredEntity = state.entities.get(state.playerId);
      const validMotion = restoredEntity && restoredEntity.alive !== false
        && Number.isFinite(restoredEntity.pos?.x) && Number.isFinite(restoredEntity.pos?.z)
        && Number.isFinite(restoredEntity.vel?.x) && Number.isFinite(restoredEntity.vel?.z);
      if (!validMotion && flightAdmissionPending) throw new Error('Save has no flyable pilot after physics restore');
      // The board has closed and save:loaded has finished rebuilding claimed rocks.
      if (data.drill) restore('drill');
      // Sector entry and save:loaded listeners draw while rebuilding the world.
      // Only gameplay after adoption may consume the saved next draws.
      restore('entropy');
      yield 'entropy-restored';
      if (validMotion && options?.rollback !== true) {
        // Native adoption and restore listeners have finished, but gameplay is still frozen.
        // The later main-side mirror can include collisions or braking before event replay.
        this.bus.emit('save:restoreCommitted', {
          slot,
          ...(options.campaignId && { campaignId: options.campaignId, fileSlot: slotName(slot) }),
          restoredMotion: Object.freeze({
            pos: Object.freeze({ x: restoredEntity.pos.x, z: restoredEntity.pos.z }),
            vel: Object.freeze({ x: restoredEntity.vel.x, z: restoredEntity.vel.z }),
            tick: state.tick,
            simTime: state.simTime,
          }),
        });
      }
      if (finalizeLoadedGame && !this._pendingRunTransition) {
        let finalizerResult;
        try {
          const finalizerPayload = transitionToken ? { slot, transitionToken } : { slot };
          finalizerResult = finalizeLoadedGame(finalizerPayload);
          s.finalizerPending = true;
        } catch (err) {
          console.error('[save] finalizeLoadedGame', err);
          this.bus.emit('save:error', { slot, reason: 'visual_gate_failed' });
        }
        if (s.finalizerPending) {
          const restoreSeqAtArm = this._restoreSequence;
          Promise.resolve(finalizerResult).then(
            () => timeEffects.clear(restoreSource),
            (err) => {
              timeEffects.clear(restoreSource);
              console.error('[save] finalizeLoadedGame', err);
              // A rejection surfacing under a NEWER restore session is the stale
              // finalizer's tail — the live session owns the failure toast.
              if (this._restoreSequence === restoreSeqAtArm) {
                this.bus.emit('save:error', { slot, reason: 'visual_gate_failed' });
              }
            },
          );
        }
      }
      yield 'save-finalized';
      // Reconcile restored runtime resources without treating load as a user edit. The save/profile
      // listener ignores persist:false, so Continue does not rewrite the raw profile or timestamp.
      if (!this._pendingRunTransition) {
        this.bus.emit('settings:changed', { section: 'audio', key: null, persist: false, source: 'save-load' });
        yield 'save-settings-audio';
        this.bus.emit('settings:changed', { section: 'video', key: null, persist: false, source: 'save-load' });
      }
    } catch (error) {
      s.chunkError = error;
    }
  },

  _closeRestoreSession(s, restoreError) {
    const { state, timeEffects, restoreSource, slot } = s;
    delete state.rebuildingRockLife;
    this.registry?.get?.('world')?.finishResourceBodyRestore?.();
    let drainedRunTransition = null;
    let hadPendingRunTransition = false;
    if (restoreError == null && s.chunkError != null) restoreError = s.chunkError;
    // A failed restore must not leak old save:loaded/sector:enter callbacks into
    // rollback or a queued newer route. Cancel before releasing the exclusive freeze.
    if (restoreError) this.bus.cancelSlicedEmits?.();
    if (restoreError) this._cancelCeresAttachmentRestore();
    if (restoreError) this._cancelCeresEntityReferenceRestore();
    // The epilogue always runs (the old finally{}): a failed chunk still releases the restore
    // freeze, clears the transition latch, and drains a newer queued route before surfacing.
    if (!s.finalizerPending) timeEffects.clear(restoreSource);
    const pendingRunTransition = this._takePendingRunTransition();
    hadPendingRunTransition = !!pendingRunTransition;
    // save:loaded is mid-restore: native reconciliation can still fail after it. A
    // rollback restores the temporary world, not campaign ownership. Release only on
    // successful campaign replacement, before a newer queued route can claim state.
    if (restoreError == null && !s.superseded && s.options?.rollback !== true) this._temporaryCampaignState = null;
    this._restoring = false;
    // sector:exit slicing was armed in _openRestoreSession for this session's
    // world leg only — a live-tick exit emit must never slice (listener order).
    // mode:changed restores its sync commit for the same hazard outside restores.
    if (typeof this.bus.setEmitSliceBudget === 'function') {
      this.bus.setEmitSliceBudget('sector:exit', 0);
      this.bus.setEmitSliceBudget('mode:changed', 0);
      // save:loaded slicing is armed inside _restoreChunks for this session's own emit —
      // the same restore-scoped rule as the two above, and equally dead outside it.
      this.bus.setEmitSliceBudget('save:loaded', 0);
    }
    // The envelope's record-id deferral is restore-scoped: every rematerialize that could see
    // it ran inside _restoreChunks (membership enter + residency drain), and a drained newer
    // route republishes its own set in _openRestoreSession. Clearing must precede the error
    // paths or a failed restore would suppress record rematerialize for the rest of the run.
    if (restoreError == null && state.entities) {
      // The restore swaps the roster in place: when the length happens to match, the
      // index source stamp still reads synced and the next preStep would keep the
      // outgoing world's lanes (and skip the projectile-store rebind). Invalidate it.
      const entityIndex = state.entityIndex;
      if (entityIndexMarked(entityIndex)) entityIndex._sourceLength = -1;
    }
    if (restoreError == null && state.restoreRuntimeStamps instanceof Map && state.entities) {
      // Final stamp pass: owners that adopt or re-spawn bodies after the respawn loop
      // (traffic roster, tow sweep, scenario spawns) cannot leave runtime keys diverged.
      for (const [savedId, subset] of state.restoreRuntimeStamps) {
        const entity = state.entities.get(savedId);
        if (!entity || entity.alive === false) continue;
        // Squatter guard: when reclaim failed, the saved id may sit on an unrelated
        // chunked body — never stamp saved runtime keys onto it.
        if (subset._stableKey && stableEntityKeyOf(entity) !== subset._stableKey) continue;
        if (!entity.data || typeof entity.data !== 'object') entity.data = {};
        for (const key of SAVED_RUNTIME_STAMP_KEYS) {
          // The law already gave back the brake a patrol held for its challenge; the saved copy
          // would press it again with nobody left to release it, and the patrol would sit there.
          if (key === 'intent' && subset.intent?.heatChallengeBrakeBorrow
            && entity.data.intent && !entity.data.intent.heatChallengeBrakeBorrow) continue;
          if (key in subset) entity.data[key] = clonePlain(subset[key]);
          else delete entity.data[key];
        }
        if (entity.type !== 'station' && Number.isSafeInteger(subset._occupantGeneration)) {
          entity.occupantGeneration = subset._occupantGeneration;
        }
      }
    }
    // The flight order remembers each round's life, so it is rebuilt last: a round listed before
    // the stamps above would be dropped as a stranger and hang still for the first step.
    if (restoreError == null && state.entityList) projectileStoreFor(state).restore(state.entityList, true);
    delete state.restoreEnvelopeRecordIds;
    delete state.restoreEnvelopeStations;
    delete state.restoreReservedEntityIds;
    delete state.restoreGateIds;
    delete state.restoreStationPosIds;
    delete state.restoreChunkReservedIds;
    delete state.restoreRuntimeStamps;
    delete state.restoreInProgress;
    this._restoreStableEntityCarriers = null; this._restoreRecordCarriers = null;
    this._lastAutosaveAt = nowMs(); // don't immediately autosave from the load's own sector:enter
    this._lastAutosavePlaytime = state.meta.playtimeS;
    // Release this failed session's physics barrier before a newer queued route can
    // install its native world. The older epilogue must not cancel that newer restore.
    if (restoreError != null) this.registry?.get?.('physics')?.cancelRestore?.();
    // Success or supersession owns 'loading' from here — the pending finalizer (or the newer
    // route) drives the exit, so the stranded-mode channel for THIS session is spent. Spent
    // before the drain, so a drained successor does not inherit a committed session's mode.
    // A failed session keeps it: the drained successor inherits it, or its failure tail
    // hands it back.
    if (restoreError == null) this._restoreModeBeforeLoading = null;
    if (pendingRunTransition) {
      try {
        drainedRunTransition = pendingRunTransition();
      } catch (error) {
        // Never let a newer queued callback replace an exception already leaving this restore.
        console.error('[save] deferred run transition failed', error);
        this.bus.emit('save:error', { reason: 'deferred_transition_failed' });
      }
    }
    if (restoreError != null) {
      if (hadPendingRunTransition) {
        return {
          restored: false,
          stale: true,
          superseded: true,
          slot,
          drained: drainedRunTransition,
        };
      }
      throw restoreError;
    }
    if (s.superseded) {
      return { restored: false, stale: true, superseded: true, slot, drained: drainedRunTransition };
    }
    if (restoreError == null) {
      // A kestrel hull with a settled appearance never carries the spawn-time personal
      // mark in straight play (shipSpec sets it only when appearance is absent). Runs
      // after the deferred-transition drain above, which may re-spawn the player hull.
      const playerEntity = state.entities && state.playerId != null ? state.entities.get(state.playerId) : null;
      if (playerEntity && playerEntity.data && playerEntity.data.appearance) {
        delete playerEntity.data.kestrelPersonalMarkAtSpawn;
      }
    }
    return { restored: true, slot, drained: drainedRunTransition,
      ...(hadPendingRunTransition ? { superseded: true } : null) };
  },

  _restoreMeta(m) {
    if (!m) return;
    const meta = this.state.meta;
    if (typeof m.seed === 'number') meta.seed = m.seed >>> 0;
    // Finite, non-negative, and bounded — a corrupt 1e308/negative playtime corrupts the
    // HUD readout and any cadence derived from it.
    if (Number.isFinite(m.playtimeS) && m.playtimeS >= 0 && m.playtimeS < 1e9) meta.playtimeS = m.playtimeS;
    if (m.createdAt) meta.createdAt = m.createdAt;
    if (m.lastSavedAt) meta.lastSavedAt = m.lastSavedAt;
    meta.version = CURRENT_VERSION;
  },

  _restoreSimClock(data) {
    const state = this.state;
    const entities = data && data.entities;
    const simTime = entities && entities.simTime;
    const tick = entities && entities.tick;
    state.simTime = Number.isFinite(simTime) && simTime >= 0 ? simTime : 0;
    state.tick = Number.isFinite(tick) && tick >= 0 ? Math.floor(tick) : 0;
    state.accumulator = 0;
    state.days = Math.max(0, Math.floor(state.simTime / 600));
  },

  *_restoreEntitySteps(entities, { data, entityIdRemap }) {
    // 10. restore persistent saved actors after sector regeneration, which despawns non-player
    // entities from the previous live sector. Spawn order (and therefore ids/entityList order)
    // is identical to the monolithic call — the batch window only inserts presentation
    // yields so a mature save's respawn does not freeze the loading bar in one chunk.
    const rawPersistent = entities && entities.persistent;
    const transientCeresOwners=ceresWorkfleetIncomingSavedOwnerIds(data.combat);
    // Older stunt saves carried finite owner bodies in the generic list. Treat those exact
    // rows as references too; the incoming site/world records still own their body state.
    const legacyFinite = Array.isArray(rawPersistent) ? rawPersistent.filter(e => ceresWorkfleetEntityRef(e)) : [];
    const savedPersistent = Array.isArray(rawPersistent)
      ? rawPersistent.filter(e => !ceresWorkfleetEntityRef(e)) : rawPersistent;
    if (Array.isArray(savedPersistent)) {
      let nextSpawnIndex = 0;
      do {
        nextSpawnIndex = this._spawnPersistentEntities(savedPersistent, entityIdRemap, {
          startIndex: nextSpawnIndex,
          limit: RESTORE_PERSISTENT_SPAWN_BATCH,
          clearStale: nextSpawnIndex === 0,
          transientCeresOwners,
        });
        this._reportRestoreProgress(0.20, 'Restoring traffic and contacts');
        yield 'persistent-spawned';
      } while (nextSpawnIndex < savedPersistent.length);
    } else {
      this._spawnPersistentEntities(savedPersistent, entityIdRemap);
      this._reportRestoreProgress(0.20, 'Restoring traffic and contacts');
      yield 'persistent-spawned';
    }
    this._restoreEntityIdAllocator(entities);

    this._restoreCeresEntityReferences(entities?.ceresWorkfleetRefs, legacyFinite, entityIdRemap);
    yield 'entity-refs-restored';
  },

  /**
   * Restore the entity-id allocator after every respawn has claimed its saved id. freeIds
   * order is load-bearing (allocateEntityId pops from the tail), so the recycle list is
   * serialized verbatim and dropped ids that a restore-side spawn meanwhile claimed are
   * filtered out — allocateEntityId already skips live/ledger-held ids at pop time, this
   * just keeps the list itself identical to the pre-save one.
   */
  _restoreEntityIdAllocator(entities) {
    const state = this.state;
    if (!entities || typeof entities !== 'object') return;
    const live = state.entities instanceof Map ? state.entities : null;
    const savedFree = Array.isArray(entities.freeIds) ? entities.freeIds : [];
    const free = [];
    const seen = new Set();
    for (const id of savedFree) {
      // < MAX_SAFE_INTEGER: allocation sets nextEntityId = id + 1, which must stay safe or
      // the next allocateEntityId throws.
      if (!Number.isSafeInteger(id) || id < 1 || id >= Number.MAX_SAFE_INTEGER || seen.has(id)) continue;
      if (live && live.has(id)) continue;
      if (worldLedgerHoldsId(state.world, id)) continue;
      seen.add(id);
      free.push(id);
    }
    state.freeIds.length = 0;
    state.freeIds.push(...free);
    if (Number.isSafeInteger(entities.nextEntityId) && entities.nextEntityId > 0
        && entities.nextEntityId < Number.MAX_SAFE_INTEGER) {
      state.nextEntityId = entities.nextEntityId;
    }
    if (Number.isSafeInteger(entities.nextOccupantGeneration) && entities.nextOccupantGeneration > 0
        && entities.nextOccupantGeneration < Number.MAX_SAFE_INTEGER) {
      // Continue may reuse numeric entity IDs, but every newly constructed occupant
      // needs a fresh lifetime. Replaying an older save must not rewind the fence.
      const liveGeneration = Number.isSafeInteger(state.nextOccupantGeneration)
        && state.nextOccupantGeneration > 0 ? state.nextOccupantGeneration : 1;
      state.nextOccupantGeneration = Math.max(liveGeneration, entities.nextOccupantGeneration);
    }
  },

  // Reconstruction (not live play): assign credits/cargo directly — routing through
  // economy:grantCredits / faction:repDelta would double-count (advisor #7).
  _restorePlayer(p) {
    if (!p) return; // missing key → keep newGame defaults
    const player = this.state.player;
    // Optional property facts replace as one record; older slots cannot inherit later custody.
    delete player.shipjack;
    delete player.shipControlTransfers;
    delete player.moduleSales;
    delete this.state.shipjack;
    const cargo = player.cargo; // preserved; restored separately (§4.5 cargo key)
    // The snapshot is laid over the SAME defaults a New Game starts from, never over what the run
    // being left accumulated. Layering it on the live record kept every property the snapshot
    // omits (research firsts, hot-customs flags, debt clocks, a nested bag's extra counters), so
    // loading an earlier save inherited progress from the later run and a first-time discovery
    // could no longer pay: its grant key was still on the ledger. The record is rebuilt in place
    // because other owners hold the object itself.
    const fresh = defaultPlayer();
    for (const key of Object.keys(player)) {
      if (key === 'cargo' || Object.hasOwn(fresh, key) || Object.hasOwn(p, key)) continue;
      delete player[key];
    }
    for (const key of Object.keys(fresh)) {
      if (key !== 'cargo') player[key] = fresh[key];
    }
    for (const k in p) {
      if (k === 'cargo' || isUnsafePlainKey(k)) continue;
      const incoming = p[k];
      const base = fresh[k];
      // Shallow-merge nested bags over the default so an older save cannot drop newer default
      // keys (hints, massSeed); a bag with no default is the save's alone.
      if (
        incoming && typeof incoming === 'object' && !Array.isArray(incoming)
        && base && typeof base === 'object' && !Array.isArray(base)
      ) {
        player[k] = Object.assign({}, base, incoming);
        continue;
      }
      player[k] = incoming;
    }
    player.cargo = cargo;
  },

  _restoreCargo(c) {
    const cargo = this.state.player.cargo;
    if (!c) return;
    // The slot list is the record. v24 saves carry it; anything older arrived through the
    // migration with slots already packed. A crafted/absent list falls back to the items map,
    // which the cargo owner packs into slots on first touch — same law, nothing lost.
    if (Array.isArray(c.slots)) {
      cargo.slots = clonePlain(c.slots).filter((s) => s && typeof s.commodityId === 'string'
        && Number.isFinite(s.qty) && s.qty > 0)
        .map((s) => ({ commodityId: s.commodityId, qty: Math.floor(s.qty) }));
    } else if (Object.hasOwn(cargo, 'slots')) delete cargo.slots;
    if (typeof c.slotCount === 'number' && c.slotCount > 0) cargo.slotCount = Math.floor(c.slotCount);
    if (Array.isArray(cargo.slots)) {
      const items = {};
      for (const s of cargo.slots) items[s.commodityId] = (items[s.commodityId] || 0) + s.qty;
      cargo.items = items;
    } else {
      cargo.items = c.items || {};
    }
    if (typeof c.capVolume === 'number') cargo.capVolume = c.capVolume;
    if (typeof c.capMass === 'number') cargo.capMass = c.capMass;
    if (Array.isArray(c.richLots)) cargo.richLots = clonePlain(c.richLots);
    else if (Object.hasOwn(cargo, 'richLots')) delete cargo.richLots;
    if (c.salvageBay && typeof c.salvageBay === 'object' && (c.salvageBay.items || Array.isArray(c.salvageBay.slots))) {
      // usedVolume is a cache: the cargo owner recomputes it from the slots right after the restore.
      const bay = {
        items: c.salvageBay.items && typeof c.salvageBay.items === 'object' ? clonePlain(c.salvageBay.items) : {},
        usedVolume: 0,
      };
      if (Array.isArray(c.salvageBay.slots)) {
        bay.slots = clonePlain(c.salvageBay.slots).filter((s) => s && typeof s.commodityId === 'string'
          && Number.isFinite(s.qty) && s.qty > 0)
          .map((s) => ({ commodityId: s.commodityId, qty: Math.floor(s.qty) }));
      }
      this.state.player.salvageBay = bay;
    } else if (Object.hasOwn(this.state.player, 'salvageBay')) delete this.state.player.salvageBay;
    // Drift moisture-loss accumulator (row 542): restored or cleared with the cargo record, same
    // optional-key law as salvageBay — a save that never melted leaves no key behind.
    if (c.moisture && typeof c.moisture === 'object' && !Array.isArray(c.moisture)) cargo.moisture = clonePlain(c.moisture);
    else if (Object.hasOwn(cargo, 'moisture')) delete cargo.moisture;
  },

  _restoreFlight(flight) {
    const mode = flight && (flight.mode === 'cruise' || flight.mode === 'lane') ? flight.mode : 'manual';
    this.state.flight = {
      mode,
      previousMode: 'manual',
      modeReason: 'load',
      modeChangedTick: Number.isFinite(flight && flight.modeChangedTick) ? flight.modeChangedTick : 0,
    };
  },

  _restoreMissions(d) {
    if (!d) return;
    const payload = normalizeMissionSavePayload(d);
    const sys = this.registry && this.registry.get && this.registry.get('missions');
    if (sys && typeof sys.deserialize === 'function') {
      // SFQ-B228: through the wrapper so a throw names the region on the receipt.
      this._callDeserialize('missions', payload);
      return;
    }
    if (payload.boards || payload.active || payload.completedLog || payload.receipts) {
      this.state.missions.boards = payload.boards || {};
      this.state.missions.active = payload.active || [];
      this.state.missions.completedLog = payload.completedLog || [];
      this.state.missions.receipts = Array.isArray(payload.receipts) ? payload.receipts.slice(0, 10) : [];
      this.state.missions.nextId = payload.nextId || 1;
      this.state.missions.config = payload.config || null;
    }
    // fh2-u-juno-rival fallback (no missions system registered): Juno's
    // ledger + dedupe ride the same payload; absent on old saves.
    if (Array.isArray(payload.junoRivalLedger) && payload.junoRivalLedger.length) {
      this.state.missions.junoRivalLedger = normalizeJunoRivalLedger(payload.junoRivalLedger)
        .map((row) => ({ ...row }));
    } else {
      delete this.state.missions.junoRivalLedger;
    }
    if (Array.isArray(payload.junoRivalCreditedIds) && payload.junoRivalCreditedIds.length) {
      this.state.missions.junoRivalCreditedIds = normalizeJunoRivalCreditedIds(payload.junoRivalCreditedIds);
    } else {
      delete this.state.missions.junoRivalCreditedIds;
    }
    // fh2-u-champion-bounties (fix) fallback (no missions system registered):
    // the champion bounty ledger rides the same payload; absent on old saves.
    const championBountyLedger = normalizeChampionBountyLedger(payload.championBountyLedger);
    if (Object.keys(championBountyLedger).length) {
      this.state.missions.championBountyLedger = championBountyLedger;
    } else {
      delete this.state.missions.championBountyLedger;
    }
    if (payload.story) this.state.story = payload.story;
  },

  // Async-lane twin: drives the system's chunked deserialize when present so boards/active
  // sections can paint between generator boundaries; falls back to the sync path unchanged.
  *_restoreMissionsChunked(d) {
    if (!d) return;
    const payload = normalizeMissionSavePayload(d);
    const sys = this.registry && this.registry.get && this.registry.get('missions');
    if (sys && typeof sys.deserializeChunked === 'function') {
      // SFQ-B228: through the wrapper so a throw names the region on the receipt.
      yield* this._callDeserializeChunked('missions', payload);
      return;
    }
    this._restoreMissions(d);
  },

  _restoreScenario(d) {
    const sys = this.registry && this.registry.get && this.registry.get('scenarioRuntime');
    if (sys && typeof sys.deserialize === 'function') {
      // SFQ-B228: through the wrapper so a throw names the region on the receipt.
      this._callDeserialize('scenarioRuntime', d);
      return;
    }
    if (d && typeof d === 'object') this.state.scenario = clonePlain(d);
  },

  _restoreAutomation(d) {
    if (!d) return;
    const sys = this.registry && this.registry.get && this.registry.get('automation');
    if (sys && typeof sys.deserialize === 'function') {
      // SFQ-B228: through the wrapper so a throw names the region on the receipt.
      this._callDeserialize('automation', d);
      return;
    }
    this.state.automation = d;
  },

  _restoreCrafting(d) {
    const payload = d || { queues: {} };
    const sys = this.registry && this.registry.get && this.registry.get('crafting');
    if (sys && typeof sys.deserialize === 'function') {
      // SFQ-B228: through the wrapper so a throw names the region on the receipt.
      this._callDeserialize('crafting', payload);
      return;
    }
    this.state.crafting = clonePlain(payload);
  },

  _restorePlayerTetherReference(d, entityIdRemap) {
    // Input and flight run before tetherGameplay re-adopts its private cache. Bind
    // the saved mirror only through its exact restored player attachment and save ref.
    const state = this.state;
    const tether = state.player?.tether;
    if (tether?.active === true) {
      const id = tether.attachmentId;
      const saved = typeof id === 'string' ? d?.attachments?.byId?.[id] : null;
      const cinderWreck = restoreCinderTowAttachment(state, d, this.registry?.get?.('aftermathWrecks'), entityIdRemap);
      const attachment = typeof id === 'string' ? state.combat?.attachments?.byId?.[id] : null;
      const savedTarget = saved?.targetRef?.kind === 'persistent' ? saved.targetRef.saveId : null;
      const semanticKey = ceresWorkfleetRefKey(saved?.targetRef);
      const semanticTarget = cinderWreck || (semanticKey ? resolveCeresWorkfleetEntityRef(state, saved.targetRef) : null);
      const mappedTarget = semanticTarget ? semanticTarget.id
        : savedTarget != null && entityIdRemap instanceof Map ? entityIdRemap.get(String(savedTarget)) : null;
      const player = state.entities?.get?.(state.playerId);
      const target = mappedTarget != null ? state.entities?.get?.(mappedTarget) : null;
      const mirrorMatches = tether.targetId === mappedTarget || (semanticTarget
        ? !(entityIdRemap instanceof Map) || !entityIdRemap.has(String(tether.targetId))
          || entityIdRemap.get(String(tether.targetId)) === mappedTarget
        : savedTarget != null && String(tether.targetId) === String(savedTarget));
      if (saved && saved.id === id && saved.ownerRef?.kind === 'player' && mirrorMatches
          && attachment?.id === id && attachment.state === 'active' && attachment.ownerId === state.playerId
          && attachment.targetId === mappedTarget && player && target && player !== target
          && player.alive !== false && target.alive !== false
          && Number.isSafeInteger(player.occupantGeneration) && player.occupantGeneration > 0
          && Number.isSafeInteger(target.occupantGeneration) && target.occupantGeneration > 0
          && attachment.ownerGeneration === player.occupantGeneration
          && attachment.targetGeneration === target.occupantGeneration) {
        tether.targetId = mappedTarget;
        this.registry?.get?.('missions')?.restoreTowCustody?.(target);
      } else {
        // A stale or unproven mirror must not steer toward a reused raw entity id.
        tether.active = false;
        tether.targetId = null;
        tether.attachmentId = null;
      }
    }
  },

  _restoreCombat(d, entityIdRemap) {
    const it = this._restoreCombatSteps(d, entityIdRemap);
    let r;
    while (!(r = it.next()).done) { /* synchronous lane runs the whole chain */ }
    return r.value;
  },

  *_restoreCombatSteps(d, entityIdRemap, incomingJobs = null) {
    const state = this.state;
    const resolveEntityRef = (ref) => {
      if (!ref || typeof ref !== 'object') return null;
      if (ref.kind === 'player') return state.playerId || null;
      if (ref.kind === 'worldJob') return resolveWorldJobCombatRef(state, ref, incomingJobs);
      if (ref.kind === 'persistent') {
        const mapped = entityIdRemap && entityIdRemap.get(String(ref.saveId));
        return mapped != null && state.entities?.has(mapped) ? mapped : null;
      }
      return null;
    };
    this._cancelCeresAttachmentRestore();
    yield* restoreCombatStateSteps(state, d, resolveEntityRef, { deferCeresAttachments: true });
    if (!hasPendingCeresWorkfleetAttachments(state)) return;
    const token = { state, combat: state.combat, sequence: this._restoreSequence,
      runEpoch: this._runEpoch, ready: false, off: [] };
    this._ceresAttachmentRestore = token;
    const resume = () => {
      if (this._ceresAttachmentRestore !== token || this.state !== token.state
          || state.combat !== token.combat || this._restoreSequence !== token.sequence
          || this._runEpoch !== token.runEpoch || !token.ready) return;
      resumeCeresWorkfleetAttachments(state);
      if (!hasPendingCeresWorkfleetAttachments(state)) this._cancelCeresAttachmentRestore();
    };
    token.resume = resume;
    for (const event of ['entity:spawned', 'entity:destroyed', 'entity:killed',
      'tether:attached', 'ceresWorkfleet:interrupted', 'save:loaded']) {
      const off = this.bus?.on?.(event, resume);
      if (typeof off === 'function') token.off.push(off);
    }
  },

  _restoreCeresEntityReferences(savedRefs, legacyBodies, remap) {
    this._cancelCeresEntityReferenceRestore();
    if (savedRefs != null && (!Array.isArray(savedRefs) || savedRefs.length > 4)) {
      throw new Error('invalid_ceres_reference_table');
    }
    const reject = saveId => {
      if (saveId && !remap.has(saveId)) remap.set(saveId, `ceres-ref:rejected:${saveId}`);
    };
    const rows = [...(savedRefs || []),
      ...legacyBodies.map(entity => ({ saveId: String(entity.id), ref: ceresWorkfleetEntityRef(entity) }))];
    const ids = new Map(), keys = new Map(), candidates = new Map();
    for (const row of rows) {
      const key = ceresWorkfleetRefKey(row?.ref), saveId = String(row?.saveId ?? '');
      const alias = `ceres-ref:${key}`;
      if (!key || !(saveId === alias || /^[1-9]\d*$/.test(saveId) && Number.isSafeInteger(Number(saveId)))) {
        reject(saveId); continue;
      }
      const pair = `${saveId}|${key}`;
      if (candidates.has(pair)) continue;
      ids.set(saveId, (ids.get(saveId) || 0) + 1); keys.set(key, (keys.get(key) || 0) + 1);
      const ref = row.ref.kind === 'worldRecord' ? { kind: 'worldRecord', recordId: row.ref.recordId }
        : { kind: 'worldSite', siteId: row.ref.siteId, payloadId: row.ref.payloadId, worldObjectId: row.ref.worldObjectId };
      candidates.set(pair, { saveId, alias, ref });
    }
    const pending = new Map();
    for (const entry of candidates.values()) {
      const key = ceresWorkfleetRefKey(entry.ref);
      if (ids.get(entry.saveId) !== 1 || keys.get(key) !== 1) { reject(entry.saveId); continue; }
      if (remap.has(entry.saveId)) continue;
      remap.set(entry.saveId, entry.alias);
      pending.set(key, entry);
    }
    if (!pending.size) return;
    const token = { state: this.state, sequence: this._restoreSequence, runEpoch: this._runEpoch,
      pending, remap, ready: false, observersReady: false, off: [] };
    this._ceresEntityReferenceRestore = token;
    token.resume = () => {
      if (this._ceresEntityReferenceRestore !== token || this.state !== token.state
          || this._restoreSequence !== token.sequence || this._runEpoch !== token.runEpoch || !token.ready) return;
      const rebound = new Map(), dropped = [];
      for (const [key, entry] of pending) {
        const entity = resolveCeresWorkfleetEntityRef(token.state, entry.ref);
        if (entity == null) continue;
        pending.delete(key);
        if (entity === false) { dropped.push(entry.alias); continue; }
        remap.set(entry.saveId, entity.id); remap.set(entry.alias, entity.id);
        rebound.set(entry.alias, entity.id);
      }
      if (token.observersReady && (rebound.size || dropped.length)) {
        this.registry?.get?.('stuntGrammar')?.resumeBodyReferences?.(rebound, dropped);
      }
      if (!pending.size) this._cancelCeresEntityReferenceRestore();
    };
    for (const event of ['entity:spawned', 'entity:destroyed', 'entity:killed', 'save:loaded']) {
      const off = this.bus?.on?.(event, token.resume);
      if (typeof off === 'function') token.off.push(off);
    }
  },

  _resumeCeresEntityReferences() {
    const token = this._ceresEntityReferenceRestore;
    if (token) { token.ready = true; token.resume(); }
  },

  _cancelCeresEntityReferenceRestore() {
    const token = this._ceresEntityReferenceRestore;
    this._ceresEntityReferenceRestore = null;
    for (const off of token?.off || []) off();
    if (token?.observersReady && token.pending.size) {
      this.registry?.get?.('stuntGrammar')?.resumeBodyReferences?.(new Map(),
        [...token.pending.values()].map(entry => entry.alias));
    }
  },

  _resumeCeresAttachmentRestore() {
    const token = this._ceresAttachmentRestore;
    if (token) { token.ready = true; token.resume(); }
  },

  _cancelCeresAttachmentRestore() {
    const token = this._ceresAttachmentRestore;
    this._ceresAttachmentRestore = null;
    if (!token) return;
    for (const off of token.off) off();
    if (token.state.combat === token.combat) cancelPendingCeresWorkfleetAttachments(token.state);
  },

  destroy() {
    const pendingSuperseded = this._pendingRunTransitionSuperseded;
    this._takePendingRunTransition();
    if (pendingSuperseded) pendingSuperseded();
    this._autosavePending = null; // its retry timer checks this and stops
    this._cancelSaveRequests();
    this._cancelCeresAttachmentRestore();
    this._cancelCeresEntityReferenceRestore();
  },

  /**
   * Packet 09: restore the capital boss scores, then rebind each non-terminal fight onto the
   * rematerialized runtime ids. Ordering contract (INTEGRATION-NOTES §6): world/combat/mission
   * owners restore FIRST (the score alone cannot preserve native subsystem damage), then the
   * score's restore() replays the saved records at the same saved tick, and finally the durable
   * role keys resolve the new ids. A fight whose boss did not rematerialize stays unresolved/
   * suspended (absence is not a kill); rebind is only called when a COMPLETE binding exists.
   */
  _restoreCapitalBossFights(snapshot) {
    for (const _ of this._restoreCapitalBossFightsChunked(snapshot)) { /* sync lane: inline */ }
  },

  // Generator twin: each fight record's reconcile/rebind is atomic, so yields sit only between
  // records — order and RNG consumption stay identical in both restore lanes.
  *_restoreCapitalBossFightsChunked(snapshot) {
    if (snapshot == null) return;
    const sys = this.registry && this.registry.get && this.registry.get('capitalBossEncounters');
    if (!sys || typeof sys.restore !== 'function') {
      throw new Error('Capital boss save present but the capitalBossEncounters owner is missing');
    }
    sys.restore(snapshot);
    const state = this.state;
    const fights = (state.capitalBossEncounters && state.capitalBossEncounters.fights) || {};
    const missionsSys = this.registry && this.registry.get && this.registry.get('missions');
    for (const record of Object.values(fights)) {
      // Mission owner reconciles its numeric target ids and the two issuance ledgers against the
      // durable actor/wing keys at the same point the score rebinds.
      if (missionsSys && typeof missionsSys.reconcileCapitalBossOwner === 'function') {
        try {
          missionsSys.reconcileCapitalBossOwner(record);
        } catch (error) {
          console.error('[save] capital boss mission reconcile', record && record.fightId, error);
        }
      }
      if (!record.terminal) {
        const binding = resolveCapitalBossRoleBinding({
          record,
          targetId: state.playerId,
          entities: state.entityList || [],
        });
        if (binding && typeof sys.rebind === 'function') sys.rebind(record.fightId, binding);
      }
      yield 'capital-boss-fight';
    }
  },

  // SG-06 reinforcement squads are announced, then queued on transient encounter owner state that
  // the load path rebuilds empty. The caller's data.ai._calledReinforcements latch persists on its
  // serialized entity, so a save inside the call→arrival window permanently silenced a squad the
  // player was told is inbound — and the caller could never call again. Clear the latch only for
  // callers whose call produced no surviving squad: a delivered stamp, a caller-tagged arrival,
  // or (for saves written before the tag existed) a squad member inside the leash all count as
  // delivered and keep the once-ever contract.
  _reconcileReinforcementLatches(entityIdRemap) {
    const state = this.state;
    if (!state || !state.entities || typeof state.entities.values !== 'function') return;
    // Commands and queues restart, but a live wing still owns its squad number.
    let nextSeq = 1;
    const callers = [];
    const fieldedByCaller = new Set();
    const unownedFielded = [];
    for (const e of state.entities.values()) {
      const ai = e && e.data && e.data.ai;
      if (!ai || e.alive === false) continue;
      if (ai.spawnContext === 'sg06_reinforcement') {
        const enc = e.data.encounter;
        if (Number.isSafeInteger(enc?.commandSeq) && enc.commandSeq < Number.MAX_SAFE_INTEGER) {
          nextSeq = Math.max(nextSeq, enc.commandSeq + 1);
        }
        if (enc && enc.callerId != null) {
          const mapped = entityIdRemap && entityIdRemap.get(String(enc.callerId));
          if (mapped != null) enc.callerId = mapped;
          fieldedByCaller.add(enc.callerId);
        } else {
          unownedFielded.push(e);
        }
      }
      if (ai._calledReinforcements === true && ai._reinforcementsDelivered !== true) {
        callers.push(e);
      }
    }
    state.aiEncounter = { schemaVersion: AI_CONTRACT_VERSION, nextSeq, commands: [] };
    for (const e of callers) {
      const ai = e.data.ai;
      let arrived = fieldedByCaller.has(e.id);
      if (!arrived) {
        for (const s of unownedFielded) {
          if (e.pos && s.pos
            && Math.hypot(s.pos.x - e.pos.x, s.pos.z - e.pos.z) <= 2600) {
            arrived = true;
            break;
          }
        }
      }
      if (!arrived) ai._calledReinforcements = false;
    }
  },

  _restoreSettings(d) {
    if (!d) return;
    // Deep-merge so new nested defaults absent from an old save survive (forward-compat).
    const saveSettings = migrateDefaultShadowsProfile(migrateGameMotionDefault(migrateDefaultMutedAudioProfile(
      migrateDamageNumbersProfile(migrateCaptureDefaultProfile(migrateOneSetOfKeysProfile(clonePlain(d)))),
    )));
    let restored = sanitizeRestoredSettings(mergeProfileSettings(this.state.settings, saveSettings));
    const profile = migrateDefaultShadowsProfile(migrateGameMotionDefault(migrateDefaultMutedAudioProfile(
      migrateDamageNumbersProfile(migrateCaptureDefaultProfile(migrateOneSetOfKeysProfile(this._readProfileSettings()))),
    )));
    if (profile) {
      restored = sanitizeRestoredSettings(mergeProfileSettings(restored, profile));
      // FB-005: rumble level is profile-scoped and never persisted inside a save slot. The
      // profile merge normally wins outright; when the profile predates the setting, the save's
      // copy must not leak through either — the shipped default stands.
      const profileHaptics = profile.accessibility && profile.accessibility.haptics;
      if (profileHaptics !== 'off' && profileHaptics !== 'low' && profileHaptics !== 'full'
        && restored.accessibility) {
        restored.accessibility.haptics = 'full';
      }
    }
    // The flight resolver and the settings editor must see the same migrated
    // seats. In particular [] is an explicit unbind, not a request for an alias.
    for (const map of [restored.controls.bindings, restored.controls.gamepad.bindings]) {
      if (!map || typeof map !== 'object' || Array.isArray(map)) continue;
      for (const verb of POWER_VERBS) {
        if (Object.hasOwn(map, verb)) continue;
        const inherited = savedCodesForPower(map, verb);
        if (inherited !== undefined) map[verb] = inherited;
      }
    }
    this.state.settings = restored;
    // Under the whole-sim lane, state.settings is main-owned and NOT mirrored:
    // this wholesale restore must be replayed main-side or the facade answers
    // stale reads. `settings:restored` bridges worker→main (clone the merge —
    // live objects never cross the lane).
    if (this.bus && typeof this.bus.emit === 'function') {
      try { this.bus.emit('settings:restored', { settings: clonePlain(restored) }); } catch (e) {}
    }
  },

  _restoreTrackedMissionFromNav() {
    const wp = this.state.nav && this.state.nav.waypoint;
    const ui = this.state.ui;
    if (!ui || !wp || wp.kind !== 'mission' || wp.missionId == null) return;
    const active = this.state.missions && this.state.missions.active;
    if (Array.isArray(active) && active.some((m) => m && m.id === wp.missionId && m.status === 'active')) {
      ui.trackedMissionId = wp.missionId;
    }
  },

  _restoreNav(d) {
    const restored = sanitizeNavState(d, { forRestore: true });
    this.state.nav = restored;
    if (this.bus && typeof this.bus.emit === 'function') {
      this.bus.emit('nav:waypoint', restored.waypoint || null);
      if (restored.autopilot && restored.autopilot.status === 'rendezvous-replot') {
        this.bus.emit('toast', { text: 'Replot the recovery course — the saved burn was chasing a moving ship.', kind: 'info', ttl: 4 });
      }
    }
  },

  // SFQ-B228: the restore walk is the only place that knows which region's data refused to
  // come back, so a throwing deserialize is annotated with `.region` before it propagates.
  // The load still fails closed exactly as before — the annotation only upgrades the
  // recovery receipt's cause from a raw internal string to 'damaged <region> data'
  // (uiRoot saveErrorText). Never swallowed here.
  //
  // Review follow-up: regions whose deserialize takes extra arguments (fields/stuntGrammar
  // ride entityIdRemap) or that are not registry systems (screenMemory) cannot ride the
  // wrappers below; they annotate through this helper instead.
  _annotateRegion(err, name) {
    const error = (err instanceof Error) ? err : new Error(String(err));
    error.region = name;
    return error;
  },

  _callDeserialize(name, data, context) {
    const sys = this.registry && this.registry.get && this.registry.get(name);
    if (sys && typeof sys.deserialize === 'function') {
      try {
        sys.deserialize(data, context);
      } catch (err) {
        const error = (err instanceof Error) ? err : new Error(String(err));
        error.region = name;
        throw error;
      }
    }
  },

  // Async-lane twin: a system exposing deserializeChunked gets sliced at its own section
  // boundaries; everyone else runs the same synchronous deserialize the sync lane uses.
  *_callDeserializeChunked(name, data, context) {
    const sys = this.registry && this.registry.get && this.registry.get(name);
    if (sys && typeof sys.deserializeChunked === 'function') {
      try {
        yield* sys.deserializeChunked.call(sys, data, context);
      } catch (err) {
        const error = (err instanceof Error) ? err : new Error(String(err));
        error.region = name;
        throw error;
      }
      return;
    }
    this._callDeserialize(name, data, context);
  },

  // Despawn every live entity, disposing meshes (synchronous, outside the sim sweep), and reset the
  // id allocator. vfx only "explodes" asteroids/wrecks/drones on entity:destroyed (cosmetic) and the
  // player is a ship → no junk entities are spawned by this (verified: mining listens to
  // entity:killed/loot:drop, not entity:destroyed).
  _clearEntities() {
    for (const _ of save._clearEntitiesChunked.call(this)) { /* sync lane: every batch inline */ }
  },

  // A generator so the async restore lane can paint between batches — each entity:destroyed
  // fan-out disposes a mesh tree, so on a populated sector this is the biggest single brick
  // in the whole restore. The synchronous lane drains every yield inline, so ordering and
  // the single-writer final reset are identical either way.
  *_clearEntitiesChunked() {
    const state = this.state;
    const list = state.entityList;
    // The window is slice-bounded as well as count-bounded: each destroyed emit disposes a
    // mesh tree, so a fixed 16 clears can exceed the restore driver's frame gate as one
    // indivisible stretch. Order and the final reset are unchanged — only the yield cadence.
    let sliceStart = nowMs();
    for (let i = list.length - 1; i >= 0; i--) {
      const e = list[i];
      e.alive = false;
      // Restore reissues entity objects under the same ids; anything still holding this corpse
      // (module scratches, deferred closures) would otherwise pin its mesh tree forever.
      clearEntityRuntime(e);
      try {
        this.bus.emit('entity:destroyed', {
          id: e.id, type: e.type, pos: { x: e.pos.x, z: e.pos.z }, radius: e.radius, factionId: e.factionId,
          reason: 'save_restore',
        });
      } catch (err) { /* a render/vfx handler must not abort the clear */ }
      if ((list.length - i) % RESTORE_ENTITY_CLEAR_BATCH === 0
          || nowMs() - sliceStart >= RESTORE_YIELD_SLICE_MS) {
        yield 'entities-clearing';
        sliceStart = nowMs();
      }
    }
    const store = projectileStoreFor(state);
    for (const entity of list) freeProjectileSlot(entity, store);
    state.entities.clear(); resetEntityTransforms(state);
    state.entityList.length = 0;
    state.freeIds.length = 0;
    state.nextEntityId = 1;
    state.playerId = 0;
  },

  // Spawn the saved player ship through the canonical factory (assigns a fresh id, emits
  // entity:spawned so render rebuilds its mesh). We DON'T trust the saved id (spawnEntity ignores it).
  _spawnPlayer(saved, entityIdRemap = null) {
    const state = this.state;
    if (!saved) {
      console.warn('[save] no player entity in save; player not restored');
      return;
    }
    const spec = clonePlain(saved);
    delete spec.id; delete spec._isPlayer;
    // Legacy/current saves may contain ttl:0 because Infinity was JSON-sanitized on write.
    // A player ship is not a timed entity, so restore it as non-expiring.
    if (!Number.isFinite(spec.ttl) || spec.ttl <= 0) spec.ttl = Infinity;
    spec.flags = Object.assign({}, spec.flags, { noInterp: true });
    const savedActivity = spec.activity;
    delete spec.activity;
    const e = this.helpers.spawnEntity(spec);
    attachSavedActivity(e, savedActivity);
    this._stampSavedRuntimeKeys?.(e, saved);
    if (saved._flightFrameTravel && typeof saved._flightFrameTravel === 'object') {
      e._flightFrame = { ...(e._flightFrame || {}), ...clonePlain(saved._flightFrameTravel) };
    }
    if (!assignPilotSeat(state, e)) throw new Error('Restored pilot was replaced during spawn');
    state.nextEntityId = Math.max(state.nextEntityId, e.id + 1);
    if (entityIdRemap) {
      entityIdRemap.set('player', e.id);
      if (saved.id != null) entityIdRemap.set(String(saved.id), e.id);
    }
  },

  // Runtime keys a fresh spawn or a rebuilt twin may carry differently from straight
  // play (tow links, intent, collision proxy, propulsion placeholder, kestrel mark):
  // the saved row wins, including absence of the key altogether.
  _stampSavedRuntimeKeys(entity, saved) {
    if (!entity || !saved || typeof saved !== 'object') return;
    if (!entity.data || typeof entity.data !== 'object') entity.data = {};
    const sd = saved.data && typeof saved.data === 'object' ? saved.data : {};
    for (const key of SAVED_RUNTIME_STAMP_KEYS) {
      if (key in sd) entity.data[key] = clonePlain(sd[key]);
      else delete entity.data[key];
    }
    // Occupant generation is stamped into ordnance attackSource records; a respawned
    // hull must keep the generation straight play minted it with, not a fresh one.
    // Catalog stations are exempt: their carrier/anchor identity binds the generation
    // minted at spawn, and restamping breaks restoredCatalogStationAnchor/liveCarrier.
    if (entity.type !== 'station' && Number.isSafeInteger(saved.occupantGeneration)) entity.occupantGeneration = saved.occupantGeneration;
  },

  // The serialize projection assigns a worldRecordId to the carrier copy when
  // the live entity has none (or a different authored one). The projected id
  // is the record's identity for outcome propagation (world.js kill path
  // reads the live field; kill-time re-minting is sequence-dependent and
  // cannot reproduce it), so a projected id stays on the restored body. Only
  // an authored pre-projection id is re-aligned: the projection must not
  // overwrite the identity straight play actually minted.
  _restoreProjectedWorldRecordId(entity, saved) {
    if (!saved || !('projectedWorldRecordId' in saved) || !entity?.data) return;
    const prior = saved.projectedWorldRecordId;
    if (typeof prior === 'string' && prior) {
      entity.data.worldRecordId = prior;
      registerEntityWorldRecordId(this.state?.entityIndex, entity);
    }
  },

  _spawnPersistentEntities(savedList, entityIdRemap = null, batch = null) {
    if (!Array.isArray(savedList)) return 0;
    if (savedList.length > SAVE_IMPORT_MAX_PERSISTENT_ENTITIES) {
      throw new Error('persistent_entity_limit');
    }
    const state = this.state;
    const startIndex = batch && Number.isSafeInteger(batch.startIndex) && batch.startIndex > 0
      ? Math.min(batch.startIndex, savedList.length)
      : 0;
    const limit = batch && Number.isFinite(batch.limit) ? Math.max(0, batch.limit) : Infinity;
    // Sector regen deliberately keeps flags.persistent actors alive, so on load they are still
    // standing when the saved copies arrive. The envelope is authoritative: clear the survivors
    // first or every save→load roundtrip spawns a duplicate generation (save size grew ~+40KB
    // per quick-load in the release soak until the 5MB localStorage quota refused writes).
    if (!batch || batch.clearStale !== false) {
      const removeEntity = this.helpers && this.helpers.removeEntity;
      if (typeof removeEntity === 'function') {
        // The envelope is authoritative even when regeneration has not stamped its durable
        // shells persistent yet. Match the incoming stable identities directly; flag timing
        // otherwise leaves a regenerated twin beside the saved carrier.
        const incomingRecordIds = new Set();
        const incomingStableKeys = new Set();
        for (const saved of savedList) {
          if (!saved || typeof saved !== 'object') continue;
          const recordId = saved.data && saved.data.worldRecordId;
          if (recordId != null) incomingRecordIds.add(recordId);
          // Derive the key from the row's own data: rows written before shard keys split
          // carry one shared boulder key for every shard of a fractured boulder.
          const stableKey = stableEntityKeyOf(saved) || saved.stableEntityKey;
          if (stableKey) incomingStableKeys.add(stableKey);
          // A broken boulder's shards stand for it: the saved world has no whole boulder, so its
          // regenerated twin and dormant field row are consumed here, never respawned beside them.
          // This only sweeps; it never names a carrier for the collapse below.
          const parentKey = legacyStableEntityKeyOf(saved);
          if (parentKey) incomingStableKeys.add(parentKey);
        }
        const staleIds = [];
        if (!this._restoreStableEntityCarriers) this._restoreStableEntityCarriers = new Map();
        for (const e of state.entityList) {
          if (!e || e.id === state.playerId || e.isPlayer) continue;
          if (isRestoredCatalogStation(state, e)) continue;
          const persistent = (e.flags && e.flags.persistent) || (e.data && e.data.persistent) || hasCatalogWitness(e);
          const recordId = e.data && e.data.worldRecordId;
          const stableKey = stableEntityKeyOf(e);
          // The saved row is the truth for anything the player could have moved, damaged or
          // bound: a regenerated twin (flagged or not) is removed here and the envelope row
          // respawns the carrier with its saved body. Adopting the twin instead would skip the
          // saved row and reset a towed wreck or a convoy to its regenerated state on Continue.
          if (persistent || (recordId != null && incomingRecordIds.has(recordId))
            || (stableKey && incomingStableKeys.has(stableKey))) staleIds.push(e.id);
        }
        for (const id of staleIds) removeEntity(id, { immediate: true, reason: 'save_restore' });
        // Restored persistent asteroids do not arrive through promoteAsteroidFieldRock, so the
        // regenerated dormant field row would otherwise survive beside the envelope body and
        // promote a twin on a later approach. The envelope is authoritative: consume those rows
        // once, keyed by the same stable identity the live stale sweep uses.
        dropAsteroidFieldStableKeys(state, incomingStableKeys);
      }
    }
    const end = Math.min(savedList.length, startIndex + limit);
    // The batch is slice-bounded as well as count-bounded: each spawn pays clonePlain +
    // spawnEntity + the synchronous entity:spawned fan-out, so 16 station-size records can
    // exceed the restore driver's frame gate as one indivisible stretch. Always run at
    // least one spawn per call so the batch loop cannot spin.
    const sliceStart = nowMs();
    let spawnIndex = startIndex;
    for (; spawnIndex < end; spawnIndex++) {
      if (spawnIndex > startIndex && nowMs() - sliceStart >= RESTORE_YIELD_SLICE_MS) break;
      const saved = savedList[spawnIndex];
      if (!saved || typeof saved !== 'object') continue;
      const restoredStation = restoredCatalogStation(state, saved);
      if (restoredStation) {
        this._stampSavedRuntimeKeys?.(restoredStation, saved);
        // The restore stamp is load scaffolding: the saved row wins for the flag too.
        if (!restoredStation.flags || typeof restoredStation.flags !== 'object') restoredStation.flags = {};
        if (saved.flags?.persistent === true) restoredStation.flags.persistent = true;
        else if (saved.flags?.persistent === false) restoredStation.flags.persistent = false;
        else delete restoredStation.flags.persistent; stampCatalogWitness(restoredStation); this._restoreProjectedWorldRecordId?.(restoredStation, saved);
        if (entityIdRemap && saved.id != null) entityIdRemap.set(String(saved.id), restoredStation.id);
        continue;
      }
      const spec = clonePlain(saved);
      delete spec._isPlayer; delete spec.projectedWorldRecordId;
      // Wrong-typed numerics survive clonePlain — makeEntity copies spec fields verbatim.
      scrubRestoredNumericFields(spec);
      const starterRecordId = spec.data?.worldRecordId;
      const starterRecord = starterRecordId == null ? null : state.world?.records?.byId?.[starterRecordId];
      const starterMass = starterBuoySavedMass(spec, starterRecord);
      if (starterMass != null) {
        spec.mass = starterMass;
        spec.physicsBody.mass = starterMass;
      }
      // One live hull per worldRecordId: an envelope written by a leaking build can hold
      // several saved copies for one durable record — later copies collapse onto the first
      // respawned carrier and their saved ids still remap for referents (combat targets,
      // deployable owner/host refs). The record rematerialize is deferred separately via
      // state.restoreEnvelopeRecordIds, so the only carrier met here is an earlier copy.
      const recordId = spec.data && spec.data.worldRecordId;
      if (recordId != null) {
        const scoped = this._restoreRecordCarriers?.get(recordId);
        const carrier = (scoped && state.entities.get(scoped.id) === scoped) ? scoped : indexedWorldRecordEntity(state, recordId);
        if (carrier && carrier.id !== state.playerId) {
          if (!carrier.flags || typeof carrier.flags !== 'object') carrier.flags = {};
          if (saved.flags?.persistent === true) carrier.flags.persistent = true;
          else delete carrier.flags.persistent;
          this._stampSavedRuntimeKeys?.(carrier, saved); this._restoreProjectedWorldRecordId?.(carrier, saved); (this._restoreRecordCarriers ||= new Map()).set(recordId, carrier);
          if (entityIdRemap && saved.id != null) entityIdRemap.set(String(saved.id), carrier.id);
          continue;
        }
      }
      // A payload the chunked rebuild already spawned sits at its saved id (POI cargo):
      // adopt that body instead of minting a second one at a fresh id.
      if (saved.type === 'payload' && Number.isSafeInteger(saved.id)) {
        const occupant = state.entities && state.entities.get(saved.id);
        // Never another saved crate that merely took this number earlier in the same pass:
        // adopting that one would overwrite it and lose this one.
        if (occupant && occupant.alive !== false && occupant.type === 'payload'
          && !this._restoredBodies?.has(occupant)
          && stableEntityKeyOf(occupant) === stableEntityKeyOf(saved)) {
          if (saved.pos && occupant.pos) {
            occupant.pos.set(saved.pos.x || 0, finiteY(saved.pos), saved.pos.z || 0);
            if (occupant.prevPos) occupant.prevPos.copy(occupant.pos);
          }
          if (saved.vel && occupant.vel) occupant.vel.set(saved.vel.x || 0, finiteY(saved.vel), saved.vel.z || 0);
          this._stampSavedRuntimeKeys?.(occupant, saved); this._restoreProjectedWorldRecordId?.(occupant, saved); if (saved.data?.worldRecordId != null) (this._restoreRecordCarriers ||= new Map()).set(saved.data.worldRecordId, occupant);
          if (entityIdRemap) entityIdRemap.set(String(saved.id), occupant.id);
          continue;
        }
      }
      // Reclaim the saved id when it is still free. entityList order at save time is not id
      // order (dead bodies leave swap-removed holes), so sequential re-allocation silently
      // permutes survivor ids and breaks save→load→continue state parity. The spawn helper
      // treats a positive spec.id as a reservation and falls back when it is taken.
      // A ledger placeholder row restored from the envelope is not a live occupant:
      // the saved row reclaims its id and later materialization overwrites the row.
      const reclaimableLedger = state.restoreReservedEntityIds instanceof Set
        && state.restoreReservedEntityIds.has(spec.id);
      if (!(Number.isSafeInteger(spec.id) && spec.id > 0 && spec.id < Number.MAX_SAFE_INTEGER
          && !(state.entities && state.entities.has(spec.id))
          && (!worldLedgerHoldsId(state.world, spec.id) || reclaimableLedger))) {
        delete spec.id;
      }
      const isProjectile = spec.type === 'projectile';
      // A restored gyre ball is transient too — it's a different type but the same
      // class of in-flight damage dealer, and the whole sim (snag/pull/suck guards,
      // sector regen wipe) relies on live bodies never carrying flags.persistent.
      const isGyreBall = !!(spec.data && spec.data.gyreLaunched);
      const isCapitalPlate = isDetachedCapitalPlate(spec);
      // A saved lane beacon or hauler is live lane furniture, not a durable actor.
      const isLaneBody = isLaneInfrastructureBody(spec);
      if (!isProjectile && !isGyreBall && (!Number.isFinite(spec.ttl) || spec.ttl <= 0)) spec.ttl = Infinity;
      // Transient bodies qualify afresh on every save without becoming permanent.
      const keepPersistent = saved.flags?.persistent === true && !isProjectile && !isGyreBall
        && !isCapitalPlate && !isLaneBody;
      spec.flags = Object.assign({}, spec.flags, { noInterp: true });
      if (keepPersistent) spec.flags.persistent = true;
      else if (saved.flags?.persistent === false) spec.flags.persistent = false;
      else delete spec.flags.persistent;
      // A saved hostile constraint owner is included by its live attachment, not promoted to a durable actor.
      if(batch?.transientCeresOwners?.has(String(saved.id))&&saved.flags?.persistent!==true)delete spec.flags.persistent;
      if (isProjectile && entityIdRemap) {
        const mappedOwner = spec.ownerId != null ? entityIdRemap.get(String(spec.ownerId)) : null;
        if (mappedOwner != null) spec.ownerId = mappedOwner;
        const target = spec.data && spec.data.targetId;
        if (target != null) {
          const mappedTarget = entityIdRemap.get(String(target));
          if (mappedTarget != null) spec.data.targetId = mappedTarget;
        }
      }
      // Stable identity names one world thing, not a generation of copies. Envelopes written
      // before the dormant-row consume fix can already carry duplicate generations; collapse
      // them onto the first restored carrier while preserving their id remap for references.
      const stableKey = stableEntityKeyOf(spec) || spec.stableEntityKey;
      if (stableKey) {
        if (!this._restoreStableEntityCarriers) this._restoreStableEntityCarriers = new Map();
        const carrier = this._restoreStableEntityCarriers.get(stableKey);
        if (carrier && state.entities.get(carrier.id) === carrier) {
          this._stampSavedRuntimeKeys?.(carrier, saved); this._restoreProjectedWorldRecordId?.(carrier, saved);
          if (entityIdRemap && saved.id != null) entityIdRemap.set(String(saved.id), carrier.id);
          continue;
        }
      }
      const savedActivity = spec.activity;
      delete spec.activity;
      const e = this.helpers.spawnEntity(spec);
      (this._restoredBodies ||= new WeakSet()).add(e);
      // Ordinary spawns construct planar vectors. Restore the saved vertical
      // components before the first native sync, including interpolation history.
      if (Number.isFinite(spec.pos?.y)) e.prevPos.y = e.pos.y = spec.pos.y;
      if (Number.isFinite(spec.vel?.y)) e.vel.y = spec.vel.y;
      attachSavedActivity(e, savedActivity);
      bindRestoredCatalogStation(state, saved, e); if (isRestoredCatalogStation(state, e)) stampCatalogWitness(e);
      this._stampSavedRuntimeKeys?.(e, saved); this._restoreProjectedWorldRecordId?.(e, saved); if (recordId != null) (this._restoreRecordCarriers ||= new Map()).set(recordId, e);
      state.nextEntityId = Math.max(state.nextEntityId, e.id + 1);
      if (stableKey) {
        if (!this._restoreStableEntityCarriers) this._restoreStableEntityCarriers = new Map();
        this._restoreStableEntityCarriers.set(stableKey, e);
      }
      if (entityIdRemap && saved.id != null) entityIdRemap.set(String(saved.id), e.id);
    }
    return spawnIndex;
  },

  _applySavedVitals(saved) {
    if (!saved) return;
    const e = this.helpers.getEntity(this.state.playerId);
    if (!e) return;
    if (typeof saved.hull === 'number') e.hull = saved.hull;
    if (typeof saved.armorHp === 'number') e.armorHp = saved.armorHp;
    if (typeof saved.shield === 'number') e.shield = saved.shield;
    if (typeof saved.cap === 'number') e.cap = saved.cap;
  },

  _applySavedPose(saved) {
    if (!saved) return;
    const e = this.helpers.getEntity(this.state.playerId);
    if (!e) return;
    if (saved.pos) { e.pos.set(saved.pos.x || 0, finiteY(saved.pos), saved.pos.z || 0); e.prevPos.copy(e.pos); }
    if (saved.vel) e.vel.set(saved.vel.x || 0, finiteY(saved.vel), saved.vel.z || 0);
    if (e.pos.y || e.vel.y) e._resumeFlightHeight = true;
    if (typeof saved.rot === 'number') { e.rot = saved.rot; e.prevRot = saved.rot; }
    if (typeof saved.angVel === 'number') e.angVel = saved.angVel;
    e.flags.noInterp = true; // skip interpolation this frame (teleport)
    this._stampSavedRuntimeKeys?.(e, saved);
    if (saved._flightFrameTravel && typeof saved._flightFrameTravel === 'object') {
      e._flightFrame = { ...(e._flightFrame || {}), ...clonePlain(saved._flightFrameTravel) };
    }
  },

  // Dock/UI session state must not survive a load — autosaves taken while docked used to persist
  // player.flags.docked and freeze flight/weapons/mining on Continue.
  _reconcileFlightReadyAfterLoad() {
    const state = this.state;
    const player = this.helpers.getEntity(state.playerId);
    if (player && player.flags) {
      player.flags.docked = false;
      player.flags.invuln = false;
    }
    if (player) delete player._invulnUntil;

    const combat = this.registry && this.registry.get && this.registry.get('combat');
    if (combat && typeof combat.setPlayerDocked === 'function') {
      combat.setPlayerDocked(false);
    } else if (player && player.flags) {
      player.flags.invuln = true;
      player._invulnUntil = (state.simTime || 0) + 4;
    }

    if (state.ui) {
      state.ui.docked = false;
      state.ui.dockedStationId = null;
    }
    if (state.jump && (state.jump.state === 'CHARGING' || state.jump.state === 'JUMPING')) {
      state.jump.state = 'IDLE';
      state.jump.chargeT = 0;
      state.jump.cooldownT = 0;
      state.jump.targetSectorId = null;
      state.jump.via = null;
    }
  },

  // Saved target ids point at NPCs that get fresh ids when the sector regenerates → null them.
  _clearStaleTargets() {
    const state = this.state;
    state.player.targetId = null;
    const e = this.helpers.getEntity(state.playerId);
    if (e && e.data && e.data.combat) {
      e.data.combat.targetId = null;
      e.data.combat.lockTarget = null;
      e.data.combat.lockProgress = 0;
    }
  },

  _clearMissionRuntimeForRestore() {
    const state = this.state;
    const missions = state.missions;
    if (missions && Array.isArray(missions.active)) {
      for (const m of missions.active) {
        if (!m) continue;
        m.targetEntityIds = [];
        m._escorteeId = null;
        m._escorteeArrived = false;
      }
      missions.active = [];
    }
    if (state.ui) state.ui.trackedMissionId = null;
  },

  // ── file export / import ────────────────────────────────────────────────────────────────────

  async exportBrokenSlot(slot) {
    return this._campaignRequest({ op: 'raw', ...slotAddress(slot, this._campaignId) });
  },

  async exportSlotAsync(slot) {
    const card = (await this.listSlots())[slot];
    const backup = card?.integrity === 'recovery';
    const result = await this._readCampaign(slot, { op: 'export', backup });
    if (!result.ok) return null;
    // The card already shows the backup, so say the file that left is the older copy.
    if (backup) this.bus.emit('save:exportRecovery', { slot, source: 'previous_generation', recoveredSavedAt: card.savedAt || null });
    return this._attachProfileToExport(result.text);
  },

  // FB-104 — the two profile-level side bags (achievement ledger, crucible records) sit outside
  // the save envelope by design, so the export bundle carries them under `profile`. Each rides
  // as the exact stored JSON object; a missing or unreadable bag is simply absent, and with
  // neither present the export is the plain envelope byte-for-byte.
  _profileBundleSection() {
    const bags = {};
    for (const [name, key] of [
      ['achievements', ACHIEVEMENTS_STORAGE_KEY],
      ['crucibleMeta', CRUCIBLE_META_STORAGE_KEY],
    ]) {
      let raw = null;
      try { raw = this._profile?.getItem(key); } catch (err) { raw = null; }
      if (typeof raw !== 'string' || !raw) continue;
      try {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) bags[name] = parsed;
      } catch (err) { /* an unparsable bag is omitted rather than exported as garbage */ }
    }
    return Object.keys(bags).length ? bags : null;
  },

  // FB-104 — attach the profile section to whichever JSON the export resolved: a plain envelope
  // or the gzip wrapper (whose payload stays the plain envelope; the sibling rides on the outer
  // object and decodeSaveEnvelopeText surfaces it on import).
  _attachProfileToExport(json) {
    const profile = this._profileBundleSection();
    if (!profile || typeof json !== 'string' || !json) return json;
    try {
      // A serialized object root takes the profile key textually — profile lands last in
      // both paths, so the splice emits the same bytes as parse+assign+stringify for the
      // shapes the exporters produce, without an O(blob) roundtrip on the click task.
      if (json.length > 2 && json.charCodeAt(0) === 0x7b && json.charCodeAt(json.length - 1) === 0x7d
        && json.indexOf('"profile"') === -1) {
        return json.slice(0, -1) + ',"profile":' + JSON.stringify(profile) + '}';
      }
      const parsed = JSON.parse(json);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return json;
      parsed.profile = profile;
      return JSON.stringify(parsed);
    } catch (err) { return json; }
  },

  // FB-104 — the envelope has restored successfully when this runs, so each side bag merges into
  // the profile additively: the achievement write keeps the earliest unlock stamp and the max
  // of every counter, and mergeCrucibleProfiles never lowers a record. A hostile or unreadable
  // bag can forfeit its own transfer; it must never block or corrupt the world load.
  _importProfileSideBags(env, slot) {
    const profile = env && typeof env === 'object' ? env.profile : null;
    if (!profile || typeof profile !== 'object' || Array.isArray(profile)) return;
    if (!this._profile) return;
    const merged = {};
    try {
      if (profile.achievements != null) {
        const incoming = parseAchievementBag(profile.achievements);
        // The notice says what the file brought, not what the profile now holds.
        if (saveAchievementBag(incoming, this._profile)) merged.achievements = Object.keys(incoming.unlocked).length;
      }
    } catch (err) { /* the bag forfeits; the world load continues */ }
    try {
      if (profile.crucibleMeta != null) {
        const incoming = parseCrucibleMeta(profile.crucibleMeta);
        const next = mergeCrucibleProfiles(incoming, loadCrucibleMeta(this._profile));
        if (saveCrucibleMeta(next, this._profile)) merged.crucibleMeta = true;
      }
    } catch (err) { /* the bag forfeits; the world load continues */ }
    if (!Object.keys(merged).length) return;
    this.bus.emit('save:profile-imported', { slot, ...merged });
    // The live achievement ledger folds store keys back in on this signal — the same one a
    // regular side-bag write emits — so imported medals and records light up without a reload.
    this.bus.emit('save:store-synced', { ok: true, source: 'import' });
  },

  // Imported flights get their own folder, even if the export names an existing slot.
  async importString(jsonStr, slot) {
    const name = slot?.split(':').at(-1) || '1';
    if (AUTO_SLOTS.includes(name)) return false;
    const campaignId = crypto.randomUUID();
    const ok = await this.loadEnvelopeFromString(jsonStr, name, { requireCommit: true, campaignId });
    if (!ok || this._campaignId !== campaignId) return false;
    // The worker's import RPC awaits this write inside its step, so the write cannot wait for the step to end.
    const stepOpen = this._saveStepOpen; this._saveStepOpen = false;
    try { return this.saveAsync(name); } finally { this._saveStepOpen = stepOpen; }
  },

  /** Import from a File (FileReader → importString). Calls cb(ok) when done. */
  importFile(file, cb, slot) {
    if (!file) { if (cb) cb(false); return; }
    const bytes = Number(file.size);
    if (Number.isFinite(bytes) && bytes > SAVE_IMPORT_MAX_BYTES) {
      if (this.bus && typeof this.bus.emit === 'function') {
        this.bus.emit('save:error', {
          slot: 'import',
          reason: 'import_too_large',
          limit: SAVE_IMPORT_MAX_BYTES,
          actual: bytes,
        });
      }
      if (cb) cb(false);
      return;
    }
    if (typeof FileReader === 'undefined') { if (cb) cb(false); return; }
    // Same currency stamp the async load lanes take, press included: the file
    // read resolves on a later task, and a restore that commits in between owns
    // the error channel — a superseded import's read failure must not reach the
    // player over the newer run, and a successor press during the read must
    // fence the onload import before it can open over the successor.
    const pressSeq = this._noteLoadPress();
    const acceptSeq = this._restoreSequence;
    const acceptEpoch = this._runEpoch;
    const request = { acceptSeq, acceptEpoch, acceptPressSeq: pressSeq };
    const reader = new FileReader();
    reader.onload = () => {
      if (this._restoreRequestStale(request) || this._successorLoadPressed(pressSeq)) { if (cb) cb(false); return; }
      const out = this.importString(String(reader.result || ''), slot);
      // Imports restore through the sliced async lane and report on resolution; rejection
      // paths still return a sync bool.
      if (out && typeof out.then === 'function') out.then((ok) => { if (cb) cb(!!ok); });
      else if (cb) cb(!!out);
    };
    reader.onerror = () => {
      if (!this._restoreRequestStale(request) && !this._successorLoadPressed(pressSeq)) {
        this.bus.emit('save:error', { slot: 'import', reason: 'read_failed' });
      }
      if (cb) cb(false);
    };
    reader.readAsText(file);
  },
};

const CANONICAL_SAVE_RESTORE = save._restore;
const CANONICAL_SAVE_RESTORE_ASYNC = save._restoreAsync;

// ── module helpers ────────────────────────────────────────────────────────────────────────────

export { saveImportByteLength };
export { preflightSaveImport };

// Async-lane restore chunks share one frame boundary per slice of real work (~1 frame at
// 60 Hz): cheap chunks skip their scheduled rAF entirely, heavy chunks still breathe.
const RESTORE_YIELD_SLICE_MS = 16;

function restoreErrorMessage(error) {
  if (error && typeof error.message === 'string' && error.message) return error.message;
  return String(error || 'unknown_restore_error');
}

// Named separately from end-to-end elapsed measurement so every synchronous autosave phase uses one
// consistent high-resolution clock. This is deliberately wall/block time: browsers expose no
// portable per-thread CPU clock, and Windows' Node CPU clocks advance in ~15 ms quanta (which can
// report either 0 ms or a full tick for sub-millisecond work). A synchronous task occupies the frame
// for its full wall interval; asynchronous worker round-trip time is measured separately with nowMs().
function workNowMs() {
  return nowMs();
}

function roundSaveMs(value) {
  return Number.isFinite(value) ? Math.round(value * 1000) / 1000 : 0;
}

// Exported for the migration-ladder proof (test/fb-migration-ladder.test.mjs) — the named
// rejection contract lives on this one reader.
export { readSaveVersion };

function hasRestorablePlayer(data) {
  const player = data && data.entities && data.entities.player;
  return !!(player && typeof player === 'object');
}

function normalizeRestorableData(save, data, { rollback = false } = {}) {
  if (!data || typeof data !== 'object') return { ok: false, reason: 'no_data' };
  if (!hasRestorablePlayer(data)) return { ok: false, reason: 'no_player' };
  migrateDrillSection(data);
  // Contradictory copies of one authored station cannot choose a body by array order.
  // Validate on the detached candidate, before restore events, transitions or rollback capture.
  try { createCatalogStationRestore(data.entities?.persistent, data); }
  catch (_) { return { ok: false, reason: 'ambiguous_catalog_station' }; }
  // Validate the new custody section on the detached candidate, before restore side effects.
  try {
    const orchard = readOrchardSaveSection(data.sites);
    if (!orchardHistoryFitsTick(orchard, data.entities?.tick)) return { ok: false, reason: 'invalid_orchard_history' };
    if (data.sites && Object.hasOwn(data.sites, 'anvilOrchard')) data.sites.anvilOrchard = orchard;
  } catch (_) { return { ok: false, reason: 'invalid_orchard_custody' }; }
  const savedPlayer = data.entities.player;
  if (savedPlayer.type && savedPlayer.type !== 'ship') return { ok: false, reason: 'invalid_player' };

  data.player = normalizePlayerSaveRecord(data.player, savedPlayer);
  // Old Adventure builds leaked the arena kit. An in-memory rollback, however,
  // can be restoring an actual temporary flight after a failed load.
  if (!rollback && data.player.combatProfile === 'crucible') delete data.player.combatProfile;
  data.cargo = normalizeCargoSaveRecord(data.cargo);
  // Only an ABSENT salvage section defaults to {}; a present malformed one rides
  // through to prepareSaveSections so validSalvage refuses the load as
  // invalid_salvage instead of this lane silently refilling worked wrecks.
  if (data.salvage == null) data.salvage = {};
  data.world = normalizeWorldSaveRecord(data.world);
  data.entities.player = normalizePlayerEntitySave(savedPlayer, data.player);
  return prepareSaveSections(save, data);
}

function normalizePlayerSaveRecord(player, savedEntity) {
  const out = (player && typeof player === 'object' && !Array.isArray(player)) ? player : {};
  if (out.shipjack != null) {
    const shipjack = normalizeShipjack(out.shipjack);
    if (shipjack) out.shipjack = shipjack;
    else delete out.shipjack;
  }
  if(out.shipControlTransfers != null){
    const journal=out.shipControlTransfers;
    if(!journal||journal.version!==1||!Array.isArray(journal.receipts)||journal.receipts.length>1024
      ||journal.receipts.some(r=>!r||typeof r.operationId!=='string'||r.operationId.length>128||typeof r.vesselId!=='string'||r.vesselId.length>128)){
      out.shipControlTransfers={version:0,receipts:[]}; // fail closed, never reopen a lost terminal key
    }
  }
  if (out.moduleSales != null) {
    const journal = out.moduleSales;
    if (!journal || journal.version !== 1 || !Array.isArray(journal.receipts) || journal.receipts.length > 1024
      || journal.receipts.some(row => !row || typeof row.operationId !== 'string'
        || !/^[A-Za-z0-9_:.\-]{1,128}$/.test(row.operationId)
        || typeof row.instanceId !== 'string' || row.instanceId.length > 128
        || typeof row.defId !== 'string' || row.defId.length > 128
        || typeof row.stationId !== 'string' || row.stationId.length > 128
        || !Number.isFinite(row.amount) || row.amount < 0 || !Number.isFinite(row.at))) {
      out.moduleSales = { version: 0, receipts: [] };
    }
  }
  if (Object.prototype.hasOwnProperty.call(out, 'loadoutPresets') && !Array.isArray(out.loadoutPresets)) out.loadoutPresets = [];
  const defId = resolveSavedDefId(out, savedEntity);
  const fittings = resolveSavedFittings(out, savedEntity, defId);
  const needsRepair = needsPlayerEntityRepair(savedEntity);
  // An empty roster still owes every non-roster normalization below (ledgers, inventory,
  // efficiency mods): only the per-hull steps need a hull to act on. A coherent entity with an
  // empty roster is left empty rather than fabricated; a garbage one is repaired to its hull.
  const hasRoster = Array.isArray(out.ownedShips) && out.ownedShips.length > 0;
  if (!hasRoster && needsRepair) out.ownedShips = [{ defId, fittings }];
  const rosterPresent = Array.isArray(out.ownedShips) && out.ownedShips.length > 0;
  if (rosterPresent && (!Number.isInteger(out.activeShipIndex) || out.activeShipIndex < 0 || out.activeShipIndex >= out.ownedShips.length)) {
    out.activeShipIndex = 0;
  }
  // FB-057/FB-061 — per-hull fields are absent on old saves and stay absent until written. A
  // malformed one is dropped, never repaired into fabricated content.
  for (const ship of (rosterPresent ? out.ownedShips : [])) {
    if (!ship || typeof ship !== 'object') continue;
    if (ship.name != null && typeof ship.name !== 'string') delete ship.name;
    else if (typeof ship.name === 'string' && !ship.name.trim()) delete ship.name;
    if (ship.cargo != null) {
      const hold = normalizeParkedHoldSaveRecord(ship.cargo);
      if (hold) ship.cargo = hold;
      else delete ship.cargo;
    }
  }
  if (rosterPresent) {
    const active = out.ownedShips[out.activeShipIndex] || (out.ownedShips[0] = { defId, fittings });
    if (!active.defId) active.defId = defId;
    if (!Array.isArray(active.fittings)) active.fittings = fittings;
  }
  if (!Array.isArray(out.moduleInventory)) out.moduleInventory = [];
  out.gearCollection = normalizeGearCollection(out.gearCollection);
  if (!Array.isArray(out.researchedNodes)) out.researchedNodes = [];
  if (!out.efficiencyMods || typeof out.efficiencyMods !== 'object' || Array.isArray(out.efficiencyMods)) {
    out.efficiencyMods = { miningYieldMult: 1, shieldRegenMult: 1, energyRegenMult: 1, cargoCapMult: 1, tradeFeeMult: 1 };
  }
  // researchFirsts is the bounded one-time RP grant ledger (data/researchGrants.js). Keep only
  // finite simTime stamps so a crafted or stale save cannot smuggle a malformed dedup record.
  if (out.researchFirsts != null) {
    if (typeof out.researchFirsts !== 'object' || Array.isArray(out.researchFirsts)) {
      delete out.researchFirsts;
    } else {
      for (const key of Object.keys(out.researchFirsts)) {
        if (!Number.isFinite(Number(out.researchFirsts[key]))) delete out.researchFirsts[key];
      }
    }
  }
  // researchGrantDays is the per-row sim-day cap ledger for the repeatable RP faucets
  // ({ [rowKey]: { dayKey, count } }). Keep only well-formed rows so a crafted or stale save
  // cannot widen a cap; a dropped row simply restarts its day count, never mints RP by itself.
  if (out.researchGrantDays != null) {
    const days = out.researchGrantDays;
    if (typeof days !== 'object' || Array.isArray(days)) {
      delete out.researchGrantDays;
    } else {
      for (const key of Object.keys(days)) {
        const row = days[key];
        if (!row || typeof row !== 'object' || Array.isArray(row)
          || typeof row.dayKey !== 'string' || !Number.isFinite(Number(row.count)) || Number(row.count) < 0) {
          delete days[key];
        } else {
          row.count = Math.floor(Number(row.count));
        }
      }
    }
  }
  // salvageRights is the stunt-paid claim balance (stuntGrammar mints, economy redeems). A stale
  // or crafted value normalizes to a non-negative whole number, never a negative purse.
  out.salvageRights = Math.max(0, Math.floor(Number(out.salvageRights) || 0));
  // defeatStreak is { count, lastDefeatSimTime } for the adaptive incoming floor. A streak without
  // a finite timestamp cannot prove a bounded window, so it fails closed back to baseline.
  if (out.defeatStreak != null) {
    const streak = out.defeatStreak;
    const last = streak && Number(streak.lastDefeatSimTime);
    if (typeof streak !== 'object' || Array.isArray(streak) || !Number.isFinite(last)) {
      delete out.defeatStreak;
    } else {
      streak.count = Math.max(0, Math.floor(Number(streak.count) || 0));
      streak.lastDefeatSimTime = last;
    }
  }
  return out;
}

function needsPlayerEntityRepair(saved) {
  if (!saved || typeof saved !== 'object') return true;
  const data = saved.data && typeof saved.data === 'object' ? saved.data : null;
  return !(saved.type === 'ship'
    && data
    && data.defId
    && Number.isFinite(saved.hullMax) && saved.hullMax > 0
    && Number.isFinite(saved.capMax) && saved.capMax > 0
    // A hull may legitimately carry no weapons; only a missing weapons array marks a garbage entity.
    && Array.isArray(data.weapons));
}

/**
 * FB-061 — the hold parked aboard a hull that is not flying: { items, richLots, usedVolume,
 * usedMass }. The cargo owner recomputes its caches at runtime; on load we keep only the pieces
 * a record legitimately carries and drop the field entirely when nothing valid is inside, so an
 * old or crafted save cannot smuggle negative or phantom units into a parked hold.
 */
function normalizeSlotList(list) {
  if (!Array.isArray(list)) return null;
  const out = [];
  for (const s of list) {
    const qty = Math.floor(Number(s && s.qty));
    if (s && typeof s.commodityId === 'string' && s.commodityId && qty > 0) {
      out.push({ commodityId: s.commodityId, qty });
    }
    if (out.length >= 512) break; // a crafted save cannot grow an unbounded bag
  }
  return out.length ? out : [];
}

function normalizeParkedHoldSaveRecord(cargo) {
  const out = (cargo && typeof cargo === 'object' && !Array.isArray(cargo)) ? cargo : {};
  const items = {};
  for (const [id, qty] of Object.entries(out.items && typeof out.items === 'object' && !Array.isArray(out.items) ? out.items : {})) {
    const n = Math.floor(Number(qty));
    if (typeof id === 'string' && id && n > 0) items[id] = n;
  }
  out.items = items;
  // v24: the parked hold's slot list is truth when present; an absent list re-packs from items.
  const slots = normalizeSlotList(out.slots);
  if (slots) {
    out.slots = slots;
    const mirror = {};
    for (const s of slots) mirror[s.commodityId] = (mirror[s.commodityId] || 0) + s.qty;
    out.items = mirror;
  }
  if (Array.isArray(out.richLots)) {
    out.richLots = out.richLots.filter((lot) => lot && typeof lot === 'object'
      && typeof lot.commodityId === 'string' && Number(lot.qty) > 0);
  } else {
    out.richLots = [];
  }
  out.usedVolume = Math.max(0, Number(out.usedVolume) || 0);
  out.usedMass = Math.max(0, Number(out.usedMass) || 0);
  if (!Object.keys(out.items).length) return null;
  return out;
}

function normalizeCargoSaveRecord(cargo) {
  const out = (cargo && typeof cargo === 'object' && !Array.isArray(cargo)) ? cargo : {};
  if (!out.items || typeof out.items !== 'object' || Array.isArray(out.items)) out.items = {};
  // v24: a supplied slot list re-derives the items mirror; absent, items packs lazily on load.
  const slots = normalizeSlotList(out.slots);
  if (slots) {
    out.slots = slots;
    const mirror = {};
    for (const s of slots) mirror[s.commodityId] = (mirror[s.commodityId] || 0) + s.qty;
    out.items = mirror;
  }
  if (Number.isFinite(out.slotCount) && out.slotCount > 0) out.slotCount = Math.floor(out.slotCount);
  if (!Number.isFinite(out.capVolume) || out.capVolume <= 0) out.capVolume = NEW_GAME.cargoCapacity || 40;
  if (!Number.isFinite(out.capMass) || out.capMass <= 0) out.capMass = Math.max(60, out.capVolume);
  if (Array.isArray(out.richLots)) {
    out.richLots = out.richLots.filter((lot) => lot && typeof lot === 'object'
      && typeof lot.commodityId === 'string' && Number(lot.qty) > 0
      && (typeof lot.lotId === 'string' || typeof lot.richOpportunityId === 'string'))
      .map((lot) => ({ ...lot, qty: Math.max(0, Math.floor(Number(lot.qty) || 0)) }))
      .filter((lot) => lot.qty > 0);
  }
  return out;
}

function normalizeWorldSaveRecord(world) {
  const out = (world && typeof world === 'object' && !Array.isArray(world)) ? world : {};
  if (!out.currentSectorId) out.currentSectorId = DEFAULT_START_SECTOR;
  if (!out.scanPings || typeof out.scanPings !== 'object' || Array.isArray(out.scanPings)) out.scanPings = {};
  out.coordinateSchema = COORDINATE_SCHEMA;
  out.frameOrigin = { x: 0, z: 0 };
  out.frameOriginSeq = 0;
  const fuel = (out.fuel && typeof out.fuel === 'object' && !Array.isArray(out.fuel)) ? out.fuel : {};
  const hasValidMax = Number.isFinite(fuel.max) && fuel.max > 0;
  const max = hasValidMax ? fuel.max : 100;
  const current = hasValidMax && Number.isFinite(fuel.current) ? Math.max(0, Math.min(max, fuel.current)) : max;
  out.fuel = { current, max };
  return out;
}

export function normalizePlayerEntitySave(saved, player) {
  const defId = resolveSavedDefId(player, saved);
  const fittings = resolveSavedFittings(player, saved, defId);
  const base = makeShipEntitySpec(defId, {
    team: Number.isFinite(saved.team) ? saved.team : 0,
    factionId: saved.factionId || 'faction_free',
    isPlayer: true,
    player,
    fittings,
    pos: normalizedPos(saved.pos),
    rot: Number.isFinite(saved.rot) ? saved.rot : 0,
  });
  const out = overlayShip(clonePlain(base), saved, true);
  out.type = 'ship';
  out.alive = true;
  out.pos = normalizedPos(saved.pos);
  out.vel = normalizedPos(saved.vel);
  out.rot = Number.isFinite(saved.rot) ? saved.rot : base.rot;
  out.team = Number.isFinite(saved.team) ? saved.team : base.team;
  out.factionId = saved.factionId || base.factionId;
  out.radius = positive(saved.radius, base.radius);
  out.mass = positive(saved.mass, base.mass);
  normalizePlayerEntityData(out.data, base.data, defId, fittings);
  // A coherent save keeps its death-moment wreck (hull 0 stays 0). A garbage entity
  // (no defId/weapons, zero maxima) is not a wreck — it is repaired into the starter
  // ship, so its junk vitals must not override the restored base spec.
  normalizeVitals(out, base, needsPlayerEntityRepair(saved));
  if (!out.flags || typeof out.flags !== 'object' || Array.isArray(out.flags)) out.flags = {};
  return out;
}

function normalizePlayerEntityData(data, baseData, defId, fittings) {
  data.defId = data.defId || defId;
  if (!data.derived || typeof data.derived !== 'object' || !Number.isFinite(data.derived.hullMax) || data.derived.hullMax <= 0) {
    data.derived = clonePlain(baseData.derived);
  }
  // The hull's own rule comes from the catalogue, so a ship saved before it had one gets it on Continue.
  data.derived.signature = baseData.derived.signature;
  if (!Array.isArray(data.weapons) || !data.weapons.length) data.weapons = clonePlain(baseData.weapons || []);
  if (!data.miningBeam || typeof data.miningBeam !== 'object') data.miningBeam = clonePlain(baseData.miningBeam || null);
  if (!Array.isArray(data.fittings) || !data.fittings.length) data.fittings = clonePlain(baseData.fittings || fittings || []);
  if (!data.combat || typeof data.combat !== 'object') data.combat = { targetId: null, lockTarget: null, lockProgress: 0 };
  data.intent = null;
}

function normalizeVitals(out, base, repairGarbage = false) {
  out.hullMax = positive(out.hullMax, base.hullMax);
  out.shieldMax = nonNegativeNumber(out.shieldMax, base.shieldMax);
  out.capMax = positive(out.capMax, base.capMax);
  out.armorMax = nonNegativeNumber(out.armorMax, base.armorMax);
  out.armorFlat = nonNegativeNumber(out.armorFlat, base.armorFlat);
  // repairGarbage: the saved entity was incoherent (no defId/weapons, zero maxima), so its
  // vitals are junk rather than a death-moment wreck; ignore them and start from the base ship.
  out.hull = boundedVital(repairGarbage ? NaN : out.hull, out.hullMax, base.hull, true);
  out.shield = boundedVital(repairGarbage ? NaN : out.shield, out.shieldMax, base.shield, true);
  out.cap = boundedVital(repairGarbage ? NaN : out.cap, out.capMax, base.cap, true);
  out.armorHp = boundedVital(repairGarbage ? NaN : out.armorHp, out.armorMax, base.armorHp, true);
  out.thrust = positive(out.thrust, base.thrust);
  out.turnRate = positive(out.turnRate, base.turnRate);
  out.maxSpeed = positive(out.maxSpeed, base.maxSpeed);
  out.drag = positive(out.drag, base.drag);
  if (!out.boost || typeof out.boost !== 'object' || Array.isArray(out.boost)) out.boost = clonePlain(base.boost || {});
  else {
    // The ship definition owns the meter size. Rebase an older save's charge by its fill
    // fraction so capacity increases apply to existing pilots without gifting a refill.
    const savedMax = nonNegativeNumber(out.boost.max, base.boost && base.boost.max);
    const savedEnergy = boundedVital(out.boost.energy, savedMax, base.boost && base.boost.energy, true);
    out.boost.max = nonNegativeNumber(base.boost && base.boost.max, savedMax);
    out.boost.energy = savedMax > 0
      ? out.boost.max * Math.min(1, savedEnergy / savedMax)
      : out.boost.max;
    out.boost.drainRate = nonNegativeNumber(out.boost.drainRate, base.boost && base.boost.drainRate);
    // Base-first is deliberate: `base` is derived from the restored player record, so its
    // regenRate already carries efficiencyMods.energyRegenMult (ships.js boost derivation).
    // A stale saved rate must not outlive a respec; the upgrade itself survives via the record.
    out.boost.regenRate = nonNegativeNumber(base.boost && base.boost.regenRate, out.boost.regenRate);
    out.boost.dashImpulse = nonNegativeNumber(out.boost.dashImpulse, base.boost && base.boost.dashImpulse);
    out.boost.dashCd = nonNegativeNumber(out.boost.dashCd, base.boost && base.boost.dashCd);
    out.boost.dashCdT = nonNegativeNumber(out.boost.dashCdT, 0);
    // The burner belongs to the hull and its fit, like the meter. Only the burn in progress is the save's.
    for (const key of ['topSpeedPct', 'burnDurS', 'burnCdS']) out.boost[key] = nonNegativeNumber(base.boost && base.boost[key], 0);
  }
}

function resolveSavedDefId(player, savedEntity) {
  const active = player && Array.isArray(player.ownedShips) ? player.ownedShips[player.activeShipIndex || 0] : null;
  return (savedEntity && savedEntity.data && savedEntity.data.defId)
    || (active && active.defId)
    || NEW_GAME.shipId
    || 'ship_kestrel';
}

function resolveSavedFittings(player, savedEntity, defId) {
  const active = player && Array.isArray(player.ownedShips) ? player.ownedShips[player.activeShipIndex || 0] : null;
  if (active && Array.isArray(active.fittings)) return active.fittings;
  if (savedEntity && savedEntity.data && Array.isArray(savedEntity.data.fittings)) return savedEntity.data.fittings;
  return defId === NEW_GAME.shipId
    ? fittingsFromDefaultModules(defId, NEW_GAME.fittedModules || [])
    : [];
}

function finiteY(vector) {
  return Number.isFinite(vector?.y) ? vector.y : 0;
}

function normalizedPos(pos) {
  return {
    x: Number.isFinite(pos && pos.x) ? pos.x : 0,
    y: finiteY(pos),
    z: Number.isFinite(pos && pos.z) ? pos.z : 0,
  };
}

function nonNegativeNumber(value, fallback = 0) {
  return Number.isFinite(value) && value >= 0 ? value : fallback;
}

function boundedVital(value, max, fallback, allowZero = false) {
  if (Number.isFinite(value) && (allowZero ? value >= 0 : value > 0)) {
    return Math.min(Math.max(0, value), Math.max(0, max || 0));
  }
  if (Number.isFinite(fallback) && (allowZero ? fallback >= 0 : fallback > 0)) {
    return Math.min(Math.max(0, fallback), Math.max(0, max || fallback));
  }
  return allowZero ? 0 : Math.max(1, max || 1);
}

// Serialize an entity to a plain object: drop render/interpolation/controller state, encode pos/vel
// as {x,z}, and keep only authoritative gameplay fields (§4.5).
// Finite transient rows re-admitted by the same predicate on every save. These are live
// world-owned actors whose owner state lives elsewhere (flags, world records, world tables),
// so a sector rebuild regenerates a twin or omits them unless the row reclaims the id.
function isPlantStoryPropEntity(entity) {
  const d = entity && entity.data;
  if (!d) return false;
  // Only owners that adopt restored prop rows on Continue. Other plants restage.
  return d.plantsPl195X === true || d.plantsPl274Hatch === true || d.plantsPl274Mug === true
    || d.plantsPl205Hull === true || d.plantsPl230Window === true
    || d.plantsPl273Sill === true || d.plantsPl273Bell === true || d.plantsPl273Dish === true
    || d.plantsPl264Light === true || d.plantsPl180Board === true || d.pl16Mark === true
    || d.plantsPl360Chalk === true;
}

// Roadside scenes restart on a load and restage these; a saved hull has no owner left and piles up.
function isRestagedRoadsideShip(d) {
  return d.plantsPl103Bus === true || d.plantsFarBerthTug === true || d.plantsWreckTug === true
    || d.plantsWorseOne === true || d.plantsWrongWayTug === true;
}

function isTransientSavedEntity(entity) {
  const d = entity && entity.data;
  const type = entity && entity.type;
  if (!d || typeof d !== 'object') return type === 'pickup';
  if (type === 'pickup') return true;
  if (d.contract47aSample === true) return true;
  if (d.rescue === true || d.onboarding === true) return true;
  if (isPlantStoryPropEntity(entity)) return true;
  // A detached, timed fragment and a sector resident can both be moving under tow.
  // Active event casts restart and must not acquire a second, saved copy.
  if (type === 'wreck' && d.physicalBreakup === true && d.fractureOf != null
    && Number.isFinite(entity.ttl) && entity.ttl > 0) return true;
  if ((type === 'wreck' || type === 'ship') && d.transientSector === true
    && typeof d.worldEvent === 'string' && d.worldEvent.startsWith('resident:')) return true;
  if (d.persistenceOwner === 'reactiveMatter' || d.persistenceOwner === 'spectrum') return true;
  if (type === 'asteroid' && typeof d.opticStructureId === 'string') return true;
  if (type === 'drone' && typeof d.identityKey === 'string' && d.identityKey.startsWith('character_')) return true;
  if (d.storyPropKind === 'portrait_buoy' || d.portraitBuoy === true) return true;
  if (type === 'ship' && (d.trafficRole != null || d.worldRecordId != null)) return !isRestagedRoadsideShip(d);
  if (type === 'fauna' && d.ecology && d.ecology.faunaKey != null && d.ecology.faunaKey === d.ecology.siteId) return true;
  if (type === 'machine' && d.machine && d.machine.siteId != null) return true;
  if (type === 'station') return true;
  // POI-owned cargo (memorial freight) regenerates at the restore tick unless its row
  // rides the envelope; the respawn payload-occupant collapse adopts the rebuilt twin.
  if (type === 'payload' && typeof d.ownerId === 'string') return true;
  if (type === 'asteroid' && d.asteroidSlotId != null) return true;
  if (d.killMachineAnvilId != null) return true;
  return false;
}

function adventureDeltaEntityPersistent(state, entity) {
  if (!entity || !stableEntityKeyOf(entity)) return false;
  const data = entity.data || {};
  const flags = entity.flags || {};
  if (data.worldRecordId != null || data.jobId != null || data.missionId != null
    || flags.persistent === true || flags.missionPinned === true || flags.spawnedOnce === true
    || data.spawnedOnce === true) return true;
  if (entity.type === 'asteroid' && (data.resourceBodyId != null || data.authoredBoulderId != null
    || data.tethered === true || data.displaced === true || data.tracked === true
    || data.playerModified === true || data.missionOwned === true)) return true;
  if ((entity.type === 'ship' || entity.type === 'drone') && entity.alive !== false) {
    const player = state.entities && state.entities.get(state.playerId);
    if (player && player.pos && entity.pos && isHostileToPlayer(entity, player.team, state)) {
      const combat = data.combat || {};
      const dx = entity.pos.x - player.pos.x;
      const dz = entity.pos.z - player.pos.z;
      if (combat.targetId === state.playerId || combat.lockTarget === state.playerId
        || dx * dx + dz * dz <= 1000 * 1000) return true;
    }
  }
  return false;
}

function plainEntity(e, isPlayer, keepHeight = false) {
  const out = {};
  for (const k in e) {
    if (shouldSkipEntitySaveKey(k)) continue;
    const v = e[k];
    if ((k === 'pos' || k === 'vel') && v) {
      out[k] = { x: v.x, z: v.z };
    } else if (k === 'flags') {
      const flags = sanitizeEntityFlagsForSave(cinderglassJobFlagsForSave(e), isPlayer);
      if (Object.keys(flags).length) out.flags = flags;
    } else if (k === 'boost') {
      const boost = sanitizeBoostForSave(v);
      if (boost !== undefined) out.boost = boost;
    } else if (v && typeof v === 'object' && typeof v.x === 'number' && typeof v.z === 'number' && v.isVector3) {
      out[k] = { x: v.x, z: v.z };
    } else if (k === 'ttl' && !Number.isFinite(v)) {
      continue;
    } else if (typeof v === 'function') {
      continue;
    } else {
      out[k] = clonePlain(v);
    }
  }
  // Flights use the existing optional depth coordinates. Ordinary rows keep the
  // compact XZ vectors. The Foundry floor restores loose bodies natively.
  if (isPlayer && e._chaseFlight) keepHeight = true;
  if (!out.pos && e.pos) out.pos = { x: e.pos.x, z: e.pos.z };
  if (!out.vel && e.vel) out.vel = { x: e.vel.x, z: e.vel.z };
  const y = keepHeight ? finiteY(e.pos) : 0, vy = keepHeight ? finiteY(e.vel) : 0;
  if (y || vy) {
    if (out.pos) out.pos.y = y;
    if (out.vel) out.vel.y = vy;
  }
  // The residency stamp is attached non-enumerable (activityRuntime.attachStamp), so the for..in
  // above never sees it — yet its tier hysteresis decides physics-body membership on the first
  // post-load classification. Persist it explicitly; restore re-attaches the live shape.
  if (e.activity && typeof e.activity === 'object') {
    const savedActivity = clonePlain(e.activity);
    if (savedActivity && Object.keys(savedActivity).length) out.activity = savedActivity;
  }
  out._isPlayer = !!isPlayer;
  return out;
}

function shouldSkipEntitySaveKey(key) {
  return isUnsafePlainKey(key) || key.charAt(0) === '_' || TRANSIENT_ENTITY_SAVE_KEYS.has(key);
}

// Re-attach a saved residency stamp with the exact live shape from activityRuntime.attachStamp:
// non-enumerable so snapshots/JSON keep ignoring it, writable/configurable so the classifier can
// restamp. Absent in older saves → no-op; the entity just classifies historyless as before.
function attachSavedActivity(entity, savedActivity) {
  if (!entity || !savedActivity || typeof savedActivity !== 'object') return;
  Object.defineProperty(entity, 'activity', {
    value: savedActivity,
    writable: true,
    configurable: true,
    enumerable: false,
  });
}

function sanitizeEntityFlagsForSave(flags, isPlayer = false) {
  if (!flags || typeof flags !== 'object' || Array.isArray(flags)) return {};
  const out = {};
  for (const k in flags) {
    if (isUnsafePlainKey(k) || k.charAt(0) === '_' || TRANSIENT_ENTITY_FLAGS.has(k) ||
        (isPlayer && TRANSIENT_PLAYER_FLAGS.has(k))) continue;
    const cv = clonePlain(flags[k]);
    if (cv !== undefined) out[k] = cv;
  }
  return out;
}

// Burn-window fields are sim state despite the underscore convention (they decide whether
// boost thrust exists — a save mid-window must resume inside the same window or the replay
// diverges). Gesture fields (_boostHoldT, _dashCandidate, _burnActive) stay transient:
// a double-tap may not span a save, and _burnActive is re-derived every tick anyway.
const BOOST_SIM_STATE_KEYS = new Set(['_burnT', '_burnCdT', '_burnDir', '_burnBleed', '_boostArmed']);

function sanitizeBoostForSave(boost) {
  if (!boost || typeof boost !== 'object' || Array.isArray(boost)) return clonePlain(boost);
  const out = {};
  for (const k in boost) {
    if (isUnsafePlainKey(k) || (k.charAt(0) === '_' && !BOOST_SIM_STATE_KEYS.has(k))) continue;
    const cv = clonePlain(boost[k]);
    if (cv !== undefined) out[k] = cv;
  }
  return out;
}

function freezeInventoryPage(page) {
  if (page && typeof page === 'object' && !Object.isFrozen(page)) {
    for (const key in page) freezeInventoryPage(page[key]);
    Object.freeze(page);
  }
  return page;
}

// The JSON cloner detaches provenance objects. Compare those bounded values
// in checksum order so a fresh copy alone doesn't dirty the module.
function sameInventoryValue(a, b) {
  if (a === b) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
  if (Array.isArray(a) !== Array.isArray(b) || a.length !== b.length) return false;
  const keys = Object.keys(a);
  const prior = Object.keys(b);
  return keys.length === prior.length && keys.every((key, i) =>
    key === prior[i] && sameInventoryValue(a[key], b[key]));
}

// Loose modules move between the hold and fittings. Pin by instance, not by
// slot, and read its fields once. A changed field starts a replacement before
// writing it. Nested provenance and condition records still use the JSON cloner.
function captureModulePage(item, pages) {
  if (!item || typeof item !== 'object' || Array.isArray(item)) return clonePlain(item);
  const previous = pages.get(item);
  const keys = previous && Object.keys(previous);
  let page = previous ? null : {};
  let n = 0;
  function copyPrefix() {
    page = {};
    for (let i = 0; i < n; i++) page[keys[i]] = previous[keys[i]];
  }
  for (const key in item) {
    if (isUnsafePlainKey(key)) continue;
    const value = clonePlain(item[key]);
    if (value === undefined) continue;
    if (!page && (keys[n] !== key || !sameInventoryValue(previous[key], value))) copyPrefix();
    if (page) page[key] = value;
    n++;
  }
  if (!page && n === keys.length) return previous;
  if (!page) copyPrefix();
  pages.set(item, freezeInventoryPage(page));
  return page;
}

function serializePlayerRecord(state, pages) {
  const source = state?.player || {};
  const out = {};
  for (const key in source) {
    // Cargo and salvage share their own section. Station news is projected
    // below. Aim, charge and the scanner's hail mirror are transient.
    if (key === 'cargo' || key === 'salvageBay' || key === 'stationLife'
        || key === 'telekinesis' || key === 'launchTotem' || key === 'aimLead' || key === 'hullMark' || key === 'hailTargetId'
        || isUnsafePlainKey(key)) continue;
    const value = source[key];
    const copy = pages && key === 'moduleInventory' && Array.isArray(value)
      ? Object.freeze(value.map(item => captureModulePage(item, pages)))
      : clonePlain(value);
    if (copy !== undefined) out[key] = copy;
  }
  if (Object.prototype.hasOwnProperty.call(out, 'loadoutPresets') && !Array.isArray(out.loadoutPresets)) {
    out.loadoutPresets = [];
  } else if (!Object.prototype.hasOwnProperty.call(out, 'loadoutPresets')
    && state && state.meta && state.meta.createdAt === 'schema-fixture') {
    out.loadoutPresets = [];
  }
  // stationContacts owns these durable station stories; the player envelope carries their
  // bounded projection, consumed back into the native stationLife owner on Continue.
  const stationNews = stationLifeSaveProjection(state && state.stationLife, state && state.simTime);
  if (Object.keys(stationNews.rescueNotices).length || Object.keys(stationNews.deeds).length) {
    out.stationLife = stationNews;
  }
  return out;
}

// Drop whole records, oldest first within each collection (history before the current inbox).
// Measure each removed row once; re-stringifying a full archive for every eviction is quadratic.
function trimSaveMemory(snapshot, maxBytes, fields, repair) {
  let size = SAVE_MEMORY_TEXT_ENCODER.encode(JSON.stringify(snapshot)).byteLength;
  if (size <= maxBytes) return;
  for (const [key, timeKey, tieOrder = 1] of fields) {
    const rows = snapshot[key];
    if (!Array.isArray(rows)) continue;
    const oldest = rows.map((row, index) => ({ row, index }))
      .sort((a, b) => (timeKey ? (a.row[timeKey] || 0) - (b.row[timeKey] || 0) : 0)
        || tieOrder * (a.index - b.index));
    const dropped = new Set();
    for (const { row, index } of oldest) {
      if (size <= maxBytes) break;
      dropped.add(index);
      size -= SAVE_MEMORY_TEXT_ENCODER.encode(JSON.stringify(row)).byteLength + (rows.length > dropped.size ? 1 : 0);
    }
    snapshot[key] = rows.filter((_, index) => !dropped.has(index));
    repair();
    if (size <= maxBytes) break;
  }
}

// Deep-clone to plain JSON, stripping functions / Maps / Sets / THREE objects and sanitizing
// non-finite numbers (NaN/Infinity → 0) so JSON round-trips cleanly (§ risks: serialization purity).
// Dev only. Catch a serializer handing its live section to a paced save or
// rollback before gameplay can mutate it. Traverse collections without invoking getters.
export function assertSaveCaptureDetached(state, data) {
  const captured = new WeakMap();
  function remember(value, section) {
    if (!value || typeof value !== 'object' || captured.has(value)) return;
    captured.set(value, section);
    if (!ArrayBuffer.isView(value)) {
      for (const [key, child] of Object.entries(value)) remember(child, section + '.' + key);
    }
  }
  for (const [key, value] of Object.entries(data)) remember(value, key);
  const seen = new WeakSet();
  const pending = [state];
  while (pending.length) {
    const value = pending.pop();
    if (!value || typeof value !== 'object' || seen.has(value)) continue;
    if (captured.has(value) && !Object.isFrozen(value)) {
      throw new Error('Live save section: ' + captured.get(value));
    }
    seen.add(value);
    if (ArrayBuffer.isView(value)) continue;
    if (value instanceof Map || value instanceof Set) {
      for (const item of value.values()) pending.push(item);
    } else {
      for (const key of Object.keys(value)) pending.push(Object.getOwnPropertyDescriptor(value, key)?.value);
    }
  }
}

// Only bodies whose durable binding changes need a save-local view. Share it
// between the entity, combat and navigation readers, within the same projection.
function worldCaptureLinks() {
  const carriers = new Map();
  return {
    carriers, refusedJobs: new Set(),
    carrier(entity) {
      let copy = carriers.get(entity.id);
      if (!copy) {
        // Both stamps are non-enumerable. The tactical restore bridge needs the
        // original life even when the world record is first assigned on save.
        copy = { ...entity, activity: entity.activity, occupantGeneration: entity.occupantGeneration,
          data: { ...entity.data } };
        carriers.set(entity.id, copy);
      }
      return copy;
    },
  };
}

function captureSaveSection(section, save, state, links) {
  try {
    const raw = section.capture(save, state, links);
    // Feature adapters can return a view of their live bag. Base sections use
    // the owner's detached serializer or the defensive clone in _callSerialize.
    const value = section.detached ? raw : clonePlain(raw);
    if (!section.validate(value, save)) throw new Error('Invalid capture: ' + section.key);
    return value;
  }
  catch (cause) {
    if (cause?.failedSections?.length) throw cause;
    const error = new Error('Save section capture failed', { cause });
    error.failedSections = [section.key];
    throw error;
  }
}

function foldNestedSection(save, state, host, section) {
  if (!host || typeof host !== 'object') return;
  const value = captureSaveSection(section, save, state);
  if (value !== undefined) host[section.key] = value;
}

registerBaseSaveSections({ clonePlain });

// FND-LIFE-65 repair-3: refuse a raw salvage section that validation would
// reject (or that clonePlain would discard wholesale via its isMesh /
// proto-family lane) BEFORE the clone, in both prepare paths — after cloning
// there is nothing left for the section validator to refuse.
function rawSalvageRefusal(env) {
  const raw = env && env.data && typeof env.data === 'object' ? env.data.salvage : null;
  if (raw == null) return false;
  return !validSalvage(raw) || salvageCloneRoutePresent(raw);
}

// Runtime keys a fresh spawn or a rebuilt twin may carry differently from straight
// play; the saved row wins on restore, including absence of the key altogether.
const SAVED_RUNTIME_STAMP_KEYS = ['npcTowAttachmentId', 'npcTowJobId', 'npcTowedByJobId', 'worldRecordId',
  'spawnedAtTick', 'intent', 'collisionProxy', 'propulsionRuntime', 'kestrelPersonalMarkAtSpawn'];

function clonePlain(v) {
  if (v == null || typeof v === 'string' || typeof v === 'boolean') return v;
  if (typeof v === 'number') return Number.isFinite(v) ? v : 0;
  if (typeof v !== 'object') return undefined;
  if (Array.isArray(v)) return v.map(clonePlain);
  if (v.isVector3) return { x: v.x, z: v.z };
  if (v.isObject3D || v.isMesh || v instanceof Map || v instanceof Set) return undefined;
  const out = {};
  for (const k in v) {
    if (isUnsafePlainKey(k)) continue;
    const child = clonePlain(v[k]);
    if (child !== undefined) out[k] = child;
  }
  return out;
}

// The ship spec is already detached. Apply each saved field once. The data
// bag always overlays the hull defaults, even for a malformed legacy value.
function overlayShip(out, patch, root = false) {
  if (!patch || typeof patch !== 'object') return out;
  for (const k in patch) {
    if (isUnsafePlainKey(k)) continue;
    const value = patch[k];
    if (root && k === 'data') overlayShip(out.data, value);
    else if (value && typeof value === 'object' && !Array.isArray(value)) {
      const prior = Object.hasOwn(out, k) && out[k];
      out[k] = overlayShip(prior && typeof prior === 'object' && !Array.isArray(prior) ? prior : {}, value);
    } else out[k] = clonePlain(value);
  }
  return out;
}

function sanitizeNavState(nav, opts) {
  const source = nav && typeof nav === 'object' && !Array.isArray(nav) ? nav : {};
  const route = sanitizeNavRoute(source.route);
  const out = {
    route,
    autoTravel: !!route && source.autoTravel === true,
    waypoint: sanitizeNavWaypoint(source.waypoint, opts),
    autopilot: sanitizeNavAutopilot(source.autopilot, opts),
  };
  // A rendezvous capture is a mid-maneuver snapshot: every local marker in it was authored
  // against the moving ship's position at capture time. The replot record retires the whole
  // local-fix block with it — a stale waypoint/route would aim the next burn at wreckage.
  if (out.autopilot && out.autopilot.status === 'rendezvous-replot') {
    out.route = null; out.autoTravel = false; out.waypoint = null;
  }
  // The route follower's executor (src/systems/routeFollower.js) rides along with the route it is
  // following, so a cross-sector trip resumes at the leg it reached instead of orphaning. The key is
  // OMITTED when there is nothing to persist, so the default nav shape stays byte-identical — several
  // suites deep-equal a whole nav against a literal with no executor key
  // (test/unified-map-professional.test.mjs:203, scripts/check-sectorSim.mjs:205).
  const executor = sanitizeNavExecutor(source.executor, out.route);
  if (executor) out.executor = executor;
  return out;
}

/** Executor legs carry a GLOBAL target (`global_v1`) resolved through the atlas at engage time. It is
 *  persisted rather than re-resolved on load so a restored trip cannot silently retarget if authored
 *  content moves under an old save; an unresolved leg stays unresolved and the follower interrupts. */
function sanitizeNavExecutorLeg(leg) {
  if (!leg || typeof leg !== 'object' || Array.isArray(leg)) return null;
  const from = navString(leg.fromSectorId);
  const to = navString(leg.toSectorId);
  if (!from || !to) return null;
  const target = sanitizeNavPos(leg.target);
  return {
    index: Number.isFinite(leg.index) ? Math.max(0, Math.floor(leg.index)) : 0,
    fromSectorId: from,
    toSectorId: to,
    final: leg.final === true,
    ...(leg.via === 'drive' || leg.via === 'gate' ? { via: leg.via } : {}),
    resolved: !!target && leg.resolved === true,
    targetNodeId: navString(leg.targetNodeId),
    targetKind: navString(leg.targetKind),
    target,
    arrivalRadius: Number.isFinite(leg.arrivalRadius)
      ? Math.max(12, Math.min(500, leg.arrivalRadius))
      : 36,
    label: navString(leg.label) || `${from} → ${to}`,
  };
}

function sanitizeNavExecutor(executor, route) {
  if (!route) return null;   // an executor without its route is an orphan; drop it
  if (!executor || typeof executor !== 'object' || Array.isArray(executor)) return null;
  const legs = Array.isArray(executor.legs)
    ? executor.legs.map(sanitizeNavExecutorLeg).filter(Boolean)
    : [];
  if (!legs.length) return null;
  const status = navString(executor.status) || 'idle';
  return {
    schema: navString(executor.schema) || 'route_executor_v1',
    status,
    // A save can only be written between ticks, so a restored executor is never mid-arm. Clearing
    // armedLegIndex forces the follower to re-arm the local autopilot for the leg it resumes on,
    // which is the same edge-triggered path a fresh engage takes.
    armedLegIndex: null,
    engaged: executor.engaged === true,
    legIndex: Number.isFinite(executor.legIndex)
      ? Math.max(0, Math.min(legs.length - 1, Math.floor(executor.legIndex)))
      : 0,
    legs,
    destinationSectorId: navString(executor.destinationSectorId) || legs[legs.length - 1].toSectorId,
    interruptReason: navString(executor.interruptReason),
    brakeMode: navString(executor.brakeMode),
    handoffWU: Number.isFinite(executor.handoffWU) ? Math.max(0, executor.handoffWU) : null,
  };
}

function sanitizeNavRoute(route) {
  if (!route || typeof route !== 'object' || Array.isArray(route)) return null;
  const legs = Array.isArray(route.legs) ? route.legs.map(sanitizeNavLeg).filter(Boolean) : [];
  if (!legs.length) return null;
  const out = { legs };
  if (Number.isFinite(route.totalFuel)) out.totalFuel = Math.max(0, route.totalFuel);
  if (Number.isFinite(route.totalHops)) out.totalHops = Math.max(0, Math.floor(route.totalHops));
  if (Number.isFinite(route.totalToll)) out.totalToll = Math.max(0, route.totalToll);
  if (route.mode === 'gate' || route.mode === 'dark' || route.mode === 'spine') out.mode = route.mode;
  return out;
}

function sanitizeNavLeg(leg) {
  if (!leg || typeof leg !== 'object' || Array.isArray(leg)) return null;
  const from = navString(leg.from);
  const to = navString(leg.to);
  if (!from || !to) return null;
  const out = { from, to };
  if (Number.isFinite(leg.fuel)) out.fuel = Math.max(0, leg.fuel);
  if (Number.isFinite(leg.charge)) out.charge = Math.max(0, leg.charge);
  if (Number.isFinite(leg.interdict)) out.interdict = Math.max(0, Math.min(1, leg.interdict));
  if (leg.travelVia === 'drive' || leg.travelVia === 'gate') out.travelVia = leg.travelVia;
  if (Number.isFinite(leg.toll)) out.toll = Math.max(0, leg.toll);
  const target = sanitizeNavPos(leg.target);
  if (target) {
    out.target = target;
    out.label = navString(leg.label);
    out.arrivalRadius = Number.isFinite(leg.arrivalRadius) ? Math.max(12, Math.min(500, leg.arrivalRadius)) : 36;
  }
  return out;
}

function sanitizeNavWaypoint(waypoint, opts) {
  if (!waypoint || typeof waypoint !== 'object' || Array.isArray(waypoint)) return null;
  // Older saves kept this position after dropping its transient encounter owner.
  if (waypoint.kind === 'distress_assist') return null;
  const out = {};
  for (const field of [
    'kind', 'missionId', 'missionType', 'stationId', 'sectorId', 'sectorName',
    'label', 'reason', 'mapLabel', 'markerId', 'markerKind', 'commodityId',
    'targetSectorId',
  ]) {
    const value = navString(waypoint[field]);
    if (value) out[field] = value;
  }
  const targetEntityId = persistentNavEntityId(waypoint.targetEntityId);
  if (targetEntityId) out.targetEntityId = targetEntityId;
  const targetWorldRecordId = navString(waypoint.targetWorldRecordId);
  if (targetWorldRecordId) out.targetWorldRecordId = targetWorldRecordId;
  // SF-244: the save carried the bound body's durable identity — re-materialize the runtime
  // stable stamp so the restored course's readers resolve the same identity the armed course
  // meant instead of failing closed to the recorded fix for the whole trip. Restore-only: the
  // stamp is re-derived, never itself persisted into save data.
  if (targetWorldRecordId && opts && opts.forRestore === true) {
    out.stable = Object.freeze({
      key: `record:${targetWorldRecordId}`, durable: true, entityId: null, stamp: null,
    });
  }
  if (Number.isFinite(waypoint.storyBeat)) out.storyBeat = waypoint.storyBeat;
  if (waypoint.onboarding === true) out.onboarding = true;
  const pos = sanitizeNavPos(waypoint.pos);
  if (pos) out.pos = pos;
  return Object.keys(out).length ? out : null;
}

function sanitizeNavAutopilot(autopilot, opts) {
  const source = autopilot && typeof autopilot === 'object' && !Array.isArray(autopilot) ? autopilot : {};
  // A rendezvous is a live-body burn: velocity-matched against a moving ship whose motion the
  // envelope cannot resume. Captured or restored, it disengages to a replot record rather than
  // becoming a fixed-point course to stale coordinates (BLACK FLAG save contract).
  const status = navString(source.status);
  if (source.rendezvous === true || (status && status.startsWith('rendezvous-'))) {
    return {
      active: false,
      rendezvous: true,
      target: null,
      targetEntityId: null,
      label: navString(source.label) || '',
      status: 'rendezvous-replot',
      arrivalRadius: Number.isFinite(source.arrivalRadius) ? Math.max(12, Math.min(500, source.arrivalRadius)) : 36,
    };
  }
  const target = sanitizeNavPos(source.target);
  const out = {
    active: !!target && source.active === true,
    target,
    targetEntityId: persistentNavEntityId(source.targetEntityId),
    label: navString(source.label) || '',
    status: navString(source.status) || (target ? 'armed' : 'idle'),
    arrivalRadius: Number.isFinite(source.arrivalRadius) ? Math.max(12, Math.min(500, source.arrivalRadius)) : 36,
  };
  // Anvil's approach routes around the sling band. A fixed destination alone would cut through it.
  if (target && source.planetaryApproach === PLANET_SITE.id) out.planetaryApproach = PLANET_SITE.id;
  const targetWorldRecordId = navString(source.targetWorldRecordId);
  if (targetWorldRecordId) {
    out.targetWorldRecordId = targetWorldRecordId;
    // Same durable-bind rehydration as the waypoint, restore-only: the burn re-proves its
    // target through the stable model every tick, and the record key is the identity the save
    // preserved — the stamp itself is re-derived, never persisted into save data.
    if (opts && opts.forRestore === true) {
      out.stable = Object.freeze({
        key: `record:${targetWorldRecordId}`, durable: true, entityId: null, stamp: null,
      });
    }
  }
  return out;
}

function sanitizeNavPos(pos) {
  if (!pos || typeof pos !== 'object' || Array.isArray(pos)) return null;
  if (!Number.isFinite(pos.x) || !Number.isFinite(pos.z)) return null;
  return { x: pos.x, z: pos.z };
}

function navEntityId(value) {
  if (typeof value === 'string' && value) return value;
  if (Number.isFinite(value)) return String(value);
  return null;
}

function persistentNavEntityId(value) {
  const id = navEntityId(value);
  return id && !/^\d+$/.test(id) ? id : null;
}

function navWithStableEntityIdentity(state, links) {
  const nav = clonePlain(state?.nav || {});
  // Distress scenes are transient and their live coordinator is not saved. Retain
  // the destination they borrowed without changing the pilot's current live mark.
  // Resolve one owned lease only; another transient mark is rejected below.
  if (nav.waypoint?.kind === 'distress_assist') {
    const live = state.encounterDirector?.live?.[nav.waypoint.encounterId];
    nav.waypoint = live?.script === 'distress' && live.id === nav.waypoint.encounterId
      && live.data?.markSaved === true ? clonePlain(live.data.previousWaypoint) : null;
  }
  for (const target of [nav.waypoint, nav.autopilot]) {
    if (!target || typeof target !== 'object') continue;
    // The stamped bind is the truth — it was proven at arm time and re-proven every tick.
    // Reading the durable id off the stamp keeps the save honest after the bound body
    // rematerializes: targetEntityId can still name a dead slot, or worse a recycled occupant
    // whose record would persist a wrong-body bind (review).
    const stableKey = navString(target.stable && target.stable.key);
    if (stableKey && stableKey.startsWith('record:')) {
      const recordId = navString(stableKey.slice('record:'.length));
      if (recordId) {
        target.targetWorldRecordId = recordId;
        continue;
      }
    }
    const runtimeId = navEntityId(target.targetEntityId);
    if (!runtimeId) continue;
    let entity = state?.entities?.get?.(target.targetEntityId) || null;
    if (!entity && /^\d+$/.test(runtimeId)) entity = state?.entities?.get?.(Number(runtimeId)) || null;
    if (entity) entity = links?.carriers.get(entity.id) || entity;
    const worldRecordId = navString(entity?.data?.worldRecordId);
    if (worldRecordId) target.targetWorldRecordId = worldRecordId;
  }
  return nav;
}

// Profile sidecars share the save namespace, but can never be game-load targets.
export function isSaveSlotId(slot) {
  return isSaveSlotIdPure(slot, {
    savePrefix: LS_PREFIX,
    achievementsStorageKey: ACHIEVEMENTS_STORAGE_KEY,
    crucibleMetaStorageKey: CRUCIBLE_META_STORAGE_KEY,
  });
}

/**
 * Latest-slot authority for Continue, load('latest'), and New Run+.
 * Higher saved-at time wins. When those times match, higher playtime wins.
 * When both match, the greater slot id in UTF-16 code-unit order wins.
 * Object insertion order and integer-index enumeration are not inputs.
 * Returns the winning key, or null when no occupied slot is present.
 */
export function selectLatestOccupiedSlot(slots) {
  return selectLatestOccupiedSlotPure(slots, isSaveSlotId);
}

function sanitizeRestoredSettings(settings) {
  const s = settings && typeof settings === 'object' && !Array.isArray(settings) ? settings : {};
  if (!s.gameplay || typeof s.gameplay !== 'object' || Array.isArray(s.gameplay)) s.gameplay = {};
  s.gameplay.physicsBackend = DEFAULT_PHYSICS_BACKEND;
  s.gameplay.aiBackend = DEFAULT_AI_BACKEND;
  // Saves written before the legacy flight system was deleted carry a backend name; it is ignored.
  delete s.gameplay.flightBackend;
  delete s.gameplay.pursuitSlotAssist;
  // Converge-deleted flags never resurrect from an old save.
  delete s.gameplay.simCore;
  if (s.video && typeof s.video === 'object' && !Array.isArray(s.video)) delete s.video.photoFilters;
  // H15: never restore runtimeProfile from save — it is selected by the runtime host.
  if (Object.prototype.hasOwnProperty.call(s.gameplay, 'runtimeProfile')) {
    delete s.gameplay.runtimeProfile;
  }
  // OWNER 12-11: the pointer never steers the ship. Helm Assist is deleted, not just
  // re-defaulted: any restored 'helm-assist' — however it was stored, flags or no flags —
  // reads as Pilot. No one-time gate, so no stored profile can resurrect pointer steering.
  if (s.gameplay.controlScheme === 'helm-assist') s.gameplay.controlScheme = DEFAULT_CONTROL_SCHEME;
  s.gameplay.controlSchemeV2 = true;
  s.gameplay.controlSchemeV3 = true;
  if (!VALID_CONTROL_SCHEMES.has(s.gameplay.controlScheme)) {
    s.gameplay.controlScheme = DEFAULT_CONTROL_SCHEME;
  }
  if (!VALID_MASSLINE_RELEASE_ASSISTS.has(s.gameplay.masslineReleaseAssist)) {
    s.gameplay.masslineReleaseAssist = DEFAULT_MASSLINE_RELEASE_ASSIST;
  }
  // Without this rule every out-of-domain value reaches the flight kernel untouched. The kernel
  // normalizes, so nothing crashes — but its lowercasing means a case variant like 'OFF' from a
  // hand-edited profile resolves to a legal 'off' and silently disables the assist the player
  // never turned off, while the accessibility checklist reads the same value as an enabled
  // assist. Sanitizing is the single gate that keeps those two readers agreeing.
  if (!VALID_ORBIT_ASSIST_STRENGTHS.has(s.gameplay.orbitAssistStrength)) {
    s.gameplay.orbitAssistStrength = DEFAULT_ORBIT_ASSIST_STRENGTH;
  }
  if (!VALID_TARGET_ASSIST_STRENGTHS.has(s.gameplay.targetAssistStrength)) {
    s.gameplay.targetAssistStrength = DEFAULT_TARGET_ASSIST_STRENGTH;
  }
  // Damage numbers default ON. An old save that never stored the key (or stored junk) gets the
  // shipped default; an explicit true/false is the pilot's own choice. The legacy root key never survives.
  delete s.showDamageNumbers;
  if (typeof s.gameplay.damageNumbers !== 'boolean') s.gameplay.damageNumbers = true;
  // Capture is opt-in everywhere; junk restores to the shipped off, never to on.
  if (!s.capture || typeof s.capture !== 'object' || Array.isArray(s.capture)) s.capture = {};
  s.capture.recordFlightClips = s.capture.recordFlightClips === true;
  s.gameplay.pauseOnFocusLoss = s.gameplay.pauseOnFocusLoss !== false;
  // Profile-scoped Settings that used to reset on every launch. Defaults live in gameState.js; the
  // camera keys are absent from them on purpose (their readers fall back), so an invalid value
  // is dropped rather than pinned.
  s.glassPreset = normalizeGlassPreset(s.glassPreset);
  s.gameplay.hitPips = s.gameplay.hitPips !== false;
  if (normalizeSteeringViewSetting(s.gameplay.steeringView) === undefined) delete s.gameplay.steeringView;
  for (const key of ['racingDistance', 'racingHeight', 'racingLookAhead']) {
    const value = normalizeRacingRigSetting(key, s.gameplay[key]);
    if (value === undefined) delete s.gameplay[key];
    else s.gameplay[key] = value;
  }
  if (s.gameplay.ironmanChoiceLocked !== true) delete s.gameplay.ironmanChoiceLocked;
  if (!s.audio || typeof s.audio !== 'object' || Array.isArray(s.audio)) s.audio = {};
  s.audio.muteOnFocusLoss = s.audio.muteOnFocusLoss === true;
  if (!s.video || typeof s.video !== 'object' || Array.isArray(s.video)) s.video = {};
  // Render-only NOCTURNE preferences follow the profile. Older saves inherit the shipped
  // picture, and malformed values cannot silently turn off a feature or name an unknown tier.
  // Local shadows stay opt-in like the sun pass — a missing or malformed value reads false.
  for (const key of ['nocturne', 'nocturneAtmosphere']) {
    s.video[key] = s.video[key] !== false;
  }
  s.video.nocturneShadows = s.video.nocturneShadows === true;
  if (!['auto', 'integrated', 'balanced', 'high'].includes(s.video.nocturneQuality)) {
    s.video.nocturneQuality = 'auto';
  }
  // Same hole, quieter failure: a non-numeric autosave interval makes the `intervalS > 0` guard
  // false, so interval autosave stops firing for the rest of the session with no error at all,
  // and the Settings row renders it as '[object Object]'.
  if (!Number.isFinite(s.gameplay.autosaveIntervalS) || s.gameplay.autosaveIntervalS < 0
      || s.gameplay.autosaveIntervalS > 3600) {
    s.gameplay.autosaveIntervalS = DEFAULT_AUTOSAVE_INTERVAL_S;
  }

  if (!s.controls || typeof s.controls !== 'object' || Array.isArray(s.controls)) s.controls = {};
  if (!VALID_FLIGHT_MODES.has(s.controls.flightMode)) {
    s.controls.flightMode = DEFAULT_FLIGHT_MODE;
  }
  s.controls.bindings = normalizeControlBindings(s.controls.bindings);
  if (s.controls.masslineBindingProfile !== MASSLINE_BINDING_PROFILE_LEGACY
      && s.controls.masslineBindingProfile !== MASSLINE_BINDING_PROFILE_SPACE) {
    s.controls.masslineBindingProfile = MASSLINE_BINDING_PROFILE_SPACE;
  }
  // G18-02: one-time move onto the unified defaults — strips only migration-written seats, so a
  // profile with nothing of its own reads the new table while a real remap survives untouched.
  migrateOneSetOfKeysProfile(s);
  migrateCaptureDefaultProfile(s);
  if (!s.controls.gamepad || typeof s.controls.gamepad !== 'object' || Array.isArray(s.controls.gamepad)) {
    s.controls.gamepad = { enabled: true, deadzone: 0.12, invertY: false };
  }
  const gp = s.controls.gamepad;
  if (typeof gp.enabled !== 'boolean') gp.enabled = true;
  if (typeof gp.deadzone !== 'number' || !(gp.deadzone >= 0 && gp.deadzone <= 1)) gp.deadzone = 0.12;
  if (typeof gp.invertY !== 'boolean') gp.invertY = false;
  // Preserve both older control schemes, including the original aim-linked twin-stick.
  if (gp.scheme !== 'twinstick' && gp.scheme !== 'drive') gp.scheme = 'independent';
  if (typeof gp.schemeSuggested !== 'boolean') gp.schemeSuggested = false;
  // FB-004: pad response tuning. 'linear' is the shipped curve; deadzoneRight absent/invalid
  // inherits the shared deadzone at tick time rather than pinning a stale number here; the
  // sensitivities normalize to 1 like every other positive-scalar setting.
  if (gp.curve !== 'linear' && gp.curve !== 'expo') delete gp.curve;
  if (typeof gp.deadzoneRight !== 'number' || !(gp.deadzoneRight >= 0 && gp.deadzoneRight <= 1)) {
    delete gp.deadzoneRight;
  }
  if (typeof gp.sensitivityAim !== 'number' || !(gp.sensitivityAim > 0)) delete gp.sensitivityAim;
  if (typeof gp.sensitivityFly !== 'number' || !(gp.sensitivityFly > 0)) delete gp.sensitivityFly;
  // FB-004: pointer aim tuning rides its own subtree so a pad-less player never carries pad noise.
  if (!s.controls.mouse || typeof s.controls.mouse !== 'object' || Array.isArray(s.controls.mouse)) {
    s.controls.mouse = { sensitivity: 1, invertY: false };
  }
  const mouse = s.controls.mouse;
  if (typeof mouse.sensitivity !== 'number' || !(mouse.sensitivity > 0)) mouse.sensitivity = 1;
  if (typeof mouse.invertY !== 'boolean') mouse.invertY = false;
  if (!s.accessibility || typeof s.accessibility !== 'object' || Array.isArray(s.accessibility)) {
    s.accessibility = {};
  }
  // FB-005: rumble is its own accessibility axis, never tied to reduce-motion. Profile-scoped.
  const haptics = s.accessibility.haptics;
  if (haptics !== 'off' && haptics !== 'low' && haptics !== 'full') s.accessibility.haptics = 'full';
  // FB-113: hold-to-toggle is a per-verb boolean set; unknown verbs and non-true values drop out.
  // The verb list is the one input.js publishes — keep this gate in step with it.
  const htt = s.accessibility.holdToToggle;
  const httClean = {};
  if (htt && typeof htt === 'object' && !Array.isArray(htt)) {
    for (const verb of HOLD_TO_TOGGLE_ACTIONS) if (htt[verb] === true) httClean[verb] = true;
  }
  s.accessibility.holdToToggle = httClean;
  // Touch (P1-12): { enabled } where enabled is true/false/null (null = auto-detect on touch devices).
  if (!s.controls.touch || typeof s.controls.touch !== 'object' || Array.isArray(s.controls.touch)) {
    s.controls.touch = { enabled: null };
  }
  const tc = s.controls.touch;
  if (tc.enabled !== true && tc.enabled !== false) tc.enabled = null;
  // PRO-08: the overlay's own size and thumb placement ride along in the same object. Sanitizing
  // them here (rather than letting the builder clamp) is what makes the choice survive a reload,
  // and it keeps a hand-edited save from writing CSS it should not.
  if (typeof tc.scale !== 'number' || !Number.isFinite(tc.scale) || tc.scale <= 0) delete tc.scale;
  // Clamp in the slider's own units first, then snap by scaling by 20 and rounding an integer:
  // 0.05 is not exactly representable, so dividing by it would persist 1.2500000000000002.
  else tc.scale = Math.round(Math.min(1.6, Math.max(0.8, tc.scale)) * 20) / 20;
  if (tc.layout !== 'standard' && tc.layout !== 'lefty' && tc.layout !== 'compact') delete tc.layout;
  return s;
}

// What is written is decided by ONE list (profileSettings.js), which the Settings-screen drift test
// also reads: a control added there without being classified fails the build instead of being
// forgotten on the next launch. This function sanitizes at its first line, so the list only copies
// values that are already in-domain.
function profileSettingsSnapshot(settings) {
  return pickProfileSettings(sanitizeRestoredSettings(clonePlain(settings || {})));
}

function normalizeControlBindings(bindings) {
  if (bindings == null) return null;
  if (!bindings || typeof bindings !== 'object' || Array.isArray(bindings)) return null;
  const out = {};
  for (const action in bindings) {
    if (isUnsafePlainKey(action)) continue;
    const raw = bindings[action];
    const list = Array.isArray(raw) ? raw : (typeof raw === 'string' ? [raw] : []);
    const clean = [];
    for (const code of list) {
      if (typeof code !== 'string') continue;
      const trimmed = code.trim();
      if (trimmed) clean.push(trimmed);
    }
    if (clean.length || (Array.isArray(raw) && raw.length === 0)) out[action] = clean;
  }
  return Object.keys(out).length ? out : null;
}

function safeStringify(data) {
  return JSON.stringify(data);
}
