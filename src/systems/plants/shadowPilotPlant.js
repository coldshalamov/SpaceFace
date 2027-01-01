// PL-133 The shadow pilot — "A brand-new pilot latches onto your wake and copies everything:
// your line, your route, your parking. Dock, and they dock behind you, badly. Fly well, and
// in three towns meet a pilot who flies well; fly like a maniac, and meet that instead"
//
// A seeded chance meeting: a rookie stranger spawns on the player's wake and copies it
// (leased intent, matching the player's speed from the wake point). The shadow window tallies the player's
// style: physics:impact receipts with the player on one side count as maniac; a clean window
// reads as flying well. When the player docks during the window, the rookie docks behind
// them, badly (one comms line), and the window closes. Three towns later (the 3rd dock
// approach after the window), an echo pilot greets the player according to the recorded
// style: one comms line, then the meeting ends.
//
// Invariants:
// - Deterministic: state.simTime / state.meta.seed / hash32 only; no Math.random/Date.now.
// - No Three.js / DOM imports. The rookie's wake-copying flies through the traffic reaction
//   lease (rideInWake) — the module is the rookie's single intent writer.
// - Bounded Maps capped by tuning.memoryCap; one echo per style record; cooldowns on
//   dock parking lines.
// - Nothing runs while docked (update gates on flight; dock:range events are the parking
//   seam only); gates/wormholes excluded; the player is never the NPC.

import * as encounter from '../plantSupport.js';
import { finite } from '../plantSupport.js';
import { makeShipEntitySpec } from '../ships.js';
import { requestTrafficReaction, rideInWake, releaseTrafficReaction } from '../trafficReactionLease.js';

export const SHADOW_PILOT_EVENT = 'plants:shadowPilot';
export const SHADOW_PILOT_ECHO_EVENT = 'plants:shadowPilotEcho';

export const SHADOW_PILOT_TUNING = Object.freeze({
  plId: 'pl133',
  spawnChancePct: 55,
  wakeOffsetWu: 90,            // the rookie holds this far back on the wake
  shelterS: 8,                 // after a shot lands, how long the rookie hides behind the player
  followRangeWu: 320,          // beyond this the copy has lapsed for this sweep
  shadowWindowS: 240,          // the rookie shadows for at most this long
  styleImpactsForManiac: 2,    // player impacts during the window -> "like a maniac"
  impactImpulseMin: 20,        // a real hit counts, contact-resolution brushes do not
  impactCooldownS: 1,          // a sustained grind on the same hull is one impact
  towns: 3,                    // meet the echo at the third town (dock approach) after
  parkLineCooldownS: 60,
  echoTtlS: 240,
  strangerTtlS: 900,
  memoryCap: 16,
});

export const SHADOW_PILOT_CALLSIGN = 'ROOKIE';
export const SHADOW_PILOT_PARK_LINE = 'They dock behind you. Badly.';
export const SHADOW_PILOT_ECHO_GOOD = 'You fly clean. Me too now.';
export const SHADOW_PILOT_ECHO_MANIAC = 'I fly just like you. Watch.';

/** Pure style verdict from the window tallies. */
export function shadowPilotStyle(impacts, tuning = SHADOW_PILOT_TUNING) {
  return Number(impacts) >= tuning.styleImpactsForManiac ? 'maniac' : 'well';
}

