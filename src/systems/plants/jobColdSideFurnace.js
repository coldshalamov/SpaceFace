// 13_JOBS_AND_HEISTS.md — Vesta, Job: The Cold Side of the Furnace.
// A cracked coolant trench bleeding pressure off the Pour. Hold the patch plate flush for
// ten seconds yourself, or pin it and spend your ten seconds waving the hauler off. Either
// way the trench seals and Vesta pours faster for everyone.
// Standalone plant discipline: deterministic, lazy-spawned, single-writer credits, no job required.

import { sectorLocalToGlobalForSector } from '../../data/sectorCoordinates.js';
import { distXZDefaulted } from '../../core/math.js';

export const J13_TRENCH_FIXED = 'jobs13:coldSide:fixed';

export const J13_TRENCH_TUNING = Object.freeze({
  anchor: Object.freeze(sectorLocalToGlobalForSector({ x: -1240, z: -1160 }, 'sector_vesta_forge')),
  sector: 'sector_vesta_forge',
  activationRadiusWu: 580,
  crackOffset: { x: 60, z: -40 },
  flushRadiusWu: 55,
  holdDurationS: 10,
  haulerWarnWu: 320,
  haulerBumpWu: 42,
  haulerBumpMinSpeedWuS: 8,
  heldPayCr: 1150,
  pinnedPayCr: 1500,
});

function speed(e) {
  return Math.hypot(e.vel ? e.vel.x || 0 : 0, e.vel ? e.vel.z || 0 : 0);
}

