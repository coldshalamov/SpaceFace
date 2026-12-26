// 13_JOBS_AND_HEISTS.md — Vesta, Job: A Plate with Your Name on It.
// Bridge Achter hands you a white-hot plate and forty-five seconds. The long clear arc is
// slow; the coolant fall is fast if you time the gap. Clip the spray and steam takes the
// plate — and you owe Drip a favour. "Show me you can hold it."
// Standalone plant discipline: deterministic, lazy-spawned, single-writer credits, no job required.

import { roadsideJob, drift, playerAttached } from '../plantLane.js';
import { sectorLocalToGlobalForSector } from '../../data/sectorCoordinates.js';
import { distXZDefaulted } from '../../core/math.js';

export const J13_PLATE_STAMPED = 'jobs13:vestaPlate:stamped';

export const J13_PLATE_TUNING = Object.freeze({
  anchor: Object.freeze(sectorLocalToGlobalForSector({ x: 1320, z: 1180 }, 'sector_vesta_forge')),
  sector: 'sector_vesta_forge',
  activationRadiusWu: 580,
  berth: Object.freeze(sectorLocalToGlobalForSector({ x: 1320, z: 820 }, 'sector_vesta_forge')),
  coolantFall: Object.freeze(sectorLocalToGlobalForSector({ x: 1320, z: 1000 }, 'sector_vesta_forge')),
  berthRadiusWu: 90,
  quenchRadiusWu: 65,
  coolDurationS: 45,
  sprayPeriodS: 10,
  sprayActiveFrac: 0.5,
  payCr: 1400,
});

export function coolantSprayActive(simTime) {
  const T = J13_PLATE_TUNING;
  const phase = ((simTime % T.sprayPeriodS) + T.sprayPeriodS) % T.sprayPeriodS;
  return phase < T.sprayPeriodS * T.sprayActiveFrac;
}

const T = J13_PLATE_TUNING;

export const jobPlateWithYourName = roadsideJob({
  name: 'jobPlateWithYourName', site: T,
  settled: world => world.vestaPlateStamped === true,
  reset() {
    this._plateId = null;
    this._hailed = false;
  },

  spawn() {
    const plate = this.helpers.spawnEntity({
      type: 'prop', mass: 120, radius: 10,
      pos: { ...T.anchor }, vel: { x: 0, z: 0 },
      data: { jobHotPlate: true, tetherable: true, nonHostile: true, scanLabel: 'WHITE-HOT PLATE', workingHeat: 1.0 },
    });
    if (plate && plate.id != null) this._plateId = plate.id;
  },
  step(dt, state, player, now) {
    const plate = this._plateId != null && state.entities.get(this._plateId);
    if (!plate || plate.alive === false || !plate.pos) return;
    if (!plate.vel) plate.vel = { x: 0, z: 0 };
    if (!plate.data) plate.data = {};
    if (!Number.isFinite(plate.data.workingHeat)) plate.data.workingHeat = 1.0;

    if (!this._hailed && distXZDefaulted(player.pos, plate.pos) <= 300) {
      this._hailed = true;
      if (this.bus) {
        this.bus.emit('jobs13:vestaPlate:hailed', { t: now });
        this.bus.emit('toast', { text: "Bridge Achter: 'Show me you can hold it.'", kind: 'info', ttl: 4 });
      }
    }

    // The plate cools, always.
    plate.data.workingHeat = Math.max(0, plate.data.workingHeat - dt / T.coolDurationS);

    // A latch carries it toward the berth.
    const latched = playerAttached(state, plate);
    if (latched) {
      const dx = player.pos.x - plate.pos.x;
      const dz = player.pos.z - plate.pos.z;
      const d = Math.hypot(dx, dz) || 1;
      plate.vel.x = (dx / d) * 26;
      plate.vel.z = (dz / d) * 26;
    } else {
      plate.vel.x *= (1 - 0.4 * dt);
      plate.vel.z *= (1 - 0.4 * dt);
    }
    drift(plate, dt);

    // The coolant fall: catch the spray and the steam takes the plate.
    if (distXZDefaulted(plate.pos, T.coolantFall) <= T.quenchRadiusWu && coolantSprayActive(now)) {
      this._done = true;
      if (this.bus) {
        this.bus.emit('jobs13:vestaPlate:quenched', { t: now });
        this.bus.emit('presentation:vfxCue', { id: 'thermal.mark', kind: 'thermalMark', thermalKind: 'coolant',
          pos: { x: plate.pos.x, z: plate.pos.z }, radius: 26, life: 1.4 });
        this.bus.emit('toast', { text: 'Coolant fall quenches the plate in steam — ruined. You owe Drip a favour.', kind: 'warn', ttl: 4 });
      }
      return;
    }

    // Cooled out before the berth.
    if (plate.data.workingHeat <= 0) {
      this._done = true;
      if (this.bus) {
        this.bus.emit('jobs13:vestaPlate:cooled', { t: now });
        this.bus.emit('toast', { text: 'The plate goes grey cold in the rope — too slow.', kind: 'warn', ttl: 3.6 });
      }
      return;
    }

    // Delivered hot.
    if (distXZDefaulted(plate.pos, T.berth) <= T.berthRadiusWu) {
      this._done = true;
      state.world.vestaPlateStamped = true;
      if (this.bus) {
        this.bus.emit(J13_PLATE_STAMPED, { t: now });
        this.bus.emit('economy:grantCredits', { amount: T.payCr, reason: 'jobs13_vesta_plate', label: 'NAME PLATE' });
        this.bus.emit('toast', { text: "Plate stamped onto your hull — your die hangs on Vesta's wall.", kind: 'good', ttl: 4 });
      }
    }
  },
});
