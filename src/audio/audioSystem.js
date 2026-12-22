// src/audio/audioSystem.js — the `audio` system. Web Audio synthesis (no three) layered with the
// PQ-158.00 designed sample library (assets/audio/, residency-gated in sampleLibrary.js) so bound
// recipes play as sample+synth hybrids. Builds master -> limiter -> { sfxBus, musicBus }, synthesizes
// SFX from RECIPES on gameplay
// events with 2D distance attenuation + stereo pan relative to the player ship, runs low-shield /
// low-hull alarm loops, and an adaptive 4-state music bed (calm/tense/combat/docked) driven by a
// derived threat level. Honors settings.audio.{master,sfx,music,muted} and settings:changed.
//
// The page host calls update once per callback, after selecting the displayed listener.
// The worker never updates audio. Voice starts and lookahead stay on AudioContext time.
//
// Robustness: nothing throws if there is no AudioContext yet (suspended/autoplay-blocked).
// Early events before the first user gesture are dropped (one-shots) or remembered as desired
// loop/alarm state and (re)started once audio resumes.

import { readTimeEffectScale } from '../core/timeEffects.js';
import { entityIndexMarked } from '../core/entityIndexRead.js';
import { RECIPES, MUSIC_STEMS } from '../data/audioRecipes.js';
import { castPortraitFor } from '../ui/speakerCard.js';
import { COLLISION_CUE } from '../data/collisionCue.js';
import { swarmForgeTraits } from '../data/swarmMods.js';
import { swarmLegendaryByOfferId } from '../data/swarmDraft.js';
import { swarmForgeRecord } from '../systems/playerModifiers.js';
import { weaponOwnerForLife, weaponReceiptOwner } from '../runtime/requiredWeaponOutcomes.js';
import { canRepresentCombatBeam } from '../runtime/combatBeamFrames.js';
import {
  HEAVY_BEAM_IMPULSE_MIN,
  WEAPON_FAMILY_VOICE,
  WEAPON_VARIANT_VOICE,
  weaponIdentity,
} from '../data/vfxProfiles.js';
import { CUE_GAIN, engineIdleCue, stepCueGain } from '../presentation/throttleAnswer.js';
import {
  maxPlayerWeaponHeatRatio,
  stepWeaponHeatWarnCue,
  detectPowerSlotReadyTransitions,
  powerSlotCueStates,
  stepShieldRegenCueState,
  isEnvironmentalKillPayload,
} from './combatJuiceCues.js';
import {
  classifyImpactAudioEvent,
  impactMaterialForTarget,
  resolveImpactAudioCue,
} from '../presentation/causalVfxGrammar.js';
import { captionRefusal, combatVerbRecipe, installCombatVerbCueDispatch } from './combatVerbCues.js';
import {
  DEFAULT_VOICE_POOLS,
  MAX_ONE_SHOT_VOICES,
  MIX_VOICE_CAPS,
  mixVoiceFamily,
  mixVoiceRank,
  oneShotWorldLimit,
  STEAL_FADE_S,
  admitOneShot,
  isBeamLoopVoice,
  loopRankScore,
  pitchSpreadCents,
  takesPitchSpread,
  voiceClassFor,
  voicePoolsForPreset,
} from './voiceBudget.js';
import { installWorldFeelSeams } from './worldFeelSeams.js';
import { AFTERMATH_HUSH, admitAftermathHush, cloakBurnCue, distressCallForRun, mineArmedCue, mineDetonationCue, miningNoiseDangerCue, playAdmittedEarCue, wardedShotCue, wreckMemorialLine } from './combatFeedbackEar.js';
import { bindMinimalActionAudio, RAILGUN_SPOOL, railgunSpoolSags } from './minimalActionAudio.js';
import {
  bindBombAudio,
  isBombFieldLoopCue,
  isBombStatusLoopCue,
  startBombFieldLoop,
  BOMB_FIELD_LOOP_PREFIX,
  BOMB_STATUS_LOOP_PREFIX,
} from './bombAudio.js';
import { bindFieldAudio, isFieldLoopKey } from './fieldAudio.js';
import { bindCommissionCues } from './commissionCues.js';
import {
  IMPACT_MATERIAL_PAIRS,
  IMPACT_PAIR_FAMILIES,
  REDUCED_MASS_PITCH,
  LINE_CREAK_LOOP,
  LINE_RELEASE_TWANG,
  POWER_AUDIO_SIGNATURES,
  BOMB_BLINK_CADENCE,
  collisionReducedMass,
  reducedMassPitchRate,
  classifyCollisionSurface,
  resolveImpactMaterialPair,
  resolveLineCreakLoop,
  readLineReleaseSpeed,
  resolveLineReleaseTwang,
  resolveBombBlinkStep,
} from './massAwareSound.js';
import { tetherBreakCueForReason } from '../systems/presentationOrchestrator.js';
import { bindStartupAudio } from '../ui/uiFrameClock.js';
import { entityIndexLaneVersion, indexedWorldRecordEntity } from '../world/livingWorldViews.js';
import { ceresActivityActorWorldRecordId } from '../data/trafficPresentationReads.js';
import { isRunSealed } from '../core/runSeal.js';
import { isSwarmGlass } from '../ui/swarmGlass.js';
import { openingThrowPayoffWait } from '../onboarding/openingQuiet.js';
import { AUDIO_CUE_TO_RECIPE, MINE_CAP_REFUSAL_RECIPE, CAPITAL_PREDET_RECIPE } from '../data/audioCueRecipes.js';
import { DOCTRINE_AUDIO_SIGNATURES, FIRST_HOUR_AUDIO_SIGNATURES } from '../data/doctrineAudioSignatures.js';
import {
  resolveCollisionCue as resolveCollisionCueVoice,
  OPTIC_CONTACT_RECIPES,
  OPTIC_REKINDLE_RECIPE,
  COLLISION_CUE_COOLDOWN_TICKS,
  COLLISION_CUE_UPGRADE_RATIO,
} from './collisionCueAudio.js';
import { replayAudioSource } from './replayAudioSource.js';
export { AUDIO_CUE_TO_RECIPE, MINE_CAP_REFUSAL_RECIPE, CAPITAL_PREDET_RECIPE, DOCTRINE_AUDIO_SIGNATURES, FIRST_HOUR_AUDIO_SIGNATURES, OPTIC_CONTACT_RECIPES, OPTIC_REKINDLE_RECIPE, COLLISION_CUE_COOLDOWN_TICKS, COLLISION_CUE_UPGRADE_RATIO };
import { combatHandlers } from './handlers/combat.js';
import { powersHandlers } from './handlers/powers.js';
import { swarmHandlers } from './handlers/swarm.js';
import { bossesHandlers } from './handlers/bosses.js';
import { worldHandlers } from './handlers/world.js';
import { uiHandlers } from './handlers/ui.js';
import { engineBedUpdates } from './engineBedUpdates.js';
import { fieldVoiceUpdates } from './fieldVoiceUpdates.js';
import { mineUpdates } from './mineUpdates.js';
import { musicHandoffUpdates } from './musicHandoffUpdates.js';
import { _exactAudioOpts, D_NEAR, remoteEngineNeedsExactAudio } from './fieldVoiceUpdates.js';
import { D_FAR, invalidateBusGainCache } from './handlers/combat.js';
import { cameraFramePan, PAN_SPAN } from './handlers/ui.js';
import { FOUNDRY_PRESS_HEARING_WU, POCKET_BEAT_MIN_GAP_S } from './handlers/world.js';

/** Remote-engine candidate lanes — hoisted so the 10 Hz census doesn't mint an array
 * per run (ship|drone|freighter members). */
const REMOTE_CANDIDATE_LANES = ['shipLike', 'freighters'];

import { LINE_STRAIN_COOLDOWN_S, readPublishedThrottle } from './elementaryVoices.js';
import * as elementary from './elementaryVoices.js';
import * as sectorBeds from './sectorScoreBeds.js';
import {
  resolveThemeMatrix,
  scoreStemWeights,
  STEM_KEYS,
  swarmChainLift,
  wantedMotifRate,
  TRAVEL_MOTIF,
  COMBAT_MOTIF,
  STATION_MOTIF,
  WANTED_MOTIF,
  BOSS_MOTIF,
  MOTIF_STEPS_PER_BAR,
  motifPhraseBars,
  THEME_STEM_WEIGHTS,
  sectorBedToBandIntent,
} from './themeMatrix.js';
import {
  STATE_HOLD_S,
  activeMusicDuck,
  clearMusicDucks,
  createScoreScheduler,
  duckMusic,
  heldMusicDuck,
  pitRoundLayers,
  stepMusicDuck,
} from './scoreDirector.js';
import { swarmRankTotal } from '../data/swarmRanks.js';
import { SWARM_RULESET } from '../data/swarmRuleset.js';
import { stuntBankTier, stuntGridTime, stuntLinkRate, stuntScoreBpm } from './stuntScore.js';
import { cachedBarkBuffer, requestBarkBufferWithin, barkPlaybackRate } from './barkPcmCache.js';
import { MIX_BUS_LEVELS, VOICE_CEILING, applyOutputMix, fader, heatScoreLift, stationIdentNotes } from './outputMix.js';
import { defaultSettings } from '../core/defaultSettings.js';
import { createThreatEar, lockingGunBearing, resolveLockingGunCue } from './threatEar.js';
import { bindTrailerScore } from './trailerScore.js';
import { bindIronKrakenAudio } from './ironKrakenAudio.js';
import { noteToHz, AUTHORED_STEM_SAMPLES } from './themeCompose.js';
import { resolveBarkVoice, resolveInstructorVoice, resolveBarkSampleBinding, withRadioBand } from './barkVoice.js';

// A recorder may tap this already gesture-started graph. It never unlocks or connects audio.
export function getReplayAudioSource() {
  return replayAudioSource(audio);
}
import { leftoverMechanicLines } from '../story/mechanicVoice.js';
import { resolveAccessibilityCue, fieldDeployCaption, JUMP_SPOOL_CAPTION_TEXT } from '../ui/captions.js';
import { clockFromPanPosition } from '../ui/captions.js';
import { emitAdmittedRecipeCaption, keyCaptionOn, localizedCaptionText } from './recipeCaptions.js';
import { fuelReserveWarning, FUEL_LOW_FRACTION } from '../ui/fuelReserveWarning.js';
import { pointInsideWantedSearch, readWantedSearchVolume, stepWantedSearchEdge } from '../presentation/wantedSearchVolume.js';
import {
  createEnvironmentMixRuntime,
  resolveEnvironmentClass,
  environmentOcclusion,
  weightDuckEnvelope,
  weightDuckGainForTarget,
  resolveVisualEventCue,
  visualEventAudioAllowed,
  VISUAL_EVENT_BUS,
  ENVIRONMENT_CLASSES,
} from './environmentMix.js';
import {
  playRecipe,
  releaseVoice,
  disposeVoice,
  getNoiseBuffer,
  recipeBakeInfo,
  bakedVoiceRate,
  renderRecipeToBuffer,
} from './synth.js';
import { cueVariantFor } from './cueVariants.js';
import {
  admitLayerVoice,
  admitSelfHitVoice,
  damageLayer,
  noteSelfHitVoice,
  dopplerFactor,
  impactVoicePerformance,
  layerRecipeId,
  pickRemoteEngines,
  REMOTE_ENGINE_CAP,
  remoteEnginePlaybackRate,
} from './hitVoice.js';
import { queryNearbyEntities } from '../core/spatialQuery.js';
import { isOpticEnergyBolt, isOpticOrdnance, opticMaterialOf } from '../combat/opticField.js';
import { pickupHoldIsFull, successfulPickupAmount } from '../core/pickupAcceptance.js';
import { slotUnitsFit, unitsPerSlotForDef } from '../data/cargoSlots.js';
import { COMMODITY_BY_ID } from '../data/commodities.js';
import { SECTOR_PALETTE_CLASSES } from '../data/sectors.js';
import { CombatDoctrineId } from '../ai/combatDoctrine.js';
import { createBandBedRuntime } from './bandBeds.js';
import {
  createCuePriorityBus,
  isPriorityCue,
  isPriorityDuckTarget,
  PRIORITY_DUCK_THRESHOLD,
  selfHitPriorityCue,
} from './cuePriorityBus.js';
import { TABLE_HEARING_FAR_WU, TABLE_HEARING_PAN_WU } from '../render/tabletopPolicy.js';
import { entityNeedsExactAudio } from './audioActiveSet.js';
import { bindOutputDeviceFollow, planDeviceChange, planSinkRebind } from './outputDeviceFollow.js';
import { heatLevelFor } from '../systems/heat.js';
import { CERES_CAUSAL_CHAIN_EVENT } from '../contracts/trafficEvents.js';
import { hash32 } from '../core/rng.js';
import { createWreckCoolingMemory, planWreckCooling } from './wreckCoolingVoice.js';
import { GATE_THROAT_GAIN_FLOOR, GATE_THROAT_PEAK, admitGateThroatCaption, planGateThroat } from './gateThroatVoice.js';
import {
  createSampleRuntime,
  resolveSampleBinding,
  resolveLadderBinding,
  attachSampleLayer,
} from './sampleLibrary.js';
import {
  audioSessionGeneration,
  bumpAudioSessionGeneration,
  cancelPendingVoices,
  cancelQueuedNotices,
  createAudioSession,
  releaseOneShotVoices,
  replaceAudioSession,
} from './sessionVoices.js';

// FB-010 — where a mass-seed event sits in the world: the payload's own coordinates when the
// emitter carries them, else the live seed body's position. A missing body resolves to null so
// a retired seed plays unpanned rather than inventing a point.
function seedPosition(state, pos, seedId) {
  if (pos && Number.isFinite(pos.x) && Number.isFinite(pos.z)) return { x: pos.x, z: pos.z };
  const seed = seedId != null && state && state.entities && typeof state.entities.get === 'function'
    ? state.entities.get(seedId)
    : null;
  if (seed && seed.pos && Number.isFinite(seed.pos.x) && Number.isFinite(seed.pos.z)) {
    return { x: seed.pos.x, z: seed.pos.z };
  }
  return null;
}

// --- autoplay unlock ---
// Every input a browser may count as a user activation. A touch activates on pointerup/touchend,
// not on pointerdown (HTML: pointerdown counts only for a mouse), and an iPhone has no keyboard, so
// pointerdown + keydown alone can leave an iPhone silent. pointerdown stays so a mouse unlocks at
// the earliest moment on desktop. Capture phase: a game control that stops propagation (touch
// sticks, menu buttons) cannot swallow the unlock. Passive: the handler never cancels input.
export const AUDIO_UNLOCK_EVENTS = Object.freeze(['pointerdown', 'pointerup', 'touchend', 'click', 'keydown']);
const AUDIO_UNLOCK_LISTENER_OPTIONS = Object.freeze({ capture: true, passive: true });

// --- music ---
// scoreDirector owns the score: the one note scheduler, the instruments and the duck requests. Its
// theme inputs are passed in because themeMatrix imports scoreDirector.
export { SCHEDULE_AHEAD_S, SCHEDULE_TICK_MS, STEM_SEQUENCER_BY_KEY, stemSequencerName } from './scoreDirector.js';
export { ENGINE_FAMILY_AUDIO, resolveEngineAudioIdentity } from './elementaryVoices.js';
const score = createScoreScheduler({
  STEM_KEYS,
  MUSIC_STEMS,
  THEME_STEM_WEIGHTS,
  scoreStemWeights,
  TRAVEL_MOTIF,
  COMBAT_MOTIF,
  STATION_MOTIF,
  WANTED_MOTIF,
  BOSS_MOTIF,
  MOTIF_STEPS_PER_BAR,
  motifPhraseBars,
  noteToHz,
  getNoiseBuffer,
});
const IN_COMBAT_WINDOW = 6;     // s since last damage counts as "in combat"
const MUSIC_RECOMPUTE_S = 0.1;  // analysis cadence; state changes still have 1.5s hysteresis
const LOOP_POSITION_UPDATE_S = 0.05; // AudioParam smoothing already runs over this window
export const BULLET_TIME_AUDIO = Object.freeze({
  cutoffHz: 1100,
  openHz: 20000,
  enterS: 0.12,
  exitS: 0.15,
  loopRate: 0.85,
  musicMult: 0.630957, // -4 dB
});

// Combat choreography: the mix builds with threat instead of sitting flat. `rt.threat`
// (recomputed at MUSIC_RECOMPUTE_S) leans the combat fader in and the music fader out, and a
// continuous pressure bed rides the combat bus so escalation is audible between shots.
// Everything is bounded — the limiter still owns the ceiling.
export const PRESSURE_MIX = Object.freeze({
  combatLift: 0.14,     // combat bus fader lift at full threat (~+1.2 dB)
  musicDuck: 0.30,      // music bus fader dip at full threat (~-3 dB)
  bedBaseGain: 0.004,   // floor once engaged — pressure never quite zero under threat
  bedGain: 0.075,       // bandpassed noise layer peak at full threat
  bedBaseHz: 180,
  bedSpanHz: 1500,
  bedQ: 0.9,
  subHz: 38,
  subGain: 0.05,
  subAt: 0.55,          // sub-osc growl opens above this threat
  ledgerS: 0.25,        // bus-meter sample cadence
  ledgerCap: 240,       // 60 s of meter history, preallocated ring
});
// A critical comms cue owns the ear: the world mix bows for the phrase. The comms bus itself
// is never ducked — the voice must stay on top.
export const COMMS_DUCK = Object.freeze({
  gain: 0.58,
  defaultS: 1.5,
  releasePadS: 0.45,
});
// Bus events that end one run and open the next (or the menu). The state they fire over still
// describes the outgoing run.
const RUN_BOUNDARIES = Object.freeze(['game:new', 'game:newGame', 'game:exitToMenu']);

/**
 * Is this entity a boss BODY (the thing that owns the boss music)? Mirrors the boss marks in
 * `src/data/enemies.js` isEliteCombatant and adds the arena dressing + capital mission tag. No
 * mutation; the spawn/kill listeners and the save-restore seed both read it.
 */
export function isBossBody(entity) {
  const d = entity && entity.data;
  if (!d || typeof d !== 'object') return false;
  // The one boss record; an encounter hull (ace, nemesis rival, named boss ship) keeps its own mark.
  return d.boss != null || d.encounterBoss != null;
}

// FH1-AUD-VOICE-POOLS — MAX_AUDIO_VOICES is the one-shot half of the default (Balanced) pool.
// Loops have their own pool in `rt.loopVoices` and never spend these slots; the preset decides
// both halves at boot via VOICE_POOLS in voiceBudget.js (High 32+16, Medium 22+10, Low/phone
// 16+8). The total is `oneShot + loop`, so the Balanced mixer can now hold 32 audible voices.
export const MAX_AUDIO_VOICES = MAX_ONE_SHOT_VOICES;
// A scheduled cue (a kill boom 400 ms after its whine) is built on the audio clock now but does
// not claim a pool slot until it is about to start. Otherwise a silent future voice evicts a
// voice the player is hearing right now.
const PENDING_VOICE_CLAIM_LEAD_S = 0.02;
// PERF — voice creation rate, not just concurrency, used to hit the cap: every play() minted
// 4-9 native nodes and _gcVoices disposed them a second later. Transient recipes now render
// once to a PCM buffer through the same playRecipe graph (offline, unit gain/rate) and replay
// through the resident-sample path — one BufferSource into a pooled thin shell. Continuous
// recipes keep the live-synth path; steal ranking, distance culling, tick-collapse and the
// limiter are untouched.
export const BAKE_MAX_SECONDS = 12;          // longer transient recipes stay live-synth
export const BAKE_PAD_SECONDS = 0.08;        // render margin after the computed tail
export const BAKE_MAX_INFLIGHT = 2;          // concurrent offline renders
export const BAKE_CACHE_CAP = 64;            // baked recipes kept resident
export const BAKE_CACHE_MAX_BYTES = 24 * 1024 * 1024; // mono PCM, LRU-evicted
export const BAKED_SHELL_POOL_CAP = 8;       // retired thin shells kept per shape signature
// Sustained-beam voices (INST-34). _onFire routes these to a per-owner loop drone instead of a
// one-shot per fire tick, and _startBeam/_frame resume honour the owner's own voice.
const DEFAULT_BEAM_RECIPE_ID = 'sfx_wpn_beam_laser';
export const SUSTAINED_BEAM_RECIPE_IDS = Object.freeze(new Set([
  'sfx_wpn_beam_laser',
  'sfx_wpn_heavy_beam',
]));

const SILENT_LISTENER_POS = Object.freeze({ x: 0, z: 0 });


// The first-hour ear-training contract. These five foreground receipts deliberately occupy
// different registers and priority levels. Continuous low-frequency ambience is intentionally not
// part of the contract: the procedural stack stays quiet until a player action earns a cue.
// The policy lives beside the live router so it cannot drift into an unwired design-only table.

const FIRST_HOUR_SIGNATURE_BY_SEMANTIC_ID = Object.freeze(Object.fromEntries(
  Object.values(FIRST_HOUR_AUDIO_SIGNATURES)
    .filter((signature) => signature.semanticId)
    .map((signature) => [signature.semanticId, signature]),
));
const FIRST_HOUR_SIGNATURE_BY_PRESENTATION_CUE_ID = Object.freeze({
  'tether.attach': FIRST_HOUR_AUDIO_SIGNATURES.masslineLatch,
  'tether.near_break': FIRST_HOUR_AUDIO_SIGNATURES.masslineStrain,
  'tether.break': FIRST_HOUR_AUDIO_SIGNATURES.masslineBreak,
  'shield.collapse': FIRST_HOUR_AUDIO_SIGNATURES.shieldBreak,
  'combat.player.kill': FIRST_HOUR_AUDIO_SIGNATURES.enemyKill,
});

export function resolveFirstHourAudioSignature(cueId) {
  return FIRST_HOUR_SIGNATURE_BY_SEMANTIC_ID[String(cueId || '')] || null;
}

function linearGain(v) { const c = v < 0 ? 0 : v > 1 ? 1 : v; return c * c; }
function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }
// Where each slider sits on a fresh profile: `fader` reads that position as full level.
const SLIDER_NORMAL = Object.freeze(defaultSettings().audio);

function isPhysicalAudioBus(name) { return name === 'engine' || name === 'ambient' || name === 'combat'; }

/** Event-driven slow-time mix over pooled graph nodes. UI/comms never enter `filters`. */
export function applyBulletTimeAudioTreatment(rt, requestedActive, muted = false) {
  if (!rt) return;
  rt._bulletTimeAudioActive = !!requestedActive;
  const strength = muted ? 0 : requestedActive ? 1 : rt._paceAssistActive ? 0.5 : 0;
  const active = strength > 0;
  rt._bulletTimePitch = requestedActive && !muted ? BULLET_TIME_AUDIO.loopRate : 1;
  rt._bulletTimeMusicMult = requestedActive && !muted ? BULLET_TIME_AUDIO.musicMult : 1;
  const ctx = rt.ctx;
  if (!ctx) return;
  const now = ctx.currentTime;
  const duration = active ? BULLET_TIME_AUDIO.enterS : BULLET_TIME_AUDIO.exitS;
  const cutoff = BULLET_TIME_AUDIO.openHz * (BULLET_TIME_AUDIO.cutoffHz / BULLET_TIME_AUDIO.openHz) ** strength;
  for (const filter of rt._bulletTimeFilters || []) {
    const param = filter && filter.frequency;
    if (!param) continue;
    try {
      param.cancelScheduledValues(now);
      param.setValueAtTime(Math.max(20, Number(param.value) || BULLET_TIME_AUDIO.openHz), now);
      param.linearRampToValueAtTime(cutoff, now + duration);
    } catch (_) { try { param.value = cutoff; } catch (__) {} }
  }
  const setRate = (source) => {
    const param = source && source.playbackRate;
    if (!param) return;
    try { param.setTargetAtTime(rt._bulletTimePitch, now, duration / 3); }
    catch (_) { try { param.value = rt._bulletTimePitch; } catch (__) {} }
  };
  setRate(rt.brakeNoise);
  for (const key in rt.loops || {}) {
    const voice = rt.loops[key];
    if (!voice || !isPhysicalAudioBus(voice.busName)) continue;
    for (const source of voice && voice.sources || []) {
      if (voice.busName === 'ambient') {
        const rate = (voice._baseLoopRate || 1) * rt._bulletTimePitch;
        try { source.playbackRate?.setTargetAtTime(rate, now, duration / 3); }
        catch (_) { if (source.playbackRate) try { source.playbackRate.value = rate; } catch (__) {} }
      } else setRate(source);
    }
  }
  if (rt.musicBus && rt.musicBus.gain) {
    const musicDuck = heldMusicDuck(rt, now);
    const commsDuck = Number.isFinite(rt._commsDuckLive) ? rt._commsDuckLive : 1;
    const target = Math.max(0.0001, (rt._musicBase || 0.0001) * rt._bulletTimeMusicMult * musicDuck * commsDuck);
    try {
      rt.musicBus.gain.cancelScheduledValues(now);
      rt.musicBus.gain.setValueAtTime(Math.max(0.0001, rt.musicBus.gain.value), now);
      rt.musicBus.gain.linearRampToValueAtTime(target, now + duration);
    } catch (_) { try { rt.musicBus.gain.value = target; } catch (__) {} }
    invalidateBusGainCache(rt, 'music');
  }
}

function doctrineIdForOwner(state, payload) {
  if (payload && DOCTRINE_AUDIO_SIGNATURES[payload.doctrineId]) return payload.doctrineId;
  const owner = state && state.entities && payload && payload.ownerId != null
    ? state.entities.get(payload.ownerId)
    : null;
  const ai = owner && owner.data && owner.data.ai;
  return ai && DOCTRINE_AUDIO_SIGNATURES[ai.combatDoctrineId] ? ai.combatDoctrineId : null;
}

export function resolveWeaponAudioSignature(payload, state) {
  const recipeId = recipeForWeapon(payload && payload.weaponId);
  const doctrineId = doctrineIdForOwner(state, payload);
  const doctrine = doctrineId && DOCTRINE_AUDIO_SIGNATURES[doctrineId];
  return {
    recipeId,
    doctrineId,
    rate: doctrine ? doctrine.fireRate : 1,
    gain: 0.85 * (doctrine ? doctrine.fireGain : 1),
    detune: doctrine ? doctrine.fireDetune : 0,
  };
}

/**
 * Resolve a player-hit receipt in ship-local coordinates. World-X panning made direction change as
 * the ship turned; this keeps left/right stable relative to the player's nose. Front/rear also get
 * a restrained pitch distinction, while urgency scales only the one-shot receipt (never an alarm).
 */
export function resolvePlayerDamageAudioSignature(payload, state) {
  const player = state && state.entities && state.entities.get(state.playerId);
  const attacker = state && state.entities && payload && payload.attackerId != null
    ? state.entities.get(payload.attackerId)
    : null;
  const origin = (attacker && attacker.pos) || (payload && (payload.hitPoint || payload.pos)) || null;
  let pan = 0, forward = 0;
  if (player && player.pos) {
    let dx = origin ? origin.x - player.pos.x : 0;
    let dz = origin ? origin.z - player.pos.z : 0;
    if (Math.hypot(dx, dz) < 1e-6 && payload) {
      if (payload.normal && Number.isFinite(payload.normal.x) && Number.isFinite(payload.normal.z)
        && Math.hypot(payload.normal.x, payload.normal.z) > 1e-6) {
        dx = payload.normal.x;
        dz = payload.normal.z;
      } else if (payload.approach && Number.isFinite(payload.approach.x) && Number.isFinite(payload.approach.z)
        && Math.hypot(payload.approach.x, payload.approach.z) > 1e-6) {
        dx = -payload.approach.x;
        dz = -payload.approach.z;
      }
    }
    const len = Math.hypot(dx, dz);
    if (len > 1e-6) {
      const rot = Number(player.rot) || 0;
      forward = (dx * Math.cos(rot) + dz * Math.sin(rot)) / len;
      pan = clamp((dx * -Math.sin(rot) + dz * Math.cos(rot)) / len, -0.85, 0.85);
    }
  }
  const after = payload && payload.after || {};
  const hullMax = Math.max(1, Number(player && player.hullMax) || Number(after.hullMax) || 1);
  const hullPct = clamp(Number(after.hull != null ? after.hull : player && player.hull) / hullMax, 0, 1);
  const layer = (payload && payload.dominantLayer)
    || (Number(payload && payload.shieldDamage) > 0 ? 'shield'
      : Number(payload && payload.armorDamage) > 0 ? 'armor' : 'hull');
  const urgency = hullPct < 0.2 ? 1 : hullPct < 0.45 ? 0.62 : 0.3;
  return {
    layer,
    pan,
    bearing: forward < -0.45 ? 'rear' : forward > 0.45 ? 'front' : pan < -0.2 ? 'left' : pan > 0.2 ? 'right' : 'center',
    rate: forward < -0.45 ? 0.88 : forward > 0.45 ? 1.08 : 0.98,
    detune: Math.round(pan * 9),
    gain: 0.56 + urgency * 0.24,
    position: player && player.pos && Number.isFinite(player.pos.x) && Number.isFinite(player.pos.z)
      ? { x: player.pos.x, z: player.pos.z }
      : null,
    urgency,
  };
}

export function isPlayerInAudioCalmZone(state, player) {
  if (!state || !player) return false;
  if ((player.flags && player.flags.docked) || (state.ui && state.ui.docked)) return true;
  const sectorId = state.world && state.world.currentSectorId;
  const sector = sectorId && state.world && state.world.sectors && state.world.sectors[sectorId];
  if (sector && (sector.tier === 0 || (sector.security >= 0.9 && sector.enemyDensity === 0))) return true;
  const stations = state.world && state.world.activeSector && state.world.activeSector.stations || [];
  for (const station of stations) {
    if (!station || !station.pos) continue;
    const dx = station.pos.x - player.pos.x;
    const dz = station.pos.z - player.pos.z;
    if (dx * dx + dz * dz <= 1100 * 1100) return true;
  }
  return false;
}

// SF-297: how many live hostile hulls are COMMITTED to the player right now — their combat brain
// targets or locks the player's hull — regardless of the beam-range scan the near count uses. The
// same two fields the camera's threat framing reads (cameraDirector requiredThreatContextZoom's
// `combat.targetId === player.id || combat.lockTarget === player.id`), so the picture and the mix
// key off one truth: a hull that is still hunting you is not calm, however far out it sits.
export const AUDIO_COMMITTED_THREAT_RANGE_WU = 2400;
export const AUDIO_WAVE_FIGHT_THREAT = 0.6;

export function audioCommittedHostileCount(state, player, range = AUDIO_COMMITTED_THREAT_RANGE_WU, scratch = [], maxCount = Infinity) {
  if (!state || !player || !player.pos) return 0;
  const fallback = (entityIndexMarked(state.entityIndex) && state.entityIndex.ships) || state.entityList || [];
  const candidates = queryNearbyEntities(state, player.pos, range, scratch, fallback);
  const myTeam = player.team;
  const px = player.pos.x;
  const pz = player.pos.z;
  const r2 = range * range;
  let count = 0;
  for (const e of candidates) {
    if (!e || !e.alive || e.type !== 'ship' || e.id === player.id) continue;
    if (e.team === myTeam) continue;
    const combat = e.data && e.data.combat;
    if (!(combat && (combat.targetId === player.id || combat.lockTarget === player.id))) continue;
    const dx = e.pos.x - px;
    const dz = e.pos.z - pz;
    if (dx * dx + dz * dz <= r2) {
      count++;
      if (count >= maxCount) break;
    }
  }
  return count;
}

export function resolveAudioThreatContext(state, player, rt) {
  const simTime = Number(state && state.simTime) || 0;
  const lastDamageT = rt && Number.isFinite(rt._lastDamageT) ? rt._lastDamageT : -1e9;
  const recentDamage = simTime - lastDamageT < IN_COMBAT_WINDOW;
  const activeEncounter = !!(rt && rt._activeCombatEncounters && rt._activeCombatEncounters.size);
  const doctrineThreat = simTime < Number(rt && rt._doctrineThreatUntil || -1e9);
  const committedHostiles = audioCommittedHostileCount(
    state, player, AUDIO_COMMITTED_THREAT_RANGE_WU, rt && rt._musicCommitScratch || [], 3,
  );
  const engaged = recentDamage || activeEncounter || doctrineThreat || committedHostiles > 0;
  const calmZone = isPlayerInAudioCalmZone(state, player);
  const nearbyHostiles = calmZone && !engaged
    ? 0
    : audioNearbyHostileCount(state, player, 1200, rt && rt._musicThreatScratch || [], 3);
  const shieldPct = player && player.shieldMax > 0 ? clamp(player.shield / player.shieldMax, 0, 1) : 1;
  let threat = clamp(0.5 * Math.min(nearbyHostiles, 3) / 3 + 0.5 * (1 - shieldPct) * (recentDamage ? 1 : 0), 0, 1);
  if (engaged) threat = Math.max(threat, activeEncounter || doctrineThreat ? 0.45 : 0.3);
  // Commitment floor (SF-297): one committed hunter holds the mix at the tense band — 1-2 near
  // hostiles used to decay into 'calm' the moment the damage window and encounter latch expired,
  // silencing the mix while the camera still framed a combat pair. The mix relaxes only when the
  // last commitment dies; incoming-fire warnings are separate lanes and stay untouched.
  if (committedHostiles > 0) threat = Math.max(threat, 0.45);
  // A wave is a fight whatever the shield says (FIGHT_THREAT 0.6 in scoreDirector): two committed
  // hunters, or three hostiles in beam range while engaged, bring the fight track in before damage.
  if (engaged && (committedHostiles >= 2 || nearbyHostiles >= 3)) threat = Math.max(threat, AUDIO_WAVE_FIGHT_THREAT);
  return {
    threat, nearbyHostiles, shieldPct, calmZone, engaged, committedHostiles,
    activeEncounter, doctrineThreat, recentDamage,
  };
}

/**
 * A working pocket is heard where the crews are, not where their lanes run. `jobPhase` is the
 * runtime stamp (npcJobsRuntime owns it — audio reads, never writes): only the at-face phases
 * count. Transit, return, and patrols are traffic, not din; a hauler gliding by in the lane
 * does not make the place sound like work.
 */
export const AUDIO_WORK_RADIUS_WU = 600;
export const AUDIO_WORK_SATURATION = 3;
const AUDIO_WORK_PHASES = new Set(['work', 'load', 'unload']);

export function resolveAudioWorkPresence(state, player, scratch = []) {
  if (!state || !player || !player.pos) {
    return Object.freeze({ working: false, actors: 0, presence: 0 });
  }
  const fallback = (entityIndexMarked(state.entityIndex) && state.entityIndex.ships) || state.entityList || [];
  const candidates = queryNearbyEntities(state, player.pos, AUDIO_WORK_RADIUS_WU, scratch, fallback);
  const px = player.pos.x;
  const pz = player.pos.z;
  const r2 = AUDIO_WORK_RADIUS_WU * AUDIO_WORK_RADIUS_WU;
  let actors = 0;
  for (const e of candidates) {
    if (!e || !e.alive || e.type !== 'ship' || e.id === player.id || !e.pos) continue;
    const d = e.data || {};
    if (!d.jobKind || d.jobKind === 'patrol' || !AUDIO_WORK_PHASES.has(d.jobPhase)) continue;
    const dx = e.pos.x - px;
    const dz = e.pos.z - pz;
    if (dx * dx + dz * dz > r2) continue;
    actors++;
    if (actors >= AUDIO_WORK_SATURATION) break;
  }
  return Object.freeze({ working: actors > 0, actors, presence: clamp(actors / AUDIO_WORK_SATURATION, 0, 1) });
}

/** Silence floor for the combat pressure bed once nothing is still threatening. */
export const QUIET_BED_GAIN = 0.0001;

/**
 * The crowded bed follows live threats. A recent-damage tail, with no hostile,
 * encounter, or doctrine still in the picture, does not keep the growl.
 * Docked flight is quiet even if the damage window has not expired.
 */
export function combatPressureThreat(context, docked) {
  if (docked || !context) return 0;
  if ((context.committedHostiles || 0) > 0
    || context.activeEncounter || context.doctrineThreat
    || (context.nearbyHostiles || 0) > 0) {
    return clamp(Number(context.threat) || 0, 0, 1);
  }
  return 0;
}

export function pressureBedGainForThreat(threat) {
  const t = clamp(Number(threat) || 0, 0, 1);
  if (t <= 0.02) return QUIET_BED_GAIN;
  return PRESSURE_MIX.bedBaseGain + Math.pow(t, 1.6) * PRESSURE_MIX.bedGain;
}

/** Player verb, refusal, and immediate warning stay readable under the crowded families. */
export function mixCueStaysReadable(recipeId, opts) {
  if (opts && (opts.primary || opts.refusalSource || opts.warning)) return true;
  const id = String(recipeId || '');
  if (id === 'sfx_massline_deny' || id === 'sfx_refusal_empty' || id === 'sfx_refusal_target') return true;
  if (id.includes('alert') || id.includes('_hull') || id === 'sfx_hull_stress_groan') return true;
  return false;
}

export const PLAYER_CRITICAL_SQUELCH_MS = 60;
export const KILL_ADMIT_MS = 40;
// The projectile chip (`_onHit`, inline) and the material layer voice (`_onDamage`, presentation-
// deferred) can be separated by a catch-up frame or two. Keep the cross-owner claim long enough to
// cover that drain, and let position disambiguate a recycled target id.
export const IMPACT_VOICE_WINDOW_MS = 150;
export const STUNT_HUSH_GAP_MS = 6000;
export const ENCOUNTER_ARC_HOLD_S = 1.5;
export const FUEL_THIN_GAIN = 0.62;
export const ORIGIN_SHIFT_PAN = TABLE_HEARING_PAN_WU;

const IMMEDIATE_COMMS = new Set(['warn', 'attack', 'demand-cargo', 'distress', 'flee']);
const CHATTER_COMMS = new Set(['scan', 'patrol-greeting', 'taunt', 'reinforce']);
const WORK_RUNNING = new Set(['running', 'building', 'staged']);
const WORK_JAMMED = new Set(['no-power', 'starved', 'backlogged', 'no-pods', 'throttled', 'no-geology', 'no-network']);

/** FB-078 — mass picks the kill body. Capital hushes; a light hull does not. */
export function resolveKillMassVoice(input = {}) {
  const victimClass = input.victimClass;
  const type = input.type;
  const capital = victimClass === 'capital' || victimClass === 'large' || type === 'station';
  const killedByPlayer = input.killedByPlayer === true;
  if (capital) {
    return Object.freeze({
      play: true,
      hush: 'capital',
      recipeId: 'sfx.killCapital',
      confirmRecipeId: killedByPlayer ? 'sfx_kill_confirm' : null,
      rate: 1,
      gain: 1,
      band: 'capital',
      admitMs: KILL_ADMIT_MS,
    });
  }
  const mass = Number.isFinite(input.mass) ? input.mass : 48;
  const collision = resolveCollisionCue({
    massA: mass, typeA: 'ship', massB: 16, typeB: 'ship', dp: 800,
  });
  let recipeId = 'sfx.killMedium';
  let band = 'medium';
  if (mass <= 24) { recipeId = 'sfx.killLight'; band = 'light'; }
  else if (mass >= 160) { recipeId = 'sfx.killHeavy'; band = 'heavy'; }
  return Object.freeze({
    play: true,
    hush: null,
    recipeId,
    confirmRecipeId: killedByPlayer ? 'sfx_kill_confirm' : null,
    rate: collision.rate,
    gain: killedByPlayer ? 0.9 : 0.72,
    band,
    admitMs: KILL_ADMIT_MS,
  });
}

export function killVoiceAdmitted(book, targetId, nowMs) {
  if (targetId == null) return true;
  const key = String(targetId);
  const now = Number(nowMs) || 0;
  const last = book && book[key];
  if (Number.isFinite(last) && now - last < KILL_ADMIT_MS) return false;
  if (book) book[key] = now;
  return true;
}

/** SF-232 — the machine's phase is the rhythm. Idle is silence. */
export function resolveMachineWorkCycle(stateName) {
  const state = String(stateName || 'idle');
  if (WORK_RUNNING.has(state)) {
    return Object.freeze({
      play: true, phase: 'running', recipeId: 'sfx_work_motor',
      rate: 1, gain: 0.42, transfer: true, caption: 'Machine working.',
    });
  }
  if (WORK_JAMMED.has(state)) {
    return Object.freeze({
      play: true, phase: 'jam', recipeId: 'sfx_work_jam',
      rate: 0.7, gain: 0.3, transfer: false, caption: 'Machine jammed.',
    });
  }
  return Object.freeze({
    play: false, phase: 'idle', recipeId: null, rate: 1, gain: 0, transfer: false, caption: null,
  });
}

/** Yard loop sits on the rock the site is built into. The status event has no position. */
export function machineWorkPosition(state, payload) {
  const given = payload && payload.pos;
  if (given && Number.isFinite(given.x) && Number.isFinite(given.z)) {
    return { x: given.x, z: given.z };
  }
  const sites = state && state.sites && state.sites.byId;
  const site = sites && payload && payload.siteId != null ? sites[payload.siteId] : null;
  const asteroidId = site && site.asteroidId;
  const entities = state && state.entities;
  const ent = asteroidId != null && entities && typeof entities.get === 'function'
    ? entities.get(asteroidId)
    : null;
  const pos = ent && ent.alive !== false && ent.pos;
  if (!pos || !Number.isFinite(pos.x) || !Number.isFinite(pos.z)) return null;
  return { x: pos.x, z: pos.z };
}

/** A living relay is not a motor. Machinery keeps sfx_work_motor. */
export function relayPulseCue(payload) {
  const ids = payload && Array.isArray(payload.siteIds) ? payload.siteIds : null;
  if (!ids || ids.length === 0) return null;
  return { recipeId: 'sfx_anomaly_swell', caption: 'Relay pulse.', gain: 0.36 };
}

export function playRelayPulse(host, payload) {
  const cue = relayPulseCue(payload);
  if (!cue || !host || typeof host.play !== 'function') return null;
  const played = host.play(cue.recipeId, { id: cue.recipeId, gain: cue.gain, captionOwned: typeof host._emitPresentationCaption === 'function' });
  if (played && typeof host._emitPresentationCaption === 'function') {
    host._emitPresentationCaption(cue.caption, { channel: 'cue' });
  }
  return played;
}

/** SF-233 — a swell is evidence, not a timer on the anomaly palette. */
export function resolveAnomalyEvidenceCue(input = {}) {
  const type = String(input.type || input.poiType || input.kind || '').toLowerCase();
  const anomaly = type === 'anomaly' || input.anomaly === true;
  const evidence = input.scanned === true || input.perceived === true;
  if (!anomaly || !evidence || input.hostile === true && !evidence) {
    return Object.freeze({ play: false, recipeId: null, caption: null });
  }
  if (!anomaly || !evidence) return Object.freeze({ play: false, recipeId: null, caption: null });
  return Object.freeze({
    play: true,
    recipeId: 'sfx_anomaly_swell',
    gain: 0.22,
    caption: 'Anomaly evidence.',
  });
}

/**
 * SF-234 — travel, telegraph, fight, release. Neutrals are not a fight.
 * A flicker inside the hold does not restart the phrase. Recovery is not combat.
 */
export function resolveEncounterArc(input = {}) {
  const holdS = Number.isFinite(input.holdS) ? input.holdS : ENCOUNTER_ARC_HOLD_S;
  const now = Number(input.nowS) || 0;
  const context = input.context || {};
  const committed = (context.committedHostiles || 0) > 0;
  const fighting = committed || context.recentDamage === true || context.activeEncounter === true || context.doctrineThreat === true;
  const telegraph = !fighting && (input.telegraph === true || (context.nearbyHostiles || 0) > 0);
  let phase = 'travel';
  if (input.neutrals === true && !fighting) phase = 'travel';
  else if (fighting) phase = 'combat';
  else if (telegraph) phase = 'tense';
  else if (input.docked) phase = 'docked';
  const prev = input.previousPhase || null;
  let committedPhase = phase;
  let pendingPhase = null;
  let pendingSince = null;
  let restart = false;
  if (prev && prev !== phase && phase !== 'docked' && prev !== 'docked') {
    const pending = input.pendingPhase;
    const since = Number(input.pendingSince);
    if (pending !== phase || !Number.isFinite(since)) {
      committedPhase = prev;
      pendingPhase = phase;
      pendingSince = now;
    } else if (now - since < holdS) {
      committedPhase = prev;
      pendingPhase = phase;
      pendingSince = since;
    } else {
      committedPhase = phase;
      restart = false;
    }
  } else if (prev && prev !== phase) {
    restart = phase === 'docked' || prev === 'docked';
  }
  const inCombat = committedPhase === 'combat';
  const desired = committedPhase === 'docked' ? 'docked'
    : committedPhase === 'combat' ? 'combat'
      : committedPhase === 'tense' ? 'tense'
        : 'travel';
  return Object.freeze({
    phase: committedPhase,
    desired,
    inCombat,
    restart,
    pendingPhase,
    pendingSince,
    recovery: input.recovery === true && !inCombat,
  });
}

/** FB-082 — razor release and the slingshot apex hush. A clean let-go does not. */
export function admitStuntHush(input = {}) {
  const klass = String(input.classification || '').toLowerCase();
  const apex = input.apex === true || input.cueId === 'massline.slingshotApex';
  const razor = klass === 'razor';
  if (!razor && !apex) return Object.freeze({ play: false, kind: null });
  const now = Number(input.nowMs) || 0;
  const last = Number(input.lastMs);
  if (Number.isFinite(last) && now - last < STUNT_HUSH_GAP_MS) {
    return Object.freeze({ play: false, kind: 'stunt', reason: 'gap' });
  }
  return Object.freeze({ play: true, kind: 'stunt', gapMs: STUNT_HUSH_GAP_MS });
}

export function originShiftReset(prevSeq, nextSeq) {
  const next = Number(nextSeq);
  if (!Number.isFinite(next) || !Number.isFinite(Number(prevSeq))) return false;
  return next !== Number(prevSeq);
}

export function voiceInheritsOwner(voice, entity) {
  if (Number.isSafeInteger(voice?._trackOwnerGeneration)) {
    return entity?.occupantGeneration === voice._trackOwnerGeneration && entity.alive !== false;
  }
  if (!voice || voice._trackEntity == null) return true;
  return entity != null && voice._trackEntity === entity;
}

/** SF-237 — player verb, warning, and refusal stay. A distant redundant loop goes first. */
export function rankVoiceForBudget(voice) {
  if (!voice) return 0;
  if (voice.primary || voice.critical || voice.warning || voice.refusalSource) return 1000;
  const dist = Number(voice.dist);
  if (voice.loop && Number.isFinite(dist) && dist > 800) return 1;
  if (voice.loop) return 40;
  return 10;
}

export function voiceBudgetDisposable(voice) {
  if (!voice) return false;
  if (voice.primary || voice.critical || voice.warning || voice.refusalSource) return false;
  if (voice.loop) return Number(voice.dist) > 800;
  return true;
}

/** FB-079 — cruise is a loop that ends on the drop, not a fade standing in for the end. */
export function resolveCruiseLoopEdge(input = {}) {
  if (input.dropped === true || input.snared === true) {
    return Object.freeze({ active: false, stop: true, recipeId: 'sfx.cruiseEngaged' });
  }
  if (input.engaged === true) {
    return Object.freeze({ active: true, stop: false, recipeId: 'sfx.cruiseEngaged' });
  }
  return Object.freeze({
    active: input.held === true, stop: false, recipeId: 'sfx.cruiseEngaged',
  });
}

/** SF-231 — an immediate problem owns the ear. Chatter waits. A context change drops the stale line. */
export function arbitrateCommsLine(input = {}) {
  const situation = String(input.situation || '');
  const importance = Number(input.importance) || 0;
  const immediate = IMMEDIATE_COMMS.has(situation) || importance >= 0.8 || input.mechanic === true;
  const chatter = !immediate && (CHATTER_COMMS.has(situation) || input.chatter === true);
  if (input.lineContext && input.context && input.lineContext !== input.context) {
    return Object.freeze({ play: false, caption: false, reason: 'stale', yield: true, immediate: false });
  }
  if (chatter && (input.immediateHeld === true || input.criticalEar === true)) {
    return Object.freeze({ play: false, caption: false, reason: 'yield', yield: true, immediate: false });
  }
  return Object.freeze({
    play: true,
    caption: true,
    reason: immediate ? 'immediate' : 'line',
    yield: false,
    immediate,
  });
}

/**
 * SF-240 — one family, heard while the work is live, quiet when the room is quiet,
 * gone when the operation stops, and never loud enough to cover a critical voice.
 */
/** FB-081 — income rings the register. A purchase stays the quiet confirm. A trade sell is not both. */
export function incomeVoices(event, payload) {
  if (event === 'credits:changed') {
    if (!payload || !(Number(payload.delta) > 0)) return [];
    // The commission owners forward these accepted receipts through audio:cue
    // so worker and main use the same one cash voice, not two on main.
    const reason = String(payload.reason || '');
    if (reason.startsWith('counterweight:first-completion:')
      || (reason.startsWith('cinderglass:cg:') && reason.endsWith(':settlement'))) return [];
    if (String(payload.reason || '').startsWith('trade')) return [];
    return ['sfx_cash_register'];
  }
  if (event === 'economy:tradeCompleted') {
    if (payload && payload.side === 'sell') return [];
    return ['sfx_ui_confirm'];
  }
  return [];
}

export function sellRegisterVoice(payload) {
  if (!payload || payload.side !== 'sell') return null;
  const profitable = Number(payload.profit) > 0;
  return Object.freeze({
    id: 'sfx_cash_register',
    gain: profitable ? 0.85 : 0.6,
    rate: profitable ? 1.06 : 0.96,
  });
}

/** A settled sale says the credits landed. Buys stay quiet — the confirm click is enough. */
export function saleCaption(payload) {
  return sellRegisterVoice(payload) ? 'Credits received.' : null;
}

/**
 * The four payoff stingers name their own payoff. A shared "Progress." line is the
 * failure this exists to avoid. A ship or deed name is used only when the receipt
 * already carries one.
 */
export function payoffCaption(event, payload) {
  const name = payload && typeof payload.name === 'string' ? payload.name.trim() : '';
  if (event === 'tech:researched') return 'Research complete.';
  if (event === 'ship:purchased') return name ? `Ship purchased: ${name}.` : 'Ship purchased.';
  if (event === 'achievement:unlocked') return name ? `On your record: ${name}.` : 'On your record.';
  if (event === 'career:ladder:completed') return 'Rank attained.';
  return null;
}

/** Research is an Adventure payoff. A Swarm fight does not say it. Achievements still do. */
export function payoffCaptionForRun(state, event, payload) {
  if (event === 'tech:researched' && isSwarmGlass(state)) return null;
  return payoffCaption(event, payload);
}

export const DEATH_CAPTION = 'Ship lost.';
export const RESPAWN_CAPTION = 'Back in the fight.';
// DEMO-ADV-2: how long a payoff earned during the opening's throw lesson waits for the throw. Past
// this the moment is gone and the line is dropped rather than spoken late over the next instruction.
export const OPENING_PAYOFF_HOLD_MS = 25000;
// Bounded: the opening's throw can earn a level and a deed, not a queue.
const OPENING_PAYOFF_HOLD_CAP = 4;

export function missionMomentCaption(event) {
  if (event === 'mission:accepted') return 'Mission accepted.';
  if (event === 'mission:completed') return 'Mission complete.';
  if (event === 'mission:failed') return 'Mission failed.';
  if (event === 'mission:expired') return 'Mission expired.';
  return null;
}

/** Enemy anchor snare only. A player well keeps fields:deployed and must not double here. */
export function wantedHeatCaption(p) {
  if (!p) return null;
  const level = Number.isFinite(p.level) ? p.level : 0;
  if (p.wantedCrossed && !p.wanted) return Object.freeze({ text: 'Heat cleared.', assertive: false });
  const prevLevel = Number.isFinite(p.previousLevel)
    ? p.previousLevel
    : (Number.isFinite(p.previousValue) ? heatLevelFor(p.previousValue) : null);
  const escalated = level > 0
    && ((p.wantedCrossed && p.wanted) || (prevLevel != null && level > prevLevel));
  if (!escalated) return null;
  const band = Math.max(1, Math.min(5, level));
  return Object.freeze({ text: band === 1 ? 'Wanted.' : `Wanted — level ${band}.`, assertive: true });
}

export function anchorSnareCaption(payload) {
  return payload && payload.kind === 'anchorSnare' ? 'Anchor snare.' : null;
}

export const FIELD_LIFE_CAPTIONS = Object.freeze({
  'massline:snareArmed': Object.freeze({ text: 'Snare armed.', assertive: false }),
  'massline:snareCut': Object.freeze({ text: 'Snare cut.', assertive: false }),
  'massSeed:deployed': Object.freeze({ text: 'Mass seed deployed.', assertive: false }),
  // R18 plain words: the power is Pin; say what it is doing.
  'massSeed:locking': Object.freeze({ text: 'Pin setting.', assertive: false }),
  'massSeed:locked': Object.freeze({ text: 'Pin holding.', assertive: false }),
  'massSeed:warning': Object.freeze({ text: 'Pin slipping.', assertive: true }),
  'massSeed:collapsing': Object.freeze({ text: 'Pin broke.', assertive: false }),
});

export function fieldLifeCaption(event) {
  return FIELD_LIFE_CAPTIONS[event] || null;
}

/**
 * Shift an interval ladder into the sector key without changing the steps between rungs.
 * `homeHz` is the ladder's written root (A4). Two keys therefore differ; tier N / tier 0 does not.
 */
export function keyedIntervalRate(intervalRate, keyHz, homeHz = 440) {
  const interval = Number.isFinite(intervalRate) && intervalRate > 0 ? intervalRate : 1;
  const home = Number.isFinite(homeHz) && homeHz > 0 ? homeHz : 440;
  const key = Number.isFinite(keyHz) && keyHz > 0 ? keyHz : home;
  return interval * (key / home);
}

/** Root, major third, fifth, each on a score-grid sixteenth, pitched in the sector key. */
export function discoveryMotifVoices(noteHz, gridTime, sixteenth, baseFreq = 523) {
  const steps = [
    ['C', 5, 0.7, 0],
    ['E', 5, 0.62, 1],
    ['G', 5, 0.55, 2],
  ];
  const base = baseFreq > 0 ? baseFreq : 523;
  const grid = Number.isFinite(gridTime) ? gridTime : 0;
  const step = Number.isFinite(sixteenth) && sixteenth > 0 ? sixteenth : 0.12;
  return steps.map(([note, oct, gain, n]) => Object.freeze({
    recipeId: 'sfx_discovery_plate_note',
    gain,
    rate: noteHz(note, oct) / base,
    startTime: grid + n * step,
    lockRate: true,
    critical: true,
  }));
}

export function acceptAudioFamily(input = {}) {
  const voices = Array.isArray(input.voices) ? input.voices : [];
  const cap = Number.isFinite(input.cap) ? input.cap : 12;
  const live = voices.filter((v) => v && v.play !== false && Number(v.gain) > 0.001);
  const critical = live.some((v) => v.critical);
  const masking = live.some((v) => !v.critical && Number(v.gain) > 0.85 && critical);
  const bounded = voices.length <= cap;
  const quiet = input.quiet === true || input.muted === true;
  const stopped = input.operationStopped === true;
  const audible = live.length > 0 && !quiet && !stopped;
  const silent = live.length === 0;
  const ok = bounded && !masking && ((quiet || stopped) ? silent : audible || voices.length === 0);
  return Object.freeze({
    ok, audible, bounded, maskingCritical: masking, silentWhenQuiet: quiet ? silent : true, stopped: stopped ? silent : true,
  });
}

// Build a fast id->recipe lookup over the data array. Prototype-less on purpose: `{}` inherits
// Object.prototype, so a cue id of "toString" or "constructor" resolved to a FUNCTION through
// AUDIO_RECIPE_BY_ID and the audit gates (`assert(AUDIO_RECIPE_BY_ID[rid])`) passed on it — a
// missing recipe read as a present one.
const recipeById = Object.create(null);
for (const r of RECIPES) recipeById[r.id] = r;
export const AUDIO_RECIPE_BY_ID = Object.freeze(recipeById);

// --- collision cues: sound tells weight ---
// A scout kissing a rock and a freighter broadsiding a station are not the same event. Pitch is a
// decreasing function of the heavier participant's acoustic mass (immovable stations/asteroids map
// to nominal masses so they read as heavy, not weightless); loudness is an increasing function of
// the exchanged momentum (dp, falling back to impulse); the recipe ladder picks an existing recipe
// per tier. Pure and node-testable: no Math.random, no Date.now, no DOM, no `this`.
export {
  COLLISION_CUE,
  IMPACT_MATERIAL_PAIRS,
  IMPACT_PAIR_FAMILIES,
  REDUCED_MASS_PITCH,
  LINE_CREAK_LOOP,
  LINE_RELEASE_TWANG,
  POWER_AUDIO_SIGNATURES,
  BOMB_BLINK_CADENCE,
  collisionReducedMass,
  reducedMassPitchRate,
  classifyCollisionSurface,
  resolveImpactMaterialPair,
  resolveLineCreakLoop,
  readLineReleaseSpeed,
  resolveLineReleaseTwang,
  resolveBombBlinkStep,
};

// Stunt chain ladder (CV-EAR) — each player trick in the active combo plucks one step higher.
// The step reads stuntCombo's own acts.length (the real link count, already bumped before the
// event lands), so a combo reset drops the pitch back to the bottom for free.

export function resolveCollisionCue(input) {
  return resolveCollisionCueVoice(input);
}
/**
 * The one voice an accepted damage receipt speaks. The damage layer stays the admission key
 * (shield / armor / hull, 40 ms per target in `admitLayerVoice`); the struck body's material
 * picks WHICH authored impact id answers, and a decisive event class outranks the material.
 * Pure. A missing entity and an unknown surface both fall back through `impactMaterialForTarget`
 * and `resolveImpactAudioCue`, so the caller always gets a resolvable recipe.
 */
export function resolveImpactDamageVoice(payload, target) {
  const layer = damageLayer(payload);
  if (!layer) return null;
  const materialId = impactMaterialForTarget(target, layer);
  // Severity is the damage that actually reached THIS layer, not the packet total: a shot that
  // strips armor and then dents hull must not read as a heavier hull contact than it was.
  const layerDamage = layer === 'shield'
    ? payload && payload.shieldDamage
    : layer === 'armor'
      ? payload && payload.armorDamage
      : payload && payload.hullDamage;
  const amount = Number.isFinite(layerDamage)
    ? layerDamage
    : (Number.isFinite(payload && payload.amount)
      ? payload.amount
      : (Number.isFinite(payload && payload.applied) ? payload.applied : 0));
  const maxLayer = layer === 'shield'
    ? (Number(target && target.shieldMax) || Number(target && target.shield))
    : layer === 'armor'
      ? (Number(target && target.armorMax) || Number(target && target.armorHp))
      : (Number(target && target.hullMax) || Number(target && target.hull));
  const severity = clamp(amount / Math.max(1, maxLayer || 100), 0, 1);
  const eventClass = classifyImpactAudioEvent({
    eventClass: payload && (payload.eventClass || payload.impactClass || payload.impactEventClass),
    materialId,
    severity,
    axisSigned: !(payload && payload.axisSigned === false),
  });
  const cue = resolveImpactAudioCue({ eventClass, materialId });
  const recipeId = resolveAudioCueRecipeId(cue.cueId) || layerRecipeId(layer);
  return Object.freeze({ ...cue, layer, recipeId, severity });
}

export function audioNearbyHostileCount(state, player, range = 1200, scratch = [], maxCount = Infinity) {
  if (!state || !player || !player.pos) return 0;
  const fallback = (entityIndexMarked(state.entityIndex) && state.entityIndex.ships) || state.entityList || [];
  const candidates = queryNearbyEntities(state, player.pos, range, scratch, fallback);
  const myTeam = player.team;
  const px = player.pos.x;
  const pz = player.pos.z;
  const r2 = range * range;
  let count = 0;
  for (const e of candidates) {
    if (!e || !e.alive || e.type !== 'ship' || e.id === player.id) continue;
    if (e.team === myTeam) continue;
    if (entityNeedsExactAudio(e, { playerId: player.id }) !== true
      && !(e.data && e.data.ai && e.data.ai.combatant === true)) continue;
    const dx = e.pos.x - px;
    const dz = e.pos.z - pz;
    if (dx * dx + dz * dz <= r2) {
      count++;
      if (count >= maxCount) break;
    }
  }
  return count;
}

// =========================================================================
// Psychoacoustic drama layer — pure resolvers (no nodes, no sim writes)
// =========================================================================

/** Near-miss whip-crack shaping. `distance` is the projectile's closest approach to the player. */
export const NEAR_MISS_CRACK = Object.freeze({
  // Physics emits the receipt inside hitRadius + ~22 wu; treat ~36 wu as the far edge of "inches".
  maxDistanceWu: 36,
  // Receipts already emit once per projectile; this gap only collapses back-to-back events
  // (a crossing volley) so two frames of fire read as two cracks, not a machine-gun rattle.
  minGapMs: 110,
  minGain: 0.4,
  maxGain: 0.95,
  minRate: 0.9,
  maxRate: 1.35,
  // Relative-speed reference: a heavy slug at ~220 WU/s. Pace only bends the proximity read —
  // a slow lob at the same distance thumps, a railgun cracks — and unknown speed is exactly
  // neutral so legacy receipts keep their authored levels.
  refSpeedWu: 220,
});

export function resolveNearMissCrack(input = {}) {
  const distance = Number(input.distance);
  const closeness = Number.isFinite(distance)
    ? clamp(1 - distance / NEAR_MISS_CRACK.maxDistanceWu, 0, 1)
    : 1;
  const speed = Number(input.speed);
  const pace = Number.isFinite(speed) ? clamp(speed / NEAR_MISS_CRACK.refSpeedWu, 0, 1) : 0.5;
  return {
    closeness,
    pace,
    gain: Math.min(
      NEAR_MISS_CRACK.maxGain,
      (NEAR_MISS_CRACK.minGain + (NEAR_MISS_CRACK.maxGain - NEAR_MISS_CRACK.minGain) * closeness)
        * (0.9 + 0.2 * pace),
    ),
    rate: Math.min(
      NEAR_MISS_CRACK.maxRate,
      (NEAR_MISS_CRACK.minRate + (NEAR_MISS_CRACK.maxRate - NEAR_MISS_CRACK.minRate) * closeness)
        * (0.95 + 0.1 * pace),
    ),
  };
}

/**
 * "Breathless moment" — the world ducks under a massive event so the roar that follows reads as
 * colossal. Implemented as a gain envelope multiplied into every bus target inside _applySettings
 * (ui/comms at partial depth so a critical alert still ghosts through). Pure wallclock math; the
 * bus gains are written by the existing 50 ms ramp, so the shape is click-free.
 */
export const HUSH = Object.freeze({
  capital:   Object.freeze({ depth: 0.07, attackS: 0.035, holdS: 0.40, releaseS: 1.10 }),
  structure: Object.freeze({ depth: 0.16, attackS: 0.05,  holdS: 0.28, releaseS: 0.85 }),
  // Player death drains the world out slowly — the death explosion plays THROUGH the sink,
  // then the silence holds while the wreck tumbles.
  death:     Object.freeze({ depth: 0.05, attackS: 0.55,  holdS: 1.40, releaseS: 2.40 }),
  // FB-082 — the best moment. Same floor as a capital kill, a slower open, a steep return.
  stunt:     Object.freeze({ depth: 0.07, attackS: 0.35,  holdS: 0.28, releaseS: 0.45 }),
  // Post-combat breath. The bark director already stops flavor chatter; this is
  // the room dropping so that silence is something you hear. Shallower than a
  // capital kill, so a reactor hush is not replaced by it.
  aftermath: AFTERMATH_HUSH,
  fullWu: 420,   // inside this the hush is full strength
  farWu: 0,      // 0 -> fall back to D_FAR (world-hearing edge)
});

export function resolveHushEnvelope(input = {}, nowMs = 0) {
  const spec = HUSH[input.kind] || HUSH.structure;
  const distance = Number(input.distance);
  let scale = 1;
  if (Number.isFinite(distance) && distance > HUSH.fullWu) {
    const farWu = HUSH.farWu > 0 ? HUSH.farWu : D_FAR;
    scale = clamp(1 - (distance - HUSH.fullWu) / Math.max(1, farWu - HUSH.fullWu), 0, 1);
    if (scale <= 0.02) return null; // a kill on the far side of the table doesn't steal the room
  }
  const startMs = Number.isFinite(nowMs) ? nowMs : 0;
  return Object.freeze({
    schema: 'spaceface.audioHush.v1',
    kind: input.kind || 'structure',
    // Distant events keep the shape but shallow: depth lerps toward 1, hold shrinks.
    depth: 1 - (1 - spec.depth) * (0.35 + 0.65 * scale),
    attackMs: spec.attackS * 1000,
    holdMs: spec.holdS * 1000 * (0.7 + 0.3 * scale),
    releaseMs: spec.releaseS * 1000,
    startMs,
    endMs: startMs + (spec.attackS + spec.holdS + spec.releaseS) * 1000,
  });
}

/**
 * Envelope gain 0..1 at nowMs. `done` means the record can be dropped. Release uses a steep
 * power curve — the world rushes back early in the tail, which is what sells the scale.
 */
export function hushGainAt(envelope, nowMs, out = {}) {
  out.done = false;
  if (!envelope) { out.gain = 1; return out; }
  const t = (Number(nowMs) || 0) - envelope.startMs;
  if (t < 0) { out.gain = 1; return out; }
  if (t < envelope.attackMs) {
    const x = envelope.attackMs > 0 ? t / envelope.attackMs : 1;
    out.gain = 1 - (1 - envelope.depth) * x;
    return out;
  }
  const releaseStart = envelope.attackMs + envelope.holdMs;
  if (t < releaseStart) { out.gain = envelope.depth; return out; }
  const x = (t - releaseStart) / Math.max(1, envelope.releaseMs);
  if (x >= 1) { out.gain = 1; out.done = true; return out; }
  out.gain = 1 - (1 - envelope.depth) * Math.pow(1 - x, 2.4);
  return out;
}

/**
 * Hull-breach acoustics. Below `engageBelow` hull the cabin is venting: the physical buses run
 * through a low-pass (external roar conducts through the seat rather than the air), a conduction
 * bed opens under everything, and the frame groans. Hysteresis keeps the state from chattering
 * on the threshold; ui/comms stay open — the cockpit speaker and radio are inside the pressure.
 */
export const HULL_BREACH_MIX = Object.freeze({
  engageBelow: 0.34,     // hull fraction where the cabin starts venting
  releaseAbove: 0.46,    // hysteresis: pressure is treated as restored above this
  openHz: 20000,
  minCutHz: 620,         // deepest muffle — hollow and dead, not silent; the seat still talks
  filterTauS: 0.18,
  intensityTauS: 0.35,   // approach time toward the hull-driven target
  bedPeak: 0.16,         // conducted-rumble gain at zero hull
  subPeak: 0.055,
  groanMinS: 2.4,
  groanVarS: 2.8,
});

/**
 * Resolve breach on/off + muffle intensity from player hull state. Pure — the caller owns
 * hysteresis state (`active` is the previous latch), smoothing, and node writes.
 * @returns {{active:boolean, intensity:number, edge:'enter'|'exit'|null, exitSilent:boolean}}
 */
export function resolveBreachState(input = {}, out = {}) {
  const hullPct = Number.isFinite(input.hullPct) ? clamp(input.hullPct, 0, 1) : 1;
  const alive = input.alive !== false;
  const docked = input.docked === true;
  const was = input.active === true;
  const enter = !was && alive && !docked && hullPct <= HULL_BREACH_MIX.engageBelow;
  const exit = was && (!alive || docked || hullPct >= HULL_BREACH_MIX.releaseAbove);
  out.active = enter || (was && !exit);
  // Intensity rides the engage threshold so the muffle eases in, then deepens toward zero hull.
  out.intensity = out.active ? clamp(1 - hullPct / HULL_BREACH_MIX.engageBelow, 0, 1) : 0;
  out.edge = enter ? 'enter' : exit ? 'exit' : null;
  // Dying mid-breach: pressure is gone for good — no repressurize hiss over a corpse.
  out.exitSilent = exit && !alive;
  return out;
}

/**
 * Capacitor anticipation for heavy mounts. combat:fire is a post-shot receipt, so the whine is
 * scheduled to crest as the mount's capacitor finishes recharging — the spool is heard BEFORE the
 * trigger can go live again, then a tiny "topped off" tick marks ready. Same anticipation the
 * player would get from a pre-fire charge event the sim does not emit.
 */
export const CHARGE_WHINE = Object.freeze({
  minCooldownS: 0.55,   // mounts cycling faster never whine — pulse/autocannon stay snappy
  maxCooldownS: 3.0,    // a 4 s torpedo tube is not a capacitor
  whineDurS: 0.62,
  whineLeadS: 0.54,     // whine starts this far before ready so its crest lands on-ready
  whineGain: 0.32,
  readyGain: 0.2,
});

/** Heavy-mount check: a spinal mount class, or an explicit rail/lance/siege defId. */
export function isChargeWeapon(weaponId, mountClass) {
  if (mountClass === 'spinal') return true;
  const id = String(weaponId || '').toLowerCase();
  return id.includes('rail') || id.includes('siege') || id.includes('lance');
}

/**
 * @returns {null|{whineAtS:number, readyAtS:number, cooldownS:number}} ctx.currentTime-domain times.
 */
export function resolveChargeWhine(input = {}) {
  if (!isChargeWeapon(input.weaponId, input.mountClass)) return null;
  const cooldownS = Number(input.cooldownS);
  if (!Number.isFinite(cooldownS) || cooldownS < CHARGE_WHINE.minCooldownS || cooldownS > CHARGE_WHINE.maxCooldownS) return null;
  const nowS = Number.isFinite(input.nowS) ? input.nowS : 0;
  const readyAtS = nowS + cooldownS;
  return Object.freeze({
    whineAtS: Math.max(nowS + 0.03, readyAtS - CHARGE_WHINE.whineLeadS),
    readyAtS,
    cooldownS,
  });
}

/**
 * Dead-trigger detection — a pure read of the same mount records weapons.js services. A press
 * that cannot produce any shot (every mount cooling down, capacitor dry, overheated, venting, or
 * unarmed) earns one solenoid clack on the press edge. "Cycling soon" (a mount inside the ready
 * window) stays silent: the trigger works, it just isn't time.
 */
export const DRY_FIRE = Object.freeze({
  readyWindowS: 0.3,
  gain: 0.42,
});

export function resolveDryFireReadiness(player, state) {
  const mounts = player && player.data && Array.isArray(player.data.weapons) ? player.data.weapons : [];
  if (!mounts.length) return { clack: true, reason: 'unarmed' };
  const cap = player && (Number.isFinite(player.cap) ? player.cap
    : (player.data && player.data.derived && Number.isFinite(player.data.derived.cap)
      ? player.data.derived.cap : null));
  const simT = state && Number.isFinite(state.simTime) ? state.simTime : 0;
  const combat = player.data && player.data.combat;
  const locked = !!(combat && combat.lockTarget != null && Number(combat.lockProgress) >= 1);
  let soonestReadyS = Infinity;
  let anyBlocked = false, needsLock = false;
  for (const w of mounts) {
    if (!w || typeof w !== 'object') continue;
    const energyCost = Number.isFinite(w.energyCost) ? w.energyCost : 0;
    // Continuous beams sip per-tick energy — any meaningful capacitor charge keeps them live.
    const costNow = w.continuous ? energyCost / 60 : energyCost;
    const heatPerShot = Number.isFinite(w.heat) && w.heat > 0 ? w.heat : 0;
    const heatMax = heatPerShot > 0 && Number.isFinite(w.heatMax) && w.heatMax > 0 ? w.heatMax : Infinity;
    const heat = Number.isFinite(w._heat) ? w._heat : 0;
    // Homing tubes only release with a lock; an unlocked tube counts as blocked-by-lock.
    const lockBlocked = w.tracking === 'homing' && !locked;
    const mountLocked = Number.isFinite(w._lockUntil) && simT < w._lockUntil;
    const blocked = mountLocked || lockBlocked
      || (cap != null && cap < costNow)
      || heat >= heatMax;
    if (blocked) { anyBlocked = true; needsLock ||= lockBlocked; continue; }
    const readyIn = Math.max(0, Number.isFinite(w._cooldown) ? w._cooldown : 0);
    if (readyIn < soonestReadyS) soonestReadyS = readyIn;
  }
  if (soonestReadyS === Infinity) return { clack: true, reason: anyBlocked ? 'blocked' : 'unarmed', needsLock };
  return soonestReadyS > DRY_FIRE.readyWindowS
    ? { clack: true, reason: 'cycling' }
    : { clack: false, reason: 'armed' };
}

/** INST-11 — a capital's pre-detonation ticks are a combat charge, never a menu hover. */

/** Deterministic left/right offset from the victim id. No Math.random in the kill path. */
export function capitalPredetonationOffset(id, index) {
  const n = Math.imul(Number(id) || 0, 17) + (Number(index) || 0) * 5;
  const unit = ((n % 1000) + 1000) % 1000 / 1000;
  return unit - 0.5;
}

/** Radio punctuation timings: key-in click leads the voice, squelch tail follows it. */
export const BARK_PUNCT = Object.freeze({
  keyLeadS: 0.09,
  tailPadS: 0.03,
  keyGain: 0.5,
  tailGain: 0.42,
  popupTailDelayS: 0.12,
});

/**
 * One ear, one voice: chatter waits out the open mic; deep pileups drop rather than lag badly.
 * deferCapS must cover one max-length utterance (a slow register runs ~6.8 s heard plus pads)
 * so a single deferred line always airs; only genuinely stacked hails spill off the channel.
 */
export const BARK_CHATTER = Object.freeze({
  deferCapS: 8.0,
  gapS: 0.18,
});

/** Same instructor line inside this window keys the mic once (a retried beat re-emits the text). */
export const INSTRUCTOR_REPEAT_WINDOW_S = 8;

/** Cold instructor cue waits at most this long for its worker-rendered buffer before the
 *  register sample fallback speaks (worker failure only; the line still starts promptly). */
export const INSTRUCTOR_BUFFER_WAIT_MS = 150;

/** Cold situated bark waits at most this long for its worker-rendered buffer before the
 *  register sample fallback speaks (worker failure only; the line still starts promptly). */
export const BARK_BUFFER_WAIT_MS = 150;

/** One bowling throw, one room boom: qualifying room-kill fireballs inside this window
 *  collapse to a single `sfx_room_kill_punch` instead of stacking per victim. */
export const ROOM_KILL_PUNCH_COLLAPSE_MS = 350;

// Weapon-id / kind -> SFX recipe id. Player & NPC weapon defIds are 'wpn_*'; the combat:fire
// payload carries weaponId. FH1-WEAPON-IDENTITY / FB-071: the canonical identity table
// (`WEAPON_IDENTITIES` in src/data/vfxProfiles.js) owns both the picture and the voice for every
// shipped weapon, so eye and ear literally read the same record. Id substrings survive ONLY for
// ids outside the catalog. A mount whose id carries no known family must NEVER borrow the starter
// pulse's voice: those fall to the authored generic combat discharge (`sfx_wpn_unclassified`).
// INST-34: capital-beam impulse threshold re-exported from src/data/vfxProfiles.js.
export { HEAVY_BEAM_IMPULSE_MIN };

// Variant voices — pins ABOVE the family map for variants that own a distinct recipe
// (re-exported from the canonical table in src/data/vfxProfiles.js).
export const WEAPON_VARIANT_RECIPE = WEAPON_VARIANT_VOICE;

// THE family -> recipe table — projected from WEAPON_FAMILY_VOICE in src/data/vfxProfiles.js
// (the six core families stay explicit here for source-audit contracts, identical to the table).
export const WEAPON_FAMILY_RECIPE = Object.freeze({
  ...WEAPON_FAMILY_VOICE,
  beam: 'sfx_wpn_beam_laser',
  missile: 'sfx_wpn_missile',
  emp: 'sfx_wpn_disruptor',
  rail: 'sfx_wpn_railgun',
  plasma: 'sfx_wpn_plasma',
  kinetic: 'sfx_wpn_autocannon',
});

export function recipeForWeapon(weaponId) {
  const identity = weaponIdentity(weaponId);
  if (identity) return identity.voice;
  const id = (weaponId || '').toLowerCase();
  // Unknown id — substring families, then the authored generic combat discharge.
  // INST-33/34: flak and the capital heavy beam keep their own substrings, so an uncatalogued
  // mount named for what it is still lands on its family voice instead of a near neighbour.
  if (id.includes('flak') || id.includes('pointdefen') || id.includes('point_defen')) return 'sfx_wpn_flak';
  if (id.includes('beam')) {
    if (id.includes('heavy')) return 'sfx_wpn_heavy_beam';
    return 'sfx_wpn_beam_laser';
  }
  if (id.includes('disc')) return 'sfx_wpn_disc';
  if (id.includes('glaive')) return 'sfx_wpn_glaive';
  if (id.includes('mortar')) return 'sfx_wpn_mortar';
  if (id.includes('debris_orbit')) return 'sfx_wpn_debris_orbit';
  if (id.includes('flamethrower')) return 'sfx_wpn_flamethrower';
  if (id.includes('bank_stream')) return 'sfx_wpn_bank_stream';
  if (id.includes('tumbler')) return 'sfx_wpn_tumbler';
  if (id.includes('rail') || id.includes('lance') || id.includes('driver')) return 'sfx_wpn_railgun';
  if (id.includes('concussion') || id.includes('seismic')) return 'sfx_wpn_concussion';
  if (id.includes('plasma')) return 'sfx_wpn_plasma';
  if (id.includes('gravity') || id.includes('grav') || id.includes('inertial')
    || id.includes('momentum') || id.includes('polarity') || id.includes('viscosity')
    || id.includes('quantum') || id.includes('anchor')) return 'sfx_wpn_gravitic';
  if (id.includes('disruptor') || id.includes('emp') || id.includes('hijack')
    || id.includes('primer') || id.includes('snarl')) return 'sfx_wpn_disruptor';
  if (id.includes('mine') || id.includes('detonator') || id.includes('sticky')
    || id.includes('charge')) return 'sfx_wpn_charge';
  if (id.includes('missile') || id.includes('rocket') || id.includes('torp')) return 'sfx_wpn_missile';
  if (id.includes('cannon') || id.includes('gatling') || id.includes('auto') || id.includes('stream')) return 'sfx_wpn_autocannon';
  if (id.includes('pulse') || id.includes('laser') || id.includes('blaster')) return 'sfx_wpn_pulse_laser';
  // No recognized family — a named generic combat voice, never the starter pulse.
  return 'sfx_wpn_unclassified';
}

// INST-27. A bastion raid warning uses the wanted-alert recipe under the heat-flip voice.
// Fixed so a test can pin the attenuation; the handler must not duck music.
export const CLAIM_RAID_WARNING_GAIN = 0.35;

// INST-28. Leave the search ring on the falling clear sting; re-enter on the alert voice.
export const WANTED_SEARCH_EDGE_CUES = Object.freeze({
  enter: 'sfx_wanted_alert',
  leave: 'sfx_wanted_clear',
});

// INST-29. Berth work uses the dock voices already authored for that place.
// INST-29. Berth work uses the dock voices already authored for that place. The family covers
// the whole lifecycle: the yard takes the paid order (queued — the same clunk stamped deeper and
// quieter than the welders arriving), work starts, a paid abort releases, and the finished hull
// or tank is handed back.
export const SERVICE_BERTH_CUES = Object.freeze({
  queued: 'sfx_dock_clunk',
  started: 'sfx_dock_clunk',
  aborted: 'sfx_undock_release',
  // The work finished: the dock's own confirm chime, once, when the yard hands the hull or tank
  // back. Berth work only — see serviceCompletedCue for which receipts count.
  completed: 'sfx_ui_confirm',
});
// One recipe, registers — never a second recipe for one event (the plunge-voice law): 'queued'
// is the stamp that takes the order; 'started' is the yard floor answering it.
export const SERVICE_BERTH_REGISTERS = Object.freeze({
  queued: Object.freeze({ gain: 0.26, rate: 0.82 }),
  started: Object.freeze({ gain: 0.4, rate: 1 }),
  aborted: Object.freeze({ gain: 0.35, rate: 1 }),
});

// The self-serve decant is the pilot's own pump: fuel moving cell by cell is a pressure
// release, not a dock clunk — the same hiss idiom the thrusters use, held lower and slower.
// A receipt that moved no cells stays silent (a pour that never happened must not sound).
export const SERVICE_DECANT_CUE = Object.freeze({ id: 'sfx_rcs_hiss', gain: 0.3 });

/** Pure. The decant pour for one `service:decanted` receipt, or null (silence). More cells
 *  read as a longer, lower release; the register is the pour, not a second recipe. */
export function serviceDecantCue(payload) {
  const cells = Number(payload && payload.cells);
  if (!Number.isFinite(cells) || cells <= 0) return null;
  const rate = clamp(1.05 - cells * 0.04, 0.85, 1.0);
  return Object.freeze({ id: SERVICE_DECANT_CUE.id, gain: SERVICE_DECANT_CUE.gain, rate });
}

/** Pure. The caption for one berth lifecycle receipt, or null. These moments have no toast of
 *  their own — the caption names the sound the yard just made. */
export function serviceMomentCaption(event) {
  if (event === 'service:queued') return 'The yard takes your job.';
  if (event === 'service:decanted') return 'Fuel cells decant into the tank.';
  return null;
}

// service:completed is also the receipt for loans, notes, rights and policies. Those are
// bookkeeping with their own success toast (a click); only physical berth work earns the chime.
// 'emergency_fuel' is deliberately absent: the dockless reserve grant is a debt WARNING that
// already sounds its own alert (key 'fuel:reserve'), and a confirm chime after it would contradict it.
const SERVICE_WORK_TYPES = Object.freeze(['repair', 'refuel', 'hull_wash']);

/** Pure. The completed-work chime for one `service:completed` receipt, or null (silence).
 * Gain follows how much of the hull/tank the job actually returned; a receipt that moved
 * nothing and cost nothing is silent. `fuelMax` is the tank size when the caller knows it. */
export function serviceCompletedCue(payload, fuelMax) {
  if (!payload || !SERVICE_WORK_TYPES.includes(payload.type)) return null;
  const positive = (v) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : 0);
  const cost = positive(payload.cost);
  const debt = positive(payload.debtCr);
  const restored = positive(payload.restoredHull) + positive(payload.restoredArmor);
  const units = positive(payload.units);
  if (cost <= 0 && debt <= 0 && restored <= 0 && units <= 0) return null;
  let share = 0.5;
  if (restored > 0) {
    const capacity = positive(payload.hullMax) + positive(payload.armorMax);
    share = capacity > 0 ? clamp(restored / capacity, 0, 1) : 1;
  } else if (units > 0 && positive(fuelMax) > 0) {
    share = clamp(units / positive(fuelMax), 0, 1);
  }
  return Object.freeze({ id: SERVICE_BERTH_CUES.completed, gain: 0.28 + 0.14 * share });
}

// A faction naming you a new rank is the standing moment the comms log and the news already
// carry in words. Up is the career chord; down is the refusal tick. One cue per window so a
// burst of kills that drags two ranks does not stutter. Going hostile is NOT voiced here: the
// same event raises heat (heat.js `faction:aggro`) and the wanted-escalation alert owns it.
export const FACTION_STANDING_CUES = Object.freeze({
  rankUp: Object.freeze({ id: 'sfx_promotion_chord', gain: 0.55 }),
  rankDown: Object.freeze({ id: 'sfx_ui_error', gain: 0.5 }),
});
export const FACTION_STANDING_WINDOW_S = 2;

/** Pure. The standing cue for one `faction:repChanged` payload, or null. Only `applyRep`
 * stamps `rankChanged`; spillover and direct writes carry tier-only payloads and stay silent. */
export function factionStandingCue(payload) {
  if (!payload || payload.rankChanged !== true) return null;
  const delta = Number(payload.delta);
  if (!Number.isFinite(delta) || delta === 0) return null;
  return delta > 0 ? FACTION_STANDING_CUES.rankUp : FACTION_STANDING_CUES.rankDown;
}

// INST-31. Three distinct existing recipes. Not the field-deploy accessibility voices.
export const UNIQUE_LOOT_CUES = Object.freeze({
  'uniqueLoot:choirBellPulse': 'sfx_eighth_bell_strike',
  'uniqueLoot:nestbreakerSplit': 'sfx_mining_fracture_break',
  'uniqueLoot:paleCoilBlink': 'sfx_scan_pulse',
});

// INST-32. A revealed build is the scan-resolve voice, once per target.
export const BUILD_IDENTITY_REVEAL_CUE = 'sfx_scan_pulse';


// FB-142 — the planet verbs have voices. One route per event: the collector mouth (on and off
// registers), the settled deposit (the shared mining yield — the same cargo idiom), a refused
// deposit on the capacity-refusal voice, the plunge ring's stage ladder, and the recovery burn.
export const PLANET_EVENT_AUDIO = Object.freeze({
  'planet:collector': { recipeId: 'sfx_planet_collector', gain: 0.55 },
  'planet:harvest': { recipeId: 'sfx_mining_yield', gain: 0.6 },
  'planet:harvestDenied': { recipeId: MINE_CAP_REFUSAL_RECIPE, gain: 0.65 },
  'planet:plungeStage': { recipeId: 'sfx_planet_plunge', gain: 0.7 },
  'planet:recoveryBurn': { recipeId: 'sfx_planet_recovery_burn', gain: 0.75 },
});

// The plunge ring's one recipe climbs a stage ladder: hotter stages speak louder and higher,
// 'clear' reads as quiet relief, 'aftermath' lands as the terminal thud. One recipe, six
// registers — never five recipes for one event.
export const PLANET_PLUNGE_VOICE = Object.freeze({
  skim: { gain: 0.4, rate: 1.0 },
  commit: { gain: 0.85, rate: 1.18 },
  breakup: { gain: 0.9, rate: 1.32 },
  descent: { gain: 0.9, rate: 0.82 },
  aftermath: { gain: 0.8, rate: 0.68 },
  clear: { gain: 0.32, rate: 0.78 },
});


// Moment gates. The stinger swell rings about half a second, so two stinger-class cues inside
// that window would smear into one muddy chord: the boss-down stinger, a round-slam stinger, a
// chain-tier chord and the clear resolve share the 'stinger' family. A cue is dropped while a
// same-or-higher-ranked family member is still ringing; a higher-ranked cue always plays (the
// boss cues rank 4 and win over the generic rank-3 swell). `recordOnly` rows join the
// family without ever being dropped, so the shared stinger other systems fire keeps its rule.
// `cooldownS` is a per-id floor. The tally tick has no row on purpose: it repeats every 0.16 s
// by design and must never be thinned.
export const MOMENT_CUE_GATES = Object.freeze({
  'moment.stinger': Object.freeze({ family: 'stinger', rank: 3, recordOnly: true }),
  'swarm.slamStinger': Object.freeze({ family: 'stinger', rank: 1, cooldownS: 0.5 }),
  'swarm.clearResolve': Object.freeze({ family: 'stinger', rank: 2, cooldownS: 0.5 }),
  'swarm.chainTier': Object.freeze({ family: 'stinger', rank: 1, cooldownS: 0.25 }),
  'swarm.bossIntro': Object.freeze({ family: 'stinger', rank: 4, cooldownS: 0.5 }),
  'swarm.bossDown': Object.freeze({ family: 'stinger', rank: 4, cooldownS: 0.5 }),
  'swarm.slamThud': Object.freeze({ cooldownS: 0.5 }),
  'swarm.chainShatter': Object.freeze({ cooldownS: 0.4 }),
});
export const MOMENT_FAMILY_WINDOW_S = 0.6;

export function momentCueMemory() {
  return { at: Object.create(null), familyAt: Object.create(null), familyRank: Object.create(null) };
}

/** Pure: may this cue play now? A clock that ran backwards (new run, headless reset) is stale, not "recent". */
export function momentCueAllowed(mem, id, rank, nowS) {
  if (!Object.hasOwn(MOMENT_CUE_GATES, id)) return true;
  const gate = MOMENT_CUE_GATES[id];
  if (gate.recordOnly) return true;
  if (gate.cooldownS > 0 && Number.isFinite(mem.at[id])) {
    const since = nowS - mem.at[id];
    if (since >= 0 && since < gate.cooldownS) return false;
  }
  if (gate.family && Number.isFinite(mem.familyAt[gate.family])) {
    const since = nowS - mem.familyAt[gate.family];
    if (since >= 0 && since < MOMENT_FAMILY_WINDOW_S && (mem.familyRank[gate.family] || 0) >= rank) return false;
  }
  return true;
}

export function momentCueRecord(mem, id, rank, nowS) {
  if (!Object.hasOwn(MOMENT_CUE_GATES, id)) return;
  const gate = MOMENT_CUE_GATES[id];
  mem.at[id] = nowS;
  if (gate.family) {
    mem.familyAt[gate.family] = nowS;
    mem.familyRank[gate.family] = rank;
  }
}

export function resolveAudioCueRecipeId(cueId) {
  // Own-property lookups only (see AUDIO_RECIPE_BY_ID): a plain `AUDIO_CUE_TO_RECIPE[cueId]` read
  // answered "toString"/"constructor"/"valueOf" with an inherited function, which then flowed into
  // this.play() as a recipe id and satisfied `AUDIO_RECIPE_BY_ID[rid]` truthiness gates.
  if (Object.hasOwn(AUDIO_CUE_TO_RECIPE, cueId)) return AUDIO_CUE_TO_RECIPE[cueId];
  if (Object.hasOwn(AUDIO_RECIPE_BY_ID, cueId)) return cueId;
  return null;
}

export function fieldDeployRecipe(kind) {
  return resolveAudioCueRecipeId(`fields:deployed:${kind}`) || resolveAudioCueRecipeId(kind);
}

export function alertCueOwnsAudio(payload) {
  if (payload && payload.audioOwnedByPresentation) return false;
  const key = payload && (payload.key || payload.id);
  // FB-135 — the gauge's fuel lamp stays visual. The reserve bed and the empty sting own the ear.
  if (key === 'fuel-low' || key === 'fuel' || key === 'fuel-empty') return false;
  // Presentation emits both a semantic audio lane and a visual `alert` for these receipts. The
  // alert remains visible, but its generic beep must not double or blur the authored signature.
  return !(payload && FIRST_HOUR_SIGNATURE_BY_PRESENTATION_CUE_ID[payload.cueId]);
}

// The loudest a recipe's synth voice gets for a peak of 1, walked the way synth.js layers it: `body`
// is the layered gain, `accent` the sub-bass or click, which synth.js scales by the peak twice.
const UNIT_PEAKS = new WeakMap();
function unitPeaks(recipe) {
  let out = UNIT_PEAKS.get(recipe);
  if (out) return out;
  out = { body: 0, accent: 0 };
  const walk = (node, gain) => {
    if (node.type === 'layered') {
      for (const id of node.layers || []) {
        const next = AUDIO_RECIPE_BY_ID[id];
        if (next) walk({ ...next, gainMult: (node.gainMult || 1) * (next.gainMult || 1) }, gain * (node.gainMult || 1));
      }
      return;
    }
    const peak = (recipe.gainMult || 1) * gain;
    const sub = node.subBass ? node.subBass.gain || 0.85 : 0;
    const click = node.transientClick ? node.transientClick.gain || 0.5 : 0;
    out.body = Math.max(out.body, peak);
    out.accent = Math.max(out.accent, peak * peak * Math.max(sub, click));
  };
  walk(recipe, 1);
  UNIT_PEAKS.set(recipe, out);
  return out;
}

// The largest synth peak that keeps a voice under VOICE_CEILING through its bus and the master.
export function synthPeakFit(recipe, busName) {
  const { body, accent } = unitPeaks(recipe);
  const limit = VOICE_CEILING / ((MIX_BUS_LEVELS[busName] ?? 1) * MIX_BUS_LEVELS.master);
  return Math.min(body > 0 ? limit / body : Infinity, accent > 0 ? Math.sqrt(limit / accent) : Infinity);
}

export function getBusForRecipe(recipe, recipeId) {
  const id = recipeId || (recipe ? recipe.id : '');
  if (id.startsWith('sfx_ui_') || id.startsWith('sfx.ui') || (recipe && recipe.category === 'ui')) {
    if (id.includes('comms') || id.includes('squelch')) {
      return 'comms';
    }
    return 'ui';
  }
  if ((recipe && recipe.category === 'comms') || id.includes('comms') || id.includes('squelch') || id.includes('bark')) {
    return 'comms';
  }
  if ((recipe && recipe.category === 'engine') || id.includes('engine') || id.includes('boost') || id.includes('dash') || id.includes('cruise') || id.includes('brake')) {
    return 'engine';
  }
  if ((recipe && recipe.category === 'mining') || id.includes('mining') || id.includes('ambient') || id.includes('station_hum') || id.includes('room_tone') || id.includes('fringe') || id.includes('anomaly') || id.includes('traffic') || id.includes('machinery') || id.includes('pad')) {
    return 'ambient';
  }
  if ((recipe && recipe.category === 'weapon') || (recipe && recipe.category === 'explosion') || id.includes('wpn') || id.includes('explosion') || id.includes('shield') || id.includes('armor') || id.includes('hull') || id.includes('kill') || id.includes('tether') || id.includes('detonate') || id.includes('hit')) {
    return 'combat';
  }
  return 'combat';
}

export function getPaletteClassName(sector) {
  if (!sector) return 'core';
  if (sector.palette) {
    if (sector.palette === SECTOR_PALETTE_CLASSES.belt) return 'belt';
    if (sector.palette === SECTOR_PALETTE_CLASSES.fringe) return 'fringe';
    if (sector.palette === SECTOR_PALETTE_CLASSES.anomaly) return 'anomaly';
    if (sector.palette === SECTOR_PALETTE_CLASSES.viscera) return 'anomaly';
  }
  const id = sector.id || '';
  if (id.includes('belt') || id.includes('forge') || id.includes('drift')) return 'belt';
  if (id.includes('fringe') || id.includes('reach') || id.includes('expanse')) return 'fringe';
  if (id.includes('anomaly') || id.includes('choir') || id.includes('vael')) return 'anomaly';
  return 'core';
}

export function audioRecipeBasePeak(recipe) {
  switch (recipe && recipe.category) {
    case 'explosion': return 0.85;
    case 'weapon': return 0.3;
    case 'mining': return 0.3;
    case 'ui': return 0.16;
    case 'engine': return 0.25;
    default: return 0.4;
  }
}

export const DRILL_GRIND_LOOP_ID = 'sfx_mining_drill_grind';

// Pure mix target for the drill bed. Heat raises RPM/brightness while a depleted capacitor sags;
// hardness adds load without spawning another voice. This remains presentation-only.
export function drillGrindMix(drillState, out = {}) {
  const active = !!(drillState && drillState.active && drillState.avatar && drillState.avatar.isDrilling);
  const heat = clamp((Number(drillState && drillState.drillTemp) || 0) / 100, 0, 1);
  const energy = clamp((Number(drillState && drillState.drillEnergy) || 0) / 100, 0, 1);
  const target = drillState && drillState.avatar && drillState.avatar.drillTarget;
  const tile = target && drillState.field && drillState.field[target.col] && drillState.field[target.col][target.row];
  const hardness = clamp((Number(tile && tile.hardness) || 1) / 2.4, 0, 1);
  const energyStrain = 1 - energy;
  out.active = active;
  out.gain = 0.58 + hardness * 0.18 + heat * 0.08;
  out.rate = clamp(0.92 + heat * 0.28 + hardness * 0.06 - energyStrain * 0.12, 0.78, 1.26);
  out.filterHz = clamp(480 + heat * 420 + hardness * 220 - energyStrain * 100, 360, 1120);
  return out;
}

// ---------------------------------------------------------------------------
// The mine's voice — PQ-130.08 / ASTEROID_WORKS_DESIGN_LAW.md §5, §8, §11.9
// ---------------------------------------------------------------------------
// What was actually wrong (measured 2026-08-21, not inherited from the 2026-08-07 note):
//   • `_onPause(true)` zeroes ONLY the music bus. `ambientBus`, `sfxBus`, `uiBus` and `combatBus`
//     stay live, `_onCue` is not pause-gated, and `_updateDrillGrind()` runs outside the
//     `if (!rt._paused)` block in `_frame()`. So one-shots and the grind loop were never muted.
//   • A silent music bus inside the rock is not the bug — it is the law: §8 says "the flight score
//     does not continue inside". Nothing below un-zeroes it.
//   • The real hole is that nothing was ever authored to take the score's place, and several §5
//     rows had no reachable cue at all. §11.9's live invariant ("the music/AMBIENCE bus gain is
//     > 0 while screen `drill` is active") is satisfied by the bed below, on the ambient bus.
export const MINE_SCREEN_ID = 'drill';
/** WEB-FIRST-RUN-1: the front-of-house screens are the ones allowed a voice — the title and the
 *  two doors' setup screens, so a stranger's first click on a door keeps the music instead of
 *  silencing it a frame later. Every other pausing screen (pause, settings, help, the mine) keeps
 *  the shipped silence rule. */
export const TITLE_SCREEN_ID = 'mainMenu';
export const TITLE_MUSIC_SCREENS = Object.freeze(new Set([TITLE_SCREEN_ID, 'crucible', 'newGame']));
export const TITLE_MUSIC_SCALE = 0.7;

/** 'front' = the mine owns the glass; 'behind' = a pause/settings screen sits on top of it. */
export function mineScreenPresence(screenStack) {
  if (!Array.isArray(screenStack) || screenStack.length === 0) return 'none';
  if (screenStack[screenStack.length - 1] === MINE_SCREEN_ID) return 'front';
  return screenStack.includes(MINE_SCREEN_ID) ? 'behind' : 'none';
}

// A pause menu opened over the mine ducks the bed rather than killing it: you are still in the
// rock, the room tone just steps back so the menu reads.
export const MINE_BED_DUCK_BEHIND = 0.3;

// Law §8/§9 envelope: fade in on enter (<= 600 ms), fade out on retract.
export const MINE_BED_FADE_IN_S = 0.55;
export const MINE_BED_FADE_OUT_S = 0.45;
export const MINE_BUS_PEAK = 1;
// Sub-fader peaks under the mine bus, referred to the AMBIENT bus input so they can be compared
// against what already ships there: the station hum enters at 0.038–0.045 and a `sfx_mining_*`
// one-shot at audioRecipeBasePeak('mining') 0.3 x the 0.8 cue gain = 0.24.
//   • bed: two unity room oscillators x roomGain 0.5, plus air at 0.20 => 1.2 into this fader, so
//     0.10 lands the room tone at ~0.12 — about 3x the station hum. Present, not a hangar.
//   • grind: a unity noise layer plus its oscillator bed (<= 1.42) x the mix gain (<= 0.76), so
//     0.22 lands the loudest possible bore at ~0.24 — level with a foreground mining one-shot,
//     which is right for the primary action sound of the screen and no hotter.
// test/asteroid-sound-routing.test.mjs §7 MEASURES both off the live graph rather than trusting
// this arithmetic, and pins them against those two shipped references.
export const MINE_BED_PEAK = 0.10;
export const MINE_GRIND_PEAK = 0.22;

/**
 * The whole pause-path decision for the mine, as one pure function of (screen stack, paused,
 * muted). `_onPause` and `_applySettings` both call it so the rule cannot drift between them,
 * and test/asteroid-sound-routing.test.mjs enumerates the real PAUSING_SCREENS set against it.
 *
 * For every pausing screen that is NOT `drill` this returns exactly the legacy behaviour:
 * bed off, and `musicSilenced === paused`.
 */
export function resolveMineAudioIntent(input = {}, out = {}) {
  const presence = mineScreenPresence(input.screenStack);
  const paused = !!input.paused;
  const muted = !!input.muted;
  const mineActive = presence !== 'none' && !muted;
  out.presence = presence;
  out.mineActive = mineActive;
  out.bedActive = mineActive;
  out.bedDuck = mineActive ? (presence === 'front' ? 1 : MINE_BED_DUCK_BEHIND) : 0;
  // The title and scored pit screens share the quieter menu level while the sim
  // is frozen. Mute and the mine still take precedence on every screen.
  const titleMusic = input.titleScreen === true && paused && !mineActive && !muted;
  out.musicSilenced = muted || (paused && !titleMusic) || mineActive;
  out.musicScale = titleMusic ? TITLE_MUSIC_SCALE : 1;
  // While the mine owns the ear it also owns the drill cue voices, so the flight-mix recipes
  // routed through presentation do not double the synthesized mine cue.
  out.cuesOwnedByMine = mineActive;
  return out;
}

// ---- grind: three hardness layers, crossfaded by the target cell's material ----
export const MINE_GRIND_LAYERS = Object.freeze(['matrix', 'basalt', 'locked']);

// Centres in `materialHardness()` units (src/systems/drill.js): regolith/dirt sits at 0.75, plain
// and deep rock climb 1.15 -> 2.0 (the generator's hardest plain rock is 1.15 + 0.85), and the
// locked centre is deliberately parked ABOVE that ceiling so no ungated cell is ever mistaken for
// a locked one — the tier gate, not the hardness, is what selects the metallic skate. The test
// pins these against the live materialHardness() so the two tables cannot drift apart.
export const MINE_GRIND_CENTRES = Object.freeze({ matrix: 0.75, basalt: 1.5, locked: 2.6 });

/** Local mirror of drill.js `materialHardness` — audio must not import the sim. */
export function mineTileHardness(tile) {
  if (!tile || tile.type === 'empty') return 0;
  if (Number.isFinite(tile.hardness)) return Math.max(0.35, tile.hardness);
  if (tile.type === 'gas') return 0.5;
  if (tile.type === 'dirt') return 0.75;
  if (tile.type === 'vein') return 1.15;
  return 1.45;
}

/**
 * Pure mix target for the three-layer grind. Selection is a function of the TARGET CELL only
 * (type, hardness, tier gate); bore progress and heat drive intensity, never layer choice.
 * `boring: false` returns a silent, layer-less result — the law's "silent when not boring".
 */
export function mineGrindLayers(tile, opts = {}, out = null) {
  const c = MINE_GRIND_CENTRES;
  const hardness = mineTileHardness(tile);
  const gated = Math.max(1, Math.trunc(Number(tile && tile.tierReq) || 1)) > 1
    || String((tile && tile.type) || '') === 'exotic';
  const bore = clamp(Number(opts.bore) || 0, 0, 1);
  const heat = clamp(Number(opts.heat) || 0, 0, 1);
  const energy = clamp(opts.energy == null ? 1 : Number(opts.energy), 0, 1);
  const weights = (out && out.weights) || { matrix: 0, basalt: 0, locked: 0 };
  weights.matrix = 0; weights.basalt = 0; weights.locked = 0;
  if (gated) {
    // A cell the bit is not rated for reads as the locked layer no matter how soft the stone is:
    // that metallic skate IS the information.
    weights.locked = 1;
    weights.basalt = clamp((hardness - c.matrix) / (c.locked - c.matrix), 0, 1) * 0.35;
  } else if (hardness <= c.matrix) {
    weights.matrix = 1;
  } else if (hardness >= c.locked) {
    weights.locked = 1;
  } else if (hardness <= c.basalt) {
    const t = (hardness - c.matrix) / (c.basalt - c.matrix);
    weights.matrix = 1 - t; weights.basalt = t;
  } else {
    const t = (hardness - c.basalt) / (c.locked - c.basalt);
    weights.basalt = 1 - t; weights.locked = t;
  }
  const sum = weights.matrix + weights.basalt + weights.locked || 1;
  weights.matrix /= sum; weights.basalt /= sum; weights.locked /= sum;
  let layer = 'matrix';
  if (weights.basalt > weights[layer]) layer = 'basalt';
  if (weights.locked > weights[layer]) layer = 'locked';
  const active = !!opts.boring && hardness > 0;
  const res = out || {};
  res.active = active;
  res.layer = active ? layer : null;
  res.hardness = hardness;
  res.gated = gated;
  res.bore = bore;
  res.weights = weights;
  // Rises with bore progress (law §5 "Bore progress"), sags on a flat capacitor.
  res.gain = active ? clamp(0.34 + bore * 0.34 + heat * 0.08 - (1 - energy) * 0.10, 0, 1) : 0;
  res.rate = clamp(0.92 + heat * 0.24 - (1 - energy) * 0.12, 0.78, 1.24);
  res.filterHz = clamp(1180 - hardness * 300 + bore * 220 + heat * 180, 240, 1500);
  return res;
}

// ---- cue table: one row per law §5 "what you hear" column ----
// Mix priority is a rank, not a volume: hazard > payoff > machine state > ambience.
export const MINE_CUE_CLASS_RANK = Object.freeze({ ambience: 0, machine: 1, payoff: 2, hazard: 3 });
export const MINE_PRIORITY_DUCK = 0.45;       // a lower-rank voice under a live alert
export const MINE_BED_ALERT_DUCK = 0.35;      // the room tone under a live alert
export const MINE_GRIND_ALERT_DUCK = 0.5;     // the grind under a live alert
export const MINE_REFUSAL_SUPPRESS_MS = 5000; // law §5: identical refusals within 5s do not replay

// ECON-03 — the station's refusal word per `economy:tradeFailed` reason. The toast owns the
// sentence; the comms voice names the reason in one word the player can hear and read.
export const TRADE_REFUSAL_WORD = Object.freeze({
  not_docked: 'not docked',
  credits: 'insufficient credits',
  cargo_full: 'hold full',
  no_cargo: 'nothing aboard to sell',
  mission_cargo_locked: 'sealed contract cargo',
  black_market_locked: 'the den is not open to you',
  no_stock: 'out of stock',
  price_changed: 'the price moved',
  contamination_refusal: 'the lot is contaminated',
});

function mineCue(klass, priority, extra = {}) {
  return Object.freeze({
    klass,
    priority,
    minGapMs: extra.minGapMs || 0,
    repeatSuppressMs: extra.repeatSuppressMs || 0,
    peak: extra.peak == null ? 0.3 : extra.peak,
    alert: !!extra.alert,
    holdMs: extra.holdMs || 0,
  });
}

// Peaks are referred to the AMBIENT bus input, where a shipped `sfx_mining_*` one-shot enters at
// 0.24. Each branch in `_synthMineCue` layers 1-3 partials, so the SUM is the voice, not the row —
// the routing test measures those sums off the live graph and holds them in that window, with the
// gas breach the one cue allowed to dominate the room.
export const MINE_CUES = Object.freeze({
  // payoff
  oreTick: mineCue('payoff', 0.62, { minGapMs: 55, peak: 0.20 }),
  courierLaunch: mineCue('payoff', 0.60, { minGapMs: 250, peak: 0.26 }),
  // hazard (alert class — one voice at a time)
  gasBreach: mineCue('hazard', 0.98, { minGapMs: 260, peak: 0.38, alert: true, holdMs: 900 }),
  heatCritical: mineCue('hazard', 0.88, { repeatSuppressMs: MINE_REFUSAL_SUPPRESS_MS, peak: 0.30, alert: true, holdMs: 700 }),
  chargeBlast: mineCue('hazard', 0.92, { minGapMs: 280, peak: 0.22, alert: true, holdMs: 800 }),
  caveIn: mineCue('hazard', 0.90, { minGapMs: 600, peak: 0.21, alert: true, holdMs: 900 }),
  // machine state
  boreBite: mineCue('machine', 0.38, { minGapMs: 70, peak: 0.18 }),
  rockBreak: mineCue('machine', 0.46, { minGapMs: 60, peak: 0.20 }),
  lockRefusal: mineCue('machine', 0.55, { repeatSuppressMs: MINE_REFUSAL_SUPPRESS_MS, peak: 0.24 }),
  rigStall: mineCue('machine', 0.56, { repeatSuppressMs: MINE_REFUSAL_SUPPRESS_MS, peak: 0.22 }),
  hopperFull: mineCue('machine', 0.60, { repeatSuppressMs: MINE_REFUSAL_SUPPRESS_MS, peak: 0.24 }),
  rockDepleted: mineCue('machine', 0.52, { repeatSuppressMs: MINE_REFUSAL_SUPPRESS_MS, peak: 0.20 }),
  ventRelief: mineCue('machine', 0.58, { minGapMs: 400, peak: 0.22 }),
  machinePlaced: mineCue('machine', 0.55, { minGapMs: 120, peak: 0.26 }),
  machineStarved: mineCue('machine', 0.50, { repeatSuppressMs: MINE_REFUSAL_SUPPRESS_MS, peak: 0.18 }),
  chargeSet: mineCue('machine', 0.52, { minGapMs: 140, peak: 0.24 }),
  rockCreak: mineCue('machine', 0.42, { minGapMs: 900, peak: 0.16 }),
  chargeTick: mineCue('machine', 0.30, { minGapMs: 120, peak: 0.24 }),
  // ambience
  assayPing: mineCue('ambience', 0.30, { minGapMs: 500, peak: 0.15 }),
});

// Sim event (or derived edge) -> cue key. `drill:warn` splits on its `reason` field, because the
// text-matching classifier in presentation/miningChoreography.js never matches the deep drill's
// live strings (verified: 'DRILL OVERHEATED!', 'Drill system cooled.' and 'Cargo holds are full!'
// appear nowhere in src/).
export const MINE_EVENT_CUE_MAP = Object.freeze({
  'drill:yield': 'oreTick',
  'drill:spark': 'boreBite',
  'drill:break': 'rockBreak',
  'drill:gasHit': 'gasBreach',
  'drill:cargoFull': 'hopperFull',
  'drill:rockDepleted': 'rockDepleted',
  'drill:scanPulse': 'assayPing',
  'drill:warn/tier': 'lockRefusal',
  'drill:warn/structure': 'lockRefusal',
  'drill:warn/cargoFull': 'hopperFull',
  'drill:warn/depleted': 'rockDepleted',
  'drill:warn/overheat': 'rigStall',
  'drill:warn/capacitor': 'rigStall',
  'drill:warn/resume': 'assayPing',
  'drill:warn/charge': 'lockRefusal',
  'drill:chargePlanted': 'chargeSet',
  'drill:chargeTick': 'chargeTick',
  'drill:chargeBlast': 'chargeBlast',
  'drill:rockCreak': 'rockCreak',
  'drill:caveIn': 'caveIn',
  'drill:gasVent': 'ventRelief',
  'drill:fill': 'machinePlaced',
  'heat:critical': 'heatCritical',
  'heat:vented': 'ventRelief',
  'site:machineInstalled': 'machinePlaced',
  'site:machineStatus': 'machineStarved',
  'site:courierLaunched': 'courierLaunch',
});

// The law §5 table, transcribed, so the test can assert coverage row by row instead of trusting
// that the map above happens to be complete.
export const MINE_LAW_EVENT_ROWS = Object.freeze([
  Object.freeze({ row: 'Ore extracted', heard: 'soft mineral tick, pitch up with value', cue: 'oreTick', source: 'drill:yield' }),
  Object.freeze({ row: 'Bore progress (bite)', heard: 'a bite is a heavier strike', cue: 'boreBite', source: 'drill:spark' }),
  Object.freeze({ row: 'Bore progress (grind)', heard: 'grind loop, 3 layers crossfaded by hardness', cue: null, source: 'state.drill (continuous bed)' }),
  Object.freeze({ row: 'Gas pocket breached', heard: 'sharp hiss-boom, then fading hiss', cue: 'gasBreach', source: 'drill:gasHit' }),
  Object.freeze({ row: 'Locked material (MK gate)', heard: 'dull clank', cue: 'lockRefusal', source: 'drill:warn/tier' }),
  Object.freeze({ row: 'Hopper full', heard: 'wooden thock', cue: 'hopperFull', source: 'drill:cargoFull' }),
  Object.freeze({ row: 'Heat critical', heard: 'rising whine', cue: 'heatCritical', source: 'state.drill.drillTemp' }),
  Object.freeze({ row: 'Heat relief on vent', heard: 'relief hiss', cue: 'ventRelief', source: 'state.drill.drillTemp' }),
  Object.freeze({ row: 'Machine placed', heard: 'firm mechanical seat', cue: 'machinePlaced', source: 'site:machineInstalled' }),
  Object.freeze({ row: 'Machine starved/unpowered', heard: 'single soft chime, once', cue: 'machineStarved', source: 'site:machineStatus' }),
  Object.freeze({ row: 'Courier launch', heard: 'soft launch thump', cue: 'courierLaunch', source: 'site:courierLaunched' }),
  Object.freeze({ row: 'Survey / assay ping', heard: 'quiet sonar blip', cue: 'assayPing', source: 'drill:scanPulse' }),
  Object.freeze({ row: 'Bore refused (rig stalled)', heard: 'strained stall whine', cue: 'rigStall', source: 'drill:warn/overheat' }),
  // Bore charges extend the vocabulary under the same rule — every sim event gets a sound.
  Object.freeze({ row: 'Charge seated', heard: 'puck clunk, rising arm chirp', cue: 'chargeSet', source: 'drill:chargePlanted' }),
  Object.freeze({ row: 'Charge fuse running', heard: 'dry tick each beat', cue: 'chargeTick', source: 'drill:chargeTick' }),
  Object.freeze({ row: 'Charge blast', heard: 'deep boom, the whole cut at once', cue: 'chargeBlast', source: 'drill:chargeBlast' }),
  // Roof mechanics under the same rule — a cracking beam warns before a drop answers.
  Object.freeze({ row: 'Roof span cracking', heard: 'low stone groan, once', cue: 'rockCreak', source: 'drill:rockCreak' }),
  Object.freeze({ row: 'Cave-in', heard: 'roof drop, rubble landing', cue: 'caveIn', source: 'drill:caveIn' }),
  Object.freeze({ row: 'Pocket vented open', heard: 'relief hiss, no fire', cue: 'ventRelief', source: 'drill:gasVent' }),
  // A block packed into a dug cell seats the way a machine does.
  Object.freeze({ row: 'Packed fill set', heard: 'firm mechanical seat', cue: 'machinePlaced', source: 'drill:fill' }),
]);

// Presentation cue ids whose physical voice the mine takes over while screen `drill` is up. The
// semantic bus keeps emitting them (captions, floaters, `.07`'s board expressions); only the
// flight-mix recipe playback is skipped, so nothing double-hits.
export const MINE_OWNED_PRESENTATION_CUES = Object.freeze(new Set([
  'mining.drill.contact',
  'mining.drill.break',
  'mining.drill.yield',
  'mining.drill.gas_hazard',
  'mining.drill.seismic_pulse',
  'mining.cargo.full',
  'mining.heat.overheated',
  'mining.vent.ready',
  'mining.field.aftermath',
  // Deliberately NOT here: `mining.drill.aborted` and `mining.drill.retry`. Those two bracket the
  // session rather than happen inside it — an abort fires as you leave and a retry as you come
  // back — so they keep the shipped flight-mix recipe that the rest of the game answers with. Add
  // them only if the mine ever grows its own enter/leave stingers.
]));

/**
 * One-voice arbiter for the mine, modelled on the flight HUD's voiceArbiter idea but local and
 * pure so the test can drive it without Web Audio. Rules:
 *   • repeat suppression (5 s for refusals) and per-cue minimum gap;
 *   • ALERT-class cues hold the ear: while one is holding, another alert of equal or lower rank
 *     is refused outright (law §8 "one voice at a time for alert-class sounds");
 *   • non-alert cues are never refused by a hold, they duck under it.
 */
export function createMineVoiceArbiter(table = MINE_CUES) {
  const lastAt = Object.create(null);
  let hold = null;
  const duckOut = { bed: 1, grind: 1, heldBy: null };
  const liveHold = (t) => (hold && t < hold.untilMs ? hold : null);
  return {
    admit(key, nowMs) {
      const spec = table[key];
      if (!spec) return { ok: false, reason: 'unknown_cue', key };
      const t = Number(nowMs) || 0;
      const prev = lastAt[key];
      if (Number.isFinite(prev)) {
        if (spec.repeatSuppressMs > 0 && t - prev < spec.repeatSuppressMs) {
          return { ok: false, reason: 'repeat_suppressed', key, retryInMs: spec.repeatSuppressMs - (t - prev) };
        }
        if (spec.minGapMs > 0 && t - prev < spec.minGapMs) {
          return { ok: false, reason: 'rate_limited', key };
        }
      }
      const rank = MINE_CUE_CLASS_RANK[spec.klass];
      const held = liveHold(t);
      // Class rank first, then the cue's own priority as the intra-class tie-break: a gas breach
      // (0.98) cuts through a heat whine (0.88), never the other way round.
      const outranks = rank > held?.rank || (rank === held?.rank && spec.priority > held?.priority);
      if (held && held.key !== key && spec.alert && !outranks) {
        return { ok: false, reason: 'alert_voice_busy', key, heldBy: held.key };
      }
      lastAt[key] = t;
      const duck = held && held.key !== key && !outranks && rank < held.rank ? MINE_PRIORITY_DUCK : 1;
      if (spec.alert) hold = { key, rank, priority: spec.priority, untilMs: t + spec.holdMs };
      return { ok: true, key, klass: spec.klass, rank, spec, duck, gain: spec.peak * duck };
    },
    /** Bed/grind duck while an alert owns the ear. Reuses one record — read it, do not keep it. */
    ambienceDuck(nowMs) {
      const held = liveHold(Number(nowMs) || 0);
      duckOut.bed = held ? MINE_BED_ALERT_DUCK : 1;
      duckOut.grind = held ? MINE_GRIND_ALERT_DUCK : 1;
      duckOut.heldBy = held ? held.key : null;
      return duckOut;
    },
    heldBy(nowMs) { const h = liveHold(Number(nowMs) || 0); return h ? h.key : null; },
    reset() { hold = null; for (const k of Object.keys(lastAt)) delete lastAt[k]; },
  };
}

// Heat thresholds for the derived critical/vent edges (drill.js clamps drillTemp to 0..100 and
// latches `overheated` at 100).
export const MINE_HEAT_CRITICAL = 78;
export const MINE_HEAT_RELIEF = 46;

/** Value -> pitch for the ore tick: richer units read higher. Pure so the test can pin it. */
export function mineOreTickRate(qty, commodityId) {
  const q = Math.max(1, Math.trunc(Number(qty) || 1));
  const id = String(commodityId || '');
  let tier = 0;
  if (id.includes('gem_') || id.includes('exotic')) tier = 3;
  else if (id.includes('einsteinium') || id.includes('platinium') || id.includes('goldium')) tier = 2;
  else if (id.includes('silverium') || id.includes('copper') || id.includes('bronzium')) tier = 1;
  return clamp(1 + tier * 0.16 + Math.min(6, q - 1) * 0.045, 0.85, 1.9);
}

const CERES_JOB_ACTION_RECEIPT_EVENT = 'traffic:jobActionReceipt';
const CERES_JOB_ACTION_RECEIPT_SCHEMA = 'spaceface.trafficJobActionReceipt.v1';
const CERES_JOB_ACTION_SECTOR_ID = 'sector_ceres_belt';
const CERES_WORK_AUDIO_PROFILES = Object.freeze({
  ceres_refinery_hauler: Object.freeze({ jobKind: 'hauler', action: 'unload', recipeId: 'sfx_mining_cargo_settle', gain: 0.6, rates: Object.freeze([0.94, 1, 1.06]), preferTarget: true }),
  ceres_seam_miner: Object.freeze({ jobKind: 'miner', action: 'work', recipeId: 'sfx_mining_drill_contact', gain: 0.58, rates: Object.freeze([0.92, 1, 1.08]), preferTarget: true }),
  ceres_seam_surveyor: Object.freeze({ jobKind: 'surveyor', action: 'work', recipeId: 'sfx_mining_scan_return', gain: 0.46, rates: Object.freeze([0.96, 1, 1.04]), preferTarget: false }),
  ceres_ambush_loaded_hauler: Object.freeze({ jobKind: 'hauler', action: 'unload', recipeId: 'sfx_mining_cargo_settle', gain: 0.52, rates: Object.freeze([0.94, 1, 1.06]), preferTarget: false }),
  ceres_cathedral_salvor: Object.freeze({ jobKind: 'salvor', action: 'work', recipeId: 'sfx_mining_drill_break', gain: 0.54, rates: Object.freeze([0.9, 0.98, 1.06]), preferTarget: true }),
});

export function resolveCeresWorkAudioCue(receipt, state) {
  if (!receipt || typeof receipt !== 'object' || Array.isArray(receipt)) return null;
  if (receipt.schema !== CERES_JOB_ACTION_RECEIPT_SCHEMA
    || receipt.sectorId !== CERES_JOB_ACTION_SECTOR_ID) return null;
  if (typeof receipt.actorSlotId !== 'string'
    || !Object.hasOwn(CERES_WORK_AUDIO_PROFILES, receipt.actorSlotId)) return null;
  const profile = CERES_WORK_AUDIO_PROFILES[receipt.actorSlotId];
  if (receipt.jobKind !== profile.jobKind || receipt.action !== profile.action) return null;
  const entities = state && state.entities;
  if (!entities || typeof entities.get !== 'function') return null;
  const actor = entities.get(receipt.actorId);
  const actorPos = actor && actor.pos;
  if (!actor || actor.alive === false || !actorPos
    || !Number.isFinite(actorPos.x) || !Number.isFinite(actorPos.z)
    || !actor.data || actor.data.activityActorSlotId !== receipt.actorSlotId) return null;
  let position = actorPos;
  if (profile.preferTarget && receipt.targetId != null) {
    const target = entities.get(receipt.targetId);
    const targetPos = target && target.pos;
    if (target && target.alive !== false && targetPos
      && Number.isFinite(targetPos.x) && Number.isFinite(targetPos.z)) {
      position = targetPos;
    }
  }
  const sequence = Number.isSafeInteger(receipt.sequence) ? receipt.sequence : 0;
  const index = ((sequence % profile.rates.length) + profile.rates.length) % profile.rates.length;
  return {
    recipeId: profile.recipeId,
    position: { x: position.x, z: position.z },
    gain: profile.gain,
    rate: profile.rates[index],
  };
}

// The time-effects request is shared by worker and fallback hosts.
export function updatePaceAudio(state, rt) {
  const active = state.mode === 'flight' && readTimeEffectScale(state, 'runtime:pace-assist') < 1;
  if (active === !!rt._paceAssistActive) return 0;
  rt._paceAssistActive = active;
  return active ? 1 : -1;
}

export function syncPaceAudio(state, rt, muted = false) {
  const transition = updatePaceAudio(state, rt);
  if (transition) applyBulletTimeAudioTreatment(rt, !!rt._bulletTimeAudioActive, muted);
  return transition;
}

export const audio = {
  name: 'audio',

  init(ctx) {
    if (this.rt && !this.rt._destroyed) this.destroy();
    this.state = ctx.state;
    this.bus = ctx.bus;
    this.helpers = ctx.helpers;

    // Runtime container (transient, never serialized — ARCHITECTURE §3.14).
    const rt = this.state.audioRuntime = this.state.audioRuntime || {};
    // Everything one run owns starts from the same record a session boundary assigns. The bag can
    // be reused across a re-init, so work captured by the previous runtime is retired too.
    bumpAudioSessionGeneration(rt);
    Object.assign(rt, createAudioSession());
    this._minimalActionLastTick = null;
    rt.ctx = null;
    rt.masterGain = null; rt.limiter = null; rt.sfxBus = null; rt.musicBus = null; rt.alarmBus = null;
    rt.voices = [];               // active one-shot voices (cap = the preset's one-shot pool)
    rt.loopVoices = [];           // active sustained voices (the preset's separate loop pool)
    rt._dyingVoices = [];         // stolen voices fading out (10 ms); disposed at stopAt
    rt._pendingVoices = [];       // future-start cues built now, claiming a slot when they start
    rt.loops = {};                // keyed sustained voices: beam/mining/per-owner weapon beams
    // PCM bake cache + thin-shell pool: baked AudioBuffers survive an init/context swap
    // (buffers are context-portable), but node shells belong to one AudioContext.
    if (rt._bakeCache) {
      rt._bakeBytes = 0;
      for (const [id, e] of rt._bakeCache) {
        if (!e || !e.buffer) rt._bakeCache.delete(id);
        else rt._bakeBytes += e.bytes || 0;
      }
    } else {
      rt._bakeCache = new Map();
      rt._bakeBytes = 0;
    }
    rt._bakeQueue = [];
    rt._bakeInflight = 0;
    rt._bakeDisabled = false;
    rt._shellPool = new Map();
    rt.stems = { A: null, B: null, C: null, D: null, E: null };
    rt.stemGains = { A: null, B: null, C: null, D: null, E: null };
    rt._caches = {};              // noise buffer + distortion curves
    // A re-init replaces the sample runtime wholesale; dispose the old one first so in-flight
    // fetch/decode work from the previous generation cannot populate a dead store.
    if (rt._samples && typeof rt._samples.dispose === 'function') rt._samples.dispose();
    if (rt._barkPcmCache) rt._barkPcmCache.clear();
    if (rt._threatEar) rt._threatEar.destroy();
    rt._threatEar = null;
    rt._samples = createSampleRuntime(); // PQ-158.00 sample library (promise-driven, never per-frame)
    rt._nextVoiceId = 1;
    rt._musicStarted = false;
    rt._pitRound = null;
    rt._paused = false;           // set by sim:pause, cleared by sim:resume (gate sim-driven audio)
    rt._listenerPose = { x: 0, z: 0, rot: 0 };
    rt._lifecycleSuspended = false;
    rt._lifecycleReason = null;
    rt._resumeAfterLifecycle = false;
    rt._lifecycleSuspendPromise = null;
    rt._resumePromise = null;
    rt._contextEverRan = false;
    rt._contextStateChangeHandler = null;
    rt._pickupHoldFull = pickupHoldIsFull(this.state.player && this.state.player.cargo);
    rt._docked = false;           // station-interior latch (set by dock:docked; reconciled at boundaries)
    rt._dockStationId = null;
    // Wall-clock cue offsets (dock/respawn/vent chimes, hum teardown) ride _defer() so a session
    // boundary or destroy() can cancel a delay that would otherwise fire into the wrong run.
    rt._timers = new Set();       // outstanding _defer() timeout ids
    rt._timerGen = (rt._timerGen || 0) + 1; // bumped at every boundary — stale deferrals no-op
    rt._destroyed = false;        // hard stop for late deferrals; set by destroy(), cleared by init
    rt._drillGrindMix = { active: false, gain: 0, rate: 1, filterHz: 560 };
    // --- the mine's voice (PQ-130.08) — desired state survives an AudioContext resume ---
    rt._mineIntent = resolveMineAudioIntent({ screenStack: null, paused: false, muted: true });
    rt._mineIntentInput = null;   // reusable input record for the per-frame intent recompute
    rt._mineGrindOpts = null;     // reusable opts record for the per-frame grind mix
    rt._wantMineBed = false;      // room tone + settling creaks while screen `drill` is up
    rt._mineBus = null; rt._mineBedGain = null; rt._mineGrindGain = null; rt._mineCueGain = null;
    rt._mineBed = null;           // { nodes, gain, sources, creakAt, rngState }
    rt._mineGrind = null;         // { layers: { matrix, basalt, locked }, nodes, ... }
    rt._mineGrindMix = { active: false, layer: null, weights: { matrix: 0, basalt: 0, locked: 0 }, gain: 0, rate: 1, filterHz: 700 };
    rt._mineArbiter = createMineVoiceArbiter();
    rt._mineHeatCritical = false; // latched so the whine/relief fire once per transition
    rt._mineMachineState = Object.create(null); // machineId -> last starved-ness (once per transition)
    rt._mineVoices = [];          // synthesized mine one-shots awaiting GC
    rt._musicThreatScratch = [];
    rt._musicWorkScratch = [];
    // SF-297 committed-threat ledger: the last observed hostile commitment to the player, so the
    // committed-clear release fires only after a poll actually saw a commitment (fresh loads,
    // quiet sectors, and sector changes never exhale).
    rt._musicCommitScratch = [];
    // First-hour identity + mix hierarchy (cosmetic audio only — never mutates gameplay).
    rt._priorityBus = createCuePriorityBus();
    rt._priorityEngineProbe = { role: 'engineLoop', loop: true };
    rt._priorityWeaponProbe = { role: 'weaponLoop', loop: true };
    rt._priorityDuckEngine = 1;
    rt._priorityDuckWeapon = 1;
    rt._environmentClass = 'void';
    // Hull occlusion stub: one shared lowpass per physical bus; `_syncEnvironmentMix` owns the
    // cutoff. Voices route through it only when positional AND the listener is interior.
    rt._occlusionFilters = null;
    rt._occlusionCutHz = 19000;
    // The pressure bed stays attached to the combat bus throughout flight.
    rt._pressureNoise = null; rt._pressureFilter = null; rt._pressureGain = null;
    rt._pressureSub = null; rt._pressureSubGain = null;
    // Bus-meter surface: applied fader targets (per _applySettings) + per-bus feed estimates,
    // sampled into a preallocated ring at PRESSURE_MIX.ledgerS.
    rt._musicFeed = 0;
    rt._busLevels = null;
    rt._busFeed = { engine: 0, ambient: 0, combat: 0, ui: 0, comms: 0, music: 0, sfx: 0 };
    rt._mixLedger = { cap: PRESSURE_MIX.ledgerCap, head: 0, n: 0, nextAt: 0, entries: null };
    rt.sidechainDuck = 1;
    rt._busGainCache = null;      // last settings-derived bus gain written per bus
    rt._bedTargetCache = null;    // last brake/tether bed target written per param
    rt._bulletTimeAudioActive = false;
    rt._bulletTimePitch = 1;
    rt._bulletTimeMusicMult = 1;
    rt._bulletTimeFilters = [];
    // --- psychoacoustic drama layer (graph side; its latches are session state) ---
    rt._breachCutHz = HULL_BREACH_MIX.openHz; // last low-pass target written (skip rewrites)
    rt._breachFilters = [];        // per-bus low-pass nodes, built with the graph
    rt._breachBed = null;          // {noise, noiseGain, sub, subGain} conduction bed
    sectorBeds.destroySectorBeds(rt);
    this.rt = rt;
    // Fixed per picture preset: the pool table is read once here (and again on an explicit
    // preset change), never re-sized under load.
    this._resolveVoicePool();

    // Registry recreation may reuse the page bus. Own anonymous cue subscriptions
    // alongside the device and gesture listeners, including those in the cue binders.
    const offs = rt._cueUnsubs = [];
    const bus = Object.create(this.bus);
    bus.on = (event, fn, options) => {
      const off = ctx.bus.on(event, fn, options);
      offs.push(typeof off === 'function' ? off : () => ctx.bus.off?.(event, fn));
      return off;
    };
    rt._commissionCueDispose = bindCommissionCues(this, this.bus);
    rt._detachStartupAudio = bindStartupAudio(this);
    bus.on('scan:shipRevealed', (p) => this._noteAnomalyCandidate(p));
    bus.on('scan:wreckRevealed', (p) => this._noteAnomalyCandidate(p));

    // --- lazy AudioContext on first user gesture (autoplay policy) ---
    this._bindGestureUnlock();
    // Row 301: a headset plugged in or a speaker going away is not a gesture and not a settings change.
    this._bindOutputDeviceFollow();

    // --- event subscriptions (ARCHITECTURE §4.4 names + payloads) ---
    bus.on('combat:fire', (p) => this._onFire(p), { committedPresentation: true });
    bus.on('ai:senseTransition', (p) => this._onSenseTransition(p), { committedPresentation: true });
    bus.on('combat:beamStop', (p) => {
      if (p?.ownerStillFiring === true) return;
      const beams = this.state.render?.combatBeams;
      if (p && p.beamBurst != null && beams?.active && beams.tick >= p.tick
          && beams.beams.some((beam) => beam.ownerId === p.ownerId && beam.ownerGeneration === p.ownerGeneration
            && beam.beamBurst !== p.beamBurst)) return;
      this._stopBeam(p?.ownerId, p?.ownerGeneration);
    }, { committedPresentation: true });
    const committedImpact = (fn) => (p) => {
      if (p?.reliableGameplayFact === true) return;
      fn(p);
    };
    bus.on('projectile:hit', committedImpact((p) => this._onHit(p, false)), { committedPresentation: true });
    // A hostile round crossed the player's near-miss tube without hitting — physics already
    // dedupes per projectile; audio owns the supersonic crack that makes "inches" felt.
    bus.on('projectile:nearMiss', (p) => this._onNearMissAudio(p));
    // The servo kills the shot at range — the snap belongs at the missile's point, not on the
    // owner hull. One authored chaff crack per confirmed receipt; a receipt without a finite
    // point fabricates nothing.
    bus.on('pds:intercept', (p) => {
      const pos = p && p.pos;
      if (!pos || !Number.isFinite(pos.x) || !Number.isFinite(pos.z)) return;
      const flak = p.weaponId && recipeForWeapon(p.weaponId) === 'sfx_wpn_flak';
      this.play(flak ? 'sfx_wpn_flak' : 'sfx_cm_chaff', {
        position: { x: pos.x, z: pos.z }, gain: 0.45, playerOwned: p.shipId === this.state.playerId,
      });
    });
    bus.on('combat:damage', committedImpact((p) => {
      if (p && (p.isPlayer || p.targetId === this.state.playerId) && (p.damageType === 'emp' || p.emp)) {
        this._playDisruptionBlip();
      }
      this._onDamage(p);
    }), { committedPresentation: true });
    // Contact sound rides the physics authority's receipt: `physics:impact` is the single
    // emit per contact on every backend (the legacy `collision` twin was retired — its
    // fields were a strict subset of the pooled payload's, and the pair+tick dedupe window
    // already collapsed the double-emit into one voice).
    bus.on('physics:impact', (p) => this._onCollision(p), { presentation: true });
    // FLOOR-GRAVITY-1: a body crashing onto an arena floor sounds as steel on the deck plate.
    bus.on('physics:floorLanding', (p) => this._onFloorLanding(p), { presentation: true });
    // Optic lattice contacts: weapons settles bolt-vs-prism and publishes the response here.
    // Each response kind owns one cue, and a ring can light a whole lattice neighborhood in a
    // single tick — the handlers collapse the burst through the shared `_heardRecipes` window,
    // the same per-tick admission the visual-event lane runs on simultaneous cues.
    bus.on('optic:contact', (p) => this._onOpticContact(p));
    bus.on('optic:rekindled', (p) => this._onOpticRekindled(p));
    bus.on('shieldDown', (p) => {
      // Shield break: a sharp energy crackle at the target's position.
      const pos = p && p.pos;
      const target = p && p.combatantId ? this.state.entities.get(p.combatantId) : null;
      const isPlayer = !!(
        (p && p.combatantId === this.state.playerId) ||
        (target && target.isPlayer)
      );
      const position = pos || (target ? { x: target.pos.x, z: target.pos.z } : null);
      if (isPlayer) {
        this._releaseMixVoice('_shieldRestoreVoice');
        this.rt._shieldRestored = false;
      }
      const signature = FIRST_HOUR_AUDIO_SIGNATURES.shieldBreak;
      this._applyPriorityCue({ id: 'shield.collapse', importance: signature.priority, playerRelevance: isPlayer ? 1 : 0.4 });
      // A shield collapse sounds like a shield collapse whoever owns it — the crystalline
      // signature is the register the ear learns, so it plays under every break. The
      // player's own failure stacks the personal layer on top: distinct electrical pop +
      // audible alarm cue. The alarm reserves the ear (INF-048): the world mix bows for
      // its phrase so the terse failure reads through combat, then returns on the duck
      // envelope.
      this.play(signature.recipeId, isPlayer
        ? { position: this._playerPos(), gain: 0.64, critical: true, noDistanceCull: true }
        : { position, gain: 0.64, critical: true });
      if (isPlayer) {
        // fh2-mix-self-hit-layer-read: the collapse claims the self-hit slot — a damage tick
        // in the same breath stays silent under it (a tick is not a break, and must not mask one).
        const selfBook = this.rt._layerVoiceBook || (this.rt._layerVoiceBook = Object.create(null));
        noteSelfHitVoice(selfBook, this.state.playerId, this._wallClockMs());
        // The personal layer is the bare discharge: the pop recipe already carries
        // sfx_shield_break_crack, which the universal signature above just played —
        // one collapse, one crack.
        this.play('sfx_shield_blowout_discharge', {
          position: this._playerPos(), gain: 0.9, critical: true, noDistanceCull: true,
        });
        this.play('sfx_shield_blowout_alarm', { gain: 0.8, critical: true, duck: true });
        this._playDisruptionBlip();
      }
    });
    bus.on('shieldRestored', (p) => {
      // Shield back online after depletion: soft rising shimmer. NPC restores stay positional at
      // low gain — play() culls anything past world-hearing range.
      const pos = p && p.pos;
      const target = p && p.combatantId ? this.state.entities.get(p.combatantId) : null;
      const isPlayer = !!(
        (p && p.combatantId === this.state.playerId) ||
        (target && target.isPlayer)
      );
      const position = pos || (target ? { x: target.pos.x, z: target.pos.z } : null);
      if (isPlayer && this.rt._shieldRestored) return;
      const voice = this.play('sfx_shield_restore', {
        position, gain: isPlayer ? 0.8 : 0.4, isPlayer, primary: isPlayer, captionOwned: isPlayer,
      });
      if (isPlayer) {
        this.rt._shieldRestored = true;
        this.rt._shieldRestoreVoice = voice;
        // Dip engines and guns. Recovery must never squelch a new danger cue.
        if (voice) this.rt._priorityBus?.applyCue({ id: 'shield.restore', importance: 0.82, playerRelevance: 1 }, this._wallClockMs());
        this._emitPresentationCaption('Shield restored.', { channel: 'cue' });
      }
    });
    bus.on('entity:destroyed', (p) => this._onDestroyed(p), { presentation: true });
    // X4 boss read: a boss body's spawn/end is the music's own event, not a per-frame scan.
    // A capital boss or an arena boss (bossDressing) enters the boss stem; its death releases it.
    // The marks are the canonical boss flags the elite-intent vocabulary already reads
    // (`data/enemies.js` isEliteCombatant): isBoss / encounterBoss / missionBoss, plus the arena
    // dressing and the capital-boss mission tag. Aces, nemeses and rare specialists deliberately
    // stay out — they are elite, not a boss piece.
    const noteBossSpawn = (p) => {
      const e = p && p.entity;
      if (!isBossBody(e)) return;
      const rt = this.rt;
      rt._bossIds = rt._bossIds instanceof Set ? rt._bossIds : new Set();
      rt._bossIds.add(e.id);
      rt._bossActive = true;
      this._markMusicDirty();
    };
    const noteBossEnd = (p) => {
      const rt = this.rt;
      if (!rt || !(rt._bossIds instanceof Set) || p == null || p.id == null) return;
      if (rt._bossIds.delete(p.id)) {
        rt._bossActive = rt._bossIds.size > 0;
        this._markMusicDirty();
      }
    };
    bus.on('entity:spawned', noteBossSpawn, { presentation: true });
    bus.on('entity:killed', committedImpact(noteBossEnd), { committedPresentation: true });
    bus.on('entity:destroyed', noteBossEnd, { presentation: true });
    // A capital fight ends by its own event, not always by the boss body's death packet.
    bus.on('capitalBoss:actChanged', (act) => this._onChampionAct(act));
    bus.on('capitalBoss:ended', (p) => {
      const rt = this.rt;
      if (rt && rt._championFight === p?.fightId) this._releaseMixVoice('_championVoice');
      if (!rt || !(rt._bossIds instanceof Set)) return;
      rt._bossIds.clear();
      rt._bossActive = false;
      this._markMusicDirty();
    }, { presentation: true });
    bus.on('player:death', (p) => this._onPlayerDeath(p));
    bus.on('player:respawn', (p) => this._onPlayerRespawn(p));
    bus.on('mining:start', (p) => this._onMiningStart(p));
    bus.on('mining:stop', (p) => this._onMiningStop(p));
    bus.on('mining:tick', (p) => this._onMiningTick(p));
    bus.on('asteroid:destroyed', (p) => this.play('sfx_asteroid_depleted', { position: p && p.pos, gain: 0.7 }));
    // The body splitting alive is a different voice from the body ending: the brittle split at
    // the split's position, one per parent per tick (a break spawns several chunks at once),
    // graded a touch louder the more pieces the parent came apart into.
    bus.on('asteroid:chunked', (p) => {
      if (!p || p.parentId == null) return;
      const book = this.rt._chunkVoiceBook || (this.rt._chunkVoiceBook = Object.create(null));
      const tick = this.state && Number.isFinite(this.state.tick) ? this.state.tick : 0;
      const key = String(p.parentId);
      if (book[key] === tick) return;
      book[key] = tick;
      const count = Math.max(1, Math.floor(Number(p.count) || 1));
      this.play('sfx_mining_fracture_break', {
        position: p.pos, gain: Math.min(0.7, 0.35 + count * 0.06),
      });
    });
    bus.on('cloak:faded', () => this.play(combatVerbRecipe('cloak:faded'), { gain: 0.32 }));
    bus.on('cloak:dropped', () => this.play(combatVerbRecipe('cloak:dropped'), { gain: 0.45 }));
    // cloak:burned already toasts the player. The fade is that burn, pitched
    // down, and only for the player's own cloak — a scan that lights an NPC
    // must not chorus. Admission keeps one pulse from machine-gunning it.
    // Burn does not also play cloak:dropped; dropping the cloak is a different act.
    bus.on('cloak:burned', (p) => {
      const playerId = this.state && this.state.playerId;
      if (!p || playerId == null || p.entityId !== playerId) return;
      playAdmittedEarCue(
        this,
        cloakBurnCue(p),
        this.state && Number.isFinite(this.state.tick) ? this.state.tick : 0,
      );
    });
    // distress:call had emitters and zero listeners. The comms log only opens when the
    // player is inside the radius; the sting is the wanted-alert, not a menu click, once.
    bus.on('distress:call', (p) => playAdmittedEarCue(
      this,
      distressCallForRun(p, { swarm: isSwarmGlass(this.state) }),
      this.state && Number.isFinite(this.state.tick) ? this.state.tick : 0,
    ));
    // mines:detonated had no listener. The blast is the ear; hull damage stays
    // the hit the damage packet already plays.
    bus.on('mines:detonated', (p) => playAdmittedEarCue(
      this,
      mineDetonationCue(p),
      this.state && Number.isFinite(this.state.tick) ? this.state.tick : 0,
    ));
    // weapons:mineArmed had a picture and no sound. The arming click is the
    // mine's own recipe, quieter than the blast that comes later.
    const playMineArmedCue = (p) => {
      const mine = p?.mineId != null ? this.state?.entities?.get?.(p.mineId) : null;
      playAdmittedEarCue(this, mineArmedCue(p ? { ...p, pos: p.pos || mine?.pos } : p),
        Number.isFinite(this.state?.tick) ? this.state.tick : 0);
    };
    // Canonical and player-action receipts share the existing per-mine admission key.
    bus.on('mines:armed', playMineArmedCue);
    bus.on('weapons:mineArmed', playMineArmedCue);
    // combat:warded had no listener. The hull hit on the same tick is the damage
    // voice; this is the catch — a shield hit, not the collapse pop, and one
    // per escort so a beam cannot machine-gun it.
    bus.on('combat:warded', (p) => playAdmittedEarCue(
      this,
      wardedShotCue(p),
      this.state && Number.isFinite(this.state.tick) ? this.state.tick : 0,
    ));
    // danger:miningNoise fired on the threshold crossing and nothing played it.
    // One darker alert, ducked, so the beam does not bury "they can hear you".
    bus.on('danger:miningNoise', (p) => playAdmittedEarCue(
      this,
      miningNoiseDangerCue(p),
      this.state && Number.isFinite(this.state.tick) ? this.state.tick : 0,
    ));
    // barkDirector:silence had zero listeners. One breath per silence window —
    // a second kill inside it does not restart the drop.
    bus.on('barkDirector:silence', (p) => {
      const rt = this.rt;
      if (!rt || !p) return;
      const now = Number(this.state && this.state.simTime) || 0;
      const book = rt._aftermathHush || (rt._aftermathHush = {});
      if (!admitAftermathHush(book, p.until, now)) return;
      this._triggerHush({ kind: 'aftermath' });
    });
    // scan:wreckInvestigated named the loss and nobody said it. One comms line
    // per loss id, so a second read replaces the sentence instead of stacking it.
    bus.on('scan:wreckInvestigated', (p) => {
      const line = wreckMemorialLine(p);
      if (line) this.bus.emit('voice:say', line);
    });
    bus.on('massline:releaseCancelled', () => this.play(combatVerbRecipe('massline:releaseCancelled'), { gain: 0.28 }));
    bus.on('weapons:momentumSinkPlanted', () => this.play(combatVerbRecipe('weapons:momentumSinkPlanted'), { gain: 0.4 }));
    bus.on('weapons:momentumSinkReleased', () => this.play(combatVerbRecipe('weapons:momentumSinkReleased'), { gain: 0.35 }));
    // Ceres living-work stamps already carry the calving on lamp/text channels; audio joins for
    // the rock's two own beats only (groan before the split, the split itself). The receipt has no
    // position — the bound actor is resolved read-only from the live cast, and play() culls
    // anything past world-hearing range, so a pocket the player left stays silent.
    bus.on('traffic:ceresCausalChain', (p) => this._onCeresCausalChain(p));
    bus.on(CERES_JOB_ACTION_RECEIPT_EVENT, (p) => this._onCeresWorkAction(p));
    bus.on('pickup:collected', (p) => this._onPickupCollected(p));
    bus.on('cargo:changed', () => this._onPickupHoldChanged());
    bus.on('cargo:full', (p) => this._onPickupHoldChanged(p));
    bus.on('loot:overflowConverted', (p) => this._onOverflowConverted(p));
    bus.on('loot:magnetCaptured', (p) => this._onMagnetCaptured(p));
    // Stunt chain voices (CV-EAR slice 3): player links pluck up a pentatonic ladder, the
    // bank lands a rising interval. Bridges stay silent — the near-miss bark already speaks.
    bus.on('stunt:trickDetected', (p) => this._onStuntTrickDetected(p));
    bus.on('stunt:styleBanked', (p) => this._onStuntStyleBanked(p));
    // SWARM-06 — the run's kill chain is the music's third hand. swarmChain.js owns the count;
    // the audio side only keeps the latest figure so the next theme resolve can lift the stems
    // and the next kill confirm can climb the pitch. A break or any run boundary floors it.
    bus.on('swarm:chain', (p) => {
      if (!this.rt || !Number.isFinite(p?.chain)) return;
      const start = !this.rt._swarmChain && p.chain > 0;
      this.rt._swarmChain = p.chain;
      if (start && this.rt._pitRound) this._syncPitScore();
    });
    bus.on('swarm:chainBroken', () => {
      const rt = this.rt;
      if (rt._pitRound && rt._swarmChain && rt.stems.C) {
        rt._pitRound.lastChainBar = rt.stems.C.nextPitBar() - 1;
      }
      rt._swarmChain = 0;
    });
    bus.on('run:pilotOffered', ({ cards } = {}) => {
      if (!Array.isArray(cards) || !cards.length) return;
      this.play(cards.some(swarmLegendaryByOfferId) ? 'sfx_rare_card' : 'sfx_hand_deal',
        { gain: 0.7, primary: true, critical: true, priorityClass: 'hero' });
    });
    bus.on('swarm:teachRetired', () => this.play('sfx_card_retire', { gain: 0.22 }));
    bus.on('run:started', (run) => {
      const rt = this.rt;
      this._resetPitCues();
      rt._swarmChain = 0;
      rt._pitRank = swarmRankTotal(this.state.run);
      rt._pitPhase = run?.kind === 'survival' && run.ruleset === SWARM_RULESET ? 'round' : null;
      rt._pitRound = null;
      this._syncPitScore();
    });
    bus.on('run:primitiveRanked', ({ total } = {}) => {
      this.rt._pitRank = total;
      this._syncPitScore();
    });
    bus.on('swarm:roundSlam', ({ boss } = {}) => {
      const rt = this.rt;
      rt._pendingClear = null;
      // Arena entry can replace the audio session after run:started on Continue.
      // Once ranked, the event total stays ahead of the worker's run mirror.
      if (!rt._pitPhase && !rt._pitRank) rt._pitRank = swarmRankTotal(this.state.run);
      rt._pitPhase = boss ? 'boss' : 'round';
      rt._pitRound = boss ? null : {
        peakAlive: 0, fillBar: Infinity, lastChainBar: rt._pitRound?.lastChainBar ?? -Infinity,
      };
      this._syncPitScore();
    });
    bus.on('swarm:roundClear', () => {
      const round = this.rt._pitRound;
      if (!round || round.cleared) return;
      round.cleared = true;
      this._syncPitScore();
    });
    bus.on('swarm:bossIntro', () => {
      this.rt._pitRound = null;
      this.rt._pitPhase = 'boss';
      this._syncPitScore();
    });
    bus.on('swarm:bossDown', () => {
      const rt = this.rt;
      this._releaseMixVoice('_championVoice');
      if (rt._pitLost || rt._pitPhase === 'run_over') return;
      rt._pitPhase = 'round';
      // The boss horn comes from feelVerbCues, outside the normal stinger gate.
      // Remember its actual tail and leave a breath before opening the hand.
      const now = this._voiceNowS();
      rt._bossClearAt = now + 0.85;
      this._syncPitScore();
    });
    bus.on('run:ended', ({ outcome } = {}) => {
      if (outcome === 'defeat' || outcome === 'aborted') this._resetPitCues(true);
      this.rt._swarmChain = 0;
      this.rt._pitRound = null;
      if (this.rt._pitPhase) this.rt._pitPhase = 'run_over';
      this._syncPitScore();
    });
    // Salvage plate unlock: hydraulic release hiss + the freed panel's clunk. The spark shower is
    // vfx-owned (salvage:cutComplete subscription there); this is its sound.
    bus.on('salvage:cutComplete', (p) => {
      const ent = p && p.payloadId != null && this.state && this.state.entities
        ? this.state.entities.get(p.payloadId) : null;
      this.play('sfx_salvage_plate', { position: ent && ent.pos ? ent.pos : (p && p.pos), gain: 0.85 });
    });
    bus.on('credits:changed', (p) => {
      for (const id of incomeVoices('credits:changed', p)) this.play(id, { gain: 0.72 });
    });
    bus.on('economy:tradeCompleted', (p) => {
      for (const id of incomeVoices('economy:tradeCompleted', p)) this.play(id, { gain: 0.6 });
    });
    // ECON-03 — a refused trade answers in the station's voice: one comms line naming the
    // reason, captioned by the voice pipeline. Deliberately not ui_deny — the menu blip is
    // the wrong register for a counter that declines you.
    bus.on('economy:tradeFailed', (p) => this._onTradeFailed(p || {}));
    bus.on('mines:capReached', (p) => this._onMineCapReached(p));
    // Cargo jettison (HUD cargo panel "JETTISON" → cargo.js dump): previously TOTAL silence for an
    // audible world act — pods shoved out an airlock. FB-073: this handler is the single jettison
    // voice on every route; the event has no position, so play() resolves the player ship locally
    // and the dump reads at the hull.
    bus.on('cargo:jettisoned', (p) => this._onCargoJettisoned(p));
    // FB-142 — the planet verbs' voices: intake, deposit, refusal, the stage ring, the burn.
    bus.on('planet:collector', (p) => this._onPlanetVerb('planet:collector', p));
    bus.on('planet:harvest', (p) => this._onPlanetVerb('planet:harvest', p));
    bus.on('planet:harvestDenied', (p) => this._onPlanetVerb('planet:harvestDenied', p));
    bus.on('planet:plungeStage', (p) => this._onPlanetVerb('planet:plungeStage', p));
    bus.on('planet:recoveryBurn', (p) => this._onPlanetVerb('planet:recoveryBurn', p));
    // SEED-SE-02: the four contract outcomes caption themselves on the live bus events.
    // Each handler plays its stinger captionOwned and speaks one handler-named caption, so
    // the named line wins over any generic recipe caption. The comms outcome line still
    // carries its text and stinger; _onCue drops a comms stinger that lands inside the
    // window right after this handler's own voice (see _missionVoiceStamps there).
    bus.on('mission:accepted', () => {
      this.play('sfx_mission_accept', { gain: 0.7, captionOwned: true });
      this._emitNamedCaption(missionMomentCaption('mission:accepted'));
    });
    bus.on('mission:completed', () => {
      this._duckMusic(undefined, { source: 'mission' });
      const voice = this.play('sfx_mission_complete', { gain: 0.8, captionOwned: true });
      if (voice) this._stampMissionVoice('sfx_mission_complete');
      this._emitNamedCaption(missionMomentCaption('mission:completed'));
    });
    bus.on('mission:failed', () => {
      const voice = this._onCue({ id: 'deny', captionOwned: true });
      if (voice) this._stampMissionVoice(voice.recipeId || 'deny');
      this._emitNamedCaption(missionMomentCaption('mission:failed'), { assertive: true, channel: 'refusal' });
    });
    bus.on('mission:expired', () => {
      const voice = this._onCue({ id: 'deny', captionOwned: true });
      if (voice) this._stampMissionVoice(voice.recipeId || 'deny');
      this._emitNamedCaption(missionMomentCaption('mission:expired'), { assertive: true, channel: 'refusal' });
    });
    // INST-27: a bastion's raid warning uses the wanted-alert voice quietly.
    // One play per event. It does not duck the bed — urgency without a menu beep.
    bus.on('claim:raidWarning', (p) => this._onClaimRaidWarning(p));
    bus.on('service:queued', () => {
      this._onServiceBerthCue('queued');
      this._emitNamedCaption(serviceMomentCaption('service:queued'));
    });
    bus.on('service:started', () => this._onServiceBerthCue('started'));
    bus.on('service:aborted', () => this._onServiceBerthCue('aborted'));
    bus.on('service:completed', (p) => this._onServiceCompleted(p));
    bus.on('service:decanted', (p) => this._onServiceDecanted(p));
    for (const eventName of Object.keys(UNIQUE_LOOT_CUES)) {
      bus.on(eventName, () => this._onUniqueLootCue(eventName));
    }
    bus.on('buildIdentity:revealed', (p) => this._onBuildIdentityRevealed(p));
    bus.on('discovery:plateUnlocked', (p) => this._onDiscoveryUnlocked(p));
    bus.on('uniqueWreck:bearingFixed', (p) => this._onUniqueWreckBearingFixed(p));
    bus.on('poi:discovered', (p) => this._onPoiDiscovered(p));
    bus.on('dock:docked', (p) => this._onDocked(p));
    bus.on('combat:shove', (p) => {
      const id = combatVerbRecipe('shove');
      if (id) this.play(id, { position: p && p.pos, gain: 0.8 });
    });
    bus.on('dock:undocked', () => this._onUndocked());
    // Existing encounter/doctrine seams drive presentation pressure only; audio never writes AI.
    bus.on('ai:telegraph', (p) => this._onDoctrineTelegraphAudio(p), { committedPresentation: true });
    bus.on('ai:doctrinePhase', (p) => this._onCutoffScreenAudio(p), { committedPresentation: true });
    bus.on('encounter:telegraph', (p) => this._onEncounterTelegraphAudio(p));
    bus.on('encounter:resolved', (p) => this._onEncounterResolvedAudio(p));
    // Jump/cruise one-shots are owned by the normalized presentation lane below. Do not subscribe
    // to their raw events here: doing so stacks a direct voice with the semantic journey voice.
    // INST-17 arms a flag only. The arrival chord plays sfx_jump_arrive once underneath;
    // the raw jump:arrive row stays SILENT.
    bus.on('jump:start', () => { if (this.rt) this.rt._jumpArrivalWhoosh = true; });
    bus.on('jump:chargeAbort', () => { if (this.rt) this.rt._jumpArrivalWhoosh = false; });
    // SHIFT-13: jump:chargeStart is the live spool-start event (world.js emits it once per
    // actual spool). One caption per spool, at the start only — charge ticks never caption.
    bus.on('jump:chargeStart', () => {
      this._emitNamedCaption(JUMP_SPOOL_CAPTION_TEXT);
    });
    // Mining rewards and seam reads are normalized by presentation. The beam loop remains here,
    // but raw one-shot subscriptions would double the semantic reward floor.
    bus.on('weapons:vent', (p) => {
      // A spooling railgun that vents never releases: sag its charge flat (see _sagRailgunSpool).
      if (p && p.phase === 'start') this._sagRailgunSpool(p);
    });
    bus.on('charge:detonated', (p) => {
      const hits = p && Array.isArray(p.hits) ? p.hits.length : 0;
      this.play('sfx.chargeDetonate', {
        position: p && p.pos,
        gain: clamp(0.55 + hits * 0.08, 0.55, 1),
      });
      // A charge that lands on several hulls is a massive event — let the world hold its breath
      // under it so the detonation reads as colossal instead of merely loud.
      if (hits >= 4) this._triggerHush({ kind: 'structure', pos: p && p.pos });
    });
    // Low-fuel alarm: fuel:empty fired with no sound (no warning before you're stranded). A short
    // alert cue surfaces the emergency. (The continuous low-health alarm is a separate poller.)
    bus.on('fuel:empty', () => this._onFuelEmpty());
    // WANTED heat escalation: heat:changed drove VFX/telemetry but was silent — the player could
    // become hunted with no sound. The authoritative packet keys the whole family (see handler).
    bus.on('heat:changed', (p) => this._onHeatChanged(p));
    // Tech research + ship purchase: the two biggest credit sinks get their own voices (they had
    // been reusing the mission-complete jingle). The ship buy ducks the bed briefly so the low
    // hull swell reads over whatever was playing.
    bus.on('tech:researched', (p) => {
      this.play('sfx_tech_researched', { gain: 0.6, captionOwned: true });
      this._emitNamedCaption(payoffCaptionForRun(this.state, 'tech:researched', p));
    });
    bus.on('ship:purchased', (p) => {
      this._duckMusic(undefined, { source: 'purchase' });
      this.play('sfx_ship_purchased', { gain: 0.7, captionOwned: true });
      this._emitNamedCaption(payoffCaption('ship:purchased', p));
    });
    // Achievements and career promotions: previously silent or text-only. An unlocked deed gets
    // the fanfare (and ducks the bed, like a mission resolve); a rank-up gets the warm chord.
    // DEMO-ADV-2: while the opening's throw lesson is asking for the throw, the deed it earns is
    // held and played once the throw lands (see _holdForOpeningThrow) — the picture and the sound
    // still arrive, but not over the sentence that asked for them.
    bus.on('achievement:unlocked', (p) => {
      // A lifetime deed unlocked during a Swarm round is recorded but not spoken over the fight
      // (DEMO-SWARM-UX-2: 'Six Figures' at Scrap 0 on the first frame).
      if (p && p.announce === false) return;
      const play = () => {
        this._duckMusic(undefined, { source: 'rank' });
        this.play('sfx_achievement_fanfare', { gain: 0.75, captionOwned: true });
        this._emitNamedCaption(payoffCaption('achievement:unlocked', p));
      };
      if (this._holdForOpeningThrow(play)) return;
      play();
    });
    bus.on('career:ladder:completed', (p) => {
      this.play('sfx_promotion_chord', { gain: 0.7, captionOwned: true });
      this._emitNamedCaption(payoffCaption('career:ladder:completed', p));
    });
    // A faction naming you a new rank (or taking one back) — the comms log and news already say it.
    bus.on('faction:repChanged', (p) => this._onFactionRepChanged(p));
    // Feature 16 — the ka-ching. Settled sales ring the register; buys stay a quiet confirm.
    // A profitable lot rings a shade brighter so the good deal is audible, not just green.
    bus.on('economy:tradeCompleted', (p) => {
      const voice = sellRegisterVoice(p);
      if (!voice) return;
      this.play(voice.id, { gain: voice.gain, rate: voice.rate, captionOwned: true });
      this._emitNamedCaption(saleCaption(p));
    });
    const onSectorEnter = (p) => {
      this._replaceSession('sector:enter');
      this._applyThemeMatrix(p && p.sectorId);
      this._markMusicDirty();
    };
    bus.on('sector:enter', onSectorEnter);
    // A Swarm arena is its own sector identity. It emits swarm:arenaEntered instead of
    // sector:enter, so the theme matrix and encounter memory must reset on it too.
    bus.on('swarm:arenaEntered', onSectorEnter);
    // CX-181 §6 — the gatehouse door reveal is audible: a two-note klaxon while its lamps spin
    // up, the heavy 0.9 s grind under the leaves, a seat-thud when they land. The sim emits one
    // `foundry:gate` receipt per phase with the door's world point; the cue sits there.
    bus.on('foundry:gate', (p) => this._onFoundryGate(p));
    // LOOK-6 — the presses are heard: a hydraulic hiss on the warning, a clang and thump on the
    // drop. The sim emits one `audio:foundryPress` edge per phase per press (foundryGate.js).
    bus.on('audio:foundryPress', (p) => this._onFoundryPress(p));
    // fh2-feel-environment-environment-verb-sounds: a machine kill is never silent. The press,
    // crusher and furnace throat publish combat:crushed with the crushing toy's id; the billet's
    // footprint verdict (crane job) will publish the same receipt with a billet toy id.
    bus.on('combat:crushed', (p) => this._onMachineCrushed(p));
    // The bridge crane (fh2-feel-environment-foundry-bridge-crane) warns 2 s before the drop and
    // publishes the drop itself; the siren and the landing thud sit on those two receipts.
    bus.on('foundry:craneWarning', (p) => this._onCraneWarning(p));
    bus.on('foundry:craneDrop', (p) => this._onCraneDrop(p));
    // fh2-x-foundry-works: the trolley's run down the rail, and a billet the crane melts down.
    bus.on('foundry:craneLoad', (p) => this._onCraneLoad(p));
    bus.on('foundry:billetReclaimed', (p) => this._onBilletReclaimed(p));
    bus.on('ship:boostStart', (p) => {
      // Boost activation: a dedicated breathy whoosh, distinct from explosions.
      // Player-only (NPCs spam this).
      if (p && p.shipId === this.state.playerId) this.play('sfx_boost_whoosh', { gain: 0.35 });
    });
    bus.on('ship:boostStop', (p) => {
      // Boost release (fh2-refvid-03 §6): the boost sample slowed well under unity is a short
      // falling turbine — boost-off is heard the instant it happens. Player-only, like start.
      if (p && p.shipId === this.state.playerId) this.play('sfx_boost_whoosh', { gain: 0.28, rate: 0.62 });
    });
    // Route handoff commits the autopilot brake once per leg approach (routeFollower).
    bus.on('nav:routeBrake', (p) => this._onRouteBrake(p));
    bus.on('ship:dash', (p) => {
      // Dash: layered whoosh+thump (juice recipe), player-only. A swing-drive dash is the
      // same recipe slowed, so the pendulum press is audible without a second verb owner.
      if (p && p.shipId === this.state.playerId) {
        this.play('sfx.shipDash', p.swung
          ? { gain: 0.85, rate: 0.78, playerOwned: true }
          : { gain: 0.7, playerOwned: true });
      }
    });
    // Sustained cruise is still the engine-hum 'cruise' tier (65 Hz fifth). Presentation owns
    // finite charge/lock accents so a second continuous oscillator can never leak into the pool.
    bus.on('cruise:engaged', () => {
      if (this.rt) this.rt._wantCruise = true;
      this._syncCruiseLoop();
    });
    bus.on('cruise:dropped', () => {
      if (this.rt) this.rt._wantCruise = false;
      this._stopCruiseLoop();
    });
    bus.on('cruise:snared', () => {
      if (this.rt) this.rt._wantCruise = false;
      this._stopCruiseLoop();
      this._applyPriorityCue({ id: 'cruise.snared', importance: 0.88, playerRelevance: 1 });
      this.play('sfx.cruiseSnared', { gain: 0.75, critical: true });
    });
    // Scanner one-shots are presentation-owned so pulse, return and classification form one family.
    // One-voice comms squelch (never overlaps; queue by gate).
    bus.on('comms:popup', (p) => {
      if (!p?.logOnly && !castPortraitFor(p)) this._onCommsPopup(p);
    });
    // Live priority duck from presentation importance (Destiny hierarchy).
    bus.on('presentation:cue', (p) => {
      if (p && isPriorityCue(p)) this._applyPriorityCue(p);
    });
    bus.on('toast', (p) => {
      if (p && (p.silent === true || p.audio === false || p.audioOwnedByVerb === true)) return;
      this._onCue((p && (p.kind === 'error' ? 'error' : 'click')));
    });
    bus.on('alert', (p) => {
      if (!alertCueOwnsAudio(p)) return;
      this._onCue({
        id: 'alert',
        importance: (p && (p.sev === 'danger' || p.sev === 'warn')) ? 0.9 : 0.75,
        duck: !!(p && (p.sev === 'danger' || p.sev === 'warn')),
      });
    });
    bus.on('audio:cue', (p) => this._onCue(p));
    // Seam-split cue routing: spawnFracturePieces emits hull:fractured, then the fracture
    // cue, then (medium+) wreck:split. Stamp the class here so _onCue can leave the sub
    // to the split receipt's class-graded layer and voice only the noise on that path.
    bus.on('hull:fractured', (p) => {
      if (this.rt) {
        this.rt._seamFractureCue = {
          tick: this.state && Number.isFinite(this.state.tick) ? this.state.tick : null,
          hullClass: p && p.hullClass,
        };
      }
    });
    // HAZARD-TOW-1: the Arc Coil's low loop rides the mode edge from the sim
    // (src/systems/hazardTotems.js). The coil id keys the voice, so two coils never share one.
    bus.on('hazard:totemHum', (p) => {
      if (!p || p.coilId == null) return;
      this.setSustainedLoop(`hazard_totem_${p.coilId}`, p.on === true ? {
        recipeId: p.recipeId || 'sfx_hazard_coil_hum',
        position: p.position || null,
        gain: p.gain,
        trackId: p.coilId,
        busName: 'ambient',
      } : null);
    });
    // The Arc Coil's strike cracks once per discharge (the receipt carries every bolt; the
    // sound is one voice, capped by the discharge itself — a charged ring of six bolts is one
    // crack, not six).
    bus.on('hazard:arcDischarge', (p) => this._onCoilStrike(p));
    rt._trailerScoreDispose = bindTrailerScore(this);
    rt._ironKrakenAudioDispose = bindIronKrakenAudio(this);
    bus.on('tether:reel', (p) => this._onMasslineInstrument('reel', p));
    bus.on('tether:releaseRated', (p) => {
      // A drop already closed the reel and strain voices on tether:broken.
      if (!p?.slackDrop) this._onMasslineInstrument('release', p);
    });
    bus.on('tether:broken', (p) => {
      // A snapped / cut / lost line ends any reel bout by failure: the seat click stands down.
      this._clearReelSeatBout();
      this._releaseLineVoices();
      const reason = String((p && p.reason) || '').toLowerCase();
      // A chosen cut stamps the release window so a later releaseRated does not snap.
      // Presentation's quiet set (sector changes, accepted handoff, flight exit) is the
      // same silence: those are the line being left behind, not a cable that failed.
      // 'cut' and 'release' stay quiet here even though presentation still names a generic
      // break for them — they are the player's let-go, and the stamp depends on them.
      const deliberate = reason === 'tether_cut' || reason === 'cut' || reason === 'release';
      if (deliberate && this.rt) this.rt._masslinePlayerCutTick = Number(this.state && this.state.tick);
      if (deliberate || !tetherBreakCueForReason(reason)) return;
      this._onMasslineInstrument('break', p);
    });
    bus.on('tether:attached', (p) => {
      if (this.rt._masslinePlayerCutTick === this.state.tick) return;
      this._onMasslineInstrument('attach', p);
    });
    bus.on('tether:strain', (p) => {
      // The strain receipt is the live cadence that proves the line survived the reel;
      // the seat click rides it, after the whine has fallen silent (no polling).
      this._maybeReelCompleteClick();
      const tether = this.state && this.state.player && this.state.player.tether;
      const load = Number(tether && tether.load);
      const phase = tether && tether.phase;
      if (phase !== 'loaded' && phase !== 'overload' && !(load >= 0.55)) return;
      this._onMasslineInstrument('strain', p);
    });
    bus.on('tether:nearBreak', (p) => this._onMasslineInstrument('strain', p));
    // telekinesis:cast is voiced by feelVerbCues (one mass-pitched cast plus catch pings).
    // Rope one-shots with no instrument owner use the verb table.
    // Yield and seam reward stay off this route: presentation already plays them.
    bus.on('tether:latched', (p) => {
      const id = combatVerbRecipe('tether:latched');
      if (!id) return;
      // The attachment service emits tether:attached first on this same tick, and the
      // instrument's layered signature (sfx.tetherLatch) already contains the lock recipe
      // as a layer — a second play stacks the latch's own transient on itself. A bare
      // tether:latched with no same-tick attach still earns the verb voice.
      const spokeTick = this.rt && this.rt._masslineAttachSpokeTick;
      const nowTick = Number(this.state && this.state.tick);
      if (Number.isFinite(nowTick) && (spokeTick === nowTick || this.rt._masslinePlayerCutTick === nowTick)) return;
      this.play(id, { gain: 0.65 });
    });
    bus.on('tether:broke', (p) => {
      this._clearReelSeatBout();
      const id = combatVerbRecipe('tether:broke');
      if (!id) return;
      // tether:broken is the line-death authority: its instrument snap already carries this
      // crack as a layer, and its quiet law is this receipt's silence too — an accepted
      // handoff, a chosen cut, or the line left behind (dock, flight exit, sector) is not a
      // failure crack. A bare tether:broke whose break never snapped still earns the voice.
      const reason = String((p && p.reason) || '').toLowerCase();
      const deliberate = reason === 'tether_cut' || reason === 'cut' || reason === 'release';
      if (deliberate || (reason && !tetherBreakCueForReason(reason))) return;
      // Reconcile can surface a break a tick or two after the attachment authority spoke —
      // the same lag the cut stamp covers on the release side.
      const nowTick = Number(this.state && this.state.tick);
      const spokeTick = this.rt && this.rt._masslineBreakSpokeTick;
      if (Number.isFinite(nowTick) && Number.isFinite(spokeTick)
          && nowTick - spokeTick >= 0 && nowTick - spokeTick <= 4) return;
      this.play(id, { gain: 0.8 });
    });
    bus.on('tether:cut', (p) => {
      this._clearReelSeatBout();
      const id = combatVerbRecipe('tether:cut', p);
      if (!id) return;
      if (p?.slackDrop) return this.play(id, { gain: 0.24, captionOwned: true });
      const twang = resolveLineReleaseTwang(p || {});
      this.play(id, { gain: twang.gain, rate: twang.rate });
    });
    bus.on('tether:snagged', (p) => {
      const id = combatVerbRecipe('tether:snagged');
      if (!id) return;
      const position = p && Number.isFinite(p.x) && Number.isFinite(p.z) ? { x: p.x, z: p.z } : null;
      this.play(id, { position, gain: 0.7 });
    });
    // One twang per tether:rebound. Strain (nearBreak / loaded phase) stays on the instrument.
    bus.on('tether:rebound', (p) => {
      const id = combatVerbRecipe('tether:rebound');
      if (!id) return;
      const position = p && Number.isFinite(p.x) && Number.isFinite(p.z) ? { x: p.x, z: p.z } : null;
      this.play(id, { position, gain: 0.7 });
    });
    // FB-010 — the transverse snare and the mass seed have voices: authored synth recipes on the
    // events the deployables already emit, replacing the seed's generic menu-register blips
    // (confirm/lock_acquired/alert) with the family the verb deserves. Silence is authored too:
    // snareDeployed (the arm tick + telegraph own the deploy moment), snareEnded (the line going
    // slack is the absence), massSeed:collapsed (the drop already spoke; the despawn 0.45 s later
    // is bookkeeping) and massSeed:cleared (cleanup) stay quiet by design.
    bus.on('massline:snareArmed', () => {
      this.play('sfx_snare_arm_tick', { gain: 0.5, captionOwned: true });
      this._captionFieldLife('massline:snareArmed');
    });
    bus.on('massline:snareCut', () => {
      this.play('sfx_snare_cut', { gain: 0.7, captionOwned: true });
      this._captionFieldLife('massline:snareCut');
    });
    bus.on('massSeed:deployed', (p) => {
      this.play('sfx_massseed_deploy', { gain: 0.55, position: seedPosition(this.state, p && p.spawnPos), captionOwned: true });
      this._captionFieldLife('massSeed:deployed');
    });
    bus.on('massSeed:locking', (p) => {
      this.play('sfx_massseed_lock_rise', { gain: 0.4, position: seedPosition(this.state, p && p.pos), captionOwned: true });
      this._captionFieldLife('massSeed:locking');
    });
    bus.on('massSeed:locked', (p) => {
      this.play('sfx_massseed_lock_chord', { gain: 0.55, position: seedPosition(this.state, p && p.pos), captionOwned: true });
      this._captionFieldLife('massSeed:locked');
    });
    bus.on('massSeed:warning', (p) => {
      this.play('sfx_massseed_warning', { gain: 0.6, position: seedPosition(this.state, null, p && p.seedId), captionOwned: true });
      this._captionFieldLife('massSeed:warning');
    });
    bus.on('massSeed:collapsing', (p) => {
      this.play('sfx_massseed_collapse', { gain: 0.75, position: seedPosition(this.state, null, p && p.seedId), captionOwned: true });
      this._captionFieldLife('massSeed:collapsing');
    });
    // The player's rope snapped off the seed: the ordinary tether cut voice, not a new one.
    bus.on('massSeed:tetherCut', () => {
      const id = combatVerbRecipe('tether:cut');
      if (id) this.play(id, { gain: 0.6 });
    });
    // WF-13 pocket beat: the living-world chain receipts are the one staged "someone's day"
    // emitter that stayed silent. A beat STARTING within earshot gets one wake voice, positioned
    // on its primary hull. Phase ticks and cycle bookkeeping stay silent — one wake per beat.
    bus.on(CERES_CAUSAL_CHAIN_EVENT, (p) => this._onPocketChainBeat(p));
    bus.on('barkDirector:voice', (p) => this._onBarkVoice(p));
    // The arbiter is the floor authority: an arbiter-bound bark (payload.voiceId) holds its
    // resolved voice until the line actually surfaces, so a queued bark never plays early and a
    // dropped one never plays at all. Receipts without a voiceId (mechanic, direct emits) play
    // at once, exactly as before.
    bus.on('voice:surface', (p) => this._onVoiceSurfaceForBarks(p));
    // The first-hour instructor speaks every tutorial line through the same radio treatment the
    // barks get — key click, one distinct register, squelch tail — on a single mic, so a beat
    // that emits two lines in one tick is heard in order. Text surfaces keep their own contracts;
    // this is the audible delivery, including for lines whose visual floor is suppressed.
    bus.on('tutorial:say', (p) => this._onInstructorVoice(p));
    // The route's proof moments (first attach, the swing payoff, the momentum kill, the wanted
    // beat, its resolution) get the authored moment stinger — the payoff is heard, not just read.
    bus.on('firsthour:milestone', () => {
      this._onCue({ id: 'moment.stinger', importance: 0.9, duck: true });
    });
    // The curtain-raiser opens the first hour audibly: one low swell under the mood line.
    bus.on('ui:firstRunSplash:active', () => {
      this.play('sfx_firsthour_coldopen', { gain: 0.7, critical: true });
    });
    bus.on('fields:anchorRegistered', (p) => this._onAnchorSnare(p));
    bus.on('fields:deployed', (p) => {
      // INST-24: every field power carries its own deploy voice through the primary
      // cue table, independent of accessibility settings.
      // (_playAccessibilityCue('well') legacy audit anchor)
      const kind = p && p.kind;
      if (!kind) return;
      const settings = this.state && this.state.settings;
      const cap = fieldDeployCaption(kind, settings);
      const recipeId = fieldDeployRecipe(kind);
      if (recipeId) {
        this.play(recipeId, {
          gain: 0.55,
          captionOwned: !!(cap && cap.text),
          position: p && p.center,
        });
      }
      if (cap && cap.text) {
        this._emitPresentationCaption(cap.text, {
          channel: 'cue',
          kind: cap.kind,
          position: p && p.center,
        });
      }
    });
    bus.on(VISUAL_EVENT_BUS, (p) => this._onVisualEventAudio(p));
    bus.on('bulletTime:start', () => this._setBulletTimeAudio(true));
    bus.on('bulletTime:end', () => this._setBulletTimeAudio(false));
    bus.on('band:bed', (intent = {}) => {
      sectorBeds.tuneRadioBed(rt, intent);
    });
    bus.on('settings:changed', (p) => {
      // A picture preset is a deliberate boot-scale choice, not load adaptivity: re-read the
      // fixed pool table only when the player actually selects a different preset.
      if (p && p.section === 'video' && p.key === 'qualityPreset') {
        this._resolveVoicePool();
        return;
      }
      if (!p || p.section === 'audio' || p.section == null) {
        if (!this._isMuted() && !rt.ctx) {
          this._ensureContext();
          return;
        }
        if (rt.ctx?.state === 'running' && !rt._elemToken && !rt._resumePromise) {
          this._prepareElementaryVoices();
        }
        // Mute ends what is mid-flight, so unmuting a second later does not replay its tail.
        if (this._isMuted()) releaseOneShotVoices(rt, this._voiceHooks());
        // Settings last: it cancels the bullet-time music ramp, so a paused game stays silent.
        this._setBulletTimeAudio(!!rt._bulletTimeAudioActive);
        this._applySettings();
      }
    });

    // Pause respect (V2 §17 anti-pattern: "audio playing behind the pause menu"). When the sim
    // freezes (pause menu, save-load swap, main menu), duck music + continuous flight beds, stop
    // alarm scheduling, and skip threat/music recomputation. On resume restore music and re-seed
    // alarms. UI cues still play so menus feel responsive — but AudioContext unlock itself must
    // not emit a free "boop" just because the player clicked New Game.
    bus.on('sim:pause', () => this._onPause(true));
    bus.on('sim:resume', () => this._onPause(false));
    // Screen pushes do not pause the sim again, so the title's stem would otherwise keep playing
    // behind Settings or the Swarm setup. One screen-top change re-runs the same pause decision.
    bus.on('ui:screenTop', () => {
      if (!this.rt || !this.rt.ctx) return;
      this._onPause(!!this.rt._paused);
    });

    // ---- the mine's voice (PQ-130.08, law §5/§8) ----
    // Every row of the law's §5 table, wired to the sim event that actually fires. All of these
    // are gated on the mine owning the ear (`_mineOwnsEar()`), so nothing leaks into flight.
    bus.on('drill:yield', (p) => this._onMineCue('oreTick', p, {
      rate: mineOreTickRate(p && p.qty, p && p.commodityId),
    }));
    bus.on('drill:spark', (p) => { if (p && p.bite) this._onMineCue('boreBite', p); });
    bus.on('drill:break', (p) => this._onMineCue('rockBreak', p));
    bus.on('drill:gasHit', (p) => this._onMineCue('gasBreach', p));
    bus.on('drill:cargoFull', (p) => this._onMineCue('hopperFull', p));
    bus.on('drill:rockDepleted', (p) => this._onMineCue('rockDepleted', p));
    bus.on('drill:chargePlanted', (p) => this._onMineCue('chargeSet', p));
    bus.on('drill:chargeBlast', (p) => this._onMineCue('chargeBlast', p));
    bus.on('drill:chargeTick', (p) => this._onMineCue('chargeTick', p));
    bus.on('drill:rockCreak', (p) => this._onMineCue('rockCreak', p));
    bus.on('drill:caveIn', (p) => this._onMineCue('caveIn', p));
    bus.on('drill:gasVent', (p) => this._onMineCue('ventRelief', p));
    bus.on('drill:fill', (p) => this._onMineCue('machinePlaced', p));
    bus.on('drill:scanPulse', (p) => this._onMineCue('assayPing', p));
    bus.on('drill:warn', (p) => {
      const key = MINE_EVENT_CUE_MAP[`drill:warn/${(p && p.reason) || ''}`];
      if (key) this._onMineCue(key, p);
    });
    bus.on('drill:start', () => { this._resetMineRuntime(); });
    bus.on('drill:end', () => { this._resetMineRuntime(); });
    bus.on('site:machineInstalled', (p) => this._onMineCue('machinePlaced', p));
    bus.on('site:courierLaunched', (p) => this._onMineCue('courierLaunch', p));
    // GAP (documented in the .08 report): no sim owner emits a per-machine status transition.
    // asteroidSites.js keeps `status.state` in a private `_rt` Map and publishes it only through
    // `projection()`. The contract below is wired and tested; the emit belongs to `.10`'s owner.
    bus.on('site:machineStatus', (p) => {
      if (!p || !p.machineId) return;
      const starved = p.state === 'no-power' || p.state === 'no-geology'
        || p.state === 'no-network' || p.state === 'starved';
      const prev = rt._mineMachineState[p.machineId];
      rt._mineMachineState[p.machineId] = starved;
      if (starved && prev !== true) this._onMineCue('machineStarved', p); // once per transition
      this._syncMachineWork(p);
    });
    bus.on('ecology:relayPulse', (p) => playRelayPulse(this, p));

    // UI namespaced cue events (DOM UI may emit these directly).
    // ui:confirm is the only ui:* semantic event with a producer (src/ui/input.js);
    // every other UI sound arrives as an audio:cue with a concrete id.
    bus.on('ui:confirm', () => this._onCue('confirm'));

    // Rebuild graph on load (transient runtime is wiped on load). The save restore clears the
    // dock flags itself without a dock:undocked emit, so the docked latch and desired loops
    // must be reconciled from the restored state or the station hum follows the player into
    // open space for the rest of the session.
    bus.on('save:loaded', () => {
      this._replaceSession('save:loaded');
      // A save restored mid-boss has no spawn event to replay: seed the latch from the live
      // entities once, so the boss stem follows the fight across the load.
      this._seedBossLatchFromState();
      this._applySettings();
      this._markMusicDirty();
    });
    // These fire while the previous session's (possibly docked, possibly cruising) state is still
    // live, so `_replaceSession` forces both latches open rather than reading them back from it.
    // game:newGame is the older alias of game:new; replaceAudioSession collapses the pair.
    for (const event of RUN_BOUNDARIES) bus.on(event, () => this._replaceSession(event));
    bus.on('game:started', () => { /* context already (or soon) created on gesture */ });
    bindMinimalActionAudio(this, bus);
    bindBombAudio(this, bus);
    bindFieldAudio(this, bus);
    installCombatVerbCueDispatch(this, bus);
    installWorldFeelSeams(this, bus);
    // The simulation emits the contact. Only the presentation realm has
    // the unlocked context, listener and the current pool of combat voices.
    bus.on('emergent:audio', cue => {
      if (typeof cue?.id !== 'string' || !cue.id.startsWith('sfx_emergent_')
        || !AUDIO_RECIPE_BY_ID[cue.id]) return;
      const position = Number.isFinite(cue.x) && Number.isFinite(cue.z) ? { x: cue.x, z: cue.z } : null;
      this.play(cue.id, { position, pan: cue.pan, gain: cue.gain ?? 0.8 });
    });
  },

  // Commit the listener before the worker releases this picture's impacts.
  // Skips and refused draws retain it even if the worker mirror moves ahead.
  captureListener() {
    const rt = this.rt;
    if (!rt || rt._destroyed) return;
    const state = this.state;
    const pose = state.render?.frameRecord?.presented?.(state.playerId, rt._listenerPose);
    rt._listenerId = pose ? state.playerId : null;
    rt._listenerSector = state.world?.currentSectorId;
    rt._listenerEnter = state.world?.enterSerial;
  },

  update(dt, nowMs) {
    const rt = this.rt;
    if (!rt || rt._destroyed) return;
    if (rt._lifecycleSuspended || rt.ctx?.state !== 'running' || rt._resumePromise || rt._resumeAfterLifecycle) return;
    this._frame(dt, nowMs / 1000);
  },

  destroy() {
    this._dropInstructorQueue();
    const rt = this.rt;
    if (!rt || rt._destroyed) return;
    rt._lifecycleSuspended = true;
    // Hard-stop generation: queued _defer() cues die here and nothing defers into a dead runtime.
    rt._destroyed = true;
    rt._detachStartupAudio?.();
    rt._detachStartupAudio = null;
    for (const off of rt._cueUnsubs || []) off();
    rt._cueUnsubs = null;
    this._clearDeferred();
    this._stopMusicSchedulers();
    this._unbindContextState();
    this._unbindGestureUnlock();
    rt._trailerScoreDispose?.();
    rt._ironKrakenAudioDispose?.();
    rt._ironKrakenAudioDispose = null;
    rt._commissionCueDispose?.();
    rt._commissionCueDispose = null;
    this._unbindOutputDeviceFollow();
    this._retireElementaryMount();
    rt._threatEar?.destroy();
    rt._threatEar = null;
    this._teardownMine();
    sectorBeds.destroySectorBeds(rt);
    if (rt._environmentMix && typeof rt._environmentMix.destroy === 'function') rt._environmentMix.destroy();
    rt._environmentMix = null;
    // Decoded buffers + in-flight fetch/decode work must not survive the runtime — dispose()
    // drops the resident store and makes late decode completions no-op on the dead generation.
    if (rt._samples && typeof rt._samples.dispose === 'function') rt._samples.dispose();
    rt._samples = null;
    if (rt.ctx && rt.ctx.state !== 'closed' && typeof rt.ctx.close === 'function') {
      try {
        const closing = rt.ctx.close();
        if (closing && typeof closing.catch === 'function') closing.catch(() => {});
      } catch (_) {}
    }
  },

  _bindOutputDeviceFollow() {
    this._unbindOutputDeviceFollow();
    const rt = this.rt;
    if (!rt) return;
    rt._unbindOutputDeviceFollow = bindOutputDeviceFollow({ onChange: () => this._onOutputDeviceChange() });
  },

  _unbindOutputDeviceFollow() {
    const rt = this.rt;
    if (rt && typeof rt._unbindOutputDeviceFollow === 'function') rt._unbindOutputDeviceFollow();
    if (rt) rt._unbindOutputDeviceFollow = null;
  },

  /**
   * AUDIO-DEVICE-FOLLOW (board row 301). An output-device change must carry the mix to the new device
   * without a silent launch (an unlocked-never context stays locked until a gesture) and without doubled
   * loops (the context is resumed, never rebuilt: the music schedulers that paused when the
   * context stopped are restarted by the one resume owner). When the context can retarget, the same
   * graph is pointed at the OS default output with setSinkId('') — a running context does not stay
   * on a headset that just left.
   */
  _onOutputDeviceChange() {
    const rt = this.rt;
    const ctx = rt && rt.ctx;
    if (!rt || !ctx || rt._destroyed || ctx.state === 'closed') return 'none';
    // A mounted worklet follows this context. An unfinished mount belongs to the old sink.
    rt._elemToken = null;
    const everRan = rt._contextEverRan === true;
    const lifecycleSuspended = rt._lifecycleSuspended === true;
    const muted = this._isMuted();
    const sink = planSinkRebind({
      ctxState: ctx.state,
      lifecycleSuspended,
      everRan,
      muted,
      setSinkIdAvailable: typeof ctx.setSinkId === 'function',
    });
    if (sink === 'rebind-default') {
      // Same context, default sink. A removed headset then stops being the render target
      // even when the browser left the context running.
      try {
        const pending = ctx.setSinkId('');
        if (pending && typeof pending.catch === 'function') pending.catch(() => {});
      } catch (_) { /* a missing device must not take the frame loop down */ }
    }
    const action = planDeviceChange({
      ctxState: ctx.state,
      lifecycleSuspended,
      everRan,
      muted,
    });
    if (action === 'resume') {
      // The sink that stopped the context is gone: the resume is the lifecycle owner's own path.
      rt._resumeAfterLifecycle = true;
      this._resumeAudioContext(false);
    } else if (everRan && ctx.state === 'running' && !rt._resumePromise) {
      this._prepareElementaryVoices();
    }
    if (this.bus && typeof this.bus.emit === 'function') {
      this.bus.emit('audio:outputDeviceChanged', { action, sink, state: ctx.state });
    }
    return action;
  },

  _markMusicDirty() {
    if (this.rt) this.rt._musicDirty = true;
  },

  _markLoopPositionDirty() {
    if (this.rt) this.rt._loopPositionDirty = true;
  },

  _setBulletTimeAudio(active) {
    applyBulletTimeAudioTreatment(this.rt, active, this._isMuted());
  },

  // The room-echo tap leaves a voice before its bus, so it has to carry that bus's sliders itself.
  _roomSendScale(busName) {
    const a = this.state?.settings?.audio || {};
    return fader(a.sfx, SLIDER_NORMAL.sfx) * fader(a[busName], SLIDER_NORMAL[busName]);
  },

  // ---- context lifecycle ----
  suspendForLifecycle(reason = 'lifecycle') {
    const rt = this.rt;
    if (!rt || rt._destroyed || rt._lifecycleSuspended) return;
    rt._lifecycleSuspended = true;
    rt._lifecycleReason = reason;
    this._clearDeferred();
    this._pauseMusicSchedulers();
    this._suspendRunningContext();
  },

  resumeFromLifecycle(reason = 'lifecycle') {
    const rt = this.rt;
    if (!rt || rt._destroyed) return;
    // Only a real lifecycle return may retry a failed renderer on this context.
    if (rt._lifecycleSuspended) rt._elemFailed = false;
    rt._lifecycleSuspended = false;
    rt._lifecycleReason = reason;
    // A return to the foreground is a fresh attempt: it re-issues resume() past any resume still
    // parked from before the page hid (an iOS call or backgrounding leaves the context
    // 'interrupted'), but only for a context lifecycle itself suspended (_resumeAfterLifecycle).
    // An in-flight suspension owns the single wake-up on completion.
    if (rt._lifecycleSuspendPromise) return;
    this._resumeAudioContext(false, true);
  },

  // The context stopping rests both procedural owners: the engine and Line renderer, then the score.
  _pauseMusicSchedulers() {
    if (!this.rt) return;
    elementary.suspendElementaryVoices(this);
    score.pauseMusicSchedulers(this);
  },
  _resumeMusicSchedulers() { return score.resumeMusicSchedulers(this); },
  _applyStemTargets(w, timeConstant, quantizeBars) {
    return score.applyStemTargets(this, w, timeConstant, quantizeBars);
  },
  _idleQuietStems() { return score.idleQuietStems(this); },
  _stopMusicSchedulers() { return score.stopMusicSchedulers(this); },

  _bindContextState(ctx) {
    const rt = this.rt;
    if (!rt || !ctx || typeof ctx.addEventListener !== 'function') return;
    this._unbindContextState();
    const onStateChange = () => {
      if (this.rt !== rt || rt._destroyed || rt.ctx !== ctx) return;
      if (ctx.state === 'running') {
        rt._contextEverRan = true;
        if (rt._lifecycleSuspended) {
          rt._resumeAfterLifecycle = true;
          this._pauseMusicSchedulers();
          this._suspendRunningContext();
          return;
        }
        // Promise fulfillment owns the first post-resume transfer. A statechange can arrive before
        // device acquisition has actually settled, especially on interrupted mobile contexts.
        if (rt._resumePromise) return;
        this._audioContextRunning();
        return;
      }
      this._pauseMusicSchedulers();
    };
    rt._contextStateChangeHandler = onStateChange;
    ctx.addEventListener('statechange', onStateChange);
    if (ctx.state === 'running') rt._contextEverRan = true;
  },

  _unbindContextState() {
    const rt = this.rt;
    const ctx = rt && rt.ctx;
    const handler = rt && rt._contextStateChangeHandler;
    if (ctx && handler && typeof ctx.removeEventListener === 'function') {
      try { ctx.removeEventListener('statechange', handler); } catch (_) {}
    }
    if (rt) rt._contextStateChangeHandler = null;
  },

  _suspendRunningContext() {
    const rt = this.rt, ctx = rt && rt.ctx;
    if (!ctx || ctx.state === 'closed') return;
    if (ctx.state === 'running') rt._contextEverRan = true;
    if (rt._contextEverRan) rt._resumeAfterLifecycle = true;
    if (ctx.state !== 'running' || typeof ctx.suspend !== 'function') return;
    if (rt._lifecycleSuspendPromise) return;
    let result;
    try { result = ctx.suspend(); } catch (_) { return; }
    const pending = Promise.resolve(result).catch(() => {}).then(() => {
      if (this.rt !== rt || rt._destroyed || rt.ctx !== ctx || rt._lifecycleSuspendPromise !== pending) return;
      rt._lifecycleSuspendPromise = null;
      if (!rt._lifecycleSuspended && rt._resumeAfterLifecycle) this._resumeAudioContext(false, true);
    });
    rt._lifecycleSuspendPromise = pending;
  },

  // Both immediate gesture unlock and successful device acquisition arrive here.
  // Only the existing audio frame can turn up the flight voices.
  _audioContextRunning() {
    const rt = this.rt;
    rt._contextEverRan = true;
    rt._resumeAfterLifecycle = false;
    this._prepareElementaryVoices();
    this._resumeMusicSchedulers();
  },

  // `reissue` marks a fresh attempt: a user activation (gesture unlock) or a return to the
  // foreground. A pending resume normally owns the first post-resume transfer (see the statechange
  // handler), so ordinary callers share it. A fresh attempt never waits on it: WebKit (and Chrome
  // on a touch pointerdown) parks a resume() made outside a user activation, or during an iOS
  // interruption, until the context runs, so that promise may never settle and sharing it would
  // keep the game silent for the session. Not running: call resume() again (the spec makes repeat
  // calls harmless and the identity checks below ignore the superseded promise). Running with the
  // promise still pending: the transfer may be stale (a promise that never settled), so take it
  // here and ignore the superseded completion.
  _resumeAudioContext(allowAutoplayResume, reissue = false) {
    const rt = this.rt, ctx = rt && rt.ctx;
    if (!ctx || rt._destroyed || rt._lifecycleSuspended || ctx.state === 'closed') return null;
    const running = ctx.state === 'running';
    const resumable = ctx.state === 'suspended' || ctx.state === 'interrupted';
    const mayResume = resumable && (allowAutoplayResume || rt._resumeAfterLifecycle)
      && typeof ctx.resume === 'function';
    if (rt._resumePromise) {
      if (!reissue || !(running || mayResume)) return rt._resumePromise;
      rt._resumePromise = null;
    }
    if (running) {
      this._audioContextRunning();
      return null;
    }
    if (!mayResume) return null;

    // Install a guard before invoking resume(): some implementations expose `running` or dispatch
    // statechange synchronously while device acquisition is still pending.
    const placeholder = Promise.resolve();
    rt._resumePromise = placeholder;
    let result;
    try {
      result = ctx.resume();
    } catch (_) {
      if (rt._resumePromise === placeholder) rt._resumePromise = null;
      return null;
    }
    const pending = Promise.resolve(result)
      .then(() => {
        if (this.rt !== rt || rt._destroyed || rt.ctx !== ctx || rt._resumePromise !== pending) return;
        if (rt._lifecycleSuspended) {
          this._suspendRunningContext();
          return;
        }
        if (ctx.state === 'running') this._audioContextRunning();
      }, () => {
        // Preserve lifecycle-owned resume intent. A later gesture or context statechange can retry
        // without mistaking a failed device acquisition for a completed resume.
      })
      .finally(() => {
        if (rt._resumePromise === pending) rt._resumePromise = null;
      });
    rt._resumePromise = pending;
    return pending;
  },

  // ---- autoplay unlock ----
  // One window listener per AUDIO_UNLOCK_EVENTS type, bound once per init and removed on destroy.
  // The target is remembered so teardown removes from the window it bound to.
  _bindGestureUnlock() {
    this._unbindGestureUnlock();
    const target = typeof window !== 'undefined' ? window : null;
    if (!target || typeof target.addEventListener !== 'function') return;
    const handler = () => this._onUnlockGesture();
    this._gestureHandler = handler;
    this._gestureTarget = target;
    for (const type of AUDIO_UNLOCK_EVENTS) {
      target.addEventListener(type, handler, AUDIO_UNLOCK_LISTENER_OPTIONS);
    }
  },

  _unbindGestureUnlock() {
    const handler = this._gestureHandler;
    const target = this._gestureTarget;
    this._gestureHandler = null;
    this._gestureTarget = null;
    if (!handler || !target || typeof target.removeEventListener !== 'function') return;
    for (const type of AUDIO_UNLOCK_EVENTS) {
      try { target.removeEventListener(type, handler, { capture: true }); } catch (_) {}
    }
  },

  // Touch sticks can emit four activations per tap. Only a parked transfer or
  // an interrupted device needs another attempt once the context has started.
  _onUnlockGesture() {
    const rt = this.rt;
    if (!rt || rt._destroyed) return;
    const ctx = rt.ctx;
    if (ctx && ctx.state === 'running' && !rt._resumePromise && !rt._resumeAfterLifecycle) {
      if (rt._elemCtx !== ctx) this._prepareElementaryVoices();
      return;
    }
    if (this._isMuted()) return;
    this._ensureContext();
  },

  _ensureContext() {
    const rt = this.rt;
    if (!rt || rt._lifecycleSuspended || this._isMuted()) return null;
    if (rt.ctx) {
      if (!rt._contextStateChangeHandler) this._bindContextState(rt.ctx);
      this._resumeAudioContext(true, true);
      return rt.ctx;
    }
    const AC = (typeof window !== 'undefined') && (window.AudioContext || window.webkitAudioContext);
    if (!AC) return null;
    let ctx;
    try { ctx = new AC(); } catch (_) { return null; }
    rt.ctx = ctx;
    // The first gesture is the practical boot for audio: the saved picture preset is loaded by
    // then, so this is where the pool table becomes fixed for the session.
    this._resolveVoicePool();
    rt._shellPool = new Map(); // node shells belong to the context that minted them

    // master -> limiter -> destination
    // Start the graph silent: createGain() defaults to 1.0, and the first gesture often lands on
    // the main menu. Ramping down from full volume after oscillators start is the classic "boop".
    const master = ctx.createGain();
    master.gain.value = 0.0001;
    const limiter = ctx.createDynamicsCompressor();
    try {
      limiter.threshold.value = -6; limiter.knee.value = 6; limiter.ratio.value = 12;
      limiter.attack.value = 0.003; limiter.release.value = 0.25;
    } catch (_) {}
    const sfxBus = ctx.createGain();
    const musicBus = ctx.createGain();
    musicBus.gain.value = 0.0001;
    const engineBus = ctx.createGain();
    const ambientBus = ctx.createGain();
    const combatBus = ctx.createGain();
    const uiBus = ctx.createGain();
    const commsBus = ctx.createGain();
    // Slow-time treatment lives on pooled filters for physical buses only. UI/comms remain crisp.
    const engineSlowFilter = ctx.createBiquadFilter();
    const ambientSlowFilter = ctx.createBiquadFilter();
    const combatSlowFilter = ctx.createBiquadFilter();
    for (const filter of [engineSlowFilter, ambientSlowFilter, combatSlowFilter]) {
      filter.type = 'lowpass';
      filter.frequency.value = BULLET_TIME_AUDIO.openHz;
      filter.Q.value = 0.55;
      filter.connect(sfxBus);
    }
    // Hull-breach depressurization: one low-pass per world-facing bus (engine/ambient/combat
    // ahead of the slow-time stage, music straight into master). Wide open at boot — the
    // `_updateHullBreach` poller pulls the cutoffs down while the cabin is venting. UI/comms
    // bypass it on purpose: cockpit speakers and the radio live inside the pressure hull.
    const engineBreach = ctx.createBiquadFilter();
    const ambientBreach = ctx.createBiquadFilter();
    const combatBreach = ctx.createBiquadFilter();
    const musicBreach = ctx.createBiquadFilter();
    for (const filter of [engineBreach, ambientBreach, combatBreach, musicBreach]) {
      filter.type = 'lowpass';
      filter.frequency.value = HULL_BREACH_MIX.openHz;
      filter.Q.value = 0.5;
    }
    engineBreach.connect(engineSlowFilter);
    ambientBreach.connect(ambientSlowFilter);
    combatBreach.connect(combatSlowFilter);
    musicBreach.connect(master);
    rt._breachFilters = [engineBreach, ambientBreach, combatBreach, musicBreach];
    rt._breachCutHz = HULL_BREACH_MIX.openHz;
    rt._breachBed = null;
    engineBus.connect(engineBreach);
    ambientBus.connect(ambientBreach);
    combatBus.connect(combatBreach);
    // Occlusion stubs: positional voices on the physical buses route through one shared
    // lowpass per bus while the listener sits inside a pressurized space — the world outside
    // the hull muffles. Interior voices (non-positional, UI, comms) never touch these.
    rt._occlusionFilters = {};
    for (const [occlBusName, occlBus] of [['engine', engineBus], ['ambient', ambientBus], ['combat', combatBus]]) {
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = rt._occlusionCutHz;
      f.Q.value = 0.7;
      f.connect(occlBus);
      rt._occlusionFilters[occlBusName] = f;
    }
    uiBus.connect(sfxBus);
    commsBus.connect(sfxBus);
    const alarmBus = ctx.createGain();
    alarmBus.connect(sfxBus);
    sfxBus.connect(master);
    musicBus.connect(musicBreach);
    // PQ-158.05: one convolver per environment class, wet-tapped from the two mix buses.
    if (rt._environmentMix && typeof rt._environmentMix.destroy === 'function') rt._environmentMix.destroy();
    rt._environmentMix = createEnvironmentMixRuntime(ctx, master);
    try {
      sfxBus.connect(rt._environmentMix.send);
      musicBus.connect(rt._environmentMix.send);
    } catch (_) {}
    master.connect(limiter);
    limiter.connect(ctx.destination);
    rt.masterGain = master; rt.limiter = limiter; rt.sfxBus = sfxBus; rt.musicBus = musicBus;
    rt.engineBus = engineBus; rt.ambientBus = ambientBus; rt.combatBus = combatBus;
    rt.uiBus = uiBus; rt.commsBus = commsBus; rt.alarmBus = alarmBus;
    // The mine hangs off the AMBIENT bus on purpose: ambient is the one bus the pause path never
    // touches (see `_onPause` / `_silenceContinuousSources`), it already carries the sfx+ambient
    // sliders and the sidechain, and `getBusForRecipe` already routes every mining recipe there.
    // One `mineBus` fader lets the whole soundscape fade in on enter and out on retract (§9).
    const mineBus = ctx.createGain();
    mineBus.gain.value = 0.0001;
    const mineBedGain = ctx.createGain();
    const mineGrindGain = ctx.createGain();
    const mineCueGain = ctx.createGain();
    mineBedGain.gain.value = 0.0001;
    mineGrindGain.gain.value = 0.0001;
    mineCueGain.gain.value = 1;
    mineBedGain.connect(mineBus);
    mineGrindGain.connect(mineBus);
    mineCueGain.connect(mineBus);
    mineBus.connect(ambientBus);
    rt._mineBus = mineBus; rt._mineBedGain = mineBedGain;
    rt._mineGrindGain = mineGrindGain; rt._mineCueGain = mineCueGain;
    rt._mineBed = null; rt._mineGrind = null; rt._mineVoices = [];
    // Fresh graph: every cached "already written" target belongs to nodes that no longer exist.
    rt._busGainCache = null;
    rt._bedTargetCache = null;
    rt._bulletTimeFilters = [engineSlowFilter, ambientSlowFilter, combatSlowFilter];
    sectorBeds.mountSectorBeds(rt, createBandBedRuntime(ctx, ambientBus));

    getNoiseBuffer(ctx, rt._caches); // pre-build the shared noise buffer

    // PQ-158.00: the graph exists — warm the core sample tier. Fetch+decode are promise-driven
    // (decodeAudioData runs off the main thread); nothing here polls on a frame.
    if (rt._samples) {
      rt._samples.setContext(ctx);
      rt._samples.prefetchTier(0);
      // Action tier too — menu dwell is the warm window; the first combat cue otherwise
      // falls back to full-synth while its designed layer fetches. The LRU budget keeps
      // the whole library resident anyway, so this only moves the decode earlier.
      rt._samples.prefetchTier(1);
      // X4 #3: the five 16 s authored stems are tier 2 and are NOT force-acquired here. Each one
      // is fetched+decoded the first time its state is actually heard (`_setMusicState`), so a
      // menu dwell no longer pays ~10 MB of decoded music for a state the player has not reached.
    }

    this._applySettings();
    this._setBulletTimeAudio(!!rt._bulletTimeAudioActive);

    // Continuous flight layers belong in flight. Starting them on the first menu click hard-starts
    // oscillators into a live graph and produces a one-shot "boop" with no gameplay reason.
    // Build the music graph so pause/resume can own it, but re-apply pause silence afterward —
    // sim:pause may have fired before AudioContext existed (main menu at boot).
    if (!rt._paused) this._ensureContinuousSources();
    this._buildMusic();
    this._bindContextState(ctx);
    if (ctx.state !== 'running') this._pauseMusicSchedulers();
    if (rt._paused) this._onPause(true);
    this._resumeAudioContext(true);
    return ctx;
  },

  /** Auxiliary flight beds. Elementary owns the engine and the Line. */
  _ensureContinuousSources() {
    this._ensureBrakeHiss();
    this._ensurePressureBed();
  },

  /**
   * The pressure layer: a continuous threat-scaled growl riding the combat bus so escalation
   * is audible between shots. Built once with the other flight beds; parameter writes are
   * change-gated through `_bedTargetCache` like the tether hum.
   */
  _ensurePressureBed() {
    const rt = this.rt, ctx = rt && rt.ctx;
    if (!ctx || !rt.combatBus || rt._pressureGain) return;
    const noise = ctx.createBufferSource();
    noise.buffer = getNoiseBuffer(ctx, rt._caches);
    noise.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = PRESSURE_MIX.bedBaseHz;
    filter.Q.value = PRESSURE_MIX.bedQ;
    const gain = ctx.createGain();
    gain.gain.value = 0.0001;
    gain.gainValue = 0.0001;
    const sub = ctx.createOscillator();
    sub.type = 'sine';
    sub.frequency.value = PRESSURE_MIX.subHz;
    const subGain = ctx.createGain();
    subGain.gain.value = 0.0001;
    subGain.gainValue = 0.0001;
    noise.connect(filter);
    filter.connect(gain);
    sub.connect(subGain);
    subGain.connect(gain);
    gain.connect(rt.combatBus);
    try { noise.start(ctx.currentTime); sub.start(ctx.currentTime); } catch (_) {}
    rt._pressureNoise = noise;
    rt._pressureFilter = filter;
    rt._pressureGain = gain;
    rt._pressureSub = sub;
    rt._pressureSubGain = subGain;
  },

  _updatePressureLayer() { return engineBedUpdates._updatePressureLayer(this); },

  /**
   * Bus-meter ledger: what a console meter bridge would show — applied fader targets times a
   * bounded per-bus feed estimate (active voice peaks + continuous bed levels). Entries are
   * preallocated once and mutated in place; the frame path never allocates here.
   */
  _writeMixLedger(now) {
    const rt = this.rt, led = rt && rt._mixLedger;
    if (!led || now < led.nextAt) return;
    led.nextAt = now + PRESSURE_MIX.ledgerS;
    if (!led.entries) {
      led.entries = new Array(led.cap);
      for (let i = 0; i < led.cap; i++) {
        led.entries[i] = {
          t: 0, simT: 0, threat: 0, pressure: 0, commsDuck: 1, env: 0,
          engine: 0, ambient: 0, combat: 0, music: 0, ui: 0, comms: 0, sfx: 0, master: 0,
          combatFader: 0, musicFader: 0, ambientFader: 0, engineFader: 0,
        };
      }
    }
    const feed = rt._busFeed;
    for (const k in feed) feed[k] = 0;
    const voices = rt.voices;
    for (let i = 0; i < voices.length; i++) {
      const v = voices[i];
      if (v && !v._stopped) feed[v.busName || 'sfx'] += Math.min(1, Number(v.callGain) || 0);
    }
    const loops = rt.loops;
    for (const key in loops) {
      const v = loops[key];
      if (v && !v._stopped) feed[v.busName || 'sfx'] += Math.min(1, Number(v.callGain) || 0);
    }
    if (rt._pressureGain) feed.combat += rt._pressureGain.gainValue || 0;
    if (rt._pressureSubGain) feed.combat += rt._pressureSubGain.gainValue || 0;
    if (rt._elemNode && !rt._paused && this.state.mode === 'flight' && rt._elemVoice) {
      feed.combat += rt._elemVoice.heardRope || 0;
      feed.engine += rt._elemVoice.heardEngine || 0;
    }
    if (rt.bandBed && rt.bandBed.activeGraph && rt.bandBed.activeGraph.output) {
      feed.ambient += Math.min(1, rt.bandBed.activeGraph.output.gain.value || 0);
    }
    feed.music += rt._musicFeed || 0;
    const lvl = rt._busLevels || {};
    const e = led.entries[led.head];
    led.head = (led.head + 1) % led.cap;
    led.n = Math.min(led.n + 1, led.cap);
    e.t = now;
    e.simT = Number(this.state && this.state.simTime) || 0;
    e.threat = Number(rt.threat) || 0;
    e.pressure = rt._pressureGain ? (rt._pressureGain.gainValue || 0) : 0;
    e.commsDuck = rt._commsDuckLive != null ? rt._commsDuckLive : 1;
    e.env = Math.max(0, ENVIRONMENT_CLASSES.indexOf(rt._environmentClass));
    e.engine = (lvl.engine || 0) * Math.min(feed.engine, 4);
    e.ambient = (lvl.ambient || 0) * Math.min(feed.ambient, 4);
    e.combat = (lvl.combat || 0) * Math.min(feed.combat, 4);
    e.music = (lvl.music || 0) * Math.min(feed.music, 4);
    e.ui = (lvl.ui || 0) * Math.min(feed.ui, 4);
    e.comms = (lvl.comms || 0) * Math.min(feed.comms, 4);
    e.sfx = lvl.sfx != null ? lvl.sfx : 1;
    e.master = lvl.master || 0;
    e.combatFader = lvl.combat || 0;
    e.musicFader = lvl.music || 0;
    e.ambientFader = lvl.ambient || 0;
    e.engineFader = lvl.engine || 0;
  },

  /** Ordered bus-meter samples, oldest -> newest. Telemetry/test surface. */
  mixLedger() {
    const led = this.rt && this.rt._mixLedger;
    if (!led || !led.entries || !led.n) return [];
    const out = new Array(led.n);
    for (let i = 0; i < led.n; i++) {
      out[i] = led.entries[(led.head - led.n + i + led.cap) % led.cap];
    }
    return out;
  },

  _wallClockMs() {
    return (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
  },

  _motionReduced() {
    const s = this.state && this.state.settings;
    return !!(s && s.video && s.video.motionReduce);
  },

  /**
   * Apply cue-priority duck envelope to weaponLoop / engineLoop targets.
   * Critical speech / objective / warning also opens a short squelch window so UI & weapon
   * one-shots do not stack over the important cue (Destiny mix hierarchy).
   */
  _applyPriorityCue(cue) {
    const rt = this.rt;
    if (!rt || !rt._priorityBus) return null;
    const nowMs = this._wallClockMs();
    const envelope = rt._priorityBus.applyCue(cue, nowMs);
    if (!envelope) return null;
    rt._criticalSquelchUntilMs = Math.max(rt._criticalSquelchUntilMs || 0, envelope.endMs);
    const playerEndMs = Math.min(envelope.endMs, nowMs + PLAYER_CRITICAL_SQUELCH_MS);
    rt._playerCriticalSquelchUntilMs = Math.max(rt._playerCriticalSquelchUntilMs || 0, playerEndMs);
    return envelope;
  },

  _isCriticalSquelchActive() {
    const rt = this.rt;
    if (!rt) return false;
    return this._wallClockMs() < (rt._criticalSquelchUntilMs || 0);
  },

  _isPlayerOwnedCue(opts) {
    if (!opts) return false;
    if (opts.playerOwned === true || opts.isPlayer === true) return true;
    const playerId = this.state && this.state.playerId;
    if (playerId != null) {
      if (opts.ownerId === playerId || opts.entityId === playerId) return true;
      if (opts.entity && (opts.entity.isPlayer === true || opts.entity.id === playerId)) return true;
    } else if (opts.entity && opts.entity.isPlayer === true) {
      return true;
    }
    return false;
  },

  _isPlayerCriticalSquelchActive() {
    const rt = this.rt;
    if (!rt || !this._isCriticalSquelchActive()) return false;
    return this._wallClockMs() < (rt._playerCriticalSquelchUntilMs || 0);
  },

  /** True when a recipe/id should cut through the squelch window (speech/objective/critical). */
  _isPriorityVoice(recipeId, opts) {
    if (opts && (opts.critical || opts.priorityCue)) return true;
    const id = String(recipeId || '');
    if (id.includes('squelch') || id.includes('alert') || id.includes('mission') || id.includes('lock_acquired')) return true;
    if (id.includes('shieldBreak') || id.includes('cruiseSnared') || id.includes('player_death')) return true;
    if (id.includes('tetherLatch') || id.includes('tetherSnap') || id.includes('vent_chime')
      || id.includes('tether_strain') || id.includes('boost_whoosh')) return true;
    if (id.startsWith('presentation.') || id.includes('objective') || id.includes('comms')) return true;
    const cat = (AUDIO_RECIPE_BY_ID[recipeId] && AUDIO_RECIPE_BY_ID[recipeId].category) || '';
    return cat === 'comms';
  },

  // Pause/resume handler. Ducks music + continuous flight beds so the pause/main menu is quiet;
  // SFX one-shots and UI cues keep working (menus need feedback). Idempotent.
  _onPause(paused) {
    const rt = this.rt;
    const edge = !!paused !== !!rt._paused;
    rt._paused = !!paused;
    // A duck must not survive a pause: the bus goes silent, and resume starts from full level.
    // Only a real edge clears it. Opening a screen re-runs this with nothing changed, and a dock
    // that opens its screen must not cut the duck the dock itself just asked for.
    if (edge) clearMusicDucks(rt);
    if (paused) {
      if (rt._threatEar) rt._threatEar.update(this.state, null, false);
      // Sustained combat/work loops ride buses the pause path does not duck — end them and drop
      // the desire flags so _frame cannot resurrect them under the menu. A beam still firing
      // re-arms through combat:fire on the first resumed tick; drillGrind re-derives from state.
      this._endDesiredLoops();
      // The drive and the Line go quiet with the beds. `_wantCruise` stands, so _frame restarts a
      // cruise that is still running when play returns.
      this._stopCruiseLoop();
      elementary.quietLineVoices(this);
    }
    sectorBeds.syncSectorBeds(rt);
    // Screen `drill` reaches here as an ordinary pausing screen. Nothing below changes for it —
    // the music bus SHOULD go to zero inside the rock (law §8) — but the mine's own bed lives on
    // `ambientBus`, which neither branch touches, so it plays straight through the pause.
    const mine = this._refreshMineIntent();
    this._syncPitScore();
    const ctx = rt.ctx;
    if (!ctx) return;
    if (paused) {
      // Silence immediately on pause unless the title or the pit owns the score.
      try {
        const t = ctx.currentTime;
        if (rt.musicBus) {
          invalidateBusGainCache(rt, 'music');
          rt.musicBus.gain.cancelScheduledValues(t);
          if (mine.musicSilenced) {
            rt.musicBus.gain.setValueAtTime(0, t);
          } else {
            rt.musicBus.gain.setValueAtTime(Math.max(0.0001, rt.musicBus.gain.value), t);
            rt.musicBus.gain.linearRampToValueAtTime(
              Math.max(0.0001, (rt._musicBase ?? MIX_BUS_LEVELS.music) * (mine.musicScale || 1) * (rt._bulletTimeMusicMult || 1)),
              t + 0.6);
          }
        }
      } catch (_) {}
      this._silenceContinuousSources();
    } else {
      // restore to the configured music base — unless the mine still owns the ear, in which case
      // the score stays out of the rock (law §8) and `_applySettings` keeps the bus at zero.
      try {
        const t = ctx.currentTime;
        invalidateBusGainCache(rt, 'music');
        rt.musicBus.gain.cancelScheduledValues(t);
        rt.musicBus.gain.setValueAtTime(Math.max(0.0001, rt.musicBus.gain.value), t);
        rt.musicBus.gain.linearRampToValueAtTime(
          mine.musicSilenced ? 0.0001 : Math.max(0.0001,
            (rt._musicBase ?? MIX_BUS_LEVELS.music) * (rt._bulletTimeMusicMult || 1) * (rt._musicDuckLive ?? 1)),
          t + 0.4);
      } catch (_) {}
      // Flight beds may not exist yet if the first unlock was on the main menu.
      this._ensureContinuousSources();
      // re-seed alarm timers so they don't dump a backlog burst on resume
      rt._alarmNext.lowShield = ctx.currentTime;
      rt._alarmNext.lowHull = ctx.currentTime;
      this._markMusicDirty();
      this._markLoopPositionDirty();
    }
  },

  /** Hard-silence continuous flight beds (engine/brake/tether). Used on pause and graph boot. */
  _silenceContinuousSources() {
    const rt = this.rt, ctx = rt && rt.ctx;
    if (!ctx) return;
    const t = ctx.currentTime;
    const silence = (gainNode) => {
      if (!gainNode || !gainNode.gain) return;
      try {
        gainNode.gain.cancelScheduledValues(t);
        gainNode.gain.setValueAtTime(0.0001, t);
      } catch (_) { try { gainNode.gain.value = 0.0001; } catch (__) {} }
    };
    silence(rt.brakeGain);
    elementary.silenceElementaryVoices(this);
    if (rt._breachBed) {
      silence(rt._breachBed.noiseGain);
      silence(rt._breachBed.subGain);
      // Track the hard-written values so the next breach update re-asserts the live targets.
      rt._breachBedGainW = 0.0001;
      rt._breachSubGainW = 0.0001;
    }
    // These params were just hard-written behind the bed updaters' backs. Drop their cached
    // targets so resume re-asserts the live value even when it happens to equal the cached one
    // (e.g. still braking across a pause, where a skip would leave the hiss silenced forever).
    rt._bedTargetCache = null;
  },

  _isMuted() {
    // Playwright exposes this standard browser signal even in older probes that bypass the shared
    // launcher wrapper. Automation never owns the host audio device, regardless of saved settings.
    // An explicit capture flag opts a headed proof in (PQ-158.06 fight tape), and only then.
    const allowCaptureAudio = typeof window !== 'undefined' && window.__SF_CAPTURE_AUDIO === true;
    if (!allowCaptureAudio && typeof window !== 'undefined'
      && window.navigator
      && window.navigator.webdriver === true) return true;
    const a = this.state && this.state.settings && this.state.settings.audio;
    return !a || a.muted !== false;
  },

  _applySettings() {
    const rt = this.rt; if (!rt.ctx) return;
    const a = (this.state.settings && this.state.settings.audio) || {};
    applyOutputMix(rt, a);
    const muted = this._isMuted();
    const t = rt.ctx.currentTime;
    const cache = rt._busGainCache || (rt._busGainCache = Object.create(null));
    // Unlike setTargetAtTime, the 50 ms linear glide below is NOT memoryless: it re-reads
    // `param.value` and re-anchors, so skipping it mid-glide would change the trajectory. The gate
    // therefore only stands down once the glide window opened by the last genuine change has
    // elapsed — at that point the param is sitting on `safe`, and cancel + setValueAtTime(safe) +
    // linearRamp(safe -> safe) is provably a no-op on the audible signal. Inside the window every
    // frame still re-applies, so the transient shape is bit-for-bit what it was before.
    // The cache key is (param identity, target, snap) — `snap` matters on its own because muting
    // leaves engine/ambient/combat/ui/comms targets untouched and only flips the ramp to a snap.
    const levels = rt._busLevels || (rt._busLevels = Object.create(null));
    const ramp = (key, param, target, instant) => {
      const safe = target <= 0 ? 0 : Math.max(0.0001, target);
      levels[key] = safe;
      // Mute / silence targets snap immediately so unlock + mute never leak a 50ms ramp blip.
      const snap = !!(instant || muted || safe <= 0.0001);
      const prev = cache[key];
      const unchanged = !!prev && prev.param === param && prev.target === safe && prev.snap === snap;
      if (unchanged && t >= prev.settleAt) return;
      try {
        param.cancelScheduledValues(t);
        if (snap) {
          param.setValueAtTime(safe, t);
        } else {
          param.setValueAtTime(Math.max(0.0001, param.value), t);
          param.linearRampToValueAtTime(safe, t + 0.05);
        }
      } catch (_) { try { param.value = safe; } catch (__) {} }
      // Anchor the settle deadline to the frame the target changed, never to the re-applications
      // inside the window, or the window would be pushed forward forever and never close.
      if (!unchanged) cache[key] = { param, target: safe, snap, settleAt: snap ? t : t + 0.05 };
    };

    const focusMuted = !!(this.state && this.state.render && this.state.render.focusLossMuted);
    const masterTarget = (muted || focusMuted) ? 0
      : fader(a.master, SLIDER_NORMAL.master, 1) * MIX_BUS_LEVELS.master;
    ramp('master', rt.masterGain.gain, masterTarget, true);

    const sfxGain = fader(a.sfx, SLIDER_NORMAL.sfx);

    const nowMs = this._wallClockMs();
    // Breathless-moment envelope: the world ducks under a massive event so the roar that follows
    // reads as colossal. Master is left alone (it's the user's knob); the interior ui/comms buses
    // take a softened cut so a critical alert can still ghost through the silence.
    const hush = this._hushGainFor(nowMs);
    const hushSoft = 1 - (1 - hush) * 0.55;

    // Choreography: threat leans combat in and music out; a critical comms phrase bows the
    // whole world mix. All bounded multipliers on the existing faders.
    const pressure = clamp(Number(rt.threat) || 0, 0, 1);
    const combatPressure = 1 + PRESSURE_MIX.combatLift * pressure;
    const musicPressure = 1 - PRESSURE_MIX.musicDuck * pressure;
    const commsDuck = this._activeCommsDuck(t);
    rt._commsDuckLive = commsDuck;

    const engineTarget = sfxGain * fader(a.engine, SLIDER_NORMAL.engine) * MIX_BUS_LEVELS.engine * hush * commsDuck;
    ramp('engine', rt.engineBus.gain, engineTarget);

    const sidechain = rt.sidechainDuck || 1.0;
    const ambientDuck = rt._weightDuckEnvelope
      ? weightDuckGainForTarget('ambient', rt._weightDuckEnvelope, nowMs)
      : 1;
    const fuelThin = rt._fuelThin == null ? 1 : rt._fuelThin;
    const ambientTarget = sfxGain * fader(a.ambient, SLIDER_NORMAL.ambient) * MIX_BUS_LEVELS.ambient * sidechain * ambientDuck * hush * commsDuck * fuelThin;
    ramp('ambient', rt.ambientBus.gain, ambientTarget);

    const combatTarget = sfxGain * fader(a.combat, SLIDER_NORMAL.combat) * MIX_BUS_LEVELS.combat * hush * combatPressure * commsDuck;
    ramp('combat', rt.combatBus.gain, combatTarget);

    const uiTarget = sfxGain * fader(a.ui, SLIDER_NORMAL.ui) * MIX_BUS_LEVELS.ui * hushSoft;
    ramp('ui', rt.uiBus.gain, uiTarget);

    const commsTarget = sfxGain * fader(a.comms, SLIDER_NORMAL.comms) * MIX_BUS_LEVELS.comms * hushSoft;
    ramp('comms', rt.commsBus.gain, commsTarget);

    // Ship warnings obey the Effects slider and mute, and neither the hush nor the combat ducks.
    if (rt.alarmBus) ramp('alarm', rt.alarmBus.gain, sfxGain * MIX_BUS_LEVELS.alarm);

    // The Voice slider gates stunt-bark delivery upstream but never scaled the heard voices —
    // barks, the instructor and named contacts ride the comms bus on their own body gain.
    rt._barkVoiceScale = linearGain(a.voice == null ? 1 : a.voice);

    rt._musicBase = fader(a.music, SLIDER_NORMAL.music, 1) * MIX_BUS_LEVELS.music * sidechain;
    // Pause/main-menu must keep music bus silent even though _frame re-applies settings every tick.
    // The mine adds one clause on top of that legacy rule (law §8: the flight score does not
    // continue inside the rock) — `resolveMineAudioIntent` owns both so they cannot drift.
    const mine = this._refreshMineIntent();
    const musicSilenced = mine.musicSilenced;
    const weightDuck = rt._weightDuckEnvelope
      ? weightDuckGainForTarget('music', rt._weightDuckEnvelope, nowMs)
      : 1;
    const musicScale = Number.isFinite(mine.musicScale) ? mine.musicScale : 1;
    const musicDuck = this._stepMusicDuck(t, nowMs);
    const musicTarget = musicSilenced ? 0 : rt._musicBase * musicScale * (rt._bulletTimeMusicMult || 1) * weightDuck * hush * musicPressure * commsDuck * fuelThin * musicDuck;
    ramp('music', rt.musicBus.gain, musicTarget, musicSilenced);
    // The mine bus is NOT ramped here: its envelope is the law's enter/retract fade (§9, ≤600 ms
    // in), owned by `_updateMine`. It still inherits master + sfx/ambient sliders through
    // `ambientBus`, so a muted or slider-zeroed game silences it exactly like everything else.
  },

  /**
   * Critical comms duck the world mix for the phrase. Audio-clock envelope evaluated in
   * `_applySettings`; the comms bus itself never bows.
   */
  _commsDuck(seconds, gain) {
    const rt = this.rt;
    if (!rt) return;
    const now = rt.ctx ? rt.ctx.currentTime : 0;
    const dur = Math.max(0.2, Number.isFinite(seconds) ? seconds : COMMS_DUCK.defaultS);
    const duckGain = Number.isFinite(gain) ? gain : COMMS_DUCK.gain;
    const endS = now + dur;
    const phrases = rt._commsPhrases || (rt._commsPhrases = []);
    const phrase = { endS, endWall: this._wallClockMs() + dur * 1000, gain: duckGain };
    phrases.push(phrase);
    if (phrases.length > 8) phrases.shift();
    rt._commsDuckUntilS = Math.max(rt._commsDuckUntilS || 0, endS);
    rt._commsDuckGain = duckGain;
    invalidateBusGainCache(rt, 'engine');
    invalidateBusGainCache(rt, 'ambient');
    invalidateBusGainCache(rt, 'combat');
    invalidateBusGainCache(rt, 'music');
    return phrase;
  },

  /** Release one `_commsDuck` phrase early (a spoken line ended or was cancelled). A later
   *  phrase keeps the bow when an earlier one ends, exactly as timed expiry behaves. */
  _commsDuckRelease(phrase) {
    const rt = this.rt;
    if (!rt || !phrase) return;
    const phrases = rt._commsPhrases || [];
    const index = phrases.indexOf(phrase);
    if (index >= 0) phrases.splice(index, 1);
    let maxEnd = 0;
    let gain = COMMS_DUCK.gain;
    for (const live of phrases) {
      if (live.endS >= maxEnd) { maxEnd = live.endS; gain = live.gain; }
    }
    rt._commsDuckUntilS = maxEnd;
    rt._commsDuckGain = gain;
    invalidateBusGainCache(rt, 'engine');
    invalidateBusGainCache(rt, 'ambient');
    invalidateBusGainCache(rt, 'combat');
    invalidateBusGainCache(rt, 'music');
  },

  /**
   * Live comms duck. Each phrase releases once, on the audio clock or the wall clock
   * (a suspended context must not hold the bow after the phrase is over). A later
   * phrase keeps the bow when an earlier one ends.
   */
  _activeCommsDuck(nowS) {
    const rt = this.rt;
    if (!rt) return 1;
    const wall = this._wallClockMs();
    const phrases = rt._commsPhrases;
    if (!phrases || phrases.length === 0) {
      return nowS < (rt._commsDuckUntilS || 0) ? (rt._commsDuckGain || COMMS_DUCK.gain) : 1;
    }
    let gain = 1;
    let live = false;
    let maxEnd = 0;
    for (let i = phrases.length - 1; i >= 0; i--) {
      const phrase = phrases[i];
      if (nowS >= phrase.endS || wall >= phrase.endWall) {
        phrases.splice(i, 1);
        continue;
      }
      live = true;
      if (phrase.endS >= maxEnd) {
        maxEnd = phrase.endS;
        gain = phrase.gain;
      }
    }
    rt._commsDuckUntilS = live ? maxEnd : 0;
    if (!live) rt._commsDuckGain = COMMS_DUCK.gain;
    return live ? gain : 1;
  },

  // ---- one-shot SFX API ----
  play(recipeId, opts) {
    const rt = this.rt;
    const ctx = rt.ctx;
    if (rt._lifecycleSuspended || !ctx || ctx.state !== 'running') return null;
    if (this._isMuted()) return null; // mute is hard silence — no unlock-ramp leak
    const recipe = AUDIO_RECIPE_BY_ID[recipeId];
    if (!recipe) return null;
    opts = opts || {};

    const busName = getBusForRecipe(recipe, recipeId);
    if (opts.entity && busName !== 'ui' && busName !== 'combat'
      && entityNeedsExactAudio(opts.entity, { playerId: this.state && this.state.playerId }) !== true) {
      return null;
    }
    // Strict hierarchy: while speech / objective / critical warning owns the ear,
    // do not stack weapon fire or routine UI noise on top of it. The player's own
    // verb, a refusal, and an immediate warning stay readable through that window.
    const squelched = this._isPlayerOwnedCue(opts)
      ? this._isPlayerCriticalSquelchActive()
      : this._isCriticalSquelchActive();
    if (squelched && !this._isPriorityVoice(recipeId, opts)
      && !mixCueStaysReadable(recipeId, opts)) {
      if (busName === 'ui' || busName === 'combat') return null;
    }
    // A critical comms cue owns the ear — the world mix bows for its phrase.
    if (busName === 'comms' && (opts.critical || opts.duck)) {
      this._commsDuck(Number.isFinite(opts.duckSeconds) ? opts.duckSeconds : COMMS_DUCK.defaultS);
    }
    // INF-048 — one critical gameplay cue can reserve the same gain position explicitly:
    // the world mix bows at the published duck levels for its phrase, then returns on the
    // audio-clock envelope. Explicit opt-in only — critical alone still just cuts the
    // squelch, and the comms bus itself never bows.
    if (opts.duck && busName !== 'comms') {
      this._commsDuck(Number.isFinite(opts.duckSeconds) ? opts.duckSeconds : COMMS_DUCK.defaultS);
    }

    let att = 1, pan = 0, rate = opts.rate || 1;
    let lockRate = opts.lockRate === true;
    let occluded = false;
    let heardDist = 0;
    const noDistanceCull = opts.noDistanceCull === true || recipeId === 'sfx.playerDamage';
    if (opts.position) {
      if (!Number.isFinite(opts.position.x) || !Number.isFinite(opts.position.z)) return null;
      const p = this._playerPos();
      const d = Math.hypot(opts.position.x - p.x, opts.position.z - p.z);
      heardDist = noDistanceCull ? 0 : d;
      if (!noDistanceCull && d > D_FAR) return null; // cull distant sounds
      att = noDistanceCull ? 1 : clamp(1 - (d - D_NEAR) / (D_FAR - D_NEAR), 0, 1);
      if (!noDistanceCull) att *= att;
      pan = cameraFramePan(opts.position.x, p.x);
      // Interior occlusion: a positional voice heard through the hull is muffled and quieter.
      const occl = environmentOcclusion(rt._environmentClass);
      if (occl.gain < 1 && rt._occlusionFilters && rt._occlusionFilters[busName]) {
        att *= occl.gain;
        occluded = true;
      }
    }
    // Player damage supplies ship-local panning. Explicit pan intentionally overrides the
    // camera-frame positional fallback; all other positional sounds keep the established behavior.
    if (Number.isFinite(opts.pan)) pan = clamp(opts.pan, -1, 1);
    if (recipe.dopplerEnabled && opts.position && opts.entityId !== (this.state && this.state.playerId)) {
      const player = this.state && this.state.entities && this.state.playerId != null
        ? this.state.entities.get(this.state.playerId)
        : null;
      const sourceVel = opts.velocity || (opts.entity && opts.entity.vel) || null;
      const factor = dopplerFactor(this._playerPos(), player && player.vel, opts.position, sourceVel);
      const base = opts.rate != null && opts.rate !== 1 ? opts.rate : 1;
      rate = base * factor;
      lockRate = true;
    }
    let callGain = (opts.gain == null ? 1 : opts.gain);
    // X4 #4: the rotation for cues a player actually hears. Three form takes per body, advanced
    // per cue id, so a long fight does not replay one sample identically.
    const variant = cueVariantFor(rt, recipeId, opts);
    // A shuffle-container take is per-play variation, not the recipe/caller's authored rate.
    // synth.pickRate uses this marker so the take cannot suppress an authored pitchRange.
    const rateIsVariation = !!variant && (opts.rate == null || opts.rate === 1);
    if (variant) {
      rate *= variant.rate;
      callGain *= variant.gain;
    }
    if (this._motionReduced() && (busName === 'ambient' || recipeId.includes('traffic') || recipeId.includes('machinery'))) {
      callGain *= 0.35;
    }
    const recipeAmp = (recipe.gainEnvelope && recipe.gainEnvelope.peak) || this._ampFor(recipe);
    const peak = Math.min(1, recipeAmp * callGain * att);
    if (peak < 0.0008) return null;

    // AUDIO-AUDIT-1: a per-class cap keeps thirty identical guns from owning the global voice
    // budget. A protected cue (the player's own gun, a kill receipt) may displace the oldest
    // voice of its class; anything else waits rather than stacking into a wall of one sound.
    const isLoopRecipe = !!recipe.loop || (recipe.type && String(recipe.type).startsWith('continuous'));
    const voiceT0 = opts.startTime !== undefined ? opts.startTime : ctx.currentTime;
    // A cue scheduled well ahead (a kill boom behind its reactor whine) is built on the audio
    // clock now, but its pool slot is claimed when it is due. A silent future voice must never
    // evict or refuse a cue the player is hearing this instant.
    const deferred = !isLoopRecipe && voiceT0 - ctx.currentTime > PENDING_VOICE_CLAIM_LEAD_S;
    const klass = isLoopRecipe ? null : voiceClassFor(recipeId, recipe);
    const mixFamily = mixVoiceFamily(recipeId, recipe, busName, opts, klass);
    const mixRank = mixVoiceRank(mixFamily, opts);
    if (!deferred && !this._admitMixVoice(recipeId, recipe, busName, opts, klass, mixFamily, mixRank,
      recipeId === 'sfx_wpn_flak' && opts.position != null && heardDist <= 180
        && !opts.primary && !opts.playerOwned && !noDistanceCull)) return null;

    // AUDIO-AUDIT-1 / CX-066: repeated one-shots take a small ±4% detune so a long burst or
    // repeated impact is not the same waveform stamped twice. UI, voice and authored-pitch
    // recipes keep their exact body unless the caller explicitly requests impact pitch spread.
    const spreadCents = takesPitchSpread(recipeId, recipe, {
      lockRate: opts.lockRate,
      detune: opts.detune,
      busName,
      forcePitchSpread: opts.forcePitchSpread === true,
    }, isLoopRecipe)
      ? pitchSpreadCents()
      : 0;
    const voiceDetune = (Number.isFinite(opts.detune) ? opts.detune : 0) + spreadCents;

    // PQ-158.00 hybrid: a resident designed sample carries the cue body at `share` of the peak
    // while the live synth layer keeps the remainder. A not-yet-resident sample degrades to the
    // full synth voice (no gap, no pop) and schedules the decode that makes the next cue hybrid.
    // PQ-158.01: a collision cue carrying a ladder cell swaps the generic recipe sample for the
    // designed material/force sample; the recipe and its synth law stay exactly as they were.
    const sampleBinding = opts.barkPcmBuffer ? { share: 1, gain: 1, rate: 1 } : rt._samples
      ? (opts.ladderId ? resolveLadderBinding(opts.ladderId) : null)
        || (opts.barkSampleId ? resolveBarkSampleBinding(opts.barkSampleId) : null)
        || resolveSampleBinding(recipeId)
      : null;
    const useSample = !!(sampleBinding && sampleBinding.share > 0);
    const sampleBuffer = opts.barkPcmBuffer || (useSample ? rt._samples.acquire(sampleBinding.sampleId) : null);
    // A voice whose layered gains would overdrive the limiter (the death blast) is trimmed and built
    // live: the trim keeps its noise body, which scaling a baked buffer down would lose.
    const wantedPeak = sampleBuffer ? peak * (1 - sampleBinding.share) : peak;
    const fitPeak = synthPeakFit(recipe, busName);
    const synthPeak = Math.min(wantedPeak, fitPeak);
    const sendLevel = (rt._environmentMix && Number.isFinite(recipe.reverbMix) && recipe.reverbMix > 0)
      ? Math.min(1, recipe.reverbMix) * 0.9 * this._roomSendScale(busName) : 0;

    let targetBus = rt.sfxBus;
    if (busName === 'engine') targetBus = rt.engineBus;
    else if (busName === 'ambient') targetBus = rt.ambientBus;
    else if (busName === 'combat') targetBus = rt.combatBus;
    else if (busName === 'ui') targetBus = rt.uiBus;
    else if (busName === 'comms') targetBus = rt.commsBus;
    // Occluded positional voices ride the shared lowpass that feeds their bus.
    if (occluded) targetBus = rt._occlusionFilters[busName];

    // A baked transient replays one BufferSource through a pooled thin shell instead of
    // re-minting its whole synth graph — the buffer was rendered by the same playRecipe
    // graph, so rate/detune/peak land identical by construction. synthPeak <= 0 means a
    // resident/designed sample carries 100% of the body; the silent synth layer is skipped.
    const bakedBuffer = (synthPeak > 0 && wantedPeak <= fitPeak && !isLoopRecipe && !(opts.volleyLayers > 1))
      ? this._bakedBufferFor(recipeId, recipe) : null;

    let dest = targetBus;
    let panner = null;
    if (pan !== 0 && ctx.createStereoPanner && !bakedBuffer) {
      panner = ctx.createStereoPanner();
      panner.pan.value = pan;
      panner.connect(targetBus);
      dest = panner;
    }

    this._noteRecipeHeard(recipeId);
    let voice;
    if (bakedBuffer) {
      voice = this._playBakedVoice(ctx, recipe, targetBus, {
        buffer: bakedBuffer, t0: voiceT0, rate, lockRate, rateIsVariation,
        detune: voiceDetune, peak: synthPeak, pan, sendLevel,
        trackId: opts.trackId || null,
      });
      // An exotic context without buffer sources falls back to the identical synth voice.
      if (!voice) {
        if (pan !== 0 && ctx.createStereoPanner) {
          panner = ctx.createStereoPanner();
          panner.pan.value = pan;
          panner.connect(targetBus);
          dest = panner;
        }
        voice = playRecipe(ctx, recipe, dest, {
          peakGain: synthPeak, detune: voiceDetune, rate, lockRate, rateIsVariation,
          id: rt._nextVoiceId++, trackId: opts.trackId || null,
          startTime: opts.startTime,
        }, rt._caches);
      }
    } else if (synthPeak <= 0 && !isLoopRecipe) {
      voice = this._thinSampleCarrier(ctx, recipe, dest, voiceT0, opts.trackId || null);
    } else {
      voice = playRecipe(ctx, recipe, dest, {
        peakGain: synthPeak, detune: voiceDetune, rate, lockRate, rateIsVariation,
        id: rt._nextVoiceId++, trackId: opts.trackId || null,
        startTime: opts.startTime, volleyLayers: opts.volleyLayers,
      }, rt._caches);
    }
    if (!voice) return null;
    if (!voice.id) voice.id = rt._nextVoiceId++;
    voice.busName = busName;
    voice.recipeId = recipeId;
    voice.mixFamily = mixFamily;
    voice.mixRank = mixRank;
    voice.dist = heardDist;
    voice.gunFamily = null;
    voice.primary = !!opts.primary;
    voice.critical = !!opts.critical;
    voice.warning = !!opts.warning;
    voice.refusalSource = opts.refusalSource || null;
    voice._panner = panner || (voice._bakedShell && voice._bakedShell.panner) || null;
    voice.loop = isLoopRecipe;
    voice.role = busName === 'engine' ? 'engineLoop' : (recipe.category === 'weapon' && voice.loop ? 'weaponLoop' : busName);
    // Authored reverb sends (recipe.reverbMix): an extra wet tap into the shared environment
    // send so this voice's tail rides the active room beyond the bus-level mix. A baked
    // shell owns its send already; synth and thin voices mint it here as before.
    if (sendLevel > 0 && !voice._bakedShell) {
      try {
        const wet = ctx.createGain();
        wet.gain.value = sendLevel;
        voice.gain.connect(wet);
        wet.connect(rt._environmentMix.send);
        voice._reverbSend = wet;
        if (voice.nodes) voice.nodes.push(wet);
      } catch (_) {}
    }
    if (sampleBuffer) {
      attachSampleLayer(ctx, sampleBuffer, sampleBinding, voice,
        opts.startTime !== undefined ? opts.startTime : ctx.currentTime, {
          rate, detune: voiceDetune,
          peak: peak * sampleBinding.share,
          loop: voice.loop,
        });
    }
    if (deferred) {
      (rt._pendingVoices || (rt._pendingVoices = [])).push(voice);
    } else {
      rt.voices.push(voice);
    }
    if (recipeId === 'sfx_boss_down') {
      rt._bossFallVoice = voice;
      if (Number.isFinite(voice.stopAt)) rt._bossClearAt = Math.max(rt._bossClearAt || 0, voice.stopAt + 0.14);
    }
    if (recipeId === 'sfx_round_clear') rt._roundClearVoice = voice;
    if (recipeId === 'sfx_champion_arrive') rt._championVoice = voice;
    if (opts.priorityClass === 'hero' && rt._heroMusicAt !== ctx.currentTime) {
      this._duckMusic(0.6, { source: 'hero' });
    }
    emitAdmittedRecipeCaption(this, recipeId, recipe, opts, busName);
    return voice;
  },

  _ampFor(recipe) {
    return audioRecipeBasePeak(recipe);
  },

  /**
   * FH1-AUD-VOICE-POOLS — the pool sizes are a boot decision, not a per-frame reaction. The
   * player's picture preset chooses one fixed table (High 32+16, Medium 22+10, Low/phone 16+8);
   * a change of preset re-reads the same table, and nothing shrinks a pool under load.
   */
  _resolveVoicePool() {
    const state = this.state;
    const rt = this.rt || (state && state.audioRuntime);
    const video = state && state.settings && state.settings.video;
    const presetId = video && video.qualityPreset;
    const pool = voicePoolsForPreset(presetId);
    if (rt) {
      rt._voicePool = pool;
      rt._voicePoolPreset = String(presetId || 'medium');
    }
    return pool;
  },

  _voicePools() {
    const rt = this.rt;
    if (rt && rt._voicePool) return rt._voicePool;
    return this._resolveVoicePool();
  },

  /**
   * A stolen voice never clicks off: ramp its whole gain graph to the floor over 10 ms, stop its
   * sources just after, and hand it to the dying list. `_gcVoices` disposes it at `stopAt`.
   */
  _fadeOutVoice(v, now) {
    const rt = this.rt;
    if (!v) return 0;
    const t = Number.isFinite(now) ? now : (rt && rt.ctx ? rt.ctx.currentTime : 0);
    const end = t + STEAL_FADE_S;
    const ramp = (node) => {
      const param = node && node.gain;
      if (!param) return;
      try {
        if (param.cancelScheduledValues) param.cancelScheduledValues(t);
        const current = Number.isFinite(param.value) && param.value > 0 ? param.value : 0.0001;
        if (param.setValueAtTime) param.setValueAtTime(Math.max(0.0001, current), t);
        if (param.exponentialRampToValueAtTime) param.exponentialRampToValueAtTime(0.0001, end);
        else if (param.linearRampToValueAtTime) param.linearRampToValueAtTime(0.0001, end);
      } catch (_) {}
    };
    ramp(v.gain);
    for (const sub of v.subVoices || []) ramp(sub && sub.gain);
    const stopAt = end + 0.005;
    const stop = (sources) => {
      for (const s of sources || []) { try { s.stop(stopAt); } catch (_) {} }
    };
    stop(v.sources);
    for (const sub of v.subVoices || []) stop(sub && sub.sources);
    for (const e of v.extra || []) { if (e && e.stop) { try { e.stop(stopAt); } catch (_) {} } }
    v._stopped = true;
    v.stopAt = stopAt;
    return stopAt;
  },

  _retireVoice(v) {
    if (!v) return;
    if (v._bakedShell) this._retireBakedShell(v);
    else disposeVoice(v);
    if (v._panner) { try { v._panner.disconnect(); } catch (_) {} }
  },

  /** Drop one one-shot from the pool; it fades for 10 ms and is disposed by GC at stopAt. */
  _dropVoiceAt(idx, now) {
    const rt = this.rt;
    if (!rt || !Array.isArray(rt.voices)) return;
    const v = rt.voices[idx];
    if (!v) return;
    rt.voices.splice(idx, 1);
    this._fadeOutVoice(v, now == null ? (rt.ctx ? rt.ctx.currentTime : 0) : now);
    (rt._dyingVoices || (rt._dyingVoices = [])).push(v);
  },

  /** Drop one sustained loop; same 10 ms fade and stopAt disposal as a stolen one-shot. */
  _dropLoopVoice(v, now) {
    const rt = this.rt;
    if (!rt || !v) return;
    if (Array.isArray(rt.loopVoices)) {
      const idx = rt.loopVoices.indexOf(v);
      if (idx >= 0) rt.loopVoices.splice(idx, 1);
    }
    for (const key in rt.loops) if (rt.loops[key] === v) delete rt.loops[key];
    this._fadeOutVoice(v, now == null ? (rt.ctx ? rt.ctx.currentTime : 0) : now);
    (rt._dyingVoices || (rt._dyingVoices = [])).push(v);
  },

  _admitMixVoice(recipeId, recipe, busName, opts, klass, mixFamily, mixRank, nearFlak = false) {
    const check = klass && mixFamily !== 'hero' ? admitOneShot(this.rt.voices, recipeId, recipe, {
      primary: opts.primary === true, critical: opts.critical === true, warning: opts.warning === true,
      refusalSource: opts.refusalSource, nearFlak,
    }) : null;
    if (check && !check.admit) return false;
    const protect = mixRank >= 3 || busName === 'ui' || busName === 'comms' || klass === 'tick'
      || mixCueStaysReadable(recipeId, opts) || this._isPriorityVoice(recipeId, opts);
    return this._reserveVoiceSlot(protect, { klass, mixFamily, mixRank, steal: check?.stealIndex ?? -1 });
  },

  // Scan the bounded lists once. Never steal a voice only to reject the caller at the next gate.
  _reserveVoiceSlot(protect, { klass, mixFamily, mixRank = 0, steal = -1 } = {}) {
    const rt = this.rt;
    if (!rt?.voices) return false;
    const pool = this._voicePools();
    const limit = klass && !protect ? oneShotWorldLimit(pool) : pool.oneShot;
    const cap = MIX_VOICE_CAPS[mixFamily] || pool.oneShot;
    if (steal < 0 && rt.voices.length < limit && rt.voices.length + (rt.loopVoices?.length || 0) < cap) return true;
    let live = 0, used = 0, victim = -1, same = -1;
    let low = Infinity, oldest = Infinity, sameLow = Infinity, sameOldest = Infinity;
    for (let i = 0; i < rt.voices.length; i++) {
      const v = rt.voices[i];
      if (i === steal || !v || v._stopped || v.loop) continue;
      live++;
      const rank = v.mixRank ?? (voiceBudgetDisposable(v) ? 0 : 5);
      const start = v.startedAt || 0;
      if (rank < low || (rank === low && start < oldest)) {
        low = rank; oldest = start; victim = i;
      }
      if (v.mixFamily !== mixFamily) continue;
      used++;
      if (rank < sameLow || (rank === sameLow && start < sameOldest)) {
        sameLow = rank; sameOldest = start; same = i;
      }
    }
    for (const v of rt.loopVoices || []) if (!v._stopped && v.mixFamily === mixFamily) used++;
    if (used >= cap) {
      if (same < 0 || sameLow > mixRank) return false;
      victim = same;
    } else if (live >= limit) {
      if (!protect || victim < 0 || low > mixRank) return false;
    } else victim = -1;
    const now = rt.ctx?.currentTime || 0;
    if (victim >= 0) this._dropVoiceAt(victim, now);
    if (steal >= 0) this._dropVoiceAt(steal - (victim >= 0 && victim < steal ? 1 : 0), now);
    return true;
  },

  // ---- baked transient voices ----------------------------------------------------
  // A transient recipe's synth graph is deterministic modulo rate/detune/peak — exactly
  // what a BufferSource + gain re-applies — so the graph is rendered once to a resident
  // PCM buffer and replays through a pooled thin shell (one new native node per play).
  // `_bakeCache` is LRU by lastUse; misses keep the ordinary synth path forever.

  _bakedBufferFor(recipeId, recipe) {
    const rt = this.rt;
    if (!rt || rt._bakeDisabled || !recipe) return null;
    const cache = rt._bakeCache || (rt._bakeCache = new Map());
    const entry = cache.get(recipeId);
    if (entry) {
      if (entry.buffer) {
        entry.lastUse = rt.ctx ? rt.ctx.currentTime : 0;
        return entry.buffer;
      }
      return null; // queued / rendering / failed / ineligible — synth path meanwhile
    }
    const info = recipeBakeInfo(recipe, AUDIO_RECIPE_BY_ID);
    if (!info || info.seconds > BAKE_MAX_SECONDS) {
      cache.set(recipeId, { status: 'skip' });
      return null;
    }
    cache.set(recipeId, { status: 'queued' });
    (rt._bakeQueue || (rt._bakeQueue = [])).push(recipeId);
    this._pumpBakeQueue();
    return null;
  },

  _pumpBakeQueue() {
    const rt = this.rt;
    const ctx = rt && rt.ctx;
    if (!rt || !ctx || !rt._bakeQueue) return;
    while ((rt._bakeInflight || 0) < BAKE_MAX_INFLIGHT && rt._bakeQueue.length) {
      const recipeId = rt._bakeQueue.shift();
      const entry = rt._bakeCache && rt._bakeCache.get(recipeId);
      if (!entry || entry.status !== 'queued') continue;
      this._startBake(recipeId, entry);
    }
  },

  _startBake(recipeId, entry) {
    const rt = this.rt;
    const ctx = rt && rt.ctx;
    const recipe = AUDIO_RECIPE_BY_ID[recipeId];
    const OAC = typeof globalThis !== 'undefined'
      && (globalThis.OfflineAudioContext || globalThis.webkitOfflineAudioContext);
    if (!rt || !ctx || !recipe || !OAC) {
      if (entry) entry.status = 'failed';
      if (!OAC && rt) rt._bakeDisabled = true; // no offline renderer: synth path forever
      return;
    }
    const info = recipeBakeInfo(recipe, AUDIO_RECIPE_BY_ID);
    if (!info || info.seconds > BAKE_MAX_SECONDS) { entry.status = 'skip'; return; }
    const sampleRate = ctx.sampleRate || 48000;
    const frames = Math.max(128, Math.ceil((info.seconds + BAKE_PAD_SECONDS) * sampleRate));
    let off;
    try { off = new OAC(1, frames, sampleRate); } catch (_) { entry.status = 'failed'; return; }
    entry.status = 'rendering';
    rt._bakeInflight = (rt._bakeInflight || 0) + 1;
    const done = (buffer) => {
      rt._bakeInflight = Math.max(0, (rt._bakeInflight || 0) - 1);
      if (this.rt !== rt) { this._pumpBakeQueue(); return; }
      if (buffer && buffer.length > 0) {
        entry.status = 'ready';
        entry.buffer = buffer;
        entry.bytes = (buffer.length || 0) * 4;
        entry.lastUse = ctx.currentTime || 0;
        rt._bakeBytes = (rt._bakeBytes || 0) + entry.bytes;
        this._evictBakeCache();
      } else {
        entry.status = 'failed';
      }
      this._pumpBakeQueue();
    };
    const fail = () => {
      rt._bakeInflight = Math.max(0, (rt._bakeInflight || 0) - 1);
      if (entry) entry.status = 'failed';
      this._pumpBakeQueue();
    };
    let rendered;
    try {
      // The offline context runs at the live context's sample rate, so the shared
      // caches (noise buffer, distortion curves, recipeById) all hit — no duplicate
      // noise buffer is minted for baking.
      rendered = renderRecipeToBuffer(off, recipe, rt._caches || (rt._caches = {}));
    } catch (_) { fail(); return; }
    if (rendered && typeof rendered.then === 'function') rendered.then(done, fail);
    else if (rendered) done(rendered);
    else fail();
  },

  _evictBakeCache() {
    const rt = this.rt;
    const cache = rt && rt._bakeCache;
    if (!cache) return;
    while (cache.size > BAKE_CACHE_CAP || (rt._bakeBytes || 0) > BAKE_CACHE_MAX_BYTES) {
      let oldestId = null;
      let oldest = Infinity;
      for (const [id, e] of cache) {
        if (!e || !e.buffer) continue;
        const last = Number.isFinite(e.lastUse) ? e.lastUse : 0;
        if (last < oldest) { oldest = last; oldestId = id; }
      }
      if (oldestId == null) break;
      const e = cache.get(oldestId);
      rt._bakeBytes = Math.max(0, (rt._bakeBytes || 0) - (e.bytes || 0));
      cache.delete(oldestId);
    }
  },

  /**
   * Play a baked PCM voice. The shell is the voice's persistent wiring — master gain,
   * the layer gain the buffer feeds, and the optional panner/environment-send legs —
   * retired to `rt._shellPool` by `_retireBakedShell` and reused on the next play of the
   * same shape. Only the one-shot BufferSource is minted per play. Rate/detune map to
   * the source; peak maps to the layer gain; envelope shape lives in the buffer, so the
   * audible result is the same graph the synth path would have produced.
   */
  _playBakedVoice(ctx, recipe, targetBus, o) {
    const rt = this.rt;
    if (!ctx || typeof ctx.createBufferSource !== 'function'
      || typeof ctx.createGain !== 'function' || !o.buffer) return null;
    const needPanner = o.pan !== 0 && typeof ctx.createStereoPanner === 'function';
    const needSend = o.sendLevel > 0 && rt._environmentMix && rt._environmentMix.send;
    const key = (needPanner ? 'p' : '') + (needSend ? 's' : '');
    const pool = rt._shellPool || (rt._shellPool = new Map());
    let list = pool.get(key);
    let shell = list && list.pop() || null;
    if (!shell) {
      shell = {
        key,
        vGain: ctx.createGain(),
        layerGain: ctx.createGain(),
        panner: needPanner ? ctx.createStereoPanner() : null,
        send: needSend ? ctx.createGain() : null,
      };
    }
    // Interior edges — a pooled shell may have had them severed by a generic disconnect;
    // connect() to an existing input is a no-op, so re-arm unconditionally.
    try { shell.layerGain.connect(shell.vGain); } catch (_) {}
    if (shell.panner) { try { shell.vGain.connect(shell.panner); } catch (_) {} }
    if (shell.send) { try { shell.vGain.connect(shell.send); } catch (_) {} }
    // Params: a reused shell may carry a stale release ramp — cancel before the new values.
    const now = ctx.currentTime;
    try { shell.vGain.gain.cancelScheduledValues(now); } catch (_) {}
    try { shell.vGain.gain.value = 1; } catch (_) {}
    try { shell.layerGain.gain.cancelScheduledValues(now); } catch (_) {}
    try { shell.layerGain.gain.value = Math.max(0.0001, o.peak == null ? 1 : o.peak); } catch (_) {}
    // Transient out edges: into the bus (through the panner when panned) and the env send.
    if (shell.panner) {
      try { shell.panner.pan.value = Math.max(-1, Math.min(1, o.pan)); } catch (_) {}
      try { shell.panner.connect(targetBus); } catch (_) {}
    } else {
      try { shell.vGain.connect(targetBus); } catch (_) {}
    }
    if (shell.send) {
      try { shell.send.gain.value = o.sendLevel; } catch (_) {}
      try { shell.send.connect(rt._environmentMix.send); } catch (_) {}
    }

    const info = recipeBakeInfo(recipe, AUDIO_RECIPE_BY_ID) || { releaseS: 0.05 };
    const layerRate = Math.max(0.25, bakedVoiceRate(recipe, { rate: o.rate, lockRate: o.lockRate, rateIsVariation: o.rateIsVariation }, AUDIO_RECIPE_BY_ID) || 1);
    let src;
    try { src = ctx.createBufferSource(); } catch (_) { src = null; }
    if (!src) {
      // Shell popped but unusable — detach its transient edges and hand it back.
      if (shell.panner) { try { shell.panner.disconnect(); } catch (_) {} }
      else { try { shell.vGain.disconnect(); } catch (_) {} }
      if (shell.send) { try { shell.send.disconnect(); } catch (_) {} }
      let back = list;
      if (!back) { back = []; pool.set(key, back); }
      if (back.length < BAKED_SHELL_POOL_CAP) back.push(shell);
      return null;
    }
    src.buffer = o.buffer;
    try { src.playbackRate.value = layerRate; } catch (_) {}
    if (o.detune && src.detune) { try { src.detune.value = o.detune; } catch (_) {} }
    try { src.connect(shell.layerGain); } catch (_) {}
    const end = o.t0 + o.buffer.duration / layerRate + 0.02;
    try { src.start(o.t0); } catch (_) {}
    try { src.stop(end); } catch (_) {}
    const sub = {
      gain: shell.layerGain,
      tail: { stopAt: end, releaseDur: info.releaseS },
      sources: [src], extra: [], nodes: [src],
      sampleLayer: true, baked: true,
    };
    const voice = {
      id: 0, recipe, loop: false,
      gain: shell.vGain, sources: [src], extra: [],
      nodes: [src], subVoices: [sub],
      startedAt: o.t0, releaseDur: info.releaseS, stopAt: end,
      _stopped: false, trackId: o.trackId || null,
      callGain: Math.max(0.0001, Math.min(1, o.peak == null ? 1 : o.peak)) * (recipe.gainMult || 1),
      filter: null, _bakedShell: shell,
    };
    if (shell.send) voice._reverbSend = shell.send;
    return voice;
  },

  /**
   * A resident/designed sample carrying 100% of a transient voice needs no synth graph
   * at all — just the master gain the sample layer plugs into. Same slot/GC semantics
   * as a synth voice (the sample layer extends stopAt on attach).
   */
  _thinSampleCarrier(ctx, recipe, dest, t0, trackId) {
    const vGain = ctx.createGain();
    try { vGain.gain.value = 1; } catch (_) {}
    try { vGain.connect(dest); } catch (_) {}
    return {
      id: 0, recipe, loop: false,
      gain: vGain, sources: [], extra: [],
      nodes: [vGain], subVoices: [],
      startedAt: t0, releaseDur: 0.12, stopAt: t0 + 0.25,
      _stopped: false, trackId: trackId || null,
      callGain: 0, filter: null,
    };
  },

  /**
   * Retire a baked voice's persistent graph to the shell pool instead of disposing it.
   * Transient members (buffer sources, attached sample-layer gains) are disconnected
   * like any voice teardown; the shell's interior edges and the pool shape survive.
   * The shared `v._panner.disconnect()` line at the call sites owns the panner's out edge.
   */
  _retireBakedShell(voice) {
    const rt = this.rt;
    const shell = voice && voice._bakedShell;
    if (!rt || !shell) return;
    voice._bakedShell = null;
    const keep = shell.keep || (shell.keep = new Set(
      [shell.vGain, shell.layerGain, shell.panner, shell.send].filter(Boolean)));
    for (const n of voice.nodes || []) {
      if (n && !keep.has(n)) { try { n.disconnect(); } catch (_) {} }
    }
    for (const sub of voice.subVoices || []) {
      if (!sub) continue;
      for (const s of sub.sources || []) { try { s && s.disconnect(); } catch (_) {} }
      if (sub.gain && !keep.has(sub.gain)) { try { sub.gain.disconnect(); } catch (_) {} }
    }
    // Transient out edges. With a panner the shared v._panner.disconnect() cuts it;
    // without one the master itself carried the bus edge.
    if (!shell.panner) { try { shell.vGain.disconnect(); } catch (_) {} }
    if (shell.send) { try { shell.send.disconnect(); } catch (_) {} }
    const pool = rt._shellPool || (rt._shellPool = new Map());
    let list = pool.get(shell.key);
    if (!list) { list = []; pool.set(shell.key, list); }
    if (list.length < BAKED_SHELL_POOL_CAP) list.push(shell);
  },

  _playerPos() {
    const st = this.state;
    const rt = this.rt;
    if (rt?._listenerId != null && rt._listenerId === st?.playerId
      && rt._listenerSector === st.world?.currentSectorId && rt._listenerEnter === st.world?.enterSerial) {
      return rt._listenerPose;
    }
    const entities = st && st.entities;
    const e = entities && typeof entities.get === 'function' && st.playerId != null
      ? entities.get(st.playerId)
      : null;
    const pos = e && e.pos;
    if (pos && Number.isFinite(pos.x) && Number.isFinite(pos.z)) return pos;
    return SILENT_LISTENER_POS;
  },

  // ---- event handlers ----
  // W2: Adventure sense tells — one quiet inquisitive chirp on suspicion, one crisp sting
  // on the spot. Globally cooldown-gated so a scanning pack never machine-guns the mix.
  _onSenseTransition(p) { return combatHandlers._onSenseTransition(this, p); },

  _onFire(p) { return combatHandlers._onFire(this, p); },

  // `recipeId` is the owner's own sustained-beam voice (INST-34 added a second one). It is stored
  // on the want-flag so the _frame resume path re-arms the SAME voice after a context unlock or a
  // menu veil — resuming a capital beam into the M beam laser's drone was a wrong-voice restart.
  _startBeam(ownerId, pos, owner = null, recipeId = DEFAULT_BEAM_RECIPE_ID, ownerGeneration = null) {
    const rt = this.rt;
    if (ownerId == null) return;
    const lives = rt._wantBeamLife || (rt._wantBeamLife = {});
    const previousLife = lives[ownerId] ?? null;
    const exactLife = ownerGeneration ?? previousLife;
    const entity = owner || weaponOwnerForLife(this.state, ownerId, exactLife);
    if (exactLife != null && (entity?.occupantGeneration !== exactLife || entity.alive === false)) {
      this._stopBeam(ownerId, exactLife);
      return;
    }
    if (previousLife !== exactLife) this._stopBeam(ownerId, previousLife);
    const beamRecipe = SUSTAINED_BEAM_RECIPE_IDS.has(recipeId) ? recipeId : DEFAULT_BEAM_RECIPE_ID;
    rt._wantBeam[ownerId] = beamRecipe;
    if (exactLife != null) lives[ownerId] = exactLife;
    const ctx = rt.ctx;
    // Never start the drone under a pause/menu veil — the want flag survives and _frame
    // resurrects it on resume if the beam is genuinely still firing.
    if (!ctx || ctx.state !== 'running' || rt._paused) return;
    if (rt.loops['beam_' + ownerId]) return;
    // Ghost owner (entity despawned across a load/sector/menu boundary): with no positional
    // anchor the loop would drone at full gain outside live flight. Drop the stale desire —
    // a beam that is still firing re-arms through the next combat:fire tick.
    if (!entity && (!this.state || this.state.mode !== 'flight')) {
      delete rt._wantBeam[ownerId];
      delete lives[ownerId];
      return;
    }
    const position = pos || (entity && entity.pos) || null;
    const v = this._startLoopVoice(beamRecipe, position, 0.85, { entity });
    if (v) {
      v.trackId = ownerId;
      v._trackOwnerGeneration = exactLife;
      v.role = 'weaponLoop';
      v.loop = true;
      v.busName = 'combat';
      v._baseGain = v.callGain != null ? v.callGain : 0.85;
      rt.loops['beam_' + ownerId] = v;
      this._markLoopPositionDirty();
    }
  },

  _stopBeam(ownerId, ownerGeneration = null) {
    const rt = this.rt;
    if (ownerId == null) return;
    const key = 'beam_' + ownerId;
    const v = rt.loops[key];
    const life = rt._wantBeamLife?.[ownerId] ?? v?._trackOwnerGeneration;
    if (ownerGeneration != null && life !== ownerGeneration) return;
    delete rt._wantBeam[ownerId];
    if (rt._wantBeamLife) delete rt._wantBeamLife[ownerId];
    if (v) { this._endLoopVoice(v); delete rt.loops[key]; }
  },

  _onHit(p) { return combatHandlers._onHit(this, p); },

  _playDisruptionBlip() {
    // The disruption warning blip (formerly HUD audio:cue ui_deny) is owned here so sound
    // has one owner. One blip per break or hit: the 0.18 s simTime guard drops same-break
    // echoes but lets a genuinely later break blip again. Keyed on simTime, not wall time.
    const rtBlip = this.rt;
    const nowS = Number(this.state && this.state.simTime);
    const nowTick = Number(this.state && this.state.tick);
    let allowBlip = true;
    if (rtBlip && Number.isFinite(nowS)) {
      const lastAt = rtBlip._shieldBlipLastAtS;
      allowBlip = !Number.isFinite(lastAt) || nowS < lastAt || (nowS - lastAt >= 0.18);
      if (allowBlip) rtBlip._shieldBlipLastAtS = nowS;
    } else if (rtBlip && Number.isFinite(nowTick)) {
      const lastTick = rtBlip._shieldBlipLastTick;
      allowBlip = !Number.isFinite(lastTick) || nowTick < lastTick || (nowTick - lastTick >= 11);
      if (allowBlip) rtBlip._shieldBlipLastTick = nowTick;
    }
    if (allowBlip) this.play('sfx_ui_error', { gain: 0.8 });
  },

  _onDamage(p) { return combatHandlers._onDamage(this, p); },

  // Rank delays are part of the same pass. Collect the closest flare of
  // the lead rank before scheduling its voice, regardless of event order.
  _drainWaspPasses() {
    const wings = this.rt._waspPasses;
    for (const [wing, pass] of wings) {
      const age = this.state.simTime - pass.start;
      if (age < 0 || age >= 1.25) { wings.delete(wing); continue; }
      if (!pass.pending) continue;
      pass.pending = false;
      const ship = this.state.entities.get(pass.id);
      if (age > 0.25 || !ship?.pos || ship.alive === false || ship.occupantGeneration !== pass.generation) continue;
      this.play('sfx_wasp_pass', { entityId: ship.id, position: ship.pos, velocity: ship.vel, gain: 0.54, captionOwned: true });
    }
  },

  _onCutoffScreenAudio(p) { return combatHandlers._onCutoffScreenAudio(this, p); },

  _onDoctrineTelegraphAudio(p) { return combatHandlers._onDoctrineTelegraphAudio(this, p); },

  _onEncounterTelegraphAudio(p) { return bossesHandlers._onEncounterTelegraphAudio(this, p); },

  _onEncounterResolvedAudio(p) { return bossesHandlers._onEncounterResolvedAudio(this, p); },

  // SF-297: the committed-clear exhale. One soft authored settle (the descending filtered sine
  // already in the recipe book — no new sample, no banner, no toast): the release of pressure is
  // audible breathing room, and the settle path deliberately ducks nothing. Incoming-fire alarms
  // and priority cues keep their lanes, so a genuine clear never silences a live warning.
  _onCommittedClearRelease() { return combatHandlers._onCommittedClearRelease(this); },

  _onDiscoveryUnlocked(p) { return worldHandlers._onDiscoveryUnlocked(this, p); },

  // The historic-wreck bearing fix is the discovery loop's payoff beat — the rumor bought, the
  // ring swept, the position fixed — and its HISTORIC WRECK LOCATED plate was silent while the
  // same plate's POI path answered with the motif. The wreck fix is that plate, so it speaks
  // with the same voice: reuse the plate motif rather than a second discovery fanfare. Same
  // never-repeat discipline as _onPoiDiscovered: the emitter gates on the record phase, this
  // Set keeps a re-emitted row from re-ringing.
  _onUniqueWreckBearingFixed(p) { return worldHandlers._onUniqueWreckBearingFixed(this, p); },

  // INST-18: a point of interest resolving on the scope is the authored wonder beat — the
  // fifth-sweep recipe was bound and never once played. Emitters already gate once-per-POI on
  // the persisted discovery record; this Set is the listener's own never-repeat so a re-emitted
  // row cannot re-ring. One reveal per tick coalesces a survey sweep into a single find. A POI
  // whose record already shows an identification or investigation belongs to the bigger plate
  // motif (world.js sets those flags before it emits), so the reveal yields rather than stacks.
  _onPoiDiscovered(p) { return worldHandlers._onPoiDiscovered(this, p); },

  /**
   * One asteroid-contact chip per target across `_onHit` and `_onDamage`. The projectile chip is
   * inline; the material layer voice is presentation-deferred, so under a catch-up frame the same
   * rock contact can arrive after `state.tick` advanced — or after the rock was destroyed and
   * removed. The claim therefore keys on TARGET + contact position + (same tick, or a short
   * wall-clock window for a deferred drain), never on a live `entity.type`. Same tick is always
   * the same contact, so scheduler delay cannot split one dispatch into two voices. Whichever
   * owner speaks first claims the target; the other yields. Ships never call this: their 40 ms
   * layer gate in `_onDamage` stays the only floor, so two different layer contacts on one hull
   * in a tick still each speak.
   */
  _claimImpactVoice(targetId, nowMs, pos, owner) { return combatHandlers._claimImpactVoice(this, targetId, nowMs, pos, owner); },

  // Did `_onHit` already speak for this target and contact point? Used by the deferred damage
  // handler when the asteroid is no longer in `state.entities` (destroyed by the same shot).
  _impactVoiceWasRock(targetId, nowMs, pos) { return combatHandlers._impactVoiceWasRock(this, targetId, nowMs, pos); },

  // The same physical contact reports the same point. A distant point on a recycled id is a
  // different contact. Missing coordinates fail open (assume same) so a stripped receipt still
  // keeps the one-voice law.
  _impactVoiceSameContact(mark, pos) { return combatHandlers._impactVoiceSameContact(this, mark, pos); },

  // One voice per contact.
  // The pair+tick window collapses a sustained grind's repeat receipts: the same pair can
  // re-contact every tick while pinned, and re-arms only after the cooldown, unless the new
  // contact is meaningfully harder (the same escalation law the feel hit-stop uses).
  _admitCollisionCue(p) { return combatHandlers._admitCollisionCue(this, p); },

  _onFloorLanding(p) { return combatHandlers._onFloorLanding(this, p); },

  _onCollision(p) { return combatHandlers._onCollision(this, p); },

  _onOpticContact(p) { return combatHandlers._onOpticContact(this, p); },

  _onOpticRekindled(p) { return combatHandlers._onOpticRekindled(this, p); },

  _onKilled(p, mass) { return combatHandlers._onKilled(this, p, mass); },

  _onDestroyed(p) { return combatHandlers._onDestroyed(this, p); },

  // =========================================================================
  // Psychoacoustic drama layer — runtime
  // =========================================================================

  /**
   * Hostile round crossed the player's near-miss tube. Physics already dedupes per projectile and
   * gates by target/team; audio owns the supersonic whip-crack layered over the wide presentation
   * whoosh. Positioned at the crossing point so the crack lands on the correct ear.
   */
  _onNearMissAudio(p) { return combatHandlers._onNearMissAudio(this, p); },

  /**
   * Start a breathless-moment envelope. A live hush keeps its floor: a new envelope replaces it
   * only when it digs deeper than the world currently sits, or extends the moment at depth.
   */
  _triggerHush(input = {}) {
    const rt = this.rt;
    if (!rt) return;
    const listener = this._playerPos();
    const pos = input.pos;
    const distance = pos && Number.isFinite(pos.x) && Number.isFinite(pos.z) && listener
      ? Math.hypot(pos.x - listener.x, pos.z - listener.z)
      : null;
    const nowMs = this._wallClockMs();
    const env = resolveHushEnvelope({ kind: input.kind, distance }, nowMs);
    if (!env) return;
    const cur = rt._hush;
    if (cur) {
      const curState = hushGainAt(cur, nowMs);
      if (!curState.done) {
        const deeper = env.depth < curState.gain - 0.001;
        const extendsAtDepth = env.depth <= cur.depth + 0.001 && env.endMs > (cur.endMs || 0);
        if (!deeper && !extendsAtDepth) return;
      }
    }
    rt._hush = env;
  },

  /** Current hush multiplier (1 = world open). Evaluated per frame inside _applySettings. */
  _hushGainFor(nowMs) {
    const rt = this.rt;
    const env = rt && rt._hush;
    if (!env) return 1;
    const scratch = rt._hushScratch || (rt._hushScratch = {});
    const r = hushGainAt(env, nowMs, scratch);
    if (r.done) rt._hush = null;
    return r.gain;
  },

  /**
   * Capacitor anticipation: combat:fire is a post-shot receipt, so the heavy mount's spool is
   * scheduled against its fresh cooldown — the whine crests as the capacitor tops off, then a
   * small ready tick marks the trigger live again. NPC heavies get the same treatment at
   * distance. One spool at a time: a battery of heavies shares the anticipation.
   */
  _maybeChargeWhine(p, owner) { return combatHandlers._maybeChargeWhine(this, p, owner); },

  /** Release the pending railgun spool voices: pending ones stop before they are heard,
   *  sounding ones fade through the dying list. Safe on stale or stub voices. */
  _releaseRailgunSpool() {
    const rt = this.rt;
    if (!rt || !rt._railgunSpoolVoices) return;
    const voices = rt._railgunSpoolVoices;
    rt._railgunSpoolVoices = null;
    rt._railgunSpoolOwnerId = null;
    rt._railgunSpoolWeaponId = null;
    for (const v of voices) {
      if (!v || v._stopped) continue;
      v._stopped = true;
      try {
        const pending = rt._pendingVoices;
        const pi = Array.isArray(pending) ? pending.indexOf(v) : -1;
        if (pi >= 0) { pending.splice(pi, 1); this._stopVoiceNow(v); continue; }
        const vi = Array.isArray(rt.voices) ? rt.voices.indexOf(v) : -1;
        if (vi >= 0) this._dropVoiceAt(vi);
        else this._stopVoiceNow(v);
      } catch (_) {}
    }
  },

  /** Cancelled charge: release the spool and sag flat — never the full-rate release body. */
  _sagRailgunSpool(payload) {
    const rt = this.rt;
    if (!rt || rt.ctx?.currentTime >= rt._chargeWhineUntilS || !railgunSpoolSags(payload, rt._railgunSpoolOwnerId, rt._railgunSpoolWeaponId)) return false;
    this._releaseRailgunSpool();
    rt._chargeWhineUntilS = 0;
    this.play(RAILGUN_SPOOL.sagRecipeId, { gain: RAILGUN_SPOOL.sagGain });
    return true;
  },

  /**
   * Per-frame hull-breach acoustics. Reads the player hull each frame (pure read), keeps the
   * engage/release hysteresis, smooths the muffle intensity, and writes at most one
   * setTargetAtTime per bus filter when the target has moved ~2%. No per-frame allocation —
   * the bed nodes and the filter list are built once with the graph.
   */
  _updateHullBreach(now, dt) { return engineBedUpdates._updateHullBreach(this, now, dt); },

  /** Lazily build the conducted-rumble bed (slowed noise through a deep low-pass + a 34 Hz sub). */
  _ensureBreachBed() { return engineBedUpdates._ensureBreachBed(this); },

  /**
   * Dead trigger: a fire press that cannot produce a shot (every mount cooling down, capacitor
   * dry, overheated, venting, unarmed, or docked) gets one solenoid clack on the press edge.
   * Held fire does not repeat it — the edge is the complaint.
   */
  _updateDryFire() { return engineBedUpdates._updateDryFire(this); },

  // Hull-burst overhaul slice A (combat.arcadeLoot): combat ore a full hold refuses pays credits
  // instead of floating. It has no accepted pickup:collected to chime on, so it rides the SAME
  // ladder: refused-ore payouts in a row climb the scoop chime exactly like accepted pickups do.
  _onOverflowConverted(p) { return worldHandlers._onOverflowConverted(this, p); },

  // A fractional gap can refuse a whole unit before exact fill. Remember that footprint
  // until a cargo change frees enough room; refusal receipts and cue aliases share one latch.
  _onPickupHoldChanged(refusal = null) { return worldHandlers._onPickupHoldChanged(this, refusal); },

  // Cargo scoop magnet-latch: every collected pickup seats with a thunk-whir, and pickups caught
  // in a row climb a stepped chime ladder (bloop… bleep… ting). The ladder lives on rt so tab
  // switches cannot wedge a stale high note; it resets after a short quiet, not on a wall clock.
  _onPickupCollected(p) { return worldHandlers._onPickupCollected(this, p); },

  // Loot magnet (mod_loot_magnet_s): a pod drifting into the ring gets one soft catch ping —
  // deliberately OFF the scoop ladder; pickup:collected still owns the seat sound when the pod
  // is actually claimed. Emitted once per pod id per sector window, so this can never ladder.
  _onMagnetCaptured(p) { return powersHandlers._onMagnetCaptured(this, p); },

  // Stunt chain: each player trick plucks one in-mode step up the
  // diatonic ladder, read from the combo's own link count (state.stunts.combo.acts — the act
  // is committed before stunt:trickDetected lands). trickAmended upgrades the same link and
  // never reaches this handler; stunt:bridge plays nothing (the near-miss bark already speaks).
  _onStuntTrickDetected(trick) { return swarmHandlers._onStuntTrickDetected(this, trick); },

  _onStuntStyleBanked(bank) { return swarmHandlers._onStuntStyleBanked(this, bank); },

  _stuntGridTime(now, stride = 1) {
    const rt = this.rt;
    const bpm = stuntScoreBpm(rt.musicState);
    const key = rt.musicState === 'combat' ? 'C' : rt.musicState === 'tense' ? 'B' : rt.musicState === 'docked' ? 'D' : 'A';
    const stem = rt.stems && rt.stems[key];
    const anchor = stem && typeof stem.nextBoundary === 'function' ? stem.nextBoundary(1) : 0;
    return stuntGridTime(now, anchor, bpm, stride);
  },

  _stuntScoreLift() {
    const rt = this.rt;
    const combo = this.state && this.state.stunts && this.state.stunts.combo;
    const active = combo && Array.isArray(combo.acts) ? combo.acts.length : 0;
    const now = rt.ctx ? rt.ctx.currentTime : 0;
    const tail = rt._stuntLiftUntil > now ? (rt._stuntLift || 0) * Math.min(1, (rt._stuntLiftUntil - now) / 1.2) : 0;
    const heatLevel = Number.isFinite(rt._scoreHeatLevel) ? rt._scoreHeatLevel : heatLevelFor(this.state?.player?.heat || 0);
    return Math.max(swarmChainLift(rt._swarmChain), swarmChainLift(active), tail, heatScoreLift(heatLevel));
  },

  _tickStuntFuse() {
    const rt = this.rt;
    const combo = this.state && this.state.stunts && this.state.stunts.combo;
    const remaining = combo ? (combo.deadlineTick - this.state.tick) / 60 : -1;
    if (!combo || !combo.activeCount || remaining <= 0 || remaining > 1) {
      rt._stuntFuseKey = null;
      return;
    }
    const now = rt.ctx.currentTime;
    const t = this._stuntGridTime(now, remaining > 0.6 ? 4 : remaining > 0.25 ? 2 : 1);
    if (t - now >= remaining) return;
    const key = `${combo.deadlineTick}:${Math.round(t * 10000)}`;
    if (rt._stuntFuseKey === key) return;
    rt._stuntFuseKey = key;
    this.play('sfx_stunt_link', {
      gain: 0.12 + (1 - remaining) * 0.08, rate: this._noteFreq('E', 5) / 880,
      startTime: t, lockRate: true,
    });
  },

  // Cargo jettison (HUD cargo panel → cargo.dumpCargo): pods leaving the hold are a world act
  // with their own authored voice. FB-073: sfx_cargo_jettison shares the massline kick's
  // dash_punch sample binding at rate 0.8 — the old sfx_massline_jettison borrow and its flag
  // double-guard are gone; this handler is the single voice on every route. jettisonImpulse's
  // audio:cue stays physics-adjacent and unmapped (AUDIO_CUE_TO_RECIPE has no jettisonKick row),
  // so the kick cue resolves to silence rather than stacking a second hit.
  // The receipt carries no position — a dump always happens at the dumping ship's hull, and
  // non-positional play() already reads as ship-local.
  _onCargoJettisoned(p) { return powersHandlers._onCargoJettisoned(this, p); },

  // FB-142 — the planet verbs' voices (PLANET_EVENT_AUDIO). Off-transitions speak in the same
  // voice closing down (rate/gain dropped), the plunge ring climbs its stage ladder, and a
  // foreign ship's plunge answers positionally at its hull — never the player's local alarm.
  // Denial rides the capacity-refusal recipe; it never borrows a toast tone.
  _onPlanetVerb(name, p) { return worldHandlers._onPlanetVerb(this, name, p); },

  // ECON-03 — `economy:tradeFailed` (economy.js handleTrade) is the one refusal event the counter
  // speaks. A stable id per reason means rapid re-presses REPLACE the line on the voice floor
  // instead of stacking refusals.
  _onTradeFailed(p) { return worldHandlers._onTradeFailed(this, p); },

  // CX-181 §6 — the gatehouse door reveal's three receipts, one authored voice per phase:
  // `lamp` the two-note klaxon, `grind` the heavy 0.9 s slide, `open` the leaves' seat-thud.
  // `position` carries distance attenuation, hearing cull, occlusion and the shared camera-frame pan.
  _onFoundryGate(p) { return worldHandlers._onFoundryGate(this, p); },

  // LOOK-6 — the start press (and the round crusher) speaks on its own phase edges. Warning: the
  // hydraulic release hiss, pitched down into a heavy machine. Surge: the heavy station impact
  // sample at its asset gain riding a 60 Hz sine thump, as one voice. Calm is silent. Positional
  // at the press, heard within FOUNDRY_PRESS_HEARING_WU, and one voice per press at a time: a new
  // edge cuts the press's previous voice instead of stacking on it.
  _onFoundryPress(p) { return worldHandlers._onFoundryPress(this, p); },

  // fh2-feel-environment-environment-verb-sounds: the crushing machine speaks on the kill
  // receipt, at the victim. combat:crushed (survivalArena._crushBody) carries the toy id and
  // nothing else positional, so the voice sits on the victim's own point. A receipt from a toy
  // that is no killing machine (a plate the player slammed) keeps the generic room-kill voice.
  _onMachineCrushed(p) { return worldHandlers._onMachineCrushed(this, p); },

  // The crane siren warns for the 2 s the amber drop-zone light burns — the sound is the cue to
  // time a throw (or leave the zone). Warning-class so it cuts the mix like the gate klaxon.
  _onCraneWarning(p) { return worldHandlers._onCraneWarning(this, p); },

  // The billet lands: a deep thud with the floor ringing, at the drop point.
  _onCraneDrop(p) { return worldHandlers._onCraneDrop(this, p); },

  // The trolley pushes out of the hoist house with the next load: its whistle runs toward the drop.
  _onCraneLoad(p) { return worldHandlers._onCraneLoad(this, p); },

  // A billet past the crane's deck limit melts where it lies: the furnace's roar, quieter.
  _onBilletReclaimed(p) { return worldHandlers._onBilletReclaimed(this, p); },

  // One electric crack per Arc Coil discharge. Charged (on the pilot's line) is the full strike;
  // dormant is the same crack pitched down and quieter, as the borrowed shield voices were.
  _onCoilStrike(p) { return worldHandlers._onCoilStrike(this, p); },

  // The rock calving's two audible beats, keyed off the chain's own receipts. One family: groan
  // (the seam flexing before the split) and calve (the split). The chain announces phase 0 through
  // the event_start receipt and later phases through phase transitions, so both kinds map here.
  // Everything else the chain emits stays on the lamp/text channels.
  _onCeresCausalChain(p) { return worldHandlers._onCeresCausalChain(this, p); },

  _ceresCausalActorPosition(actorSlotIds) { return worldHandlers._ceresCausalActorPosition(this, actorSlotIds); },

  _onCeresWorkAction(p) { return worldHandlers._onCeresWorkAction(this, p); },

  _resetPitCues(lost = false) {
    const rt = this.rt;
    rt._pitLost = lost;
    rt._playerResidue = null;
    rt._bossClearAt = 0;
    rt._pendingClear = null;
    rt._championFight = null;
    this._releaseMixVoice('_championVoice');
    this._releaseMixVoice('_bossFallVoice');
    this._releaseMixVoice('_roundClearVoice');
  },

  _onChampionAct(p) { return bossesHandlers._onChampionAct(this, p); },

  _onPlayerDeath(p) { return combatHandlers._onPlayerDeath(this, p); },

  _onPlayerRespawn(p) { return combatHandlers._onPlayerRespawn(this, p); },

  _emitNamedCaption(text, opts = {}) {
    if (!text) return;
    this._emitPresentationCaption(text, { channel: 'cue', ...opts });
  },

  _voiceNowS() {
    return this.rt && this.rt.ctx
      ? this.rt.ctx.currentTime
      : Math.max(0, Number(this.state && this.state.simTime) || 0);
  },

  // SEED-SE-02: remember the mission stinger this handler just played so the comms
  // outcome line's identical stinger (arriving via audio:cue/_onCue) does not double it.
  _stampMissionVoice(recipeId) {
    if (!this.rt || !recipeId) return;
    const stamps = this.rt._missionVoiceStamps || (this.rt._missionVoiceStamps = {});
    stamps[recipeId] = this._voiceNowS();
  },

  _missionVoiceRecentlyPlayed(recipeId, nowS) { return uiHandlers._missionVoiceRecentlyPlayed(this, recipeId, nowS); },

  // DEMO-ADV-2 (item 2): the opening's throw lesson is one voice. A deed earned BY that throw (the
  // lesson rock is a hull thrown with the Line — "Light Ships Are Ammunition") used to speak its
  // caption and fanfare over the sentence asking for the throw. The payoff is held and played once
  // when the throw lands, checked on the audio frame (the same clock the one-shots ride).
  //
  // Review (DEMO-ADV-2-R2): the hold keyed off `rescue.current === 'swing'`, which onboarding
  // clears in the SAME dispatch that earns the deed — so `achievement:unlocked` reached this
  // listener with the lesson already closed and the caption spoke anyway. The wait now outlasts
  // that clear: it ends when the instruction asking for the throw has left the tracker (the rail's
  // next tick, ~0.2 s later), which is the moment the payoff is no longer talking over it.
  _holdForOpeningThrow(play) {
    const rt = this.rt;
    if (!rt || rt._destroyed) return false;
    if (!openingThrowPayoffWait(this.state)) return false;
    const held = rt._openingPayoffs || (rt._openingPayoffs = []);
    // Every payoff the beat is owed still speaks, once, after the throw. A deed and the level it
    // paid are different facts; dropping one to "keep it to one line" would lose the other.
    if (held.length >= OPENING_PAYOFF_HOLD_CAP) held.shift();
    held.push({ play, atWall: typeof performance !== 'undefined' ? performance.now() : Date.now() });
    return true;
  },

  /** Replay held opening payoffs once the throw lesson has closed. Called from the audio frame. */
  _drainOpeningPayoffs() {
    const rt = this.rt;
    const held = rt && rt._openingPayoffs;
    if (!held || !held.length) return;
    const closed = !openingThrowPayoffWait(this.state);
    const nowWall = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const keep = [];
    for (const rec of held) {
      // The beat it belonged to is gone: a payoff held this long is history, not a receipt.
      if (nowWall - rec.atWall > OPENING_PAYOFF_HOLD_MS) continue;
      if (!closed) { keep.push(rec); continue; }
      try { rec.play(); } catch (_) {}
    }
    held.length = 0;
    for (const rec of keep) held.push(rec);
  },

  _captionFieldLife(event) {
    const cap = fieldLifeCaption(event);
    if (!cap) return;
    this._emitNamedCaption(cap.text, { assertive: cap.assertive });
  },

  _onAnchorSnare(p) { return powersHandlers._onAnchorSnare(this, p); },

  // =========================================================================
  // The mine's voice — runtime (PQ-130.08, law §5/§8/§9/§11.9)
  // =========================================================================

  /** Recompute + cache the pause/bed decision. One call site for the whole rule. */
  _refreshMineIntent() {
    const rt = this.rt;
    const ui = this.state && this.state.ui;
    const scratch = rt && (rt._mineIntentInput || (rt._mineIntentInput = {}));
    const input = scratch || {};
    input.screenStack = ui && ui.screenStack;
    input.paused = !!(rt && rt._paused);
    input.muted = this._isMuted();
    const top = input.screenStack?.at(-1);
    // Keep the clear cadence under the hand, but never under Settings or Pause.
    input.titleScreen = top === 'crucibleResults' || top === 'crucible'
      || (rt?._pitRound?.cleared && (top === 'crucibleDraft' || top === 'crucibleRefit' || top === 'pilotCards'))
      || (input.screenStack?.length === 1 && TITLE_MUSIC_SCREENS.has(top));
    const intent = resolveMineAudioIntent(input, rt ? rt._mineIntent : undefined);
    if (rt) { rt._mineIntent = intent; rt._wantMineBed = intent.bedActive; }
    return intent;
  },

  /** True while screen `drill` owns the soundscape (front or behind a menu). */
  _mineOwnsEar() {
    const rt = this.rt;
    if (!rt) return false;
    return this._refreshMineIntent().mineActive;
  },

  _resetMineRuntime() {
    const rt = this.rt;
    if (!rt) return;
    if (rt._mineArbiter) rt._mineArbiter.reset();
    rt._mineHeatCritical = false;
    rt._mineMachineState = Object.create(null);
  },

  /**
   * Per-frame driver. Runs OUTSIDE the paused gate in `_frame` because the mine screen pauses the
   * world sim and its soundscape is precisely what must survive that pause.
   */
  _updateMine(dt, now) { return mineUpdates._updateMine(this, dt, now); },

  /**
   * Write a mine AudioParam only when its target actually moved. `setTargetAtTime` is memoryless —
   * it is an exponential approach to a target, not a re-anchored ramp — so skipping an identical
   * re-issue is provably a no-op on the audible signal (unlike the linear glide in `_applySettings`,
   * which has to re-apply inside its window). Without this the bed + grind would insert nine
   * automation events per frame for the whole time the player is in the rock.
   */
  _mineParam(param, target, t, tc) {
    if (!param) return;
    const last = param._mineLast;
    if (last !== undefined && Math.abs(last - target) < 1e-4) return;
    param._mineLast = target;
    try { param.setTargetAtTime(target, t, tc); } catch (_) {}
  },

  /**
   * Same write-on-change gate as `_mineParam`, for the non-mine continuous beds
   * (engine hum, slipstream, grind, ducking). `setTargetAtTime` is memoryless, so
   * skipping a re-issue of an unchanged target is provably a no-op on the signal;
   * without the gate these paths insert ~10 automation events every rAF frame.
   */
  _setParam(param, target, t, tc) {
    if (!param) return;
    const last = param._sfParamLast;
    if (last !== undefined && Math.abs(last - target) < 1e-4) return;
    param._sfParamLast = target;
    try { param.setTargetAtTime(target, t, tc); } catch (_) {}
  },

  /** Deterministic-enough presentation RNG (LCG). Never touches sim state. */
  _mineRand() {
    const rt = this.rt;
    const bed = rt && rt._mineBed;
    if (!bed) return 0.5;
    bed.rngState = (bed.rngState * 1664525 + 1013904223) >>> 0;
    return bed.rngState / 4294967296;
  },

  _ensureMineBed(t) { return mineUpdates._ensureMineBed(this, t); },

  /** One distant settling creak: a resonant band swept downward through the rock. */
  _mineCreak(t) { return mineUpdates._mineCreak(this, t); },

  _ensureMineGrind() { return mineUpdates._ensureMineGrind(this); },

  _applyMineGrind(mix, grindDuck, t) { return mineUpdates._applyMineGrind(this, mix, grindDuck, t); },

  /**
   * Heat is continuous, not an event: drill.js emits no "critical" receipt and the text-matching
   * warn classifier never matches its live strings. Derive the two edges the law names.
   */
  _updateMineHeat(d) { return mineUpdates._updateMineHeat(this, d); },

  /** Cue entry point: arbitration first, then one synthesized voice. */
  _onMineCue(key, payload, opts) { return worldHandlers._onMineCue(this, key, payload, opts); },

  // --- synthesis helpers (all voices land on rt._mineCueGain -> mineBus -> ambientBus) ---
  _mineTone(t0, spec) {
    const rt = this.rt, ctx = rt.ctx;
    const o = ctx.createOscillator();
    o.type = spec.type || 'sine';
    const g = ctx.createGain();
    const dur = spec.dur || 0.2;
    const attack = spec.attack == null ? 0.006 : spec.attack;
    const dest = rt._mineCueGain;
    const nodes = [o, g];
    if (spec.filter) {
      const f = ctx.createBiquadFilter();
      f.type = spec.filter;
      f.frequency.value = spec.filterHz || 800;
      f.Q.value = spec.filterQ == null ? 1 : spec.filterQ;
      g.connect(f); f.connect(dest); nodes.push(f);
    } else {
      g.connect(rt._mineCueGain);
    }
    o.connect(g);
    try {
      o.frequency.setValueAtTime(spec.f0, t0);
      if (spec.f1 && spec.f1 !== spec.f0) o.frequency.exponentialRampToValueAtTime(Math.max(12, spec.f1), t0 + dur);
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.linearRampToValueAtTime(Math.max(0.0002, spec.peak), t0 + attack);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    } catch (_) {}
    try { o.start(t0); o.stop(t0 + dur + 0.02); } catch (_) {}
    rt._mineVoices.push({ nodes, stopAt: t0 + dur + 0.08 });
  },

  _mineNoise(t0, spec) {
    const rt = this.rt, ctx = rt.ctx;
    const s = ctx.createBufferSource();
    s.buffer = getNoiseBuffer(ctx, rt._caches);
    s.loop = true;
    if (spec.rate) s.playbackRate.value = spec.rate;
    const f = ctx.createBiquadFilter();
    f.type = spec.filter || 'bandpass';
    f.Q.value = spec.Q == null ? 1 : spec.Q;
    const g = ctx.createGain();
    const dur = spec.dur || 0.2;
    const attack = spec.attack == null ? 0.005 : spec.attack;
    s.connect(f); f.connect(g); g.connect(rt._mineCueGain);
    try {
      f.frequency.setValueAtTime(spec.f0, t0);
      if (spec.f1 && spec.f1 !== spec.f0) f.frequency.exponentialRampToValueAtTime(Math.max(40, spec.f1), t0 + dur);
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.linearRampToValueAtTime(Math.max(0.0002, spec.peak), t0 + attack);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    } catch (_) {}
    try { s.start(t0); s.stop(t0 + dur + 0.02); } catch (_) {}
    rt._mineVoices.push({ nodes: [s, f, g], stopAt: t0 + dur + 0.08 });
  },

  /**
   * One branch per law §5 "what you hear" phrase. Everything is procedural: no sample files, no
   * manifest entry, no licensing. Peaks are the cue table's, already ducked by the arbiter, and
   * they land on the ambient bus, so they sit in the same window as the shipped mining recipes.
   */
  _synthMineCue(key, t, gain, opts) { return worldHandlers._synthMineCue(this, key, t, gain, opts); },

  _gcMineVoices(now) { return mineUpdates._gcMineVoices(this, now); },

  /** Retract: fade the whole soundscape out (law §9) and drop the graph. */
  _stopMine(t) { return mineUpdates._stopMine(this, t); },

  /** Forget every cached param target so a re-entered mine re-asserts its whole mix. */
  _forgetMineParamCache() { return mineUpdates._forgetMineParamCache(this); },

  _teardownMine() {
    const rt = this.rt;
    if (!rt) return;
    const drop = (nodes) => { for (const n of nodes || []) { try { n.stop(); } catch (_) {} try { n.disconnect(); } catch (_) {} } };
    if (rt._mineBed) drop(rt._mineBed.nodes);
    if (rt._mineGrind) for (const name of MINE_GRIND_LAYERS) drop(rt._mineGrind[name] && rt._mineGrind[name].nodes);
    for (const v of rt._mineVoices || []) drop(v.nodes);
    rt._mineBed = null; rt._mineGrind = null; rt._mineVoices = [];
    rt._wantMineBed = false;
    this._resetMineRuntime();
  },

  _onMiningStart(p) { return worldHandlers._onMiningStart(this, p); },

  _onMiningStop(p) { return worldHandlers._onMiningStop(this, p); },

  _onMiningTick(p) { return worldHandlers._onMiningTick(this, p); },

  _updateDrillGrind() { return mineUpdates._updateDrillGrind(this); },

  /**
   * HAZARD-TOW-1 — the smallest external sustained-loop API: start a loop by an owner id, or stop
   * it by passing null. The id names the OWNER (a hazard coil), not the recipe, so two coils never
   * share a voice. `trackId` follows a live entity, so a towed coil's hum pans with it and the loop
   * releases itself when the body is gone. Nothing here writes gameplay state.
   */
  setSustainedLoop(id, spec) {
    if (id == null || id === '') return null;
    const key = `sustained_${id}`;
    const loops = this.rt && this.rt.loops;
    if (!loops) return null;
    const current = loops[key];
    if (!spec || spec.on === false) {
      if (current) { this._endLoopVoice(current); delete loops[key]; }
      return null;
    }
    const recipeId = spec.recipeId || null;
    if (!recipeId) return null;
    if (current && current.recipeId === recipeId) return current;
    if (current) { this._endLoopVoice(current); delete loops[key]; }
    const v = this._startLoopVoice(recipeId, spec.position || null,
      spec.gain == null ? 0.4 : spec.gain, {
        trackId: spec.trackId != null ? spec.trackId : null,
        busName: spec.busName || 'sfx',
        rate: spec.rate,
      });
    if (v) loops[key] = v;
    return v;
  },

  _startLoopVoice(recipeId, position, gain, options = {}) {
    const rt = this.rt, ctx = rt.ctx;
    // rt._paused: no sustained world loop may start under a pause/menu veil — every caller's
    // desire flag survives and the sim owner re-arms the loop on resume.
    if (rt._lifecycleSuspended || rt._paused || !ctx || ctx.state !== 'running') return null;
    const recipe = AUDIO_RECIPE_BY_ID[recipeId];
    if (!recipe) return null;
    const entity = options.entity || null;
    const remoteEngine = recipeId === 'sfx_engine_thrust';
    const follow = options.follow === true || options.trackId != null;
    // A sustained loop normally belongs to its recipe's bus. A caller may override when the same
    // recipe is used in a different room (INST-13: the station bed is ambient, not the flight engine).
    const busName = options.busName || getBusForRecipe(recipe, recipeId);
    // UI/combat voices are intentionally not hidden by residency: a player-facing warning or a
    // nearby combat receipt must remain audible. Continuous remote engine/ambient loops, however,
    // must not keep scheduling AudioParam work once their owner leaves the active audio set.
    if (entity && busName !== 'ui' && busName !== 'combat') {
      _exactAudioOpts.playerId = this.state && this.state.playerId;
      const needsExact = remoteEngine ? remoteEngineNeedsExactAudio : entityNeedsExactAudio;
      if (!needsExact(entity, _exactAudioOpts)) return null;
    }
    let att = 1, pan = 0;
    let startDist = 0;
    if (position) {
      if (!Number.isFinite(position.x) || !Number.isFinite(position.z)) return null;
      const pp = this._playerPos();
      const d = Math.hypot(position.x - pp.x, position.z - pp.z);
      startDist = d;
      // A positioned loop past hearing attenuates to the silent floor on every mix term — the
      // node graph would render silence. Same cull law play() already applies to one-shots.
      if (d > D_FAR) return null;
      att = clamp(1 - (d - D_NEAR) / (D_FAR - D_NEAR), 0, 1); att *= att;
      pan = cameraFramePan(position.x, pp.x);
    }
    // Loops have their own pool: a one-shot crowd can never refuse a loop, and a loop never
    // takes a one-shot slot. Only the loop pool's own cap applies, ranked by live audibility.
    // Shared-bus reconciliation: loops must hit the same per-bus gains as one-shots
    // (combat slider, ambient sidechain duck, engine bus, etc.). Never bypass onto sfxBus.
    let targetBus = rt.sfxBus;
    if (busName === 'engine') targetBus = rt.engineBus || rt.sfxBus;
    else if (busName === 'ambient') targetBus = rt.ambientBus || rt.sfxBus;
    else if (busName === 'combat') targetBus = rt.combatBus || rt.sfxBus;
    else if (busName === 'ui') targetBus = rt.uiBus || rt.sfxBus;
    else if (busName === 'comms') targetBus = rt.commsBus || rt.sfxBus;

    // Mining tracks its target throughout the hold. Its recipe already receives the authored
    // level here; the outer voice gain must carry distance only, or position updates multiply
    // that level a second time and make the cutter almost inaudible.
    const miningBeam = recipeId === 'sfx_mining_beam';
    const baseGain = this._ampFor(recipe) * (gain == null ? 1 : gain);
    const peak = Math.min(1, baseGain * (miningBeam ? 1 : att));
    // The loop pool is independent of the one-shot pool. A loop is refused only when every
    // loop slot holds a MORE audible loop; then the quietest one yields (10 ms fade).
    const mixFamily = mixVoiceFamily(recipeId, recipe, busName, options);
    const liveLoops = [];
    let used = 0;
    for (const voice of rt.loopVoices || []) {
      if (!voice || voice._stopped) continue;
      liveLoops.push(voice);
      if (voice.mixFamily === mixFamily) used++;
    }
    for (const voice of rt.voices || []) if (!voice._stopped && voice.mixFamily === mixFamily) used++;
    const loopCap = Math.max(1, Number(this._voicePools().loop) || DEFAULT_VOICE_POOLS.loop);
    // Ranked for the steal search only; the voice's own _audibility below stays the raw score
    // the 20 Hz pass and the mute/cull paths read. An audible sustained beam outranks ambient
    // and field loops; a beam at the silent floor earns no boost and is refused/yields as before.
    const rawAudibility = Math.min(1, baseGain * att);
    const audibility = loopRankScore(rawAudibility, recipe.loopPriority === 'beam');
    while (liveLoops.length >= loopCap || used >= MIX_VOICE_CAPS[mixFamily]) {
      const candidates = used >= MIX_VOICE_CAPS[mixFamily] ? liveLoops.filter(v => v.mixFamily === mixFamily) : liveLoops;
      const victim = this._leastAudibleLoop(candidates, audibility, startDist);
      if (!victim) return null;
      if (victim.mixFamily === mixFamily) used--;
      this._dropLoopVoice(victim, ctx.currentTime);
      liveLoops.splice(liveLoops.indexOf(victim), 1);
    }
    // Only an admitted loop mints the panner, so a refusal leaves no dangling node.
    let dest = targetBus;
    let panner = null;
    if ((pan !== 0 || follow) && ctx.createStereoPanner) {
      panner = ctx.createStereoPanner();
      panner.pan.value = pan;
      panner.connect(targetBus);
      dest = panner;
    }
    // PQ-158.00 hybrid loop: resident sample body + live synth layer, released together.
    const sampleBinding = rt._samples ? resolveSampleBinding(recipeId) : null;
    const sampleBuffer = sampleBinding ? rt._samples.acquire(sampleBinding.sampleId) : null;
    const loopSynthPeak = Math.max(0.02, sampleBuffer ? peak * (1 - sampleBinding.share) : peak);
    const baseLoopRate = options.rate || 1;
    const loopRate = baseLoopRate
      * (isPhysicalAudioBus(busName) ? (rt._bulletTimePitch || 1) : 1);
    // Keep the thrust timbre, but sustain its synth layer for the whole flyby.
    const loopRecipe = remoteEngine ? { ...recipe, type: 'continuous_noise' } : recipe;
    const v = playRecipe(ctx, loopRecipe, dest, {
      peakGain: loopSynthPeak,
      rate: loopRate,
      lockRate: options.lockRate === true,
      id: rt._nextVoiceId++,
    }, rt._caches);
    v._panner = panner;
    v._baseGain = miningBeam ? 1 : baseGain;
    v._audibilityBase = baseGain;
    v._audibility = rawAudibility;
    v._beamLoopPriority = recipe.loopPriority === 'beam';
    if (miningBeam) v.gain.gain.value = att;
    v.busName = busName;
    v.recipeId = recipeId;
    v.mixFamily = mixFamily;
    v.loop = true;
    v.baseRate = baseLoopRate;
    v._baseLoopRate = baseLoopRate;
    if (remoteEngine) v._remoteEngine = true;
    if (entity) v._trackEntity = entity;
    if (position) {
      v._loopPos = { x: position.x, z: position.z };
    }
    v.dist = startDist;
    if (options.trackId != null) v.trackId = options.trackId;
    v.role = busName === 'engine'
      ? 'engineLoop'
      : ((recipe.category === 'weapon' || String(recipeId).includes('wpn')) ? 'weaponLoop' : busName);
    if (sampleBuffer) {
      attachSampleLayer(ctx, sampleBuffer, sampleBinding, v, ctx.currentTime, {
        rate: loopRate,
        peak: peak * sampleBinding.share,
        loop: true,
      });
    }
    (rt.loopVoices || (rt.loopVoices = [])).push(v);
    return v;
  },

  _currentLoopPosition(v) {
    if (!v) return null;
    const entities = this.state && this.state.entities;
    if (v.trackId != null && entities && typeof entities.get === 'function') {
      const e = v._trackOwnerGeneration != null
        ? weaponOwnerForLife(this.state, v.trackId, v._trackOwnerGeneration)
        : entities.get(v.trackId);
      if (e && e.pos && Number.isFinite(e.pos.x) && Number.isFinite(e.pos.z)) return e.pos;
    }
    if (v._trackEntity && v._trackEntity.pos
      && Number.isFinite(v._trackEntity.pos.x) && Number.isFinite(v._trackEntity.pos.z)) {
      return v._trackEntity.pos;
    }
    if (v._loopPos && Number.isFinite(v._loopPos.x) && Number.isFinite(v._loopPos.z)) {
      return v._loopPos;
    }
    return null;
  },

  /** The quietest unprotected loop, or null when every live loop is at least as audible. */
  _leastAudibleLoop(liveLoops, newcomerAudibility, newcomerDist = 0) {
    if (!liveLoops || liveLoops.length === 0) return null;
    const pp = this._playerPos();
    let victim = null;
    let lowest = Infinity;
    let worstDist = -1;
    for (const v of liveLoops) {
      if (!v || v._stopped) continue;
      if (v.primary || v.critical || v.warning || v.refusalSource) continue;
      const pos = this._currentLoopPosition(v);
      const base = Number.isFinite(v._audibilityBase)
        ? v._audibilityBase
        : (Number(v._baseGain) || Number(v.callGain) || 0);
      const envelope = Number.isFinite(v._fieldEnvelope) ? v._fieldEnvelope : 1;
      const statusScale = Number.isFinite(v._statusScale) ? v._statusScale : 1;
      const residency = v._audioResidencyActive === false ? 0 : 1;
      let score, dist;
      if (pos) {
        dist = Math.hypot(pos.x - pp.x, pos.z - pp.z);
        v.dist = dist;
        let att = dist > D_FAR ? 0 : clamp(1 - (dist - D_NEAR) / (D_FAR - D_NEAR), 0, 1);
        att *= att;
        score = Math.max(0, base * att * envelope * statusScale * residency);
        v._audibility = score;
      } else {
        dist = 0;
        score = Number.isFinite(v._audibility)
          ? v._audibility
          : Math.max(0, base * envelope * statusScale * residency);
      }
      // Rank, don't rewrite: v._audibility keeps the raw score (mute/status scaling already
      // folded in, so a silenced beam scores 0 and yields); only the steal order is boosted.
      const rank = loopRankScore(score, isBeamLoopVoice(v));
      if (rank < lowest - 1e-6 || (Math.abs(rank - lowest) <= 1e-6 && dist > worstDist)) {
        lowest = rank;
        worstDist = dist;
        victim = v;
      }
    }
    if (!victim) return null;
    return (newcomerAudibility > lowest + 1e-6
      || (Math.abs(newcomerAudibility - lowest) <= 1e-6 && worstDist > newcomerDist + 1e-6))
      ? victim
      : null;
  },

  _endLoopVoice(v) {
    const rt = this.rt;
    try { releaseVoice(rt.ctx, v); } catch (_) {}
    // GC happens in _frame() once stopAt passes; mark panner for cleanup there
  },

  // ---- session-boundary hygiene -----------------------------------------------------------
  // The docked latch and the desired-loop flags are written by transient events (dock:docked,
  // combat:fire, mining:start) whose matching stop signal cannot always arrive: save restore
  // clears the dock flags without a dock:undocked emit, weapons.update early-returns outside
  // mode 'flight', and a sector/new-game teardown drops the owning entities wholesale. The
  // boundary therefore reconciles them from live state instead of trusting the latch.

  /**
   * Wall-clock delay that dies with the session. Tracked in rt._timers and stamped with the
   * boundary generation so a cue queued just before save:loaded / game:new / sector:enter /
   * destroy() can never fire into the next run or a dead runtime.
   */
  _defer(fn, ms) {
    const rt = this.rt;
    if (!rt || rt._destroyed || rt._lifecycleSuspended) return 0;
    const gen = rt._timerGen || 0;
    const timers = rt._timers || (rt._timers = new Set());
    const id = setTimeout(() => {
      timers.delete(id);
      if (this.rt !== rt || rt._destroyed || (rt._timerGen || 0) !== gen) return;
      try { fn(); } catch (_) {}
    }, ms);
    timers.add(id);
    return id;
  },

  /** Cancel every pending _defer() and stamp a new generation so stragglers also no-op. */
  _clearDeferred() {
    const rt = this.rt;
    if (!rt) return;
    rt._timerGen = (rt._timerGen || 0) + 1;
    const timers = rt._timers;
    if (!timers) return;
    for (const id of timers) { try { clearTimeout(id); } catch (_) {} }
    timers.clear();
  },

  /**
   * End every desired sustained loop (beam_, mining, drillGrind and external sustained_ keys) and
   * drop the want flags so _frame cannot resurrect them. Live beams re-arm through combat:fire on
   * the next flight tick; drillGrind re-derives from state.drill in _updateDrillGrind.
   */
  _endDesiredLoops() {
    const rt = this.rt;
    if (!rt) return;
    rt._wantBeam = {};
    rt._wantBeamLife = {};
    rt._wantMining = null;
    rt._wantDrillGrind = false;
    const loops = rt.loops;
    if (!loops) return;
    for (const key of Object.keys(loops)) {
      if (key === 'mining' || key === 'drillGrind' || key.startsWith('beam_')
        || key.startsWith('sustained_')) {
        this._endLoopVoice(loops[key]);
        delete loops[key];
      }
    }
  },

  /**
   * State-derived docked reconcile for boundaries where no dock:undocked event can arrive.
   * `forceUndock` covers game:new/newGame, which fire while the previous session's (possibly
   * docked) state is still live — a fresh run can never begin docked.
   */
  _reconcileDockedState(forceUndock = false) {
    const rt = this.rt, state = this.state;
    if (!rt) return;
    const entities = state && state.entities;
    const player = entities && typeof entities.get === 'function' && state.playerId != null
      ? entities.get(state.playerId) : null;
    const docked = forceUndock === true ? false : !!(
      (state && state.ui && state.ui.docked)
      || (player && player.flags && player.flags.docked));
    const changed = docked !== !!rt._docked;
    rt._docked = docked;
    rt._dockStationId = docked
      ? ((state && state.ui && state.ui.dockedStationId) || rt._dockStationId || null)
      : null;
    // The hum follows the reconciled latch, not the event edge: a docked restore ensures it
    // (no-op while running), an undocked restore releases it. No clunk/chime one-shots — the
    // dock itself was heard in its own session.
    if (docked) this._startStationHum({ stationId: rt._dockStationId });
    else this._stopStationHum();
    if (changed) {
      this._syncEnvironmentMix(docked);
      this._markMusicDirty();
    }
  },

  /** Close the instructor's mic: its repeat latch and promise chain live on the host, not in `rt`. */
  _dropInstructorQueue() {
    this._instructorLastText = '';
    this._instructorLastAtS = -Infinity;
    this._instructorClearAt = -Infinity;
    this._instructorChain = Promise.resolve();
  },

  /** How the session owner ends a voice: through the host, so a loop and a one-shot end properly. */
  _voiceHooks() {
    return {
      fadeVoice: (v) => this._fadeOutVoice(v),
      stopVoiceNow: (v) => this._stopVoiceNow(v),
      endLoopVoice: (v) => this._endLoopVoice(v),
    };
  },

  /**
   * FX-22 — the one session boundary. `replaceAudioSession` cancels the outgoing voices and
   * assigns a fresh record; what follows is only work on things that outlive a session (timers,
   * graph nodes, the priority bus, the score) or that must be read from live state. A new field
   * that belongs to a run goes in `createAudioSession`, never here. The unlocked context, its
   * output device and every preference are reused untouched.
   */
  _replaceSession(boundary) {
    const rt = this.rt;
    if (!replaceAudioSession(rt, boundary, this._voiceHooks())) return false;
    if (rt._pitRound) {
      rt._pitRound = null;
      rt.stems.C?.syncRound(null);
    }
    const runBoundary = RUN_BOUNDARIES.includes(boundary);
    this._clearDeferred();
    this._dropInstructorQueue();
    // Sim-tick cooldowns for the rope and drill voices. Their gap test has no rewind guard, so the
    // old run's stamps would mute them until the new clock caught up.
    this._minimalActionLastTick = null;
    this._teardownMine();
    elementary.silenceElementaryVoices(this);
    rt._threatEar?.update(this.state, null, false);
    rt._priorityBus?.clear();
    invalidateBusGainCache(rt, 'music');
    // Armed by jump:start and spent by the arrival chord, so it has to cross the sector boundary.
    if (boundary !== 'sector:enter') rt._jumpArrivalWhoosh = false;
    // A run quit in slow time never sends bulletTime:end.
    if (runBoundary && rt._bulletTimeAudioActive) this._setBulletTimeAudio(false);
    // A restore or sector entry describes its own cruise; a run boundary never begins cruising.
    rt._wantCruise = !runBoundary && this.state?.player?.cruise?.phase === 'cruising';
    // After loop cancellation: a docked restore re-starts the station hum, an
    // undocked one keeps it stopped.
    this._reconcileDockedState(runBoundary);
    rt._pickupHoldFull = pickupHoldIsFull(this.state && this.state.player && this.state.player.cargo);
    // THE EAR: the next run's score opens fresh — no inherited fight, aftermath or phrase anchor.
    // A sector entry keeps its bed runtime: the theme crossfades the new place in. Every other
    // boundary silences the old place here, so it cannot sound into the new session.
    if (boundary === 'sector:enter') sectorBeds.resetSectorScore(rt);
    else sectorBeds.releaseSectorBeds(rt, boundary);
    return true;
  },

  /**
   * X4 P0 — re-derive the boss latch from the live entity list. Only a save restore needs it
   * (spawn/kill events own the running case), but it is a pure read of `state.entities`, so it
   * cannot double-count: the set is cleared first.
   */
  _seedBossLatchFromState() {
    const rt = this.rt;
    if (!rt) return 0;
    const entities = this.state && this.state.entities;
    rt._bossIds = rt._bossIds instanceof Set ? rt._bossIds : new Set();
    rt._bossIds.clear();
    if (entities && typeof entities.values === 'function') {
      for (const e of entities.values()) if (isBossBody(e)) rt._bossIds.add(e.id);
    } else if (entities && typeof entities.forEach === 'function') {
      entities.forEach((e) => { if (isBossBody(e)) rt._bossIds.add(e.id); });
    }
    rt._bossActive = rt._bossIds.size > 0;
    rt._bossMixLatch = false;
    return rt._bossIds.size;
  },

  _onDocked(p) { return worldHandlers._onDocked(this, p); },

  _onUndocked() { return worldHandlers._onUndocked(this); },

  // A claim raid warning borrows the wanted-alert recipe at a fixed low gain.
  // Below the heat-flip voice, and it never ducks music.
  _onClaimRaidWarning(payload) { return worldHandlers._onClaimRaidWarning(this, payload); },

  // WF-13 pocket beat: the living world's staged beats were the one family of world moments
  // with no voice — the surveyor could lay a probe line beside you in total silence. A beat
  // STARTING within earshot gets one low work-bell wake positioned on its primary hull; phase
  // ticks and cycle bookkeeping stay silent. Reads as "the pocket's work just woke over there",
  // never as an alarm and never as chatter.
  _onPocketChainBeat(payload) { return worldHandlers._onPocketChainBeat(this, payload); },

  _stepWantedSearchAudio() {
    const state = this.state;
    if (!state) return;
    const rt = this.rt || (this.rt = {});
    const volume = readWantedSearchVolume(state,
      rt._wantedVolume || (rt._wantedVolume = {}));
    const player = state.entities && state.playerId != null && state.entities.get
      ? state.entities.get(state.playerId)
      : null;
    const inside = !!(volume && player && player.pos
      && pointInsideWantedSearch(volume, player.pos.x, player.pos.z));
    const step = stepWantedSearchEdge(rt._wantedSearchInside, inside,
      rt._wantedEdge || (rt._wantedEdge = {}));
    rt._wantedSearchInside = step.inside;
    if (step.edge === 'leave') this.play(WANTED_SEARCH_EDGE_CUES.leave, { gain: 0.45 });
    else if (step.edge === 'enter') this.play(WANTED_SEARCH_EDGE_CUES.enter, { gain: 0.4 });
  },

  _onServiceBerthCue(which) { return worldHandlers._onServiceBerthCue(this, which); },

  // The self-serve decant: the pilot's own pump moves fuel cell by cell (docked, so like the
  // berth chime this is not gated on pause). An empty receipt is a receipt, not a pour.
  _onServiceDecanted(payload) { return worldHandlers._onServiceDecanted(this, payload); },

  // The yard hands the hull or tank back. Not gated on pause: docking IS a pause (screenManager
  // sends sim:pause for any docked state) and every berth job finishes at the dock.
  _onServiceCompleted(payload) { return worldHandlers._onServiceCompleted(this, payload); },

  // Rank change on the standing ladder. Same pause rule as the berth: a rank-up from a mission
  // turn-in lands while docked, which is a pause, so only the title/loading screens and a sealed
  // Crucible run (which never moves standing) are quiet. One cue per window, on the audio clock
  // (sim time freezes at the dock, so it cannot meter a dock visit).
  _onFactionRepChanged(payload) { return worldHandlers._onFactionRepChanged(this, payload); },

  _onUniqueLootCue(eventName) { return worldHandlers._onUniqueLootCue(this, eventName); },

  _onBuildIdentityRevealed(payload) { return worldHandlers._onBuildIdentityRevealed(this, payload); },

  _onMineCapReached(payload) { return worldHandlers._onMineCapReached(this, payload); },

  // WANTED heat family, keyed on the authoritative heat:changed packet (heat.js is the single
  // writer). Fully packet-driven: every emit carries previousValue, so each verdict derives from
  // the packet itself and no cross-run or post-load transient can stale it. Only edges speak:
  // the WANTED flip and band climbs play the rising alarm (pitched up per band); dropping clean
  // plays the clear sting; chips inside a band and decay-without-clear stay silent.
  _onHeatChanged(p) { return worldHandlers._onHeatChanged(this, p); },

  _startStationHum(p) {
    const rt = this.rt, ctx = rt.ctx;
    if (!ctx || ctx.state !== 'running' || !rt.loops) return;
    if (rt.loops.stationHum) return;
    // Docking into a saturated mix must not mute the room for the whole stay: the hum
    // only starts on the dock edge and the boundary reconcile, so claim the worst
    // disposable slot (the same admission play() gets) rather than letting a crowd of
    // finished one-shot tails silence the station.
    // INST-13: the authored room tone (`station_hum_loop`, bound to `sfx_station_hum`) is the body
    // of the docked bed. `_startLoopVoice` plays that resident sample plus the recipe's live synth
    // layer, routes the pair onto the ambient bus, and releases both together — no bespoke build.
    // Place identity: Helios / SCN trade hubs sit a touch fuller; others thinner.
    // Read-only station/sector ids — never mutates gameplay state.
    const stationId = (p && p.stationId) || rt._dockStationId || '';
    const sectorId = (this.state.world && this.state.world.currentSectorId) || '';
    const isHelios = String(stationId).includes('helios') || String(sectorId).includes('helios');
    // The authored ambient-bus-input peak for the docked hum — the level §7 of
    // asteroid-sound-routing measures the mine bed against. `_startLoopVoice` multiplies its
    // gain argument by the recipe amp, so divide the authored peak back out to land it exactly.
    const humPeak = isHelios ? 0.045 : 0.038;
    const humAmp = this._ampFor(AUDIO_RECIPE_BY_ID.sfx_station_hum) || 1;
    const voice = this._startLoopVoice('sfx_station_hum', null, humPeak / humAmp, { busName: 'ambient' });
    if (!voice) return;
    rt.loops.stationHum = voice;
  },

  _stopStationHum() {
    const rt = this.rt;
    if (!rt.loops || !rt.loops.stationHum) return;
    // Release the sample body and its synth layer on the audio clock; _frame() GCs the nodes after
    // the recipe's 1.5 s release tail. No wall-clock timer can strand a running source.
    this._endLoopVoice(rt.loops.stationHum);
    delete rt.loops.stationHum;
  },

  /**
   * THE PLACE ANSWERS WF-13 — undocked, the nearest dockable station's hum answers proximity.
   * One unpositioned ambient loop (the docked bed's own recipe) whose gain is the distance falloff
   * the positioned voices use; the docked hum owns the berth, so this stays silent while docked.
   * Read-only over state; the loop is a resident sample body, so a station sounds like a place
   * before the player ever reaches the ring.
   */
  _updateApproachHum(now) { return fieldVoiceUpdates._updateApproachHum(this, now); },

  _approachHumGain(distanceWu) { return fieldVoiceUpdates._approachHumGain(this, distanceWu); },

  /** Nearest live dockable station body (read-only; dockless platforms and gates run no hum). */
  _nearestDockableStation() { return fieldVoiceUpdates._nearestDockableStation(this); },

  /**
   * inf-gate-throat-voice (WF-13) — a jump gate sounds like a gate. The nearest live gate inside
   * hearing sings its own throat (ring-hum for a jump gate, a sagging moan for a wormhole): one
   * ambient loop panned on the gate's bearing, swelling with distance, detuned across the same
   * 400 wu spin-up radius the picture's swirl winds up on. Silent docked, paused, suspended or
   * off flight; bows under a live fight and the critical-cue duck; re-voices on a new gate; one
   * authored caption per gate visit. Read-only over state; the planner owns the decision.
   */
  _updateGateThroat() { return fieldVoiceUpdates._updateGateThroat(this); },

  /** Glide every source of the throat voice to `cents` (the spin-up rides detune, not rate). */
  _detuneGateThroat(voice, cents, t) { return fieldVoiceUpdates._detuneGateThroat(this, voice, cents, t); },

  /**
   * inf-wreck-cooling-voice (WF-13) — the hulks you just made sound their cooling. A sim-stamped
   * fresh wreck ticks and groans on the same clock its fire and smoke read (wreckAftermathState),
   * positioned on the hulk, densest just after the flame gutters, silent once cold; unstamped
   * set dressing never speaks. Aftermath only: held while combat owns the mix, silent docked,
   * paused or off the flight mode. Read-only over state; the planner owns the bounded clocks.
   */
  _updateWreckCooling() { return fieldVoiceUpdates._updateWreckCooling(this); },

  _emitPresentationCaption(text, opts = {}) {
    if (!text || !this.bus || typeof this.bus.emit !== 'function') return;
    const player = this.state?.entities?.get?.(this.state.playerId);
    const clock = opts.clock || clockFromPanPosition(opts.position,
      player?.pos ? { ...player.pos, rot: player.rot } : null);
    this.bus.emit('presentation:caption', {
      text: localizedCaptionText(text, clock),
      assertive: !!opts.assertive,
      shape: opts.shape || 'arc',
      physical: opts.physical === true,
      showVisible: opts.showVisible !== false,
      channel: opts.channel || 'cue',
      ...opts,
    });
  },

  _playAccessibilityCue(kind, opts = {}) { return bossesHandlers._playAccessibilityCue(this, kind, opts); },

  _maybeStuntHush(input = {}) { return uiHandlers._maybeStuntHush(this, input); },

  _syncCruiseLoop() {
    const rt = this.rt;
    if (!rt || !rt.loops || !rt._wantCruise || rt.loops.cruise) return;
    const edge = resolveCruiseLoopEdge({ engaged: true });
    const voice = this._startLoopVoice(edge.recipeId, null, 0.35);
    if (!voice) return;
    rt.loops.cruise = voice;
    rt._cruiseGain = voice._baseGain || 0.35;
  },

  _stopCruiseLoop() {
    const rt = this.rt;
    const voice = rt && rt.loops && rt.loops.cruise;
    if (!voice) return;
    this._endLoopVoice(voice);
    delete rt.loops.cruise;
    rt._cruiseGain = 0;
  },

  _updateCruiseLoop(dt) { return engineBedUpdates._updateCruiseLoop(this, dt); },

  _onFuelEmpty() { return worldHandlers._onFuelEmpty(this); },

  _updateFuelVoice() { return engineBedUpdates._updateFuelVoice(this); },

  _startFuelReserve() { return engineBedUpdates._startFuelReserve(this); },

  _stopFuelReserve() { return engineBedUpdates._stopFuelReserve(this); },

  _syncMachineWork(p) {
    const rt = this.rt;
    if (!rt || !rt.loops || !p || p.machineId == null) return;
    const voice = resolveMachineWorkCycle(p.state);
    const key = `work:${p.machineId}`;
    const current = rt.loops[key];
    if (!voice.play) {
      if (current) {
        this._endLoopVoice(current);
        delete rt.loops[key];
      }
      return;
    }
    if (current && current.recipeId === voice.recipeId) return;
    if (current) {
      this._endLoopVoice(current);
      delete rt.loops[key];
    }
    const started = this._startLoopVoice(voice.recipeId, machineWorkPosition(this.state, p), voice.gain, { rate: voice.rate });
    if (!started) return;
    rt.loops[key] = started;
  },

  _noteAnomalyCandidate(payload) {
    const id = payload && payload.entityId;
    if (id == null || !this.rt) return;
    const ring = this.rt._anomalyCandidates || (this.rt._anomalyCandidates = []);
    if (ring.indexOf(id) !== -1) return;
    ring.push(id);
    if (ring.length > 8) ring.shift();
  },

  _updateAnomalyEvidence() { return fieldVoiceUpdates._updateAnomalyEvidence(this); },

  _clearReelSeatBout() { return elementary.clearReelSeatBout(this); },
  _maybeReelCompleteClick() { return elementary.maybeReelCompleteClick(this); },

  _releaseMixVoice(key) {
    const rt = this.rt;
    const voice = rt[key];
    rt[key] = null;
    if (!voice || voice._stopped) return;
    const slot = rt.voices.indexOf(voice);
    if (slot >= 0) this._dropVoiceAt(slot);
  },

  _releaseLineVoices() { return elementary.releaseLineVoices(this); },
  _syncBridleChord() { return elementary.syncBridleChord(this); },
  _onMasslineInstrument(event, payload) { return elementary.onMasslineInstrument(this, event, payload); },

  _onBarkVoice(payload) { return uiHandlers._onBarkVoice(this, payload); },

  _onVoiceSurfaceForBarks(payload) { return uiHandlers._onVoiceSurfaceForBarks(this, payload); },

  _scheduleBarkVoice(spec) { return uiHandlers._scheduleBarkVoice(this, spec); },

  // The first-hour instructor (tutorial:say). Same industrial punctuation as the barks — key
  // click, register body, squelch tail — on its own calm register, under bark gain, with no
  // faction theme sting and no caption (the text surfaces already own the words; for the
  // visual-suppressed contract lines this voice IS the delivery). Repeats inside the window
  // collapse so a retried beat never double-keys the mic. A second different line that arrives
  // while the mic is still open (the thrust premise, the burst weapon hint) waits until the
  // squelch has decayed, then keys. One voice, in the order the beat emitted them.
  _onInstructorVoice(payload) { return uiHandlers._onInstructorVoice(this, payload); },

  _onVisualEventAudio(payload) { return combatHandlers._onVisualEventAudio(this, payload); },

  _applyWeightDuck(input) { return combatHandlers._applyWeightDuck(this, input); },

  _recipeHeardThisTick(recipeId) { return combatHandlers._recipeHeardThisTick(this, recipeId); },

  _noteRecipeHeard(recipeId) {
    const rt = this.rt;
    if (!rt) return;
    const tick = this.state && Number.isFinite(this.state.tick) ? this.state.tick : -1;
    if (rt._heardAudioTick !== tick) {
      rt._heardAudioTick = tick;
      rt._heardRecipes = new Set();
    }
    rt._heardRecipes.add(recipeId);
  },

  _syncEnvironmentMix(docked) {
    const rt = this.rt;
    if (!rt || !rt._environmentMix) return;
    const screen = this.state && this.state.ui && this.state.ui.screen;
    const classId = resolveEnvironmentClass({
      docked: !!docked,
      hangar: screen === 'shipworks' || screen === 'hangar',
      berth: screen === 'berth',
      station: !!docked,
      screen,
    });
    rt._environmentClass = rt._environmentMix.setClass(classId);
    // Occlusion follows the room: interiors lowpass the positional world heard through the hull.
    const occl = environmentOcclusion(classId);
    if (rt._occlusionFilters && rt._occlusionCutHz !== occl.cutoffHz) {
      rt._occlusionCutHz = occl.cutoffHz;
      const now = rt.ctx ? rt.ctx.currentTime : 0;
      for (const busName in rt._occlusionFilters) {
        const f = rt._occlusionFilters[busName];
        try { f.frequency.setTargetAtTime(occl.cutoffHz, now, 0.14); }
        catch (_) { try { f.frequency.value = occl.cutoffHz; } catch (__) {} }
      }
    }
  },

  _applyThemeMatrix(sectorId) {
    const rt = this.rt;
    if (!rt) return;
    if (sectorId) rt._themeSectorId = sectorId;
    const player = this.state && this.state.entities && this.state.entities.get(this.state.playerId);
    const docked = !!(rt._docked || (player && player.flags && player.flags.docked));
    const wanted = !!(player && player.flags && player.flags.wanted);
    const theme = resolveThemeMatrix({
      docked,
      wanted,
      sectorId: rt._themeSectorId,
      factionId: rt._themeFactionId,
      swarmLift: this._stuntScoreLift(),
    });
    rt._themeMatrix = theme;
    // THE EAR: the sector's key and mode move with the sector, never mid-sector.
    if (sectorId) rt._scoreIdentity = theme.score || null;
    this._applySectorBed(theme);
    this._syncEnvironmentMix(docked);
  },

  _applySectorBed(theme) {
    if (!theme || !theme.bed) return;
    sectorBeds.applyPlaceBed(this.rt, sectorBedToBandIntent(theme.bed));
  },

  _applyFactionSting(sting) { return uiHandlers._applyFactionSting(this, sting); },

  _onCue(cue) { return uiHandlers._onCue(this, cue); },

  // Under the arrival chord, once per committed jump. Quiet enough to sit beneath
  // the tone and the bass; its own play is what attaches the jump_arrive sample.
  _playJumpArrivalLayer(opts, critical) { return uiHandlers._playJumpArrivalLayer(this, opts, critical); },

  // The music duck has one owner (scoreDirector). `_applySettings` stays the one writer of the level.
  _duckMusic(seconds, opts) { return duckMusic(this, seconds, opts); },
  _activeMusicDuck(nowS) { return activeMusicDuck(this, nowS); },
  _stepMusicDuck(nowS, wallMs) { return stepMusicDuck(this, nowS, wallMs); },

  // ---- adaptive music bed ----
  // Callable steps of the score; scoreDirector owns the bodies. The scheduler reaches each one
  // through the host, so the trailer score and the stunt layer share the same instruments.
  _buildMusic() { return score.buildMusic(this); },
  _noteFreq(note, octave) { return score.noteFreq(this, note, octave); },
  _musicNoteFreq(note, octave) { return score.musicNoteFreq(this, note, octave); },
  _playThemeMotif(motif, ctx, t, bar, beat, sixteenth, busNode, delayNode, vel, wave) {
    return score.playThemeMotif(this, motif, ctx, t, bar, beat, sixteenth, busNode, delayNode, vel, wave);
  },
  _playNote(ctx, freq, durS, maxGain, wave, filterNode, delayNode, t0, options) {
    return score.playNote(this, ctx, freq, durS, maxGain, wave, filterNode, delayNode, t0, options);
  },
  _playKick(ctx, t, parentBus, velocity) { return score.playKick(this, ctx, t, parentBus, velocity); },
  _playHiHat(ctx, t, parentBus, velocity, open) { return score.playHiHat(this, ctx, t, parentBus, velocity, open); },
  _playClap(ctx, t, parentBus, velocity) { return score.playClap(this, ctx, t, parentBus, velocity); },
  _playBass(ctx, freq, durS, velocity, t, parentBus, wave) {
    return score.playBass(this, ctx, freq, durS, velocity, t, parentBus, wave);
  },
  _buildStemVoices(ctx, def, parentGain, key) { return score.buildStemVoices(this, ctx, def, parentGain, key); },
  _seqCalm(ctx, t, step, seq, sixteenth, beatS, sidechainPump, delayNode, parentBus) {
    return score.seqCalm(this, ctx, t, step, seq, sixteenth, beatS, sidechainPump, delayNode, parentBus);
  },
  _seqTense(ctx, t, step, seq, sixteenth, beatS, sidechainPump, delayNode, parentBus) {
    return score.seqTense(this, ctx, t, step, seq, sixteenth, beatS, sidechainPump, delayNode, parentBus);
  },
  _seqCombat(ctx, t, step, seq, sixteenth, beatS, sidechainPump, delayNode, parentBus) {
    return score.seqCombat(this, ctx, t, step, seq, sixteenth, beatS, sidechainPump, delayNode, parentBus);
  },
  _seqDocked(ctx, t, step, seq, sixteenth, beatS, sidechainPump, delayNode, parentBus) {
    return score.seqDocked(this, ctx, t, step, seq, sixteenth, beatS, sidechainPump, delayNode, parentBus);
  },
  _seqBoss(ctx, t, step, seq, sixteenth, beatS, sidechainPump, delayNode, parentBus) {
    return score.seqBoss(this, ctx, t, step, seq, sixteenth, beatS, sidechainPump, delayNode, parentBus);
  },
  _pitLayersForBar(round, bar) {
    // Every part reads the same census, including a late card inside the lookahead.
    if (round.sampleBar !== bar) {
      let alive = 0;
      for (const entity of this.state.entities.values()) {
        if (entity.type === 'ship' && entity.team === 2 && entity.alive !== false) alive++;
      }
      round.sampleBar = bar;
      round.alive = alive;
      round.peakAlive = Math.max(round.peakAlive, alive);
    }
    return pitRoundLayers({
      alive: round.alive, peakAlive: round.peakAlive, cards: this.rt._pitRank,
      chainLive: this.rt._swarmChain > 0, barsSinceChain: bar - round.lastChainBar,
    });
  },
  _syncPitScore(force) { return score.syncPitScore(this, force); },
  _setMusicState(stateName, instant) { return score.setMusicState(this, stateName, instant); },

  // Derive nearby-hostile count + shield% -> threat -> music state with hysteresis.
  _recomputeMusic(nowWall) {
    const rt = this.rt, state = this.state;
    const player = state.entities.get(state.playerId);
    let docked = !!(rt._docked || (player && player.flags && player.flags.docked) || state.ui.docked);
    const context = resolveAudioThreatContext(state, player, rt);
    if (rt.ctx && typeof rt.ctx.createOscillator === 'function') {
      if (!rt._threatEar) rt._threatEar = createThreatEar(rt.ctx, rt.combatBus);
      rt._threatEar.update(state, player, !rt._paused && !docked && !this._isMuted());
    }
    const threat = context.threat;
    rt.threat = threat;
    rt.threatContext = context;

    const wanted = !!(player && player.flags && player.flags.wanted)
      || !!(state.player && state.player.wanted)
      || !!(state.heat && state.heat.wanted);
    if (!rt._themeSectorId && state.world && state.world.currentSectorId) {
      rt._themeSectorId = state.world.currentSectorId;
    }
    const arc = resolveEncounterArc({
      context,
      docked,
      telegraph: context.doctrineThreat === true && !context.engaged,
      neutrals: (context.committedHostiles || 0) === 0 && (context.nearbyHostiles || 0) === 0 && !context.engaged,
      nowS: Number(state.simTime) || 0,
      previousPhase: rt._encounterPhase || null,
      pendingPhase: rt._encounterPending || null,
      pendingSince: rt._encounterPendingSince,
      holdS: STATE_HOLD_S,
      recovery: rt._committedArmed === true && (context.committedHostiles || 0) === 0,
    });
    rt._encounterArc = arc;
    rt._encounterPhase = arc.phase;
    rt._encounterPending = arc.pendingPhase;
    rt._encounterPendingSince = arc.pendingSince;
    // Crews working a face near the player feed the score's authored work register: a pocket
    // of miners, a salvor on a wreck, a hauler loading. Threat, law, and docking still outrank
    // it inside the director, so the read can never muffle a fight.
    const work = resolveAudioWorkPresence(state, player, rt._musicWorkScratch || []);
    const theme = resolveThemeMatrix({
      docked,
      wanted,
      bossActive: rt._bossActive === true,
      inCombat: threat >= 0.6,
      threat,
      // THE EAR: the score director reads live hostiles only (the pressure bed's read).
      scoreThreat: combatPressureThreat(context, docked),
      sectorId: rt._themeSectorId,
      factionId: rt._themeFactionId,
      // SWARM-06: the kill chain's lift — the same theme row, mixed hotter as the run climbs.
      swarmLift: this._stuntScoreLift(),
      working: work.working,
      workPresence: work.presence,
    });
    rt._themeMatrix = theme;
    this._applySectorBed(theme);
    this._syncEnvironmentMix(docked);
    let desired = theme.musicState || theme.state
      || (docked ? 'docked' : (threat >= 0.6 ? 'combat' : threat >= 0.2 ? 'tense' : 'calm'));
    if (theme.state === 'station') desired = 'docked';

    // SF-297 breathing room: the release reads the live commitment ledger, not the encounter
    // latch. When the last hostile committed to the player dies while the pilot is flying free,
    // the ear exhales NOW — one soft authored settle and the calmer music state lands this tick
    // instead of after the standard hold. A committed survivor keeps the floor and never fires
    // the cue; defeat and docking clear the ledger silently so recovery never inherits a stale
    // release. Debris/aftermath already carries the scene (aftermathWrecks), and incoming-fire
    // warnings ride their own alarm lanes — untouched here.
    if ((context.committedHostiles || 0) > 0) {
      rt._committedHostiles = context.committedHostiles;
      rt._committedArmed = true;
    } else if (rt._committedArmed === true) {
      const alive = !!(player && player.alive !== false && !(player.flags && player.flags.defeated));
      rt._committedHostiles = 0;
      rt._committedArmed = false;
      if (alive && !docked) {
        this._onCommittedClearRelease();
        if (desired !== rt.musicState) {
          // Earned clear lands the settle immediately rather than holding the 1.5 s hysteresis.
          rt._pendingState = desired;
          rt._pendingSince = nowWall - STATE_HOLD_S;
        }
      }
    }

    score.landMusicState(this, desired, theme, nowWall);
  },

  _combatMixDocked() {
    const rt = this.rt;
    const state = this.state;
    const player = state && state.entities && state.playerId != null && typeof state.entities.get === 'function'
      ? state.entities.get(state.playerId)
      : null;
    return !!(rt && rt._docked)
      || !!(state && state.ui && state.ui.docked)
      || !!(player && player.flags && player.flags.docked);
  },

  /** Drop bomb field and status loops. The next undocked sync restarts a field that is still live. */
  _releaseDockedFieldLoops() {
    const rt = this.rt;
    if (!rt || !rt.loops) return;
    for (const key of Object.keys(rt.loops)) {
      if (!key.startsWith(BOMB_FIELD_LOOP_PREFIX) && !key.startsWith(BOMB_STATUS_LOOP_PREFIX)
        && !isFieldLoopKey(key)) continue;
      const voice = rt.loops[key];
      if (voice) this._endLoopVoice(voice);
      delete rt.loops[key];
    }
  },

  // ---- alarm scheduler (lookahead, ctx.currentTime based, no setInterval drift) ----
  _tickAlarms() {
    const rt = this.rt, ctx = rt.ctx;
    if (!ctx) return;
    if (rt._paused) return; // pause menu must be quiet — no beeps
    const player = this.state.entities.get(this.state.playerId);
    let shieldPct = 1, hullPct = 1;
    if (player) {
      shieldPct = player.shieldMax > 0 ? clamp(player.shield / player.shieldMax, 0, 1) : 1;
      hullPct = player.hullMax > 0 ? clamp(player.hull / player.hullMax, 0, 1) : 1;
    }
    const alive = player && player.alive;
    const dockedQuiet = this._combatMixDocked();
    rt.alarms.lowShield = !!(alive && !dockedQuiet && shieldPct < 0.18);
    rt.alarms.lowHull = !!(alive && !dockedQuiet && hullPct < 0.20);

    if (ctx.state !== 'running') return;
    const now = ctx.currentTime;
    const horizon = now + 0.15;

    // low-shield: soft alternating 587/440 triangle chirp, brief, with a long gap so it informs
    // without screaming (was a near-continuous 880/660 square siren — the main "scream").
    if (rt.alarms.lowShield) {
      while (rt._alarmNext.lowShield < horizon) {
        const t = Math.max(rt._alarmNext.lowShield, now);
        this._beep(rt._alarmFlip.lowShield ? 440 : 587, t, 0.10, 0.05, 'triangle');
        rt._alarmFlip.lowShield = !rt._alarmFlip.lowShield;
        rt._alarmNext.lowShield = t + 0.10 + 0.42;
      }
    } else { rt._alarmNext.lowShield = now; }

    // low-hull: gentle 330 sine pulse 0.22s on / 0.6s off (was a louder 440 pulse)
    if (rt.alarms.lowHull) {
      while (rt._alarmNext.lowHull < horizon) {
        const t = Math.max(rt._alarmNext.lowHull, now);
        this._beep(330, t, 0.22, 0.085, 'sine');
        rt._alarmNext.lowHull = t + 0.22 + 0.6;
      }
    } else { rt._alarmNext.lowHull = now; }
  },

  _beep(freq, t0, dur, gain, wave) {
    const rt = this.rt, ctx = rt.ctx;
    if (!ctx || ctx.state !== 'running') return;
    const o = ctx.createOscillator();
    o.type = wave || 'square';
    o.frequency.value = freq;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(gain, t0 + 0.01);
    g.gain.setValueAtTime(gain, t0 + dur - 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g); g.connect(rt.alarmBus || rt.sfxBus);
    try { o.start(t0); o.stop(t0 + dur + 0.02); } catch (_) {}
    o.onended = () => { try { o.disconnect(); g.disconnect(); } catch (_) {} };
  },

  // Bark voice plumbing: captions release at the voice-body start (they were queued while the
  // mic was still open), and arbiter-bound receipts that never surfaced are dropped — a bark
  // the floor refused is never heard. `now` is the audio clock; `nowWall` is wall seconds.
  _drainBarkPlumbing(now, nowWall) {
    const rt = this.rt;
    if (!rt) return;
    const barkCaptions = rt._pendingBarkCaptions;
    if (barkCaptions && barkCaptions.length) {
      while (barkCaptions.length && barkCaptions[0].at <= now) {
        const cap = barkCaptions.shift();
        this._emitPresentationCaption(cap.text, cap.opts);
      }
    }
    const pendingVoices = rt._pendingBarkVoices;
    if (pendingVoices && pendingVoices.size) {
      for (const [id, spec] of pendingVoices) {
        if (nowWall - spec.enqueuedWallS > 12) pendingVoices.delete(id); // arbiter dropped it — stay silent
      }
    }
    const recentSurfaces = rt._recentVoiceSurfaces;
    if (recentSurfaces && recentSurfaces.size) {
      for (const [id, atWall] of recentSurfaces) {
        if (nowWall - atWall > 2) recentSurfaces.delete(id);
      }
    }
  },

  // WS5: the moment-to-moment juice watches — heat warning, power-slot detent, shield regen
  // spin-up. Pure edge logic lives in combatJuiceCues.js; here we only sample state and play.
  _stepCombatJuiceCues() {
    const rt = this.rt, state = this.state;
    if (!rt || !state || state.mode !== 'flight') {
      if (rt) {
        rt._juiceHeat = null;
        rt._juiceShield = null;
        rt._juiceSlots = null;
      }
      return;
    }
    const nowS = rt.ctx ? rt.ctx.currentTime : 0;
    if (!rt._juiceHeat) rt._juiceHeat = {};
    if (!rt._juiceShield) rt._juiceShield = {};
    // 1: approaching-overheat warning at 80% with hysteresis.
    if (stepWeaponHeatWarnCue(rt._juiceHeat, maxPlayerWeaponHeatRatio(state), nowS)) {
      this.play('sfx_wpn_heat_warn', { gain: 0.55 });
    }
    // 2: power-slot ready detent — genuine cooling -> ready edges only.
    const nextSlots = powerSlotCueStates(state);
    const prevSlots = rt._juiceSlots || {};
    const readyNow = detectPowerSlotReadyTransitions(prevSlots, nextSlots);
    rt._juiceSlots = nextSlots;
    if (readyNow.length) {
      const lastD = Number(rt._juiceSlotReadyLastS);
      if (!Number.isFinite(lastD) || nowS - lastD >= 0.18) {
        rt._juiceSlotReadyLastS = nowS;
        this.play('sfx_power_slot_ready', { gain: 0.5 });
      }
    }
    // 3: shield-recharge spin-up, armed only by a real break in flight.
    const player = state.entities && typeof state.entities.get === 'function'
      ? state.entities.get(state.playerId) : null;
    const shield = player && Number.isFinite(Number(player.shield)) ? Number(player.shield)
      : Number(state.player && state.player.shield) || 0;
    const shieldMax = player && Number.isFinite(Number(player.shieldMax)) ? Number(player.shieldMax)
      : Number(state.player && state.player.shieldMax) || 0;
    const alive = player ? player.alive !== false : true;
    if (stepShieldRegenCueState(rt._juiceShield, { mode: state.mode, alive, shield, shieldMax })) {
      this.play('sfx_shield_regen_start', { gain: 0.62 });
    }
  },

  _frame(dt = 1 / 60, nowWall = this._wallClockMs() / 1000) {
    const rt = this.rt, ctx = rt && rt.ctx;
    if (!ctx || rt._lifecycleSuspended || ctx.state !== 'running') return;
    if (!rt._paused && rt._screenNotes?.size) {
      for (const [key, end] of rt._screenNotes) if (this.state.tick >= end) {
        this.setSustainedLoop(key, null);
        rt._screenNotes.delete(key);
      }
    }
    if (!rt._paused && rt._waspPasses?.size) this._drainWaspPasses();
    this._stepWantedSearchAudio();
    // DEMO-ADV-2: a payoff held by the opening's throw lesson replays here the frame it lands.
    this._drainOpeningPayoffs();
    this._stepCombatJuiceCues();
    const now = ctx.currentTime;

    if (rt._pendingClear && now >= rt._bossClearAt && rt._pitPhase !== 'boss') {
      const cue = rt._pendingClear;
      rt._pendingClear = null;
      if (!rt._pitLost && rt._pitPhase !== 'run_over') this._onCue(cue);
    }
    this._drainBarkPlumbing(now, nowWall);
    // A pre-delayed cue takes its pool slot now, not when it was scheduled.
    this._claimPendingVoices(now);

    // (re)start any desired loop voices that were requested while suspended — never while
    // paused: _onPause ended them deliberately and a resurrected loop would drone over the menu.
    if (!rt._paused) {
      for (const ownerId in rt._wantBeam) {
        if (!rt.loops['beam_' + ownerId]) {
          this._startBeam(Number(ownerId), null, null, rt._wantBeam[ownerId], rt._wantBeamLife?.[ownerId]);
        }
      }
      if (rt._wantMining && !rt.loops.mining) this._onMiningStart({ minerId: rt._wantMining.minerId, targetId: rt._wantMining.targetId });
      if (rt._wantCruise && !rt.loops.cruise) this._syncCruiseLoop();
      this._updateCruiseLoop(dt);
      this._updateFuelVoice();
    }

    // Sidechaining logic (spec §1): combat ducks ambient & music buses by 6 dB (120ms attack / 900ms release)
    let hasCombat = false;
    for (const v of rt.voices) {
      if (v.busName === 'combat' && !v._stopped) {
        hasCombat = true;
        break;
      }
    }
    if (!hasCombat) {
      for (const v of rt.loopVoices || []) {
        if (v && v.busName === 'combat' && !v._stopped) {
          hasCombat = true;
          break;
        }
      }
    }
    const targetDuck = hasCombat ? 0.501187 : 1.0;
    const tc = targetDuck < rt.sidechainDuck ? 0.12 : 0.90;
    const factor = Math.exp(-dt / tc);
    rt.sidechainDuck = targetDuck + (rt.sidechainDuck - targetDuck) * factor;

    // Apply setting gains with current sidechain factor
    this._applySettings();

    // Priority duck continuous loops before engine/weapon gain writes
    this._updatePriorityDuckGains();

    // Brake hiss and pressure still start on unpaused frames.
    if (ctx.state === 'running' && !rt._paused && !rt._pressureGain) this._ensureContinuousSources();

    // CV-EAR-1: rope and engine, one Elementary voice each, on this same context.
    this._pushElementaryVoices(dt);

    const paceTransition = syncPaceAudio(this.state, rt, this._isMuted());
    if (paceTransition && !rt._paused && !this._isMuted()) {
      this._beep(paceTransition > 0 ? 110 : 140, ctx.currentTime, 0.22, 0.025, 'sine');
    }

    // Update continuous procedural sources
    this._syncRemoteEngines(now);
    this._updateBrakeHiss(dt);
    this._updateSlipstreamHiss();
    this._updateTetherCues();
    this._updateDrillGrind();
    // Outside the `if (!rt._paused)` block below on purpose: the mine screen pauses the world sim,
    // and its soundscape is exactly what must keep running through that pause (law §8).
    this._updateMine(dt, now);
    this._updateSectorCues(now);
    this._updateStationMurmur(now);
    this._updatePlaceContext(now);
    this._updateApproachHum(now);
    this._updateGateThroat();
    this._updateWreckCooling();
    this._updatePressureLayer();
    this._writeMixLedger(now);

    // Skip the sim-driven work (threat/music recompute, alarms) while paused — the pause menu must
    // be quiet. Voice GC still runs so one-shots finish cleanly; context-resume still runs above.
    if (!rt._paused) {
      if (rt._musicDirty || nowWall >= (rt._nextMusicScan || 0)) {
        this._recomputeMusic(nowWall);
        rt._nextMusicScan = nowWall + MUSIC_RECOMPUTE_S;
        rt._musicDirty = false;
      }
      this._tickAlarms();
      this._tickStuntFuse();
      // Psychoacoustic drama pollers — hull depressurization muffle + the dead-trigger clack.
      // Both are pure sim reads and parameter smoothing; no allocation on this path.
      this._updateHullBreach(now, dt);
      this._updateDryFire();
    }
    if (rt._loopPositionDirty || now >= (rt._nextLoopPositionUpdate || 0)) {
      if (!rt._paused && typeof this._syncBombAudio === 'function') {
        // Docked quiet releases field loops; undock reconciles any field that is still live.
        // A dead field drops on this same pass even when no new one-shot arrives.
        if (this._combatMixDocked()) this._releaseDockedFieldLoops();
        else {
          this._syncBombAudio();
          if (typeof this._syncFieldAudio === 'function') this._syncFieldAudio();
        }
      }
      this._updateLoopPositions(now);
      rt._nextLoopPositionUpdate = now + LOOP_POSITION_UPDATE_S;
      rt._loopPositionDirty = false;
    }
    this._gcVoices(now);
  },

  _setVoiceRate(voice, rate) {
    const rt = this.rt;
    const ctx = rt && rt.ctx;
    if (!voice || !ctx || !Number.isFinite(rate)) return;
    const apply = (sources) => {
      if (!sources) return;
      for (let i = 0; i < sources.length; i++) {
        const source = sources[i];
        if (!source || !source.playbackRate) continue;
        try { source.playbackRate.setTargetAtTime(rate, ctx.currentTime, 0.08); } catch (_) {}
      }
    };
    apply(voice.sources);
    const subs = voice.subVoices;
    if (subs) {
      for (let i = 0; i < subs.length; i++) apply(subs[i] && subs[i].sources);
    }
  },

  /**
   * Glass-tier ships other than the player get one engine loop. Cap is six, nearest first.
   * Throttle under the floor, or leaving the set, ramps out and the voice is kept half a second
   * so a flicker of thrust does not restart the buffer.
   */
  _syncRemoteEngines(now) {
    const rt = this.rt;
    if (!rt || !rt.ctx || rt.ctx.state !== 'running') return;
    const loops = rt.loops;
    if (!loops) return;
    const silenceAll = rt._paused || !this.state || this.state.mode !== 'flight';
    if (silenceAll) {
      for (const key in loops) {
        if (!key.startsWith('eng_')) continue;
        const voice = loops[key];
        if (voice) voice._baseGain = 0.0001;
      }
      return;
    }
    if (now < (rt._nextRemoteEngineS || 0)) return;
    rt._nextRemoteEngineS = now + 0.1;

    const player = this._playerPos();
    const playerId = this.state.playerId;
    const rows = rt._remoteRows || (rt._remoteRows = []);
    rows.length = 0;
    if (player) {
      // Candidate membership is version-latched: engine-capable types live in the index's
      // shipLike and radarContacts buckets (freighters only in the latter), so the 10 Hz run
      // walks those ~small lists instead of the whole entityList. Interned id/loop keys ride a
      // WeakMap so nothing allocates a String(entity.id) per ship per run.
      const index = this.state.entityIndex;
      // Members are ship|drone|freighter — shipLike carries ships+drones, the counter-only
      // 'freighters' lane tracks the radarContacts-only type, so churn on the rest of
      // radarContacts (stations/asteroids) can't rebuild the candidate list. -1 (index
      // unready) plays the old null role: no latch.
      const laneVersion = entityIndexLaneVersion(this.state, REMOTE_CANDIDATE_LANES);
      const indexVersion = laneVersion === -1 ? null : laneVersion;
      const buckets = (index && index.shipLike && index.radarContacts) ? index : null;
      if (indexVersion == null || rt._remoteCandVersion !== indexVersion || !buckets) {
        rt._remoteCandVersion = indexVersion;
        const candidates = rt._remoteCandidates || (rt._remoteCandidates = []);
        candidates.length = 0;
        const candSet = rt._remoteCandSet || (rt._remoteCandSet = new Set());
        candSet.clear();
        const take = (entity) => {
          if (!entity || candSet.has(entity)) return;
          if (entity.type !== 'ship' && entity.type !== 'freighter' && entity.type !== 'drone') return;
          candSet.add(entity);
          candidates.push(entity);
        };
        if (buckets) {
          for (let i = 0; i < index.shipLike.length; i++) take(index.shipLike[i]);
          for (let i = 0; i < index.radarContacts.length; i++) take(index.radarContacts[i]);
        } else {
          const list = this.state.entityList;
          if (Array.isArray(list)) for (let i = 0; i < list.length; i++) take(list[i]);
        }
      }
      const keys = rt._remoteKeys || (rt._remoteKeys = new WeakMap());
      // Row records pool across 0.1 s cadence runs: the loop stays one positional
      // index into a stable backing array instead of a fresh {id,dist,…} per ship.
      const rowPool = rt._remoteRowPool || (rt._remoteRowPool = []);
      _exactAudioOpts.playerId = playerId;
      const candidates = rt._remoteCandidates;
      for (let i = 0; i < candidates.length; i++) {
        const entity = candidates[i];
        if (!entity || entity.alive === false || entity.id === playerId || !entity.pos) continue;
        const exact = remoteEngineNeedsExactAudio(entity, _exactAudioOpts);
        const command = entity.remoteEngineThrottle ?? entity.data?.propulsionRuntime?.cmdThrottle;
        const throttle = entity.physicsSleeping !== true && Number.isFinite(command) ? Math.max(0, command) : 0;
        let row = rowPool[rows.length];
        if (!row) {
          row = { id: null, idKey: '', engKey: '', dist: 0, throttle: 0, exact: false, entity: null };
          rowPool[rows.length] = row;
        }
        let interned = keys.get(entity);
        if (!interned) {
          interned = { idKey: String(entity.id) };
          interned.engKey = 'eng_' + interned.idKey;
          keys.set(entity, interned);
        }
        row.id = entity.id;
        row.idKey = interned.idKey;
        row.engKey = interned.engKey;
        row.dist = Math.hypot(entity.pos.x - player.x, entity.pos.z - player.z);
        row.throttle = throttle;
        row.exact = exact;
        row.entity = entity;
        rows.push(row);
      }
    }
    const chosen = pickRemoteEngines(
      rows,
      REMOTE_ENGINE_CAP,
      rt._remoteChosen || (rt._remoteChosen = []),
      rt._remotePickPool || (rt._remotePickPool = []),
    );
    const want = rt._remoteWant || (rt._remoteWant = Object.create(null));
    for (const key in want) want[key] = false;
    for (let i = 0; i < chosen.length; i++) {
      const row = chosen[i];
      want[row.idKey] = true;
      const loopKey = row.engKey;
      const rate = remoteEnginePlaybackRate(row.id, row.entity.mass);
      let voice = loops[loopKey];
      if (!voice) {
        voice = this._startLoopVoice('sfx_engine_thrust', row.entity.pos, 1, {
          entity: row.entity,
          trackId: row.id,
          follow: true,
          busName: 'engine',
          rate,
          lockRate: true,
        });
        if (voice) {
          voice._baseGain = 0.0001;
          loops[loopKey] = voice;
        }
      }
      if (!voice) continue;
      voice._remoteQuietSince = 0;
      // Membership/throttle sync owns only the authored base rate. _applyLoopPosition is
      // the single writer of baseRate × Doppler on the actual playbackRate params, so a
      // 10 Hz membership refresh cannot step or stomp the continuous pitch shift.
      voice.baseRate = rate;
      voice._baseLoopRate = rate;
      voice._baseGain = Math.max(0.0001, 0.45 * Math.min(1, row.throttle));
      rt._loopPositionDirty = true;
    }
    for (const key in loops) {
      if (!key.startsWith('eng_')) continue;
      const idKey = key.slice(4);
      if (want[idKey]) continue;
      const voice = loops[key];
      if (!voice) continue;
      if (!voice._remoteQuietSince) voice._remoteQuietSince = now;
      voice._baseGain = 0.0001;
      if (now - voice._remoteQuietSince >= 0.5) {
        this._endLoopVoice(voice);
        delete loops[key];
      }
    }
  },

  // Track positional loop voices toward their target's current position AND refresh every loop's
  // live audibility score. 20 Hz is plenty: this is the ranking the next steal reads.
  _updateLoopPositions(now) { return fieldVoiceUpdates._updateLoopPositions(this, now); },

  _applyLoopPosition(v, rt, entities, pp, now) { return fieldVoiceUpdates._applyLoopPosition(this, v, rt, entities, pp, now); },


  /** Silence a pending voice that will never start, then disconnect its graph. */
  _stopVoiceNow(v) {
    if (!v) return;
    const rt = this.rt;
    const t = rt && rt.ctx ? rt.ctx.currentTime : 0;
    const stop = (sources) => {
      for (const s of sources || []) { try { s.stop(t); } catch (_) {} }
    };
    stop(v.sources);
    for (const sub of v.subVoices || []) stop(sub && sub.sources);
    this._retireVoice(v);
  },

  /**
   * Pre-delayed cues claim a slot here, just before they start. Until then they are not in the
   * one-shot pool, so a boom queued behind a reactor whine cannot evict a voice the player is
   * hearing now. The player's own delayed cue still lands through the protected admission path.
   */
  _claimPendingVoices(now) {
    const rt = this.rt;
    const pending = rt && rt._pendingVoices;
    if (!Array.isArray(pending) || pending.length === 0) return;
    for (let i = pending.length - 1; i >= 0; i--) {
      const v = pending[i];
      if (!v) { pending.splice(i, 1); continue; }
      const claimAt = (Number.isFinite(v.startedAt) ? v.startedAt : now) - PENDING_VOICE_CLAIM_LEAD_S;
      if (now < claimAt) continue;
      pending.splice(i, 1);
      if (v._stopped || (v.stopAt !== Infinity && now >= v.stopAt)) {
        this._stopVoiceNow(v);
        continue;
      }
      const recipe = v.recipe;
      const recipeId = v.recipeId || (recipe && recipe.id);
      const klass = voiceClassFor(recipeId, recipe);
      const family = v.mixFamily || mixVoiceFamily(recipeId, recipe, v.busName, v, klass);
      if (!this._admitMixVoice(recipeId, recipe, v.busName, v, klass, family, v.mixRank ?? mixVoiceRank(family, v))) {
        this._stopVoiceNow(v);
        continue;
      }
      rt.voices.push(v);
    }
  },

  _gcVoices(now) {
    const rt = this.rt;
    if (!rt) return;
    if (rt._railgunSpoolVoices && now >= rt._chargeWhineUntilS) {
      // Ready was reached. Ordinary voice GC owns the tail from here.
      rt._railgunSpoolVoices = null;
      rt._railgunSpoolOwnerId = null;
      rt._railgunSpoolWeaponId = null;
    }
    // Stolen voices finish their 10 ms fade here; the node graph is disposed at stopAt.
    const dying = rt._dyingVoices;
    if (Array.isArray(dying)) {
      for (let i = dying.length - 1; i >= 0; i--) {
        const v = dying[i];
        if (!v) { dying.splice(i, 1); continue; }
        if (v.stopAt === Infinity || now >= v.stopAt) {
          this._retireVoice(v);
          dying.splice(i, 1);
        }
      }
    }
    // A pending cue whose whole tail passed before the frame loop could claim it.
    const pending = rt._pendingVoices;
    if (Array.isArray(pending)) {
      for (let i = pending.length - 1; i >= 0; i--) {
        const v = pending[i];
        if (!v) { pending.splice(i, 1); continue; }
        if (v.stopAt !== Infinity && now >= v.stopAt) {
          this._stopVoiceNow(v);
          pending.splice(i, 1);
        }
      }
    }
    for (let i = rt.voices.length - 1; i >= 0; i--) {
      const v = rt.voices[i];
      if (!v) { rt.voices.splice(i, 1); continue; }
      if (v.stopAt !== Infinity && now >= v.stopAt) {
        this._retireVoice(v);
        rt.voices.splice(i, 1);
        // also clear from loops map if a legacy host parked a loop here
        for (const k in rt.loops) if (rt.loops[k] === v) delete rt.loops[k];
      }
    }
    const loops = rt.loopVoices;
    if (Array.isArray(loops)) {
      for (let i = loops.length - 1; i >= 0; i--) {
        const v = loops[i];
        if (!v) { loops.splice(i, 1); continue; }
        if (!v._stopped) continue; // sustaining
        if (v.stopAt !== Infinity && now >= v.stopAt) {
          this._retireVoice(v);
          loops.splice(i, 1);
          for (const k in rt.loops) if (rt.loops[k] === v) delete rt.loops[k];
        }
      }
    }
  },

  _onCommsPopup(p) { return uiHandlers._onCommsPopup(this, p); },

  _playSquelch(category, startTime) { return uiHandlers._playSquelch(this, category, startTime); },

  // ---- engine and Line beds (elementaryVoices owns the bodies) ----
  // A step up in thrust speaks sfx_accel_transition from _updateEngineTier.
  _resolveEngineTier(player) { return elementary.resolveEngineTier(this, player); },
  _engineTierRank(tier) { return elementary.engineTierRank(tier); },
  _cachedEngineAudioIdentity(player) { return elementary.cachedEngineAudioIdentity(this, player); },
  _loadElementaryRenderer() { return elementary.loadElementaryRenderer(); },
  _disposeElementaryRenderer(core, node) { return elementary.disposeElementaryRenderer(core, node); },
  _retireElementaryMount() { return elementary.retireElementaryMount(this); },
  _failElementaryVoices() { return elementary.failElementaryVoices(this); },
  _registerElementaryWorklet(ctx) { return elementary.registerElementaryWorklet(ctx); },
  _prepareElementaryVoices() { return elementary.prepareElementaryVoices(this); },
  _renderElementaryGraph(voice) { return elementary.renderElementaryGraph(this, voice); },
  _tetherTowMass(tether) { return elementary.tetherTowMass(this, tether); },
  _pushElementaryVoices(dt) { return elementary.pushElementaryVoices(this, dt); },
  _updateEngineTier(tier) { return elementary.updateEngineTier(this, tier); },

  _ensureBrakeHiss() {
    const rt = this.rt, ctx = rt.ctx;
    if (!ctx || rt.brakeGain) return;

    const noise = ctx.createBufferSource();
    noise.buffer = getNoiseBuffer(ctx, rt._caches);
    noise.loop = true;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 1600;
    filter.Q.value = 0.8;

    const gain = ctx.createGain();
    gain.gain.value = 0.0001;

    noise.connect(filter);
    filter.connect(gain);
    gain.connect(rt.engineBus);

    try { noise.start(ctx.currentTime); } catch (_) {}

    rt.brakeGain = gain;
    rt.brakeNoise = noise;
  },

  _updateSlipstreamHiss() { return engineBedUpdates._updateSlipstreamHiss(this); },

  // nav:routeBrake marks the handoff commit — the same authored onset the input edge plays.
  // Pre-setting _brakeWasHeld keeps _updateBrakeHiss from stacking a second identical bite a
  // tick later when syncAutopilotInput raises actions.brake in the same window; the flag
  // rewrites to the live input every frame, so a follow-on onset still bites if the autopilot
  // waits. An already-held brake already sounded — nothing to add.
  _onRouteBrake(p) { return powersHandlers._onRouteBrake(this, p); },

  _updateBrakeHiss(dt) { return engineBedUpdates._updateBrakeHiss(this, dt); },

  _updateTetherCues() { return elementary.updateTetherCues(this); },

  /** Apply cue-priority envelope gains to continuous engine + weapon loops each frame. */
  _updatePriorityDuckGains() { return musicHandoffUpdates._updatePriorityDuckGains(this); },

  _updateSectorCues(now) { return musicHandoffUpdates._updateSectorCues(this, now); },

  _updateStationMurmur(now) { return musicHandoffUpdates._updateStationMurmur(this, now); },

  /**
   * Restrained place accents: sparse station machinery when docked and quiet Helios traffic blips
   * in calm undocked flight. Silence discipline keeps both accents rare and finite.
   */
  _updatePlaceContext(now) { return musicHandoffUpdates._updatePlaceContext(this, now); },

  _playPAMurmur() { return musicHandoffUpdates._playPAMurmur(this); },
};
