// PL-102 Mistaken — Park dead-still in a lane, lamps off, and a patrol mistakes you for a wreck.
// Row (design/program/INFERENCE_PLANTS.md §A):
//   What happens: Park dead-still in a lane for a minute, lamps off. A patrol sweeps you with
//   its lamp and taps your hull twice. Play dead through it and the recovery tug clamps on and
//   tows you in as a wreck
//   What the player can do: Wave a lamp and be on your way; or ride the tow in and explain
//   yourself at the dock
//
// Invariants:
// - Deterministic: state.simTime/state.tick only; no Math.random() or Date.now();
//   variety via hash32(seed, label, key) from src/core/rng.js.
// - No Three.js or DOM imports.
// - Memory bounded via MISTAKEN_TUNING.memoryCap with FIFO + stale eviction.
// - NPC movement only via requestTrafficReaction/releaseTrafficReaction; abort when refused.
//   (The patrol only sweeps and taps; the tug spawns as its own hull.)
// - Cooldowns per patrol key. All session state lives on `this`, never module-level.

import { finite, cappedRow } from '../plantSupport.js';
import { reactionHull, reactionRole } from '../trafficReactionRole.js';
import { requestTrafficReaction, releaseTrafficReaction } from '../trafficReactionLease.js';

export const PLANTS_MISTAKEN_SWEEP_EVENT = 'plants:mistakenSweep';
export const PLANTS_MISTAKEN_WAVE_OFF_EVENT = 'plants:mistakenWaveOff';
export const PLANTS_MISTAKEN_TOW_EVENT = 'plants:mistakenTow';

export const MISTAKEN_TUNING = Object.freeze({
  stillSpeedWu: 6,            // player is "dead-still" below this speed
  stillForS: 60,              // park dead-still for a minute
  sweepRangeWu: 260,          // patrol must be within this of the player to sweep
  tapGapS: 1.2,               // the two hull taps are this far apart
  graceAfterTapsS: 8,         // play dead through the taps for this long and the tug comes
  waveOffLampsS: 1.2,         // patrol lamp sweep duration
  waveOffS: 6,                // waving a lamp clears the mistake for this long afterwards
  towCooldownS: 90,           // after a tow, the same patrol will not re-sweep for this long
  towTugAheadWu: 26,          // the recovery tug clamps on this close
  tugStayS: 12,               // it stands by this long, or until you wake, then pulls off
  tugGoneWu: 700,             // pulled off and this far away (off the glass), it is gone
  tugLeaveS: 60,              // and it is gone this long after pulling off regardless
  tugRadius: 7,
  tugHull: 60,
  memoryCap: 16,              // bounded per-patrol + player-stillness rows
});

export const MISTAKEN_WAVE_OFF_LINE = 'On your way, then.';
export const MISTAKEN_TOW_LINE = 'Clamping on. Wreck protocol.';

/**
 * Eligibility: a live lawful patrol hull (role patrol/police/security/customs or ai.lawful).
 */
export function isMistakenPatrol(entity, rec = null, state = null) {
  if (!reactionHull(entity, state) || entity.data?.surrendered) return false;
  return entity.data?.ai?.lawful === true || entity.team === 1 || reactionRole(entity.data, rec, true).patrol;
}

/**
 * Decision helper (pure): is the player playing dead — dead-still with lamps off?
 */
export function playerPlayingDead(player, now, row, tuning = MISTAKEN_TUNING) {
  if (!player || !player.pos) return false;
  const vx = finite(player.vel && player.vel.x);
  const vz = finite(player.vel && player.vel.z);
  const still = Math.hypot(vx, vz) <= tuning.stillSpeedWu;
  const lampsOff = !player.data || (player.data.lampsOn !== true && player.data.lampsFlashing !== true);
  if (still && lampsOff) {
    if (!(Number.isFinite(row.stillSince) && row.stillSince >= 0)) row.stillSince = now;
  } else {
    row.stillSince = -1;
  }
  return Number.isFinite(row.stillSince) && row.stillSince >= 0 && now - row.stillSince >= tuning.stillForS;
}

const freshMistakenRow = (now) => ({
    stillSince: -1,
    phase: 'idle', // idle | sweeping | grace | towed
    phaseAt: -Infinity,
    tapsDone: 0,
    lastAt: now,
});
const mistakenRowStale = (old, now) => now - old.lastAt > MISTAKEN_TUNING.towCooldownS * 2;

