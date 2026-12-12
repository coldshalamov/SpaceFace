// SWARM-06 — the Threat/affix/perk runtime (SWARM_ARCADE §6.4, §4.3).
//
// WHAT THIS IS
// ------------
// Three contracts land on live bodies, all gated on a live swarm-ruleset run:
//
//   * THREAT STAMPS. The door's Threat pick rides `run.telemetry.threats` (runSession stamps it
//     at begin, the wave planner already spent the pressure and purse halves). What remains is
//     per-body: Fast Lane scales every cohort hull's speed, Armoured Elites plates up the
//     champions. A body gets the stamp once — `data.swarmThreatStamped` — so a late
//     reinforcement reads the same wager the opening burst did.
//
//   * ELITE AFFIXES (§6.4). From round 6 — and any wave while a Threat is on — ONE champion
//     per round (the first boss or elite-role body stamped) carries one named trick, picked
//     by a seeded hash of run seed + wave + stamp ordinal so the same run meets the same
//     tricked hull every time; every other hull stays clean:
//       shielded  — a bubble eats the first hits; pop it
//       splitter  — bursts into two wasps on death
//       volatile  — explodes on death; chain fuel, rewards throwing it into the pack
//       magnetic  — drags the run's credit chips off the field and eats them
//       commander — hardens the hulls flying near it
//       hasted    — runs a third faster than its kin
//     From round 16 the veteran band doubles a seeded share of those champions: a second,
//     distinct trick on `data.swarmAffix2` — two behaviors, never a bigger number.
//     The scan runs on a cheap cadence; the kill/impact effects are receipt-driven.
//
//   * PERK EFFECTS. The two-slot loadout begin stamped on `run.telemetry.perks` gets its live
//     half here — the half only a tick can do. Bounty Hunter's pay scale sits inside
//     survivalRewards (the wallet's own seam); Gambler's shelf sits inside survivalDraft (the
//     shelf's own seam). What this file owns:
//       scavenger     — every 10th player kill requests a bonus chip through survivalRewards'
//                       own mint, so the chip pays the run wallet exactly like a cohort chip
//       overclock     — kills briefly speed and cool player guns
//       chain_reactor — kills chain into the nearest hostile hull
//       ram_plate     — the player's hull hits like a plated module: contact damage
//
// The burst deadline lives in run telemetry; it never writes Adventure credits or the profile.
import { swarmPassiveHullBonus } from '../data/swarmDraft.js';
import { SWARM_RANK_MAX, SWARM_RANK_SHIELD_ID, SWARM_RANK_SHIELD_PER_RANK, SWARM_CHAIN_REACTOR_ID, SWARM_OVERCLOCK_ID, swarmRunRank } from '../data/swarmRanks.js';
import { LAW_ARENA_IDS } from './survivalArena.js';
import {
  SWARM_COVER_BREAK_TICKS,
  SWARM_COVER_MAX_RANGE_WU,
  SWARM_COVER_MIN_RANGE_WU,
  SWARM_COVER_SCAN_EVERY_TICKS,
  SWARM_COVER_WINDOW_TICKS,
  coverRocksOf,
  findCoverRock,
  rockCoversLine,
} from './swarmCoverSeek.js';
import { findDivePull, livePullsOf } from './swarmDiveSeek.js';

import { createRewardDeathLedger, runOwnsReward } from '../combat/rewardEligibility.js';
import { scalarHitToDamagePacket } from '../combat/damage.js';
import { addSwarmHullMaxBonus, maintainSwarmPlayerMods, swarmRamDealtScale } from './playerModifiers.js';
import { liveSwarmRunUntilEnded as liveSwarmRun } from '../core/runState.js';
import { makeEnemySpawnSpec } from './combat.js';
import { findClearSpawnPoint } from './spawnClearance.js';
import { CREDIT_CHIP_KIND } from '../data/killRewards.js';
import { runHasPerk } from '../data/swarmPerks.js';
import {
  SWARM_AFFIXES,
  SWARM_AFFIX_BY_ID,
  swarmAffixFor,
  swarmLessonAffix,
  swarmAffixFromWave,
  swarmAffixVeteranFor,
  swarmAffixVeteranPct,
  swarmThreatEliteHullMult,
  swarmThreatSpeedMult,
} from '../data/swarmThreats.js';
import { swarmCourseFor } from '../data/swarmCourse.js';
import { queryTagged, registerEntityTag, syncEntityTags } from '../core/entityQuery.js';
import { isHostileToPlayer } from './scannerReadModel.js';

/** How often the stamp scan runs. Spawns also arrive as receipts, so 12 ticks is slack, not lag. */
const SWARM_ELITE_SCAN_TICKS = 12;
/** Seeded-affix hash stride: FNV over seed + wave + stamp ordinal. */
const SWARM_AFFIX_SALT = 0x51e7a2;
/** Veteran band: the second-affix roll rides its own salts so the primary pick never shifts. */
const SWARM_AFFIX_VETERAN_ROLL_SALT = 0x2f6e2b;
const SWARM_AFFIX_VETERAN_PICK_SALT = 0x85ebca;
/** Shielded: the bubble's hull. Small enough to pop fast, real enough to notice. */
const SWARM_AFFIX_BUBBLE = 70;
/** Hasted: §6.4 — a third faster than its kin. */
const SWARM_AFFIX_HASTE = 1.33;
/** Volatile: the blast's footprint and teeth. */
const SWARM_AFFIX_BLAST_RADIUS = 110;
const SWARM_AFFIX_BLAST_DAMAGE = 46;
const SWARM_AFFIX_BLAST_IMPULSE = 9;
/** Magnetic: how far a magnet elite reaches for chips, and the drag it puts on them. */
const SWARM_MAGNET_RADIUS = 170;
const SWARM_MAGNET_PULL = 46;
const SWARM_MAGNET_EAT_RADIUS = 14;
/** Commander: hardens nearby cohort hulls — a shield top-up the aura keeps fed. */
const SWARM_COMMANDER_RADIUS = 150;
const SWARM_COMMANDER_BONUS = 40;
const SWARM_COMMANDER_RATE = 14;
/** Splitter: the wasps it bursts into. */
const SWARM_SPLITTER_ENEMY = 'wasp_swarmer';
const SWARM_SPLITTER_COUNT = 2;
const SWARM_SPLITTER_EJECT = 16;
/** The spawn-budget requester id. Must carry the survival-wave prefix — the budget locks its
 * slots to the wave owner while a run is live. */
