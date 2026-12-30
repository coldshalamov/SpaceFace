// PL-359 The escort's gift — "Walk a slow convoy through dangerous water to the far end and
// they press their spare countermeasure on you at the gate."
// What the player can do: Arrive with them; or peel off at the last leg — gifts need
// arrivals, and convoys remember departures.
//
// Invariants:
// - Deterministic: state.simTime/state.tick only; no Math.random/Date.now; anchors via
//   hash32. No Three.js/DOM.
// - The only scripted convoys are claim-relay mules owned by npcJobs, so this plant authors its
//   own: a leader + trailer flying from ahead of the pilot to a real gate across the sector (else
//   a deterministic far point). "Dangerous water" = real hostile hulls in the sector at arming
//   or during the walk.
// - The convoy sets off either way. Escorting starts when the pilot first closes to escort range
//   before the last leg, and lasts until arrival or until the pilot falls out of range. A convoy
//   without an escort flies on to the gate, and leaves the world there or once it is out of sight.
// - The gift is a real decoy buoy for the pilot's hold, once per save. Peeling off inside the
//   last leg is remembered: no convoy asks again until the grudge runs out.
// - One convoy per arrival, by gate, New Game or Continue. The last two arrive behind the loading
//   screen, so the convoy forms on the first turn of flight; a new pilot flies his first job first.
// - A convoy the pilot throws flies the throw out before it turns back to its course.
// - The convoy leaves the world on sector:exit and destroy().

import * as encounter from '../plantSupport.js';
import { makeShipEntitySpec } from '../ships.js';
import { findClearSpawnPoint } from '../spawnClearance.js';
import { requestTrafficReaction } from '../trafficReactionLease.js';
import { coast, keepBeside, steerTo } from '../plantMotion.js';
import { openingQuiet } from '../../onboarding/openingQuiet.js';
import { issuedProvenance } from '../../shipjack/componentProvenance.js';
import { hash32 } from '../../core/rng.js';
import { sectorLocalToGlobalForSector } from '../../data/sectorCoordinates.js';

export const PLANTS_ESCORT_EVENT = 'plants:pl359:escort';

export const ESCORT_TUNING = Object.freeze({
  plId: 'pl359',
  startWu: 260,              // ahead of the pilot and off his line, so joining is his choice
  startBearing: 0.5,
  bearingStep: 0.35,         // and how far round to look when something is in the way there
  walkSpeedWu: 60,           // a slow convoy
  trailWu: 60,
  escortRangeWu: 200,
  outOfSightWu: 800,         // a convoy left this far behind has gone its own way
  minWalkWu: 900,            // the gate the pilot just came through is no walk at all
  arriveRangeWu: 70,         // the far end
  lastLegFrac: 0.7,          // peel off inside this and they remember
  convoyGrudgeS: 1200,       // convoys remember departures
  giftDefId: 'mod_decoy_buoy_s',
  memoryCap: 1,              // one convoy at a time
});

export const CONVOY_CALLSIGN = 'SLOW CONVOY';

const GRUDGE = 'plantsPl359GrudgeUntil';
const GIVEN = 'plantsPl359Given';

/** Pure: a real hostile hull (the dangerous water). */
export function isHostileHull(e, state = null) {
  if (!e || e.alive === false || e.type !== 'ship') return false;
  if (state && e.id === state.playerId) return false;
  const d = e.data || {};
  if (d.isGate || d.isWormhole || d.disabled || d.derelict) return false;
  const ai = d.ai || {};
  return ai.hostile === true || d.isHostile === true || e.team === 1;
}

const thrown = (ship, now) => Number(ship.data?.thrownByPlayerUntil) > now;
const gap = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

