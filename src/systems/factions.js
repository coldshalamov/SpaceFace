// Factions & reputation system (ARCHITECTURE Â§0.6 single-writer, Â§0.9 scale, Â§3.10 state,
// Â§4.4 master event table; design/specs/06-factions-reputation.md formulas).
//
// SOLE WRITER of state.factions[id].rep â€” every change funnels through applyRep(), which clamps,
// applies diminishing returns near the caps, recomputes tier + aggro flag, fires faction:repChanged,
// and runs (non-recursive) cross-faction spillover via the FACTION_META relations matrix.
//
// Also owns state.conflicts[pairKey] (dynamic inter-faction war) and writes
// state.world.sectors[id].owner on war resolution (Â§0.6). Pure-data deps only (no 'three').
import { isRunSealed } from '../core/runSeal.js';
import { entityIndexObject } from '../core/entityIndexRead.js';
import { FACTION_META, FACTION_BY_ID } from '../data/factions.js';
import { NEW_GAME } from '../data/newGameDefaults.js';
import { CONTESTED_SECTOR_BY_PAIR, contestedSectorForPair } from '../data/conflictZones.js';
import { SECTORS, SECTOR_BY_ID, stationGrowthLadderFor } from '../data/sectors.js';
import { KillCause, compactKillCausality } from '../combat/killCausality.js';
import { forEachLivingWorldActor } from '../world/livingWorldViews.js';
import { activeTreatyBetween, treatyForFlag } from '../data/factionTreaties.js';
import { NINER_BASTION } from '../data/sectorVisualProfiles.js';
import { sectorLocalToGlobalForSector } from '../data/sectorCoordinates.js';
import { makeEnemySpawnSpec } from './enemySpawnSpec.js';
import { claimLightKills, wholeShare } from '../combat/rewardEligibility.js';
import { trySpawn } from '../core/warnDedup.js';

// â”€â”€ Tiers (Â§0.9 / spec): 9 named bands across -1000..+1000, evaluated highâ†’low. â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
const TIERS = [
  { name: 'Hero',        min: 700 },
  { name: 'Allied',      min: 400 },
  { name: 'Trusted',     min: 150 },
  { name: 'Accepted',    min: 30 },
  { name: 'Neutral',     min: -29 },
  { name: 'Disliked',    min: -149 },
  { name: 'Hostile',     min: -399 },
  { name: 'Hated',       min: -699 },
  { name: 'Sworn Enemy', min: -1000 },
];

const AGGRO_THRESHOLD = -150; // rep <= this â†’ attack-on-sight + dock lockout (spec)
const WITNESS_RANGE = 1200;   // wu â€” hostile acts only count rep if a faction unit is within range
const SPILL_CAP = 8;          // per-event spillover magnitude clamp (spec)
const KILL_BASE = -25;        // base rep for killing a faction ship (spec REP_ACTIONS)
const KILL_CLASS_MULT = { scout: 0.6, fighter: 1.0, gunship: 1.5, frigate: 2.0, capital: 2.5 };
const ENEMY_KILL_BONUS = 6;   // killing a faction's rival nudges that rival's enemies up (spec)
// Collision kills are reckless endangerment in the law's ledger, and the faction reads them the
// same way: a slammed hull costs standing, but materially less than a deliberate gunshot murder.
const COLLISION_REP_MULT = 0.4;
const COLLISION_KILL_CAUSES = new Set([KillCause.TERRAIN_COLLISION, KillCause.SHIP_COLLISION]);
function isCollisionKillCause(cause) { return COLLISION_KILL_CAUSES.has(cause); }
const LAW_TRUTH_CAP = 32;          // bounded per-tick adjudication receipts (victimId -> truth)
const DISCOVERY_REP_LEDGER_CAP = 64; // reportIds already answered with a rep hit
const KILL_STANDING_CAP = 64; // victim ids whose direct hit and rival bonus already fired once
// WF-09 â€” the register keeps the deeds. Bounded per-faction ring of standing receipts the
// Standing & Relations tab reads back ("distress rescue Â· +20 Â· 2 h ago"). The clock never
// enters it: decay and baseline seeding move the number without being something the player did.
const REP_HISTORY_CAP = 6;
// One open standing loss per law cause. Paying that restitution returns this stored delta
// and no other. Cap keeps a long campaign from growing the record without bound.
const CAUSE_LOSS_CAP = 32;

// Conflict / war tuning (spec Formulas) â€” kept simple but present.
const WAR_THRESHOLD = 75;     // tension >= this â†’ 'war'
const TENSE_THRESHOLD = 40;   // tension >= this â†’ 'tense'
const FLIP_THRESHOLD = 100;   // |cumulative momentum| beyond this flips the contested sector
const PLAYER_WEIGHT = 25;     // playerLean contribution to war momentum
// V2 Â§24: faction power imbalance contributes to war momentum too, so NPC-vs-NPC wars can resolve
// without the player. Weighted lower than the player's direct lean (the player should still feel
// impactful) but high enough that a real power gap flips a sector over a few days of grinding.
const POWER_WEIGHT = 0.9;

// PQ-170.00 â€” fronts you can tilt. A kill ON the contested sector of a warring pair is a front
// action, not background noise: it leans harder than a remote gank and banks real momentum that
// resolves on the next war tick (or immediately, while the front is already hot). Blockade kills
// strangle a lane's logistics hulls; siege kills break bastion-class hulls; a thrown mass or a
// slam the player caused reads as the wrecking-ball verb the packet names.
const FRONT_KILL_LEAN = 0.15;     // contested-sector kill lean gain (remote kills stay at 0.1)
const FRONT_KILL_TENSION = 0.5;   // a front action keeps the front hot
const FRONT_KILL_MOMENTUM = 6;    // base momentum banked per contested-sector kill
const BLOCKADE_MOMENTUM = 4;      // extra momentum for killing the lane's logistics hulls
const SIEGE_MOMENTUM = 10;        // extra momentum for breaking a bastion/heavy hull
const WRECKING_BALL_MOMENTUM = 5; // extra momentum when the kill was thrown mass / a caused slam
// PQ-170.01 â€” station growth and depot dependency. A station the player's freight physically grew
// is more of its faction's base (the authored rung's powerBonus feeds war power), and a stocked
// depot provisioning a Concord rotation is Concord reach the player is paying for. Both earn a
// little standing â€” through applyRep, the only rep writer â€” because they were earned with freight.
const STATION_GROWTH_REP = 8;        // per module a station gains on the player's throughput
const DEPOT_PROVISIONING_REP = 2;    // per completed Concord rotation the player's depot fed
const DEPOT_SUPPORT_POWER = 3;       // Concord power per depot currently provisioning a rotation
const ENDGAME_PULL_VICTIM_REP = -10; // the faction that lost the vault / heavy
const ENDGAME_PULL_POWER = 8;        // durable power hole left by a finished pull
const SIEGE_CLASSES = new Set(['capital', 'guardian', 'frigate']);
const SIEGE_HULLS = new Set(['ship_bastion', 'ship_warden', 'ship_colossus', 'ship_leviathan']);
const LOGISTICS_ARCHETYPES = new Set(['passive', 'fleeing_trader']);

// Contested sectors flippable in war: pairKey â†’ sectorId (spec CONTESTED SECTORS, sector_ ids).
const CONTESTED = CONTESTED_SECTOR_BY_PAIR;

// Keep eligible fronts in pair-key order so equal distances always favor the same pair.
const KILL_FRONTS_BY_FACTION = Object.create(null);
for (const key of Object.keys(CONTESTED).sort()) {
  const [a, b] = key.split(':');
  const sectorId = CONTESTED[key];
  // Shooting A favors B (positive lean), and vice versa.
  (KILL_FRONTS_BY_FACTION[a] ??= []).push({ key, sectorId, lean: 1 });
  (KILL_FRONTS_BY_FACTION[b] ??= []).push({ key, sectorId, lean: -1 });
}

// â”€â”€ Static lookups derived from FACTION_META once at module load â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
const FACTION_IDS = FACTION_META.map((f) => f.id);

const SECTOR_NAME_BY_ID = Object.create(null);
for (const s of SECTORS) SECTOR_NAME_BY_ID[s.id] = s.name || s.id;

function freshFrontRecord() {
  return { frontKills: 0, blockade: 0, siege: 0, thrown: 0 };
}

function factionLabel(id) {
  const meta = FACTION_BY_ID.get(id);
  return String((meta && (meta.short || meta.name)) || id || 'unknown').toUpperCase();
}

/** Authored display name in its own case â€” the chronicler's war facts speak these verbatim. */
function factionName(id) {
  const meta = FACTION_BY_ID.get(id);
  return String((meta && (meta.short || meta.name)) || id || 'unknown');
}

function sectorLabel(id) {
  return String(SECTOR_NAME_BY_ID[id] || id || 'unknown sector').toUpperCase();
}

/** Spillover weight from faction `a` onto faction `b` (relations matrix, symmetric fallback). */
function spilloverWeight(a, b) {
  if (a === b) return 0;
  const ma = FACTION_BY_ID.get(a);
  if (ma && ma.relations && typeof ma.relations[b] === 'number') return ma.relations[b];
  const mb = FACTION_BY_ID.get(b);
  if (mb && mb.relations && typeof mb.relations[a] === 'number') return mb.relations[a];
  return 0;
}

/**
 * The live relation weight: an unlocked treaty (data/factionTreaties.js, flag written by the
 * story reward that carries it) replaces the pair's authored rivalry with its own share.
 */
export function relationWeightFor(state, a, b) {
  if (a === b) return 0;
  const treaty = activeTreatyBetween(state, a, b);
  return treaty ? treaty.weight : spilloverWeight(a, b);
}

/** First tier (highâ†’low) whose `min` threshold is satisfied by `rep`. */
function tierOf(rep) {
  for (const t of TIERS) if (rep >= t.min) return t.name;
  return TIERS[TIERS.length - 1].name;
}