const SWARM_ELITE_OWNER = 'survival-wave:swarmElites';
/** Chain Reactor: one nearest hostile per link, up to four links. */
const SWARM_CHAIN_REACTOR_RANGE = 520;
const SWARM_CHAIN_REACTOR_DAMAGE = 40;
const SWARM_CHAIN_REACTOR_DEPTH = 4;
/** Scavenger: every Nth player kill drops a bonus chip. */
const SWARM_SCAVENGER_EVERY = 10;
/** The bonus chip's purse — small enough to be a trickle, real enough to chase. */
const SWARM_SCAVENGER_CREDITS = 25;
/** Overclock: seconds of faster, cooler fire after a kill. */
const SWARM_OVERCLOCK_SECONDS = 3;
/** Ram Plate: contact damage the player's hull deals, scaled from the measured impact. */
const SWARM_RAM_PLATE_DAMAGE = 34;
const SWARM_RAM_PLATE_MIN_DP = 220;
/** One ram per pair per window — a grinding contact pays once a beat, not every tick. */
const SWARM_RAM_PLATE_COOLDOWN_TICKS = 30;
/** Rider (inf-current-rider): one ride per window — 4 s on the current, 14 s between rides. */
const SWARM_RIDE_WINDOW_TICKS = 240;
const SWARM_RIDE_COOLDOWN_TICKS = 840;
/** Rider phase stagger: hull ids spread their ride starts so a marked band never rides as one. */
const SWARM_RIDE_PHASE_STRIDE_TICKS = 10;
/** Coverseek (inf-coverseek): one bounded verdict, refreshed at the scan cadence. */
const SWARM_COVER_HOLD_RADIUS = 10;
/** Diver (inf-well-dive): one commit per window — 6 s through the pull, 14 s between dives. */
const SWARM_DIVE_WINDOW_TICKS = 360;
const SWARM_DIVE_COOLDOWN_TICKS = 840;
/** Diver phase stagger: hull ids spread their commit starts so a marked band never dives as one. */
const SWARM_DIVE_PHASE_STRIDE_TICKS = 10;
/** Diver commit band: the detour through the pull is a real approach only from this far. */
const SWARM_DIVE_MIN_RANGE_WU = 240;
/** Inside this the dive is done — the hull arrived, and the ordinary brawl takes over. */
const SWARM_DIVE_ARRIVE_WU = 200;

function entityData(e) {
  return e && typeof e === 'object' && e.data && typeof e.data === 'object' ? e.data : null;
}

function simTickOf(state) {
  return Number.isFinite(state && state.tick) ? state.tick : 0;
}

/**
 * The seeded affix pick for one body. hash(seed ^ wave ^ ordinal): the same run stamps the
 * same hulls the same way, every replay. The veteran band reuses the law under its own
 * salts so a second trick can never shift the primary pick.
 */
/** FNV over seed + wave + ordinal (+ optional salt). Exported for focused stamp-gate tests. */
export function affixHash(seed, wave, ordinal, salt = SWARM_AFFIX_SALT) {
  let h = (seed >>> 0) ^ (salt >>> 0);
  h = Math.imul(h ^ (wave >>> 0), 0x01000193) >>> 0;
  h = Math.imul(h ^ (ordinal >>> 0), 0x01000193) >>> 0;
  return h >>> 0;
}

/** A body's affix vocabulary: the primary plus the veteran second when the band gave one. */
function bodyHasAffix(data, id) {
  return data.swarmAffix === id || data.swarmAffix2 === id;
}

/**
 * Aura holders (magnetic or commander, primary or veteran second) as a tag lane. The aura pass
 * used to walk the whole entity Map every tick only to learn whether any holder existed; that
 * existence gate now asks the lane. Writers: _stampAffix is the only post-spawn writer of
 * swarmAffix/swarmAffix2 and syncs after it; spawn literals and loaded bodies are tagged by the
 * index append. The aura body itself still walks the Map: the magnetic branch emits
 * swarm:chipStolen and moves chips cumulatively, so its iteration order is load-bearing.
 */
function isAuraHolder(e) {
  const data = entityData(e);
  return !!data && (bodyHasAffix(data, 'magnetic') || bodyHasAffix(data, 'commander'));
}
export const SWARM_AURA_TAG = registerEntityTag('swarmAuraHolder', isAuraHolder);
const auraScratch = [];

