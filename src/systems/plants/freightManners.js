// PL-145 Freight manners — Hold at a beacon, let three strings through, and the fourth flashes you across first.
// Row (design/program/INFERENCE_PLANTS.md §H):
//   What happens: Hold at a beacon and let three strings through and the fourth flashes you
//   across first. Never yield, and the strings close ranks — every crossing becomes a fight you
//   started
//   What the player can do: Yield; or make an enemy of the timetable
//
// Invariants:
// - Deterministic: state.simTime/state.tick only; no Math.random() or Date.now();
//   variety via hash32(seed, label, key) from src/core/rng.js.
// - No Three.js or DOM imports.
// - Memory bounded via FREIGHT_MANNERS_TUNING.memoryCap with FIFO + stale eviction.
// - NPC movement only via requestTrafficReaction/releaseTrafficReaction; closing ranks is a
//   leased block beat, aborted when refused.
// - Cooldowns per string key. All session state lives on `this`, never module-level.

import { finite } from '../plantSupport.js';
import { reactionHull, reactionRole } from '../trafficReactionRole.js';
import { requestTrafficReaction } from '../trafficReactionLease.js';
import { queryTypes } from '../../core/entityQuery.js';

export const PLANTS_MANNERS_YIELD_EVENT = 'plants:mannersYield';
export const PLANTS_MANNERS_FLASH_ACROSS_EVENT = 'plants:mannersFlashAcross';
export const PLANTS_MANNERS_RANKS_EVENT = 'plants:mannersRanksClosed';

export const FREIGHT_MANNERS_TUNING = Object.freeze({
  holdSpeedWu: 8,             // the player is "holding" below this speed
  crossingRadiusWu: 200,      // holding this close to a beacon is holding at a crossing
  stringRangeWu: 160,         // a string passes inside this of the holding player
  yieldCooldownS: 8,          // one counted yield per string pass
  yieldsForPriority: 3,       // let three strings through…
  crossSpeedWu: 70,           // crossing during a pass: player speed at or above this
  slightedThreshold: 1,       // never yield once and the ranks close
  blockDurationS: 3,
  hullBlockCooldownS: 5,
  leaderLampS: 1.2,           // the fourth string's leader flashes you across
  flashRepeatS: 45,           // after this long the crossing offers the flash again
  memoryCap: 24,              // bounded string + hull rows
});

export const FREIGHT_MANNERS_FLASH_LINE = 'Across you go. Quick.';
export const FREIGHT_MANNERS_RANKS_LINE = 'Close it up.';

/**
 * Eligibility: a loaded freight hull running a string through the crossing.
 */
export function isFreightStringHull(entity, rec = null, state = null) {
  return reactionHull(entity, state) && entity.data?.ai?.pirate !== true
    && reactionRole(entity.data, rec).freight;
}

/**
 * Decision helper (pure): is the player holding at a beacon crossing (slow, near a beacon)?
 */
export function holdingAtBeacon(player, beacons, tuning = FREIGHT_MANNERS_TUNING) {
  if (!player || !player.pos || !Array.isArray(beacons)) return null;
  const speed = Math.hypot(finite(player.vel && player.vel.x), finite(player.vel && player.vel.z));
  return crossingAt(player, beacons, tuning, speed);
}

function crossingBark(host, event, payload, id, text, ttl) {
  if (typeof host.bus?.emit !== 'function') return;
  host.bus.emit(event, payload);
  const voice = host.helpers?.voice;
  if (typeof voice?.say === 'function') voice.say({ channel: 'bark', id, text, kind: 'traffic', ttl });
}

function crossingAt(player, beacons, tuning, speed) {
  if (speed > tuning.holdSpeedWu) return null;
  for (const beacon of beacons) {
    if (!beacon || beacon.alive === false || !beacon.pos) continue;
    const d = Math.hypot(finite(player.pos.x) - finite(beacon.pos.x), finite(player.pos.z) - finite(beacon.pos.z));
    if (d <= tuning.crossingRadiusWu) return { beaconId: beacon.id, dist: d, speed };
  }
  return null;
}

/**
 * Memory-row builder (pure): manners bookkeeping, FIFO + stale eviction at the cap.
 */
export function mannersRowFor(memory, key, now, cap = FREIGHT_MANNERS_TUNING.memoryCap) {
  if (!memory || !key) return null;
  let row = memory.get(key);
  if (row && !(now >= row.lastAt)) row = null;
  if (!row) {
    if (memory.size >= cap) {
      for (const [id, old] of memory) {
        if (!(now >= old.lastAt) || now - old.lastAt > FREIGHT_MANNERS_TUNING.yieldCooldownS * 8) memory.delete(id);
      }
      while (memory.size >= cap) memory.delete(memory.keys().next().value);
    }
    row = {
      yields: 0,
      lastYieldAt: -Infinity,
      slighted: 0,
      flashedAt: -Infinity,
      lastAt: now,
    };
    memory.set(key, row);
  }
  return row;
}

