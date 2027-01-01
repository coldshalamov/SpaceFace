// Swarm supply drops (PQ-135) — the reason an endless mode is survivable at all.
//
// WHY THIS EXISTS
// ---------------
// The authored arc is thirty waves long and ends. A swarm run does not: it ends when you die, and
// with no way to recover hull, "how long can you last" collapses into "how much hull did you start
// with" — a stopwatch, not a game. Skill has to be able to buy back mistakes or there is nothing
// to get better at.
//
// So a cohort kill occasionally leaves a REPAIR CELL. Three things make it a decision rather than
// a handout:
//
//   * It drops WHERE THE BODY DIED, which in a swarm wave is inside the swarm. Taking it means
//     flying back into the thing you were escaping.
//   * It expires. A cell you decide to leave is a cell you lose, so "grab it now or take the fight
//     without it" is a real question with a clock on it.
//   * Each cell is a modest top-up. Chaining risky recoveries can restore a skilled pilot;
//     escalating enemy pressure ends the run, not an artificial ceiling on recovery.
//
// It leans HARDER when you are hurt. That is deliberate and it is not the game playing itself: a
// player at 20% hull is one mistake from over, and a swarm mode that only drops medicine to people
// who do not need it is a mode where every run ends the same way. The rate is a published curve,
// not a hidden hand.
//
// HOW IT IS BUILT
// ---------------
// Entirely on shipped seams. The cell is spawned as an ordinary `type:'pickup'` entity, so mining's
// magnet pulls it and mining's scoop collects it exactly like a credit chip, and physics' contact
// collection works too. It is claimed here on `pickup:collected` by ID from this system's OWN
// ledger — never by reading a field off the payload, because the two publishers of that event
// carry different payload shapes and only one of them fills in `wallet`. That is the same trap
// survivalRewards documents at its `_settleChip`, and the same answer.
//
// Init-order only: event-driven, never ticks.

import { mulberry32 } from '../core/rng.js';
import { liveSwarmRun, swarmLuckSeed } from '../core/runState.js';
import { swarmUpgradeAmount } from '../data/swarmUpgrades.js';
import { isRunCombatant, createRewardDeathLedger } from '../combat/rewardEligibility.js';
import { addCargo } from './cargo.js';
import { REPAIR_CANISTER_MASS } from '../core/pickupKind.js';

export const SWARM_REPAIR_KIND = 'swarm_repair';

/** Fraction of max hull one cell restores. A top-up, never a reset. */
export const SWARM_REPAIR_FRACTION = 0.22;
/** Seconds a cell survives on the board before the ordinary despawn sweep takes it. */
export const SWARM_REPAIR_TTL_S = 16;
/** A room wipe opens a few risky pickups, rather than an unbounded medicine pile. */
export const SWARM_REPAIR_MAX_LIVE = 3;
/** Zombies pace: a round pays one or two cells, never a pharmacy. */
export const SWARM_REPAIR_PER_ROUND_MAX = 2;
/** Kills between cells at full health. */
export const SWARM_REPAIR_INTERVAL_HEALTHY = 14;
/** Kills between cells when the hull is nearly gone. */
export const SWARM_REPAIR_INTERVAL_HURT = 5;
/** Hull fraction at or below which the interval is fully tightened. */
export const SWARM_REPAIR_HURT_AT = 0.3;
/** Hull fraction at or above which the interval is fully relaxed. */
export const SWARM_REPAIR_HEALTHY_AT = 0.85;

/**
 * Kills between supply drops, given how much hull is left. Linear between the two anchors, so the
 * curve is one line a player could be told outright: the more trouble you are in, the sooner the
 * next cell. Pure.
 */
export function swarmRepairInterval(hullFraction) {
  const f = Number.isFinite(hullFraction) ? Math.max(0, Math.min(1, hullFraction)) : 1;
  if (f <= SWARM_REPAIR_HURT_AT) return SWARM_REPAIR_INTERVAL_HURT;
  if (f >= SWARM_REPAIR_HEALTHY_AT) return SWARM_REPAIR_INTERVAL_HEALTHY;
  const t = (f - SWARM_REPAIR_HURT_AT) / (SWARM_REPAIR_HEALTHY_AT - SWARM_REPAIR_HURT_AT);
  const span = SWARM_REPAIR_INTERVAL_HEALTHY - SWARM_REPAIR_INTERVAL_HURT;
  return Math.max(1, Math.round(SWARM_REPAIR_INTERVAL_HURT + t * span));
}

