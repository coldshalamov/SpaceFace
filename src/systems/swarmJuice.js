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
//   swarm:killPopup    { pos, word, cause, friendlyFire, score, credits, wave, atS }
//   swarm:word         { pos, word, mult, kind, atS } — one multi, hero or machine per impact tick
//   swarm:announce     { kind, text, count } — COLLATERAL, REVENGE, CLOSE CALL
//   swarm:roundSlam    { wave, boss, newcomer } — "ROUND N" with the boss card + debut card
//   swarm:roundClear   { wave, tally, lastOne } — count-up rows (FLAWLESS / SPEED / KILLS /
//                      CHAIN) plus the final-kill LAST ONE cue, carried on the tally line
//   swarm:bossIntro    { name, line, wave } — the versus card
//   swarm:bossHp       { frac, alive, total, name } — the boss bar
//   swarm:bossDown     { name, wave } — champion defeat confirmation
//   swarm:chainTier    { name, at, chain } — IGNITION/FLARE/NOVA/SUPERNOVA/SINGULARITY
//   swarm:chainShatter { chain, best } — a broken chain is loud, never silent
//   swarm:masteryStamp { id, text, wave, hero } — fh2-feel-verbs-mastery-marks: the once-ever
//                      `feat:earned` receipt (achievements store) forwarded for the six verb
//                      firsts only; chain_25/clean_round earn silently here
//   swarm:lineTechniqueNear { id, name, text, wave } — fh2-u-line-techniques: a near-miss on a
//                      named Line technique (Sling, Pendulum dodge, Reel-shot, Hammer, Whip);
//                      the HUD's one-line card, at most once per run and never once learned
//   swarm:masteryStamp { technique:true, techniqueId } — the same stamp surface, fired when a
//                      technique is actually done (once per run here; the HUD marks it learned
//                      ever and the card never shows again)
//   swarm:rankUp       { entityId, id, rank, family } — fh2-feel-verbs-rank-up-moment: a power
//                      card was taken; the render owner flares the hull in the family's colour
//                      (250 ms, hullHitFlash) and the word path below stencils the card's name
//   swarm:word         { pos, word, kind: 'rank', cause: 'rank', atS } — the rank-up word at
//                      the ship ("+1 SHOT", "BOUNCE II"), drawn by the impact word path
//   swarm:announce     { kind: 'overdrive', text, count } — the chain's score cap opens its one
//                      overdrive window (guns cycle ×rate while the chain holds); the call names
//                      the gear change when it opens and when the break takes it away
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
import { playerThrowKind } from '../combat/killCausality.js';
import { createRewardDeathLedger, runOwnsReward } from '../combat/rewardEligibility.js';
import { liveSwarmRunUntilEnded as liveSwarmRun } from '../core/runState.js';
import { entityIndexFresh } from '../core/entityQuery.js';
import { styleCauseFromKill } from './survivalStyle.js';
import { SWARM_ROOM_KILL_PAY, swarmKillClass } from './survivalRewards.js';
import { capitalBossMeterFraction, capitalBossRecordFor } from './capitalBossRecord.js';
import { STRUCTURAL_FX_CUE_KIND } from '../presentation/cueArbitration.js';
import { WAVE_CLEARED_SEAM } from './survivalRun.js';
import { IMPACT_CHAIN } from '../data/killBeat.js';
import { HERO_BEAT_CAUSES, HERO_BEAT_EVENT } from './heroBeat.js';
import { SWARM_DARES } from '../data/swarmDares.js';
import { swarmBossFor, swarmNewcomerFor, SWARM_BOSS_ROTATION } from '../data/swarmMode.js';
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
  SWARM_RECOVERY_WORDS,
  SWARM_REVENGE_WINDOW_S,
  SWARM_SCRAPE_WORDS,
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
// (heroBeat -> hero:beat) is untouched.
const HERO_WORDS = Object.freeze({
  [HERO_BEAT_CAUSES.THROW_KILL_HEAVY]: 'HEAVY GOES DOWN',
  [HERO_BEAT_CAUSES.PLOUGH_KILL]: 'PLOUGH KILL',
  [HERO_BEAT_CAUSES.RAZOR_RELEASE]: 'RAZOR RELEASE',
  [HERO_BEAT_CAUSES.WING_BREAK]: 'FORMATION BROKEN',
});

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
  clearResolve: 'swarm.clearResolve', // the chord that closes the tally (sfx_round_clear)
  bossIntro: 'swarm.bossIntro',       // the champion horn: the boss round's one stinger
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
  clean_tow: Object.freeze({ text: 'CLEAN TOW', hero: false }),
  hopper_swing: Object.freeze({ text: 'HOPPER SWING', hero: false }),
  tug_won: Object.freeze({ text: 'TUG WON', hero: false }),
  first_rope: Object.freeze({ text: 'FIRST ROPE', hero: false }),
  first_throw: Object.freeze({ text: 'FIRST THROW', hero: false }),
  razor_release: Object.freeze({ text: 'FIRST RAZOR RELEASE', hero: true }),
  throw_kill_heavy: Object.freeze({ text: 'HEAVY GOES DOWN', hero: true }),
  plough_kill: Object.freeze({ text: 'PLOUGH KILL', hero: true }),
  tk_box_3: Object.freeze({ text: 'BIG BOX', hero: false }),
  // A kept dare lands at the round's clear, so its mark is never over the fight.
  ...Object.fromEntries(SWARM_DARES.map(({ id, mark }) => [`dare_${id}`,
    Object.freeze({ text: mark.toUpperCase(), hero: false })])),
});

