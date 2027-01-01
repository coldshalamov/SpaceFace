// PL-258 The tow-along — "Limp home at dawn on one working thruster and an unmarked hauler
// falls in alongside without being asked, matches speed the whole way, and peels off at the
// berth lights."
// What the player can do: Say thanks once; or try to latch them — they are gone between one
// ping and the next.
//
// Invariants:
// - Deterministic: state.simTime/state.tick only; no Math.random/Date.now; no Three.js/DOM.
// - Standalone plant (the hauler is UNMARKED — no job, no callsign — so the module authors
//   it, darkStretch-style, through the standard spawn contract) and moves it ONLY via
//   requestTrafficReaction (ambient hull: the direct intent write stands).
// - "Limp home at dawn": the real dawn band, hull in the red, limping speed, a station
//   approach in reach. "Peels off at the berth lights": the player's real dock:range receipt.
// - Latch attempt: the shared towWatch view (tether:snapCatch {targetId}) — latching the
//   helper means it flies off out of sight, and nobody falls in
//   again for the grudge window (tuning.latchGrudgeS). The grudge is session truth: it rides
//   through sector:exit / save:loaded, and game:new / game:newGame wipe it with the rest.
// - "Peels off at the berth lights": two farewell lamp beats, then the hauler flies off
//   out of sight before it is gone.
// - Bounded Maps with tuning.memoryCap; session state on `this`; RESET on sector:exit /
//   save:loaded / game:new / game:newGame — destroy() unsubscribes + despawns owned.
// - HONEST LIMIT: the game has no player comm/honk input, so "say thanks once" has no seam;
//   the escort runs whether you thank them or not. Documented, not faked.

import * as encounter from '../plantSupport.js';
import { finite } from '../plantSupport.js';
import { makeShipEntitySpec } from '../ships.js';
import { requestTrafficReaction, releaseTrafficReaction } from '../trafficReactionLease.js';
import { attachTowWatch, towTargetIdOf } from './towWatch.js';

export const PLANTS_TOW_ALONG_EVENT = 'plants:pl258:escort';
export const PLANTS_TOW_ALONG_GONE_EVENT = 'plants:pl258:gone';

export const TOW_ALONG_TUNING = Object.freeze({
  plId: 'pl258',
  dayLengthS: 240,
  dawnFraction: 0.2,          // dawn: the first fifth of the day band
  limpHullFrac: 0.35,         // limping home: hull in the red
  limpSpeedWu: 22,            // on one working thruster
  approachRangeWu: 1100,      // a berth approach within reach
  escortOffsetWu: 34,         // falls in alongside
  escortRangeWu: 90,          // matches speed the whole way
  peelDelayS: 1.0,            // the berth lights: peel once you are in dock range
  lampFlashS: 0.9,            // the two farewell lamp beats — removal holds until they play
  goneTtlS: 20,               // the unmarked hauler leaves the lane after its escort
  latchGrudgeS: 1800,         // try to latch them: nobody falls in for a long while
  strangerHull: 'ship_mule',
  strangerRadius: 10,
  strangerMass: 60,
  memoryCap: 4,
});

/** Pure: is the player limping home at dawn (speed, hull, station approach)? */
export function isLimpingHome(state, player, stationDistWu, t = TOW_ALONG_TUNING) {
  if (!state || !player || !player.pos || !player.vel) return false;
  const now = finite(state.simTime, 0);
  const len = Math.max(1, t.dayLengthS);
  const phase = ((now % len) + len) % len;
  if (phase > len * t.dawnFraction) return false;
  const hullMax = finite(player.hullMax, 0);
  if (hullMax <= 0 || finite(player.hull, hullMax) > hullMax * t.limpHullFrac) return false;
  const speed = Math.hypot(finite(player.vel.x), finite(player.vel.z));
  if (speed > t.limpSpeedWu) return false;
  return stationDistWu <= t.approachRangeWu;
}