// FB-044 â€” four named steps cut from the existing nine tiers. Step 1 is Neutral (-29),
// step 2 is Trusted (150), step 3 is Hero (700). The rep number stays the only standing.
const RANK_FLOORS = Object.freeze([
  Object.freeze({ step: 3, min: 700 }),
  Object.freeze({ step: 2, min: 150 }),
  Object.freeze({ step: 1, min: -29 }),
  Object.freeze({ step: 0, min: -1000 }),
]);
const DEFAULT_RANK_TITLES = Object.freeze(['Marked', 'Known', 'Trusted', 'Sworn']);
const RANK_TITLES = Object.freeze({
  faction_scn: Object.freeze(['Suspect', 'Cleared', 'Trusted', 'Decorated']),
  faction_mts: Object.freeze(['Drifter', 'Hauler', 'Regular', 'House']),
  faction_dmc: Object.freeze(['Scab', 'Shift', 'Foreman', 'Charter']),
  faction_reach: Object.freeze(['Mark', 'Crew', 'Blade', 'Name']),
  faction_quiet: Object.freeze(['Stranger', 'Known', 'Useful', 'Inside']),
  faction_vael: Object.freeze(['Prey', 'Noticed', 'Useful', 'Kept']),
  faction_free: Object.freeze(['Stranger', 'Known', 'Regular', 'Sworn']),
  faction_choir: Object.freeze(['Unheard', 'Heard', 'In Chorus', 'Kept Note']),
  faction_archive: Object.freeze(['Unread', 'Filed', 'Cited', 'Kept']),
  faction_understory: Object.freeze(['Outside', 'Known', 'Carried', 'Root']),
  faction_helix: Object.freeze(['Noise', 'Sample', 'Instrument', 'Kept']),
  faction_fulfillment: Object.freeze(['Unlisted', 'Listed', 'Stocked', 'Kept']),
  faction_pitborn: Object.freeze(['Walk-in', 'Known', 'Regular', 'Yard']),
  faction_verge_layers: Object.freeze(['Unread', 'Noticed', 'Measured', 'Kept']),
});
const RANK_SERVICE_DISCOUNT = 0.1;

/** Named rank for a rep value. Higher rep never yields a lower step. */
export function rankFromRep(rep, factionId) {
  const value = Number.isFinite(Number(rep)) ? Number(rep) : 0;
  let step = 0;
  for (const row of RANK_FLOORS) {
    if (value >= row.min) { step = row.step; break; }
  }
  const titles = RANK_TITLES[factionId] || DEFAULT_RANK_TITLES;
  return Object.freeze({
    step,
    name: titles[step] || DEFAULT_RANK_TITLES[step],
    factionId: factionId || null,
  });
}

/** Rank read from the live standing record. Does not write rep. */
export function rankForState(state, factionId) {
  const rec = state && state.factions ? state.factions[factionId] : null;
  const rep = rec && Number.isFinite(rec.rep) ? rec.rep : 0;
  return rankFromRep(rep, factionId);
}

/** Title of a rank step for gate wording ("Concord rank 'Cleared' required"). Pure. */
export function rankTitleForStep(factionId, step) {
  const idx = Number.isInteger(step) ? step : 0;
  const titles = RANK_TITLES[factionId] || DEFAULT_RANK_TITLES;
  return titles[idx] || DEFAULT_RANK_TITLES[idx] || DEFAULT_RANK_TITLES[0];
}

/** Repair and refuel discount. Zero below the second step, ten percent at and above it. */
export function rankServiceDiscount(state, factionId) {
  const rank = rankForState(state, factionId);
  return rank.step >= 2 ? RANK_SERVICE_DISCOUNT : 0;
}

/** Diminishing returns near the caps (spec applyDiminish): gains above +150 and losses below
 *  -150 taper to 0.4Ã— near Â±1000, so the last stretch is grindy and intentional. */
function applyDiminish(raw, delta) {
  let factor = 1;
  if (delta > 0 && raw >= 150) factor = 1 - ((raw - 150) / (1000 - 150)) * 0.6;
  else if (delta < 0 && raw <= -150) factor = 1 - ((-150 - raw) / (1000 - 150)) * 0.6;
  if (factor < 0.4) factor = 0.4; // never below the 0.4Ã— floor
  return Math.round(delta * factor);
}

function clampRep(r) { return Math.max(-1000, Math.min(1000, r)); }

// Module-level singleton handle so the exported pure helpers (getStanding/priceMod/...) can read
// runtime state without a bus round-trip. Set in init(); stays null in headless unit tests.
let _state = null;

/** Deed receipts a register surface may read back. Shape-validates and keeps the newest `cap`. */
function normalizeRepHistory(raw, cap = REP_HISTORY_CAP) {
  if (!Array.isArray(raw)) return [];
  const out = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') continue;
    const value = Math.round(Number(entry.value));
    const reason = typeof entry.reason === 'string' ? entry.reason.slice(0, 64) : '';
    if (!Number.isFinite(value) || value === 0 || !reason) continue;
    const t = Math.max(0, Math.round(Number(entry.t) || 0));
    const row = { value, reason, t };
    if (typeof entry.causeId === 'string' && entry.causeId.trim()) {
      row.causeId = entry.causeId.trim().slice(0, 96);
    }
    out.push(row);
    if (out.length > cap) out.shift();
  }
  return out;
}

/** Standing a named restitution is allowed to give back. One row per cause, newest 32. */
function normalizeCauseLosses(raw) {
  if (!Array.isArray(raw)) return [];
  const byId = new Map();
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') continue;
    const causeId = typeof entry.causeId === 'string' ? entry.causeId.trim() : '';
    const applied = Math.round(Number(entry.applied));
    if (!causeId || !Number.isInteger(applied) || !(applied < 0)) continue;
    byId.set(causeId.slice(0, 96), {
      causeId: causeId.slice(0, 96),
      applied,
      settled: entry.settled === true,
    });
  }
  const out = [];
  for (const row of byId.values()) {
    out.push(row);
    if (out.length > CAUSE_LOSS_CAP) out.shift();
  }
  return out;
}

// â”€â”€ Niner Bastion pool (fh2-u-niner-bastion) â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
// A FINITE standing picket, not a spawner: `maxStrength` named slots live on the owning
// faction's record (so the pool serializes with factions and an old save backfills at full
// strength). A killed picket's slot stays dead until the reinforcement timer revives it â€”
// one slot per game hour â€” and the replacement body materializes at the sector gate, the
// ordinary patrol spawn path (makeEnemySpawnSpec 'patrol_lawman'), never behind the player.
function freshBastionPool() {
  return {
    id: NINER_BASTION.id,
    strength: NINER_BASTION.maxStrength,
    slots: Array.from({ length: NINER_BASTION.maxStrength }, (_, i) => ({
      id: `niner_${i + 1}`, alive: true,
    })),
    nextReinforcementAt: null,
  };
}

function validBastionPool(raw) {
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.slots)
    || raw.slots.length !== NINER_BASTION.maxStrength) return false;
  let alive = 0;
  for (const slot of raw.slots) {
    if (!slot || typeof slot.id !== 'string' || typeof slot.alive !== 'boolean') return false;
    if (slot.alive) alive += 1;
  }
  return raw.strength === alive
    && (raw.nextReinforcementAt == null || Number.isFinite(Number(raw.nextReinforcementAt)));
}

/** Old saves carry no pool: they start at full strength, timer idle. A pool with missing
 *  slot rows heals those rows alive; strength always re-derives from the slots. */
function normalizeBastionPool(raw) {
  if (validBastionPool(raw)) return raw;
  const pool = freshBastionPool();
  if (raw && typeof raw === 'object' && Array.isArray(raw.slots)) {
    const byId = new Map();
    for (const slot of raw.slots) {
      if (slot && typeof slot.id === 'string') byId.set(slot.id, slot.alive === true);
    }
    for (const slot of pool.slots) {
      if (byId.has(slot.id)) slot.alive = byId.get(slot.id);
    }
  }
  pool.strength = pool.slots.filter((s) => s.alive).length;
  const due = Number(raw && raw.nextReinforcementAt);
  pool.nextReinforcementAt = pool.strength < NINER_BASTION.maxStrength && Number.isFinite(due)
    ? Math.max(0, due) : null;
  return pool;
}

function bastionBudgetKey(slotId) { return `niner_bastion:${slotId}`; }

function defaultFactionRecord(id) {
  const meta = FACTION_BY_ID.get(id);
  const startRep = (NEW_GAME.factionRep && NEW_GAME.factionRep[id] != null)
    ? NEW_GAME.factionRep[id]
    : (meta && typeof meta.startingRep === 'number' ? meta.startingRep : 0);
  const rep = clampRep(startRep | 0);
  return {
    rep,
    tier: tierOf(rep),
    aggro: rep <= AGGRO_THRESHOLD,
    bribesPaid: 0,
    lastDelta: { value: 0, reason: 'init', t: 0 },
    history: [],
    causeLosses: [],
    knownContrabandStrikes: 0,
    discoveredHostileBy: 0,
    // V2 Â§28b/Â§24 â€” faction power drives war momentum independent of the player. Derived
    // periodically from sector ownership + visible economic/military activity. See
    // _recomputeFactionPower. Starts at a small neutral baseline so wars can grind without us.
    power: 10,
    powerNonce: 0,
    // Only the bastion's owning faction carries the finite garrison pool.
    ...(id === NINER_BASTION.factionId ? { bastion: freshBastionPool() } : {}),
  };
}

function backfillFactionRecord(rec, id) {
  const defaults = defaultFactionRecord(id);
  if (!Number.isFinite(rec.rep)) rec.rep = defaults.rep;
  else rec.rep = clampRep(rec.rep);
  rec.tier = tierOf(rec.rep);
  rec.aggro = rec.rep <= AGGRO_THRESHOLD;
  if (!Number.isFinite(rec.bribesPaid)) rec.bribesPaid = 0;
  if (!rec.lastDelta || typeof rec.lastDelta !== 'object') rec.lastDelta = defaults.lastDelta;
  rec.history = normalizeRepHistory(rec.history);
  rec.causeLosses = normalizeCauseLosses(rec.causeLosses);
  if (!Number.isFinite(rec.knownContrabandStrikes)) rec.knownContrabandStrikes = 0;
  if (!Number.isFinite(rec.discoveredHostileBy)) rec.discoveredHostileBy = 0;
  if (!Number.isFinite(rec.power)) rec.power = defaults.power;
  if (!Number.isFinite(rec.powerNonce)) rec.powerNonce = 0;
  if (id === NINER_BASTION.factionId) rec.bastion = normalizeBastionPool(rec.bastion);
  return rec;
}