/**
 * fh2-u-line-techniques — the five named Line techniques (CX-107 copy). `how` is the one-line
 * card's teaching clause; the card itself reads `<name> · <how>`. Detection rides the existing
 * receipts below and never writes physics: the rope never refuses, and no technique pays a bonus
 * here — a done technique only earns its name (the mastery stamp surface).
 *   sling           deliberate release at the swing's apex (rateRelease's releasedAtApex)
 *   pendulum_dodge  latched under a live ai:telegraph, then a real swing release, undamaged
 *   reel_shot       reeled in hard, released close-in as a swing
 *   hammer          a lighter body orbited a full turn, released fast
 *   whip            a still-latched mass strikes solid (tether:whipImpact, not slung)
 */
export const SWARM_LINE_TECHNIQUES = Object.freeze({
  sling: Object.freeze({ name: 'SLING', how: 'Release on the curve to keep the speed.' }),
  pendulum_dodge: Object.freeze({ name: 'PENDULUM DODGE', how: 'Swing through it.' }),
  reel_shot: Object.freeze({ name: 'REEL-SHOT', how: 'Reel in, let go late.' }),
  hammer: Object.freeze({ name: 'HAMMER', how: 'Spin it, then let go.' }),
  whip: Object.freeze({ name: 'WHIP', how: 'A slack Line bites.' }),
});
/** A latch this soon after an `ai:telegraph` tell counts as latched under it (the tell's own window). */
export const SWARM_LINE_TELEGRAPH_WINDOW_S = 3;
/** Hammer: a full turn read off per-tick samples (2π minus the first sample's blind arc). */
const LINE_HAMMER_FULL_TURN_RAD = Math.PI * 2 - 0.5;
const LINE_HAMMER_NEAR_RAD = Math.PI * 0.9;
/** Hammer: the released body's relative tangential speed — a spin at walking pace is a tow. */
const LINE_HAMMER_MIN_TANGENTIAL = 30;
/** Reel-shot: net reel-in (wu) and close-in release (fraction of the latch length) that count. */
const LINE_REEL_MIN_WU = 15;
const LINE_REEL_CLOSE_FRACTION = 0.55;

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
    this._unsubs.push(this.bus.on('combat:crushed', (p) => this._onCrushed(p)));
    this._unsubs.push(this.bus.on('combat:damage', (p) => this._onDamage(p)));
    // SWARM-07 B1 — the Brood tier's room wipes ride the same announcer/popups as ship kills.
    this._unsubs.push(this.bus.on('swarm:broodKills', (p) => this._onBroodKills(p)));
    this._unsubs.push(this.bus.on('run:wavePlanned', (p) => this._onWavePlanned(p)));
    this._unsubs.push(this.bus.on('run:waveStarted', () => this._onWaveStarted()));
    this._unsubs.push(this.bus.on(WAVE_CLEARED_SEAM, (p) => this._onWaveCleared(p)));
    this._unsubs.push(this.bus.on('capitalBoss:start', (p) => this._onCapitalBoss(p)));
    this._unsubs.push(this.bus.on('swarm:chain', (p) => this._onChain(p)));
    this._unsubs.push(this.bus.on('swarm:chainBroken', (p) => this._onChainBroken(p)));
    // inf-overdrive-voice — the chain owner opens its one overdrive window at the score cap and
    // closes it on the break; the receipt had no consumer, so the triple-rate guns arrived and
    // left in silence.
    this._unsubs.push(this.bus.on('swarm:overdrive', (p) => this._onOverdrive(p)));
    // inf-storm-discharge — the lattice firing is a room moment, so it speaks through the
    // one-voice announcer like every other named beat (the arena emits the receipt; the
    // juice layer decides whether it is worth a word).
    this._unsubs.push(this.bus.on('swarm:stormDischarge', (p) => this._onStormDischarge(p)));
    // PRI-11e — recoveries are named when they happen: the room's own shed hazards ride the
    // Brood counter receipt, the player's shield/hull recoveries ride the receipts their
    // owners already emit, and Cryo's portable weather rides the room's cue receipt. All of
    // them speak through the one-voice announcer, four words or fewer.
    this._unsubs.push(this.bus.on('swarm:broodCounter', (p) => this._onBroodCounter(p)));
    this._unsubs.push(this.bus.on('shieldRestored', (p) => this._onShieldRestored(p)));
    this._unsubs.push(this.bus.on('swarm:supplyCollected', (p) => this._onSupplyCollected(p)));
    this._unsubs.push(this.bus.on('service:completed', (p) => this._onServiceCompleted(p)));
    this._unsubs.push(this.bus.on('swarm:cryoWeather', (p) => this._onCryoWeather(p)));
    // fh2-feel-verbs-mastery-marks — the achievements store's once-ever receipt, forwarded to
    // the stamp surface. Ungated by ruleset on purpose: a first is a first in Swarm and in
    // Adventure alike, and the store already proved the deed once-ever.
    this._unsubs.push(this.bus.on('feat:earned', (p) => this._onMasteryFeat(p)));
    // fh2-feel-verbs-rank-up-moment — a taken power card flares the ship and stencils its name.
    this._unsubs.push(this.bus.on('run:primitiveRanked', (p) => this._onPrimitiveRanked(p)));
    // curve-32 — a named pair's first combination this run (runSession emits run:comboSeen
    // { id, name } once per combo per run); the word surface below stencils the pair name.
    this._unsubs.push(this.bus.on('run:comboSeen', (p) => this._onComboSeen(p)));
    // fh2-u-line-techniques — the five named techniques read the Line's own receipts:
    // latch/attach (mass ratio, rest length), reel (net drawn in), the telegraph tell, the
    // rated deliberate release, and the whip-impact payoff. Ungated by ruleset like the
    // mastery stamps: a technique is the same move in Swarm and in Adventure.
    this._unsubs.push(this.bus.on('tether:attached', (p) => this._onLineAttached(p)));
    this._unsubs.push(this.bus.on('tether:latched', (p) => this._onLineLatched(p)));
    this._unsubs.push(this.bus.on('tether:reel', (p) => this._onLineReel(p)));
    this._unsubs.push(this.bus.on('tether:releaseRated', (p) => this._onLineReleaseRated(p)));
    this._unsubs.push(this.bus.on('tether:broken', (p) => this._onLineBroken(p)));
    this._unsubs.push(this.bus.on('tether:broke', (p) => this._onLineBroken(p)));
    this._unsubs.push(this.bus.on('tether:whipImpact', (p) => this._onLineWhipImpact(p)));
    this._unsubs.push(this.bus.on('ai:telegraph', () => this._onLineTelegraph()));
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
    // The hammer's orbit is read tick-by-tick off the live pair (no bus receipt carries the
    // swept angle); sampled in both doors, and a no-op unless a player latch is being timed.
    this._sampleLineSwing(st);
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

  // --- receipts -----------------------------------------------------------------

  _reset() {
    if (!this._deathLedger) this._deathLedger = createRewardDeathLedger();
    else this._deathLedger.clear();
    this._recent = [];              // { t, cause } player-kill window for multi/pile-up
    this._pendingWord = null;      // let a hero receipt upgrade the word on the same step
    this._lastImpactKill = null;
    this._lastHitterId = null;      // last body to damage the player
    this._lastHitterAt = -Infinity;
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
    this._bossScanIn = 0;
    this._bossFrac = -1;
    this._bossHpAlive = -1;         // last published census — a count change is an emit
    this._bossHpTotal = -1;
    this._bossDownSent = false;
    this._cueQueue = [];            // { at, payload } sound cues due on the sim clock
    this._slamCueAt = -Infinity;    // last round-slam cue set, so one arrival is one moment
    this._recoveryCalls = new Set(); // `${wave}:${text}` — each recovery named once per round
    this._crushPending = new Map();  // entityId -> { toyId, tick } for a kernel-held (deferred) bite only
    this._masteryStampsSeen = new Set(); // feat ids already stamped this run (store dedupes once-ever)
    this._comboWordsSeen = new Set(); // combo ids already stencilled this run (runSession dedupes too)
    this._lineLatch = null; // fh2-u-line-techniques: the latch being timed (see _onLineAttached)
    this._lineNearSeen = new Set(); // technique ids already carded this run
    this._lineStampsSeen = new Set(); // technique ids already stamped this run
    this._lastTelegraphAt = -Infinity; // sim time of the last ai:telegraph tell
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
    if (!runOwnsReward(victim)) return;
    if (this._deathLedger && !this._deathLedger.claim(victim)) return;

    const now = simTimeOf(st);
    const contact = Number.isFinite(payload.simTime) ? payload.simTime : now;
    const killerId = payload.killerId;
    const playerKill = isPlayerCreditedKill(st, payload, victim);
    const killer = killerId != null && st.entities && typeof st.entities.get === 'function'
      ? st.entities.get(killerId)
      : null;
    const friendlyFire = !playerKill && runOwnsReward(killer);
    const cause = styleCauseFromKill(payload);
    const surface = payload.presentation && payload.presentation.surface || null;
    // The emitter's own end label (combat.killEndLabelFor — 'wasted' for a DoT end) speaks the
    // WORD; the style family stays on the canonical cause, so attrition never pays physics rate.
    const killLabel = payload.cause === 'wasted' ? 'wasted' : null;
    // The pilot's Rope or telekinesis put the mass there: the room's slung word, not the wall's.
    const thrown = playerKill && playerThrowKind(payload, st.playerId) !== null;
    // The live room's own vocabulary follows the Circuit's arena at kill time.
    const word = swarmKillCauseWord({ cause, surface, friendlyFire, arenaId: run.arenaId, killLabel, thrown });
    const threat = victim.data && victim.data.stuntThreat;

    if (playerKill) {
      this._waveKills += 1;
      this._lastKillAt = now;
      const popup = {
        pos: payload.pos || victim.pos || null,
        word,
        cause,
        friendlyFire: false,
        score: Math.max(0, Math.round(threat && threat.baseScore || 0)),
        credits: Math.max(0, Math.round(threat && threat.credits || 0)),
        wave: run.wave,
        atS: contact + IMPACT_CHAIN.scorePopS,
      };
      this._emit('swarm:killPopup', popup);
      this._noteImpactKill(payload, popup, now, contact, swarmKillClass(payload, victim, st) === 'room'
        ? SWARM_ROOM_KILL_PAY : null);
      this._onPlayerKill(victim, now);
    } else if (friendlyFire) {
      // Crossfire remains an arena report and earns no score popup.
      this._emit('swarm:killPopup', {
        pos: payload.pos || victim.pos || null, word, cause, friendlyFire: true, score: 0,
        credits: 0, wave: run.wave,
      });
      this._emit('swarm:announce', { kind: 'collateral', text: 'FRIENDLY FIRE', count: 1 });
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

  _noteImpactKill(payload, popup, now, contact, mult = null) {
    const tick = this.state.tick;
    const pos = payload.presentation?.position || popup.pos;
    this._lastImpactKill = { tick, pos, word: popup.word, cause: popup.cause, mult, contact };
    this._recordKillWindow(popup, now, 1, mult, payload.id, contact);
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
      mult: match ? kill.mult : null, cause: match ? kill.cause : beat.cause, kind: 'hero',
    }, match ? kill.contact : simTimeOf(this.state));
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
    Object.assign(pending.payload, { word, cause: 'machine', machineId, mult: SWARM_ROOM_KILL_PAY });
    return true;
  },

  /** Queue a confirmed machine kill on the one word slot, renaming a pending multi if one is queued. */
  _queueMachineKillWord(entityId, machineId, pos, contact, cause = null) {
    if (this._nameMachineKill(entityId, machineId, cause)) return true;
    const word = swarmMachineKillWord({ machineId, cause });
    if (!word) return false;
    this._queueKillWord({
      pos, word, cause: 'machine', machineId, mult: SWARM_ROOM_KILL_PAY, kind: 'multi',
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
    if (this._pendingWord?.payload.kind === 'hero') return;
    this._pendingWord = {
      tick, entityId,
      payload: { ...payload, pos: { x: pos.x, z: pos.z }, atS: now + IMPACT_CHAIN.wordS },
    };
  },

  _recordKillWindow(popup, now, count, mult = null, entityId = null, contact = now) {
    const { cause, pos } = popup;
    for (let i = 0; i < count; i++) this._recent.push({ t: now, cause });
    while (this._recent.length && now - this._recent[0].t > SWARM_MULTI_WINDOW_S + 1e-9) this._recent.shift();
    const kills = this._recent.length;
    if (kills < 3) return;
    const word = swarmPileUp(this._recent.map((k) => k.cause))
      ? `Pile-up ${kills}` : swarmMultiKillWord(kills);
    this._queueKillWord({ pos, word, cause, mult, kind: 'multi' }, contact, entityId);
  },

  _onPlayerKill(victim, now) {
    // REVENGE: the victim is the body that last put damage on you.
    if (this._lastHitterId != null && victim.id === this._lastHitterId
      && now - this._lastHitterAt <= SWARM_REVENGE_WINDOW_S) {
      this._emit('swarm:announce', { kind: 'revenge', text: 'REVENGE', count: 1 });
      this._lastHitterId = null;
    }
    // CLOSE CALL: a kill landed while your hull was under a tenth.
    const player = this.state.entities && typeof this.state.entities.get === 'function'
      ? this.state.entities.get(this.state.playerId)
      : null;
    if (player && hullFracOf(player) < SWARM_CLOSE_CALL_HULL) {
      this._emit('swarm:announce', { kind: 'closecall', text: 'CLOSE CALL', count: 1 });
    }
  },

  _onDamage(payload) {
    if (!payload || payload.isPlayer !== true) return;
    if (payload.attackerId != null) {
      this._lastHitterId = payload.attackerId;
      this._lastHitterAt = simTimeOf(this.state);
    }
    if (Number(payload.hullDamage) > 0) this._hullLost = true;
    // A pendulum dodge that took the hit was not a dodge — the latch timer reads it at release.
    if (this._lineLatch && (Number(payload.hullDamage) > 0 || payload.shieldHit === true)) {
      this._lineLatch.tookDamage = true;
    }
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
    if (wave === zone.startWave) {
      const record = loadCrucibleMeta().ladder?.arenas?.[run.arenaId]?.zones?.[zone.index];
      slam.zone = { index: zone.index, name: zone.name, startWave: zone.startWave, starsEarned: record?.stars || 0 };
    }
    this._emit('swarm:roundSlam', slam);
    if (bossCard) {
      this._emit('swarm:bossIntro', { name: bossCard.name, line: bossCard.line, wave });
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
      this._emit('swarm:bossIntro', { name: card.name, line: card.line, wave: run.wave });
      // A capital that arrives without a planned boss card is still a boss arriving.
      this._slamCues(true);
    }
  },

  /** inf-storm-discharge — the room's own arc walk bit someone; the moment gets its word. */
  _onStormDischarge(payload) {
    if (!payload) return;
    if (!liveSwarmRun(this.state)) return;
    const bites = Number.isFinite(payload.bites) ? payload.bites : 0;
    if (bites <= 0) return;
    this._emit('swarm:announce', {
      kind: 'discharge',
      text: 'GRID LIVE',
      count: bites,
    });
  },

  /**
   * PRI-11e — a recovery is named when it happens, once per round per name (a shield that
   * drops twice still got its word). `wave` is the receipt's own wave when it carries one.
   */
  _announceRecovery(run, wave, text, kind = 'recovery') {
    const w = Number.isInteger(wave) ? wave : run.wave;
    const key = `${w}:${text}`;
    if (this._recoveryCalls.has(key)) return;
    this._recoveryCalls.add(key);
    this._emit('swarm:announce', { kind, text, count: 1 });
  },

  /**
   * The Brood's counter receipt: a grip really shed on a wall or a glassback shell really
   * broken — the changed hazard is named, never the attempt (the engine only emits after
   * the body died). Gated to the live round so a stale receipt cannot speak over a restart.
   */
  _onBroodCounter(payload) {
    const st = this.state;
    const run = liveSwarmRun(st);
    if (!run || !payload || st.mode !== 'flight' || run.phase !== 'active') return;
    if (payload.wave !== run.wave) return;
    let text = null;
    if (payload.kind === 'shell') text = SWARM_RECOVERY_WORDS.shell;
    else if (payload.kind === 'scrape') {
      text = SWARM_SCRAPE_WORDS[payload.familyId] || SWARM_SCRAPE_WORDS.default;
    }
    if (text) this._announceRecovery(run, payload.wave, text);
  },

  /** The player's shield came back up — the room names the recovery, not the timer. */
  _onShieldRestored(payload) {
    const st = this.state;
    const run = liveSwarmRun(st);
    if (!run || !payload || st.mode !== 'flight' || run.phase !== 'active') return;
    if (payload.combatantId !== st.playerId) return;
    this._announceRecovery(run, run.wave, SWARM_RECOVERY_WORDS.shield);
  },

  /** A scooped repair cell patched the hull — the receipt already proved the heal. */
  _onSupplyCollected(payload) {
    const st = this.state;
    const run = liveSwarmRun(st);
    if (!run || !payload || st.mode !== 'flight') return;
    if (!(Number(payload.restored) > 0)) return;
    this._announceRecovery(run, payload.wave, SWARM_RECOVERY_WORDS.hull);
  },

  /** The yard's patch bought between rounds is the same recovery, named the same way. */
  _onServiceCompleted(payload) {
    const st = this.state;
    const run = liveSwarmRun(st);
    if (!run || !payload || payload.type !== 'repair') return;
    if (!(Number(payload.restoredHull) > 0)) return;
    this._announceRecovery(run, run.wave, SWARM_RECOVERY_WORDS.hull);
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
   * world stop anywhere on this path.
   */
  _onMasteryFeat(payload) {
    if (!payload || typeof payload.id !== 'string') return;
    const stamp = SWARM_MASTERY_STAMPS[payload.id];
    if (!stamp) return;
    if (!this._masteryStampsSeen) this._masteryStampsSeen = new Set();
    if (this._masteryStampsSeen.has(payload.id)) return;
    this._masteryStampsSeen.add(payload.id);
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
   * curve-32 — a ranked pair combined for the first time this run (`run:comboSeen
   * { id, name }` from runSession, emitted once per combo per run). The pair's name is
   * stencilled at the ship through the same swarm:word surface as a rank-up word, once
   * per combo per run here as well, so a repeated receipt can never re-stencil it.
   */
  _onComboSeen(payload) {
    if (!payload || typeof payload.id !== 'string' || !payload.id
      || typeof payload.name !== 'string' || !payload.name.trim()) return;
    if (!this._comboWordsSeen) this._comboWordsSeen = new Set();
    if (this._comboWordsSeen.has(payload.id)) return;
    this._comboWordsSeen.add(payload.id);
    const st = this.state;
    if (!st) return;
    const player = st.playerId != null && st.entities && typeof st.entities.get === 'function'
      ? st.entities.get(st.playerId)
      : null;
    const pos = player && player.pos;
    if (!pos || !Number.isFinite(pos.x) || !Number.isFinite(pos.z)) return;
    this._emit('swarm:word', {
      pos: { x: pos.x, z: pos.z },
      word: payload.name.trim().toUpperCase(),
      kind: 'combo',
      cause: 'combo',
      atS: simTimeOf(st) + IMPACT_CHAIN.wordS,
    });
  },

  // --- fh2-u-line-techniques: five named Line techniques, judged off the Line's own receipts --
  // Nothing here writes physics or pays a bonus: a technique earns its name only. A plain throw
  // (a tow/radial rated release, a slung impact) names nothing — every detector below needs the
  // swing, the reel, the full spin, the tell, or the still-latched strike it is named for.

  _lineLive() {
    return !!this.state && impactFeedbackLive(this.state);
  },

  _lineWave() {
    const run = this.state && this.state.run;
    return run && Number.isFinite(run.wave) ? run.wave : null;
  },

  _lineIsPlayer(id) {
    const pid = this.state && this.state.playerId;
    return pid == null || id == null || id === pid;
  },

  _newLineLatch(p, massRatio) {
    const now = simTimeOf(this.state);
    return {
      targetId: p.targetId,
      at: now,
      massRatio: Number.isFinite(massRatio) ? massRatio : null,
      initialRestLength: Number.isFinite(p.restLength) && p.restLength > 0 ? p.restLength : null,
      netReeled: 0,
      sweptRad: 0,
      lastAngle: null,
      telegraphLatch: now - (this._lastTelegraphAt ?? -Infinity) <= SWARM_LINE_TELEGRAPH_WINDOW_S,
      tookDamage: false,
    };
  },

  _onLineTelegraph() {
    if (!this._lineLive()) return;
    this._lastTelegraphAt = simTimeOf(this.state);
  },

  _onLineAttached(p) {
    if (!p || p.targetId == null || !this._lineLive() || !this._lineIsPlayer(p.actorId)) return;
    this._lineLatch = this._newLineLatch(p, null);
  },

  _onLineLatched(p) {
    if (!p || p.targetId == null || !this._lineLive()) return;
    // The player's own latch names its source (tetherGameplay); a flail side-catch does not and
    // is not the timed latch. A source-less receipt only enriches a latch already timed.
    const timed = this._lineLatch && this._lineLatch.targetId === p.targetId;
    if (!timed && !this._lineIsPlayer(p.sourceId)) return;
    if (!timed) {
      if (p.sourceId == null) return;
      this._lineLatch = this._newLineLatch(p, p.massRatio);
      return;
    }
    if (Number.isFinite(p.massRatio)) this._lineLatch.massRatio = p.massRatio;
  },

  _onLineReel(p) {
    if (!p || !this._lineLatch || p.targetId !== this._lineLatch.targetId
      || !this._lineIsPlayer(p.actorId)) return;
    const before = Number(p.before);
    const after = Number(p.after);
    if (Number.isFinite(before) && Number.isFinite(after)) this._lineLatch.netReeled += before - after;
  },

  _onLineBroken(p) {
    if (!p || !this._lineLatch || p.targetId !== this._lineLatch.targetId) return;
    if (!this._lineIsPlayer(p.actorId ?? p.ownerId)) return;
    this._lineLatch = null;
  },

  /** Accumulate the pair's swept angle while latched (the hammer's full turn). */
  _sampleLineSwing(st) {
    const rec = this._lineLatch;
    if (!rec || !st || !impactFeedbackLive(st)) return;
    const entities = st.entities;
    if (!entities || typeof entities.get !== 'function' || st.playerId == null) return;
    const player = entities.get(st.playerId);
    const target = entities.get(rec.targetId);
    if (!player?.pos || !target?.pos) return;
    const dx = target.pos.x - player.pos.x;
    const dz = target.pos.z - player.pos.z;
    if (!(Math.hypot(dx, dz) > 1e-6)) return;
    const angle = Math.atan2(dz, dx);
    if (rec.lastAngle != null) {
      let swept = angle - rec.lastAngle;
      while (swept > Math.PI) swept -= Math.PI * 2;
      while (swept < -Math.PI) swept += Math.PI * 2;
      rec.sweptRad += swept;
    }
    rec.lastAngle = angle;
  },

  _nearLineTechnique(id) {
    if (!this._lineNearSeen) this._lineNearSeen = new Set();
    if (this._lineNearSeen.has(id)) return;
    this._lineNearSeen.add(id);
    const def = SWARM_LINE_TECHNIQUES[id];
    this._emit('swarm:lineTechniqueNear', {
      id, name: def.name, text: `${def.name} · ${def.how}`, wave: this._lineWave(),
    });
  },

  _stampLineTechnique(id) {
    if (!this._lineStampsSeen) this._lineStampsSeen = new Set();
    if (this._lineStampsSeen.has(id)) return;
    this._lineStampsSeen.add(id);
    const def = SWARM_LINE_TECHNIQUES[id];
    this._emit('swarm:masteryStamp', {
      id: `line_${id}`,
      text: def.name,
      wave: this._lineWave(),
      hero: false,
      technique: true,
      techniqueId: id,
    });
    this._emit('audio:cue', { ...SWARM_MASTERY_STAMP_CUE });
  },

  /**
   * The rated release judges four of the five. Done takes the most specific move first
   * (hammer's full spin, then the close-in reel, then the swing through the tell, then the
   * generic apex sling); a near-miss names the same specific gesture that fell short. One
   * release names at most one technique. A break or target loss (deliberate === false) is
   * rated for evidence only and names nothing — it also ends the timed latch.
   */
  _onLineReleaseRated(p) {
    if (!p || p.targetId == null) return;
    if (!this._lineLive() || !this._lineIsPlayer(p.sourceId)) return;
    const rec = this._lineLatch && this._lineLatch.targetId === p.targetId ? this._lineLatch : null;
    if (this._lineLatch && !rec) this._lineLatch = null; // a release for another body ends the timing
    if (p.deliberate !== true) {
      this._lineLatch = null;
      return;
    }
    const vt = Math.abs(Number(p.tangentialSpeed) || 0);
    const score = Number.isFinite(p.releaseScore) ? p.releaseScore : 0;
    const swingy = p.technique === 'swing' && score >= 0.35;
    const player = this.state.entities && typeof this.state.entities.get === 'function'
      && this.state.playerId != null ? this.state.entities.get(this.state.playerId) : null;
    const playerMass = Number(player?.mass) || Number(player?.physicsBody?.mass) || null;
    const massRatio = rec && Number.isFinite(rec.massRatio) ? rec.massRatio
      : (playerMass > 0 && Number.isFinite(p.tonnageU) ? p.tonnageU / playerMass : null);
    const lighter = massRatio != null && massRatio < 1;
    const swept = rec ? Math.abs(rec.sweptRad) : 0;
    const reeledHard = !!rec && rec.netReeled >= LINE_REEL_MIN_WU;
    const closeIn = !!rec && rec.initialRestLength > 0
      && Number.isFinite(p.distance) && p.distance <= rec.initialRestLength * LINE_REEL_CLOSE_FRACTION;

    let done = null;
    let near = null;
    if (lighter && swept >= LINE_HAMMER_FULL_TURN_RAD && vt >= LINE_HAMMER_MIN_TANGENTIAL) done = 'hammer';
    else if (reeledHard && closeIn && swingy) done = 'reel_shot';
    else if (rec && rec.telegraphLatch && !rec.tookDamage && swingy) done = 'pendulum_dodge';
    else if (p.releasedAtApex === true) done = 'sling';

    if (!done) {
      if (lighter && swept >= LINE_HAMMER_NEAR_RAD) near = 'hammer';
      else if (reeledHard && !swingy) near = 'reel_shot';
      else if (rec && rec.telegraphLatch && !swingy) near = 'pendulum_dodge';
      else if (swingy && Number(p.maxAngularSpeedSinceLatch) >= 0.45) near = 'sling';
    }

    this._lineLatch = null;
    if (done) this._stampLineTechnique(done);
    else if (near) this._nearLineTechnique(near);
  },

  /**
   * Whip: the shipped whip-impact receipt, still on the line. A slung (already released) mass
   * striking is the plain throw the impact layer already names — it is not a whip.
   */
  _onLineWhipImpact(p) {
    if (!p || !this._lineLive() || p.slung === true) return;
    if (p.rating === 'solid' || p.rating === 'crushing') this._stampLineTechnique('whip');
    else if (p.rating === 'glance') this._nearLineTechnique('whip');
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
   * holds. That gear change used to happen in silence on both edges. Opening it gets the
   * announcer's word with the rate the weapons actually read, the climb's top chime (the
   * octave no tier mark uses, so it never reads as another rung) and the chain's own dip;
   * the break that takes it away says so, so a sudden slow gun is never a mystery. Only a
   * window this layer saw open is closed out loud, and a run that ended closes nothing.
   */
  _onOverdrive(payload) {
    if (!payload) return;
    const run = liveSwarmRun(this.state);
    if (payload.active === true) {
      if (!run || this._overdriveLive) return;
      this._overdriveLive = true;
      const rate = Number.isFinite(payload.rate) && payload.rate > 1 ? payload.rate : null;
      const chain = Number.isFinite(payload.chain) ? payload.chain : this._lastChain;
      this._emit('swarm:announce', {
        kind: 'overdrive',
        text: rate ? `OVERDRIVE · GUNS ×${rate}` : 'OVERDRIVE',
        count: chain,
      });
      this._emit('audio:cue', {
        id: SWARM_MOMENT_CUES.chainTier,
        gain: 0.9,
        rate: swarmClimbRate(SWARM_CLIMB_RATES.length - 1),
      });
      return;
    }
    if (payload.active !== false || !this._overdriveLive) return;
    this._overdriveLive = false;
    if (!run) return;
    this._emit('swarm:announce', {
      kind: 'overdrive',
      text: 'OVERDRIVE SPENT',
      count: Number.isFinite(payload.chain) ? payload.chain : 0,
    });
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
      this._emit('swarm:bossDown', { name, wave });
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
