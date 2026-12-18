// src/audio/sessionVoices.js — FX-22: the one session record for transient audio state.
//
// Everything that must die at a run boundary lives here and only here: scheduled
// (future-start) voices, active one-shots, sustained loops, queued bark notices and
// captions, per-sound cooldowns, and adaptive music state. `resetAudioSession` cancels
// the voices through host hooks (the synth voices own their nodes; this module owns
// *which* voices exist and when they stop belonging to the session) and restores every
// transient field to its `init()` value, so the new run's first sounds are never
// suppressed by the old run's clocks and no old cue can sound in the new context.
//
// Deliberately untouched, by design: the unlocked AudioContext and its graph (one
// context, reused — never closed, suspended or rebuilt here), every user preference
// (volume/mute/accessibility settings live outside `rt` transient state), and the
// expensive context-portable caches (PCM bakes, sample residency, bark buffers, stem
// schedulers) — those hold no session identity and cannot sound on their own. Async
// bark/instructor continuations capture `audioSessionGeneration(rt)` and drop their
// scheduled plays when the generation has moved on.

function clearCollection(collection) {
  if (!collection) return;
  if (Array.isArray(collection)) collection.length = 0;
  else if (typeof collection.clear === 'function') collection.clear();
}

/** The generation an async continuation captured; a mismatch means "previous session". */
export function audioSessionGeneration(rt) {
  return rt ? (rt._sessionGen || 0) : 0;
}

/**
 * Advance the session generation without a full reset — the death boundary uses
 * this so cold-buffer bark/instructor continuations captured before the lethal
 * tick drop instead of scheduling into the death cam. Same counter the boundary
 * replacement bumps; same-run books are untouched.
 */
export function bumpAudioSessionGeneration(rt) {
  if (!rt) return 0;
  const gen = (rt._sessionGen || 0) + 1;
  rt._sessionGen = gen;
  return gen;
}

/**
 * Cancel every future-start voice (a kill boom built now to crest after its whine).
 * These have not sounded yet, so they stop on the spot instead of fading; anything
 * already audible is left to the callers' fade/release paths.
 */
export function cancelPendingVoices(rt, hooks = {}) {
  if (!rt || !Array.isArray(rt._pendingVoices)) return;
  const pending = rt._pendingVoices;
  for (const voice of pending) {
    if (hooks.stopVoiceNow) hooks.stopVoiceNow(voice);
    else if (voice) voice._stopped = true;
  }
  pending.length = 0;
}

/**
 * Drop queued notifications that have not surfaced yet: arbiter-bound barks waiting
 * for `voice:surface`, captions scheduled for a deferred voice body, the brief
 * surface-memory map, held opening payoffs, and the comms phrase backlog. None of
 * these may fire in the next context; the text floor owns any line the player must
 * still read.
 */
export function cancelQueuedNotices(rt) {
  if (!rt) return;
  clearCollection(rt._pendingBarkVoices);
  clearCollection(rt._pendingBarkCaptions);
  clearCollection(rt._recentVoiceSurfaces);
  clearCollection(rt._openingPayoffs);
  clearCollection(rt._commsPhrases);
}

/**
 * Replace the session. Cancels scheduled/active/looping voices, drops queued
 * notices, resets cooldowns to their `init()` values and restarts adaptive music
 * from 'calm' (the next `_recomputeMusic` derives the new context's state from live
 * state — docked lands instantly there, everything else through the normal hold).
 * `forceUndock` marks a brand-new run/menu session, which can never be cruising;
 * a save/sector boundary keeps the cruise desire so `_frame` re-arms the loop that
 * the restored state actually wants.
 */
