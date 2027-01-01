// Event-only sole writer of state.run (PQ-133 / CRU-002).
// Init-order only: never registered in PRODUCTION_UPDATE_ORDER, never ticks.
// Must not emit economy:* events, write state.player.* / state.economy.*, or construct entities —
// with ONE exception: it is also the owner of Adventure's saved Pilot Tree record,
// state.player.pilot (progression lead 2026-11-20), the persistent twin of run.pilot. That record is
// written only by the awardAdventureXp / takeAdventureNode / respecAdventurePilot handlers below,
// and the respec fee is paid through the economy's exact-charge request (the economy still writes
// the credits).
// Golden-safety: every handler is a strict no-op when state.run is absent or malformed.

import { confirmKillReward } from '../combat/killPayout.js';
import { ADVENTURE_EPISODES } from '../data/adventureEpisodes.js';
import { pluralWord } from '../core/numberFormat.js';
import { bindRunLifetime, runLifetime } from '../core/runLifetime.js';
import {
  RUN_OUTCOMES,
  canTransition,
  createPilotProgress,
  createRunState,
  isLuckSeed,
  luckStream,
  runLevelForXp,
  runXpForLevel,
  validateRunDelta,
  validateRunState,
  validateRunStateForTick,
} from '../core/runState.js';
import {
  PILOT_REROLL_SCRAP,
  PILOT_BUILD_PARTNERS,
  pilotEvolutionGate,
  pilotEvolutionRoutes,
  adventureRespecQuote,
  deepestPilotBranch,
  runPilotCardPool,
  pilotRedrawPool,
  getPilotCard,
  isPilotCardEligible,
  pilotBuildBranchIds,
  pilotDoorForRun,
  pilotPicksRemaining,
  pilotSynergyBranches,
  pilotTotalPoints,
  pilotWildCardWeight,
  untouchedPilotBranches,
  getPilotBranch,
} from '../data/pilotTree.js';
import {
  ADVENTURE_XP_AWARD_CAP, ADVENTURE_HOUR_ONE_OFFERS, effectivePilotRank,
  adventureLevelForXp,
  createAdventurePilot,
  normalizeAdventurePilot,
} from '../data/pilotAdventure.js';
import { samePilotValue } from '../data/pilotValue.js';
import { TELEKINESIS_NODE_ID } from '../data/pilotRecord.js';
import { telekinesisLevelFor, telekinesisMaxBoxes, telekinesisRechargeS } from '../data/telekinesis.js';
import { builderSkillsCovering } from '../data/pilotWork.js';
import { migrateHangar } from '../data/swarmHangar.js';
import { CRUCIBLE_WEEKLY_ROTATION } from '../data/survivalMutators.js';
import { normalizeSwarmStake, swarmStakeFor } from '../data/swarmStakes.js';
import { normalizeThreatIds } from '../data/swarmThreats.js';
import { dailySeedForDateKey, isUtcDateKey, loadCrucibleMeta, nextSwarmBankOrdinal, settleReplacedRun } from './survivalRecords.js';
import { isSwarmRuleset } from './survivalSwarm.js';
import { SWARM_BOSS_FIRST, SWARM_WAVE_MAX } from '../data/swarmMode.js';
import { newPilotRunOf } from '../data/swarmFeelProfile.js';
import { isEarnedScrap, runScrapEarned } from '../data/swarmScrap.js';
import { normalizeUpgradeSteps, swarmUpgradeSteps } from '../data/swarmUpgrades.js';
import { foundryLevelOf, foundryLevelStamp } from '../data/foundryStages.js';
import { bigSwarmOn } from '../core/bigSwarmFlag.js';
import { swarmPilotHasActed } from './swarmSafety.js';
import { SWARM_RANK_TRAITS, swarmRankCapFor, isSwarmRankCardId, pilotRankIn, swarmRankTotal, swarmRankCardIds, partnersAfterPick,
  SWARM_RANK_BOUNCE_ID, SWARM_RANK_PIERCE_ID,
  SWARM_RANK_SHOT_ID, SWARM_RANK_RAPID_ID, SWARM_RANK_MIND_ID, SWARM_RANK_LONG_REEL_ID, SWARM_RANK_WIDE_ID } from '../data/swarmRanks.js';
import { swarmGunPick } from '../combat/swarmGunPick.js';
import {
  SWARM_LEGENDARY_RECORD_KIND,
  SWARM_ROOM_LEGENDARIES,
  SWARM_TUMBLER_OFFER,
  drawSwarmLegendaryForHand,
  ownedSwarmLegendaryIds,
  swarmLegendaryByOfferId,
} from '../data/swarmDraft.js';

const HANDS_PER_BREAK = 2;

const OUTCOME_SET = new Set(RUN_OUTCOMES);
// The per-wave body counters setThreat publishes (see the note on that handler).
const THREAT_COUNTER_KEYS = Object.freeze(['threatBudget', 'spawnedThreat', 'resolvedThreat']);
const PURCHASE_RECEIPT_LIMIT = 64;
// OVH-01a (04 §3): re-rolling the pilot offer costs Scrap from the run purse. The price is
// owned by the tree's data (src/data/pilotTree.js) so the card UI shares it without importing
// this sim-side module.
export { runLifetime };

function cloneRun(run) {
  try {
    return JSON.parse(JSON.stringify(run));
  } catch {
    return null;
  }
}

// The sub-records a hot path copies are JSON data. structuredClone spent about 0.1 ms on a 4 KB
// telemetry record, on every Swarm kill award. Anything that is not plain data still goes to it.
function copyData(value) {
  if (value === null || typeof value !== 'object') {
    return typeof value === 'function' || typeof value === 'symbol' ? structuredClone(value) : value;
  }
  if (Array.isArray(value)) return value.map(copyData);
  const proto = Object.getPrototypeOf(value);
  if (proto !== Object.prototype && proto !== null) return structuredClone(value);
  const copy = {};
  for (const key of Object.keys(value)) copy[key] = copyData(value[key]);
  return copy;
}

// The commit candidate for the hot run paths (award, spend, the fortify purchase, setThreat,
// recordModifier, the pilot seam). Everything is shared with the live run by reference except
// the named sub-records, which get their own structured copy: those are the only records the
// path writes, and the append-only histories stay untouched until they are replaced wholesale
// (recordModifier). The schema pass still runs over the whole envelope before every commit
// (validateRunDelta); only the deep non-JSON walk is narrowed to the copies, because the shared
// records were validated when they were committed and these paths never mutate them in place.
function forkRun(run, ...copyKeys) {
  try {
    const next = { ...run };
    for (const key of copyKeys) {
      if (run[key] !== undefined) next[key] = copyData(run[key]);
    }
    return next;
  } catch {
    return null;
  }
}

function toFiniteInt(value, fallback = 0) {
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.trunc(n);
}

function toReason(value) {
  return typeof value === 'string' ? value : null;
}

// A kill's displayed cause. Raw tags and weapon ids stay off the line.
function toCausePhrase(value) {
  if (typeof value !== 'string') return undefined;
  const text = value.trim();
  if (!text || text.length > 48) return undefined;
  if (/[a-z0-9]+_[a-z0-9]+/.test(text) || /\bwpn_/.test(text)) return undefined;
  return text;
}

// Style settlements name their acts; anything else (or nothing) rides bare.
function toBankActs(value) {
  if (!Array.isArray(value)) return undefined;
  const names = value.filter((n) => typeof n === 'string' && n.trim().length > 0).slice(0, 8);
  return names.length > 0 ? names : undefined;
}
function toNonNegativeInt(value) {
  if (!Number.isFinite(value)) return 0;
  const n = Math.trunc(value);
  return n > 0 ? n : 0;
}

// CX-144 rule 2/3 — the live hardware the player is flying right now: the active ship's fitted
// defIds plus any resolved weapon ids on the player entity. Read-only; the draw never fits,
// buys or changes a module. Unknown shapes read as an empty list.
function livePilotFittings(state) {
  const out = [];
  const player = state && state.player;
  const ships = Array.isArray(player && player.ownedShips) ? player.ownedShips : [];
  const index = Number.isInteger(player && player.activeShipIndex) ? player.activeShipIndex : 0;
  const owned = ships[index] || ships[0] || null;
  const fittings = Array.isArray(owned && owned.fittings) ? owned.fittings : [];
  for (const entry of fittings) {
    const id = typeof entry === 'string' ? entry : entry && entry.defId;
    if (typeof id === 'string' && id) out.push(id);
  }
  const entities = state && state.entities;
  const playerId = state && state.playerId;
  const entity = entities && typeof entities.get === 'function' && playerId != null
    ? entities.get(playerId) : null;
  const weapons = entity && entity.data && Array.isArray(entity.data.weapons) ? entity.data.weapons : [];
  for (const weapon of weapons) {
    const id = weapon && (weapon.defId || weapon.id);
    if (typeof id === 'string' && id) out.push(id);
  }
  return out;
}

// Settle after the seeded draw. Keep every paid roll, pair, sponsored card
// and reserved branch. A dormant rank stays legal for a future gun, including
// when a redraw has exhausted the alternatives.
function preferLiveGuns(state, run, picks, eligible, wildStart) {
  if (!isSwarmRuleset(run.ruleset)) return picks;
  const pilot = run.pilot;
  for (let i = 0; i < picks.length; i++) {
    const id = picks[i];
    const effect = swarmGunPick(state, run, id);
    // Flame on an incompatible gun can still light a box of ships. Keep
    // that power in a wild slot, and save the gun slot for a working rank.
    if (effect?.active !== false || (effect.powerActive && i >= wildStart)) continue;
    const held = pilotRankIn(pilot, id);
    if (!held && partnersAfterPick(pilot, id).length) continue;
    // Only use the pool the dealer was given, never the full tree. Keep
    // rank-ups where possible. Rapid Fire also works on fixed fans and beams.
    const open = card => !card.wildOnly && !picks.includes(card.id);
    const live = card => card.branch === 'gunner' && open(card)
      && (card.id === SWARM_RANK_RAPID_ID || swarmGunPick(state, run, card.id)?.active);
    let other = held && eligible.find(card => pilotRankIn(pilot, card.id) && live(card));
    other ||= eligible.find(card => card.id === SWARM_RANK_RAPID_ID && open(card)) || eligible.find(live);
    // Keep the Gunner point that could open an evolution.
    if (!other && i >= wildStart && pilot.points?.gunner !== pilotEvolutionGate('swarm').branch - 1) {
      other = eligible.find(card => card.branch !== 'gunner' && isSwarmRankCardId(card.id) && open(card));
    }
    if (other) picks[i] = other.id;
  }
  return picks;
}

function rememberPurchaseReceipt(ledger, receipt) {
  ledger.receipts.set(receipt.requestId, receipt);
  while (ledger.receipts.size > PURCHASE_RECEIPT_LIMIT) {
    const oldest = ledger.receipts.keys().next();
    if (oldest.done) break;
    ledger.receipts.delete(oldest.value);
  }
  return receipt;
}