export const shadowPilotPlant = {
  modes: ['flight'],
  name: 'plants133',

  ...encounter.traffic,
  _memoryCap: SHADOW_PILOT_TUNING.memoryCap,

  init(ctx) {
    const on = encounter.beginTraffic(this, ctx);
    on('physics:impact', (p) => this._onImpact(p));
    on('dock:range', (p) => this._onDockRange(p));
    on('combat:damage', (p) => this._onDamage(p));
  },

  update(dt) {
    encounter.trafficTurn.call(this, dt);
    this._copyWake();
  },

  _stepEncounter(enc, now) {
    const rookie = this._entity(enc.rookieId);
    const player = this._player();
    if (!rookie || rookie.alive === false || !player || !player.pos) return;
    if (now - enc.startedAt >= SHADOW_PILOT_TUNING.shadowWindowS) {
      this._closeWindow(enc, 'window_elapsed', now);
    }
  },

  // Every turn, not once a second: a wake copied that late is a ram.
  _copyWake() {
    const enc = this._memory?.get('enc');
    if (!enc || !this._flight()) return;
    const rookie = this._entity(enc.rookieId);
    const player = this._player();
    if (!rookie || rookie.alive === false || !player || !player.pos) return;
    if (this._dist(rookie.pos, player.pos) <= SHADOW_PILOT_TUNING.followRangeWu) {
      const threat = this._now() < enc.shelterUntil ? this._entity(enc.threatId) : null;
      rideInWake(this, rookie, player, SHADOW_PILOT_TUNING.wakeOffsetWu, 2, threat?.pos ? threat : null);
    } else {
      // Left behind, he stops. His last helm order would otherwise fly him on for good.
      requestTrafficReaction(this, rookie, { moveX: 0, moveZ: 0, boost: false, fire: false, fireGroup: null, brake: true }, 2);
    }
  },

  // Shooting starts, and a brand-new pilot tucks in behind you, out of the line of fire.
  _onDamage(p) {
    const enc = this._memory?.get('enc');
    if (!enc || !p) return;
    const playerId = this.state.playerId;
    const other = p.targetId === playerId ? p.attackerId : p.attackerId === playerId ? p.targetId : null;
    if (other == null || other === enc.rookieId || this._entity(other)?.type !== 'ship') return;
    enc.threatId = other;
    enc.shelterUntil = this._now() + SHADOW_PILOT_TUNING.shelterS;
  },

  // ---- internals ----

  _spawnRookie(pos) {
    const spawnEntity = this.helpers && this.helpers.spawnEntity;
    if (typeof spawnEntity !== 'function') return null;
    const spec = makeShipEntitySpec('ship_kestrel', {
      team: 2, factionId: 'faction_free', pos: { x: pos.x, z: pos.z },
      ai: { archetype: 'rookie', passive: true },
    });
    encounter.markTransitCritical(spec);
    const ent = spawnEntity(spec);
    if (!ent || ent.id == null) return null;
    ent.data = ent.data || {};
    ent.data.plants = { ...(ent.data.plants || {}), [SHADOW_PILOT_TUNING.plId]: { role: 'rookie' } };
    ent.data.callsign = SHADOW_PILOT_CALLSIGN;
    this._owned.set(ent.id, { kind: 'rookie', expiresAt: this._now() + SHADOW_PILOT_TUNING.strangerTtlS });
    return ent;
  },

  _onSectorEnter: encounter.chanceOnArrival(SHADOW_PILOT_TUNING, function () {
    const player = this._player();
    const base = player && player.pos ? player.pos : { x: 0, z: 0 };
    const rookie = this._spawnRookie({ x: base.x - SHADOW_PILOT_TUNING.wakeOffsetWu * 2, z: base.z });
    if (!rookie) return;
    this._capMemory();
    this._memory.set('enc', {
      rookieId: rookie.id,
      startedAt: this._now(),
      threatId: null,
      shelterUntil: -Infinity,
      impacts: 0,
      parked: false,
      lastParkLineAt: null,
      lastImpactAt: null,
      lastImpactOther: null,
    });
  }),

  _onImpact(p) {
    if (!this._flight() || !p) return;
    const enc = this._memory.get('enc');
    if (!enc) return;
    const playerId = this.state.playerId;
    const otherId = p.aId === playerId ? p.bId : (p.bId === playerId ? p.aId : null);
    if (otherId == null) return;
    if (finite(p.impulse, 0) < SHADOW_PILOT_TUNING.impactImpulseMin) return;
    const now = finite(this.state.simTime, 0);
    // A sustained grind re-fires every contact-resolution frame: one collision, one count
    // per hull. A different hull, or the same hull after the beat, is a separate impact.
    if (otherId === enc.lastImpactOther && enc.lastImpactAt != null
      && now - enc.lastImpactAt < SHADOW_PILOT_TUNING.impactCooldownS) return;
    enc.lastImpactAt = now;
    enc.lastImpactOther = otherId;
    enc.impacts += 1;
  },

  _onDockRange(p) {
    if (!p || p.inRange !== true) return;
    const now = this._now();
    const enc = this._memory.get('enc');
    if (enc) {
      // Dock, and they dock behind you, badly — one line per cooldown while shadowing.
      const rookie = this._entity(enc.rookieId);
      if (rookie && (enc.lastParkLineAt == null || now - enc.lastParkLineAt >= SHADOW_PILOT_TUNING.parkLineCooldownS)) {
        enc.lastParkLineAt = now;
        enc.parked = true;
        this._comms(`plants:${SHADOW_PILOT_TUNING.plId}:park:${now}`, SHADOW_PILOT_CALLSIGN, SHADOW_PILOT_PARK_LINE, 6);
        this.bus.emit(SHADOW_PILOT_EVENT, { kind: 'parked_badly', rookieId: enc.rookieId, stationId: p.stationId, t: now });
      }
      this._closeWindow(enc, 'docked', now);
      return;
    }
    // No live shadow: count towns toward the echo meeting.
    this._stepEcho(p, now);
  },

  _closeWindow(enc, reason, now) {
    const style = shadowPilotStyle(enc.impacts);
    const rookie = this._entity(enc.rookieId);
    if (rookie) releaseTrafficReaction(this, rookie);
    encounter.sendOff(this, enc.rookieId);
    this._memory.delete('enc');
    this._capMemory();
    this._memory.set('style', { style, impacts: enc.impacts, closedAt: now, townsLeft: SHADOW_PILOT_TUNING.towns });
    this.bus.emit(SHADOW_PILOT_EVENT, { kind: 'window_closed', reason, style, impacts: enc.impacts, t: now });
  },

  _stepEcho(p, now) {
    const row = this._memory.get('style');
    if (!row || row.townsLeft <= 0) return;
    row.townsLeft -= 1;
    if (row.townsLeft > 0) return;
    // Third town: meet a pilot who flies like the player taught them.
    const line = row.style === 'maniac' ? SHADOW_PILOT_ECHO_MANIAC : SHADOW_PILOT_ECHO_GOOD;
    this._comms(`plants:${SHADOW_PILOT_TUNING.plId}:echo:${now}`, SHADOW_PILOT_CALLSIGN, line, 6);
    this._cue('confirm', null, 0.6, 1);
    this.bus.emit(SHADOW_PILOT_ECHO_EVENT, { style: row.style, stationId: p.stationId, t: now });
    this._memory.delete('style');
  },

  // Sector-scoped reset: the shadow dies, the style record (a session row — the echo is
  // towns later) survives.
  _resetSector() {
    encounter.dropLeaving(this);
    for (const id of [...(this._owned ? this._owned.keys() : [])]) {
      releaseTrafficReaction(this, this._entity(id));
    }
    this._despawnOwned();
    const keep = this._memory ? this._memory.get('style') : null;
    if (this._memory) this._memory.clear();
    if (keep) this._memory.set('style', keep);
    if (this.bus) this.bus.emit(SHADOW_PILOT_EVENT, { kind: 'reset', reason: 'sector_exit', t: this._now() });
  },
};