export const swarmElites = {
  name: 'swarmElites',
  id: 'swarmElites',

  init(ctx) {
    this.destroy();
    this.state = ctx.state;
    this.bus = ctx.bus || null;
    this.helpers = ctx.helpers || null;
    this.registry = ctx.registry || null;
    this._unsubs = [];
    this._reset();
    if (!this.bus || typeof this.bus.on !== 'function') return;
    this._unsubs.push(this.bus.on('entity:spawned', (p) => this._onSpawned(p)));
    this._unsubs.push(this.bus.on('entity:killed', (p) => this._onKilled(p)));
    this._unsubs.push(this.bus.on('combat:damage', (p) => this._onRideDamage(p)));
    this._unsubs.push(this.bus.on('combat:damage', (p) => this._onCoverDamage(p)));
    this._unsubs.push(this.bus.on('combat:damage', (p) => this._onDiveDamage(p)));
    this._unsubs.push(this.bus.on('physics:impact', (p) => this._onImpact(p)));
    this._unsubs.push(this.bus.on('run:started', () => this._reset()));
    this._unsubs.push(this.bus.on('run:ended', () => this._reset()));
  },

  destroy() {
    this._clearRides();
    this._clearCovers();
    this._clearDives();
    for (const off of this._unsubs || []) if (typeof off === 'function') off();
    this._unsubs = [];
  },

  newGame() {
    this._reset();
  },

  /**
   * The per-tick half: stamp what arrived, drag chips under magnets, feed commander shields.
   * The scan is cheap — a bounded cadence over a bounded room, never a per-entity allocs pass.
   */
  update(dt) {
    this._maintainPlatingRanks(this.state);
    this._maintainShieldRanks(this.state);
    // A01-05 — the Forge/Tap ledger's stateful copies (hull, mass, boost, spool,
    // forged names, Hot Core burn) share this same per-tick slot.
    maintainSwarmPlayerMods(this.state, this.helpers, dt);
    const st = this.state;
    const run = liveSwarmRun(st);
    if (!run) { this._clearRides(); this._clearCovers(); return; }
    // Active and cleanup both host live bodies; draft/refit pause the fight and pause us too.
    if (run.phase !== 'active' && run.phase !== 'cleanup') { this._clearRides(); this._clearCovers(); this._clearDives(); return; }
    const step = Math.max(0, Number(dt) || 0);
    this._scanIn -= 1;
    if (this._scanIn <= 0) {
      this._scanIn = SWARM_ELITE_SCAN_TICKS;
      this._stampPass(st, run);
    }
    this._auraPass(st, run, step);
    this._ridePass(st, run);
    this._coverPass(st, run);
    this._divePass(st, run);
  },

  // ---- the rider affix -------------------------------------------------------

  /**
   * inf-current-rider — the trick only a room with a field law can carry. A marked elite
   * with an accepted nonzero field force cuts its translation drive for one bounded window.
   * Flight consumes the life-bound ride state; the field and physics owners still own force.
   * A settled damage receipt, loss of accepted force or expiry ends the ride.
   */
  _ridePass(state, run) {
    if (!this._riders.size) return;
    const entities = state.entities;
    if (!entities || typeof entities.get !== 'function') return;
    const lawRoom = LAW_ARENA_IDS.includes(run.arenaId);
    const fields = this.registry && this.registry.get?.('fields');
    const tick = simTickOf(state);
    for (const e of this._riders) {
      const data = entityData(e);
      if (!data || e.alive === false || entities.get(e.id) !== e || !bodyHasAffix(data, 'rider')) {
        if (data) delete data.swarmRide;
        this._riders.delete(e);
        continue;
      }
      const ride = data.swarmRide;
      const life = e.occupantGeneration ?? null;
      if (ride && ride.life !== life) {
        delete data.swarmRide;
        delete data.swarmRideNextAt;
        continue;
      }
      const accepted = lawRoom && fields?.readAcceptedFieldAcceleration?.(e, this._rideAcceleration);
      const current = accepted && Number.isFinite(accepted.ax) && Number.isFinite(accepted.az)
        && (accepted.ax !== 0 || accepted.az !== 0);
      if (ride) {
        if (!current) this._endRide(e, data, 'current_ended', tick);
        else if (tick >= ride.until) this._endRide(e, data, 'done', tick);
        continue;
      }
      // First gate: the phase stagger spreads a marked band's ride starts off the hull id,
      // so they never all cut their drives on the same tick.
      if (data.swarmRideNextAt == null) {
        data.swarmRideNextAt = tick + (Number(e.id) || 0) % 97 * SWARM_RIDE_PHASE_STRIDE_TICKS;
      }
      if (tick < data.swarmRideNextAt || !current) continue;
      data.swarmRide = {
        life,
        until: tick + SWARM_RIDE_WINDOW_TICKS,
      };
    }
  },

  _onRideDamage(payload) {
    const state = this.state;
    if (!this._riders?.size || !(payload?.applied > 0)) return;
    const e = state.entities?.get(payload.targetId);
    const ride = e?.data?.swarmRide;
    if (!ride || e.alive === false || !this._riders.has(e)
      || ride.life !== (e.occupantGeneration ?? null)
      || (payload.targetGeneration != null && payload.targetGeneration !== ride.life)
      || !liveSwarmRun(state)) return;
    this._endRide(e, e.data, 'knocked_off', simTickOf(state));
  },

  _endRide(e, data, reason, tick) {
    const ride = data.swarmRide;
    if (!ride) return;
    delete data.swarmRide;
    // The cooldown counts from the ride's END: 4 s on the current, then 14 s off it.
    data.swarmRideNextAt = tick + SWARM_RIDE_COOLDOWN_TICKS;
  },

  // ---- the coverseek affix ---------------------------------------------------

  /**
   * inf-coverseek — the wave-4 orbit-strafe-cover slice. A marked elite at duel range scans
   * for a room rock sitting on its fire line to the player; while one does, it HOLDS: the
   * life-bound `swarmCover` record cuts forward/reverse drive authority in flightV3 (yaw and
   * strafe stay — the hull coasts its orbit behind the stone). The pilot flanks (the rock
   * leaves the line), lands a hit (the flush beat), or the window lapses, and the ordinary
   * intent closes again. The rock sweep runs at the scan cadence; expiry runs every tick.
   */
  _coverPass(state, run) {
    if (!this._coverSeekers.size) return;
    const entities = state.entities;
    if (!entities || typeof entities.get !== 'function') return;
    const tick = simTickOf(state);
    const player = state.playerId != null ? entities.get(state.playerId) : null;
    if (!player || player.alive === false || !player.pos) { this._clearCovers(); return; }
    this._coverScanIn -= 1;
    let rocks = null;
    if (this._coverScanIn <= 0) {
      this._coverScanIn = SWARM_COVER_SCAN_EVERY_TICKS;
      rocks = coverRocksOf(state);
    }
    for (const e of this._coverSeekers) {
      const data = entityData(e);
      if (!data || e.alive === false || entities.get(e.id) !== e || !bodyHasAffix(data, 'cover')) {
        if (data) delete data.swarmCover;
        this._coverSeekers.delete(e);
        continue;
      }
      const life = e.occupantGeneration ?? null;
      const cover = data.swarmCover;
      if (cover) {
        if (cover.life !== life || tick >= cover.until) { delete data.swarmCover; continue; }
        // Between scans the pass only lapses; on a sweep tick the recorded stone is
        // revalidated — a flank moves the line, and the hold must answer it.
        if (!rocks || !e.pos) continue;
        const rockBody = entities.get(cover.rockId);
        if (!rockBody || rockBody.alive === false || !rockBody.pos
          || !rockCoversLine(e, player, rockBody, SWARM_COVER_HOLD_RADIUS)) {
          delete data.swarmCover;
        }
        continue;
      }
      // Between scans the pass only lapses expired verdicts; a fresh seek waits for the sweep.
      if (!rocks) continue;
      if (data.swarmCoverBreakUntil != null && tick < data.swarmCoverBreakUntil) continue;
      if (!e.pos) continue;
      const dx = e.pos.x - player.pos.x;
      const dz = e.pos.z - player.pos.z;
      const dist = Math.hypot(dx, dz);
      if (dist < SWARM_COVER_MIN_RANGE_WU || dist > SWARM_COVER_MAX_RANGE_WU) continue;
      const found = findCoverRock(e, player, rocks, SWARM_COVER_HOLD_RADIUS);
      if (found) {
        data.swarmCover = { life, rockId: found.rockId, until: tick + SWARM_COVER_WINDOW_TICKS };
      }
    }
  },

  /** A landed hit flushes a covered elite: it brawls for a window before seeking cover again. */
  _onCoverDamage(payload) {
    const state = this.state;
    if (!this._coverSeekers?.size || !(payload?.applied > 0)) return;
    const e = state.entities?.get(payload.targetId);
    const data = e?.data;
    if (!data || !data.swarmCover || e.alive === false || !this._coverSeekers.has(e)
      || data.swarmCover.life !== (e.occupantGeneration ?? null)
      || (payload.targetGeneration != null && payload.targetGeneration !== data.swarmCover.life)
      || !liveSwarmRun(state)) return;
    delete data.swarmCover;
    data.swarmCoverBreakUntil = simTickOf(state) + SWARM_COVER_BREAK_TICKS;
  },

  _clearCovers() {
    for (const e of this._coverSeekers || []) {
      if (!e.data) continue;
      delete e.data.swarmCover;
    }
    this._coverSeekers?.clear();
  },

  _clearRides() {
    for (const e of this._riders || []) {
      if (!e.data) continue;
      delete e.data.swarmRide;
      delete e.data.swarmRideNextAt;
    }
    this._riders?.clear();
  },

  // ---- the diver affix --------------------------------------------------------

  /**
   * inf-well-dive — the commit-through slice of "enemies that use the environment". A marked
   * elite closing from range scans for a live room pull whose disc its line to the pilot
   * genuinely pierces; when one does, it COMMITS: the life-bound `swarmDive` record keeps
   * full drive authority (flightV3 bends the approach at the well instead — thrust through
   * the grip arrives hot and bent, guns live) until the pilot's hit breaks the commit, the
   * hull arrives at brawl range, the window lapses, or the well dries. The pull sweep runs at
   * the scan cadence and revalidates the recorded well by id; expiry and arrival run every
   * tick. Unlike Coverseek's hold or the Rider's drift, nothing is cut — the dive is thrust.
   */
  _divePass(state, run) {
    if (!this._divers.size) return;
    const entities = state.entities;
    if (!entities || typeof entities.get !== 'function') return;
    const tick = simTickOf(state);
    const player = state.playerId != null ? entities.get(state.playerId) : null;
    if (!player || player.alive === false || !player.pos) { this._clearDives(); return; }
    const fields = this.registry && this.registry.get?.('fields');
    const now = Number.isFinite(state.simTime) ? state.simTime : 0;
    this._diveScanIn -= 1;
    let pulls = null;
    if (this._diveScanIn <= 0) {
      this._diveScanIn = SWARM_ELITE_SCAN_TICKS;
      pulls = livePullsOf(fields, now);
    }
    for (const e of this._divers) {
      const data = entityData(e);
      if (!data || e.alive === false || entities.get(e.id) !== e || !bodyHasAffix(data, 'diver')) {
        if (data) delete data.swarmDive;
        this._divers.delete(e);
        continue;
      }
      const life = e.occupantGeneration ?? null;
      const dive = data.swarmDive;
      if (dive) {
        if (dive.life !== life) { delete data.swarmDive; continue; }
        if (tick >= dive.until) { this._endDive(e, data, 'done', tick); continue; }
        if (!e.pos) continue;
        const dx = player.pos.x - e.pos.x;
        const dz = player.pos.z - e.pos.z;
        if (dx * dx + dz * dz <= SWARM_DIVE_ARRIVE_WU * SWARM_DIVE_ARRIVE_WU) {
          this._endDive(e, data, 'arrived', tick);
          continue;
        }
        // On a sweep tick the recorded well is revalidated by id and its geometry refreshed —
        // a dried or moved pull must not own a bearing it no longer exerts.
        if (pulls) {
          const live = pulls.find((field) => field.id === dive.fieldId);
          if (!live) { this._endDive(e, data, 'well_gone', tick); continue; }
          dive.cx = live.center.x;
          dive.cz = live.center.z;
          dive.radius = Number(live.radius);
        }
        continue;
      }
      if (!pulls) continue;
      if (data.swarmDiveBreakUntil != null && tick < data.swarmDiveBreakUntil) continue;
      // The phase stagger spreads a marked band's commit starts off the hull id, so they
      // never all bend onto the same well bearing on the same tick.
      if (data.swarmDiveNextAt == null) {
        data.swarmDiveNextAt = tick + (Number(e.id) || 0) % 97 * SWARM_DIVE_PHASE_STRIDE_TICKS;
      }
      if (tick < data.swarmDiveNextAt) continue;
      if (!e.pos) continue;
      const dx = e.pos.x - player.pos.x;
      const dz = e.pos.z - player.pos.z;
      const dist = Math.hypot(dx, dz);
      if (dist < SWARM_DIVE_MIN_RANGE_WU) continue;
      const found = findDivePull(e, player, pulls);
      if (found) {
        data.swarmDive = {
          life,
          fieldId: found.fieldId,
          cx: found.cx,
          cz: found.cz,
          radius: found.radius,
          until: tick + SWARM_DIVE_WINDOW_TICKS,
        };
      }
    }
  },

  /** A landed hit breaks a committed dive — the hull goes back to the ordinary closing intent. */
  _onDiveDamage(payload) {
    const state = this.state;
    if (!this._divers?.size || !(payload?.applied > 0)) return;
    const e = state.entities?.get(payload.targetId);
    const data = e?.data;
    if (!data || !data.swarmDive || e.alive === false || !this._divers.has(e)
      || data.swarmDive.life !== (e.occupantGeneration ?? null)
      || (payload.targetGeneration != null && payload.targetGeneration !== data.swarmDive.life)
      || !liveSwarmRun(state)) return;
    this._endDive(e, data, 'knocked_off', simTickOf(state));
  },

  _endDive(e, data, reason, tick) {
    if (!data.swarmDive) return;
    delete data.swarmDive;
    // The cooldown counts from the commit's END, like the ride's: one dive, then a beat off.
    data.swarmDiveNextAt = tick + SWARM_DIVE_COOLDOWN_TICKS;
  },

  _clearDives() {
    for (const e of this._divers || []) {
      if (!e.data) continue;
      delete e.data.swarmDive;
      // A cooldown is only meaningful inside the run that earned it; leaving active combat
      // clears the old commit's beat with the record, exactly like the ride's.
      delete e.data.swarmDiveNextAt;
    }
    this._divers?.clear();
  },

  _reset() {
    this._clearRides();
    this._clearCovers();
    this._clearDives();
    this._riders = new Set();
    this._coverSeekers = new Set();
    this._divers = new Set();
    this._coverScanIn = 0;
    this._diveScanIn = 0;
    this._rideAcceleration = { ax: 0, az: 0, tick: 0 };
    this._scanIn = 0;
    this._affixOrdinal = 0;
    this._affixStampedWaves = new Set();
    if (this.state?.run?.telemetry) delete this.state.run.telemetry.overclockUntil;
    this._scavengerKills = 0;
    this._ramAt = new Map();
    if (this._deathLedger) this._deathLedger.clear();
    else this._deathLedger = createRewardDeathLedger();
  },

  /** Live readout for tests: affix count by id on live cohort bodies (veterans count both). */
  affixCensus() {
    const out = {};
    const entities = this.state && this.state.entities;
    if (!entities || typeof entities.forEach !== 'function') return out;
    entities.forEach((e) => {
      const data = entityData(e);
      if (!e || e.alive === false || !data) return;
      if (typeof data.swarmAffix === 'string') out[data.swarmAffix] = (out[data.swarmAffix] || 0) + 1;
      if (typeof data.swarmAffix2 === 'string') out[data.swarmAffix2] = (out[data.swarmAffix2] || 0) + 1;
    });
    return out;
  },

  // ---- stamping -------------------------------------------------------------

  _onSpawned(payload) {
    const run = liveSwarmRun(this.state);
    if (!run) return;
    const entity = payload && (payload.entity !== undefined ? payload.entity : null);
    const target = entity && typeof entity === 'object'
      ? entity
      : (payload && payload.id != null && this.state.entities && typeof this.state.entities.get === 'function'
        ? this.state.entities.get(payload.id)
        : null);
    if (target) this._stampBody(this.state, run, target);
  },

  /**
   * One pass over the room: threat stamps first (they govern whether affixes may ride at all),
   * then the seeded affix on every elite/champion body due one.
   */
  _stampPass(state, run) {
    const entities = state && state.entities;
    if (!entities || typeof entities.forEach !== 'function') return;
    const threats = run.telemetry && Array.isArray(run.telemetry.threats) ? run.telemetry.threats : [];
    const speedMult = swarmThreatSpeedMult(threats);
    const eliteHullMult = swarmThreatEliteHullMult(threats);
    const affixFloor = swarmAffixFromWave(threats);
    entities.forEach((e) => {
      if (!e || e.alive === false) return;
      const data = entityData(e);
      if (!data || data.runCohort !== 'survival') return;
      // Fast Lane / Armoured Elites — once per body, whichever wave let it in.
      if (data.swarmThreatStamped !== true && threats.length > 0) {
        data.swarmThreatStamped = true;
        if (speedMult !== 1) {
          if (Number.isFinite(e.maxSpeed)) e.maxSpeed *= speedMult;
          if (Number.isFinite(e.combatSpeed)) e.combatSpeed *= speedMult;
          if (Number.isFinite(e.thrust)) e.thrust *= speedMult;
          if (data.derived && data.derived.propulsion && Number.isFinite(data.derived.propulsion.combatSpeed)) {
            data.derived.propulsion = {
              ...data.derived.propulsion,
              combatSpeed: data.derived.propulsion.combatSpeed * speedMult,
            };
          }
        }
        const plated = data.boss != null || data.runRole === 'elite';
        if (eliteHullMult !== 1 && plated && Number.isFinite(e.hullMax)) {
          e.hullMax = Math.round(e.hullMax * eliteHullMult);
          if (Number.isFinite(e.hull)) e.hull = Math.min(e.hullMax, Math.round(e.hull * eliteHullMult));
          if (Number.isFinite(e.armorMax)) {
            e.armorMax = Math.round(e.armorMax * eliteHullMult);
            if (Number.isFinite(e.armorHp)) e.armorHp = Math.min(e.armorMax, Math.round(e.armorHp * eliteHullMult));
          }
        }
      }
      this._stampAffix(state, run, e, affixFloor);
    });
  },

  _stampBody(state, run, e) {
    const data = entityData(e);
    if (!data || data.runCohort !== 'survival') return;
    const threats = run.telemetry && Array.isArray(run.telemetry.threats) ? run.telemetry.threats : [];
    this._stampAffix(state, run, e, swarmAffixFromWave(threats));
  },

  /**
   * One champion per round: the first boss or elite-role body past the affix floor carries
   * the round's one named trick; later eligible bodies in the same wave stay clean. The hash keeps the
   * pick off the spawn path — a body the wave carried in from the last round reads the same
   * ordinal order it would have had, and two waves' stamps can never collide.
   */
  _stampAffix(state, run, e, affixFloor) {
    const data = entityData(e);
    if (!data) return;
    if (bodyHasAffix(data, 'rider')) this._riders.add(e);
    if (bodyHasAffix(data, 'cover')) this._coverSeekers.add(e);
    if (bodyHasAffix(data, 'diver')) this._divers.add(e);
    if (data.swarmAffix != null || data.swarmAffixChecked === true) return;
    const wave = Number.isInteger(data.runWave) ? data.runWave : (Number.isInteger(run.wave) ? run.wave : 0);
    data.swarmAffixChecked = true;
    if (wave < affixFloor) return;
    if (data.boss == null && data.runRole !== 'elite') return;
    // One named champion per round — the first eligible body stamped for this wave wins.
    if (!this._affixStampedWaves) this._affixStampedWaves = new Set();
    if (this._affixStampedWaves.has(wave)) return;
    this._affixStampedWaves.add(wave);
    const ordinal = this._affixOrdinal++;
    const seed = Number.isInteger(run.seed) ? run.seed : 1;
    // The rider's and diver's roads are the room's own field law, and those two rows sit last
    // in the catalog in a fixed order — so a room without a law rolls the room-agnostic head
    // short of both and every champion still carries one trick. A law room rolls the full
    // vocabulary.
    const lawRoom = Array.isArray(LAW_ARENA_IDS) && LAW_ARENA_IDS.includes(run.arenaId);
    const affixCount = lawRoom ? SWARM_AFFIXES.length : SWARM_AFFIXES.length - 2;
    const rolled = swarmAffixFor(affixHash(seed, wave, ordinal), affixCount);
    const affix = data.boss || run.telemetry?.circuit ? rolled
      : swarmLessonAffix(rolled, swarmCourseFor(wave, run.arenaId), data.lootTableId || data.enemyTypeId);
    if (!affix || !SWARM_AFFIX_BY_ID[affix]) return;
    data.swarmAffix = affix;
    data.swarmAffixWave = wave;
    // The veteran band (§6.4): from round 16 a seeded share of champions roll a second,
    // distinct trick — two behaviors on one body, never a bigger hull or a hotter gun. The
    // roll rides its own salts so band waves can never shift the primary pick, and the wave
    // gate is absolute — a live Threat brings affixes early, never the band.
    let affix2 = null;
    const veteranPct = swarmAffixVeteranPct(wave);
    if (veteranPct > 0 && affixHash(seed, wave, ordinal, SWARM_AFFIX_VETERAN_ROLL_SALT) % 100 < veteranPct) {
      const pick = swarmAffixVeteranFor(affixHash(seed, wave, ordinal, SWARM_AFFIX_VETERAN_PICK_SALT), affix, affixCount);
      if (pick && pick !== affix && SWARM_AFFIX_BY_ID[pick]) {
        affix2 = pick;
        data.swarmAffix2 = pick;
      }
    }
    syncEntityTags(state, e);
    this._applyAffixStamp(e, affix);
    if (affix2) this._applyAffixStamp(e, affix2);
    if (affix === 'rider' || affix2 === 'rider') this._riders.add(e);
    if (affix === 'cover' || affix2 === 'cover') this._coverSeekers.add(e);
    if (affix === 'diver' || affix2 === 'diver') this._divers.add(e);
    this._emit('swarm:affix', {
      id: e.id,
      affix,
      name: SWARM_AFFIX_BY_ID[affix].name,
      affix2,
      name2: affix2 ? SWARM_AFFIX_BY_ID[affix2].name : null,
      affixes: affix2 ? [affix, affix2] : [affix],
      veteran: affix2 != null,
      wave,
      pos: e.pos ? { x: e.pos.x, z: e.pos.z } : null,
    });
  },

  /**
   * The stamp-side effects an affix lands the moment it is marked — the bubble and the
   * legs. Splitter/volatile/magnetic/commander ride the kill and aura seams instead. A
   * distinct pair can never fire the same stamp twice.
   */
  _applyAffixStamp(e, affix) {
    if (affix === 'shielded') {
      const bubble = Math.max(Number.isFinite(e.shieldMax) ? e.shieldMax : 0, SWARM_AFFIX_BUBBLE);
      e.shieldMax = bubble;
      e.shield = bubble;
    }
    if (affix === 'hasted') {
      if (Number.isFinite(e.maxSpeed)) e.maxSpeed *= SWARM_AFFIX_HASTE;
      if (Number.isFinite(e.combatSpeed)) e.combatSpeed *= SWARM_AFFIX_HASTE;
      if (Number.isFinite(e.thrust)) e.thrust *= SWARM_AFFIX_HASTE;
    }
  },

  // ---- kills -----------------------------------------------------------------

  _onKilled(payload) {
    const run = liveSwarmRun(this.state);
    if (!run) return;
    const id = payload && payload.id;
    if (id == null) return;
    const victim = this.state.entities && typeof this.state.entities.get === 'function'
      ? this.state.entities.get(id)
      : null;
    if (!victim) return;
    const data = entityData(victim);
    const killerId = payload.killerId ?? (payload.provenance && payload.provenance.actorId);
    const playerKill = this.state.playerId != null && killerId === this.state.playerId;
    const player = this.state.entities && typeof this.state.entities.get === 'function'
      ? this.state.entities.get(this.state.playerId)
      : null;

    if (playerKill && this._deathLedger && !this._deathLedger.claim(victim)) return;

    // The lethal origin keeps the chain bounded even when combat defers a hit.
    const origin = payload.provenance;
    const links = origin?.kind === 'chain_reactor' ? (Number(origin.links) || 0) : 0;
    if (playerKill && swarmRunRank(run, SWARM_CHAIN_REACTOR_ID) > 0 && links < SWARM_CHAIN_REACTOR_DEPTH) {
      this._chainReactor(victim, player, run, links + 1);
    }
    // Scavenger — every Nth player kill drops a bonus chip through the run wallet's own mint.
    if (playerKill && runOwnsReward(victim) && runHasPerk(run, 'scavenger')) {
      this._scavengerKills += 1;
      if (this._scavengerKills % SWARM_SCAVENGER_EVERY === 0) {
        const pos = victim && victim.pos ? { x: victim.pos.x, z: victim.pos.z } : null;
        if (pos) {
          this._emit('swarm:bonusChip', {
            pos,
            credits: SWARM_SCAVENGER_CREDITS,
            reason: `swarm:perk:scavenger:${this._scavengerKills}`,
            wave: run.wave,
          });
          this._emit('swarm:perkTrigger', { perkId: 'scavenger', wave: run.wave });
        }
      }
    }
    // Overclock refreshes from simulation time, including kills made by the chain.
    if (playerKill && swarmRunRank(run, SWARM_OVERCLOCK_ID) > 0) {
      run.telemetry.overclockUntil = (Number(this.state.simTime) || 0) + SWARM_OVERCLOCK_SECONDS;
      this._emit('swarm:perkTrigger', { perkId: 'overclock', wave: run.wave });
    }

    // A veteran pair fires both of its tricks — a volatile splitter still blasts AND bursts.
    if (runOwnsReward(victim) && data && bodyHasAffix(data, 'volatile')) {
      // A volatile killed BY its own blast chain attributes through the killer that started it —
      // a body a thrown rock popped still belongs to the throw (the receipt's own provenance).
      this._blast(victim, playerKill ? this.state.playerId : (killerId != null ? killerId : id), 'volatile');
    }
    if (runOwnsReward(victim) && data && bodyHasAffix(data, 'splitter')) this._split(victim, run);
  },

  _chainReactor(victim, player, run, links) {
    const route = this.helpers?.routeCombatDamage;
    if (!victim.pos || !player || typeof route !== 'function' || !this.state.entities) return;
    let target = null;
    let nearestSq = SWARM_CHAIN_REACTOR_RANGE ** 2;
    this.state.entities.forEach((e) => {
      if (!e || e === victim || e.alive === false || !e.pos
        || (e.type !== 'ship' && e.type !== 'drone')
        || !isHostileToPlayer(e, player.team, this.state)) return;
      const dx = e.pos.x - victim.pos.x, dz = e.pos.z - victim.pos.z;
      const distanceSq = dx * dx + dz * dz;
      if (distanceSq <= nearestSq && (!target || distanceSq < nearestSq)) {
        target = e;
        nearestSq = distanceSq;
      }
    });
    if (!target) return;
    const pos = { x: target.pos.x, z: target.pos.z };
    const packet = scalarHitToDamagePacket({
      damage: SWARM_CHAIN_REACTOR_DAMAGE, damageType: 'explosive', pos,
      source: { kind: 'chain_reactor', chargeId: 'chain_reactor' },
    });
    this._emit('charge:detonated', { pos, radius: SWARM_AFFIX_BLAST_RADIUS, hits: [target.id],
      shoves: [], trigger: 'chain_reactor', hostId: victim.id });
    this._emit('swarm:perkTrigger', { perkId: 'chain_reactor', wave: run.wave });
    route.call(this.helpers, { attackerId: this.state.playerId, targetId: target.id, packet,
      origin: { kind: 'chain_reactor', id: victim.id, links } });
  },

  /**
   * The burst a volatile becomes: shared blast law — falloff by
   * distance, the damage router every other explosion uses, and the player's credit when the
   * player started it. Team-agnostic: the room's own hulls take it too — that is the throw the
   * affix is selling.
   */
  _blast(victim, attackerId, source) {
    if (!victim || !victim.pos) return;
    const helpers = this.helpers;
    const route = helpers && typeof helpers.routeCombatDamage === 'function'
      ? helpers.routeCombatDamage.bind(helpers)
      : null;
    if (!route) return;
    const entities = this.state.entities;
    if (!entities || typeof entities.forEach !== 'function') return;
    const ox = victim.pos.x, oz = victim.pos.z;
    const hits = [];
    entities.forEach((e) => {
      if (!e || e === victim || e.alive === false || !e.pos) return;
      if (e.type !== 'ship' && e.type !== 'asteroid') return;
      const dx = e.pos.x - ox, dz = e.pos.z - oz;
      const dist = Math.hypot(dx, dz);
      if (dist > SWARM_AFFIX_BLAST_RADIUS + (Number.isFinite(e.radius) ? e.radius : 0)) return;
      hits.push({ e, dist });
    });
    for (const { e, dist } of hits) {
      const falloff = Math.max(0.25, 1 - dist / (SWARM_AFFIX_BLAST_RADIUS + 1));
      const packet = scalarHitToDamagePacket({
        damage: Math.max(1, Math.round(SWARM_AFFIX_BLAST_DAMAGE * falloff)),
        damageType: 'explosive',
        pos: { x: ox, z: oz },
        source: { kind: source, chargeId: source },
      });
      packet.flags = { ignoreFriendlyFire: true, allowAnyTarget: true };
      route({
        attackerId,
        targetId: e.id,
        packet,
        origin: { kind: source, id: victim.id },
      });
      if (SWARM_AFFIX_BLAST_IMPULSE > 0) {
        const physics = helpers.combatPhysics;
        if (physics && typeof physics.applyImpulse === 'function') {
          const dx = e.pos.x - ox, dz = e.pos.z - oz;
          const len = Math.hypot(dx, dz) || 1;
          physics.applyImpulse({
            entityId: e.id,
            impulse: {
              x: (dx / len) * SWARM_AFFIX_BLAST_IMPULSE * falloff,
              z: (dz / len) * SWARM_AFFIX_BLAST_IMPULSE * falloff,
            },
            point: null,
            reason: source,
            tick: simTickOf(this.state),
            provenance: { actorId: attackerId, tag: 'swarm_affix_blast' },
          });
        }
      }
    }
    if (hits.length > 0 || source === 'volatile') {
      this._emit('charge:detonated', {
        pos: { x: ox, z: oz },
        radius: SWARM_AFFIX_BLAST_RADIUS,
        hits: hits.map((h) => h.e.id),
        shoves: [],
        trigger: source,
        hostId: victim.id,
      });
      this._emit('audio:cue', { id: 'sfx_explosion_small', position: { x: ox, z: oz }, gain: 0.6 });
    }
  },

  /**
   * Splitter's two wasps — through the wave's own budget requester so the split can never
   * silently overflow the cap, and stamped with the same cohort marks an ordinary stream body
   * carries so the run's reward and census seams count it.
   */
  _split(victim, run) {
    const helpers = this.helpers;
    if (!helpers || typeof helpers.spawnEntity !== 'function') return;
    if (!victim || !victim.pos) return;
    const budget = helpers.spawnBudget;
    const granted = budget && typeof budget.request === 'function'
      ? budget.request(SWARM_SPLITTER_COUNT, SWARM_ELITE_OWNER)
      : 0;
    if (granted <= 0) return;
    const wave = Number.isInteger(victim.data && victim.data.runWave)
      ? victim.data.runWave : (Number.isInteger(run.wave) ? run.wave : 0);
    let admitted = 0;
    const reserved = [];
    for (let i = 0; i < granted; i++) {
      const angle = (i === 0 ? 0.6 : -0.6);
      const pos = {
        x: victim.pos.x + Math.cos(angle) * SWARM_SPLITTER_EJECT,
        z: victim.pos.z + Math.sin(angle) * SWARM_SPLITTER_EJECT,
      };
      const spec = makeEnemySpawnSpec(SWARM_SPLITTER_ENEMY, 1, pos);
      if (!spec) continue;
      // R11: brood born inside a dying hull — the shared contract seats each child clear
      // of the corpse, the arena, and the siblings already admitted this split.
      const seat = findClearSpawnPoint(this.state, {
        x: pos.x, z: pos.z,
        radius: Number.isFinite(spec.radius) ? spec.radius : 10,
        vel: spec.vel || null,
        reserved,
      });
      if (!seat) continue;
      spec.pos.x = seat.x;
      spec.pos.z = seat.z;
      spec.data = spec.data || {};
      spec.data.ai = spec.data.ai || {};
      spec.data.ai.spawnContext = 'encounter';
      spec.data.ai.forcePlayerTarget = true;
      spec.data.ai.huntPlayer = true;
      spec.data.ai.moraleImmune = true;
      spec.data.ai.surrenderImmune = true;
      spec.data.ai.activity = { ...spec.data.ai.activity, kind: 'attack_run', reason: 'survival_pursuit', targetId: this.state.playerId ?? null };
      spec.data.combat = { ...spec.data.combat, targetId: this.state.playerId ?? null };
      spec.data.runCohort = 'survival';
      spec.data.runWave = wave;
      spec.data.runRole = 'fodder';
      spec.data.swarmSplit = true;
      const spawned = helpers.spawnEntity(spec);
      const sid = spawned && typeof spawned === 'object' ? spawned.id : spawned;
      if (sid == null) continue;
      if (budget && typeof budget.bindEntity === 'function' && !budget.bindEntity(sid, SWARM_ELITE_OWNER)) {
        continue;
      }
      admitted += 1;
      reserved.push({
        alive: true, pos: { x: seat.x, z: seat.z },
        radius: Number.isFinite(spec.radius) ? spec.radius : 10, vel: { x: 0, z: 0 },
      });
    }
    if (admitted < granted && budget && typeof budget.releaseSome === 'function') {
      budget.releaseSome(SWARM_ELITE_OWNER, granted - admitted);
    }
  },

  /**
   * Ram Plate — the player's hull hits like the plated module (§4.3). The receipt's own dp
   * scales the hit; a per-pair beat keeps a grinding contact honest instead of per-tick.
   */
  /**
   * The Shield rank card: +12 max shield per rank, welded to the live frame. A refit that
   * rebuilds shieldMax from the hull drops the bonus, so the weld is re-based on whatever
   * the frame reads now and re-applied.
   */
  _maintainShieldRanks(state) {
    const run = liveSwarmRun(state);
    if (!run) return;
    const player = state.playerId != null && state.entities && typeof state.entities.get === 'function'
      ? state.entities.get(state.playerId) : null;
    if (!player || player.alive === false || !Number.isFinite(player.shieldMax) || !player.data) return;
    const bonus = Math.min(SWARM_RANK_MAX, swarmRunRank(run, SWARM_RANK_SHIELD_ID)) * SWARM_RANK_SHIELD_PER_RANK;
    const mark = player.data.swarmRankShield;
    if (!mark && bonus === 0) return;
    if (!mark || player.shieldMax !== mark.base + mark.applied) {
      player.data.swarmRankShield = { base: player.shieldMax, applied: 0 };
    }
    const rec = player.data.swarmRankShield;
    if (rec.applied === bonus) return;
    const delta = bonus - rec.applied;
    player.shieldMax = rec.base + bonus;
    player.shield = Math.max(0, Math.min(player.shieldMax, (Number.isFinite(player.shield) ? player.shield : 0) + Math.max(0, delta)));
    rec.applied = bonus;
  },

  /**
   * The Plating rank card: +14 hull per rank off the pilot node count, welded to the live
   * frame (buying a rank heals the plate it added). `swarmPassiveHullBonus` is the one read
   * of the number, so no second copy lives here. The bonus joins the Glass Cannon base at
   * one seam (playerModifiers, via addSwarmHullMaxBonus).
   */
  _maintainPlatingRanks(state) {
    const run = liveSwarmRun(state);
    if (!run) return;
    const playerId = state.playerId;
    const player = playerId != null && state.entities && typeof state.entities.get === 'function'
      ? state.entities.get(playerId) : null;
    if (!player?.data || player.alive === false || !Number.isFinite(player.hullMax)) return;
    const bonus = swarmPassiveHullBonus(run);
    const delta = bonus - (player.data.swarmPlatingHullApplied || 0);
    if (delta === 0) return;
    const gained = addSwarmHullMaxBonus(player, delta, player.data.derived?.hullMax || 0);
    player.hull = Math.min(player.hullMax, player.hull + Math.max(0, gained));
    player.data.swarmPlatingHullApplied = bonus;
  },

  _onImpact(payload) {
    // Cheap gates first: the crowd's impact fanout is almost entirely NPC↔NPC contacts,
    // and liveSwarmRun pays a tick-memoized validateRunStateForTick + runPerkIds array
    // build per emit. Every gate below is a pure read, so testing player involvement
    // before the run admits nothing the old order rejected (and rejects nothing it
    // admitted).
    if (!payload || payload.playerInvolved !== true) return;
    const playerId = this.state.playerId;
    if (playerId == null) return;
    const otherId = payload.aId === playerId ? payload.bId : (payload.bId === playerId ? payload.aId : null);
    if (otherId == null) return;
    const run = liveSwarmRun(this.state);
    if (!run || !runHasPerk(run, 'ram_plate')) return;
    const other = this.state.entities && typeof this.state.entities.get === 'function'
      ? this.state.entities.get(otherId)
      : null;
    if (!runOwnsReward(other)) return;
    const dp = Number(payload.dp) || 0;
    if (dp < SWARM_RAM_PLATE_MIN_DP) return;
    const tick = simTickOf(this.state);
    const last = this._ramAt.get(otherId);
    if (last != null && tick - last < SWARM_RAM_PLATE_COOLDOWN_TICKS) return;
    this._ramAt.set(otherId, tick);
    if (this._ramAt.size > 64) this._ramAt.clear();
    const helpers = this.helpers;
    const route = helpers && typeof helpers.routeCombatDamage === 'function'
      ? helpers.routeCombatDamage.bind(helpers)
      : null;
    if (!route) return;
    // A01-05 Bumper Rails give: the run's own ram plate pays the ledger's dealt scale.
    const damage = Math.max(4, Math.round(
      SWARM_RAM_PLATE_DAMAGE * Math.min(2.5, dp / SWARM_RAM_PLATE_MIN_DP)
      * swarmRamDealtScale(this.state)));
    const packet = scalarHitToDamagePacket({
      damage,
      damageType: 'collision',
      pos: payload.pos ? { x: payload.pos.x, z: payload.pos.z } : null,
      source: { kind: 'ram_plate', chargeId: 'ram_plate' },
    });
    packet.flags = { ignoreFriendlyFire: true, allowAnyTarget: true };
    route({
      attackerId: playerId,
      targetId: otherId,
      packet,
      origin: { kind: 'ram_plate', id: playerId },
    });
    this._emit('swarm:perkTrigger', { perkId: 'ram_plate', wave: run.wave });
  },

  // ---- continuous auras --------------------------------------------------------

  /**
   * Magnetic drags the run's credit chips toward the marked hull and eats them on contact; the
   * stolen receipt goes through survivalRewards' own void seam so a swept clear can never pay
   * the chip back. Commander tops up the shields of the cohort hulls flying near it — the
   * hardening a strong account picked a Threat to earn.
   */
  _auraPass(state, run, dt) {
    const entities = state.entities;
    if (!entities || typeof entities.forEach !== 'function') return;
    // Existence only, so order-free: any live holder in the Map. Map order keeps the
    // SF_QUERY_VERIFY cross-check against the same Map walk this gate used to run.
    const holders = queryTagged(state, SWARM_AURA_TAG, auraScratch, 'map');
    const hasAura = holders.length > 0;
    holders.length = 0;
    if (!hasAura) return;
    entities.forEach((e) => {
      if (!e || e.alive === false || !e.pos) return;
      const data = entityData(e);
      if (!data) return;
      // A veteran can carry both auras — the magnetic branch no longer returns early.
      if (bodyHasAffix(data, 'magnetic')) {
        entities.forEach((pickup) => {
          if (!pickup || pickup.alive === false || pickup.type !== 'pickup' || !pickup.pos) return;
          const pd = pickup.data || {};
          if (pd.wallet !== 'run' && pd.kind !== CREDIT_CHIP_KIND && pd.swarmRepair !== true) return;
          const dx = e.pos.x - pickup.pos.x, dz = e.pos.z - pickup.pos.z;
          const dist = Math.hypot(dx, dz);
          if (dist > SWARM_MAGNET_RADIUS) return;
          if (dist <= SWARM_MAGNET_EAT_RADIUS) {
            pickup.alive = false;
            // The chip dies with its entitlement: survivalRewards voids it by body id so the
            // round-clear sweep cannot resurrect the payment. That is the steal being real.
            this._emit('swarm:chipStolen', { pickupId: pickup.id, pos: { x: pickup.pos.x, z: pickup.pos.z } });
            return;
          }
          const pull = (SWARM_MAGNET_PULL * dt) / Math.max(1, dist);
          pickup.pos.x += dx * pull * Math.min(1, dist / 4);
          pickup.pos.z += dz * pull * Math.min(1, dist / 4);
        });
      }
      if (bodyHasAffix(data, 'commander')) {
        entities.forEach((ally) => {
          if (!ally || ally === e || ally.alive === false || !ally.pos) return;
          const ad = entityData(ally);
          if (!ad || ad.runCohort !== 'survival' || ad.boss != null) return;
          const dx = ally.pos.x - e.pos.x, dz = ally.pos.z - e.pos.z;
          if (Math.hypot(dx, dz) > SWARM_COMMANDER_RADIUS) return;
          const baseMax = Number.isFinite(ally.shieldMax) ? ally.shieldMax : 0;
          const cap = baseMax + SWARM_COMMANDER_BONUS;
          const cur = Number.isFinite(ally.shield) ? ally.shield : 0;
          if (cur < cap) {
            ally.shield = Math.min(cap, cur + SWARM_COMMANDER_RATE * dt);
            ad.swarmCommanderShield = true;
          }
        });
      }
    });
  },

  _emit(event, payload) {
    if (this.bus && typeof this.bus.emit === 'function') this.bus.emit(event, payload);
  },
};

export default swarmElites;
