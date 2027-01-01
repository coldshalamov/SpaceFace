// PL-154 Wrong way — Fly a freight lane against the flow: haulers flash hard, beacons go amber, a tug waits nose-on.
// Row (design/program/INFERENCE_PLANTS.md §A):
//   What happens: Fly a freight lane against the flow and every hauler coming at you flashes
//   hard; the lane's beacons turn amber as you pass. Far enough in, a tug meets you nose-on and
//   simply waits
//   What the player can do: Turn around; or argue with a tug
//
// Invariants:
// - Deterministic: state.simTime/state.tick only; no Math.random() or Date.now();
//   variety via hash32(seed, label, key) from src/core/rng.js.
// - No Three.js or DOM imports.
// - Memory bounded via WRONG_WAY_TUNING.memoryCap with FIFO + stale eviction.
// - NPC movement only via requestTrafficReaction/releaseTrafficReaction; oncoming haulers only
//   flash (no steering), and the tug spawns as its own holding hull, so nothing is leased here.
// - Cooldowns per hull key. All session state lives on `this`, never module-level.

import { finite, cappedRow, rosterEntity, clearFarPoint, sendOff, stepLeaving, chaseIntent } from '../plantSupport.js';
import { requestTrafficReaction } from '../trafficReactionLease.js';
import { makeShipEntitySpec } from '../ships.js';
import { reactionHull, reactionRole } from '../trafficReactionRole.js';
import { queryLane, queryTypes } from '../../core/entityQuery.js';
import { plantOwnsBody } from '../plantEntityViews.js';

export const PLANTS_WRONG_WAY_FLASH_EVENT = 'plants:wrongWayFlash';
export const PLANTS_WRONG_WAY_AMBER_EVENT = 'plants:wrongWayAmber';
export const PLANTS_WRONG_WAY_TUG_EVENT = 'plants:wrongWayTug';

export const WRONG_WAY_TUNING = Object.freeze({
  headOnRangeWu: 300,         // oncoming detection range
  oncomingRelSpeedWu: 90,     // closing speed at which a head-on pass counts
  oncomingDotMax: -0.6,       // player-vs-hauler velocity dot below this = against the flow
  flashDurationS: 2.5,        // "flashes hard": long lamp flash per oncoming hull
  hullCooldownS: 6,           // per-hull flash cooldown
  amberDurationS: 12,         // lane beacons hold their warning lamps this long as you pass
  beaconRangeWu: 420,         // beacons within this of the player turn warning
  tugCountThreshold: 4,       // oncoming hulls inside the window before the tug meets you
  tugWindowS: 45,             // the "far enough in" counting window
  tugAheadWu: 180,            // the tug meets you this far ahead of your bow, nose-on
  tugHoldS: 40,               // the tug simply waits this long
  tugRadius: 8,
  tugHull: 80,
  withFlowDecayS: 6,          // flying WITH the flow this long stands the tug down
  memoryCap: 32,
});

/**
 * Eligibility: an oncoming civilian hauler running the lane the player is flying against.
 */
export function isOncomingHauler(entity, rec = null, state = null, player = null) {
  return !!player && reactionHull(entity, state) && entity.data?.ai?.pirate !== true
    && reactionRole(entity.data, rec, true).oncoming;
}

/**
 * Geometry helper (pure): is the player flying against this hull's flow — a head-on closing?
 * Returns flow geometry or null.
 */
