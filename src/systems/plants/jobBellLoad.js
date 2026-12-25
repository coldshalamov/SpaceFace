// 13_JOBS_AND_HEISTS.md — Ceres, Job: Bell Load.
// A runaway heavy hauler load drifts straight at the Ceres Bell fast enough to crack it.
// Catch it clear and the Bell rings true; or ring the Bell softly first and clear the lane
// underneath; or do nothing and hear the crack carry across the belt.
// Standalone plant discipline: deterministic, lazy-spawned, single-writer credits, no job required.

import { sectorLocalToGlobalForSector } from '../../data/sectorCoordinates.js';
import { distXZDefaulted } from '../../core/math.js';

export const J13_BELL_SETTLED = 'jobs13:bellLoad:settled';

export const J13_BELL_TUNING = Object.freeze({
  anchor: Object.freeze(sectorLocalToGlobalForSector({ x: -1380, z: 1240 }, 'sector_ceres_belt')),
  sector: 'sector_ceres_belt',
  activationRadiusWu: 580,
  bellOffset: { x: 184, z: 184 },
  loadSpeedWuS: 38,
  caughtClearWu: 140,
  caughtSpeedWuS: 8,
  crackWu: 55,
  softRingWu: 46,
  softRingMaxSpeedWuS: 35,
  caughtPayCr: 1100,
  softRingPayCr: 850,
});

function speed(e) {
  return Math.hypot(e.vel ? e.vel.x || 0 : 0, e.vel ? e.vel.z || 0 : 0);
}

export const jobBellLoad = {
  modes: ['flight'],
  sectors: Object.freeze([J13_BELL_TUNING.sector]),
  name: 'jobBellLoad',

  init(ctx) {
    this.destroy();
    this.state = ctx.state;
    this.bus = ctx.bus || null;
    this.helpers = ctx.helpers || {};
    this._spawned = false;
    this._loadId = null;
    this._bellId = null;
    this._done = false;
  },

  _bellPos() {
    const T = J13_BELL_TUNING;
    return { x: T.anchor.x + T.bellOffset.x, z: T.anchor.z + T.bellOffset.z };
  },

  _settle(state, outcome, payCr, toast) {
    if (this._done) return;
    this._done = true;
    const now = Number(state.simTime) || 0;
    if (this.bus) {
      this.bus.emit(J13_BELL_SETTLED, { outcome, t: now });
      if (payCr > 0) this.bus.emit('economy:grantCredits', { amount: payCr, reason: 'jobs13_bell_load', label: 'CERES BELL' });
      if (toast) this.bus.emit('toast', { text: toast, kind: outcome === 'cracked' ? 'warn' : 'good', ttl: 4 });
    }
  },

  update(dt, state) {
    if (!state || state.mode !== 'flight') return;
    if (state.run && state.run.kind === 'survival') return;
    const T = J13_BELL_TUNING;
    if ((state.world && state.world.currentSectorId) !== T.sector) return;
    const player = state.entities && state.entities.get(state.playerId);
    if (!player || !player.pos) return;
    const bellPos = this._bellPos();

    if (!this._spawned) {
      if (state.world.ceresBellTrue === true || state.world.ceresBellCracked === true) return;
      if (distXZDefaulted(player.pos, T.anchor) > T.activationRadiusWu) return;
      if (typeof this.helpers?.spawnEntity !== 'function') return;
      this._spawned = true;
      const bell = this.helpers.spawnEntity({
        type: 'prop', mass: 500, radius: 20,
        pos: { ...bellPos }, vel: { x: 0, z: 0 },
        data: { jobCeresBell: true, nonHostile: true, scanLabel: 'CERES BELL' },
      });
      if (bell && bell.id != null) this._bellId = bell.id;
      // The runaway load, already moving at the Bell.
      const dx = bellPos.x - T.anchor.x;
      const dz = bellPos.z - T.anchor.z;
      const d = Math.hypot(dx, dz) || 1;
      const load = this.helpers.spawnEntity({
        type: 'prop', mass: 180, radius: 11,
        pos: { x: T.anchor.x, z: T.anchor.z },
        vel: { x: (dx / d) * T.loadSpeedWuS, z: (dz / d) * T.loadSpeedWuS },
        data: { jobBellLoad: true, tetherable: true, nonHostile: true, scanLabel: 'RUNAWAY LOAD' },
      });
      if (load && load.id != null) this._loadId = load.id;
      return;
    }

    if (this._done) return;
    const load = this._loadId != null && state.entities.get(this._loadId);
    if (!load || load.alive === false || !load.pos) return;
    if (!load.vel) load.vel = { x: 0, z: 0 };

    // Way 2: ring the Bell softly first — a low-speed tap before the load arrives.
    const bell = this._bellId != null && state.entities.get(this._bellId);
    if (bell && bell.pos && distXZDefaulted(player.pos, bell.pos) <= T.softRingWu && speed(player) < T.softRingMaxSpeedWuS && speed(player) >= 4) {
      state.world.ceresBellTrue = true;
      this._settle(state, 'soft_ring_cleared', T.softRingPayCr, 'Soft ring clears the lane before the load arrives.');
      return;
    }

    // The load drifts on; a latch lets the player slow and carry it clear.
    const latched = state.combat && state.combat.attachments && state.combat.attachments.byId
      && Object.values(state.combat.attachments.byId).some((att) => att
        && String(att.targetId) === String(load.id) && String(att.ownerId) === String(state.playerId));
    if (latched) {
      const dx = player.pos.x - load.pos.x;
      const dz = player.pos.z - load.pos.z;
      const d = Math.hypot(dx, dz) || 1;
      load.vel.x = (dx / d) * 24;
      load.vel.z = (dz / d) * 24;
    }
    load.pos.x += load.vel.x * dt;
    load.pos.z += load.vel.z * dt;

    // Untouched: the load slams the Bell and cracks it.
    if (distXZDefaulted(load.pos, bellPos) <= T.crackWu) {
      state.world.ceresBellCracked = true;
      if (this.bus) {
        this.bus.emit('plants:pl135:bellCracked', { t: Number(state.simTime) || 0 });
        this.bus.emit('presentation:vfxCue', { id: 'plants.bell.crack', lane: 'plants',
          pos: { x: bellPos.x, z: bellPos.z }, color: '#ffd27a', particles: 16, lights: 1, magnitude: 4 });
      }
      this._settle(state, 'cracked', 0, 'The crack of the Ceres Bell carries across the belt.');
      return;
    }

    // Way 1: caught clear of the Bell and slowed.
    if (latched && distXZDefaulted(load.pos, bellPos) >= T.caughtClearWu && speed(load) <= T.caughtSpeedWuS + 24) {
      state.world.ceresBellTrue = true;
      this._settle(state, 'caught', T.caughtPayCr, 'Runaway load caught — the Ceres Bell rings true.');
    }
  },

  destroy() {
    this.state = null;
    this.bus = null;
    this.helpers = null;
    this._spawned = false;
    this._loadId = null;
    this._bellId = null;
    this._done = false;
  },
};
