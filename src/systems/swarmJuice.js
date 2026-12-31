// SWARM-02 — the arcade juice DETECTOR (SWARM_ARCADE §5, §10 step 2).
//
// Swarm is allowed to be gratuitous where Adventure is restrained (§1). Everything the
// mode celebrates is already computed — the kill chain, the physics causes, the boss
// roster — and almost none of it reached the screen. This system is the honest layer
// underneath the noise: it watches the same kill/wave/boss receipts the economy already
// trusts and publishes named, sim-timed juice events. The DOM presenter
// (src/ui/swarmJuiceHud.js) draws them; this file never touches a document.
//
// Kill presentation is shared by both flight routes. The round, boss and callouts are Swarm's.
//   swarm:killPopup    { pos, word, cause, ball, friendlyFire, score, credits, wave, atS } — ball is haulKillTag
//   swarm:word         { pos, word, kind, count, deed, ball, atS } — one multi, hero or machine per
//                      impact tick; deed is the hero beat's cause, so a first's stamp can stand in for it
//   swarm:announce     { kind, text, count } — PAID THEM BACK, KILL AT LOW HULL, the chain star, OVERDRIVE, BOSS DOWN
//   swarm:roundSlam    { wave, boss, newcomer } — "ROUND N" with the boss card + debut card
//   swarm:roundClear   { wave, tally, lastOne } — count-up rows (FLAWLESS / SPEED / KILLS /
//                      CHAIN) plus the final-kill LAST ONE cue, carried on the tally line
//   swarm:bossIntro    { name, line, wave, bossId } — the versus card
//   swarm:bossHp       { frac, alive, total, name } — the boss bar
//   swarm:bossDown     { name, wave, bossId } — champion defeat confirmation
//   swarm:chainTier    { name, at, chain } — STREAK ×N
//   swarm:chainShatter { chain, best } — a broken chain is loud, never silent
//   swarm:masteryStamp { id, text, wave, hero } — fh2-feel-verbs-mastery-marks: the once-ever
//                      `feat:earned` receipt (achievements store) forwarded for the six verb
//                      firsts only; chain_25/clean_round earn silently here
//   swarm:rankUp       { entityId, id, rank, family } — fh2-feel-verbs-rank-up-moment: a power
//                      card was taken; the render owner flares the hull in the family's colour
//                      (250 ms, hullHitFlash) and the word path below stencils the card's name
//   swarm:word         { pos, word, kind: 'rank', cause: 'rank', atS } — the rank-up word at
//                      the ship ("+1 SHOT", "BOUNCE II"), drawn by the impact word path
//   swarm:announce     { kind: 'overdrive', text, count } — the chain's score cap opens its one
//                      overdrive window (guns cycle ×rate while the chain holds)
//
// It also gives each big moment its own sound as `audio:cue` (SWARM_MOMENT_CUES): the round slam
// (boss round heavier), one tick per tally row on the HUD's stagger then a resolve chord, the
// chain tier chime climbing per mark, and the chain shatter.
//
// The camera and HUD own the physical punch. Automatic reward feedback never leases sim time.
//
// Single-writer law: it never writes state.run. It reads kills, it emits presentation.
// Payment stays with runSession/survivalRewards exactly as before.

import { isPlayerCreditedKill } from '../combat/impulseKernel.js';
import { haulKillTag, playerThrowKind } from '../combat/killCausality.js';
import { createRewardDeathLedger, isPayingRunCombatant, isRunCombatant } from '../combat/rewardEligibility.js';
import { liveSwarmRunUntilEnded as liveSwarmRun, WAVE_CLEARED_SEAM } from '../core/runState.js';
import { occupantGenerationOf } from '../core/entity.js';
import { entityIndexFresh } from '../core/entityQuery.js';
import { styleCauseFromKill } from './survivalStyle.js';
import { capitalBossMeterFraction, capitalBossRecordFor } from './capitalBossRecord.js';
import { STRUCTURAL_FX_CUE_KIND } from '../presentation/cueArbitration.js';
import { IMPACT_CHAIN } from '../data/killBeat.js';
import { SWARM_MAW_OFFCUT } from '../data/swarmMawOffcut.js';
import { hullClassForMass } from '../data/hullFractureSeams.js';
import { HERO_BEAT_CAUSES, HERO_BEAT_EVENT } from './heroBeat.js';
import { SWARM_DARES } from '../data/swarmDares.js';
import { swarmOpeningCourse } from '../data/swarmCourse.js';
import { swarmBossFor, swarmNewcomerFor, SWARM_BOSS_ROTATION } from '../data/swarmMode.js';
import { swarmBossBillingFor } from '../data/barks.js';
import { arenaBossIdentityFor } from '../data/arenaBossIdentities.js';
import { isSwarmLadderRun, swarmZoneChainTarget, swarmZoneFor, swarmZoneIndexFor } from '../data/swarmLadder.js';
import { loadCrucibleMeta } from './survivalRecords.js';
import { swarmBroodNewcomerFor } from '../data/swarmBrood.js';
import { swarmBroodStrainDebutFor } from '../data/swarmBroodLate.js';
import { SWARM_RANK_META } from '../data/swarmRanks.js';
import { getPilotCard } from '../data/pilotTree.js';
import {
  SWARM_CHAIN_TIERS,
  SWARM_CLOSE_CALL_HULL,
  SWARM_CRYO_CUES,
  SWARM_LAST_ONE_WINDOW_S,
  SWARM_MULTI_WINDOW_S,
  SWARM_NEWCOMER_COUNTERS,
  swarmChainTierCrossed,
  swarmKillCauseWord,
  swarmMachineKillWord,
  swarmMultiKillWord,
  swarmPileUp,
  swarmRoundTally,
} from '../data/swarmJuice.js';

function simTimeOf(state) {
  if (Number.isFinite(state && state.simTime)) return state.simTime;
  return Math.max(0, Number(state && state.tick) || 0) / 60;
}

// bossBreak deliberately has no word here: swarm:bossDown already prints the named
// BOSS DOWN banner, and a second stencil would say it twice. The beat's own timing
// (heroBeat -> hero:beat) is untouched. razorRelease has none either: the beat is the let-go, and the
// word waits to see what it hits (_landRazor).
const HERO_WORDS = Object.freeze({
  [HERO_BEAT_CAUSES.THROW_KILL_HEAVY]: 'DROPPED A HEAVY',
  [HERO_BEAT_CAUSES.PLOUGH_KILL]: 'RAN ONE OVER',
  [HERO_BEAT_CAUSES.WING_BREAK]: 'SPLIT THE WING',
});
/** How long a body let go in the best band may fly before what it hits is no longer the let-go's doing. */
const RAZOR_FLIGHT_S = 4;
/** The achievement store reports a first a few ticks late: a landing this fresh is still the one it means. */
const RAZOR_FIRST_LATE_S = 1;

/** Roman marks by rank index (rank 1 says nothing — "+1 SHOT", then "BOUNCE II"). */
const RANK_UP_MARKS = Object.freeze(['', 'II', 'III', 'IV', 'V']);

/** The stencil word for a taken rank: the card's name uppercased, with its rank mark past I. */
export function swarmRankUpWord(id, rank) {
  const card = typeof id === 'string' ? getPilotCard(id) : null;
  const name = (card && card.name) || String(id || '');
  const r = Math.trunc(rank) || 0;
  const mark = r >= 2 ? RANK_UP_MARKS[Math.min(r - 1, RANK_UP_MARKS.length - 1)] : '';
  return mark ? `${name.toUpperCase()} ${mark}` : name.toUpperCase();
}