export function resetAudioSession(rt, hooks = {}, { forceUndock = false } = {}) {
  if (!rt) return 0;
  const gen = bumpAudioSessionGeneration(rt);

  // --- voices -----------------------------------------------------------------
  // Pending (not yet started): stop now. Bound mix voices (_shieldRestoreVoice,
  // _championVoice, _strainVoice, ...) are nulled here; the host releases/fades any
  // it still tracks before calling in, and anything left in rt.voices fades through
  // the stolen-voice 10 ms path so a boundary never clicks.
  cancelPendingVoices(rt, hooks);
  const dying = rt._dyingVoices || (rt._dyingVoices = []);
  if (Array.isArray(rt.voices)) {
    for (const voice of rt.voices) {
      if (!voice || voice._stopped) continue;
      if (hooks.fadeVoice) hooks.fadeVoice(voice);
      else voice._stopped = true;
      dying.push(voice);
    }
    rt.voices.length = 0;
  }
  // Sustained loops: release through the authored envelope tail, then drop the map.
  // The stopped voices stay in rt.loopVoices so `_gcVoices` disposes their nodes at
  // stopAt; state-derived loops (remote engines, approach hum, gate throat,
  // slipstream) re-derive from the new state on the next frames.
  if (rt.loops) {
    for (const key of Object.keys(rt.loops)) {
      const voice = rt.loops[key];
      if (voice && hooks.endLoopVoice) hooks.endLoopVoice(voice);
      else if (voice) voice._stopped = true;
      delete rt.loops[key];
    }
  }
  rt._shieldRestoreVoice = null;
  rt._strainVoice = null;
  rt._bridleVoice = null;
  rt._loadedBridle = null;
  rt._championVoice = null;
  rt._bossFallVoice = null;
  rt._roundClearVoice = null;

  // --- queued notices -----------------------------------------------------------
  cancelQueuedNotices(rt);

  // --- listener / elementary latch ---------------------------------------------
  rt._listenerId = null;
  rt._elemVoice = null;

  // --- cooldowns & one-shot memories (init values; tick/clock-keyed) -------------
  rt._signatureLastAt = Object.create(null);
  // Entity-keyed admit books on sim clocks (kill: sim-ms, weak-point: sim tick):
  // both lazy-create on the caller, and both compare `now - last < gap` with no
  // backwards guard — a recycled entity id would stay suppressed until the new
  // clock caught up to the outgoing run's stamps. Null rearms them (FX-22 R2).
  rt._killAdmit = null;
  rt._weakPointAdmit = null;
  rt._momentCues = null;
  rt._combatFeedbackAdmit = null;
  rt._aftermathHush = null;
  rt._heardRecipes = new Set();
  rt._heardAudioTick = -1;
  rt._impactVoiceMarks = new Map();
  rt._chunkVoiceBook = null;
  rt._layerVoiceBook = null;
  rt._missionVoiceStamps = null;
  rt._anomalyHeard = null;
  clearCollection(rt._anomalyCandidates);
  clearCollection(rt._packCallHorned);
  clearCollection(rt._waspPasses);
  clearCollection(rt._screenNotes);
  clearCollection(rt._senseSuspicion);
  clearCollection(rt._buildIdentityHeard);
  clearCollection(rt._poiRevealHeard);
  clearCollection(rt._wreckBearingHeard);
  clearCollection(rt._mechanicDockSaid);
  rt._shieldBlipLastAtS = -Infinity;
  rt._shieldBlipLastTick = -Infinity;
  rt._lastDamageT = -1e9;
  rt._lastDoctrineCueAt = -1e9;
  rt._doctrineThreatUntil = -1e9;
  rt._lastAccelTransitionMs = 0;
  rt._lastTrafficBlipAt = 0;
  rt._lastMachineryAt = 0;
  rt._lastSquelchEndTime = 0;
  rt._criticalSquelchUntilMs = 0;
  rt._playerCriticalSquelchUntilMs = 0;
  rt._lastWhipMs = -1e9;
  rt._lastBellTime = 0;
  rt._lastMurmurTime = 0;
  rt._commsChatterUntilS = 0;
  rt._commsImmediateUntilS = 0;
  rt._commsContext = null;
  rt._masslineReelLastTick = -1e9;
  rt._masslineStrainLastS = -Infinity;
  rt._masslineAttachSpokeTick = null;
  rt._masslineBreakSpokeTick = null;
  rt._masslinePlayerCutTick = null;
  rt._reelSeatArmed = false;
  rt._reelSeatLastTick = -1e9;
  rt._reelSeatTravelWU = 0;
  rt._pocketBeatAt = -Infinity;
  rt._senseAlertAt = -Infinity;
  rt._senseSuspiciousAt = -Infinity;
  rt._standingCueAt = null;
  rt._dockClunkTick = null;
  rt._juiceHeat = null;
  rt._juiceShield = null;
  rt._juiceSlots = null;
  rt._juiceSlotReadyLastS = -Infinity;
  rt._fireHeldPrev = false;
  rt._brakeWasHeld = false;
  rt._tetherWasTaut = false;
  rt._scoopCombo = null;
  rt._stuntLift = 0;
  rt._stuntLiftUntil = 0;
  rt._stuntHushMs = 0;
  rt._stuntFuseKey = null;
  rt._swarmChain = 0;
  rt._heroMusicAt = 0;
  rt._incomingMassWarnUntil = 0;
  rt._fuelThin = null;
  rt._fuelPrevWarn = null;
  rt._fuelEmptyStung = false;
  rt._fuelVoiceArmed = false;
  rt._shieldRestored = false;
  rt._wreckCooling = null;
  clearCollection(rt._wreckCoolingRows);
  rt._gateThroatCaption = null;
  rt._hearingGate = null;
  rt._hearingKind = null;
  rt._cueVariants = null;
  rt._wantedSearchInside = null;
  rt._engineTier = 'idle';
  rt._engineTierSince = 0;
  rt._engineIdentityEntity = null;
  rt._engineIdentityDriveId = null;
  rt._engineIdentityMass = NaN;
  rt._engineIdentityFlightClass = null;
  rt._engineIdentity = null;
  rt._nextRemoteEngineS = 0;
  clearCollection(rt._remoteRows);
  rt._nextLoopPositionUpdate = 0;
  rt._loopPositionDirty = true;

  // --- desired-loop flags (state-derived loops re-arm from live state) ----------
  rt._wantBeam = {};
  rt._wantBeamLife = {};
  rt._wantMining = null;
  rt._wantDrillGrind = false;
  if (forceUndock) rt._wantCruise = false;

  // --- alarms ---------------------------------------------------------------------
  rt.alarms = { lowShield: false, lowHull: false };
  rt._alarmNext = { lowShield: 0, lowHull: 0 };
  rt._alarmFlip = { lowShield: false };

  // --- transient music state -------------------------------------------------------
  // Back to the init posture; `_recomputeMusic` derives the new context from live
  // state on the next frame (`_musicDirty` + `_nextMusicScan = 0` force it now).
  rt.musicState = 'calm';
  rt.threat = 0;
  rt._pendingState = null;
  rt._pendingSince = 0;
  rt._stateSince = 0;
  rt._scoreHeatLevel = undefined;
  rt._themeSectorId = null;
  rt._themeFactionId = null;
  rt._themeMatrix = null;
  rt._encounterArc = null;
  rt._encounterPhase = null;
  rt._encounterPending = null;
  rt._encounterPendingSince = undefined;
  rt._committedHostiles = 0;
  rt._committedArmed = false;
  // The boss latch is entity-ID state from the outgoing session; a save restore
  // re-seeds it from live entities (`_seedBossLatchFromState`) right after reset.
  if (!(rt._bossIds instanceof Set)) rt._bossIds = new Set();
  rt._bossIds.clear();
  rt._bossActive = false;
  rt._bossMixLatch = false;
  rt._activeCombatEncounters?.clear?.();
  rt._stemTargets = null;
  // Keep paused flags for surviving stem schedulers so the next mix can resume them.
  rt._stemQuietSince = null;
  rt._stemLandAt = 0;
  rt._bandBedIntent = { active: false, reason: 'not-tuned' };
  rt._scoreTransitionsSeen = null;
  rt._pitRow = null;
  rt._hush = null;
  rt._breachActive = false;
  rt._breachIntensity = 0;
  rt._breachNextGroanS = 0;
  rt._nextMusicScan = 0;
  rt._musicDirty = true;

  return gen;
}
