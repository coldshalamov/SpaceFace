// 13_JOBS_AND_HEISTS.md — Vesta, Heist: The Plate Straight from the Pour (wants Line Class V).
// A colossal warship plate, still glowing, fresh out of the Pour. A thin line drags
// it out with the yard on you; a Class V line walks it out of the yard to Yusuf Tane's berth. "Don't read it. Fly it."
// Standalone plant discipline: deterministic, lazy-spawned, single-writer credits/heat, no job required.

import { roadsideJob, drift, playerAttached } from '../plantLane.js';
import { sectorLocalToGlobalForSector } from '../../data/sectorCoordinates.js';
import { heavyHaulPace } from '../../data/lineProgression.js';
import { distXZDefaulted } from '../../core/math.js';

export const J13_WARSHIP_COMPLETED = 'jobs13:warshipPlate:completed';

export const J13_WARSHIP_TUNING = Object.freeze({
  anchor: Object.freeze(sectorLocalToGlobalForSector({ x: 1460, z: -1180 }, 'sector_vesta_forge')),
  sector: 'sector_vesta_forge',
  activationRadiusWu: 640,
  clearWu: 360,
  wantsLineClass: 5,
  payoutCr: 9500,
});

const T = J13_WARSHIP_TUNING;

export const heistWarshipPourPlate = roadsideJob({
  name: 'heistWarshipPourPlate', site: T,
  settled: world => world.warshipPlateFitted === true,
  reset() {
    this._plateId = null;
    this._slowNoted = false;
    this._alarmRaised = false;
  },

  spawn() {
    const plate = this.helpers.spawnEntity({
      type: 'prop', mass: 740, radius: 24,
      pos: { ...T.anchor }, vel: { x: 0, z: 0 },
      data: { heistWarshipPlate: true, tetherable: true, nonHostile: true, scanLabel: 'WARSHIP POUR PLATE', glowing: true },
    });
    if (plate && plate.id != null) this._plateId = plate.id;
  },
  step(dt, state, player, now) {
    const plate = this._plateId != null && state.entities.get(this._plateId);
    if (!plate || plate.alive === false || !plate.pos) return;
    if (!plate.vel) plate.vel = { x: 0, z: 0 };

    const latched = playerAttached(state, plate);
    if (!latched) {
      plate.vel.x *= (1 - 0.4 * dt);
      plate.vel.z *= (1 - 0.4 * dt);
      drift(plate, dt);
      return;
    }

    const pace = heavyHaulPace(state, T.wantsLineClass);
    if (pace < 1 && !this._slowNoted) {
      this._slowNoted = true;
      this.bus?.emit('toast', { text: 'It moves. Slowly.', kind: 'info', ttl: 3 });
    }

    // The plate comes out of the cradle, slow and burning.
    const dx = player.pos.x - plate.pos.x;
    const dz = player.pos.z - plate.pos.z;
    const d = Math.hypot(dx, dz) || 1;
    plate.vel.x = (dx / d) * 22 * pace;
    plate.vel.z = (dz / d) * 22 * pace;
    drift(plate, dt);

    if (!this._alarmRaised && distXZDefaulted(plate.pos, T.anchor) >= 60) {
      this._alarmRaised = true;
      if (this.bus) {
        this.bus.emit('heat:add', { delta: 2, reason: 'warship_plate_heist' });
        this.bus.emit('jobs13:warshipPlate:yardAlarm', { t: now });
        this.bus.emit('toast', { text: 'The yard alarm rings off the Pour — that plate is spoken for.', kind: 'warn', ttl: 4 });
      }
    }

    if (distXZDefaulted(plate.pos, T.anchor) >= T.clearWu) {
      this._done = true;
      state.world.warshipPlateFitted = true;
      if (this.bus) {
        this.bus.emit(J13_WARSHIP_COMPLETED, { t: now });
        this.bus.emit('economy:grantCredits', { amount: T.payoutCr, reason: 'jobs13_warship_plate', label: 'WARSHIP PLATE' });
        this.bus.emit('toast', { text: "Yusuf Tane: 'Don't read it. Fly it.'", kind: 'good', ttl: 4.4 });
      }
    }
  },
});
