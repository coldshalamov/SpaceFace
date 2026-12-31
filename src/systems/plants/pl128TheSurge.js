// PL-128 The surge — Helios (design/program/INFERENCE_PLANTS.md, row PL-128).
// "The surge. At the shift horn every ship in the harbor moves at once for a full minute.
// Hold still in the middle and the whole harbor parts round you; cut across the flow and
// the tugs box you into a berth you did not pick."
// What the player can do: Be still and watch; or cut the flow and take the berth they give you.
//
// Invariants:
// - Deterministic: state.simTime / state.tick only. No Math.random(), no Date.now().
// - No Three.js, no DOM.
// - The surge lane runs through the harbor on the traffic ring scale (lane endpoints on the
//   patrol ring, 4x dockRadius, stationBubbles BUBBLE_MULTIPLIERS); the assigned berth sits
//   on the docking ring (2.4x).
// - Nearest-station walk runs off a 1 Hz accumulator (stationSideEventDirector pattern);
//   mover motion is per-tick because the hulls are owned by this plant.
// - "Hold still" and "cut across" are measured from the player's real velocity and lane-side
//   sign, not from a synthetic input. Pushing the player uses queuePhysicsImpulse only
//   (the physics authority queue — no direct vel writes).
// - Bounded Maps with tuning.memoryCap; cooldowns in sim time; movers/tugs spawn through
//   helpers.spawnEntity(makeShipEntitySpec(...)) passive team-2 (traffic.js pattern).
// - Session state on `this`; destroy() unsubscribes all + despawns owned entities.

import * as encounter from '../plantSupport.js';
import { dockRadiusOf } from '../../core/dockRange.js';
import { hash32 } from '../../core/rng.js';
import { BUBBLE_MULTIPLIERS } from '../../data/stationBubbles.js';
import { makeShipEntitySpec } from '../ships.js';
import { queuePhysicsImpulse } from '../../core/physicsAuthority.js';
import { isOpeningSettling } from '../../onboarding/opportunityAdmission.js';
import { plantStationById } from '../plantEntityViews.js';
import { holdCourse, inPilotsHands, leftToPilot } from '../plantLane.js';
import { keepBeside } from '../plantMotion.js';

export const PL_128_SURGE_EVENT = 'plants:pl128:surge';
export const PL_128_PARTED_EVENT = 'plants:pl128:parted';
export const PL_128_BOXED_EVENT = 'plants:pl128:boxed';

export const SURGE_TUNING = Object.freeze({
  anchorStationId: 'station_helios',
  sectorId: 'sector_helios_prime',
  shiftLengthS: 240,
  surgeDurS: 60,                                 // the full minute
  laneRadiusMult: BUBBLE_MULTIPLIERS.patrol,     // 4x — lane endpoints on the patrol ring
  berthRadiusMult: BUBBLE_MULTIPLIERS.docking,   // 2.4x — the berth they give you
  moverCount: 6,
  flowSpeedWuPerS: 55,
  laneHalfWidthWu: 26,
  partRadiusWu: 90,
  stillGateWuPerS: 4,
  crossGateWuPerS: 10,
  boxDvPerS: 26,                                 // tug nudge, dv per second toward the berth
  berthArriveRadiusWu: 34,
  tugSpacingWu: 22,
  tugCatchUpWuPerS: 60,
  memoryCap: 16,
});

export function surgeLaneFor(station, shiftIndex, seed, t = SURGE_TUNING) {
  const a = (hash32(seed, 'pl128', shiftIndex) % 6283) / 1000;
  const dir = { x: Math.cos(a), z: Math.sin(a) };
  const r = dockRadiusOf(station) * t.laneRadiusMult;
  return {
    dir,
    perp: { x: -dir.z, z: dir.x },
    from: { x: station.pos.x - dir.x * r, z: station.pos.z - dir.z * r },
    to: { x: station.pos.x + dir.x * r, z: station.pos.z + dir.z * r },
  };
}

