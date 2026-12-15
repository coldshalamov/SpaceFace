import { freeProjectileSlot } from '../core/projectileFlight.js';
import { normalizeJunoRivalCreditedIds, normalizeJunoRivalLedger } from '../missions/junoRivalLedger.js';
import { normalizeChampionBountyLedger } from '../missions/championBountyLedger.js';
import { isDetachedCapitalPlate } from '../combat/capitalPlatePersistence.js';
import {
  saveStoreGeneration as _saveStoreGeneration,
  installSaveStoreWriteTracking,
  bumpSaveStoreGeneration,
  beginSaveStoreApply,
  endSaveStoreApply,
  invalidateSaveStoreSignature,
  setSaveStoreBumpCallback,
  saveStoreSignature,
  saveStoreSignatureAfterWrite,
} from './saveStoreGeneration.js';
import { cinderglassJobFlagsForSave } from '../features/cinderglassJob/physical.js';
import { normalizeSurveyMemory } from '../data/surveyCartography.js';
import {
  adventureSaveIssue,
  campaignCards,
  isUnavailableAdventure,
  buildSlotSummary,
  compareOccupiedSlotNewestFirst,
  isUnsafePlainKey,
  isSaveSlotId as isSaveSlotIdPure,
  normalizeSlotSummary,
  selectLatestOccupiedSlot as selectLatestOccupiedSlotPure,
  slotMetaBeats,
  slotMetaScore,
} from './saveSlotIdentity.js';
import { SECTOR_NAME_BY_ID } from '../data/sectors.js';
import { runtimeWorkerUrl } from '../core/runtimeWorkerUrls.js';
import { readOrchardSaveSection, orchardHistoryFitsTick } from '../data/anvilOrchard.js';
import { PLANET_SITE } from '../data/planets.js';
import { configureRacingCorridorSession } from '../world/racingCorridor.js';
// save system (ARCHITECTURE §4.5 + design/specs/11). Owns serialization: assembles a versioned
// envelope from a fixed deps-first registry of systems, writes autosave + manual slots to
// localStorage and to the shared loopback player store both shells use, plus an exportable
// JSON file, runs ordered migrations on load, and
// drives autosave. It does NOT own newGame() — main.js owns bootstrap (boot calls newGame only if
// present, and adding it here would override the skeleton boot), so this module deliberately omits
// it and implements serialize/save/load/autosave only.
//
// Robustness contract: a missing / corrupt / too-new / too-old save must NEVER crash boot or the
// running game. Every localStorage touch and the whole load are wrapped in try/catch; load builds a
// candidate and validates (fmt → version ≤ CURRENT → checksum → migrate) BEFORE any destructive
// restore, so a bad save aborts with save:error and leaves live state untouched.
import { fnv1a } from './checksum.js';
import { SETTINGS_VERSION } from './settingsMigrations.js';
import { sha256Hex } from '../runtime/runtimeFingerprint.js';
import { normalizeShipjack } from '../shipjack/model.js';
import { DEFAULT_CONFIG as CHRONICLER_CONFIG, MAX_RETAINED_FACTS } from '../chronicler/schema.js';
import {
  PROVENANCE_CHAIN_CAP, PROVENANCE_NODE_CAP, PROVENANCE_OPEN_INCIDENT_CAP,
} from '../systems/provenanceLedger.js';
import { FENCES } from '../data/fences.js';
// Three already ships fflate (MIT). The existing gzip save wrapper lets the exit lane
// compress synchronously when localStorage is full; unload cannot await a worker.
import { gzipSaveEnvelopeSync, decodeSaveEnvelopeForWriter } from './saveSyncGzip.js';
import { MIGRATIONS, CURRENT_VERSION, migrateCinderglassJob, migrateDrillSection } from './migrations.js';
import { createScreenMemory } from '../ui/screenMemory.js';
import { normalizeWatchlist } from './watchlist.js';
import { playerFacingContractTitle } from '../ui/sim/missionRecap.js';
import { AI_CONTRACT_VERSION } from '../ai/contracts.js';
import { mulberry32, mulberry32FromContinuation } from '../core/rng.js';
import { NEW_GAME } from '../data/newGameDefaults.js';
import { starterBuoySavedMass } from '../missions/starterWorkday.js';
import { STORY_BEATS } from '../data/missions.js';
import { restoreCombatState, restoreCombatStateSteps, resolveWorldJobCombatRef, hasPendingCeresWorkfleetAttachments,
  resumeCeresWorkfleetAttachments, cancelPendingCeresWorkfleetAttachments, restoreCinderTowAttachment,
  ceresWorkfleetEntityRef, ceresWorkfleetRefKey, resolveCeresWorkfleetEntityRef, ceresWorkfleetHostileAttachmentOwners, ceresWorkfleetIncomingSavedOwnerIds } from '../combat/persistence.js';
import { resolveCapitalBossRoleBinding } from '../missions/capitalBossSpawn.js';
import { isHostileToPlayer } from '../systems/scannerReadModel.js';
import { pendingStuntBodyIds } from '../combat/stuntEvidence.js';
import { pendingProjectileBodyIds } from '../combat/stuntProjectileEvidence.js';
import { stationLifeSaveProjection } from '../systems/stationContactLoadBoundary.js';
import { deserializeShipLedgerBoard, revalidateShipLedgerBoard } from '../systems/shipLedger.js';
import { fittingsFromDefaultModules, makeShipEntitySpec } from '../systems/ships.js';
import { createTimeEffects } from '../core/timeEffects.js';
import { laneCommandSink, laneBusEmit } from '../core/simLaneCommands.js';
import { beginFocusLossSaveWrite, endFocusLossSaveWrite } from '../core/focusLossHold.js';
import { stampIronmanLatch } from './ironmanChoice.js';
import { defaultPlayer } from '../core/gameState.js';
import {
  PROFILE_ROOT_KEYS,
  PROFILE_WHOLE_SECTIONS,
  normalizeGlassPreset,
  normalizeRacingRigSetting,
  normalizeSteeringViewSetting,
  profileGameplaySnapshot,
} from './profileSettings.js';
import { stampSlotCard, boundSlotThumbnail } from './slotStill.js';
import { clearEntityRuntime, worldLedgerHoldsId, scrubRestoredNumericFields } from '../core/entity.js';
import { resetEntityTransforms } from '../core/transformTable.js';
import { indexedWorldRecordEntity } from '../world/livingWorldViews.js';
import { dropAsteroidFieldStableKeys } from '../world/asteroidField.js';
import { stableEntityKeyOf, legacyStableEntityKeyOf } from '../core/stableEntityIdentity.js';
import {
  createCatalogStationRestore, restoredCatalogStation,
  isRestoredCatalogStation, bindRestoredCatalogStation,
} from './catalogStationRestore.js';
import {
  buildNewGamePlusCandidate,
  buildNewGamePlusOverlay,
  completedEndingChoiceFromSaveData,
  completedEndingChoiceFromStory,
} from '../core/newGamePlus.js';
import { COORDINATE_SCHEMA, applyFrameOrigin, deriveFrameOrigin } from '../core/coordinates.js';
import { isCatchupPresentationSkip } from '../core/catchupPolicy.js';
import { shouldSkipFullTickSystems } from '../core/presentationFreeze.js';
import { DEFAULT_AUTOSAVE_INTERVAL_S } from '../core/defaultSettings.js';
import { PACED_FRAME_BUDGET_MS, notePacedFrameSpend, pacedFrameSpend } from '../core/pacedSlice.js';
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
  encodeSavePayload,
  decodeSaveEnvelopeText,
  readSaveVersion,
  stringifySaveEnvelope,
  preflightSaveImport,
  importLimitFailure,
  SAVE_IMPORT_MAX_BYTES,
  SAVE_IMPORT_MAX_PERSISTENT_ENTITIES,
  saveImportByteLength,
  isGzippedSaveText,
  saveGzipAvailable,
  SAVE_GZIP_FORMAT,
  SAVE_WRITE_MAX_BYTES,
  cardDataFromEnvelope,
} from './saveWorker.js';
import {
  SAVE_STORE_GEN_KEY,
  SAVE_POINTER_PREFIX,
  parsePointer,
  autosavePointers,
  makePointer,
  publishAutosavePointer,
  classifySaveBlobKey,
  legacyGenForKey,
  parseSaveStoreGenMap,
  receiptIsCurrent,
  stampSaveBlobWrite,
  storedBufferToText,
  textToStoredBuffer,
} from './saveBlobStore.js';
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
import {
  applySharedStoreKeysChunked,
  collectLocalSharedStoreKeys,
  collectLocalSharedStoreKeysChunked,
  fetchSharedPlayerStore,
  mergeSharedStoreKeys,
  pushSharedPlayerStore,
  SHARED_STORE_BOOT_FETCH_MS,
  SHARED_STORE_TIMEOUT_MS,
  sharedPlayerStoreAvailable,
  sharedPlayerStoreCapability,
  isSharedPlayerStoreKey,
} from './sharedPlayerStore.js';
import STORAGE_KEYS from './storageKeys.json' with { type: 'json' };
import { saveSectionTable, nestedSaveSections } from './registry.js';
import { registerBaseSaveSections } from './sectionTable.js';
import { restoreShipbreakingYardSteps, afterContinueShipbreakingYard } from '../features/shipbreakingYard/save.js';
import { restoreIndustrialDisasters } from '../features/industrialDisasters/saveAdapter.js';
import { restoreRigWorkshopSaveSlot } from '../features/rigWorkshop/integration.js';
import { wallNowMs as nowMs } from '../core/wallNow.js';

const LS_PREFIX = STORAGE_KEYS.savePrefix;
const INDEX_KEY = STORAGE_KEYS.indexKey;

// The sf.* keyspace snapshot staged onto worker-side storage for a forwarded
// save/load — the sim realm resolves slots and recovery against real bytes.
function _collectSharedStoreFallback(owner = null) {
  const out = {};
  const fallback = owner && owner._sharedStoreUnavailableKeys;
  if (fallback && typeof fallback.entries === 'function') {
    for (const [key, value] of fallback) {
      if (isSharedPlayerStoreKey(key) && typeof value === 'string') out[key] = value;
    }
  }
  return out;
}

// Previous-generation saves live outside LS_PREFIX so legacy/index recovery scans never mistake
// them for player-visible slots. A valid primary is copied here before it is overwritten.
const RECOVERY_PREFIX = STORAGE_KEYS.recoveryPrefix;
const FMT = 'spaceface-save';
const AUTOSAVE_SLOT = 'auto';
const AUTOSAVE_RECOVERY_KEY = RECOVERY_PREFIX + AUTOSAVE_SLOT;
// A reserved slot suffix keeps older builds from treating this generation as a separate slot.
const OLDER_AUTOSAVE_KEY = STORAGE_KEYS.olderAutosaveKey;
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
// A screen pick re-arms the speculative envelope prepare per row crossed (filmstrip
// pointermove, focus walk). The worker dispatch is a synchronous O(blob) structured clone,
// so the arm parks it briefly — a scrub collapses into one dispatch for the settle row,
// and a real consume flushes it immediately.
const SPEC_ARM_DEBOUNCE_MS = 200;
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
// Player ownership is intentionally not capped: crafted hulls, purchased modules, fabrication, and
// loose-module pickups are all durable possessions. Autosave therefore captures and transfers the
// two growing arrays in bounded batches instead of making one clone/postMessage unit grow forever.
const PLAYER_CAPTURE_MAX_ITEMS_PER_SLICE = 256;
const PLAYER_OWNED_SHIPS_ENCODE_CHUNK = 64;
const PLAYER_MODULE_INVENTORY_ENCODE_CHUNK = 512;
// Generic chunked-bag lane: any top-level collection this big gets begin+parts posts instead
// of one unbounded structured clone (a multi-MB subtree is a single >12ms task the slice
// machinery cannot cut inside). The worker assembles session.data[key] to the identical
// graph a single encode_part post would set — save bytes are unchanged.
const AUTOSAVE_BAG_CHUNK_MIN = 64;
const AUTOSAVE_BAG_CHUNK_ITEMS = 64;
const PLAYER_INCREMENTAL_CAPTURE_THRESHOLD = 256;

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
const PLAYER_CAPTURE_MAX_RESTARTS = 3;
const SAVE_VALIDATION_CHUNK_CHARS = 8_192;
const SAVE_WORKER_TIMEOUT_MS = 4000;
const DEFAULT_FLIGHT_MODE = 'assisted';
const DEFAULT_PHYSICS_BACKEND = 'rapier-dynamic';
const DEFAULT_AI_BACKEND = 'sg06-tactical';
const DEFAULT_CONTROL_SCHEME = 'pilot'; // OWNER 12-11: keyboard flies, mouse aims; the pointer never steers
const DEFAULT_MASSLINE_RELEASE_ASSIST = 'snap';
const DEFAULT_ORBIT_ASSIST_STRENGTH = 'standard';
const DEFAULT_TARGET_ASSIST_STRENGTH = 'full';
export const AUTOSAVE_SLICE_MS = 2;
export const AUTOSAVE_FINAL_MS = 4;
const COLD_SAVE_ROOTS = new Set(['chronicler', 'provenance', 'aceMemory', 'uiWatchlist',
  'uiScreenMemory', 'worldNews', 'crafting', 'lossLedger']);

function coldRoot(state, key) {
  if (key === 'uiWatchlist') return state.ui?.watchlist;
  if (key === 'uiScreenMemory') return state.ui?.screenMemory;
  return state[key];
}

// A cold section can be trimmed or normalized by its owner. Compare only plain
// save trees. A different order, projection or in-place edit forces a fresh read.
function matchesColdRoot(live, saved) {
  if (live === saved) return true;
  if (!live || !saved || typeof live !== 'object' || typeof saved !== 'object') return false;
  if (Array.isArray(saved)) {
    if (!Array.isArray(live) || saved.length !== live.length) return false;
    for (let i = 0; i < live.length; i++) if (!matchesColdRoot(live[i], saved[i])) return false;
    return true;
  }
  if (Array.isArray(live)) return false;
  const keys = Object.keys(saved);
  let i = 0;
  for (const key in live) {
    if (!Object.hasOwn(live, key)) continue;
    if (keys[i++] !== key || !matchesColdRoot(live[key], saved[key])) return false;
  }
  return i === keys.length;
}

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

// Save-key → serialize/deserialize plan (§4.5 map). Order is the load/restore order (deps first).
// `get(state, system)` reads the key's payload; `set(state, system, data)` restores it. Systems that
// expose serialize()/deserialize() are used directly; the rest read/write documented state.
//
// `entities` and `world`-reentry are handled specially in load() (entities depend on the player &
// the regenerated sector), so the table only carries the straightforward subtrees.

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
    this._lastUnloadHomePlaytimeS = null; // playtimeS anchor of the last unload-home push (null = unanchored)
    this._lastUnloadHomeAttemptPlaytimeS = null; // last due attempt, so the calm scan retries at most 1/s
    this._playerDead = false;          // set by player:death, cleared by player:respawn (autosave gate)
    this._autosavePending = null;      // accepted/coalesced job waiting beyond the current event stack
    this._autosaveInFlight = false;    // prevents forced triggers from starting concurrent writes
    this._autosaveGeneration = 0;      // invalidates stale worker/task completions
    this._runEpoch = 0;                // invalidates every stage when a new run starts
    this._activeAutosaveJob = null;    // terminal receipt owner before the transaction starts
    this._activePacedSave = null;      // in-flight saveAsync job; a new paced write supersedes it
    this._activeAutosaveTransaction = null; // cleanup owner; survives run/generation invalidation
    this._activeSaveWorkers = new Set();
    this._saveWorkerRequestId = 0;
    this._restoreSequence = 0;         // unique transient freeze owner for overlapping visual gates
    this._rollbackCaptureActive = false; // strict serializer mode for the pre-load rollback copy
    this._rollbackInProgress = false;  // prevents a failed rollback from recursively retrying itself
    this._sharedStoreReady = !sharedPlayerStoreAvailable();
    // INF-092: mirror health is independent of boot-sync readiness. True when no shared store
    // is configured (localStorage is then the only — and fully durable — store), false once a
    // configured mirror demonstrably misses a write, until a later write lands.
    this._sharedStoreMirrorHealthy = true;
    this._publishSharedStoreStatus();
    this._sharedStorePatch = null;
    this._sharedStoreExpectedPrimary = null;
    this._sharedStoreFlushTimer = null;
    this._sharedStoreMirrorWaiters = [];
    this._sharedStoreMirrorPending = new Set();
    this._sharedStoreMirrorMetadata = new WeakMap();
    this._sharedStoreMirrorGeneration = (this._sharedStoreMirrorGeneration || 0) + 1;
    this._sharedStoreCollectQueued = false;
    this._sharedStoreCollectPromise = null;
    // IndexedDB blob store state (see _setBlobKey): the raw-text cache reads accept
    // only under a current receipt stamp, mirrors are tracked so nothing dangles,
    // and the boot prime runs once per realm.
    this._blobRawCache = new Map();
    this._blobMirrorPending = new Set();
    this._blobPrimePromise = null;
    this._pointerBodies = new Map();
    this._slotEpochs = new Map();
    this._storeGenRaw = undefined;
    this._storeGenMap = null;
    this._profileMirrorDirty = null;
    this._dirtyJournal = createSaveDirtyJournal();
    this._openingAutosaveRequested = false;
    this._lastUnloadHomePlaytimeS = null;
    this._lastUnloadHomeAttemptPlaytimeS = null;
    this._lastSaveSnapshotBoundary = null;
    this._playerCollectionRevision = 0;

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
        thumbnailSource: p && p.thumbnailSource,
      });
    });
    bus.on('game:load', (p) => {
      // A request is not a departure. Missing/corrupt saves and refused rollback captures
      // leave the active run playable. The validated restore boundary below owns its one
      // run:endRequested receipt, immediately before save:restoring clears the run.
      // Worker lane: the forwarded game:load drives the sim realm's own load
      // (staged sf.* bytes). Restoring here would parse the envelope on main —
      // exactly the stall the lane exists to remove — into a dead mirror.
      if (laneCommandSink && laneCommandSink()) return false;
      const load = (preferAsync) => p?.restoreBackup === true
        ? this.restoreBackup(p.slot || 'quick')
        : this.load(p?.slot || 'latest', { preferAsync, earlierAutosave: p?.earlierAutosave });
      const defer = this.helpers && this.helpers.deferLoadedGameRestore;
      // The painted defer path swallows a promise (nextPaint().then(restore).catch), so the
      // worker-pool restore lane can take it; the immediate fallback keeps the sync contract.
      if (typeof defer === 'function' && defer(() => load(true), p) === true) return;
      load(false);
    });
    // A screen that knows which slot the player is about to load names it here so the
    // envelope can start decoding during dwell — pause arms 'quick' (the F9 target), the
    // save/load page arms the row under the cursor.
    bus.on('save:loadSpeculationTarget', (p) => {
      try { this.speculateLoadPrepare(p && p.slot, p); } catch (err) { /* best-effort */ }
    });
    // An autosave landing mid-dwell (e.g. behind the after-action sheet) invalidates the
    // armed spec's generation sig — re-arm for the same slot so the click still consumes
    // a warm envelope. The slot's raw is re-read, so a same-slot write re-warms rather
    // than staling; the frozen/menu gate inside speculateLoadPrepare keeps this inert
    // in-flight.
    setSaveStoreBumpCallback((bumpKey, bumpValue) => {
      try {
        const unavailable = this._sharedStoreUnavailableKeys;
        if (unavailable instanceof Map) {
          if (bumpKey == null) unavailable.clear();
          else if (isSharedPlayerStoreKey(String(bumpKey))) unavailable.delete(String(bumpKey));
        }
        const spec = this._speculativeContinuePrepare;
        if (!spec || spec.sig === 'gen:' + _saveStoreGeneration) return;
        if (bumpKey === LS_PREFIX + spec.slot && typeof bumpValue === 'string' && bumpValue) {
          // The write to the armed slot's own key already holds the new bytes — keep them
          // as the re-arm's raw so the settle pays no getItem. A same-slot burst (import+save,
          // autosave+promote) coalesces into ONE deferred re-arm: each bump only refreshes
          // the pending bytes; the settle dispatches a single clone+parse carrying the
          // freshest write. The pending gen proves the raw still current at settle —
          // speculateLoadPrepare only accepts it while its own sig matches.
          const pending = this._pendingSlotRearm || (this._pendingSlotRearm = { slot: null, raw: null, gen: 0, timer: null });
          pending.slot = spec.slot;
          pending.raw = bumpValue;
          pending.gen = _saveStoreGeneration;
          if (pending.timer == null) {
            pending.timer = setTimeout(() => {
              pending.timer = null;
              const live = this._speculativeContinuePrepare;
              // Re-arm only while a live STALE arm still owns this slot: a cross-slot
              // pick or mount restore minted a fresh arm the pending fire would steal
              // (killing the row the player is selecting); a disarm clears the arm and
              // the pending timer must not resurrect it after hide/dispose; and an arm
              // already current needs no re-warm at all.
              if (!live || live.slot !== pending.slot || live.sig === 'gen:' + _saveStoreGeneration) {
                pending.raw = null;
                return;
              }
              const raw = pending.raw;
              // Drop the blob reference the moment it's dispatched — the last bump's
              // multi-MB raw must not stay pinned on this singleton until the next bump.
              pending.raw = null;
              try { this.speculateLoadPrepare(pending.slot, { sig: 'gen:' + pending.gen, raw }); }
              catch (err) { /* speculation is best-effort */ }
            }, 0);
          }
          return;
        }
        // Any other write leaves the armed blob's bytes unknown to this handler — defer
        // the re-read + clone past the writer's task so a mid-dwell autosave doesn't fuse
        // a multi-MB getItem into it. A real task hop, not a microtask: microtasks drain
        // before the next paint, so the getItem would still land inside the writer's frame.
        const staleSlot = spec.slot;
        setTimeout(() => {
          try { this.speculateLoadPrepare(staleSlot); } catch (err) { /* best-effort */ }
        }, 0);
      } catch (err) { /* speculation is best-effort */ }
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
    // These are the public commit receipts for every live mutation of ownedShips/moduleInventory
    // and owned-ship nested records. Incremental capture restarts if one lands between batches, so
    // a bounded autosave never combines pre- and post-purchase inventory states.
    const markPlayerCollectionChanged = () => {
      this._playerCollectionRevision = (Number.isSafeInteger(this._playerCollectionRevision)
        ? this._playerCollectionRevision : 0) + 1;
    };
    for (const eventName of [
      'ship:purchased', 'ship:sold', 'ship:livingHullChanged', 'ship:appearanceSaved',
      'ship:loadoutPresetApplied', 'module:purchased', 'module:granted', 'module:equipped',
      'module:unequipped', 'module:sold', 'craft:complete', 'ship:controlTransferred', 'ship:captured', 'ship:released', 'shipjack:yardReceipt',
    ]) bus.on(eventName, markPlayerCollectionChanged);
    bus.on('pickup:collected', (payload) => {
      if (payload && payload.kind === 'module' && payload.collectorId === this.state.playerId) {
        markPlayerCollectionChanged();
      }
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
      this._retainTemporaryCampaignState();
      this._ephemeralRacing = opts?.racingSession === true || opts?.physicsVenueSession === true;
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
      this._ephemeralRacing = opts?.racingSession === true || opts?.physicsVenueSession === true;
      this._retainTemporaryCampaignState(opts?.crucibleLaunch === true);
      // Public New Game already opened the epoch on `game:new`. The live route now also emits
      // the legacy `game:newGame` alias so VFX/title listeners reset; a second bump would
      // orphan the autosave generation started by `game:new`.
      if (this._epochOpenedByNew) {
        // resetRunState() replaces state.save before this alias, so carry the shared-store
        // status onto the fresh transient save bag without minting another run epoch.
        this._publishSharedStoreStatus();
        return;
      }
      this._beginRunEpoch('game:newGame');
      this._publishSharedStoreStatus();
    });
    bus.on('game:started', () => {
      this._epochOpenedByNew = false;
      this._publishSharedStoreStatus();
    });
    bus.on('save:loaded', () => {
      this._erasedPlayer = null;
      this._epochOpenedByNew = false;
      this._ephemeralRacing = false;
      this.state.physicsVenueSession = false;
      // A restore owner may replace the transient save bag before this boundary; republish the
      // authoritative shared-store flags before downstream Continue/title listeners run.
      this._publishSharedStoreStatus();
    });
    bus.on('save:restoring', () => {
      this.state.physicsVenueSession = false;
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
      if ((Number(p && p.price) || 0) >= AUTOSAVE_PAYMENT_MIN_CR) this.requestAutosave('payment');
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
    // PRO-06: leaving to the main menu is the one route that used to save NOTHING. Every other
    // progression milestone autosaves, so a player who undocked, flew a minute, and quit lost
    // that minute — and the pause menu's own 'back to main menu' button is the most natural way
    // to stop playing. This listener runs BEFORE main.js flips state.mode to 'menu' (systems
    // register during init, main's handler is installed after), and it writes synchronously
    // through save(), so the bytes are durable before the screen changes.
    bus.on('game:exitToMenu', () => this.requestExitAutosave({ paced: true }));
    // PRO-06, second route: closing the tab or quitting the window is the same data loss by a
    // different door. main.js's beforeunload tears the runtime down and writes nothing, so a player
    // who alt-tabs out and closes the window loses the session exactly as quitting to the menu
    // used to. Same gates, same synchronous verified write — and the save is idempotent, so a
    // player who quit to the menu and THEN closed the tab does not pay for two.
    // Installed through a typeof guard: init() is also driven against partial host objects in
    // focused tests, and a convenience listener must never be what stops a save system booting.
    if (typeof this._installUnloadExitSave === 'function') this._installUnloadExitSave();
    // Warm the save worker once at init: Continue and autosave each pay a module fetch +
    // worker boot on the load path when a cold worker is created per request. One idle worker
    // kept hot removes the spawn from every later request; run-epoch sweeps retire it and the
    // checkout lazily rewarms. Guarded like the listener above: a convenience/test context that
    // mounts init without the system's methods must still boot (its saves spawn lazily instead).
    this._warmSaveWorker = typeof this._createSaveWorker === 'function' ? this._createSaveWorker() : null;
    // The worker's title facade reads the persisted index, so it never primes the owner
    // by calling listSlotsIndexCards. Validate the initial store once, after staging and
    // reconcile, so its first ordinary autosave also has a cache to patch.
    const indexOwner = this._sharedStoreMirrorGeneration;
    this._saveBootPrime = Promise.resolve(this._syncSharedPlayerStore()).then(async () => {
      // Boot copy-forward: prime the IndexedDB blob cache under receipt stamps —
      // current IndexedDB copies are read first from here on, stale/absent ones are
      // copied forward from legacy exactly once (receipt written last in the worker).
      if (typeof this._primeSaveBlobStore === 'function') await this._primeSaveBlobStore();
      if (typeof this._primePointerBodies === 'function') await this._primePointerBodies();
      if (this._sharedStoreMirrorGeneration === indexOwner
        && typeof this._scheduleSlotIndexValidation === 'function') {
        this._scheduleSlotIndexValidation(saveStoreSignature());
      }
    });
  }, 

  // Chunked variant of collectLocalSharedStoreKeys: the getItem materialization yields the task
  // queue between batches, so a write can interleave mid-collect. Generation-bracket the pass and
  // redo it on a tear; a write that lands on every pass falls back to the atomic sync collect.
  async _collectSharedStoreKeysChunked() {
    const yieldQueue = () => this._restoreFrameYield();
    for (let attempt = 0; attempt < 3; attempt++) {
      const genBefore = _saveStoreGeneration;
      const keys = await collectLocalSharedStoreKeysChunked(
        globalThis.localStorage, { yieldQueue },
      );
      if (_saveStoreGeneration === genBefore) return keys;
    }
    return collectLocalSharedStoreKeys();
  },

  // ── IndexedDB blob store (fh2-perf-save-write-off-main-store) ────────────────────────
  // ONE synchronous writer for every save-blob key (primaries, recovery copies, the
  // older-autosave generation): _setBlobKey stamps before writing; _removeBlobKey frees
  // the bytes before a best-effort stamp. Both mirror asynchronously to the save worker's
  // IndexedDB store. The stamp is what reads arbitrate with — an IndexedDB copy is
  // accepted only when its receipt stamp is not older than the legacy bytes' stamp, so
  // a crashed mirror can never resurrect superseded bytes and a deleted slot (stamp
  // bumped, both copies removed) stays deleted. Legacy bytes remain authoritative in
  // this piece; the mirror is fire-and-forget and its failure changes nothing. Keys
  // that are not save blobs (index, settings, side bags) pass through unstamped.

  _blobStoreRealmOk() {
    try {
      // The sim realm's save writes relay to the main realm, which owns the worker
      // store — mirroring from inside a dedicated worker would double-write it.
      if (typeof WorkerGlobalScope !== 'undefined' && typeof self !== 'undefined'
        && self instanceof WorkerGlobalScope) return false;
    } catch (_) { /* fall through to the Worker check */ }
    return typeof Worker === 'function';
  },

  _storeGenSnapshot() {
    let raw = null;
    try { raw = typeof localStorage !== 'undefined' ? localStorage.getItem(SAVE_STORE_GEN_KEY) : null; }
    catch (_) { /* an unreadable stamp map reads as generation zero */ }
    if (raw !== this._storeGenRaw) {
      this._storeGenRaw = raw;
      this._storeGenMap = parseSaveStoreGenMap(raw);
    }
    return this._storeGenMap || (this._storeGenMap = {});
  },

  _legacyStoreGen(key) {
    return legacyGenForKey(this._storeGenSnapshot(), key);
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

  _bumpBlobSlotEpoch(key) {
    const family = classifySaveBlobKey(key);
    if (family === 'older') this.bumpSlotEpoch(AUTOSAVE_SLOT);
    else if (family === 'primary') this.bumpSlotEpoch(key.slice(LS_PREFIX.length));
    else if (family === 'recovery') this.bumpSlotEpoch(key.slice(RECOVERY_PREFIX.length));
  },

  _setBlobKey(key, raw) {
    if (classifySaveBlobKey(key) === null) {
      localStorage.setItem(key, raw);
      return 0;
    }
    const previousStamp = localStorage.getItem(SAVE_STORE_GEN_KEY);
    const stamped = stampSaveBlobWrite(globalThis.localStorage, key);
    this._storeGenRaw = stamped.raw;
    this._storeGenMap = parseSaveStoreGenMap(stamped.raw);
    try { localStorage.setItem(key, raw); }
    catch (error) {
      try {
        if (previousStamp === null) localStorage.removeItem(SAVE_STORE_GEN_KEY);
        else localStorage.setItem(SAVE_STORE_GEN_KEY, previousStamp);
        this._storeGenRaw = previousStamp;
        this._storeGenMap = parseSaveStoreGenMap(previousStamp);
      } catch (restoreError) { console.error('[save] failed to restore generation stamp', restoreError); }
      throw error;
    }
    this._bumpBlobSlotEpoch(key);
    this._scheduleBlobMirror(key, raw, stamped.gen);
    return stamped.gen;
  },

  _removeBlobKey(key, batch = null) {
    if (classifySaveBlobKey(key) === null) {
      localStorage.removeItem(key);
      return 0;
    }
    localStorage.removeItem(key);
    this._bumpBlobSlotEpoch(key);
    let stamped = null;
    try { stamped = stampSaveBlobWrite(globalThis.localStorage, key); }
    catch (_) { /* deletion must still free space when the stamp cannot grow */ }
    if (stamped) {
      this._storeGenRaw = stamped.raw;
      this._storeGenMap = parseSaveStoreGenMap(stamped.raw);
    }
    this._dropBlobCache(key);
    if (batch) batch.push(key);
    else this._scheduleBlobDelete(key);
    return stamped?.gen ?? 0;
  },

  _dropBlobCache(key) {
    try { if (this._blobRawCache) this._blobRawCache.delete(key); } catch (_) { /* cache is best-effort */ }
  },

  _trackBlobMirror(promise) {
    const pending = this._blobMirrorPending || (this._blobMirrorPending = new Set());
    pending.add(promise);
    const cleanup = () => pending.delete(promise);
    promise.then(cleanup, cleanup);
    return promise;
  },

  _scheduleBlobMirror(key, raw, gen) {
    if (!this._blobStoreRealmOk() || typeof raw !== 'string') return null;
    const epoch = this._runEpoch, restore = this._restoreSequence;
    // Primary and backup advance the same slot epoch. Compare the individual
    // blob stamp so our own primary cannot invalidate its preceding backup.
    const current = () => epoch === this._runEpoch && restore === this._restoreSequence
      && this._legacyStoreGen(key) === gen;
    const pending = (async () => {
      try {
        const { buffer, gz } = await textToStoredBuffer(raw);
        if (!current()) return;
        const msg = await this._blobStoreRequest('store_put', { key, gen, buffer, gz }, { transfer: [buffer] });
        if (current() && msg?.type === 'stored' && msg.receipt?.key === key && msg.receipt.gen === gen) {
          const cache = this._blobRawCache || (this._blobRawCache = new Map());
          cache.set(key, { raw, gen: msg.receipt.gen });
        }
      } catch (_) { /* legacy bytes stay authoritative; the next boot copy-forward retries */ }
    })();
    return this._trackBlobMirror(pending);
  },

  _scheduleBlobDelete(key) {
    if (!this._blobStoreRealmOk()) return null;
    const pending = (async () => {
      try { await this._blobStoreRequest('store_delete', { key }); } catch (_) { /* stale copies lose the stamp check */ }
    })();
    return this._trackBlobMirror(pending);
  },

  _blobStoreRequest(type, payload, options = {}) {
    return new Promise((resolve) => {
      let started = false;
      try {
        started = this._requestSaveWorker(type, payload,
          (message) => resolve(message),
          () => resolve(null),
          { timeoutMs: 15000, transfer: options.transfer });
      } catch (_) {
        resolve(null);
        return;
      }
      if (!started) resolve(null);
    });
  },

  // Boot read path: ask the worker store for its receipts once, then per blob key
  // accept the IndexedDB copy only when its stamp is not older than the legacy
  // bytes' stamp; otherwise fall back to legacy and copy forward (the worker
  // writes the receipt last, after verify-after-write). Verified store-only
  // bodies stay in memory. A newer deletion stamp always wins.
  _primeSaveBlobStore() {
    if (this._blobPrimePromise) return this._blobPrimePromise;
    const run = (async () => {
      try { await this._primeSaveBlobStoreOnce(); }
      catch (_) { /* boot never waits on the blob store */ }
    })();
    this._blobPrimePromise = run;
    return run;
  },

  async _primeSaveBlobStoreOnce() {
    if (!this._blobStoreRealmOk() || typeof localStorage === 'undefined') return;
    const epoch = this._runEpoch, restore = this._restoreSequence;
    const current = () => this._runEpoch === epoch && this._restoreSequence === restore;
    const listMsg = await this._blobStoreRequest('store_list', {});
    if (!current() || !listMsg || listMsg.type !== 'blob_list' || !Array.isArray(listMsg.receipts)) return;
    const receipts = new Map();
    for (const receipt of listMsg.receipts) {
      if (receipt && classifySaveBlobKey(receipt.key) !== null && Number.isSafeInteger(receipt.gen)) {
        receipts.set(receipt.key, receipt);
      }
    }
    const legacyKeys = [];
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (key && classifySaveBlobKey(key) !== null) legacyKeys.push(key);
      }
    } catch (_) { /* enumeration unavailable — receipts alone still prime */ }
    const cache = this._blobRawCache || (this._blobRawCache = new Map());
    const keys = new Set([...legacyKeys, ...receipts.keys()]);
    for (const key of keys) {
      if (!current()) return;
      const legacyGen = this._legacyStoreGen(key);
      const receipt = receipts.get(key) || null;
      let legacyRaw = null;
      try { legacyRaw = localStorage.getItem(key); } catch (_) { /* treated as absent */ }
      if (receipt && receiptIsCurrent(receipt, legacyGen)) {
        const got = await this._blobStoreRequest('store_get', { key });
        let raw = null;
        if (got && got.ok && got.buffer && receiptIsCurrent(got.receipt, legacyGen)) {
          try { raw = await storedBufferToText(got.buffer, got.gz); } catch (_) { /* fall through to legacy */ }
        }
        if (!current() || this._legacyStoreGen(key) !== legacyGen || localStorage.getItem(key) !== legacyRaw) continue;
        if (typeof raw === 'string') {
          if (legacyRaw == null) {
            // A verified store-only body is readable without rewriting it to
            // synchronous storage. Its generation still loses to a tombstone.
            cache.set(key, { raw, gen: receipt.gen });
            continue;
          }
          if (raw === legacyRaw) {
            cache.set(key, { raw, gen: receipt.gen });
            continue;
          }
          // Same stamp, diverged bytes (a writer that bypassed the stamp):
          // legacy wins; the copy-forward below repairs the store copy.
        }
      } else if (receipt && legacyRaw == null) {
        // The legacy tombstone generation is newer than the stored copy — a
        // delete whose store cleanup never landed. Never resurrect it.
        this._scheduleBlobDelete(key);
        continue;
      }
      if (typeof legacyRaw !== 'string') continue;
      // Legacy fallback, once at boot: copy forward under the legacy stamp. The
      // worker verifies the stored bytes and writes the receipt last.
      let prepared = null;
      try { prepared = await textToStoredBuffer(legacyRaw); } catch (_) { /* prime is best-effort */ }
      if (!prepared || !current() || this._legacyStoreGen(key) !== legacyGen) continue;
      const msg = await this._blobStoreRequest('store_put',
        { key, gen: legacyGen, buffer: prepared.buffer, gz: prepared.gz }, { transfer: [prepared.buffer] });
      if (current() && this._legacyStoreGen(key) === legacyGen && msg?.type === 'stored'
        && msg.receipt?.key === key && msg.receipt.gen === legacyGen) {
        cache.set(key, { raw: legacyRaw, gen: msg.receipt.gen });
      }
    }
  },

  // Pointer records name the only committed generation. Resolve them before slot
  // selection, and keep the body in memory rather than copying it to localStorage.
  async _primePointerBodies() {
    if (typeof localStorage === 'undefined') return;
    const epoch = this._runEpoch, restore = this._restoreSequence;
    const current = () => this._runEpoch === epoch && this._restoreSequence === restore;
    const bodies = new Map();
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (!key || !key.startsWith(SAVE_POINTER_PREFIX)) continue;
        try {
          const record = localStorage.getItem(key);
          const pointer = parsePointer(record);
          if (!pointer || key !== SAVE_POINTER_PREFIX + pointer.slot) continue;
          const owner = this._writeOwner(pointer.slot);
          const history = pointer.slot === AUTOSAVE_SLOT ? autosavePointers(record) : [pointer];
          const keys = [LS_PREFIX + pointer.slot, RECOVERY_PREFIX + pointer.slot, OLDER_AUTOSAVE_KEY];
          for (let n = 0; n < history.length; n++) {
            const entry = history[n];
            const existing = this._pointerBodies?.get(keys[n]);
            if (existing?.record === record) { bodies.set(keys[n], existing); continue; }
            const result = await this._blobStoreRequest('loadByPointer', entry);
            if (!current()) return;
            if (localStorage.getItem(key) !== record || !this._writeOwnerCurrent(owner)) break;
            if (!result?.ok || !(result.buffer instanceof ArrayBuffer)
              || result.buffer.byteLength !== entry.bytes) continue;
            const bytes = new Uint8Array(result.buffer);
            const raw = await storedBufferToText(result.buffer, bytes[0] === 0x1f && bytes[1] === 0x8b);
            if (localStorage.getItem(key) === record && this._writeOwnerCurrent(owner)) {
              bodies.set(keys[n], { record, raw, pointerKey: key });
            }
          }
        } catch (_) { /* a bad body must not hide other slots */ }
      }
    } catch (_) { /* missing or invalid bodies fall back to legacy */ }
    if (!current()) return;
    this._pointerBodies = bodies;
    this._slotIndexCache = null;
    this._sharedStoreCollectCache = null;
    this._slotIndexValidationSig = null;
  },

  // The read every boot/load/card lane shares: the IndexedDB-primed copy when its
  // stamp is still current, else the legacy bytes. Writer-internal compares and
  // read-backs keep their direct localStorage reads — they verify the exact bytes
  // a transaction just landed, stamp or no stamp.
  _rawForBlobKey(key) {
    if (typeof localStorage === 'undefined') return null;
    if (classifySaveBlobKey(key) === null) return localStorage.getItem(key);
    const pointerBody = this._pointerBodies?.get(key);
    if (pointerBody && localStorage.getItem(pointerBody.pointerKey || SAVE_POINTER_PREFIX + key.slice(LS_PREFIX.length)) === pointerBody.record) return pointerBody.raw;
    const cached = this._blobRawCache ? this._blobRawCache.get(key) : null;
    if (cached && cached.gen >= this._legacyStoreGen(key)) return cached.raw;
    return localStorage.getItem(key);
  },

  // Lane snapshot restores write storage outside the one writer; re-stamp every
  // blob key they touched from the bytes actually on disk afterwards, so the
  // store arbitration stays honest about what legacy now holds.
  _restampBlobKeysAfterExternalRestore(snapshot) {
    try {
      if (!snapshot || typeof snapshot !== 'object' || typeof localStorage === 'undefined') return;
      for (const key of Object.keys(snapshot)) {
        if (classifySaveBlobKey(key) === null) continue;
        this._dropBlobCache(key);
        this._bumpBlobSlotEpoch(key);
        let raw = null;
        try { raw = localStorage.getItem(key); } catch (_) { /* treated as absent */ }
        const stamped = stampSaveBlobWrite(globalThis.localStorage, key);
        this._storeGenRaw = stamped.raw;
        this._storeGenMap = parseSaveStoreGenMap(stamped.raw);
        if (typeof raw === 'string') this._scheduleBlobMirror(key, raw, stamped.gen);
        else this._scheduleBlobDelete(key);
      }
    } catch (_) { /* lane rollback bookkeeping is best-effort */ }
  },

  isSharedStoreSyncPending() {
    return this._sharedStoreReady === false;
  },

  // INF-092: truthful mirror health for the status path. Local keys are written synchronously
  // at every save boundary, so this device is always the durable store; the shared mirror is
  // best-effort and reported as such.
  isSharedStoreMirrorHealthy() {
    return this._sharedStoreMirrorHealthy !== false;
  },

  // Shared-store readiness is a transient presentation fact. Keep it on state.save so worker
  // facades can answer synchronously while the authoritative save system remains in the worker.
  // Use exact booleans here; an incomplete host must never look settled or healthy by accident.
  _publishSharedStoreStatus() {
    if (!this.state || !this.state.save || typeof this.state.save !== 'object') return;
    this.state.save.sharedStoreStatus = {
      syncPending: this._sharedStoreReady !== true,
      mirrorHealthy: this._sharedStoreMirrorHealthy === true,
    };
  },

  _emitSharedStoreSynced({ ok, mirrorConfigured, error = null }) {
    if (!this.bus || typeof this.bus.emit !== 'function') return;
    this.bus.emit('save:store-synced', Object.assign({ ok, durableStore: 'local' },
      mirrorConfigured ? { mirror: 'shared', storeCapability: sharedPlayerStoreCapability() } : { mirror: 'none' },
      error ? { error } : null));
  },

  async _reconcileWithRemote(remote, { localPromise = null, afterApply = null, skipPush = false } = {}) {
    const unavailable = this._sharedStoreUnavailableKeys instanceof Map
      ? this._sharedStoreUnavailableKeys
      : (this._sharedStoreUnavailableKeys = new Map());
    const localPack = localPromise
      ? await localPromise
      : { keys: await this._collectSharedStoreKeysChunked(), gen: _saveStoreGeneration };
    const local = localPack.keys;
    const genAtCollect = localPack.gen;
    // A local write landing inside the fetch/collect await is invisible to `local` — re-collect
    // or the apply clobbers it and the delta push ships the stale value.
    const localNow = genAtCollect === _saveStoreGeneration
      ? local : await this._collectSharedStoreKeysChunked();
    const fallbackValues = {};
    const fallbackDeletes = [];
    for (const [key, value] of unavailable) {
      if (!isSharedPlayerStoreKey(key)) continue;
      if (value === null) fallbackDeletes.push(key);
      else if (typeof value === 'string') fallbackValues[key] = value;
    }
    const localWithFallback = mergeSharedStoreKeys(localNow, fallbackValues);
    for (const key of fallbackDeletes) delete localWithFallback[key];
    let merged = mergeSharedStoreKeys(localWithFallback, remote || {});
    const genAtApply = _saveStoreGeneration;
    let appliedWrites = false;
    // The apply's own setItem/removeItem calls ride the wrapped store and would bump the
    // generation — silence them behind this facade so a bump inside the window can only
    // come from a foreign write, which then voids the cache stamp below instead of being
    // claimed by it.
    const silencedStore = {
      get length() { return globalThis.localStorage.length; },
      key: (index) => globalThis.localStorage.key(index),
      getItem: (key) => globalThis.localStorage.getItem(key),
      setItem: (key, value) => {
        beginSaveStoreApply();
        try {
          this._setBlobKey(key, value);
          appliedWrites = true;
          this._slotIndexCache = null;
          if (isSharedPlayerStoreKey(key)) unavailable.delete(key);
        } catch (err) {
          if (isSharedPlayerStoreKey(key)) unavailable.set(key, value);
          throw err;
        } finally { endSaveStoreApply(); }
      },
      removeItem: (key) => {
        beginSaveStoreApply();
        try {
          this._removeBlobKey(key);
          appliedWrites = true;
          this._slotIndexCache = null;
          if (isSharedPlayerStoreKey(key)) unavailable.delete(key);
        } catch (err) {
          if (isSharedPlayerStoreKey(key)) unavailable.set(key, null);
          throw err;
        } finally { endSaveStoreApply(); }
      },
    };
    let foreignWriteDuringApply;
    try {
      await applySharedStoreKeysChunked(merged, silencedStore, {
        yieldQueue: () => this._restoreFrameYield(),
        baseKeys: localNow,
      });
    } finally {
      foreignWriteDuringApply = _saveStoreGeneration !== genAtApply;
      if (appliedWrites) invalidateSaveStoreSignature();
    }
    // A remote save is durable even when this browser's localStorage quota cannot hold its
    // large primary. Keep only validated shared-store values that failed local application.
    for (const [key, value] of unavailable) {
      if (!isSharedPlayerStoreKey(key)) { unavailable.delete(key); continue; }
      if (Object.hasOwn(merged, key) && typeof merged[key] === 'string') {
        unavailable.set(key, merged[key]);
        try {
          if (globalThis.localStorage.getItem(key) === merged[key]) unavailable.delete(key);
        } catch (_) { /* retain the merged durable value for the worker reader */ }
      } else {
        try {
          if (globalThis.localStorage.getItem(key) != null) unavailable.set(key, null);
          else unavailable.delete(key);
        } catch (_) { unavailable.set(key, null); }
      }
    }
    // Hand the materialized merged map to the slot signature so the first menu scan doesn't
    // getItem the same megabytes a second time. Only stamp when no foreign write landed inside
    // the apply's yield windows, since merged predates such a write.
    if (!foreignWriteDuringApply) {
      this._sharedStoreCollectCache = {
        gen: _saveStoreGeneration,
        raws: new Map(Object.entries(merged)),
      };
    }
    if (afterApply) await afterApply({ merged, local: localNow });
    let pushed = true;
    if (!skipPush && (remote != null || Object.keys(local).length > 0)) {
      if (_saveStoreGeneration !== genAtApply) {
        merged = mergeSharedStoreKeys(await this._collectSharedStoreKeysChunked(), remote || {});
      }
      // Only ship what the merge actually changed — an already-mirrored store keeps the
      // large envelope PUT off the boot path entirely.
      let delta = null;
      for (const [key, value] of Object.entries(merged)) {
        if ((remote || {})[key] !== value) (delta || (delta = {}))[key] = value;
      }
      // Yield before the push — its JSON.stringify is an unsliced O(store-bytes) leg.
      if (delta != null) {
        const genBeforePush = _saveStoreGeneration;
        await this._restoreFrameYield();
        if (_saveStoreGeneration !== genBeforePush) {
          merged = mergeSharedStoreKeys(await this._collectSharedStoreKeysChunked(), remote || {});
          delta = null;
          for (const [key, value] of Object.entries(merged)) {
            if ((remote || {})[key] !== value) (delta || (delta = {}))[key] = value;
          }
        }
      }
      pushed = delta == null ? true : await pushSharedPlayerStore(delta, {
        timeoutMs: SHARED_STORE_TIMEOUT_MS,
      });
    }
    return { pushed, merged, local: localNow };
  },

  _runSharedStoreLateRetry() {
    if (this._sharedStoreLateRetry) return this._sharedStoreLateRetryPromise || null;
    this._sharedStoreLateRetry = true;
    if (!sharedPlayerStoreAvailable()) return null;
    this._sharedStoreLateRetryPromise = (async () => {
      try {
        const result = await fetchSharedPlayerStore({ timeoutMs: SHARED_STORE_TIMEOUT_MS });
        if (result.status !== 'ok') {
          this._sharedStoreMirrorHealthy = false;
          this._publishSharedStoreStatus();
          return false;
        }
        const reconciled = await this._reconcileWithRemote(result.keys, {
          afterApply: async () => {
            this._sharedStoreMirrorHealthy = true;
            this._publishSharedStoreStatus();
            this._emitSharedStoreSynced({ ok: true, mirrorConfigured: true });
            // The apply above invalidated the index cache under a fresh store
            // generation; validate that generation so the title's cards are
            // republished for the saves this retry just brought in (the boot
            // validation ran against the pre-retry, possibly empty store).
            if (typeof this._scheduleSlotIndexValidation === 'function') {
              this._scheduleSlotIndexValidation(saveStoreSignature());
            }
          },
        });
        if (!reconciled.pushed) {
          this._sharedStoreMirrorHealthy = false;
          this._publishSharedStoreStatus();
          this._emitSharedStoreSynced({ ok: false, mirrorConfigured: true, error: 'mirror_unreachable' });
          return false;
        }
        return true;
      } catch {
        this._sharedStoreMirrorHealthy = false;
        this._publishSharedStoreStatus();
        return false;
      }
    })();
    return this._sharedStoreLateRetryPromise;
  },

  async _syncSharedPlayerStore() {
    if (this._sharedStoreReady) return;
    installSaveStoreWriteTracking();
    const mirrorConfigured = sharedPlayerStoreAvailable();
    const remotePromise = mirrorConfigured
      ? fetchSharedPlayerStore({ timeoutMs: SHARED_STORE_BOOT_FETCH_MS })
      : Promise.resolve({ keys: null, status: 'absent' });
    // The local collect+string materialization is synchronous main-thread work; overlapping
    // it with the fetch wait removes it from the pin duration Continue observes.
    await this._restoreFrameYield();
    const localPromise = (async () => {
      const keys = await this._collectSharedStoreKeysChunked();
      return { keys, gen: _saveStoreGeneration };
    })();
    let earlyEmitted = false;
    try {
      const remoteResult = await remotePromise;
      const remote = remoteResult && remoteResult.status === 'ok' ? remoteResult.keys : null;
      const reconciled = await this._reconcileWithRemote(remote, {
        localPromise,
        skipPush: !mirrorConfigured || remoteResult.status === 'timeout',
        afterApply: async () => {
          this._sharedStoreReady = true;
          this._sharedStoreMirrorHealthy = !mirrorConfigured
            || (remoteResult.status !== 'timeout' && remoteResult.status !== 'error');
          this._publishSharedStoreStatus();
          const error = remoteResult.status === 'timeout' ? 'mirror_slow'
            : remoteResult.status === 'error' ? 'mirror_unreachable' : null;
          this._emitSharedStoreSynced({
            ok: remoteResult.status !== 'error',
            mirrorConfigured,
            error,
          });
          earlyEmitted = true;
          if (remoteResult.status === 'timeout') this._runSharedStoreLateRetry();
        },
      });
      if (!reconciled.pushed) {
        this._sharedStoreMirrorHealthy = false;
        this._publishSharedStoreStatus();
        this._emitSharedStoreSynced({ ok: false, mirrorConfigured, error: 'mirror_unreachable' });
      } else if (mirrorConfigured && remoteResult.status === 'ok') {
        this._sharedStoreMirrorHealthy = true;
        this._publishSharedStoreStatus();
      }
    } catch (err) {
      this._sharedStoreMirrorHealthy = false;
      if (!earlyEmitted) {
        this._sharedStoreReady = true;
        this._publishSharedStoreStatus();
        this._emitSharedStoreSynced({
          ok: false,
          mirrorConfigured,
          error: (err && err.message) || 'sync_failed',
        });
      } else {
        this._publishSharedStoreStatus();
        this._emitSharedStoreSynced({ ok: false, mirrorConfigured, error: 'mirror_unreachable' });
      }
    } finally {
      // Ready is normally flipped immediately after the local apply above. This is only the
      // exception-path guarantee; it must never wait for the mirror PUT.
      if (this._sharedStoreReady !== true) {
        this._sharedStoreReady = true;
        this._sharedStoreMirrorHealthy = !mirrorConfigured;
        this._publishSharedStoreStatus();
        if (!earlyEmitted) this._emitSharedStoreSynced({ ok: true, mirrorConfigured });
      }
    }
  },

  _queueSharedStoreMirror(patch = null, expectedPrimary = null) {
    if (!sharedPlayerStoreAvailable() || sharedPlayerStoreCapability().status === 'absent') return Promise.resolve(true);
    if (!patch || typeof patch !== 'object') {
      // No delta supplied: the whole-corpus collect is megabyte-scale sync work, so it runs
      // through the chunked generation-bracketed walk off this call and re-queues the
      // materialized map when it resolves — identical end state, none of it in this task.
      // Every in-tree writer (save/delete/evict) carries its own delta; this arm only fires
      // for a writer the patch contract does not cover yet.
      if (!this._sharedStoreCollectQueued) {
        this._sharedStoreCollectQueued = true;
        const generation = this._sharedStoreMirrorGeneration;
        this._sharedStoreCollectPromise = Promise.resolve()
          .then(() => this._collectSharedStoreKeysChunked())
          .then((keys) => {
            if (generation !== this._sharedStoreMirrorGeneration) return false;
            this._sharedStoreCollectQueued = false;
            if (!keys) return false;
            // A writer delta that landed between the collect's generation check and
            // this merge is fresher than the collect's row for that key — keep it
            // dominant; the collect only fills keys the delta doesn't cover.
            const pending = this._sharedStorePatch;
            return this._queueSharedStoreMirror(pending
              ? Object.fromEntries(Object.entries(keys).filter(([k]) => !Object.hasOwn(pending, k)))
              : keys);
          })
          .catch(() => {
            if (generation === this._sharedStoreMirrorGeneration) this._sharedStoreCollectQueued = false;
            return false;
          });
      }
      return this._sharedStoreCollectPromise;
    }
    const metadata = { profileOnly: false };
    const completion = new Promise((resolve) => {
      (this._sharedStoreMirrorWaiters ||= []).push({ resolve, metadata });
    });
    (this._sharedStoreMirrorMetadata ||= new WeakMap()).set(completion, metadata);
    (this._sharedStoreMirrorPending ||= new Set()).add(completion);
    completion.then(() => this._sharedStoreMirrorPending.delete(completion));
    this._sharedStorePatch = this._sharedStorePatch || {};
    if (this._sharedStoreExpectedPrimary) {
      for (const key of Object.keys(patch)) delete this._sharedStoreExpectedPrimary[key];
    }
    if (expectedPrimary) Object.assign(this._sharedStoreExpectedPrimary ||= {}, expectedPrimary);
    Object.assign(this._sharedStorePatch, patch);
    if (this._sharedStoreFlushTimer != null) return completion;
    const flush = () => {
      this._sharedStoreFlushTimer = null;
      const keys = this._sharedStorePatch;
      this._sharedStorePatch = null;
      const expectedPrimary = this._sharedStoreExpectedPrimary;
      this._sharedStoreExpectedPrimary = null;
      const waiters = this._sharedStoreMirrorWaiters || [];
      this._sharedStoreMirrorWaiters = [];
      if (!keys) { for (const waiter of waiters) waiter.resolve(false); return; }
      const batchKeys = Object.keys(keys);
      const profileOnly = batchKeys.length === 1 && batchKeys[0] === PROFILE_SETTINGS_KEY;
      for (const waiter of waiters) waiter.metadata.profileOnly = profileOnly;
      const ownerState = this.state;
      const ownerEpoch = this._runEpoch;
      const ownerRestore = this._restoreSequence;
      const ownerGeneration = this._sharedStoreMirrorGeneration;
      const ownerCurrent = () => this.state === ownerState && this._runEpoch === ownerEpoch
        && this._restoreSequence === ownerRestore && this._sharedStoreMirrorGeneration === ownerGeneration;
      // INF-092: a missed mirror write flips health (no toast per save — the flag is the
      // status); a later landed write clears it with one recovery notice. Neither arm
      // duplicates a save nor touches transitions.
      // Profile generations must remain ordered while retaining page-outliving
      // keepalive when the payload fits the browser's limit.
      const profileRaw = typeof keys[PROFILE_SETTINGS_KEY] === 'string' ? keys[PROFILE_SETTINGS_KEY] : null;
      // A third envelope must not make an otherwise valid primary-and-rollback PUT exceed
      // the store's request limit or keep the primary waiting for an optional history write.
      const historyPatch = typeof keys[OLDER_AUTOSAVE_KEY] === 'string' ? { [OLDER_AUTOSAVE_KEY]: keys[OLDER_AUTOSAVE_KEY] } : null;
      if (historyPatch) delete keys[OLDER_AUTOSAVE_KEY];
      const storeWrite = pushSharedPlayerStore(keys, { keepalive: true, serialize: profileRaw !== null, expectedPrimary });
      if (historyPatch) pushSharedPlayerStore(historyPatch, { serialize: true }).catch(() => {});
      const work = storeWrite.then((landed) => {
        if (!ownerCurrent()) return landed || sharedPlayerStoreCapability().status === 'absent';
        if (!landed && sharedPlayerStoreCapability().status === 'absent'
          && profileRaw !== null && this._currentDirtyProfile() === profileRaw) this._profileMirrorDirty = null;
        if (landed) {
          if (profileRaw !== null && this._currentDirtyProfile() === profileRaw) this._profileMirrorDirty = null;
          const wasUnhealthy = this._sharedStoreMirrorHealthy === false;
          this._sharedStoreMirrorHealthy = this._profileMirrorDirty == null;
          this._publishSharedStoreStatus();
          if (wasUnhealthy && this._sharedStoreMirrorHealthy) {
            if (this.bus && typeof this.bus.emit === 'function') {
              this.bus.emit('save:store-synced', { ok: true, mirror: 'shared', durableStore: 'local', mirrorRecovered: true,
                storeCapability: sharedPlayerStoreCapability() });
            }
          }
        } else {
          this._sharedStoreMirrorHealthy = false;
          this._publishSharedStoreStatus();
        }
        return landed || sharedPlayerStoreCapability().status === 'absent';
      }, () => {
        if (ownerCurrent()) {
          this._sharedStoreMirrorHealthy = false;
          this._publishSharedStoreStatus();
        }
        return false;
      });
      work.then((ok) => {
        for (const waiter of waiters) waiter.resolve(ok);
      });
    };
    if (typeof setTimeout === 'function') this._sharedStoreFlushTimer = setTimeout(flush, 0);
    else flush();
    return completion;
  },

  async drainSharedStoreWrites() {
    const state = this.state, epoch = this._runEpoch, restore = this._restoreSequence;
    const generation = this._sharedStoreMirrorGeneration;
    const current = () => this.state === state && this._runEpoch === epoch
      && this._restoreSequence === restore && this._sharedStoreMirrorGeneration === generation;
    const pending = [...(this._sharedStoreMirrorPending || [])];
    if (this._sharedStoreCollectQueued && this._sharedStoreCollectPromise) pending.push(this._sharedStoreCollectPromise);
    const results = await Promise.all(pending);
    if (!current()) return { ok: false, reason: 'superseded', pending: pending.length };
    const localOnly = !sharedPlayerStoreAvailable() || sharedPlayerStoreCapability().status === 'absent';
    const profile = this._currentDirtyProfile();
    let profileRecovered = false;
    if (!localOnly && profile != null) {
      profileRecovered = await this._queueSharedStoreMirror({ [PROFILE_SETTINGS_KEY]: profile });
    }
    if (!current()) return { ok: false, reason: 'superseded', pending: pending.length };
    const failedUncovered = results.some((ok, index) => !ok
      && !(profileRecovered && this._sharedStoreMirrorMetadata?.get(pending[index])?.profileOnly === true));
    return { ok: !failedUncovered && (profile == null || localOnly || profileRecovered)
      && (localOnly || (this._sharedStoreMirrorHealthy !== false
      && this._profileMirrorDirty == null)), pending: pending.length };
  },

  _currentDirtyProfile() {
    if (this._profileMirrorDirty == null) return null;
    try {
      if (typeof localStorage !== 'undefined') this._profileMirrorDirty = localStorage.getItem(PROFILE_SETTINGS_KEY);
    } catch { /* retain the last known local bytes */ }
    return this._profileMirrorDirty;
  },

  async prepareForQuit() {
    const activePaced = this._activePacedSave?.promise;
    if (activePaced && !(await activePaced)) return { ok: false, reason: 'pending-save-failed' };
    const state = this.state;
    const eligible = state && (state.mode === 'flight' || state.mode === 'paused') && !this._campaignAutosaveSuppressed()
      && !this._restoring && !this._playerDead
      && state.jump?.state !== 'CHARGING' && state.jump?.state !== 'JUMPING';
    if (eligible && !(await this.requestExitAutosave({ paced: true }))) return { ok: false, reason: 'exit-save-failed' };
    const result = await this.drainSharedStoreWrites();
    if (result.ok) this._suppressUnloadExitSave = true;
    return result;
  },

  cancelPreparedQuit() { this._suppressUnloadExitSave = false; },

  quarantineAuthority() {
    this._suppressUnloadExitSave = true;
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
   * any kind. The paced capture writes the same autosave slot with the same recovery rotation,
   * read-back verify and index update as every other autosave, and in the worker lane its
   * storage ops ride the next reply onto main's localStorage — so the bytes are already durable
   * when `pagehide` arrives, which is the only write that can complete while a page unloads.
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

  _captureSaveSnapshotBoundary() {
    // The journal peek is deliberately non-destructive. A successful write acknowledges this exact
    // boundary; a serializer/storage failure leaves the facts queued for a later save.
    const boundary = captureSaveSnapshotBoundary(this._dirtyJournal, this.state);
    this._lastSaveSnapshotBoundary = boundary;
    return boundary;
  },

  _acknowledgeSaveSnapshotBoundary(boundary) {
    if (!boundary || this._lastSaveSnapshotBoundary !== boundary) return 0;
    const acknowledged = acknowledgeSaveSnapshotBoundary(this._dirtyJournal, boundary);
    this._lastSaveSnapshotBoundary = null;
    return acknowledged;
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

  /**
   * The chunked/worker capture lane: [key, reader] rows over the one section table (sectionTable.js),
   * in table order. Sections nested into a host (breakwaterSpur, counterweightCircuit inside world)
   * fold into the host's reader so the bytes match the synchronous lane.
   */
  _saveCapturePlan() {
    const state = this.state;
    const links = worldCaptureLinks();
    return saveSectionTable('slot', this).map((section) => {
      const nested = nestedSaveSections(section.key, this);
      if (!nested.length) return [section.key, () => captureSaveSection(section, this, state, links)];
      return [section.key, () => {
        const value = captureSaveSection(section, this, state, links);
        for (const child of nested) foldNestedSection(this, state, value, child);
        return value;
      }];
    });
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

  serializeData() {
    const it = this._serializeDataSteps();
    let r;
    while (!(r = it.next()).done) { /* section boundaries are synchronous in this lane */ }
    return r.value;
  },

  *_serializeDataSteps() {
    const state = this.state;
    const data = {};
    const links = worldCaptureLinks();
    // One loop over the section table. Each section yields its own phase label(s) once captured;
    // sections with no label ride in the same turn as the one before (the physical capture must
    // stay in one turn: it shares live entity references, attachment ids and solver handles).
    for (const section of saveSectionTable('slot', this)) {
      data[section.key] = captureSaveSection(section, this, state, links);
      if (section.phase) {
        if (typeof section.phase === 'string') yield section.phase;
        else yield* section.phase;
      }
    }
    // Sections nested inside a host bag land last, in registration order.
    for (const child of nestedSaveSections(null, this)) {
      foldNestedSection(this, state, data[child.after], child);
      if (child.phase) yield* [].concat(child.phase);
    }
    if (typeof __SPACEFACE_DEV__ !== 'undefined' && __SPACEFACE_DEV__) {
      assertSaveCaptureDetached(state, data);
    }
    return data;
  },

  // True while the sim sits frozen at a tick boundary — the pause menu, dock, or any
  // screenStack surface all skip full-tick systems (only input/save/stationServices
  // keepalives run). The chunked snapshot walk is only coherent across its yields while
  // this holds; between sections it is re-checked and an unfrozen capture retakes atomically.
  _frozenTickBoundary() {
    const state = this.state;
    return !!(state && (state.mode === 'paused' || shouldSkipFullTickSystems(state)));
  },

  // The frozen-sim Load capture (pause menu, dock, any stacked screen) runs while the sim
  // is frozen: the same section generator driven on the restore lane’s deadline gate splits
  // the multi-MB serialize into paint-seamed chunks without changing a single byte of the
  // snapshot. It only stays coherent while the freeze holds — every yield re-checks.
  async _serializeDataFrozenAsync(frozenBoundary) {
    // The board pauses flight but still processes drill input. Read the wallet,
    // hold, rock and fuse on the same turn, then pace encoding and storage as usual.
    if (this.state.drill?.active) return this.serializeData();
    // An explicit boundary predicate extends the freeze contract past the pause/dock
    // surfaces — a deferred capture inside an open restore session relies on its
    // scale-0 + _restoring gates instead of _frozenTickBoundary().
    const staysFrozen = typeof frozenBoundary === 'function'
      ? frozenBoundary
      : () => this._frozenTickBoundary();
    const state = this.state;
    const simTime = state.simTime;
    const entities = state.entities;
    const sector = state.world?.currentSectorId;
    const it = this._serializeDataSteps();
    let lastYieldAt = nowMs();
    let r;
    for (;;) {
      r = it.next();
      if (r.done) break;
      if (nowMs() - lastYieldAt >= RESTORE_YIELD_SLICE_MS) {
        await this._restoreFrameYield();
        lastYieldAt = nowMs();
        // Flight may resume, advance and freeze again during one hop. Retake in
        // one turn if the original world or simulation commit is no longer current.
        if (!staysFrozen() || this.state !== state || state.simTime !== simTime
            || state.entities !== entities || state.world?.currentSectorId !== sector) {
          return this.serializeData();
        }
      }
    }
    return r.value;
  },

  /**
   * Serialize lab-covered + core RNG continuation streams.
   * Uncovered system streams remain omitted (honest: full multi-stream identity is not claimed).
   */
  _serializeEntropy() {
    const state = this.state;
    let core = null;
    if (state && state.rng && typeof state.rng.getState === 'function') {
      core = state.rng.getState();
    } else if (state && state.meta) {
      core = {
        seed0: (state.meta.seed >>> 0) || 1,
        state: null,
        draws: state.meta.rngDraws | 0,
      };
    }
    const weapons = state && state.weaponsEntropy
      ? {
        seed0: state.weaponsEntropy.seed0 >>> 0,
        draws: state.weaponsEntropy.draws | 0,
        stream: 'weapons',
      }
      : null;
    const trafficRngSeed = state && state.traffic && Number.isFinite(state.traffic.rngSeed)
      ? (state.traffic.rngSeed >>> 0)
      : null;
    return {
      schema: 'spaceface.entropyContinuation.v1',
      covered: ['core.seed+state+draws', 'weapons.seed0+draws', 'traffic.rngSeed'],
      uncovered: [
        'automation.meta.rngSeed',
        'claims.meta.rngSeed',
        'sectorSim.meta.rngSeed',
        'interventionMeta.rngSeed',
        'other-system-private-streams',
      ],
      core,
      weapons,
      trafficRngSeed,
    };
  },

  /** Assemble the full versioned envelope around a serialized data payload. */
  serialize(slot, encoding = null) {
    const state = this.state;
    const data = this.serializeData();
    const json = safeStringify(data);
    if (encoding) encoding.dataJson = json;
    return {
      fmt: FMT,
      version: CURRENT_VERSION,
      savedAt: new Date().toISOString(),
      playtimeS: Math.floor(state.meta.playtimeS || 0),
      slot: slot || state.save.currentSlot || 'quick',
      // The snapshot omits state.run. Keep a captured first wave identifiable
      // even if a delayed write reaches the slot after the run has ended.
      ...(state.run?.kind === 'survival' && state.run.phase !== 'inactive' ? { mode: 'swarm' } : {}),
      summary: buildSlotSummary({ data, state, playtimeS: state.meta.playtimeS }),
      checksum: fnv1a(json),
      data,
    };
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

  /**
   * H9: restore RNG continuation from envelope entropy block.
   * Covered streams: core mulberry state, weapons seed0+draws, traffic.rngSeed.
   * Uncovered streams are intentionally not restored (documented in entropy.uncovered).
   */
  _restoreEntropy(entropy) {
    const state = this.state;
    if (!state) return;
    const seed0 = (state.meta && state.meta.seed >>> 0) || 1;
    if (entropy && entropy.core) {
      state.rng = mulberry32FromContinuation({
        seed0: Number.isFinite(entropy.core.seed0) ? entropy.core.seed0 : seed0,
        state: entropy.core.state,
        draws: entropy.core.draws,
      });
      if (state.meta) {
        const st = typeof state.rng.getState === 'function' ? state.rng.getState() : null;
        state.meta.rngDraws = st ? (st.draws | 0) : (entropy.core.draws | 0);
      }
    } else {
      // Pre-H9 saves: reseed from initial seed only (continuation not guaranteed).
      state.rng = mulberry32(seed0);
      if (state.meta) state.meta.rngDraws = 0;
    }

    if (entropy && entropy.weapons) {
      state.weaponsEntropy = {
        seed0: entropy.weapons.seed0 >>> 0,
        draws: entropy.weapons.draws | 0,
        stream: 'weapons',
      };
    }
    if (entropy && Number.isFinite(entropy.trafficRngSeed) && state.traffic) {
      state.traffic.rngSeed = entropy.trafficRngSeed >>> 0;
    }

    // Rebind weapons system private stream from restored entropy (init ran before load).
    const weaponsSys = this.registry && this.registry.get && this.registry.get('weapons');
    if (weaponsSys && typeof weaponsSys.restoreEntropyFromState === 'function') {
      weaponsSys.restoreEntropyFromState();
    }
  },

  // player meta record (core/ships/economy fields) — credits/cargo/combat config live here (§3.5).
  // Cargo gets its own key (§4.5), so it is dropped from the player blob to avoid duplication.
  _serializePlayer(capturedCollections = null) {
    const player = serializePlayerRecord(this.state, capturedCollections);
    if (player.shipjack) this.registry?.get('shipjack')?.projectFleetVessels(player.shipjack);
    return player;
  },

  _serializeCargo() {
    const c = this.state.player.cargo || {};
    // CARGO-BUILD-1: the slot list is the hold; items stays serialized alongside as the derived
    // mirror so older tooling and v23 fallback reads still see the same totals.
    const out = {
      items: clonePlain(c.items || {}),
      capVolume: c.capVolume,
      capMass: c.capMass,
    };
    if (Array.isArray(c.slots)) out.slots = clonePlain(c.slots);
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
        ? clonePlain(bag.markers.filter((row) => row && row.id)).slice(-48)
        : [],
      starved: pickMap(bag.starved) || {},
      sectorSnap: pickMap(bag.sectorSnap),
      claimLegs: pickMap(bag.claimLegs),
      dockLines: Array.isArray(bag.dockLines) ? bag.dockLines.slice(-12) : [],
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
    return readProfileSettings(typeof localStorage === 'undefined' ? null : localStorage);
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
    if (typeof localStorage === 'undefined') return false;
    try {
      const payload = {
        version: 1,
        updatedAt: new Date().toISOString(),
        settings: profileSettingsSnapshot(this.state.settings),
      };
      const raw = JSON.stringify(payload);
      localStorage.setItem(PROFILE_SETTINGS_KEY, raw);
      this._profileMirrorDirty = sharedPlayerStoreAvailable() && sharedPlayerStoreCapability().status !== 'absent' ? raw : null;
      this._queueSharedStoreMirror({ [PROFILE_SETTINGS_KEY]: raw });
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
    this._ceresEntityReferenceRestore?.resume();
    const state = this.state;
    const out = [];
    const ceresWorkfleetRefs = new Map();
    const stuntBodies = pendingStuntBodyIds(state);
    const ceresHostileOwners = ceresWorkfleetHostileAttachmentOwners(state);
    for(const id of pendingProjectileBodyIds(state))stuntBodies.add(id);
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
      // Even an untouched belt rock must return with its planted charge. The
      // ordinary persistent row supplies the saved-id bridge on load.
      const deltaActor = !isPlayer && (e.id === links?.drillAsteroidId || adventureDeltaEntityPersistent(state, e));
      if (!isPlayer && !liveProjectile && !gyreBall && !capitalPlate && !deltaActor && !(e.flags && e.flags.persistent) && !stuntBodies.has(e.id) && !ceresHostileOwners.has(e.id)) continue;
      // Validation metadata for dependent saved cognition, never authority to reuse a live life.
      const row = { ...plainEntity(e, isPlayer), occupantGeneration: e.occupantGeneration ?? null };
      const stableEntityKey = stableEntityKeyOf(e);
      if (stableEntityKey) row.stableEntityKey = stableEntityKey;
      out.push(row);
    }
    for (const entry of this._ceresEntityReferenceRestore?.pending?.values() || []) {
      const key = ceresWorkfleetRefKey(entry.ref);
      if (!ceresWorkfleetRefs.has(key)) ceresWorkfleetRefs.set(key, { saveId: entry.alias, ref: clonePlain(entry.ref) });
    }
    return {
      player: out.find((x) => x._isPlayer) || null,
      persistent: out.filter((x) => !x._isPlayer),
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
      try {
        const snapshot = sys.serialize(...args);
        // Opt-in serializers prove that every returned branch is newly allocated or explicitly
        // copied from live state. Preserve the defensive clone for every unmarked subsystem.
        return sys.saveSnapshotOwned === true ? snapshot : clonePlain(snapshot);
      } catch (err) {
        throw err;
      }
    }
    return null;
  },

  _hasPlayerEntity() {
    const state = this.state;
    return !!(state && state.playerId != null && state.entities
      && typeof state.entities.get === 'function' && state.entities.get(state.playerId));
  },

  // Evict only copies backed by another verified generation. Restore every removed byte
  // if the incoming write still cannot fit, and mirror tombstones only after it succeeds.
  _evictForQuotaPressure({ includeAutosaveSlot = false, keepRecoverySlot = null, beforeRestore = null } = {}, write) {
    const removed = [];
    const verified = (key) => {
      const raw = localStorage.getItem(key);
      return !!raw && !!(this._cachedPreparedEnvelope(raw) || this._prepareEnvelopeForWriter(raw))?.ok;
    };
    try {
      const recoveries = [];
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (key && key.startsWith(RECOVERY_PREFIX)) recoveries.push(key);
      }
      for (const key of recoveries) {
        if (key === RECOVERY_PREFIX + keepRecoverySlot) continue;
        const slot = key === OLDER_AUTOSAVE_KEY ? AUTOSAVE_SLOT : key.slice(RECOVERY_PREFIX.length);
        // An autosave may have two recovery generations. A verified primary is the
        // authority for dropping either; absent that, retain both rather than risk the last.
        if (!verified(LS_PREFIX + slot)) continue;
        const raw = localStorage.getItem(key);
        localStorage.removeItem(key);
        this._bumpBlobSlotEpoch(key);
        removed.push([key, raw]);
      }
      const autoKey = LS_PREFIX + AUTOSAVE_SLOT;
      if (includeAutosaveSlot && (verified(AUTOSAVE_RECOVERY_KEY) || verified(OLDER_AUTOSAVE_KEY))) {
        const raw = localStorage.getItem(autoKey);
        if (raw != null) { localStorage.removeItem(autoKey); this._bumpBlobSlotEpoch(autoKey); removed.push([autoKey, raw]); }
      }
      if (!removed.length) return false;
      const stamp = localStorage.getItem(SAVE_STORE_GEN_KEY);
      try { write(); }
      catch (error) {
        if (beforeRestore) beforeRestore();
        this._restoreQuotaEvictions(removed, stamp, !beforeRestore);
        return false;
      }
      return { removed, stamp };
    } catch (error) {
      this._restoreQuotaEvictions(removed, null, false);
      console.error('[save] quota eviction failed', error);
      return false;
    }
  },

  _restoreQuotaEvictions(removed, stamp, restoreStamp = true) {
    try {
      if (restoreStamp) {
        if (stamp === null) localStorage.removeItem(SAVE_STORE_GEN_KEY);
        else localStorage.setItem(SAVE_STORE_GEN_KEY, stamp);
        this._storeGenRaw = stamp;
        this._storeGenMap = parseSaveStoreGenMap(stamp);
      }
      for (const [key, raw] of removed) { localStorage.setItem(key, raw); this._bumpBlobSlotEpoch(key); }
      return true;
    } catch (error) {
      console.error('[save] quota eviction restore failed', error);
      return false;
    }
  },

  _commitQuotaEvictions(eviction) {
    if (!eviction) return;
    const patch = {};
    for (const [key] of eviction.removed) { this._removeBlobKey(key); patch[key] = null; }
    this._queueSharedStoreMirror(patch);
  },

  _readOlderAutosave(raws = null) {
    try { return raws ? (raws.get(OLDER_AUTOSAVE_KEY) ?? null) : this._rawForBlobKey(OLDER_AUTOSAVE_KEY); }
    catch { return null; }
  },

  _olderAutosaveCard(raw, envelope) {
    if (envelope) return slotCardFromEnvelopeData(AUTOSAVE_SLOT, envelope, null);
    const peek = this._peekSaveEnvelope(raw);
    return peek?.ok ? slotMetaFromGzipEnvelope(AUTOSAVE_SLOT, peek.env) : null;
  },

  async _olderAutosaveCardAsync(raw) {
    if (!raw) return null;
    const verdict = await this._prepareEnvelopeMetaAsync(raw);
    if (verdict?.ok) return slotCardFromEnvelopeData(AUTOSAVE_SLOT, verdict.cardEnv || this._prepareEnvelopeMeta(raw), null);
    if (isUnavailableAdventure(verdict) || !isGzippedSaveText(raw)) return null;
    const prepared = await this._prepareEnvelopeStringAsync(raw);
    return prepared.ok ? slotCardFromEnvelopeData(AUTOSAVE_SLOT, prepared.env, null) : null;
  },

  _autosaveHistoryCandidate(previousRaw) {
    try {
      const raw = localStorage.getItem(AUTOSAVE_RECOVERY_KEY);
      return raw && raw !== previousRaw ? raw : null;
    } catch { return null; }
  },

  async _validatedAutosaveHistory(raw) {
    const prepared = this._cachedPreparedEnvelope(raw)
      || await this._prepareEnvelopeStringAsync(raw).catch(() => null);
    return prepared?.ok ? raw : null;
  },

  _writeOlderAutosave(raw) {
    // Compare the candidate at the write boundary after any paced validation. When a write
    // already rolled back, the first recovery can duplicate the primary: keep the older copy.
    if (!raw) return null;
    try {
      if (localStorage.getItem(AUTOSAVE_RECOVERY_KEY) !== raw || this._readOlderAutosave() === raw) return null;
      this._setBlobKey(OLDER_AUTOSAVE_KEY, raw);
      return raw;
    } catch { return null; } // An optional generation cannot block an autosave under quota.
  },

  // ── save (write a slot) ─────────────────────────────────────────────────────────────────────

  // Last-chance synchronous compaction. Keep every primary and its exact decoded envelope;
  // replacing one validated plaintext slot usually frees enough room for the incoming gzip.
  _compactPrimariesForQuotaPressure(primaryKey, incoming, compacted) {
    if (!saveGzipAvailable()) return false;
    const candidates = [];
    try {
      for (let i = 0; i < Math.min(localStorage.length, 512); i++) {
        const key = localStorage.key(i);
        if (!key || key === primaryKey || key === INDEX_KEY || !key.startsWith(LS_PREFIX)) continue;
        const raw = localStorage.getItem(key);
        if (typeof raw === 'string' && raw.length >= 4096 && raw.length <= SAVE_IMPORT_MAX_BYTES
            && !isGzippedSaveText(raw)) candidates.push({ key, raw });
      }
    } catch (_) { return false; }
    candidates.sort((a, b) => b.raw.length - a.raw.length);
    let remaining = SAVE_IMPORT_MAX_BYTES;
    for (const { key, raw } of candidates.slice(0, 16)) {
      const bytes = saveImportByteLength(raw);
      if (bytes > remaining) continue;
      remaining -= bytes;
      const prepared = this._prepareEnvelopeString(raw);
      if (!prepared.ok) continue;
      let replaced = false, verified = false;
      try {
        const packed = gzipSaveEnvelopeSync(raw, prepared.env);
        if (packed.length >= raw.length) continue;
        // Recheck immediately before replacing: a foreign writer must retain its generation.
        if (localStorage.getItem(key) !== raw) continue;
        this._setBlobKey(key, packed);
        replaced = true;
        let stored = null;
        try { stored = localStorage.getItem(key); } catch (_) { /* retry the read below */ }
        if (stored !== packed) { try { stored = localStorage.getItem(key); } catch (_) {} }
        if (stored !== packed) {
          this._setBlobKey(key, raw);
          continue;
        }
        verified = true;
        compacted.push({ key, raw, packed, env: prepared.env });
      } catch (_) {
        if (replaced && !verified) { try { this._setBlobKey(key, raw); } catch (_) {} }
        continue;
      }
      try { this._setBlobKey(primaryKey, incoming); return true; }
      catch (error) { if (error?.name !== 'QuotaExceededError') return false; }
    }
    return false;
  },

  /** Serialize the current state and persist it to localStorage under `slot`. */
  save(slot, options = {}) {
    // The public function must obey the same guard as keyboard, interval and exit routes.
    if (this._campaignSaveSuppressed()) return false;
    slot = slot || 'quick';
    // Worker lane (main side): the sim realm's own save system writes real
    // bytes; they relay back and persist to localStorage. The mirror facade
    // cannot produce a trustworthy envelope, so calls forward instead of run.
    if (laneCommandSink && laneCommandSink()) {
      laneBusEmit('game:save', { slot, __laneStorageFallback: _collectSharedStoreFallback(this) });
      return true;
    }
    const reason = options.reason || (slot === AUTOSAVE_SLOT ? 'autosave' : 'manual');
    const autosave = !!options.autosave || slot === AUTOSAVE_SLOT;
    const started = nowMs();
    // SFQ-B223: a write inside the restore window would serialize half-restored live state over
    // the very slot being loaded. requestAutosave already refuses while _restoring; the direct
    // path must refuse too, before it can supersede a queued autosave or touch a journal.
    if (this._refuseSaveBoundary({ slot, reason, autosave, started })) return false;
    // An explicit manual save supersedes a queued autosave. Its already-scheduled callback carries
    // the old token and becomes a no-op, so the player never pays two back-to-back full writes.
    if (!autosave && this._autosavePending) this._autosavePending = null;
    if (!this._hasPlayerEntity()) {
      const timing = this._saveTiming({ slot, reason, autosave, started, ok: false, failure: 'no_player' });
      this._recordSaveTiming(timing);
      this._emitSaveTimingError(timing);
      return false;
    }
    const owner = this._writeOwner(slot);
    this.bus.emit('save:started', { slot, reason, autosave });
    if (!this._writeOwnerCurrent(owner)) return false;
    this._noteWritePending(slot, reason, autosave);
    // Establish the save boundary before any serializer reads live state. Manual saves are
    // synchronous; autosaves use the same boundary in their chunked capture below. The journal
    // remains pending until the write succeeds, so a failed save can retry the same facts.
    beginFocusLossSaveWrite(this.state);
    try {
    const snapshotBoundary = this._captureSaveSnapshotBoundary();
    let envelope;
    let serializeMs = 0;
    const encoding = {};
    try {
      // save:started is synchronous. Recheck in case a listener began a jump before capture.
      if (this._refuseSaveBoundary({ slot, reason, autosave, started }, { pending: true })) return false;
      const t = nowMs();
      envelope = this.serialize(slot, encoding);
      serializeMs = nowMs() - t;
      const prior = this._readIndex()[slot] || {};
      stampSlotCard(envelope, options, prior);
    } catch (err) {
      this._reportCaptureFailure(err, slot);
      console.error('[save] serialize failed', err);
      const timing = this._saveTiming({ slot, reason, autosave, started, serializeMs, ok: false, failure: 'serialize_failed' });
      this._recordSaveTiming(timing);
      this._emitSaveTimingError(timing);
      return false;
    }
    const t = nowMs();
    if (!this._writeOwnerCurrent(owner)) return false;
    const write = this._writeSlot(slot, envelope, encoding);
    const writeMs = nowMs() - t;
    // A later synchronous write already owns this slot. A waiting paced save must not
    // read that new generation as its predecessor and replace it with an older capture.
    const pacedSave = this._activePacedSave;
    if (write.ok && pacedSave?.slot === slot) pacedSave.superseded = true;
    const timing = this._saveTiming({
      slot,
      reason,
      autosave,
      started,
      serializeMs,
      writeMs,
      stringifyMs: write.stringifyMs,
      storageMs: write.storageMs,
      indexMs: write.indexMs,
      bytes: write.bytes,
      ok: !!write.ok,
      // write_verify_* collapses many prepare sub-reasons — keep the sub-reason (and the bound it
      // tripped) in the emitted failure so a soak/test report names the limit instead of a shrug.
      failure: write.reason && write.verifyReason
        ? `${write.reason}:${write.verifyReason}${Number.isFinite(write.verifyActual) ? `(${write.verifyActual}>${write.verifyLimit})` : ''}`
        : write.reason || null,
    });
    const ok = this._publishSaveResult(slot, envelope, write, timing);
    if (ok) this._acknowledgeSaveSnapshotBoundary(snapshotBoundary);
    return ok;
    } finally {
      endFocusLossSaveWrite(this.state);
    }
  },

  /**
   * Paced twin of save() for the emit-driven writes (game:save, exit-to-menu): the same
   * guards, receipts, boundary markers and durable write, but the chain runs across
   * _scheduleAutosaveWork hops instead of as one multi-hundred-ms task inside the emit.
   *
   * A frozen boundary can slice capture coherently; an unfreeze retakes atomically.
   * The live Quick route captures detached data in one task before pacing encoding and
   * storage. Other live writes use the synchronous owner.
   *
   * Overlapping paced writes supersede: a new job marks the in-flight one, which aborts
   * at its next hop with a 'superseded' receipt (a cancellation — the slot keeps its
   * previous generation and the newer snapshot still lands).
   */
  saveAsync(slot, options = {}) {
    if (this._campaignSaveSuppressed()) return Promise.resolve(false);
    slot = slot || 'quick';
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
    const frozen = this._frozenTickBoundary();
    const liveQuick = !frozen && this.state.mode === 'flight' && slot === 'quick'
      && reason === 'manual' && !autosave && this.serialize === CANONICAL_SAVE_SERIALIZE;
    if (!frozen && !liveQuick) {
      const accepted = this.save(slot, options);
      return accepted ? this._lastSaveDurability : Promise.resolve(false);
    }

    const state = this.state;
    const job = { ...this._writeOwner(slot), reason, autosave, started, superseded: false, liveQuick };
    if (this._activePacedSave) this._activePacedSave.superseded = true;
    this._activePacedSave = job;
    // An explicit paced write to the autosave slot (exit-to-menu, or a UI save that names
    // 'auto') is newer than any autosave still working through its capture/validate hops —
    // the same "queued autosave is strictly older" rule requestAutosave's pending drop already
    // applies. Without the cancel both writers race the same key: whichever lands second
    // would otherwise concede on _writeSlot's drift check, which could leave the older
    // autosave as the final generation over an exit save. The cancel gives the in-flight
    // transaction its terminal 'superseded' receipt instead of an abandoned pendingWrite.
    if (slot === AUTOSAVE_SLOT) {
      this._cancelActiveAutosave('superseded', { immediate: true });
      job.slotEpoch = this.slotEpoch(slot); // rollback may have reinstated the last good bytes
    }
    this.bus.emit('save:started', { slot, reason, autosave });
    if (this._activePacedSave !== job || this.state !== state || job.runEpoch !== this._runEpoch
        || job.restoreSequence !== this._restoreSequence) {
      if (this._activePacedSave === job) this._activePacedSave = null;
      return Promise.resolve(false);
    }
    this._noteWritePending(slot, reason, autosave);
    job.pendingWrite = state.save?.pendingWrite;
    beginFocusLossSaveWrite(state);
    const snapshotBoundary = this._captureSaveSnapshotBoundary();
    const chain = this._runPacedSaveChain(job, options, snapshotBoundary);
    // Exposed so callers/tests that need the write's settlement can await it —
    // the emit-driven routes deliberately ignore it (the receipts carry the outcome).
    job.promise = chain;
    return chain;
  },

  async _runPacedSaveChain(job, options, snapshotBoundary) {
    const { slot, reason, autosave, started, liveQuick } = job;
    // The serialized realm is captured once — init()/run teardowns rebind this.state
    // and this.bus, and the chain must keep reading the state it snapshotted.
    const state = this.state;
    let holdsFocusLoss = true;
    const samples = [];
    const serializerTimings = liveQuick ? [] : null;
    const hop = () => new Promise((resolve) => { this._scheduleAutosaveWork(resolve); });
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
      // Live Quick stays in this turn through data and descriptor capture. The frozen
      // lane may yield between serializers and checks the boundary before each resume.
      let t = nowMs();
      let data;
      try {
        if (liveQuick) {
          const r = abortReason();
          if (r) return fail(r);
        }
        if (this._saveJumpInProgress()) return fail('jump_in_progress');
        if (liveQuick) {
          const captureStarted = workNowMs();
          // Feature adapters forward the generator's output but not its arguments. Keep
          // the observer on this job for the same synchronous capture through every adapter.
          job.liveQuickCapture = { serializerTimings };
          try { data = this.serializeData(); }
          finally { job.liveQuickCapture = null; }
          const captureEnded = workNowMs();
          const physicsMs = serializerTimings.reduce((total, sample) => total + sample.ms, 0);
          serializerTimings.push({ key: 'otherSaveReaders', ms: Math.max(0, captureEnded - captureStarted - physicsMs) });
        } else {
          data = await this._serializeDataFrozenAsync(() => {
            const reason = abortReason();
            if (reason) throw new Error(reason);
            if (this._saveJumpInProgress()) {
              throw Object.assign(new Error('Cannot retake a save in transit'), { code: 'jump_in_progress' });
            }
            return this._frozenTickBoundary();
          });
        }
      } catch (err) {
        // A torn-down realm fails the same way a corrupt one does — stale wins.
        const rr = abortReason();
        if (rr) return fail(rr);
        if (err?.code === 'jump_in_progress') return fail(err.code);
        this._reportCaptureFailure(err, slot);
        console.error('[save] serialize failed', err);
        return fail('serialize_failed');
      }
      let r = abortReason();
      if (r) return fail(r);
      samples.push({ phase: 'serialize', ms: nowMs() - t });
      const serializeMs = nowMs() - t;

      // Envelope head — the card stamp rides the descriptor so the encoded blob is
      // byte-complete on either lane; the index read is O(index), not O(save).
      t = nowMs();
      const descriptor = {
        fmt: FMT,
        version: CURRENT_VERSION,
        savedAt: new Date().toISOString(),
        playtimeS: Math.floor(state.meta.playtimeS || 0),
        slot,
        summary: buildSlotSummary({ data, state, playtimeS: state.meta.playtimeS }),
      };
      try {
        const prior = this._readIndex()[slot] || {};
        stampSlotCard(descriptor, options, prior);
      } catch (err) {
        const rr = abortReason();
        if (rr) return fail(rr);
        console.error('[save] serialize failed', err);
        return fail('serialize_failed');
      }
      samples.push({ phase: 'envelope', ms: nowMs() - t });
      if (liveQuick) {
        endFocusLossSaveWrite(state);
        holdsFocusLoss = false;
      }

      await hop();
      r = abortReason();
      if (r) return fail(r);

      // Let the worker hash, bound and compress the capture. Only a transport
      // failure retries locally; a rejected envelope stays rejected.
      t = nowMs();
      let envelope = null;
      let json = null;
      let workerRoundtripMs = 0;
      let workerCpuMs = 0;
      const encoded = await this._encodeEnvelopeViaWorker(descriptor, data);
      workerRoundtripMs = nowMs() - t;
      r = abortReason();
      if (r) return fail(r);
      if (encoded && encoded.ok) {
        json = encoded.json;
        workerCpuMs = encoded.workerCpuMs || 0;
        envelope = { ...descriptor, checksum: encoded.checksum, data };
        if (json.length > SAVE_WRITE_MAX_BYTES) {
          return fail('save_size_limit', { ok: false, reason: 'save_size_limit', limit: SAVE_WRITE_MAX_BYTES, actual: json.length, bytes: 0 });
        }
      } else if (encoded && encoded.reason === 'superseded') {
        return fail(abortReason() || 'superseded');
      } else if (encoded && encoded.reason
        && encoded.reason !== 'no_worker' && encoded.reason !== 'save_worker_failed'
        && encoded.reason !== 'save_worker_timeout' && encoded.reason !== 'post_failed') {
        return fail(encoded.reason, { ok: false, reason: encoded.reason, bytes: 0 });
      }

      if (!envelope) {
        // Reuse the exact bytes we hash when the worker is unavailable.
        let dataJson;
        t = nowMs();
        try {
          dataJson = safeStringify(data);
          envelope = { ...descriptor, checksum: fnv1a(dataJson), data };
        } catch (err) {
          const rr = abortReason();
          if (rr) return fail(rr);
          console.error('[save] serialize failed', err);
          return fail('serialize_failed');
        }
        samples.push({ phase: 'checksum', ms: nowMs() - t });

        await hop();
        r = abortReason();
        if (r) return fail(r);

        // Keep the bound walk on its own task.
        t = nowMs();
        const bound = preflightSaveImport(envelope);
        if (!bound.ok) {
          return fail(bound.reason, { ok: false, reason: bound.reason, limit: bound.limit, actual: bound.actual, bytes: 0 });
        }
        try { json = stringifySaveEnvelope(envelope, dataJson); }
        catch (err) { return fail('stringify_failed', { ok: false, reason: 'stringify_failed', bytes: 0 }); }
        const bytes = saveImportByteLength(json);
        if (bytes > SAVE_WRITE_MAX_BYTES) {
          return fail('save_size_limit', { ok: false, reason: 'save_size_limit', limit: SAVE_WRITE_MAX_BYTES, actual: bytes, bytes: 0 });
        }
        samples.push({ phase: 'stringify', ms: nowMs() - t });
      }
      const stringifyMs = workerCpuMs || nowMs() - t;

      await hop();
      r = abortReason();
      if (r) return fail(r);

      // Previous generation — read + paced prepare, so _writeSlot's rotation consults
      // caller-supplied verdicts and pays no whole-ledger sync prepare.
      t = nowMs();
      let previousRaw = null;
      let previousPrepared = null;
      try { previousRaw = localStorage.getItem(LS_PREFIX + slot); }
      catch (err) { return fail('read_failed', { ok: false, reason: 'read_failed', bytes: json.length }); }
      if (previousRaw) {
        previousPrepared = this._cachedPreparedEnvelope(previousRaw)
          || await this._prepareEnvelopeStringAsync(previousRaw).catch(() => null);
        // The async prepare only yields for plain envelopes — a gzip-compacted previous
        // generation (_compactPrimariesForQuotaPressure) still deserves its rollback, so the
        // paced lane pays the bounded sync decode rather than judge it unverifiable.
        if (previousPrepared && previousPrepared.reason === 'compressed_envelope') {
          previousPrepared = this._prepareEnvelopeForWriter(previousRaw);
        }
        if (previousPrepared) this._rememberPreparedEnvelope(previousRaw, previousPrepared);
      }
      const historyCandidate = slot === AUTOSAVE_SLOT && previousPrepared?.ok
        ? this._autosaveHistoryCandidate(previousRaw) : null;
      const historyRaw = historyCandidate ? await this._validatedAutosaveHistory(historyCandidate) : null;
      r = abortReason();
      if (r) return fail(r);
      samples.push({ phase: 'verify-previous', ms: nowMs() - t });

      await hop();
      r = abortReason();
      if (r) return fail(r);

      // Storage leg — atomic platform I/O: rotate, setItem ladder, read-back verify, index.
      t = nowMs();
      const write = this._writeSlot(slot, envelope, { json, previousRaw, previousPrepared, historyRaw });
      const writeMs = nowMs() - t;
      samples.push({ phase: 'write', ms: writeMs });

      const timing = this._saveTiming({
        slot,
        reason,
        autosave,
        started,
        serializeMs,
        writeMs,
        stringifyMs: write.stringifyMs || stringifyMs,
        storageMs: write.storageMs,
        indexMs: write.indexMs,
        workerRoundtripMs,
        bytes: write.bytes,
        ok: !!write.ok,
        failure: write.reason && write.verifyReason
          ? `${write.reason}:${write.verifyReason}${Number.isFinite(write.verifyActual) ? `(${write.verifyActual}>${write.verifyLimit})` : ''}`
          : write.reason || null,
        blockingSamples: samples,
        serializerTimings,
      });
      const ok = this._publishSaveResult(slot, envelope, write, timing);
      if (ok) this._acknowledgeSaveSnapshotBoundary(snapshotBoundary);
      return ok ? this._lastSaveDurability : false;
    } finally {
      if (holdsFocusLoss) endFocusLossSaveWrite(state);
      if (this._activePacedSave === job) this._activePacedSave = null;
    }
  },

  _writeSlot(slot, envelope, options = {}) {
    if (this._campaignSaveSuppressed() || adventureSaveIssue(envelope)) {
      return { ok: false, reason: 'temporary_session', bytes: 0, stringifyMs: 0, storageMs: 0, indexMs: 0 };
    }
    if (typeof localStorage === 'undefined') {
      return { ok: false, reason: 'no_storage', bytes: 0, stringifyMs: 0, storageMs: 0, indexMs: 0 };
    }
    installSaveStoreWriteTracking();
    const generationBefore = _saveStoreGeneration;
    const indexCache = this._slotIndexCache;
    let json = typeof options.json === 'string' ? options.json : null;
    let stringifyMs = Number(options.stringifyMs) || 0;
    let storageMs = 0;
    let indexMs = 0;
    if (json == null) {
      // FB-093 — the manual stringify lane carries no worker bound, so the import limit
      // object asserts here: an oversized envelope fails with a named reason rather than
      // landing truncated under the quota. Worker encodes bound on their own side.
      const bound = preflightSaveImport(envelope);
      if (!bound.ok) {
        return { ok: false, reason: bound.reason, limit: bound.limit, actual: bound.actual, bytes: 0, stringifyMs, storageMs, indexMs };
      }
      try {
        const t = nowMs();
        json = stringifySaveEnvelope(envelope, options.dataJson);
        stringifyMs = nowMs() - t;
      }
      catch (err) { return { ok: false, reason: 'stringify_failed', bytes: 0, stringifyMs, storageMs, indexMs }; }
      const bytes = saveImportByteLength(json);
      if (bytes > SAVE_WRITE_MAX_BYTES) {
        return { ok: false, reason: 'save_size_limit', limit: SAVE_WRITE_MAX_BYTES, actual: bytes, bytes: 0, stringifyMs, storageMs, indexMs };
      }
    }
    const primaryKey = LS_PREFIX + slot;
    const recoveryKey = RECOVERY_PREFIX + slot;
    let previousRaw = null;
    let previousPrepared = null;
    if (options.previousRaw !== undefined) {
      // Caller already read (and optionally verified) the previous generation on a paced lane —
      // but the chain yields between that read and this leg, and the slot can have moved under
      // it (a synchronous save, a delete, an autosave transaction, or a shared-store apply all
      // write the same key). Re-read immediately before rotating: if the stored bytes are no
      // longer the ones the caller proved, this write is the stale generation — rotating its
      // old previousRaw would drop the interleaved save from both primary and recovery. The
      // writer that already landed owns the slot; concede rather than clobber. This is the
      // write-side twin of the load path's stable-pair re-read (754b7e3a2f0) and the same
      // rule _compactPrimariesForQuotaPressure applies to its own replacements.
      let currentRaw = null;
      try { currentRaw = localStorage.getItem(primaryKey); }
      catch (err) { return { ok: false, reason: 'read_failed', bytes: json.length, stringifyMs, storageMs, indexMs }; }
      if (currentRaw !== options.previousRaw) {
        return { ok: false, reason: 'superseded', bytes: json.length, stringifyMs, storageMs, indexMs };
      }
      previousRaw = options.previousRaw;
      previousPrepared = options.previousPrepared || null;
    } else {
      try { previousRaw = localStorage.getItem(primaryKey); }
      catch (err) { return { ok: false, reason: 'read_failed', bytes: json.length, stringifyMs, storageMs, indexMs }; }
    }

    if (newerSaveCard(slot, previousRaw)) {
      return { ok: false, reason: 'newer_version', bytes: json.length, stringifyMs, storageMs, indexMs };
    }

    // Refuse to destroy the last known-good generation when storage cannot preserve it. A corrupt
    // primary is never rotated over an existing good recovery copy. The verify consults the
    // caller-supplied verdict and the proven-envelope cache before paying a whole-ledger sync
    // prepare — generations this process already verified (its own writes, paced validates,
    // async prepares) answer O(1) instead. The fallback is the writer variant: it decodes the
    // gzip lane _compactPrimariesForQuotaPressure can leave on disk, where plain _prepareEnvelopeString
    // would report the previous generation unverifiable and sacrifice its rotation.
    if (previousRaw && !previousPrepared) {
      previousPrepared = this._cachedPreparedEnvelope(previousRaw) || this._prepareEnvelopeForWriter(previousRaw);
      this._rememberPreparedEnvelope(previousRaw, previousPrepared);
    }
    let stampBeforeWrite, recoveryBeforeWrite, historyBeforeWrite, beforeRelay;
    try {
      stampBeforeWrite = localStorage.getItem(SAVE_STORE_GEN_KEY);
      recoveryBeforeWrite = localStorage.getItem(recoveryKey);
      historyBeforeWrite = slot === AUTOSAVE_SLOT ? localStorage.getItem(OLDER_AUTOSAVE_KEY) : null;
      // The worker store is optimistic until the main realm acknowledges its
      // transaction. Keep references to the last bytes (no re-encode or clone)
      // in case the relay cannot return a read-back snapshot at all.
      if (typeof localStorage.checkSaveCommit === 'function') {
        beforeRelay = { [primaryKey]: previousRaw, [recoveryKey]: recoveryBeforeWrite,
          [INDEX_KEY]: localStorage.getItem(INDEX_KEY) };
        if (slot === AUTOSAVE_SLOT) beforeRelay[OLDER_AUTOSAVE_KEY] = historyBeforeWrite;
      }
    } catch (err) { return { ok: false, reason: 'read_failed', bytes: json.length, stringifyMs, storageMs, indexMs }; }
    let oldestWritten = null;
    if (slot === AUTOSAVE_SLOT && previousPrepared?.ok) {
      let historyRaw = options.historyRaw;
      if (historyRaw === undefined) {
        const candidate = this._autosaveHistoryCandidate(previousRaw);
        const prepared = candidate && (this._cachedPreparedEnvelope(candidate) || this._prepareEnvelopeForWriter(candidate));
        historyRaw = prepared?.ok ? candidate : null;
      }
      oldestWritten = this._writeOlderAutosave(historyRaw);
    }
    let backupCreated = false;
    // Tracks the recovery key's final disposition for the shared-store mirror patch: a rotated
    // copy ships its bytes, a sacrificed one ships a tombstone, and an untouched key stays out
    // of the patch entirely (its stale mirror entry remains consistent by construction).
    let recoveryGone = false;
    if (previousPrepared && previousPrepared.ok) {
      try {
        if (recoveryBeforeWrite !== previousRaw) this._setBlobKey(recoveryKey, previousRaw);
        if (localStorage.getItem(recoveryKey) !== previousRaw) throw new Error('recovery verification failed');
        backupCreated = true;
        recoveryGone = false;
      }
      catch (err) {
        return { ok: false, reason: 'backup_write_failed', bytes: json.length, stringifyMs, storageMs, indexMs };
      }
    }

    let quotaEviction = null;
    const compacted = [];
    const restoreBeforeWrite = () => {
      try {
        if (recoveryBeforeWrite === null) localStorage.removeItem(recoveryKey);
        else localStorage.setItem(recoveryKey, recoveryBeforeWrite);
        this._bumpBlobSlotEpoch(recoveryKey);
        if (slot === AUTOSAVE_SLOT) {
          if (historyBeforeWrite === null) localStorage.removeItem(OLDER_AUTOSAVE_KEY);
          else localStorage.setItem(OLDER_AUTOSAVE_KEY, historyBeforeWrite);
          this._bumpBlobSlotEpoch(OLDER_AUTOSAVE_KEY);
        }
        if (stampBeforeWrite === null) localStorage.removeItem(SAVE_STORE_GEN_KEY);
        else localStorage.setItem(SAVE_STORE_GEN_KEY, stampBeforeWrite);
        this._storeGenRaw = stampBeforeWrite;
        this._storeGenMap = parseSaveStoreGenMap(stampBeforeWrite);
        for (const item of compacted) { localStorage.setItem(item.key, item.raw); this._bumpBlobSlotEpoch(item.key); }
      } catch (restoreError) { console.error('[save] quota rollback failed', restoreError); }
    };
    try {
      const t = nowMs();
      this._setBlobKey(primaryKey, json);
      storageMs = nowMs() - t;
    } catch (err) {
      if (err && err.name === 'QuotaExceededError') {
        // Escalate through expendable copies before conceding the write — a lost backup beats a
        // lost save (release soak hit this at 5MB localStorage quota). The same-slot recovery
        // rotation above can double one slot's footprint; when there is no previous save the
        // pressure is from other slots' backups, so the ladder runs either way:
        // First compact valid primaries losslessly, then spend expendable recovery copies.
        // No primary is deleted to make another slot fit.
        let fitted = false;
        // D181: two plain campaign snapshots can exceed the entire browser allowance.
        // Shrink the incoming generation before evicting anything. Use the normal gzip
        // wrapper/Continue decoder, and only compress an envelope we have validated.
        if (saveGzipAvailable() && !isGzippedSaveText(json) && this._prepareEnvelopeString(json).ok) {
          try {
            const t = nowMs();
            const packed = gzipSaveEnvelopeSync(json, envelope);
            stringifyMs += nowMs() - t;
            if (packed.length < json.length) json = packed;
            const writtenAt = nowMs();
            this._setBlobKey(primaryKey, json);
            storageMs = nowMs() - writtenAt;
            fitted = true;
          } catch (_) { /* the same bounded eviction ladder may still make room */ }
        }
        if (!fitted) {
          const t = nowMs();
          fitted = this._compactPrimariesForQuotaPressure(primaryKey, json, compacted);
          storageMs += nowMs() - t;
        }
        if (!fitted) {
          // A damaged primary has no authority to spend its surviving recovery generation.
          // Keep the recovery generation until the new primary is verified.
          try {
            const t = nowMs();
            this._setBlobKey(primaryKey, json);
            storageMs = nowMs() - t;
            fitted = true;
          } catch (retryErr) {
            if (!(retryErr && retryErr.name === 'QuotaExceededError')) {
              if (previousPrepared?.ok) { try { this._setBlobKey(recoveryKey, previousRaw); recoveryGone = false; } catch (_) { /* recovery already spent */ } }
              console.error('[save] write failed', retryErr);
              return { ok: false, reason: 'write_failed', bytes: json ? json.length : 0, stringifyMs, storageMs, indexMs };
            }
          }
        }
        if (!fitted) {
          const t = nowMs();
          quotaEviction = this._evictForQuotaPressure({ keepRecoverySlot: previousPrepared?.ok ? null : slot, beforeRestore: restoreBeforeWrite }, () => this._setBlobKey(primaryKey, json));
          fitted = !!quotaEviction;
          if (quotaEviction?.removed?.some(([key]) => key === recoveryKey)) {
            recoveryGone = true;
            backupCreated = false;
          }
          storageMs += nowMs() - t;
        }
        if (!fitted) {
          restoreBeforeWrite();
          console.error('[save] write failed: storage quota exceeded');
          return { ok: false, reason: 'quota', bytes: json ? json.length : 0, stringifyMs, storageMs, indexMs };
        }
      } else {
        // Storage disabled or a non-quota failure — suggest export-to-file fallback.
        console.error('[save] write failed', err);
        return { ok: false, reason: 'write_failed', bytes: json ? json.length : 0, stringifyMs, storageMs, indexMs };
      }
    }

    // localStorage.setItem is normally atomic, but read-back validation catches storage shims,
    // truncated values, and checksum drift. Roll back to the previous bytes before reporting red.
    let storedRaw = null;
    try { storedRaw = localStorage.getItem(primaryKey); } catch (err) {}
    if (storedRaw !== json) {
      // One re-read before condemning the write: a transient storage fault (getItem throw or a
      // stale null) must not masquerade as corruption — a real byte mismatch reads identically.
      try { storedRaw = localStorage.getItem(primaryKey); } catch (err) {}
    }
    // A byte-exact re-read of the string this write just produced needs no re-verify on ANY
    // lane: every lane reaching here bounded the envelope before encoding it (preflightSaveImport
    // at autosave/worker encode, and inside _writeSlot above for the manual lane) — the same
    // proven-bytes escape the gzip lane documented, extended to plain envelopes. The mismatch
    // path is a cold failure receipt, where the sync prepare stays so the report can name the
    // corruption it found.
    const storedPrepared = storedRaw === json
      ? { ok: true }
      : this._prepareEnvelopeString(storedRaw);
    if (storedRaw !== json || !storedPrepared.ok) {
      try {
        if (quotaEviction) {
          if (previousRaw == null) localStorage.removeItem(primaryKey);
          else localStorage.setItem(primaryKey, previousRaw);
          this._bumpBlobSlotEpoch(primaryKey);
        } else if (previousRaw == null) this._removeBlobKey(primaryKey);
        else this._setBlobKey(primaryKey, previousRaw);
      } catch (err) { console.error('[save] primary restore failed', err); }
      if (quotaEviction || compacted.length) restoreBeforeWrite();
      if (quotaEviction && !this._restoreQuotaEvictions(quotaEviction.removed, null, false)) {
        return { ok: false, reason: 'quota', bytes: json.length, stringifyMs, storageMs, indexMs };
      }
      return {
        ok: false,
        reason: storedPrepared.reason === 'parse_failed' ? 'write_verify_parse' : 'write_verify_failed',
        // The write/verify path is synchronous — a mismatch can only be a read-back anomaly, so
        // carry the envelope-prepare sub-reason and sizes or the next failure stays unactionable
        // (release soak cycle 225 surfaced a bare write_verify_failed).
        verifyReason: storedPrepared.reason || null,
        verifyLimit: Number.isFinite(storedPrepared.limit) ? storedPrepared.limit : null,
        verifyActual: Number.isFinite(storedPrepared.actual) ? storedPrepared.actual : null,
        storedBytes: typeof storedRaw === 'string' ? storedRaw.length : null,
        bytes: json.length,
        stringifyMs,
        storageMs,
        indexMs,
      };
    }
    const t = nowMs();
    for (const item of compacted) {
      this._updateIndex(item.key.slice(LS_PREFIX.length), item.env, item.packed);
      this._queueSharedStoreMirror({ [item.key]: item.packed });
    }
    this._commitQuotaEvictions(quotaEviction);
    const index = this._updateIndex(slot, envelope, json,
      backupCreated && previousPrepared && previousPrepared.env
        ? { raw: previousRaw, env: previousPrepared.env, blobHash: previousPrepared.blobHash } : null);
    indexMs = nowMs() - t;
    // The bytes just stored are proven — a later write whose previousRaw is this string answers
    // its rotate-over-good check O(1) instead of re-preparing a generation we already verified.
    if (envelope && typeof envelope === 'object') {
      this._rememberPreparedEnvelope(json, {
        ok: true,
        env: envelope,
        data: envelope.data,
        version: readSaveVersion(envelope.version).version,
        blobHash: index?.blobHash,
      });
    }
    // The shared-store mirror ships the delta this write just landed — the primary bytes, the
    // recovery copy or its tombstone, and the index row — instead of re-collecting and
    // re-uploading the whole save corpus at every save boundary.
    const mirrorPatch = { [primaryKey]: json };
    if (backupCreated && !recoveryGone) mirrorPatch[recoveryKey] = previousRaw;
    else if (recoveryGone) mirrorPatch[recoveryKey] = null;
    if (oldestWritten && this._readOlderAutosave() === oldestWritten) mirrorPatch[OLDER_AUTOSAVE_KEY] = oldestWritten;
    if (index?.json != null) mirrorPatch[INDEX_KEY] = index.json;
    return {
      ok: true,
      bytes: json.length,
      stringifyMs,
      storageMs,
      indexMs,
      backupCreated,
      backupSavedAt: backupCreated && previousPrepared.ok ? previousPrepared.env.savedAt || null : null,
      generationBefore,
      indexCache,
      indexCard: index?.card,
      beforeRelay,
      mirrorPatch,
    };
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
    if (write && write.ok) {
      this._erasedPlayer = null;
      // The verified primary supersedes a prior IDB pointer. Retiring it earlier
      // would strand a good generation on quota or read-back failure.
      const pointerKey = SAVE_POINTER_PREFIX + slot;
      const deferRetire = write.beforeRelay || typeof localStorage.checkSaveCommit === 'function';
      const priorPointer = deferRetire && !write.pointerRecord ? localStorage.getItem(pointerKey) : null;
      const previousSlot = this.state.save.currentSlot;
      if (!deferRetire && !write.pointerRecord) this._retireSlotPointer(slot);
      this._patchSlotIndexAfterWrite(slot, envelope, write);
      this.state.save.currentSlot = slot;
      if (write.backupCreated) {
        this.bus.emit('save:backup', {
          slot,
          source: 'previous_generation',
          savedAt: write.backupSavedAt,
        });
      }
      const pendingWrite = this.state.save?.pendingWrite;
      const savedState = this.state;
      const savedBus = this.bus;
      const savedRunEpoch = this._runEpoch;
      const savedRestoreSequence = this._restoreSequence;
      const savedMirrorGeneration = this._sharedStoreMirrorGeneration;
      const profile = this._currentDirtyProfile();
      const mirrorPatch = profile == null ? write.mirrorPatch
        : { ...write.mirrorPatch, [PROFILE_SETTINGS_KEY]: profile };
      const localSerial = this._laneSaveCommitSerial = (this._laneSaveCommitSerial || 0) + 1;
      const checkLocal = typeof globalThis.localStorage?.checkSaveCommit === 'function'
        ? (patch) => globalThis.localStorage.checkSaveCommit(patch)
        : null;
      const ownerCurrent = () => this.state === savedState && this.bus === savedBus
        && this._runEpoch === savedRunEpoch && this._restoreSequence === savedRestoreSequence
        && this._sharedStoreMirrorGeneration === savedMirrorGeneration;
      const checkLocalSave = async (patch) => {
        let result;
        try { result = await checkLocal(patch); }
        catch { return { ok: false, reason: 'storage-relay-unavailable' }; }
        const actual = result?.snapshot;
        if (result?.ok !== false || !actual || !Object.hasOwn(patch, OLDER_AUTOSAVE_KEY)
          || !Object.hasOwn(actual, OLDER_AUTOSAVE_KEY) || actual[OLDER_AUTOSAVE_KEY] === patch[OLDER_AUTOSAVE_KEY]
          || Object.entries(patch).some(([key, value]) => key !== OLDER_AUTOSAVE_KEY && actual[key] !== value)) return result;
        // The relay can run out of space for history even though localStorage's worker shim
        // accepted it. The primary and first rollback still count as a committed save.
        const expectedHistory = patch[OLDER_AUTOSAVE_KEY];
        localStorage.retireFailedSavePatches?.([{ [OLDER_AUTOSAVE_KEY]: expectedHistory }]);
        if (this._laneSaveCommitSerial === localSerial && ownerCurrent() && this._readOlderAutosave() === expectedHistory
          && typeof localStorage.restoreSaveSnapshot === 'function') {
          localStorage.restoreSaveSnapshot({ [OLDER_AUTOSAVE_KEY]: actual[OLDER_AUTOSAVE_KEY] }, null);
          bumpSaveStoreGeneration(null);
          this._restampBlobKeysAfterExternalRestore({ [OLDER_AUTOSAVE_KEY]: actual[OLDER_AUTOSAVE_KEY] });
        }
        return { ...result, ok: true };
      };
      const localCommit = checkLocal && write.mirrorPatch && !write.pointerRecord
        ? checkLocalSave(write.mirrorPatch) : Promise.resolve({ ok: true });
      this._lastSaveDurability = Promise.all([
        Promise.resolve(this._queueSharedStoreMirror(mirrorPatch)), localCommit,
      ]).then(async ([mirrored, local]) => {
        let landed = mirrored === true;
        const localOnly = !sharedPlayerStoreAvailable() || sharedPlayerStoreCapability().status === 'absent';
        if (localOnly && checkLocal && local?.ok !== true) {
          const primary = LS_PREFIX + slot;
          const expected = write.mirrorPatch?.[primary];
          const attemptedPatches = [write.mirrorPatch];
          const quotaSeen = local?.quota === true;
          let lastSnapshot = local?.snapshot || write.beforeRelay;
          let lastExpected = expected;
          const canRetry = local?.quotaKeys?.includes(primary) === true && typeof expected === 'string'
            && local.snapshot && local.snapshot[primary] !== expected
            && this._laneSaveCommitSerial === localSerial && ownerCurrent()
            && localStorage.getItem(primary) === expected
            && typeof localStorage.restoreSaveSnapshot === 'function';
          if (canRetry) {
            localStorage.restoreSaveSnapshot(local.snapshot, primary);
            bumpSaveStoreGeneration(null);
            this._restampBlobKeysAfterExternalRestore(local.snapshot);
            const retry = this._writeSlot(slot, envelope, { json: expected });
            if (retry?.ok && retry.mirrorPatch) {
              attemptedPatches.push(retry.mirrorPatch);
              lastExpected = retry.mirrorPatch[primary];
              local = await checkLocalSave(retry.mirrorPatch);
              lastSnapshot = local?.snapshot || lastSnapshot;
            }
            else local = { ok: false, quota: local?.quota || retry?.reason === 'quota' };
          }
          if (local?.ok !== true && quotaSeen) local = { ...local, quota: true };
          landed = local?.ok === true;
          if (!landed && this._laneSaveCommitSerial === localSerial && ownerCurrent()
              && localStorage.getItem(primary) === lastExpected && lastSnapshot
              && typeof localStorage.restoreSaveSnapshot === 'function') {
            // A failed primary can still have published its *new* index card.
            // A preview, Continue and a named Load must resolve the same generation.
            if (write.beforeRelay && lastSnapshot[primary] === write.beforeRelay[primary]) {
              lastSnapshot = { ...lastSnapshot, [INDEX_KEY]: write.beforeRelay[INDEX_KEY] };
            }
            localStorage.restoreSaveSnapshot(lastSnapshot, null);
            this.state.save.currentSlot = previousSlot;
            this._slotIndexCache = null;
            bumpSaveStoreGeneration(null);
            this._restampBlobKeysAfterExternalRestore(lastSnapshot);
            localStorage.retireFailedSavePatches?.(attemptedPatches);
          }
        }
        const current = this.state === savedState && this.bus === savedBus
          && this._runEpoch === savedRunEpoch && this._restoreSequence === savedRestoreSequence
          && this._sharedStoreMirrorGeneration === savedMirrorGeneration;
        // The original caller still receives the actual durability result, but a later run
        // must not inherit its old completion, error, or saved timestamp.
        if (!current) return landed === true;
        if (landed) {
          // Do not retire the only good IDB pointer on encode, or remove a newer
          // host pointer published while this relay was in flight.
          if (priorPointer != null && this._laneSaveCommitSerial === localSerial
            && localStorage.getItem(pointerKey) === priorPointer) this._retireSlotPointer(slot);
          if (!pendingWrite || this.state.save?.pendingWrite === pendingWrite) {
            this.state.meta.lastSavedAt = envelope.savedAt;
            this._noteWriteOutcome(slot, timing);
          }
          // Carry the envelope stamp on the completion so consumers can tell a late
          // receipt for an older capture from genuinely newer progress.
          this.bus.emit('save:completed', envelope?.savedAt ? { ...timing, savedAt: envelope.savedAt } : timing);
          return true;
        } else {
          const failure = localOnly && local?.ok !== true ? (local?.quota ? 'quota' : 'local_storage_write_failed') : 'shared_store_write_failed';
          this._emitSaveTimingError({ ...timing, ok: false, failure,
            reason: failure, localSaved: local?.ok === true });
          return false;
        }
      });
      return true;
    }
    this._emitSaveTimingError(timing);
    return false;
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
    // SHIFT-53: stamp whether a previous generation survives for this slot, so the
    // feedback can promise "previous save kept" only when one actually exists.
    if (timing && typeof timing === 'object' && !timing.ok && !('hadPrevious' in timing)) {
      try {
        const slot = timing.slot || 'quick';
        timing.hadPrevious = !!(this._rawForBlobKey(LS_PREFIX + slot)
          || this._rawForBlobKey(RECOVERY_PREFIX + slot));
      } catch (_) { timing.hadPrevious = false; }
    }
    if (this.bus && typeof this.bus.emit === 'function') this.bus.emit('save:error', timing);
  },

  // Lightweight slot index (§ design/specs/11) so the menu lists slots without parsing big blobs.
  _updateIndex(slot, envelope, raw = null, recoveryMeta = null) {
    try {
      // The fallback scanner is for Continue/list repair, not the write hot path. Re-validating every
      // primary and recovery envelope here made one autosave pay an O(all save bytes) index tax.
      // A corrupt/missing index safely rebuilds when listSlots/_latestSlot next requests fallback.
      // The card itself is the envelope just written. Live credits, sector, and objectives can move
      // during the chunked encode, and the slot list prefers this card when the timestamps tie.
      const idx = normalizeSlotIndex(this._readIndex());
      const sectorNameOf = (sectorId) => {
        const known = sectorId && this.state && this.state.world && this.state.world.sectors
          && this.state.world.sectors[sectorId];
        return known && (known.name || known.id) || '';
      };
      const fromFile = envelope && envelope.data
        ? slotCardFromEnvelopeData(slot, envelope, sectorNameOf)
        : null;
      const card = fromFile || liveSlotSummary(slot, envelope, this.state);
      // Fingerprint the exact bytes just verified by the write path. The fallback scan can then
      // trust this card after one cheap blob hash — any post-write byte change (corruption,
      // foreign writer) fails the hash and falls back to the full validate walk, so the
      // corruption-hiding contract is unchanged for every blob the hash does not cover.
      const persisted = { ...card };
      if (typeof raw === 'string') persisted._blobHash = fnv1a(raw);
      // Same fingerprint for the recovery copy this write just rotated in: its bytes are already
      // prepared here, so the scan can advertise the backup after one hash instead of a re-parse.
      if (typeof recoveryMeta?.raw === 'string') {
        const hash = recoveryMeta.blobHash ?? fnv1a(recoveryMeta.raw);
        const recoveryCard = slotCardFromEnvelopeData(slot, recoveryMeta.env, sectorNameOf);
        if (recoveryCard) persisted._recoveryCard = recoveryCard;
        else if (idx[slot]?._blobHash === hash) {
          const { _blobHash, _recoveryBlobHash, _recoveryCard, ...previousCard } = idx[slot];
          persisted._recoveryCard = previousCard;
        }
        if (persisted._recoveryCard) persisted._recoveryBlobHash = hash;
      }
      idx[slot] = persisted;
      const json = JSON.stringify(idx);
      if (slot === AUTOSAVE_SLOT && persisted._recoveryCard) {
        card.earlierAutosave = earlierAutosaveCard(card, persisted._recoveryCard);
      }
      try { localStorage.setItem(INDEX_KEY, json); }
      catch (err) { return { card, json: null, blobHash: persisted._blobHash }; } // The persisted index is best-effort.
      return { card, json, blobHash: persisted._blobHash };
    } catch (err) { /* index is best-effort; never fail a save over it */ }
    return null;
  },

  _patchSlotIndexAfterWrite(slot, envelope, { generationBefore, indexCache: cache, indexCard, mirrorPatch }) {
    if (!indexCard || !isSaveSlotId(slot) || cache?.sig !== 'gen:' + generationBefore) return;
    const sig = saveStoreSignatureAfterWrite(generationBefore, mirrorPatch);
    if (sig == null) return;
    // The recovery and older autosave keys are copies of this same slot. Their writes
    // are included in the generation check, and the primary supplies the visible card.
    this._slotIndexCache = {
      ...cache,
      sig,
      merged: { ...cache.merged, [slot]: indexCard },
      cardDatas: { ...cache.cardDatas, [slot]: cardDataFromEnvelope(envelope) },
    };
  },

  _readIndex() {
    if (typeof localStorage === 'undefined') return {};
    try {
      const raw = localStorage.getItem(INDEX_KEY);
      const idx = raw ? JSON.parse(raw) : {};
      return (idx && typeof idx === 'object') ? idx : {};
    } catch (err) { return {}; }
  },

  // The merged index is rebuilt only when the store actually changes: one Continue touches it
  // through listSlots/_latestSlot/_newerUnplayableSkip several times in a row, and each rebuild
  // used to deep-validate every stored blob (decrypt+migrate+parse) — several megabyte-scale
  // envelopes parsed three or four times per menu visit. The signature is the write
  // generation: an unchanged counter proves the blobs identical for every API-mediated write
  // (see installSaveStoreWriteTracking above — the only uncovered writer is a devtools-style
  // property assignment, which can stale a card but never a restore). A moved generation pays
  // one enumerate+getItem walk that feeds `raws` to the scanners so they never re-read.
  _slotStoreSignature() {
    if (typeof localStorage === 'undefined') return { sig: 'none', raws: null };
    installSaveStoreWriteTracking();
    const sig = 'gen:' + _saveStoreGeneration;
    const cache = this._slotIndexCache;
    if (cache && cache.sig === sig) return { sig, raws: null };
    // The boot shared-store sync already walked every save+recovery blob under this generation —
    // reuse that materialization instead of getItem-ing the same envelopes a second time.
    const collected = this._sharedStoreCollectCache;
    if (collected && collected.gen === _saveStoreGeneration) {
      this._sharedStoreCollectCache = null;
      return { sig, raws: collected.raws };
    }
    const raws = new Map();
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (!key || (!key.startsWith(LS_PREFIX) && !key.startsWith(RECOVERY_PREFIX))) continue;
        raws.set(key, this._rawForBlobKey(key));
      }
    } catch (err) {
      // A signature built from a partial walk could collide with a previously cached one and
      // keep stale slot cards served while storage is actually failing. A thrown-read sig must
      // never match — each call re-attempts the walk until the store is readable again.
      return { sig: 'sig-error:' + (this._slotSigErrorSeq = (this._slotSigErrorSeq || 0) + 1), raws };
    }
    for (const [key] of this._pointerBodies || []) raws.set(key, this._rawForBlobKey(key));
    return { sig, raws };
  },

  // Async twin of _slotStoreSignature for the Continue lane: same short-circuits and the same
  // enumerate+getItem materialization, but the walk yields every 16 keys and is
  // generation-bracketed — a write interleaved mid-walk redoes the pass (bounded attempts,
  // then the atomic sync walk so a storming writer can't starve the consult). The sync twin
  // stays authoritative for every sync caller.
  async _slotStoreSignatureAsync() {
    if (typeof localStorage === 'undefined') return { sig: 'none', raws: null };
    installSaveStoreWriteTracking();
    const sig = 'gen:' + _saveStoreGeneration;
    const cache = this._slotIndexCache;
    if (cache && cache.sig === sig) return { sig, raws: null };
    const collected = this._sharedStoreCollectCache;
    if (collected && collected.gen === _saveStoreGeneration) {
      this._sharedStoreCollectCache = null;
      return { sig, raws: collected.raws };
    }
    for (let attempt = 0; attempt < 3; attempt++) {
      const genBefore = _saveStoreGeneration;
      const raws = new Map();
      try {
        for (let i = 0; i < localStorage.length; i++) {
          if (i > 0 && i % 16 === 0) await this._restoreFrameYield();
          const key = localStorage.key(i);
          if (!key || (!key.startsWith(LS_PREFIX) && !key.startsWith(RECOVERY_PREFIX))) continue;
          raws.set(key, this._rawForBlobKey(key));
        }
        for (const [key] of this._pointerBodies || []) raws.set(key, this._rawForBlobKey(key));
        if (_saveStoreGeneration === genBefore) return { sig: 'gen:' + genBefore, raws };
      } catch (err) {
        return { sig: 'sig-error:' + (this._slotSigErrorSeq = (this._slotSigErrorSeq || 0) + 1), raws };
      }
    }
    return this._slotStoreSignature();
  },

  // `burst` shares one signature walk across a single call chain (a Continue click resolves
  // through _newerUnplayableSkip → _latestSlot → the index scan). Callers own the object and
  // never let it outlive the chain — nothing stale can be served, because a burst is only
  // ever fed by reads that happened inside the same synchronous descent.
  _slotIndexWithFallback(burst = null) {
    const { sig, raws } = burst && burst.sig != null ? burst
      : (burst ? Object.assign(burst, this._slotStoreSignature()) : this._slotStoreSignature());
    const cache = this._slotIndexCache;
    if (cache && cache.sig === sig) return { ...cache.merged };
    const indexed = normalizeSlotIndex(this._readIndex());
    // The signature walk already enumerated every save key and read every blob this tick —
    // hand the raws forward so the two scans never touch localStorage again.
    const scanned = this._scanStoredSlots(indexed, raws);
    const recovered = this._scanRecoverySlots(indexed, scanned, raws);
    const merged = mergeSlotIndexes(indexed, scanned);
    for (const slot in recovered) {
      merged[slot] = withRecovery(slot, scanned[slot] && merged[slot], recovered[slot]);
    }
    // Stale index entries must not make Continue advertise a dead slot.
    for (const slot in merged) {
      if (!scanned[slot] && !recovered[slot]) delete merged[slot];
    }
    // _blobHash/_recovery* are scan-internal bookkeeping — never publish them on slot cards.
    for (const slot in merged) {
      const m = merged[slot];
      if (m && (m._blobHash !== undefined || m._recoveryBlobHash !== undefined || m._recoveryCard !== undefined)) {
        merged[slot] = Object.assign({}, m);
        delete merged[slot]._blobHash;
        delete merged[slot]._recoveryBlobHash;
        delete merged[slot]._recoveryCard;
      }
    }
    this._slotIndexCache = { sig, merged, authoritative: true };
    this._maybeSpeculateContinuePrepare(sig, merged, raws);
    return { ...merged };
  },

  // Async twin for the Continue lane: identical verdict + merge + publish contract, but a
  // generation miss no longer pays the whole enumerate→scan→merge as one brick on the
  // click task. An in-flight _scheduleSlotIndexValidation pass already walking this
  // generation is ridden to its publish; otherwise the scans run with the same
  // 16-entry yields the validation walk uses, and untrusted blobs ride
  // _prepareEnvelopeMetaAsync's worker verdict before a card rebuild. The sync twin stays
  // authoritative for every sync caller (title list, sync load, deleteSlot).
  async _slotIndexWithFallbackAsync(burst = null) {
    const { sig, raws } = burst && burst.sig != null ? burst
      : (burst ? Object.assign(burst, await this._slotStoreSignatureAsync()) : await this._slotStoreSignatureAsync());
    const cache = this._slotIndexCache;
    if (cache && cache.sig === sig) return { ...cache.merged };
    const inFlight = this._slotIndexValidationInFlight;
    if (inFlight && inFlight.sig === sig && inFlight.promise) {
      try { await inFlight.promise; } catch (err) { /* publish stays best-effort */ }
      const settled = this._slotIndexCache;
      if (settled && settled.sig === sig) return { ...settled.merged };
      // No publish means the generation moved mid-ride — re-sign so the walk below
      // reads current bytes instead of the stale collect.
      const fresh = await this._slotStoreSignatureAsync();
      if (fresh.sig !== sig) {
        // Stamp the fresh collect into the burst before recursing — the re-entry consults
        // burst.sig, so discarding `fresh` here used to make a mid-ride slot write invisible
        // to this consult until the next generation bump.
        if (burst) Object.assign(burst, fresh);
        return this._slotIndexWithFallbackAsync(burst || null);
      }
    }
    // The signature collect above already paid its getItem walk on this task — break
    // before the scans so the miss can't fuse the whole store read into one frame.
    await this._restoreFrameYield();
    const indexed = normalizeSlotIndex(this._readIndex());
    const scanned = await this._scanStoredSlotsAsync(indexed, raws);
    const recovered = await this._scanRecoverySlotsAsync(indexed, scanned, raws);
    // A save can patch the cache while this older scan is yielded. Keep its newer
    // cards (and ensure the caller doesn't reuse the old scan's blob materialization).
    const liveSig = saveStoreSignature();
    const current = this._slotIndexCache;
    if (current?.sig === liveSig) {
      if (burst && sig !== liveSig) Object.assign(burst, { sig: liveSig, raws: null });
      return { ...current.merged };
    }
    const merged = mergeSlotIndexes(indexed, scanned);
    for (const slot in recovered) {
      merged[slot] = withRecovery(slot, scanned[slot] && merged[slot], recovered[slot]);
    }
    for (const slot in merged) {
      if (!scanned[slot] && !recovered[slot]) delete merged[slot];
    }
    for (const slot in merged) {
      const m = merged[slot];
      if (m && (m._blobHash !== undefined || m._recoveryBlobHash !== undefined || m._recoveryCard !== undefined)) {
        merged[slot] = Object.assign({}, m);
        delete merged[slot]._blobHash;
        delete merged[slot]._recoveryBlobHash;
        delete merged[slot]._recoveryCard;
      }
    }
    this._slotIndexCache = { sig, merged, authoritative: true };
    this._maybeSpeculateContinuePrepare(sig, merged, raws);
    return { ...merged };
  },

  // Menu-visible slot cards without blob validation: index entries whose primary key still
  // exists, plus recovery-only slots via the rotation-stamped recovery card. O(key names), no
  // getItem — the authoritative scan still gates Continue/Save&Load, so a stale card only ever
  // costs the same click-time fallthrough the 'Checking saves' window already accepts. First
  // call per write generation kicks an async validation pass that demotes unverifiable cards.
  listSlotsIndexCards() {
    if (typeof localStorage === 'undefined') return {};
    installSaveStoreWriteTracking();
    const sig = 'gen:' + _saveStoreGeneration;
    const cache = this._slotIndexCache;
    if (cache && cache.sig === sig) return { ...cache.merged };
    const indexed = normalizeSlotIndex(this._readIndex());
    const out = {};
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (!key || key === INDEX_KEY) continue;
        if (key.startsWith(LS_PREFIX)) {
          const slot = key.slice(LS_PREFIX.length);
          const card = indexed[slot];
          if (card) out[slot] = card;
        } else if (key.startsWith(RECOVERY_PREFIX)) {
          const slot = key.slice(RECOVERY_PREFIX.length);
          const card = indexed[slot];
          if (card && card._recoveryCard && !out[slot]) {
            out[slot] = Object.assign({}, card._recoveryCard, {
              slot, recoveryAvailable: true, integrity: 'recovery',
            });
          }
        }
      }
    } catch (err) { /* enumeration is best-effort */ }
    for (const slot in out) {
      const m = out[slot];
      out[slot] = Object.assign({}, m);
      delete out[slot]._blobHash;
      delete out[slot]._recoveryBlobHash;
      delete out[slot]._recoveryCard;
    }
    this._scheduleSlotIndexValidation(sig);
    return campaignCards(out);
  },

  // Once per write generation: verify every stored blob off the menu's critical path. Hash-
  // trusted cards skip the worker entirely; untrusted bytes get a verdict-only worker meta.
  // Survivors keep their index card; failures are demoted from the published cache.
  _scheduleSlotIndexValidation(sig) {
    if (this._slotIndexValidationSig === sig) return;
    this._slotIndexValidationSig = sig;
    const promise = (async () => {
      try {
        if (typeof localStorage === 'undefined') return;
        // An authoritative same-generation scan already hash-verified every blob — the walk
        // below would re-materialize and re-hash the whole store only to discard its own
        // result at the publish check.
        const settled = this._slotIndexCache;
        if (settled && settled.sig === sig && settled.authoritative) return;
        // The materialize+hash walk below must not run on the frame that invoked
        // listSlotsIndexCards — a mature store is a multi-MB brick inside the title
        // paint. Yield first; on a generation match the shared-store collect's raws
        // already hold the same bytes.
        await this._restoreFrameYield();
        if (saveStoreSignature() !== sig) return;
        const indexed = normalizeSlotIndex(this._readIndex());
        const verdicts = {};
        const cardEnvs = {};
        const recoveryEnvs = {};
        const cardDatas = {};
        const primaryRaws = new Map();
        const collected = this._sharedStoreCollectCache;
        const collectedRaws = collected && collected.gen === _saveStoreGeneration
          ? collected.raws : null;
        const jobs = [];
        const validationKeys = new Set();
        for (let i = 0; i < localStorage.length; i++) validationKeys.add(localStorage.key(i));
        for (const [key] of this._pointerBodies || []) validationKeys.add(key);
        const validationList = [...validationKeys];
        for (let i = 0; i < validationList.length; i++) {
          // The getItem + fnv1a walk is one synchronous task per write generation — slice it
          // like the shared-store collect so a multi-MB store can't hitch a menu paint.
          if (i > 0 && i % 16 === 0) {
            await this._restoreFrameYield();
            if (saveStoreSignature() !== sig) return;
          }
          const key = validationList[i];
          if (!key || key === INDEX_KEY) continue;
          const isRecovery = key.startsWith(RECOVERY_PREFIX);
          if (!isRecovery && !key.startsWith(LS_PREFIX)) continue;
          const slot = key.slice((isRecovery ? RECOVERY_PREFIX : LS_PREFIX).length);
          if (!isSaveSlotId(slot)) continue;
          const raw = (collectedRaws && collectedRaws.has(key))
            ? collectedRaws.get(key)
            : this._rawForBlobKey(key);
          if (typeof raw !== 'string' || !raw) continue;
          const card = indexed[slot];
          const kind = isRecovery ? 'recovery' : 'primary';
          const trustHash = isRecovery
            ? (card && card._recoveryBlobHash)
            : (card && card._blobHash);
          // Retain every primary blob keyed by storage key — the speculation lane below
          // resolves through LS_PREFIX+slot and needs trusted and untrusted alike.
          if (!isRecovery) primaryRaws.set(key, raw);
          if (trustedCampaignCard(isRecovery ? card?._recoveryCard : card)
              && typeof trustHash === 'string' && fnv1a(raw) === trustHash) {
            verdicts[slot] = Object.assign(verdicts[slot] || {}, { [kind]: true });
            continue;
          }
          jobs.push(Promise.resolve(this._prepareEnvelopeMetaAsync(raw)).then((v) => {
            verdicts[slot] = Object.assign(verdicts[slot] || {}, { [kind]: !!(v && v.ok) });
            if (!isRecovery && isUnavailableAdventure(v)) verdicts[slot].reason = v.reason;
            if (v && v.cardEnv) {
              if (isRecovery) {
                recoveryEnvs[slot] = v.cardEnv;
                return;
              }
              cardEnvs[slot] = v.cardEnv;
              // Retain the small card projection alongside the verdicts — the slot fill's
              // lazy tail consults it instead of re-posting the same multi-MB blob to the
              // worker for an identical parse (W139-G2).
              const cardData = cardDataFromEnvelope(v.cardEnv);
              if (cardData) cardDatas[slot] = cardData;
            }
          }).catch(() => {
            verdicts[slot] = Object.assign(verdicts[slot] || {}, { [kind]: false });
          }));
        }
        // Same bounded fan-out the scan consults use — K untrusted blobs used to dispatch K
        // simultaneous worker requests (each a spawn-per-request checkout plus its postMessage
        // hand-off); slices of four overlap the roundtrips without the burst.
        for (let i = 0; i < jobs.length; i += 4) {
          await Promise.all(jobs.slice(i, i + 4));
          if (i + 4 < jobs.length) await this._restoreFrameYield();
        }
        // A newer write generation may have landed while the worker walked — republish under
        // the current signature only if it is still the one this pass validated.
        installSaveStoreWriteTracking();
        if (('gen:' + _saveStoreGeneration) !== sig) return;
        const curIndexed = normalizeSlotIndex(this._readIndex());
        const merged = {};
        for (const slot in verdicts) {
          const v = verdicts[slot];
          const card = curIndexed[slot];
          const newer = newerSaveCard(slot, primaryRaws.get(LS_PREFIX + slot));
          if (newer) {
            merged[slot] = newer;
          } else if (v.primary && card && trustedCampaignCard(card)) {
            const clean = Object.assign({}, card);
            delete clean._blobHash;
            delete clean._recoveryBlobHash;
            delete clean._recoveryCard;
            merged[slot] = clean;
          } else if (v.primary) {
            // Verified blob with no index card (foreign write): the meta verdict already
            // proved it restorable and carries the worker's card-env projection — the sync
            // re-parse below only runs when the verdict could not produce one.
            const env = cardEnvs[slot] || this._prepareEnvelopeMeta(primaryRaws.get(LS_PREFIX + slot));
            const meta = env && slotCardFromEnvelopeData(slot, env, null);
            if (meta) merged[slot] = meta;
          } else if (v.reason) {
            merged[slot] = unavailableSlot(slot, card, v.reason);
          }
          if (v.recovery && !newer && (!v.primary || slot === AUTOSAVE_SLOT)) {
            const env = recoveryEnvs[slot];
            const recoveryCard = slotCardFromEnvelopeData(slot, env, null) || card?._recoveryCard;
            if (recoveryCard) merged[slot] = withRecovery(slot, merged[slot], recoveryCard);
            if (!v.primary && env) cardDatas[slot] = cardDataFromEnvelope(env);
          }
        }
        if (!verdicts[AUTOSAVE_SLOT]?.recovery) {
          const older = await this._olderAutosaveCardAsync(this._readOlderAutosave(collectedRaws));
          if (('gen:' + _saveStoreGeneration) !== sig) return;
          if (older) merged[AUTOSAVE_SLOT] = withRecovery(AUTOSAVE_SLOT, merged[AUTOSAVE_SLOT], older);
        }
        const cache = this._slotIndexCache;
        if (cache && cache.sig === sig && cache.authoritative) return;
        this._slotIndexCache = { sig, merged, authoritative: false, cardDatas };
        this._maybeSpeculateContinuePrepare(sig, merged, primaryRaws);
        if (this.bus && typeof this.bus.emit === 'function') {
          const cards = typeof this.validatedSlotCards === 'function' ? this.validatedSlotCards() : null;
          this.bus.emit('save:slotsValidated', { slots: cards || {} });
        }
      } catch (err) { /* validation is best-effort */ } finally {
        if (this._slotIndexValidationInFlight && this._slotIndexValidationInFlight.sig === sig) {
          this._slotIndexValidationInFlight = null;
        }
      }
    })();
    // Continue's async fallback consult rides this pass's publish instead of paying a
    // parallel enumerate+meta walk when a click lands mid-validation.
    this._slotIndexValidationInFlight = { sig, promise };
  },

  // The newest occupied slot is almost certainly what Continue resolves on the next click —
  // start its worker prepare during the menu beat so the click doesn't pay the parse+checksum
  // roundtrip cold. Once per index signature; loadAsync consumes only a slot+bytes match.
  _maybeSpeculateContinuePrepare(sig, merged, raws) {
    try {
      if (!raws || typeof Worker !== 'function') return;
      const slot = selectLatestOccupiedSlot(merged);
      if (!slot) return;
      const raw = raws ? raws.get(LS_PREFIX + slot)
        : this._rawForBlobKey(LS_PREFIX + slot);
      if (typeof raw !== 'string' || !raw) return;
      const prior = this._speculativeContinuePrepare;
      if (prior && prior.sig === sig) return;
      // The index-publish arm has no pick burst to collapse — dispatch now so the warm
      // runway starts with the menu beat instead of 200ms later.
      this._armSpeculativePrepare(slot, raw, sig, { immediate: true });
    } catch (err) { /* speculation is best-effort — a miss just prepares on the click */ }
  },

  _armSpeculativePrepare(slot, rawOrRead, sig, { immediate = false } = {}) {
    // A scrub's previous pick still has its dispatch parked — cancel it so only the
    // settle row ever pays the postMessage clone + worker parse.
    const priorArm = this._speculativeContinuePrepare;
    if (priorArm && priorArm._timer != null) { clearTimeout(priorArm._timer); priorArm._timer = null; }
    // `rawOrRead` is either the blob string a caller already materialized, or a
    // thunk reading it on demand — the deferred dispatch/consume paths pay the
    // multi-MB getItem so the arming task (a pick or a writer) never does.
    const spec = this._speculativeContinuePrepare = {
      sig,
      slot,
      // Byte-identity is the staleness test — strictly stronger than the blobHash compare
      // it replaces, and the click path resolves it via native string equality instead of
      // rehashing a multi-MB blob on the main thread.
      raw: typeof rawOrRead === 'string' ? rawOrRead : null,
      promise: null,
      prepared: null,
      dispatch: null,
      _timer: null,
    };
    const thunk = typeof rawOrRead === 'function' ? rawOrRead : () => rawOrRead;
    spec.readRaw = () => {
      if (spec.raw == null) {
        try { const v = thunk(); spec.raw = typeof v === 'string' ? v : null; }
        catch (err) { spec.raw = null; }
      }
      return spec.raw;
    };
    // The worker dispatch is a synchronous O(blob) structured clone on the arming task —
    // a filmstrip scrub re-picks rows inside pointermove tasks, so park it ~200ms and only
    // the row the scrub settles on pays the clone + parse. A consume flushes immediately
    // (spec.dispatch()); the debounce shifts warm start, never correctness.
    spec.dispatch = () => {
      if (spec.promise) return spec.promise;
      if (spec._timer != null) { clearTimeout(spec._timer); spec._timer = null; }
      const blob = spec.readRaw();
      if (typeof blob !== 'string' || !blob) {
        spec.promise = Promise.resolve(null);
        return spec.promise;
      }
      spec.promise = Promise.resolve(this._prepareEnvelopeStringAsync(blob))
        // Stash the verdict for the synchronous consume lanes — a click that
        // lands after the worker finished can reuse the validated envelope
        // instead of re-paying the whole sync prepare chain on the click task.
        .then((prepared) => { spec.prepared = prepared; return prepared; })
        .catch(() => null);
      // A prepare that resolves while the menu is still up names the hull/place set the saved
      // sector will rematerialize — the decode runway can start overlapping dwell time instead
      // of the restore window. Restricted emit: only the visuals prefetch subscribes; physics
      // still kicks on the real save:envelopePrepared at click, and the click emit's decode
      // dedupe makes the second pass nearly free.
      spec.promise.then((prepared) => {
        try {
          if (this._speculativeContinuePrepare !== spec) return;
          if (!prepared || prepared.ok !== true) return;
          installSaveStoreWriteTracking();
          if (spec.sig !== 'gen:' + _saveStoreGeneration) return;
          // The arm was mode-gated at mint — a prepare that resolves after exit must not
          // still fan the saved-sector visual warm into the next mode's window.
          const state = this.state;
          if (!(state && (state.mode === 'menu' || this._frozenTickBoundary()))) return;
          if (this.bus && this.bus.emit) this.bus.emit('save:envelopeSpecPrepared', { slot, data: prepared.data });
        } catch (err) { /* speculative warm is best-effort */ }
      });
      return spec.promise;
    };
    spec._timer = !immediate && (typeof setTimeout === 'function')
      ? setTimeout(() => {
        try {
          if (this._speculativeContinuePrepare !== spec) return;
          const state = this.state;
          if (!(state && (state.mode === 'menu' || this._frozenTickBoundary()))) {
            // The arm outlived its screen — drop it rather than mint a clone + worker
            // parse nobody will consume inside the next mode's window.
            this._speculativeContinuePrepare = null;
            spec._timer = null;
            return;
          }
          spec.dispatch();
        } catch (err) { /* best-effort */ }
      }, SPEC_ARM_DEBOUNCE_MS)
      : null;
    if (spec._timer == null) spec.dispatch();
  },

  // The same generation signature the speculation lane arms on: 'gen:' equality implies
  // byte-identical slot bytes for every tracked writer (installSaveStoreWriteTracking).
  saveStoreSignature() {
    return saveStoreSignature();
  },

  /**
   * Arms the same speculative prepare as the menu Continue scan, but for a slot a screen
   * names ahead of the click — pause arms 'quick' (the F9 target), save/load arms the row
   * under the cursor. Gated to frozen or menu state: in-flight the speculation could race
   * live ticks (still correct — the generation sig rejects drift — but wasted disk/worker
   * work), so it stays off there.
   */
  speculateLoadPrepare(slot, provided) {
    try {
      if (typeof Worker !== 'function' || typeof slot !== 'string' || !slot) return;
      const state = this.state;
      if (!(state && (state.mode === 'menu' || this._frozenTickBoundary()))) return;
      installSaveStoreWriteTracking();
      const sig = 'gen:' + _saveStoreGeneration;
      const prior = this._speculativeContinuePrepare;
      if (prior && prior.sig === sig && prior.slot === slot) return;
      // A caller that already materialized this slot's bytes under this generation (the
      // save/load row pick) hands them over — the arm then skips its own getItem. Without
      // one, the blob read defers into the parked dispatch: a pick-emit or a writer re-arm
      // task must not pay a synchronous multi-MB localStorage read.
      const raw = provided && provided.sig === sig && typeof provided.raw === 'string' && provided.raw
        ? provided.raw
        : () => {
          try {
            return this._rawForBlobKey(LS_PREFIX + slot);
          } catch (err) { return null; }
        };
      this._armSpeculativePrepare(slot, raw, sig, { immediate: !!(provided && provided.immediate) });
    } catch (err) { /* speculation is best-effort — a miss just prepares on the click */ }
  },

  // The armed spec when it covers this slot under the live generation — the data
  // fill's consult rides the covering arm's worker parse instead of duplicating
  // the multi-MB JSON.parse on the settle task.
  coveringSpeculativePrepare(slot) {
    const spec = this._speculativeContinuePrepare;
    if (!spec || spec.slot !== slot) return null;
    installSaveStoreWriteTracking();
    return spec.sig === 'gen:' + _saveStoreGeneration ? spec : null;
  },

  // A screen going away takes its pick-armed speculation with it — the parked dispatch
  // would otherwise mint a multi-MB clone + worker parse (and emit the visual warm)
  // inside the next mode's window.
  disarmSpeculativePrepare() {
    // A coalesced same-slot re-arm parked on the pending lane must die with the arm —
    // its timer would otherwise re-mint an arm after the screen is gone.
    const pending = this._pendingSlotRearm;
    if (pending) {
      if (pending.timer != null) { clearTimeout(pending.timer); pending.timer = null; }
      pending.raw = null;
    }
    const spec = this._speculativeContinuePrepare;
    if (!spec) return;
    if (spec._timer != null) { clearTimeout(spec._timer); spec._timer = null; }
    this._speculativeContinuePrepare = null;
  },

  // Metadata-read path for index scans: the full _prepareEnvelope validation chain (parse →
  // format → version → bounds → checksum → migrate → normalize — the hiding contract, so a
  // checksum-valid but non-restorable blob is still never advertised) minus the one step whose
  // output a slot card never reads: clonePlain. The scanned env is a scratch parse owned by the
  // caller, so migrations mutate it in place; a real load still re-validates everything through
  // _prepareEnvelopeString before a single byte is restored.
  _prepareEnvelopeMeta(raw, verdict = null) {
    if (!raw || typeof raw !== 'string') return null;
    try {
      if (saveImportByteLength(raw) > SAVE_IMPORT_MAX_BYTES) return null;
      const env = JSON.parse(raw);
      if (!env || env.fmt !== FMT) return null;
      const versionRead = readSaveVersion(env.version);
      if (!versionRead.ok) return null;
      if (!env.data || typeof env.data !== 'object') return null;
      if (!preflightSaveImport(env).ok) return null;
      if (env.checksum && fnv1a(safeStringify(env.data)) !== env.checksum) return null;
      const reason = adventureSaveIssue(env);
      if (reason) {
        if (verdict) verdict.reason = reason;
        return null;
      }
      if (!runMigrations(env.data, versionRead.version)) return null;
      if (!normalizeRestorableData(env.data).ok) return null;
      return env;
    } catch (err) {
      return null;
    }
  },

  _scanStoredSlots(indexed = {}, raws = null) {
    const out = {};
    const self = this;
    if (raws == null && typeof localStorage === 'undefined') return out;
    try {
      const entries = raws != null ? raws.entries() : (function* () {
        for (let i = 0; i < localStorage.length; i++) {
          const key = localStorage.key(i);
          yield [key, self._rawForBlobKey(key)];
        }
      })();
      for (const [key, raw] of entries) {
        if (!key || !key.startsWith(LS_PREFIX) || key === INDEX_KEY) continue;
        const slot = key.slice(LS_PREFIX.length);
        if (!isSaveSlotId(slot)) continue;
        // The write path's index card is already envelope-accurate for this slot — trust it and
        // Index cards written by _updateIndex carry the fingerprint of the bytes they were
        // verified against. One fnv1a over the blob replaces the parse+preflight+migrate+
        // stringify walk when the bytes are unchanged; anything else (missing fingerprint,
        // foreign write, flipped byte) still pays the full validation so an unplayable slot
        // is never advertised — the Continue resolver depends on that hiding contract.
        const newer = newerSaveCard(slot, raw);
        if (newer) { out[slot] = newer; continue; }
        const indexCard = indexed && typeof indexed === 'object' ? indexed[slot] : null;
        if (trustedCampaignCard(indexCard) && typeof indexCard._blobHash === 'string' && typeof raw === 'string') {
          if (fnv1a(raw) === indexCard._blobHash) {
            const trusted = Object.assign({}, indexCard);
            delete trusted._blobHash;
            out[slot] = trusted;
            continue;
          }
        }
        const verdict = {};
        const env = this._prepareEnvelopeMeta(raw, verdict);
        if (verdict.reason) {
          out[slot] = unavailableSlot(slot, indexCard, verdict.reason);
          continue;
        }
        if (env) {
          // Card straight off the envelope: _prepareEnvelopeMeta already ran the checksum before
          // migrating in place, so slotMetaFromEnvelope's duplicate re-verify would read the
          // post-migration bytes and always fail.
          const meta = slotCardFromEnvelopeData(slot, env, null);
          if (meta) out[slot] = meta;
          continue;
        }
        // A compressed envelope still proves a generation lives here — the index-scan
        // card keeps the slot discoverable for 'latest' and the title list.
        const peek = this._peekSaveEnvelope(raw);
        const meta = peek && peek.ok ? slotMetaFromGzipEnvelope(slot, peek.env) : null;
        if (meta) out[slot] = meta;
      }
    } catch (err) {
      // localStorage scans are a recovery path; never break title/load screens.
    }
    return out;
  },

  // Async twin of _scanStoredSlots for the Continue lane: identical verdict contract
  // (hash-trusted index card, else full meta verdict, else the gzip peek keeps the slot
  // discoverable), but the walk yields every 16 keys and each untrusted blob pays its
  // parse+checksum on the save worker via _prepareEnvelopeMetaAsync instead of bricking
  // the click frame. A verified-ok blob still rebuilds its card through the sync meta —
  // same shape _scheduleSlotIndexValidation's publish leg uses — one bounded prepare per
  // foreign write, yields in between.
  async _scanStoredSlotsAsync(indexed = {}, raws = null) {
    const out = {};
    if (raws == null && typeof localStorage === 'undefined') return out;
    try {
      const entries = raws != null ? [...raws.entries()] : (() => {
        const list = [];
        for (let i = 0; i < localStorage.length; i++) {
          const key = localStorage.key(i);
          list.push([key, this._rawForBlobKey(key)]);
        }
        return list;
      })();
      let n = 0;
      const pendingVerdicts = [];
      for (const [key, raw] of entries) {
        if (!key || !key.startsWith(LS_PREFIX) || key === INDEX_KEY) continue;
        const slot = key.slice(LS_PREFIX.length);
        if (!isSaveSlotId(slot)) continue;
        const newer = newerSaveCard(slot, raw);
        if (newer) { out[slot] = newer; continue; }
        const indexCard = indexed && typeof indexed === 'object' ? indexed[slot] : null;
        if (trustedCampaignCard(indexCard) && typeof indexCard._blobHash === 'string' && typeof raw === 'string'
            && fnv1a(raw) === indexCard._blobHash) {
          const trusted = Object.assign({}, indexCard);
          delete trusted._blobHash;
          out[slot] = trusted;
        } else {
          pendingVerdicts.push({ slot, raw });
        }
        if (++n % 16 === 0) await this._restoreFrameYield();
      }
      // The walk above used to await each untrusted blob's worker verdict serially — K
      // untrusted entries paid K sequential roundtrips on the click consult while the
      // identical verdicts fan out in _scheduleSlotIndexValidation one function away.
      // Dispatch in bounded slices so the roundtrips overlap; every slot writes only its
      // own card key, so fan-out preserves results.
      for (let i = 0; i < pendingVerdicts.length; i += 4) {
        await Promise.all(pendingVerdicts.slice(i, i + 4).map(({ slot, raw }) =>
          Promise.resolve(this._prepareEnvelopeMetaAsync(raw)).then((verdict) => {
            const env = verdict && verdict.ok
              ? (verdict.cardEnv || this._prepareEnvelopeMeta(raw)) : null;
            if (isUnavailableAdventure(verdict)) {
              out[slot] = unavailableSlot(slot, indexed[slot], verdict.reason);
            } else if (env) {
              // Card straight off the envelope, same as the sync twin — the checksum already
              // ran inside the meta, so the post-migration re-verify can never misfire. The
              // worker's cardEnv projection carries the card fields without a second parse.
              const meta = slotCardFromEnvelopeData(slot, env, null);
              if (meta) out[slot] = meta;
            } else if (!isUnavailableAdventure(verdict)) {
              const peek = this._peekSaveEnvelope(raw);
              const meta = peek && peek.ok ? slotMetaFromGzipEnvelope(slot, peek.env) : null;
              if (meta) out[slot] = meta;
            }
          })));
        if (i + 4 < pendingVerdicts.length) await this._restoreFrameYield();
      }
    } catch (err) {
      // localStorage scans are a recovery path; never break title/load screens.
    }
    return out;
  },

  _scanRecoverySlots(indexed = {}, primarySlots = {}, raws = null) {
    const out = {};
    const self = this;
    if (raws == null && typeof localStorage === 'undefined') return out;
    try {
      const entries = raws != null ? raws.entries() : (function* () {
        for (let i = 0; i < localStorage.length; i++) {
          const key = localStorage.key(i);
          yield [key, self._rawForBlobKey(key)];
        }
      })();
      for (const [key, raw] of entries) {
        if (!key || !key.startsWith(RECOVERY_PREFIX)) continue;
        const slot = key.slice(RECOVERY_PREFIX.length);
        if (!isSaveSlotId(slot) || (slot !== AUTOSAVE_SLOT && primarySlots[slot] && !isUnavailableAdventure(primarySlots[slot]))) continue;
        // The rotation stamps the recovery copy's fingerprint on the slot's index card, so a
        // fresh-generation scan hash-compares instead of re-parsing a multi-MB backup.
        const indexCard = indexed && typeof indexed === 'object' ? indexed[slot] : null;
        if (trustedCampaignCard(indexCard?._recoveryCard) && typeof indexCard._recoveryBlobHash === 'string' && typeof raw === 'string'
            && fnv1a(raw) === indexCard._recoveryBlobHash && indexCard._recoveryCard) {
          out[slot] = clonePlain(indexCard._recoveryCard);
          continue;
        }
        const env = this._prepareEnvelopeMeta(raw);
        if (env) {
          const meta = slotCardFromEnvelopeData(slot, env, null);
          if (meta) out[slot] = meta;
          continue;
        }
        if (primarySlots[slot]) continue;
        const peek = this._peekSaveEnvelope(raw);
        const meta = peek && peek.ok ? slotMetaFromGzipEnvelope(slot, peek.env) : null;
        if (meta) out[slot] = meta;
      }
      if (!out[AUTOSAVE_SLOT]) {
        const oldest = this._readOlderAutosave(raws);
        if (oldest) {
          const env = this._prepareEnvelopeMeta(oldest);
          const card = !env && primarySlots[AUTOSAVE_SLOT]
            ? null : this._olderAutosaveCard(oldest, env);
          if (card) out[AUTOSAVE_SLOT] = card;
        }
      }
    } catch (err) {
      // Backup discovery is best-effort; explicit load still attempts the named recovery key.
    }
    return out;
  },

  // Async twin of _scanRecoverySlots — same fingerprint-trust / verdict / peek contract
  // with the same yields and worker verdicts as _scanStoredSlotsAsync.
  async _scanRecoverySlotsAsync(indexed = {}, primarySlots = {}, raws = null) {
    const out = {};
    if (raws == null && typeof localStorage === 'undefined') return out;
    try {
      const entries = raws != null ? [...raws.entries()] : (() => {
        const list = [];
        for (let i = 0; i < localStorage.length; i++) {
          const key = localStorage.key(i);
          list.push([key, this._rawForBlobKey(key)]);
        }
        return list;
      })();
      let n = 0;
      const pendingVerdicts = [];
      for (const [key, raw] of entries) {
        if (!key || !key.startsWith(RECOVERY_PREFIX)) continue;
        const slot = key.slice(RECOVERY_PREFIX.length);
        if (!isSaveSlotId(slot) || (slot !== AUTOSAVE_SLOT && primarySlots[slot] && !isUnavailableAdventure(primarySlots[slot]))) continue;
        const indexCard = indexed && typeof indexed === 'object' ? indexed[slot] : null;
        if (trustedCampaignCard(indexCard?._recoveryCard) && typeof indexCard._recoveryBlobHash === 'string' && typeof raw === 'string'
            && fnv1a(raw) === indexCard._recoveryBlobHash && indexCard._recoveryCard) {
          out[slot] = clonePlain(indexCard._recoveryCard);
        } else {
          pendingVerdicts.push({ slot, raw });
        }
        if (++n % 16 === 0) await this._restoreFrameYield();
      }
      // Same bounded fan-out as _scanStoredSlotsAsync — untrusted recovery blobs verdict
      // in overlapping slices instead of serial roundtrips on the consult.
      for (let i = 0; i < pendingVerdicts.length; i += 4) {
        await Promise.all(pendingVerdicts.slice(i, i + 4).map(({ slot, raw }) =>
          Promise.resolve(this._prepareEnvelopeMetaAsync(raw)).then((verdict) => {
            const env = verdict && verdict.ok
              ? (verdict.cardEnv || this._prepareEnvelopeMeta(raw)) : null;
            if (env) {
              const meta = slotCardFromEnvelopeData(slot, env, null);
              if (meta) out[slot] = meta;
            } else if (!primarySlots[slot] && !isUnavailableAdventure(verdict)) {
              const peek = this._peekSaveEnvelope(raw);
              const meta = peek && peek.ok ? slotMetaFromGzipEnvelope(slot, peek.env) : null;
              if (meta) out[slot] = meta;
            }
          })));
        if (i + 4 < pendingVerdicts.length) await this._restoreFrameYield();
      }
      if (!out[AUTOSAVE_SLOT]) {
        const card = await this._olderAutosaveCardAsync(this._readOlderAutosave(raws));
        if (card) out[AUTOSAVE_SLOT] = card;
      }
    } catch (err) {
      // Backup discovery is best-effort; explicit load still attempts the named recovery key.
    }
    return out;
  },

  /** Public API for title + Save/Load (§ saveLoad.js readSlots). Returns {slot: meta}. */
  listSlots() { return this._slotIndexWithFallback(); },

  /** Read-only New Run+ summary for the setup screen. Full save data never leaves save ownership. */
  getNewGamePlusCandidate(slot = 'latest') {
    const requested = slot && slot !== 'latest' ? String(slot) : null;
    const candidates = requested
      ? [{ slot: requested }]
      : Object.values(this._slotIndexWithFallback())
        .filter((meta) => completedEndingChoiceFromStory({
          endgameChoice: meta && meta.endingChoice,
          endgameResolved: true,
        }))
        .sort(compareOccupiedSlotNewestFirst);
    for (const meta of candidates) {
      const prepared = this._prepareNewGamePlusSlot(meta && meta.slot);
      if (!prepared) continue;
      const candidate = buildNewGamePlusCandidate(prepared.data, {
        slot: prepared.slot,
        savedAt: prepared.env && prepared.env.savedAt,
      });
      if (candidate) return candidate;
    }
    return null;
  },

  // Async twin of getNewGamePlusCandidate for menu mount paths: the candidate list resolves
  // synchronously (index metadata only), then each eligible slot's envelope prepares through
  // the save worker — the multi-MB parse + checksum walks leave the screen's first-paint path.
  // Same candidate semantics and same failure vocabulary as the sync read.
  async getNewGamePlusCandidateAsync(slot = 'latest') {
    const requested = slot && slot !== 'latest' ? String(slot) : null;
    const candidates = requested
      ? [{ slot: requested }]
      : Object.values(this._slotIndexWithFallback())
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
    if (!slot || isUnsafePlainKey(slot) || typeof localStorage === 'undefined') return null;
    let primaryRaw = null;
    let recoveryRaw = null;
    try {
      primaryRaw = this._rawForBlobKey(LS_PREFIX + slot);
      recoveryRaw = this._rawForBlobKey(RECOVERY_PREFIX + slot);
    } catch (err) {
      return null;
    }
    const primary = await this._prepareEnvelopeStringAsync(primaryRaw);
    if (primary.ok) return { ...primary, slot };
    let recovery = await this._prepareEnvelopeStringAsync(recoveryRaw);
    if (!recovery.ok && slot === AUTOSAVE_SLOT) {
      recovery = await this._prepareEnvelopeStringAsync(this._readOlderAutosave());
    }
    return recovery.ok ? { ...recovery, slot } : null;
  },

  /** Revalidate the selected source at launch and return only the bounded carry-over projection. */
  prepareNewGamePlus(selection = {}) {
    const slot = selection && selection.slot ? String(selection.slot) : null;
    if (!slot) return null;
    const prepared = this._prepareNewGamePlusSlot(slot);
    if (!prepared) return null;
    return buildNewGamePlusOverlay(prepared.data, selection, {
      slot: prepared.slot,
      savedAt: prepared.env && prepared.env.savedAt,
    });
  },

  /** Yielded twin of prepareNewGamePlus — same projection, prepared on the sliced async lane. */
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

  _prepareNewGamePlusSlot(slot) {
    if (!slot || isUnsafePlainKey(slot) || typeof localStorage === 'undefined') return null;
    let primaryRaw = null;
    let recoveryRaw = null;
    try {
      primaryRaw = this._rawForBlobKey(LS_PREFIX + slot);
      recoveryRaw = this._rawForBlobKey(RECOVERY_PREFIX + slot);
    } catch (err) {
      return null;
    }
    const primary = this._prepareEnvelopeString(primaryRaw);
    if (primary.ok) return { ...primary, slot };
    let recovery = this._prepareEnvelopeString(recoveryRaw);
    if (!recovery.ok && slot === AUTOSAVE_SLOT) recovery = this._prepareEnvelopeString(this._readOlderAutosave());
    return recovery.ok ? { ...recovery, slot } : null;
  },

  /** Resolve a 'latest' request to the newest slot in the index (used by Continue / mainMenu). */
  _latestSlot(burst = null) {
    const idx = this._slotIndexWithFallback(burst);
    return selectLatestOccupiedSlot(idx);
  },

  // Async twin for the Continue lane — identical verdict, but the index fallback rides
  // the sliced async walk instead of paying the atomic scan on the click task.
  async _latestSlotAsync(burst = null) {
    const idx = await this._slotIndexWithFallbackAsync(burst);
    return selectLatestOccupiedSlot(idx);
  },

  // INF-091: when Continue resolves past a NEWER raw-indexed slot, say so explicitly instead of
  // silently downgrading. Returns { slot, reason, recoveryReason } when the newest raw-indexed
  // slot has no playable generation in either copy, else null. Both generations are re-validated
  // here (never trusted from meta), transient storage failures yield null rather than a verdict,
  // and no bytes are touched — the dead copies stay on disk for forensics/manual export.
  _newerUnplayableSkip(burst = null) {
    let raw = null;
    try {
      if (typeof localStorage === 'undefined') return null;
      raw = normalizeSlotIndex(this._readIndex());
    } catch (err) { return null; }
    const best = selectLatestOccupiedSlot(raw);
    if (!best) return null;
    if (this._latestSlot(burst) === best) return null; // newest is playable — no skip
    let primaryRaw = null, backupRaw = null;
    try {
      primaryRaw = this._rawForBlobKey(LS_PREFIX + best);
      backupRaw = this._rawForBlobKey(RECOVERY_PREFIX + best);
    } catch (err) { return null; }
    const primary = this._prepareEnvelopeString(primaryRaw);
    if (primary.ok) return null;
    // A compressed generation cannot be judged on this sync lane — never skip past it.
    if (primary.reason === 'compressed_envelope') return null;
    const backup = this._prepareEnvelopeString(backupRaw);
    if (backup.ok) return null;
    if (backup.reason === 'compressed_envelope') return null;
    if (best === AUTOSAVE_SLOT) {
      const oldest = this._prepareEnvelopeString(this._readOlderAutosave());
      if (oldest.ok || oldest.reason === 'compressed_envelope') return null;
    }
    return { slot: best, reason: primary.reason || 'no_save', recoveryReason: backup.reason || 'no_backup' };
  },

  // Worker-backed twin for loadAsync: the verdict reads identically, but the two generation
  // prepares ride the save worker instead of parsing+checksumming mature blobs on the click
  // frame — the lane that exists to avoid exactly that.
  async _newerUnplayableSkipAsync(burst = null) {
    let raw = null;
    try {
      if (typeof localStorage === 'undefined') return null;
      raw = normalizeSlotIndex(this._readIndex());
    } catch (err) { return null; }
    const best = selectLatestOccupiedSlot(raw);
    if (!best) return null;
    if (await this._latestSlotAsync(burst) === best) return null; // newest is playable — no skip
    let primaryRaw = null, backupRaw = null;
    try {
      // The signature walk the consult above just rode already materialized both blobs
      // under this generation — a still-matching gen proves the Map's copies identical
      // to what getItem would return, so the multi-MB re-read stays off the click chain.
      installSaveStoreWriteTracking();
      const burstRaws = burst && burst.sig === 'gen:' + _saveStoreGeneration
        && burst.raws && typeof burst.raws.get === 'function' ? burst.raws : null;
      if (burstRaws) {
        primaryRaw = burstRaws.has(LS_PREFIX + best) ? burstRaws.get(LS_PREFIX + best) : null;
        backupRaw = burstRaws.has(RECOVERY_PREFIX + best) ? burstRaws.get(RECOVERY_PREFIX + best) : null;
      } else {
        primaryRaw = this._rawForBlobKey(LS_PREFIX + best);
        backupRaw = this._rawForBlobKey(RECOVERY_PREFIX + best);
      }
    } catch (err) { return null; }
    const [primary, backup] = await Promise.all([
      this._prepareEnvelopeMetaAsync(primaryRaw),
      this._prepareEnvelopeMetaAsync(backupRaw),
    ]);
    if (primary.ok || backup.ok) return null;
    if (best === AUTOSAVE_SLOT && await this._olderAutosaveCardAsync(this._readOlderAutosave())) return null;
    return { slot: best, reason: primary.reason || 'no_save', recoveryReason: backup.reason || 'no_backup' };
  },

  _retireSlotPointer(slot) {
    if (typeof localStorage === 'undefined') return;
    const key = SAVE_POINTER_PREFIX + slot;
    const record = localStorage.getItem(key);
    if (record == null) return;
    localStorage.removeItem(key);
    this._pointerBodies?.delete(LS_PREFIX + slot);
    this._pointerBodies?.delete(RECOVERY_PREFIX + slot);
    if (slot === AUTOSAVE_SLOT) this._pointerBodies?.delete(OLDER_AUTOSAVE_KEY);
    const pointer = parsePointer(record);
    if (pointer?.slot === slot) this._trackBlobMirror(this._blobStoreRequest('deleteGenerations', pointer));
  },

  deleteSlot(slot) {
    if (!isSaveSlotId(slot)) return false;
    return this._deleteAdventureSlots(new Set([slot]));
  },

  eraseAdventureSaves() {
    // Include recovery-only, pointer-only and unindexed older worlds. Never
    // sweep sf.save.* indiscriminately: it also stores records and achievements.
    try {
      if (this.isSharedStoreSyncPending()) return false;
      const slots = new Set(Object.keys(normalizeSlotIndex(this._readIndex())));
      const collect = key => {
        const family = classifySaveBlobKey(key);
        if (family === 'older') slots.add(AUTOSAVE_SLOT);
        else if (family) slots.add(key.slice((family === 'primary' ? LS_PREFIX : RECOVERY_PREFIX).length));
        else if (key?.startsWith(SAVE_POINTER_PREFIX)) {
          const slot = key.slice(SAVE_POINTER_PREFIX.length);
          if (isSaveSlotId(slot)) slots.add(slot);
        }
      };
      for (let i = 0; i < localStorage.length; i++) collect(localStorage.key(i));
      for (const key of this._blobRawCache?.keys() || []) collect(key);
      if (this._activePacedSave) this._activePacedSave.superseded = true;
      slots.add(AUTOSAVE_SLOT);
      return this._deleteAdventureSlots(slots, true);
    } catch { return false; }
  },

  _deleteAdventureSlots(slots, allAdventure = false) {
    try {
      if (typeof localStorage === 'undefined') return false;
      if (slots.has(AUTOSAVE_SLOT)) this._cancelActiveAutosave('superseded', { immediate: true });
      // Pause can delete another flight's Auto. Only suppress the exit save
      // when it would bring back the flight the player just erased.
      if (allAdventure || slots.has(this.state?.save?.currentSlot)) {
        this._erasedPlayer = this.state?.player;
      }
      if (slots.has(this._activePacedSave?.slot)) this._activePacedSave.superseded = true;
      installSaveStoreWriteTracking();
      const generationBefore = _saveStoreGeneration;
      const idx = normalizeSlotIndex(this._readIndex());
      const patch = {};
      const blobKeys = [];
      for (const slot of slots) {
        this._retireSlotPointer(slot);
        const keys = [LS_PREFIX + slot, RECOVERY_PREFIX + slot];
        if (slot === AUTOSAVE_SLOT) keys.push(OLDER_AUTOSAVE_KEY);
        for (const key of keys) {
          this._removeBlobKey(key, blobKeys);
          patch[key] = null;
        }
        delete idx[slot];
        if (this.state?.save?.currentSlot === slot) this.state.save.currentSlot = null;
      }
      // The sim worker relays localStorage removals, but the page has no
      // matching blob delete. Retire all legacy bodies in one transaction.
      if (typeof Worker === 'function') {
        this._trackBlobMirror(this._blobStoreRequest('store_delete', { keys: blobKeys, allAdventure }));
      }
      // A delete is a self-describing mutation — it needs no blob verification. The
      // removeItems already bumped the generation, so consulting _slotIndexWithFallback
      // here would pay the whole sync signature walk + scans + a fresh spec arm on the
      // click task just to land one key removal. Write the index row directly and splice
      // the merged cache under the new generation instead — same shape the screen's own
      // bare-storage fallback produces.
      patch[INDEX_KEY] = JSON.stringify(idx);
      localStorage.setItem(INDEX_KEY, patch[INDEX_KEY]);
      const cache = this._slotIndexCache;
      const sig = saveStoreSignatureAfterWrite(generationBefore, patch);
      if (sig && cache?.sig === 'gen:' + generationBefore) {
        const merged = { ...cache.merged };
        const cardDatas = { ...cache.cardDatas };
        for (const slot of slots) {
          delete merged[slot];
          delete cardDatas[slot];
        }
        this._slotIndexCache = { ...cache, sig, merged, cardDatas };
      }
      this._queueSharedStoreMirror(patch);
      // The main-thread unload-home holder must learn a deleted autosave is gone, or its
      // unload flush would resurrect the deleted save from held bytes.
      for (const slot of slots) this.bus?.emit?.('save:deleted', { slot });
      return true;
    } catch (err) { return false; }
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
    return !!temporary || this._ephemeralRacing === true || this.state?.physicsVenue?.active === true;
  },

  _retainTemporaryCampaignState(force = false) {
    const state = this.state;
    const run = state?.run;
    const temporaryRun = run && run.phase !== 'inactive' && (run.kind === 'survival' || run.kind === 'lab');
    // Dedicated circuit/venue launches replace the campaign. An in-Adventure court
    // keeps its dynamic physicsVenue.active guard and becomes saveable on normal leave.
    if (!state || (!force && !temporaryRun && this._ephemeralRacing !== true
      && state.physicsVenueSession !== true)) return;
    this._temporaryCampaignState = { player: state.player, economy: state.economy, world: state.world };
  },

  _campaignAutosaveSuppressed() {
    return (!!this._erasedPlayer && this._erasedPlayer === this.state?.player) || this._campaignSaveSuppressed();
  },

  /**
   * PRO-06 — cover the other way a session ends: the tab is closed or the window quit.
   *
   * There is no session-end gameplay event (EVENT_TAXONOMY records that gap), so this leans on the
   * browser lifecycle, the same way telemetry's privacy-safe flush already does. `pagehide` is the
   * reliable one (it fires on bfcache navigation and tab close); `beforeunload` is kept as the
   * desktop/Electron path. `visibilitychange` is deliberately NOT used: a backgrounded tab is not a
   * finished session, and the interval autosave already owns that cadence.
   *
   * The two unload events share a snapshot latch. A resumed simulation or pageshow re-arms it;
   * mode alone cannot deduplicate them because browser unload never enters the game menu.
   */
  _installUnloadExitSave() {
    this._removeUnloadExitSave();
    const hasWindow = typeof window !== 'undefined';
    if (!hasWindow || typeof window.addEventListener !== 'function') return false;
    let flushed = null;
    const rearm = () => { flushed = null; };
    const flush = () => {
      if (this._suppressUnloadExitSave === true) return;
      const state = this.state;
      const stamp = `${this._runEpoch || 0}:${state?.tick}:${state?.simTime}:${state?.mode}`;
      if (flushed === stamp) return;
      flushed = stamp;
      try { this.requestExitAutosave(); } catch (err) {
        // An unload handler that throws can cancel the unload or surface as an unhandled error in
        // the console the player will never read. A failed final save must not block the exit.
        console.error('[save] unload exit save failed', err);
      }
    };
    try {
      window.addEventListener('pagehide', flush);
      window.addEventListener('beforeunload', flush);
      window.addEventListener('pageshow', rearm);
    } catch (err) {
      console.error('[save] could not install unload exit save', err);
      return false;
    }
    this._unloadExitFlush = flush;
    this._unloadExitRearm = rearm;
    this._unloadExitWindow = window;
    return true;
  },

  _removeUnloadExitSave() {
    const host = this._unloadExitWindow;
    if (host && typeof host.removeEventListener === 'function') {
      host.removeEventListener('pagehide', this._unloadExitFlush);
      host.removeEventListener('beforeunload', this._unloadExitFlush);
      host.removeEventListener('pageshow', this._unloadExitRearm);
    }
    this._unloadExitWindow = null;
    this._unloadExitFlush = null;
    this._unloadExitRearm = null;
  },

  /**
   * PRO-06 — the last save before the game stops being the thing on screen.
   *
   * Deliberately NOT requestAutosave(). That path is debounced, waits for a calm second (no hostile within 1,000 WU),
   * and — decisively — bails when `state.mode !== 'flight'`, which is exactly the state the player
   * is in when they pick "back to main menu" from the pause screen (mode 'paused'). Routing the
   * exit through it would have reproduced the bug it is meant to fix.
   *
   * So this writes via the same verified path the manual-save button uses: serialize →
   * stringify → write → read-back verify, with the previous generation kept as the
   * recovery copy. The in-app exit emit passes `paced: true` — the frozen pause boundary
   * lets saveAsync slice the chain across scheduled hops so the menu transition paints
   * between legs; the unload flush (`pagehide`/`beforeunload`) deliberately stays
   * synchronous because a paced chain may never run its hops before the process dies.
   * The player's last minute is durable before the menu paints either way.
   *
   * Gates, each of which is a real state this can be called from:
   *  - an arena run is ephemeral by contract (PQ-133 ruling 2) and must never reach a campaign slot;
   *  - a destructive restore in flight owns the route and is writing its own state;
   *  - dead or mid-jump the live world is not a truthful snapshot of a moment worth keeping —
   *    requestAutosave already refuses both, and this must not be the loophole that doesn't.
   */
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
      this._scheduleAutosaveWork(() => this._flushAutosave(job));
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

  /**
   * Browser task boundary for autosave hops. Tests replace this method with a deterministic queue.
   *
   * Prefer a prompt macrotask (setTimeout 0). Do NOT use requestIdleCallback with a 250ms timeout:
   * under crowded-flight main-thread pressure idle never arrives, so each hop starves for the full
   * deadline (~32 encode keys × 250ms can exceed SAVE_WORKER_TIMEOUT_MS and the perf sample window).
   * Retry (jump/pause busy) still backs off so we do not spin while the gate is closed; a calm-gate
   * retry passes its own delay (AUTOSAVE_CALM_RETRY_MS) so the hostile scan runs once per second.
   */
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

    // Test/tool callers may replace serialize() with a fully-authored envelope. Preserve that public
    // seam and the synchronous safe fallback; normal play uses keyed incremental capture below.
    if (this.serialize !== CANONICAL_SAVE_SERIALIZE) {
      const snapshotBoundary = this._captureSaveSnapshotBoundary();
      return this._captureLegacyAutosave(job, snapshotBoundary);
    }

    let plan;
    try { plan = this._saveCapturePlan(); }
    catch (error) { return this._failAutosave(job, 'invalid_capture_plan', null); }
    // Adapters must preserve the indexed [key, reader] array contract. A generator
    // has no length and would skip every reader, encoding checksum-valid empty data.
    if (!Array.isArray(plan) || plan.length === 0 || plan.some((row) => (
      !Array.isArray(row) || typeof row[0] !== 'string' || !row[0] || typeof row[1] !== 'function'
    ))) return this._failAutosave(job, 'invalid_capture_plan', null);
    const capture = {
      plan,
      data: {},
      hasPlayer: plan.some(([key]) => key === 'player'),
      restarts: 0,
      runEpoch: job.runEpoch,
      blockingSlices: [],
      blockingSamples: [],
      serializerTimings: [],
      serializeMs: 0,
      workerSetupMs: 0,
      workerDispatchMs: 0,
      workerRoundtripMs: 0,
      workerAttempts: 0,
      captureStartedAtMs: null,
      captureEndedAtMs: null,
      snapshotBoundary: null,
      descriptor: null,
    };
    job.capture = capture;
    return this._captureAutosaveSlice(job, capture);
  },

  _autosaveDescriptor() {
    return {
      fmt: FMT,
      version: CURRENT_VERSION,
      savedAt: new Date().toISOString(),
      playtimeS: Math.floor(this.state.meta.playtimeS || 0),
      slot: AUTOSAVE_SLOT,
    };
  },

  _captureAutosaveSlice(job, capture) {
    if (!this._autosaveJobCurrent(job) || capture.runEpoch !== this._runEpoch) return false;
    const state = this.state;
    const sector = state.world?.currentSectorId;
    const dock = state.ui?.dockedStationId ?? !!state.ui?.docked;
    if (!capture.cold || capture.sector !== sector || capture.dock !== dock) {
      // Never take a half-departed hold or an old sector's market cache along.
      capture.sector = sector;
      capture.dock = dock;
      capture.playerCapture = null;
      capture.cold = new Map();
      capture.markets = Object.create(null);
      capture.marketWork = this.registry?.get?.('economy')?.prepareAutosaveMarkets?.(capture.markets);
      capture.pending = capture.plan.filter(([key]) => COLD_SAVE_ROOTS.has(key) && coldRoot(state, key) != null);
    }
    const start = workNowMs();
    if (!Number.isFinite(capture.captureStartedAtMs)) capture.captureStartedAtMs = start;
    try {
      if (capture.pending.length || capture.marketWork) {
        const budget = Math.min(AUTOSAVE_SLICE_MS, PACED_FRAME_BUDGET_MS - pacedFrameSpend());
        do {
          if (capture.marketWork) {
            if (capture.marketWork.next().done) capture.marketWork = null;
          } else {
            const [key, read] = capture.pending.pop();
            const before = workNowMs();
            const value = read();
            capture.serializerTimings.push({ key, ms: workNowMs() - before });
            capture.cold.set(key, { value, sequence: this._dirtyJournal?.sequence, dropped: this._dirtyJournal?.dropped });
          }
        } while ((capture.marketWork || capture.pending.length) && workNowMs() - start < budget);
        const ms = workNowMs() - start;
        capture.serializeMs += ms;
        notePacedFrameSpend(ms);
        this._pushAutosaveSlice(capture, 'capture_cold', ms);
        this._scheduleAutosaveWork(() => this._captureAutosaveSlice(job, capture));
        return true;
      }

      // Only the collection copies can span ticks. The player scalars, all
      // physical records, mission targets and entropy belong to this final turn.
      if (capture.hasPlayer && this._shouldCapturePlayerIncrementally()) {
        const status = this._capturePlayerAutosaveSlice(job, capture);
        if (status !== 'complete') return status;
      }
      capture.snapshotBoundary = this._captureSaveSnapshotBoundary();
      capture.descriptor = this._autosaveDescriptor();
      const started = workNowMs();
      for (const [key, read] of capture.plan) {
        if (key === 'player' && capture.preparedPlayer) {
          capture.data.player = capture.preparedPlayer;
          continue;
        }
        const sample = workNowMs();
        const early = capture.cold.get(key);
        // The journal alone cannot prove a quiet section: some owners update
        // their plain bags in place. Reuse only an exact ordered projection.
        if (early && early.sequence === capture.snapshotBoundary.throughSequence
            && early.dropped === capture.snapshotBoundary.dropped
            && matchesColdRoot(coldRoot(state, key), early.value)) {
          capture.data[key] = early.value;
          continue;
        }
        if (key === 'economy') this._preparedMarkets = capture.markets;
        try { capture.data[key] = read(); }
        finally { if (key === 'economy') this._preparedMarkets = null; }
        const ms = workNowMs() - sample;
        capture.serializerTimings.push({ key, ms });
        if (ms > AUTOSAVE_HARD_SLICE_MS && !capture.slowSerializer) capture.slowSerializer = key;
      }
      capture.cold.clear();
      capture.markets = null;
      capture.captureEndedAtMs = workNowMs();
      const elapsed = capture.captureEndedAtMs - started;
      capture.serializeMs += elapsed;
      this._pushAutosaveSlice(capture, 'capture', elapsed);
      notePacedFrameSpend(elapsed);
      if (elapsed >= AUTOSAVE_FINAL_MS || pacedFrameSpend() >= PACED_FRAME_BUDGET_MS) {
        this._scheduleAutosaveWork(() => this._autosaveJobCurrent(job) && this._startAutosaveEncoding(job, capture));
        return true;
      }
    } catch (error) {
      capture.captureEndedAtMs = workNowMs();
      this._reportCaptureFailure(error, AUTOSAVE_SLOT);
      console.error('[save] autosave capture failed', error);
      return this._failAutosave(job, 'serialize_failed', capture, workNowMs() - start);
    }
    return this._startAutosaveEncoding(job, capture);
  },

  _shouldCapturePlayerIncrementally(player = this.state && this.state.player) {
    const ownedShips = player && Array.isArray(player.ownedShips) ? player.ownedShips : [];
    const moduleInventory = player && Array.isArray(player.moduleInventory) ? player.moduleInventory : [];
    return ownedShips.length + moduleInventory.length > PLAYER_INCREMENTAL_CAPTURE_THRESHOLD;
  },

  _beginPlayerAutosaveCapture(capture) {
    const player = this.state.player;
    const ownedShips = Array.isArray(player.ownedShips) ? player.ownedShips : [];
    const moduleInventory = Array.isArray(player.moduleInventory) ? player.moduleInventory : [];
    capture.playerCapture = {
      revision: Number.isSafeInteger(this._playerCollectionRevision) ? this._playerCollectionRevision : 0,
      ownedShipsSource: ownedShips,
      moduleInventorySource: moduleInventory,
      ownedShips: new Array(ownedShips.length),
      moduleInventory: new Array(moduleInventory.length),
      collection: 'ownedShips',
      index: 0,
      maxSliceMs: 0,
    };
    return capture.playerCapture;
  },

  _playerAutosaveCaptureCurrent(playerCapture) {
    const player = this.state && this.state.player;
    return !!(player && playerCapture
      && playerCapture.revision === this._playerCollectionRevision
      && player.ownedShips === playerCapture.ownedShipsSource
      && player.moduleInventory === playerCapture.moduleInventorySource
      && playerCapture.ownedShipsSource.length === playerCapture.ownedShips.length
      && playerCapture.moduleInventorySource.length === playerCapture.moduleInventory.length);
  },

  _restartPlayerAutosaveCapture(job, capture) {
    capture.restarts = (capture.restarts || 0) + 1;
    if (capture.restarts > PLAYER_CAPTURE_MAX_RESTARTS) {
      return this._failAutosave(job, 'player_capture_churn', capture);
    }
    this._beginPlayerAutosaveCapture(capture);
    this._scheduleAutosaveWork(() => this._captureAutosaveSlice(job, capture));
    return true;
  },

  _capturePlayerAutosaveSlice(job, capture) {
    if (!this._autosaveJobCurrent(job) || capture.runEpoch !== this._runEpoch) return false;
    let playerCapture = capture.playerCapture || this._beginPlayerAutosaveCapture(capture);
    if (!this._playerAutosaveCaptureCurrent(playerCapture)) {
      return this._restartPlayerAutosaveCapture(job, capture);
    }
    const started = workNowMs();
    if (!Number.isFinite(capture.captureStartedAtMs)) capture.captureStartedAtMs = started;
    let copied = 0;
    try {
      while (copied < PLAYER_CAPTURE_MAX_ITEMS_PER_SLICE) {
        const source = playerCapture.collection === 'ownedShips'
          ? playerCapture.ownedShipsSource : playerCapture.moduleInventorySource;
        const target = playerCapture.collection === 'ownedShips'
          ? playerCapture.ownedShips : playerCapture.moduleInventory;
        if (playerCapture.index >= source.length) {
          if (playerCapture.collection === 'ownedShips') {
            playerCapture.collection = 'moduleInventory';
            playerCapture.index = 0;
            continue;
          }
          break;
        }
        target[playerCapture.index] = clonePlain(source[playerCapture.index]);
        playerCapture.index++;
        copied++;
        if (workNowMs() - started >= AUTOSAVE_SLICE_MS) break;
      }
    } catch (error) {
      console.error('[save] incremental player capture failed', error);
      return this._failAutosave(job, 'serialize_failed', capture, workNowMs() - started);
    }
    const sliceMs = workNowMs() - started;
    capture.serializeMs += sliceMs;
    playerCapture.maxSliceMs = Math.max(playerCapture.maxSliceMs, sliceMs);
    this._pushAutosaveSlice(capture, 'capture_player', sliceMs);
    notePacedFrameSpend(sliceMs);
    if (sliceMs > AUTOSAVE_HARD_SLICE_MS && !capture.slowSerializer) capture.slowSerializer = 'player';
    if (!this._playerAutosaveCaptureCurrent(playerCapture)) {
      return this._restartPlayerAutosaveCapture(job, capture);
    }
    if (playerCapture.collection !== 'moduleInventory'
      || playerCapture.index < playerCapture.moduleInventorySource.length) {
      this._scheduleAutosaveWork(() => this._captureAutosaveSlice(job, capture));
      return true;
    }

    // Re-read every bounded scalar/nested player field in this final task. The collection revision
    // cannot change between this check and the remaining synchronous subsystem capture.
    capture.preparedPlayer = this._serializePlayer({
      ownedShips: playerCapture.ownedShips,
      moduleInventory: playerCapture.moduleInventory,
    });
    capture.serializerTimings.push({ key: 'player', ms: playerCapture.maxSliceMs });
    capture.playerCapture = null;
    return 'complete';
  },

  _startAutosaveEncoding(job, capture) {
    const setupStarted = workNowMs();
    const worker = this._checkoutSaveWorker();
    const setupMs = workNowMs() - setupStarted;
    capture.workerSetupMs += setupMs;
    this._pushAutosaveSlice(capture, 'encode_worker_setup', setupMs);
    // Timing is evidence, not a transaction precondition. A wall observation can include OS
    // preemption, and aborting after the block already happened only destroys save reliability.
    // The receipt carries the unchanged 8/12 ms targets and an explicit observed budget result.
    if (!worker) {
      this._scheduleAutosaveWork(() => this._encodeAutosaveFallback(job, capture));
      return true;
    }
    capture.workerAttempts++;
    const encoder = {
      worker,
      id: ++this._saveWorkerRequestId,
      entries: this._autosaveEncoderEntries(capture.data),
      index: 0,
      settled: false,
      timeout: null,
      runEpoch: job.runEpoch,
      roundtripStartedAtMs: nowMs(),
    };
    const fail = (failure = 'save_worker_failed', fallback = true) => {
      if (encoder.settled) return;
      encoder.settled = true;
      capture.workerRoundtripMs += Math.max(0, nowMs() - encoder.roundtripStartedAtMs);
      clearTimeout(encoder.timeout);
      this._releaseSaveWorker(worker);
      if (this._autosaveJobCurrent(job)) {
        if (fallback && capture.workerAttempts < 2) {
          this._scheduleAutosaveWork(() => this._startAutosaveEncoding(job, capture));
        } else if (fallback) {
          this._scheduleAutosaveWork(() => this._encodeAutosaveFallback(job, capture));
        }
        else this._failAutosave(job, failure, capture);
      }
    };
    worker.onmessage = (event) => {
      const message = event && event.data;
      // A bounded encode that refused its envelope carries a named reason — fall back to the
      // sync lane with the same data so the reason (not a phantom worker error) is the receipt,
      // unless the sync lane would write it anyway, in which case the bound IS the answer.
      if (message && message.id === encoder.id && message.type === 'encoded' && message.ok === false) {
        return fail(message.reason || 'save_size_limit', false);
      }
      if (!message || message.id !== encoder.id || message.type !== 'encoded'
        || typeof message.json !== 'string') return fail('save_worker_failed');
      encoder.settled = true;
      capture.workerRoundtripMs += Math.max(0, nowMs() - encoder.roundtripStartedAtMs);
      clearTimeout(encoder.timeout);
      this._releaseSaveWorker(worker, { reusable: true });
      if (!this._autosaveJobCurrent(job)) return;
      const envelope = { ...capture.descriptor, checksum: message.checksum, data: capture.data };
      this._beginAutosaveTransaction(job, {
        envelope,
        json: message.json,
        serializeMs: capture.serializeMs,
        stringifyMs: Number(message.workerCpuMs) || 0,
        blockingSlices: capture.blockingSlices,
        blockingSamples: capture.blockingSamples,
        serializerTimings: capture.serializerTimings,
        slowSerializer: capture.slowSerializer || null,
        workerSetupMs: capture.workerSetupMs,
        workerDispatchMs: capture.workerDispatchMs,
        workerRoundtripMs: capture.workerRoundtripMs,
        captureStartedAtMs: capture.captureStartedAtMs,
        captureEndedAtMs: capture.captureEndedAtMs,
        snapshotBoundary: capture.snapshotBoundary,
      });
    };
    worker.onerror = () => fail('save_worker_failed');
    worker.__spacefaceSaveSupersede = () => fail('superseded', false);
    encoder.timeout = setTimeout(() => fail('save_worker_timeout'), SAVE_WORKER_TIMEOUT_MS);
    const started = workNowMs();
    // The header summary rides the descriptor (the autosave descriptor predates the
    // captured data); stamp it now that the capture is complete, before the worker
    // encodes the blob from this descriptor.
    capture.descriptor.summary = buildSlotSummary({
      data: capture.data, state: this.state, playtimeS: capture.descriptor.playtimeS,
    });
    try { worker.postMessage({ id: encoder.id, type: 'encode_begin', payload: { descriptor: capture.descriptor } }); }
    catch (error) { fail(); return true; }
    const beginDispatchMs = workNowMs() - started;
    capture.workerDispatchMs += beginDispatchMs;
    this._pushAutosaveSlice(capture, 'encode_begin_dispatch', beginDispatchMs);
    this._scheduleAutosaveWork(() => this._postAutosaveEncodeParts(job, capture, encoder, fail));
    return true;
  },

  _autosaveEncoderEntries(data) {
    const entries = [];
    for (const [key, value] of Object.entries(data || {})) {
      if (key !== 'player' || !this._shouldCapturePlayerIncrementally(value)) {
        const bag = autosaveBagEntriesFor(key, value);
        if (bag) entries.push(...bag);
        else entries.push([key, value]);
        continue;
      }
      const base = {};
      // The serialized record's own key order, collections included: serializePlayerRecord
      // keeps ownedShips/moduleInventory at their in-place positions, so the worker rebuilds
      // against this order or the two encode lanes serialize identical state to different
      // bytes (Object.assign onto a single base would move both collections to end-of-record).
      const order = [];
      for (const playerKey in value) {
        order.push(playerKey);
        if (playerKey === 'ownedShips' || playerKey === 'moduleInventory') continue;
        base[playerKey] = value[playerKey];
      }
      const ownedShips = Array.isArray(value.ownedShips) ? value.ownedShips : [];
      const moduleInventory = Array.isArray(value.moduleInventory) ? value.moduleInventory : [];
      entries.push({
        type: 'encode_player_begin',
        payload: {
          base,
          order,
          ownedShipsLength: ownedShips.length,
          moduleInventoryLength: moduleInventory.length,
        },
      });
      for (let start = 0; start < ownedShips.length; start += PLAYER_OWNED_SHIPS_ENCODE_CHUNK) {
        entries.push({
          type: 'encode_player_part', collection: 'ownedShips', source: ownedShips,
          start, end: Math.min(ownedShips.length, start + PLAYER_OWNED_SHIPS_ENCODE_CHUNK),
        });
      }
      for (let start = 0; start < moduleInventory.length; start += PLAYER_MODULE_INVENTORY_ENCODE_CHUNK) {
        entries.push({
          type: 'encode_player_part', collection: 'moduleInventory', source: moduleInventory,
          start, end: Math.min(moduleInventory.length, start + PLAYER_MODULE_INVENTORY_ENCODE_CHUNK),
        });
      }
    }
    return entries;
  },

  _beginRunEpoch(_reason = 'run') {
    this._loggedTemporarySave = false;
    if (this.state && this.state.save) this.state.save.lastRecovery = null;
    this._cancelCeresEntityReferenceRestore();
    this._cancelCeresAttachmentRestore();
    this._cancelActiveAutosave('superseded');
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
    this._lastSaveSnapshotBoundary = null;
    const workers = this._activeSaveWorkers ? [...this._activeSaveWorkers] : [];
    for (const worker of workers) {
      try {
        if (typeof worker.__spacefaceSaveSupersede === 'function') worker.__spacefaceSaveSupersede();
        else worker.terminate();
      } catch (error) {}
    }
    return this._runEpoch;
  },

  _beginRestoreSequence() {
    this._cancelCeresEntityReferenceRestore();
    this._cancelCeresAttachmentRestore();
    this._cancelActiveAutosave('superseded');
    this._openingAutosaveRequested = false;
    const previous = Number.isSafeInteger(this._restoreSequence) ? this._restoreSequence : 0;
    this._restoreSequence = previous + 1;
    const workers = this._activeSaveWorkers ? [...this._activeSaveWorkers] : [];
    for (const worker of workers) {
      try {
        if (typeof worker.__spacefaceSaveSupersede === 'function') worker.__spacefaceSaveSupersede();
        else worker.terminate();
      } catch (error) {}
    }
    return this._restoreSequence;
  },

  _cancelActiveAutosave(reason = 'superseded', options = {}) {
    const active = this._activeAutosaveTransaction;
    const job = active && active.job || this._activeAutosaveJob || this._autosavePending;
    this._autosavePending = null;
    if (!job) return false;
    if (active && !active.tx.finished) {
      active.tx.cancelReason = reason;
      if (active.tx.primaryWritten && !active.tx.rollbackDone) {
        // An explicit write supersedes synchronously: restoring on a later hop would let the
        // superseding paced chain read the dead transaction's bytes as its previous
        // generation — and then either concede against the mid-flight restore or rotate a
        // stale pair. Run the single bounded restore now so the slot is final before the
        // new writer looks at it.
        if (options.immediate === true) {
          return this._runAutosaveRollback(active.job, active.snapshot, active.tx, reason);
        }
        return this._scheduleAutosaveRollback(active.job, active.snapshot, active.tx, reason);
      }
      return this._finishAutosaveTransaction(active.job, active.snapshot, active.tx, {
        ok: false,
        reason,
      });
    }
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

  // One encode-part post: [key, value] tuples ride 'encode_part'; the sectioned bags and the
  // chunked player payload ride their own types. Shared by the autosave posting loop and the
  // paced-save encode rpc so both speak exactly one wire protocol.
  _postSaveEncodeEntry(worker, id, entry) {
    if (Array.isArray(entry)) {
      const [key, value] = entry;
      worker.postMessage({ id, type: 'encode_part', payload: { key, value } });
      return;
    }
    if (entry.type === 'encode_player_begin') {
      worker.postMessage({ id, type: entry.type, payload: entry.payload });
      return;
    }
    if (entry.type === 'encode_bag_begin') {
      worker.postMessage({
        id,
        type: 'encode_bag_begin',
        payload: { key: entry.key, kind: entry.kind, length: entry.length },
      });
      return;
    }
    if (entry.type === 'encode_bag_part') {
      worker.postMessage({
        id,
        type: 'encode_bag_part',
        payload: { key: entry.key, start: entry.start, items: entry.source.slice(entry.start, entry.end) },
      });
      return;
    }
    worker.postMessage({
      id,
      type: 'encode_player_part',
      payload: {
        collection: entry.collection,
        start: entry.start,
        items: entry.source.slice(entry.start, entry.end),
      },
    });
  },

  // Paced manual saves share the autosave worker's single-pass encoder and
  // encode_begin/part/finish
  // protocol the autosave lane posts. Resolves {ok:true, json, checksum, gz, workerCpuMs};
  // {ok:false, reason} carries either a named bound verdict the caller must honor verbatim
  // (save_size_limit etc.) or an infra failure it falls back from ('no_worker',
  // 'save_worker_*', 'post_failed', 'superseded').
  _encodeEnvelopeViaWorker(descriptor, data) {
    const worker = this._checkoutSaveWorker();
    if (!worker) return Promise.resolve({ ok: false, reason: 'no_worker' });
    const runEpoch = this._runEpoch;
    const encoder = {
      id: ++this._saveWorkerRequestId,
      entries: this._autosaveEncoderEntries(data),
      index: 0,
      settled: false,
      timeout: null,
      finishPosted: false,
    };
    return new Promise((resolve) => {
      const settle = (result, reusable = false) => {
        if (encoder.settled) return;
        encoder.settled = true;
        clearTimeout(encoder.timeout);
        this._releaseSaveWorker(worker, { reusable });
        resolve(result);
      };
      const drive = () => {
        if (encoder.settled) return;
        if (runEpoch !== this._runEpoch) return settle({ ok: false, reason: 'superseded' });
        const started = workNowMs();
        let posted = 0;
        let lastPostMs = 0;
        try {
          while (encoder.index < encoder.entries.length) {
            const elapsed = workNowMs() - started;
            if (posted > 0 && elapsed + lastPostMs >= AUTOSAVE_TARGET_SLICE_MS) break;
            const entry = encoder.entries[encoder.index++];
            const postStarted = workNowMs();
            this._postSaveEncodeEntry(worker, encoder.id, entry);
            lastPostMs = workNowMs() - postStarted;
            posted++;
          }
          if (encoder.index >= encoder.entries.length && !encoder.finishPosted) {
            const elapsed = workNowMs() - started;
            if (posted > 0 && elapsed + lastPostMs >= AUTOSAVE_TARGET_SLICE_MS) {
              this._scheduleAutosaveWork(drive);
              return;
            }
            worker.postMessage({ id: encoder.id, type: 'encode_finish' });
            encoder.finishPosted = true;
          }
        } catch (error) { return settle({ ok: false, reason: 'post_failed' }); }
        if (encoder.index < encoder.entries.length) this._scheduleAutosaveWork(drive);
      };
      worker.onmessage = (event) => {
        const message = event && event.data;
        if (!message || message.id !== encoder.id || message.type !== 'encoded') {
          return settle({ ok: false, reason: 'save_worker_failed' });
        }
        // A bounded encode that refused its envelope carries the named reason — that verdict
        // IS the answer the caller reports, not a transport fault the sync lane re-derives.
        // The worker's bounded failures carry limit/actual like the sync lane's — forward them
        // so the receipt names the bound it tripped instead of a bare reason.
        if (message.ok === false) return settle({
          ok: false,
          reason: message.reason || 'save_size_limit',
          ...(message.limit != null ? { limit: message.limit } : {}),
          ...(message.actual != null ? { actual: message.actual } : {}),
        });
        if (typeof message.json !== 'string') return settle({ ok: false, reason: 'save_worker_failed' });
        settle({
          ok: true,
          json: message.json,
          checksum: message.checksum,
          gz: message.gz === true,
          workerCpuMs: Number(message.workerCpuMs) || 0,
        }, true);
      };
      worker.onerror = () => settle({ ok: false, reason: 'save_worker_failed' });
      worker.__spacefaceSaveSupersede = () => settle({ ok: false, reason: 'superseded' });
      encoder.timeout = setTimeout(
        () => settle({ ok: false, reason: 'save_worker_timeout' }), SAVE_WORKER_TIMEOUT_MS);
      try {
        worker.postMessage({ id: encoder.id, type: 'encode_begin', payload: { descriptor } });
      } catch (error) { return settle({ ok: false, reason: 'post_failed' }); }
      this._scheduleAutosaveWork(drive);
    });
  },

  _postAutosaveEncodeParts(job, capture, encoder, fail) {
    if (!this._autosaveJobCurrent(job) || encoder.runEpoch !== this._runEpoch) {
      fail('superseded', false);
      return false;
    }
    if (encoder.settled) return false;
    // Batch multiple encode_part posts in one scheduled callback while the synchronous wall stays
    // under AUTOSAVE_TARGET_SLICE_MS. Always post at least one key; defer encode_finish when the
    // current task has already consumed the next post's observed headroom.
    // Never relax AUTOSAVE_HARD_SLICE_MS — a single oversized clone still reports raw telemetry.
    const started = workNowMs();
    let posted = 0;
    let lastPostMs = 0;
    let postedPlayerPart = false;
    try {
      while (encoder.index < encoder.entries.length) {
        const elapsed = workNowMs() - started;
        // Reserve the last observed structured-clone cost before starting another post. Checking
        // elapsed alone can admit two stable 6ms posts and turn an 8ms-target task into a >12ms one.
        if (posted > 0 && elapsed + lastPostMs >= AUTOSAVE_TARGET_SLICE_MS) break;
        const entry = encoder.entries[encoder.index++];
        const postStarted = workNowMs();
        if (!Array.isArray(entry)) postedPlayerPart = true;
        this._postSaveEncodeEntry(encoder.worker, encoder.id, entry);
        lastPostMs = workNowMs() - postStarted;
        posted++;
      }
      if (encoder.index >= encoder.entries.length && !encoder.finishPosted) {
        const elapsed = workNowMs() - started;
        if (posted > 0 && elapsed + lastPostMs >= AUTOSAVE_TARGET_SLICE_MS) {
          encoder.finishPending = true;
        } else {
          encoder.worker.postMessage({ id: encoder.id, type: 'encode_finish' });
          encoder.finishPosted = true;
          encoder.finishPending = false;
        }
      }
    } catch (error) {
      const errorSliceMs = workNowMs() - started;
      capture.workerDispatchMs += errorSliceMs;
      this._pushAutosaveSlice(capture, 'encode_part_dispatch_error', errorSliceMs);
      fail();
      return false;
    }
    const sliceMs = workNowMs() - started;
    capture.workerDispatchMs += sliceMs;
    this._pushAutosaveSlice(capture,
      postedPlayerPart ? 'encode_player_dispatch'
        : (posted > 0 ? 'encode_part_dispatch' : 'encode_finish_dispatch'), sliceMs);
    if (encoder.index < encoder.entries.length || encoder.finishPending) {
      this._scheduleAutosaveWork(() => this._postAutosaveEncodeParts(job, capture, encoder, fail));
    }
    return true;
  },

  _encodeAutosaveFallback(job, capture) {
    if (!this._autosaveJobCurrent(job)) return false;
    const started = workNowMs();
    let encoded;
    capture.descriptor.summary = buildSlotSummary({
      data: capture.data, state: this.state, playtimeS: capture.descriptor.playtimeS,
    });
    try { encoded = encodeSavePayload({ descriptor: capture.descriptor, data: capture.data }); }
    catch (error) { return this._failAutosave(job, 'stringify_failed', capture, workNowMs() - started); }
    // FB-093 — the same write bound the worker lane enforces: an over-limit envelope fails
    // with the preflight reason instead of landing truncated under the quota.
    const bound = preflightSaveImport({ data: capture.data });
    if (!bound.ok) {
      return this._failAutosave(job, bound.reason, capture, workNowMs() - started);
    }
    if (saveImportByteLength(encoded.json) > SAVE_WRITE_MAX_BYTES) {
      return this._failAutosave(job, 'save_size_limit', capture, workNowMs() - started);
    }
    const encodeMs = workNowMs() - started;
    if (encodeMs > AUTOSAVE_HARD_SLICE_MS) {
      capture.slowSerializer = 'sync_encode_fallback';
    }
    const snapshot = {
      envelope: { ...capture.descriptor, checksum: encoded.checksum, data: capture.data },
      json: encoded.json,
      snapshotBoundary: capture.snapshotBoundary,
      serializeMs: capture.serializeMs,
      stringifyMs: encodeMs,
      blockingSlices: [...capture.blockingSlices, encodeMs],
      blockingSamples: [...capture.blockingSamples, { phase: 'sync_encode_fallback', ms: encodeMs }],
      serializerTimings: capture.serializerTimings,
      slowSerializer: capture.slowSerializer || null,
      workerSetupMs: capture.workerSetupMs,
      workerDispatchMs: capture.workerDispatchMs,
      workerRoundtripMs: capture.workerRoundtripMs,
      captureStartedAtMs: capture.captureStartedAtMs,
      captureEndedAtMs: capture.captureEndedAtMs,
    };
    // No worker means validation cannot be moved safely. Keep the existing transactional sync path
    // as a correctness fallback and isolate it in its own task.
    this._scheduleAutosaveWork(() => this._commitAutosaveSnapshot(job, snapshot));
    return true;
  },

  _captureLegacyAutosave(job, snapshotBoundary = null) {

    const sliceStarted = workNowMs();
    let envelope;
    let json;
    let serializeMs = 0;
    let stringifyMs = 0;
    try {
      const serializeStarted = workNowMs();
      const encoding = {};
      envelope = this.serialize(AUTOSAVE_SLOT, encoding);
      serializeMs = workNowMs() - serializeStarted;
      // FB-093 — one write bound for every lane: over-limit fails, never truncates.
      const bound = preflightSaveImport(envelope);
      if (!bound.ok) {
        return this._failAutosave(job, bound.reason, null, workNowMs() - sliceStarted);
      }
      const stringifyStarted = workNowMs();
      json = stringifySaveEnvelope(envelope, encoding.dataJson);
      stringifyMs = workNowMs() - stringifyStarted;
      if (saveImportByteLength(json) > SAVE_WRITE_MAX_BYTES) {
        return this._failAutosave(job, 'save_size_limit', null, workNowMs() - sliceStarted);
      }
    } catch (err) {
      this._reportCaptureFailure(err, AUTOSAVE_SLOT);
      console.error('[save] autosave snapshot failed', err);
      const snapshotSliceMs = workNowMs() - sliceStarted;
      const timing = this._saveTiming({
        slot: AUTOSAVE_SLOT, reason: job.reason, autosave: true, started: job.requestedAt,
        serializeMs, stringifyMs, ok: false, failure: 'serialize_failed',
        blockingSlicesMs: [snapshotSliceMs],
      });
      this._autosaveInFlight = false;
      if (this._activeAutosaveJob === job) this._activeAutosaveJob = null;
      return this._publishSaveResult(AUTOSAVE_SLOT, null, { ok: false }, timing);
    }
    const snapshot = {
      envelope,
      json,
      snapshotBoundary,
      serializeMs,
      stringifyMs,
      blockingSliceMs: workNowMs() - sliceStarted,
      blockingSlices: [workNowMs() - sliceStarted],
    };
    try {
      this._scheduleAutosaveWork(() => this._commitAutosaveSnapshot(job, snapshot));
      return true;
    } catch (err) {
      const timing = this._saveTiming({
        slot: AUTOSAVE_SLOT, reason: job.reason, autosave: true, started: job.requestedAt,
        serializeMs, stringifyMs, ok: false, failure: 'schedule_failed',
        blockingSlicesMs: [snapshot.blockingSliceMs],
      });
      this._autosaveInFlight = false;
      if (this._activeAutosaveJob === job) this._activeAutosaveJob = null;
      return this._publishSaveResult(AUTOSAVE_SLOT, null, { ok: false }, timing);
    }
  },

  async _commitAutosaveSnapshot(job, snapshot) {
    if (!job || !snapshot || !this._autosaveInFlight || this._activeAutosaveJob !== job) return false;
    if (this._restoring || !this._writeOwnerCurrent(job)) {
      const timing = this._saveTiming({
        slot: AUTOSAVE_SLOT, reason: job.reason, autosave: true, started: job.requestedAt,
        serializeMs: snapshot.serializeMs, stringifyMs: snapshot.stringifyMs,
        ok: false, failure: 'superseded', blockingSlicesMs: snapshot.blockingSlices || [snapshot.blockingSliceMs, 0],
      });
      this._autosaveInFlight = false;
      if (this._activeAutosaveJob === job) this._activeAutosaveJob = null;
      return this._publishSaveResult(AUTOSAVE_SLOT, null, { ok: false }, timing);
    }

    // The previous-generation verify is a whole-ledger prepare — run it on the paced lane
    // (yielded twin when this no-worker commit exists precisely because the worker refused)
    // instead of inside _writeSlot's scheduled task. A read failure defers to _writeSlot's
    // own read, which returns read_failed identically.
    let previousRaw;
    try { previousRaw = localStorage.getItem(LS_PREFIX + AUTOSAVE_SLOT); }
    catch (error) { previousRaw = undefined; }
    let previousPrepared = previousRaw
      ? this._cachedPreparedEnvelope(previousRaw)
        || await this._prepareEnvelopeStringAsync(previousRaw).catch(() => null)
      : null;
    // The async prepare only yields for plain envelopes — a gzip-compacted previous generation
    // (the normal stored form wherever CompressionStream exists) still deserves its recovery
    // rotation, so this lane pays the same bounded sync decode the paced chain does at
    // _runPacedSaveChain rather than hand _writeSlot a truthy-but-failed verdict that skips
    // both its own re-prepare and the rotation.
    if (previousPrepared && previousPrepared.reason === 'compressed_envelope') {
      previousPrepared = this._prepareEnvelopeForWriter(previousRaw);
    }
    if (previousPrepared) this._rememberPreparedEnvelope(previousRaw, previousPrepared);
    const historyCandidate = previousPrepared?.ok ? this._autosaveHistoryCandidate(previousRaw) : null;
    const historyRaw = historyCandidate ? await this._validatedAutosaveHistory(historyCandidate) : null;
    // Liveness re-check after the paced prepare: a restore/run boundary crossed during
    // the await already cancelled this job and published its own terminal receipt —
    // finish quietly instead of writing over the newer generation.
    if (!this._autosaveInFlight || this._activeAutosaveJob !== job) return false;
    if (this._restoring || !this._writeOwnerCurrent(job)) {
      const timing = this._saveTiming({
        slot: AUTOSAVE_SLOT, reason: job.reason, autosave: true, started: job.requestedAt,
        serializeMs: snapshot.serializeMs, stringifyMs: snapshot.stringifyMs,
        ok: false, failure: 'superseded', blockingSlicesMs: snapshot.blockingSlices || [snapshot.blockingSliceMs, 0],
      });
      this._autosaveInFlight = false;
      if (this._activeAutosaveJob === job) this._activeAutosaveJob = null;
      return this._publishSaveResult(AUTOSAVE_SLOT, null, { ok: false }, timing);
    }

    const writeStarted = workNowMs();
    const write = this._writeSlot(AUTOSAVE_SLOT, snapshot.envelope, {
      json: snapshot.json,
      stringifyMs: snapshot.stringifyMs,
      historyRaw,
      ...(previousRaw !== undefined ? { previousRaw, previousPrepared } : {}),
    });
    const writeSliceMs = workNowMs() - writeStarted;
    const timing = this._saveTiming({
      slot: AUTOSAVE_SLOT,
      reason: job.reason,
      autosave: true,
      started: job.requestedAt,
      serializeMs: snapshot.serializeMs,
      writeMs: writeSliceMs,
      stringifyMs: snapshot.stringifyMs,
      storageMs: write.storageMs,
      indexMs: write.indexMs,
      bytes: write.bytes,
      ok: !!write.ok,
      failure: write.reason || null,
      blockingSlicesMs: [...(snapshot.blockingSlices || [snapshot.blockingSliceMs]), writeSliceMs],
    });
    const ok = this._publishSaveResult(AUTOSAVE_SLOT, snapshot.envelope, write, timing);
    if (ok) {
      this._acknowledgeSaveSnapshotBoundary(snapshot.snapshotBoundary);
      const completedAt = nowMs();
      this._lastAutosaveAt = completedAt;
      this._lastAutosavePlaytime = this.state.meta.playtimeS;
      this.state.save.lastAutosaveAt = completedAt;
    }
    this._autosaveInFlight = false;
    if (this._activeAutosaveJob === job) this._activeAutosaveJob = null;
    return ok;
  },

  _autosaveJobCurrent(job) {
    return !!(job && this._autosaveInFlight
      && job.generation === this._autosaveGeneration
      && job.runEpoch === this._runEpoch);
  },

  _trackSaveWorker(worker) {
    if (!worker) return null;
    if (!this._activeSaveWorkers) this._activeSaveWorkers = new Set();
    if (worker.__spacefaceSaveWorkerTracked) {
      this._activeSaveWorkers.add(worker);
      return worker;
    }
    const originalTerminate = typeof worker.terminate === 'function'
      ? worker.terminate.bind(worker) : () => {};
    const owner = this;
    let disposed = false;
    worker.terminate = () => {
      if (disposed) return;
      disposed = true;
      try { originalTerminate(); }
      finally {
        owner._activeSaveWorkers && owner._activeSaveWorkers.delete(worker);
      }
    };
    worker.__spacefaceSaveWorkerTracked = true;
    this._activeSaveWorkers.add(worker);
    return worker;
  },

  _createSaveWorker() {
    if (typeof Worker !== 'function') return null;
    try {
      const worker = new Worker(runtimeWorkerUrl('save', import.meta.url), {
        type: 'module', name: 'spaceface-save',
      });
      return this._trackSaveWorker(worker);
    } catch {
      return null;
    }
  },

  // One warm worker serves sequential save requests: Continue's prepare, later validates, and
  // chunked encodes reuse it instead of spinning up a new worker each time. A busy
  // warm worker never queues — a concurrent request still gets its own fresh worker.
  _checkoutSaveWorker() {
    const warm = this._warmSaveWorker;
    if (warm && this._activeSaveWorkers && this._activeSaveWorkers.has(warm)
      && !warm.__spacefaceSaveBusy) {
      warm.__spacefaceSaveBusy = true;
      return warm;
    }
    if (warm && (!this._activeSaveWorkers || !this._activeSaveWorkers.has(warm))) {
      this._warmSaveWorker = null; // swept by an epoch/restore boundary — forget it
    }
    const worker = this._trackSaveWorker(this._createSaveWorker());
    if (worker) worker.__spacefaceSaveBusy = true;
    return worker;
  },

  // FB-094 — the mirror of checkout: a worker that delivered its real response is quiescent
  // enough to stay warm for the next request; a superseded/timed-out/errored worker may still
  // post its stale answer, which the next request would read as its own failure — terminate
  // instead of pooling it.
  _releaseSaveWorker(worker, { reusable = false } = {}) {
    if (!worker) return;
    worker.__spacefaceSaveSupersede = null;
    worker.__spacefaceSaveBusy = false;
    if (reusable && this._warmSaveWorker === worker) return; // already the hot one
    if (reusable && (!this._warmSaveWorker
      || !this._activeSaveWorkers || !this._activeSaveWorkers.has(this._warmSaveWorker))) {
      this._warmSaveWorker = worker; // promote the survivor rather than spawn again
      return;
    }
    try { worker.terminate(); } catch (error) {}
    if (this._warmSaveWorker === worker) this._warmSaveWorker = null;
  },

  _requestSaveWorker(type, payload, onResult, onFailure, options = {}) {
    const worker = this._checkoutSaveWorker();
    if (!worker) return false;
    const id = ++this._saveWorkerRequestId;
    const roundtripStartedAtMs = nowMs();
    let settled = false;
    const finish = (callback, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      // Only a worker that delivered its real response is quiescent enough to stay warm.
      this._releaseSaveWorker(worker, { reusable: callback === onResult });
      if (typeof options.onRoundtrip === 'function') {
        try { options.onRoundtrip(Math.max(0, nowMs() - roundtripStartedAtMs)); } catch (error) {}
      }
      callback(value);
    };
    const timeout = setTimeout(() => finish(onFailure, new Error('save_worker_timeout')),
      Number.isFinite(options.timeoutMs) && options.timeoutMs > 0 ? options.timeoutMs : SAVE_WORKER_TIMEOUT_MS);
    worker.__spacefaceSaveSupersede = () => finish(onFailure, new Error('superseded'));
    worker.onmessage = (event) => {
      const message = event && event.data;
      if (!message || message.id !== id || message.type === 'error') {
        finish(onFailure, new Error(message && message.reason || 'save_worker_failed'));
        return;
      }
      finish(onResult, message);
    };
    worker.onerror = () => finish(onFailure, new Error('save_worker_failed'));
    const recordSlice = (phase, started) => {
      if (typeof options.onSlice !== 'function') return;
      try { options.onSlice(phase, workNowMs() - started); } catch (error) {}
    };
    if (type === 'validate' && payload && typeof payload.raw === 'string'
      && payload.raw.length > SAVE_VALIDATION_CHUNK_CHARS) {
      try {
        worker.postMessage({
          id,
          type: 'validate_begin',
          payload: { currentVersion: payload.currentVersion },
        });
      } catch (error) {
        finish(onFailure, error);
        return true;
      }
      let offset = 0;
      const postNextChunk = () => {
        if (settled) return;
        // Bounded multi-chunk batch: keep posting validate_part while under the 8ms target so a
        // large previous/readback envelope does not spend one hop per 8KB under main-thread load.
        const started = workNowMs();
        try {
          let postedParts = 0;
          let lastPartMs = 0;
          while (offset < payload.raw.length) {
            const elapsed = workNowMs() - started;
            if (postedParts > 0 && elapsed + lastPartMs >= AUTOSAVE_TARGET_SLICE_MS) break;
            const end = Math.min(payload.raw.length, offset + SAVE_VALIDATION_CHUNK_CHARS);
            const partStarted = workNowMs();
            worker.postMessage({
              id,
              type: 'validate_part',
              payload: { chunk: payload.raw.slice(offset, end) },
            });
            lastPartMs = workNowMs() - partStarted;
            offset = end;
            postedParts++;
          }
          if (offset < payload.raw.length) {
            recordSlice('validate_chunk_dispatch', started);
            this._scheduleAutosaveWork(postNextChunk);
            return;
          }
          const elapsed = workNowMs() - started;
          if (postedParts > 0
            && elapsed + lastPartMs >= AUTOSAVE_TARGET_SLICE_MS) {
            recordSlice('validate_chunk_dispatch', started);
            this._scheduleAutosaveWork(() => {
              if (settled) return;
              const finishStarted = workNowMs();
              try {
                worker.postMessage({ id, type: 'validate_finish' });
                recordSlice('validate_finish_dispatch', finishStarted);
              } catch (error) {
                recordSlice('validate_dispatch_error', finishStarted);
                finish(onFailure, error);
              }
            });
            return;
          }
          worker.postMessage({ id, type: 'validate_finish' });
          recordSlice(postedParts > 0 ? 'validate_chunk_dispatch' : 'validate_finish_dispatch', started);
        } catch (error) {
          recordSlice('validate_dispatch_error', started);
          finish(onFailure, error);
        }
      };
      this._scheduleAutosaveWork(postNextChunk);
    } else {
      try {
        if (options.transfer) worker.postMessage({ id, type, payload }, options.transfer);
        else worker.postMessage({ id, type, payload });
      }
      catch (error) { finish(onFailure, error); }
    }
    return true;
  },

  _beginAutosaveTransaction(job, snapshot) {
    if (!this._autosaveJobCurrent(job)) return false;
    installSaveStoreWriteTracking();
    const tx = {
      generationBefore: _saveStoreGeneration,
      indexCache: this._slotIndexCache,
      runEpoch: job.runEpoch,
      slices: [...(snapshot.blockingSlices || [])],
      blockingSamples: [...(snapshot.blockingSamples || [])],
      previousRaw: null,
      previousValid: false,
      previousSavedAt: null,
      backupMs: 0,
      storageMs: 0,
      readbackMs: 0,
      verifyMs: 0,
      indexMs: 0,
      workerRoundtripMs: Number(snapshot.workerRoundtripMs) || 0,
      primaryWritten: false,
      // Final disposition of the recovery key for the mirror patch _finishAutosaveTransaction
      // assembles — the same bookkeeping _writeSlot keeps as backupCreated/recoveryGone.
      recoveryWritten: false,
      recoveryGone: false,
      oldestWritten: null,
      rollbackScheduled: false,
      rollbackDone: false,
      cancelReason: null,
      finished: false,
    };
    this._activeAutosaveTransaction = { job, snapshot, tx };
    this._scheduleAutosaveWork(() => this._tryWorkerAutosave(job, snapshot, tx));
    return true;
  },

  async _tryWorkerAutosave(job, snapshot, tx) {
    const primaryKey = LS_PREFIX + AUTOSAVE_SLOT;
    const pointerKey = SAVE_POINTER_PREFIX + AUTOSAVE_SLOT;
    const fail = reason => this._finishAutosaveTransaction(job, snapshot, tx, { ok: false, reason });
    const fallback = () => this._autosaveReadPrevious(job, snapshot, tx);
    if (!this._autosaveTransactionCurrent(job, snapshot, tx)) return false;
    if (!this._writeOwnerCurrent(job)) return fail('superseded');
    // Unsupported storage retains the legacy writer and its quota recovery.
    try { if (typeof Worker !== 'function' || !globalThis.indexedDB) return fallback(); }
    catch { return fallback(); }

    let previous, legacy;
    try {
      previous = localStorage.getItem(pointerKey);
      legacy = previous == null ? localStorage.getItem(primaryKey) : null;
    } catch { return fail('read_failed'); }
    const history = autosavePointers(previous);
    const pinned = history[0];
    if (previous && !pinned) return fallback();
    if (previous && this._pointerBodies?.get(primaryKey)?.record !== previous) {
      await this._primePointerBodies();
      if (!this._autosaveTransactionCurrent(job, snapshot, tx)) return false;
      if (!this._writeOwnerCurrent(job)) return fail('superseded');
    }
    const previousRaw = this._pointerBodies?.get(primaryKey)?.raw ?? legacy;
    if (newerSaveCard(AUTOSAVE_SLOT, previousRaw)) return fail('newer_version');

    const start = workNowMs();
    const result = await this._blobStoreRequest('rotate', {
      slot: AUTOSAVE_SLOT, raw: snapshot.json, prevGeneration: pinned?.generation ?? 0,
    });
    tx.workerRoundtripMs += workNowMs() - start;
    if (!this._autosaveTransactionCurrent(job, snapshot, tx)) return false;
    if (!this._writeOwnerCurrent(job)) return fail('superseded');
    const receipt = makePointer(result);
    if (!receipt || receipt.slot !== AUTOSAVE_SLOT) return fallback();
    const prior = result.unchanged ? history.slice(1) : history;
    const record = JSON.stringify({ ...receipt, recovery: prior[0], older: prior[1] });
    const candidate = { record, previous, legacy };
    let publication;
    try {
      publication = localStorage.publishAutosavePointer
        ? await localStorage.publishAutosavePointer(candidate)
        : publishAutosavePointer(localStorage, candidate);
    } catch { return fail('write_failed'); }
    if (!this._autosaveTransactionCurrent(job, snapshot, tx)) return false;
    if (!this._writeOwnerCurrent(job)) return fail('superseded');
    if (!publication?.ok) return fail(publication?.reason || 'write_failed');
    if (localStorage.getItem(pointerKey) !== record) return fail('superseded');

    // The durable pointer is now the sole authority. Keep its three immutable
    // strings by reference for cards, export, recovery and ordinary Continue.
    const cache = this._pointerBodies || (this._pointerBodies = new Map());
    const recoveryKey = RECOVERY_PREFIX + AUTOSAVE_SLOT;
    const put = (key, raw) => {
      if (raw) cache.set(key, { record, raw, pointerKey });
      else cache.delete(key);
    };
    const recovery = cache.get(recoveryKey)?.raw;
    const old = cache.get(OLDER_AUTOSAVE_KEY)?.raw;
    tx.pointerRecord = record;
    tx.previousRaw = prior[0] ? (result.unchanged ? recovery : previousRaw) : null;
    tx.previousValid = tx.recoveryWritten = !!tx.previousRaw;
    tx.previousSavedAt = this._cachedPreparedEnvelope(tx.previousRaw)?.env?.savedAt ?? null;
    tx.oldestWritten = prior[1] ? (result.unchanged ? old : recovery) : null;
    put(primaryKey, snapshot.json);
    put(recoveryKey, tx.previousRaw);
    put(OLDER_AUTOSAVE_KEY, tx.oldestWritten);
    this.bumpSlotEpoch(AUTOSAVE_SLOT);
    return this._autosaveWriteIndex(job, snapshot, tx);
  },

  _autosaveReadPrevious(job, snapshot, tx) {
    if (!this._autosaveTransactionCurrent(job, snapshot, tx)) return false;
    if (!this._writeOwnerCurrent(job)) {
      return this._finishAutosaveTransaction(job, snapshot, tx, { ok: false, reason: 'superseded' });
    }
    const started = workNowMs();
    try { tx.previousRaw = localStorage.getItem(LS_PREFIX + AUTOSAVE_SLOT); }
    catch (error) { return this._finishAutosaveTransaction(job, snapshot, tx, { ok: false, reason: 'read_failed' }); }
    if (newerSaveCard(AUTOSAVE_SLOT, tx.previousRaw)) {
      return this._finishAutosaveTransaction(job, snapshot, tx, { ok: false, reason: 'newer_version' });
    }
    const readMs = workNowMs() - started;
    tx.readbackMs += readMs;
    this._pushAutosaveSlice(tx, 'storage_read_previous', readMs);
    if (!tx.previousRaw) {
      this._scheduleAutosaveWork(() => this._autosavePreserveOlderBackup(job, snapshot, tx));
      return true;
    }
    return this._autosaveValidatePrevious(job, snapshot, tx);
  },

  _autosaveValidatePrevious(job, snapshot, tx) {
    // The previous local write already proved these exact bytes. Match the worker's
    // current-version player check before reusing that verdict; other bytes still validate.
    const cached = this._cachedPreparedEnvelope(tx.previousRaw);
    const envelope = cached?.env;
    const player = envelope?.data?.entities?.player;
    if (cached?.version === CURRENT_VERSION && envelope?.fmt === FMT
        && player && typeof player === 'object' && (!player.type || player.type === 'ship')) {
      tx.previousValid = true;
      tx.previousSavedAt = envelope.savedAt || null;
      this._scheduleAutosaveWork(() => this._autosavePreserveOlderBackup(job, snapshot, tx));
      return true;
    }
    const started = workNowMs();
    const posted = this._requestSaveWorker('validate', {
      raw: tx.previousRaw,
      currentVersion: CURRENT_VERSION,
    }, (message) => {
      if (!this._autosaveTransactionCurrent(job, snapshot, tx)) return;
      const result = message && message.result;
      if (result && result.ok && result.version === CURRENT_VERSION) {
        tx.previousValid = true;
        tx.previousSavedAt = result.savedAt || null;
        this._scheduleAutosaveWork(() => this._autosavePreserveOlderBackup(job, snapshot, tx));
        return;
      }
      if (result && result.ok && result.version < CURRENT_VERSION) {
        this._scheduleAutosaveWork(async () => {
          const verifyStarted = workNowMs();
          const peek = this._peekSaveEnvelope(tx.previousRaw);
          const prepared = peek || await this._prepareEnvelopeStringAsync(tx.previousRaw).catch(() => null) || { ok: false, reason: 'load_failed' };
          if (!this._autosaveTransactionCurrent(job, snapshot, tx)) return;
          const verifyMs = workNowMs() - verifyStarted;
          tx.verifyMs += verifyMs;
          this._pushAutosaveSlice(tx, 'validate_previous_migration', verifyMs);
          tx.previousValid = !!prepared.ok;
          tx.previousSavedAt = prepared.ok && prepared.env.savedAt || null;
          this._scheduleAutosaveWork(() => this._autosavePreserveOlderBackup(job, snapshot, tx));
        });
        return;
      }
      this._scheduleAutosaveWork(() => this._autosavePreserveOlderBackup(job, snapshot, tx));
    }, (error) => {
      if (error && error.message === 'superseded') {
        this._finishAutosaveTransaction(job, snapshot, tx, { ok: false, reason: 'superseded' });
        return;
      }
      this._scheduleAutosaveWork(() => this._autosaveValidatePreviousSync(job, snapshot, tx));
    }, {
      onSlice: (phase, ms) => {
        tx.verifyMs += ms;
        this._pushAutosaveSlice(tx, `previous_${phase}`, ms);
      },
      onRoundtrip: (ms) => { tx.workerRoundtripMs += ms; },
    });
    const dispatchMs = workNowMs() - started;
    tx.verifyMs += dispatchMs;
    this._pushAutosaveSlice(tx, 'validate_previous_setup', dispatchMs);
    if (!posted) this._scheduleAutosaveWork(() => this._autosaveValidatePreviousSync(job, snapshot, tx));
    return true;
  },

  async _autosaveValidatePreviousSync(job, snapshot, tx) {
    if (!this._autosaveTransactionCurrent(job, snapshot, tx)) return false;
    const started = workNowMs();
    // A prior compressed generation is a valid previous write: its wrapper meta proves it
    // without a sync decode the platform cannot run. The remaining whole-ledger prepare rides
    // the worker-first async lane (yielded twin when this fallback exists precisely because
    // the worker refused) so the verify no longer bricks its scheduled task.
    const peek = this._peekSaveEnvelope(tx.previousRaw);
    const prepared = peek || await this._prepareEnvelopeStringAsync(tx.previousRaw).catch(() => null) || { ok: false, reason: 'load_failed' };
    if (!this._autosaveTransactionCurrent(job, snapshot, tx)) return false;
    const verifyMs = workNowMs() - started;
    tx.verifyMs += verifyMs;
    this._pushAutosaveSlice(tx, 'validate_previous_sync', verifyMs);
    tx.previousValid = !!prepared.ok;
    tx.previousSavedAt = prepared.ok && prepared.env.savedAt || null;
    this._scheduleAutosaveWork(() => this._autosavePreserveOlderBackup(job, snapshot, tx));
    return true;
  },

  async _autosavePreserveOlderBackup(job, snapshot, tx) {
    if (!this._autosaveTransactionCurrent(job, snapshot, tx)) return false;
    const candidate = tx.previousValid ? this._autosaveHistoryCandidate(tx.previousRaw) : null;
    const raw = candidate ? await this._validatedAutosaveHistory(candidate) : null;
    if (!this._autosaveTransactionCurrent(job, snapshot, tx)) return false;
    if (raw) {
      const started = workNowMs();
      try {
        if (localStorage.getItem(LS_PREFIX + AUTOSAVE_SLOT) === tx.previousRaw) {
          tx.oldestWritten = this._writeOlderAutosave(raw);
        }
      } catch { /* the first backup's generation guard reports read failures */ }
      const sliceMs = workNowMs() - started;
      tx.backupMs += sliceMs;
      this._pushAutosaveSlice(tx, 'storage_write_older_backup', sliceMs);
      // Two multi-MB storage writes must not share a paced task.
      this._scheduleAutosaveWork(() => this._autosaveWriteBackup(job, snapshot, tx));
      return true;
    }
    return this._autosaveWriteBackup(job, snapshot, tx);
  },

  _autosaveWriteBackup(job, snapshot, tx) {
    if (!this._autosaveTransactionCurrent(job, snapshot, tx)) return false;
    const started = workNowMs();
    // The previous generation was read and validated across paced hops — a foreign write
    // (a synchronous save, a paced exit save, a delete, or a shared-store apply) that landed
    // since owns the slot now. Re-read before the first storage mutation: on drift this
    // transaction is the stale writer, and rotating its old previousRaw over the interleaved
    // save would erase that generation from both primary and recovery. Concede instead; the
    // next autosave trigger retries against whatever the newer writer left.
    let currentRaw = null;
    try { currentRaw = localStorage.getItem(LS_PREFIX + AUTOSAVE_SLOT); }
    catch (error) { return this._finishAutosaveTransaction(job, snapshot, tx, { ok: false, reason: 'read_failed' }); }
    if (currentRaw !== tx.previousRaw) {
      return this._finishAutosaveTransaction(job, snapshot, tx, { ok: false, reason: 'superseded' });
    }
    if (tx.previousRaw && tx.previousValid) {
      const recoveryKey = AUTOSAVE_RECOVERY_KEY;
      try {
        this._setBlobKey(recoveryKey, tx.previousRaw);
        if (localStorage.getItem(recoveryKey) !== tx.previousRaw) throw new Error('recovery verification failed');
        tx.recoveryWritten = true;
      } catch (error) {
        const failureMs = workNowMs() - started;
        tx.backupMs += failureMs;
        this._pushAutosaveSlice(tx, 'storage_write_backup_error', failureMs);
        return this._finishAutosaveTransaction(job, snapshot, tx, { ok: false, reason: 'backup_write_failed' });
      }
    }
    const sliceMs = workNowMs() - started;
    tx.backupMs += sliceMs;
    this._pushAutosaveSlice(tx, 'storage_write_backup', sliceMs);
    this._scheduleAutosaveWork(() => this._autosaveWritePrimary(job, snapshot, tx));
    return true;
  },

  _autosaveWritePrimary(job, snapshot, tx) {
    if (!this._autosaveTransactionCurrent(job, snapshot, tx)) return false;
    const started = workNowMs();
    // Same stable-generation guard as the backup leg, covering the single hop between them:
    // a foreign write or delete that landed in between owns the slot, and this transaction
    // must not overwrite it.
    let currentRaw = null;
    try { currentRaw = localStorage.getItem(LS_PREFIX + AUTOSAVE_SLOT); }
    catch (error) { return this._finishAutosaveTransaction(job, snapshot, tx, { ok: false, reason: 'read_failed' }); }
    if (currentRaw !== tx.previousRaw) {
      // The interleaver emptied the slot (a delete or a tombstone sweep): the recovery copy
      // this transaction just rotated in must go too — a delete must not resurrect the slot
      // as a recovery-only card in the next scan. Only remove bytes that are still this
      // transaction's own rotation; a foreign recovery write keeps what it put there.
      if (currentRaw == null && tx.previousRaw && tx.previousValid) {
        const recoveryKey = RECOVERY_PREFIX + AUTOSAVE_SLOT;
        let recoveryRaw = null;
        try { recoveryRaw = localStorage.getItem(recoveryKey); } catch (_) { /* best effort */ }
        if (recoveryRaw === tx.previousRaw) {
          try { this._removeBlobKey(recoveryKey); } catch (_) { /* best effort */ }
        }
        if (tx.oldestWritten && this._readOlderAutosave() === tx.oldestWritten) {
          try { this._removeBlobKey(OLDER_AUTOSAVE_KEY); } catch (_) { /* best effort */ }
        }
      }
      return this._finishAutosaveTransaction(job, snapshot, tx, { ok: false, reason: 'superseded' });
    }
    try { this._setBlobKey(LS_PREFIX + AUTOSAVE_SLOT, snapshot.json); }
    catch (error) {
      // Under quota, recovery backups are the cheapest thing to free — but an autosave is itself
      // insurance, so it may never escalate to evicting another slot's primary the way a manual
      // save can. If the recovery sweep is not enough, this cycle's autosave simply fails; the
      // next trigger retries against whatever the manual save left behind.
      if (error && error.name === 'QuotaExceededError'
          && (tx.quotaEviction = this._evictForQuotaPressure({ keepRecoverySlot: AUTOSAVE_SLOT },
            () => this._setBlobKey(LS_PREFIX + AUTOSAVE_SLOT, snapshot.json)))) {
        const sliceMs = workNowMs() - started;
        tx.primaryWritten = true;
        tx.storageMs += sliceMs;
        this._pushAutosaveSlice(tx, 'storage_write_primary', sliceMs);
        this._scheduleAutosaveWork(() => this._autosaveReadback(job, snapshot, tx));
        return true;
      }
      const failureMs = workNowMs() - started;
      tx.storageMs += failureMs;
      this._pushAutosaveSlice(tx, 'storage_write_primary_error', failureMs);
      const reason = error && error.name === 'QuotaExceededError' ? 'quota' : 'write_failed';
      return this._finishAutosaveTransaction(job, snapshot, tx, { ok: false, reason });
    }
    const sliceMs = workNowMs() - started;
    tx.primaryWritten = true;
    tx.storageMs += sliceMs;
    this._pushAutosaveSlice(tx, 'storage_write_primary', sliceMs);
    this._scheduleAutosaveWork(() => this._autosaveReadback(job, snapshot, tx));
    return true;
  },

  _autosaveReadback(job, snapshot, tx) {
    if (!this._autosaveTransactionCurrent(job, snapshot, tx)) return false;
    const started = workNowMs();
    let storedRaw = null;
    try { storedRaw = localStorage.getItem(LS_PREFIX + AUTOSAVE_SLOT); }
    catch (error) {}
    const matches = storedRaw === snapshot.json;
    const sliceMs = workNowMs() - started;
    tx.readbackMs += sliceMs;
    this._pushAutosaveSlice(tx, 'storage_readback', sliceMs);
    if (!matches) return this._scheduleAutosaveRollback(job, snapshot, tx, 'write_verify_failed');

    // A byte-exact re-read of the string this transaction produced needs no re-verify on ANY
    // lane — the envelope was bounded at encode (preflightSaveImport at autosave/worker
    // encode), the same proven-bytes contract _writeSlot's read-back documents. The worker
    // validate this leg used to post was one structured-clone + parse + checksum per autosave
    // that its own sync fallback already refused to pay.
    this._commitQuotaEvictions(tx.quotaEviction);
    tx.quotaEviction = null;
    this._scheduleAutosaveWork(() => this._autosaveWriteIndex(job, snapshot, tx));
    return true;
  },

  _scheduleAutosaveRollback(job, snapshot, tx, reason) {
    if (!tx || tx.finished) return false;
    if (tx.rollbackDone) {
      return this._finishAutosaveTransaction(job, snapshot, tx, { ok: false, reason });
    }
    if (tx.rollbackScheduled) return true;
    tx.rollbackScheduled = true;
    this._scheduleAutosaveWork(() => {
      tx.rollbackScheduled = false;
      if (tx.finished) return;
      this._runAutosaveRollback(job, snapshot, tx, reason);
    });
    return true;
  },

  // One rollback attempt against live storage. Scheduled by _scheduleAutosaveRollback and run
  // immediately by _cancelActiveAutosave when an explicit write supersedes a transaction that
  // already landed its primary — in that case the restore cannot wait a hop: the superseding
  // paced chain re-reads the slot next, and a still-pending restore would hand it a stale
  // previous generation to concede against.
  _runAutosaveRollback(job, snapshot, tx, reason) {
    const started = workNowMs();
    // Re-read before undoing: this runs after the failure that scheduled it, and a generation
    // that landed in between (a synchronous save, a paced write, a shared-store apply — or a
    // delete that emptied the slot) owns the slot now. Restoring previousRaw over valid
    // foreign bytes would destroy another writer's save, and restoring over an emptied slot
    // would resurrect a delete. Concede in both cases; roll back only when the slot still
    // holds this transaction's own write, the still-present previous generation, or corrupt
    // bytes the verify actually condemned.
    let currentRaw = null;
    try { currentRaw = localStorage.getItem(LS_PREFIX + AUTOSAVE_SLOT); } catch (error) { /* treated as corrupt */ }
    if (currentRaw == null) {
      if (tx.quotaEviction) {
        this._restoreQuotaEvictions(tx.quotaEviction.removed, tx.quotaEviction.stamp);
        tx.quotaEviction = null;
      }
      tx.rollbackDone = true;
      this._finishAutosaveTransaction(job, snapshot, tx, { ok: false, reason: 'superseded' });
      return true;
    }
    if (currentRaw !== snapshot.json && currentRaw !== tx.previousRaw) {
      const foreign = this._prepareEnvelopeForWriter(currentRaw);
      if (foreign && foreign.ok) {
        if (tx.quotaEviction) {
          this._restoreQuotaEvictions(tx.quotaEviction.removed, null, false);
          tx.quotaEviction = null;
        }
        tx.rollbackDone = true;
        const concededMs = workNowMs() - started;
        tx.storageMs += concededMs;
        this._pushAutosaveSlice(tx, 'storage_rollback_conceded', concededMs);
        this._finishAutosaveTransaction(job, snapshot, tx, { ok: false, reason: 'superseded' });
        return true;
      }
    }
    let rollbackOk = true;
    try {
      if (tx.quotaEviction) {
        if (tx.previousRaw == null) localStorage.removeItem(LS_PREFIX + AUTOSAVE_SLOT);
        else localStorage.setItem(LS_PREFIX + AUTOSAVE_SLOT, tx.previousRaw);
        this._bumpBlobSlotEpoch(LS_PREFIX + AUTOSAVE_SLOT);
      } else if (tx.previousRaw == null) this._removeBlobKey(LS_PREFIX + AUTOSAVE_SLOT);
      else this._setBlobKey(LS_PREFIX + AUTOSAVE_SLOT, tx.previousRaw);
    } catch (error) { rollbackOk = false; }
    if (tx.quotaEviction) {
      if (!this._restoreQuotaEvictions(tx.quotaEviction.removed, tx.quotaEviction.stamp)) reason = 'quota';
      tx.quotaEviction = null;
    }
    const rollbackMs = workNowMs() - started;
    tx.storageMs += rollbackMs;
    this._pushAutosaveSlice(tx, 'storage_rollback', rollbackMs);
    // The cleanup owner gets one authoritative rollback attempt and one terminal receipt. A
    // storage exception is reported as rollback_failed; it must not enqueue an infinite retry.
    tx.rollbackDone = true;
    this._finishAutosaveTransaction(job, snapshot, tx, {
      ok: false,
      reason: rollbackOk ? reason : 'rollback_failed',
    });
    return true;
  },

  _autosaveWriteIndex(job, snapshot, tx) {
    if (!this._autosaveTransactionCurrent(job, snapshot, tx)) return false;
    const started = workNowMs();
    // Final stable-generation check before stamping the index card and the success receipt:
    // a foreign write or delete that landed between the readback verify and this leg owns the
    // slot — publishing completion here would stamp this transaction's card over their bytes
    // and report a save that is not the one on disk. Nothing of ours needs undoing, so mark
    // the rollback done and concede.
    let currentRaw = null;
    try {
      const key = LS_PREFIX + AUTOSAVE_SLOT;
      currentRaw = tx.pointerRecord ? this._rawForBlobKey(key) : localStorage.getItem(key);
    } catch { currentRaw = null; }
    if (currentRaw !== snapshot.json) {
      tx.rollbackDone = true;
      const concedeMs = workNowMs() - started;
      tx.storageMs += concedeMs;
      this._pushAutosaveSlice(tx, 'storage_write_index_conceded', concedeMs);
      return this._finishAutosaveTransaction(job, snapshot, tx, { ok: false, reason: 'superseded' });
    }
    const recoveryMeta = tx.recoveryWritten && !tx.recoveryGone
      ? { ...this._cachedPreparedEnvelope(tx.previousRaw), raw: tx.previousRaw } : null;
    const index = this._updateIndex(AUTOSAVE_SLOT, snapshot.envelope, snapshot.json, recoveryMeta);
    // The bytes just stored are proven — leave the same verdict _writeSlot caches so the next
    // writer's rotate-over-good check answers O(1) instead of re-preparing this generation.
    if (snapshot.envelope && typeof snapshot.envelope === 'object') {
      this._rememberPreparedEnvelope(snapshot.json, {
        ok: true,
        env: snapshot.envelope,
        data: snapshot.envelope.data,
        version: readSaveVersion(snapshot.envelope.version).version,
        blobHash: index?.blobHash,
      });
    }
    const sliceMs = workNowMs() - started;
    tx.indexMs += sliceMs;
    this._pushAutosaveSlice(tx, 'storage_write_index', sliceMs);
    return this._finishAutosaveTransaction(job, snapshot, tx, {
      ok: true,
      index,
      backupCreated: !!(tx.previousRaw && tx.previousValid),
      backupSavedAt: tx.previousSavedAt,
    });
  },

  _autosaveTransactionCurrent(job, snapshot, tx) {
    if (!tx || tx.finished || this._activeAutosaveTransaction?.tx !== tx) return false;
    if (tx.cancelReason || tx.runEpoch !== this._runEpoch || this._restoring
      || job.restoreSequence !== this._restoreSequence || this._campaignSaveSuppressed()) {
      const reason = tx.cancelReason || 'superseded';
      tx.cancelReason = reason;
      if (tx.primaryWritten && !tx.rollbackDone) {
        this._scheduleAutosaveRollback(job, snapshot, tx, reason);
      } else {
        this._finishAutosaveTransaction(job, snapshot, tx, { ok: false, reason });
      }
      return false;
    }
    return true;
  },

  _finishAutosaveTransaction(job, snapshot, tx, result) {
    if (!tx || tx.finished) return false;
    if (!result.ok && tx.primaryWritten && !tx.rollbackDone) {
      return this._scheduleAutosaveRollback(job, snapshot, tx, result.reason || 'save_failed');
    }
    tx.finished = true;
    const writeMs = tx.backupMs + tx.storageMs + tx.readbackMs + tx.verifyMs + tx.indexMs;
    const write = {
      ...result,
      pointerRecord: tx.pointerRecord,
      bytes: snapshot.json.length,
      stringifyMs: snapshot.stringifyMs,
      storageMs: tx.storageMs,
      indexMs: tx.indexMs,
      backupCreated: !!result.backupCreated,
      backupSavedAt: result.backupSavedAt || null,
    };
    // The shared-store mirror ships the delta this write just landed — the primary bytes, the
    // recovery copy or its tombstone, and the index row — the same contract _writeSlot
    // publishes. Without it every autosave fell into _queueSharedStoreMirror's whole-corpus
    // collect + push, megabytes of getItem/stringify per save that the delta exists to avoid.
    if (result.ok) {
      const mirrorPatch = { [LS_PREFIX + AUTOSAVE_SLOT]: snapshot.json };
      if (tx.recoveryWritten && !tx.recoveryGone) {
        mirrorPatch[RECOVERY_PREFIX + AUTOSAVE_SLOT] = tx.previousRaw;
      } else if (tx.recoveryGone) {
        mirrorPatch[RECOVERY_PREFIX + AUTOSAVE_SLOT] = null;
      }
      if (tx.oldestWritten && this._readOlderAutosave() === tx.oldestWritten) mirrorPatch[OLDER_AUTOSAVE_KEY] = tx.oldestWritten;
      if (result.index?.json != null) mirrorPatch[INDEX_KEY] = result.index.json;
      write.generationBefore = tx.generationBefore;
      write.indexCache = tx.indexCache;
      write.indexCard = result.index?.card;
      write.mirrorPatch = mirrorPatch;
    }
    const timing = this._saveTiming({
      slot: AUTOSAVE_SLOT,
      reason: job.reason,
      autosave: true,
      started: job.requestedAt,
      serializeMs: snapshot.serializeMs,
      writeMs,
      stringifyMs: snapshot.stringifyMs,
      storageMs: tx.storageMs,
      indexMs: tx.indexMs,
      bytes: snapshot.json.length,
      ok: !!result.ok,
      failure: result.reason || null,
      blockingSlicesMs: tx.slices,
      blockingSamples: tx.blockingSamples,
      backupMs: tx.backupMs,
      readbackMs: tx.readbackMs,
      verifyMs: tx.verifyMs,
      serializerTimings: snapshot.serializerTimings,
      slowSerializer: snapshot.slowSerializer,
      workerSetupMs: snapshot.workerSetupMs,
      workerDispatchMs: snapshot.workerDispatchMs,
      workerRoundtripMs: tx.workerRoundtripMs,
      captureStartedAtMs: snapshot.captureStartedAtMs,
      captureEndedAtMs: snapshot.captureEndedAtMs,
    });
    const ok = this._publishSaveResult(AUTOSAVE_SLOT, snapshot.envelope, write, timing);
    if (ok) {
      this._acknowledgeSaveSnapshotBoundary(snapshot.snapshotBoundary);
      const completedAt = nowMs();
      this._lastAutosaveAt = completedAt;
      this._lastAutosavePlaytime = this.state.meta.playtimeS;
      this.state.save.lastAutosaveAt = completedAt;
    }
    this._autosaveInFlight = false;
    if (this._activeAutosaveJob === job) this._activeAutosaveJob = null;
    if (this._activeAutosaveTransaction?.tx === tx) this._activeAutosaveTransaction = null;
    job.capture = null;
    return ok;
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
    if (this._activeAutosaveTransaction?.job === job) this._activeAutosaveTransaction = null;
    if (job) job.capture = null;
    return this._publishSaveResult(AUTOSAVE_SLOT, null, { ok: false, reason: failure }, timing);
  },

  // ── load (read a slot) ──────────────────────────────────────────────────────────────────────

  _publishRecovery(receipt) {
    // The save screen is mounted lazily. Keep the last accepted load's receipt
    // on transient save state so title Continue can explain its repair later.
    if (this.state && this.state.save) this.state.save.lastRecovery = { ...receipt };
    this.bus.emit('save:recovered', receipt);
  },

  /**
   * Self-heal: write the recovery copy a restore just accepted back over the slot's damaged
   * primary. Continue's restore is a long await window (worker prepare, chunked frames), and
   * another tab or the shared-store reconcile can land newer bytes in either key during it.
   * Promote only while the stored bytes still match the decision. The third generation also
   * requires the nearer copy to stay unchanged. A failed write leaves the recovered session playable.
   */
  _promoteRecoveryCopy(slot, backup, backupRaw, primaryRaw, recoveryKey = RECOVERY_PREFIX + slot, nearerRaw = null) {
    let promoted = false;
    try {
      if (typeof localStorage === 'undefined') return false;
      if (localStorage.getItem(LS_PREFIX + slot) !== primaryRaw) return false;
      if (localStorage.getItem(recoveryKey) !== backupRaw) return false;
      if (recoveryKey === OLDER_AUTOSAVE_KEY && localStorage.getItem(AUTOSAVE_RECOVERY_KEY) !== nearerRaw) return false;
      this._setBlobKey(LS_PREFIX + slot, backupRaw);
      promoted = localStorage.getItem(LS_PREFIX + slot) === backupRaw;
      if (promoted) {
        const index = this._updateIndex(slot, backup.env, backupRaw);
        const key = LS_PREFIX + slot;
        this._queueSharedStoreMirror(index?.json != null
          ? { [key]: backupRaw, [INDEX_KEY]: index.json }
          : { [key]: backupRaw }, { [key]: primaryRaw == null ? null : sha256Hex(primaryRaw) });
      }
    } catch (err) { /* recovery remains playable even if self-heal cannot persist */ }
    return promoted;
  },

  /** Load a slot (or 'latest'). Validates fully before any destructive restore; a live run is
   *  snapshotted for one rollback attempt if restore fails. Returns true only for an accepted load. */
  load(slot, options = null) {
    // Worker lane (main side): restore authority sits in the sim realm — the
    // forwarded event stages this realm's sf.* bytes for its slot resolution.
    if (laneCommandSink && laneCommandSink()) {
      laneBusEmit('game:load', { slot: slot || 'latest', __laneStorageFallback: _collectSharedStoreFallback(this) });
      return true;
    }
    // preferAsync: the painted Continue lane asks for the worker-backed restore; callers that
    // stub `load` as the restore primitive (tests, overrides) keep the seam — options are just
    // a second argument to them.
    let hasPointer = false;
    try {
      for (let i = 0; i < localStorage.length; i++) {
        if (localStorage.key(i)?.startsWith(SAVE_POINTER_PREFIX)) { hasPointer = true; break; }
      }
    } catch (_) { /* inaccessible storage follows the normal error path */ }
    if ((hasPointer || options?.preferAsync === true || options?.earlierAutosave) && typeof this.loadAsync === 'function') {
      return this.loadAsync(slot, options);
    }
    slot = slot || 'quick';
    // INF-091: the Continue route resolves 'latest' past a dead newest slot. Compute the skip
    // BEFORE resolving so both the loaded receipt and the failure below can name it explicitly.
    let skippedNewer = null;
    if (slot === 'latest') {
      const slotBurst = {};
      try { skippedNewer = this._newerUnplayableSkip(slotBurst); } catch (err) { skippedNewer = null; }
      const resolved = this._latestSlot(slotBurst);
      if (!resolved) {
        this.bus.emit('save:error', Object.assign({ slot, reason: 'no_save' },
          skippedNewer ? { skippedNewer } : null));
        return false;
      }
      slot = resolved;
    }
    // Consume a screen-armed speculative prepare the same way loadAsync does: a
    // same-generation spec already proves the disk bytes, so the multi-MB materialize
    // stays off the click path. A dispatch that already resolved carries its validated
    // envelope in spec.prepared — consumed below for free; a still-pending worker
    // prepare can't be awaited on this lane, so the raw bytes + sync chain run instead.
    const spec = this._speculativeContinuePrepare;
    this._speculativeContinuePrepare = null;
    // Drop any parked dispatch — a pending worker parse is unconsumable here.
    if (spec && spec._timer != null) { clearTimeout(spec._timer); spec._timer = null; }
    installSaveStoreWriteTracking();
    const specHit = spec && spec.slot === slot
      && spec.sig === 'gen:' + _saveStoreGeneration;
    let raw = null;
    if (!specHit) {
      try { raw = this._rawForBlobKey(LS_PREFIX + slot); }
      catch (err) { this.bus.emit('save:error', { slot, reason: 'read_failed' }); return false; }
    }
    // The gen: sig proves the armed bytes are the disk bytes, and the worker's
    // resolved verdict carries the same {ok,env,data,version} shape the sync
    // chain returns — a resolved prepare skips the multi-MB parse + checksum +
    // migrate + normalize walks entirely. Anything less (unresolved, non-ok)
    // falls through to the full sync chain, preserving every failure reason.
    // primaryRawSeen names the exact bytes a failed verdict was reached on, so promotion can
    // prove the slot still holds them.
    let primaryRawSeen = raw;
    const primary = (specHit && spec.prepared && spec.prepared.ok === true)
      ? spec.prepared
      : this._prepareEnvelopeString(primaryRawSeen = specHit
        ? (spec.readRaw ? spec.readRaw() : spec.raw) : raw);
    if (primary.ok) {
      return this._restorePreparedEnvelope(primary, slot,
        skippedNewer ? { skippedNewer } : undefined);
    }
    // A compressed envelope cannot decode on this synchronous lane — the worker restore
    // lane owns it. Keep the caller's bool contract via the async load entry.
    if (primary.reason === 'compressed_envelope' && typeof this.loadAsync === 'function') {
      return this.loadAsync(slot, options);
    }

    if (primary.reason === 'newer_version') {
      this.bus.emit('save:error', { slot, reason: 'newer_version' });
      return false;
    }

    // A named load and title Continue both recover from the previous valid generation. Validation
    // happens before any destructive restore, and the corrupt bytes are never rotated over backup.
    let backupRaw = null;
    try { backupRaw = this._rawForBlobKey(RECOVERY_PREFIX + slot); }
    catch (err) { /* primary failure below remains the player-facing reason */ }
    let backup = this._prepareEnvelopeString(backupRaw);
    let recoveryKey = RECOVERY_PREFIX + slot;
    const nearerRaw = backupRaw;
    if (slot === AUTOSAVE_SLOT && !backup.ok && backup.reason !== 'compressed_envelope') {
      const oldest = this._readOlderAutosave();
      if (oldest) {
        recoveryKey = OLDER_AUTOSAVE_KEY;
        backupRaw = oldest;
        backup = this._prepareEnvelopeString(backupRaw);
      }
    }
    if (!backup.ok && backup.reason === 'compressed_envelope' && typeof this.loadAsync === 'function') {
      return this.loadAsync(slot);
    }
    if (backup.ok) {
      const restored = this._restorePreparedEnvelope(backup, slot, Object.assign(
        { emitError: false, recovered: true }, skippedNewer ? { skippedNewer } : null));
      if (restored) {
        const promoted = !isUnavailableAdventure(primary)
          && this._promoteRecoveryCopy(slot, backup, backupRaw, primaryRawSeen, recoveryKey, nearerRaw);
        this._publishRecovery({
          slot,
          source: 'previous_generation',
          failedReason: primary.reason,
          recoveredSavedAt: backup.env.savedAt || null,
          recoveredVersion: backup.env.version | 0,
          promoted,
        });
        return true;
      }
    }
    this.bus.emit('save:error', Object.assign(
      { slot, reason: primary.reason || 'no_save', recoveryReason: backup.reason || 'no_backup' },
      skippedNewer ? { skippedNewer } : null));
    return false;
  },

  /**
   * Restore the previous good generation explicitly (the load-failure plate's
   * Restore backup). A named load already auto-recovers a corrupt primary, so
   * this reaches the copies that path refuses: a primary from a newer build
   * (never overwritten, never rotated over) and a restore that failed on the
   * first attempt. Validation runs before any destructive restore, exactly as
   * load()'s recovery branch; the accepted backup then self-heals the primary.
   */
  restoreBackup(slot) {
    if (laneCommandSink && laneCommandSink()) {
      laneBusEmit('game:load', {
        slot: slot || 'quick', restoreBackup: true,
        __laneStorageFallback: _collectSharedStoreFallback(this),
      });
      return true;
    }
    slot = slot || 'quick';
    let backupRaw = null;
    let recoveryKey = RECOVERY_PREFIX + slot;
    try { backupRaw = this._rawForBlobKey(recoveryKey); }
    catch (err) {
      this.bus.emit('save:error', { slot, reason: 'read_failed', recoveryReason: 'read_failed' });
      return false;
    }
    let backup = this._prepareEnvelopeString(backupRaw);
    const nearerRaw = backupRaw;
    if (slot === AUTOSAVE_SLOT && !backup.ok && backup.reason !== 'compressed_envelope') {
      const oldest = this._readOlderAutosave();
      if (oldest) {
        recoveryKey = OLDER_AUTOSAVE_KEY;
        backupRaw = oldest;
        backup = this._prepareEnvelopeString(backupRaw);
      }
    }
    if (!backup.ok && backup.reason === 'compressed_envelope' && typeof this.loadAsync === 'function') {
      return this.loadAsync(slot);
    }
    if (!backup.ok) {
      this.bus.emit('save:error', {
        slot, reason: backup.reason || 'no_backup', recoveryReason: backup.reason || 'no_backup',
      });
      return false;
    }
    let primaryRawSeen = null;
    try { primaryRawSeen = this._rawForBlobKey(LS_PREFIX + slot); }
    catch (err) { /* promotion below re-checks the stored bytes before writing */ }
    const restored = this._restorePreparedEnvelope(backup, slot, { emitError: false, recovered: true });
    if (!restored) {
      this.bus.emit('save:error', { slot, reason: 'load_failed', recoveryReason: 'no_backup' });
      return false;
    }
    const promoted = this._promoteRecoveryCopy(slot, backup, backupRaw, primaryRawSeen, recoveryKey, nearerRaw);
    this._publishRecovery({
      slot,
      source: 'previous_generation',
      failedReason: 'manual_restore',
      recoveredSavedAt: backup.env.savedAt || null,
      recoveredVersion: backup.env.version | 0,
      promoted,
    });
    return true;
  },

  /** The primary bytes exactly as stored — even (especially) when they do not parse. */
  exportBrokenSlot(slot) {
    try {
      const raw = this._rawForBlobKey(LS_PREFIX + (slot || 'quick'));
      return typeof raw === 'string' && raw ? raw : null;
    } catch (err) { return null; }
  },

  /**
   * The Continue-route load: identical slot resolution, recovery, and restore order as load(),
   * but the parse+checksum+player checks run in the save worker so the loading screen paints
   * instead of freezing behind a multi-MB synchronous JSON.parse. Migrations, normalization,
   * and the restore itself still run on main in the same order; a missing/failed worker falls
   * back to the synchronous prepare, so this cannot regress correctness — only cost.
   */
  async loadAsync(slot, options = null) {
    slot = slot || 'quick';
    // Stamp before the latest-slot scan and every await. A newer restore can commit while the
    // scan/prepare is suspended; all loser outcomes below must resolve handled without publishing
    // the stale request's error receipt.
    const acceptSeq = this._restoreSequence;
    const acceptEpoch = this._runEpoch;
    const request = { acceptSeq, acceptEpoch };
    if (this._saveBootPrime) await this._saveBootPrime;
    if (this._restoreRequestStale(request)) return true;
    await this._primeSaveBlobStore();
    if (this._restoreRequestStale(request)) return true;
    await this._primePointerBodies();
    if (this._restoreRequestStale(request)) return true;
    let skippedNewer = null;
    let slotBurst = null;
    if (slot === 'latest') {
      slotBurst = {};
      try { skippedNewer = await this._newerUnplayableSkipAsync(slotBurst); } catch (err) { skippedNewer = null; }
      if (this._restoreRequestStale(request)) return true;
      const resolved = await this._latestSlotAsync(slotBurst);
      if (this._restoreRequestStale(request)) return true;
      if (!resolved) {
        this.bus.emit('save:error', Object.assign({ slot, reason: 'no_save' },
          skippedNewer ? { skippedNewer } : null));
        return false;
      }
      slot = resolved;
    }
    // Consume the menu-time speculative prepare only when it targeted this exact slot AND the
    // bytes it read are still on disk — a stale speculation prepares fresh like a miss.
    const spec = this._speculativeContinuePrepare;
    this._speculativeContinuePrepare = null;
    // A consumed arm never dispatches again — a still-parked debounce would otherwise fire
    // inside the load window and mint a clone + worker parse nobody consumes.
    if (spec && spec._timer != null) { clearTimeout(spec._timer); spec._timer = null; }
    // A same-generation spec already proves the disk bytes: every tracked writer bumps the
    // generation, so 'gen:' equality makes spec.raw identical to what getItem would return —
    // the multi-MB materialize + byte compare stay off the click path.
    installSaveStoreWriteTracking();
    // Generation latched at consume time: for specHit this equals the arm's own sig
    // (the movement predicate is identical either way), but for specByteHit it is the
    // FIRST generation that could stale the bytes we just byte-proved — the arm's sig
    // is stale by construction there, so comparing spec.sig to now would discard every
    // verified byteHit and re-pay the parse the byte-equality exists to skip. Guard on
    // movement since this latch, not since arm time.
    const latchGen = _saveStoreGeneration;
    const specHit = spec && spec.slot === slot
      && spec.sig === 'gen:' + _saveStoreGeneration;
    let raw = null;
    if (!specHit) {
      // Same freshness proof as specHit: the 'latest' consult's signature walk already
      // materialized this blob under a still-live generation — the Map's copy is the
      // bytes getItem would return, so the second multi-MB read stays off the click task.
      const burstRaws = slotBurst && slotBurst.sig === 'gen:' + _saveStoreGeneration
        && slotBurst.raws && typeof slotBurst.raws.get === 'function' ? slotBurst.raws : null;
      if (burstRaws) {
        raw = burstRaws.has(LS_PREFIX + slot) ? burstRaws.get(LS_PREFIX + slot) : null;
      } else {
        try { raw = this._rawForBlobKey(LS_PREFIX + slot); }
        catch (err) {
          if (this._restoreRequestStale(request)) return true;
          this.bus.emit('save:error', { slot, reason: 'read_failed' });
          return false;
        }
      }
    }
    // A spec minted under an older generation still consumes, but only after byte equality
    // proves nothing drifted since it read. An unmaterialized thunk arm is tautologically
    // byte-equal — its readRaw would re-read the identical key on this same task — so only
    // an already-materialized spec.raw can differ and earn the compare.
    const specByteHit = !specHit && spec && spec.slot === slot
      && typeof raw === 'string'
      && (spec.raw != null ? spec.raw : raw) === raw;
    // NXI-234: capture the load generation before the worker roundtrip. A restore that
    // commits first bumps _restoreSequence, so a late-completing prepare cannot pass the
    // destructive-commit check in _restore/_restoreAsync and overwrite the newer run.
    // A consumed spec flushes its parked dispatch now — the debounce exists for scrub
    // cadence, and a click means the arm's row is the one being loaded.
    const specPromise = ((specHit || specByteHit) && spec && typeof spec.dispatch === 'function')
      ? spec.dispatch()
      : ((specHit || specByteHit) && spec && spec.promise) || Promise.resolve(null);
    const primaryPromise = specPromise
      .then((prepared) => prepared || this._prepareEnvelopeStringAsync(specHit
        ? (spec.readRaw ? spec.readRaw() : spec.raw) : raw));
    // Snapshot the outgoing run while the worker decodes the incoming envelope — the capture
    // is main-thread serialize work that used to serialize after the roundtrip. A failed
    // primary falls through to the same snapshot: nothing destructive ran in between.
    let rollbackSnapshot = null;
    let rollbackSnapshotError = null;
    if (this._hasPlayerEntity()) {
      if (this._frozenTickBoundary()) {
        try { rollbackSnapshot = await this._captureRollbackSnapshotAsync(); }
        catch (err) { rollbackSnapshotError = err; }
      } else {
        // A live-sim capture can't slice coherently on this task — defer it into the
        // restore session, where its scale-0 + _restoring gates hold the sim frozen and
        // the same sliced walk pays the O(world) serialize across frames instead of
        // bricking this click+1 continuation. _restoreAsync/_restore resolve the marker
        // to a real snapshot before the first destructive chunk runs.
        rollbackSnapshot = { deferred: true };
      }
    } else {
      rollbackSnapshot = { notNeeded: true };
    }
    let primary = await primaryPromise;
    if (this._restoreRequestStale(request)) return true;
    let primaryGenerationStable = true;
    // A spec-derived verdict was computed under the generation the arm was minted in — and a
    // spec-miss `raw` was itself getItem'd before this window. A store write landing anywhere
    // inside it (the sliced rollback capture + worker roundtrip) bumps the generation, so
    // whatever bytes `primary` prepared may be pre-write. Re-verify unconditionally before
    // trusting the result; on mismatch discard and re-prepare from the bytes now on disk.
    if (_saveStoreGeneration !== latchGen) {
      const recheckGen = _saveStoreGeneration;
      let freshRaw = null;
      try { freshRaw = this._rawForBlobKey(LS_PREFIX + slot); }
      catch (err) { /* null — the prepare reports its own read reason */ }
      primary = await this._prepareEnvelopeStringAsync(freshRaw);
      if (this._restoreRequestStale(request)) return true;
      primaryGenerationStable = _saveStoreGeneration === recheckGen;
      // raw must keep naming the bytes primary was validated against: the recovery recheck
      // below compares the stored bytes to raw and reuses primary's verdict when a candidate
      // matches it. Leaving raw at the superseded first read would let a store that drifts
      // BACK to those original bytes skip the recheck — and let an older recovery copy be
      // promoted over a newer playable primary, the race this recheck exists to prevent.
      raw = freshRaw;
    }
    const earlierAutosave = slot === AUTOSAVE_SLOT && options?.earlierAutosave;
    if (!earlierAutosave && primary.ok && primaryGenerationStable) {
      // The envelope tells us exactly which ships/stations/places the saved sector will
      // rematerialize — start those authored decodes now so they overlap the chunked
      // restore instead of starting cold at each spawn event inside it.
      if (this.bus && this.bus.emit) {
        this.bus.emit('save:envelopePrepared', { slot, data: primary.data });
      }
      return this._restorePreparedEnvelopeAsync(primary, slot, {
        ...(skippedNewer ? { skippedNewer } : null),
        acceptSeq,
        acceptEpoch,
        rollbackSnapshot,
        rollbackSnapshotError,
      });
    }

    let backupRaw = null;
    try { backupRaw = this._rawForBlobKey(RECOVERY_PREFIX + slot); }
    catch (err) { /* primary failure below remains the player-facing reason */ }
    let backup = await this._prepareEnvelopeStringAsync(backupRaw);
    if (this._restoreRequestStale(request)) return true;
    // If the primary changed again during revalidation, or needs recovery, check both stored
    // copies. A save or shared-store reconcile can replace either copy while it decodes.
    // Choose from a stable pair so an older world cannot displace a newer primary. The bounded
    // retries keep a continuously changing shared store from holding Continue open indefinitely.
    const readStoredSave = (key) => {
      if (typeof localStorage === 'undefined') return { ok: true, raw: null };
      try { return { ok: true, raw: this._rawForBlobKey(key) }; }
      catch (err) { return { ok: false, raw: null }; }
    };
    let observedPrimary = readStoredSave(LS_PREFIX + slot);
    let observedBackup = readStoredSave(RECOVERY_PREFIX + slot);
    // The exact primary and recovery bytes the restore source is chosen on. Promotion
    // re-reads both keys against these, so a write that lands during the restore wins.
    let selectedPrimaryRaw = raw;
    if (!observedPrimary.ok || !observedBackup.ok
      || observedPrimary.raw !== raw || observedBackup.raw !== backupRaw) {
      let stablePair = false;
      for (let attempt = 0; attempt < 3; attempt++) {
        if (!observedPrimary.ok || !observedBackup.ok) break;
        const candidatePrimaryRaw = observedPrimary.raw;
        const candidateBackupRaw = observedBackup.raw;
        const candidatePrimary = candidatePrimaryRaw === raw
          ? primary : await this._prepareEnvelopeStringAsync(candidatePrimaryRaw);
        const candidateBackup = candidateBackupRaw === backupRaw
          ? backup : await this._prepareEnvelopeStringAsync(candidateBackupRaw);
        if (this._restoreRequestStale(request)) return true;
        const confirmedPrimary = readStoredSave(LS_PREFIX + slot);
        const confirmedBackup = readStoredSave(RECOVERY_PREFIX + slot);
        if (confirmedPrimary.ok && confirmedBackup.ok
          && confirmedPrimary.raw === candidatePrimaryRaw
          && confirmedBackup.raw === candidateBackupRaw) {
          primary = candidatePrimary;
          backup = candidateBackup;
          backupRaw = candidateBackupRaw;
          selectedPrimaryRaw = candidatePrimaryRaw;
          stablePair = true;
          break;
        }
        observedPrimary = confirmedPrimary;
        observedBackup = confirmedBackup;
      }
      if (!stablePair) {
        if (this._restoreRequestStale(request)) return true;
        this.bus.emit('save:error', {
          slot,
          reason: 'load_failed',
          error: 'The save changed while recovery was being checked. Try Continue again.',
        });
        return false;
      }
    }
    if (!earlierAutosave && primary.ok) {
      if (this.bus && this.bus.emit) {
        this.bus.emit('save:envelopePrepared', { slot, data: primary.data });
      }
      return this._restorePreparedEnvelopeAsync(primary, slot, {
        ...(skippedNewer ? { skippedNewer } : null),
        acceptSeq,
        acceptEpoch,
        rollbackSnapshot,
        rollbackSnapshotError,
      });
    }
    if (primary.reason === 'newer_version') {
      this.bus.emit('save:error', { slot, reason: 'newer_version' });
      return false;
    }
    let recoveryKey = RECOVERY_PREFIX + slot;
    const nearerRaw = backupRaw;
    if (slot === AUTOSAVE_SLOT && !backup.ok) {
      const oldest = readStoredSave(OLDER_AUTOSAVE_KEY);
      if (oldest.ok && oldest.raw) {
        const candidate = await this._prepareEnvelopeStringAsync(oldest.raw);
        if (this._restoreRequestStale(request)) return true;
        const generations = [
          [LS_PREFIX + slot, selectedPrimaryRaw],
          [AUTOSAVE_RECOVERY_KEY, nearerRaw],
          [OLDER_AUTOSAVE_KEY, oldest.raw],
        ];
        if (generations.some(([key, raw]) => {
          const current = readStoredSave(key);
          return !current.ok || current.raw !== raw;
        })) {
          this.bus.emit('save:error', {
            slot, reason: 'load_failed', error: 'The save changed while recovery was being checked. Try Continue again.',
          });
          return false;
        }
        recoveryKey = OLDER_AUTOSAVE_KEY;
        backupRaw = oldest.raw;
        backup = candidate;
      }
    }
    // A chosen earlier flight is a read, never a repair of the current Auto.
    // If the rotation moved while the confirmation was open, don't load a different flight.
    if (earlierAutosave && (!backup.ok || backup.env.savedAt !== earlierAutosave)) {
      this.bus.emit('save:error', { slot, reason: 'load_failed', error: 'The earlier autosave changed. Choose a save again.' });
      return false;
    }
    if (backup.ok) {
      if (this.bus && this.bus.emit) {
        this.bus.emit('save:envelopePrepared', { slot, data: backup.data });
      }
      // A queued load reports whether the route was handled. Recovery copy promotion and its
      // receipt instead wait for the winning candidate to finish its own restore.
      const restoreSeqBefore = this._restoreSequence;
      let deferredSuperseded = false;
      const restored = await this._restorePreparedEnvelopeAsync(backup, slot, Object.assign(
        { emitError: !!earlierAutosave, recovered: !earlierAutosave, requireCommit: true,
          onDeferredSuperseded: () => { deferredSuperseded = true; } },
        skippedNewer ? { skippedNewer } : null,
        { acceptSeq, acceptEpoch, rollbackSnapshot, rollbackSnapshotError }));
      if (earlierAutosave) return restored || deferredSuperseded;
      if (restored) {
        // A newer load took over this one: its world, not the recovered copy, is what the
        // player is in, so there is nothing to promote and no repair to announce.
        if (acceptEpoch !== this._runEpoch || acceptSeq !== restoreSeqBefore
          || this._restoreSequence !== restoreSeqBefore + 1) return true;
        const promoted = !isUnavailableAdventure(primary)
          && this._promoteRecoveryCopy(slot, backup, backupRaw, selectedPrimaryRaw, recoveryKey, nearerRaw);
        this._publishRecovery({
          slot,
          source: 'previous_generation',
          failedReason: primary.reason,
          recoveredSavedAt: backup.env.savedAt || null,
          recoveredVersion: backup.env.version | 0,
          promoted,
        });
        return true;
      }
      if (deferredSuperseded) return true;
    }
    if (this._restoreRequestStale(request)) return true;
    this.bus.emit('save:error', Object.assign(
      { slot, reason: primary.reason || 'no_save', recoveryReason: backup.reason || 'no_backup' },
      skippedNewer ? { skippedNewer } : null));
    return false;
  },

  /**
   * Worker-side envelope prepare for the Continue lane: the worker parses + checksums and the
   * envelope crosses postMessage already-cloned, so main keeps only the bounded preflight plus
   * migration/normalize — clonePlain is deliberately absent because nothing else shares the
   * worker's copy. Falls back to the synchronous prepare when no worker exists or the round
   * trip fails, preserving the exact failure vocabulary of the sync path.
   */
  // Verdict-only prepare for the newer-unplayable skip path: the worker runs the identical
  // gate set (parse/format/version/bounds/checksum/preflight/player) but returns no envelope —
  // the doomed slot's multi-MB clone never crosses postMessage, and the main thread never
  // yields for migrations/normalize on a verdict it will not restore.
  async _fallbackEnvelopeMeta(raw) {
    if (isGzippedSaveText(raw)) {
      const decoded = await decodeSaveEnvelopeText(raw);
      if (!decoded.ok) return decoded;
      raw = decoded.text;
    }
    const verdict = { ok: false, reason: 'load_failed' };
    const meta = this._prepareEnvelopeMeta(raw, verdict);
    return meta ? { ok: true, cardEnv: meta } : verdict;
  },

  _prepareEnvelopeMetaAsync(raw) {
    if (!raw) return Promise.resolve({ ok: false, reason: 'no_save' });
    if (typeof raw !== 'string') return Promise.resolve({ ok: false, reason: 'parse_failed' });
    const bytes = saveImportByteLength(raw);
    if (bytes > SAVE_IMPORT_MAX_BYTES) {
      return Promise.resolve(importLimitFailure('import_too_large', SAVE_IMPORT_MAX_BYTES, bytes));
    }
    if (typeof this._requestSaveWorker !== 'function' || typeof Worker !== 'function') {
      return this._fallbackEnvelopeMeta(raw);
    }
    return new Promise((resolve) => {
      let settled = false;
      const settle = (value) => {
        if (settled) return;
        settled = true;
        resolve(value);
      };
      const accepted = this._requestSaveWorker('restore_prepare_meta',
        { raw, currentVersion: CURRENT_VERSION },
        (message) => settle(message && message.result ? message.result : null),
        () => settle(null),
        { timeoutMs: 2500 });
      if (!accepted) settle(null);
    }).then((prepared) => {
      if (!prepared) {
        // Timeout/wedged-worker fallback: keep the env this parse already paid for — the
        // card consult consumes cardEnv instead of re-parsing the same multi-MB blob.
        return this._fallbackEnvelopeMeta(raw);
      }
      if (!prepared.ok) return { ok: false, reason: prepared.reason || 'load_failed' };
      return { ok: true, cardEnv: prepared.cardEnv || null };
    });
  },

  // The validated merged card map for the current write generation, detached and
  // stripped of scan-internal bookkeeping. Null until a validation/authoritative
  // scan has published this generation — callers (title, Load) keep painting the
  // persisted index cards until then, and trust this map over them afterwards:
  // it names every readable slot (even one the persisted index omits) and no
  // slot whose bytes failed validation (even one the index calls newest).
  validatedSlotCards() {
    const cache = this._slotIndexCache;
    if (!cache || cache.sig !== saveStoreSignature() || !cache.merged) return null;
    const out = {};
    for (const slot in cache.merged) {
      const card = cache.merged[slot];
      if (!card || typeof card !== 'object') continue;
      const clean = { ...card };
      delete clean._blobHash;
      delete clean._recoveryBlobHash;
      delete clean._recoveryCard;
      out[slot] = clean;
    }
    return out;
  },

  // The card projection a validated scan already produced for this slot — lives and dies
  // with the sig-keyed _slotIndexCache, so a same-generation write re-mints it instead of
  // serving stale data. Null when no scan produced one; the caller falls back to the
  // worker peek (W139-G2).
  slotCardData(slot) {
    const cache = this._slotIndexCache;
    return cache?.sig === saveStoreSignature() ? cache.cardDatas?.[slot] || null : null;
  },

  // The slot fill's card payload — canonical gzip decode + small projection only (no
  // migration/normalize: the portrait reads the stored shape verbatim). The parse normally
  // runs on the save worker; an unavailable/failed worker uses the same decoder locally.
  // World tables and thumbnail stay off postMessage; malformed data resolves null.
  peekSaveCardData(raw) {
    if (!raw || typeof raw !== 'string') return Promise.resolve(null);
    const readWithoutWorker = async () => {
      try {
        const decoded = await decodeSaveEnvelopeText(raw);
        return decoded.ok ? cardDataFromEnvelope(JSON.parse(decoded.text)) : null;
      } catch (_) { return null; }
    };
    if (typeof this._requestSaveWorker !== 'function' || typeof Worker !== 'function') {
      return readWithoutWorker();
    }
    return new Promise((resolve) => {
      let settled = false;
      const settle = (value) => {
        if (settled) return;
        settled = true;
        resolve(value);
      };
      const accepted = this._requestSaveWorker('peek_card_data',
        { raw },
        (message) => settle(message && message.result ? message.result : null),
        () => settle(null),
        { timeoutMs: 2500 });
      if (!accepted) settle(null);
    }).then((prepared) => (prepared && prepared.ok === true && prepared.cardData
      ? prepared.cardData
      : readWithoutWorker()));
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
        const cache = this._decodedSaveEnvelopes || (this._decodedSaveEnvelopes = new Map());
        cache.set(raw, prepared);
        while (cache.size > 8) cache.delete(cache.keys().next().value);
        this._rememberPreparedEnvelope(raw, prepared);
      }
      return prepared;
    };
    if (typeof this._requestSaveWorker !== 'function' || typeof Worker !== 'function') {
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
      const env = prepared.env;
      if (!env || typeof env !== 'object') return { ok: false, reason: 'bad_format' };
      try {
        const versionRead = readSaveVersion(env.version);
        if (!versionRead.ok) return versionRead;
        const ver = versionRead.version;
        // The worker's restore_prepare already ran the full-graph bound (preflighted flag);
        // an absent marker keeps the main-thread walk as the fallback for any worker build
        // that doesn't include it.
        if (prepared.preflighted !== true) {
          // Fallback lane only: preflight is a full-graph bound-walk on the envelope — yield
          // before it too so the loading shell paints instead of freezing on a mature save.
          await this._restoreFrameYield();
          const preflight = preflightSaveImport(env);
          if (!preflight.ok) return preflight;
        }
        // env.data is the worker's private structured clone: migrations may mutate it in place.
        const data = env.data;
        // The parse+checksum already ran in the worker; preflight/migrations/normalize stay on
        // main with the live section owners, but yield a frame
        // between the three object-graph walks so the loading shell paints between them.
        await this._restoreFrameYield();
        if (!runMigrations(data, ver)) return { ok: false, reason: 'migration_failed' };
        await this._restoreFrameYield();
        const normalized = normalizeRestorableData(data);
        if (!normalized.ok) return { ok: false, reason: normalized.reason };
        const preparedResult = { ok: true, env, data, version: ver };
        // A compressed generation the worker just proved stays readable to every sync
        // caller downstream (rollback verification, slot cards, NG+ prep). FIFO-capped
        // like _preparedEnvelopeCache: each generation mints a distinct multi-MB raw key
        // + full parsed envelope, so an uncapped map is the one unbounded save accretion
        // (W138 heap-floor F1) — a miss just re-runs this async lane.
        if (isGzippedSaveText(raw)) {
          try {
            const decoded = this._decodedSaveEnvelopes || (this._decodedSaveEnvelopes = new Map());
            decoded.set(raw, preparedResult);
            while (decoded.size > 8) decoded.delete(decoded.keys().next().value);
          } catch (err) { /* a cache miss only forces the async lane again */ }
        }
        this._rememberPreparedEnvelope(raw, preparedResult);
        return preparedResult;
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
    const acceptSeq = this._restoreSequence;
    const acceptEpoch = this._runEpoch;
    const request = { acceptSeq, acceptEpoch };
    const prepared = await this._prepareEnvelopeStringAsync(raw);
    if (this._restoreRequestStale(request)) return prepared.ok && options.requireCommit !== true;
    if (!prepared.ok) {
      if (prepared.reason === 'superseded') return false;
      this.bus.emit('save:error', {
        slot,
        reason: prepared.reason,
        ...(prepared.limit != null ? { limit: prepared.limit } : {}),
        ...(prepared.actual != null ? { actual: prepared.actual } : {}),
      });
      return false;
    }
    return this._restorePreparedEnvelopeAsync(prepared, slot, {
      ...request, importProfile: prepared.env?.profile, requireCommit: options.requireCommit === true,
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

  // Proven-envelope verdict cache: any lane that already verified a raw stored string
  // (a completed write, a paced validate, an async prepare) leaves its verdict here so the
  // next consumer — usually _writeSlot's previous-generation check — answers O(1) instead of
  // re-running a whole-ledger prepare over bytes this process already proved. FIFO-capped; a
  // miss costs nothing beyond the sync fallback the caller already had.
  _cachedPreparedEnvelope(raw) {
    const cache = this._preparedEnvelopeCache;
    if (!cache || typeof raw !== 'string') return null;
    return cache.get(raw) || null;
  },

  _rememberPreparedEnvelope(raw, prepared) {
    if (typeof raw !== 'string' || !prepared || prepared.ok !== true) return;
    const cache = this._preparedEnvelopeCache || (this._preparedEnvelopeCache = new Map());
    if (cache.has(raw)) cache.delete(raw);
    cache.set(raw, prepared);
    while (cache.size > 8) cache.delete(cache.keys().next().value);
  },

  /** Bounded sync validation only for the writer's previous-generation recovery decision. */
  _prepareEnvelopeForWriter(raw) {
    const prepared = this._prepareEnvelopeString(raw);
    if (prepared.reason !== 'compressed_envelope') return prepared;
    // Only the synchronous writer needs an uncached gzip previous-generation verdict.
    // Do not move this work onto title scans or the normal async Continue/load route.
    const decoded = decodeSaveEnvelopeForWriter(raw, SAVE_IMPORT_MAX_BYTES, preflightSaveImport);
    if (!decoded.ok) return decoded;
    let env;
    try { env = JSON.parse(decoded.text); }
    catch (_) { return { ok: false, reason: 'parse_failed' }; }
    if (decoded.profile != null && env && typeof env === 'object') env.profile = decoded.profile;
    return this._prepareEnvelope(env);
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
      const cached = this._decodedSaveEnvelopes && this._decodedSaveEnvelopes.get(raw);
      if (cached) return cached;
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
      const cached = this._decodedSaveEnvelopes && this._decodedSaveEnvelopes.get(raw);
      if (cached) return cached;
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
      const reason = adventureSaveIssue(env);
      if (reason) return { ok: false, reason };
      await this._restoreFrameYield();
      let data = clonePlain(env.data);
      if (!runMigrations(data, ver)) return { ok: false, reason: 'migration_failed' };
      await this._restoreFrameYield();
      const normalized = normalizeRestorableData(data);
      if (!normalized.ok) return { ok: false, reason: normalized.reason };
      return { ok: true, env, data, version: ver };
    } catch (err) {
      return { ok: false, reason: 'load_failed', error: err };
    }
  },

  // A gzip-compressed stored envelope. The wrapper carries fmt/version/savedAt/checksum at
  // top level so card and quota reads never pay a decode; `data` lives in the payload and is
  // normally decoded through the async worker lane; only writer recovery uses the bounded
  // synchronous codec. The cheap metadata peek must never become an implicit decode.
  // `_prepareEnvelopeStringAsync` caches each decoded envelope here keyed on its raw string so
  // a generation the async lane proved stays readable to every sync caller downstream.
  _peekSaveEnvelope(raw) {
    if (typeof raw !== 'string' || !isGzippedSaveText(raw)) return null;
    let env;
    try { env = JSON.parse(raw); } catch (_) { return { ok: false, reason: 'parse_failed' }; }
    if (!env || env.fmt !== SAVE_GZIP_FORMAT || typeof env.payload !== 'string') {
      return { ok: false, reason: 'bad_format' };
    }
    const versionRead = readSaveVersion(env.version);
    if (!versionRead.ok) return versionRead;
    return {
      ok: true,
      gz: true,
      env: { fmt: FMT, version: env.version, savedAt: env.savedAt || null, checksum: env.checksum || null },
    };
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
      const reason = !detached && adventureSaveIssue(env);
      if (reason) return { ok: false, reason };
      const data = detached ? env.data : clonePlain(env.data);
      if (!runMigrations(data, ver)) return { ok: false, reason: 'migration_failed' };
      const normalized = normalizeRestorableData(data, { rollback: detached });
      if (!normalized.ok) return { ok: false, reason: normalized.reason };
      return { ok: true, env, data, version: ver };
    } catch (err) {
      return { ok: false, reason: 'load_failed', error: err };
    }
  },

  // Restore sequence fences loads against other loads; run epoch fences them against New
  // Game and temporary launches. Both are needed because new-game does not open a restore.
  _restoreRequestStale(options = {}) {
    return (options.acceptSeq != null && options.acceptSeq !== this._restoreSequence)
      || (options.acceptEpoch != null && options.acceptEpoch !== this._runEpoch);
  },

  _commitImportedProfile(result, slot, options, request) {
    // A parsed candidate owns no profile writes. Commit only after its world finished,
    // including native reconciliation; a successor may run before the await resumes.
    if (options.rollback === true || result?.restored !== true || result.superseded === true || result.queued
      || request.acceptEpoch !== this._runEpoch
      || this._restoreSequence > request.acceptSeq + 1) return false;
    if (options.importProfile != null) this._importProfileSideBags({ profile: options.importProfile }, slot);
    return true;
  },

  _restorePreparedEnvelope(prepared, slot, options = {}) {
    const rollbackAttempt = options.rollback === true;
    if (this._rollbackInProgress && !rollbackAttempt) return false;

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
    if (this._restoring && !rollbackAttempt) {
      this.deferRunTransition(() => {
        try {
          return this._restorePreparedEnvelope(prepared, slot, options);
        } catch (error) {
          console.error('[save] deferred restore failed', error);
          this.bus.emit('save:error', { slot, reason: 'load_failed' });
          return { restored: false, slot, error: true };
        }
      });
      return true;
    }

    let rollbackSnapshot = null;
    if (!rollbackAttempt && this._hasPlayerEntity()) {
      try {
        rollbackSnapshot = this._captureRollbackSnapshot();
      } catch (err) {
        console.error('[save] rollback snapshot failed', err);
        if (options.emitError !== false) {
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
    try {
      const rollbackResult = this._restore(rollbackSnapshot.data, rollbackSnapshot.slot, {
        rollback: true,
        emitError: false,
        rollbackSnapshot: null,
      });
      if (!rollbackResult || rollbackResult.restored !== true) {
        throw new Error('rollback_restore_incomplete');
      }
    } catch (rollbackErr) {
      rollbackError = rollbackErr;
    } finally {
      this._rollbackInProgress = false;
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
    try {
      const rollbackResult = await this._restoreAsync(rollbackSnapshot.data, rollbackSnapshot.slot, {
        rollback: true,
        emitError: false,
        rollbackSnapshot: null,
      });
      if (!rollbackResult || rollbackResult.restored !== true) {
        throw new Error('rollback_restore_incomplete');
      }
    } catch (rollbackErr) {
      rollbackError = rollbackErr;
    } finally {
      this._rollbackInProgress = false;
    }
    this._endLoadFailure(failure, rollbackError);
    return false;
  },

  // A deferred rollback capture that refused inside the opened session reports the same
  // pre-destructive receipt the eager capture arm emits: the restore closed before any
  // chunk ran, so the world is intact and there is nothing to roll back to.
  _deferredCaptureFailure(slot, options, captureError) {
    console.error('[save] rollback snapshot failed', captureError);
    if (options.emitError !== false) {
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
    if (rollbackAttempt || !rollbackSnapshot || rollbackSnapshot.notNeeded) {
      this._restoreStrandedLoadMode();
      if (options.emitError !== false) {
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
    return { err, slot, options, strandedMode };
  },

  _endLoadFailure(failure, rollbackError) {
    const { err, slot, options, strandedMode } = failure;
    // A failed rollback leaves mode 'loading' stranded exactly like the no-rollback case —
    // the nested session discarded the outer capture at open, so hand the local copy back.
    if (rollbackError && strandedMode != null && this.state.mode === 'loading') {
      this.state.mode = strandedMode;
      this.bus.emit('mode:changed', { mode: strandedMode, previousMode: 'loading' });
    }
    if (options.emitError !== false) {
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
  _restoreStrandedLoadMode() {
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
    if (this._rollbackInProgress && !rollbackAttempt) return false;

    // NXI-234: the worker prepare is the slow leg — a newer load may have committed while it
    // ran. Bail before capturing a rollback snapshot over a world this load must not touch.
    if (!rollbackAttempt && this._restoreRequestStale(options)) {
      return options.requireCommit !== true;
    }

    // SFQ-B223, same rule the sync twin applies: a load arriving inside the restore window
    // defers whole — the deferred call re-runs this full path, so its rollback snapshot reads
    // the now-restored world instead of a half-restored one captured here. Rollback restores
    // are internal and must never defer.
    if (this._restoring && !rollbackAttempt) {
      let complete = null;
      const pending = options.requireCommit === true ? new Promise(resolve => { complete = resolve; }) : null;
      this.deferRunTransition(async () => {
        try {
          const accepted = await this._restorePreparedEnvelopeAsync(prepared, slot, options);
          if (complete) complete(accepted === true);
          return accepted;
        } catch (error) {
          console.error('[save] deferred restore failed', error);
          this.bus.emit('save:error', { slot, reason: 'load_failed' });
          if (complete) complete(false);
          return { restored: false, slot, error: true };
        }
      }, complete ? () => {
        options.onDeferredSuperseded?.();
        complete(false);
      } : null);
      // Slot requests report that the route was handled. Import's UI success means
      // committed: wait for the winning queued restore, or settle false if replaced.
      return pending || true;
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
        if (this._restoreRequestStale(options)) return options.requireCommit !== true;
        console.error('[save] rollback snapshot failed', rollbackSnapshotError);
        if (options.emitError !== false) {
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

    if (!rollbackAttempt && this._restoreRequestStale(options)) return options.requireCommit !== true;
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
      return this._handleLoadFailureAsync(err, slot, options, rollbackSnapshot, rollbackAttempt);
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

  // Async twin for the worker-backed load lane: serializeData stays one coherent task on a ticking
  // run — live-state readers cannot split across future ticks and remain an authoritative snapshot.
  // On a frozen run (pause menu, dock, stacked screen) the state is frozen, so the shared section
  // generator spreads capture over frames. Migration consumes the detached snapshot directly.
  async _captureRollbackSnapshotAsync(frozenBoundary) {
    const state = this.state;
    const slot = state && state.save && state.save.currentSlot
      ? state.save.currentSlot
      : 'quick';
    const previousStrict = this._rollbackCaptureActive;
    this._rollbackCaptureActive = true;
    let data;
    try {
      if (this.state && (this._frozenTickBoundary()
          || (typeof frozenBoundary === 'function' && frozenBoundary()))) {
        data = await this._serializeDataFrozenAsync(frozenBoundary);
      } else {
        data = this.serializeData();
      }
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
      const normalized = normalizeRestorableData(migrated, { rollback: true });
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
          this.bus.emit('save:error', { slot, reason: 'load_failed' });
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
      if (this._restoreRequestStale(options)) {
        return { restored: false, superseded: true, stale: true, slot };
      }
      const profile = this._readProfileSettings?.();
      // Match the existing settings restore precedence: the profile wins over the slot.
      const locale = profile?.locale || data?.settings?.locale || this.state.settings?.locale || 'en-US';
      await this.helpers.prepareLocale(locale);
      if (sequence !== this._restoreSequence || this._restoreRequestStale(options)) {
        return { restored: false, superseded: true, stale: true, slot };
      }
    }
    if (this._restoring) {
      const marker = { queued: true, stale: true, slot };
      this.deferRunTransition(() => {
        try {
          // The deferred continuation inherits this lane's pacing contract: the close
          // that drains it can run after the veil cleared, so re-entering the SYNC
          // _restore there would pay the whole generator inside one live-flight frame.
          // Same chunk sequence, just frame-gated like the original request.
          return this._restoreAsync(data, slot, options).catch((error) => {
            console.error('[save] deferred restore failed', error);
            this.bus.emit('save:error', { slot, reason: 'load_failed' });
            return { restored: false, slot, error: true };
          });
        } catch (error) {
          console.error('[save] deferred restore failed', error);
          this.bus.emit('save:error', { slot, reason: 'load_failed' });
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
        marker.resolved = await this._captureRollbackSnapshotAsync(() => this._restoring === true);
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
    this._restoreModeBeforeLoading = null;
    timeEffects = createTimeEffects(state); // fixtures may call _restore without init()
    this._beginRestoreSequence();
    restoreSource = `save:restore:${this._restoreSequence}`;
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
    try {
      // 1. meta (seed/version/playtime) first — enterSector & rng depend on meta.seed.
      this._restoreMeta(data.meta);
      // Clock must land before spawn/enterSector. Leaving the outgoing run's simTime in place
      // expires freshly rematerialized TTL entities, and a late overwrite cannot un-do that.
      this._restoreSimClock(data);

      // 2. Drop live-run mission runtime before restore events fire. entity:destroyed/sector:enter
      // listeners must not fail or spawn targets for missions from the pre-load game.
      this._clearMissionRuntimeForRestore();

      // 3. clear ALL transient entities (dispose meshes via entity:destroyed) and reset id allocator.
      yield* this._clearEntitiesChunked();
      this._reportRestoreProgress(0.08, 'Clearing the last flight');
      yield 'cleared';

      // Spawn enrichment must read the incoming run, never the outgoing sector's losses.
      yield* this._callDeserializeChunked('lossLedger', data.lossLedger);
      yield 'loss-ledger-restored';

      // 4. restore non-spatial subtrees (deps first).
      this._restorePlayer(data.player);
      yield 'player-restored';
      this._restoreCargo(data.cargo);
      yield 'cargo-restored';
      // A run of back-to-back subsystem restores is still one async-lane slice point per
      // call — the driver skips the real frame yield inside RESTORE_YIELD_SLICE_MS, so
      // cheap sections stay in-frame while a heavy one (solstice/factions) can't freeze
      // the loading paint in a single ~8-call brick.
      this._callDeserialize('morrow', data.morrow);
      yield 'morrow-restored';
      this._callDeserialize('vesper', data.vesper);
      yield 'vesper-restored';
      this._callDeserialize('bracket', data.bracket);
      yield 'bracket-restored';
      this._callDeserialize('ravel', data.ravel);
      yield 'ravel-restored';
      this._callDeserialize('solstice', data.solstice);
      yield 'solstice-restored';
      this._callDeserialize('rubric', data.rubric);
      yield 'rubric-restored';
      this._callDeserialize('ruckus', data.ruckus);
      yield 'ruckus-restored';
      this._callDeserialize('ruud', data.ruud);
      yield 'ruud-restored';
      this._callDeserialize('docket', data.docket);
      yield 'docket-restored';
      this._callDeserialize('salvage', data.salvage);
      yield 'salvage-restored';
      // Pro-experience outfit table: normalize records only here — post-restore outfit job
      // rebinding waits for the feature's own save:loaded subscription (INTEGRATION.md §3).
      this._callDeserialize('salvageOutfits', data.salvageOutfits);
      yield 'salvage-outfits-restored';
      // Before enterSector: the sector replan re-derives points/entities and the promotion
      // listener must already see durable pod records (stripped stays stripped, oxygen keeps
      // its clock). Absent key (pre-pod saves) → deserialize seeds an empty table.
      this._callDeserialize('survivorPod', data.survivorPod);
      yield 'survivor-pods-restored';
      // PORT-PRO-FIVE BLACKBOX RUNS: the wreck ledger/custody must restore before
      // enterSector replans the site and before _spawnPersistentEntities reconstructs
      // its saved bodies — a later call would let outgoing cleanup delete restored cargo.
      // Absent slice (pre-feature saves) seeds an empty ledger via deserialize(undefined).
      this._callDeserialize('derelictExpedition', data.derelictExpedition);
      yield 'derelict-expedition-restored';
      // PORT-PRO-FIVE GLASSWAKE: stage the storm ledger early; its own save:loaded
      // listener consumes the envelope after persistent actors respawn, using
      // sessionEntityIdRemap for generation-aware custody. Absent slice (old saves)
      // stages an empty expedition.
      this._callDeserialize('stormChase', data.stormChase);
      yield 'storm-chase-restored';
      yield* this._callDeserializeChunked('economy', data.economy);
      this._callDeserialize('economyContracts', data.economyContracts);
      yield 'economy-contracts-restored';
      this._callDeserialize('factions', data.factions);
      // Absent on older saves — the verge deserialize heals a missing bag to fresh state.
      this._callDeserialize('vergeCourt', data.vergeCourt);
      // Absent on older saves — the frontier deserialize heals a missing bag to fresh state.
      this._callDeserialize('frontierHomesteads', data.frontier);
      // Absent on older saves — the helix deserialize heals a missing bag to a fresh docket.
      this._callDeserialize('faction_helix', data.helix);
      // Absent on older saves — the vael deserialize heals a missing bag to a fresh ledger.
      this._callDeserialize('vaelLiens', data.vael);
      // Absent on older saves — each deserialize heals a missing bag to a fresh book.
      this._callDeserialize('faction_meridian', data.meridian);
      this._callDeserialize('archiveRedaction', data.archive);
      this._callDeserialize('tallyho', data.tallyho);
      // Absent on older saves — each deserialize heals a missing bag to a fresh ledger.
      this._callDeserialize('choirResonance', data.choir);
      this._callDeserialize('faction_concord', data.concord);
      this._callDeserialize('fulfillmentRoutes', data.fulfillment);
      yield 'deserialized-factions';
      // World resource compaction precedes npcJobs deserialization. Give it the incoming
      // saved jobs so it does not protect the outgoing run's sources during sector rebuild.
      yield* this._callDeserializeChunked('world', data.world, { npcJobs: data.npcJobs });
      yield 'deserialized-world';
      this._callDeserialize('reactiveMatter', data.reactiveMatter);
      this._callDeserialize('spectrum', data.spectrum);
      this._callDeserialize('orbitalGallery', data.orbitalGalleryLedger);
      this._callDeserialize('kineticLeague', data.kineticLeague);
      this._callDeserialize('mercyService', data.mercyService);
      this._callDeserialize('wreckCourt', data.wreckCourt);
      yield 'deserialized-physical-play';
      // Stash the SG-02 world snapshot: a fresh backend owner adopts it (boot-load, harness
      // reset); a live owner keeps its own world and the stash is dropped.
      this.registry?.get?.('physics')?.deserialize?.(data.physics, { deferNative: true });
      // Regional/POI aftermath must restore before enterSector publishes its gameplay inputs.
      this._callDeserialize('regionalEcology', data.regionalEcology);
      yield 'deserialized-regional-ecology';
      this._callDeserialize('livingPoiBehaviors', data.livingPoiBehaviors);
      yield 'deserialized-living-poi';
      this._restoreSignalInvestigation(data.signalInvestigation);
      yield 'deserialized-scanner';
      // The long incident/encounter tail is the restore's biggest contiguous un-sliced
      // block — each call below is its own slice point under the same driver cadence.
      yield* this._callDeserializeChunked('recoveryEncounter', data.recoveryEncounters);
      yield 'recovery-encounters-restored';
      this._callDeserialize('latchNine', data.latchNine);
      yield 'latch-nine-restored';
      this._callDeserialize('scissorwake', data.scissorwake);
      yield 'scissorwake-restored';
      this._callDeserialize('lastShift', data.lastShift);
      yield 'last-shift-restored';
      this._callDeserialize('redKite', data.redKite);
      yield 'red-kite-restored';
      this._callDeserialize('sableVenn', data.sableVenn);
      yield 'sable-venn-restored';
      this._callDeserialize('ilexArk', data.ilexArk);
      yield 'ilex-ark-restored';
      this._callDeserialize('kilnback', data.kilnback);
      yield 'kilnback-restored';
      this._callDeserialize('mothlight', data.mothlight);
      yield 'mothlight-restored';
      this._callDeserialize('palletJack', data.palletJack);
      yield 'pallet-jack-restored';
      this._callDeserialize('secondRinse', data.secondRinse);
      yield 'second-rinse-restored';
      this._callDeserialize('towlineTable', data.towlineTable);
      yield 'towline-table-restored';
      this._callDeserialize('borrowedSun', data.borrowedSun);
      yield 'borrowed-sun-restored';
      this._callDeserialize('borrowedVoice', data.borrowedVoice);
      this._reportRestoreProgress(0.12, 'Restoring pilot, cargo and economy');
      yield 'deserialized-core';

      // 5. spawn the saved player entity (fresh id) and adopt it.
      const savedPlayer = data.entities && data.entities.player;
      this._spawnPlayer(savedPlayer, entityIdRemap);
      // K1 presence is semantic run state. Restore it after the current player has a fresh id but
      // before world re-entry emits sector:enter and rematerializes route/presence actors.
      // Restore the singleton terminal garden before sector entry; saved live bodies adopt on save:loaded.
      this._callDeserialize('understoryGardens', data.understoryGardens);
      this._callDeserialize('factionPresence', data.factionPresence);
      yield 'deserialized-faction-presence';
      this._callDeserialize('bandRadio', data.bandRadio);
      yield 'deserialized-band-radio';
      this._callDeserialize('v2Flavor', data.v2Flavor);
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
      const industrialDisastersVerdict = restoreIndustrialDisasters(
        data.industrialDisasters, { state, registry: this.registry });
      if (!industrialDisastersVerdict.ok) {
        throw new Error(`industrialDisasters restore refused: ${industrialDisastersVerdict.reason || 'invalid save section'}`);
      }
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
      // Continue used to call enterSector while the main menu was still the live mode. The renderer
      // then took the in-flight sector-prewarm path instead of the loading compile path, and the
      // prewarm finally-hook could stampede authored upgrades after flight had already started.
      if (finalizeLoadedGame && state.mode !== 'loading') {
        const previousMode = state.mode;
        state.mode = 'loading';
        this._restoreModeBeforeLoading = previousMode;
        if (previousMode !== state.mode) {
          this.bus.emit('mode:changed', { mode: state.mode, previousMode });
        }
      }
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
      // enterSector's _placePlayer clobbers position → re-apply the saved pose now.
      this._applySavedPose(savedPlayer);
      this._reportRestoreProgress(0.17, 'Opening your save');
      yield 'sector-entered';
      // The restore plan deferred non-membership materialization onto _pendingResidency (the
      // membership sector already ran synchronously with durable records). Drain one plan entry
      // per restore yield so a mature save's neighbor materialization spreads across frames
      // instead of landing inside this chunk — plan order is preserved, so the post-drain state
      // is identical to the synchronous plan before later chunks read neighbor sectors.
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

      // The frame is runtime-only. Derive it from the restored global player pose before any
      // persistent actor or physics body can be created at an unnecessarily large local offset.
      const loadedPlayer = state.entities.get(state.playerId);
      if (loadedPlayer && loadedPlayer.pos) {
        const loadedOrigin = deriveFrameOrigin(loadedPlayer.pos, { x: 0, z: 0 });
        applyFrameOrigin(state, loadedOrigin);
      }

      // Shipbreaking-yard records restore before saved entities/combat are rebuilt —
      // hydration stays suspended until exact originals exist again (feature save contract).
      yield* restoreShipbreakingYardSteps(this, data);

      // 10. restore persistent saved actors after sector regeneration, which despawns non-player
      // entities from the previous live sector. Spawn order (and therefore ids/entityList order)
      // is identical to the monolithic call — the batch window only inserts presentation
      // yields so a mature save's respawn does not freeze the loading bar in one chunk.
      const rawPersistent = data.entities && data.entities.persistent;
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
      this._restoreEntityIdAllocator(data.entities);

      this._restoreCeresEntityReferences(data.entities?.ceresWorkfleetRefs, legacyFinite, entityIdRemap);
      yield 'entity-refs-restored';

      // 11. clear stale entity-id references (the saved targets belong to entities that no longer exist).
      this._clearStaleTargets();

      // 12. restore semantic SG-03 combat state after all save-restored actor ids are remapped.
      yield* this._restoreCombatSteps(data.combat, entityIdRemap, data.npcJobs);
      yield 'combat-ledger-restored';
      // Rig Workshop: after persistent entity ids and the combat ledger are remapped,
      // before deferred native reconciliation / save:loaded. Corrupt or conflicting
      // machine identity throws into the session rollback path (feature integration).
      restoreRigWorkshopSaveSlot(data, this.registry, entityIdRemap);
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
      this._callDeserialize('bombs', data.bombs);
      // FB-015: deployables re-stage after entities + combat attachments — charge plates
      // respawn with remapped owner/host refs, primed chains rebind to persistent hulls, the
      // web timer ledger claims its restored attachment ids, and a saved snare holds its
      // geometry until save:loaded re-stages the anchor line. Old saves without these keys
      // leave both systems at their natural reset.
      // The save rows are named data.charges/data.snares; the OWNERS register as
      // impulseCharges/masslineSnares. Deserialize resolves registry names — passing the
      // data key looked up nothing and silently dropped every deployed network on load.
      this._callDeserialize('impulseCharges', data.charges);
      yield 'impulse-charges-restored';
      this._callDeserialize('masslineSnares', data.snares);
      this._reportRestoreProgress(0.21, 'Restoring combat memory');
      yield 'combat-restored';

      // 13. restore missions/automation/settings.
      yield* this._restoreMissionsChunked(data.missions);
      yield 'missions-scalars-restored';
      this._callDeserialize('careerOrigins', data.careerOrigins);
      yield 'career-origins-restored';
      this._callDeserialize('careerLadders', data.careerLadders);
      this._restoreScenario(data.scenario);
      yield 'missions-restored';
      const missionsSys = this.registry && this.registry.get && this.registry.get('missions');
      if (missionsSys && sectorId && typeof missionsSys.spawnTargetsForSectorChunked === 'function') {
        yield* missionsSys.spawnTargetsForSectorChunked(sectorId);
      } else if (missionsSys && typeof missionsSys.spawnTargetsForSector === 'function' && sectorId) {
        missionsSys.spawnTargetsForSector(sectorId);
      }
      yield 'mission-targets-spawned';
      this._restoreAutomation(data.automation);
      yield 'automation-restored';
      this._restoreCrafting(data.crafting);
      this._reportRestoreProgress(0.215, 'Restoring automation');
      yield 'crafting-restored';
      // Offscreen sim state restores last (after world/factions/economy) so its drift overlay can
      // read the restored sector owners + faction power. runOfflineCatchup fires on save:loaded below.
      yield* this._callDeserializeChunked('sectorSim', data.sectorSim);
      yield 'sector-sim-restored';
      // §34 world-pressure bag (v19): absent key (older saves) restores the fresh
      // bag — tide flat at the sea floor, no audits filed, Slow Gray at the start index.
      yield* this._callDeserializeChunked('worldPressure', data.worldPressure);
      yield* this._callDeserializeChunked('lineProgression', data.lineProgression);
      yield 'world-pressure-restored';
      // PQ-014 live NPC jobs. All hulls were cleared above, so every restored job comes back VIRTUAL
      // and re-links to its rematerialized hull by worldRecordId on the next sector enter. Absent in
      // pre-v12 saves → migration seeds an empty bag → the runtime starts with no jobs.
      yield* this._callDeserializeChunked('npcJobsRuntime', data.npcJobs);
      this.registry?.get?.('world')?.finishResourceBodyRestore?.();
      yield 'jobs-restored';
      // Replace outgoing-run traffic causality after world/job restore; absent or malformed input
      // clears the compact record instead of retaining a same-process handoff.
      yield* this._callDeserializeChunked('traffic', data.traffic);
      // Claimed bases (after world so sectorId/poiId resolve to real sectors/POIs).
      yield* this._callDeserializeChunked('claims', data.claims);
      yield 'claims-restored';
      // Long Berth before crew: the yard's dock:docked homecoming listener on crew
      // only matters in play, but ordering keeps the home slice ahead of the roster
      // either way (v20).
      yield* this._callDeserializeChunked('longBerth', data.longBerth);
      yield 'long-berth-restored';
      yield* this._callDeserializeChunked('crew', data.crew);
      yield 'crew-restored';
      yield* this._callDeserializeChunked('asteroidSites', data.sites);
      this._resumeCeresEntityReferences();
      this._resumeCeresAttachmentRestore();
      yield* this._callDeserializeChunked('asteroidFormations', data.formations);
      this._reportRestoreProgress(0.22, 'Restoring world memory');
      yield 'deserialized-tail';
      yield* this._callDeserializeChunked('aceMemory', data.aceMemory);
      yield 'ace-memory-restored';
      yield* this._callDeserializeChunked('provenanceLedger', data.provenance);
      yield* this._callDeserializeChunked('aftermathWrecks', data.aftermathWrecks);
      // Pending kill cases + priced incidents must land before any post-load wreck resolution;
      // absent key (pre-docket saves) clears both ledgers — an honest empty case file.
      yield* this._callDeserializeChunked('lawSecurity', data.lawSecurity);
      yield 'law-security-restored';
      yield* this._callDeserializeChunked('fieldDepletion', data.fieldDepletion);
      // Interleave frame releases between independent deserializes: each group above owns a
      // disjoint ledger, so a yield here can't reorder anything the sim observes — it only keeps
      // the restore progress ring painting instead of freezing inside a long await window.
      yield 'deserialized-ledgers';
      // Genie 01: world memory. deserialize() validates a detached candidate and re-derives its
      // graph BEFORE adopting; null/absent starts an empty archive (old saves migrate cleanly).
      yield* this._callDeserializeChunked('chronicler', data.chronicler);
      yield 'chronicler-restored';
      // The chart's own memory (witnessed wreck marks, courier pins, world-beat dedupe keys).
      // A save without this section starts with an empty bag.
      this._restoreWorldNews(data.worldNews);
      yield 'world-news-restored';
      // FB-114: the first-hour rail restores BEFORE save:loaded so onboarding's handler
      // can resume the saved beat (restage cast, re-present the line) instead of running
      // the returning-pilot path. Absent key (pre-rail saves) resets to the pre-begin
      // baseline — a live session's rail must not bleed into the loaded game.
      this._callDeserialize('onboarding', data.onboarding);
      // Station-yard service jobs (repair/refuel booked before the save). Restores the parked
      // player block only — NPC client traffic is re-derived from the seeded schedule, and the
      // job stays parked until the player re-docks at that yard (ui.docked clears on load).
      this._callDeserialize('stationServices', data.stationServices);
      yield 'station-services-restored';
      // PULSE-MAIL / PULSE-TIME history. After the sector re-entry above, so the trigger events
      // enterSector fires land in the outgoing log instead of the restored one. An absent key
      // (older saves) hands undefined to the owners, which reset to a fresh log: the previous
      // run's delivered letters and spoken announcements must not bleed into the loaded game.
      this._callDeserialize('mail', data.mail);
      this._callDeserialize('worldClock', data.calendar);
      yield 'mail-calendar-restored';
      // Campaign-director durable state. Staged here so the director's save:loaded handler can
      // durable-merge it (named captains persist; transients rebuild). Absent in old saves → null
      // → the director starts fresh (migration-safe absence handling).
      this.state.encounterDirector = (data.encounterDirector && typeof data.encounterDirector === 'object')
        ? data.encounterDirector
        : null;
      // Genie 02: session-drama arc state rides the save:loaded payload — the owner's handler
      // schema-checks it against the restored sim clock and honestly resets when incompatible.
      this.state.tensionDirector = (data.tensionDirector && typeof data.tensionDirector === 'object')
        ? data.tensionDirector
        : null;
      // Nemesis packet: restore both slices through their owners BEFORE the save:loaded emission
      // so the owners' reconcile handlers run against the restored entity/world state. Unknown
      // future schema versions throw inside normalize (fail loudly, never erase a campaign);
      // absent slices (old saves) initialize an empty arc / empty deployment ledger.
      this._reportRestoreProgress(0.23, 'Restoring the campaign directors');
      yield 'deserialized-campaign';
      this._callDeserialize('nemesis', data.nemesis);
      yield 'nemesis-restored';
      this._callDeserialize('nemesisEncounter', data.nemesisDeployment);
      yield 'deserialized-nemesis';
      // Enemy Mind cognition namespace (version 1). Absent in older saves → cleared, so cognition
      // starts fresh at the resumed clock (the port lazily re-creates it). A future unknown
      // version throws rather than corrupting the runtime mid-sim.
      if (data.enemyMind == null) {
        this.state.enemyMind = null;
      } else {
        if (typeof data.enemyMind !== 'object' || data.enemyMind.version !== 1) {
          throw new Error(`Unsupported enemyMind save version: ${String(data.enemyMind && data.enemyMind.version)}`);
        }
        this.state.enemyMind = data.enemyMind;
      }
      // Packet 09: capital boss fights restore AFTER world + persistent entities + combat + the
      // mission owner (ledgers/target ids reconciled above), never before. Restore puts the saved
      // score records back at the same saved tick; rematerialized runtime ids are then resolved
      // per fight through the durable role keys and the overlay rebinds (new runtime ids cancel
      // stale world-space geometry and grant the resume warmup). Absent slice (old saves) is a
      // no-op; a present slice without its owner is a hard error rather than silent loss.
      yield* this._restoreCapitalBossFightsChunked(data.capitalBoss);
      // PORT-PRO-FIVE SWITCHBACK: rebinding waits for save:loaded; absent slice (old saves)
      // stages an empty raid ledger.
      this._callDeserialize('convoyRaid', data.convoyRaid);
      // PORT-PRO-FIVE TOWJAW: the adapter rebinding waits for the first fixed tick
      // after native entity owners have restored their bodies; absent slice no-ops.
      this._callDeserialize('towjaw', data.towjaw);
      // Close the transient drill session and discard pending SG-06 commands.
      // The live director reconstructs encounter state.
      this.state.drill = null;
      this.state.aiEncounter = { schemaVersion: AI_CONTRACT_VERSION, nextSeq: 1, commands: [] };
      // The pending-squad queue above is deliberately transient, but the caller's
      // _calledReinforcements latch rides its serialized entity. A caller whose announced squad
      // died in the rebuild must be allowed to call again — while a caller whose squad actually
      // arrived keeps the once-ever contract.
      this._reconcileReinforcementLatches(entityIdRemap);
      yield 'deserialized-transients';
      this._reportRestoreProgress(0.235, 'Restoring flight deck state');
      yield 'deserialized-flight';
      this._restoreFlight(data.flight);
      yield 'flight-restored';
      this._restoreNav(data.nav);
      // The mission restore already refreshed navigation while nothing was tracked, which picks the
      // first active job. The saved mission course names the job the player actually tracked: put
      // that selection back before save:loaded so Continue keeps it.
      this._restoreTrackedMissionFromNav();
      yield 'nav-restored';
      this._restoreSettings(data.settings);
      this._restoreScreenMemory(data.uiScreenMemory);
      this._restoreWatchlist(data.uiWatchlist);
      yield 'settings-restored';
      this._reconcileFlightReadyAfterLoad();
      yield 'deserialized-flight-inputs';

      // 14. rebuild master RNG from serialized CONTINUATION (H9), not seed alone.
      // simTime/tick were restored before spawn so sector rebuild sees the saved clock.
      this._restoreEntropy(data.entropy);
      yield 'entropy-restored';
      {
        const fieldsSys = this.registry?.get?.('fields');
        try {
          if (fieldsSys && typeof fieldsSys.deserializeChunked === 'function') {
            yield* fieldsSys.deserializeChunked(data.fields, entityIdRemap);
          } else {
            fieldsSys?.deserialize?.(data.fields, entityIdRemap);
          }
        } catch (err) {
          throw this._annotateRegion(err, 'fields');
        }
      }
      yield 'fields-restored';
      try {
        this.registry?.get?.('kineticCatalysts')?.deserialize?.(data.kineticCatalysts, entityIdRemap);
      } catch (err) {
        throw this._annotateRegion(err, 'kineticCatalysts');
      }
      try {
        this.registry?.get?.('environmentMaterials')?.deserialize?.(data.environmentMaterials, entityIdRemap);
      } catch (err) {
        throw this._annotateRegion(err, 'environmentMaterials');
      }
      yield 'environment-materials-restored';
      const stuntOwner = this.registry?.get?.('stuntGrammar');
      const restoreStunts = () => {
        try {
          stuntOwner?.deserialize?.(data.stunts, entityIdRemap, {
            pendingBodyRefs: [...(this._ceresEntityReferenceRestore?.pending?.values() || [])].map(entry => entry.alias),
          });
        } catch (err) {
          throw this._annotateRegion(err, 'stuntGrammar');
        }
        if (this._ceresEntityReferenceRestore) this._ceresEntityReferenceRestore.observersReady = true;
      };
      // The site's normal save:loaded handler creates its semantic bodies. Wait for that
      // frozen event drain, then restore this owner exactly once before gameplay can resume.
      const deferredStunts = !!this._ceresEntityReferenceRestore?.pending.size;
      if (!deferredStunts) restoreStunts();
      // 15. finalize.
      state.meta.version = CURRENT_VERSION;
      state.save.currentSlot = slot;
      state.save.lastRecovery = null;
      const previousMode = state.mode;
      state.mode = flightAdmissionPending ? 'loading' : 'flight';
      if (previousMode !== state.mode) {
        this.bus.emit('mode:changed', { mode: state.mode, previousMode });
      }

      // GOLD-LEDGER (row 444): the evidence board restores AFTER its evidence sources (story in
      // the missions bag, scanner clues, site records) so the re-validation reads what the
      // restored state actually earned — an unfound page drops, and its links go with it.
      deserializeShipLedgerBoard(data.shipLedger, state);
      revalidateShipLedgerBoard(state);
      yield 'ship-ledger-restored';
      this._reportRestoreProgress(0.24, 'Priming the flight deck');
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
        tacticalAI: data.tacticalAI || null,
        // Fresh canonical spawns receive fresh life tokens. Receipt the exact save-id bridge;
        // tactical memory must never infer that an arbitrary same-id occupant is the saved actor.
        tacticalAIEntityBindings: (() => {
          const savedRows = [data.entities?.player, ...(data.entities?.persistent || []),
            ...(data.entities?.ceresWorkfleetRefs || []).map((row) => ({ ...row, id: row.saveEntityId }))];
          const savedById = new Map(savedRows.filter(Boolean).map((row) => [row.id, row]));
          return (Array.isArray(data.tacticalAI?.bindings) ? data.tacticalAI.bindings : []).flatMap((binding) => {
            if (!binding || !['number', 'string'].includes(typeof binding.id)) return [];
            const saved = savedById.get(binding.id);
            if (!saved || saved.occupantGeneration == null || saved.occupantGeneration !== binding.generation) return [];
            const id = entityIdRemap.get(String(saved.id));
            const entity = id == null ? null : this.state.entities.get(id);
            return entity ? [{ saveId: saved.id, savedGeneration: saved.occupantGeneration,
              entityId: entity.id, generation: entity.occupantGeneration ?? null }] : [];
          });
        })(),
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
      if (data.drill) this._callDeserialize('drill', data.drill, { entityIdRemap });
      if (validMotion && options?.rollback !== true) {
        // Native adoption and restore listeners have finished, but gameplay is still frozen.
        // The later main-side mirror can include collisions or braking before event replay.
        this.bus.emit('save:restoreCommitted', {
          slot,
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
    delete state.restoreEnvelopeRecordIds;
    delete state.restoreEnvelopeStations;
    this._restoreStableEntityCarriers = null;
    this._lastAutosaveAt = nowMs(); // don't immediately autosave from the load's own sector:enter
    this._lastAutosavePlaytime = state.meta.playtimeS;
    // Release this failed session's physics barrier before a newer queued route can
    // install its native world. The older epilogue must not cancel that newer restore.
    if (restoreError != null) this.registry?.get?.('physics')?.cancelRestore?.();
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
    // Success or supersession owns 'loading' from here — the pending finalizer (or the newer
    // route) drives the exit, so the stranded-mode channel for THIS session is spent.
    this._restoreModeBeforeLoading = null;
    if (s.superseded) {
      return { restored: false, stale: true, superseded: true, slot, drained: drainedRunTransition };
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
      if (saved?.id === id && saved.ownerRef?.kind === 'player' && mirrorMatches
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
    this._sharedStoreMirrorGeneration = (this._sharedStoreMirrorGeneration || 0) + 1;
    this._sharedStoreCollectQueued = false;
    if (this._sharedStoreFlushTimer != null) clearTimeout(this._sharedStoreFlushTimer);
    this._sharedStoreFlushTimer = null;
    this._sharedStorePatch = null;
    this._sharedStoreExpectedPrimary = null;
    for (const waiter of this._sharedStoreMirrorWaiters || []) waiter.resolve(false);
    this._sharedStoreMirrorWaiters = [];
    this._removeUnloadExitSave();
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
    // One pass collects callers and fielded members; the caller→members index turns the
    // per-caller `fielded.some` scan into O(1) lookups (was 2 walks + callers×fielded).
    const callers = [];
    const fieldedByCaller = new Map();
    const unownedFielded = [];
    for (const e of state.entities.values()) {
      const ai = e && e.data && e.data.ai;
      if (!ai) continue;
      if (ai.spawnContext === 'sg06_reinforcement') {
        const enc = e.data && e.data.encounter;
        if (enc && enc.callerId != null) {
          const mapped = entityIdRemap && entityIdRemap.get(String(enc.callerId));
          const key = mapped == null ? enc.callerId : mapped;
          let bucket = fieldedByCaller.get(key);
          if (!bucket) fieldedByCaller.set(key, (bucket = []));
          bucket.push(e);
        } else {
          unownedFielded.push(e);
        }
      }
      if (ai._calledReinforcements === true && ai._reinforcementsDelivered !== true) {
        callers.push(e);
      }
    }
    for (const e of callers) {
      const ai = e.data.ai;
      let arrived = (fieldedByCaller.get(e.id) || []).length > 0;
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
    for (const entity of list) freeProjectileSlot(entity);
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
    state.playerId = e.id;
    state.nextEntityId = Math.max(state.nextEntityId, e.id + 1);
    if (entityIdRemap) {
      entityIdRemap.set('player', e.id);
      if (saved.id != null) entityIdRemap.set(String(saved.id), e.id);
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
          const persistent = (e.flags && e.flags.persistent) || (e.data && e.data.persistent);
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
        if (entityIdRemap && saved.id != null) entityIdRemap.set(String(saved.id), restoredStation.id);
        continue;
      }
      const spec = clonePlain(saved);
      delete spec._isPlayer;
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
        const carrier = indexedWorldRecordEntity(state, recordId);
        if (carrier && carrier.id !== state.playerId) {
          if (entityIdRemap && saved.id != null) entityIdRemap.set(String(saved.id), carrier.id);
          continue;
        }
      }
      // Reclaim the saved id when it is still free. entityList order at save time is not id
      // order (dead bodies leave swap-removed holes), so sequential re-allocation silently
      // permutes survivor ids and breaks save→load→continue state parity. The spawn helper
      // treats a positive spec.id as a reservation and falls back when it is taken.
      if (!(Number.isSafeInteger(spec.id) && spec.id > 0 && spec.id < Number.MAX_SAFE_INTEGER
          && !(state.entities && state.entities.has(spec.id))
          && !worldLedgerHoldsId(state.world, spec.id))) {
        delete spec.id;
      }
      const isProjectile = spec.type === 'projectile';
      // A restored gyre ball is transient too — it's a different type but the same
      // class of in-flight damage dealer, and the whole sim (snag/pull/suck guards,
      // sector regen wipe) relies on live bodies never carrying flags.persistent.
      const isGyreBall = !!(spec.data && spec.data.gyreLaunched);
      const isCapitalPlate = isDetachedCapitalPlate(spec);
      if (!isProjectile && !isGyreBall && (!Number.isFinite(spec.ttl) || spec.ttl <= 0)) spec.ttl = Infinity;
      // A restored round stays transient: it must not survive sector regeneration outlive its
      // clock, and a repeat save re-admits it through the same live-projectile clause.
      spec.flags = Object.assign({}, spec.flags, { persistent: !isProjectile && !isGyreBall && !isCapitalPlate, noInterp: true });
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
          if (entityIdRemap && saved.id != null) entityIdRemap.set(String(saved.id), carrier.id);
          continue;
        }
      }
      const savedActivity = spec.activity;
      delete spec.activity;
      const e = this.helpers.spawnEntity(spec);
      attachSavedActivity(e, savedActivity);
      bindRestoredCatalogStation(state, saved, e);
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
    if (saved.pos) { e.pos.set(saved.pos.x || 0, 0, saved.pos.z || 0); e.prevPos.copy(e.pos); }
    if (saved.vel) e.vel.set(saved.vel.x || 0, 0, saved.vel.z || 0);
    if (typeof saved.rot === 'number') { e.rot = saved.rot; e.prevRot = saved.rot; }
    if (typeof saved.angVel === 'number') e.angVel = saved.angVel;
    e.flags.noInterp = true; // skip interpolation this frame (teleport)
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

  /** Export a slot (or the live state) to a downloaded JSON file. Returns the envelope string. */
  exportSlot(slot) {
    slot = slot || this.state.save.currentSlot || 'quick';
    let json = null;
    try { json = this._rawForBlobKey(LS_PREFIX + slot); } catch (e) {}
    // Proven-envelope FIFO consult first: generations this process already wrote
    // or verified answer O(1); a miss pays the whole-ledger prepare as before.
    const primary = this._cachedPreparedEnvelope(json) || this._prepareEnvelopeString(json);
    if (!primary.ok) {
      let recovery = null;
      try { recovery = this._rawForBlobKey(RECOVERY_PREFIX + slot); } catch (e) {}
      let preparedRecovery = this._cachedPreparedEnvelope(recovery) || this._prepareEnvelopeString(recovery);
      if (!preparedRecovery.ok && slot === AUTOSAVE_SLOT) {
        recovery = this._readOlderAutosave();
        preparedRecovery = this._cachedPreparedEnvelope(recovery) || this._prepareEnvelopeString(recovery);
      }
      if (preparedRecovery.ok) {
        json = recovery;
        this.bus.emit('save:exportRecovery', {
          slot,
          source: 'previous_generation',
          failedReason: primary.reason,
          recoveredSavedAt: preparedRecovery.env.savedAt || null,
        });
      } else {
        json = null;
      }
    }
    return this._finishExportJson(json, slot);
  },

  /** Async twin of exportSlot for the UI path: memo consult first, paced prepare on miss. */
  async exportSlotAsync(slot) {
    slot = slot || this.state.save.currentSlot || 'quick';
    let json = null;
    try { json = this._rawForBlobKey(LS_PREFIX + slot); } catch (e) {}
    const primary = this._cachedPreparedEnvelope(json)
      || await this._prepareEnvelopeStringAsync(json).catch(() => ({ ok: false, reason: 'load_failed' }));
    if (!primary.ok) {
      let recovery = null;
      try { recovery = this._rawForBlobKey(RECOVERY_PREFIX + slot); } catch (e) {}
      let preparedRecovery = this._cachedPreparedEnvelope(recovery)
        || await this._prepareEnvelopeStringAsync(recovery).catch(() => null);
      if (!preparedRecovery?.ok && slot === AUTOSAVE_SLOT) {
        recovery = this._readOlderAutosave();
        preparedRecovery = this._cachedPreparedEnvelope(recovery)
          || await this._prepareEnvelopeStringAsync(recovery).catch(() => null);
      }
      if (preparedRecovery?.ok) {
        json = recovery;
        this.bus.emit('save:exportRecovery', {
          slot,
          source: 'previous_generation',
          failedReason: primary && primary.reason,
          recoveredSavedAt: preparedRecovery.env.savedAt || null,
        });
      } else {
        json = null;
      }
    }
    return this._finishExportJsonAsync(json, slot);
  },

  // Async twin of the _finishExportJson entry: the double-fail lane (primary and recovery
  // both unreadable) serializes live state through the sliced serialize instead of one
  // sync serialize + stringify — a mature world used to brick the export click in one task.
  async _finishExportJsonAsync(json, slot) {
    if (!json) {
      if (this._campaignSaveSuppressed()) {
        this.bus.emit('save:error', { slot, reason: 'temporary_session' });
        this.bus.emit('toast', { text: 'Temporary flight cannot be exported as an Adventure save. Choose an existing campaign slot.', kind: 'info', ttl: 4 });
        return null;
      }
      try {
        const runEpoch = this._runEpoch;
        const restoreSequence = this._restoreSequence;
        const restoringAtStart = this._restoring === true;
        const data = await this._serializeDataFrozenAsync();
        // A paced capture yields to New Game/run transitions. Recheck before giving
        // its bytes an Adventure envelope; the previous campaign no longer owns them.
        if (this._campaignSaveSuppressed()) {
          this.bus.emit('save:error', { slot, reason: 'temporary_session' });
          this.bus.emit('toast', { text: 'Temporary flight cannot be exported as an Adventure save. Choose an existing campaign slot.', kind: 'info', ttl: 4 });
          return null;
        }
        if (runEpoch !== this._runEpoch || restoreSequence !== this._restoreSequence
          || restoringAtStart || this._restoring === true) {
          this.bus.emit('save:error', { slot, reason: 'superseded' });
          this.bus.emit('toast', { text: 'Flight changed during export. Export again from the campaign you want to keep.', kind: 'info', ttl: 4 });
          return null;
        }
        const envelope = {
          fmt: FMT,
          version: CURRENT_VERSION,
          savedAt: new Date().toISOString(),
          playtimeS: Math.floor((this.state.meta && this.state.meta.playtimeS) || 0),
          slot: slot || (this.state.save && this.state.save.currentSlot) || 'quick',
        };
        json = encodeSavePayload({ descriptor: envelope, data }).json;
      } catch (e) { json = null; }
    }
    return this._finishExportJson(json, slot);
  },

  _finishExportJson(json, slot) {
    if (!json && this._campaignSaveSuppressed()) {
      this.bus.emit('save:error', { slot, reason: 'temporary_session' });
      this.bus.emit('toast', { text: 'Temporary flight cannot be exported as an Adventure save. Choose an existing campaign slot.', kind: 'info', ttl: 4 });
      return null;
    }
    if (!json) {
      try {
        const encoding = {};
        json = stringifySaveEnvelope(this.serialize(slot, encoding), encoding.dataJson);
      } catch { json = null; }
    }
    if (!json) { this.bus.emit('save:error', { slot, reason: 'export_failed' }); return null; }
    // FB-104 — the file is the transport for a machine move, so the profile side bags ride
    // along as a `profile` sibling of the envelope (never inside data: the checksum scope is
    // unchanged and an older build simply ignores the field). With neither bag stored the
    // export returns the envelope bytes untouched.
    json = this._attachProfileToExport(json);
    const date = new Date().toISOString().slice(0, 10);
    const filename = `spaceface_${slot}_${date}.json`;
    try {
      if (typeof document !== 'undefined' && typeof Blob !== 'undefined' && typeof URL !== 'undefined') {
        const blob = new Blob([json], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url; a.download = filename;
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 30000);
        this.bus.emit('toast', { text: 'Exported ' + filename, kind: 'success', ttl: 3 });
      }
    } catch (err) { this.bus.emit('save:error', { slot, reason: 'export_failed' }); }
    return json;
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
      try { raw = (typeof localStorage !== 'undefined') ? localStorage.getItem(key) : null; } catch (err) { raw = null; }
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
  // localStorage additively: the achievement write keeps the earliest unlock stamp and the max
  // of every counter, and mergeCrucibleProfiles never lowers a record. A hostile or unreadable
  // bag can forfeit its own transfer; it must never block or corrupt the world load.
  _importProfileSideBags(env, slot) {
    const profile = env && typeof env === 'object' ? env.profile : null;
    if (!profile || typeof profile !== 'object' || Array.isArray(profile)) return;
    if (typeof localStorage === 'undefined') return;
    const merged = {};
    try {
      if (profile.achievements != null) {
        const bag = saveAchievementBag(parseAchievementBag(profile.achievements), localStorage);
        if (bag) merged.achievements = Object.keys(bag.unlocked || {}).length;
      }
    } catch (err) { /* the bag forfeits; the world load continues */ }
    try {
      if (profile.crucibleMeta != null) {
        const incoming = parseCrucibleMeta(profile.crucibleMeta);
        const next = mergeCrucibleProfiles(incoming, loadCrucibleMeta(localStorage));
        if (saveCrucibleMeta(next, localStorage)) merged.crucibleMeta = true;
      }
    } catch (err) { /* the bag forfeits; the world load continues */ }
    if (!Object.keys(merged).length) return;
    this.bus.emit('save:profile-imported', { slot, ...merged });
    // The live achievement ledger folds store keys back in on this signal — the same one a
    // regular side-bag write emits — so imported medals and records light up without a reload.
    this.bus.emit('save:store-synced', { ok: true, durableStore: 'local', source: 'import' });
  },

  // FB-104 — an import without an explicit destination lands in the first empty numbered slot.
  // 'quick'/'auto' are system-owned and are never the silent answer; numbered slots beyond the
  // save screen's four remain loadable through listSlots, so a genuinely empty destination
  // always exists and nothing is ever silently overwritten.
  _firstEmptyImportSlot() {
    for (let n = 1; n <= 999; n += 1) {
      const slot = String(n);
      let occupied = false;
      try {
        occupied = typeof localStorage !== 'undefined'
          && (this._rawForBlobKey(LS_PREFIX + slot) != null
            || this._rawForBlobKey(RECOVERY_PREFIX + slot) != null);
      } catch (err) { occupied = false; }
      if (!occupied) return slot;
    }
    return 'quick';
  },

  /** Import a JSON envelope string: validate + migrate + load into `slot` or the first empty slot. */
  importString(jsonStr, slot) {
    return this.loadEnvelopeFromString(jsonStr, slot || this._firstEmptyImportSlot(), { requireCommit: true });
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
    // Same currency stamp the async load lanes take: the file read resolves on a later task,
    // and a restore that commits in between owns the error channel — a superseded import's
    // read failure must not reach the player over the newer run.
    const acceptSeq = this._restoreSequence;
    const acceptEpoch = this._runEpoch;
    const request = { acceptSeq, acceptEpoch };
    const reader = new FileReader();
    reader.onload = () => {
      if (this._restoreRequestStale(request)) { if (cb) cb(false); return; }
      const out = this.importString(String(reader.result || ''), slot);
      // Imports restore through the sliced async lane and report on resolution; rejection
      // paths still return a sync bool.
      if (out && typeof out.then === 'function') out.then((ok) => { if (cb) cb(!!ok); });
      else if (cb) cb(!!out);
    };
    reader.onerror = () => {
      if (!this._restoreRequestStale(request)) {
        this.bus.emit('save:error', { slot: 'import', reason: 'read_failed' });
      }
      if (cb) cb(false);
    };
    reader.readAsText(file);
  },
};

const CANONICAL_SAVE_SERIALIZE = save.serialize;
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

// Run the ordered migration chain from `fromVer` up to CURRENT_VERSION, mutating `data` in place.
// Returns false if the cinderglass migrate rejects the data, if a migration throws, or if the
// chain has a gap at `fromVer` (caller aborts the load without touching live state or the slot:
// a half-migrated save is never loaded as-is). Exported for the migration-ladder proof.
export function runMigrations(data, fromVer) {
  try { migrateCinderglassJob(data); } catch (err) { console.error('[save] cinderglass job invalid', err); return false; }
  let v = fromVer | 0;
  let guard = 0;
  while (v < CURRENT_VERSION && guard++ < 64) {
    const step = MIGRATIONS.find((m) => m.from === v);
    if (!step) {
      console.error('[save] migration chain gap at v' + v + ': refusing to load unmigrated data');
      return false;
    }
    try { step.fn(data); } catch (err) { console.error('[save] migration ' + v + '→' + step.to, err); return false; }
    v = step.to;
  }
  return v === CURRENT_VERSION;
}

function hasRestorablePlayer(data) {
  const player = data && data.entities && data.entities.player;
  return !!(player && typeof player === 'object');
}

function normalizeRestorableData(data, { rollback = false } = {}) {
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
  data.salvage = data.salvage && typeof data.salvage === 'object' && !Array.isArray(data.salvage)
    ? data.salvage
    : {};
  data.world = normalizeWorldSaveRecord(data.world);
  data.entities.player = normalizePlayerEntitySave(savedPlayer, data.player);
  return { ok: true };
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

function normalizePlayerEntitySave(saved, player) {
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
  const out = mergePlain(base, saved);
  out.type = 'ship';
  out.alive = true;
  out.pos = normalizedPos(saved.pos);
  out.vel = normalizedPos(saved.vel);
  out.rot = Number.isFinite(saved.rot) ? saved.rot : base.rot;
  out.team = Number.isFinite(saved.team) ? saved.team : base.team;
  out.factionId = saved.factionId || base.factionId;
  out.radius = positiveNumber(saved.radius, base.radius);
  out.mass = positiveNumber(saved.mass, base.mass);
  out.data = normalizePlayerEntityData(saved.data, base.data, defId, fittings);
  // A coherent save keeps its death-moment wreck (hull 0 stays 0). A garbage entity
  // (no defId/weapons, zero maxima) is not a wreck — it is repaired into the starter
  // ship, so its junk vitals must not override the restored base spec.
  normalizeVitals(out, base, needsPlayerEntityRepair(saved));
  if (!out.flags || typeof out.flags !== 'object' || Array.isArray(out.flags)) out.flags = {};
  return out;
}

function normalizePlayerEntityData(savedData, baseData, defId, fittings) {
  const data = mergePlain(baseData || {}, savedData || {});
  data.defId = data.defId || defId;
  if (!data.derived || typeof data.derived !== 'object' || !Number.isFinite(data.derived.hullMax) || data.derived.hullMax <= 0) {
    data.derived = clonePlain(baseData.derived);
  }
  if (!Array.isArray(data.weapons) || !data.weapons.length) data.weapons = clonePlain(baseData.weapons || []);
  if (!data.miningBeam || typeof data.miningBeam !== 'object') data.miningBeam = clonePlain(baseData.miningBeam || null);
  if (!Array.isArray(data.fittings) || !data.fittings.length) data.fittings = clonePlain(baseData.fittings || fittings || []);
  if (!data.combat || typeof data.combat !== 'object') data.combat = { targetId: null, lockTarget: null, lockProgress: 0 };
  data.intent = null;
  return data;
}

function normalizeVitals(out, base, repairGarbage = false) {
  out.hullMax = positiveNumber(out.hullMax, base.hullMax);
  out.shieldMax = nonNegativeNumber(out.shieldMax, base.shieldMax);
  out.capMax = positiveNumber(out.capMax, base.capMax);
  out.armorMax = nonNegativeNumber(out.armorMax, base.armorMax);
  out.armorFlat = nonNegativeNumber(out.armorFlat, base.armorFlat);
  // repairGarbage: the saved entity was incoherent (no defId/weapons, zero maxima), so its
  // vitals are junk rather than a death-moment wreck; ignore them and start from the base ship.
  out.hull = boundedVital(repairGarbage ? NaN : out.hull, out.hullMax, base.hull, true);
  out.shield = boundedVital(repairGarbage ? NaN : out.shield, out.shieldMax, base.shield, true);
  out.cap = boundedVital(repairGarbage ? NaN : out.cap, out.capMax, base.cap, true);
  out.armorHp = boundedVital(repairGarbage ? NaN : out.armorHp, out.armorMax, base.armorHp, true);
  out.thrust = positiveNumber(out.thrust, base.thrust);
  out.turnRate = positiveNumber(out.turnRate, base.turnRate);
  out.maxSpeed = positiveNumber(out.maxSpeed, base.maxSpeed);
  out.drag = positiveNumber(out.drag, base.drag);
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

function normalizedPos(pos) {
  return {
    x: Number.isFinite(pos && pos.x) ? pos.x : 0,
    z: Number.isFinite(pos && pos.z) ? pos.z : 0,
  };
}

function positiveNumber(value, fallback) {
  return Number.isFinite(value) && value > 0 ? value : fallback;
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

function plainEntity(e, isPlayer) {
  const out = {};
  for (const k in e) {
    if (shouldSkipEntitySaveKey(k)) continue;
    const v = e[k];
    if (k === 'flags') {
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
  // ensure pos/vel are {x,z} even if the Vector3 check above missed (defensive)
  if (e.pos) out.pos = { x: e.pos.x, z: e.pos.z };
  if (e.vel) out.vel = { x: e.vel.x, z: e.vel.z };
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
const BOOST_SIM_STATE_KEYS = new Set(['_burnT', '_burnCdT', '_boostArmed']);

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

function serializePlayerRecord(state, capturedCollections = null) {
  const player = state && state.player || {};
  let out;
  if (!capturedCollections) {
    out = clonePlain(player);
  } else {
    out = {};
    for (const key in player) {
      if (isUnsafePlainKey(key) || key === 'cargo') continue;
      if (key === 'ownedShips') out.ownedShips = capturedCollections.ownedShips;
      else if (key === 'moduleInventory') out.moduleInventory = capturedCollections.moduleInventory;
      else {
        const value = clonePlain(player[key]);
        if (value !== undefined) out[key] = value;
      }
    }
    if (Array.isArray(player.ownedShips) && !Object.hasOwn(out, 'ownedShips')) {
      out.ownedShips = capturedCollections.ownedShips;
    }
    if (Array.isArray(player.moduleInventory) && !Object.hasOwn(out, 'moduleInventory')) {
      out.moduleInventory = capturedCollections.moduleInventory;
    }
  }
  if (Object.prototype.hasOwnProperty.call(out, 'loadoutPresets') && !Array.isArray(out.loadoutPresets)) {
    out.loadoutPresets = [];
  } else if (!Object.prototype.hasOwnProperty.call(out, 'loadoutPresets')
    && state && state.meta && state.meta.createdAt === 'schema-fixture') {
    out.loadoutPresets = [];
  }
  delete out.cargo;
  // Telekinesis aim/charge is transient play state (src/systems/telekinesis.js): never saved.
  delete out.telekinesis;
  // The sim's published lead (combat/aimPoint.js publishAimLead) is rebuilt every tick, never saved.
  delete out.aimLead;
  // The scanner's hail mirror is rebuilt null on init/load (scanner.js _contactHail setter), never saved.
  delete out.hailTargetId;
  // The salvage bay is saved once, as an optional key of the cargo record (_serializeCargo), never twice.
  delete out.salvageBay;
  // stationContacts owns these durable station stories; the player envelope carries their
  // bounded projection, consumed back into the native stationLife owner on Continue.
  delete out.stationLife;
  const stationNews = stationLifeSaveProjection(state && state.stationLife, state && state.simTime);
  if (Object.keys(stationNews.rescueNotices).length || Object.keys(stationNews.deeds).length) {
    out.stationLife = stationNews;
  }
  return out;
}

// A top-level collection big enough that one structured clone outlives the slice target rides
// the chunked bag lane: begin stamps the container, parts fill it in bounded posts. `source`
// snapshots the items at entry-build time, so live-aliased subsystems can't shift mid-post.
function autosaveBagEntriesFor(key, value) {
  if (Array.isArray(value)) {
    if (value.length < AUTOSAVE_BAG_CHUNK_MIN) return null;
    const items = value.slice();
    const out = [{ type: 'encode_bag_begin', key, kind: 'array', length: items.length }];
    for (let start = 0; start < items.length; start += AUTOSAVE_BAG_CHUNK_ITEMS) {
      out.push({
        type: 'encode_bag_part', key, source: items,
        start, end: Math.min(items.length, start + AUTOSAVE_BAG_CHUNK_ITEMS),
      });
    }
    return out;
  }
  if (value && typeof value === 'object') {
    const pairs = Object.entries(value);
    if (pairs.length < AUTOSAVE_BAG_CHUNK_MIN) return null;
    const out = [{ type: 'encode_bag_begin', key, kind: 'object', length: pairs.length }];
    for (let start = 0; start < pairs.length; start += AUTOSAVE_BAG_CHUNK_ITEMS) {
      out.push({
        type: 'encode_bag_part', key, source: pairs,
        start, end: Math.min(pairs.length, start + AUTOSAVE_BAG_CHUNK_ITEMS),
      });
    }
    return out;
  }
  return null;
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
  const roots = new Map();
  for (const [key, value] of Object.entries(data)) {
    if (value && typeof value === 'object') roots.set(value, key);
  }
  const seen = new WeakSet();
  const pending = [state];
  while (pending.length) {
    const value = pending.pop();
    if (!value || typeof value !== 'object' || seen.has(value)) continue;
    if (roots.has(value)) throw new Error('Live save section: ' + roots.get(value));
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
// between the entity, combat and navigation readers, including across paced yields.
function worldCaptureLinks() {
  const carriers = new Map();
  return {
    carriers, refusedJobs: new Set(),
    carrier(entity) {
      let copy = carriers.get(entity.id);
      if (!copy) {
        // The activity stamp is non-enumerable and plainEntity saves it explicitly.
        copy = { ...entity, activity: entity.activity, data: { ...entity.data } };
        carriers.set(entity.id, copy);
      }
      return copy;
    },
  };
}

function captureSaveSection(section, save, state, links) {
  try { return section.capture(save, state, links); }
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

function clonePlain(v) {
  if (v == null) return v;
  const t = typeof v;
  if (t === 'number') return Number.isFinite(v) ? v : 0;
  if (t === 'string' || t === 'boolean') return v;
  if (t === 'function') return undefined;
  if (Array.isArray(v)) return v.map(clonePlain);
  if (t === 'object') {
    if (v.isVector3 || v.isObject3D || v.isMesh) {
      // a stray Vector3 → {x,z}; any other THREE object is dropped.
      if (v.isVector3) return { x: v.x, z: v.z };
      return undefined;
    }
    if (v instanceof Map || v instanceof Set) return undefined;
    const out = {};
    for (const k in v) {
      if (isUnsafePlainKey(k)) continue;
      const cv = clonePlain(v[k]);
      if (cv !== undefined) out[k] = cv;
    }
    return out;
  }
  return undefined;
}

function mergePlain(base, patch) {
  const out = clonePlain(base || {});
  if (!patch || typeof patch !== 'object') return out;
  for (const k in patch) {
    if (isUnsafePlainKey(k)) continue;
    const pv = patch[k];
    if (pv && typeof pv === 'object' && !Array.isArray(pv)) {
      out[k] = mergePlain(out[k] && typeof out[k] === 'object' && !Array.isArray(out[k]) ? out[k] : {}, pv);
    } else {
      out[k] = clonePlain(pv);
    }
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

function navString(value) {
  return typeof value === 'string' && value ? value : null;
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

function navObjectiveSummary(nav) {
  const waypoint = nav && nav.waypoint;
  if (!waypoint || typeof waypoint !== 'object' || Array.isArray(waypoint)) return '';
  const label = navString(waypoint.label);
  const reason = navString(waypoint.reason);
  const text = label || reason;
  if (waypoint.kind === 'trade') return clipSaveSummary('Route: ' + (text || 'Trade destination'));
  if (waypoint.kind === 'mission') return clipSaveSummary('Mission: ' + (text || 'Tracked contract'));
  if (waypoint.kind === 'story') return clipSaveSummary('Story: ' + (text || 'Story objective'));
  if (waypoint.onboarding) return clipSaveSummary('Tutorial: ' + (text || 'Tutorial objective'));
  return clipSaveSummary('Objective: ' + (text || 'Waypoint'));
}

function missionObjectiveSummary(missions, trackedMissionId) {
  const active = missions && Array.isArray(missions.active) ? missions.active.filter((m) => m && m.status === 'active') : [];
  if (!active.length) return '';
  const tracked = trackedMissionId ? active.find((m) => m.id === trackedMissionId) : null;
  const mission = tracked || active[0];
  const title = playerFacingContractTitle(mission);
  return clipSaveSummary('Mission: ' + (title || 'Active contract'));
}

function storyObjectiveSummary(story) {
  const beatIndex = Number.isFinite(story && story.beatIndex) ? story.beatIndex : 0;
  const beat = STORY_BEATS[beatIndex];
  if (!beat) return '';
  const title = readableMissionType(beat.id || ('beat_' + beatIndex));
  const objective = beat.objective || 'Follow the current story objective.';
  return clipSaveSummary('Story: ' + title + ' - ' + objective);
}

function resumeObjectiveSummary(parts) {
  return parts.navSummary || parts.missionSummary || parts.storySummary || '';
}

// Profile sidecars share the save namespace, but can never be game-load targets.
export function isSaveSlotId(slot) {
  return isSaveSlotIdPure(slot, {
    savePrefix: LS_PREFIX,
    achievementsStorageKey: ACHIEVEMENTS_STORAGE_KEY,
    crucibleMetaStorageKey: CRUCIBLE_META_STORAGE_KEY,
  });
}

function newerSaveCard(slot, raw) {
  try {
    const env = JSON.parse(raw);
    if (!env || (env.fmt !== FMT && env.fmt !== SAVE_GZIP_FORMAT)
      || !Number.isSafeInteger(env.version) || env.version <= CURRENT_VERSION) return null;
    return { slot, savedAt: env.savedAt || '', version: env.version, reason: 'newer_version' };
  } catch (_) { return null; }
}

function normalizeSlotIndex(idx) {
  const out = {};
  if (!idx || typeof idx !== 'object') return out;
  if (Array.isArray(idx)) {
    for (const item of idx) {
      if (!item || item.slot == null) continue;
      const slot = String(item.slot);
      if (!isSaveSlotId(slot)) continue;
      out[slot] = clonePlain(Object.assign({ slot }, item));
    }
    return out;
  }
  for (const slot in idx) {
    if (!isSaveSlotId(slot)) continue;
    const meta = idx[slot];
    if (!meta || typeof meta !== 'object' || Array.isArray(meta)) continue;
    out[slot] = clonePlain(Object.assign({ slot }, meta));
  }
  return out;
}

function mergeSlotIndexes(indexed, scanned) {
  const out = {};
  for (const slot in (scanned || {})) out[slot] = scanned[slot];
  for (const slot in (indexed || {})) out[slot] = mergeSlotMeta(indexed[slot], out[slot]);
  return out;
}

// A legacy hash proves the bytes, not whether the old writer admitted an arena.
function trustedCampaignCard(card) {
  return !!card && card.round == null && card.summary?.round == null && !adventureSaveIssue(card);
}

function unavailableSlot(slot, card, reason) {
  return { slot, savedAt: card?.savedAt || '', playtimeS: card?.playtimeS ?? 0, reason };
}

// A second Load row belongs to Auto. It never enters the slot index or competes for Continue.
function earlierAutosaveCard(primary, backup) {
  return backup.savedAt && slotMetaScore(backup) < slotMetaScore(primary)
    ? { ...backup, slot: AUTOSAVE_SLOT, integrity: 'recovery' } : null;
}

function withRecovery(slot, primary, backup) {
  if (primary && !isUnavailableAdventure(primary)) {
    if (slot !== AUTOSAVE_SLOT || primary.reason) return primary;
    const earlierAutosave = earlierAutosaveCard(primary, backup);
    return earlierAutosave ? { ...primary, earlierAutosave } : primary;
  }
  return { ...backup, slot, recoveryAvailable: true, integrity: 'recovery' };
}

function mergeSlotMeta(indexed, scanned) {
  if (isUnavailableAdventure(scanned) || scanned?.reason === 'newer_version') return scanned;
  if (scanned && indexed && !trustedCampaignCard(indexed)) return scanned;
  if (!indexed) return scanned || null;
  if (!scanned) return indexed;
  const indexedScore = slotMetaScore(indexed);
  const scannedScore = slotMetaScore(scanned);
  const scannedIsNewer = scannedScore > indexedScore;
  const scannedIsTieWithContext = scannedScore === indexedScore && !hasSlotContext(indexed) && hasSlotContext(scanned);
  return scannedIsNewer || scannedIsTieWithContext
    ? Object.assign({}, indexed, scanned, { slot: scanned.slot || indexed.slot })
    : Object.assign({}, scanned, indexed, { slot: indexed.slot || scanned.slot });
}

function hasSlotContext(meta) {
  return !!(meta && (
    meta.sectorName || meta.shipName || meta.objectiveSummary ||
    meta.navObjectiveSummary || meta.missionSummary || meta.storySummary
  ));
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

function liveSlotSummary(slot, envelope, state) {
  const sectorId = state && state.world && state.world.currentSectorId;
  const sector = sectorId && state.world.sectors && state.world.sectors[sectorId];
  const shipDef = (state && state.player && state.player.ownedShips && state.player.ownedShips[state.player.activeShipIndex] || {}).defId || null;
  const navSummary = navObjectiveSummary(state && state.nav);
  const missionSummary = missionObjectiveSummary(state && state.missions, state && state.ui && state.ui.trackedMissionId);
  const storySummary = storyObjectiveSummary(state && state.story);
  const summary = normalizeSlotSummary(
    envelope && envelope.summary,
    buildSlotSummary({ state, playtimeS: envelope && envelope.playtimeS }));
  return {
    slot,
    savedAt: envelope && envelope.savedAt,
    playtimeS: envelope && envelope.playtimeS,
    summary,
    round: summary.round,
    build: summary.build,
    minutes: summary.minutes,
    credits: state && state.player ? state.player.credits : undefined,
    sectorName: (sector && sector.name) || sectorId || '',
    shipName: shipDef || '',
    navObjectiveSummary: navSummary,
    missionSummary,
    storySummary,
    objectiveSummary: resumeObjectiveSummary({ navSummary, missionSummary, storySummary }),
    endingChoice: completedEndingChoiceFromStory(state && state.story) || undefined,
    version: envelope && envelope.version,
  };
}

/**
 * The slot's game-mode word, resolved from the envelope the card already reads.
 * PRO-20: swarm and gauntlet runs never reach a campaign slot (autosave and every
 * write path refuse them while a survival run is live, and physics-venue flights
 * are lifetime-owned), so the only modes a stored envelope can hold are adventure
 * and racing — an adventure file with a live authored circuit race aboard. The word
 * is DERIVED on the read path; the envelope bytes are untouched.
 */
export function resolveSlotModeWord(data) {
  const missions = normalizeMissionSavePayload(data && data.missions);
  const active = Array.isArray(missions.active) ? missions.active : [];
  for (const mission of active) {
    if (!mission || mission.status !== 'active' || mission.type !== 'race') continue;
    const params = mission.params && typeof mission.params === 'object' ? mission.params : null;
    // An authored circuit race (board, board race, time trial, cup heat) carries the
    // circuit's contract id. Adventure speed contracts share type 'race' but name an
    // adventureSpeedId with racingKind 'adventure' — those stay adventure content.
    if (!params || typeof params.racingContractId !== 'string' || !params.racingContractId) continue;
    if (typeof params.adventureSpeedId === 'string' && params.adventureSpeedId) continue;
    if (params.racingKind === 'adventure') continue;
    return 'racing';
  }
  return 'adventure';
}

/**
 * Menu card for one written envelope. Credits, ship, route, and story come from that envelope,
 * not from whatever the live run did while the bytes were encoding. `sectorNameOf` resolves the
 * frozen sector id against the authored table; it must not read the live current sector.
 * Untrusted disk scans keep the checksum gate in `slotMetaFromEnvelope` so this write path does
 * not stringify the whole save a second time.
 */
export function slotCardFromEnvelopeData(slot, env, sectorNameOf = null) {
  if (!env || typeof env !== 'object' || env.fmt !== FMT) return null;
  const versionRead = readSaveVersion(env.version);
  if (!versionRead.ok) return null;
  const data = env.data;
  if (!data || typeof data !== 'object' || Array.isArray(data)) return null;
  const player = data.player && typeof data.player === 'object' && !Array.isArray(data.player) ? data.player : {};
  const world = data.world && typeof data.world === 'object' && !Array.isArray(data.world) ? data.world : {};
  const meta = data.meta && typeof data.meta === 'object' && !Array.isArray(data.meta) ? data.meta : {};
  const sectorId = typeof world.currentSectorId === 'string' ? world.currentSectorId : '';
  const named = typeof sectorNameOf === 'function' ? sectorNameOf(sectorId) : '';
  const sector = sectorId && world.sectors && world.sectors[sectorId];
  const activeIndex = Number.isInteger(player.activeShipIndex) ? player.activeShipIndex : 0;
  const ownedShips = Array.isArray(player.ownedShips) ? player.ownedShips : [];
  const activeShip = ownedShips[activeIndex] || ownedShips[0] || {};
  const missions = normalizeMissionSavePayload(data.missions);
  const story = data.story || missions.story;
  const navSummary = navObjectiveSummary(data.nav);
  const missionSummary = missionObjectiveSummary(missions, null);
  const storySummary = storyObjectiveSummary(story);
  const playtimeS = Number.isFinite(env.playtimeS) ? env.playtimeS : meta.playtimeS;
  // The header summary wins when the writer stamped one; an older envelope derives
  // the same card from its data, so no slot ever lists blank for want of the stamp.
  const summary = normalizeSlotSummary(env.summary, buildSlotSummary({ data, playtimeS }));
  return {
    slot,
    savedAt: env.savedAt || meta.lastSavedAt || meta.savedAt || '',
    playtimeS: Number.isFinite(playtimeS) ? playtimeS : 0,
    summary,
    round: summary.round,
    build: summary.build,
    minutes: summary.minutes,
    credits: Number.isFinite(player.credits) ? player.credits : undefined,
    sectorName: named || sector?.name || SECTOR_NAME_BY_ID.get(sectorId) || sector?.id || sectorId || '',
    shipName: activeShip.defId || '',
    navObjectiveSummary: navSummary,
    missionSummary,
    storySummary,
    objectiveSummary: resumeObjectiveSummary({ navSummary, missionSummary, storySummary }),
    endingChoice: completedEndingChoiceFromSaveData(data) || undefined,
    mode: resolveSlotModeWord(data),
    version: env.version,
    ...(typeof env.label === 'string' && env.label.trim() ? { label: env.label.trim().slice(0, 48) } : {}),
    ...(boundSlotThumbnail(env.thumbnail)
      ? { thumbnail: boundSlotThumbnail(env.thumbnail) }
      : {}),
  };
}

// The gzip wrapper's top-level fields are enough to keep a compressed slot discoverable in
// index-scan fallbacks — the richer card written at save time still wins while the index lives.
function slotMetaFromGzipEnvelope(slot, env) {
  if (!env || typeof env !== 'object' || env.fmt !== FMT) return null;
  const versionRead = readSaveVersion(env.version);
  if (!versionRead.ok) return null;
  return {
    slot,
    savedAt: env.savedAt || '',
    playtimeS: 0,
    sectorName: '',
    shipName: '',
    navObjectiveSummary: '',
    missionSummary: null,
    storySummary: null,
    objectiveSummary: '',
    version: versionRead.version,
    gz: true,
  };
}

function slotMetaFromEnvelope(slot, env) {
  if (!env || typeof env !== 'object' || env.fmt !== FMT) return null;
  const versionRead = readSaveVersion(env.version);
  if (!versionRead.ok) return null;
  const data = env.data;
  if (!data || typeof data !== 'object' || Array.isArray(data)) return null;
  if (env.checksum) {
    try {
      if (fnv1a(safeStringify(data)) !== env.checksum) return null;
    } catch (err) {
      return null;
    }
  }
  return slotCardFromEnvelopeData(slot, env, null);
}

function readableMissionType(value) {
  return String(value || 'contract')
    .split(/[\s_]+/)
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');
}

function clipSaveSummary(value) {
  const s = String(value || '').replace(/\s+/g, ' ').trim();
  return s.length > 96 ? s.slice(0, 93).trimEnd() + '...' : s;
}

function sanitizeRestoredSettings(settings) {
  const s = settings && typeof settings === 'object' && !Array.isArray(settings) ? settings : {};
  if (!s.gameplay || typeof s.gameplay !== 'object' || Array.isArray(s.gameplay)) s.gameplay = {};
  s.gameplay.physicsBackend = DEFAULT_PHYSICS_BACKEND;
  s.gameplay.aiBackend = DEFAULT_AI_BACKEND;
  // Saves written before the legacy flight system was deleted carry a backend name; it is ignored.
  delete s.gameplay.flightBackend;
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
  s.gameplay.pursuitSlotAssist = s.gameplay.pursuitSlotAssist === true;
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
  // CONTROLLER-1: 'twinstick' is the shipping pad scheme; 'drive' survives only as an explicit
  // stored choice — a missing or garbage value normalizes to the default.
  if (gp.scheme !== 'twinstick' && gp.scheme !== 'drive') gp.scheme = 'twinstick';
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
  const s = sanitizeRestoredSettings(clonePlain(settings || {}));
  const out = { version: SETTINGS_VERSION };
  for (const key of PROFILE_ROOT_KEYS) out[key] = s[key];
  for (const section of PROFILE_WHOLE_SECTIONS) out[section] = clonePlain(s[section] || {});
  out.gameplay = profileGameplaySnapshot(s.gameplay);
  return out;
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

function normalizeMissionSavePayload(d) {
  if (!d || typeof d !== 'object') return {};
  // Legacy saves stored { missions:{...}, story:{...} } before the save system delegated to the
  // missions system's own serializer.
  if (d.missions && !d.boards && !d.active) {
    return Object.assign({}, d.missions, { story: d.story || d.missions.story });
  }
  return d;
}
