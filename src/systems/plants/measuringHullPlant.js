// PL-206 The measuring hull — "A ship with no markings matches your course for a full sector,
// never closing, never falling behind. Break off and lose them; turn and confront — they
// bolt; or let them follow, and wonder what they were measuring"
//
// A seeded chance meeting: an unmarked stranger paces the player (holds a fixed wake offset,
// never closing, never falling behind — leased intents each sweep) until sector exit.
// Three outcomes:
// - Break off: sustain player speed above pace speed + breakSpeedMargin for breakHoldS —
//   the hull falls behind and despawns ("lose them").
// - Confront: turn toward the hull and close inside confrontRangeWu — they bolt (boosted
//   leased intent away, then polite despawn).
// - Let them follow: nothing happens; at sector exit the meeting ends with a "measured"
//   receipt and one wondering comms line.
//
// Invariants:
// - Deterministic: state.simTime / state.meta.seed / hash32 only; no Math.random/Date.now.
// - No Three.js / DOM imports. Pacing and bolting fly through the traffic reaction lease.
// - Bounded Maps capped by tuning.memoryCap; the pacer never closes inside paceOffsetWu/2.
// - Nothing runs while docked; gates/wormholes excluded; the player is never the NPC.

import * as encounter from '../plantSupport.js';
import { finite } from '../plantSupport.js';
import { makeShipEntitySpec } from '../ships.js';
import { requestTrafficReaction, rideInWake, releaseTrafficReaction } from '../trafficReactionLease.js';

export const MEASURING_HULL_EVENT = 'plants:measuringHull';

export const MEASURING_HULL_TUNING = Object.freeze({
  plId: 'pl206',
  spawnChancePct: 45,
  paceOffsetWu: 180,           // held behind the player's wake
  paceMaxRangeWu: 520,         // beyond this the pace has lapsed
  breakSpeedMarginWu: 60,      // sustain this much excess speed to lose them
  breakHoldS: 6,
  confrontRangeWu: 90,
  boltIntentS: 8,
  strangerTtlS: 1200,          // a full sector
  memoryCap: 16,
});

export const MEASURING_HULL_SCAN_LABEL = 'UNMARKED HULL';
export const MEASURING_HULL_WONDER_LINE = 'What were they measuring?';

/** Pure pace-point geometry: the fixed wake offset behind the player's heading. */
export function pacePoint(playerPos, playerVel, offsetWu) {
  if (!playerPos) return null;
  const vx = finite(playerVel && playerVel.x);
  const vz = finite(playerVel && playerVel.z);
  const speed = Math.hypot(vx, vz);
  const bx = speed > 1 ? -(vx / speed) * finite(offsetWu) : -finite(offsetWu);
  const bz = speed > 1 ? -(vz / speed) * finite(offsetWu) : 0;
  return { x: finite(playerPos.x) + bx, z: finite(playerPos.z) + bz };
}

/** Pure confront predicate: player inside range and heading toward the hull. */
export function isConfronting(player, hull, rangeWu) {
  if (!player || !hull || !player.pos || !hull.pos || !player.vel) return false;
  const dx = finite(hull.pos.x) - finite(player.pos.x);
  const dz = finite(hull.pos.z) - finite(player.pos.z);
  const dist = Math.hypot(dx, dz);
  if (!(dist <= finite(rangeWu))) return false;
  const speed = Math.hypot(finite(player.vel.x), finite(player.vel.z));
  if (speed < 1) return false;
  const headingX = finite(player.vel.x) / speed;
  const headingZ = finite(player.vel.z) / speed;
  const dot = (dx / (dist || 1)) * headingX + (dz / (dist || 1)) * headingZ;
  return dot >= 0.5; // within ~60 degrees of the hull bearing
}

