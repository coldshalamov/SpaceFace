// src/systems/story.js — the narrative overlay system.
//
// This is the system that makes the story spine ACTUALLY REACH THE PLAYER. It owns no sim money,
// cargo, or rep (§0.6) — it only READS state and EMITS three kinds of events the UI renders:
//
//   comms:popup    { id, sender, text, category, ttl, persist, note? }
//   graffiti:show  { line, where, author?, beat? }   where: 'airlock'|'shipyard'|'clearing'|'chain_dest'|'bulkhead'
//   hud:phase      { phase: 1|2|3, beat, lie }        lie: 'stable_load'|'manifest_silent_correct'|'civilian_tag_flicker'|'phase3_freeze'|null
//
// It listens to the missions system's `story:beatAdvanced{fromIndex,toIndex,branch}` event and, on
// each beat transition, fires the canonical devices for that beat (from data/narrative.js
// BEAT_CONTENT). It also drives ambient comms on a timer, conditional trap comms, the Ashfall Reach
// endgame choice, and the wormhole-jump (Choice C) detection.
//
// CANONICAL SOURCE: docs/worldbuilding/story/* (STORY-SPINE, COMMS-MICRO-POPUPS, HUD-META-ARC,
// ENDGAME-B7-REDESIGN). Existing lines remain in data/narrative.js. Written finales and testimony
// are authored in story/endings/finaleContent.js; ending ids and owner consequences remain canonical.
//
// STATE: extends state.story (owned by missions.js) with narrative fields:
//   state.story = {
//     beatIndex, branch, flags, chainProgress,        // (owned by missions.js — we READ these)
//     phase: 1,                                        // HUD meta-arc phase (1/2/3) — WE own this
//     seenComms: { <id>: true },                       // comms that fired once and shouldn't repeat
//     ambientQueue: [..ids..],                         // shuffled ambient comms pool (this session)
//     ambientTimerS: number,                           // time until next ambient comms
//     rngSeed: uint32,                                  // serialized narrative/ambient RNG stream
//     scheduled: [{ at, kind, ... }],                   // deterministic sim-time narrative queue
//     elroyAirlockPending: { line, where, beat, outcome },        // Elroy wall retained for next dock (absent until retained)
//     graffitiShown: { <where:line>: true },           // dedupe (bulkhead graffiti can re-show per beat)
//     endgameChoice: null | 'A'|'B'|'C'|'D'|'E',       // which ending the player took (null until chosen)
//     endgameOffered: false,                           // B7 choice has been presented
//     endgameDeclined: ['A',..],                       // choices the player passed on (for Choice E)
//   }
//
// SERIALIZATION: serialize()/deserialize() round-trip state.story (missions.js already serializes
// the base fields; we add the narrative fields defensively in deserialize).
import {
  COMMS, GRAFFITI, BEAT_CONTENT, POST_SPINE_BEAT_CONTENT, KURTZ,
  COLD_START, ENDING_AIRLOCK_GRAFFITI, ENDING_RETURN_ACK, ENDING_STATION_ACK,
  HELIOS_BAY7, STORY_ENTRY_CONTACT, THREAD_B_FRAGMENT_ID,
  CHARACTER_INTERRUPTS, SHIP,
} from '../data/narrative.js';
import { SECTOR_BY_ID } from '../data/sectors.js';
import { elroyLedgerNote, reconcileElroyLedgerRows } from '../story/campaign47a/elroyLedger.js';
import {
  ORRIN_WITNESS_CONTACT_ID,
  ORRIN_WITNESS_SECTOR_ID,
  ORRIN_WITNESS_SOURCE_SHAPE_ID,
  ORRIN_WITNESS_STATION_ID,
  ORRIN_WITNESS_SUBMISSION_EVENT,
  isOrrinWitnessRecorder,
  orrinWitnessSource,
  orrinWitnessCase,
} from '../data/orrinWitnessCase.js';
import { addCargo } from './cargo.js';
import { drawSeeded, hash32 } from '../core/rng.js';
import {
  conflictReactionPackId,
  conflictReactionSurfaceForStation,
  normalizeConflictFlipFact,
  selectConflictReaction,
} from '../data/conflictReactions.js';
import {
  livingHullWithScar,
  normalizeLivingHull,
} from '../core/livingHull.js';
import { isOpeningSettling } from '../onboarding/opportunityAdmission.js';
import { isSurvivalRunLive } from './adventureMigration.js';
import {
  normalizeStoryNewGamePlusRecord,
  storyNewGamePlusRecord,
} from '../core/newGamePlus.js';
// Campaign 47-A sidecar: ending sandbox/receipt meta only — endgameChoice stays canonical on state.story.
import {
  BEAT_STATUS,
  beatDefAt,
  ensureCampaign47aState,
  noteSandboxMode,
  pushCampaignHistory,
  pushCampaignReceipt,
  pushChoiceLog,
  primaryCommsForBeat,
  recoverEncounter,
} from '../story/campaign47a/index.js';
// M5 pure endings eligibility + resolution plans (five endings + sandbox continuation).
import {
  ENDING_DEFS,
  endingDef,
  isEndingId,
  SANDBOX_ID,
  SANDBOX_MODE_OPEN_FRONTIER,
  advancePostEndingContinuity,
  createPostEndingContinuity,
  evaluateEndingEligibility,
  isSandboxId,
  listBoardEligibleEndingIds,
  listEndingEligibility,
  normalizePostEndingContinuity,
  planEndingResolution,
  planPendingConfirmation,
  snapshotEndingFacts,
  evaluateSharedGate,
  assessEndingHistory,
  advanceWrittenFinale,
  normalizeWrittenFinale,
  isWrittenFinaleActive,
  writtenEndingArchive,
  endingAmbientLine,
  endingHomeGraffiti,
  endingContinuationLine,
} from '../story/endings/index.js';
import { continuationJobPermitted, newGamePlusConsequenceLine } from '../story/endings/continuationAccess.js';
import { normalizeStoryFacts, recallStoryFact, recordCareerDecision, recordStoryFact } from '../story/storyFacts.js';
import { vergeEvidenceLinked } from './shipLedger.js';
import { normalizeSeedCharter, seedCharterPaidReceipt, seedRemittanceComparison } from './seedCharter.js';

const ASHFALL = 'sector_ashfall_reach';
const VALE_PROFIT_ID = 'story_vale_profit_100k';
const VALE_CONFLICT_ID = 'story_vale_conflict_flip';
const VALE_CLAIM_ID = 'story_vale_claim_charter';
const VALE_PROFIT_THRESHOLD = 100000;
const DEEP_REACH_VERGE_GATE_ID = 'gate_deep_reach_revoked';
export const HELIOS_BAY7_PROXIMITY_WU = 320;
// Sim-seconds a fight holds the story channel. Eligibility stays; the line waits for the lull.
const STORY_CALM_GAP_S = 8;

// Ambient comms cadence: one every 45–90s of flight sim time (the "constant low-grade migraine").
const AMBIENT_MIN_S = 45;
const AMBIENT_MAX_S = 90;
// SP2-188 — the channel respects the reader: a session that ended with every popup read
// (flag `read_everything`, written by special500ReadEverything) widens the ambient cadence
// by a quarter — 20% fewer lines an hour. Same table, same shuffle, quieter delivery.
const AMBIENT_RESPECT_MULT = 1.25;
// Phase 3 ambient cools to one every 2–4 min (the channel has gone quiet; the system stopped needing to talk).
const AMBIENT_MIN_S_P3 = 120;
const AMBIENT_MAX_S_P3 = 240;
// Character interrupts (SFQ-B068) poll at this cadence; conds are steady-state observable facts,
// so a poll that holds off simply catches the same fact on a later tick (eligibility survives).
const CHARACTER_INTERRUPT_POLL_S = 5;
// The exact ids whose voice:surface receipt spends the once-per-save (review hardening: a future
// system must not inherit the spend by reusing the `char_` prefix).
const CHARACTER_INTERRUPT_IDS = new Set(CHARACTER_INTERRUPTS.map((def) => def.id));

const RECOVERY_COMMS_ID = /^story_recovery_([4-7])_\d+$/;
const LEGACY_RESERVED_COMMS_ID = /^(?:ending_station_[A-E]_.+|ending_return_[A-E]|finale_announced|ngplus_consequence)$/;

function scheduledOrSeenComms(storyState, id) {
  return storyState.seenComms?.[id]
    || storyState.scheduled?.some((event) => event?.kind === 'comms' && event.id === id);
}

// Sim-seconds the force-Elroy bulkhead line keeps the ship's bulkhead before Book 3's
// bulkhead writing replaces it — the same 8 s the airlock hold gives a place line.
const ELROY_THIRD_TAG_HOLD_S = 8;

// The outcome airlock wall is retained in story state for delivery at the next dock:
// the in-flight airlock showing expires after seconds, the wall must not.
function normalizeElroyAirlockPending(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  if (raw.line !== GRAFFITI.THEY_WERE_CARRYING_MEDICINE
      && raw.line !== GRAFFITI.THIRD_TAG_MEANS_SURVIVOR) return null;
  return {
    line: raw.line,
    where: 'airlock',
    beat: 2,
    outcome: raw.outcome === 'custody' || raw.outcome === 'force' ? raw.outcome : null,
  };
}

// Saves taken just after entering Book 2 under the former design carry its delayed
// Elroy graffiti in the scheduled queue. Those lines now answer the writ itself, so a
// restored queue must never fire them ahead of the resolution.
const OBSOLETE_ELROY_GRAFFITI_LINES = new Set([
  GRAFFITI.THEY_WERE_CARRYING_MEDICINE,
  GRAFFITI.ELROY_THIRD_TAG,
  GRAFFITI.THIRD_TAG_MEANS_SURVIVOR,
]);

function discardObsoleteElroyGraffiti(scheduled) {
  return scheduled.filter((event) => !(event && event.kind === 'graffiti'
    && OBSOLETE_ELROY_GRAFFITI_LINES.has(event.line)));
}

