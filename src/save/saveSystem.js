import { normalizeGearCollection } from '../systems/stationGear.js';
import { freeProjectileSlot, projectileStoreFor } from '../core/projectileFlight.js';
import { AUTO_SLOTS, slotAddress, slotName } from './saveSlots.js';
import { createCampaignQueue } from './store/saveIoWorker.js';
import { preMigrationSaveIssue, savedContentIssue } from './saveContentCheck.js';
import {
  adventureSaveIssue,
  buildSlotSummary,
  compareOccupiedSlotNewestFirst,
  isSaveSlotId as isSaveSlotIdPure,
  selectLatestOccupiedSlot as selectLatestOccupiedSlotPure,
} from './saveSlotIdentity.js';
import { FMT } from './slotCard.js';
import { normalizeRestorableData, finiteY, clonePlain, sanitizeRestoredSettings, freezeInventoryPage } from './sanitize.js';
import { writeWriteOwner, writeCancelStepWrites, writeSave, writeSaveAsync, writeRunPacedSaveChain, writeCampaignRequest, writeSnapshot, writeSaveTiming, writePushAutosaveSlice, writePublishSaveResult, writeRecordSaveTiming, writeSaveJumpInProgress, writeRefuseSaveBoundary, writeNoteWritePending, writeNoteWriteOutcome, writeEmitSaveTimingError, writeRequestExitAutosave, writeRequestAutosave, writeRequestOpeningAutosave, writeScheduleAutosaveWork, writeAutosaveCalm, writeFlushAutosave, writeStartAutosaveEncoding, writeBeginRunEpoch, writeBeginRestoreSequence, writeCancelActiveAutosave, writeAutosaveJobCurrent, writeOpenSaveRequest, writeReleaseSaveRequest, writeCancelSaveRequests, writeRequestSaveWorker, writeFailAutosave, writePublishRecovery, AUTOSAVE_SLOT, AUTOSAVE_DEBOUNCE_MS, EXIT_SAVE_DEADLINE_MS, workNowMs } from './writer.js';
import { serializeMeta, restoreMeta, restoreSimClock } from './sections/meta.js';
import { serializeEntropy, restoreEntropy } from './sections/entropy.js';
import { serializeNativePhysics } from './sections/nativePhysics.js';
import { serializePlayer, restorePlayer, restorePlayerTetherReference } from './sections/player.js';
import { serializeCargo, restoreCargo } from './sections/cargo.js';
import { serializeMissions, restoreMissions, restoreMissionsChunked } from './sections/missions.js';
import { serializeAutomation, restoreAutomation } from './sections/automation.js';
import { serializeCrafting, restoreCrafting } from './sections/crafting.js';
import { serializeScreenMemory, restoreScreenMemory } from './sections/screenMemory.js';
import { serializeWatchlist, restoreWatchlist } from './sections/watchlist.js';
import { serializeWorldNews, restoreWorldNews } from './sections/worldNews.js';
import { serializeSignalInvestigation, restoreSignalInvestigation } from './sections/signalInvestigation.js';
import { serializeNav, restoreNav, restoreTrackedMissionFromNav } from './sections/nav.js';
import { serializeBoundedMemory, SAVE_MEMORY_MAX_BYTES } from './sections/boundedMemory.js';
import { serializeEncounterDirector } from './sections/encounterDirector.js';
import { serializeFlight, restoreFlight } from './sections/flight.js';
import { serializeSettings, restoreSettings } from './sections/settings.js';
import { serializeEntities, restoreEntityIdAllocator, restoreEntitySteps, restoreCeresEntityReferences, spawnPersistentEntities, RESTORE_YIELD_SLICE_MS, attachSavedActivity } from './sections/entities.js';
import { restoreCombat, restoreCombatSteps, restoreCapitalBossFights, restoreCapitalBossFightsChunked } from './sections/combat.js';
import { restoreScenario } from './sections/scenario.js';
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
import { runMigrations, CURRENT_VERSION, migrateDrillSection } from './migrations.js';
import { AI_CONTRACT_VERSION } from '../ai/contracts.js';
import { NEW_GAME } from '../data/newGameDefaults.js';
import {
  restoreCombatState,
  cancelPendingCeresWorkfleetAttachments,
  ceresWorkfleetEntityRef,
} from '../combat/persistence.js';
import { fittingsFromDefaultModules, makeShipEntitySpec } from '../systems/ships.js';
import { createTimeEffects } from '../core/timeEffects.js';
import { laneCommandSink } from '../core/simLaneCommands.js';
import { beginFocusLossSaveWrite, endFocusLossSaveWrite } from '../core/focusLossHold.js';
import {
  normalizeGlassPreset,
  normalizeRacingRigSetting,
  normalizeSteeringViewSetting,
  profileSettingsSnapshot as pickProfileSettings,
} from './profileSettings.js';
import { isSafeSlotThumbnail } from './slotCardFields.js';
import { clearEntityRuntime } from '../core/entity.js';
import { entityIndexMarked } from '../core/entityIndexRead.js';
import { assignPilotSeat } from '../systems/shipControlTransfer.js';
import { resetEntityTransforms } from '../core/transformTable.js';
import { RESTORED_ROCK_LIFE_BASE } from '../core/runIdentity.js';
import { stableEntityKeyOf } from '../core/stableEntityIdentity.js';
import { createCatalogStationRestore } from './catalogStationRestore.js';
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
// Import limits are deliberately generous relative to current saves (which are normally well
// below 1 MiB) while bounding parser, migration, and restore work before any recursive operation.
// The byte ceiling matches the loopback store's request ceiling, and the entity ceiling leaves
// ample room for player-owned persistent actors without allowing a save to manufacture an
// unbounded live entity population during restore.
export { SAVE_IMPORT_MAX_BYTES, SAVE_IMPORT_MAX_PERSISTENT_ENTITIES };
export { SAVE_IMPORT_MAX_DEPTH, SAVE_IMPORT_MAX_NODES, SAVE_IMPORT_MAX_COLLECTION_ITEMS,
  SAVE_IMPORT_LIMITS } from './saveWorker.js';
