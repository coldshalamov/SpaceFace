// 13_JOBS_AND_HEISTS.md — Helios, Job: Five Minutes Late.
// Late Benny's bus sits stalled in the lane with forty passengers and a shift horn counting
// down. Nose-push it to the dock yourself for the full 1100, or flag down a passing tug for
// a cut and net 750. At the horn the lane fills with crossing haulers.
// Standalone plant discipline: deterministic, lazy-spawned far off the 47-A corridor,
// single-writer credits/events, no job required.

import { holdCourse, leftToPilot, roadsideJob } from '../plantLane.js';
import { holdPlantOffer } from './plantOffer.js';
import { distXZDefaulted } from '../../core/math.js';
import { cruise, steerTo, keepBeside, slow } from '../plantMotion.js';

export const J13_LATE_COMPLETED = 'jobs13:fiveMinutesLate:completed';

export const J13_LATE_TUNING = Object.freeze({
  anchor: { x: -1380, z: 1460 },
  dock: { x: -1120, z: 1460 },
  sector: 'sector_helios_prime',
  activationRadiusWu: 540,
  dockRadiusWu: 85,
  hornAfterS: 45,
  haulerSpeedWuS: 22,
  tugCruiseWuS: 6,
  tugHurryWuS: 76,
  towSpeedWuS: 38,
  tugPath: { x: -1380, z: 1580 },
  callRadiusWu: 240,
  soloPayCr: 1100,
  tugCutPayCr: 750,
});

const T = J13_LATE_TUNING;

export const jobFiveMinutesLate = roadsideJob({
  name: 'jobFiveMinutesLate', site: T,
  settled: world => world.bennyOwesFreeStop === true,
  reset() {
    this._busId = null;
    this._tugId = null;
    this._haulerIds = [];
    this._hornAt = null;
    this._hornSounded = false;
    this._tugHired = false;
    this._tugOn = false;
  },
  bind(on) {
    on('jobs13:fiveMinutesLate:hireTug', () => {
      if (!this._done && this._spawned) this._tugHired = true;
    });
  },
  _complete(state, method, payCr) {
    if (this._done) return;
    this._done = true;
    holdPlantOffer(this, 'lateBus', false);
    state.world.bennyOwesFreeStop = true;
    if (this.bus) {
      this.bus.emit(J13_LATE_COMPLETED, { method, payCr, t: Number(state.simTime) || 0 });
      this.bus.emit('economy:grantCredits', { amount: payCr, reason: 'jobs13_five_minutes_late', label: 'LATE BUS' });
      this.bus.emit('toast', { text: 'Bus berthed. Benny owes you a free cargo stop.', kind: 'good', ttl: 4 });
    }
  },
  spawn(now) {
    this._hornAt = now + T.hornAfterS;
    const bus = this.helpers.spawnEntity({
      type: 'ship', team: 0, mass: 280, radius: 14,
      pos: { ...T.anchor }, vel: { x: 0, z: 0 },
      // Always solid: the Rope reaches past the screen, where physics lets an idle ship go.
      flags: { missionPinned: true },
      data: { jobBus: true, tetherable: true, nonHostile: true, scanLabel: "LATE BENNY'S BUS", stalled: true },
    });
    if (bus && bus.id != null) this._busId = bus.id;
    const tug = this.helpers.spawnEntity({
      type: 'ship', team: 0, mass: 120, radius: 10,
      pos: { ...T.tugPath }, vel: { x: T.tugCruiseWuS, z: 0 },
      data: { jobPassingTug: true, nonHostile: true, scanLabel: 'PASSING TUG' },
    });
    if (tug && tug.id != null) this._tugId = tug.id;
  },
  step(dt, state, player, now) {
    const bus = this._busId != null && state.entities.get(this._busId);
    if (!bus || bus.alive === false || !bus.pos) return;

    // The shift horn: the lane fills with two crossing haulers.
    if (!this._hornSounded && now >= this._hornAt) {
      this._hornSounded = true;
      if (this.bus) {
        this.bus.emit('jobs13:fiveMinutesLate:shiftHorn', { t: now });
        this.bus.emit('toast', { text: 'Shift horn sounds — the lane fills.', kind: 'warn', ttl: 3.4 });
      }
      if (typeof this.helpers?.spawnEntity === 'function') {
        for (let i = 0; i < 2; i += 1) {
          const hauler = this.helpers.spawnEntity({
            type: 'ship', team: 0, mass: 300, radius: 15,
            pos: { x: T.anchor.x + 40 + i * 60, z: T.anchor.z - 120 + i * 30 },
            vel: { x: 0, z: T.haulerSpeedWuS },
            data: { jobLaneHauler: true, nonHostile: true, scanLabel: 'LANE HAULER' },
          });
          if (hauler && hauler.id != null) this._haulerIds.push(hauler.id);
        }
      }
    }

    // Haulers cross the lane deterministically.
    for (const id of this._haulerIds) {
      const hauler = state.entities.get(id);
      if (hauler && hauler.alive !== false) holdCourse(state, hauler, 0, T.haulerSpeedWuS, now);
    }

    const tug = this._tugId != null && state.entities.get(this._tugId);
    // The passing tug cruises its parallel lane.
    if (tug && tug.alive !== false && !this._tugHired) holdCourse(state, tug, T.tugCruiseWuS, 0, now);

    holdPlantOffer(this, 'lateBus', !this._tugHired && !!(tug && tug.alive !== false && tug.pos)
      && distXZDefaulted(player.pos, bus.pos) <= T.callRadiusWu, {
      sender: 'LATE BENNY', headline: 'FORTY LATE FOR SHIFT', detail: `Push it in yourself for ${T.soloPayCr} cr.`,
      choices: [{ id: 'hireTug', label: `FLAG THE TUG · ${T.tugCutPayCr} CR` }, { id: 'leave', label: "I'LL PUSH", cancel: true }],
    });

    // Way 2 resolution: the hired tug comes in astern, then pushes the bus to the dock.
    if (this._tugHired && tug && tug.alive !== false && tug.pos) {
      if (!leftToPilot(state, tug, now)) keepBeside(tug, bus, -30, 0, T.tugHurryWuS);
      if (distXZDefaulted(tug.pos, bus.pos) <= 45) this._tugOn = true;
      if (this._tugOn) steerTo(bus, T.dock.x, T.dock.z, T.towSpeedWuS);
      if (distXZDefaulted(bus.pos, T.dock) <= T.dockRadiusWu) {
        cruise(bus, 0, 0);
        cruise(tug, 0, 0);
        this._complete(state, 'tug_cut', T.tugCutPayCr);
        return;
      }
    } else {
      // Way 1: push it or tow it. A nudged bus carries momentum; friction bleeds it slowly.
      if (!leftToPilot(state, bus, now)) slow(bus, 0.2, dt);
      if (distXZDefaulted(bus.pos, T.dock) <= T.dockRadiusWu) {
        this._complete(state, 'pushed', T.soloPayCr);
        return;
      }
    }
  },
});
