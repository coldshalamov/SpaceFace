// src/audio/sessionVoices.js — FX-22: the one session record for transient audio state.
//
// `createAudioSession()` is the record: every queued notice, cooldown, entity-keyed admit book,
// music posture and Elementary parameter that belongs to ONE run, at its starting value. Boot
// (`audio.init`) and every boundary assign the same record, so a field added here is fresh in
// both places and there is no second list to keep in step.
//
// `replaceAudioSession()` is the boundary: cancel what the old session scheduled or left
// sounding (through host hooks — the synth voices own their nodes, this module owns *which*
// voices exist), bump the session identity, then assign a fresh record.
//
// Deliberately NOT in the record: the unlocked AudioContext, its graph and output device, every
// user preference, values that mirror a live node's last write, and the expensive
// context-portable caches (PCM bakes, samples, bark buffers, stem schedulers). Async
// bark/instructor continuations capture `audioSessionGeneration(rt)` and drop their plays when
// the generation has moved on.

/** A fresh session's transient state. Called once at boot and once per session replacement. */
export function createAudioSession() {
  return {
    _sessionBoundary: null,

    // --- queued notices ---
    _pendingBarkVoices: new Map(),
    _pendingBarkCaptions: [],
    _recentVoiceSurfaces: new Map(),
    _openingPayoffs: [],
    _commsPhrases: [],
    _pendingClear: null,

    // --- handles to this session's voices (the voices themselves are cancelled first) ---
    _shieldRestoreVoice: null,
    _strainVoice: null,
    _bridleVoice: null,
    _loadedBridle: null,
    _championVoice: null,
    _bossFallVoice: null,
    _roundClearVoice: null,
    _foundryPressVoices: null,
    _railgunSpoolVoices: null,
    _railgunSpoolOwnerId: null,
    _railgunSpoolWeaponId: null,
    _chargeWhineUntilS: 0,

    // --- listener / Elementary parameters ---
    _listenerId: null,
    _elemVoice: null,

    // --- admit books and one-shot memories (many are keyed by entity ids a new run reuses) ---
    _signatureLastAt: Object.create(null),
    _killAdmit: null,
    _weakPointAdmit: null,
    _surrenderAdmit: null,
    _casualtyAdmit: null,
    _tumbleAdmit: null,
    _throwQuietAt: null,
    _refusalAdmit: null,
    _feelVerbAdmit: null,
    _bombPhaseAdmit: null,
    _bombBlinkNext: null,
    _dartFuses: null,
    _momentCues: null,
    _combatFeedbackAdmit: null,
    _aftermathHush: null,
    _recipeCaptionTimes: null,
    _heardRecipes: new Set(),
    _heardAudioTick: -1,
    _impactVoiceMarks: new Map(),
    _chunkVoiceBook: null,
    _layerVoiceBook: null,
    _missionVoiceStamps: null,
    _anomalyHeard: null,
    _anomalyCandidates: null,
    _packCallHorned: null,
    _waspPasses: null,
    _screenNotes: null,
    _senseSuspicion: null,
    _buildIdentityHeard: null,
    _poiRevealHeard: null,
    _wreckBearingHeard: null,
    _mechanicDockSaid: null,
    _wonderTick: null,
    _seamFractureCue: null,
    _roomKillLastMs: null,

    // --- cooldown clocks ---
    _shieldBlipLastAtS: -Infinity,
    _shieldBlipLastTick: -Infinity,
    _lastDamageT: -1e9,           // sim-time of last player damage (for inCombatRecent)
    _lastDoctrineCueAt: -1e9,
    _doctrineThreatUntil: -1e9,
    _lastAccelTransitionMs: 0,
    _lastTrafficBlipAt: 0,
    _lastMachineryAt: 0,
    _nextRadioTickTime: 0,
    _lastSquelchEndTime: 0,
    _criticalSquelchUntilMs: 0,
    _playerCriticalSquelchUntilMs: 0,
    _lastWhipMs: -1e9,            // wallclock of last near-miss whip-crack (min-gap collapse)
    _lastBellTime: 0,
    _lastMurmurTime: 0,
    _commsChatterUntilS: 0,
    _commsImmediateUntilS: 0,
    _commsContext: null,
    _masslineReelLastTick: -1e9,
    _masslineStrainLastS: -Infinity,
    _masslineAttachSpokeTick: null,
    _masslineBreakSpokeTick: null,
    _masslinePlayerCutTick: null,
    _reelSeatArmed: false,
    _reelSeatLastTick: -1e9,
    _reelSeatTravelWU: 0,
    _pocketBeatAt: -Infinity,
    _senseAlertAt: -Infinity,
    _senseSuspiciousAt: -Infinity,
    _standingCueAt: null,
    _dockClunkTick: null,
    _juiceHeat: null,
    _juiceShield: null,
    _juiceSlots: null,
    _juiceSlotReadyLastS: -Infinity,

    // --- edge detectors and latches ---
    _fireHeldPrev: false,         // input.fire edge detect for the dead-trigger clack
    _brakeWasHeld: false,
    _prevSpeed: undefined,
    _tetherWasTaut: false,
    _scoopCombo: null,
    _stuntLift: 0,
    _stuntLiftUntil: 0,
    _stuntHushMs: 0,
    _stuntFuseKey: null,
    _swarmChain: 0,
    // The haul as the ear knows it (feelVerbCues). A won run is left without a word that it was put down.
    _haul: null,
    haulCount: 0,
    _heroMusicAt: 0,
    _incomingMassWarnUntil: 0,
    _fuelThin: null,
    _fuelPrevWarn: null,
    _fuelEmptyStung: false,
    _fuelVoiceArmed: false,
    _shieldRestored: false,
    _wreckCooling: null,
    _wreckCoolingRows: null,
    _gateThroatCaption: null,
    _hearingGate: null,
    _hearingKind: null,
    _cueVariants: null,
    _wantedSearchInside: null,
    _pickupHoldRefusedUnit: 0,
    _pickupHoldRefusedCommodity: null,

    // --- engine identity (entity-keyed) ---
    _engineTier: 'idle',
    _engineTierSince: 0,
    _engineIdentityEntity: null,
    _engineIdentityDriveId: null,
    _engineIdentityMass: NaN,
    _engineIdentityFlightClass: null,
    _engineIdentity: null,
    _nextRemoteEngineS: 0,
    _nextLoopPositionUpdate: 0,
    _loopPositionDirty: true,

    // --- desired loops: `_frame` starts whatever these ask for, so they die with the run ---
    _wantBeam: {},                // owners desiring a beam loop (started on resume)
    _wantBeamLife: {},
    _wantMining: null,            // { minerId, targetId } desired mining loop
    _wantDrillGrind: false,       // state-derived deep-drill bed
    _wantCruise: false,

    // --- alarms ---
    alarms: { lowShield: false, lowHull: false },
    _alarmNext: { lowShield: 0, lowHull: 0 }, // next scheduled beep time (ctx.currentTime)
    _alarmFlip: { lowShield: false },

    // --- swarm round / champion ---
    _pitPhase: null,
    _pitRank: 0,
    _pitLost: false,
    _pitRow: null,
    _playerResidue: null,
    _bossClearAt: 0,
    _championFight: null,
    _championAct: 0,

    // --- ducks and hush ---
    _commsDuckUntilS: 0,
    _commsDuckGain: null,         // null reads as the published COMMS_DUCK level
    _commsDuckLive: 1,
    _musicDuckReqs: [],           // live music duck requests {source, gain, endS, endWall}
    _musicDuckLive: 1,            // smoothed duck level folded into the music target
    _musicDuckLastS: undefined,
    _musicDuckLastWall: undefined,
    _weightDuckEnvelope: null,
    _hush: null,                  // active breathless-moment envelope (see HUSH / hushGainAt)
    _breachActive: false,         // hysteresis latch for resolveBreachState
    _breachIntensity: 0,          // smoothed 0..1 muffle depth
    _breachNextGroanS: 0,         // ctx.currentTime of next scheduled stress groan

    // --- adaptive music: back to calm; the dirty flag makes the next frame derive the new
    // context from live state (docked lands instantly there, the rest through the normal hold) ---
    musicState: 'calm',
    threat: 0,
    _stateSince: 0,               // wallclock when current music state started
    _pendingState: null,
    _pendingSince: 0,
    _scoreHeatLevel: undefined,
    _themeSectorId: null,
    _themeFactionId: null,
    _themeMatrix: null,
    _encounterArc: null,
    _encounterPhase: null,
    _encounterPending: null,
    _encounterPendingSince: undefined,
    _committedHostiles: 0,
    _committedArmed: false,
    _activeCombatEncounters: new Set(),
    // Entity-id state: a save restore re-seeds it from live entities right after replacement.
    _bossIds: new Set(),
    _bossActive: false,
    _bossMixLatch: false,
    // `_stemIdle` is not here: it describes the surviving stem schedulers, which the next mix wakes.
    _stemTargets: null,
    _stemQuietSince: null,
    _stemLandAt: 0,
    // The place layer only. The tuned station (`_radioBedIntent`) rides through a sector door, so
    // sectorScoreBeds releases it at the boundaries that end a run.
    _bandBedIntent: { active: false, reason: 'not-tuned', layer: 'place' },
    _scoreTransitionsSeen: null,
    _nextMusicScan: 0,
    _musicDirty: true,
  };
}