export const jobColdSideFurnace = {
  modes: ['flight'],
  sectors: Object.freeze([J13_TRENCH_TUNING.sector]),
  name: 'jobColdSideFurnace',

  init(ctx) {
    this.destroy();
    this.state = ctx.state;
    this.bus = ctx.bus || null;
    this.helpers = ctx.helpers || {};
    this._spawned = false;
    this._patchId = null;
    this._haulerId = null;
    this._holdS = 0;
    this._pinned = false;
    this._haulerWavedOff = false;
    this._done = false;
    this._unsubs = [];
    const on = (ev, fn) => {
      if (!this.bus || typeof this.bus.on !== 'function') return;
      this._unsubs.push(this.bus.on(ev, fn));
    };
    on('massSeed:staked', (p) => {
      if (!this._done && this._patchId != null && p && String(p.targetId) === String(this._patchId)) {
        this._pinned = true;
      }
    });
  },

  _crackPos() {
    const T = J13_TRENCH_TUNING;
    return { x: T.anchor.x + T.crackOffset.x, z: T.anchor.z + T.crackOffset.z };
  },

  update(dt, state) {
    if (!state || state.mode !== 'flight') return;
    if (state.run && state.run.kind === 'survival') return;
    const T = J13_TRENCH_TUNING;
    if ((state.world && state.world.currentSectorId) !== T.sector) return;
    const player = state.entities && state.entities.get(state.playerId);
    if (!player || !player.pos) return;
    const crack = this._crackPos();

    if (!this._spawned) {
      if (state.world.vestaTrenchFixed === true) return;
      if (distXZDefaulted(player.pos, T.anchor) > T.activationRadiusWu) return;
      if (typeof this.helpers?.spawnEntity !== 'function') return;
      this._spawned = true;
      const patch = this.helpers.spawnEntity({
        type: 'prop', mass: 140, radius: 10,
        pos: { x: T.anchor.x - 120, z: T.anchor.z + 80 }, vel: { x: 0, z: 0 },
        data: { jobTrenchPatch: true, tetherable: true, nonHostile: true, scanLabel: 'PATCH PLATE' },
      });
      if (patch && patch.id != null) this._patchId = patch.id;
      const hauler = this.helpers.spawnEntity({
        type: 'ship', team: 0, mass: 220, radius: 12,
        pos: { x: crack.x + 420, z: crack.z - 260 }, vel: { x: -22, z: 14 },
        data: { jobTrenchHauler: true, nonHostile: true, scanLabel: 'APPROACHING HAULER' },
      });
      if (hauler && hauler.id != null) this._haulerId = hauler.id;
      return;
    }

    if (this._done) return;
    const patch = this._patchId != null && state.entities.get(this._patchId);
    // Ids are recycled: once the plate is retired its id may name a body this job must not move.
    if (!patch || patch.alive === false || !patch.pos || patch.data?.jobTrenchPatch !== true) return;
    if (!patch.vel) patch.vel = { x: 0, z: 0 };
    if (patch.data && patch.data.pinned === true) this._pinned = true;

    // The hauler closes in on a straight line — unless somebody waves it off the hard way.
    const hauler = this._haulerId != null && state.entities.get(this._haulerId);
    if (hauler && hauler.alive !== false && hauler.pos && hauler.vel) {
      if (!this._haulerWavedOff) {
        hauler.pos.x += hauler.vel.x * dt;
        hauler.pos.z += hauler.vel.z * dt;
        if (distXZDefaulted(player.pos, hauler.pos) <= T.haulerBumpWu && speed(player) >= T.haulerBumpMinSpeedWuS) {
          this._haulerWavedOff = true;
          hauler.vel.x = -hauler.vel.x * 1.4;
          hauler.vel.z = -hauler.vel.z * 1.4;
          if (this.bus) {
            this.bus.emit('jobs13:coldSide:haulerWavedOff', { t: Number(state.simTime) || 0 });
            this.bus.emit('toast', { text: 'The hauler sheer off — "Trench crew working. Go around."', kind: 'info', ttl: 3.4 });
          }
        }
      } else {
        hauler.pos.x += hauler.vel.x * dt;
        hauler.pos.z += hauler.vel.z * dt;
      }
    }

    // Carrying the patch: latched, it follows the rope. Pinned, it sets itself.
    const latched = state.combat && state.combat.attachments && state.combat.attachments.byId
      && Object.values(state.combat.attachments.byId).some((att) => att
        && String(att.targetId) === String(patch.id) && String(att.ownerId) === String(state.playerId));
    if (this._pinned) {
      // Pinned: the patch seats itself flush on the crack and holds hands-free.
      const dx = crack.x - patch.pos.x;
      const dz = crack.z - patch.pos.z;
      const d = Math.hypot(dx, dz);
      if (d > 2) {
        patch.pos.x += (dx / d) * Math.min(d, 30 * dt);
        patch.pos.z += (dz / d) * Math.min(d, 30 * dt);
      }
      patch.vel.x = 0;
      patch.vel.z = 0;
    } else if (latched) {
      const dx = player.pos.x - patch.pos.x;
      const dz = player.pos.z - patch.pos.z;
      const d = Math.hypot(dx, dz) || 1;
      patch.vel.x = (dx / d) * 26;
      patch.vel.z = (dz / d) * 26;
      patch.pos.x += patch.vel.x * dt;
      patch.pos.z += patch.vel.z * dt;
    } else {
      patch.vel.x *= (1 - 0.4 * dt);
      patch.vel.z *= (1 - 0.4 * dt);
      patch.pos.x += patch.vel.x * dt;
      patch.pos.z += patch.vel.z * dt;
    }

    // Flush contact accumulates the hold; drifting off bleeds it back.
    if (distXZDefaulted(patch.pos, crack) <= T.flushRadiusWu) {
      this._holdS += dt;
    } else {
      this._holdS = Math.max(0, this._holdS - dt * 0.5);
    }

    if (this._holdS >= T.holdDurationS) {
      this._done = true;
      const method = this._pinned ? 'pinned' : 'held';
      const pay = this._pinned ? T.pinnedPayCr : T.heldPayCr;
      state.world.vestaTrenchFixed = true;
      if (this.bus) {
        this.bus.emit(J13_TRENCH_FIXED, { method, payCr: pay, t: Number(state.simTime) || 0 });
        this.bus.emit('economy:grantCredits', { amount: pay, reason: 'jobs13_cold_side', label: 'TRENCH SEALED' });
        this.bus.emit('toast', { text: "Coolant trench sealed — Vesta's furnace pours faster for everyone.", kind: 'good', ttl: 4 });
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
    this._patchId = null;
    this._haulerId = null;
    this._holdS = 0;
    this._pinned = false;
    this._haulerWavedOff = false;
    this._done = false;
  },
};