export const SAVE_MEMORY_SOAK_MAX_BYTES = 1024 * 1024
  + SAVE_MEMORY_MAX_BYTES.chronicler + SAVE_MEMORY_MAX_BYTES.provenance + SAVE_MEMORY_MAX_BYTES.fences;
// Entities cleared per restore yield — a dispose-mesh fan-out sits behind each destroy emit.
const RESTORE_ENTITY_CLEAR_BATCH = 16;
// Unload-home cadence: in calm flight a fresh snapshot lands through the ordinary autosave
// writer every 30 s of playtime, so closing the window or quitting loses at most ~30 s of calm
// progress (the interval autosave alone defaults to two minutes). Cadence is sim
// playtime, never wall time, so replays stay deterministic run to run.
const UNLOAD_HOME_PUSH_PLAYTIME_S = 30;
// Autosave policy (CX-145 "Saves"): every automatic autosave, forced ones included, waits for a
// calm second: no hostile within 1,000 world units, not mid-dock, not in a raid. A blocked job
// retries once per second (one scan per attempt, never per frame) with no cap, so it writes at the
// first calm second however long the fight lasts. Exit-to-menu and tab-close saves bypass this.
const AUTOSAVE_PAYMENT_MIN_CR = 5000; // a payment or purchase of at least this many credits saves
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
  _writeOwner(...a) { return writeWriteOwner(this, ...a); },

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

  _cancelStepWrites(...a) { return writeCancelStepWrites(this, ...a); },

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
  _serializeNativePhysics(...a) { return serializeNativePhysics(this, ...a); },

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
      const value = read();
      // An absent section has no key, here as in the written file.
      if (value !== undefined) data[key] = value;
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

  _serializeEntropy(...a) { return serializeEntropy(this, ...a); },

  /** Assemble the full versioned envelope around a serialized data payload. */
  serialize(slot, encoding = null) {
    const data = this.serializeData();
    const json = safeStringify(data);
    if (encoding) encoding.dataJson = json;
    return { ...this._saveDescriptor(slot, data), checksum: fnv1a(json), data };
  },

  _serializeMeta(...a) { return serializeMeta(this, ...a); },

  _restoreEntropy(...a) { return restoreEntropy(this, ...a); },

  // player meta record (core/ships/economy fields) — credits/cargo/combat config live here (§3.5).
  // Cargo gets its own key (§4.5), so it is dropped from the player blob to avoid duplication.
  _serializePlayer(...a) { return serializePlayer(this, ...a); },

  _serializeCargo(...a) { return serializeCargo(this, ...a); },

  _serializeMissions(...a) { return serializeMissions(this, ...a); },

  _serializeAutomation(...a) { return serializeAutomation(this, ...a); },

  _serializeCrafting(...a) { return serializeCrafting(this, ...a); },

  // ── J4 screen state memory (build map §11.12) ──────────────────────────────────────────────
  //
  // Per-screen UI bags (active tab, filters, layer set, zoom, selection, scroll) so the map, ship
  // and station open where the player left them. Lives on state.ui, which core/simSnapshot.js's
  // ALLOW-LIST does not include — so it cannot drift the 47a replay hashes.
  //
  // The cap and eviction policy §11.12's trap demands are declared in src/ui/screenMemory.js and
  // enforced on the WRITE path, so this serializer cannot be handed an unbounded bag. It re-screens
  // anyway: the save file is the wrong place to discover something slipped through.
  _serializeScreenMemory(...a) { return serializeScreenMemory(this, ...a); },

  /** Restore the bags. Must run AFTER the transient state.ui reset (docked / dockedStationId /
   *  trackedMissionId are nulled on load), or that pass would run against a half-built ui object. */
  _restoreScreenMemory(...a) { return restoreScreenMemory(this, ...a); },

  /** PQ-183.01 watch list. normalizeWatchlist re-screens every field, so a hand-edited save
   *  cannot smuggle an unbounded or mistyped bag into state.ui. */
  _serializeWatchlist(...a) { return serializeWatchlist(this, ...a); },
  _restoreWatchlist(...a) { return restoreWatchlist(this, ...a); },

  /** The worldNews bag — chart memory + world-beat dedupe keys. Plain JSON, bounded on write. */
  _serializeWorldNews(...a) { return serializeWorldNews(this, ...a); },

  /** Replace the previous timeline's chart memory. An absent or invalid section starts an empty bag. */
  _restoreWorldNews(...a) { return restoreWorldNews(this, ...a); },

  _serializeSignalInvestigation(...a) { return serializeSignalInvestigation(this, ...a); },

  _restoreSignalInvestigation(...a) { return restoreSignalInvestigation(this, ...a); },

  _serializeNav(...a) { return serializeNav(this, ...a); },

  _serializeBoundedMemory(...a) { return serializeBoundedMemory(this, ...a); },

  /** Campaign-director durable subset. Never live encounters/squads/entity ids (§ownership). */
  _serializeEncounterDirector(...a) { return serializeEncounterDirector(this, ...a); },

  _serializeFlight(...a) { return serializeFlight(this, ...a); },

  _serializeSettings(...a) { return serializeSettings(this, ...a); },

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
  _serializeEntities(...a) { return serializeEntities(this, ...a); },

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
  save(...a) { return writeSave(this, ...a); },

  saveAsync(...a) { return writeSaveAsync(this, ...a); },

  _runPacedSaveChain(...a) { return writeRunPacedSaveChain(this, ...a); },

  _campaignRequest(...a) { return writeCampaignRequest(this, ...a); },

  _writeSnapshot(...a) { return writeSnapshot(this, ...a); },

  _saveTiming(...a) { return writeSaveTiming(this, ...a); },

  _pushAutosaveSlice(...a) { return writePushAutosaveSlice(this, ...a); },

  _publishSaveResult(...a) { return writePublishSaveResult(this, ...a); },

  _recordSaveTiming(...a) { return writeRecordSaveTiming(this, ...a); },

  _saveJumpInProgress(...a) { return writeSaveJumpInProgress(this, ...a); },

  _refuseSaveBoundary(...a) { return writeRefuseSaveBoundary(this, ...a); },

  // SF-281 — durable write receipt on state.save. The toast fades; pending/durable/failed must
  // remain readable on the state record so any surface (pause sheet, save browser, HUD) can
  // tell "saving now" from "saved" from "save failed" without replaying events. Only real write
  // outcomes land here: load errors stay on their own save:error payload, and a superseded
  // autosave is a cancellation — the slot keeps its previous generation, nothing was lost.
  _noteWritePending(...a) { return writeNoteWritePending(this, ...a); },

  _noteWriteOutcome(...a) { return writeNoteWriteOutcome(this, ...a); },

  // Save-error emissions on the write path carry _saveTiming receipts; record the durable
  // outcome BEFORE subscribers run so a listener that reads state.save inside its save:error
  // handler sees the settled result rather than a stale pending row.
  _emitSaveTimingError(...a) { return writeEmitSaveTimingError(this, ...a); },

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

  requestExitAutosave(...a) { return writeRequestExitAutosave(this, ...a); },

  /** Debounced autosave to slot 'auto'. Never mid-jump, never while restoring / dead / not flying. */
  requestAutosave(...a) { return writeRequestAutosave(this, ...a); },

  /** Once-per-run opening autosave; the guard latches only on an accepted request. */
  _requestOpeningAutosave(...a) { return writeRequestOpeningAutosave(this, ...a); },

  _scheduleAutosaveWork(...a) { return writeScheduleAutosaveWork(this, ...a); },

  /**
   * Calm gate for every automatic autosave: { ok, why }. Cheapest checks first, then ONE pass over
   * the entities (no allocation) for a live hostile ship or drone within AUTOSAVE_CALM_RADIUS_WU.
   * Never throws: partial hosts (no player, no entity table) read as calm so a forced job still runs.
   */
  _autosaveCalm(...a) { return writeAutosaveCalm(this, ...a); },

  _flushAutosave(...a) { return writeFlushAutosave(this, ...a); },

  _startAutosaveEncoding(...a) { return writeStartAutosaveEncoding(this, ...a); },

  _beginRunEpoch(...a) { return writeBeginRunEpoch(this, ...a); },

  _beginRestoreSequence(...a) { return writeBeginRestoreSequence(this, ...a); },

  _cancelActiveAutosave(...a) { return writeCancelActiveAutosave(this, ...a); },

  _autosaveJobCurrent(...a) { return writeAutosaveJobCurrent(this, ...a); },

  _openSaveRequest(...a) { return writeOpenSaveRequest(this, ...a); },

  _releaseSaveRequest(...a) { return writeReleaseSaveRequest(this, ...a); },

  _cancelSaveRequests(...a) { return writeCancelSaveRequests(this, ...a); },

  _requestSaveWorker(...a) { return writeRequestSaveWorker(this, ...a); },

  _failAutosave(...a) { return writeFailAutosave(this, ...a); },

  // ── load (read a slot) ──────────────────────────────────────────────────────────────────────

  _publishRecovery(...a) { return writePublishRecovery(this, ...a); },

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
        if (saved.type === 'wreck' && !saved.flags?.persistent && d.worldRecordId == null
            && subset._occupantGeneration > 0) subset._transientWreck = true;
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
      yield* restore('fieldDepletion'); // the sector rebuild below seats belts and places onward rocks from it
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
      // Validates and stashes saved light packs; battle places the rows after its save:loaded reset.
      restore('lightPacks');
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
    this._restoreStableEntityCarriers = null;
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

  _restoreMeta(...a) { return restoreMeta(this, ...a); },

  _restoreSimClock(...a) { return restoreSimClock(this, ...a); },

  *_restoreEntitySteps(...a) { yield* restoreEntitySteps(this, ...a); },

  /**
   * Restore the entity-id allocator after every respawn has claimed its saved id. freeIds
   * order is load-bearing (allocateEntityId pops from the tail), so the recycle list is
   * serialized verbatim and dropped ids that a restore-side spawn meanwhile claimed are
   * filtered out — allocateEntityId already skips live/ledger-held ids at pop time, this
   * just keeps the list itself identical to the pre-save one.
   */
  _restoreEntityIdAllocator(...a) { return restoreEntityIdAllocator(this, ...a); },

  // Reconstruction (not live play): assign credits/cargo directly — routing through
  // economy:grantCredits / faction:repDelta would double-count (advisor #7).
  _restorePlayer(...a) { return restorePlayer(this, ...a); },

  _restoreCargo(...a) { return restoreCargo(this, ...a); },

  _restoreFlight(...a) { return restoreFlight(this, ...a); },

  _restoreMissions(...a) { return restoreMissions(this, ...a); },

  // Async-lane twin: drives the system's chunked deserialize when present so boards/active
  // sections can paint between generator boundaries; falls back to the sync path unchanged.
  *_restoreMissionsChunked(...a) { yield* restoreMissionsChunked(this, ...a); },

  _restoreScenario(...a) { return restoreScenario(this, ...a); },

  _restoreAutomation(...a) { return restoreAutomation(this, ...a); },

  _restoreCrafting(...a) { return restoreCrafting(this, ...a); },

  _restorePlayerTetherReference(...a) { return restorePlayerTetherReference(this, ...a); },

  _restoreCombat(...a) { return restoreCombat(this, ...a); },

  *_restoreCombatSteps(...a) { yield* restoreCombatSteps(this, ...a); },

  _restoreCeresEntityReferences(...a) { return restoreCeresEntityReferences(this, ...a); },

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
  _restoreCapitalBossFights(...a) { return restoreCapitalBossFights(this, ...a); },

  // Generator twin: each fight record's reconcile/rebind is atomic, so yields sit only between
  // records — order and RNG consumption stay identical in both restore lanes.
  *_restoreCapitalBossFightsChunked(...a) { yield* restoreCapitalBossFightsChunked(this, ...a); },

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

  _restoreSettings(...a) { return restoreSettings(this, ...a); },

  _restoreTrackedMissionFromNav(...a) { return restoreTrackedMissionFromNav(this, ...a); },

  _restoreNav(...a) { return restoreNav(this, ...a); },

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

  _spawnPersistentEntities(...a) { return spawnPersistentEntities(this, ...a); },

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
    if (player) player._invulnUntil = undefined;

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