function impactFeedbackLive(state) {
  return state?.mode === 'flight' && !state.ui?.docked
    && (liveSwarmRun(state) || state.run?.kind === 'adventure');
}

/** A single brood receipt joins at most this many bodies into the multi-kill window. */
const SWARM_BROOD_WINDOW_CAP = 64;
// --- the sound of the big moments -----------------------------------------------------------
// Every moment below used to play in silence, and the chain tier borrowed the plain alert beep
// the last-second warning also uses. Each beat now has its own cue id (resolved to a recipe by
// AUDIO_CUE_TO_RECIPE in audioSystem.js), so a reward and a warning can never sound alike.
// swarmJuice only ever emits `audio:cue`; the stinger gating (nothing stacks on the shared
// moment stinger) lives audio-side in MOMENT_CUE_GATES.
export const SWARM_MOMENT_CUES = Object.freeze({
  slamThud: 'swarm.slamThud',         // the round slam's low impact
  slamStinger: 'swarm.slamStinger',   // the swell that follows it (the shared moment stinger)
  tallyTick: 'swarm.tallyTick',       // one per tally row
  clearResolve: 'swarm.clearResolve', // the chord that closes the tally, played by the band
  bossIntro: 'swarm.bossIntro',       // the boss's own figure, played by the band
  bossDown: 'swarm.bossDown',         // the boss's fall cue id; feelVerbCues voices swarm:bossDown itself (sfx_boss_down)
  chainTier: 'swarm.chainTier',       // IGNITION .. SINGULARITY
  chainShatter: 'swarm.chainShatter', // a broken chain
});

/**
 * fh2-feel-verbs-mastery-marks — the six verb firsts that get a stencil stamp. Detection and
 * once-ever persistence are the achievements store's (`feat:earned { id, wave }`); this table is
 * presentation only: stamp text per id, and `hero` marks the feats that already land as hero
 * beats (razor release, heavy throw-kill, plough kill) whose own beat plays its sound — their
 * stamp adds NO stop and NO extra sound. The other three earn one quiet stamp cue (below).
 * `chain_25` and `clean_round` are deliberately absent: they earn silently on this surface.
 */
export const SWARM_MASTERY_STAMPS = Object.freeze({
  clean_tow: Object.freeze({ text: 'TOWED IT INTACT', hero: false }),
  hopper_swing: Object.freeze({ text: 'SWUNG IT IN', hero: false }),
  tug_won: Object.freeze({ text: 'TOOK THE CRATE', hero: false }),
  first_rope: Object.freeze({ text: 'HOOKED ONE', hero: false }),
  first_throw: Object.freeze({ text: 'THREW ONE', hero: false }),
  razor_release: Object.freeze({ text: 'THROW LANDED', hero: true }),
  throw_kill_heavy: Object.freeze({ text: 'DROPPED A HEAVY', hero: true }),
  plough_kill: Object.freeze({ text: 'RAN ONE OVER', hero: true }),
  tk_box_3: Object.freeze({ text: 'GRABBED THREE', hero: false }),
  // A kept dare lands at the round's clear, so its mark is never over the fight.
  ...Object.fromEntries(SWARM_DARES.map(({ id, mark }) => [`dare_${id}`,
    Object.freeze({ text: mark.toUpperCase(), hero: false })])),
});

// The stamp sounds only when a larger hero moment does not own the beat.
export const SWARM_MASTERY_STAMP_CUE = Object.freeze({ id: 'sfx_feat_stamp', gain: 0.35, rate: 1 });

/**
 * Seconds between tally rows. The HUD reveals row i once i x this has passed since the clear
 * (swarmJuiceHud.js TALLY_ROW_STAGGER_S, pinned equal by test); the ear follows the eye on the
 * same sim clock, so a hit-stop dip or a pause holds sound and picture together.
 */
export const SWARM_TALLY_STAGGER_S = 0.16;
/** The stinger lands this long after the thud: it follows the impact rather than shouting over it. */
export const SWARM_SLAM_STINGER_DELAY_S = 0.1;
/** Two slam cue sets inside this window are one moment (a capital boss lands beside its plan slam). */
const SWARM_SLAM_CUE_WINDOW_S = 1;
/**
 * The pitch ladder every climbing cue shares: unison, 2nd, 3rd, 5th, 6th, octave (a major
 * pentatonic, so any step sounds consonant with the one before it).
 */
const SWARM_CLIMB_RATES = Object.freeze([1, 1.122, 1.26, 1.498, 1.682, 2]);

/** Playback rate for step `i` of a climbing cue (tally row, chain tier). Pure; clamps at the octave. */
export function swarmClimbRate(i) {
  const n = Number.isFinite(i) ? Math.max(0, Math.trunc(i)) : 0;
  return SWARM_CLIMB_RATES[Math.min(n, SWARM_CLIMB_RATES.length - 1)];
}

function hullFracOf(entity) {
  if (!entity || typeof entity !== 'object') return 1;
  const max = Number(entity.hullMax);
  if (!(max > 0)) return 1;
  return Math.max(0, Math.min(1, (Number(entity.hull) || 0) / max));
}

/** The line under a boss's name: its authored billing, else the first sentence of its own row. */
function bossBilling(name, line, bossId, run, wave) {
  // Away from the Foundry the Maw's hull wears the room's own champion, so it wears that billing too.
  const local = arenaBossIdentityFor(run.arenaId, wave);
  return swarmBossBillingFor(local && name.startsWith(local.label) ? local.dressing : bossId)
    ?? String(line || '').split(/(?<=[.!?])\s/)[0];
}

/** The boss card for a capital score id — matched back to the authored rotation row. */
function capitalBossCard(scoreId) {
  const row = SWARM_BOSS_ROTATION.find((b) => b && b.scoreId === scoreId);
  return row ? { name: row.label, line: row.line } : { name: 'CAPITAL CONTACT', line: null };
}