/** Ensure a runtime record exists for `id` (lazy, idempotent). Continue/old saves get missing fields filled here. */
function ensureFaction(state, id) {
  let rec = state.factions[id];
  if (!rec) rec = state.factions[id] = defaultFactionRecord(id);
  else backfillFactionRecord(rec, id);
  return rec;
}

function accumulateFactionPowerEntity(e, power, haulerByFac, stationByFac) {
  if (!e || !e.alive) return;
  const fid = e.factionId;
  if (fid == null || power[fid] == null) return;
  if (e.type === 'ship' && e.data && e.data.ai && e.data.ai.passive) {
    haulerByFac[fid] = (haulerByFac[fid] || 0) + 1;
  } else if (e.type === 'station' && !(e.data && e.data.isGate)) {
    stationByFac[fid] = (stationByFac[fid] || 0) + 1;
  }
}

export const factions = {
  name: 'factions',

  init(ctx) {
    // Validate before touching the live binding: a malformed ctx must not
    // drain a working generation and half-switch (adversarial L1 follow-up).
    if (!ctx || !ctx.state || !ctx.bus || typeof ctx.bus.on !== 'function') {
      if (!this.state && ctx && ctx.state) {
        this.state = ctx.state; this.bus = ctx.bus; this.helpers = ctx.helpers; _state = ctx.state;
      }
      return;
    }
    // Release the previous binding before replacing state/bus: a re-init
    // (campaign switch, harness rebind) must not stack duplicate handlers
    // on either bus. Standing itself is never reset by a rebind.
    this._destroyed = false;
    this._releaseListeners();
    const generation = (this._generation = (this._generation || 0) + 1);
    this.state = ctx.state;
    this.bus = ctx.bus;
    this.helpers = ctx.helpers;
    _state = ctx.state;
    const listen = (event, fn) => {
      // Generation guard: a handler captured in an in-flight dispatch on the
      // OLD bus must not write into the NEW state after a mid-dispatch rebind.
      const guarded = (p, e) => { if (generation === this._generation) fn(p, e); };
      const off = ctx.bus.on(event, guarded);
      (this._offs ||= []).push(typeof off === 'function' ? off : () => ctx.bus.off(event, guarded));
    };
    this._lastDecayDay = 0;
    this._warAccumDays = 0; // sim-days accumulated toward the next WAR_TICK
    // One-witness-truth cache: lawSecurity (init order: before factions) publishes
    // `law:killedAdjudicated` inside the SAME synchronous entity:killed dispatch, so by the time
    // the rep listener below runs, the law's verdict for that victim is already here.
    this._lawKillTruth = new Map();
    this._appliedDiscoveryReports = new Set();
    this._appliedKillStanding = new Set();
    this._appliedCausalityKills = new Set();
    // Live bastion bodies by slot id (transient seam only â€” the pool on the faction record
    // is the durable truth; this map just stops the tick re-minting a body that exists).
    this._bastionLive = new Map();

    const state = this.state;

    // New game â†’ seed reputations + conflicts from data defaults (idempotent: skip if a load
    // already populated state.factions).
    listen('game:started', () => this.newGame());

    // Sole rep-mutation entry point for every other system (Â§0.6).
    listen('faction:repDelta', ({ factionId, delta, reason }) => {
      this.applyRep(factionId, delta, reason || 'event');
    });
    // A recovered treaty's unlock flag changes the pair's spillover (relationWeightFor). Say so
    // once, at the moment it starts counting, so the player knows why the rivalry stopped biting.
    listen('uniqueWreck:storyRewardGranted', (p) => {
      const treaty = p && typeof p.unlockFlag === 'string' ? treatyForFlag(p.unlockFlag) : null;
      if (!treaty) return;
      this.bus.emit('news:publish', {
        text: treaty.news,
        kind: 'faction_treaty',
        sourceRef: `faction:treaty:${treaty.id}`,
        factionId: treaty.factions[0],
        factionIds: [...treaty.factions],
        treatyId: treaty.id,
        channelId: 'news',
      });
    });
    // Narrative trade posture (E1 first-contact consequences: open_early / cautious / grudge).
    // The record is the durable faction-owned truth; story flags mirror it for narrative reads.
    listen('faction:tradePosture', (p) => {
      if (!p || typeof p.factionId !== 'string' || !p.factionId || typeof p.posture !== 'string') return;
      const rec = ensureFaction(state, p.factionId);
      if (!p.permanent && rec.tradePostureLocked) return; // a locked posture outranks later soft sets
      rec.tradePosture = p.posture;
      rec.tradePostureAt = state.simTime || 0;
      if (p.permanent) rec.tradePostureLocked = true;
    });
    listen('faction:bribe', (p) => {
      const payload = (p && typeof p === 'object') ? p : {};
      payload.result = this.bribeStanding(payload);
    });

    // THE LAW'S WITNESS TRUTH â€” one verdict, two consumers. lawSecurity adjudicates every
    // player-caused kill and publishes `law:killedAdjudicated` (witnessed + canonical cause)
    // inside the same dispatch; this listener stores it so the rep handler below reads the law's
    // answer instead of running a second, divergent witness query.
    listen('law:killedAdjudicated', (p) => {
      if (!p || p.victimEntityId == null || isRunSealed(state)) return;
      const map = this._lawKillTruth;
      map.set(p.victimEntityId, p);
      while (map.size > LAW_TRUTH_CAP) map.delete(map.keys().next().value);
    });
    // A paid restitution returns only the standing its own cause took. Warrants, tolls,
    // and a still-open partial do not reach this door.
    listen('law:obligationPaid', (p) => this.settleRestitutionStanding(p));

    // Killing a ship: lower rep with the victim's faction only when the law's witness truth
    // is a direct observation with a real eye. A lawful network and a relay do not accuse.
    // Rivals still hear that an enemy died. Only the player's own kills move standing.
    // Unscoped dispatch must also skip the war feed and kill dedupe before either writes.
    listen('entity:killed', (p) => {
      if (!p || p.type !== 'ship' || !p.factionId || isRunSealed(state)) return;
      if (p.killerId !== state.playerId) return; // NPC-on-NPC kills don't touch player rep
      const victim = p.factionId;
      const cls = p.victimClass || 'fighter';
      const causality = compactKillCausality(p, state.playerId);
      const collision = isCollisionKillCause(causality.cause);
      const truth = this._takeLawKillTruth(p.id);
      // W-1: a collision in the flying lesson is an accident: no charge, no rival applause, no
      // standing movement of any kind (the law's `accident` outcome carries no charge kind).
      if (truth && truth.outcome === 'accident') return;
      // With law present, its adjudicated verdict is the only witness truth. Without it (focused
      // sims, compatibility payloads) a publisher's explicit flag still counts; a missing flag and
      // no spatial query fail CLOSED â€” unseen blood does not move standing.
      const witnessed = truth ? truth.witnessed === true
        : (p.witnessed != null ? p.witnessed === true : this._witnessed(p.pos, victim));
      // A stamped class is direct only when the law named eyes and a charge. An older truth
      // with no class keeps the kind gate. kind:null is a clear or an unproven act.
      const charged = truth
        ? (truth.evidenceClass == null
          ? truth.kind != null
          : truth.evidenceClass === 'direct'
            && truth.witnessed === true
            && Number(truth.witnessCount) > 0
            && truth.kind != null)
        : witnessed;
      const standingKey = truth && truth.victimStableId
        ? String(truth.victimStableId)
        : (p.victimStableId ? String(p.victimStableId)
          : (p.id != null ? `entity:${p.id}` : null));
      const standing = this._appliedKillStanding || (this._appliedKillStanding = new Set());
      // P2: the durable cause receipt is the cross-restore exactly-once
      // proof — session caches clear at deserialize, so a replayed kill
      // whose charged cause already landed durably must not re-apply
      // (charged delta, rival bonus, tension, or front feed).
      const killCauseId = truth && typeof truth.reportId === 'string' ? truth.reportId : null;
      if (killCauseId != null && this._causeLossRecorded(victim, killCauseId)) {
        if (standingKey != null) standing.add(standingKey);
      } else if (standingKey != null && standing.has(standingKey)) {
        // This body already moved standing once. A replay or a later clear adds nothing.
      } else {
        if (charged) {
          const mult = KILL_CLASS_MULT[cls] != null ? KILL_CLASS_MULT[cls] : 1.0;
          const causeMult = collision ? COLLISION_REP_MULT : 1;
          const reason = collision ? 'kill_faction_ship_collision' : 'kill_faction_ship';
          const applied = this.applyRep(victim, KILL_BASE * mult * causeMult, reason);
          const causeId = truth && typeof truth.reportId === 'string' ? truth.reportId : null;
          this._rememberCauseLoss(victim, causeId, applied);
        }
        // Rivals of the victim approve once, witness or not. A later clear does not pay it again.
        for (const other of FACTION_IDS) {
          if (other === victim) continue;
          if (relationWeightFor(state, victim, other) < 0) {
            this.applyRep(other, ENEMY_KILL_BONUS, 'kill_faction_enemy_ship');
          }
        }
        // Pirate/law kills feed inter-faction tension around contested space.
        // P3: attribution follows the incident's originating sector (law
        // truth, then the kill payload), never the player's later position.
        const originSectorId = (truth && truth.sectorId) || p.sectorId || p.homeSectorId || null;
        this._feedTensionForKill(victim, originSectorId);
        // PQ-170.00: the same kill ON a contested front is a physical tilt of the war â€” blockade
        // lanes, siege kills and wrecking-ball throws bank momentum toward the flip.
        this._feedFrontForKill(victim, p, null, originSectorId);
        if (standingKey != null) {
          standing.add(standingKey);
          while (standing.size > KILL_STANDING_CAP) standing.delete(standing.values().next().value);
        }
      }
    });

    // Light enemies have no hull for the law to adjudicate: the witness test is the only one, as when law
    // is absent. Runs are sealed from standing.
    // A row stands for `share` of a fighter.
    listen('light:killed', (p) => {
      if (!claimLightKills(state, p, 'standing')) return;
      const local = p.sectorId == null || p.sectorId === state.world?.currentSectorId;
      const dead = new Map();
      for (const row of p.rows) {
        if (!row.credited || !row.factionId) continue;
        const share = row.share ?? 1;
        const sum = dead.get(row.factionId) || { loss: 0, bonus: 0, kills: 0 };
        dead.set(row.factionId, sum);
        sum.bonus += wholeShare(ENEMY_KILL_BONUS * share, row.turn);
        sum.kills += wholeShare(share, row.turn);
        if (local && !row.cleared && this._witnessed({ x: row.x, z: row.z }, row.factionId)) {
          sum.loss += wholeShare(KILL_BASE * share * (KILL_CLASS_MULT[row.shipClass] ?? 1), row.turn);
        }
      }
      for (const [victim, { loss, bonus, kills }] of dead) {
        if (loss) this.applyRep(victim, loss, 'kill_faction_ship');
        for (const other of FACTION_IDS) {
          if (bonus && other !== victim && relationWeightFor(state, victim, other) < 0) {
            this.applyRep(other, bonus, 'kill_faction_enemy_ship');
          }
        }
        for (let n = kills; n > 0; n--) this._feedTensionForKill(victim, p.sectorId);
      }
    });

    // Wrecking-ball clause: a thrown mass or a caused slam can kill with no conventional
    // killerId (missionConditions documents the slung-rock case), so the rep-gated listener
    // above never sees it. The compact causality receipt still says the player caused it â€”
    // honor the front tilt (and front tension) without touching reputation.
    listen('entity:killed', (p) => {
      if (!p || p.type !== 'ship' || !p.factionId || isRunSealed(state)) return;
      if (p.killerId === state.playerId) return; // handled by the rep listener above
      const causality = compactKillCausality(p, state.playerId);
      if (!causality.playerCaused) return;
      // P3: this path has no charged-cause receipt — dedupe the exact
      // incident by victim identity + cause, durably via the conflict
      // record stamp (survives restore) and in-session.
      const originSectorId = p.sectorId || p.homeSectorId || null;
      const killKey = `${p.victimStableId || p.stableId || (p.id != null ? `entity:${p.id}` : 'unknown')}|${p.factionId}|${causality.cause || ''}`;
      const seen = this._appliedCausalityKills || (this._appliedCausalityKills = new Set());
      if (seen.has(killKey)) return;
      const pair = (KILL_FRONTS_BY_FACTION[p.factionId] || [])
        .find((front) => front.sectorId === originSectorId);
      const conflict = pair && this.state && this.state.conflicts ? this.state.conflicts[pair.key] : null;
      if (conflict && conflict.lastCausalityKey === killKey) { seen.add(killKey); return; }
      seen.add(killKey);
      while (seen.size > KILL_STANDING_CAP) seen.delete(seen.values().next().value);
      this._feedTensionForKill(p.factionId, originSectorId);
      this._feedFrontForKill(p.factionId, p, causality, originSectorId);
      if (pair) {
        const c = this._ensureConflict(pair.key);
        c.lastCausalityKey = killKey;
      }
    });

    // Niner Bastion: a tagged picket's death is a permanent subtraction from the finite
    // pool, whoever fired â€” the slot stays empty until the hourly relief comes through
    // the gate. Registered apart from the rep listeners above so a killing the law never
    // sees still wears the garrison down, and a sealed arena run never touches it.
    listen('entity:killed', (p) => this._onBastionShipKilled(p));

    // Discovered crime â†’ delayed standing answer. When an unseen kill comes back through wreck
    // provenance, the receipt keeps the discovered class even if a later relay claims eyes.
    // The price matches the scene, including a lawful-network victim, and the reason stays
    // kill_discovered. `reportId` dedupe makes scan+salvage cost standing exactly once.
    listen('law:reportIncidentReceipt', (p) => {
      if (!p || p.accepted !== true) return;
      // A relay that adds witnessed:true or the player's id does not upgrade hearsay.
      const discovered = p.discovery === true
        || p.evidence === 'wreck_provenance'
        || p.evidenceClass === 'discovered';
      if (!discovered) return;
      if (p.kind !== 'unlawful_kill' && p.kind !== 'reckless_kill' && p.kind !== 'lawful_kill') return;
      const factionId = p.factionId;
      if (!factionId || !FACTION_BY_ID.get(factionId)) return;
      const reportId = typeof p.reportId === 'string' ? p.reportId : null;
      if (!reportId || this._appliedDiscoveryReports.has(reportId)) return;
      // P2: durable receipt gate — after a restore clears the session
      // ledger, a replayed discovery whose cause already landed must not
      // credit standing a second time.
      if (this._causeLossRecorded(factionId, reportId)) {
        this._appliedDiscoveryReports.add(reportId);
        return;
      }
      const ledger = this._appliedDiscoveryReports;
      ledger.add(reportId);
      while (ledger.size > DISCOVERY_REP_LEDGER_CAP) {
        ledger.delete(ledger.values().next().value);
      }
      const cls = p.victimClass || 'fighter';
      const mult = KILL_CLASS_MULT[cls] != null ? KILL_CLASS_MULT[cls] : 1.0;
      const causeMult = isCollisionKillCause(p.killCause) ? COLLISION_REP_MULT : 1;
      const reason = isCollisionKillCause(p.killCause) ? 'kill_discovered_collision' : 'kill_discovered';
      const applied = this.applyRep(factionId, KILL_BASE * mult * causeMult, reason);
      this._rememberCauseLoss(factionId, reportId, applied);
    });

    // Trade at a faction station: small standing gain scaled by net trade value, capped per docking.
    listen('economy:tradeCompleted', (p) => {
      if (!p || !p.factionId) return;
      const value = Math.abs(p.total != null ? p.total : (p.unitAvg || 0) * (p.qty || 0));
      if (value <= 0) return;
      const delta = Math.min(3, (value / 1000) * 0.5); // +0.5 / 1000cr, capped +3 (spec)
      if (delta > 0) this.applyRep(p.factionId, delta, 'trade_at_faction_station');
    });

    // Mission outcomes (missions system owns repMult / factionId).
    listen('mission:completed', (p) => {
      if (!p || !p.factionId) return;
      const mult = p.repMult != null ? p.repMult : 1;
      this.applyRep(p.factionId, 15 * mult, 'complete_faction_mission');
    });
    const onMissionLost = (p) => {
      if (p && p.factionId) this.applyRep(p.factionId, -12, 'fail_faction_mission');
    };
    listen('mission:failed', onMissionLost);
    listen('mission:expired', onMissionLost);

    // Customs / patrol contraband scan: heavy rep hit + escalating strike counter (Â§4.4).
    // A body surrendered to the gate is not a bust â€” it is the legal way out, and
    // leaving it off the strike ledger is what makes dumping cargo at the weir honest.
    // A body on someone else's line files its strike against them, not the player.
    listen('contraband:scanned', (p) => {
      if (!p || !p.found || !p.factionId || p.surrendered === true) return;
      if (p.evidenceOwnerId != null && p.evidenceOwnerId !== state.playerId) return;
      const rec = ensureFaction(state, p.factionId);
      rec.knownContrabandStrikes++;
      // Standing for the bust is already applied from economy's faction:repDelta. This
      // handler only owns the strike ledger so repeats escalate the next scan.
    });

    // Rescuing a faction distress call â†’ standing gain (spec +20). Credits handled by economy.
    listen('distress:rescued', (p) => {
      if (p && p.factionId) this.applyRep(p.factionId, 20, 'rescue_faction_distress');
    });

    // PQ-170.01: a station module the player's throughput built, and a Concord rotation the
    // player's depot provisioned, are standing earned with freight. claims emits the facts; this
    // is the only place they touch rep.
    listen('station:moduleGained', (p) => {
      if (p && p.factionId) this.applyRep(p.factionId, STATION_GROWTH_REP, 'station_growth');
    });
    listen('claim:depotPatrolCompleted', (p) => {
      if (p && p.factionId) this.applyRep(p.factionId, DEPOT_PROVISIONING_REP, 'depot_provisioning');
    });
    listen('endgame:pullCompleted', (p) => {
      if (p && p.victimFactionId) {
        this.applyRep(p.victimFactionId, ENDGAME_PULL_VICTIM_REP, 'endgame_pull_victim');
      }
    });

    // Day boundary (core/time): decay extreme rep toward neutral + advance war resolution.
    // core emits { days:absoluteDay, elapsed:delta }; the Â§4.4 table documents { days } as the
    // delta. Prefer `elapsed`; otherwise treat `days` as the delta. Always >= 1 day.
    listen('day:tick', (p) => {
      const d = (p && typeof p.elapsed === 'number') ? p.elapsed
        : (p && typeof p.days === 'number' ? p.days : 1);
      this._onDayTick(Math.max(1, d));
    });
  },

  // Drain only this owner's collected unsubscribes. Idempotent: a second
  // call (double destroy, destroy after rebind) finds an empty list.
  _releaseListeners() {
    if (this._releasing) return;
    this._releasing = true;
    const offs = this._offs || [];
    this._offs = [];
    const failed = [];
    for (const off of offs) {
      try { off(); } catch (_) { failed.push(off); }
    }
    this._releasing = false;
    // Retain only the offs that threw, so the next drain retries them
    // instead of orphaning their bindings forever.
    if (failed.length) this._offs = failed.concat(this._offs);
  },

  destroy() {
    this._destroyed = true;
    this._releaseListeners();
    if (_state === this.state) _state = null;
  },

  // Per-tick work is cheap/event-driven; the day-gated decay/war ticks run off day:tick. The
  // update hook exists for interface completeness and as a lazy-init backstop.
  update(dt, state) {
    if (this._destroyed) return;
    if (!_state) _state = state;
    this._tickBastion(state || _state);
  },

  // â”€â”€ Niner Bastion â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

  _ensureBastion(state) {
    const rec = ensureFaction(state, NINER_BASTION.factionId);
    rec.bastion = normalizeBastionPool(rec.bastion);
    return rec.bastion;
  },

  _bastionInSector(state) {
    return !!state && !!state.world && state.world.currentSectorId === NINER_BASTION.sectorId;
  },

  _onBastionShipKilled(p) {
    if (!p || p.type !== 'ship') return;
    const state = this.state || _state;
    if (!state || isRunSealed(state)) return;
    // The ordinary kill payload carries no marker; the victim body still in the index at
    // dispatch time does (same lookup the front feed uses). A payload marker is accepted
    // for emitters that stamp it, never required.
    const victim = this._entityById(p.id);
    const marker = (victim && victim.data && victim.data.bastion)
      || (p.data && p.data.bastion) || null;
    const slotId = marker && marker.bastionId === NINER_BASTION.id && typeof marker.slotId === 'string'
      ? marker.slotId : null;
    if (!slotId) return;
    const pool = this._ensureBastion(state);
    const slot = pool.slots.find((s) => s.id === slotId);
    if (!slot || !slot.alive) return; // a duplicate receipt for one body counts once
    slot.alive = false;
    pool.strength = pool.slots.filter((s) => s.alive).length;
    if (pool.nextReinforcementAt == null) {
      pool.nextReinforcementAt = (Number(state.simTime) || 0) + NINER_BASTION.reinforcementIntervalS;
    }
    if (this._bastionLive) this._bastionLive.delete(slotId);
    const budget = this.helpers && this.helpers.spawnBudget;
    if (budget && typeof budget.releaseEntity === 'function') {
      budget.releaseEntity(p.id, victim);
    }
    if (this.bus) {
      this.bus.emit('toast', {
        text: `Niner Bastion picket down â€” ${pool.strength} of ${NINER_BASTION.maxStrength} ships left`,
        kind: 'warn',
        ttl: 5,
      });
    }
  },

  /** One relief cycle: when the hourly timer lapses, the oldest dead slot is owed a relief.
   *  The slot revives ONLY when a body actually spawns â€” in sector that spawn is through the
   *  Tethys gate (a visible, interceptable approach), and the toast rides that same success.
   *  Away from the sector the clock keeps running but the slot stays dead and owed: on return
   *  the owed relief takes the same gate path, never a silent berth pop (the dead slot is
   *  skipped by the garrison sync). A denied spawn leaves the slot dead and the timer due,
   *  so the next tick retries â€” strength and toast never claim a ship that does not exist. */
  _tickBastionReinforcement(state, pool) {
    if (pool.strength >= NINER_BASTION.maxStrength) {
      pool.nextReinforcementAt = null;
      return;
    }
    const now = Number(state.simTime) || 0;
    if (pool.nextReinforcementAt == null) {
      pool.nextReinforcementAt = now + NINER_BASTION.reinforcementIntervalS;
      return;
    }
    if (now < pool.nextReinforcementAt) return;
    if (!this._bastionInSector(state)) return; // relief stays owed until the player returns
    const slot = pool.slots.find((s) => !s.alive);
    if (!slot) { pool.nextReinforcementAt = null; return; }
    const body = this._spawnBastionShip(state, slot, 'gate');
    if (!body) return; // spawn denied: slot stays dead, timer stays due, retry next tick
    slot.alive = true;
    pool.strength = pool.slots.filter((s) => s.alive).length;
    pool.nextReinforcementAt = pool.strength < NINER_BASTION.maxStrength
      ? now + NINER_BASTION.reinforcementIntervalS : null;
    if (this.bus) {
      this.bus.emit('toast', {
        text: `A relief picket is coming through the Tethys gate â€” Niner Bastion back to ${pool.strength} ships`,
        kind: 'info',
        ttl: 6,
      });
    }
  },

  _bastionBerthWorld(slotIndex, mode) {
    const anchor = mode === 'gate' ? NINER_BASTION.gateLocal : NINER_BASTION.berthLocal;
    const a = (slotIndex * 2.3999632297286535) % (Math.PI * 2);
    const r = mode === 'gate' ? 60 + slotIndex * 30 : 120 + slotIndex * 45;
    return sectorLocalToGlobalForSector(
      { x: anchor.x + Math.cos(a) * r, z: anchor.z + Math.sin(a) * r },
      NINER_BASTION.sectorId,
    );
  },

  /** Mint one tagged picket through the ordinary patrol factory + spawnBudget, so its
   *  kills, credit and reputation all ride the normal combat paths. Returns the entity. */
  _spawnBastionShip(state, slot, mode) {
    const helpers = this.helpers || {};
    if (typeof helpers.spawnEntity !== 'function') return null;
    const slotIndex = Math.max(0, this._ensureBastion(state).slots.findIndex((s) => s.id === slot.id));
    const key = bastionBudgetKey(slot.id);
    const budget = helpers.spawnBudget;
    if (budget && typeof budget.request === 'function' && budget.request(1, key) <= 0) return null;
    const berth = this._bastionBerthWorld(slotIndex, mode);
    const spec = makeEnemySpawnSpec(NINER_BASTION.enemyTypeId, NINER_BASTION.level, berth, {
      factionId: NINER_BASTION.factionId,
      startedTick: Number.isInteger(state.tick) ? state.tick : 0,
    });
    spec.data = spec.data || {};
    spec.data.bastion = { bastionId: NINER_BASTION.id, slotId: slot.id,mode };
    spec.data.callsign = `NINER BASTION PICKET ${slotIndex + 1}`;
    spec.data.scanLabel = `NINER BASTION PICKET ${slotIndex + 1} â€” Concord`;
    spec.data.ai = spec.data.ai || {};
    spec.data.ai.spawnContext = 'niner_bastion';
    spec.data.ai.bastionId = NINER_BASTION.id;
    spec.data.ai.bastionSlotId = slot.id;
    // A gate arrival flies the lane toward the bastion anchor instead of materializing on it.
    if (mode === 'gate' && spec.data.ai.activity) {
      // Activity records arrive frozen from the factory; replace, don't mutate.
      spec.data.ai.activity = { ...spec.data.ai.activity, anchor: this._bastionBerthWorld(slotIndex, 'berth') };
    }
    const entity = trySpawn('bastion picket', () => helpers.spawnEntity(spec));
    if (!entity) {
      if (budget && typeof budget.release === 'function') budget.release(key);
      return null;
    }
    if (budget && typeof budget.bindEntity === 'function') budget.bindEntity(entity.id, key);
    if (!this._bastionLive) this._bastionLive = new Map();
    this._bastionLive.set(slot.id, entity.id);
    return entity;
  },

  /** Keep live bodies exactly matching the alive slots while the player is in the sector.
   *  A body that vanished without a kill (sector unload, load) frees its slot's budget and
   *  is re-minted at its berth â€” the pool's strength is untouched either way. */
  _syncBastionGarrison(state, pool) {
    if (!this._bastionLive) this._bastionLive = new Map();
    const entities = state.entities;
    for (const slot of pool.slots) {
      const liveId = this._bastionLive.get(slot.id);
      if (liveId != null) {
        const live = entities && typeof entities.get === 'function' ? entities.get(liveId) : null;
        if (live && live.alive && live.data && live.data.bastion && live.data.bastion.slotId === slot.id) {
          continue;
        }
        // Stale seam: despawned, unloaded or recycled. Free this slot's grant before re-mint.
        const budget = this.helpers && this.helpers.spawnBudget;
        if (budget && typeof budget.release === 'function') budget.release(bastionBudgetKey(slot.id));
        this._bastionLive.delete(slot.id);
      }
      if (!slot.alive) continue;
      this._spawnBastionShip(state, slot, 'berth');
    }
  },

  _tickBastion(state) {
    if (!state || !state.factions) return;
    // Adventure content only: a sealed Crucible run never mints pickets into the arena.
    if (state.run?.kind === 'survival' && state.run.phase !== 'inactive') return;
    if (isRunSealed(state)) return;
    const pool = this._ensureBastion(state);
    this._tickBastionReinforcement(state, pool);
    if (this._bastionInSector(state)) this._syncBastionGarrison(state, pool);
  },

  // â”€â”€ Reputation core â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

  /** Single mutation point for rep (Â§0.6). Clamps, diminishes near caps, recomputes tier+flags,
   *  emits faction:repChanged, then runs one (non-recursive) round of cross-faction spillover. */
  applyRep(factionId, delta, reason, causeId) {
    const state = this.state || _state;
    if (!state || !FACTION_BY_ID.get(factionId) || !delta) return 0;
    // THE RUN SEAL (PQ-135). A Crucible run promises on its own door that nothing you earn there
    // follows you home, and this is the sole writer of player standing â€” so this is the one place
    // that promise can be kept for every path at once (kills, contraband, claims, encounters).
    // Without it, five waves of Crucible moved eight factions' standing, one of them by twenty-five
    // points, for fights that happened in a sealed arena the campaign never sees.
    if (isRunSealed(state)) return 0;
    const rec = ensureFaction(state, factionId);
    const soft = applyDiminish(rec.rep, delta);
    if (soft === 0) return 0;
    const oldTier = rec.tier;
    const oldAggro = rec.aggro;
    const previousRank = rankFromRep(rec.rep, factionId);
    rec.rep = clampRep(rec.rep + soft);
    rec.tier = tierOf(rec.rep);
    rec.aggro = rec.rep <= AGGRO_THRESHOLD;
    rec.lastDelta = { value: soft, reason, t: state.simTime || 0 };
    this._pushRepHistory(rec, soft, reason, causeId);
    const tierChanged = rec.tier !== oldTier;
    const nextRank = rankFromRep(rec.rep, factionId);
    const rankChanged = nextRank.name !== previousRank.name;
    if (this.bus) {
      this.bus.emit('faction:repChanged', {
        factionId, delta: soft, reason, newRep: rec.rep, newTier: rec.tier, tierChanged,
        rankName: nextRank.name, previousRank: previousRank.name, rankChanged, rankStep: nextRank.step,
      });
      if (rec.aggro !== oldAggro) this.bus.emit('faction:aggro', { factionId, isAggro: rec.aggro });
      // One announcement per crossing. A later tick at the same name does not speak again.
      if (rankChanged && rec.lastAnnouncedRank !== nextRank.name) {
        rec.lastAnnouncedRank = nextRank.name;
        const label = factionLabel(factionId);
        const sourceRef = `faction:rank:${factionId}:${nextRank.name}`;
        this.bus.emit('comms:log', {
          from: label, text: `${label} names you ${nextRank.name}.`, kind: 'rank', sourceRef,
        });
        this.bus.emit('news:publish', {
          text: `${label} names you ${nextRank.name}.`,
          kind: 'faction_rank',
          sourceRef,
          factionId,
          rankName: nextRank.name,
          rankStep: nextRank.step,
        });
      }
    }
    this._applySpillover(factionId, soft, reason);
    return soft;
  },

  bribeStanding(payload = {}) {
    const state = this.state || _state;
    const factionId = payload && typeof payload.factionId === 'string' ? payload.factionId : null;
    if (!state || !factionId || !FACTION_BY_ID.get(factionId)) {
      return { ok: false, reason: 'unknown_faction', factionId, cost: 0, shortfall: 0 };
    }
    const cost = bribeCost(factionId);
    if (!Number.isFinite(cost)) {
      return { ok: false, reason: 'too_hated', factionId, cost: Infinity, shortfall: 0 };
    }
    if (cost <= 0) {
      return { ok: false, reason: 'not_hostile', factionId, cost: 0, shortfall: 0 };
    }
    const credits = Math.max(0, Number(state.player && state.player.credits) || 0);
    if (credits < cost) {
      return { ok: false, reason: 'short', factionId, cost, shortfall: cost - credits };
    }

    this.bus.emit('economy:chargeCredits', { amount: cost, reason: 'bribe:standing' });
    const rec = ensureFaction(state, factionId);
    const toFloor = -29 - rec.rep;
    const applied = toFloor > 0 ? this.applyRep(factionId, toFloor, 'bribe_standing') : 0;
    rec.bribesPaid = (rec.bribesPaid | 0) + 1;
    return {
      ok: true,
      reason: 'paid',
      factionId,
      cost,
      shortfall: 0,
      applied,
      newRep: rec.rep,
      newTier: rec.tier,
    };
  },

  /** One round of cross-faction spillover (never recurses). Allies of a helped faction gain a
   *  fraction; rivals lose a fraction; capped Â±SPILL_CAP per event (spec applySpillover). */
  _applySpillover(srcId, delta, reason) {
    const state = this.state || _state;
    for (const other of FACTION_IDS) {
      if (other === srcId) continue;
      const w = relationWeightFor(state, srcId, other);
      if (!w) continue;
      let sd = Math.round(delta * w);
      if (sd === 0) continue;
      if (sd > SPILL_CAP) sd = SPILL_CAP; else if (sd < -SPILL_CAP) sd = -SPILL_CAP;
      const rec = ensureFaction(state, other);
      const oldTier = rec.tier;
      const oldAggro = rec.aggro;
      rec.rep = clampRep(rec.rep + sd);
      rec.tier = tierOf(rec.rep);
      rec.aggro = rec.rep <= AGGRO_THRESHOLD;
      if (this.bus) {
        this.bus.emit('faction:repSpillover', { factionId: other, delta: sd, srcFaction: srcId });
        if (rec.tier !== oldTier) {
          this.bus.emit('faction:repChanged', {
            factionId: other, delta: sd, reason: `spillover:${reason}`,
            newRep: rec.rep, newTier: rec.tier, tierChanged: true,
          });
        }
        if (rec.aggro !== oldAggro) this.bus.emit('faction:aggro', { factionId: other, isAggro: rec.aggro });
      }
    }
  },

  /**
   * Consume the law's adjudication truth for a victim entity id. The receipt is only valid for
   * the kill event of its own tick â€” entity ids recycle, and a stale verdict must never bless a
   * stranger's corpse.
   */
  _takeLawKillTruth(victimEntityId) {
    const map = this._lawKillTruth;
    if (!map || victimEntityId == null) return null;
    const truth = map.get(victimEntityId) || null;
    map.delete(victimEntityId);
    if (!truth) return null;
    const nowTick = this.state && Number.isInteger(this.state.tick) ? this.state.tick : null;
    if (nowTick != null && Number.isInteger(truth.tick) && truth.tick !== nowTick) return null;
    return truth;
  },

  /** True if any ship/station of `faction` is within WITNESS_RANGE of `pos` (spec witnessed()).
   *  FAILS CLOSED: when there is no spatial query to answer with, the honest verdict is "nobody
   *  provably saw it" â€” a fabricated witness would dock standing for a kill nobody observed. */
  _witnessed(pos, faction) {
    const state = this.state || _state;
    if (!pos || !state || !this.helpers || !this.helpers.queryRadius) return false;
    const near = this.helpers.queryRadius(pos, WITNESS_RANGE);
    for (const e of near) {
      if (!e.alive) continue;
      if (e.factionId !== faction) continue;
      if (e.type === 'ship' || e.type === 'station') return true;
    }
    return false;
  },

  // â”€â”€ Conflict / war layer (kept simple but present) â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

  _ensureConflict(key) {
    const state = this.state || _state;
    let c = state.conflicts[key];
    if (!c) c = state.conflicts[key] = { tension: 0, state: 'cold', playerLean: 0, momentum: 0 };
    if (!c.front || typeof c.front !== 'object') c.front = freshFrontRecord();
    return c;
  },

  /** Bump tension on the pair owning the contested sector nearest the kill, leaning the player
   *  away from the side they shot at. */
  _feedTensionForKill(victim, originSectorId = null) {
    const fronts = KILL_FRONTS_BY_FACTION[victim];
    if (!fronts) return;
    const sectorId = originSectorId || (this.state || _state)?.world?.currentSectorId;
    const origin = SECTOR_BY_ID.get(sectorId)?.position;
    let nearest = fronts[0];
    let bestDistanceSq = Infinity;
    for (const front of fronts) {
      if (front.sectorId === sectorId) {
        nearest = front;
        break;
      }
      const position = SECTOR_BY_ID.get(front.sectorId)?.position;
      if (!origin || !position) continue;
      const distanceSq = (position.x - origin.x) ** 2 + (position.y - origin.y) ** 2;
      if (distanceSq < bestDistanceSq) {
        nearest = front;
        bestDistanceSq = distanceSq;
      }
    }
    const c = this._ensureConflict(nearest.key);
    c.tension = Math.max(0, Math.min(100, c.tension + 1.5));
    c.playerLean = Math.max(-1, Math.min(1, c.playerLean + nearest.lean * 0.1));
    this._refreshConflictState(nearest.key, c);
  },

  // PQ-170.00 â€” the front is a physical situation. A kill that happens inside the pair's
  // contested sector banks momentum immediately (it resolves on the next war tick, and
  // immediately while the front is already at war): ordinary line kills count, hauler/logistics
  // kills read as a lane blockade, bastion/heavy hulls read as siege, and a kill the player
  // caused with thrown mass or a slam counts as the wrecking-ball verb. The bounded `front`
  // ledger rides the saved conflict record so a map or log can show who actually did the work.
  _feedFrontForKill(victim, payload, causality, originSectorId = null) {
    const state = this.state || _state;
    const sectorId = originSectorId
      || (payload && (payload.sectorId || payload.homeSectorId))
      || (causality && causality.sectorId)
      || (state && state.world && state.world.currentSectorId);
    if (!sectorId) return;
    const victimEntity = this._entityById(payload && payload.id);
    for (const { key, sectorId: frontSector, lean } of KILL_FRONTS_BY_FACTION[victim] || []) {
      if (frontSector !== sectorId) continue;
      const c = this._ensureConflict(key);
      c.playerLean = Math.max(-1, Math.min(1, c.playerLean + lean * FRONT_KILL_LEAN));
      c.tension = Math.max(0, Math.min(100, c.tension + FRONT_KILL_TENSION));
      const front = c.front;
      front.frontKills += 1;
      let kick = FRONT_KILL_MOMENTUM;
      const cls = String(payload && payload.victimClass || '').toLowerCase();
      if (SIEGE_CLASSES.has(cls) || SIEGE_HULLS.has(this._victimHullId(victimEntity))) {
        kick += SIEGE_MOMENTUM;
        front.siege += 1;
      }
      if (this._victimWasLogistics(victimEntity, payload)) {
        kick += BLOCKADE_MOMENTUM;
        front.blockade += 1;
      }
      const causal = causality || compactKillCausality(payload, state.playerId);
      if (causal.playerCaused === true
          && (causal.cause === KillCause.TERRAIN_COLLISION || causal.cause === KillCause.SHIP_COLLISION)) {
        kick += WRECKING_BALL_MOMENTUM;
        front.thrown += 1;
      }
      c.momentum = (c.momentum || 0) + lean * kick;
      this._refreshConflictState(key, c);
      if (this.bus) {
        this.bus.emit('conflict:frontAction', {
          pairKey: key,
          sectorId,
          lean,
          momentum: c.momentum,
          front: { ...front },
        });
      }
      // A live war resolves the banked tilt mid-fight; a colder front keeps the momentum banked
      // until the next war tick (or until the action itself boils the front over).
      this._resolveFlip(key, c);
    }
  },

  _entityById(id) {
    const state = this.state || _state;
    if (id == null || !state || !state.entities) return null;
    const entities = state.entities;
    if (typeof entities.get === 'function') return entities.get(id) || null;
    return null;
  },

  _victimHullId(entity) {
    const data = entity && entity.data;
    return String((data && (data.defId || data.shipId)) || (entity && entity.shipId) || '');
  },

  _victimWasLogistics(entity, payload) {
    const ai = entity && entity.data && entity.data.ai;
    if (ai && (ai.passive === true || LOGISTICS_ARCHETYPES.has(String(ai.archetype || '')))) {
      return true;
    }
    return /hauler|freight|convoy|trader|miner/.test(String(payload && payload.victimClass || '').toLowerCase());
  },

  // Offscreen tension injection (ADR-0002 / V2 Â§33). sectorSim owns no conflict state; it calls this
  // sanctioned method so factions remains the sole writer of state.conflicts (Â§0.6). The offscreen
  // engine feeds NPC-vs-NPC tension from danger + faction-power imbalance, which the existing war-
  // resolution loop (momentum â†’ conflict:flip) then resolves into real territory shifts. Unlike
  // _feedTensionForKill, this does NOT touch playerLean (offscreen wars don't credit the player).
  addOffscreenTension(pairKey, delta, reason) {
    if (!pairKey || !delta) return;
    const c = this._ensureConflict(pairKey);
    c.tension = Math.max(0, Math.min(100, c.tension + delta));
    this._refreshConflictState(pairKey, c);
  },

  // Resolve the shared contested-sector catalog through the factions owner API for compatibility.
  contestedSectorFor(pairKey) {
    return contestedSectorForPair(pairKey);
  },

  _refreshConflictState(key, c) {
    const prev = c.state;
    c.state = c.tension >= WAR_THRESHOLD ? 'war' : (c.tension >= TENSE_THRESHOLD ? 'tense' : 'cold');
    if (c.state === 'war' && prev !== 'war' && this.bus) {
      const sides = key.split(':');
      // inf-war-digest: the archive that cites the week's biggest fact hears the declaration
      // with authored names and the contested ground â€” ids dedupe, names speak.
      const sectorId = CONTESTED[key] || null;
      this.bus.emit('conflict:warDeclared', {
        pairKey: key,
        sides,
        sideNames: sides.map(factionName),
        sectorId,
        sectorName: sectorId ? (SECTOR_NAME_BY_ID[sectorId] || null) : null,
      });
    }
  },

  _onDayTick(days) {
    const state = this.state || _state;
    if (!state) return;
    // 1) Negative reputation drifts toward neutral, capped at -30.
    for (const id of FACTION_IDS) {
      const rec = ensureFaction(state, id);
      if (rec.rep < -30) {
        const next = Math.min(-30, rec.rep + 2 * days);
        if (next !== rec.rep) this._setRepDirect(id, rec, next, 'decay');

      }
    }
    // 2) War resolution: every WAR_TICK (~once per sim-day here) accumulate momentum on active wars;
    //    flip the contested sector when momentum runs away.
    this._warAccumDays += days;
    if (this._warAccumDays >= 1) {
      this._warAccumDays = 0;
      // Recompute faction power once per day so NPC activity (sector ownership, visible haulers,
      // military losses) feeds war momentum. Cheap: a single pass over sectors + entity list.
      this._recomputeFactionPower(state);
      for (const key in state.conflicts) {
        const c = state.conflicts[key];
        if (c.state !== 'war') continue;
        const [a, b] = key.split(':');
        const pa = (state.factions[a] && state.factions[a].power) || 0;
        const pb = (state.factions[b] && state.factions[b].power) || 0;
        // Momentum = player's direct lean + the NPC power imbalance. Positive (favoring B) when
        // either the player leaned toward B OR B is simply stronger. This replaces the "symmetric
        // baseStrength â†’ momentum is player-driven" placeholder (audit #24).
        c.momentum = (c.momentum || 0) + c.playerLean * PLAYER_WEIGHT + (pb - pa) * POWER_WEIGHT;
        this._resolveFlip(key, c);
      }
    }
  },

  // Resolve one contested-sector flip when momentum runs away during a live war. Called from the
  // day tick and from the front-action feed, so a committed siege can turn the map mid-fight
  // instead of waiting for a boundary the player never sees.
  _resolveFlip(key, c) {
    const state = this.state || _state;
    if (!state || !c || c.state !== 'war') return false;
    if (Math.abs(c.momentum) < FLIP_THRESHOLD) return false;
    const [a, b] = key.split(':');
    const winner = c.momentum > 0 ? b : a; // positive lean/power favors side B
    const loser = winner === a ? b : a;
    const sectorId = CONTESTED[key];
    if (sectorId && state.world && state.world.sectors && state.world.sectors[sectorId]) {
      const previousOwner = state.world.sectors[sectorId].owner;
      c.flipSequence = Math.max(0, Math.floor(Number(c.flipSequence) || 0)) + 1;
      // playerLeanMag rides the flip receipt: the lean magnitude at the moment the front turned,
      // the same fact the rep swing below credits. Readers (the ship's ledger war page) use it to
      // witness a front the PLAYER pressed; a pure NPC-power flip files under nobody.
      c.lastFlip = { pairKey: key, sectorId, previousOwner, newOwner: winner,
        t: Number(state.simTime) || 0, flipId: `front:${key}:${c.flipSequence}`,
        playerLeanMag: Math.abs(Number(c.playerLean) || 0) };
      state.world.sectors[sectorId].owner = winner; // Â§0.6: factions writes sector owner
      if (this.bus) {
        this.bus.emit('conflict:flip', {
          ...c.lastFlip,
          winnerName: factionName(winner),
          loserName: factionName(loser),
          sectorName: SECTOR_NAME_BY_ID[sectorId] || null,
        });
        this.bus.emit('toast', {
          text: `${sectorLabel(sectorId)} changes hands â€” ${factionLabel(winner)} takes it from ${factionLabel(loser)}`,
          kind: 'warn',
          ttl: 7,
        });
      }
    }
    // Reward the side the player favored; penalize the other (spec warResolve). Only apply the
    // rep swing if the player actually leaned (a pure NPC-power flip shouldn't credit the player).
    const leanMag = Math.abs(c.playerLean);
    if (leanMag > 0) {
      this.applyRep(winner, 20 * leanMag, 'war_won');
      this.applyRep(loser, -30 * leanMag, 'war_lost');
    }
    c.tension = 50; c.momentum = 0;
    this._refreshConflictState(key, c);
    return true;
  },

  // Recompute each faction's `power` from world state: sector ownership (territory = power base),
  // visible economic activity (NPC haulers of that faction = trade power), minus recent military
  // losses (a faction losing ships is weakening). Kept cheap and bounded so a day-tick is fine.
  // This is the "faction power table" the audit (factions.js:331 comment) said was missing.
  _recomputeFactionPower(state) {
    if (!state.factions || !state.world) return;
    // Start every faction at a baseline so even un-tracked factions have a little inertia.
    const power = {};
    for (const id of FACTION_IDS) power[id] = 5;

    // (1) Territory: each owned sector adds power.
    const sectors = (state.world && state.world.sectors) || {};
    for (const sid in sectors) {
      const owner = sectors[sid].owner;
      if (owner && power[owner] != null) power[owner] += 6;
    }

    // (2) Economic activity: count visible NPC haulers per faction (the traffic system spawns these;
    // their presence = that faction is trading = economic power). Capped so a busy sector doesn't
    // dominate. Also count live stations of the faction (infrastructure).
    const haulerByFac = {};
    const stationByFac = {};
    const index = entityIndexObject(state);
    if (index) {
      for (const e of index.ships || []) accumulateFactionPowerEntity(e, power, haulerByFac, stationByFac);
      for (const e of index.stations || []) accumulateFactionPowerEntity(e, power, haulerByFac, stationByFac);
    } else {
      forEachLivingWorldActor(state, (e) => accumulateFactionPowerEntity(e, power, haulerByFac, stationByFac));
    }
    for (const id of FACTION_IDS) {
      power[id] += Math.min(12, (haulerByFac[id] || 0) * 2);  // haulers: trade power, capped
      power[id] += Math.min(8, (stationByFac[id] || 0) * 3);   // stations: infrastructure
    }

    // (2b) PQ-170.01: player-built infrastructure the faction leans on. Read-only over the
    // claims-owned ledger; the authored rung carries the number so data stays the single source.
    const growth = state.claims && state.claims.stationGrowth;
    if (growth && typeof growth === 'object') {
      for (const stationId in growth) {
        const rec = growth[stationId];
        if (!rec || !rec.factionId || power[rec.factionId] == null || !(rec.rung > 0)) continue;
        const step = stationGrowthLadderFor({ type: rec.type })[rec.rung - 1];
        if (step) power[rec.factionId] += Math.max(0, Number(step.powerBonus) || 0);
      }
    }
    const claimBodies = state.claims && state.claims.bodies;
    if (Array.isArray(claimBodies) && power.faction_scn != null) {
      for (const body of claimBodies) {
        if (body && body.depotSupport && body.depotSupport.supported === true) {
          power.faction_scn += DEPOT_SUPPORT_POWER;
        }
      }
    }
    const pulls = state.claims && state.claims.endgamePulls;
    if (pulls && pulls.completed && typeof pulls.completed === 'object') {
      const order = Array.isArray(pulls.completedOrder) ? pulls.completedOrder : Object.keys(pulls.completed);
      for (const pullId of order) {
        const rec = pulls.completed[pullId];
        const victim = rec && rec.victimFactionId;
        if (victim && power[victim] != null) power[victim] = Math.max(2, power[victim] - ENDGAME_PULL_POWER);
      }
    }

    // (3) Military health: a faction at -aggro (losing the war of attrition) is weakened. This ties
    // standing to power so a hated faction is also militarily diminished.
    for (const id of FACTION_IDS) {
      const rec = state.factions[id];
      if (!rec) continue;
      if (rec.aggro) power[id] = Math.max(2, power[id] - 6); // bleeding support
    }

    // Commit (eased toward the new value so power doesn't lurch day-to-day; reads as a slow shift).
    for (const id of FACTION_IDS) {
      const rec = state.factions[id];
      if (!rec) continue;
      const target = power[id];
      rec.power = rec.power + (target - rec.power) * 0.5;
    }
  },

  /** Durable exactly-once check shared by the gated standing handlers (P2):
   *  true when this faction's persisted causeLosses already carry the cause. */
  _causeLossRecorded(factionId, causeId) {
    if (!FACTION_BY_ID.get(factionId) || typeof causeId !== 'string' || !causeId.trim()) return false;
    const state = this.state || _state;
    const rec = state && state.factions ? state.factions[factionId] : null;
    if (!rec || !Array.isArray(rec.causeLosses)) return false;
    const id = causeId.trim().slice(0, 96);
    return rec.causeLosses.some((row) => row && row.causeId === id);
  },

  /** Remember the soft standing a charged kill or a discovered wreck actually took.
   *  Rival approval and a sealed-run zero are not bills. One row per cause. */
  _rememberCauseLoss(factionId, causeId, applied) {
    if (!FACTION_BY_ID.get(factionId)) return;
    if (typeof causeId !== 'string' || !causeId.trim()) return;
    const loss = Math.round(Number(applied));
    if (!Number.isInteger(loss) || !(loss < 0)) return;
    const state = this.state || _state;
    if (!state) return;
    const rec = ensureFaction(state, factionId);
    if (!Array.isArray(rec.causeLosses)) rec.causeLosses = [];
    const id = causeId.trim().slice(0, 96);
    if (rec.causeLosses.some((row) => row && row.causeId === id)) return;
    rec.causeLosses.push({ causeId: id, applied: loss, settled: false });
    while (rec.causeLosses.length > CAUSE_LOSS_CAP) rec.causeLosses.shift();
  },

  /** Full payment of one restitution returns that cause's stored delta and nothing else. */
  settleRestitutionStanding(payload) {
    if (!payload || payload.kind !== 'restitution' || payload.status !== 'paid') return 0;
    if (!(Number(payload.remainingCr) <= 0)) return 0;
    const causeId = typeof payload.causeId === 'string' ? payload.causeId.trim() : '';
    if (!causeId) return 0;
    const state = this.state || _state;
    if (!state || !state.factions) return 0;
    let restored = 0;
    for (const factionId of FACTION_IDS) {
      const rec = state.factions[factionId];
      if (!rec || !Array.isArray(rec.causeLosses)) continue;
      for (const entry of rec.causeLosses) {
        if (!entry || entry.causeId !== causeId || entry.settled === true) continue;
        entry.settled = true;
        restored += this.applyRep(factionId, -entry.applied, 'restitution_settled', causeId) || 0;
      }
    }
    return restored;
  },

  /** WF-09 â€” one standing receipt on the register's deed ring. The clock (decay, baseline
   *  seeding) moves standing without being something the player did, so it never files here. */
  _pushRepHistory(rec, value, reason, causeId) {
    const text = String(reason == null ? '' : reason);
    if (!text || text === 'init' || text === 'decay' || text.startsWith('spillover:')) return;
    if (!Array.isArray(rec.history)) rec.history = [];
    const entry = {
      value: Math.round(Number(value) || 0),
      reason: text.slice(0, 64),
      t: Math.max(0, Math.round(Number((this.state || _state) && (this.state || _state).simTime) || 0)),
    };
    if (typeof causeId === 'string' && causeId.trim()) entry.causeId = causeId.trim().slice(0, 96);
    if (entry.value === 0) return;
    rec.history.push(entry);
    while (rec.history.length > REP_HISTORY_CAP) rec.history.shift();
  },

  /** Decay path: write rep without diminishing returns, still recompute tier/flags + emit. */
  _setRepDirect(id, rec, newRep, reason) {
    const oldTier = rec.tier;
    const oldAggro = rec.aggro;
    const delta = newRep - rec.rep;
    rec.rep = clampRep(newRep);
    rec.tier = tierOf(rec.rep);
    rec.aggro = rec.rep <= AGGRO_THRESHOLD;
    if (this.bus) {
      if (rec.tier !== oldTier) {
        this.bus.emit('faction:repChanged', {
          factionId: id, delta, reason, newRep: rec.rep, newTier: rec.tier, tierChanged: true,
        });
      }
      if (rec.aggro !== oldAggro) this.bus.emit('faction:aggro', { factionId: id, isAggro: rec.aggro });
    }
  },

  // â”€â”€ newGame / save (Â§4.5: factions + conflicts serialize; factionMeta re-hydrated) â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

  newGame() {
    const state = this.state || _state;
    if (!state) return;
    if (this._appliedKillStanding) this._appliedKillStanding.clear();
    if (this._appliedDiscoveryReports) this._appliedDiscoveryReports.clear();
    if (this._appliedCausalityKills) this._appliedCausalityKills.clear();
    state.factions = {};
    state.conflicts = {};
    for (const id of FACTION_IDS) {
      ensureFaction(state, id);
    }
  },

  serialize() {
    const state = this.state || _state;
    return { factions: state.factions, conflicts: state.conflicts };
  },

  deserialize(data) {
    const state = this.state || _state;
    if (!data) return;
    // P2: validate BEFORE the restore boundary (assign + cache clear). A
    // corrupt slot fails loudly with the live run untouched; a ledger-less
    // payload is not a boundary at all. Loaded worlds always carry both
    // bags (serialize above), so absence means corruption, not migration.
    if (typeof data !== 'object' || Array.isArray(data)) {
      throw new TypeError('factions.deserialize: payload is not an object');
    }
    if (data.factions == null) return;
    if (typeof data.factions !== 'object' || Array.isArray(data.factions)) {
      throw new TypeError('factions.deserialize: factions bag is not an object');
    }
    if (data.conflicts != null && (typeof data.conflicts !== 'object' || Array.isArray(data.conflicts))) {
      throw new TypeError('factions.deserialize: conflicts bag is not an object');
    }
    for (const row of Object.values(data.factions)) {
      if (row != null && (typeof row !== 'object' || Array.isArray(row))) {
        throw new TypeError('factions.deserialize: faction row is not an object');
      }
    }
    state.factions = data.factions;
    state.conflicts = data.conflicts || {};
    // The durable rep and law ledgers just restored are the truth; dedupe keys minted against
    // the outgoing run must not gate deltas in the loaded world (recycled entity ids, durable
    // reportIds a different slot still has pending). A same-slot reload stays exactly-once
    // through those durable ledgers, not through these transient stores.
    if (this._appliedKillStanding) this._appliedKillStanding.clear();
    if (this._appliedDiscoveryReports) this._appliedDiscoveryReports.clear();
    if (this._appliedCausalityKills) this._appliedCausalityKills.clear();
    if (this._lawKillTruth) this._lawKillTruth.clear();
    // Migration (inf-war-ledger-page): lastFlip.playerLeanMag is a flip-time stamp a save written
    // before it simply lacks â€” that stays absent, and a corrupted value heals to absent, so a
    // war page is never filed from a lean nobody witnessed.
    for (const record of Object.values(state.conflicts)) {
      if (record && record.lastFlip
        && !Number.isFinite(Number(record.lastFlip.playerLeanMag))) {
        delete record.lastFlip.playerLeanMag;
      }
    }
    // Heal any missing fields / new factions added since the save was written.
    for (const id of FACTION_IDS) ensureFaction(state, id);
  },
};

