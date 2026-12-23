// Ticking Survival run phase machine (PQ-133 / CRU-011).
// Requests every phase change through run:transitionRequested; runSession is the sole writer
// of state.run.phase. Wave index is advanced only on a successful transition into wave_intro.
// Strict no-op without a live, valid survival run (absent / malformed / non-survival / inactive).
// Never infers a phase from entity counts. Never writes campaign credits, entities, or fittings.

import { liveSurvivalRun } from '../core/runState.js';
import {
  SURVIVAL_ARC_LENGTH,
  SURVIVAL_TEMPLATE_BLOCK,
} from '../data/survivalActs.js';
import { SURVIVAL_ENDLESS_WAVE_MAX } from '../data/survivalWaves.js';
import {
  CIRCUIT_DESTINATIONS,
  CIRCUIT_EVENT,
  CIRCUIT_ROUNDS_PER_STAGE,
  CIRCUIT_SERVICES,
  CIRCUIT_STAGE_COUNT,
  CIRCUIT_TOTAL_ROUNDS,
  circuitChoicesFor,
  circuitEntryBlocker,
  circuitFor,
  circuitRoundFor,
  circuitSalvageOffer,
  circuitStateError,
  circuitTreasurePick,
  createCircuitState,
} from './survivalCircuit.js';
import { isEndlessRuleset } from './survivalEndless.js';
import { KILN_WAGERS, kilnWagerIdForRound } from '../data/swarmCourseCast.js';
import {
  SWARM_DEEP_WAVE_MAX,
  SWARM_REFIT_EVERY,
  SWARM_WAVE_MAX,
  isSwarmBossWave,
  isSwarmDeepRun,
  isSwarmDraftWave,
  isSwarmRefitWave,
  isSwarmRuleset,
} from './survivalSwarm.js';
import { isExtractionWindow, partialBankOffer } from './survivalExtraction.js';
import { ensureFoundryHall } from './foundryHallRuntime.js';
import { TICKS_PER_SECOND } from '../core/clock.js';
import { planSurvivalRound } from '../runtime/survivalRoundPlan.js';
import {
  compileChallenge,
  consumeQueuedGhostHash,
  consumeQueuedPractice,
  consumeQueuedWeeklyMutatorId,
  lastQueuedGhostHash,
  normalizeMutators,
  takeQueuedChallenge,
} from './survivalMutators.js';
import {
  armGhostPlayback,
  beginGhostRecording,
  clearSwarmResume,
  loadCrucibleMeta,
  sampleGhostPoseFromState, takeSaucerFlight,
  swarmResumeFor,
  writeSwarmResume,
} from './survivalRecords.js';
import { swarmEarnedHullDefIds } from '../data/swarmCrossover.js';
import { ownedSwarmLegendaryIds, SWARM_LEGENDARY_RECORD_KIND } from '../data/swarmDraft.js';
import { swarmThreatMutatorIds } from '../data/swarmThreats.js';
import { POWERED_CONVEYOR_RULESET, POWERED_CONVEYOR_DEMO_TICKS } from '../data/survivalMutators.js';

export const SURVIVAL_RUN_WAVE_COUNT = SURVIVAL_ARC_LENGTH;
export const SURVIVAL_REFIT_EVERY = 10;

export function isLastSurvivalWave(run) {
  const wave = run && Number.isInteger(run.wave) ? run.wave : 0;
  // C01-01 — the Pit is finite: clearing round thirty wins the run. C01-03 — a run that
  // Kept going has no last wave: the old endless course plays on until it ends the pilot.
  if (isSwarmRuleset(run && run.ruleset)) {
    return wave >= SWARM_WAVE_MAX && !isSwarmDeepRun(run);
  }
  if (isEndlessRuleset(run && run.ruleset)) return wave >= SURVIVAL_ENDLESS_WAVE_MAX;
  // PQ-133.04 R4: a block run's whole point is the ten-wave ending — wave ten is victory.
  if (isBlockRuleset(run && run.ruleset)) return wave >= SURVIVAL_TEMPLATE_BLOCK;
  return wave >= SURVIVAL_RUN_WAVE_COUNT;
}

/** Does this Swarm wave end at the shop? Every fifth round — and every round of a Circuit, whose
 *  authored route is chosen at the stop (its stages and nodes live in survivalCircuit.js). */
export function swarmShopsThisWave(run) {
  return !!run && (isSwarmDraftWave(run.wave) || run.telemetry?.circuit != null);
}
// FB-025 — real intro beats: two seconds for the arena, a second and a half for each wave.
// survivalAnnounce owns the completion emit at window end; these constants are the machine's
// floor AND its backstop when the announce voice is muted or absent. Never freezes the player.
export const SURVIVAL_ARENA_INTRO_TICKS = 120;
export const SURVIVAL_WAVE_INTRO_TICKS = 90;
export const SURVIVAL_CLEANUP_TICKS = 180;
// PQ-133.04 R4 — the bounded public block (CRU-030/027). One authored ten-wave block — the
// template the thirty-wave arc reuses — ending in wave-ten victory. Same planner owner, same
// recipes, same drafts: `resolvePlanMode` reads ruleset 'block' as the arc path, so waves 1-10
// are BYTE-IDENTICAL to the scored template. The only differences are the ceiling (one block,
// not three) and the shape of the ending (victory at 10, never a refit bench at the top).
export const BLOCK_RULESET = 'block';

export function isBlockRuleset(ruleset) {
  return ruleset === BLOCK_RULESET;
}

// Wave-resolution receipt. CRU-012/013 will emit this; until they exist, tests and later
// owners drive it explicitly. Never derive this from state.entityList.
export const WAVE_CLEARED_SEAM = 'run:waveCleared';

const REASON_READY = 'ready';
const REASON_INTRO_DONE = 'intro_done';
const REASON_WAVE_START = 'wave_start';
const REASON_WAVE_CLEAR = 'wave_clear';
const REASON_DRAFT_OPEN = 'draft_open';
const REASON_PICK_DONE = 'pick_done';
const REASON_REFIT_OPEN = 'refit_open';
const REASON_REFIT_DONE = 'refit_done';
const REASON_ACT_COMPLETE = 'act_complete';

function isPlanError(plan) {
  return !plan || plan.ok === false;
}

/**
 * Milliseconds of sim time between a death mark and control regained. Pure, so the retry bar
 * ("death to control on the same seed in under 5 s") is assertable without a DOM or wall clock.
 */
export function retryLatencyMs(deathMark, controlSimTime) {
  const death = deathMark && Number.isFinite(deathMark.simTime) ? deathMark.simTime : 0;
  const control = Number.isFinite(controlSimTime) ? controlSimTime : 0;
  return Math.max(0, Math.round((control - death) * 1000));
}

/** Unlock ships in the run manifest without touching the active craft or its stats. */
export function installRunHulls(state, hangar) {
  const ships = state?.player?.ownedShips;
  if (!Array.isArray(ships)) return;
  const owned = new Set(ships.map(row => row?.defId ?? row));
  const add = defId => {
    if (owned.has(defId)) return;
    owned.add(defId);
    ships.push({ defId, fittings: [] });
  };
  if (Array.isArray(hangar?.ownedHulls)) {
    for (const id of hangar.ownedHulls) if (typeof id === 'string' && id && !/saucer/i.test(id)) add(id);
  }
  // The Saucer belongs to the crossover ledger. Bounty cannot buy it.
  for (const id of swarmEarnedHullDefIds()) add(id);
}