export function createPl359EscortsGift() {
  return {
    name: 'plantsPl359',

    init(ctx) {
      encounter.beginEncounter(this, ctx);
      this._convoy = null; // { leaderId, trailerId, gatePos, total, escort, dangerSeen }
      const on = encounter.listenIfPresent(this);
      on('sector:enter', () => { this._arriving = true; this._arrive(); });
      on('sector:exit', () => this._reset());
    },

    destroy: encounter.destroyContext,

    _reset() {
      const convoy = this._convoy;
      this._convoy = null;
      this._arriving = false;
      if (!convoy) return;
      this.helpers.removeEntity(convoy.leaderId);
      if (convoy.trailerId != null) this.helpers.removeEntity(convoy.trailerId);
    },

    _now: encounter.simulationTime,

    /** The nearest gate that is a real walk away. */
    _findGate(from) {
      let gate = null;
      let gateD = Infinity;
      for (const e of this.state.entities.values()) {
        if (!e || e.alive === false || !e.pos || e.data?.isGate !== true) continue;
        const d = gap(e.pos, from);
        if (d >= ESCORT_TUNING.minWalkWu && d < gateD) { gateD = d; gate = e; }
      }
      if (gate) return { id: gate.id, pos: { x: gate.pos.x, z: gate.pos.z } };
      // No such gate built here: a deterministic far point.
      const sectorId = (this.state.world && this.state.world.currentSectorId) || 's1';
      const h = hash32('plantsPl359Far', sectorId);
      return { id: null, pos: sectorLocalToGlobalForSector(
        { x: 600 + (h % 900), z: -400 + ((h >>> 8) % 900) }, sectorId) };
    },

    /** Decided once per arrival, as soon as the pilot is flying and free to take it up. */
    _arrive() {
      const s = this.state;
      const player = s.entities.get(s.playerId);
      if (s.mode !== 'flight' || !player?.pos || openingQuiet(s)) return;
      this._arriving = false;
      if (encounter.kept(this, GIVEN)) return;
      const now = this._now();
      if (now < Number(encounter.kept(this, GRUDGE))) return; // convoys remember departures
      if (!this._danger(() => true)) return;
      this._reset();
      const gate = this._findGate(player.pos);
      const out = Math.atan2(gate.pos.z - player.pos.z, gate.pos.x - player.pos.x);
      // The pilot may be anywhere, a berth included: look round him for open space.
      const at = (i) => {
        const turn = Math.ceil(i / 2) * (i % 2 ? 1 : -1) * ESCORT_TUNING.bearingStep;
        const bearing = out + ESCORT_TUNING.startBearing + turn;
        return {
          x: player.pos.x + Math.cos(bearing) * ESCORT_TUNING.startWu,
          z: player.pos.z + Math.sin(bearing) * ESCORT_TUNING.startWu,
        };
      };
      // Room for the leader and the ship behind it.
      const start = findClearSpawnPoint(s, { ...at(0), clearance: ESCORT_TUNING.trailWu * 1.5, candidateAt: at });
      if (!start) return;
      const heading = Math.atan2(gate.pos.z - start.z, gate.pos.x - start.x);
      const launch = (role, back) => {
        const spec = makeShipEntitySpec('ship_mule', {
          team: 2, factionId: 'faction_free',
          pos: { x: start.x - Math.cos(heading) * back, z: start.z - Math.sin(heading) * back },
          ai: { archetype: 'hauler', passive: true },
        });
        spec.rot = heading;
        spec.data = { ...spec.data, plants: { [ESCORT_TUNING.plId]: { role } } };
        if (role === 'convoy_leader') spec.data.callsign = CONVOY_CALLSIGN;
        return this.helpers.spawnEntity(spec);
      };
      const leader = launch('convoy_leader', 0);
      if (!leader || leader.id == null) return;
      this._convoy = {
        leaderId: leader.id,
        trailerId: launch('convoy_trailer', ESCORT_TUNING.trailWu)?.id ?? null,
        gatePos: gate.pos,
        total: gap(gate.pos, start),
        escort: 'offered', // then 'with' the pilot, or 'alone' once he has left
        dangerSeen: false,
      };
      this._say(now, 'convoy', 'Slow convoy for the gate. Water\u2019s not kind.');
      this.bus.emit(PLANTS_ESCORT_EVENT, { kind: 'convoy_formed', leaderId: leader.id, gateId: gate.id, t: now });
    },

    _danger(where) {
      for (const e of this.state.entities.values()) if (isHostileHull(e, this.state) && e.pos && where(e)) return true;
      return false;
    },

    _say(now, beat, text) {
      this.bus.emit('comms:popup', {
        id: `plants:pl359:${beat}:${Math.round(now)}`, sender: CONVOY_CALLSIGN, category: 'traffic', text, ttl: 7, persist: false,
      });
    },

    /** Nose on the course. The pace is set apart from it, so the pair stays slow. */
    _face(ship, heading) {
      requestTrafficReaction(this, ship, {
        moveX: 0, moveZ: 0, boost: false, fire: false, fireGroup: null, brake: false, aimAngle: heading,
      }, 2);
    },

    update() {
      const s = this.state;
      if (this._arriving) this._arrive();
      const convoy = this._convoy;
      if (!convoy || !s || s.mode !== 'flight') return;
      const now = this._now();
      const leader = s.entities.get(convoy.leaderId);
      const trailer = s.entities.get(convoy.trailerId);
      const player = s.entities.get(s.playerId);
      if (!leader || leader.alive === false || !leader.pos) { this._endConvoy('lost'); return; }

      if (player?.pos && gap(player.pos, leader.pos) > ESCORT_TUNING.outOfSightWu) { this._endConvoy('gone'); return; }

      const heading = Math.atan2(convoy.gatePos.z - leader.pos.z, convoy.gatePos.x - leader.pos.x);
      this._face(leader, heading);
      if (thrown(leader, now)) coast(leader);
      else steerTo(leader, convoy.gatePos.x, convoy.gatePos.z, ESCORT_TUNING.walkSpeedWu);
      if (trailer && trailer.alive !== false && trailer.pos) {
        this._face(trailer, heading);
        if (thrown(trailer, now)) coast(trailer);
        else keepBeside(trailer, leader, -Math.cos(heading) * ESCORT_TUNING.trailWu,
          -Math.sin(heading) * ESCORT_TUNING.trailWu, ESCORT_TUNING.walkSpeedWu * 1.4);
      }

      if (!convoy.dangerSeen && this._danger((e) => gap(e.pos, leader.pos) <= 400)) {
        convoy.dangerSeen = true;
        this.bus.emit(PLANTS_ESCORT_EVENT, { kind: 'danger', leaderId: leader.id, t: now });
      }

      const left = gap(leader.pos, convoy.gatePos);
      const lastLeg = left <= convoy.total * (1 - ESCORT_TUNING.lastLegFrac);
      const beside = !!player?.pos && gap(player.pos, leader.pos) <= ESCORT_TUNING.escortRangeWu;

      if (convoy.escort === 'offered' && beside && !lastLeg) {
        convoy.escort = 'with';
        this._say(now, 'joined', 'Good to have you. Stay close all the way.');
        this.bus.emit(PLANTS_ESCORT_EVENT, { kind: 'joined', leaderId: leader.id, t: now });
      } else if (convoy.escort === 'with' && !beside) {
        convoy.escort = 'alone';
        if (lastLeg) this._remember(now);
        else {
          this._say(now, 'peeled', 'We\u2019ll go on without you, then.');
          this.bus.emit(PLANTS_ESCORT_EVENT, { kind: 'peeled_early', leaderId: leader.id, t: now });
        }
      }
      if (left > ESCORT_TUNING.arriveRangeWu) return;
      if (convoy.escort === 'with') this._gift(leader, now);
      this._endConvoy(convoy.escort === 'with' ? 'arrived' : 'arrived_alone');
    },

    /** Leaving on the last leg: convoys remember departures, across sectors and loads. */
    _remember(now) {
      const until = encounter.keep(this, GRUDGE, now + ESCORT_TUNING.convoyGrudgeS);
      this._say(now, 'remember', 'Gifts need arrivals. Convoys remember departures.');
      this.bus.emit('audio:cue', { id: 'ui_deny', position: null, gain: 0.45, rate: 0.9 });
      this.bus.emit(PLANTS_ESCORT_EVENT, { kind: 'remembered', until, t: now });
    },

    /** Arrived with them: their spare decoy buoy goes into the pilot's hold. */
    _gift(leader, now) {
      encounter.keep(this, GIVEN);
      this.bus.emit('ships:grantModule', {
        defId: ESCORT_TUNING.giftDefId, reason: 'plants:pl359:escort', provenance: issuedProvenance('slow convoy'),
      });
      this._say(now, 'gift', 'Our spare decoy buoy is in your hold. No charge.');
      this.bus.emit('audio:cue', { id: 'confirm', position: null, gain: 0.5, rate: 1.0 });
      this.bus.emit(PLANTS_ESCORT_EVENT, { kind: 'gift', leaderId: leader.id, t: now });
    },

    _endConvoy(why) {
      this._reset(); // through the gate, or gone with its leader
      this.bus.emit(PLANTS_ESCORT_EVENT, { kind: 'ended', why, t: this._now() });
    },
  };
}

export const pl359EscortsGift = createPl359EscortsGift();