export const freightMannersOps = {
  _initFreightManners(ctx = {}) {
    this._mannersMemory = new Map();
    this._mannersHulls = new Map();
    this._mannersLastScanTick = -1;
    this._mannersBeacons = [];
    this._mannersBeaconScratch = [];
  },

  _mannersMemoryMap() {
    if (!(this._mannersMemory instanceof Map)) this._mannersMemory = new Map();
    return this._mannersMemory;
  },

  /** Tick-gated beacon scan (bounded once per sim tick, not per hull). */
  _mannersScanBeacons(state) {
    const tick = Number.isInteger(state && state.tick) ? state.tick : 0;
    if (tick === this._mannersLastScanTick) return this._mannersBeacons;
    this._mannersLastScanTick = tick;
    this._mannersBeacons = queryTypes(state, 'beacon',
      this._mannersBeaconScratch || (this._mannersBeaconScratch = []), 'map');
    return this._mannersBeacons;
  },

  /**
   * Per-hull hook from the traffic dispatch: yields at the crossing, the fourth string's flash
   * across, and the closed ranks when you never yield. Returns true only while this hull is
   * flying its close-ranks block beat.
   */
  _reactFreightManners(e, rec, stations, state, player) {
    if (!state || (state.mode && state.mode !== 'flight')) return false;
    if (!player || player.alive === false || !player.pos) return false;
    const now = finite(state.simTime, 0);
    const row = mannersRowFor(this._mannersMemoryMap(), 'crossing', now);
    if (!row) return false;
    row.lastAt = now;

    const beacons = this._mannersScanBeacons(state);
    if (!isFreightStringHull(e, rec, state)) return false;
    const tuning = FREIGHT_MANNERS_TUNING;
    const speed = Math.hypot(finite(player.vel?.x), finite(player.vel?.z));
    const hold = crossingAt(player, beacons, tuning, speed);
    if (hold && row.flashedAt >= 0 && now - row.flashedAt >= tuning.flashRepeatS) {
      row.flashedAt = -Infinity;
      row.yields = 0;
    }
    const dx = finite(e.pos.x) - finite(player.pos.x), dz = finite(e.pos.z) - finite(player.pos.z);
    if (Math.hypot(dx, dz) > tuning.stringRangeWu) return false;
    if (hold) {
      if (now - row.lastYieldAt < tuning.yieldCooldownS || row.flashedAt >= 0) return false;
      if (row.yields >= tuning.yieldsForPriority) {
        row.flashedAt = now;
        row.yields = 0;
        const data = e.data || (e.data = {});
        data.lampsFlashing = true;
        data.lampFlashUntil = now + tuning.leaderLampS;
        crossingBark(this, PLANTS_MANNERS_FLASH_ACROSS_EVENT, { hullId: e.id, t: now },
          'plants:pl145:across', FREIGHT_MANNERS_FLASH_LINE, 4);
      } else {
        row.yields++;
        row.lastYieldAt = now;
        if (typeof this.bus?.emit === 'function') this.bus.emit(PLANTS_MANNERS_YIELD_EVENT, { hullId: e.id, yields: row.yields, t: now });
      }
      return false;
    }

    if (speed >= tuning.crossSpeedWu) row.slighted++;
    if (row.slighted < tuning.slightedThreshold) return false;
    const hulls = this._mannersHulls;
    let hullRow = hulls.get(e.id);
    if (!hullRow || !(now >= hullRow.lastAt)) {
      while (hulls.size >= tuning.memoryCap) hulls.delete(hulls.keys().next().value);
      hullRow = { lastBlockAt: -Infinity, lastAt: now };
      hulls.set(e.id, hullRow);
    }
    hullRow.lastAt = now;
    if (now - hullRow.lastBlockAt < tuning.hullBlockCooldownS) return false;
    const owned = requestTrafficReaction(this, e, {
      moveX: 0, moveZ: 1, boost: false, fire: false, fireGroup: null, aimAngle: Math.atan2(dz, dx), brake: true,
    }, tuning.blockDurationS);
    if (!owned) return false;
    hullRow.lastBlockAt = now;
    crossingBark(this, PLANTS_MANNERS_RANKS_EVENT, { hullId: e.id, slighted: row.slighted, t: now },
      'plants:pl145:ranks', FREIGHT_MANNERS_RANKS_LINE, 3);
    return true;
  },
};