export const story = {
  name: 'story',

  init(ctx) {
    this.state = ctx.state;
    this.bus = ctx.bus;
    this.helpers = ctx.helpers;
    this.registry = ctx.registry;
    const state = this.state, bus = this.bus;

    this._ensureState();
    state.story.writtenFinale = this._validatedWrittenFinale(state.story.writtenFinale);

    // ── The core hook: missions advanced the story spine. Fire that beat's devices. ──────────
    bus.on('story:beatAdvanced', (p) => this._onBeatAdvanced(p || {}));
    bus.on('story:elroyResolved', (p) => this._onElroyResolved(p || {}));

    // ── Ambient + trap comms timer (driven from update()). ───────────────────────────────────
    bus.on('game:started', (p) => this._onNewGame(p || {}));
    bus.on('save:loaded', () => this._onLoaded());
    bus.on('encounter:resolved', (p) => {
      this._onOrrinWitnessTransition(p || {});
      this._maybeSpeakBeatRecovery('encounter:resolved');
    });
    bus.on('signal:investigated', (p) => this._onOrrinWitnessEvidence(p || {}));
    bus.on('orrinWitness:evidenceEnsured', (p) => this._onOrrinWitnessEnsured(p || {}));
    // ── Ambient comms registry (E1 depth-program consequences). A registered line is durable
    // story state and is voiced once when it registers — the ghost mayday actually reaches the
    // player instead of dying on the bus. Tone changes only update the registry.
    bus.on('ambientComms:register', (p) => this._onAmbientCommsRegister(p || {}));
    bus.on('ambientComms:toneChanged', (p) => this._onAmbientCommsToneChanged(p || {}));
    // The arbiter's surface receipt is what spends a character interrupt's once-per-save (SFQ-B068):
    // queued-then-dropped lines stay eligible; only a line the player actually heard is seen.
    bus.on('voice:surface', (p) => this._onCharInterruptSurfaced(p || {}));
    // ── An encounter's vultured winner turning on the player deserves a warning line. ─────────
    bus.on('encounter:winnerHostile', (p) => this._onEncounterWinnerHostile(p || {}));
    // The first-hour rail hands over at the first dock: Kessler names the one live job there.
    bus.on('tutorial:finished', () => {
      this._scheduleColdStartKesslerLine();
      this._recoverValeMilestones();
    });
    bus.on('story:playerChoiceRecorded', (p) => this._recordChoiceFact(p || {}));
    bus.on('story:vergeEvidenceRecorded', (p) => this._recordVergeFact(p || {}));
    bus.on('story:kurtzLedger', (p) => this._recordKurtzFact(p || {}));
    bus.on('story:vergeValeGatesRevoked', (p) => this._recordVergeRevokeFact(p || {}));
    // Row 444 — a deliberate board tie is a submission intent; the docked sim may not be ticking,
    // so the event path resolves immediately and the update() poll is the mid-flight fallback.
    bus.on('ledger:evidenceLinked', () => this._maybeResolveVergeBoardChain());
    bus.on('career:origin:offered', (p) => this._recordCareer('offered', p || {}));
    bus.on('career:origin:declined', (p) => this._recordCareer('declined', p || {}));
    bus.on('career:origins:declined', (p) => this._recordCareer('declined', p || {}));
    bus.on('career:origins:accepted', (p) => this._recordCareer('chosen', p || {}));
    // The bundle emits one row per live offer; only offers the player can actually take are
    // recorded as "offered" so the ledger never lists a door it never really opened.
    bus.on('career:origins:offered', (p) => {
      const offers = p && Array.isArray(p.offers) ? p.offers : [];
      for (const offer of offers) {
        if (offer && offer.canAccept === true) this._recordCareer('offered', offer);
      }
    });
    bus.on('career:origins:abandoned', (p) => this._recordCareer('abandoned', p || {}));
    bus.on('career:ladder:offered', (p) => this._recordCareer('offered', p || {}));
    bus.on('career:ladder:choose', (p) => this._recordCareer('chosen', p || {}));
    bus.on('career:ladder:stepActive', (p) => {
      // Committing a run's first step IS the career choice; the fact id dedupes later activations.
      if (p && (p.stepIndex | 0) === 0) this._recordCareer('chosen', p);
    });
    bus.on('career:ladder:choiceResolved', (p) => this._recordCareer('choice', p || {}));
    bus.on('career:ladder:stepDone', (p) => this._recordCareer('ladder', p || {}));
    bus.on('career:ladder:stepRecovered', (p) => this._recordCareer('recovered', p || {}));
    bus.on('career:ladder:completed', (p) => this._recordCareer('completed', p || {}));
    bus.on('career:ladder:progress', (p) => {
      if (p && p.status === 'declined') this._recordCareer('declined', p);
      else if (p && p.status === 'abandoned') this._recordCareer('abandoned', p);
    });
    // While the tutorial owns the one-voice channel, suppress its tutorial-line windows so ambient
    // comms can't stomp a beat's verb. The tutorial system announces each line via tutorial:say.
    bus.on('tutorial:say', () => {
      this._lastTutorialSayS = (this.state.simTime || 0);
    });

    // ── Graffiti at airlock/shipyard fires when the player docks (the station hub is open). ──
    bus.on('dock:docked', (p) => this._onDocked(p || {}));
    // ── Bulkhead graffiti (player's own hand) fires on sector enter / beat — handled in beat logic.

    // ── Endgame (B7): present the choice once the gate is met; detect the wormhole jump (C). ─
    bus.on('sector:enter', (p) => this._onSectorEnter(p || {}));
    bus.on('jump:departurePreflight', (p) => this._onDeparturePreflight(p || {}));
    bus.on('jump:chargeStart', (p) => this._onJumpChargeStart(p || {}));
    bus.on('jump:unfiledConfirmed', () => this._resolveEndgameDisposition('C'));
    // UI intent: player accepted an endgame choice from the overlay.
    // Without confirm: stages pending + endgame:confirmRequired. With confirm:true or ui:endgameConfirm: resolves once.
    bus.on('ui:endgameChoose', (p) => this._onEndgameChoose(p || {}));
    bus.on('ui:endgameConfirm', (p) => this._onEndgameConfirm(p || {}));
    bus.on('ui:endgameDecline', (p) => this._onEndgameDecline(p || {}));
    // Read-only archive intent. The finale itself uses the existing comms/graffiti/HUD consumers.
    bus.on('ui:endingArchiveOpen', () => {
      const archive = this.getWrittenEndingArchive();
      if (archive) this.bus.emit('endgame:archive', archive);
    });
    bus.on('ui:endgameSandbox', (p) => this._onEndgameChoose({ ...(p || {}), choice: SANDBOX_ID, confirm: !!(p && p.confirm) }));
    bus.on('ui:endgameUnfiledJump', () => this._requestUnfiledJump());
    bus.on('ui:endgameUnfiledJumpConfirm', () => this.bus.emit('world:confirmUnfiledJump', { source: 'choice_c' }));
    bus.on('ui:endgameDepartAshfall', (p) => this._departAshfall(p || {}));
    bus.on('ui:endgameStayAshfall', () => this._resolveEndgameDisposition('D'));
    // Ending C: loop-return receipt/sandbox only — never resets beatIndex or closes flight.
    bus.on('endgame:loopBack', (p) => this._onEndgameLoopBack(p || {}));
    // Endings continue into normal public gameplay. These are existing player-driven events, not
    // fixture inputs or a second mission system; the durable continuity record advances once per
    // distinct mission/route/region/scan and unlocks one authored replay hook.
    bus.on('mission:completed', (p) => this._onContinuationMission(p || {}));
    bus.on('mission:failed', () => this._maybeSpeakBeatRecovery('mission:failed'));
    bus.on('economy:tradeCompleted', (p) => {
      this._noteStoryRoute('trade');
      this._onValeProfitMilestone();
      this._onPostEndingSignal('economy:tradeCompleted', p || {});
    });
    bus.on('economy:grantCredits', (p) => this._onAutomationRemittance(p || {}));
    bus.on('automation:traderCycleCompleted', (p) => this._onSeedCharterRemittance(p || {}));
    bus.on('asset:deployed', () => {
      this._armValeRemittanceWatch();
      this._maybeSpeakBeatRecovery('asset:deployed');
    });
    bus.on('conflict:flip', (p) => {
      const payload = p || {};
      this._recordConflictReaction(payload);
      this._onValeConflictMilestone(payload);
    });
    bus.on('claim:claimed', (p) => {
      this._noteStoryRoute('salvage');
      this._onValeClaimMilestone(p || {});
    });
    bus.on('salvage:completed', () => this._noteStoryRoute('salvage'));
    bus.on('combat:fire', (p) => this._noteCombatPressure(p || {}));
    bus.on('combat:hit', (p) => this._noteCombatPressure(p || {}));
    bus.on('sector:enter', (p) => this._onPostEndingSignal('sector:enter', p || {}));
    bus.on('scan:completed', (p) => this._onPostEndingSignal('scan:completed', p || {}));
    bus.on('scan:completed', (p) => this._onHeliosBay7ScanPulse(p || {}));
    bus.on('signal:scanResults', (p) => this._onHeliosBay7ScanPulse(p || {}));
    // NXI-179 — a revised clue reading gets a story response that explains the change and keeps
    // the earlier sighting on record, instead of the detail line silently rewriting itself.
    bus.on('signal:scanResults', (p) => this._onSignalClueRevision(p || {}));
    // UI intent: player opened/took/dropped the ledger with the Kurtz figure.
    bus.on('ui:kurtzInteract', (p) => this._onKurtzInteract(p || {}));
    bus.on('ui:heliosBay7Scan', () => this._onHeliosBay7Scan());
    bus.on('ui:talkContact', (p) => this._onVergeKellEvidence(p || {}));
    bus.on(ORRIN_WITNESS_SUBMISSION_EVENT, (p) => this._onOrrinWitnessSubmission(p || {}));
    bus.on('factionPresence:archiveEvidenceRead', (p) => this._onVergeArchiveEvidence(p || {}));

    // ── B8 — Wren artifact thread: salvaged communicator carries a coordinate file that never resolves.
    bus.on('salvage:communicatorFound', () => this._onB8SalvageTrigger());
  },

  // ── Per-tick: ambient + trap comms scheduling (skips while docked/paused/menu). ─────────────
  update(dt, state) {
    if (state.mode && state.mode !== 'flight') return;
    // The narrative overlay is adventure-only; a live Crucible run pumps no comms.
    if (isSurvivalRunLive(state.run)) return;
    const s = state.story;
    if (!s) return;
    // Sealed testimony owns the channel until its final line has had time to be read. Sim-time
    // never advances in a paused game; docked flight may deliver if its simulation still runs.
    this._pumpWrittenFinale();
    if (this._writtenFinaleHoldsChannel()) return;
    // Row 444 — the player-authored Ledger chain is a deliberate submission and the board lives on
    // the docked station screen, so its check must run before the docked early-return below.
    this._maybeResolveVergeBoardChain();
    if (state.ui && state.ui.docked) return;
    // Story lines and the ambient schedule both read state.simTime. A large dt cannot
    // release a line whose stamp is still in the future, and a simTime jump cannot skip it.
    this._syncNarrativeClock();
    if ((s.trapNextAtS || 0) <= (state.simTime || 0)) {
      s.trapNextAtS = (state.simTime || 0) + 5;
      this._fireEligibleTraps();
    }
    // Character-interrupt poll clock is INSTANCE state (like _lastTutorialSayS), never state.story:
    // the 47a authoritative hash snapshots state.story (simSnapshot.js), so per-tick bookkeeping
    // here must not persist. Lazy init mirrors the traps' deserialize heal (first poll at +5s).
    if (this._charNextAtS == null) this._charNextAtS = (state.simTime || 0) + CHARACTER_INTERRUPT_POLL_S;
    if (this._charNextAtS <= (state.simTime || 0)) {
      this._charNextAtS = (state.simTime || 0) + CHARACTER_INTERRUPT_POLL_S;
      this._fireCharacterInterrupts();
    }
    void dt;

    // Phase-2 early trigger (HUD-META-ARC note #2): the manifest self-correction should also begin
    // when the player crosses rep <= -100 with any law faction, not only on the B4 beat advance.
    // No announcement — the player just starts noticing discrepancies if they're paying attention.
    this._maybeEarlyPhase2();

    // Read the career ledger at most once per sim second, not on every 60 Hz frame. Dock/sector
    // events still reconcile immediately. This clock is saved with the narrative state.
    if ((s.endingGateNextAtS || 0) <= (state.simTime || 0)) {
      s.endingGateNextAtS = (state.simTime || 0) + 1;
      this._maybeOfferEndgame();
    }
    this._tickHeliosBay7Proximity(state);
  },

  /** Phase 2 can begin early if the player is deeply hated by a law faction (rep <= -100).
   *  Idempotent: only fires once (the phase only ever increases in _onBeatAdvanced). */
  _maybeEarlyPhase2() {
    const state = this.state;
    const s = state.story;
    if (!s || (s.phase || 1) >= 2) return;
    const LAW_FACTIONS = ['faction_scn', 'faction_mts'];
    for (const fid of LAW_FACTIONS) {
      const rec = state.factions && state.factions[fid];
      if (rec && (rec.rep || 0) <= -100) {
        s.phase = 2;
        this.bus.emit('hud:phase', { phase: 2, beat: s.beatIndex, lie: 'manifest_silent_correct' });
        return;
      }
    }
  },

  // =========================================================================================
  // BEAT ADVANCEMENT — fire the canonical devices for the new current beat.
  // =========================================================================================
  _onBeatAdvanced({ fromIndex, toIndex, branch }) {
    const state = this.state;
    const s = state.story;
    this._ensureState();
    if (fromIndex === 7 && toIndex === 7 && s.flags && s.flags.deep_reach_operation_complete) {
      this._revealDeepReachVergeObservers();
    }
    // B0 completion devices land when leaving beat 0 (beatAdvanced targets the *new* beat).
    if (fromIndex === 0 && toIndex === 1) {
      this._fireB0CompletionDevices();
    }
    // Keep the medicine backstop for force and older saves without an outcome. The wall
    // is retained for the next dock either way; in the live route the writ resolution
    // already retained its outcome line, so this only fills saves that never resolved.
    if (fromIndex === 2 && toIndex === 3 && s.flags && s.flags.elroy_outcome !== 'custody') {
      this._retainElroyAirlock(GRAFFITI.THEY_WERE_CARRYING_MEDICINE, s.flags.elroy_outcome || null);
      this._showGraffiti(GRAFFITI.THEY_WERE_CARRYING_MEDICINE, 'airlock', 2);
    }
    const content = BEAT_CONTENT[toIndex];
    if (!content) return;

    // 1. Set the HUD phase (the meta-arc). Phase only ever increases (1→2→3); never regresses.
    if (content.phase && content.phase > (s.phase || 1)) {
      s.phase = content.phase;
      this.bus.emit('hud:phase', { phase: s.phase, beat: toIndex, lie: content.hudLie || null });
    } else if (content.hudLie) {
      // same phase but a new specific lie for this beat (e.g. the civilian flicker at B2)
      this.bus.emit('hud:phase', { phase: s.phase || 1, beat: toIndex, lie: content.hudLie });
    }

    // 2. The in-world hint (replaces the flat BEAT_HINT tutorial string). Routed as a 'story' toast
    //    so it reads as the Captain's Log, not a tutorial popup. The missions system ALSO emits its
    //    own beat toast; we suppress duplication by emitting ours on a distinct channel the UI can
    //    prefer (comms 'story' category). We keep the missions toast for compatibility.
    const primary = primaryCommsForBeat(toIndex);
    this._fireComms(primary ? {
      id: primary.id, sender: primary.sender, text: primary.text,
      category: 'story', ttl: 9, persist: false, campaign47aBeat: toIndex,
    } : {
      id: `beat_hint_${toIndex}`, sender: 'CAPTAIN\u2019S LOG', text: content.hint,
      category: 'story', ttl: 9, persist: false, campaign47aBeat: toIndex,
    });

    // 3. Graffiti for this beat (location-tagged). Bulkhead graffiti fires on sector-enter too, but
    //    firing here guarantees it lands even if the player is in flight.
    for (const g of (content.graffiti || [])) {
      if (g.delayS) {
        this._scheduleNarrative(g.delayS, {
          kind: 'graffiti',
          line: g.line,
          where: g.where,
          beat: toIndex,
          author: g.author,
        });
      } else if (fromIndex === 2 && toIndex === 3 && g.where === 'bulkhead'
          && s.flags && s.flags.elroy_outcome === 'force' && s.flags.elroyTagResolved) {
        // Book 3 takes over the bulkhead — but the third-tag line was written there
        // moments ago in the same resolution. Let it stand its hold first.
        this._scheduleNarrative(ELROY_THIRD_TAG_HOLD_S, {
          kind: 'graffiti',
          line: g.line,
          where: g.where,
          beat: toIndex,
          author: g.author,
        });
      } else {
        this._showGraffiti(g.line, g.where, toIndex, g.author);
      }
    }

    // 4. Comms popups keyed to this beat (personal/late lines). Each fires once (once:true).
    for (const commsId of (content.comms || [])) {
      this._fireCommsById(commsId);
    }
  },

  // =========================================================================================
  // COMMS — ambient, trap, personal, late, story.
  // =========================================================================================
  _fireAmbient() {
    // One-voice (spec2/03): while the tutorial owns the channel, hold ambient chatter so it can't
    // overlap a beat's verb. Re-queue the line for later instead of dropping it.
    if (this._onboardingActive() && this._recentTutorialLine(8)) {
      this._rescheduleAmbient();
      return false;
    }
    const s = this.state.story;
    this._ensureState();
    if ((Number(this.state.simTime) || 0) < (s.narrativeCalmUntilS || 0)) return false;
    if (this._writtenFinaleHoldsChannel()) return;
    if (s.endgameResolved && s.endgameChoice) {
      const line = endingAmbientLine(s.endgameChoice, s.endingAmbientIndex);
      if (line) {
        s.endingAmbientIndex += 1;
        this._fireComms(line);
        return;
      }
    }
    if (!s.ambientQueue || !s.ambientQueue.length) this._rebuildAmbientQueue();
    const id = s.ambientQueue.shift();
    if (!id) return;
    const def = COMMS.ambient.find((c) => c.id === id);
    if (!def) return;
    this._fireComms({
      id: `amb_${id}_${Math.floor(this.state.simTime)}`, sender: def.sender, text: def.text,
      category: 'ambient', ttl: 7, persist: false, note: def.note,
    });
    return true;
  },

  // True if a tutorial line fired within `windowS` seconds (used to keep ambient comms off the verb).
  _recentTutorialLine(windowS) {
    const last = this._lastTutorialSayS;
    if (last == null) return false;
    return ((this.state.simTime || 0) - last) < windowS;
  },

  _fireEligibleTraps() {
    const state = this.state;
    const s = state.story;
    if (!s) return;
    // Each trap fires at most once per session (seenComms) AND only when its cond holds.
    for (const def of COMMS.traps) {
      const key = `trap_${def.id}`;
      if (s.seenComms && s.seenComms[key]) continue;
      let ok = true;
      try { ok = !def.cond || def.cond(state); } catch (e) { ok = false; }
      if (!ok) continue;
      s.seenComms[key] = true;
      this._fireComms({
        id: key, sender: def.sender, text: def.text, category: 'trap', ttl: 8, persist: false, note: def.note,
      });
    }
  },

  // SFQ-B068 — character interrupts. A named character calls the player because an observable
  // world/mission fact holds (def.cond over state — cargo aboard, sector security, dwell, rep).
  // Hold-off law mirrors the rest of the overlay: while the tutorial owns the one-voice channel,
  // or a fight owns the narrative calm window, the poll holds off WITHOUT marking the line seen,
  // so the same fact can earn the line on a later tick (re-queue by poll, never by wall clock).
  // Once voiced, the line routes through _fireComms → helpers.voice, so the LIVE voice arbiter —
  // not this system — decides whether it takes the floor or queues behind a higher-priority voice
  // (danger > story). seenComms is marked only when the arbiter actually SURFACES the line
  // (voice:surface), never at enqueue time: a queued interrupt the arbiter stale-drops behind a
  // louder voice is re-armed by the poll and spoken at the next opportunity, so once-per-save
  // means HEARD once. Pending bookkeeping is instance state — the 47a authoritative hash
  // snapshots state.story (simSnapshot.js) and must not drift. At most one character interrupt
  // per poll keeps voices from stacking.
  _fireCharacterInterrupts() {
    const state = this.state;
    const s = state.story;
    if (!s) return;
    if (this._onboardingActive() && this._recentTutorialLine(8)) return;
    if ((Number(state.simTime) || 0) < (s.narrativeCalmUntilS || 0)) return;
    const pending = this._pendingCharInterrupts || (this._pendingCharInterrupts = new Map());
    const now = Number(state.simTime) || 0;
    for (const [id, expireAtS] of pending) {
      if (now >= expireAtS) pending.delete(id); // unheard past its window — eligible to speak again
    }
    for (const def of CHARACTER_INTERRUPTS) {
      if (s.seenComms && s.seenComms[def.id]) continue;
      if (pending.has(def.id)) continue; // voiced, awaiting the arbiter's floor decision
      let ok = false;
      try { ok = !!def.cond(state); } catch (e) { ok = false; }
      if (!ok) continue;
      const ttl = def.ttl || 7;
      const voiced = this._fireComms({
        id: def.id, sender: def.sender, text: def.text,
        category: 'personal', ttl, persist: false,
      });
      if (voiced && voiced._viaVoice) {
        // Handed to the arbiter — heard-status arrives via voice:surface. The window mirrors the
        // arbiter's queued-staleness ttl (+1s of step slack); past it the line re-arms.
        pending.set(def.id, now + ttl + 1);
      } else {
        // No arbiter on this route (headless/popup-feed only): the feed WAS the presentation.
        s.seenComms[def.id] = true;
      }
      return; // one character voice per poll; the arbiter owns the rest of the ordering
    }
  },

  // The arbiter surfaced a spoken line. A character interrupt that reached the floor has been
  // heard: spend its once-per-save now (covers surfaces that arrive after the pending window too).
  _onCharInterruptSurfaced({ id } = {}) {
    if (!id || !CHARACTER_INTERRUPT_IDS.has(id)) return;
    const s = this.state && this.state.story;
    if (!s) return;
    if (this._pendingCharInterrupts) this._pendingCharInterrupts.delete(id);
    s.seenComms = s.seenComms || {};
    s.seenComms[id] = true;
  },

  _fireCommsById(commsId) {
    const s = this.state.story;
    // Search personal + late + story catalogs.
    const pool = [].concat(COMMS.personal, COMMS.late, COMMS.story);
    const def = pool.find((c) => c.id === commsId);
    if (!def) return;
    if (def.once && s.seenComms && s.seenComms[commsId]) return; // fire-once guard
    s.seenComms[commsId] = true;
    const shipId = `${(SHIP.name || 'Kestrel').toUpperCase()} / ${SHIP.registration || 'SCN-47A'}`;
    const text = String(def.text || '').replace('[PLAYER SHIP ID]', shipId);
    this._fireComms({
      id: commsId, sender: def.sender, text,
      category: def.id.startsWith('late_') ? 'late' : (def.id.startsWith('story_') ? 'story' : 'personal'),
      ttl: def.persist ? 0 : 9, persist: !!def.persist, note: def.note,
    });
  },

  _fireComms(p) {
    if (!p || !p.text) return;
    // Route surfaced player notifications through the one-voice arbiter (BP-05). The comms log feed
    // still receives comms:popup for the left-edge migraine; the arbiter serializes what the player
    // actually hears as a toast so story/ambient/trap lines never talk over each other.
    const voice = this.helpers && this.helpers.voice;
    let said = false;
    if (voice && typeof voice.say === 'function') {
      const cat = p.category || 'ambient';
      const channel = (cat === 'story' || cat === 'personal' || cat === 'late') ? 'story'
        : (cat === 'trap' ? 'alert' : 'info');
      said = voice.say({
        channel,
        text: p.sender ? `${p.sender}: ${p.text}` : p.text,
        kind: cat,
        ttl: p.ttl,
        id: p.id,
      });
    }
    // The arbiter now PRESENTS the surfaced line as the top-center one-voice floor. Mark it so the
    // comms feed logs it to the backlog only (re-readable) instead of ALSO stacking it on the live
    // left-edge feed — otherwise the same player-addressed line shows twice (floor + feed). Ambient
    // "not for you" chatter is unmarked and still fills the feed as the designed channel texture.
    if (said) p._viaVoice = true;
    this.bus.emit('comms:popup', p);
    return p; // callers (character interrupts) read _viaVoice to know the arbiter took the line
  },

  _sayStoryLine(text, ttl = 6) {
    if (!text) return false;
    const voice = this.helpers && this.helpers.voice;
    if (voice && typeof voice.say === 'function') {
      const said = voice.say({ channel: 'story', text, kind: 'story', ttl });
      if (said) return true;
    }
    if (this.bus && typeof this.bus.emit === 'function') {
      this.bus.emit('toast', { text, kind: 'story', ttl });
      return true;
    }
    return false;
  },

  // B8 — salvage communicator hook (Wren artifact thread opener). Fires once per save after B2+.
  _onB8SalvageTrigger() {
    const s = this.state.story;
    if (!s) return;
    this._ensureState();
    if (s.flags && s.flags.b8_fired) return;
    if ((s.beatIndex || 0) < 2) return;
    if (!s.flags) s.flags = {};
    s.flags.b8_fired = true;
    const content = POST_SPINE_BEAT_CONTENT[8];
    if (!content) return;
    this._fireComms({
      id: 'beat_hint_8', sender: 'CAPTAIN\u2019S LOG', text: content.hint,
      category: 'story', ttl: 9, persist: false,
    });
    for (const g of (content.graffiti || [])) {
      this._showGraffiti(g.line, g.where, 8, g.author);
    }
    for (const commsId of (content.comms || [])) {
      this._fireCommsById(commsId);
    }
  },

  _rescheduleAmbient() {
    const s = this.state.story;
    const p3 = (s.phase || 1) >= 3;
    const lo = p3 ? AMBIENT_MIN_S_P3 : AMBIENT_MIN_S;
    const hi = p3 ? AMBIENT_MAX_S_P3 : AMBIENT_MAX_S;
    let delay = lo + this._rng() * (hi - lo);
    if (s.flags && s.flags.read_everything != null) delay *= AMBIENT_RESPECT_MULT;
    s.ambientTimerS = delay;
    s.ambientNextAtS = (this.state.simTime || 0) + delay;
  },

  _rebuildAmbientQueue() {
    const s = this.state.story;
    const ids = COMMS.ambient.map((c) => c.id);
    // Fisher-Yates shuffle from the serialized story stream: same seed/replay, same migraine.
    for (let i = ids.length - 1; i > 0; i--) {
      const j = Math.floor(this._rng() * (i + 1));
      [ids[i], ids[j]] = [ids[j], ids[i]];
    }
    s.ambientQueue = ids;
  },

  _rng() {
    const state = this.state;
    const s = state.story || (state.story = {});
    return drawSeeded(s, 'rngSeed', hash32(state.meta && state.meta.seed, 'story'));
  },

  // =========================================================================================
  // GRAFFITI
  // =========================================================================================
  // Retain the outcome airlock wall for delivery at the next dock. First retention
  // wins: the writ resolution's own outcome must never be overwritten by the
  // Book 3 backstop in the same beat advance.
  _retainElroyAirlock(line, outcome) {
    const s = this.state && this.state.story;
    if (!s || normalizeElroyAirlockPending(s.elroyAirlockPending)) return;
    s.elroyAirlockPending = normalizeElroyAirlockPending({ line, outcome });
  },

  _showGraffiti(line, where, beat, author) {
    if (!line) return;
    const s = this.state.story;
    // Dedupe by location+line so airlock graffiti doesn't stack on re-dock; bulkhead is excepted
    // (it re-appears by design at B6/B7 — "written in the player's own hand while they slept").
    const key = `${where}:${line}`;
    if (where !== 'bulkhead' && s.graffitiShown && s.graffitiShown[key]) return;
    if (s.graffitiShown) s.graffitiShown[key] = true;
    this.bus.emit('graffiti:show', { line, where: where || 'airlock', beat: beat != null ? beat : s.beatIndex, author: author || null });
  },

  _onDocked({ stationId }) {
    // When docked, surface any pending airlock/shipyard/clearing/chain_dest graffiti for the current
    // beat so the station hub can render it at the airlock. The beat's graffiti was already emitted
    // on advance; we re-emit on dock so the UI (which mounts the hub on dock) receives it.
    const s = this.state.story;
    if (!s) return;
    s.flags = s.flags || {};
    // The retained Elroy wall meets the pilot at this airlock, ahead of the current
    // beat's place graffiti, and is spent by the delivery.
    if (s.elroyAirlockPending) {
      const elroyAirlock = normalizeElroyAirlockPending(s.elroyAirlockPending);
      delete s.elroyAirlockPending;
      if (elroyAirlock) {
        if (s.graffitiShown) s.graffitiShown[`airlock:${elroyAirlock.line}`] = true;
        this.bus.emit('graffiti:show', {
          line: elroyAirlock.line, where: 'airlock', beat: elroyAirlock.beat,
          author: null, dockedStationId: stationId,
        });
      }
    }
    const content = BEAT_CONTENT[s.beatIndex];
    // Suppress giant opening dock graffiti around Helios in Act I (beat 0). Once B0 delivers the
    // 47-A sample and advances to beat 1+, beat airlock lines resume normally.
    const openingHeliosDock = stationId === 'station_helios' && (s.beatIndex | 0) <= 0;
    if (content && !openingHeliosDock) {
      for (const g of (content.graffiti || [])) {
        if (g.where === 'bulkhead') continue; // bulkhead shows in flight, not at the airlock
        this.bus.emit('graffiti:show', { line: g.line, where: g.where, beat: s.beatIndex, author: g.author || null, dockedStationId: stationId });
      }
    }
    this._surfaceConflictReaction(stationId);
    this._acknowledgeEndingStation(stationId);
    this._maybeSpeakBeatRecovery('dock:docked');
    if (stationId === 'station_ashcache') {
      s.flags.deep_reach_ashfall_docked = true;
      s.flags.ashfall_visited = true;
      // Desk is available as soon as the player docks the cache station.
      if (!s.flags.kurtz_desk_opened) {
        this._onKurtzInteract({ action: 'approach' });
      }
      this._maybeOfferEndgame();
      // The offer window is persistent, but its A/B board rows depend on live career facts. Reconcile
      // them whenever the player returns so a later claim/outpost/capital stake or alignment change
      // becomes a real board choice rather than a mission-log promise with no contract behind it.
      if (s.endgameOffered && !s.endgameChoice && !s.endgameResolved
          && !(s.flags && s.flags.sandboxContinued)) {
        const missions = this.registry && this.registry.get && this.registry.get('missions');
        if (missions && typeof missions.postEndgameDispositionOffers === 'function') {
          missions.postEndgameDispositionOffers();
        }
      }
    }
    // Optional Helios Bay 7 wrong-grid payoff (explore after B3+).
    if (stationId === HELIOS_BAY7.stationId && (s.beatIndex >= 3 || s.flags.beat_2_done)
        && !s.flags.helios_bay7_scanned) {
      s.flags.helios_bay7_available = true;
    }
    // Post-ending airlock mutation re-surface on home dock.
    if (s.endgameChoice && ENDING_AIRLOCK_GRAFFITI[s.endgameChoice]
        && (stationId === 'station_helios' || stationId === s.flags.homeStationId)) {
      // Re-emit for the newly mounted hub; permanent dedupe would hide it after the first visit.
      this.bus.emit('graffiti:show', {
        line: endingHomeGraffiti(s.endgameChoice) || ENDING_AIRLOCK_GRAFFITI[s.endgameChoice],
        where: 'airlock', beat: 7, author: null, dockedStationId: stationId,
      });
    }
  },

  // =========================================================================================
  // B2 — FIRST BLOOD (Elroy): the civilian tag flicker.
  // =========================================================================================
  _onElroyResolved({ entityId, outcome }) {
    const s = this.state && this.state.story;
    if (!s) return;
    s.flags = s.flags || {};
    if (s.flags.elroyTagResolved) return;
    s.flags.elroyTagResolved = true;
    // Emit before missions advances B2 so synchronous listener order cannot skip the half-second
    // civilian identity. The ordinary kill feed then overwrites it.
    this.bus.emit('hud:tagFlicker', {
      entityId, tag: 'CIVILIAN VESSEL \u2014 REGISTERED', durationMs: 500,
      note: 'Elroy, Maintenance Division, Pit Engineering. Filed the recycler report six weeks ago. Tag was double-billed by Rook.',
    });
    if (outcome === 'custody') {
      this._showGraffiti(GRAFFITI.THIRD_TAG_MEANS_SURVIVOR, 'airlock', 2);
      this._retainElroyAirlock(GRAFFITI.THIRD_TAG_MEANS_SURVIVOR, 'custody');
    } else {
      this._showGraffiti(GRAFFITI.THEY_WERE_CARRYING_MEDICINE, 'airlock', 2);
      this._showGraffiti(GRAFFITI.ELROY_THIRD_TAG, 'bulkhead', 2);
      this._retainElroyAirlock(GRAFFITI.THEY_WERE_CARRYING_MEDICINE,
        typeof outcome === 'string' ? outcome : null);
    }
    // Soft after-action log — Thread B light; not tutorial-highlighted.
    this._fireComms({
      id: 'elroy_after_action_seal',
      sender: 'LOGISTICS OVERSIGHT',
      text: outcome === 'custody'
        ? 'Custody file open. A living witness. The register argues with itself.'
        : 'Case sealed. The cargo on that wreck is salvage now.',
      category: 'story',
      ttl: 8,
      persist: false,
    });
  },

  _fireB0CompletionDevices() {
    const s = this.state && this.state.story;
    if (!s) return;
    s.flags = s.flags || {};
    if (s.flags.b0_completion_devices) return;
    s.flags.b0_completion_devices = true;
    this.bus.emit('hud:phase', { phase: 1, beat: 0, lie: 'stable_load' });
    this._showGraffiti(GRAFFITI.THEY_KNEW_THE_MASS, 'airlock', 0);
    this._scheduleNarrative(4, {
      kind: 'graffiti',
      line: GRAFFITI.HELIOS_NOT_NEEDED,
      where: 'airlock',
      beat: 0,
    });
  },

  _armValeRemittanceWatch() {
    const s = this.state && this.state.story;
    if (!s) return;
    s.flags = s.flags || {};
    s.flags.vale_remittance_armed = true;
  },

  _onAutomationRemittance(p) {
    const s = this.state && this.state.story;
    if (!s || !s.flags || !s.flags.vale_remittance_armed) return;
    if (s.flags.vale_remittance_noted) return;
    const reason = String((p && p.reason) || '');
    if (!reason.startsWith('automation:') || !Number.isFinite(p.amount) || p.amount <= 0) return;
    // The crewed charter's actual cycle receipt, after the economy owner, carries this scene.
    if (normalizeSeedCharter(this.state.automation?.meta?.seedCharter)) return;
    s.flags.vale_remittance_noted = true;
    const amount = Number(p && p.amount) || 0;
    const ledger = s.transactionLog || (s.transactionLog = []);
    ledger.push({
      at: this.state.simTime || 0,
      amount,
      note: 'REMITTANCE FROM ASSET DEPLOYMENT / CLEARED: VALE HOLDINGS LLC',
    });
    this._fireComms({
      id: 'vale_remittance_clear',
      sender: 'VALE HOLDINGS LLC',
      text: 'REMITTANCE CLEARED. SECONDARY LOG: VALE HOLDINGS LLC.',
      category: 'story',
      ttl: 8,
      persist: false,
    });
  },

  // B6 Empire Seed: the crewed charter's real paid cycle is what "comes home". One line per
  // paid cycle — eight words or fewer — and it stops being said after the third cycle
  // (16_THE_STORY_SHOWN.md); the kept receipt on the flag stays current either way.
  _onSeedCharterRemittance(event) {
    const s = this.state && this.state.story;
    if (!s) return;
    const receipt = seedCharterPaidReceipt(this.state, event);
    if (!receipt) return;
    s.flags = s.flags || {};
    const prior = s.flags.seed_charter_remittance;
    // A completed cycle's receipt is told once — a repeated delivery of the same cycle is not news.
    if (prior && prior.assetId === receipt.assetId
      && Number.isSafeInteger(prior.cycle) && prior.cycle >= receipt.cycle) return;
    const spoken = prior && Number.isSafeInteger(prior.spoken) ? prior.spoken : 0;
    const say = spoken < 3;
    s.flags.seed_charter_remittance = { ...receipt, spoken: spoken + (say ? 1 : 0) };
    s.flags.vale_remittance_noted = true;
    if (!say) return;
    const ledger = s.transactionLog || (s.transactionLog = []);
    ledger.push({ at: receipt.at, amount: receipt.amount, assetId: receipt.assetId,
      cycle: receipt.cycle, note: 'REMITTANCE FROM CREWED CHARTER / CLEARED: VALE HOLDINGS LLC' });
    this._fireComms({
      id: 'seed_charter_remittance_' + receipt.cycle,
      sender: 'VALE HOLDINGS LLC',
      text: `${receipt.amount.toLocaleString()} CR REMITTED. CHARTER CYCLE ${receipt.cycle}.`,
      note: seedRemittanceComparison(this.state) + ' The clearing receipt is kept in Automation → Traders.',
      category: 'story', ttl: 10, persist: true,
    });
  },

  // =========================================================================================
  // ENDGAME (B7) — present the choice; detect the wormhole jump (Choice C).
  // =========================================================================================
  _maybeOfferEndgame() {
    const state = this.state;
    const s = state.story;
    if (!s || s.endgameChoice || s.endgameResolved || (s.flags && s.flags.sandboxContinued)) return;
    if (s.endgameOffered) return;                 // already presented
    // The offer is a place beat, not a remote notification: it only presents after the player has
    // reached Ashfall (or already opened the desk/docked the cache that implies it).
    if (!(s.flags && (s.flags.ashfall_visited || s.flags.deep_reach_ashfall_docked || s.flags.kurtz_desk_opened))) return;
    // One gate shared with the pure evaluator: actual Deep Reach completion, or a ledger held
    // after substantial independent work, and an encountered desk. Money is not permission to end.
    if (!this._endgameGateMet()) return;
    s.endgameOffered = true;
    // Fire the board update + comms + bulkhead graffiti simultaneously (no cutscene — per the doc).
    this._showGraffiti(GRAFFITI.THEY_ALWAYS_KNEW, 'bulkhead', 7);
    this._fireComms({
      id: 'endgame_offer', sender: 'CONCORD ADMIN', text: 'CONTRACT 47-A: FINAL DISPOSITION AVAILABLE. REVIEW AT YOUR DISCRETION.',
      category: 'story', ttl: 0, persist: true,
    });
    // Emit eligibility snapshot for UI (player-visible unmet conditions). Not a five-button modal.
    const rows = listEndingEligibility(state);
    this.bus.emit('endgame:eligibility', {
      rows: rows.map((r) => ({
        id: r.id,
        eligible: r.eligible,
        unmet: (r.unmet || []).map((u) => ({ code: u.code, text: u.text })),
        title: r.def && r.def.title,
      })),
    });
    const sandbox = rows.find((row) => row.id === SANDBOX_ID);
    const hasEligibleEnding = rows.some((row) => row.id !== SANDBOX_ID && row.eligible);
    if (sandbox && sandbox.eligible && !hasEligibleEnding) {
      this.bus.emit('endgame:promptSandbox', {
        promptText: sandbox.def && sandbox.def.confirmPrompt,
        confirmHint: sandbox.def && sandbox.def.confirmHint,
      });
    }
    // A/B are physical contracts on the Ashfall mission board. C/D are flight actions; E is an
    // Ash Cache contact; sandbox is a deliberate Mission Log continuation.
    const missions = this.registry && this.registry.get && this.registry.get('missions');
    if (missions && typeof missions.postEndgameDispositionOffers === 'function') {
      missions.postEndgameDispositionOffers();
    }
  },

  _endgameGateMet() {
    return evaluateSharedGate(snapshotEndingFacts(this.state)).ok;
  },

  _availableChoices() {
    // Eligible endings only (plus sandbox if open). Not five always-on buttons.
    return listEndingEligibility(this.state)
      .filter((r) => r.eligible)
      .map((r) => r.def)
      .filter(Boolean);
  },

  /** Public read for UI: eligibility rows with unmet reasons. */
  getEndingEligibility() {
    return listEndingEligibility(this.state);
  },

  getBoardEligibleEndingIds() {
    return listBoardEligibleEndingIds(this.state);
  },

  getEndingAssessment() {
    return assessEndingHistory(this.state);
  },

  getWrittenEndingArchive() {
    return writtenEndingArchive(this.state && this.state.story && this.state.story.writtenFinale);
  },

  _writtenFinaleHoldsChannel() {
    const rec = this.state && this.state.story && this.state.story.writtenFinale;
    return !!(rec && (isWrittenFinaleActive(rec) || (this.state.simTime || 0) < rec.nextAtS));
  },

  _pumpWrittenFinale() {
    const s = this.state && this.state.story;
    if (!s || !s.writtenFinale) return false;
    const advanced = advanceWrittenFinale(s.writtenFinale, this.state.simTime || 0);
    if (!advanced.changed) return false;
    // Commit the cursor BEFORE emitting. Re-entrant handlers and saves cannot replay this beat.
    s.writtenFinale = advanced.state;
    for (const item of advanced.events) {
      if (item.event === 'comms:popup') this._fireComms(item.payload);
      else if (item.event === 'graffiti:show') this._showGraffiti(item.payload.line, item.payload.where, 7);
      else if (item.event === 'hud:phase') {
        s.phase = item.payload.phase;
        this.bus.emit(item.event, item.payload);
      }
    }
    if (advanced.completed) {
      // Queue before the notification so a save taken by its consumer also has the next objective.
      this._schedulePostEndingObjective();
      this.bus.emit('endgame:finaleCompleted', {
        choice: s.writtenFinale.choiceId, receiptId: s.writtenFinale.receiptId,
      });
    }
    return true;
  },

  _requestUnfiledJump() {
    const elig = evaluateEndingEligibility(this.state, 'C');
    if (!elig.eligible) {
      this.bus.emit('endgame:ineligible', {
        choice: 'C',
        unmet: (elig.unmet || []).map((u) => ({ code: u.code, text: u.text })),
      });
      const first = elig.unmet && elig.unmet[0];
      if (first && first.text) this._sayStoryLine(first.text, 5);
      return false;
    }
    this.bus.emit('world:requestUnfiledJump', { source: 'choice_c' });
    return true;
  },

  _onDeparturePreflight(p) {
    const state = this.state;
    const s = state && state.story;
    if (!p || !s || s.endgameChoice || s.endgameResolved || (s.flags && s.flags.sandboxContinued)) return;
    if (state.world.currentSectorId !== ASHFALL || !p.targetSectorId || p.targetSectorId === ASHFALL) return;
    if (!this._endgameGateMet()) return;
    const declined = Array.isArray(s.endgameDeclined) ? s.endgameDeclined : [];
    if (declined.includes('D')) return;
    const elig = evaluateEndingEligibility(state, 'D');
    if (!elig.eligible) return;

    // The attempt remains a validated intent, not a started jump. The decision modal owns whether
    // to resubmit it, so no charge, toll, fuel, or transition state advances under the prompt.
    p.deferred = true;
    this.bus.emit('endgame:promptChoiceD', {
      promptText: 'DEPART ASHFALL REACH?',
      targetSectorId: p.targetSectorId,
      via: p.via,
    });
  },

  _departAshfall({ targetSectorId, via }) {
    const state = this.state;
    const s = state && state.story;
    if (!s || s.endgameChoice || s.endgameResolved || state.world.currentSectorId !== ASHFALL) return false;
    const elig = evaluateEndingEligibility(state, 'D');
    if (!elig.eligible || !targetSectorId) return false;
    this._onEndgameDecline({ choice: 'D' });
    this.bus.emit('world:requestJump', { targetSectorId, via });
    return true;
  },

  _onJumpChargeStart({ targetSectorId, via, unfiled }) {
    const state = this.state;
    const s = state.story;
    if (!s || s.endgameChoice || s.endgameResolved || (s.flags && s.flags.sandboxContinued)) return;
    // Choice C is only the explicit unfiled charge. A normal drive/gate departure has a registered
    // target and must never be silently reclassified as an ending.
    if (unfiled !== true) return;
    if (state.world.currentSectorId !== ASHFALL) return;
    if (via !== 'drive') return;
    if (!this._endgameGateMet()) return;
    const elig = evaluateEndingEligibility(state, 'C');
    if (!elig.eligible) {
      this.bus.emit('world:abortJumpCharge', { reason: 'choice_c_ineligible', unfiled: true });
      this.bus.emit('endgame:ineligible', {
        choice: 'C',
        unmet: (elig.unmet || []).map((u) => ({ code: u.code, text: u.text })),
      });
      const first = elig.unmet && elig.unmet[0];
      if (first && first.text) this._sayStoryLine(first.text, 5);
      return;
    }
    // Fire the Vale line the instant the drive begins charging (per the spine doc timing note),
    // THEN present the prompt.
    this._fireCommsById('story_vale_goodwork');
    this.bus.emit('endgame:promptChoiceC', {
      promptText: 'JUMP WITHOUT DESTINATION?',
      targetSectorId,
      unfiled: true,
    });
  },

  _onEndgameChoose({ choice, confirm }) {
    const state = this.state;
    const s = state.story;
    if (!s || s.endgameResolved || s.endgameChoice || (s.flags && s.flags.sandboxContinued)) return;
    if (!choice) return;
    this._ensureState();
    const elig = evaluateEndingEligibility(state, choice);
    if (!elig.eligible) {
      this.bus.emit('endgame:ineligible', {
        choice: elig.id || choice,
        unmet: (elig.unmet || []).map((u) => ({ code: u.code, text: u.text })),
      });
      // One-voice: surface first unmet reason only.
      const first = elig.unmet && elig.unmet[0];
      if (first && first.text) this._sayStoryLine(first.text, 5);
      return;
    }
    // Irreversible confirmation gate (except when caller already confirmed).
    if (!confirm) {
      const pend = planPendingConfirmation(state, choice);
      if (!pend.ok) return;
      s.endgamePending = {
        choice: pend.pending.choice,
        at: pend.pending.at,
        title: pend.pending.title,
        confirmPrompt: pend.pending.confirmPrompt,
        confirmHint: pend.pending.confirmHint,
      };
      this.bus.emit('endgame:confirmRequired', {
        choice: pend.pending.choice,
        title: pend.pending.title,
        confirmPrompt: pend.pending.confirmPrompt,
        confirmHint: pend.pending.confirmHint,
        resolution: pend.def && pend.def.resolution,
        isSandbox: isSandboxId(pend.pending.choice),
      });
      return;
    }
    this._resolveEndgameDisposition(choice);
  },

  _onEndgameConfirm({ choice }) {
    const s = this.state && this.state.story;
    if (!s || s.endgameResolved || s.endgameChoice) return;
    const pending = s.endgamePending && s.endgamePending.choice;
    const id = choice || pending;
    if (!pending || !id) return;
    if (choice && pending !== choice) return; // confirm only a staged choice; revalidate at resolution
    this._resolveEndgameDisposition(id);
  },

  _onEndgameDecline({ choice }) {
    const s = this.state && this.state.story;
    if (!s || s.endgameChoice || s.endgameResolved || !choice) return;
    // Cancel pending confirmation for this choice without filing a disposition.
    if (s.endgamePending && s.endgamePending.choice === choice) {
      s.endgamePending = null;
    }
    // E is the working-pilot fallback, not an alternative that unlocks another door.
    // Closing its terms leaves the courier available; it does not file or retire the offer.
    if (isSandboxId(choice) || choice === 'E') return;
    if (!Array.isArray(s.endgameDeclined)) s.endgameDeclined = [];
    if (!s.endgameDeclined.includes(choice)) s.endgameDeclined.push(choice);
  },

  /**
   * One-shot resolution: apply pure plan via owner events only. Idempotent.
   */
  _resolveEndgameDisposition(choice) {
    const state = this.state;
    const s = state.story;
    if (!s || s.endgameResolved || s.endgameChoice || (s.flags && s.flags.sandboxContinued)) return;
    const planned = planEndingResolution(state, choice);
    if (!planned.ok || !planned.plan) {
      if (planned.reason === 'ineligible') {
        this.bus.emit('endgame:ineligible', {
          choice,
          unmet: (planned.unmet || []).map((u) => ({ code: u.code, text: u.text })),
        });
      }
      return;
    }
    const plan = planned.plan;
    // Mark resolved BEFORE emitting intents so re-entrant handlers cannot double-apply.
    s.endgameResolved = true;
    s.endgamePending = null;
    // A finalized record uses the pre-consequence facts. Never rebuild it after expungement,
    // payment, a later murder, or a load; this is evidence from the moment of decision.
    s.writtenFinale = plan.writtenFinale ? JSON.parse(JSON.stringify(plan.writtenFinale)) : null;
    s.endingAmbientIndex = 0;
    s.flags = s.flags || {};
    if (plan.isSandbox) {
      s.endgameChoice = null;
      s.flags.sandboxContinued = true;
    } else {
      s.endgameChoice = plan.id;
    }
    s.postEnding = createPostEndingContinuity(plan.id, state.simTime || 0, state.meta && state.meta.seed);
    if (plan.storyWrites.identityErased) s.flags.identityErased = true;
    if (plan.storyWrites.stayedAtAshfall) s.flags.stayedAtAshfall = true;
    if (plan.storyWrites.contract47bPending) s.flags.contract47bPending = true;
    for (const f of (plan.flagsToSet || [])) s.flags[f] = true;

    const missions = this.registry && this.registry.get && this.registry.get('missions');
    if (missions && typeof missions.clearEndgameDispositionOffers === 'function') {
      missions.clearEndgameDispositionOffers();
    }

    // HUD-on-accept + graffiti (one voice: resolution line only).
    if (plan.hudOnAccept) {
      this._fireComms({
        id: `endgame_accept_${plan.id}`,
        sender: 'CONCORD ADMIN',
        text: plan.hudOnAccept,
        category: 'story',
        ttl: plan.writtenFinale ? 8 : 0,
        persist: true,
      });
    }
    if (plan.graffitiBulkhead) this._showGraffiti(plan.graffitiBulkhead, 'bulkhead', 7);
    if (plan.graffitiHome) this._showGraffiti(plan.graffitiHome, 'airlock', 7);
    // Ending-specific home airlock mutation (canonical ENDGAME table).
    if (!plan.isSandbox && plan.id && ENDING_AIRLOCK_GRAFFITI[plan.id]) {
      this._showGraffiti(ENDING_AIRLOCK_GRAFFITI[plan.id], 'airlock', 7);
    }
    if (s.flags && s.flags.hasCoords) {
      this._showGraffiti(GRAFFITI.COORDINATES_DONT_MATCH, 'bulkhead', 7);
    }

    // Canonical owner events only. Ending A plans include heat:clear (heat sole writer).
    // Also: faction:repDelta, economy:grantCredits, endgame:loopBack.
    for (const intent of (plan.intents || [])) {
      if (!intent || !intent.event) continue;
      this.bus.emit(intent.event, intent.payload || {});
    }

    this._attachEndingPlanReceipt(plan);
    this._publishPostEndingContinuity('resolved');
    if (plan.isSandbox) {
      this.bus.emit('endgame:sandboxContinued', {
        sandboxMode: plan.sandboxMode || SANDBOX_MODE_OPEN_FRONTIER,
        resolution: plan.resolution,
      });
      this._sayStoryLine(plan.resolution || 'Operations continue.', 6);
    } else {
      this.bus.emit('endgame:chosen', {
        choice: plan.id,
        key: plan.key,
        title: plan.title,
        resolution: plan.resolution,
        sandboxMode: plan.sandboxMode,
      });
      // The finite accept line yields to the first transmission. Do not stack another toast here.
      if (!plan.writtenFinale) this._sayStoryLine(plan.resolution || plan.title, 8);
      this.bus.emit('endgame:finaleReady', this.getWrittenEndingArchive());
      // The Codex Archive refreshes off this signal so the filed ending lands in the ship's
      // own record at the moment it is written, not the next time the Archive is opened.
      this.bus.emit('endgame:archive', this.getWrittenEndingArchive());
      this._announceFinaleReady();
    }
    this._schedulePostEndingObjective();
  },

  /**
   * Record resolution receipt + sandbox mode on campaign47a sidecar.
   * Never rewrites endgameChoice (already set). No extra toasts.
   */
  _attachEndingPlanReceipt(plan) {
    if (!plan) return;
    const state = this.state;
    const simTime = state.simTime || 0;
    ensureCampaign47aState(state);
    const own = state.story && state.story.campaign47a;
    if (!own) return;
    if (plan.receipt) {
      pushCampaignReceipt(own, {
        id: plan.receipt.id,
        kind: plan.receipt.kind,
        endingId: plan.receipt.endingId,
        sandboxId: plan.receipt.sandboxId,
        sandboxMode: plan.receipt.sandboxMode,
        simTime: plan.receipt.simTime,
        intents: (plan.receipt.intents || []).map((i) => ({
          event: i.event,
          reason: i.payload && (i.payload.reason || i.payload.amount),
        })),
      });
    }
    const mode = plan.sandboxMode;
    if (mode) {
      const noted = noteSandboxMode(state, mode, simTime);
      if (!noted || !noted.ok) {
        // open_frontier may not be in legacy ENDINGS list — set vocabulary directly.
        own.sandboxMode = mode;
        pushCampaignHistory(own, { kind: 'sandbox_mode_noted', mode }, simTime);
      }
    }
    pushChoiceLog(own, {
      kind: plan.isSandbox ? 'sandbox_continued' : 'ending_chosen',
      endingId: plan.isSandbox ? null : plan.id,
      sandboxId: plan.isSandbox ? SANDBOX_ID : null,
      endgameChoice: state.story.endgameChoice,
    }, simTime);
    pushCampaignHistory(own, {
      kind: plan.isSandbox ? 'sandbox_continued' : 'ending_chosen',
      endingId: plan.isSandbox ? null : plan.id,
      sandboxMode: mode || null,
    }, simTime);
  },

  _revealDeepReachVergeObservers() {
    const s = this.state.story;
    const verge = s.verge;
    if (verge.revealed) return false;
    verge.revealed = true;
    const receipt = {
      source: 'campaign47a:b7:deep_reach_observed',
      variant: s.flags && s.flags.deep_reach_variant || null,
      revealedAt: this.state.simTime || 0,
    };
    this.bus.emit('story:vergeObserversRevealed', receipt);
    this.bus.emit('presentation:caption', {
      text: 'DEEP REACH — SILENT OBSERVER LATTICE DETECTED',
      assertive: false,
      shape: 'verge-observer-reveal',
    });
    this._maybeResolveVergeEvidenceTrail();
    return true;
  },

  _onVergeKellEvidence(payload) {
    if (payload.contactId !== 'contact_wraith_kell' || payload.choiceId !== 'burn') return false;
    if ((this.state.story && this.state.story.beatIndex || 0) < 5) return false;
    return this._markVergeEvidence('kellPaperTrail', 'contact_wraith_kell:burn');
  },

  // PQ-048.18 — Orrin's case only exists when the exact published H5 completion survives.
  // This observes the encounter transition; it never treats convenience flags, history rows, or
  // look-alike wrecks as authority.
  _onOrrinWitnessTransition(payload) {
    if (payload.shape !== ORRIN_WITNESS_SOURCE_SHAPE_ID || payload.outcome !== 'published') return false;
    return !!this._reconcileOrrinWitnessCase();
  },

  _reconcileOrrinWitnessCase() {
    this._ensureState();
    const source = orrinWitnessSource(this.state);
    const s = this.state.story;
    if (!source) {
      if (Object.hasOwn(s, 'orrinWitnessCase')) delete s.orrinWitnessCase;
      return null;
    }

    const current = s.orrinWitnessCase;
    const sameSource = current && current.sourceId === source.id;
    const recovered = sameSource && current.evidence === 'recovered';
    const recoveredAt = recovered && Number.isFinite(current.recoveredAt) ? current.recoveredAt : null;
    const submittedAt = recovered && Number.isFinite(current.submittedAt) ? current.submittedAt : null;
    const routeReferredAt = submittedAt != null && Number.isFinite(current.routeReferredAt)
      ? current.routeReferredAt
      : null;
    const phase = routeReferredAt != null
      ? 'referral'
      : submittedAt != null
        ? 'submitted'
        : recovered
          ? 'recovered'
          : 'unrecovered';
    const record = {
      sourceId: source.id,
      phase,
      evidence: recovered ? 'recovered' : 'unrecovered',
      recoveredAt,
      submittedAt,
      routeReferredAt,
    };
    s.orrinWitnessCase = record;
    this.bus.emit('orrinWitness:ensureEvidence', {
      sourceId: source.id,
      sectorId: source.sectorId,
      anchor: { ...source.anchor },
    });
    this._fireOrrinWitnessStage('case_open',
      'A published account just reopened the Corridor Massacre. One original recorder may still be out there.');
    return { source, record };
  },

  // STORY-03 — each orrinWitness:* stage speaks once on the comms log. seenComms is the durable
  // once-guard: ensureEvidence/evidenceEnsured re-emit on every reconcile and save load, so the
  // stage lines dedupe by stage id rather than by event count.
  _fireOrrinWitnessStage(stage, text) {
    this._ensureState();
    const s = this.state.story;
    const commsId = `orrin_witness_stage_${stage}`;
    if (s.seenComms[commsId]) return false;
    s.seenComms[commsId] = true;
    this._fireComms({
      id: commsId,
      sender: 'WARRANT ORRIN',
      text,
      category: 'story',
      ttl: 8,
      persist: true,
    });
    return true;
  },

  _onOrrinWitnessEnsured(payload) {
    if (!payload || !payload.sourceId) return false;
    const current = orrinWitnessCase(this.state);
    if (!current || current.sourceId !== payload.sourceId) return false;
    return this._fireOrrinWitnessStage('recorder_confirmed',
      'The original is real — a recorder body rides the drift at the Io Reach. It only counts if the chain stays unbroken.');
  },

  // ── Ambient comms registry (E1 depth-program consequences) ────────────────────────────────
  _ambientCommsRegistry() {
    this._ensureState();
    const story = this.state.story;
    if (!story.ambientComms || typeof story.ambientComms !== 'object') {
      story.ambientComms = { tone: null, lines: {} };
    }
    if (!story.ambientComms.lines || typeof story.ambientComms.lines !== 'object') {
      story.ambientComms.lines = {};
    }
    return story.ambientComms;
  },

  _onAmbientCommsRegister(payload) {
    const id = String(payload.id || '').trim();
    const line = String(payload.line || '').trim();
    if (!id || !line) return false;
    const registry = this._ambientCommsRegistry();
    const existing = registry.lines[id];
    registry.lines[id] = {
      line,
      persistent: payload.persistent !== false,
      registeredAt: this.state.simTime || 0,
    };
    if (existing) return true; // a re-register refreshes the record but never re-voices
    this._fireComms({
      id,
      sender: payload.sender || null,
      text: line,
      category: 'ambient',
      ttl: 10,
    });
    return true;
  },

  _onAmbientCommsToneChanged(payload) {
    const tone = String(payload.tone || '').trim();
    if (!tone) return false;
    const registry = this._ambientCommsRegistry();
    registry.tone = tone;
    if (payload.reason) registry.toneReason = String(payload.reason);
    registry.toneAt = this.state.simTime || 0;
    return true;
  },

  _onEncounterWinnerHostile(payload) {
    if (!payload || !payload.encounterId) return false;
    const winner = payload.winner === 'reach' ? 'The Reach survivors' : 'The Concord survivors';
    this._fireComms({
      id: `encounter-winner-hostile:${payload.encounterId}`,
      sender: null,
      text: `${winner} have finished their fight — and turned on you.`,
      category: 'trap',
      ttl: 8,
    });
    return true;
  },

  _onOrrinWitnessEvidence(payload) {
    if (payload.outcome !== 'investigated' || payload.sectorId !== ORRIN_WITNESS_SECTOR_ID) return false;
    const caseState = this._reconcileOrrinWitnessCase();
    if (!caseState || caseState.record.evidence === 'recovered') return false;
    const entity = payload.entityId != null && this.state.entities && this.state.entities.get
      ? this.state.entities.get(payload.entityId)
      : null;
    if (!isOrrinWitnessRecorder(entity, caseState.source.id)) return false;
    const worldRecord = this.state.world && this.state.world.records && this.state.world.records.byId
      && this.state.world.records.byId[entity.data.worldRecordId];
    if (!worldRecord || worldRecord.markerId !== entity.data.markerId
      || worldRecord.identityKey !== `${entity.data.markerId}:${caseState.source.id}`) return false;

    const now = Number.isFinite(this.state.simTime) ? this.state.simTime : 0;
    caseState.record.evidence = 'recovered';
    caseState.record.recoveredAt = now;
    caseState.record.phase = 'recovered';
    this.bus.emit('orrinWitness:evidenceRecovered', {
      sourceId: caseState.source.id,
      recordId: entity.data.worldRecordId,
      sectorId: caseState.source.sectorId,
    });
    this.bus.emit('comms:popup', {
      id: 'orrin_witness_corridor_original',
      sender: 'WARRANT ORRIN',
      text: 'That recorder carries an unbroken original. Bring it to Coalition and do not let anyone rewrite the chain.',
      category: 'story',
      ttl: 8,
      persist: true,
    });
    return true;
  },

  _onOrrinWitnessSubmission(payload) {
    if (payload.contactId !== ORRIN_WITNESS_CONTACT_ID
      || payload.stationId !== ORRIN_WITNESS_STATION_ID
      || payload.choiceId !== 'evidence') return false;
    const caseState = this._reconcileOrrinWitnessCase();
    if (!caseState || caseState.record.evidence !== 'recovered'
      || Number.isFinite(caseState.record.submittedAt)) return false;

    const now = Number.isFinite(this.state.simTime) ? this.state.simTime : 0;
    caseState.record.submittedAt = now;
    caseState.record.routeReferredAt = now;
    caseState.record.phase = 'referral';
    this.bus.emit('orrinWitness:submitted', {
      sourceId: caseState.source.id,
      contactId: ORRIN_WITNESS_CONTACT_ID,
      stationId: ORRIN_WITNESS_STATION_ID,
    });
    this.bus.emit('comms:popup', {
      id: 'orrin_witness_chain_referral',
      sender: 'WARRANT ORRIN',
      text: 'The original is logged. Customs Gate can trace the missing handoff without turning this into another rumor.',
      category: 'story',
      ttl: 8,
      persist: true,
    });
    // Normal map authority owns the transient open intent and any player-selected course.
    this.bus.emit('ui:pushScreen', {
      id: 'galaxyMap',
      focus: 'galaxy',
      sectorId: 'sector_tethys_junction',
      stationId: 'station_customs',
      source: 'orrinWitness:referral',
    });
    return true;
  },

  _onVergeArchiveEvidence(payload) {
    if (payload.evidenceId !== 'vale_gate_revocation_file') return false;
    return this._markVergeEvidence('archiveFile', `archive:${payload.stationId || 'reading_room'}`);
  },

  _markVergeEvidence(key, source) {
    const s = this.state.story;
    const verge = s.verge;
    if (!verge.evidence || !Object.hasOwn(verge.evidence, key) || verge.evidence[key]) return false;
    verge.evidence[key] = true;
    this.bus.emit('story:vergeEvidenceRecorded', { key, source, t: this.state.simTime || 0 });
    this._maybeResolveVergeEvidenceTrail();
    return true;
  },

  _maybeResolveVergeEvidenceTrail() {
    const s = this.state.story;
    const verge = s.verge;
    if (!verge.revealed || verge.valeGatesRevoked) return false;
    const evidence = verge.evidence || {};
    if (!evidence.kellPaperTrail || !evidence.archiveFile || !evidence.kurtzLedger) return false;
    const receipt = {
      id: DEEP_REACH_VERGE_GATE_ID,
      source: 'kell+archive+kurtz',
      subject: 'director_vale',
      revokedAt: this.state.simTime || 0,
    };
    verge.valeGatesRevoked = true;
    verge.awake = true;
    verge.revocations.push(receipt);
    this.bus.emit('story:vergeValeGatesRevoked', { ...receipt, revocationCount: verge.revocations.length });
    this.bus.emit('presentation:caption', {
      text: 'VERGE LATTICE AWAKE — VALE GATE ACCESS REVOKED',
      assertive: true,
      shape: 'verge-gate-revocation',
    });
    // One comms line says why. The chart reads valeGatesRevoked and seals the gate markers.
    this._fireComms({
      id: 'verge_vale_gates_revoked',
      sender: 'VERGE LATTICE',
      text: 'The Verge revoked Vale\'s gate access. The lattice sealed these gates.',
      category: 'story',
      ttl: 9,
      persist: true,
    });
    return true;
  },

  // Row 444 — the GOLD-LEDGER route: a deliberate player-tied chain on the docked Ledger board is
  // the submission. The board owner reports whether the three Verge evidence pages form one
  // connected chain; the verdict itself stays inside _maybeResolveVergeEvidenceTrail, so the
  // exact kellPaperTrail + archiveFile + kurtzLedger requirements (and revealed/not-revoked gates)
  // are reused verbatim. Wrong or incomplete chains never reach it.
  _maybeResolveVergeBoardChain() {
    const s = this.state.story;
    const verge = s && s.verge;
    if (!verge || verge.valeGatesRevoked) return false;
    if (!vergeEvidenceLinked(this.state)) return false;
    return this._maybeResolveVergeEvidenceTrail();
  },

  // =========================================================================================
  // VALE MILESTONES — system acknowledgements, never a parallel quest or reward authority.
  // =========================================================================================
  _onValeProfitMilestone() {
    const profit = Number(this.state && this.state.player && this.state.player.stats
      && this.state.player.stats.lifetimeProfit) || 0;
    if (profit < VALE_PROFIT_THRESHOLD) return false;
    return this._fireValeMilestone(VALE_PROFIT_ID);
  },

  // The factions owner has already changed territory before emitting conflict:flip. Retain one
  // compact, save-safe fact for downstream physical flavor; this never changes war or reputation.
  _recordConflictReaction(payload) {
    this._ensureState();
    const own = this.state.story.conflictReaction;
    const previous = own.latestFlip;
    if (previous
        && previous.pairKey === payload.pairKey
        && previous.sectorId === payload.sectorId
        && previous.newOwner === payload.newOwner) return false;
    const fact = normalizeConflictFlipFact({
      pairKey: payload.pairKey,
      sectorId: payload.sectorId,
      newOwner: payload.newOwner,
      sequence: own.sequence + 1,
      t: this.state.simTime || 0,
    });
    if (!fact) return false;
    own.sequence = fact.sequence;
    own.latestFlip = fact;
    return true;
  },

  // Graffiti-surface factions answer a saved conflict:flip fact on the dock wall; ad-board
  // factions consume the same fact through the Market renderer. Either way the reaction reads
  // from the factions-owned fact — the wall and the board are presentation, never a war writer.
  _surfaceConflictReaction(stationId) {
    const surface = conflictReactionSurfaceForStation(stationId);
    if (!surface || conflictReactionPackId(surface) !== 'graffiti') return false;
    const s = this.state.story;
    const reaction = selectConflictReaction({
      surface,
      seed: this.state.meta && this.state.meta.seed,
      flip: s.conflictReaction && s.conflictReaction.latestFlip,
    });
    if (!reaction) return false;
    s.graffitiShown = s.graffitiShown || {};
    s.graffitiShown[`airlock:${reaction.text}`] = true;
    // Re-emit on each dock so Continue can rebuild the UI-only wall stash. comms.js dedupes
    // line+location inside that stash, so repeated refreshes never stack duplicate DOM rows.
    this.bus.emit('graffiti:show', {
      line: reaction.text,
      where: 'airlock',
      beat: s.beatIndex,
      author: reaction.author || 'station wall',
      dockedStationId: stationId,
      source: 'conflict_flip',
      reactionId: reaction.id,
    });
    return true;
  },

  _onValeConflictMilestone(payload) {
    const pairKey = payload && payload.pairKey;
    const conflict = pairKey && this.state && this.state.conflicts && this.state.conflicts[pairKey];
    const playerLean = Number(conflict && conflict.playerLean) || 0;
    if (!pairKey || Math.abs(playerLean) <= 1e-9) return false;
    this._ensureState();
    const s = this.state.story;
    // conflict:flip is the authority. Retain only its first qualifying identity so a save made
    // during onboarding can recover the missed line after Continue without crediting an NPC-only flip.
    if (!s.valeMilestones.conflictFlip) {
      s.valeMilestones.conflictFlip = {
        pairKey,
        sectorId: payload.sectorId || null,
        newOwner: payload.newOwner || null,
        playerLean,
      };
    }
    return this._fireValeMilestone(VALE_CONFLICT_ID);
  },

  _onValeClaimMilestone(payload) {
    const body = payload && payload.body;
    if (!body || (!body.id && !body.poiId && !body.name)) return false;
    return this._fireValeMilestone(VALE_CLAIM_ID, { claimName: this._claimIdentity(body) });
  },

  _claimIdentity(body) {
    const raw = body && (body.name || body.id || body.poiId);
    const clean = String(raw || 'UNNAMED CLAIM').replace(/\s+/g, ' ').trim();
    return clean.slice(0, 80) || 'UNNAMED CLAIM';
  },

  _fireValeMilestone(commsId, context = {}) {
    this._ensureState();
    const s = this.state.story;
    if (s.seenComms[commsId]) return false;
    // Do not make a tutorial verb lose the floor. Durable economy/claim state and the retained
    // qualifying conflict receipt let tutorial:finished or save:loaded deliver the line later.
    if (this._onboardingActive()) return false;
    const def = COMMS.story.find((entry) => entry.id === commsId);
    if (!def) return false;
    let text = def.text;
    if (commsId === VALE_CLAIM_ID) text = text.replace('{CLAIM}', context.claimName || 'UNNAMED CLAIM');
    s.seenComms[commsId] = true;
    this._fireComms({
      id: commsId,
      sender: def.sender,
      text,
      category: 'story',
      ttl: def.persist ? 0 : 9,
      persist: !!def.persist,
      note: def.note,
    });
    return true;
  },

  _recoverValeMilestones() {
    if (this._onboardingActive()) return 0;
    this._ensureState();
    let fired = 0;
    if (this._onValeProfitMilestone()) fired++;
    const conflictFact = this.state.story.valeMilestones.conflictFlip;
    if (conflictFact && this._fireValeMilestone(VALE_CONFLICT_ID)) fired++;
    const firstClaim = this.state.claims && Array.isArray(this.state.claims.bodies)
      ? this.state.claims.bodies[0]
      : null;
    if (firstClaim && this._fireValeMilestone(VALE_CLAIM_ID, { claimName: this._claimIdentity(firstClaim) })) fired++;
    return fired;
  },

  _onPostEndingSignal(signal, payload) {
    const s = this.state && this.state.story;
    if (!s || !s.postEnding || !(s.endgameResolved || this._leftoverContinuityLive())) return false;
    // Native target scans may omit sectorId. Qualify them at the live boundary with the actual
    // region, never the ambiguous string "current" (entity ids may repeat in another region).
    const observed = signal === 'scan:completed' && !payload.sectorId
      ? { ...payload, sectorId: this.state.world && this.state.world.currentSectorId }
      : payload;
    const advanced = advancePostEndingContinuity(s.postEnding, signal, observed, this.state.simTime || 0);
    if (!advanced.changed || !advanced.state) return false;
    s.postEnding = advanced.state;
    this.bus.emit('story:postEndingProgress', this._postEndingPublicPayload('progress'));
    if (advanced.completed) {
      ensureCampaign47aState(this.state);
      const own = s.campaign47a;
      if (own) {
        pushCampaignReceipt(own, {
          id: s.postEnding.receiptId,
          kind: 'replay_hook',
          endingId: s.postEnding.endingId,
          sandboxMode: s.postEnding.sandboxMode,
          replayHookId: s.postEnding.replayHookId,
          simTime: s.postEnding.completedAtS,
          intents: [],
        });
      }
      this.bus.emit('story:replayHookUnlocked', this._postEndingPublicPayload('unlocked'));
      // Use the regular saved queue; a completed finale holds that queue until its last line ends.
      this._scheduleNarrative(0, {
        kind: 'comms',
        id: 'replay_hook_' + s.postEnding.replayHookId,
        sender: s.postEnding.title,
        text: endingContinuationLine(s.postEnding.choiceId) || 'Route logged. Operations continue.',
        category: 'story', ttl: 10, persist: true,
      });
    }
    return true;
  },

  _publishPostEndingContinuity(reason) {
    const payload = this._postEndingPublicPayload(reason);
    if (payload) this.bus.emit('story:postEndingContinuity', payload);
    return payload;
  },

  _schedulePostEndingObjective() {
    const s = this.state && this.state.story;
    const rec = s && s.postEnding;
    if (!rec || !rec.objective) return false;
    const finale = s.writtenFinale;
    if (isWrittenFinaleActive(finale) || (finale && finale.objectiveQueued)) return false;
    if (finale) finale.objectiveQueued = true;
    // Sealed testimony first, then one concise next objective. Sandbox keeps its existing cadence.
    this._scheduleNarrative(Math.max(6, finale ? finale.nextAtS - (this.state.simTime || 0) : 6), {
      kind: 'comms',
      id: 'post_ending_' + rec.directiveId,
      sender: rec.title,
      text: rec.objective,
      category: 'story',
      ttl: 7,
      persist: false,
    });
    return true;
  },

  _postEndingPublicPayload(reason) {
    const rec = this.state && this.state.story && this.state.story.postEnding;
    if (!rec) return null;
    return {
      reason,
      choiceId: rec.choiceId,
      endingId: rec.endingId,
      sandboxMode: rec.sandboxMode,
      directiveId: rec.directiveId,
      title: rec.title,
      objective: rec.objective,
      signal: rec.signal,
      progress: rec.progress,
      target: rec.target,
      status: rec.status,
      replayHookId: rec.replayHookId,
      receiptId: rec.receiptId,
    };
  },

  /**
   * Ending C loop-back: record loop-return sandbox/receipt only.
   * Does not reset state.story.beatIndex/branch/flags, does not change mode/flight.
   */
  _onEndgameLoopBack(_p) {
    const state = this.state;
    const s = state.story;
    if (!s) return;
    const simTime = state.simTime || 0;
    ensureCampaign47aState(state);
    noteSandboxMode(state, 'loop_return', simTime);
    const own = s.campaign47a;
    if (own) {
      own.flags = own.flags || {};
      own.flags.loop_return_recorded = true;
      own.flags.wormhole_return = true;
      pushCampaignHistory(own, {
        kind: 'loop_return',
        endgameChoice: s.endgameChoice || 'C',
        beatIndex: s.beatIndex,
        note: 'sandbox continue — spine not reset',
      }, simTime);
    }
    // Post-ending play continues: leave mode/flight and beatIndex untouched.
  },

  // =========================================================================================
  // KURTZ FIGURE — the derelict station at Ashfall Reach.
  // =========================================================================================
  _onKurtzInteract({ action }) {
    const state = this.state;
    const s = state.story || (state.story = {});
    s.flags = s.flags || {};
    s.flags.kurtz_desk_opened = true;
    s.flags.ashfall_visited = true;
    // Build inspectable ledger rows (desk content — short facts only).
    if (!s.kurtzLedgerRows) {
      const callsign = (state.player && (state.player.callsign || state.player.name)) || 'OPERATOR';
      const priorXponder = (state.player && state.player.priorTransponderId)
        || (state.meta && state.meta.priorTransponderId)
        || 'PRIOR-XPD-UNKNOWN';
      s.kurtzLedgerRows = [
        { column: 'BENEFICIARY', name: 'VALE, D.', note: 'ADMINISTRATIVE COUNTERPARTY' },
        { column: 'COUNTERPARTY', name: callsign, note: `PRIOR TRANSPONDER ${priorXponder} — FILED PRE-B0` },
        { column: 'COUNTERPARTY', name: 'ELROY', note: elroyLedgerNote(s) },
      ];
    }
    // Reconcile only our generated Elroy row in older saves; retain unrelated/custom evidence.
    s.kurtzLedgerRows = reconcileElroyLedgerRows(s.kurtzLedgerRows, s);
    if (action === 'takeLedger' || action === 'openLedger') {
      // Add the ledger as a persistent cargo item (PERSONAL EFFECTS — 1 UNIT / 0.4t).
      this._addPersistentCargo(KURTZ.ledgerCargoId, KURTZ.ledgerName, 1, KURTZ.ledgerMass);
      s.flags.hasLedger = true;
      this._markVergeEvidence('kurtzLedger', 'kurtz:takeLedger');
      this._fireComms({
        id: 'kurtz_dialog_take', sender: 'THE KURTZ FIGURE', text: KURTZ.dialogue[1],
        category: 'story', ttl: 9, persist: false,
      });
      this.bus.emit('story:kurtzLedger', { rows: s.kurtzLedgerRows.slice() });
    } else if (action === 'takeCoords') {
      this._addPersistentCargo(KURTZ.coordsCargoId, KURTZ.coordsName, 1, KURTZ.coordsMass);
      s.flags.hasCoords = true;
      this._showGraffiti(GRAFFITI.COORDINATES_DONT_MATCH, 'bulkhead', 7);
    } else if (action === 'approach' || action === 'desk' || !action) {
      // Repeated approaches get progressively terser dialogue.
      const visited = (s.flags.kurtzVisits || 0);
      const line = visited === 0 ? KURTZ.dialogue[0] : (visited === 1 ? KURTZ.dialogue[2] : KURTZ.dialogue[3]);
      s.flags.kurtzVisits = visited + 1;
      this._fireComms({ id: `kurtz_dialog_${visited}`, sender: 'THE KURTZ FIGURE', text: line, category: 'story', ttl: 9 });
      this.bus.emit('story:kurtzLedger', { rows: (s.kurtzLedgerRows || []).slice() });
    }
    this._maybeOfferEndgame();
  },

  _addPersistentCargo(id, name, qty, mass) {
    const state = this.state;
    const cargo = state.player && state.player.cargo;
    if (!cargo) return;
    // Prefer cargo writer so volume/mass caches stay consistent.
    try {
      if (typeof addCargo === 'function') addCargo(state, id, qty || 1);
      else {
        cargo.items = cargo.items || {};
        cargo.items[id] = (cargo.items[id] || 0) + (qty || 1);
      }
    } catch (_) {
      cargo.items = cargo.items || {};
      cargo.items[id] = (cargo.items[id] || 0) + (qty || 1);
    }
    // mark persistent so it can't be sold/jettisoned (cargo system checks a persistent set)
    if (!state.story.persistentCargo) state.story.persistentCargo = [];
    if (!state.story.persistentCargo.includes(id)) state.story.persistentCargo.push(id);
    // recompute caches via the cargo system if available
    const cargoSys = this.registry && this.registry.get && this.registry.get('cargo');
    if (cargoSys && typeof cargoSys.recompute === 'function') {
      try { cargoSys.recompute(); } catch (e) { /* best-effort */ }
    }
  },

  _onHeliosBay7Scan() {
    const s = this.state && this.state.story;
    if (!s) return;
    s.flags = s.flags || {};
    if (s.flags.helios_bay7_scanned) return;
    s.flags.helios_bay7_scanned = true;
    this._fireComms({
      id: 'helios_bay7_ticket',
      sender: 'HELIOS MAINTENANCE',
      text: HELIOS_BAY7.scanLine,
      category: 'story',
      ttl: 10,
      persist: true,
    });
    this._showGraffiti(GRAFFITI.HELIOS_NOT_NEEDED, 'airlock', s.beatIndex || 0);
  },

  _armHeliosBay7(story, sectorId) {
    if (!story) return;
    story.flags = story.flags || {};
    if (story.flags.helios_bay7_scanned) return;
    const inHelios = sectorId === HELIOS_BAY7.sectorId
      || (this.state && this.state.world && this.state.world.currentSectorId === HELIOS_BAY7.sectorId);
    if (!inHelios) return;
    if (story.beatIndex >= 3 || story.flags.beat_2_done) story.flags.helios_bay7_available = true;
  },

  _heliosBay7Entity(state) {
    const list = (state && state.entityList) || [];
    for (const entity of list) {
      if (!entity || entity.alive === false || !entity.pos) continue;
      if (entity.data && entity.data.poiId === HELIOS_BAY7.poiId) return entity;
    }
    const pois = state && state.world && state.world.activeSector && state.world.activeSector.pois;
    if (Array.isArray(pois)) {
      const poi = pois.find((row) => row && (row.poiId === HELIOS_BAY7.poiId || row.id === HELIOS_BAY7.poiId));
      if (poi && poi.pos) return poi;
    }
    return null;
  },

  _heliosBay7NearPlayer(state, radius = HELIOS_BAY7_PROXIMITY_WU) {
    const player = state && state.entities && state.entities.get && state.playerId != null
      ? state.entities.get(state.playerId) : null;
    const pad = this._heliosBay7Entity(state);
    if (!player || !player.pos || !pad || !pad.pos) return false;
    return Math.hypot(player.pos.x - pad.pos.x, player.pos.z - pad.pos.z) <= radius;
  },

  _onHeliosBay7ScanPulse(payload) {
    const s = this.state && this.state.story;
    if (!s) return;
    this._armHeliosBay7(s, payload && payload.sectorId);
    if (!s.flags || !s.flags.helios_bay7_available || s.flags.helios_bay7_scanned) return;
    const signals = (payload && Array.isArray(payload.signals) ? payload.signals : [])
      .concat(payload && payload.primary ? [payload.primary] : []);
    const hit = signals.some((row) => row && (
      row.sourceId === HELIOS_BAY7.poiId
      || row.poiId === HELIOS_BAY7.poiId
      || row.id === `signal:poi:${HELIOS_BAY7.poiId}`
    ));
    if (hit || this._heliosBay7NearPlayer(this.state, 420)) this._onHeliosBay7Scan();
  },

  _tickHeliosBay7Proximity(state) {
    const s = state && state.story;
    if (!s) return;
    this._armHeliosBay7(s, state.world && state.world.currentSectorId);
    if (!s.flags || !s.flags.helios_bay7_available || s.flags.helios_bay7_scanned) return;
    if (this._heliosBay7NearPlayer(state)) this._onHeliosBay7Scan();
  },

  // =========================================================================================
  // CLUE REVISION — the story answer when evidence moves (NXI-179 on NXB-045's clue book).
  // =========================================================================================
  // A later scan can stale out or contradict a filed clue. The scanner already rewrites the
  // signal panel's detail line; this response says WHY in the story voice, ONCE per actual
  // revision: circumstances changed (stale fix) or the evidence conflicts (contradicted
  // manifest), and the first sighting is named as still on file rather than silently deleted.
  // A duplicate pulse (same claim, same fix) mints no revision and no line; the next genuine
  // revision speaks again under its own stamp.
  _onSignalClueRevision(payload) {
    const s = this.state && this.state.story;
    if (!s) return false;
    const signals = payload && Array.isArray(payload.signals) ? payload.signals : [];
    const scannedAt = Number(payload && payload.scannedAt);
    let revised = null;
    for (const row of signals) {
      const clue = row && row.clue;
      if (!clue || !Array.isArray(clue.history) || !clue.history.length) continue;
      // Only a reading filed by THIS pulse speaks. A superseded clue from an earlier scan
      // (history already present, observedAt in the past) already had its line.
      if (Number.isFinite(scannedAt) && Number(clue.observedAt) !== scannedAt) continue;
      revised = clue;
      break;
    }
    if (!revised) return false;
    this._ensureState();
    // history[history.length - 1] is the immediately-PREVIOUS sighting — after the clue book's
    // CLUE_HISTORY_CAP splice (scanClues.js) it is the oldest SURVIVOR, not the first reading.
    // The copy must stay truthful about that: it quotes a prior reading and never claims "first".
    const prior = revised.history[revised.history.length - 1];
    const stale = prior && prior.status === 'stale';
    const claim = String(revised.claim || 'the sighting').replace(/\s+/g, ' ').trim().slice(0, 80);
    const priorClaim = prior && prior.claim
      ? String(prior.claim).replace(/\s+/g, ' ').trim().slice(0, 80)
      : '';
    const commsId = `clue_revision_${revised.subjectId}_${revised.observedAt}`;
    if (s.seenComms[commsId]) return false;
    s.seenComms[commsId] = true;
    const kept = priorClaim
      ? ` Prior reading ("${priorClaim}") stays on file.`
      : ' The earlier reading stays on file.';
    this._fireComms({
      id: commsId,
      sender: 'SIGNAL LOG',
      text: stale
        ? `SIGNAL LOG: circumstances changed — "${claim}" reads differently this pass. The earlier fix went stale; it stays on file, not struck.${priorClaim ? '' : kept}`
        : `SIGNAL LOG: the evidence conflicts — a later reading contradicts the prior one on "${claim}".${kept}`,
      category: 'story',
      ttl: 8,
      persist: false,
    });
    return true;
  },

  // =========================================================================================
  // SECTOR ENTRY — surface graffiti on arrival; Ashfall POI override.
  // =========================================================================================
  _onSectorEnter({ sectorId }) {
    const s = this.state.story;
    if (!s) return;
    s.flags = s.flags || {};
    // Sector entry also fires during Continue. A filed life keeps the writing actually on
    // its hull, rather than repainting the earlier chapter over the completed afterword.
    const content = BEAT_CONTENT[s.beatIndex];
    if (s.endgameResolved) {
      const hull = this.state.entities?.get?.(this.state.playerId)?.data?.livingHull;
      const finale = s.writtenFinale;
      const played = Array.isArray(finale?.beats)
        ? finale.beats.slice(0, Math.max(0, finale.cursor | 0)).reverse()
          .find(g => g.kind === 'graffiti' && g.where === 'bulkhead') : null;
      const line = hull?.graffitiLine || played?.line;
      if (line) this.bus.emit('graffiti:show', {
        line, where: 'bulkhead', beat: s.beatIndex, author: hull?.graffitiLine ? hull.graffitiAuthor || null : null,
      });
    } else if (content) {
      // A deferred Book 3 bulkhead takeover is waiting out the third-tag hold; a
      // sector crossing inside that window must not repaint over the line early.
      const thirdTagHold = (s.beatIndex | 0) === 3 && Array.isArray(s.scheduled)
        && s.scheduled.some((e) => e && e.kind === 'graffiti' && e.where === 'bulkhead' && e.beat === 3);
      for (const g of (content.graffiti || [])) {
        if (g.where === 'bulkhead' && !thirdTagHold) this.bus.emit('graffiti:show', { line: g.line, where: 'bulkhead', beat: s.beatIndex });
      }
    }
    // Ashfall Reach: the late-game "long-form transmission" popup persists until the player visits.
    if (sectorId === ASHFALL) {
      s.flags.ashfall_visited = true;
      // Climate recognition — one ambient line, not a cutscene.
      if (!s.flags.ashfall_climate_noted) {
        s.flags.ashfall_climate_noted = true;
        this._fireComms({
          id: 'ashfall_climate',
          sender: 'ENVIRONMENTAL',
          text: 'CABIN: 14°C. AIR: HYDRAULIC OVER ORGANIC. MATCHES PRIOR LOG — SECTOR 0 BASELINE.',
          category: 'ambient',
          ttl: 8,
          persist: false,
        });
      }
      s.seenComms = s.seenComms || {};
      if (s.beatIndex >= 6 && !s.seenComms.ashfall_arrival) {
        s.seenComms.ashfall_arrival = true;
        const ashfallSector = SECTOR_BY_ID.get(ASHFALL);
        const sender = ((ashfallSector && ashfallSector.name) || 'Ashfall Reach').toUpperCase();
        this._fireComms({
          id: 'ashfall_arrival', sender,
          text: 'SIGNAL DETECTED: LONG-FORM TRANSMISSION. SOURCE: DERELICT STATION. CONTENTS: ADMINISTRATIVE LOG \u2014 11 YEARS. RECEIVING?',
          category: 'late', ttl: 0, persist: true,
        });
      }
      this._maybeOfferEndgame();
    }
    this._acknowledgeEndingReturn(sectorId);
    this._armHeliosBay7(s, sectorId);
  },

  // =========================================================================================
  // NEW GAME / LOAD / SERIALIZE
  // =========================================================================================
  _onNewGame(payload = {}) {
    if (this.state.world?.swarmArenaOnly) return;
    this._ensureState(true);
    // A same-session new game rewinds state.simTime (src/main.js) into these SAME system
    // instances — drop the session clocks so the lazy init re-arms at simTime+5 (the traps'
    // deserialize heal), instead of a stale deadline from the dead session gating every poll.
    this._charNextAtS = null;
    this._pendingCharInterrupts = null;
    const legacy = storyNewGamePlusRecord(payload.newGamePlus, this.state.meta && this.state.meta.seed);
    if (legacy) {
      // Declared receipt only. The overlay's player, cargo, claims, and entity ids never land.
      this.state.story.newGamePlus = legacy;
      this._applyLeftoverWorldFacts(legacy.worldFacts);
      this._applyLeftoverScars(legacy.scars);
      this.bus.emit('story:newGamePlusStarted', { ...legacy });
      this._sayNewGamePlusConsequences(legacy);
    }
    // Re-install Thread-B fragment after narrative reset clears persistentCargo.
    this._ensureThreadBFragment();
    this._rescheduleAmbient();
    // The cold start is the opening's radio: KAEL at 0 s and the dock at 18 s, beside the rail's
    // first instruction (PLAY-ONE-OPENER). The rail speaks on the objective line; these two speak
    // on comms, so nothing waits for the tutorial. A Crucible launch reuses this dispatch: the
    // arena has no adventure comms voice.
    if (isSurvivalRunLive(this.state && this.state.run)) return;
    this._ensureStoryEntry();
    this.state.story.storyEntry.pending = true;
    this._presentStoryEntry();
  },

  _applyLeftoverWorldFacts(facts) {
    if (!facts || typeof facts !== 'object') return;
    const s = this.state && this.state.story;
    if (!s) return;
    s.flags = s.flags && typeof s.flags === 'object' ? s.flags : {};
    for (const flag of Array.isArray(facts.flags) ? facts.flags : []) {
      if (typeof flag !== 'string' || !flag) continue;
      s.flags[flag] = true;
    }
    if (facts.endingId === 'B' || (Array.isArray(facts.flags) && facts.flags.includes('identity_erased'))) {
      s.flags.identityErased = true;
    }
    if (facts.endingId === 'D' || (Array.isArray(facts.flags) && facts.flags.includes('stayed_at_ashfall'))) {
      s.flags.stayedAtAshfall = true;
    }
    if (facts.endingId === 'E' || (Array.isArray(facts.flags) && facts.flags.includes('contract_47b_pending'))) {
      s.flags.contract47bPending = true;
    }
    // Fresh leftover continuity of the same ending — old progress does not carry.
    if (facts.endingId && !s.postEnding) {
      s.postEnding = createPostEndingContinuity(
        facts.endingId,
        this.state.simTime || 0,
        this.state.meta && this.state.meta.seed,
      );
    }
  },

  _applyLeftoverScars(scars) {
    if (!Array.isArray(scars) || !scars.length) return 0;
    const player = this.state && this.state.player;
    const owned = player && Array.isArray(player.ownedShips)
      ? player.ownedShips[Number.isInteger(player.activeShipIndex) ? player.activeShipIndex : 0]
        || player.ownedShips[0]
      : null;
    if (!owned) return 0;
    const now = Number(this.state && this.state.simTime) || 0;
    let hull = normalizeLivingHull(owned.livingHull, now);
    let applied = 0;
    const tick = Number.isFinite(Number(this.state && this.state.tick))
      ? Math.max(0, Math.trunc(Number(this.state.tick)))
      : 0;
    for (const scar of scars) {
      const next = livingHullWithScar(hull, {
        ...scar,
        atT: now,
        tick,
      }, now);
      if (next !== hull) {
        hull = next;
        applied += 1;
      }
    }
    if (!applied) return 0;
    owned.livingHull = hull;
    const entities = this.state && this.state.entities;
    const entity = entities && typeof entities.get === 'function'
      ? entities.get(this.state.playerId)
      : null;
    if (entity && entity.data) entity.data.livingHull = hull;
    if (this.bus && typeof this.bus.emit === 'function') {
      this.bus.emit('ship:livingHullChanged', {
        id: entity && entity.id,
        shipIndex: Number.isInteger(player.activeShipIndex) ? player.activeShipIndex : 0,
        defId: owned.defId,
        source: 'new_game_plus',
        livingHull: hull,
      });
    }
    return applied;
  },

  _ensureThreadBFragment() {
    const state = this.state;
    if (!state || !state.player || !state.player.cargo) return;
    const s = state.story || (state.story = {});
    const locked = s.persistentCargo || (s.persistentCargo = []);
    if (!locked.includes(THREAD_B_FRAGMENT_ID)) locked.push(THREAD_B_FRAGMENT_ID);
    const have = Number(state.player.cargo.items && state.player.cargo.items[THREAD_B_FRAGMENT_ID]) || 0;
    if (have < 1) {
      try { addCargo(state, THREAD_B_FRAGMENT_ID, 1); } catch (_) { /* best-effort */ }
    }
  },

  _onboardingActive() {
    const ob = this.state && this.state.onboarding;
    return !!(ob && ob.active && !ob.finished);
  },

  // ── COLD START — the Tessera's first 20 seconds ──────────────────────────────────────────
  // The previous gang crew left graffiti on the bulkhead. It's there before you look.
  // The friend's message arrives at t=0. The dock follows without explanation.
  // No cutscene. No intro. The world just starts talking before you're ready.
  _fireColdStart() {
    const s = this.state.story;
    this._ensureStoryEntry();
    const entryState = s.storyEntry;
    if (entryState.voiced || (s.seenComms && s.seenComms.cold_friend)) {
      entryState.voiced = true;
      entryState.pending = false;
      entryState.deferred = false;
      return false;
    }
    entryState.voiced = true;
    entryState.pending = false;
    entryState.deferred = false;
    entryState.atS = Number(this.state.simTime) || 0;
    entryState.contactId = STORY_ENTRY_CONTACT.id;
    // Suppress giant bulkhead graffiti during the Helios/Act I opening route so translucent text
    // does not stretch over the station rim when the pilot undocks on their first job.
    const openingHelios = isOpeningSettling(this.state)
      || (this.state.world?.currentSectorId === 'sector_helios_prime' && (s.beatIndex | 0) <= 0);
    if (!openingHelios) {
      this.bus.emit('graffiti:show', {
        line: GRAFFITI.GANG_DIDNT_MAKE_IT,
        where: 'bulkhead', beat: -1,
      });
    }
    // The whole cold start, including the shared Helios berth, is one simTime queue.
    for (const entry of COLD_START) {
      this._scheduleNarrative(entry.delayS || 0, {
        kind: 'comms',
        id: entry.id, sender: entry.sender, text: entry.text,
        category: entry.category, ttl: entry.ttl, note: entry.note,
      });
    }
    this._pumpScheduled();
    return true;
  },

  // PLAY-ONE-OPENER: the rail hands over at the first dock and Kessler names the one live job,
  // ~4 s later through the ordinary scheduled-comms path — the calm/fight hold and the voice
  // arbiter still apply, and the serialized queue survives a save. Once 47-A is past beat 0 the
  // line has nothing to say.
  // Once-only: seenComms marks the id wherever the line fires (this schedule or a beat change).
  _scheduleColdStartKesslerLine() {
    const primary = primaryCommsForBeat(0);
    if (!primary || !primary.id) return;
    this._ensureState();
    const s = this.state.story;
    if ((s.beatIndex | 0) !== 0) return;
    s.seenComms = s.seenComms || {};
    if (s.seenComms[primary.id]) return;
    if (Array.isArray(s.scheduled) && s.scheduled.some((event) => event && event.id === primary.id)) return;
    this._scheduleNarrative(4, {
      kind: 'comms',
      id: primary.id,
      sender: primary.sender,
      text: primary.text,
      category: 'story',
      ttl: 9,
    });
  },

  _scheduleNarrative(delayS, event) {
    this._ensureState();
    const s = this.state.story;
    const at = (this.state.simTime || 0) + Math.max(0, Number(delayS) || 0);
    s.scheduled.push(Object.assign({ at }, event));
    s.scheduled.sort((a, b) => (a.at || 0) - (b.at || 0));
  },

  _pumpScheduled() {
    const s = this.state.story;
    if (!s || !Array.isArray(s.scheduled) || !s.scheduled.length) return;
    const now = this.state.simTime || 0;
    const calmUntil = s.narrativeCalmUntilS || 0;
    while (s.scheduled.length && (s.scheduled[0].at || 0) <= now) {
      const event = s.scheduled[0];
      // A fight holds the next comms line. It stays on the simTime queue; it is not dropped.
      if (event && event.kind === 'comms' && now < calmUntil) return;
      s.scheduled.shift();
      this._fireScheduled(event);
    }
  },

  _fireScheduled(event) {
    if (!event) return;
    if (event.kind === 'comms' && event.id && this.state && this.state.story) {
      const s = this.state.story;
      // The berth invitation can outlive the tutorial or a combat hold in the queue.
      // Once 47-A closes, it would send the pilot back to Helios for work already done.
      if (event.id === STORY_ENTRY_CONTACT.commsId && s.beatIndex > 0) return;
      const recoveryBeat = RECOVERY_COMMS_ID.exec(event.id)?.[1];
      if (recoveryBeat && Number(recoveryBeat) !== (s.beatIndex | 0)) return;
      s.seenComms = s.seenComms || {};
      // The queue holds while a fight does; another path may have spoken the line first.
      if (s.seenComms[event.id]) return;
      s.seenComms[event.id] = true;
    }
    if (event.kind === 'graffiti') {
      this._showGraffiti(event.line, event.where, event.beat, event.author);
      return;
    }
    if (event.kind === 'comms') {
      this._fireComms({
        id: event.id,
        sender: event.sender,
        text: event.text,
        category: event.category,
        ttl: event.ttl,
        persist: !!event.persist,
        note: event.note,
      });
    }
  },

  _onLoaded() {
    this._ensureState();
    const s = this.state.story;
    // Old saves can carry Book 2's former delayed Elroy graffiti in the queue.
    // Discard it here, before the restored queue pumps: the lines now answer
    // the writ resolution itself, never the calendar.
    if (Array.isArray(s.scheduled)) {
      s.scheduled = discardObsoleteElroyGraffiti(s.scheduled);
    }
    // Older saves marked these notices seen at enqueue. A retained row means the
    // notice was still waiting for delivery. Keep markers for notices with no row.
    for (const event of s.scheduled) {
      if (event?.kind === 'comms' && (LEGACY_RESERVED_COMMS_ID.test(event.id) || RECOVERY_COMMS_ID.test(event.id))) {
        delete s.seenComms[event.id];
      }
    }
    // A load restores an arbitrary (possibly earlier) simTime into these SAME instances
    // (src/save/saveSystem.js) — re-arm the session clocks exactly like a new game.
    this._charNextAtS = null;
    this._pendingCharInterrupts = null;
    // Migrate at the load boundary only. Old resolved saves receive no fabricated retrospective
    // life, no replayed payout, and no reset to the beginning of a transmitted finale.
    this.state.story.writtenFinale = this._validatedWrittenFinale(this.state.story.writtenFinale);
    if (this.state.story.writtenFinale && !isWrittenFinaleActive(this.state.story.writtenFinale)) {
      this._schedulePostEndingObjective();
    }
    this._reconcileOrrinWitnessCase();
    if (!(this.state.story.ambientTimerS > 0)) this._rescheduleAmbient();
    this._recoverValeMilestones();
    this._reconcileStoryEntry();
    if (s.endgameResolved && s.endgameChoice && !scheduledOrSeenComms(s, 'finale_announced')) {
      // An ending filed before this line existed is not announced again on Continue.
      s.seenComms.finale_announced = true;
    }
    this._publishPostEndingContinuity('loaded');
  },

  _ensureState(reset) {
    const state = this.state;
    if (!state.story) state.story = {};
    const s = state.story;
    if (reset) {
      s.phase = 1;
      s.seenComms = {};
      s.ambientQueue = [];
      s.ambientTimerS = 0;
      s.rngSeed = hash32(state.meta && state.meta.seed, 'story');
      s.scheduled = [];
      delete s.elroyAirlockPending;
      s.graffitiShown = {};
      s.endgameChoice = null;
      // Clear only narrative-owned disposition flags. Missions still owns quest/new-world reset.
      if (s.flags) {
        const owned = ['sandboxContinued', 'identityErased', 'stayedAtAshfall', 'contract47bPending',
          'sandbox_continued', 'no_final_disposition',
          ...ENDING_DEFS.flatMap(def => def.consequenceIntents.flags)];
        for (const flag of owned) delete s.flags[flag];
      }
      s.endgameOffered = false;
      s.endgameDeclined = [];
      s.endgameResolved = false;
      s.endgamePending = null;
      s.postEnding = null;
      s.writtenFinale = null;
      s.endingAmbientIndex = 0;
      s.endingGateNextAtS = 0;
      s.newGamePlus = null;
      s.persistentCargo = [];
      s.storyEntry = null;
      s.facts = [];
      s.narrativeCalmUntilS = 0;
      s.ambientNextAtS = 0;
      s.trapNextAtS = (state.simTime || 0) + 5;
      s.valeMilestones = { conflictFlip: null };
      s.conflictReaction = normalizeConflictReactionState();
      s.verge = createVergeStoryState();
      // Reused state must not retain a prior case, while a fresh/default save keeps its canonical
      // shape. Valid published H5 reconciliation below is the sole creator of this property.
      delete s.orrinWitnessCase;
    } else {
      if (s.phase == null) s.phase = 1;
      if (!s.seenComms) s.seenComms = {};
      if (!Array.isArray(s.ambientQueue)) s.ambientQueue = [];
      if (typeof s.ambientTimerS !== 'number') s.ambientTimerS = 0;
      if (!Number.isFinite(s.rngSeed) || (s.rngSeed >>> 0) === 0) s.rngSeed = hash32(state.meta && state.meta.seed, 'story');
      if (!Array.isArray(s.scheduled)) s.scheduled = [];
      // Absence-preserving: saves that never resolved Elroy carry no such key.
      const elroyPending = normalizeElroyAirlockPending(s.elroyAirlockPending);
      if (elroyPending) s.elroyAirlockPending = elroyPending;
      else delete s.elroyAirlockPending;
      if (!s.graffitiShown) s.graffitiShown = {};
      if (s.endgameChoice == null) s.endgameChoice = null;
      if (!s.endgameOffered) s.endgameOffered = false;
      if (!Array.isArray(s.endgameDeclined)) s.endgameDeclined = [];
      if (s.endgameResolved == null) s.endgameResolved = !!(s.endgameChoice || (s.flags && s.flags.sandboxContinued));
      if (s.endgamePending === undefined) s.endgamePending = null;
      if (s.writtenFinale === undefined) s.writtenFinale = null;
      if (!Number.isSafeInteger(s.endingAmbientIndex) || s.endingAmbientIndex < 0) s.endingAmbientIndex = 0;
      if (!Number.isFinite(s.endingGateNextAtS) || s.endingGateNextAtS < 0) s.endingGateNextAtS = 0;
      s.postEnding = normalizePostEndingContinuity(s.postEnding);
      if (!s.postEnding && (s.endgameChoice || (s.flags && s.flags.sandboxContinued))) {
        const choice = s.endgameChoice || SANDBOX_ID;
        s.postEnding = createPostEndingContinuity(choice, state.simTime || 0, state.meta && state.meta.seed);
      }
      s.newGamePlus = normalizeStoryNewGamePlusRecord(s.newGamePlus);
      if (!Array.isArray(s.persistentCargo)) s.persistentCargo = [];
      if (!s.valeMilestones || typeof s.valeMilestones !== 'object' || Array.isArray(s.valeMilestones)) {
        s.valeMilestones = { conflictFlip: null };
      } else if (s.valeMilestones.conflictFlip === undefined) {
        s.valeMilestones.conflictFlip = null;
      }
      s.conflictReaction = normalizeConflictReactionState(s.conflictReaction);
      if (!s.verge || typeof s.verge !== 'object' || Array.isArray(s.verge)) {
        s.verge = createVergeStoryState();
      } else {
        s.verge.revealed = s.verge.revealed === true;
        s.verge.awake = s.verge.awake === true;
        s.verge.valeGatesRevoked = s.verge.valeGatesRevoked === true;
        s.verge.playerUsedClosureProtocol = s.verge.playerUsedClosureProtocol === true;
        const evidence = s.verge.evidence && typeof s.verge.evidence === 'object' ? s.verge.evidence : {};
        s.verge.evidence = {
          kellPaperTrail: evidence.kellPaperTrail === true,
          archiveFile: evidence.archiveFile === true,
          kurtzLedger: evidence.kurtzLedger === true,
        };
        if (!Array.isArray(s.verge.revocations)) s.verge.revocations = [];
      }
    }
    this._ensureStoryEntry();
  },

  _validatedWrittenFinale(raw) {
    const s = this.state && this.state.story;
    const rec = normalizeWrittenFinale(raw);
    // A presentation record is only valid alongside its actually filed canonical outcome.
    return rec && s && s.endgameResolved && s.endgameChoice === rec.choiceId ? rec : null;
  },

  serialize() {
    // state.story is serialized by the missions system (it already includes story). We return the
    // narrative fields so the save system's missions path carries them. The save system calls
    // missions.serialize() which returns { ..., story: state.story } — and state.story now includes
    // our fields. Nothing extra to do here, but expose it for completeness.
    return { story: this.state.story };
  },

  deserialize(data) {
    // Migrate any pre-narrative save: ensure the new fields exist on the restored story.
    this._ensureState();
    if (data && data.story) {
      // merge any narrative fields the save carried (defensive — missions already restored state.story)
      const carried = data.story;
      const s = this.state.story;
      if (typeof carried.phase === 'number') s.phase = carried.phase;
      if (carried.seenComms) s.seenComms = Object.assign({}, carried.seenComms);
      if (Array.isArray(carried.ambientQueue)) s.ambientQueue = carried.ambientQueue.slice();
      if (typeof carried.ambientTimerS === 'number') s.ambientTimerS = carried.ambientTimerS;
      s.scheduled = discardObsoleteElroyGraffiti(
        Array.isArray(carried.scheduled) ? carried.scheduled.slice() : []);
      // The carried save is authoritative: a retained wall comes across, an absent
      // or malformed one clears any stale retention from the previous captain.
      const carriedElroyPending = normalizeElroyAirlockPending(carried.elroyAirlockPending);
      if (carriedElroyPending) s.elroyAirlockPending = carriedElroyPending;
      else delete s.elroyAirlockPending;
      if (carried.graffitiShown) s.graffitiShown = Object.assign({}, carried.graffitiShown);
      // The carried save is authoritative, not a union with the previously played captain.
      // In particular, explicit null/false and absent legacy fields must clear stale dispositions.
      s.endgameChoice = isEndingId(carried.endgameChoice) ? carried.endgameChoice : null;
      s.endgameOffered = carried.endgameOffered === true;
      s.endgameDeclined = Array.isArray(carried.endgameDeclined) ? carried.endgameDeclined.slice() : [];
      s.endgameResolved = carried.endgameResolved === true || !!s.endgameChoice
        || !!(carried.flags && carried.flags.sandboxContinued);
      s.endgamePending = carried.endgamePending ? Object.assign({}, carried.endgamePending) : null;
      s.writtenFinale = this._validatedWrittenFinale(carried.writtenFinale);
      s.endingAmbientIndex = Number.isSafeInteger(carried.endingAmbientIndex) && carried.endingAmbientIndex >= 0
        ? carried.endingAmbientIndex : 0;
      s.endingGateNextAtS = Number.isFinite(carried.endingGateNextAtS) && carried.endingGateNextAtS >= 0
        ? carried.endingGateNextAtS : 0;
      s.postEnding = normalizePostEndingContinuity(carried.postEnding);
      if (carried.newGamePlus) s.newGamePlus = normalizeStoryNewGamePlusRecord(carried.newGamePlus);
      this._storyEntryPersisted = !!(carried.storyEntry && typeof carried.storyEntry === 'object'
        && !Array.isArray(carried.storyEntry));
      if (this._storyEntryPersisted) s.storyEntry = carried.storyEntry;
      if (Array.isArray(carried.facts)) s.facts = normalizeStoryFacts(carried.facts);
      if (Number.isFinite(carried.narrativeCalmUntilS) && carried.narrativeCalmUntilS >= 0) {
        s.narrativeCalmUntilS = carried.narrativeCalmUntilS;
      }
      if (Number.isFinite(carried.ambientNextAtS) && carried.ambientNextAtS >= 0) {
        s.ambientNextAtS = carried.ambientNextAtS;
      }
      if (Number.isFinite(carried.trapNextAtS) && carried.trapNextAtS >= 0) {
        s.trapNextAtS = carried.trapNextAtS;
      }
      this._ensureStoryEntry();
      s.persistentCargo = Array.isArray(carried.persistentCargo) ? carried.persistentCargo.slice() : [];
      if (carried.valeMilestones && typeof carried.valeMilestones === 'object' && !Array.isArray(carried.valeMilestones)) {
        const flip = carried.valeMilestones.conflictFlip;
        s.valeMilestones = { conflictFlip: flip && typeof flip === 'object' ? Object.assign({}, flip) : null };
      }
      if (carried.conflictReaction) {
        s.conflictReaction = normalizeConflictReactionState(carried.conflictReaction);
      }
      // Flags are a full save projection here. Merging would leak an earlier sandbox/identity
      // disposition into the new life even when every canonical ending field was explicitly clear.
      s.flags = carried.flags && typeof carried.flags === 'object' && !Array.isArray(carried.flags)
        ? Object.assign({}, carried.flags) : {};
      if (!s.postEnding && (s.endgameChoice || (s.flags && s.flags.sandboxContinued))) {
        const choice = s.endgameChoice || SANDBOX_ID;
        s.postEnding = createPostEndingContinuity(choice, this.state.simTime || 0, this.state.meta && this.state.meta.seed);
      }
    }
  },

  _ensureStoryEntry() {
    const state = this.state;
    const s = state && state.story;
    if (!s) return null;
    s.storyEntry = normalizeStoryEntry(s.storyEntry);
    s.facts = normalizeStoryFacts(s.facts);
    if (!Number.isFinite(s.narrativeCalmUntilS) || s.narrativeCalmUntilS < 0) s.narrativeCalmUntilS = 0;
    if (!Number.isFinite(s.ambientNextAtS) || s.ambientNextAtS < 0) s.ambientNextAtS = 0;
    if (!Number.isFinite(s.trapNextAtS) || s.trapNextAtS < 0) s.trapNextAtS = (state.simTime || 0) + 5;
    return s.storyEntry;
  },

  _syncNarrativeClock() {
    const s = this.state && this.state.story;
    if (!s) return;
    this._ensureStoryEntry();
    const now = Number(this.state.simTime) || 0;
    this._pumpScheduled();
    this._presentStoryEntry();
    if ((s.ambientNextAtS || 0) <= now) {
      const fired = this._fireAmbient();
      if (fired !== false) this._rescheduleAmbient();
    }
    s.ambientTimerS = Math.max(0, (s.ambientNextAtS || now) - now);
  },

  _presentStoryEntry() {
    this._ensureStoryEntry();
    const s = this.state.story;
    const entry = s.storyEntry;
    if (!entry.pending || entry.voiced) return false;
    // Saves from before PLAY-ONE-OPENER may carry a cold start the tutorial held back; it plays now.
    entry.deferred = false;
    const now = Number(this.state.simTime) || 0;
    if (now < (s.narrativeCalmUntilS || 0)) return false;
    return this._fireColdStart();
  },

  _reconcileStoryEntry() {
    this._ensureStoryEntry();
    const s = this.state.story;
    const entry = s.storyEntry;
    const heard = !!(s.seenComms && s.seenComms.cold_friend);
    const queued = Array.isArray(s.scheduled) && s.scheduled.some((event) => event && event.id === 'cold_friend');
    if (heard || queued) {
      entry.voiced = true;
      entry.pending = false;
      entry.deferred = false;
      return;
    }
    if (entry.voiced) return;
    if (entry.deferred) {
      entry.pending = true;
      this._presentStoryEntry();
      return;
    }
    // A loaded life with no saved entry already passed the opener. Do not replay Kael.
    if (this._storyEntryPersisted === false || (s.beatIndex | 0) > 0 || s.endgameResolved) {
      entry.voiced = true;
      entry.pending = false;
      return;
    }
    this._presentStoryEntry();
  },

  _noteStoryRoute(route) {
    if (route !== 'trade' && route !== 'combat' && route !== 'salvage') return;
    this._ensureStoryEntry();
    const entry = this.state.story.storyEntry;
    if (!entry.route) entry.route = route;
    if (entry.voiced) return;
    entry.pending = true;
  },

  _noteCombatPressure(payload) {
    const playerId = this.state && this.state.playerId;
    const ownerId = payload.ownerId;
    const targetId = payload.targetId != null ? payload.targetId : payload.victimId;
    if (ownerId !== playerId && targetId !== playerId) return;
    const s = this.state.story;
    if (!s) return;
    this._ensureStoryEntry();
    s.narrativeCalmUntilS = (Number(this.state.simTime) || 0) + STORY_CALM_GAP_S;
    this._noteStoryRoute('combat');
  },

  /**
   * A New Game Plus run carries a FRESH continuity directive of the previous ending
   * (_applyLeftoverWorldFacts) while its own campaign is still unresolved. The directive
   * must progress, but the run is NOT an ended run: endgameResolved/endgameChoice stay
   * false/null so the new campaign still reaches its own endgame and story entry.
   */
  _leftoverContinuityLive() {
    const s = this.state && this.state.story;
    return !!(s && s.newGamePlus && s.postEnding && !s.endgameResolved);
  },

  _onContinuationMission(payload) {
    const s = this.state && this.state.story;
    if (!s) return false;
    const leftover = !s.endgameResolved && this._leftoverContinuityLive();
    const choice = leftover ? s.postEnding.choiceId : (s.endgameResolved ? s.endgameChoice : null);
    if (!choice) return false;
    const permitted = continuationJobPermitted(choice, payload);
    this.bus.emit('story:continuationAccess', {
      choice,
      type: payload && payload.type || null,
      missionId: payload && payload.missionId || null,
      permitted,
      atS: Number(this.state.simTime) || 0,
    });
    if (!permitted) return false;
    return this._onPostEndingSignal('mission:completed', payload);
  },

  _acknowledgeEndingStation(stationId) {
    const s = this.state && this.state.story;
    if (!s || !s.endgameResolved || !s.endgameChoice || !stationId) return false;
    const text = ENDING_STATION_ACK[s.endgameChoice];
    if (!text) return false;
    const id = `ending_station_${s.endgameChoice}_${stationId}`;
    if (scheduledOrSeenComms(s, id)) return false;
    this._scheduleNarrative(0, {
      kind: 'comms', id, sender: 'DOCK', text, category: 'story', ttl: 9, persist: true,
    });
    this._pumpScheduled();
    return true;
  },

  _acknowledgeEndingReturn(sectorId) {
    const s = this.state && this.state.story;
    if (!s || !s.endgameResolved || !s.endgameChoice || sectorId !== ASHFALL) return false;
    const text = ENDING_RETURN_ACK[s.endgameChoice];
    if (!text) return false;
    const id = `ending_return_${s.endgameChoice}`;
    if (scheduledOrSeenComms(s, id)) return false;
    this._scheduleNarrative(0, {
      kind: 'comms', id, sender: 'ASHFALL REACH', text, category: 'story', ttl: 9, persist: true,
    });
    this._pumpScheduled();
    return true;
  },

  _announceFinaleReady() {
    const s = this.state && this.state.story;
    if (!s || !s.endgameResolved || !s.endgameChoice) return false;
    if (scheduledOrSeenComms(s, 'finale_announced')) return false;
    const def = endingDef(s.endgameChoice);
    const title = def && def.title || s.endgameChoice;
    const now = Number(this.state.simTime) || 0;
    recordStoryFact(s, {
      id: `finale:${s.endgameChoice}`,
      kind: 'finale',
      beat: s.beatIndex || 0,
      text: `${title} is ready`,
      citation: `finale:${s.endgameChoice}@${Math.floor(now)}`,
    }, now);
    const wait = Math.max(0, (s.narrativeCalmUntilS || 0) - now);
    this._scheduleNarrative(wait, {
      kind: 'comms',
      id: 'finale_announced',
      sender: 'CONCORD ADMIN',
      text: `${title} is filed. It will not be offered again.`,
      category: 'story',
      ttl: 10,
      persist: true,
    });
    this._pumpScheduled();
    return true;
  },

  _maybeSpeakBeatRecovery(signal) {
    const state = this.state;
    const s = state && state.story;
    if (!s) return false;
    const beat = s.beatIndex | 0;
    if (beat < 4 || beat > 7) return false;
    const def = beatDefAt(beat);
    const recovery = def && def.recovery;
    if (!recovery || !Array.isArray(recovery.rearmOn) || !recovery.rearmOn.includes(signal)) return false;
    ensureCampaign47aState(state);
    const own = s.campaign47a;
    if (!own) return false;
    const now = Number(state.simTime) || 0;
    if (own.beatStatus === BEAT_STATUS.FAILED) {
      const recovered = recoverEncounter(state, now);
      if (!recovered || !recovered.ok) return false;
    }
    const fails = own.failuresByBeat && (own.failuresByBeat[String(beat)] | 0);
    if (!fails) return false;
    const id = `story_recovery_${beat}_${fails}`;
    if (scheduledOrSeenComms(s, id)) return false;
    recordStoryFact(s, {
      id,
      kind: 'recovery',
      beat,
      text: recovery.line,
      citation: `recovery:${beat}@${Math.floor(now)}`,
    }, now);
    this._scheduleNarrative(0, {
      kind: 'comms',
      id,
      sender: def.title || 'CAPTAIN\'S LOG',
      text: recovery.line,
      category: 'story',
      ttl: 8,
      persist: false,
    });
    this._pumpScheduled();
    return true;
  },

  _sayNewGamePlusConsequences(record) {
    const text = newGamePlusConsequenceLine(record);
    if (!text) return false;
    const s = this.state.story;
    if (scheduledOrSeenComms(s, 'ngplus_consequence')) return false;
    this._scheduleNarrative(0, {
      kind: 'comms',
      id: 'ngplus_consequence',
      sender: 'REGISTRY',
      text,
      category: 'story',
      ttl: 12,
      persist: true,
    });
    this._pumpScheduled();
    return true;
  },

  _recordChoiceFact(payload) {
    const choiceId = payload && payload.choiceId;
    if (!choiceId) return null;
    const encounterId = payload.encounterId || 'choice';
    return recordStoryFact(this.state.story, {
      id: `choice:${encounterId}:${choiceId}`,
      kind: 'choice',
      beat: this.state.story.beatIndex || 0,
      text: payload.line || `Choice ${choiceId}`,
      citation: `choice:${choiceId}`,
    }, this.state.simTime || 0);
  },

  _recordVergeFact(payload) {
    const key = payload && payload.key;
    if (!key) return null;
    const VERGE_FACT_LABELS = {
      kellPaperTrail: 'Kell paper trail filed',
      archiveFile: 'Tessera archive file recovered',
      kurtzLedger: 'Kurtz ledger cross-checked',
    };
    const text = VERGE_FACT_LABELS[key] || 'Verge evidence recorded';
    return recordStoryFact(this.state.story, {
      id: `verge:${key}`,
      kind: 'verge_evidence',
      beat: this.state.story.beatIndex || 0,
      text,
      citation: `verge:${key}`,
    }, this.state.simTime || 0);
  },

  _recordKurtzFact() {
    return recordStoryFact(this.state.story, {
      id: 'kurtz:ledger',
      kind: 'kurtz_ledger',
      beat: this.state.story.beatIndex || 0,
      text: 'Kurtz ledger read',
      citation: 'kurtz:ledger',
    }, this.state.simTime || 0);
  },

  _recordVergeRevokeFact() {
    return recordStoryFact(this.state.story, {
      id: 'verge:revocation',
      kind: 'verge_revocation',
      beat: this.state.story.beatIndex || 0,
      text: 'Vale gate access revoked',
      citation: 'verge:revocation',
    }, this.state.simTime || 0);
  },

  _recordCareer(kind, payload) {
    return recordCareerDecision(
      this.state.story,
      kind,
      payload,
      this.state.simTime || 0,
      this.state.story && this.state.story.beatIndex || 0,
    );
  },

  recallFact(id) {
    return recallStoryFact(this.state && this.state.story, id);
  },
};

function normalizeStoryEntry(raw) {
  const src = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const route = src.route === 'trade' || src.route === 'combat' || src.route === 'salvage' ? src.route : null;
  const atS = Number(src.atS);
  return {
    deferred: src.deferred === true,
    pending: src.pending === true,
    voiced: src.voiced === true,
    route,
    atS: Number.isFinite(atS) && atS >= 0 ? atS : null,
    contactId: src.contactId === STORY_ENTRY_CONTACT.id ? STORY_ENTRY_CONTACT.id : null,
  };
}

function createVergeStoryState() {
  return {
    revealed: false,
    awake: false,
    valeGatesRevoked: false,
    playerUsedClosureProtocol: false,
    evidence: { kellPaperTrail: false, archiveFile: false, kurtzLedger: false },
    revocations: [],
  };
}

function normalizeConflictReactionState(input = null) {
  const source = input && typeof input === 'object' && !Array.isArray(input) ? input : {};
  const latestFlip = normalizeConflictFlipFact(source.latestFlip);
  return {
    sequence: Math.max(
      latestFlip ? latestFlip.sequence : 0,
      Math.max(0, Math.floor(Number(source.sequence) || 0)),
    ),
    latestFlip,
  };
}