export function predictHeadOn(player, hauler, tuning = WRONG_WAY_TUNING) {
  if (!player || !hauler || !player.pos || !hauler.pos || !player.vel || !hauler.vel) return null;
  const rx = finite(player.pos.x) - finite(hauler.pos.x);
  const rz = finite(player.pos.z) - finite(hauler.pos.z);
  const dist = Math.hypot(rx, rz);
  if (!(dist <= tuning.headOnRangeWu)) return null;

  // Flow opposition: velocity directions oppose (cos of the angle below oncomingDotMax).
  const pSpeed = Math.hypot(finite(player.vel.x), finite(player.vel.z));
  const hSpeed = Math.hypot(finite(hauler.vel.x), finite(hauler.vel.z));
  if (!(pSpeed > 0 && hSpeed > 0)) return null;
  const dot = (finite(player.vel.x) * finite(hauler.vel.x) + finite(player.vel.z) * finite(hauler.vel.z));
  const cos = dot / (pSpeed * hSpeed);
  if (!(cos <= tuning.oncomingDotMax)) return null;

  // Closing head-on: separation shrinking fast.
  const rvx = finite(player.vel.x) - finite(hauler.vel.x);
  const rvz = finite(player.vel.z) - finite(hauler.vel.z);
  const closing = -(rx * rvx + rz * rvz) / Math.max(1, dist);
  if (!(closing >= tuning.oncomingRelSpeedWu * 0.4)) return null;
  const relSpeed = Math.hypot(rvx, rvz);
  if (!(relSpeed >= tuning.oncomingRelSpeedWu)) return null;

  return { dist, closing, relSpeed, dotNorm: dot };
}

const freshWrongWayRow = (now) => ({
    count: 0,
    windowStartAt: -Infinity,
    tugEntityId: null,
    tugAnnounced: false,
    tugHoldPoint: null,
    tugHeldUntil: -Infinity,
    withFlowSince: -1,
    tugStandDownAt: -Infinity,
    lastAt: now,
});
const wrongWayRowStale = (old, now) => now - old.lastAt > WRONG_WAY_TUNING.tugWindowS * 4;

/**
 * Memory-row builder (pure): the player's wrong-way window ledger, FIFO + stale eviction.
 */
export function wrongWayRowFor(memory, key, now, cap = WRONG_WAY_TUNING.memoryCap) {
  if (!memory || !key) return null;
  return cappedRow(memory, key, now, cap, freshWrongWayRow, wrongWayRowStale);
}