/** How much hull one cell gives a hull of this size on this run. Pure. */
export function swarmRepairAmount(hullMax, run = null) {
  const max = Number.isFinite(hullMax) && hullMax > 0 ? hullMax : 0;
  if (max <= 0) return 0;
  return Math.max(1, Math.round(max * (SWARM_REPAIR_FRACTION + swarmUpgradeAmount(run, 'repair'))));
}

/**
 * The one repair heal: top a pilot up by one cell's worth, clamped to hullMax.
 * Returns the hull actually restored (0 when already full, dead, or hull-less) —
 * callers that charged for the repair refund on a zero. Used by the scavenged
 * cell below and by the floor's paid REPAIR RACK (fh2-floor-lifeline), so a
 * bought repair is never worth a different amount from a found one.
 */
export function applySwarmRepair(player, run) {
  if (!player || player.alive === false) return 0;
  const max = Number.isFinite(player.hullMax) && player.hullMax > 0 ? player.hullMax : 0;
  if (max <= 0) return 0;
  const before = Number.isFinite(player.hull) ? player.hull : max;
  const healed = Math.min(max, before + swarmRepairAmount(max, run));
  if (healed <= before) return 0;
  player.hull = healed;
  return healed - before;
}

export const swarmSupply = {
  name: 'swarmSupply',
  id: 'swarmSupply',

  init(ctx) {
    this.destroy();
    this.state = ctx.state;
    this.bus = ctx.bus || null;
    this.helpers = ctx.helpers || null;
    this._unsubs = [];
    this._reset();
    if (!this.bus || typeof this.bus.on !== 'function') return;
    this._unsubs.push(this.bus.on('entity:killed', (p) => this._onKilled(p)));
    this._unsubs.push(this.bus.on('swarm:broodKills', (p) => this._onBroodKills(p)));
    this._unsubs.push(this.bus.on('light:killed', (p) => { for (const b of p.batches) this._onBroodKills(b); }));
    this._unsubs.push(this.bus.on('run:loadoutReady', () => this._resupplyCharges(true)));
    this._unsubs.push(this.bus.on('run:transitioned', p => {
      if (p?.phase === 'draft') this._resupplyCharges(false);
    }));
    this._unsubs.push(this.bus.on('entity:spawned', (p) => this._onSpawned(p)));
    this._unsubs.push(this.bus.on('pickup:collected', (p) => this._onCollected(p)));
    this._unsubs.push(this.bus.on('entity:destroyed', (p) => this._onDestroyed(p)));
    this._unsubs.push(this.bus.on('run:ended', () => this._reset()));
    // Victory transitions straight into run:started without run:ended — the charge ledger
    // resets on both edges or the next run opens with the old one's supply state.
    this._unsubs.push(this.bus.on('run:started', () => this._reset()));
    // Same seam as the run owner: save:restoring/save:loaded replace state.run without
    // run:ended/run:started (runSession._onSaveLifecycle), so the supply ledger
    // (_sinceDrop/_live/_spent/_dropIndex/death claims) resets here or it outlives its run.
    this._unsubs.push(this.bus.on('save:loaded', () => this._reset()));
    this._unsubs.push(this.bus.on('save:restoring', () => this._reset()));
  },

  destroy() {
    for (const off of this._unsubs || []) if (typeof off === 'function') off();
    this._unsubs = [];
  },

  newGame() {
    this._reset();
  },

  /** No per-tick work: everything here hangs off a receipt. */
  update() {},

  _resupplyCharges(opening) {
    if (!liveSwarmRun(this.state) || !this.state.player?.cargo) return;
    const commodity = 'cmdty_impulse_charge';
    const held = this.state.player.cargo.items?.[commodity] || 0;
    const amount = Math.max(0, Math.min(opening ? 6 : 3, 6 - held));
    if (amount) addCargo(this.state, commodity, amount);
  },

  /** Kills since the last cell, for tests and the lab overlay. */
  killsSinceDrop() {
    return this._sinceDrop;
  },

  _reset() {
    this._sinceDrop = 0;
    this._dropIndex = 0;
    this._live = new Set();
    this._spent = new Set();
    this._roundDrops = 0;
    this._roundDropsWave = -1;
    this._deathLedger = createRewardDeathLedger();
  },

  _player() {
    const state = this.state;
    if (!state || state.playerId == null || !state.entities) return null;
    return typeof state.entities.get === 'function' ? state.entities.get(state.playerId) : null;
  },

  _hullFraction(player) {
    if (!player) return 1;
    const max = Number.isFinite(player.hullMax) && player.hullMax > 0 ? player.hullMax : 0;
    if (max <= 0) return 1;
    const hull = Number.isFinite(player.hull) ? player.hull : max;
    return Math.max(0, Math.min(1, hull / max));
  },

  _onKilled(payload) {
    const run = liveSwarmRun(this.state);
    if (!run) return;
    const id = payload && payload.id;
    if (id == null) return;
    const victim = this.state.entities && typeof this.state.entities.get === 'function'
      ? this.state.entities.get(id)
      : null;
    // Same gate the run economy uses: the cohort mark on the body, never a global "is a run live?"
    // question that would also catch ambient traffic.
    if (!isRunCombatant(victim) || !this._deathLedger.claim(victim)) return;

    this._advanceSupply(run, 1, victim, payload);
  },

  _onBroodKills(payload) {
    const run = liveSwarmRun(this.state);
    if (!run || run.phase !== 'active' || this.state.mode !== 'flight' || !payload) return;
    if (payload.wave !== run.wave) return;
    const count = Number(payload.count);
    if (!Number.isFinite(count) || count < 1) return;
    // Only the Brood owner's credited count is eligible. Environmental removals are not
    // player kills, and these bodies deliberately never emit entity:killed.
    this._advanceSupply(run, Math.trunc(count), null, payload);
  },

  _advanceSupply(run, count, victim, payload) {
    const pos = victim?.pos || payload?.pos;
    if (!pos || !Number.isFinite(pos.x) || !Number.isFinite(pos.z)) return;

    const player = this._player();
    // A full hull earns nothing — the cell would be litter, and the clock should not start until
    // there is something for it to give back.
    if (!player || this._hullFraction(player) >= 0.999) {
      this._sinceDrop = 0;
      return;
    }

    const interval = swarmRepairInterval(this._hullFraction(player));
    const tally = this._sinceDrop + count;
    const earned = Math.floor(tally / interval);
    this._sinceDrop = tally % interval;
    if (earned <= 0) return;
    // Despawn/collection usually removes these ids through receipts. Prune the dead
    // entries as well so a missed retirement receipt cannot close recovery forever.
    for (const id of this._live) {
      const cell = this.state.entities?.get(id);
      if (!cell || cell.alive === false) this._live.delete(id);
    }
    if (run.wave !== this._roundDropsWave) { this._roundDropsWave = run.wave; this._roundDrops = 0; }
    const budget = Math.max(0, SWARM_REPAIR_PER_ROUND_MAX - this._roundDrops);
    const drops = Math.min(earned, budget, Math.max(0, SWARM_REPAIR_MAX_LIVE - this._live.size));
    for (let i = 0; i < drops; i++) this._drop(run, victim, payload);
    this._roundDrops += drops;
  },

  _drop(run, victim, payload) {
    const helpers = this.helpers;
    if (!helpers || typeof helpers.spawnEntity !== 'function') return;
    const pos = (victim && victim.pos) || (payload && payload.pos);
    if (!pos || !Number.isFinite(pos.x) || !Number.isFinite(pos.z)) return;
    const state = this.state;
    const now = Number.isFinite(state.simTime) ? state.simTime : 0;
    const index = this._dropIndex++;
    const rng = mulberry32(((swarmLuckSeed(run) >>> 0) ^ Math.imul(index + 1, 0x9e3779b9)) >>> 0 || 1);
    const angle = rng() * Math.PI * 2;
    const eject = 12 + rng() * 14;

    const spawned = helpers.spawnEntity({
      type: 'pickup',
      pos: { x: pos.x, z: pos.z },
      vel: {
        x: (victim && victim.vel && Number.isFinite(victim.vel.x) ? victim.vel.x * 0.25 : 0)
          + Math.cos(angle) * eject,
        z: (victim && victim.vel && Number.isFinite(victim.vel.z) ? victim.vel.z * 0.25 : 0)
          + Math.sin(angle) * eject,
      },
      radius: 5,
      mass: REPAIR_CANISTER_MASS,
      physicsBody: { dynamic: true, mass: REPAIR_CANISTER_MASS },
      collides: true,
      data: {
        kind: SWARM_REPAIR_KIND,
        // `amount` is what the generic pickup pipeline reads to decide the thing is worth
        // collecting at all; the real figure is computed against the hull at scoop time, because a
        // cell picked up on a bigger hull should not be worth proportionally less.
        amount: 1,
        swarmRepair: true,
        masslineTetherable: true,
        swarmDropIndex: index,
        despawnAt: now + SWARM_REPAIR_TTL_S,
      },
    });
    const id = spawned && typeof spawned === 'object' ? spawned.id : spawned;
    if (id == null) return;
    this._live.add(id);
    this._emit('swarm:supplyDropped', {
      id, wave: run.wave, pos: { x: pos.x, z: pos.z }, ttl: SWARM_REPAIR_TTL_S,
    });
    // The drop is the decision point — the 16 s clock starts now, not at the
    // scoop. One toast (grouped by the toast lane when drops burst) and the
    // soft vent-chime ping at the drop position, a rate variant of the magnet
    // catch so the ear hears "grabbable" without confusing the two.
    this._emit('toast', { text: 'Repair cell on the field', kind: 'good', ttl: 3 });
    this._emit('audio:cue', {
      id: 'sfx_vent_chime', position: { x: pos.x, z: pos.z }, gain: 0.35, rate: 1.1,
    });
  },

  _onSpawned(payload) {
    // A cell can also arrive from a reload/replay path that did not go through _drop. Claim any
    // pickup that carries our mark so the ledger is the entity's truth, not this system's memory.
    const entity = payload && payload.entity;
    if (!entity || entity.type !== 'pickup') return;
    if (!entity.data || entity.data.kind !== SWARM_REPAIR_KIND) return;
    const dropIndex = entity.data.swarmDropIndex;
    if (dropIndex != null && this._spent && this._spent.has(dropIndex)) return;
    this._live.add(entity.id);
  },

  /**
   * The player flew through it (or the magnet pulled it in). Claim it BY ID from our own ledger:
   * the two publishers of `pickup:collected` do not agree on payload shape, and reading a field
   * off the payload is exactly how a chip the ship physically touched once paid nothing.
   */
  _onCollected(payload) {
    const id = payload && payload.pickupId;
    if (id == null || !this._live.has(id)) return;
    // Both physical collectors use this receipt to decide whether the cell is consumed.
    payload.acceptedAmount = 0;
    payload.rejectedAmount = 1;
    const run = liveSwarmRun(this.state);
    if (!run) return;
    if (payload.collectorId != null && payload.collectorId !== this.state.playerId) return;
    const player = this._player();
    if (!player || player.alive === false) return;
    const max = Number.isFinite(player.hullMax) && player.hullMax > 0 ? player.hullMax : 0;
    if (max <= 0) return;
    // Hull is written only through applySwarmRepair for the same reason economy.js:1602 and
    // uniqueLootAbilities.js:343 write it directly: the combat kernel is the single authority
    // on DAMAGE, and there is no healing kernel to route through. The clamp is the contract.
    const restored = applySwarmRepair(player, run);
    if (restored <= 0) return;
    const dropIndex = this.state.entities?.get(id)?.data?.swarmDropIndex;
    this._live.delete(id);
    if (dropIndex != null) this._spent.add(dropIndex);
    payload.acceptedAmount = 1;
    payload.rejectedAmount = 0;
    this._emit('swarm:supplyCollected', {
      id,
      wave: run.wave,
      restored: Math.round(restored),
      hull: player.hull,
      hullMax: max,
    });
    this._emit('toast', {
      // A repair is the hull that came back, not a percentage that can already read 100
      // (DEMO-SWARM-UX-2: 'Repair cell — hull 100%' read as a no-op).
      text: `Repair cell — +${Math.max(1, Math.round(restored))} hull`,
      kind: 'good',
      channel: 'combat',
      ttl: 2.2,
    });
  },

  _onDestroyed(payload) {
    const id = payload && payload.id;
    if (id == null) return;
    this._live.delete(id);
  },

  _emit(event, payload) {
    if (this.bus && typeof this.bus.emit === 'function') this.bus.emit(event, payload);
  },
};