// â”€â”€ Public read API (consumed by economy / ai / missions / ui; never mutates state) â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

/** Choice A's commission removes station markups, but never creates a discount by itself. */
export function stationSurchargeWaiverActive(state = _state) {
  return state?.story?.flags?.surcharges_cleared === true;
}

/** Pure standing-price read used by economy quotes and focused consequence tests. */
export function priceModForState(state, factionId) {
  const rec = state && state.factions ? state.factions[factionId] : null;
  const rep = rec ? rec.rep : 0;
  const t = Math.max(-1, Math.min(1, rep / 1000));
  const standingBuy = Math.max(0.70, Math.min(1.40,
    1 - 0.30 * Math.max(0, t) + 0.40 * Math.max(0, -t)));
  const sell = Math.max(0.70, Math.min(1.20,
    1 + 0.20 * Math.max(0, t) - 0.30 * Math.max(0, -t)));
  const surchargeWaived = standingBuy > 1 && stationSurchargeWaiverActive(state);
  return { buy: surchargeWaived ? 1 : standingBuy, sell, surchargeWaived };
}

// OUTLAW-HOUR: the dead dockAccess/missionAvailable gates are deleted. The live dock gate
// is dockDenyReason (via core/dockAccess resolveDockDeny), and the mission board replicates
// the standing gate itself â€” missionBoardOps filters offers by missionOfferMinRep and the
// accept path in missions.js checks both that floor and the authored rank step â€” so no
// second implementation of either rule remains.

