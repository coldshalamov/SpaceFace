// PL-76 The Veil lighthouse — the beam sweeps one full turn every 24 seconds. Ride inside it
// for the whole turn and the keeper answers.

import { sectorLocalToGlobalForSector } from '../../data/sectorCoordinates.js';

export const PL76_FLASHED_EVENT = 'plants:pl76:flashedTwice';

export const PL76_TUNING = Object.freeze({
  plId: 'pl76',
  anchor: Object.freeze(sectorLocalToGlobalForSector({ x: 640, z: 680 }, 'sector_veil_nebula')),
  activationRadiusWu: 640,
  beamPeriodS: 24,
  beamRangeWu: 420,
  beamHalfAngleRad: 0.32,
});

function angleDiff(a, b) {
  let d = a - b;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

export const pl76LighthouseBeam = {
  modes: ['flight'],
  sectors: Object.freeze(['sector_veil_nebula']),
  name: 'plants76',

  init(ctx) {
    this.destroy();
    this.state = ctx.state;
    this.bus = ctx.bus || null;
    this.helpers = ctx.helpers || {};
    this._spawned = false;
    this._sweptRad = 0;
    this._lastBeamAngle = null;
    this._inBeamLast = false;
    this._flashed = false;
    this._secondFlashAt = null;
  },

  update(dt, state) {
    if (!state || state.mode !== 'flight') return;
    if (state.run && state.run.kind === 'survival') return;
    if ((state.world && state.world.currentSectorId) !== 'sector_veil_nebula') return;
    const player = state.entities && state.entities.get(state.playerId);
    if (!player || !player.pos) return;
    const now = Number.isFinite(state.simTime) ? state.simTime : 0;
    const T = PL76_TUNING;

    if (!this._spawned) {
      if (Math.hypot(player.pos.x - T.anchor.x, player.pos.z - T.anchor.z) > T.activationRadiusWu) return;
      if (typeof this.helpers?.spawnEntity === 'function') {
        this.helpers.spawnEntity({
          type: 'prop', mass: 0, radius: 18, collides: false,
          pos: { ...T.anchor }, vel: { x: 0, z: 0 },
          data: { pl76Lighthouse: true, nonHostile: true, scanLabel: 'VEIL LIGHTHOUSE' },
        });
      }
      this._spawned = true;
      return;
    }
    if (this._secondFlashAt != null && now >= this._secondFlashAt) {
      this._secondFlashAt = null;
      this._flashLamp();
    }
    if (this._flashed) return;

    // The beam: deterministic sweep, one full turn per period.
    const beamAngle = ((now / T.beamPeriodS) * Math.PI * 2) % (Math.PI * 2);
    const dx = player.pos.x - T.anchor.x;
    const dz = player.pos.z - T.anchor.z;
    const dist = Math.hypot(dx, dz);
    const playerAngle = Math.atan2(dz, dx);
    const inBeam = dist <= T.beamRangeWu && Math.abs(angleDiff(playerAngle, beamAngle)) <= T.beamHalfAngleRad;

    if (this._lastBeamAngle != null && inBeam && this._inBeamLast) {
      // Continuous riding: accumulate the sweep the player stayed inside.
      this._sweptRad += Math.abs(angleDiff(beamAngle, this._lastBeamAngle));
    } else if (inBeam && !this._inBeamLast) {
      // Entering the beam: start the count fresh.
      this._sweptRad = 0;
    } else if (!inBeam && this._inBeamLast && !this._flashed) {
      // Falling out before the full turn resets the count honestly.
      if (this._sweptRad < Math.PI * 2 - 0.15) this._sweptRad = 0;
    }
    this._inBeamLast = inBeam;
    this._lastBeamAngle = beamAngle;

    if (this._sweptRad >= Math.PI * 2 - 0.15) {
      this._flashed = true;
      const world = (state.world = state.world && typeof state.world === 'object' ? state.world : {});
      world.pl76KeeperNod = true;
      if (this.bus) {
        this.bus.emit(PL76_FLASHED_EVENT, { t: now });
        this._flashLamp();
        this._secondFlashAt = now + 0.45;
        this.bus.emit('toast', { text: 'Veil lighthouse flashes twice for you.', kind: 'good', ttl: 3.6 });
      }
    }
  },

  _flashLamp() {
    this.bus?.emit('presentation:vfxCue', { id: 'plants.pl76.keeperFlash', lane: 'plants',
      pos: { x: PL76_TUNING.anchor.x, z: PL76_TUNING.anchor.z }, color: '#eaf6ff', particles: 4, lights: 2, magnitude: 2 });
  },

  destroy() {
    this.state = null;
    this.bus = null;
    this._spawned = false;
    this._sweptRad = 0;
    this._lastBeamAngle = null;
    this._inBeamLast = false;
    this._flashed = false;
  },
};
