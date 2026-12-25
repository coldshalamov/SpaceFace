// PL-17 The old racer — an unmarked light cruising the Tethys bypass. Match its speed and it
// notices. Beat it down the leg and it flashes its lamps once and never mentions it. Ever.
// Invariants: deterministic on state.simTime; the racer is one physical hull; there is no comms
// line on the loss — the silence is the point, so the only cue is a lamp flash (lampsFlashing +
// presentation:vfxCue).

import * as lifecycle from '../plantLifecycle.js';
import { sectorLocalToGlobalForSector } from '../../data/sectorCoordinates.js';

export const PL17_PACING_EVENT = 'plants:pl17:pacingStart';
export const PL17_BEATEN_EVENT = 'plants:pl17:beaten';

export const PL17_TUNING = Object.freeze({
  plId: 'pl17',
  laneStart: Object.freeze(sectorLocalToGlobalForSector({ x: -450, z: 980 }, 'sector_tethys_junction')),
  laneEnd: Object.freeze(sectorLocalToGlobalForSector({ x: 450, z: 980 }, 'sector_tethys_junction')),
  legWu: 900,
  cruiseSpeedWuS: 120,
  matchRangeWu: 320,
  speedMatchToleranceWuS: 18,
  matchHoldS: 2,
  racerMass: 24,
  racerRadius: 6,
});

export const pl17OldRacer = {
  modes: ['flight'],
  name: 'plants17',

  init(ctx) {
    lifecycle.beginEncounter(this, ctx, { nullableBus: true });
    this._racerId = null;
    this._matchS = 0;
    this._pacing = false;
    this._beaten = false;
    // A new or loaded game recycles ids: the ones held here would name other bodies.
    const forget = () => {
      this._racerId = null;
      this._matchS = 0;
      this._pacing = false;
      this._beaten = false;
    };
    for (const event of ['game:new', 'game:newGame', 'save:loaded']) lifecycle.listenIfPresent(this)(event, forget);
  },

  update(dt, state) {
    if (!state || state.mode !== 'flight') return;
    if (state.run && state.run.kind === 'survival') return;
    const sectorId = state.world && state.world.currentSectorId;
    if (sectorId !== 'sector_tethys_junction') { this._racerId = null; return; }
    const world = (state.world = state.world && typeof state.world === 'object' ? state.world : {});
    if (world.pl17Beaten === true) return;
    const player = state.entities && state.entities.get(state.playerId);
    if (!player || !player.pos || !player.vel) return;
    const now = Number.isFinite(state.simTime) ? state.simTime : 0;

    let racer = this._racerId != null && state.entities.get(this._racerId);
    if (!racer || racer.alive === false) {
      if (typeof this.helpers?.spawnEntity !== 'function') return;
      racer = this.helpers.spawnEntity({
        type: 'ship', team: 0, mass: PL17_TUNING.racerMass, radius: PL17_TUNING.racerRadius,
        pos: { ...PL17_TUNING.laneStart },
        vel: { x: PL17_TUNING.cruiseSpeedWuS, z: 0 },
        data: { pl17OldRacer: true, scanLabel: 'UNMARKED LIGHT', nonHostile: true },
      });
      if (!racer || racer.id == null) return;
      this._racerId = racer.id;
      this._matchS = 0;
      this._pacing = false;
    }
    if (!racer.pos || !racer.vel) return;

    // Cruise the bypass lane, turning around at the ends.
    if (!this._pacing) {
      if (racer.pos.x >= PL17_TUNING.laneEnd.x) racer.vel.x = -PL17_TUNING.cruiseSpeedWuS;
      else if (racer.pos.x <= PL17_TUNING.laneStart.x) racer.vel.x = PL17_TUNING.cruiseSpeedWuS;
    }

    const d = Math.hypot(player.pos.x - racer.pos.x, player.pos.z - racer.pos.z);
    const playerSpeed = Math.hypot(player.vel.x || 0, player.vel.z || 0);
    const racerSpeed = Math.hypot(racer.vel.x || 0, racer.vel.z || 0);

    if (!this._pacing) {
      if (d <= PL17_TUNING.matchRangeWu
        && Math.abs(playerSpeed - racerSpeed) <= PL17_TUNING.speedMatchToleranceWuS) {
        this._matchS += dt;
        if (this._matchS >= PL17_TUNING.matchHoldS) {
          this._pacing = true;
          if (this.bus) this.bus.emit(PL17_PACING_EVENT, { racerId: racer.id, t: now });
        }
      } else {
        this._matchS = 0;
      }
      return;
    }

    // Pacing: it holds station abeam and accelerates with the player, never ahead of them.
    const abeamZ = player.pos.z + 40;
    racer.vel.x = player.vel.x;
    racer.vel.z = (abeamZ - racer.pos.z) * 1.5;
    if (racer.pos.x > player.pos.x + 5) racer.pos.x = player.pos.x + 5; // it will not pass you

    // The finish: crossing the leg's end line ahead of it.
    const playerFinished = player.pos.x >= PL17_TUNING.laneEnd.x && racer.pos.x < player.pos.x - 10;
    if (playerFinished && !this._beaten) {
      this._beaten = true;
      world.pl17Beaten = true;
      // Lamps flash once. Nothing on the radio. Nothing ever.
      racer.data.lampsFlashing = true;
      racer.data.lampFlashUntil = now + 2; // the lamp pulses sit in the first 0.6 s of a 2 s window
      racer.vel.x = -PL17_TUNING.cruiseSpeedWuS * 0.6; // peels off the way it came
      if (this.bus) {
        this.bus.emit(PL17_BEATEN_EVENT, { racerId: racer.id, t: now });
        this.bus.emit('presentation:vfxCue', {
          id: 'plants.pl17.lampFlash',
          lane: 'plants',
          pos: { x: racer.pos.x, z: racer.pos.z },
          particles: 8,
          lights: 1,
          magnitude: 1.2,
        });
      }
    }
  },

  destroy() {
    lifecycle.unsubscribe(this);
    this.state = null;
    this.bus = null;
    this._racerId = null;
    this._pacing = false;
    this._beaten = false;
    this._matchS = 0;
  },
};