export const measuringHullPlant = {
  modes: ['flight'],
  name: 'plants206',

  ...encounter.traffic,
  _memoryCap: MEASURING_HULL_TUNING.memoryCap,

  init(ctx) {
    encounter.beginTraffic(this, ctx);
  },

  update(dt) {
    encounter.trafficTurn.call(this, dt);
    this._pace();
  },

  _stepTraffic(now) {
    this._seeOff();
    const enc = this._memory.get('enc');
    if (enc) this._stepEncounter(enc, now);
  },

  // Fly off away from the pilot; gone only once he cannot see the hull.
  _seeOff() {
    const ids = this._memory.get('leaving');
    if (!ids) return;
    const player = this._player();
    if (!player || !player.pos) return;
    const still = encounter.stepSeeOff(this, ids, player.pos,
      (ent) => requestTrafficReaction(this, ent, encounter.awayIntent(ent.pos, player.pos), 3));
    if (still.length) this._memory.set('leaving', still);
    else this._memory.delete('leaving');
  },

  _stepEncounter(enc, now) {
    const hull = this._entity(enc.hullId);
    const player = this._player();
    if (!hull || hull.alive === false || !player || !player.pos) {
      this._loseThem(enc, now, 'hull_gone');
      return;
    }

    const dist = this._dist(hull.pos, player.pos);
    if (dist > MEASURING_HULL_TUNING.paceMaxRangeWu) {
      this._loseThem(enc, now, 'lapsed');
      return;
    }

    // Confront: turn and close inside confront range -> they bolt.
    if (isConfronting(player, hull, MEASURING_HULL_TUNING.confrontRangeWu)) {
      this._bolt(enc, hull, now);
      return;
    }

    // Break off: sustained excess speed over the pacer -> the hull falls behind and is lost.
    const speed = Math.hypot(finite(player.vel && player.vel.x), finite(player.vel && player.vel.z));
    if (speed >= this._paceSpeed(hull) + MEASURING_HULL_TUNING.breakSpeedMarginWu) {
      enc.breakAt = enc.breakAt == null ? now : enc.breakAt;
      if (now - enc.breakAt >= MEASURING_HULL_TUNING.breakHoldS) {
        this._loseThem(enc, now, 'broke_off');
        return;
      }
    } else {
      enc.breakAt = null;
    }
  },

  // Every turn: hold the wake offset, never closing, never falling behind.
  _pace() {
    const enc = this._memory?.get('enc');
    if (!enc || enc.resolved || !this._flight()) return;
    const hull = this._entity(enc.hullId);
    const player = this._player();
    if (!hull || hull.alive === false || !player || !player.pos) return;
    rideInWake(this, hull, player, MEASURING_HULL_TUNING.paceOffsetWu, 2);
  },

  // ---- internals ----

  _paceSpeed(player) {
    return Math.hypot(finite(player.vel && player.vel.x), finite(player.vel && player.vel.z));
  },

  _spawnHull(pos) {
    const spawnEntity = this.helpers && this.helpers.spawnEntity;
    if (typeof spawnEntity !== 'function') return null;
    const spec = makeShipEntitySpec('ship_drifter', {
      team: 2, factionId: 'faction_free', pos: { x: pos.x, z: pos.z },
      ai: { archetype: 'surveyor', passive: true },
    });
    encounter.markTransitCritical(spec);
    const ent = spawnEntity(spec);
    if (!ent || ent.id == null) return null;
    ent.data = ent.data || {};
    ent.data.plants = { ...(ent.data.plants || {}), [MEASURING_HULL_TUNING.plId]: { role: 'unmarked' } };
    ent.data.scanLabel = MEASURING_HULL_SCAN_LABEL;
    delete ent.data.callsign; // no markings
    this._owned.set(ent.id, { kind: 'pacer', expiresAt: this._now() + MEASURING_HULL_TUNING.strangerTtlS });
    return ent;
  },

  _onSectorEnter: encounter.chanceOnArrival(MEASURING_HULL_TUNING, function () {
    const player = this._player();
    const base = player && player.pos ? player.pos : { x: 0, z: 0 };
    const hull = this._spawnHull({ x: base.x - MEASURING_HULL_TUNING.paceOffsetWu * 1.5, z: base.z - 40 });
    if (!hull) return;
    this._capMemory();
    this._memory.set('enc', {
      hullId: hull.id,
      startedAt: this._now(),
      breakAt: null,
      resolved: false,
    });
  }),

  _bolt(enc, hull, now) {
    if (enc.resolved) return;
    enc.resolved = true;
    const away = Math.atan2(
      finite(hull.pos.z) - finite(this._player()?.pos?.z ?? 0),
      finite(hull.pos.x) - finite(this._player()?.pos?.x ?? 0),
    );
    requestTrafficReaction(this, hull, {
      moveX: 0, moveZ: 1, boost: true, fire: false, fireGroup: null, aimAngle: away, brake: false,
    }, MEASURING_HULL_TUNING.boltIntentS);
    this.bus.emit(MEASURING_HULL_EVENT, { kind: 'bolted', hullId: enc.hullId, t: now });
    this._capMemory();
    this._memory.set('bolt', { hullId: enc.hullId, until: now + MEASURING_HULL_TUNING.boltIntentS });
    this._memory.delete('enc');
  },

  _loseThem(enc, now, reason) {
    const hull = this._entity(enc.hullId);
    if (hull) releaseTrafficReaction(this, hull);
    this._memory.set('leaving', [enc.hullId]);
    this._memory.delete('enc');
    this.bus.emit(MEASURING_HULL_EVENT, { kind: 'lost_them', reason, t: now });
  },

  // Let them follow: the meeting ends at sector exit with a wondering receipt.
  _onSectorExit() {
    const enc = this._memory ? this._memory.get('enc') : null;
    const now = this._now();
    if (enc && !enc.resolved) {
      this._comms(`plants:${MEASURING_HULL_TUNING.plId}:wonder:${now}`, 'OPEN CHANNEL', MEASURING_HULL_WONDER_LINE, 6);
      this.bus.emit(MEASURING_HULL_EVENT, { kind: 'measured', hullId: enc.hullId, t: now });
    }
    this._resetSector();
  },

  _sweepExpired(now) {
    const bolt = this._memory.get('bolt');
    if (bolt && now >= bolt.until) {
      releaseTrafficReaction(this, this._entity(bolt.hullId));
      this._memory.set('leaving', [bolt.hullId]);
      this._memory.delete('bolt');
    }
    encounter.sweepExpired.call(this, now);
  },

  // Sector-scoped reset: the pacer dies, the bolt lease stamp (a session row) survives so
  // the bolting hull is still released and despawned politely after the sector line.
  _resetSector() {
    const enc = this._memory ? this._memory.get('enc') : null;
    if (enc) {
      releaseTrafficReaction(this, this._entity(enc.hullId));
      this._remove(enc.hullId);
    }
    const bolt = this._memory ? this._memory.get('bolt') : null;
    this._despawnOwned();
    if (this._memory) this._memory.clear();
    if (bolt) this._memory.set('bolt', bolt);
    if (this.bus) this.bus.emit(MEASURING_HULL_EVENT, { kind: 'reset', reason: 'sector_exit', t: this._now() });
  },
};