/**
 * The chart's read of the Niner Bastion pool: ships left of the authored strength, the
 * sector it anchors, and when the next relief is due (sim-seconds). Pure read â€” the pool
 * is normalized on the faction record, never rebuilt here. Null for any other sector,
 * and for a state with no Concord record yet (an unstarted world reads "full" only
 * through ensureFaction on its first write, so a missing record is reported honestly).
 */
export function ninerBastionReadout(state, sectorId) {
  if (sectorId !== NINER_BASTION.sectorId) return null;
  if (!state || !state.factions) return null;
  const rec = state.factions[NINER_BASTION.factionId];
  if (!rec || typeof rec !== 'object') return null;
  const pool = normalizeBastionPool(rec.bastion);
  const now = Number(state.simTime) || 0;
  const dueInS = pool.nextReinforcementAt == null
    ? null
    : Math.max(0, Math.ceil(Number(pool.nextReinforcementAt) - now));
  return Object.freeze({
    bastionId: NINER_BASTION.id,
    name: NINER_BASTION.name,
    placeLabel: NINER_BASTION.placeLabel,
    sectorId: NINER_BASTION.sectorId,
    factionId: NINER_BASTION.factionId,
    stationId: NINER_BASTION.stationId,
    strength: pool.strength,
    maxStrength: NINER_BASTION.maxStrength,
    nextReinforcementAt: pool.nextReinforcementAt,
    reinforcementInS: dueInS,
    liveSlots: pool.slots.filter((s) => s.alive).map((s) => s.id),
  });
}

/** Bribe cost to clear minor hostility to the -29 floor; Infinity if too hated to bribe (spec). */
export function bribeCost(factionId, state = _state) {
  const rec = state && state.factions ? state.factions[factionId] : null;
  if (!rec) return 0;
  if (rec.rep > -30) return 0;            // not hostile â†’ n/a
  if (rec.rep <= -400) return Infinity;   // Hated tier or worse â†’ unbribeable
  const bribeCount = rec.bribesPaid > 0 ? 1 : 0; // escalation scales with prior bribes
  return Math.round((Math.abs(rec.rep) - 29) * 8 * (1 + 0.5 * bribeCount));
}