export const swarmJuice = {
  name: 'swarmJuice',
  id: 'swarmJuice',

  init(ctx) {
    this.destroy();
    this.state = ctx.state;
    this.bus = ctx.bus || null;
    this.helpers = ctx.helpers || null;
    this._unsubs = [];
    this._reset();
    if (!this.bus || typeof this.bus.on !== 'function') return;
    this._unsubs.push(this.bus.on('entity:killed', (p) => this._onKilled(p)));
    this._unsubs.push(this.bus.on(HERO_BEAT_EVENT, (p) => this._onHeroBeat(p)));
    this._unsubs.push(this.bus.on('tether:latched', (p) => this._onLineAttached(p)));
    this._unsubs.push(this.bus.on('tether:releaseRated', (p) => this._onReleaseRated(p)));
    this._unsubs.push(this.bus.on('combat:collisionConsequence', (p) => this._onBodyStruck(p)));
    this._unsubs.push(this.bus.on('haul:burst', (p) => {
      if (this._razor && p.struck >= 1 && p.coreId === this._razor.id) this._landRazor(p);
    }));
    this._unsubs.push(this.bus.on('combat:crushed', (p) => this._onCrushed(p)));
    this._unsubs.push(this.bus.on('combat:damage', (p) => this._onDamage(p)));
    // SWARM-07 B1 — the Brood tier's room wipes ride the same announcer/popups as ship kills.
    this._unsubs.push(this.bus.on('swarm:broodKills', (p) => this._onBroodKills(p)));
    this._unsubs.push(this.bus.on('light:killed', (p) => { for (const b of p.batches) this._onBroodKills(b); }));
    this._unsubs.push(this.bus.on('run:wavePlanned', (p) => this._onWavePlanned(p)));
    this._unsubs.push(this.bus.on('run:waveStarted', () => this._onWaveStarted()));
    this._unsubs.push(this.bus.on(WAVE_CLEARED_SEAM, (p) => this._onWaveCleared(p)));
    this._unsubs.push(this.bus.on('capitalBoss:start', (p) => this._onCapitalBoss(p)));
    this._unsubs.push(this.bus.on('lagrange:fed', (p) => this._onStarFed(p)));
    this._unsubs.push(this.bus.on('swarm:chain', (p) => this._onChain(p)));
    this._unsubs.push(this.bus.on('swarm:chainBroken', (p) => this._onChainBroken(p)));
    // inf-overdrive-voice — the chain owner opens its one overdrive window at the score cap and
    // closes it on the break; the receipt had no consumer, so the triple-rate guns arrived and
    // left in silence.
    this._unsubs.push(this.bus.on('swarm:overdrive', (p) => this._onOverdrive(p)));
    this._unsubs.push(this.bus.on('swarm:cryoWeather', (p) => this._onCryoWeather(p)));
    // fh2-feel-verbs-mastery-marks — the achievements store's once-ever receipt, forwarded to
    // the stamp surface. Ungated by ruleset on purpose: a first is a first in Swarm and in
    // Adventure alike, and the store already proved the deed once-ever.
    this._unsubs.push(this.bus.on('feat:earned', (p) => this._onMasteryFeat(p)));
    // fh2-feel-verbs-rank-up-moment — a taken power card flares the ship and stencils its name.
    this._unsubs.push(this.bus.on('run:primitiveRanked', (p) => this._onPrimitiveRanked(p)));
    // A pair of cards just did its thing (swarmCardTricks spaces these out): stencil its name.
    this._unsubs.push(this.bus.on('run:comboSeen', (p) => this._onComboSeen(p)));
    this._unsubs.push(this.bus.on('run:started', () => this._reset()));
    this._unsubs.push(this.bus.on('run:ended', () => this._reset()));
  },

  destroy() {
    for (const off of this._unsubs || []) if (typeof off === 'function') off();
    this._unsubs = [];
  },

  newGame() {
    this._reset();
  },

  update(_dt, state) {
    const st = state || this.state;
    this._flushKillWord(st.tick);
    const run = liveSwarmRun(st);
    if (!run) {
      if (this._cueQueue) this._cueQueue.length = 0; // a tally tick never outlives its run
      return;
    }
    if (this._cueQueue && this._cueQueue.length) this._drainCues(simTimeOf(st));
    // Champions may land after the round starts. Poll the live hulls until the wing falls.
    if (this._bossWave === run.wave && !this._bossDownSent) {
      if (--this._bossScanIn <= 0) {
        this._bossScanIn = 15;
        this._collectChampions(st, run.wave);
      }
      if (this._boss.size > 0) this._publishBossHp(st, run.wave);
    }
  },

  // Drop what was waiting to be shown or heard. The kill tally, the chain and the boss stay.
  afterFault() {
    this._pendingWord = null;
    if (this._cueQueue) this._cueQueue.length = 0;
  },

  // --- receipts -----------------------------------------------------------------

  _reset() {
    if (!this._deathLedger) this._deathLedger = createRewardDeathLedger();
    else this._deathLedger.clear();
    this._jawCaught = false;
    this._recent = [];              // { t, cause } player-kill window for multi/pile-up
    this._pendingWord = null;      // let a hero receipt upgrade the word on the same step
    this._lastImpactKill = null;
    this._razor = null;             // what F let go in the best band, while it flies: { id, generation, until }
    this._razorLandedAt = -Infinity;
    this._razorFirst = null;        // the once-ever razor receipt, owed its stamp until one lands
    this._newGrudges();
    this._lastKillAt = -Infinity;   // LAST ONE proximity to the clear
    this._waveKills = 0;            // ROOM KILLS ×N tally figure
    this._hullLost = false;         // FLAWLESS latch
    this._waveStartAt = 0;
    this._bestChain = 0;            // the run's chain high-water, for the tally
    this._lastChain = 0;            // the live chain, used by the overdrive caption
    this._maxTierAt = 0;            // last announced tier mark — menus never re-announce
    this._chainStarZones = new Set(); // inf-chain-star: ladder zones whose chain star was called
    this._overdriveLive = false;    // an opened overdrive window this juice layer has named
    this._bossWave = 0;
    this._boss = new Map();         // entity ref -> { dead } — identity, never ids
    this._bossAlive = 0;
    this._bossName = null;
    this._bossId = null;
    this._bossScanIn = 0;
    this._bossFrac = -1;
    this._bossHpAlive = -1;         // last published census — a count change is an emit
    this._bossHpTotal = -1;
    this._bossDownSent = false;
    this._cueQueue = [];            // { at, payload } sound cues due on the sim clock
    this._slamCueAt = -Infinity;    // last round-slam cue set, so one arrival is one moment
    this._crushPending = new Map();  // entityId -> { toyId, tick } for a kernel-held (deferred) bite only
    this._masteryStampsSeen = new Set(); // feat ids already stamped this run (store dedupes once-ever)
  },

  _onLineAttached(p) {
    const st = this.state;
    if (this._jawCaught || p?.sourceId !== st.playerId || !liveSwarmRun(st)) return;
    const wreck = st.entities.get(p.targetId);
    if (wreck?.data?.fractureVisual?.partId !== SWARM_MAW_OFFCUT.partId) return;
    this._jawCaught = true;
    this._emit('swarm:announce', { kind: 'spoil', text: "Maw's jaw. Still warm.", count: 1 });
  },

  _onKilled(payload) {
    const st = this.state;
    const run = liveSwarmRun(st);
    if (!payload || payload.id == null) return;
    if (!run) {
      if (impactFeedbackLive(st) && st.playerId != null && payload.killerId === st.playerId
        && (payload.type === 'ship' || payload.bountyCr > 0)) this._onAdventureKill(payload);
      return;
    }
    const victim = st.entities && typeof st.entities.get === 'function'
      ? st.entities.get(payload.id)
      : null;
    if (!isRunCombatant(victim)) return;
    if (this._deathLedger && !this._deathLedger.claim(victim)) return;

    const now = simTimeOf(st);
    const contact = Number.isFinite(payload.simTime) ? payload.simTime : now;
    const killerId = payload.killerId;
    const playerKill = isPlayerCreditedKill(st, payload, victim);
    const killer = killerId != null && st.entities && typeof st.entities.get === 'function'
      ? st.entities.get(killerId)
      : null;
    const friendlyFire = !playerKill && isRunCombatant(killer);
    const cause = styleCauseFromKill(payload);
    const surface = payload.presentation && payload.presentation.surface || null;
    // The emitter's own end label (combat.killEndLabelFor — 'wasted' for a DoT end) speaks the
    // WORD; the style family stays on the canonical cause, so attrition never pays physics rate.
    const killLabel = payload.cause === 'wasted' ? 'wasted' : null;
    // The pilot's Rope or telekinesis put the mass there: the room's slung word, not the wall's.
    const thrown = playerKill && playerThrowKind(payload, st.playerId) !== null;
    const ball = playerKill ? haulKillTag(payload) : null;
    // The live room's own vocabulary follows the Circuit's arena at kill time.
    const word = swarmKillCauseWord({ cause, surface, friendlyFire, arenaId: run.arenaId, killLabel, thrown, ball });
    const threat = victim.data && victim.data.stuntThreat;

    if (playerKill) {
      // A ship that was let go belongs to no round, and one that pays nothing shows no price.
      if (!victim.data.letGo) {
        this._waveKills += 1;
        this._lastKillAt = now;
      }
      const pays = isPayingRunCombatant(victim);
      const popup = {
        pos: payload.pos || victim.pos || null,
        word,
        cause,
        ...(ball ? { ball } : null),
        friendlyFire: false,
        score: Math.max(0, Math.round(pays && threat && threat.baseScore || 0)),
        credits: Math.max(0, Math.round(pays && threat && threat.credits || 0)),
        wave: run.wave,
        atS: contact + IMPACT_CHAIN.scorePopS,
      };
      this._emit('swarm:killPopup', popup);
      this._noteImpactKill(payload, popup, now, contact);
      this._onPlayerKill(victim);
    } else if (friendlyFire) {
      // Crossfire remains an arena report and earns no score popup.
      this._emit('swarm:killPopup', {
        pos: payload.pos || victim.pos || null, word, cause, friendlyFire: true, score: 0,
        credits: 0, wave: run.wave,
      });
    }

    // A champion may die before any 15-tick sweep collected it — and a LIVE straggler may
    // have landed since the last sweep. One fresh sweep at champion-death time makes the
    // down decision (and the census) against the whole wing, not the bodies the collector
    // happened to have seen (REVIEW-FIX05-BATCH finding 2).
    if (victim && victim.data && victim.data.boss?.kind === 'swarm'
      && victim.data.boss.wave === run.wave && !this._bossDownSent) {
      this._collectChampions(st, run.wave);
    }
    if (this._boss.has(victim)) this._markBossDead(st, run.wave);
  },

  /** Lagrange's star has paid for what the pilot threw in. */
  _onStarFed({ x, z, count, slung, score, credits }) {
    const now = simTimeOf(this.state);
    this._emit('swarm:killPopup', {
      pos: { x, z }, word: count > 1 ? 'FED IT THE LOT' : slung ? 'SLUNG IT IN' : 'FED THE STAR', cause: 'environment',
      friendlyFire: false, score, credits, wave: this.state.run.wave, atS: now + IMPACT_CHAIN.scorePopS,
    });
  },

  _onAdventureKill(payload) {
    const now = simTimeOf(this.state);
    const contact = Number.isFinite(payload.simTime) ? payload.simTime : now;
    const cause = styleCauseFromKill(payload);
    const popup = {
      pos: payload.pos,
      cause,
      word: swarmKillCauseWord({
        cause, surface: payload.presentation?.surface,
        thrown: playerThrowKind(payload, this.state.playerId) !== null,
      }),
      score: 0,
      credits: Math.max(0, Math.round(Number(payload.bountyCr) || 0)),
      atS: contact + IMPACT_CHAIN.scorePopS,
    };
    if (popup.credits > 0) this._emit('swarm:killPopup', popup);
    if (payload.type === 'ship') this._noteImpactKill(payload, popup, now, contact);
  },

  _noteImpactKill(payload, popup, now, contact) {
    const tick = this.state.tick;
    const pos = payload.presentation?.position || popup.pos;
    this._lastImpactKill = { tick, pos, word: popup.word, cause: popup.cause, ball: popup.ball, contact };
    this._recordKillWindow(popup, now, 1, payload.id, contact);
    const crush = this._crushPending.get(payload.id);
    // A held bite qualifies only when this kill is the machine's own (combat stamps
    // cause 'crusher' on a crusher_jaws lethal): a gun finisher on the next tick
    // keeps its own word, never a stale PRESSED.
    if (crush && tick - crush.tick <= 1 && payload.cause === 'crusher') {
      this._queueMachineKillWord(payload.id, crush.toyId, pos, contact, payload.cause);
    }
    this._crushPending.delete(payload.id);
  },

  _onHeroBeat(beat) {
    if (!impactFeedbackLive(this.state) || !beat || !HERO_WORDS[beat.cause]) return;
    const kill = this._lastImpactKill;
    // The collision producer emits hero:beat just after the kill, at its contact point.
    const collision = beat.cause === HERO_BEAT_CAUSES.THROW_KILL_HEAVY
      || beat.cause === HERO_BEAT_CAUSES.PLOUGH_KILL;
    const match = collision && kill?.tick === this.state.tick
      && kill.pos?.x === beat.pos?.x && kill.pos?.z === beat.pos?.z;
    this._queueKillWord({
      pos: beat.pos, word: match ? kill.word : HERO_WORDS[beat.cause],
      cause: match ? kill.cause : beat.cause, kind: 'hero', deed: beat.cause,
      ...(match && kill.ball ? { ball: kill.ball } : null),
    }, match ? kill.contact : simTimeOf(this.state));
  },

  /** F in the best band says nothing yet. What it let go is followed until it lands, or is let go again. */
  _onReleaseRated(p) {
    if (!p || p.deliberate !== true || p.roundCut === true || !impactFeedbackLive(this.state)) return;
    this._razor = p.classification === 'razor' && p.targetId != null
      ? { id: p.targetId, generation: p.targetGeneration ?? null, until: simTimeOf(this.state) + RAZOR_FLIGHT_S }
      : null;
  },

  /** It lands on the first enemy it breaks or slams into while it is off the Rope. */
  _onBodyStruck(p) {
    const cut = this._razor;
    if (!cut || p?.otherId !== cut.id || p.targetHostile !== true || p.uncaused === true
      || !(p.targetKilled === true || p.damageApplied === true)
      || (cut.generation != null && p.otherGeneration != null && p.otherGeneration !== cut.generation)
      || this.state.player?.tether?.targetId === cut.id) return;
    const struck = this.state.entities?.get?.(p.targetId);
    if (struck?.pos) this._landRazor(struck.pos);
  },

  /** A word where it landed, over the kill's own. The first one ever is its stamp too, and the page shows one. */
  _landRazor({ x, z }) {
    const now = simTimeOf(this.state);
    const flew = this._razor.until >= now;
    this._razor = null;
    if (!flew) return;
    this._razorLandedAt = now;
    if (this._razorFirst) {
      this._stampFeat(this._razorFirst);
      this._razorFirst = null;
    }
    const kill = this._lastImpactKill?.tick === this.state.tick ? this._lastImpactKill : null;
    const deed = HERO_BEAT_CAUSES.RAZOR_RELEASE;
    this._queueKillWord({
      pos: { x, z }, word: 'THROW LANDED', cause: kill?.cause ?? deed, kind: 'hero', deed,
      ...(kill?.ball ? { ball: kill.ball } : null),
    }, now);
  },

  _onCrushed(payload) {
    const st = this.state;
    if (!liveSwarmRun(st) || payload?.entityId == null || payload.attackerId !== st.playerId) return;
    const tick = st.tick;
    const machineId = payload.machineId ?? payload.toyId ?? null;
    if (this._nameMachineKill(payload.entityId, machineId, payload.cause ?? null)) return;
    // A confirmed lethal bite qualifies for the word slot on its own — no multi-kill
    // window required, so a clean first press kill still reads PRESSED x2.5.
    if (payload.lethal === true) {
      const contact = Number.isFinite(payload.t) ? payload.t : simTimeOf(st);
      this._queueMachineKillWord(payload.entityId, machineId, payload.pos, contact, payload.cause ?? null);
      return;
    }
    // Only a kernel-held hit may still land lethal; a confirmed non-lethal bite is
    // spent here and can never crown a later kill (gun or machine) with its name.
    if (payload.deferred !== true) return;
    for (const [id, rec] of this._crushPending) {
      if (tick - rec.tick > 1) this._crushPending.delete(id);
    }
    this._crushPending.set(payload.entityId, { toyId: machineId, tick });
  },

  _nameMachineKill(entityId, machineId, cause = null) {
    const word = swarmMachineKillWord({ machineId, cause });
    const pending = this._pendingWord;
    if (!word || pending?.entityId !== entityId || pending.tick !== this.state.tick
      || pending.payload.kind !== 'multi') return false;
    Object.assign(pending.payload, { word, cause: 'machine', machineId });
    return true;
  },

  /** Queue a confirmed machine kill on the one word slot, renaming a pending multi if one is queued. */
  _queueMachineKillWord(entityId, machineId, pos, contact, cause = null) {
    if (this._nameMachineKill(entityId, machineId, cause)) return true;
    const word = swarmMachineKillWord({ machineId, cause });
    if (!word) return false;
    this._queueKillWord({
      pos, word, cause: 'machine', machineId, kind: 'multi',
    }, contact, entityId);
    return true;
  },

  _flushKillWord(tick) {
    const pending = this._pendingWord;
    if (!pending || pending.tick === tick) return;
    this._pendingWord = null;
    this._emit('swarm:word', pending.payload);
  },

  _queueKillWord(payload, now, entityId = null) {
    const tick = this.state.tick;
    this._flushKillWord(tick);
    const { pos } = payload;
    if (!Number.isFinite(pos?.x) || !Number.isFinite(pos?.z)) return;
    if (this._pendingWord?.payload.kind === 'hero' && payload.deed !== HERO_BEAT_CAUSES.RAZOR_RELEASE) return;
    this._pendingWord = {
      tick, entityId,
      payload: { ...payload, pos: { x: pos.x, z: pos.z }, atS: now + IMPACT_CHAIN.wordS },
    };
  },

  _recordKillWindow(popup, now, count, entityId = null, contact = now) {
    const { cause, pos, ball } = popup;
    for (let i = 0; i < count; i++) this._recent.push({ t: now, cause });
    while (this._recent.length && now - this._recent[0].t > SWARM_MULTI_WINDOW_S + 1e-9) this._recent.shift();
    const kills = this._recent.length;
    if (kills < 3) return;
    const word = swarmPileUp(this._recent.map((k) => k.cause))
      ? `Pile-up ${kills}` : swarmMultiKillWord(kills);
    this._queueKillWord({
      pos, word, cause, kind: 'multi', count: kills, ...(ball ? { ball } : null),
    }, contact, entityId);
  },

  /** What each ship has done to the pilot this round. */
  _newGrudges() {
    this._grudges = new Map();      // attacker id -> { generation, hull, shield }
    this._avenged = false;          // one PAID THEM BACK a round
  },

  _onPlayerKill(victim) {
    // PAID THEM BACK: it cut into your hull this round, and it is a heavy, a boss or the ship that broke your shield.
    const grudge = this._grudges.get(victim.id);
    if (!this._avenged && grudge?.hull && grudge.generation === occupantGenerationOf(victim)
      && (grudge.shield || victim.data?.boss != null || hullClassForMass(victim.mass) === 'heavy')) {
      this._avenged = true;
      this._emit('swarm:announce', { kind: 'revenge', text: 'PAID THEM BACK', count: 1 });
    }
    // KILL AT LOW HULL: a kill landed while your hull was under a tenth.
    const player = this.state.entities && typeof this.state.entities.get === 'function'
      ? this.state.entities.get(this.state.playerId)
      : null;
    if (player && hullFracOf(player) < SWARM_CLOSE_CALL_HULL) {
      this._emit('swarm:announce', { kind: 'closecall', text: 'KILL AT LOW HULL', count: 1 });
    }
  },

  _onDamage(payload) {
    if (!payload || payload.isPlayer !== true) return;
    const hull = Number(payload.hullDamage) > 0;
    const attacker = hull || payload.brokeShield === true
      ? this.state.entities?.get?.(payload.attackerId) : null;
    if (attacker) {
      const generation = occupantGenerationOf(attacker);
      let grudge = this._grudges.get(attacker.id);
      if (grudge?.generation !== generation) this._grudges.set(attacker.id, grudge = { generation, hull: false, shield: false });
      grudge.hull ||= hull;
      grudge.shield ||= payload.brokeShield === true;
    }
    if (hull) this._hullLost = true;
  },

  /**
   * SWARM-07 B1 — a batched brood-kill receipt: one receipt per cause per tick from the Brood
   * engine. One popup per receipt (the presenter's pool is sized for 30+ bodies a minute, not
   * one per mite), the batch counted into the same multi-kill window as ship kills, so a
   * 40-body wipe reads SWARM WIPE / Pile-up N exactly as the room-kill grammar promises.
   */
  _onBroodKills(payload) {
    const st = this.state;
    const run = liveSwarmRun(st);
    if (!run || !payload) return;
    const count = Math.max(0, Math.trunc(Number(payload.count) || 0));
    if (count <= 0) return;
    const now = simTimeOf(st);
    const cause = typeof payload.cause === 'string' && payload.cause ? payload.cause : 'direct';
    // Row 481 — a Brood wipe is still the room speaking: the live arena names the end.
    const word = swarmKillCauseWord({ cause, arenaId: run.arenaId });
    this._waveKills += count;
    this._lastKillAt = now;
    const popup = {
      pos: payload.pos || null,
      word,
      cause,
      friendlyFire: false,
      score: run.telemetry?.saucerFlight ? 0 : Math.max(0, Math.round(Number(payload.score) || 0)),
      credits: run.telemetry?.saucerFlight ? 0 : Math.max(0, Math.round(Number(payload.credits) || 0)),
      wave: run.wave,
      count,
      atS: now + IMPACT_CHAIN.scorePopS,
    };
    this._emit('swarm:killPopup', popup);
    // A Brood receipt joins as its bodies, with a cap on the entries from one wipe.
    this._recordKillWindow(popup, now, Math.min(count, SWARM_BROOD_WINDOW_CAP));
  },

  _onWavePlanned(payload) {
    if (this.state.run?.telemetry?.saucerFlight) return;
    const run = liveSwarmRun(this.state);
    if (!run || !payload || !Number.isInteger(payload.wave)) return;
    if (payload.runToken != null && payload.runToken !== run.retireToken) return;
    const wave = payload.wave;
    // C01-04 — the plan's own newcomer is the honest card: the cast's first appearance on a
    // course round, the roster clock's on the open ladder, the heavies rewrite under the
    // mutator. Falling back to the clock only covers a plan-less emit.
    const planned = payload.plan && payload.plan.swarm && typeof payload.plan.swarm === 'object'
      ? payload.plan.swarm : null;
    const newcomer = planned ? planned.newcomer : swarmNewcomerFor(wave);
    // SWARM-07 B1 — a Brood family debut rides the same slam card when the ship roster is quiet.
    const broodNewcomer = swarmBroodNewcomerFor(wave);
    // B6 — a brood STRAIN debut rides that same card when no silhouette arrives at all:
    // the mark is the wave's new thing to learn, and the counter is its one lesson.
    const strainDebut = broodNewcomer ? null : swarmBroodStrainDebutFor(wave);
    const boss = typeof planned?.boss === 'boolean'
      ? planned.boss && { label: planned.bossLabel, line: planned.bossLine }
      : swarmBossFor(wave, run.arenaId);
    const bossCard = boss?.label ? { name: boss.label, line: boss.line } : null;
    const newcomerCard = newcomer ? {
      enemyId: newcomer.enemyId,
      name: newcomer.name,
      counter: SWARM_NEWCOMER_COUNTERS[newcomer.enemyId] || null,
    } : (broodNewcomer ? {
      enemyId: broodNewcomer.id,
      name: broodNewcomer.name,
      counter: broodNewcomer.counter,
      brood: true,
    } : (strainDebut ? {
      enemyId: strainDebut.id,
      name: strainDebut.name,
      counter: strainDebut.counter,
      brood: true,
    } : null));
    const zone = swarmZoneFor(wave);
    const slam = { wave, boss: bossCard, newcomer: newcomerCard };
    if (wave > 1 && !bossCard) {
      const course = swarmOpeningCourse(run, payload, this.state.settings);
      if (course?.twist) slam.tactic = course.twist;
    }
    if (wave === zone.startWave) {
      const record = loadCrucibleMeta().ladder?.arenas?.[run.arenaId]?.zones?.[zone.index];
      slam.zone = { index: zone.index, name: zone.name, startWave: zone.startWave, starsEarned: record?.stars || 0 };
    }
    this._emit('swarm:roundSlam', slam);
    if (bossCard) {
      this._bossId = planned?.bossId ?? swarmBossFor(wave, run.arenaId)?.id ?? null;
      this._emit('swarm:bossIntro', { name: bossCard.name, wave, bossId: this._bossId,
        line: bossBilling(bossCard.name, bossCard.line, this._bossId, run, wave) });
      this._bossWave = wave;
      this._bossName = bossCard.name;
      this._boss.clear();
      this._bossAlive = 0;
      this._bossFrac = -1;
      this._bossHpAlive = -1;
      this._bossHpTotal = -1;
      this._bossDownSent = false;
      this._bossScanIn = 0;
    }
    // A new round retires the last clear card (the HUD does the same), so its unplayed ticks
    // and resolve go with it. Then one arrival, one set of cues — the boss round fires
    // roundSlam and bossIntro together.
    this._cueQueue = this._cueQueue.filter((c) => c.payload.id !== SWARM_MOMENT_CUES.tallyTick
      && c.payload.id !== SWARM_MOMENT_CUES.clearResolve);
    this._slamCues(!!bossCard, !!slam.zone);
  },

  _onWaveStarted() {
    this._waveKills = 0;
    this._hullLost = false;
    this._newGrudges();
    this._waveStartAt = simTimeOf(this.state);
  },

  _onWaveCleared(payload) {
    const run = liveSwarmRun(this.state);
    if (!run) return;
    const now = simTimeOf(this.state);
    const wave = Number.isInteger(payload && payload.wave) ? payload.wave : run.wave;
    // LAST ONE names the round's final kill — carried into the tally line itself, not a
    // second stencil: the tally owns the top centre for longer than an announcer call
    // lives, so a separate cue emitted this tick was never seen.
    const lastOne = now - this._lastKillAt <= SWARM_LAST_ONE_WINDOW_S && this._waveKills > 0;
    const tally = swarmRoundTally({
      flawless: !this._hullLost,
      durationS: Math.max(0, now - this._waveStartAt),
      kills: this._waveKills,
      bestChain: this._bestChain,
    });
    this._emit('swarm:roundClear', { wave, tally, lastOne });
    this._tallyCues(tally.length);
  },

  _onCapitalBoss(payload) {
    const run = liveSwarmRun(this.state);
    if (!run || !payload || payload.bossId == null) return;
    const body = this.state.entities && typeof this.state.entities.get === 'function'
      ? this.state.entities.get(payload.bossId)
      : null;
    if (body) this._addBossBody(body);
    // The intro card fired at plan time from the rotation row; the capital's own card
    // names the same fight for listeners that only watch the encounter id.
    const card = capitalBossCard(payload.encounterId);
    if (card && this._bossName == null) {
      this._bossWave = run.wave;
      this._bossName = card.name;
      this._bossDownSent = false;
      this._bossId = swarmBossFor(run.wave, run.arenaId)?.id ?? null;
      this._emit('swarm:bossIntro', { name: card.name, wave: run.wave, bossId: this._bossId,
        line: bossBilling(card.name, card.line, this._bossId, run, run.wave) });
      // A capital that arrives without a planned boss card is still a boss arriving.
      this._slamCues(true);
    }
  },

  /**
   * Cryo Drift's portable weather: the room's cue receipt names the role and the transition;
   * the announcer speaks the short public word. A cue the room did not author stays silent.
   */
  _onCryoWeather(payload) {
    const st = this.state;
    const run = liveSwarmRun(st);
    if (!run || !payload || run.arenaId !== 'cryo_drift') return;
    if (payload.cue === 'thermal_shock') {
      // The admitted reaction owns both its body-local burst and positioned sound.
      this._emit('presentation:vfxCue', { id: 'cryo.thermal_shock', kind: STRUCTURAL_FX_CUE_KIND,
        family: 'reaction', targetId: payload.entityId, position: payload.position,
        radius: payload.radius, direction: payload.direction });
      return;
    }
    const words = SWARM_CRYO_CUES[payload.role];
    const text = words && words[payload.cue];
    if (text) this._emit('swarm:announce', { kind: 'cryo', text, count: 1 });
  },

  /**
   * fh2-feel-verbs-mastery-marks — forward the store's once-ever `feat:earned` for the six
   * stamped firsts. Unknown ids and the silent two (`chain_25`, `clean_round`) stamp nothing.
   * The store emits once ever per profile; this layer also stamps once per run, so a repeated
   * receipt in one run cannot re-stamp (a fresh run re-arms only what the store re-earns,
   * which after the first earning is nothing). Hero-beat feats request NO sound and no stop —
   * the hero beat already played its own; the other three play the one quiet stamp cue. No
   * world stop anywhere on this path. The razor release's first waits for one that lands.
   */
  _onMasteryFeat(payload) {
    if (!payload || typeof payload.id !== 'string') return;
    const stamp = SWARM_MASTERY_STAMPS[payload.id];
    if (!stamp) return;
    if (!this._masteryStampsSeen) this._masteryStampsSeen = new Set();
    if (this._masteryStampsSeen.has(payload.id)) return;
    this._masteryStampsSeen.add(payload.id);
    if (payload.id === 'razor_release' && simTimeOf(this.state) - this._razorLandedAt > RAZOR_FIRST_LATE_S) {
      this._razorFirst = payload;
      return;
    }
    this._stampFeat(payload);
  },

  _stampFeat(payload) {
    const stamp = SWARM_MASTERY_STAMPS[payload.id];
    this._emit('swarm:masteryStamp', {
      id: payload.id,
      text: stamp.text,
      wave: Number.isFinite(payload.wave) ? payload.wave : null,
      hero: stamp.hero,
    });
    if (!stamp.hero) this._emit('audio:cue', { ...SWARM_MASTERY_STAMP_CUE });
  },

  /**
   * fh2-feel-verbs-rank-up-moment — a power card was taken (`run:primitiveRanked { id, rank,
   * total }` from runSession: one receipt per ranking). The ship flares in the card family's
   * colour (the render owner takes `swarm:rankUp` and notes the 250 ms hull flare) and the
   * impact word path stencils the card's name at the ship. The pick already has its sound
   * (`pick:rank`, swarm-curve-07) — no second voice, no world stop, no time effect: the break
   * is not a fight. A receipt with no id names nothing and flares nothing.
   */
  _onPrimitiveRanked(payload) {
    if (!payload || typeof payload.id !== 'string' || !payload.id) return;
    const st = this.state;
    if (!st) return;
    const rank = Number.isFinite(payload.rank) && payload.rank > 0 ? Math.trunc(payload.rank) : 1;
    const meta = SWARM_RANK_META[payload.id];
    const family = meta && meta.family ? meta.family : 'gun';
    const entityId = st.playerId != null ? st.playerId : null;
    this._emit('swarm:rankUp', { entityId, id: payload.id, rank, family });
    const player = entityId != null && st.entities && typeof st.entities.get === 'function'
      ? st.entities.get(entityId)
      : null;
    const pos = player && player.pos;
    if (!pos || !Number.isFinite(pos.x) || !Number.isFinite(pos.z)) return;
    this._emit('swarm:word', {
      pos: { x: pos.x, z: pos.z },
      word: swarmRankUpWord(payload.id, rank),
      kind: 'rank',
      cause: 'rank',
      atS: simTimeOf(st) + IMPACT_CHAIN.wordS,
    });
  },

  /**
   * A pair of cards did what only the pair does (`run:comboSeen { id, name, x, z }`): its name goes
   * up where it happened, on the same swarm:word surface as a rank-up word.
   */
  _onComboSeen(payload) {
    if (!payload || typeof payload.id !== 'string' || !payload.id
      || typeof payload.name !== 'string' || !payload.name.trim()) return;
    const st = this.state;
    if (!st) return;
    const player = st.playerId != null && st.entities && typeof st.entities.get === 'function'
      ? st.entities.get(st.playerId)
      : null;
    const pos = Number.isFinite(payload.x) && Number.isFinite(payload.z) ? payload : player && player.pos;
    if (!pos || !Number.isFinite(pos.x) || !Number.isFinite(pos.z)) return;
    this._emit('swarm:word', {
      pos: { x: pos.x, z: pos.z },
      word: payload.name.trim().toUpperCase(),
      kind: 'combo',
      cause: 'combo',
      atS: simTimeOf(st) + IMPACT_CHAIN.wordS,
    });
  },

  _onChain(payload) {
    if (!payload) return;
    const chain = Number.isFinite(payload.chain) ? payload.chain : 0;
    this._lastChain = chain;
    if (chain > this._bestChain) this._bestChain = chain;
    const crossed = swarmChainTierCrossed(chain, this._maxTierAt);
    if (crossed) {
      this._maxTierAt = crossed.at;
      this._emit('swarm:chainTier', { name: crossed.name, at: crossed.at, chain });
      // The cue climbs with the mark: the tier index sets both the pitch step and the weight.
      const tierIndex = Math.max(0, SWARM_CHAIN_TIERS.findIndex((t) => t.at === crossed.at));
      this._emit('audio:cue', {
        id: SWARM_MOMENT_CUES.chainTier,
        gain: Math.min(0.9, 0.5 + 0.08 * tierIndex),
        rate: swarmClimbRate(tierIndex),
      });
    }
    this._callChainStar(chain);
  },

  /**
   * inf-chain-star — the star the Crucible screen asked for lands in the moment it is earned.
   * Before a ladder run the screen names each zone's open ask ("a chain of 12"), and the settle
   * pays the zone's chain star when the zone's chain peak reached swarmZoneChainTarget — but the
   * instant the live chain crossed that line, nothing on the glass said so: the star you were
   * told to chase was only revealed on the results plate. Now the announcer calls it once per
   * zone per run ("Chain 12 — star"), on a ladder run only (a Daily, a typed Custom seed, a
   * mutator run or practice pays no stars, so it never claims one). The settle stays the only
   * writer of stars; this reads the same law at the moment it is met.
   */
  _callChainStar(chain) {
    const run = liveSwarmRun(this.state);
    if (!run || run.practice === true) return;
    const mutators = Array.isArray(run.arenaMutators) ? run.arenaMutators : [];
    if (!isSwarmLadderRun({ ruleset: run.ruleset, arenaId: run.arenaId, seed: run.seed, mutators })) return;
    const zone = swarmZoneIndexFor(run.wave);
    if (this._chainStarZones.has(zone)) return;
    const target = swarmZoneChainTarget(zone);
    if (!(chain >= target)) return;
    this._chainStarZones.add(zone);
    this._emit('swarm:announce', { kind: 'chainstar', text: `Chain ${target} — star`, count: chain });
    this._emit('audio:cue', {
      id: SWARM_MOMENT_CUES.chainTier,
      gain: 0.85,
      rate: swarmClimbRate(Math.min(SWARM_CLIMB_RATES.length - 1, 2 + zone)),
    });
  },

  _onChainBroken(payload) {
    const ended = payload && Number.isFinite(payload.chain) ? payload.chain : 0;
    this._lastChain = 0;
    if (ended < 3) return; // a two-kill flicker was never a chain worth mourning
    this._emit('swarm:chainShatter', { chain: ended, best: (payload && payload.best) ?? this._bestChain });
    // The longer the chain, the louder the loss — a short chain cracks, a long one breaks.
    this._emit('audio:cue', {
      id: SWARM_MOMENT_CUES.chainShatter,
      gain: Math.min(0.9, 0.4 + 0.01 * ended),
    });
    this._maxTierAt = 0;
  },

  /**
   * inf-overdrive-voice — the chain's score cap is where the reward changes kind: the bonus
   * stops climbing and the guns start cycling at the overdrive rate for as long as the chain
   * holds. Opening it gets the
   * announcer's word (the run plate carries the gun rate), the climb's top chime (the
   * octave no tier mark uses, so it never reads as another rung) and the chain's own dip. The
   * break has its own crack and the run plate drops the mark, so losing it needs no second word.
   */
  _onOverdrive(payload) {
    if (!payload) return;
    const run = liveSwarmRun(this.state);
    if (payload.active === true) {
      if (!run || this._overdriveLive) return;
      this._overdriveLive = true;
      const chain = Number.isFinite(payload.chain) ? payload.chain : this._lastChain;
      this._emit('swarm:announce', {
        kind: 'overdrive',
        text: 'OVERDRIVE',
        count: chain,
      });
      this._emit('audio:cue', {
        id: SWARM_MOMENT_CUES.chainTier,
        gain: 0.9,
        rate: swarmClimbRate(SWARM_CLIMB_RATES.length - 1),
      });
      return;
    }
    if (payload.active === false) this._overdriveLive = false;
  },

  // --- the sound of the moments --------------------------------------------------------

  /**
   * The round slam: a low impact, then the stinger a beat behind it. A boss round is the heavy
   * version — the thud drops lower and louder, the stinger deeper, and only the boss stinger
   * ducks the music (plain rounds arrive back to back and must not pump the bed).
   */
  _slamCues(heavy, zoneStart = false) {
    const now = simTimeOf(this.state);
    if (now - this._slamCueAt < SWARM_SLAM_CUE_WINDOW_S) return;
    this._slamCueAt = now;
    if (heavy) {
      this._emit('audio:cue', { id: SWARM_MOMENT_CUES.slamThud, gain: zoneStart ? 1.02 : 0.85, rate: 0.72 });
      this._cueLater(SWARM_SLAM_STINGER_DELAY_S, {
        id: SWARM_MOMENT_CUES.bossIntro, gain: 0.85, rate: 0.5, duck: true, importance: 0.9,
      });
    } else {
      this._emit('audio:cue', { id: SWARM_MOMENT_CUES.slamThud, gain: zoneStart ? 0.6 : 0.5, rate: 1 });
      this._cueLater(SWARM_SLAM_STINGER_DELAY_S, {
        id: SWARM_MOMENT_CUES.slamStinger, gain: 0.45, rate: 1,
      });
    }
  },

  /**
   * The clear tally: one tick per row on the HUD's own stagger, each a step higher up the
   * pentatonic, then the resolve chord one beat after the last row. Row 0 sounds now; the rest
   * wait on the sim clock (see SWARM_TALLY_STAGGER_S).
   */
  _tallyCues(rows) {
    const count = Math.max(0, Math.trunc(Number(rows) || 0));
    for (let i = 0; i < count; i++) {
      const payload = { id: SWARM_MOMENT_CUES.tallyTick, gain: 0.5, rate: swarmClimbRate(i) };
      if (i === 0) this._emit('audio:cue', payload);
      else this._cueLater(i * SWARM_TALLY_STAGGER_S, payload);
    }
    const resolve = { id: SWARM_MOMENT_CUES.clearResolve, gain: 0.55, rate: 1 };
    if (count === 0) this._emit('audio:cue', resolve);
    else this._cueLater(count * SWARM_TALLY_STAGGER_S, resolve);
  },

  _cueLater(delayS, payload) {
    this._cueQueue.push({ at: simTimeOf(this.state) + Math.max(0, Number(delayS) || 0), payload });
  },

  /** Emit every queued cue whose sim time has come, in the order it was queued. */
  _drainCues(now) {
    const queue = this._cueQueue;
    let keep = 0;
    const due = [];
    for (let i = 0; i < queue.length; i++) {
      // A small epsilon: the stagger is a multiple of 0.16 and sim time accumulates float error.
      if (queue[i].at <= now + 1e-9) due.push(queue[i]);
      else queue[keep++] = queue[i];
    }
    queue.length = keep;
    for (const cue of due) this._emit('audio:cue', cue.payload);
  },

  // --- the boss bar ----------------------------------------------------------------

  _addBossBody(entity) {
    if (!entity || this._boss.has(entity)) return;
    // The bar's maximum is fixed when the boss arrives: remember each member's full hull
    // once, so a dead member keeps its share of the denominator while counting 0 health.
    const hullMax = Number.isFinite(entity.hullMax) ? entity.hullMax
      : (entity.data && Number.isFinite(entity.data.hullMax) ? entity.data.hullMax : 0);
    this._boss.set(entity, { dead: entity.alive === false, hullMax: Math.max(0, hullMax) });
    if (entity.alive !== false) this._bossAlive += 1;
  },

  _collectChampions(state, wave) {
    const entities = state?.entities;
    if (!entities || typeof entities.values !== 'function') return;
    // Read the raw hull lane, including unswept casualties. The bar's own
    // roster retains each member's contribution after the body leaves play.
    const index = state.entityIndex;
    const rows = entityIndexFresh(state) && index._indexedIds.size === entities.size
      && Array.isArray(index.shipLike) ? index.shipLike : entities.values();
    for (const e of rows) {
      if (!e || (typeof entities.get === 'function' && entities.get(e.id) !== e)) continue;
      const data = e.data;
      if (data && data.boss?.kind === 'swarm' && data.boss.wave === wave) this._addBossBody(e);
    }
  },

  _markBossDead(state, wave) {
    this._publishBossHp(state, wave);
  },

  _publishBossHp(state, wave) {
    let hull = 0;
    let hullMax = 0;
    let alive = 0;
    for (const [entity, row] of this._boss) {
      if (entity.alive === false) row.dead = true;
      // Every member's full hull stays in the fixed maximum for the whole fight; a dead
      // member counts 0 toward the current total, so the bar only ever goes down.
      hullMax += row.hullMax;
      if (row.dead) continue;
      alive += 1;
      hull += Math.max(0, Number(entity.hull) || 0);
    }
    this._bossAlive = alive;
    let frac = hullMax > 0 ? Math.max(0, Math.min(1, hull / hullMax)) : (this._boss.size ? 0 : -1);
    // The run-over reads the same boss record as the live plate: a boss whose score ends the
    // fight on parts reports its parts here too, so the two never disagree.
    if (alive > 0) {
      for (const [entity, row] of this._boss) {
        if (row.dead) continue;
        const record = capitalBossRecordFor(state, entity.id);
        if (record && record.winMeter === 'parts') frac = capitalBossMeterFraction(record);
      }
    }
    const total = this._boss.size;
    // The bar's truth is the whole signature: pooled hull AND the census. A body joining
    // or falling at an unchanged fraction still moves the card's N/M read.
    if (frac >= 0 && (Math.abs(frac - this._bossFrac) >= 0.01
      || alive !== this._bossHpAlive || total !== this._bossHpTotal)) {
      this._bossFrac = frac;
      this._bossHpAlive = alive;
      this._bossHpTotal = total;
      this._emit('swarm:bossHp', {
        frac, alive, total, name: this._bossName || 'CHAMPION', wave,
      });
    }
    // The down verdict rides the census, not the kill path alone: a wing emptied by any
    // route — a kill the collector never saw, a body the wave reaped without a kill
    // receipt — still says BOSS DOWN exactly once, here where the sweep itself answers.
    if (alive === 0 && this._boss.size > 0 && !this._bossDownSent) {
      this._bossDownSent = true;
      const name = this._bossName || 'CHAMPION';
      this._emit('swarm:bossDown', { name, wave, bossId: this._bossId ?? swarmBossFor(wave, state.run.arenaId)?.id ?? null });
      this._emit('swarm:announce', { kind: 'bossdown', text: 'BOSS DOWN', count: 1 });
      // No audio:cue here: feelVerbCues owns the fall's one voice (swarm:bossDown ->
      // sfx_boss_down with its 600 ms duck), so the horn speaks exactly once.
    }
  },

  _emit(event, payload) {
    if (this.bus && typeof this.bus.emit === 'function') this.bus.emit(event, payload);
  },
};

export default swarmJuice;