/** The generation an async continuation captured; a mismatch means "previous session". */
export function audioSessionGeneration(rt) {
  return rt ? (rt._sessionGen || 0) : 0;
}

/**
 * Advance the session generation without a full replacement — the death boundary uses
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
 * surface-memory map, held opening payoffs, and the comms phrase backlog. The death
 * boundary needs only this part; a replacement gets empty queues from the new record.
 */
export function cancelQueuedNotices(rt) {
  if (!rt) return;
  rt._pendingBarkVoices?.clear();
  rt._recentVoiceSurfaces?.clear();
  for (const queue of [rt._pendingBarkCaptions, rt._openingPayoffs, rt._commsPhrases]) {
    if (queue) queue.length = 0;
  }
}

/**
 * Release every one-shot: what has not started never does, and what is sounding takes the 10 ms
 * stolen-voice fade, so it never clicks. Sustained loops are not touched. Muting needs exactly this
 * much: a tail cut off by the mute must not resume when the sound comes back.
 */
export function releaseOneShotVoices(rt, hooks = {}) {
  if (!rt) return;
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
}

/** Silence everything the session scheduled or left sounding. */
function cancelSessionVoices(rt, hooks) {
  releaseOneShotVoices(rt, hooks);
  // Sustained loops release through their authored tail. They stay in rt.loopVoices so
  // `_gcVoices` disposes their nodes at stopAt. A loop the pool still holds after its key was
  // dropped has no other owner left to stop it, so the pool is released too.
  const loops = new Set(rt.loopVoices || []);
  for (const key of Object.keys(rt.loops || {})) {
    loops.add(rt.loops[key]);
    delete rt.loops[key];
  }
  for (const voice of loops) {
    if (!voice || voice._stopped) continue;
    if (hooks.endLoopVoice) hooks.endLoopVoice(voice);
    else voice._stopped = true;
  }
}