function restoreErrorMessage(error) {
  if (error && typeof error.message === 'string' && error.message) return error.message;
  return String(error || 'unknown_restore_error');
}



// Exported for the migration-ladder proof (test/fb-migration-ladder.test.mjs) — the named
// rejection contract lives on this one reader.
export { readSaveVersion };


















// Serialize an entity to a plain object: drop render/interpolation/controller state, encode pos/vel
// as {x,z}, and keep only authoritative gameplay fields (§4.5).
// Finite transient rows re-admitted by the same predicate on every save. These are live
// world-owned actors whose owner state lives elsewhere (flags, world records, world tables),
// so a sector rebuild regenerates a twin or omits them unless the row reclaims the id.

// Roadside scenes restart on a load and restage these; a saved hull has no owner left and piles up.





// Re-attach a saved residency stamp with the exact live shape from activityRuntime.attachStamp:
// non-enumerable so snapshots/JSON keep ignoring it, writable/configurable so the classifier can
// restamp. Absent in older saves → no-op; the entity just classifies historyless as before.






// Loose modules move between the hold and fittings. Pin by instance, not by
// slot, and read its fields once. A changed field starts a replacement before
// writing it. Nested provenance and condition records still use the JSON cloner.


// Drop whole records, oldest first within each collection (history before the current inbox).
// Measure each removed row once; re-stringifying a full archive for every eviction is quadratic.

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


// What is written is decided by ONE list (profileSettings.js), which the Settings-screen drift test
// also reads: a control added there without being classified fails the build instead of being
// forgotten on the next launch. This function sanitizes at its first line, so the list only copies
// values that are already in-domain.
function profileSettingsSnapshot(settings) {
  return pickProfileSettings(sanitizeRestoredSettings(clonePlain(settings || {})));
}


function safeStringify(data) {
  return JSON.stringify(data);
}