export function berthPointFor(station, shiftIndex, seed, t = SURGE_TUNING) {
  const a = (hash32(seed, 'pl128berth', shiftIndex) % 6283) / 1000;
  const r = dockRadiusOf(station) * t.berthRadiusMult;
  return { x: station.pos.x + Math.cos(a) * r, z: station.pos.z + Math.sin(a) * r };
}

export function createPl128TheSurge() {
  return {
    name: 'plantsPl128',
    sectors: Object.freeze([SURGE_TUNING.sectorId]),
    init(ctx) {
      encounter.beginEncounter(this, ctx);
      this._accum = 0;
      this._surge = null;      // { shiftIndex, lane, until, moverIds[], parted, crossed }
      this._box = null;        // { shiftIndex, berth, tugIds[], until, boxed }
      this._laneSide = 0;
      this._lastShift = null;      // null, not -1: shiftIndex 0 must start the surge
      const on = encounter.listenIfPresent(this);
      on('sector:exit', () => this._reset());
    },

    destroy: encounter.destroyAndReset,

    _reset() {
      const rm = this.helpers && this.helpers.removeEntity;
      if (typeof rm === 'function') {
        if (this._surge) for (const id of this._surge.moverIds) rm(id);
        if (this._box) for (const id of this._box.tugIds) rm(id);
      }
      this._surge = null;
      this._box = null;
      this._accum = 0;
    },

    _now: encounter.simulationTime,

    _popup(id, sender, text, ttl = 7) {
      if (!this.bus || typeof this.bus.emit !== 'function') return;
      this.bus.emit('comms:popup', { id, sender, category: 'traffic', text, ttl, persist: false });
    },

    _cue(id, gain = 0.5) {
      if (!this.bus || typeof this.bus.emit !== 'function') return;
      this.bus.emit('audio:cue', { id, gain });
    },

    _emit(type, payload) {
      if (this.bus && typeof this.bus.emit === 'function') this.bus.emit(type, payload);
    },

    _get: encounter.lookupMap,

    _station(state) {
      return plantStationById(state, SURGE_TUNING.anchorStationId, true);
    },

    _startSurge(station, now) {
      const spawn = this.helpers && this.helpers.spawnEntity;
      if (typeof spawn !== 'function') return;
      const t = SURGE_TUNING;
      const seed = this.state && this.state.meta && this.state.meta.seed;
      const shiftIndex = Math.floor(now / t.shiftLengthS);
      const lane = surgeLaneFor(station, shiftIndex, seed, t);
      const moverIds = [];
      for (let i = 0; i < t.moverCount; i++) {
        const back = i * 34; // staggered behind the lane mouth
        const spec = makeShipEntitySpec('ship_kestrel', {
          team: 2,
          factionId: (station.data && station.data.factionId) || 'faction_scn',
          pos: { x: lane.from.x - lane.dir.x * back, z: lane.from.z - lane.dir.z * back },
          rot: Math.atan2(lane.dir.x, -lane.dir.z),
          ai: { archetype: 'passive', passive: true },
        });
        spec.data = spec.data || {};
        spec.data.plantsPl128Mover = true;
        spec.data.callsign = 'Harbor mover';
        const ent = spawn(spec);
        if (ent && ent.id != null) moverIds.push(ent.id);
      }
      this._surge = {
        shiftIndex, lane, until: now + t.surgeDurS, moverIds,
        parted: false, crossed: false,
        sideSign: this._sideSign(station, lane),
      };
      this._popup(`plants:pl128:horn:${Math.round(now)}`, 'HELIOS SHIFT HORN',
        'The horn goes — every hull in the harbor moves at once.');
      this._cue('sfx_vent_chime', 0.5);
      this._emit(PL_128_SURGE_EVENT, { shiftIndex, until: this._surge.until, t: now });
    },

    _sideSign(station, lane) {
      const player = this.state && this.state.entities && typeof this.state.entities.get === 'function'
        ? this.state.entities.get(this.state.playerId) : null;
      if (!player || !player.pos) return 0;
      const rx = player.pos.x - station.pos.x;
      const rz = player.pos.z - station.pos.z;
      const dot = rx * lane.perp.x + rz * lane.perp.z;
      return dot > 0 ? 1 : dot < 0 ? -1 : 0;
    },

    _startBox(station, now) {
      const spawn = this.helpers && this.helpers.spawnEntity;
      if (typeof spawn !== 'function') return;
      const t = SURGE_TUNING;
      const seed = this.state && this.state.meta && this.state.meta.seed;
      const shiftIndex = Math.floor(now / t.shiftLengthS);
      const berth = berthPointFor(station, shiftIndex, seed, t);
      const player = this._get(this.state.playerId);
      if (!player || !player.pos) return;
      const tugIds = [];
      for (let i = 0; i < 2; i++) {
        const side = i === 0 ? 1 : -1;
        const spec = makeShipEntitySpec('ship_kestrel', {
          team: 2,
          factionId: (station.data && station.data.factionId) || 'faction_scn',
          pos: {
            x: player.pos.x + (berth.x - player.pos.x) * 0 + side * t.tugSpacingWu,
            z: player.pos.z + side * t.tugSpacingWu * 0.4,
          },
          ai: { archetype: 'passive', passive: true },
        });
        spec.data = spec.data || {};
        spec.data.plantsPl128Tug = true;
        spec.data.callsign = 'Harbor tug';
        spec.data.swarmFloorPad = { label: 'HARBOR TUG' };
        const ent = spawn(spec);
        if (ent && ent.id != null) tugIds.push(ent.id);
      }
      this._box = { shiftIndex, berth, tugIds, until: now + SURGE_TUNING.surgeDurS, boxed: true };
      this._popup(`plants:pl128:box:${Math.round(now)}`, 'TUG PAIR',
        'You cut the flow. Berth assigned — you did not pick it. Take the tow.');
      this._cue('ui_deny', 0.6);
      this._emit(PL_128_BOXED_EVENT, { shiftIndex, berth, t: now });
    },

    update(dt, state) {
      const s = state || this.state;
      // The next sector over keeps this station standing, but the horn is for a pilot who is here.
      if (!s || s.mode !== 'flight' || s.world?.currentSectorId !== SURGE_TUNING.sectorId) return;
      const now = this._now();
      const t = SURGE_TUNING;
      const step = Math.max(0, Number(dt) || 0);

      const station = this._station(s);
      if (!station) { this._accum = 0; return; }
      const shiftIndex = Math.floor(now / t.shiftLengthS);

      // Cut-across detection runs per tick: the side sign flips fast.
      if (this._surge && this._surge.until > now) {
        const player = this._get(s.playerId);
        if (player && player.pos) {
          const sign = this._sideSign(station, this._surge.lane);
          const speed = player.vel ? Math.hypot(Number(player.vel.x) || 0, Number(player.vel.z) || 0) : 0;
          const rx = player.pos.x - station.pos.x;
          const rz = player.pos.z - station.pos.z;
          const along = rx * this._surge.lane.dir.x + rz * this._surge.lane.dir.z;
          const perpD = Math.abs(rx * this._surge.lane.perp.x + rz * this._surge.lane.perp.z);
          const inLane = perpD <= t.laneHalfWidthWu && Math.abs(along) <= dockRadiusOf(station) * t.laneRadiusMult;
          if (inLane && sign !== 0 && this._surge.sideSign !== 0 && sign !== this._surge.sideSign
              && speed > t.crossGateWuPerS && !this._box) {
            this._surge.crossed = true;
            this._startBox(station, now);
          }
          if (inLane && speed <= t.stillGateWuPerS && !this._surge.parted) {
            this._surge.parted = true;
            this._popup(`plants:pl128:part:${Math.round(now)}`, 'HELIOS HARBOUR',
              'Dead still in the flood — and the whole harbor parts round you.');
            this._cue('confirm', 0.4);
            this._emit(PL_128_PARTED_EVENT, { shiftIndex, t: now });
          }
          this._surge.sideSign = sign !== 0 ? sign : this._surge.sideSign;
        }
        // Movers ride the lane.
        for (const id of this._surge.moverIds) {
          const m = this._get(id);
          if (!m || m.alive === false || !m.pos) continue;
          let vx = this._surge.lane.dir.x * t.flowSpeedWuPerS;
          let vz = this._surge.lane.dir.z * t.flowSpeedWuPerS;
          // Hold-still courtesy: hulls still in the part radius bend away from a still player.
          const player = this._get(s.playerId);
          if (player && player.pos && this._surge.parted) {
            const d = Math.hypot(m.pos.x - player.pos.x, m.pos.z - player.pos.z);
            if (d < t.partRadiusWu) {
              const px = (m.pos.x - player.pos.x) / (d || 1);
              const pz = (m.pos.z - player.pos.z) / (d || 1);
              vx += px * 30;
              vz += pz * 30;
            }
          }
          holdCourse(s, m, vx, vz, now);
        }
      } else if (this._surge) {
        this._resetSurge(s, now);
      }

      // The tow: tugs hold formation and push the player to the berth they did not pick.
      if (this._box && this._box.until > now) {
        const player = this._get(s.playerId);
        if (player && player.pos) {
          const dx = this._box.berth.x - player.pos.x;
          const dz = this._box.berth.z - player.pos.z;
          const d = Math.hypot(dx, dz);
          if (d > t.berthArriveRadiusWu && player.mass > 0) {
            const dvx = (dx / d) * t.boxDvPerS * step;
            const dvz = (dz / d) * t.boxDvPerS * step;
            queuePhysicsImpulse(player, { x: dvx * player.mass, z: dvz * player.mass }, { tick: s.tick });
          }
          const tugs = this._box.tugIds.map((id) => this._get(id)).filter((e) => e && e.pos);
          for (let i = 0; i < tugs.length; i++) {
            if (leftToPilot(s, tugs[i], now)) continue;
            const side = i === 0 ? 1 : -1;
            keepBeside(tugs[i], player, side * t.tugSpacingWu, side * t.tugSpacingWu * 0.4,
              Math.hypot(player.vel?.x || 0, player.vel?.z || 0) + t.tugCatchUpWuPerS);
          }
          if (d <= t.berthArriveRadiusWu) {
            this._popup(`plants:pl128:berth:${Math.round(now)}`, 'TUG PAIR',
              'Berth made fast. It was never yours to pick.');
            this._resetBox(s, now);
          }
        }
      } else if (this._box) {
        this._resetBox(s, now);
      }

      this._accum += step;
      if (this._accum < 1) return;             // 1 Hz below here
      this._accum = 0;
      // R16 calm at the start: the shift horn waits until the opening and its first job have the
      // harbour to themselves (it used to fire on the first tick of a New Game — six hulls racing
      // through the berth lane while the pilot learned to throw, and a tug pair shoving a pilot who
      // swung across it). The shift that is due when the opening settles still sounds.
      if (!this._surge && shiftIndex !== this._lastShift && !isOpeningSettling(s)) {
        this._lastShift = shiftIndex;
        this._startSurge(station, now);
      }
    },

    // Send the hulls off. One the pilot has stays until he lets go, and the scene waits for it.
    _sendOff(s, ids, now) {
      return ids.filter((id) => {
        if (inPilotsHands(s, this._get(id), now)) return true;
        this.helpers?.removeEntity?.(id);
        return false;
      });
    },

    _resetSurge(s, now) {
      this._surge.moverIds = this._sendOff(s, this._surge.moverIds, now);
      if (this._surge.moverIds.length) this._surge.until = now;
      else this._surge = null;
    },

    _resetBox(s, now) {
      this._box.tugIds = this._sendOff(s, this._box.tugIds, now);
      if (this._box.tugIds.length) this._box.until = now;
      else this._box = null;
    },
  };
}

export const pl128TheSurge = createPl128TheSurge();