export function createPl258TowAlong() {
  return {
    name: 'plantsPl258',

    init(ctx) {
      encounter.beginEncounter(this, ctx);
      this._memory = new Map();     // tow-view latch + grudge rows, bounded
      this._haulerId = null;
      this._haulerSince = null;
      this._peelQueued = false;
      this._peelAt = null;
      this._departAt = null;
      this._lampDepartAt = null;   // the farewell lamps play before the removal lands
      this._accum = 0;
      const on = encounter.listenIfPresent(this);
      on('dock:range', (p = {}) => {
        // Only the player's own dock:range receipt counts (payloads without shipId are UI echoes).
        if (p && p.shipId != null && p.shipId !== this.state?.playerId) return;
        if (p && p.inRange) this._onBerthLights();
      });
      on('sector:exit', () => this._resetEscort());
      attachTowWatch(this, 'towAlong', () => this._memory);
    },

    destroy() {
      encounter.unsubscribeSafely(this);
      this._resetEscort(true);
    },

    _resetEscort(hard) {
      encounter.dropLeaving(this);
      this._dropHauler();
      this._haulerSince = null;
      this._peelQueued = false;
      this._peelAt = null;
      this._departAt = null;
      this._announced = false;
      this._accum = 0;
      if (hard && this._memory) this._memory.clear();
    },

    /** Remove the owned hauler and clear the departure bookkeeping. */
    _dropHauler() {
      if (this._haulerId != null && this.helpers && typeof this.helpers.removeEntity === 'function') {
        this.helpers.removeEntity(this._haulerId);
      }
      this._haulerId = null;
      this._lampDepartAt = null;
    },

    _now: encounter.simulationTime,
    _player: encounter.playerEntity,

    _nearestStationDist(player) {
      const s = this.state;
      if (!player || !player.pos) return Infinity;
      const idx = s && s.entityIndex;
      const list = (idx && Array.isArray(idx.stations)) ? idx.stations
        : (Array.isArray(s && s.entityList) ? s.entityList : []);
      let best = Infinity;
      for (const st of list) {
        if (!st || st.alive === false || st.type !== 'station' || !st.pos) continue;
        const d = st.data || {};
        if (d.isGate || d.isWormhole) continue;
        best = Math.min(best, Math.hypot(st.pos.x - player.pos.x, st.pos.z - player.pos.z));
      }
      return best;
    },

    _spawnHauler(player, now) {
      const spawnEntity = this.helpers && this.helpers.spawnEntity;
      if (typeof spawnEntity !== 'function') return null;
      const pos = encounter.clearFarPoint(this.state, player.pos, finite(player.rot, 0) + Math.PI);
      if (!pos) return null;
      const spec = makeShipEntitySpec(TOW_ALONG_TUNING.strangerHull, {
        team: 2, factionId: 'faction_free',
        pos,
        ai: { archetype: 'hauler', passive: true },
      });
      encounter.markTransitCritical(spec);
      const ent = spawnEntity(spec);
      if (!ent || ent.id == null) return null;
      ent.data = ent.data || {};
      // Unmarked: no callsign, no name, no job.
      ent.data.plantsPl258Hauler = true;
      ent.data.plants = { ...(ent.data.plants || {}), [TOW_ALONG_TUNING.plId]: { role: 'unmarked_hauler' } };
      this._haulerId = ent.id;
      this._haulerSince = now;
      this._announced = false;
      this._departAt = now + TOW_ALONG_TUNING.goneTtlS * 6;
      return ent;
    },

    _onBerthLights() {
      if (this._haulerId == null || this._peelQueued) return;
      this._peelQueued = true;
      this._peelAt = this._now() + TOW_ALONG_TUNING.peelDelayS;
    },

    _peelOff(now) {
      const haulerId = this._haulerId;
      const hauler = this.state && this.state.entities && this.state.entities.get
        ? this.state.entities.get(haulerId) : null;
      this._peelQueued = false;
      this._peelAt = null;
      if (!hauler || hauler.alive === false) {
        this.bus.emit(PLANTS_TOW_ALONG_EVENT, { kind: 'peeled_off', haulerId, t: now });
        this._dropHauler();
        return;
      }
      // Peels off at the berth lights: two farewell lamp beats, then away out of sight.
      hauler.data = hauler.data || {};
      hauler.data.lampsFlashing = true;
      hauler.data.lampFlashUntil = now + TOW_ALONG_TUNING.lampFlashS;
      releaseTrafficReaction(this, hauler);
      encounter.sendOff(this, haulerId);
      this._haulerId = null;
      this._lampDepartAt = null;
      this.bus.emit(PLANTS_TOW_ALONG_EVENT, { kind: 'peeled_off', haulerId, t: now });
    },

    update(dt) {
      const s = this.state;
      if (!s || s.mode !== 'flight') return;
      encounter.stepLeaving(this);
      this._accum += Math.max(0, finite(dt, 0));
      const now = this._now();
      const player = this._player();

      // Gone between one ping and the next: latching the helper ends it on the spot.
      if (this._haulerId != null) {
        const latched = towTargetIdOf(s, this._memory, now);
        if (latched != null && latched === this._haulerId) {
          this._latchBite(now);
          return;
        }
        if (this._peelQueued && now >= this._peelAt) {
          this._peelOff(now);
          return;
        }
        const hauler = s.entities && s.entities.get ? s.entities.get(this._haulerId) : null;
        if (!hauler || hauler.alive === false) { this._haulerId = null; this._lampDepartAt = null; return; }
        if (player && player.pos) {
          // Matches speed the whole way: hold the alongside offset on a leased intent.
          const tx = player.pos.x + TOW_ALONG_TUNING.escortOffsetWu;
          const tz = player.pos.z - TOW_ALONG_TUNING.escortOffsetWu * 0.6;
          requestTrafficReaction(this, hauler, encounter.chaseIntent(hauler, { x: tx, z: tz }, player.vel), 2);
          if (!this._announced && Math.hypot(hauler.pos.x - player.pos.x, hauler.pos.z - player.pos.z) <= TOW_ALONG_TUNING.escortRangeWu) {
            this._announced = true;
            this.bus.emit(PLANTS_TOW_ALONG_EVENT, { kind: 'fell_in', haulerId: hauler.id, t: now });
          }
        }
        if (this._departAt != null && now >= this._departAt) {
          releaseTrafficReaction(this, hauler);
          encounter.sendOff(this, hauler.id);
          this._haulerId = null;
          this._departAt = null;
        }
        return;
      }

      if (this._accum < 1) return;
      this._accum = 0;
      if (!player || player.alive === false) return;
      const grudge = this._memory.get('grudge');
      if (grudge && Number.isFinite(grudge.until) && now < grudge.until) return;
      if (!isLimpingHome(s, player, this._nearestStationDist(player))) return;
      this._spawnHauler(player, now);
    },

    /** They are gone between one ping and the next — and they remember. */
    _latchBite(now) {
      const haulerId = this._haulerId;
      const hauler = this.state.entities && this.state.entities.get
        ? this.state.entities.get(haulerId) : null;
      if (hauler) releaseTrafficReaction(this, hauler);
      encounter.sendOff(this, haulerId);
      this._haulerId = null;
      this._peelQueued = false;
      this._peelAt = null;
      this._lampDepartAt = null;
      this._memory.set('grudge', { until: now + TOW_ALONG_TUNING.latchGrudgeS });
      while (this._memory.size > TOW_ALONG_TUNING.memoryCap) this._memory.delete(this._memory.keys().next().value);
      this.bus.emit('audio:cue', { id: 'ui_deny', position: null, gain: 0.5, rate: 1.0 });
      this.bus.emit(PLANTS_TOW_ALONG_GONE_EVENT, { haulerId, until: now + TOW_ALONG_TUNING.latchGrudgeS, t: now });
    },
  };
}

export const pl258TowAlong = createPl258TowAlong();