function cachePurchaseResult(owner, ledger, receipt) {
  rememberPurchaseReceipt(ledger, receipt);
  owner._emit('run:purchaseResolved', receipt);
  return receipt;
}

function safeRollback(commit) {
  if (typeof commit?.rollback !== 'function') return;
  try { commit.rollback(); } catch { /* Rollback diagnostics must not convert a refusal into a debit. */ }
}

// The stake's score factor rides every point the run tallies — kills, banks and chains all
// pass through award, so scaling the seam scales the contract (integer-rounded, per
// SWARM_PROGRAM.md §S1). A non-swarm or unstaked run reads 1.
function swarmScoreScale(run) {
  return run && isSwarmRuleset(run.ruleset)
    ? swarmStakeFor(run.telemetry && run.telemetry.swarmStake).score
    : 1;
}

export const runSession = {
  name: 'runSession',

  init(ctx) {
    this.destroy();
    this._bossLegendaryPending = false;
    this.state = ctx.state;
    if (this.state?.run && typeof this.state.run === 'object') bindRunLifetime(this.state.run);
    this.bus = ctx.bus || null;
    this.helpers = ctx.helpers || null;
    this.registry = ctx.registry || null;
    this._unsubs = [];
    if (!this.bus || typeof this.bus.on !== 'function') return;
    this._unsubs.push(this.bus.on('run:beginRequested', (payload) => this.begin(payload)));
    this._unsubs.push(this.bus.on('run:transitionRequested', (payload) => this.transition(payload)));
    // SWARM-FIRST-RUN-1 — a banked pick is dealt when the round reaches its breath. The
    // mid-fight level-up banks it; entering `draft`
    // is the owner's deal moment. At most two hands per break: the second is drawn after the first
    // pick; surplus banked picks wait for the next break and none are lost.
    this._unsubs.push(this.bus.on('run:transitioned', (payload) => {
      if (payload && payload.phase === 'draft') {
        // Later keeps the same hand. Only the first hand gets the special wild slot.
        const carried = this._pilotRun(this.state);
        this._handsThisBreak = carried && carried.pilot.offer ? 1 : 0;
        // Deal one at a time from the bank the pilot brought to this break.
        this._openingDraft = !!carried && isSwarmRuleset(carried.ruleset)
          && this._checkpointStart != null && carried.wave === this._checkpointStart;
        const firstBreak = carried?.wave === 1 && isSwarmRuleset(carried.ruleset);
        // Extra Card is a second hand at this break, not a pick that waits behind the round's own.
        this._handLimit = firstBreak ? 1 + swarmUpgradeSteps(carried, 'card') : this._openingDraft || (carried?.wave === 0 && isSwarmRuleset(carried.ruleset))
          ? carried.pilot.banked : HANDS_PER_BREAK;
        this._refreshCarriedHandWildSlot(carried);
        // Before round 1 the only pick in hand is Extra Card, and it is dealt at the first break.
        if (carried?.wave !== 0 || !swarmUpgradeSteps(carried, 'card')) this._dealPilotHand();
      } else if (payload && payload.phase !== 'loadout') {
        this._openingDraft = false;
      }
    }));
    // fh2-feel-swarm-curve-34 — the round-5 boss-clear flag: when the first champion falls,
    // the break's hand carries a forced legendary in the wild slot (see _drawPilotCards).
    this._unsubs.push(this.bus.on('swarm:bossDown', (payload) => this._onBossDown(payload)));
    this._unsubs.push(this.bus.on('run:circuitChoiceApplied', (payload) => this._onCircuitStarted(payload)));
    this._unsubs.push(this.bus.on('run:endRequested', (payload) => this.end(payload)));
    this._unsubs.push(this.bus.on('run:retireRequested', (payload) => this.retire(payload)));
    this._unsubs.push(this.bus.on('run:awardRequested', (payload) => this.award(payload)));
    this._unsubs.push(this.bus.on('run:starRequested', (payload) => this.setStar(payload)));
    this._unsubs.push(this.bus.on('run:launchDarkRequested', (payload) => this.setLaunchDark(payload)));
    this._unsubs.push(this.bus.on('run:spendRequested', (payload) => this.spend(payload)));
    this._unsubs.push(this.bus.on('run:modifierRecordRequested', (payload) => this.recordModifier(payload)));
    // OVH-01a2: the screen asks through intents; the owner answers (and refuses in words —
    // run:pilotCardRejected / run:pilotRerollRejected receipts ride every player-facing no).
    this._unsubs.push(this.bus.on('run:pilotCardRequested', p => {
      if (this._acceptsHandIntent(p)) this.choosePilotCard(this.state, p?.index);
    }));
    this._unsubs.push(this.bus.on('run:pilotRerollRequested', p => {
      if (this._acceptsHandIntent(p)) this.rerollPilotOffer(this.state);
    }));
    this._unsubs.push(this.bus.on('run:threatRequested', (payload) => this.setThreat(payload)));
    // Adventure's Pilot Tree (progression lead 2026-11-20): XP from the world's sources, a node
    // chosen from the full tree by id, and a respec at a station for a fee.
    this._unsubs.push(this.bus.on('pilot:xpEarned', (payload) => this.awardAdventureXp(payload)));
    this._unsubs.push(this.bus.on('pilot:nodeRequested', (payload) => this.takeAdventureNode(payload && payload.nodeId)));
    this._unsubs.push(this.bus.on('pilot:respecRequested', () => this.respecAdventurePilot()));
    this._unsubs.push(this.bus.on('episode:cleared', (payload) => this.grantEpisodeRank(payload)));
    this._unsubs.push(this.bus.on('dock:docked', (dock) => {
      if (!dock?.stationId || !this._adventureDoorOpen()) return;
      for (const row of ADVENTURE_EPISODES) {
        const claim = this.state.missions?.episodes?.[row.id];
        // Older builds explicitly deferred a rank to the berth on a full hold.
        if (claim?.clearedAt == null || claim.rankRewarded !== false) continue;
        if (this.grantEpisodeRank(row, true)) {
          this._emit('toast', { text: row.name + ' · reward fitted at the berth.', kind: 'success', ttl: 4 });
        }
      }
    }));
    this._unsubs.push(this.bus.on('game:exitToMenu', (payload) => this._onExitToMenu(payload)));
    // save:restoring fires first (before save:loaded). Reset here so a loaded Adventure
    // save cannot inherit a live Survival run and suppress campaign autosaves forever.
    this._unsubs.push(this.bus.on('save:restoring', () => this._onSaveLifecycle()));
    this._unsubs.push(this.bus.on('save:loaded', () => { this._onSaveLifecycle(); this._grantBuiltMachineSkills(); }));
  },

  destroy() {
    for (const off of this._unsubs || []) if (typeof off === 'function') off();
    this._unsubs = [];
  },

  // Sanctioned reset entry (not a bus handler): repair a present-but-malformed/null run;
  // no-op when the run key is absent entirely so legacy trees stay untouched.
  newGame() {
    if (!this._hasRunField()) return;
    this.state.run = createRunState();
  },

  begin(request) {
    const run = this._liveRun();
    if (!run || run.phase !== 'inactive') return;
    const kind = request && request.kind != null ? request.kind : 'adventure';
    const ruleset = request && request.ruleset != null ? request.ruleset : null;
    const seed = request && request.seed;
    const next = createRunState({ kind, ruleset, seed });
    next.phase = 'loadout';
    if (request && request.arenaId != null) next.arenaId = request.arenaId;
    const resume = request && request.resume && typeof request.resume === 'object'
      ? request.resume : null;
    // SWARM-04: a checkpoint start. The phase machine plans `run.wave + 1`, so the run's
    // counter parks on the wave BEFORE the bought entry point — a start at Round 11 means
    // wave sits at 10 until the first plan lands. Swarm only: the arc, the block and the
    // circuit always open at their authored first wave.
    // A fresh opening draft must still have a round to play. Deep runs resume at their saved wave.
    const requestedWave = Number.isInteger(request?.startWave) ? request.startWave : 0;
    const startWave = !resume && isSwarmRuleset(ruleset)
      ? Math.min(requestedWave, SWARM_WAVE_MAX) : requestedWave;
    const zeroScrapOpening = kind === 'survival' && isSwarmRuleset(ruleset)
      && request?.zeroScrapOpening === true && startWave <= 1
      && !request.practice && !request.dailyDateKey && !request.weeklyMutatorId && request.ghostHash == null;
    if (isSwarmRuleset(ruleset) && startWave > 1) {
      next.wave = startWave - 1;
      if (!next.telemetry || typeof next.telemetry !== 'object') next.telemetry = {};
      next.telemetry.startWave = startWave;
    }
    // SAVE-AND-SOAK-1 Part B: an interrupted run's round-start record rides the begin request
    // as `resume`. The envelope is still created by createRunState; the record's wallet, build,
    // pilot and mutator list restore on top, so the commit below — and every later owner read —
    // sees an ordinary valid run. The resumed wave is the record's own start boundary
    // (run.wave at the draft that opened the round), never a mid-fight position.
    let resumePilot = null;
    let replacedPaid = 0;
    if (resume && next.kind === 'survival' && isSwarmRuleset(ruleset)) {
      const rr = resume.run && typeof resume.run === 'object' ? resume.run : null;
      if (rr) {
        if (Number.isInteger(rr.wave) && rr.wave >= 0) {
          next.wave = rr.wave;
          next.telemetry.startWave = rr.wave + 1;
        }
        for (const key of ['block', 'act', 'xp', 'score', 'credits']) {
          if (Number.isInteger(rr[key]) && rr[key] >= 0) next[key] = rr[key];
        }
        if (Number.isInteger(rr.level) && rr.level >= 1) next.level = rr.level;
        for (const key of ['modifiers', 'draftHistory', 'shopHistory', 'arenaMutators']) {
          if (Array.isArray(rr[key])) next[key] = rr[key];
        }
        if (rr.pilot && typeof rr.pilot === 'object' && !Array.isArray(rr.pilot)) {
          // Applied after createPilotProgress() stamps below — the tree's own record first,
          // the interrupted one on top.
          resumePilot = {
            points: rr.pilot.points && typeof rr.pilot.points === 'object' ? { ...rr.pilot.points } : {},
            nodes: Array.isArray(rr.pilot.nodes) ? rr.pilot.nodes.slice() : [],
            banked: Number.isInteger(rr.pilot.banked) && rr.pilot.banked > 0 ? rr.pilot.banked : 0,
            offer: null,
          };
        }
        if (rr.style && typeof rr.style === 'object' && !Array.isArray(rr.style)) {
          const style = cloneRun(rr.style);
          if (style && Number.isFinite(style.multiplier)) next.style = style;
        }
        if (typeof rr.buildCode === 'string') next.buildCode = rr.buildCode;
        // The record's telemetry is the run's own contract — stake, threats, hangar stamp,
        // bank ordinal — restored wholesale, then re-anchored to today's profile hangar so a
        // stale stamp can never outlive a profile change.
        if (rr.telemetry && typeof rr.telemetry === 'object' && !Array.isArray(rr.telemetry)) {
          const hangar = next.telemetry.hangar;
          next.telemetry = { ...cloneRun(rr.telemetry), hangar };
          next.telemetry.startWave = (Number.isInteger(rr.wave) && rr.wave >= 0 ? rr.wave : startWave - 1) + 1;
        }
        next.telemetry.scrapEarned = runScrapEarned(next);
        delete next.telemetry.nonBankableCredits;
        delete next.telemetry.securedBounty;
        // fh2-u-endless-twists-F — the checkpoint's beaten-twist ledger and
        // twist-order offset rehydrate onto telemetry (the bag survivalResults
        // adopts at run:started); an old record without them leaves the
        // empty-ledger / seed-derived defaults in place.
        if (Array.isArray(rr.endlessTwistsBeaten) && next.telemetry) {
          next.telemetry.endlessTwistsBeaten = rr.endlessTwistsBeaten
            .filter((row) => row && Number.isInteger(row.wave) && typeof row.id === 'string' && row.id)
            .map((row) => ({ wave: row.wave, id: row.id, name: typeof row.name === 'string' ? row.name : row.id }));
        }
        if (Number.isInteger(rr.endlessTwistOffset) && rr.endlessTwistOffset >= 0 && next.telemetry) {
          next.telemetry.endlessTwistOffset = rr.endlessTwistOffset;
        }
      }
    }
    // The swarm stake rides telemetry (schema-free, run-lifelong, never serialized): the wave
    // planner reads it to scale pressure, and the results surface reads it to say what the
    // run cost. Absent means the tuned baseline — the door only sends it for swarm runs.
    if (request && typeof request.swarmStake === 'string') {
      next.telemetry.swarmStake = normalizeSwarmStake(request.swarmStake);
    }
    // The dare the pilot took at the door; src/systems/swarmDares.js watches it.
    if (typeof request?.swarmTerms?.dare === 'string') {
      next.telemetry.swarmTerms = { dare: request.swarmTerms.dare.slice(0, 32) };
    }
    // OVH-01a: every run that can level — anything but Adventure — carries its own Pilot Tree
    // record (06 §2). Adventure and inactive envelopes stay pilot-free by contract; nothing
    // earned in a run outlives the run.
    if (next.kind !== 'adventure') next.pilot = createPilotProgress();
    if (resumePilot) next.pilot = resumePilot;
    // A new run has had no round break yet: the two-hands-per-break count starts at zero, never
    // carrying a previous run's count into this run's opening draft.
    this._handsThisBreak = 0;
    this._handLimit = HANDS_PER_BREAK;
    // Scope this to the fresh launch. A saved catchUpHands receipt is historical.
    this._openingDraft = false;
    this._checkpointStart = !resume && isSwarmRuleset(ruleset) && startWave > 1 ? startWave : null;
    this._bossLegendaryPending = !!resume && next.telemetry?.bossHandOwed === true;
    // fh2 checkpoint catch-up hands: a fresh Swarm run bought at a banked zone (startWave N > 1)
    // opens with the hands the rounds before N would have dealt, banked before the first round
    // arms. The first breath after that round deals them (the transitioned listener above deals the
    // first hand and each pick deals the next while picks remain), drawn from state.rng by the
    // ordinary hand rules — first hand always carries +1 Shot. Capped at the picks the tree
    // still holds, exactly like a level-up bank, so a deep checkpoint never promises a pick
    // that cannot be dealt. A resumed run keeps its own pilot record and banks nothing extra;
    // a Round-1 start banks nothing. Zero Scrap and every other opening fact stay as authored.
    // The XP/level preset rides along (regardless of the room cap): award() banks one pick per
    // level gained from the stored xp, so without it the bought run would re-earn levels 2..N
    // over the next rounds and double-dip the same ten picks. Any resume — even a pilot-less
    // legacy record — banks nothing and presets nothing; its own xp/level already stand.
    if (!resume && next.kind === 'survival' && isSwarmRuleset(ruleset) && startWave > 1) {
      next.xp = runXpForLevel(startWave);
      next.level = startWave;
      const room = Math.max(0, pilotPicksRemaining(next.pilot, pilotDoorForRun(next), next.ruleset));
      const catchUpHands = Math.min(startWave - 1, room);
      if (catchUpHands > 0) {
        next.pilot.banked += catchUpHands;
        if (!next.telemetry || typeof next.telemetry !== 'object') next.telemetry = {};
        next.telemetry.catchUpHands = catchUpHands;
      }
    }
    if (next.kind === 'survival') {
      // A resume keeps the interrupted run's own practice flag — the door's payload may not name it.
      // The one place it is written is the resume record's top level (normalizeSwarmResume).
      next.practice = request?.practice === true || resume?.practice === true;
      next.telemetry ??= {};
      if (request?.hullId === 'ship_saucer') {
        next.telemetry.hullId = request.hullId;
        if (request.saucerFlight && next.practice && isSwarmRuleset(ruleset)) {
          next.telemetry.saucerFlight = true;
          next.credits = 0;
        }
      }
      this._retireSerial = (this._retireSerial || 0) + 1;
      next.retireToken = this._retireSerial;
      if (!next.telemetry || typeof next.telemetry !== 'object') next.telemetry = {};
      const dateKey = request?.dailyDateKey;
      if (isUtcDateKey(dateKey) && dailySeedForDateKey(dateKey) === next.seed) next.telemetry.dailyDateKey = dateKey;
      const weeklyMutatorId = request?.weeklyMutatorId;
      if (CRUCIBLE_WEEKLY_ROTATION.includes(weeklyMutatorId)) next.arenaMutators = [weeklyMutatorId];
      const ghostHash = request?.ghostHash;
      if (Number.isInteger(ghostHash) && ghostHash >= 0 && ghostHash <= 0xffffffff) next.telemetry.ghostHash = ghostHash;
      // The run's own luck: which cards, drops and crates this try deals. The rounds keep run.seed.
      // A resume keeps what it was saved with, and runs everybody must play alike carry none. Without
      // one every draw is what it always was, so recordings and old saves play back unchanged.
      if (!resume && isSwarmRuleset(ruleset) && isLuckSeed(request?.luckSeed) && !next.practice
        && next.telemetry.dailyDateKey == null && next.telemetry.ghostHash == null
        && next.telemetry.circuit == null && !CRUCIBLE_WEEKLY_ROTATION.includes(weeklyMutatorId)) {
        next.telemetry.luckSeed = request.luckSeed;
      }
      next.telemetry.scrapEarned ??= 0;
      // Before this run takes its number: the saved run it replaces may hold the same one.
      if (!resume && isSwarmRuleset(ruleset) && !next.telemetry.saucerFlight) replacedPaid = settleReplacedRun();
      const profile = loadCrucibleMeta();
      // The ships bought from the old price list still open with every run.
      next.telemetry.hangar = { ownedHulls: migrateHangar(profile?.hangar).ownedHulls };
      if (isSwarmRuleset(ruleset)) {
        // Which of a new pilot's first runs this is, as the launch decided it. Never worked out
        // here: a begin request without it plays at full strength.
        const newPilot = newPilotRunOf(request?.newPilot);
        if (newPilot) next.telemetry.newPilot = newPilot;
        if (zeroScrapOpening) next.telemetry.zeroScrapOpening = true;
        // The run's own number stays with it through every resume; the ordinal is new each launch.
        next.telemetry.swarmBankOrdinal = nextSwarmBankOrdinal(profile);
        next.telemetry.swarmPurse ??= next.telemetry.swarmBankOrdinal;
        const threats = normalizeThreatIds(request && request.threats)
          .filter(id => !zeroScrapOpening || id !== 'thin_purse');
        if (threats.length) next.telemetry.threats = threats;
        this._stampUpgrades(next, request, resume != null);
        this._stampFoundryLevel(next, request, resume != null);
      }
    }
    this._commitRun(next, 'run:started', {
      schemaVersion: next.schemaVersion,
      runToken: next.retireToken,
      kind: next.kind,
      ruleset: next.ruleset,
      seed: next.seed,
      phase: next.phase,
      openingLesson: request && request.openingLesson === true,
      // A fresh Swarm launch retires the old resume slot (survivalRun owns the clear).
      swarmResumed: resume != null,
      // What the saved run this one replaces just paid. The first round's title says it.
      ...(replacedPaid > 0 ? { replacedPaid } : {}),
    });
  },

  /**
   * Lasting upgrades reach a run here and nowhere else. The page sends the steps the pilot owns
   * now; a begin without them flies with none. Runs that are compared with other pilots fly plain,
   * and a plain run stays plain when it is resumed.
   */
  _stampUpgrades(next, request, resumed) {
    const t = next.telemetry;
    const saved = t.upgrades;
    delete t.upgrades;
    const plain = t.plainShip === true || next.practice || request.pastedCode === true
      || t.dailyDateKey != null || t.ghostHash != null || t.circuit != null
      || CRUCIBLE_WEEKLY_ROTATION.includes(request.weeklyMutatorId)
      // A weekly run saved before upgrades existed is known only by its rule.
      || (resumed && !saved && next.arenaMutators?.some((id) => CRUCIBLE_WEEKLY_ROTATION.includes(id)));
    if (plain) { t.plainShip = true; return; }
    if (!request.upgrades) return;
    t.upgrades = normalizeUpgradeSteps(request.upgrades);
    if (resumed || !t.upgrades.card) return;
    const room = pilotPicksRemaining(next.pilot, pilotDoorForRun(next), next.ruleset) - next.pilot.banked;
    next.pilot.banked += Math.max(0, Math.min(t.upgrades.card, room));
  },

  /**
   * The Foundry's staged level is given here and nowhere else (src/data/foundryStages.js). A resumed run
   * keeps the stamp it was saved with and never gains one, so an old save carries on in the old rounds.
   */
  _stampFoundryLevel(next, request, resumed) {
    const t = next.telemetry;
    if (resumed) {
      if (!foundryLevelOf(next)) delete t.foundryLevel;
      return;
    }
    const level = foundryLevelStamp({
      stages: request.foundryStages, ruleset: next.ruleset, arenaId: next.arenaId, startWave: next.wave + 1,
      practice: next.practice, daily: request.dailyDateKey, weekly: request.weeklyMutatorId,
      ghost: request.ghostHash != null, pastedCode: request.pastedCode, circuit: t.circuit,
      bigSwarm: bigSwarmOn(this.state.settings), mutators: request.challengeMutators,
    });
    if (level) t.foundryLevel = level;
  },

  /** The Circuit flies plain, and it is entered before round 1: hand back the undealt Extra Card and the staged level. */
  _onCircuitStarted(payload) {
    const run = this._liveRun();
    if (payload?.kind !== 'start' || payload.accepted !== true || run?.wave !== 0) return;
    const card = run.pilot?.banked > 0 ? run.telemetry?.upgrades?.card || 0 : 0;
    const changed = [...(card ? ['pilot'] : []), ...(run.telemetry?.foundryLevel ? ['telemetry'] : [])];
    if (!changed.length) return;
    const next = forkRun(run, ...changed);
    if (!next) return;
    if (card) next.pilot.banked = Math.max(0, next.pilot.banked - card);
    if (next.telemetry.foundryLevel) delete next.telemetry.foundryLevel;
    this._commitRun(next, null, null, changed);
  },

  transition(request) {
    const run = this._liveRun();
    if (!run) return;
    const expectedPhase = request && request.expectedPhase;
    const nextPhase = request && request.nextPhase;
    if (run.phase !== expectedPhase) return;
    if (!canTransition(run.phase, nextPhase)) return;
    if (request.runToken != null && request.runToken !== run.retireToken) return;
    const previousPhase = run.phase;
    const next = cloneRun(run);
    if (!next) return;
    next.phase = nextPhase;
    // The win window keeps the build for Keep going. Record the actual ending
    // here, without also sending run:ended and tearing down its resident arena.
    if (nextPhase === 'victory') {
      next.result = { outcome: 'victory', reason: toReason(request.reason), tick: toFiniteInt(request.tick, 0) };
    } else if (nextPhase === 'inactive') next.result = null;
    // Keep going: the win has paid for these rounds, so the count starts again.
    if (previousPhase === 'victory' && next.telemetry) next.telemetry.scrapEarned = 0;
    this._commitRun(next, 'run:transitioned', {
      previousPhase,
      runToken: next.retireToken,
      phase: next.phase,
      reason: request && request.reason != null ? request.reason : null,
      tick: request && request.tick != null ? request.tick : 0,
    });
  },

  retire(request) {
    const run = this._liveRun();
    if (!run || run.kind !== 'survival' || run.phase === 'inactive'
      || run.phase === 'ended' || run.phase === 'victory'
      || !Number.isSafeInteger(request?.token) || request.token !== run.retireToken) return false;
    this.end({ outcome: 'aborted', reason: 'player_retired', tick: this.state?.tick });
    return this.state.run?.result?.reason === 'player_retired';
  },

  end(request) {
    const run = this._liveRun();
    if (!run) return;
    if (request?.runToken != null && request.runToken !== run.retireToken) return;
    if (run.phase === 'victory' || run.phase === 'ended') return;
    const outcome = request && request.outcome;
    if (!OUTCOME_SET.has(outcome)) return;
    const reason = toReason(request && request.reason);
    const tick = toFiniteInt(request && request.tick, 0);
    const phase = outcome === 'victory' ? 'victory' : 'ended';
    if (!canTransition(run.phase, phase)) return;
    const next = cloneRun(run);
    if (!next) return;
    next.phase = phase;
    next.result = { outcome, reason, tick };
    this._commitRun(next, 'run:ended', {
      outcome,
      reason,
      runToken: next.retireToken,
      wave: next.wave,
      tick,
      seed: next.seed,
      phase: next.phase,
      previousPhase: run.phase,
    });
  },

  // Run wallet + XP (CRU-014). This is the RUN economy and nothing else: it never emits
  // economy:grantCredits / economy:chargeCredits, never reads or writes state.player.credits,
  // and dies with the run. A negative amount is rejected rather than clamped so a bad caller
  // shows up as a missing award instead of a silent drain.
  award(request) {
    const run = this._writableRun(request);
    if (!run || run.telemetry?.saucerFlight) return false;
    let credits = toNonNegativeInt(request && request.credits);
    const xp = toNonNegativeInt(request && request.xp);
    const reason = toReason(request && request.reason);
    // Apply timed earnings before committing this single payment. A returned stolen purse
    // is a refund, so even an active multiplier leaves it intact.
    if (credits && request.killReward && (reason === 'kill' || reason === 'brood') && isSwarmRuleset(run.ruleset)) {
      const drops = this.registry?.get?.('swarmDrops');
      if (drops?.state === this.state) credits = drops.killScrap?.(credits) ?? credits;
    }
    // A quiet Crucible wave has not been played. Seed 4242 idle paid +202 at sim
    // 41.1, in the same sample gap as the second pre-input death's resolve,
    // before any flight input. Credits and XP still settle; the score line
    // stays 0 until this wave's pilot acts. Outside live Swarm and Gauntlet rounds, the
    // existing score admission is unchanged.
    let scorePoints = toNonNegativeInt(request && request.score);
    if (scorePoints > 0 && !swarmPilotHasActed(this.state)) scorePoints = 0;
    const score = Math.round(scorePoints * swarmScoreScale(run));
    if (credits === 0 && xp === 0 && score === 0) return false;
    // Every kill lands here, so a sub-record is copied only by the branch that writes it.
    const next = { ...run };
    const copied = [];
    next.credits += credits;
    // Only a whole number is written here, so the shared telemetry records need no second check.
    if (credits > 0 && isEarnedScrap(reason)) {
      next.telemetry = { ...run.telemetry, scrapEarned: runScrapEarned(run) + credits };
    }
    next.xp += xp;
    next.score += score;
    const previousLevel = next.level;
    next.level = runLevelForXp(next.xp);
    // OVH-01a (04 §3): every level past the first banks one Pilot Tree pick. The banking rides
    // the same committed clone as the XP, so a refused commit can never orphan a pick; adventure
    // never reaches here (refused above), and a hand-built run without a pilot record gets one
    // rather than silently dropping the banked pick.
    const levelsGained = next.level > previousLevel ? next.level - previousLevel : 0;
    // A level-up banks a pick only while the tree still holds one to give: never more banked
    // picks than cards left to take (a promise of a pick that never comes is worse than none).
    let picksBanked = 0;
    if (levelsGained > 0) {
      next.pilot = run.pilot ? { ...run.pilot } : createPilotProgress();
      copied.push('pilot');
      const room = Math.max(0, pilotPicksRemaining(next.pilot, pilotDoorForRun(next), next.ruleset) - next.pilot.banked);
      picksBanked = Math.min(levelsGained, room);
      next.pilot.banked += picksBanked;
    }
    const committed = this._commitRun(next, 'run:awarded', {
      credits, xp, score,
      totalCredits: next.credits,
      totalXp: next.xp,
      totalScore: next.score,
      level: next.level,
      previousLevel,
      reason,
      wave: Number.isInteger(request && request.wave) ? request.wave : null,
      bankActs: toBankActs(request && request.bankActs),
      causePhrase: toCausePhrase(request && request.causePhrase),
      ...(Number.isFinite(request?.roomPay) && request.roomPay >= 1 ? { roomPay: request.roomPay } : {}),
    }, copied);
    if (committed && request.killReward) {
      confirmKillReward(this.bus, this.state.playerId, request.killReward, 'run', credits, xp);
    }
    if (committed && picksBanked > 0) {
      this._emit('run:levelUp', { level: next.level, previousLevel, xp: next.xp, banked: next.pilot.banked });
      // One level-up beat for both doors (the effects lead draws it on the ship).
      this._emit('pilot:levelUp', {
        door: 'swarm', level: next.level, previousLevel, banked: next.pilot.banked, entityId: this.state.playerId,
      });
      // The pick waits for the breath: entering `draft` deals it through the listener above.
    }
    return committed;
  },

  /** What Lagrange's star has been fed (runStar in core/runState.js). */
  setStar({ mass, swellAt = null } = {}) {
    const run = this._writableRun(null);
    const next = run && forkRun(run, 'telemetry');
    if (!next) return false;
    next.telemetry.star = { mass: Math.max(0, Number(mass) || 0), swellAt: Number.isFinite(swellAt) ? swellAt : null };
    return this._commitRun(next, 'run:starChanged', next.telemetry.star, ['telemetry']);
  },

  /** One launch totem's light is out until then (runLaunchDark in core/runState.js). */
  setLaunchDark({ id, until } = {}) {
    const run = this._writableRun(null);
    const next = run && typeof id === 'string' && Number.isFinite(until) && forkRun(run, 'telemetry');
    if (!next) return false;
    next.telemetry.launchDark = { ...next.telemetry.launchDark, [id]: until };
    return this._commitRun(next, 'run:launchDarkChanged', { id, until }, ['telemetry']);
  },

  /** Spend from the run wallet. Refuses rather than going negative; the caller reads the result. */
  spend(request) {
    const run = this._writableRun(request);
    if (!run) return false;
    const amount = toNonNegativeInt(request && request.credits);
    if (amount <= 0) return false;
    const reason = toReason(request && request.reason);
    const available = run.credits;
    if (available < amount) {
      this._emit('run:spendRejected', {
        credits: amount,
        available,
        reason,
      });
      return false;
    }
    const next = { ...run, credits: run.credits - amount };
    return this._commitRun(next, 'run:spent', {
      credits: amount,
      totalCredits: next.credits,
      reason,
    }, []);
  },

  /**
   * Commit a run-wallet purchase only when its authoritative world commit succeeds.
   * The callback is local to the sim owner; UI/worker commands carry data only. The callback may
   * return { ok: true, rollback } after creating the purchased object. A failed/reentrant commit
   * invokes rollback before returning and never publishes a debit.
   */
  purchase(request, commitWorld) {
    const run = this._liveRun();
    const receipt = (accepted, reason, credits = 0, totalCredits = run?.credits ?? 0) => Object.freeze({
      requestId: request && request.requestId,
      deviceId: request && typeof request.deviceId === 'string' ? request.deviceId : null,
      socketId: request && typeof request.socketId === 'string' ? request.socketId : null,
      accepted,
      reason,
      credits,
      totalCredits,
    });
    if (!run || run.kind !== 'survival' || !isSwarmRuleset(run.ruleset)) return receipt(false, 'phase_closed');
    const requestId = request && request.requestId;
    if (!Number.isSafeInteger(requestId) || requestId < 1) return receipt(false, 'invalid_request');
    const lifetime = runLifetime(run);
    if (!lifetime) return receipt(false, 'run_lifetime_missing');
    let ledger = lifetime.runPurchases;
    if (!ledger) {
      ledger = { highWatermark: 0, receipts: new Map(), committing: false };
      lifetime.runPurchases = ledger;
    }
    if (ledger.receipts.has(requestId)) return ledger.receipts.get(requestId);
    if (ledger.committing) return receipt(false, 'purchase_in_progress');
    if (requestId <= ledger.highWatermark) return receipt(false, 'stale_request');
    if (!['draft', 'refit'].includes(run.phase)) return receipt(false, 'phase_closed');
    const amount = toNonNegativeInt(request && request.credits);
    if (amount <= 0 || typeof commitWorld !== 'function') return receipt(false, 'invalid_purchase');
    ledger.highWatermark = requestId;
    if (run.credits < amount) {
      const rejected = receipt(false, 'insufficient_funds');
      rememberPurchaseReceipt(ledger, rejected);
      this._emit('run:purchaseResolved', rejected);
      return rejected;
    }

    ledger.committing = true;
    let worldCommit = null;
    let reason = 'world_commit_refused';
    try {
      worldCommit = commitWorld();
      if (!worldCommit || worldCommit.ok !== true) {
        reason = worldCommit && typeof worldCommit.reason === 'string' ? worldCommit.reason : reason;
        safeRollback(worldCommit);
        return cachePurchaseResult(this, ledger, receipt(false, reason));
      }
      // Spawn listeners run synchronously. They can end/replace the run or re-enter this API;
      // publish no debit unless the exact wallet record and lifecycle survived the callback.
      if (this.state.run !== run || runLifetime(this.state.run) !== lifetime
        || run.credits < amount || !['draft', 'refit'].includes(run.phase)) {
        reason = 'run_changed_during_purchase';
        safeRollback(worldCommit);
        return cachePurchaseResult(this, ledger, receipt(false, reason));
      }
      const next = { ...run, credits: run.credits - amount };
      if (!this._commitRun(next, 'run:spent', {
        credits: amount,
        totalCredits: next.credits,
        reason: toReason(request && request.reason) || 'swarm_fortify',
        requestId,
      }, [])) {
        reason = 'wallet_commit_failed';
        safeRollback(worldCommit);
        return cachePurchaseResult(this, ledger, receipt(false, reason));
      }
      const accepted = receipt(true, null, amount, next.credits);
      rememberPurchaseReceipt(ledger, accepted);
      this._emit('run:purchaseResolved', accepted);
      return accepted;
    } catch {
      safeRollback(worldCommit);
      return cachePurchaseResult(this, ledger, receipt(false, 'world_commit_failed'));
    } finally {
      ledger.committing = false;
    }
  },

  purchaseReceipt(requestId) {
    const run = this._liveRun();
    if (!run || run.kind !== 'survival' || !isSwarmRuleset(run.ruleset)
      || !Number.isSafeInteger(requestId) || requestId < 1) return null;
    const ledger = runLifetime(run)?.runPurchases;
    return ledger && ledger.receipts instanceof Map ? ledger.receipts.get(requestId) || null : null;
  },

  /**
   * Publish this wave's body count so a HUD can say "4 of 6 left" without reaching into the wave
   * owner's private cohort map.
   *
   * NOTE ON NAMING: `threatBudget` here is the number of BODIES the current wave plan will
   * materialize — not the recipe's abstract `threatBudget` difficulty figure in
   * src/data/survivalWaves.js, which never reaches state.run. The player-facing question is
   * "how many are left", so bodies is what this counts.
   */
  setThreat(request) {
    const run = this._writableRun(request);
    if (!run) return false;
    // Decide whether anything moves BEFORE taking a candidate: an unchanged request (the
    // common every-spawn repeat) costs no object and, once committed below, only primitives.
    let changed = false;
    for (const key of THREAT_COUNTER_KEYS) {
      if (!request || !Number.isFinite(request[key])) continue;
      if (run[key] !== toNonNegativeInt(request[key])) { changed = true; break; }
    }
    if (!changed) return false;
    const next = { ...run };
    for (const key of THREAT_COUNTER_KEYS) {
      if (!request || !Number.isFinite(request[key])) continue;
      next[key] = toNonNegativeInt(request[key]);
    }
    // No bus receipt: this is a per-wave counter a readout polls, not an event anyone acts on.
    // Emitting here would put a bus message on the same beat as every spawn and every death.
    const previous = this.state.run;
    bindRunLifetime(next, previous);
    this.state.run = next;
    if (!validateRunDelta(next, [], previous, this.state.tick).ok) {
      this.state.run = previous;
      return false;
    }
    return true;
  },

  /**
   * Append one immutable draft/refit record (CRU-016). This is the ONLY place a run modifier is
   * stored: the record is a note about what the player chose, never a live stat patch and never a
   * write into player.ownedShips[].fittings.
   */
  recordModifier(request) {
    const run = this._writableRun(request);
    if (!run) return false;
    const record = request && request.record;
    if (!record || typeof record !== 'object' || Array.isArray(record)) return false;
    const next = forkRun(run);
    if (!next) return false;
    const frozen = cloneRun(record);
    if (!frozen) return false;
    // New arrays, never a push: the live run's histories are append-only by contract, so the
    // previous object keeps the old list and the commit candidate gets the extended one.
    next.modifiers = run.modifiers.concat([frozen]);
    if (request.draft && typeof request.draft === 'object' && !Array.isArray(request.draft)) {
      const draft = cloneRun(request.draft);
      if (draft) next.draftHistory = run.draftHistory.concat([draft]);
    }
    return this._commitRun(next, 'run:modifierRecorded', {
      record: frozen,
      wave: Number.isInteger(request.wave) ? request.wave : null,
      modifierCount: next.modifiers.length,
    }, ['modifiers', 'draftHistory']);
  },

  // OVH-01a/01a2 — the Pilot Tree engine (design/overhaul/06 §2, 04 §3). Level-ups bank picks in
  // award(); the owner deals the hands at fixed moments (_dealPilotHand) and the screen asks
  // through intents (run:pilotCardRequested / run:pilotRerollRequested above). All randomness is
  // state.rng at owner-owned moments; one seed, one timing setting and one input script always
  // deal the same hands. Every mutation walks the same clone-validate-commit discipline as the
  // rest of the run. Free-function wrappers with the packet's signatures live at the module foot.

  /**
   * The owner's deal primitive: draw cards and publish run.pilot.offer. An empty draw opens NO
   * offer (OVH-01a2 step 2) — nothing eligible leaves the offer untouched (null after a fresh
   * deal moment) and the pick stays banked for the next moment to try again. Returns the card
   * ids, [] when nothing is eligible, or null when refused outright.
   */
  drawPilotOffer(state = this.state) {
    if (state !== this.state) return null;
    const run = this._pilotRun(state);
    if (!run) return null;
    const cards = this._drawPilotCards(state, run);
    if (!cards || cards.length === 0) return cards || null;
    const next = forkRun(run, 'pilot');
    if (!next) return null;
    next.pilot.offer = { cards, rerolls: 0 };
    const committed = this._commitRun(next, 'run:pilotOffered', {
      cards,
      banked: next.pilot.banked,
    }, ['pilot']);
    return committed ? cards : null;
  },

  /** Apply offer card `index`: the node joins the run, its branch gains the point, banked − 1. */
  choosePilotCard(state = this.state, index) {
    if (state !== this.state) return false;
    const run = this._pilotRun(state);
    if (!run) return false;
    if (!run.pilot.offer) {
      this._emit('run:pilotCardRejected', { index, reason: 'no_offer' });
      return false;
    }
    const cards = run.pilot.offer.cards;
    if (!Array.isArray(cards) || !Number.isInteger(index) || index < 0 || index >= cards.length) {
      this._emit('run:pilotCardRejected', { index, reason: 'invalid_index' });
      return false;
    }
    // A rare legendary card (fh2-feel-swarm-curve-12) is not a Pilot node: picking it spends the
    // banked pick and writes the same `swarm_legendary` run record the Bench sale used to write,
    // so every runtime effect reads one ledger. Held once per run, re-judged live like any card.
    const legendary = swarmLegendaryByOfferId(cards[index]);
    if (legendary) {
      if (!isSwarmRuleset(run.ruleset) || ownedSwarmLegendaryIds(run).includes(legendary.id)) {
        this._emit('run:pilotCardRejected', { index, nodeId: cards[index], reason: 'not_eligible' });
        return false;
      }
      const next = forkRun(run, 'pilot', 'modifiers');
      if (!next) return false;
      next.pilot.banked = Math.max(0, next.pilot.banked - 1);
      next.pilot.offer = null;
      const wave = Number.isInteger(run.wave) ? run.wave : 0;
      next.modifiers = (Array.isArray(next.modifiers) ? next.modifiers : []).concat([{
        kind: SWARM_LEGENDARY_RECORD_KIND,
        legendaryId: legendary.id,
        offerId: legendary.offerId,
        name: legendary.name,
        wave: Math.max(1, wave),
      }]);
      const committed = this._commitRun(next, 'run:pilotCardChosen', {
        nodeId: legendary.offerId,
        branch: null,
        legendaryId: legendary.id,
        banked: next.pilot.banked,
      }, ['pilot', 'modifiers']);
      if (committed) {
        // The boss trophy is spent by taking it: no second forced legendary this break.
        this._spendBossHand();
        this._emit('pilot:nodeTaken', {
          door: 'swarm',
          nodeId: legendary.offerId,
          name: legendary.name,
          branch: null,
          kind: 'legendary',
          entityId: this.state ? this.state.playerId : null,
        });
      }
      if (committed && next.pilot.banked > 0 && (this._handsThisBreak || 0) < this._handLimit) this._dealPilotHand();
      return committed;
    }
    const pickedId = cards[index];
    const card = getPilotCard(pickedId);
    // The offer may be stale — a bend taken mid-offer locks its siblings, and the live set may
    // have changed under a frozen hand — so the choose re-runs the same pure eligibility gate
    // the draw used rather than trusting the drawn list.
    const accepted = pickedId === SWARM_TUMBLER_OFFER.id
      ? this.registry?.get('survivalDraft')?.takeTumblerPilotOffer(cards)
      : card && isPilotCardEligible(card, run.pilot, pilotDoorForRun(run), run.ruleset);
    if (!accepted) {
      this._emit('run:pilotCardRejected', { index, nodeId: pickedId, reason: 'not_eligible' });
      return false;
    }
    // The equipment pick records its fit on the run before we consume the banked pick.
    const next = forkRun(this._pilotRun(state), 'pilot');
    if (!next) return false;
    const branch = card && card.kind !== 'evolution' ? card.branch : null;
    if (card) next.pilot.nodes.push(card.id);
    if (branch) {
      next.pilot.points[branch] = (next.pilot.points[branch] || 0) + 1;
    }
    next.pilot.banked = Math.max(0, next.pilot.banked - 1);
    next.pilot.offer = null;
    const committed = this._commitRun(next, 'run:pilotCardChosen', {
      nodeId: pickedId,
      branch,
      banked: next.pilot.banked,
    }, ['pilot']);
    if (committed && card) this._emitNodeTaken('swarm', card);
    if (committed && isSwarmRankCardId(pickedId)) {
      this._emit('run:primitiveRanked', { id: card.id, rank: pilotRankIn(next.pilot, card.id), total: swarmRankTotal(next) });
    }
    // Picking past the boss legendary spends the trophy: skipped is not carried to the
    // next hand. The flag dies only when the hand carrying it resolves — a pick from a
    // hand with no legendary in it (the carried hand taken before the boss break could
    // inject into it) leaves the trophy armed for the break's deal.
    if (committed && cards.some((id) => swarmLegendaryByOfferId(id))) this._spendBossHand();
    // Only a committed choice can shape the next hand.
    if (committed && next.pilot.banked > 0 && (this._handsThisBreak || 0) < this._handLimit) this._dealPilotHand();
    return committed;
  },

  /** Pay Scrap from the run purse and redraw the current offer (04 §3: re-roll costs Scrap). */
  rerollPilotOffer(state = this.state) {
    if (state !== this.state) return false;
    const run = this._pilotRun(state);
    if (!run) return false;
    if (isSwarmRuleset(run.ruleset) && run.wave === 1 && run.phase === 'draft') return false;
    if (!run.pilot.offer) {
      this._emit('run:pilotRerollRejected', { reason: 'no_offer' });
      return false;
    }
    // A reordered copy of this hand is never worth Scrap. Check without advancing rng.
    const fresh = pilotRedrawPool(state, run);
    if (!fresh.length) {
      this._emit('run:pilotRerollRejected', { reason: 'nothing_eligible' });
      return false;
    }
    if (!this.spend({ credits: PILOT_REROLL_SCRAP, reason: 'pilot_reroll' })) {
      // spend() already said why (run:spendRejected); this receipt names the pilot intent.
      const live = this._liveRun();
      this._emit('run:pilotRerollRejected', {
        reason: 'insufficient_credits',
        price: PILOT_REROLL_SCRAP,
        credits: live ? live.credits : 0,
      });
      return false;
    }
    // spend() published a fresh run object; redraw against the live one.
    const live = this._pilotRun(this.state);
    if (!live) return false;
    const cards = this._drawPilotCards(this.state, live, false, fresh);
    if (cards === null) return false;
    const next = forkRun(live, 'pilot');
    if (!next) return false;
    const rerolls = (live.pilot.offer && live.pilot.offer.rerolls || 0) + 1;
    next.pilot.offer = { cards, rerolls };
    const committed = this._commitRun(next, 'run:pilotOfferRerolled', {
      cards,
      rerolls,
      credits: PILOT_REROLL_SCRAP,
      totalCredits: next.credits,
    }, ['pilot']);
    return committed;
  },

  _emitNodeTaken(door, card) {
    this._emit('pilot:nodeTaken', {
      door,
      nodeId: card.id,
      name: card.name,
      branch: card.kind === 'evolution' ? null : card.branch,
      kind: card.kind === 'evolution' ? 'evolution' : card.tier === 'capstone' ? 'capstone' : 'node',
      entityId: this.state ? this.state.playerId : null,
    });
  },

  // ── Adventure's Pilot Tree (progression lead 2026-11-20) ───────────────────────────────────
  // The saved record lives on state.player.pilot. Nothing here draws from state.rng: Adventure
  // chooses from the full tree by node id, so no deal moment exists.

  /** True when Adventure owns the pilot right now (no Swarm or lab run is live). */
  _adventureDoorOpen() {
    const state = this.state;
    if (!state || !state.player) return false;
    const run = state.run;
    return !(run && run.kind && run.kind !== 'adventure' && run.phase && run.phase !== 'inactive');
  },

  /** XP from the world's sources; banks a point per level and announces the level-up beat. */
  awardAdventureXp(request) {
    if (!this._adventureDoorOpen()) return false;
    const xp = Math.min(ADVENTURE_XP_AWARD_CAP, toNonNegativeInt(request && request.xp));
    if (xp <= 0) return false;
    const raw = this.state.player.pilot;
    const before = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : null;
    const previousXp = toNonNegativeInt(before?.xp);
    const previousLevel = adventureLevelForXp(previousXp);
    const next = normalizeAdventurePilot({ ...before, xp: previousXp + xp });
    // Ordinary kill XP is not a refit. Keep the published build identities
    // unless normalization actually repaired a legacy or malformed record.
    if (samePilotValue(before?.nodes, next.nodes)) next.nodes = before.nodes;
    if (samePilotValue(before?.fitted, next.fitted)) next.fitted = before.fitted;
    this.state.player.pilot = next;
    this._emit('pilot:xpAwarded', {
      xp,
      totalXp: next.xp,
      level: next.level,
      source: typeof request.source === 'string' ? request.source : null,
      label: typeof request.label === 'string' ? request.label : null,
    });
    if (next.level > previousLevel) {
      this._emit('pilot:levelUp', {
        door: 'adventure',
        level: next.level,
        previousLevel,
        banked: next.banked,
        entityId: this.state.playerId,
      });
      // The beat in words: it never opens anything over the fight; the point waits on the tree.
      this._emit('toast', {
        text: `Level ${next.level}: ${next.banked === 1 ? 'a point' : next.banked + ' points'} to spend (T)`,
        kind: 'good',
        ttl: 4,
      });
    }
    return true;
  },

  /** Settle a cleared episode once, through the Adventure pilot's fitted-rank owner. */
  grantEpisodeRank(payload, atBerth = false) {
    if (!this._adventureDoorOpen()) return false;
    const row = ADVENTURE_EPISODES.find((episode) => episode.id === payload?.id);
    const receipt = this.state.missions?.episodes?.[row?.id];
    if (!row?.rewardItemId || receipt?.clearedAt == null || receipt.rankRewarded !== false) return false;
    if (!atBerth && payload.clearedAt !== receipt.clearedAt) return false;
    const id = Object.keys(SWARM_RANK_TRAITS).find(key => SWARM_RANK_TRAITS[key] === row.rewardItemId);
    if (!id) return false;
    const gained = this._fitAdventureRank(id);
    receipt.rankRewarded = true;
    // INHERIT-CASH reconcile: a rank deferred to the berth can find the pilot capped
    // by then (the clear quoted below-cap, other grants filled the stack since). The
    // improvement is then impossible, so the one-payment rule pays the salvage
    // substitute instead — once, and only when the purse was already claimed at the
    // base amount (a ranked-at-clear purse can never reach this branch, and a
    // salvage-at-clear purse already consumed the rank above).
    if (!gained && row.salvageCr > 0 && receipt.purseClaimed === true) {
      this._emit('economy:grantCredits', { amount: row.salvageCr, reason: `episode:${row.id}:salvage` });
    }
    return true;
  },

  // A fitted copy and a trained copy share one limit. The mission or episode
  // owner has already accepted the one-time receipt before it calls here.
  _fitAdventureRank(id) {
    const pilot = normalizeAdventurePilot(this.state.player.pilot);
    const learned = effectivePilotRank(pilot, id) < swarmRankCapFor(id);
    if (learned) pilot.fitted[id] = (pilot.fitted[id] || 0) + 1;
    const mind = id === SWARM_RANK_WIDE_ID || id === SWARM_RANK_MIND_ID;
    if (mind && !pilot.granted.includes(TELEKINESIS_NODE_ID)) {
      // A pilot who bought the root early gets that point back. Keeping
      // the root through respec makes the story gift usable on every hull.
      if (!pilot.nodes.includes(TELEKINESIS_NODE_ID)) {
        pilot.nodes.push(TELEKINESIS_NODE_ID);
        pilot.points.conjurer = (pilot.points.conjurer || 0) + 1;
      }
      pilot.granted.push(TELEKINESIS_NODE_ID);
    }
    this.state.player.pilot = normalizeAdventurePilot(pilot);
    return learned;
  },

  fitStoryGrip(stepId) {
    if (!this._adventureDoorOpen() || (stepId !== 'nest' && stepId !== 'foreman' && stepId !== 'infested')) return '';
    const wide = stepId === 'nest';
    const gained = this._fitAdventureRank(wide ? SWARM_RANK_WIDE_ID : SWARM_RANK_MIND_ID);
    if (!gained) {
      const amount = ADVENTURE_HOUR_ONE_OFFERS.twinMount.station_helios.price;
      this._emit('economy:grantCredits', { amount, reason: 'story:grip:' + stepId });
      return ' Grip at capacity. Sold the spare filament for ' + amount + ' CR.';
    }
    if (wide) return ' The knot grew through your stick. Wide Mind holds ' + telekinesisMaxBoxes(this.state) + ' boxes per throw.';
    const seconds = telekinesisRechargeS(telekinesisLevelFor(this.state));
    return ' Strong Mind fitted. Try throwing the 180t yard ballast again. Recharge ' + seconds + 's.';
  },

  /** Spend a banked point on any open node of the full tree (Adventure chooses by id). */
  takeAdventureNode(nodeId) {
    if (!this._adventureDoorOpen()) return false;
    const pilot = normalizeAdventurePilot(this.state.player.pilot);
    const card = getPilotCard(nodeId);
    if (pilot.banked <= 0) {
      this._emit('pilot:nodeRejected', { nodeId, reason: 'no_points' });
      return false;
    }
    if (!card || !isPilotCardEligible(card, pilot, 'adventure')) {
      this._emit('pilot:nodeRejected', { nodeId, reason: 'not_open' });
      return false;
    }
    pilot.nodes.push(card.id);
    if (card.kind !== 'evolution') pilot.points[card.branch] = (pilot.points[card.branch] || 0) + 1;
    this.state.player.pilot = normalizeAdventurePilot(pilot);
    this._emitNodeTaken('adventure', card);
    return true;
  },

  /** Reset paid tree choices at a station. Migrated skills and bought hardware stay fitted. */
  respecAdventurePilot() {
    if (!this._adventureDoorOpen()) return false;
    const state = this.state;
    const docked = !!((state.player.flags && state.player.flags.docked) || (state.ui && state.ui.docked));
    const pilot = normalizeAdventurePilot(state.player.pilot);
    if (!docked) { this._emit('pilot:respecRejected', { reason: 'not_docked' }); return false; }
    const { next, refunded, fee } = adventureRespecQuote(pilot);
    if (!refunded) { this._emit('pilot:respecRejected', { reason: 'nothing_to_refund' }); return false; }
    const credits = Math.round(Number(state.player.credits) || 0);
    let applied = false;
    const req = {
      amount: fee, reason: 'pilot_respec', requireFull: true, expectedCredits: credits,
      commit: () => {
        state.player.pilot = next;
        applied = true;
        return true;
      },
      result: false,
    };
    // The economy is the credits writer: the exact-charge request runs our commit only when the
    // full fee is there.
    if (this.bus) this.bus.emit('economy:chargeCredits', req);
    if (req.result !== true || !applied) {
      if (applied) state.player.pilot = pilot; // never refund without the fee
      this._emit('pilot:respecRejected', { reason: 'insufficient_credits', fee, credits });
      return false;
    }
    const receipt = { fee, refunded, retainedRanks: { ...next.fitted } };
    this._emit('pilot:respecced', receipt);
    this._emit('toast', {
      kind: 'good', ttl: 4,
      text: `Returned ${refunded} ${pluralWord(refunded, 'point')} · Fitted gear stays yours`,
    });
    return receipt;
  },

  /** A live, pilot-bearing run object, or null. Adventure and terminal runs never qualify. */
  _writableRun(request) {
    const run = this._liveRun();
    if (!run || run.kind === 'adventure') return null;
    if (run.phase === 'inactive' || run.phase === 'ended' || run.phase === 'victory') return null;
    if (request?.runToken != null && request.runToken !== run.retireToken) return null;
    return run;
  },

  _acceptsHandIntent(request) {
    const run = this._writableRun(request);
    if (!run || !isSwarmRuleset(run.ruleset)) return !!run;
    // A redeal can use the very same three cards. Bind a queued press to the
    // hand that was on screen, including its remaining picks and paid rerolls.
    return run.phase === 'draft' && run.telemetry?.deferredHandWave !== run.wave
      && (request?.wave == null || request.wave === run.wave)
      && (request?.banked == null || request.banked === run.pilot?.banked)
      && (request?.rerolls == null || request.rerolls === run.pilot?.offer?.rerolls);
  },

  _pilotRun(state) {
    if (state !== this.state) return null;
    const run = this._writableRun();
    if (!run) return null;
    if (!run.pilot || typeof run.pilot !== 'object' || Array.isArray(run.pilot)) return null;
    return run;
  },

  /**
   * CX-144's three choosing rules, deterministic on the run's own rng:
   *  1. the deepest branch is reserved a card once it holds more than two points (Swarm);
   *  2. a different branch that partners the live build is reserved a card — the build is read
   *     from the pilot record and the hardware actually fitted, and the partner table is the
   *     named evolutions' two-branch pairs (CX-022's build table in code);
   *  3. the wild slot is weighted toward the branches/verbs the run has not used yet, not toward
   *     the branch it has poured points into. A branch already on the table this hand is treated
   *     as used for the wild slot too, so the three cards spread rather than repeat one direction.
   * Fewer than three come back when eligibility runs short; [] when nothing is eligible; null
   * only when the state carries no seeded rng stream (deterministic runs draw deterministically
   * or not at all). The wild slot can carry the Tumbler at the round-four break, a forced
   * legendary at the round-five boss break, or a rare legendary from round six.
   */
  _drawPilotCards(state, run, earned = false, redraw = null) {
    const pilot = run.pilot;
    const rng = luckStream(run, `hand:${run.wave}:${pilot?.nodes?.length}:${pilot?.banked}:${redraw ? (pilot.offer?.rerolls || 0) + 1 : 0}`)
      || (state && typeof state.rng === 'function' ? state.rng : null);
    if (!rng) return null;
    const door = pilotDoorForRun(run);
    const eligible = redraw || runPilotCardPool(state, run);
    if (eligible.length === 0) return [];
    const regularEligible = eligible.filter((card) => !card.wildOnly);
    const pickedIds = [];
    const drawFrom = (pool) => {
      if (pool.length === 0) return;
      pickedIds.push(pool[Math.floor(rng() * pool.length)].id);
    };
    const branchOf = (id) => {
      const card = getPilotCard(id);
      return card && card.kind !== 'evolution' ? card.branch : null;
    };

    // Swarm's rank-up slot (owner ruling 12-08): one card of every hand takes something the pilot
    // already holds one rank further (+1 Shot, Bounce, Pierce, Flame, Knockback, Plating, Strong
    // Mind stack to rank 3). The first gun slot goes to +1 Shot on compatible guns.
    // An earned hand can also advance a named build. A paid redraw starts from
    // the remaining pool, with the boss reward still reserved.
    if (isSwarmRuleset(run.ruleset)) {
      const heldRanked = eligible.filter((card) => isSwarmRankCardId(card.id) && pilotRankIn(pilot, card.id) > 0);
      const choices = earned ? pilot?.nodes : null;
      const replyTo = choices?.length === 1 ? choices[0] : null;
      const firstHand = !Array.isArray(pilot?.nodes) || pilot.nodes.length === 0;
      const shot = eligible.find((card) => card.id === SWARM_RANK_SHOT_ID);
      // The deal (fh2-x-god-deck): the first earned hand is the run's three verbs, one card each —
      // the gun (+1 Shot), the rope (Long Reel) and one seeded Mind card (Strong Mind or Wide
      // Mind). The paid reroll, a checkpoint's opening draft and later rewards stay on the full
      // pool; if any of the three is not eligible the ordinary rules deal. Never grant a rank here.
      if (firstHand && shot && run.wave === 1 && run.phase === 'draft' && !pilot.offer && !this._openingDraft) {
        const reel = regularEligible.find(card => card.id === SWARM_RANK_LONG_REEL_ID);
        const mind = regularEligible.filter(card => card.id === SWARM_RANK_MIND_ID || card.id === SWARM_RANK_WIDE_ID);
        if (reel && mind.length) {
          pickedIds.push(shot.id, reel.id);
          drawFrom(mind);
          return preferLiveGuns(state, run, pickedIds, regularEligible, pickedIds.length);
        }
      }
      if (firstHand && shot) pickedIds.push(shot.id);
      else {
        // The third earned hand lets the pilot try the new trick at rank two.
        // Look back through committed choices, skipping bends and capped cards.
        // The same seeded draw still pays for this slot, including a single choice.
        let echo;
        if (choices?.length === 2) {
          echo = heldRanked.find(card => card.id === choices[1])
            ?? heldRanked.find(card => card.id === choices[0]);
        }
        drawFrom(echo ? [echo] : heldRanked);
      }
      // The partner slot: a card that composes with the ranked card held most, so
      // combinations are nudged. Falls through to the branch rule below when no partner is open.
      let anchor = null;
      let anchorRank = 0;
      for (const id of swarmRankCardIds()) {
        const rank = pilotRankIn(pilot, id);
        if (rank > anchorRank) { anchor = id; anchorRank = rank; }
      }
      // The first Shot reply teaches a trajectory change. Later hands can
      // also offer the shield response or the rank that completes Hailstorm.
      const pairs = anchor ? eligible.filter(card => !pickedIds.includes(card.id)
        && (replyTo !== SWARM_RANK_SHOT_ID || card.id === SWARM_RANK_BOUNCE_ID || card.id === SWARM_RANK_PIERCE_ID)
        && partnersAfterPick(pilot, card.id).some(p => p.id === (replyTo ?? anchor))) : [];
      // Keep a finished build on the table. A pilot can take the boss trophy now
      // and the evolution next time. A paid redraw still buys a fresh hand.
      const finishes = redraw ? [] : eligible.filter(card => card.kind === 'evolution');
      if (finishes.length) {
        if (!pickedIds.length) {
          const deep = deepestPilotBranch(pilot, door);
          const held = regularEligible.filter(card => card.branch === deep);
          drawFrom(held.length ? held : regularEligible.filter(card => card.branch));
        }
        const investment = card => card.requires.reduce((total, id) => total + pilot.points[id], 0);
        const best = Math.max(...finishes.map(investment));
        drawFrom(finishes.filter(card => investment(card) === best));
      } else if (earned) {
        // A capped gun can otherwise keep dealing its own partners all round.
        // Offer a way to finish the branch the pilot is building toward. A
        // rank-up for that branch already does the job, leaving the slot free.
        const routes = pilotEvolutionRoutes(pilot, door).filter(route =>
          regularEligible.some(card => card.branch === route.branch));
        if (routes.length) {
          // At the cap keep a pair in the invested branch when possible.
          if (!pickedIds.length) {
            const deep = deepestPilotBranch(pilot, door);
            const mates = pairs.filter(card => card.branch === deep);
            drawFrom(mates.length ? mates : regularEligible.filter(card => card.branch === deep));
          }
          const left = Math.min(...routes.map(route => route.left));
          const close = [...new Set(routes.filter(route => route.left === left).map(route => route.branch))];
          if (!close.includes(branchOf(pickedIds[0]))) {
            // Give equally close branches a turn. Drawing across all their cards
            // instead lets the large Powers pool crowd out the small Rope pool.
            const branch = close[pilotTotalPoints(pilot) % close.length];
            drawFrom(regularEligible.filter(card => card.branch === branch));
          }
        }
      }
      if (!finishes.length && pickedIds.length < 2) {
        drawFrom(pairs.filter(card => !pickedIds.includes(card.id)));
      }
    }

    // Rule 1 — the deepest branch (Swarm only once more than two points are invested). When no
    // branch is reserved, rule 2 draws first so the "otherwise any" card can never steal the
    // only synergy branch; the untouched fallback below then supplies the first card.
    const deepest = deepestPilotBranch(pilot, door);
    const swarm = isSwarmRuleset(run.ruleset);
    const deepestHeld = deepest && Number.isInteger(pilot?.points?.[deepest]) ? pilot.points[deepest] : 0;
    if (deepest && pickedIds.length === 0 && (!swarm || deepestHeld > 2)) {
      drawFrom(regularEligible.filter((card) => card.branch === deepest));
    }

    // Rule 2 — the other half of the CURRENT build. Current means the pilot record plus the
    // hardware actually fitted: a module sold or stripped earlier this run is not one of the
    // player's guns now. Rule 3 below adds the run's modifier notes back for "used this run".
    const liveFittings = livePilotFittings(state);
    const currentBuildBranches = pilotBuildBranchIds(pilot, liveFittings);
    const usedBuildBranches = pilotBuildBranchIds(pilot, liveFittings, run.modifiers);
    const synergyBranches = pilotSynergyBranches(currentBuildBranches, swarm);
    if (pickedIds.length < 2) {
      const firstBranch = pickedIds.length > 0 ? branchOf(pickedIds[0]) : null;
      const differentBranch = (card) => card.branch && card.branch !== firstBranch
        && !pickedIds.includes(card.id);
      const synergyPool = synergyBranches.length > 0
        ? regularEligible.filter((card) => differentBranch(card) && synergyBranches.includes(card.branch))
        : [];
      if (synergyPool.length > 0) {
        drawFrom(synergyPool);
      } else {
        // No partner is open (a fresh pilot, or every partner already used): keep the pivot
        // possible from an untouched branch, exactly as the draw did before CX-144.
        const untouched = new Set(untouchedPilotBranches(pilot, door));
        drawFrom(regularEligible.filter((card) => differentBranch(card) && untouched.has(card.branch)));
      }
    }

    // Rule 3 — the wild card. The used set is every branch the run has spoken — current build
    // plus any earlier modifier note — and every branch already on the table, so the nudge
    // points at verbs the run has neither used nor just been shown.
    const usedForWild = new Set(usedBuildBranches);
    for (const id of pickedIds) {
      const card = getPilotCard(id);
      if (!card) continue;
      if (card.kind === 'evolution') {
        for (const branch of card.requires) usedForWild.add(branch);
      } else if (card.branch) {
        usedForWild.add(card.branch);
      }
    }
    // fh2-feel-swarm-curve-12 — from the round-6 break the wild slot can instead carry a rare
    // legendary (1-in-3, never one the run holds). `run.wave` here is the round just cleared:
    // the hand is dealt entering `draft`, before the next wave is planned. The legendary takes
    // the last slot, so the weighted wild fills only the slots before it.
    // fh2-feel-swarm-curve-34 — at the round-5 boss break the same slot is forced: the
    // boss-clear flag (`swarm:bossDown` at the first boss round) spends its chance roll. The
    // flag is cleared by the pick that follows the hand, so a re-roll keeps the trophy and a
    // skipped legendary is never carried into another hand. A boss hand sent away with Later
    // and re-rolled at a later break keeps the trophy too: the hand being redrawn already
    // carries it, and a re-roll does not resolve the hand.
    const carriedBossLegendary = !!(run.pilot && run.pilot.offer && Array.isArray(run.pilot.offer.cards)
      && run.pilot.offer.cards.some((id) => swarmLegendaryByOfferId(id)));
    const bossReward = this._bossLegendaryPending === true
      && isSwarmRuleset(run.ruleset)
      && (carriedBossLegendary
        || (Number.isInteger(run.wave) && run.wave === SWARM_BOSS_FIRST));
    let legendaryOfferId = this._openingDraft ? null
      : drawSwarmLegendaryForHand(run, rng, bossReward ? { forced: true } : undefined);
    if (redraw && legendaryOfferId && pilot.offer.cards.includes(legendaryOfferId)) {
      const held = ownedSwarmLegendaryIds(run);
      const other = SWARM_ROOM_LEGENDARIES.filter(row => !held.includes(row.id) && row.offerId !== legendaryOfferId);
      legendaryOfferId = other.length ? other[Math.floor(rng() * other.length)].offerId
        : bossReward ? legendaryOfferId : null;
    }
    const tumblerOfferId = !this._handsThisBreak || pilot.offer?.cards.includes(SWARM_TUMBLER_OFFER.id)
      ? this._roundFourTumblerOfferId(run)
      : null;
    const wildOfferId = legendaryOfferId || tumblerOfferId;
    const pilotCardsWanted = wildOfferId ? 2 : 3;
    // Two unrelated investments can strand a run. On alternate earned
    // hands make the third slot a way out, preferring a shared partner
    // (Ghost + Gunner can both use Conjurer). Never displace a trophy.
    if (earned && swarm && !wildOfferId && pickedIds.length === 2 && pilotTotalPoints(pilot) % 2 === 0) {
      const held = Object.keys(pilot.points).filter(id => pilot.points[id] > 0 && PILOT_BUILD_PARTNERS[id]?.length);
      if (held.length === 2 && !PILOT_BUILD_PARTNERS[held[0]].includes(held[1])) {
        const [a, b] = held.map(id => PILOT_BUILD_PARTNERS[id]);
        const bridges = regularEligible.filter(card => !pickedIds.includes(card.id)
          && (a.includes(card.branch) || b.includes(card.branch)));
        const both = bridges.filter(card => a.includes(card.branch) && b.includes(card.branch));
        drawFrom(both.length ? both : bridges);
      }
    }
    const wildStart = pickedIds.length;
    while (pickedIds.length < pilotCardsWanted) {
      const rest = eligible.filter((card) => !pickedIds.includes(card.id));
      if (rest.length === 0) break;
      const total = rest.reduce((sum, card) => sum + pilotWildCardWeight(card, usedForWild), 0);
      let roll = rng() * total;
      let choice = rest[rest.length - 1];
      for (const card of rest) {
        roll -= pilotWildCardWeight(card, usedForWild);
        if (roll < 0) { choice = card; break; }
      }
      pickedIds.push(choice.id);
    }
    if (redraw && pickedIds.length < pilotCardsWanted) {
      const legal = runPilotCardPool(state, run);
      for (const id of pilot.offer.cards) {
        if (pickedIds.length >= pilotCardsWanted) break;
        if (legal.some(card => card.id === id) && !pickedIds.includes(id)) pickedIds.push(id);
      }
    }
    if (wildOfferId && pickedIds.length < 3) pickedIds.push(wildOfferId);
    return preferLiveGuns(state, run, pickedIds, eligible, wildStart);
  },

  /**
   * fh2-feel-swarm-curve-34 — the boss-clear flag. swarmJuice owns the `swarm:bossDown`
   * receipt (`{ name, wave }`); only the FIRST boss round arms the forced legendary, and only
   * for a live Swarm run. The flag dies with the pick after the boss hand (choosePilotCard)
   * and with the wave itself: the draw only forces while `run.wave` is still that round, so a
   * checkpoint or resumed run parked on round 5 without a boss kill this run deals no trophy.
   */
  _onBossDown(payload) {
    if (!payload || payload.wave !== SWARM_BOSS_FIRST) return;
    const run = this._writableRun(payload);
    if (!run || run.wave !== payload.wave || !isSwarmRuleset(run.ruleset)) return;
    this._bossLegendaryPending = true;
    // The trophy is owed to the run, so a quit before the pick does not lose it.
    if (run.telemetry) run.telemetry.bossHandOwed = true;
  },

  _spendBossHand() {
    this._bossLegendaryPending = false;
    if (this.state.run?.telemetry) delete this.state.run.telemetry.bossHandOwed;
  },

  _roundFourTumblerOfferId(run) {
    if (!isSwarmRuleset(run.ruleset) || run.phase !== 'draft' || run.wave !== SWARM_TUMBLER_OFFER.fromWave) return null;
    return this.registry?.get('survivalDraft')?.tumblerPilotOffer()?.id ?? null;
  },

  /** Later carries a hand into the next break, where it can gain the break's special wild card. */
  _refreshCarriedHandWildSlot(run) {
    const cards = run?.pilot.offer?.cards;
    if (!cards?.length || run.pilot.banked <= 0 || !isSwarmRuleset(run.ruleset)) return false;
    let offerId = this._roundFourTumblerOfferId(run);
    if (this._bossLegendaryPending === true && run.wave === SWARM_BOSS_FIRST
      && !cards.some((id) => swarmLegendaryByOfferId(id)) && typeof this.state.rng === 'function') {
      offerId = drawSwarmLegendaryForHand(run, luckStream(run, `carried:${run.wave}`) || this.state.rng, { forced: true });
    }
    if (!offerId || cards.includes(offerId)) return false;
    const nextCards = [...cards];
    if (nextCards.length < 3) nextCards.push(offerId);
    else nextCards[nextCards.length - 1] = offerId;
    const next = forkRun(run, 'pilot');
    if (!next) return false;
    next.pilot.offer = {
      cards: nextCards,
      rerolls: Number.isInteger(run.pilot.offer.rerolls) ? run.pilot.offer.rerolls : 0,
    };
    return this._commitRun(next, 'run:pilotOffered', {
      cards: nextCards,
      banked: next.pilot.banked,
    }, ['pilot']);
  },

  /**
   * OVH-01a2 — the fixed deal moments. Called right after a level-up commit that banked a pick
   * and right after a choose commits while picks still wait: deals a fresh hand only when no
   * offer is open and a pick is banked. An empty draw (nothing eligible, or nothing live) opens
   * no offer and keeps the pick banked — the next deal moment tries again. Nothing outside the
   * owner deals; a display preference can never change when (or from which state.rng draws) a
   * hand is dealt.
   */
  _dealPilotHand() {
    const run = this._pilotRun(this.state);
    if (!run || run.pilot.offer || run.pilot.banked <= 0) return false;
    // With one level per round the second pick usually comes at the NEXT break.
    // Read the committed choice from the pilot so a save between rounds works too.
    const cards = this._drawPilotCards(this.state, run, !this._openingDraft);
    if (!cards || cards.length === 0) return false;
    const next = forkRun(run, 'pilot');
    if (!next) return false;
    next.pilot.offer = { cards, rerolls: 0 };
    const dealt = this._commitRun(next, 'run:pilotOffered', {
      cards,
      banked: next.pilot.banked,
    }, ['pilot']);
    if (dealt) this._handsThisBreak = (this._handsThisBreak || 0) + 1;
    return dealt;
  },

  _onExitToMenu(payload) {
    const run = this._liveRun();
    if (!run) return;
    if (run.kind !== 'adventure' && run.phase !== 'inactive') {
      const tick = this.state && Number.isFinite(this.state.tick) ? this.state.tick : 0;
      this.end({
        outcome: 'aborted',
        reason: payload && payload.source != null ? payload.source : 'exit_to_menu',
        tick,
      });
    }
    this.state.run = createRunState();
  },

  /** Idempotent twin of the v25->26 grant: every Building skill covering a machine kind already
   *  built on a claim is held (free), so a loaded board never shrinks. */
  _grantBuiltMachineSkills() {
    const state = this.state;
    const byId = state && state.sites && state.sites.byId;
    if (!state || !state.player || !byId || typeof byId !== 'object') return;
    const built = [];
    for (const site of Object.values(byId)) {
      for (const m of (site && Array.isArray(site.machines) ? site.machines : [])) if (m && m.defId) built.push(m.defId);
    }
    const grant = builderSkillsCovering(built);
    if (!grant.length) return;
    const pilot = normalizeAdventurePilot(state.player.pilot);
    let changed = false;
    for (const id of grant) {
      if (pilot.nodes.includes(id)) continue;
      pilot.nodes.push(id);
      pilot.granted.push(id);
      pilot.points.builder = (pilot.points.builder || 0) + 1;
      changed = true;
    }
    if (changed) state.player.pilot = normalizeAdventurePilot(pilot);
  },

  _onSaveLifecycle() {
    if (!this.state) return;
    this.state.run = createRunState();
  },

  // `copiedKeys` names the sub-records this commit path copied (forkRun). Those are the only
  // records a fork path can have written, so the deep non-JSON walk visits just them; every
  // other record is shared with the previous run, already validated at its own commit. Phase
  // paths clone the whole run and pass nothing, keeping the full validation.
  _commitRun(next, event, payload, copiedKeys) {
    const previous = this.state.run;
    bindRunLifetime(next, event === 'run:started' ? null : previous);
    this.state.run = next;
    const verdict = Array.isArray(copiedKeys)
      ? validateRunDelta(next, copiedKeys, previous, this.state.tick)
      : validateRunState(next);
    if (!verdict.ok) {
      this.state.run = previous;
      return false;
    }
    if (event) this._emit(event, payload);
    return true;
  },

  _emit(event, payload) {
    if (this.bus && typeof this.bus.emit === 'function') this.bus.emit(event, payload);
  },

  _hasRunField() {
    return !!(this.state && Object.prototype.hasOwnProperty.call(this.state, 'run'));
  },

  _liveRun() {
    if (!this.state) return null;
    const run = this.state.run;
    if (!run || typeof run !== 'object') return null;
    if (!validateRunStateForTick(run, this.state.tick).ok) return null;
    return run;
  },
};

// OVH-01a free-function API with the packet's signatures. The run owner must be initialized on
// the same state (single writer): a foreign or uninitialized state is refused — null/false —
// rather than mutated blind. OVH-01a2: these are owner seams — the run itself deals at its fixed
// moments and the screen asks through the run:pilot*Requested intents; nothing outside the owner
// (and its tests) calls drawPilotOffer.
export function drawPilotOffer(state) {
  return runSession.drawPilotOffer(state);
}

export function choosePilotCard(state, index) {
  return runSession.choosePilotCard(state, index);
}

export function rerollPilotOffer(state) {
  return runSession.rerollPilotOffer(state);
}
