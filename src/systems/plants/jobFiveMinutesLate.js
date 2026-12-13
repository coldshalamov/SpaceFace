// 13_JOBS_AND_HEISTS.md — Helios, Job: Five Minutes Late.
// Late Benny's bus sits stalled in the lane with forty passengers and a shift horn counting
// down. Nose-push it to the dock yourself for the full 1100, or hook it to a passing tug for
// a cut and net 750. At the horn the lane fills with crossing haulers.
// Standalone plant discipline: deterministic, lazy-spawned far off the 47-A corridor,
// single-writer credits/events, no job required.

export const J13_LATE_COMPLETED = 'jobs13:fiveMinutesLate:completed';

export const J13_LATE_TUNING = Object.freeze({
  anchor: { x: -1380, z: 1460 },
  dock: { x: -1120, z: 1460 },
  sector: 'sector_helios_prime',
  activationRadiusWu: 540,
  dockRadiusWu: 85,
  hornAfterS: 45,
  tugPath: { x: -1380, z: 1580 },
  tugLatchRadiusWu: 140,
  soloPayCr: 1100,
  tugCutPayCr: 750,
});

function dist(a, b) {
  return Math.hypot((a.x || 0) - (b.x || 0), (a.z || 0) - (b.z || 0));
}

export const jobFiveMinutesLate = {
  modes: ['flight'],
  sectors: Object.freeze([J13_LATE_TUNING.sector]),
  name: 'jobFiveMinutesLate',

  init(ctx) {
    this.destroy();
    this.state = ctx.state;
    this.bus = ctx.bus || null;
    this.helpers = ctx.helpers || {};
    this._spawned = false;
    this._busId = null;
    this._tugId = null;
    this._haulerIds = [];
    this._hornAt = null;
    this._hornSounded = false;
    this._tugHired = false;
    this._done = false;
    this._unsubs = [];
    if (this.bus && typeof this.bus.on === 'function') {
      this._unsubs.push(this.bus.on('jobs13:fiveMinutesLate:hireTug', () => {
        if (!this._done && this._spawned) this._tugHired = true;
      }));
    }
  },

  _complete(state, method, payCr) {
    if (this._done) return;
    this._done = true;
    state.world.bennyOwesFreeStop = true;
    if (this.bus) {
      this.bus.emit(J13_LATE_COMPLETED, { method, payCr, t: Number(state.simTime) || 0 });
      this.bus.emit('economy:grantCredits', { amount: payCr, reason: 'jobs13_five_minutes_late', label: 'LATE BUS' });
      this.bus.emit('toast', { text: 'Bus berthed. Benny owes you a free cargo stop.', kind: 'good', ttl: 4 });
    }
  },

  update(dt, state) {
    if (!state || state.mode !== 'flight') return;
    if (state.run && state.run.kind === 'survival') return;
    if ((state.world && state.world.currentSectorId) !== J13_LATE_TUNING.sector) return;
    const player = state.entities && state.entities.get(state.playerId);
    if (!player || !player.pos) return;
    const now = Number.isFinite(state.simTime) ? state.simTime : 0;
    const T = J13_LATE_TUNING;

    if (!this._spawned) {
      if (state.world.bennyOwesFreeStop === true) return;
      if (dist(player.pos, T.anchor) > T.activationRadiusWu) return;
      if (typeof this.helpers?.spawnEntity !== 'function') return;
      this._spawned = true;
      this._hornAt = now + T.hornAfterS;
      const bus = this.helpers.spawnEntity({
        type: 'ship', team: 0, mass: 280, radius: 14,
        pos: { ...T.anchor }, vel: { x: 0, z: 0 },
        data: { jobBus: true, tetherable: true, nonHostile: true, scanLabel: "LATE BENNY'S BUS", stalled: true },
      });
      if (bus && bus.id != null) this._busId = bus.id;
      const tug = this.helpers.spawnEntity({
        type: 'ship', team: 0, mass: 120, radius: 10,
        pos: { ...T.tugPath }, vel: { x: 6, z: 0 },
        data: { jobPassingTug: true, nonHostile: true, scanLabel: 'PASSING TUG' },
      });
      if (tug && tug.id != null) this._tugId = tug.id;
      return;
    }

    if (this._done) return;
    const bus = this._busId != null && state.entities.get(this._busId);
    if (!bus || bus.alive === false || !bus.pos) return;
    if (!bus.vel) bus.vel = { x: 0, z: 0 };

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
            vel: { x: 0, z: 22 },
            data: { jobLaneHauler: true, nonHostile: true, scanLabel: 'LANE HAULER' },
          });
          if (hauler && hauler.id != null) this._haulerIds.push(hauler.id);
        }
      }
    }

    // Haulers cross the lane deterministically.
    for (const id of this._haulerIds) {
      const hauler = state.entities.get(id);
      if (hauler && hauler.alive !== false && hauler.pos && hauler.vel) {
        hauler.pos.x += hauler.vel.x * dt;
        hauler.pos.z += hauler.vel.z * dt;
      }
    }

    const tug = this._tugId != null && state.entities.get(this._tugId);
    if (tug && tug.alive !== false && tug.pos && tug.vel && !this._tugHired) {
      // The passing tug cruises its parallel lane.
      tug.pos.x += tug.vel.x * dt;
      tug.pos.z += tug.vel.z * dt;
    }

    // Way 2 trigger without the explicit event: the player latches the bus while the tug is close.
    if (!this._tugHired && tug && tug.pos) {
      const latched = state.combat && state.combat.attachments && state.combat.attachments.byId
        && Object.values(state.combat.attachments.byId).some((att) => att
          && String(att.targetId) === String(bus.id) && String(att.ownerId) === String(state.playerId));
      if (latched && dist(tug.pos, bus.pos) <= T.tugLatchRadiusWu) this._tugHired = true;
    }

    // Way 2 resolution: the hired tug takes over the tow and hauls the bus to the dock.
    if (this._tugHired && tug && tug.alive !== false && tug.pos) {
      const dx = T.dock.x - bus.pos.x;
      const dz = T.dock.z - bus.pos.z;
      const d = Math.hypot(dx, dz) || 1;
      bus.vel.x = (dx / d) * 38;
      bus.vel.z = (dz / d) * 38;
      bus.pos.x += bus.vel.x * dt;
      bus.pos.z += bus.vel.z * dt;
      tug.pos.x = bus.pos.x - 30;
      tug.pos.z = bus.pos.z;
      tug.vel.x = bus.vel.x;
      tug.vel.z = bus.vel.z;
      if (d <= T.dockRadiusWu) {
        this._complete(state, 'tug_cut', T.tugCutPayCr);
        return;
      }
    } else {
      // Way 1: the nose-push. A nudged bus carries momentum; friction bleeds it slowly.
      bus.pos.x += bus.vel.x * dt;
      bus.pos.z += bus.vel.z * dt;
      bus.vel.x *= (1 - 0.2 * dt);
      bus.vel.z *= (1 - 0.2 * dt);
      if (dist(bus.pos, T.dock) <= T.dockRadiusWu) {
        this._complete(state, 'pushed', T.soloPayCr);
        return;
      }
    }
  },

  destroy() {
    if (Array.isArray(this._unsubs)) {
      for (const off of this._unsubs) { try { if (typeof off === 'function') off(); } catch (_) {} }
    }
    this._unsubs = [];
    this.state = null;
    this.bus = null;
    this.helpers = null;
    this._spawned = false;
    this._busId = null;
    this._tugId = null;
    this._haulerIds = [];
    this._hornAt = null;
    this._hornSounded = false;
    this._tugHired = false;
    this._done = false;
  },
};