export const wrongWayOps = {
  _initWrongWay(ctx = {}) {
    this._wrongWayMemory = new Map();
    this._wrongWayHulls = new Map();
    this._wrongWayBeacons = [];
    this._wrongWayLastScanTick = -1;
  },

  _wrongWayMemoryMap() {
    if (!(this._wrongWayMemory instanceof Map)) this._wrongWayMemory = new Map();
    return this._wrongWayMemory;
  },

  /** Tick-gated beacon scan: once per sim tick, never once per hull. */
  _wrongWayScanBeacons(state) {
    const tick = Number.isInteger(state && state.tick) ? state.tick : 0;
    if (tick === this._wrongWayLastScanTick) return this._wrongWayBeacons;
    this._wrongWayLastScanTick = tick;
    const rows = queryTypes(state, 'beacon', this._wrongWayBeaconScratch || (this._wrongWayBeaconScratch = []), 'map');
    let keep = 0;
    for (let i = 0; i < rows.length; i++) {
      const e = rows[i];
      if (e && e.alive !== false && e.type === 'beacon' && e.pos && plantOwnsBody(state, e)
        && !(e.data && (e.data.isGate || e.data.isWormhole))) rows[keep++] = e;
    }
    rows.length = keep;
    this._wrongWayBeacons = rows;
    return this._wrongWayBeacons;
  },

  /**
   * Per-hull hook from the traffic dispatch (oncoming haulers). Haulers only flash hard —
   * they keep their lane, so this never claims the hull and answers false.
   */
  _reactWrongWay(e, rec, stations, state, player) {
    if (!state || (state.mode && state.mode !== 'flight')) return false;
    if (!isOncomingHauler(e, rec, state, player)) return false;
    if (!player || player.alive === false || !player.pos) return false;

    const now = finite(state.simTime, 0);
    const hulls = this._wrongWayHulls;
    let hullRow = hulls.get(e.id);
    if (!hullRow || !(now >= hullRow.lastAt)) {
      if (hullRow && !(now >= hullRow.lastAt)) hulls.delete(e.id);
      if (hulls.size >= WRONG_WAY_TUNING.memoryCap) {
        while (hulls.size >= WRONG_WAY_TUNING.memoryCap) hulls.delete(hulls.keys().next().value);
      }
      hullRow = { lastFlashAt: -Infinity, lastAt: now };
      hulls.set(e.id, hullRow);
    }
    hullRow.lastAt = now;

    const flow = predictHeadOn(player, e);
    if (!flow) return false;
    if (now - hullRow.lastFlashAt < WRONG_WAY_TUNING.hullCooldownS) return false;
    hullRow.lastFlashAt = now;

    // The hauler flashes hard and keeps its course.
    const data = e.data || (e.data = {});
    data.lampsFlashing = true;
    data.lampFlashUntil = now + WRONG_WAY_TUNING.flashDurationS;

    if (this.bus && typeof this.bus.emit === 'function') {
      this.bus.emit(PLANTS_WRONG_WAY_FLASH_EVENT, { hullId: e.id, relSpeed: Math.round(flow.relSpeed), t: now });
    }

    // The lane's beacons turn warning as you pass: their own lamp flags (which render) carry
    // it — no invented amber field.
    const beaconRangeSq = WRONG_WAY_TUNING.beaconRangeWu * WRONG_WAY_TUNING.beaconRangeWu;
    for (const ent of this._wrongWayScanBeacons(state)) {
      if (!plantOwnsBody(state, ent)) continue;
      const dx = ent.pos.x - player.pos.x;
      const dz = ent.pos.z - player.pos.z;
      if (dx * dx + dz * dz <= beaconRangeSq) {
        const bdata = ent.data || (ent.data = {});
        bdata.lampsFlashing = true;
        bdata.lampFlashUntil = now + WRONG_WAY_TUNING.amberDurationS;
        if (this.bus && typeof this.bus.emit === 'function') {
          this.bus.emit(PLANTS_WRONG_WAY_AMBER_EVENT, { beaconId: ent.id, until: bdata.lampFlashUntil, t: now });
        }
      }
    }

    // Far enough in: a tug meets you nose-on and simply waits.
    const row = wrongWayRowFor(this._wrongWayMemoryMap(), 'player', now);
    if (!row) return false;
    row.lastAt = now;
    if (now - row.windowStartAt > WRONG_WAY_TUNING.tugWindowS) {
      row.count = 1;
      row.windowStartAt = now;
    } else {
      row.count += 1;
    }

    const spawnEntity = this.helpers && this.helpers.spawnEntity;
    if (row.count >= WRONG_WAY_TUNING.tugCountThreshold && !row.tugEntityId && typeof spawnEntity === 'function') {
      const speed = Math.hypot(finite(player.vel.x), finite(player.vel.z)) || 1;
      const bearing = Math.atan2(finite(player.vel.z), finite(player.vel.x));
      const pos = clearFarPoint(state, player.pos, bearing);
      let tug = null;
      if (pos) {
        // A passive hull (like the other strangers) so lane traffic leaves it to the lease.
        const spec = makeShipEntitySpec('ship_hawser', {
          team: 2, factionId: 'faction_free', pos,
          ai: { archetype: 'drifter', passive: true },
        });
        tug = spawnEntity(spec);
        if (tug) {
          tug.data = tug.data || {};
          tug.data.trafficRole = 'tug';
          tug.data.plantsWrongWayTug = true;
          tug.data.holdingNoseOn = true;
          tug.data.transitCritical = true;
          tug.data.tetherable = true;
          tug.data.masslineTetherable = true;
        }
      }
      row.tugEntityId = tug && tug.id != null ? tug.id : null;
      row.tugAnnounced = false;
      row.tugHoldPoint = {
        x: finite(player.pos.x) + (finite(player.vel.x) / speed) * WRONG_WAY_TUNING.tugAheadWu,
        z: finite(player.pos.z) + (finite(player.vel.z) / speed) * WRONG_WAY_TUNING.tugAheadWu,
      };
      row.tugHeldUntil = Infinity; // the hold clock starts when the tug arrives nose-on
    }
    return false;
  },

  /**
   * Turn-around check, called per-hull for any eligible hull tick (or from the dispatch):
   * flying WITH the flow long enough stands the tug down. Never claims the hull.
   */
  _stepWrongWayTurnaround(state, player) {
    if (!state || (state.mode && state.mode !== 'flight')) return false;
    if (!player || player.alive === false) return false;
    const now = finite(state.simTime, 0);
    const row = wrongWayRowFor(this._wrongWayMemoryMap(), 'player', now);
    if (!row) return false;
    row.lastAt = now;

    stepLeaving(this);
    // Bring the tug in from out of sight; it announces itself when it arrives nose-on.
    if (row.tugEntityId != null && !row.tugAnnounced) {
      const tug = rosterEntity(state, row.tugEntityId);
      const hold = row.tugHoldPoint;
      if (tug && tug.alive !== false && tug.pos && hold) {
        const dx = hold.x - finite(tug.pos.x);
        const dz = hold.z - finite(tug.pos.z);
        const d = Math.hypot(dx, dz) || 1;
        requestTrafficReaction(this, tug, chaseIntent(tug, hold, null), 2);
        if (d <= 80) {
          row.tugAnnounced = true;
          row.tugHeldUntil = now + WRONG_WAY_TUNING.tugHoldS;
          if (this.bus && typeof this.bus.emit === 'function') {
            this.bus.emit(PLANTS_WRONG_WAY_TUG_EVENT, {
              tugId: row.tugEntityId, count: row.count, holdingUntil: row.tugHeldUntil, t: now,
            });
            this.bus.emit('audio:cue', {
              id: 'sfx_hauler_blast_lean', position: { x: player.pos.x, z: player.pos.z }, gain: 0.9, rate: 0.8,
            });
          }
        }
      }
    }

    const withFlow = (e) => {
      const flow = predictHeadOn(player, e);
      return !flow; // not head-on with anyone = with the flow (or off-lane)
    };
    if (row.tugEntityId != null) {
      if (now >= row.tugHeldUntil) {
        this._standDownTug(row, now, 'held');
        return false;
      }
      // Find any oncoming hull: still against the flow.
      let stillAgainst = false;
      const ships = queryLane(state, 'ships', this._wrongWayShipScratch || (this._wrongWayShipScratch = []), 'map');
      for (let i = 0; i < ships.length; i++) {
        const ent = ships[i];
        if (!ent || ent.alive === false || !plantOwnsBody(state, ent)) continue;
        if (isOncomingHauler(ent, null, state, player) && predictHeadOn(player, ent)) {
          stillAgainst = true;
          break;
        }
      }
      ships.length = 0;
      if (!stillAgainst) {
        if (row.withFlowSince < 0) row.withFlowSince = now;
        else if (now - row.withFlowSince >= WRONG_WAY_TUNING.withFlowDecayS) {
          this._standDownTug(row, now, 'turned');
        }
      } else {
        row.withFlowSince = -1;
      }
    }
    return false;
  },

  _standDownTug(row, now, reason) {
    const tug = row.tugEntityId != null ? rosterEntity(this.state, row.tugEntityId) : null;
    const own = tug && tug.alive !== false && plantOwnsBody(this.state, tug)
      && tug.data && tug.data.plantsWrongWayTug === true ? tug : null;
    if (own) own.data.holdingNoseOn = false;
    if (own) sendOff(this, row.tugEntityId);
    if (this.bus && typeof this.bus.emit === 'function') {
      this.bus.emit('plants:wrongWayStandDown', { tugId: row.tugEntityId, reason, t: now });
    }
    row.tugEntityId = null;
    row.tugAnnounced = false;
    row.tugHoldPoint = null;
    row.tugHeldUntil = -Infinity;
    row.count = 0;
    row.withFlowSince = -1;
  },

};