/**
 * Memory-row builder (pure): per-patrol sweep bookkeeping, FIFO + stale eviction at the cap.
 */
export function mistakenRowFor(memory, key, now, cap = MISTAKEN_TUNING.memoryCap) {
  if (!memory || !key) return null;
  return cappedRow(memory, key, now, cap, freshMistakenRow, mistakenRowStale);
}

export const mistakenOps = {
  _initMistaken(ctx = {}) {
    this._mistakenMemory = new Map();
    this._mistakenPlayerRow = null;
  },

  _mistakenMemoryMap() {
    if (!(this._mistakenMemory instanceof Map)) this._mistakenMemory = new Map();
    return this._mistakenMemory;
  },

  /**
   * Per-hull hook from the traffic dispatch (patrol hulls). Runs the sweep → taps → tow
   * ladder and the wave-off escape. Returns true only while a tow/tap beat actively claims
   * the patrol's intent beat this tick (it holds nose-on to you), false otherwise.
   */
  _reactMistaken(e, rec, stations, state, player) {
    if (!state || (state.mode && state.mode !== 'flight')) return false;
    if (!player || player.alive === false || !player.pos) return false;
    // Before the patrol test: any traffic hull's turn tends the tug, so it outlives its patrol.
    if (this._mistakenTug) this._mistakenTendTug(state, player);
    if (!isMistakenPatrol(e, rec, state)) return false;

    const now = finite(state.simTime, 0);
    const memory = this._mistakenMemoryMap();
    const row = mistakenRowFor(memory, e.id, now);
    if (!row) return false;
    row.lastAt = now;

    // Shared player-stillness tracking lives on the first patrol's row key.
    const playerRow = row;
    const dead = playerPlayingDead(player, now, playerRow);
    const dist = Math.hypot(finite(player.pos.x) - finite(e.pos.x), finite(player.pos.z) - finite(e.pos.z));
    const lampsOnNow = !!player.data && (player.data.lampsOn === true || player.data.lampsFlashing === true);
    const moving = Math.hypot(finite(player.vel && player.vel.x), finite(player.vel && player.vel.z)) > MISTAKEN_TUNING.stillSpeedWu * 2;

    // Wave-off: the player waved a lamp or moved off — the mistake clears.
    if (row.phase !== 'idle' && row.phase !== 'towed' && (lampsOnNow || moving || !dead)) {
      const wasSwept = row.phase !== 'idle';
      row.phase = 'idle';
      row.tapsDone = 0;
      row.stillSince = -1;
      releaseTrafficReaction(this, e);
      if (wasSwept && this.bus && typeof this.bus.emit === 'function') {
        this.bus.emit(PLANTS_MISTAKEN_WAVE_OFF_EVENT, { patrolId: e.id, playerId: player.id, t: now });
        if (this.helpers && this.helpers.voice && typeof this.helpers.voice.say === 'function') {
          this.helpers.voice.say({
            channel: 'bark',
            id: 'plants:pl102:waveoff',
            text: MISTAKEN_WAVE_OFF_LINE,
            kind: 'traffic',
            ttl: 4,
          });
        }
      }
      return false;
    }

    if (row.phase === 'towed') {
      if (now - row.phaseAt >= MISTAKEN_TUNING.towCooldownS) {
        row.phase = 'idle';
        row.tapsDone = 0;
      }
      return false;
    }

    if (dist > MISTAKEN_TUNING.sweepRangeWu) return false;

    // Sweep: lamp sweep + two taps spaced by tapGapS.
    if (row.phase === 'idle' && dead) {
      row.phase = 'sweeping';
      row.phaseAt = now;
      row.tapsDone = 1;
      const pdata = e.data || (e.data = {});
      pdata.lampsFlashing = true;
      pdata.lampFlashUntil = now + MISTAKEN_TUNING.waveOffLampsS;
      this._mistakenTap(e, now);
      if (this.bus && typeof this.bus.emit === 'function') {
        this.bus.emit(PLANTS_MISTAKEN_SWEEP_EVENT, { patrolId: e.id, playerId: player.id, taps: 1, t: now });
      }
      return false;
    }

    if (row.phase === 'sweeping' && now - row.phaseAt >= MISTAKEN_TUNING.tapGapS && row.tapsDone < 2) {
      row.tapsDone = 2;
      row.phase = 'grace';
      row.phaseAt = now;
      this._mistakenTap(e, now);
      if (this.bus && typeof this.bus.emit === 'function') {
        this.bus.emit(PLANTS_MISTAKEN_SWEEP_EVENT, { patrolId: e.id, playerId: player.id, taps: 2, t: now });
      }
      return false;
    }

    // Grace elapsed while still playing dead: the recovery tug clamps on and tows you in.
    if (row.phase === 'grace' && now - row.phaseAt >= MISTAKEN_TUNING.graceAfterTapsS) {
      row.phase = 'towed';
      row.phaseAt = now;
      this._mistakenSpawnTug(e, state, player, now);
      return false;
    }

    return false;
  },

  _mistakenTap(e, now) {
    if (this.bus && typeof this.bus.emit === 'function') {
      this.bus.emit('audio:cue', {
        id: 'ui_deny',
        position: { x: e.pos.x, z: e.pos.z },
        gain: 0.7,
        rate: 1.3,
      });
    }
  },

  // The recovery tug is this plant's own hull: nothing else will ever fly it or take it away.
  // Not reset by _initMistaken, so a tug still in the world is never orphaned; a tug that a load
  // or New Game swept away fails the identity check and is forgotten.
  _mistakenTendTug(state, player) {
    const row = this._mistakenTug;
    const tug = row.tug;
    if (tug.alive === false || state.entities?.get(tug.id) !== tug) { this._mistakenTug = null; return; }
    const now = finite(state.simTime, 0);
    const dx = finite(tug.pos.x) - finite(player.pos.x);
    const dz = finite(tug.pos.z) - finite(player.pos.z);
    if (row.leftAt == null) {
      const woke = Math.hypot(finite(player.vel?.x), finite(player.vel?.z)) > MISTAKEN_TUNING.stillSpeedWu * 2
        || player.data?.lampsOn === true || player.data?.lampsFlashing === true;
      if (!woke && now - row.bornAt < MISTAKEN_TUNING.tugStayS) return;
      row.leftAt = now;
    }
    if (Math.hypot(dx, dz) > MISTAKEN_TUNING.tugGoneWu || now - row.leftAt >= MISTAKEN_TUNING.tugLeaveS) {
      this.helpers?.removeEntity?.(tug.id);
      this._mistakenTug = null;
      return;
    }
    // Turn before thrusting, so pulling off never drives the hull into the one it was beside.
    const aim = Math.atan2(dz, dx);
    this._routeIntent?.(tug, 0, Math.cos(aim - finite(tug.rot)) > 0.85 ? 1 : 0, false, aim, false);
  },

  _mistakenSpawnTug(patrol, state, player, now) {
    // One recovery tug at a time: a second mistake while it is still about sends no second hull.
    if (this._mistakenTug && state.entities?.get(this._mistakenTug.tug.id) === this._mistakenTug.tug) return;
    const spawnEntity = this.helpers && this.helpers.spawnEntity;
    const ahead = MISTAKEN_TUNING.towTugAheadWu, heading = finite(player.rot);
    const tug = typeof spawnEntity === 'function'
      ? spawnEntity({
        type: 'ship',
        pos: {
          x: finite(player.pos.x) + Math.cos(heading) * ahead,
          z: finite(player.pos.z) + Math.sin(heading) * ahead,
        },
        vel: { x: 0, z: 0 },
        rot: heading, // nose away from you, the way it will leave
        radius: MISTAKEN_TUNING.tugRadius,
        hull: MISTAKEN_TUNING.tugHull,
        hullMax: MISTAKEN_TUNING.tugHull,
        // A civilian recovery hull: it is after a "wreck", not after anybody. As team 1 with no ai it
        // read as a pirate, and every worker nearby fled it and never went back to work.
        team: 2,
        data: {
          ai: { passive: true, roe: 'hold_fire' },
          trafficRole: 'tug',
          plantsWreckTug: true,
          towTargetId: player.id,
          masslineTetherable: true,
          tetherable: true,
        },
      })
      : null;
    if (tug) this._mistakenTug = { tug, bornAt: now, leftAt: null };

    if (this.bus && typeof this.bus.emit === 'function') {
      this.bus.emit(PLANTS_MISTAKEN_TOW_EVENT, {
        patrolId: patrol.id,
        playerId: player.id,
        tugId: tug && tug.id != null ? tug.id : null,
        t: now,
      });
      this.bus.emit('comms:popup', {
        id: 'plants:pl102:tow',
        sender: 'TUG',
        category: 'traffic',
        text: MISTAKEN_TOW_LINE,
        ttl: 6,
      });
    }
  },
};