// One player action can announce itself twice: New Game emits `game:new` and then its older alias
// `game:newGame`, and a failed launch can repeat `game:exitToMenu`. The value is the event whose
// replacement already covers the key.
const COVERED_BY = Object.freeze({
  'game:newGame': 'game:new',
  'game:exitToMenu': 'game:exitToMenu',
});

/** World sound admitted since the last replacement. Interface clicks are not the old run. */
function holdsWorldSound(rt) {
  return (rt.voices || []).some((voice) => voice && !voice._stopped && voice.busName !== 'ui')
    || (rt._pendingVoices || []).length > 0
    || Object.keys(rt.loops || {}).length > 0
    || (rt._timers ? rt._timers.size : 0) > 0
    || (rt._pendingBarkVoices ? rt._pendingBarkVoices.size : 0) > 0
    || (rt._pendingBarkCaptions || []).length > 0
    || (rt._openingPayoffs || []).length > 0;
}

/**
 * Replace the session at `boundary` (the bus event that announced it). Returns false when the
 * event only repeats a boundary already taken, so a second announcement cannot cut the interface
 * sound the first one left alone. If the outgoing world slipped a sound in between the two, the
 * repeat replaces again: old voices never ride a duplicate into the new run.
 */
export function replaceAudioSession(rt, boundary, hooks = {}) {
  if (!rt) return false;
  if (rt._sessionBoundary && COVERED_BY[boundary] === rt._sessionBoundary && !holdsWorldSound(rt)) {
    rt._sessionBoundary = boundary;
    return false;
  }
  bumpAudioSessionGeneration(rt);
  cancelSessionVoices(rt, hooks);
  Object.assign(rt, createAudioSession());
  rt._sessionBoundary = boundary;
  return true;
}