export const survivalRun = {
  name: 'survivalRun',

  init(ctx) {
    this.destroy();
    this.state = ctx.state;
    this.bus = ctx.bus || null;
    this.helpers = ctx.helpers || null;
    this.registry = ctx.registry || null;
    this._unsubs = [];
    this._lastControl = null;
    this._launchSeed = null;
    this._resetMachine();
    if (!this.bus || typeof this.bus.on !== 'function') return;
    this._unsubs.push(this.bus.on('run:started', (payload) => this._onStarted(payload)));
    this._unsubs.push(this.bus.on('run:transitioned', (payload) => this._onTransitioned(payload)));
    this._unsubs.push(this.bus.on('run:ended', (payload) => this._onRunEnded(payload)));
    this._unsubs.push(this.bus.on('run:loadoutReady', (payload) => this._onLoadoutReady(payload)));
    this._unsubs.push(this.bus.on('run:openingPrepareRequested', (payload) => this._prepareOpening(payload)));
    this._unsubs.push(this.bus.on('run:arenaIntroComplete', () => this._onArenaIntroComplete()));
    this._unsubs.push(this.bus.on('run:waveIntroComplete', () => this._onWaveIntroComplete()));
    this._unsubs.push(this.bus.on(WAVE_CLEARED_SEAM, (payload) => this._onWaveCleared(payload)));
    this._unsubs.push(this.bus.on('swarm:eventVerdict', p => this._takeKilnWager(p)));
    this._unsubs.push(this.bus.on('combat:damage', p => {
      if (this._kiln && !this._kiln.offer && p?.targetId === this.state.playerId && p.hullDamage > 0) this._kiln.hit = true;
    }));
    this._unsubs.push(this.bus.on('entity:killed', p => {
      if (this._kiln?.watchLock && this._kiln.lock != null && p?.id === this._kiln.lock) this._kiln.bossKilled = true;
    }));
    this._unsubs.push(this.bus.on('swarm:chain', p => {
      if (this._kiln && !this._kiln.offer && p?.wave === this._kiln.wave && p.chain >= 10) this._kiln.chain = true;
    }));
    this._unsubs.push(this.bus.on('run:awarded', p => {
      if (this._kiln && !this._kiln.offer && p?.wave === this._kiln.wave && p.credits > 0) this._kiln.earned += p.credits;
    }));
    this._unsubs.push(this.bus.on('run:draftResolved', () => this._onDraftResolved()));
    this._unsubs.push(this.bus.on('run:modifierChosen', () => this._onDraftResolved()));
    this._unsubs.push(this.bus.on('run:refitClosed', () => this._onRefitClosed()));
    this._unsubs.push(this.bus.on('run:breathEndRequested', p => this._onBreathEnd(p)));
    this._unsubs.push(this.bus.on('run:extractionRequested', () => this._onExtractionRequested()));
    this._unsubs.push(this.bus.on('run:partialBankRequested', () => this._onPartialBankRequested()));
    this._unsubs.push(this.bus.on('run:swarmDeepRequested', () => this._onSwarmDeepRequested()));
    // SWARM-08 B5 — Circuit choices travel the ordinary draft-pick intent, then this internal
    // simulation event. This owner is the sole writer of `run.telemetry.circuit`.
    this._unsubs.push(this.bus.on('run:circuitChoiceRequested', (payload) => this._onCircuitChoiceRequested(payload)));
    // PQ-174.06: stamp the death moment so a same-seed retry is measurable from it. The mark
    // survives the run:ended reset below and is cleared only when the next run begins.
    this._unsubs.push(this.bus.on('player:death', () => this._onPlayerDeath()));
  },

  destroy() {
    for (const off of this._unsubs || []) {
      if (typeof off === 'function') off();
    }
    this._unsubs = [];
  },

  newGame() {
    this._resetMachine();
  },

  /** The stamped death moment ({ tick, simTime }), or null before the first death. */
  lastDeathMark() {
    return this._lastDeath ? { ...this._lastDeath } : null;
  },

  /** First moment this run entered `active` — the player has control. Null before that. */
  lastControl() {
    return this._lastControl ? { ...this._lastControl } : null;
  },

  update(dt) {
    const run = liveSurvivalRun(this.state);
    if (!run) return;
    if (run.phase === 'victory' || run.phase === 'ended') return;

    this._runTick += 1;
    this._phaseTicks += 1;
    if (run.telemetry?.saucerFlight && run.phase === 'active') {
      if (this.state.mode !== 'flight') return;
      // Loading prepares the active phase before the pilot owns the controls.
      if (!this._discTicks) takeSaucerFlight();
      this._discTicks++;
      run.telemetry.discharge = this._discTicks >= 29 * TICKS_PER_SECOND;
      if (this._discTicks >= 30 * TICKS_PER_SECOND) {
        this._emit('run:endRequested', { outcome: 'aborted', reason: 'saucer_departed', tick: this.state.tick });
      }
      return;
    }
    if (!run.telemetry?.saucerFlight) sampleGhostPoseFromState(this.state);

    const phase = run.phase;
    if (phase === 'loadout') {
      if (!this._loadoutReady) return;
      this._requestTransition('loadout', 'arena_intro', REASON_READY);
      return;
    }
    if (phase === 'arena_intro') {
      if (!this._arenaIntroComplete && this._phaseTicks < SURVIVAL_ARENA_INTRO_TICKS) return;
      this._requestTransition('arena_intro', 'wave_intro', REASON_INTRO_DONE);
      return;
    }
    if (phase === 'wave_intro') {
      if (this._planFailed) return;
      // Let the expendable workpiece show one powered pulse before any foe can arrive.
      if (run.ruleset === POWERED_CONVEYOR_RULESET && run.wave === 1
        && this._phaseTicks < POWERED_CONVEYOR_DEMO_TICKS) return;
      if (!this._waveIntroComplete && this._phaseTicks < SURVIVAL_WAVE_INTRO_TICKS) return;
      this._requestTransition('wave_intro', 'active', REASON_WAVE_START);
      return;
    }
    if (phase === 'active') {
      if (this._kiln?.watchLock) this._watchKilnLock();
      if (!this._waveCleared) return;
      if (this._kiln) this._settleKilnWager(run);
      this._requestTransition('active', 'cleanup', REASON_WAVE_CLEAR);
      return;
    }
    if (phase === 'cleanup') {
      if (this._phaseTicks < this._cleanupTicks) return;
      this._requestCleanupExit(run);
      return;
    }
    if (phase === 'draft') {
      if (circuitStateError(run)) return;
      if (!this._draftResolved) return;
      if (this._breathHolds(run)) return;
      this._requestTransition('draft', this._draftNext(run), this._draftReason(run));
      return;
    }
    if (phase === 'refit') {
      if (!this._refitClosed) return;
      this._requestTransition('refit', this._refitNext(run), this._refitReason(run));
    }
  },

  _resetMachine() {
    this._discTicks = 0;
    this._kiln = null;
    this._runTick = 0;
    this._phaseTicks = 0;
    this._cleanupTicks = SURVIVAL_CLEANUP_TICKS;
    this._loadoutReady = false;
    this._arenaIntroComplete = false;
    this._waveIntroComplete = false;
    this._waveCleared = false;
    this._draftResolved = false;
    this._refitClosed = false;
    this._breathEnded = false;
    this._planFailed = false;
    this._waveIntroHandled = false;
    // PQ-133.07: the arc authors TWO system events (wave 20 and the wave-30 finale). The latch is
    // per-event, not one boolean for the whole run, so the finale still fires while a re-plan of an
    // already-fired wave can never double-emit it.
    this._systemEventIds = new Set();
    this._pendingFrom = null;
    this._pendingTo = null;
    this._controlMark = null;
    this._openingLesson = false;
    this._foundryHeadingPending = false;
  },

  _clearReceiptLatches() {
    this._loadoutReady = false;
    this._arenaIntroComplete = false;
    this._waveIntroComplete = false;
    this._waveCleared = false;
    this._draftResolved = false;
    this._refitClosed = false;
    this._breathEnded = false;
  },

  /**
   * SAVE-AND-SOAK-1 Part B — the interrupted-run record. Written when a Swarm run's draft
   * opens (`_onTransitioned` above): `wave + 1` is the round the resume will replan, and the
   * ship, purse, build and pilot are exactly the values that round starts with. The record is
   * durable in swarm/resume so a closed window resumes the same way a menu quit
   * does. Non-swarm rulesets and malformed bags write nothing.
   */
  _writeSwarmResume(run) {
    if (run?.telemetry?.saucerFlight) return;
    if (!isSwarmRuleset(run && run.ruleset)) return;
    // Only a run that has flown a round leaves a slot. The opening stop (round 0, or a checkpoint
    // start parked one below its first round) resumes to exactly what PLAY gives.
    const tele = run.telemetry;
    const startWave = tele && Number.isInteger(tele.startWave) && tele.startWave > 1 ? tele.startWave : 1;
    if (!Number.isInteger(run.wave) || run.wave < startWave) return;
    const p = this.state && this.state.player;
    const owned = p && Array.isArray(p.ownedShips)
      ? p.ownedShips[Number.isInteger(p.activeShipIndex) ? p.activeShipIndex : 0]
      : null;
    const defId = owned && typeof owned.defId === 'string' ? owned.defId : null;
    if (!defId) return;
    const fittings = Array.isArray(owned.fittings) ? owned.fittings : [];
    const loadout = [];
    for (let i = 0; i < fittings.length; i += 1) {
      const entry = fittings[i];
      const fitted = entry && typeof entry === 'object' ? entry.defId : entry;
      if (typeof fitted === 'string' && fitted) loadout.push({ slotIndex: i, defId: fitted });
    }
    try {
      return writeSwarmResume({
        wave: (Number.isInteger(run.wave) ? run.wave : 0) + 1,
        seed: run.seed,
        arenaId: run.arenaId,
        ruleset: run.ruleset,
        ship: { defId, loadout },
        run: {
          wave: run.wave,
          block: run.block,
          act: run.act,
          xp: run.xp,
          level: run.level,
          score: run.score,
          credits: run.credits,
          modifiers: run.modifiers,
          draftHistory: run.draftHistory,
          shopHistory: run.shopHistory,
          arenaMutators: run.arenaMutators,
          pilot: run.pilot,
          style: run.style,
          buildCode: run.buildCode,
          practice: run.practice,
          // fh2-u-endless-twists-F — survivalResults mirrors the beaten-twist
          // ledger and the per-run twist offset onto telemetry as rounds clear;
          // the checkpoint slot carries them so a resumed deep run keeps its
          // ledger instead of restarting it empty.
          endlessTwistsBeaten: Array.isArray(tele && tele.endlessTwistsBeaten)
            ? tele.endlessTwistsBeaten : [],
          endlessTwistOffset: Number.isInteger(tele && tele.endlessTwistOffset)
            ? tele.endlessTwistOffset : null,
          telemetry: run.telemetry,
        },
      });
    } catch { return false; }
  },

  // A quit during combat must replay the round from its break. Capturing
  // the live purse or advancing the counter here would pay partial kills twice.
  checkpointForQuit() {
    const run = liveSurvivalRun(this.state);
    if (run?.telemetry?.saucerFlight) return;
    if (!run || !isSwarmRuleset(run.ruleset) || run.phase === 'victory' || run.phase === 'ended') return;
    if (run.phase === 'draft' || run.phase === 'refit') return this._writeSwarmResume(run);
    return this._keepCheckpoint(run);
  },

  _keepCheckpoint(run) {
    const checkpoint = swarmResumeFor();
    if (checkpoint && checkpoint.seed === run.seed) {
      try { return writeSwarmResume(checkpoint); } catch { return false; }
    }
  },

  _onRunEnded({ reason, outcome } = {}) {
    const run = liveSurvivalRun(this.state);
    if (run && !run.telemetry?.saucerFlight && isSwarmRuleset(run.ruleset)) {
      if (outcome === 'victory' || outcome === 'defeat' || reason === 'player_retired' || reason === 'extracted') {
        clearSwarmResume();
      } else {
        this._keepCheckpoint(run);
      }
    }
    this._resetMachine();
  },

  _onStarted(payload) {
    this._resetMachine();
    const run0 = liveSurvivalRun(this.state);
    // A fresh Swarm launch (PLAY, a checkpoint start — anything that did not press Resume)
    // retires the previous run's slot up front: quitting the new run in round 1 must not
    // resurrect "Resume round N" for a run the player already replaced.
    if (run0 && !run0.telemetry?.saucerFlight && isSwarmRuleset(run0.ruleset)
      && !(payload && payload.swarmResumed === true)) {
      this._foundryHeadingPending = true;
      try { clearSwarmResume(); } catch { /* best-effort — a store failure must not stall a start */ }
    }
    const queued = takeQueuedChallenge();
    // SWARM-08 B5 — the Circuit entry gate reads this: a queued trial/daily challenge owns the
    // run's contract and may not also steer it through the Circuit.
    this._queuedChallenge = !!queued;
    // A queued/share challenge rewrites the run's mutators and ruleset — its wave contract must
    // stay byte-identical for reproduction, so it never also gets the first-run opening lesson.
    this._openingLesson = !!(payload && payload.openingLesson === true) && !queued;
    this._lastDeath = null;
    const run = liveSurvivalRun(this.state);
    if (run && queued) {
      run.arenaMutators = queued.mutators.slice();
      if (queued.ruleset) run.ruleset = queued.ruleset;
    }
    // SWARM-06: the Threat cards that rewrite the run's rules ride the mutator machinery — the
    // draft/reroll blocks read `run.arenaMutators`, so a No Re-rolls wager is the same contract
    // as the mutator of the same name, stacked honestly on top of any queued challenge.
    if (run && isSwarmRuleset(run.ruleset)) {
      const threatMutators = swarmThreatMutatorIds(run.telemetry && run.telemetry.threats);
      if (threatMutators.length) {
        run.arenaMutators = normalizeMutators([
          ...(Array.isArray(run.arenaMutators) ? run.arenaMutators : []),
          ...threatMutators,
        ]);
      }
    }
    if (run) {
      this._launchSeed = Number.isInteger(run.seed) ? run.seed : null;
      beginGhostRecording({
        seed: run.seed,
        hullId: null,
      });
      armGhostPlayback(lastQueuedGhostHash());
      consumeQueuedGhostHash();
      consumeQueuedWeeklyMutatorId();
      if (consumeQueuedPractice()) run.practice = true;
    }
    if (payload && payload.kind === 'survival' && payload.phase === 'loadout') {
      this._phaseTicks = 0;
    }
  },

  _onTransitioned(payload) {
    const run = liveSurvivalRun(this.state);
    if (!run) return;
    const phase = payload && payload.phase;
    const previous = payload && payload.previousPhase;
    // The normal finale is a transition, with no run:ended receipt.
    if (phase === 'victory' && run.phase === phase && isSwarmRuleset(run.ruleset)) clearSwarmResume();
    if (this._pendingFrom == null || this._pendingTo == null) return;
    if (previous !== this._pendingFrom || phase !== this._pendingTo) return;
    if (run.phase !== phase) return;

    this._pendingFrom = null;
    this._pendingTo = null;
    this._phaseTicks = 0;
    this._clearReceiptLatches();

    // Only the Bench (every SWARM_DRAFT_EVERY = 10 rounds) opens the equipment stop. `cleanup` may
    // only lead to draft, refit or victory, so every other swarm round passes THROUGH `draft` and
    // resolves it on arrival rather than flashing a menu; the level-up breath still holds there.
    // Draftless contracts resolve the same way.
    if (phase === 'draft' && (
      compileChallenge(run.seed, run.arenaMutators, run.ruleset).skipDraft
      || (isSwarmRuleset(run.ruleset) && !swarmShopsThisWave(run) && !isSwarmRefitWave(run.wave))
    )) {
      this._draftResolved = true;
    }

    // SAVE-AND-SOAK-1 Part B: a draft opening is the round's own start boundary — the purse,
    // build, mutators and pilot are all settled and no pick is in flight. Stamping the
    // interrupted-run slot here means a quit at any later beat of the round replays the whole
    // round — the shop re-offers and the wave replans — never a resume mid-fight or mid-write.
    if ((phase === 'draft' || phase === 'refit') && isSwarmRuleset(run.ruleset)) this._writeSwarmResume(run);
    // The breath after a flown round is Kiln's seat (FND-FX-R-GAP-BETWEEN-ROUND-PLATE, merging
    // PLAY-OPEN-QUIET): one bet for the next round, offered with no clock while the hand is
    // paused. Never in round 1, never during a round.
    if (phase === 'draft') this._offerKilnBreathBet(run);

    if (phase === 'wave_intro') {
      this._planCurrentWaveIntro(run);
      return;
    }
    this._waveIntroHandled = false;
    this._planFailed = false;
    if (phase === 'active') {
      const bet = run.telemetry?.kilnWager;
      // A bet taken in the breath is tracked only through the round it was laid on. An offer
      // the pilot never answered lapses with the breath — no timer, no debt, no card in flight.
      if (run.telemetry?.kilnOffer) run.telemetry.kilnOffer = null;
      // A resumed old-shape bet (no forWave) or one whose round has passed must not sit
      // open forever blocking every later offer.
      if (bet?.status === 'open' && (!Number.isInteger(bet.forWave) || bet.forWave < run.wave)) run.telemetry.kilnWager = null;
      this._kiln = bet?.status === 'open' && bet.forWave === run.wave
        ? { wave: run.wave, earned: 0, watchLock: bet.id === 'sigil' } : null;
      this._emit('run:waveStarted', { wave: run.wave, tick: this._runTick, runToken: run.retireToken,
        ...(run.pilot?.nodes?.length ? { firstUpgradeId: run.pilot.nodes[0] } : {}) });
      if (this._controlMark == null) {
        this._controlMark = {
          seed: Number.isInteger(run.seed) ? run.seed : this._launchSeed,
          wave: Number.isInteger(run.wave) ? run.wave : 0,
          tick: this._runTick,
          simTime: this.state && Number.isFinite(this.state.simTime) ? this.state.simTime : 0,
        };
        this._lastControl = { ...this._controlMark };
      }
    }
  },

  _onLoadoutReady() {
    const run = liveSurvivalRun(this.state);
    if (!run || run.phase !== 'loadout') return;
    this._loadoutReady = true;
  },

  _prepareOpening(payload) {
    const run = liveSurvivalRun(this.state);
    if (this.state?.mode !== 'loading' || !run || run.phase !== 'loadout' || !this._loadoutReady) return;
    // Populate the real first round before GPU preparation. Intro timers are
    // useful between rounds; at launch they would hide the very hulls and rocks
    // the loading screen needs to prepare, leaving invisible pursuers in flight.
    // The swarm is different: its opening stop is the armory, not the arena. The purse the
    // stake bought lands in the wallet while the load screen is up, the draft card row opens
    // on draft entry, and the tick machine carries draft→wave_intro once flight resumes —
    // so a run can only reach wave one through the shop the way every later wave does.
    if (isSwarmRuleset(run.ruleset)) {
      if (!run.telemetry?.saucerFlight) installRunHulls(this.state, run.telemetry?.hangar || loadCrucibleMeta().hangar);
      // S4 one-press Swarm: a quick-start run carries its no-armory contract on telemetry —
      // the hangar stamp still applies and the purse still lands, but the opening stop is
      // round 1 in flight instead of the draft. Later waves draft normally (every swarm wave
      // does), so the armory is never more than one round away.
      const approvedRetry = run.telemetry?.zeroScrapOpening === true && payload?.retryEquipmentReady === true;
      if (!approvedRetry && run.telemetry?.openArmoryBeforeRound1 !== false) {
        this._requestTransition('loadout', 'draft', REASON_DRAFT_OPEN);
        return;
      }
    }
    this._requestTransition('loadout', 'arena_intro', REASON_READY);
    this._requestTransition('arena_intro', 'wave_intro', REASON_INTRO_DONE);
    if (!this._planFailed && run.ruleset !== POWERED_CONVEYOR_RULESET) {
      this._requestTransition('wave_intro', 'active', REASON_WAVE_START);
    }
  },

  _onArenaIntroComplete() {
    const run = liveSurvivalRun(this.state);
    if (!run || run.phase !== 'arena_intro') return;
    this._arenaIntroComplete = true;
  },

  _onWaveIntroComplete() {
    const run = liveSurvivalRun(this.state);
    if (!run || run.phase !== 'wave_intro') return;
    this._waveIntroComplete = true;
  },

  _onWaveCleared(payload) {
    const run = liveSurvivalRun(this.state);
    if (!run || run.phase !== 'active' || this._waveCleared) return;
    if (payload?.runToken != null && payload.runToken !== run.retireToken) return;
    if (payload && Number.isInteger(payload.wave) && payload.wave !== run.wave) return;
    this._waveCleared = true;
    this._advanceCircuitOnClear(run);
  },

  /**
   * SWARM-08 B5 — the journey advances exactly once per stage boundary. The wave owner emits one
   * clear receipt per wave, and the cleared-stage guard makes a duplicate replay a no-op.
   */
  _advanceCircuitOnClear(run) {
    const circuit = circuitFor(run);
    if (!circuit) return;
    const wave = Number.isInteger(run.wave) ? run.wave : 0;
    const stageBoundary = wave > 0 && wave % CIRCUIT_ROUNDS_PER_STAGE === 0;
    // RC-CRUCIBLE-DOOR (row 481) — a champion-call stage ends the moment its door-round boss
    // falls: the cleared wave settles the whole stage, and the wave index jumps to where the
    // stage would have ended so the next planned round opens the following stage.
    const clearedRound = stageBoundary ? null : circuitRoundFor(run, wave);
    const championClear = !!clearedRound
      && clearedRound.fight === 'champion'
      && clearedRound.kind === 'boss';
    if (!stageBoundary && !championClear) return;
    const clearedStage = stageBoundary ? wave / CIRCUIT_ROUNDS_PER_STAGE : clearedRound.stage;
    if (clearedStage > CIRCUIT_STAGE_COUNT) return;
    if (circuit.clearedStages >= clearedStage) return;
    circuit.clearedStages = clearedStage;
    circuit.revision += 1;
    if (clearedStage === CIRCUIT_STAGE_COUNT) {
      circuit.status = 'finale';
      circuit.wonAtWave = CIRCUIT_TOTAL_ROUNDS;
    } else {
      circuit.status = 'route';
    }
    if (championClear) run.wave = clearedStage * CIRCUIT_ROUNDS_PER_STAGE;
    run.telemetry.circuit = circuit;
  },

  /**
   * Validate and commit a Circuit choice. The id is matched against the LIVE offered descriptors,
   * so a stale revision, a duplicate, a wrong wave or an out-of-phase request changes nothing.
   * Accepted choices echo through `run:circuitChoiceApplied` for the armory to refresh on.
   */
  _onCircuitChoiceRequested(payload) {
    const run = liveSurvivalRun(this.state);
    if (!run || !isSwarmRuleset(run.ruleset) || run.phase !== 'draft') return;
    const error = circuitStateError(run);
    if (error) {
      this._emit('run:circuitChoiceApplied', { offerId: payload?.offerId, accepted: false, reason: error });
      return;
    }
    const circuit = circuitFor(run);
    const offerId = payload && payload.offerId;
    const choice = circuitChoicesFor(run).find((entry) => entry.id === offerId) || null;
    if (!choice) {
      this._emit('run:circuitChoiceApplied', {
        offerId,
        accepted: false,
        kind: null,
        reason: 'That Circuit choice is no longer available.',
      });
      return;
    }
    if (choice.kind === 'start') {
      const blocker = circuitEntryBlocker(run, { queuedChallenge: this._queuedChallenge === true });
      if (blocker) {
        this._emit('run:circuitChoiceApplied', { offerId, accepted: false, kind: 'start', reason: blocker });
        return;
      }
      if (circuit) {
        this._emit('run:circuitChoiceApplied', {
          offerId, accepted: false, kind: 'start', reason: 'The Circuit has already begun.',
        });
        return;
      }
      if (!run.telemetry || typeof run.telemetry !== 'object') run.telemetry = {};
      const next = createCircuitState(run.arenaId, choice.arenaId);
      // Accepting the r1 descriptor moves the revision on, so replaying the same id is stale.
      next.revision = choice.revision + 1;
      run.telemetry.circuit = next;
      this._emit('run:circuitChoiceApplied', {
        offerId, accepted: true, kind: 'start', circuit: circuitFor(run),
      });
      return;
    }
    if (choice.kind === 'route') {
      if (circuit.status !== 'route' || choice.stage !== circuit.clearedStages + 1) {
        this._emit('run:circuitChoiceApplied', {
          offerId, accepted: false, kind: 'route', reason: 'That destination is not on offer.',
        });
        return;
      }
      const routeEntry = { stage: choice.stage, arenaId: choice.arenaId, nodeId: choice.nodeId || choice.arenaId };
      if (choice.fight === 'elite' || choice.fight === 'challenge' || choice.fight === 'champion') {
        routeEntry.fight = choice.fight;
      }
      circuit.route = circuit.route
        .filter((entry) => entry.stage !== choice.stage)
        .concat([routeEntry])
        .sort((a, b) => a.stage - b.stage);
      circuit.status = 'running';
      circuit.revision += 1;
      // The destination must be installed BEFORE the next plan is emitted: survivalArena and
      // swarmArena read the run's own arenaId through their registered slots.
      run.arenaId = choice.arenaId;
      run.telemetry.circuit = circuit;
      this._emit('run:circuitChoiceApplied', {
        offerId, accepted: true, kind: 'route', arenaId: choice.arenaId, circuit: circuitFor(run),
      });
      return;
    }
    if (choice.kind === 'event') {
      if (circuit.status !== 'route' || circuit.card || choice.stage !== circuit.clearedStages + 1) {
        this._emit('run:circuitChoiceApplied', {
          offerId, accepted: false, kind: 'event', reason: 'That event is not on offer.',
        });
        return;
      }
      circuit.card = { id: CIRCUIT_EVENT.id, stage: choice.stage };
      circuit.revision += 1;
      run.telemetry.circuit = circuit;
      this._emit('run:circuitChoiceApplied', {
        offerId, accepted: true, kind: 'event', circuit: circuitFor(run),
      });
      return;
    }
    if (choice.kind === 'salvage' || choice.kind === 'leave') {
      if (circuit.status !== 'route' || !circuit.card || circuit.card.stage !== choice.stage) {
        this._emit('run:circuitChoiceApplied', {
          offerId, accepted: false, kind: choice.kind, reason: 'That answer is not on the card.',
        });
        return;
      }
      const stage = circuit.card.stage;
      const dest = (CIRCUIT_DESTINATIONS[stage] || [])[0];
      if (!dest) {
        this._emit('run:circuitChoiceApplied', {
          offerId, accepted: false, kind: choice.kind, reason: 'That stage has no room.',
        });
        return;
      }
      let salvage = null;
      if (choice.kind === 'salvage') {
        salvage = circuitSalvageOffer(this.state);
        if (!salvage) {
          this._emit('run:circuitChoiceApplied', {
            offerId, accepted: false, kind: 'salvage',
            reason: 'The hull has no open hardpoint for that salvage.',
          });
          return;
        }
        const before = Number.isFinite(run.credits) ? run.credits : 0;
        const cost = CIRCUIT_EVENT.salvageCost;
        if (!(before >= cost)) {
          this._emit('run:circuitChoiceApplied', {
            offerId, accepted: false, kind: 'salvage',
            reason: 'Not enough run credits to salvage.',
          });
          return;
        }
        this._emit('run:spendRequested', { credits: cost, reason: 'circuit_derelict_salvage' });
        const paid = liveSurvivalRun(this.state);
        if (!paid || paid.credits !== before - cost) {
          this._emit('run:circuitChoiceApplied', {
            offerId, accepted: false, kind: 'salvage', reason: 'The purse refused the salvage.',
          });
          return;
        }
        const paidCircuit = circuitFor(paid);
        if (!paidCircuit || !paidCircuit.card) {
          this._emit('run:awardRequested', { credits: cost, reason: 'circuit_derelict_refund' });
          this._emit('run:circuitChoiceApplied', {
            offerId, accepted: false, kind: 'salvage', reason: 'The card is no longer on the table.',
          });
          return;
        }
        const installed = this._installCircuitRoom(paid, paidCircuit, stage, dest);
        this._emit('run:circuitChoiceApplied', {
          offerId, accepted: true, kind: 'salvage', arenaId: installed.arenaId,
          salvage, circuit: circuitFor(paid),
        });
        return;
      }
      const installed = this._installCircuitRoom(run, circuit, stage, dest);
      this._emit('run:circuitChoiceApplied', {
        offerId, accepted: true, kind: 'leave', arenaId: installed.arenaId, circuit: circuitFor(run),
      });
      return;
    }
    if (choice.kind === 'service') {
      if (circuit.status !== 'route' || circuit.card || circuit.service
        || choice.stage !== circuit.clearedStages + 1) {
        this._emit('run:circuitChoiceApplied', {
          offerId, accepted: false, kind: 'service', reason: 'That service is not on offer.',
        });
        return;
      }
      const svc = CIRCUIT_SERVICES.find((entry) => entry.id === choice.serviceId);
      if (!svc) {
        this._emit('run:circuitChoiceApplied', {
          offerId, accepted: false, kind: 'service', reason: 'That service is not on offer.',
        });
        return;
      }
      if (svc.id === 'armory') {
        circuit.service = { id: 'armory', stage: choice.stage };
        circuit.revision += 1;
        run.telemetry.circuit = circuit;
        this._emit('run:circuitChoiceApplied', {
          offerId, accepted: true, kind: 'service', serviceId: 'armory', circuit: circuitFor(run),
        });
        return;
      }
      if (svc.id === 'repair') {
        const player = this._playerEntity();
        const hullMax = Number(player && player.hullMax);
        const hull = Number(player && player.hull);
        if (!player || !(hullMax > 0) || !(hull < hullMax)) {
          this._emit('run:circuitChoiceApplied', {
            offerId, accepted: false, kind: 'service', serviceId: 'repair',
            reason: 'The hull is already sound.',
          });
          return;
        }
        const cost = svc.cost;
        const before = Number.isFinite(run.credits) ? run.credits : 0;
        if (!(before >= cost)) {
          this._emit('run:circuitChoiceApplied', {
            offerId, accepted: false, kind: 'service', serviceId: 'repair',
            reason: 'Not enough run credits to repair.',
          });
          return;
        }
        this._emit('run:spendRequested', { credits: cost, reason: 'circuit_repair' });
        const paid = liveSurvivalRun(this.state);
        if (!paid || paid.credits !== before - cost) {
          this._emit('run:circuitChoiceApplied', {
            offerId, accepted: false, kind: 'service', serviceId: 'repair',
            reason: 'The purse refused the repair.',
          });
          return;
        }
        const livePlayer = this._playerEntity();
        if (livePlayer) livePlayer.hull = livePlayer.hullMax;
        const paidCircuit = circuitFor(paid);
        if (!paidCircuit || !this._advanceCircuitService(paid, paidCircuit, choice.stage, 'repair')) {
          this._emit('run:awardRequested', { credits: cost, reason: 'circuit_repair_refund' });
          this._emit('run:circuitChoiceApplied', {
            offerId, accepted: false, kind: 'service', serviceId: 'repair',
            reason: 'The route is no longer on the table.',
          });
          return;
        }
        this._emit('run:circuitChoiceApplied', {
          offerId, accepted: true, kind: 'service', serviceId: 'repair', circuit: circuitFor(paid),
        });
        return;
      }
      if (svc.id === 'treasure') {
        const pick = circuitTreasurePick(run.seed, choice.stage, run.wave, ownedSwarmLegendaryIds(run));
        if (!pick) {
          this._emit('run:circuitChoiceApplied', {
            offerId, accepted: false, kind: 'service', serviceId: 'treasure',
            reason: 'Nothing in the box is still for sale.',
          });
          return;
        }
        const before = Number.isFinite(run.credits) ? run.credits : 0;
        if (!(before >= pick.price)) {
          this._emit('run:circuitChoiceApplied', {
            offerId, accepted: false, kind: 'service', serviceId: 'treasure',
            reason: 'Not enough run credits for that legendary.',
          });
          return;
        }
        this._emit('run:spendRequested', { credits: pick.price, reason: 'circuit_treasure' });
        const paid = liveSurvivalRun(this.state);
        if (!paid || paid.credits !== before - pick.price) {
          this._emit('run:circuitChoiceApplied', {
            offerId, accepted: false, kind: 'service', serviceId: 'treasure',
            reason: 'The purse refused the treasure.',
          });
          return;
        }
        this._emit('run:modifierRecordRequested', {
          record: {
            kind: SWARM_LEGENDARY_RECORD_KIND,
            offerId: pick.offerId,
            legendaryId: pick.id,
            name: pick.name,
            wave: Math.max(1, paid.wave),
          },
          draft: { wave: paid.wave, offered: [pick.offerId], picked: pick.offerId },
          wave: paid.wave,
        });
        const recorded = liveSurvivalRun(this.state);
        if (!recorded || !ownedSwarmLegendaryIds(recorded).includes(pick.id)) {
          this._emit('run:awardRequested', { credits: pick.price, reason: 'circuit_treasure_refund' });
          this._emit('run:circuitChoiceApplied', {
            offerId, accepted: false, kind: 'service', serviceId: 'treasure',
            reason: 'That legendary would not stay on the manifest.',
          });
          return;
        }
        const recordedCircuit = circuitFor(recorded);
        if (!recordedCircuit || !this._advanceCircuitService(recorded, recordedCircuit, choice.stage, 'treasure')) {
          this._emit('run:awardRequested', { credits: pick.price, reason: 'circuit_treasure_refund' });
          this._emit('run:circuitChoiceApplied', {
            offerId, accepted: false, kind: 'service', serviceId: 'treasure',
            reason: 'The route is no longer on the table.',
          });
          return;
        }
        this._emit('run:circuitChoiceApplied', {
          offerId, accepted: true, kind: 'service', serviceId: 'treasure',
          treasure: pick, circuit: circuitFor(recorded),
        });
        return;
      }
    }
    if (choice.kind === 'service_done') {
      if (circuit.status !== 'route' || !circuit.service || circuit.service.id !== 'armory'
        || circuit.service.stage !== choice.stage) {
        this._emit('run:circuitChoiceApplied', {
          offerId, accepted: false, kind: 'service_done', reason: 'The bench is not open.',
        });
        return;
      }
      if (!this._advanceCircuitService(run, circuit, choice.stage, 'armory')) {
        this._emit('run:circuitChoiceApplied', {
          offerId, accepted: false, kind: 'service_done', reason: 'The route is no longer on the table.',
        });
        return;
      }
      this._emit('run:circuitChoiceApplied', {
        offerId, accepted: true, kind: 'service_done', serviceId: 'armory', circuit: circuitFor(run),
      });
      return;
    }
    if (choice.kind === 'finish') {
      if (circuit.status !== 'finale') {
        this._emit('run:circuitChoiceApplied', {
          offerId, accepted: false, kind: 'finish', reason: 'The Circuit is not finished yet.',
        });
        return;
      }
      circuit.status = 'completed';
      circuit.revision += 1;
      run.telemetry.circuit = circuit;
      this._emit('run:circuitChoiceApplied', {
        offerId, accepted: true, kind: 'finish', circuit: circuitFor(run),
      });
      // runSession writes the terminal phase; no new run phase is invented.
      this._emit('run:endRequested', { outcome: 'victory', reason: 'circuit_complete', tick: this._runTick });
      return;
    }
    if (choice.kind === 'overtime') {
      if (circuit.status !== 'finale') {
        this._emit('run:circuitChoiceApplied', {
          offerId, accepted: false, kind: 'overtime', reason: 'The Circuit is not finished yet.',
        });
        return;
      }
      circuit.status = 'overtime';
      circuit.revision += 1;
      run.telemetry.circuit = circuit;
      this._emit('run:circuitChoiceApplied', {
        offerId, accepted: true, kind: 'overtime', circuit: circuitFor(run),
      });
      // The build, purse, score and seed are untouched; the armory resolves through its own path.
      return;
    }
  },

  /** Install the stage's first ordinary room and clear the card. The draft stays open. */
  _installCircuitRoom(run, circuit, stage, dest) {
    const routeEntry = { stage, arenaId: dest.arenaId, nodeId: dest.nodeId };
    circuit.route = circuit.route
      .filter((entry) => entry.stage !== stage)
      .concat([routeEntry])
      .sort((a, b) => a.stage - b.stage);
    circuit.status = 'running';
    delete circuit.card;
    circuit.revision += 1;
    run.arenaId = dest.arenaId;
    run.telemetry.circuit = circuit;
    return dest;
  },

  /** The player ship, when the sim has one. Hull writes stay on that entity. */
  _playerEntity() {
    const state = this.state;
    if (!state || state.playerId == null || !state.entities) return null;
    return typeof state.entities.get === 'function' ? state.entities.get(state.playerId) : null;
  },

  /**
   * Record a service stop and skip its stage. The route grows by one service entry and the
   * next fight, if any, is the following stage. No arena is installed and no wave is planned.
   */
  _advanceCircuitService(run, circuit, stage, serviceId) {
    if (!run || !circuit || !Array.isArray(circuit.route) || !Number.isInteger(stage)) return false;
    const routeEntry = { stage, arenaId: serviceId, nodeId: serviceId, nodeKind: 'service' };
    circuit.route = circuit.route
      .filter((entry) => entry.stage !== stage)
      .concat([routeEntry])
      .sort((a, b) => a.stage - b.stage);
    delete circuit.card;
    delete circuit.service;
    circuit.clearedStages = stage;
    circuit.revision += 1;
    if (circuit.clearedStages >= CIRCUIT_STAGE_COUNT) {
      circuit.status = 'finale';
      circuit.wonAtWave = CIRCUIT_TOTAL_ROUNDS;
    } else {
      circuit.status = 'route';
      circuit.wonAtWave = null;
    }
    run.wave = circuit.clearedStages * CIRCUIT_ROUNDS_PER_STAGE;
    if (!run.telemetry || typeof run.telemetry !== 'object') run.telemetry = {};
    run.telemetry.circuit = circuit;
    return circuitFor(run) != null;
  },

  /** The live breath offer on this run ({ id, forWave }), or null. A restored offer is only
   * live for the very next round and never for round 2 — the round-1 breath carries the first
   * card only (dir.first-ten-minutes: Kiln's first bet is after round 2, for round 3). */
  _kilnBreathOffer(run) {
    const offer = run?.telemetry?.kilnOffer;
    if (!offer || !Number.isInteger(offer.forWave) || offer.forWave < 3 || offer.forWave !== run.wave + 1) return null;
    return KILN_WAGERS.some(row => row.id === offer.id) ? offer : null;
  },

  _offerKilnBreathBet(run) {
    if (!isSwarmRuleset(run.ruleset) || !Number.isInteger(run.wave) || run.wave < 2) return;
    if (run.practice || run.telemetry?.circuit) return;
    if (isLastSurvivalWave(run)) return;
    if (compileChallenge(run.seed, run.arenaMutators, run.ruleset).skipDraft) return;
    const tele = run.telemetry || (run.telemetry = {});
    if (tele.kilnWager?.status === 'open'
      && (!Number.isInteger(tele.kilnWager.forWave) || tele.kilnWager.forWave <= run.wave)) tele.kilnWager = null;
    if (tele.kilnWager?.status === 'open') return;
    // A saved unanswered offer (quit in the breath, then Resume) restores wholesale into
    // telemetry with no live tracker: rebuild the offer state so Take/Pass land again.
    const restored = this._kilnBreathOffer(run);
    if (restored) {
      this._kiln = { wave: restored.forWave, earned: 0, offer: true, offerId: restored.id };
      return;
    }
    if (tele.kilnOffer) tele.kilnOffer = null; // stale shape or round: drop it, never block on it
    // A checkpoint start parks run.wave one below its first round, so the opening armory
    // draft sits under startWave: no bet until this run has actually flown that round.
    const startWave = Number.isInteger(tele.startWave) && tele.startWave > 1 ? tele.startWave : 1;
    if (run.wave < startWave) return;
    const forWave = run.wave + 1;
    // One bet for the round it covers, picked by the course row (swarmCourseCast): the first
    // bet is round 3's, offered here in the breath after round 2; a boss round takes the lock.
    const id = kilnWagerIdForRound(forWave, isSwarmBossWave(forWave));
    if (!id || !KILN_WAGERS.some(row => row.id === id)) return;
    tele.kilnOffer = { id, forWave };
    this._kiln = { wave: forWave, earned: 0, offer: true, offerId: id };
  },

  _takeKilnWager(p) {
    // The breath's answer: no clock ever ran on it, so none can expire it. Only the offered
    // bet (or an explicit pass) lands, and only while its breath is still the live draft.
    if (p?.eventId !== 'kiln') return;
    const run = liveSurvivalRun(this.state);
    if (!run || run.phase !== 'draft' || run.retireToken !== p.runToken) return;
    // A resumed offer has telemetry but no tracker yet (see _offerKilnBreathBet): rebuild it
    // from the live offer this verdict answers, so a restored bet is never a dead button.
    if (!this._kiln?.offer) {
      const restored = this._kilnBreathOffer(run);
      if (!restored || restored.forWave !== p.wave) return;
      this._kiln = { wave: restored.forWave, earned: 0, offer: true, offerId: restored.id };
    }
    const offer = run.telemetry?.kilnOffer;
    if (!offer || offer.forWave !== p.wave || offer.id !== this._kiln.offerId) return;
    if (p.choice === 'pass') {
      run.telemetry.kilnOffer = null;
      this._kiln = null;
      return;
    }
    if (p.choice !== offer.id || !KILN_WAGERS.some(row => row.id === p.choice)) return;
    run.telemetry.kilnOffer = null;
    run.telemetry.kilnWager = { id: offer.id, status: 'open', forWave: offer.forWave };
    this._kiln.offer = false;
    this._kiln.watchLock = offer.id === 'sigil';
    this._emit('swarm:announce', { kind: 'kiln', text: 'On the books. Double Scrap.' });
  },

  _watchKilnLock() {
    const round = this._kiln;
    const selected = this.state.player?.targetId;
    if (round.lock == null) {
      const boss = this.state.entities.get(selected)?.data?.boss;
      if (boss?.kind === 'swarm' && boss.wave === round.wave) round.lock = selected;
    } else if (selected !== round.lock) {
      // Killing a lock target also clears selection. Only dropping a *live* boss loses the bet.
      const target = this.state.entities.get(round.lock);
      round.broken = !round.bossKilled && !!target && target.alive !== false && !(target.hull <= 0);
      round.watchLock = false;
    }
  },

  _settleKilnWager(run) {
    // Called on the phase edge, after the clear bonus and chip sweep have settled. The bet
    // covers exactly its round: won, it pays that round's Scrap again (the round doubles);
    // lost, it costs nothing the pilot had.
    const round = this._kiln;
    this._kiln = null;
    const bet = run.telemetry?.kilnWager;
    if (!round || bet?.status !== 'open' || bet.forWave !== run.wave) return;
    const won = bet.id === 'clean' ? !round.hit
      : bet.id === 'chain' ? !!round.chain
      : round.bossKilled === true && !round.broken;
    bet.status = won ? 'won' : 'lost';
    bet.paid = won ? round.earned : 0;
    if (bet.paid) this._emit('run:awardRequested', { credits: bet.paid, wave: run.wave, reason: 'kiln_wager' });
    this._emit('swarm:announce', { kind: 'kiln', text: won ? 'Kiln paid. Double Scrap.' : "That's coming out of your deposit." });
  },

  _onDraftResolved() {
    const run = liveSurvivalRun(this.state);
    if (!run || run.phase !== 'draft') return;
    this._draftResolved = true;
  },

  _breathHolds(run) {
    if (!isSwarmRuleset(run.ruleset)) return false;
    const firstBreak = run.wave === 1;
    // RunSession deals the next banked hand synchronously after a choice. Once the offer is
    // empty, every hand for this break is resolved and surplus picks carry to the next one.
    // Kiln's bet never holds a breath: ignoring it is the default and costs nothing, so an
    // empty breath keeps its ordinary cadence and the unanswered offer lapses at the next round.
    return !!run.pilot?.offer && (firstBreak || !this._breathEnded);
  },

  _onBreathEnd(p) {
    const run = liveSurvivalRun(this.state);
    if (p?.wave != null) {
      // The empty-break button only shortens this cleanup. A late delivery cannot dismiss a hand.
      if (run?.phase === 'cleanup' && run.ruleset === 'swarm' && run.wave === p.wave && run.wave > 1 &&
          run.retireToken === p.runToken && !run.pilot?.banked && !run.pilot?.offer &&
          !swarmShopsThisWave(run) && !isSwarmRefitWave(run.wave)) this._cleanupTicks = 0;
      return;
    }
    if (!run || run.phase !== 'draft') return;
    if (isSwarmRuleset(run.ruleset) && run.wave === 1 && run.pilot?.offer) return;
    this._breathEnded = true;
  },

  _onRefitClosed() {
    const run = liveSurvivalRun(this.state);
    if (!run || run.phase !== 'refit') return;
    this._refitClosed = true;
  },

  /**
   * fh2.refvid.04 (B5) — a fresh Foundry run starts FACING its gate. Spawn heading was +x
   * (rot 0) with the round-one gatehouse door 280 WU dead west, so the most natural new-player
   * input (hold forward, fire) flew away from the opening attack. Orient the pilot at the
   * live gate door once, at first-round setup, before control is handed over. The starting
   * position and the gate stay where they are; no other round or arena is re-aimed.
   */
  _faceFoundryGateOnFirstRound(player, wave) {
    const run = this.state.run;
    if (wave !== 1 || !player || player.alive === false || run?.practice || run?.telemetry?.circuit) return;
    if (!this._foundryHeadingPending || this._queuedChallenge || this._openingLesson) return;
    if (!player.pos || !Number.isFinite(player.pos.x) || !Number.isFinite(player.pos.z)) return;
    const hall = ensureFoundryHall(this.state);
    const gate = hall && hall.gateDoor && hall.gateDoor.pos;
    if (!gate || !Number.isFinite(gate.x) || !Number.isFinite(gate.z)) return;
    const dx = gate.x - player.pos.x;
    const dz = gate.z - player.pos.z;
    if (Math.hypot(dx, dz) < 1e-6) return;
    this._foundryHeadingPending = false;
    player.rot = Math.atan2(dz, dx);
    player.prevRot = player.rot;
    if (Number.isFinite(player.angVel)) player.angVel = 0;
    // Let physics check the live occupant and frame origin before resyncing.
    (player.flags ??= {}).noInterp = true;
    this.registry?.get?.('physics')?.seatRelocatedPlayerBody?.();
  },

  _planCurrentWaveIntro(run) {
    if (this._waveIntroHandled) return;
    const error = circuitStateError(run);
    if (error) {
      this._planFailed = true;
      this._emit('run:wavePlanFailed', { wave: run.wave + 1, error: 'circuit_invalid', issues: [error], tick: this._runTick });
      return;
    }
    const nextWave = run.wave < 1 ? 1 : run.wave + 1;
    const endless = isEndlessRuleset(run.ruleset);
    const swarm = isSwarmRuleset(run.ruleset);
    const block = isBlockRuleset(run.ruleset);
    const waveCap = swarm
      ? (isSwarmDeepRun(run) ? SWARM_DEEP_WAVE_MAX : SWARM_WAVE_MAX)
      : (endless
        ? SURVIVAL_ENDLESS_WAVE_MAX
        : (block ? SURVIVAL_TEMPLATE_BLOCK : SURVIVAL_RUN_WAVE_COUNT));
    if (nextWave > waveCap) {
      this._waveIntroHandled = true;
      return;
    }
    // SWARM-08 B5 — the finite journey descriptor for this round, or null for ordinary Swarm
    // and Circuit Overtime (waves 17+ plan as ordinary Swarm).
    // The ring belongs to the fight the ship is in. A later stage changes the arena
    // id and does not move the ship, so a catalog spawn would leave the ring behind.
    const entities = this.state && this.state.entities;
    const player = entities && this.state.playerId != null && typeof entities.get === 'function'
      ? entities.get(this.state.playerId)
      : null;
    const origin = player && player.alive !== false && player.pos
      && Number.isFinite(player.pos.x) && Number.isFinite(player.pos.z)
      ? { x: player.pos.x, z: player.pos.z }
      : null;
    const { act, plan } = planSurvivalRound(run, nextWave, { playerOrigin: origin, teachOpening: this._openingLesson });
    if (isPlanError(plan)) {
      this._planFailed = true;
      this._emit('run:wavePlanFailed', {
        wave: nextWave,
        error: plan && plan.error ? plan.error : 'invalid_input',
        issues: plan && Array.isArray(plan.issues) ? plan.issues : [],
        tick: this._runTick,
      });
      return;
    }
    this._planFailed = false;
    this._waveIntroHandled = true;
    run.wave = nextWave;
    run.act = act;
    run.wavePlanId = typeof plan.id === 'string' ? plan.id : null;
    const rules = plan.completionRules;
    const cleanupTicks = rules && Number.isInteger(rules.cleanupTicks)
      ? rules.cleanupTicks
      : SURVIVAL_CLEANUP_TICKS;
    this._cleanupTicks = cleanupTicks < 0 ? 0 : cleanupTicks;
    this._faceFoundryGateOnFirstRound(player, nextWave);
    this._emit('run:wavePlanned', { wave: run.wave, plan, tick: this._runTick, runToken: run.retireToken });
    if (plan.systemEvent && !this._systemEventIds.has(plan.systemEvent.id)) {
      this._systemEventIds.add(plan.systemEvent.id);
      this._emit('run:systemEvent', {
        wave: run.wave,
        id: plan.systemEvent.id,
        tick: this._runTick,
      });
    }
  },

  _requestCleanupExit(run) {
    // C01-01 — clearing the Pit's last round IS the win: no armory and no bench stand between
    // the Forge Regent's fall and the results screen.
    if (isSwarmRuleset(run && run.ruleset) && isLastSurvivalWave(run)) {
      this._requestTransition('cleanup', 'victory', REASON_ACT_COMPLETE);
      return;
    }
    // A swarm run takes its CARD FIRST on a wave that is both. `draft -> refit` is a legal edge,
    // so a wave-10 stop is draft then bench rather than a bench instead of the draft the player
    // came for. The arc keeps its own shape: there, wave 10 has always been a bench and nothing
    // else, and the two rulesets are not obliged to agree.
    if (isSwarmRuleset(run && run.ruleset) && swarmShopsThisWave(run)) {
      this._requestTransition('cleanup', 'draft', REASON_DRAFT_OPEN);
      return;
    }
    if (this._isRefitWave(run)) {
      this._requestTransition('cleanup', 'refit', REASON_REFIT_OPEN);
      return;
    }
    if (isLastSurvivalWave(run)) {
      this._requestTransition('cleanup', 'victory', REASON_ACT_COMPLETE);
      return;
    }
    this._requestTransition('cleanup', 'draft', REASON_DRAFT_OPEN);
  },

  _draftNext(run) {
    if (isLastSurvivalWave(run)) return 'victory';
    // The bench comes after the card on a swarm refit wave — see _requestCleanupExit.
    if (isSwarmRuleset(run && run.ruleset) && this._isRefitWave(run)) return 'refit';
    return 'wave_intro';
  },

  _draftReason(run) {
    if (isLastSurvivalWave(run)) return REASON_ACT_COMPLETE;
    if (isSwarmRuleset(run && run.ruleset) && this._isRefitWave(run)) return REASON_REFIT_OPEN;
    return REASON_PICK_DONE;
  },

  _refitNext(run) {
    if (isLastSurvivalWave(run)) return 'victory';
    return 'wave_intro';
  },

  _refitReason(run) {
    if (isLastSurvivalWave(run)) return REASON_ACT_COMPLETE;
    return REASON_REFIT_DONE;
  },

  _isRefitWave(run) {
    const wave = run && Number.isInteger(run.wave) ? run.wave : 0;
    if (isSwarmRuleset(run && run.ruleset)) return wave > 0 && wave % SWARM_REFIT_EVERY === 0;
    // PQ-133.04 R4: a block run never benches. Without this, the scored refit-at-ten rule
    // would put a refit between the wave-ten clear and the victory the block exists to reach.
    if (isBlockRuleset(run && run.ruleset)) return false;
    return wave > 0 && wave % SURVIVAL_REFIT_EVERY === 0;
  },

  _onExtractionRequested() {
    const run = liveSurvivalRun(this.state);
    if (!run) return;
    if (run.phase !== 'cleanup' && run.phase !== 'refit') return;
    if (!isExtractionWindow(run.wave)) return;
    this._emit('run:endRequested', {
      outcome: 'aborted',
      reason: 'extracted',
      tick: this._runTick,
    });
  },

  /**
   * The window's middle seat: bank half the purse and keep flying the rest. The spend moves
   * the banked part out of the run wallet through the ordinary purse owner, and the secured
   * stamp rides telemetry the way the stake, threats and hangar already do — the run state
   * schema is closed to a new top-level field. Settlement reads the stamp in
   * hangarBankInput: banked-now means banked forever, and only the remainder answers to the
   * ending's fraction, so a later death or cash-out can never pay the same salvage twice.
   *
   * The window and phase gates are extraction's own, and the offer's refusal is honest —
   * a purse too thin to halve into a whole credit banks nothing and stamps nothing.
   */
  _onPartialBankRequested() {
    const run = liveSurvivalRun(this.state);
    if (!run) return;
    if (run.phase !== 'cleanup' && run.phase !== 'refit') return;
    if (!isExtractionWindow(run.wave)) return;
    const offer = partialBankOffer(run);
    if (!offer) return;
    const before = Number.isFinite(run.credits) ? run.credits : 0;
    this._emit('run:spendRequested', { credits: offer.amount, reason: 'partial_bank' });
    const paid = liveSurvivalRun(this.state);
    if (!paid || paid.credits !== before - offer.amount) return;
    if ((paid.phase !== 'cleanup' && paid.phase !== 'refit') || !isExtractionWindow(paid.wave)) {
      // The window closed between the ask and the spend landing — hand the salvage back
      // rather than stamp a bank the run was no longer selling. Same repair the Circuit's
      // salvage uses when the card leaves the table mid-payment.
      this._emit('run:awardRequested', { credits: offer.amount, reason: 'partial_bank_refund' });
      return;
    }
    if (!paid.telemetry || typeof paid.telemetry !== 'object') paid.telemetry = {};
    const secured = (Number.isFinite(paid.telemetry.securedBounty)
      ? Math.trunc(paid.telemetry.securedBounty) : 0) + offer.amount;
    paid.telemetry.securedBounty = secured;
    this._emit('run:partialBanked', {
      credits: offer.amount,
      secured,
      remaining: paid.credits,
      wave: Number.isInteger(paid.wave) ? paid.wave : 0,
      tick: this._runTick,
    });
  },

  /**
   * C01-03 — `Keep going` on the round-30 win. The victory already published: the record is
   * written and the purse is banked, so the run may not simply hand the wallet back to the
   * same waves. The phase table has no `victory -> wave_intro` edge, so the resume rides the
   * legal teardown-and-reboard path — `victory -> inactive -> loadout -> draft`, the same
   * armory entry every swarm run takes — which drops the run back into the ordinary
   * between-round flow with wave, build and seed intact. Landing in `draft` also re-opens
   * the spend gate, so the banked purse leaves the wallet here: post-win earnings then
   * answer to the ending's own fraction, exactly the death rule's promise.
   */
  _onSwarmDeepRequested() {
    const run = liveSurvivalRun(this.state);
    if (!run || run.kind !== 'survival' || !isSwarmRuleset(run.ruleset)) return;
    if (run.phase !== 'victory') return;
    if (!Number.isInteger(run.wave) || run.wave < SWARM_WAVE_MAX) return;
    const telemetry = run.telemetry || (run.telemetry = {});
    if (telemetry.deepContinued === true) return;
    telemetry.deepContinued = true;
    this._emit('run:transitionRequested', {
      expectedPhase: 'victory', nextPhase: 'inactive', reason: 'swarm_deep_continue', tick: this._runTick,
    });
    this._emit('run:transitionRequested', {
      expectedPhase: 'inactive', nextPhase: 'loadout', reason: 'swarm_deep_continue', tick: this._runTick,
    });
    this._emit('run:transitionRequested', {
      expectedPhase: 'loadout', nextPhase: 'draft', reason: 'swarm_deep_continue', tick: this._runTick,
    });
    const live = liveSurvivalRun(this.state);
    if (!live || live.phase !== 'draft') {
      // A hop was refused — the stamp must not outlive the run it was promised to.
      if (live && live.telemetry) live.telemetry.deepContinued = false;
      return;
    }
    if (Number.isFinite(live.credits) && live.credits > 0) {
      this._emit('run:spendRequested', { credits: live.credits, reason: 'swarm_win_bank' });
    }
    // The win's settle already paid every secured credit home; the stamp is spent. Left in
    // place it would bank the same salvage again on the next ending. The spend just cloned
    // the run — write through the live handle, never the spent snapshot.
    const settled = liveSurvivalRun(this.state);
    if (settled && settled.telemetry) settled.telemetry.securedBounty = 0;
    this._emit('run:swarmDeepContinued', {
      wave: Number.isInteger(settled && settled.wave) ? settled.wave : live.wave,
      tick: this._runTick,
    });
  },

  _onPlayerDeath() {
    const run = liveSurvivalRun(this.state);
    if (!run) return;
    this._lastDeath = {
      tick: Number.isFinite(this.state.tick) ? this.state.tick | 0 : 0,
      simTime: Number.isFinite(this.state.simTime) ? this.state.simTime : 0,
    };
  },

  _requestTransition(expectedPhase, nextPhase, reason) {
    this._pendingFrom = expectedPhase;
    this._pendingTo = nextPhase;
    if (!this.bus || typeof this.bus.emit !== 'function') return;
    this.bus.emit('run:transitionRequested', {
      expectedPhase,
      nextPhase,
      reason,
      runToken: this.state.run.retireToken,
      tick: this._runTick,
    });
  },

  _emit(event, payload) {
    if (this.bus && typeof this.bus.emit === 'function') this.bus.emit(event, payload);
  },
};
