// 13_JOBS_AND_HEISTS.md — Sker/Dione, Job: A Favor That Does Something.
// A Dione patrol cutter works the lane. Vane wants it hanging off Sker's Chop Line. Lure it
// across wearing his mark, or cripple the drive and tow it through the gate yourself. Either
// way the cutter hangs at the Line and Vane's mark goes on your hull.
// Standalone plant discipline: deterministic, lazy-spawned, single-writer credits, no job required.

import { sectorLocalToGlobalForSector } from '../../data/sectorCoordinates.js';

export const J13_FAVOR_COMPLETED = 'jobs13:vanesFavor:completed';

export const J13_FAVOR_TUNING = Object.freeze({
  anchor: Object.freeze(sectorLocalToGlobalForSector({ x: 1280, z: 1160 }, 'sector_dione_lane')),
  sector: 'sector_dione_lane',
  deliverySector: 'sector_sker_haven',
  deliveryPos: Object.freeze(sectorLocalToGlobalForSector({ x: 1100, z: 1180 }, 'sector_sker_haven')),
  activationRadiusWu: 580,
  deliveryRadiusWu: 400,
  lureSpeedWuS: 34,
  backupDelayS: 6,
  payCr: 2600,
});

function dist(a, b) {
  return Math.hypot((a.x || 0) - (b.x || 0), (a.z || 0) - (b.z || 0));
}

export const jobVanesFavor = {
  modes: ['flight'],
  name: 'jobVanesFavor',

  init(ctx) {
    this.destroy();
    this.state = ctx.state;
    this.bus = ctx.bus || null;
    this.helpers = ctx.helpers || {};
    this._spawned = false;
    this._cutterId = null;
    this._lured = false;
    this._luredAt = null;
    this._backupCalled = false;
    this._done = false;
    this._unsubs = [];
    const on = (ev, fn) => {
      if (!this.bus || typeof this.bus.on !== 'function') return;
      this._unsubs.push(this.bus.on(ev, fn));
    };
    on('jobs13:vanesFavor:lure', () => {
      if (!this._done && this._spawned && !this._lured) {
        this._lured = true;
        this._luredAt = Number(this.state && this.state.simTime) || 0;
      }
    });
  },

  _grantMark(state) {
    state.world.vaneMark = true;
    if (!state.player) state.player = {};
    if (!state.player.marks) state.player.marks = {};
    state.player.marks.vane = true;
  },

  update(dt, state) {
    if (!state || state.mode !== 'flight') return;
    if (state.run && state.run.kind === 'survival') return;
    const T = J13_FAVOR_TUNING;
    const sector = state.world && state.world.currentSectorId;
    const player = state.entities && state.entities.get(state.playerId);
    if (!player || !player.pos) return;
    const now = Number.isFinite(state.simTime) ? state.simTime : 0;

    if (!this._spawned) {
      if (state.world.vaneMark === true) return;
      if (sector !== T.sector) return;
      if (dist(player.pos, T.anchor) > T.activationRadiusWu) return;
      if (typeof this.helpers?.spawnEntity !== 'function') return;
      this._spawned = true;
      const cutter = this.helpers.spawnEntity({
        type: 'ship', team: 0, mass: 220, radius: 13,
        pos: { ...T.anchor }, vel: { x: 12, z: 0 },
        data: { jobPatrolCutter: true, tetherable: true, scanLabel: 'DIONE PATROL CUTTER', driveDisabled: false },
      });
      if (cutter && cutter.id != null) this._cutterId = cutter.id;
      return;
    }

    if (this._done) return;
    const cutter = this._cutterId != null && state.entities.get(this._cutterId);
    if (!cutter || cutter.alive === false || !cutter.pos) return;
    if (!cutter.vel) cutter.vel = { x: 0, z: 0 };
    if (!cutter.data) cutter.data = {};

    // Lured: the cutter runs you down, and calls it in once it knows what it's chasing.
    if (this._lured && !cutter.data.driveDisabled) {
      const dx = player.pos.x - cutter.pos.x;
      const dz = player.pos.z - cutter.pos.z;
      const d = Math.hypot(dx, dz) || 1;
      cutter.vel.x = (dx / d) * T.lureSpeedWuS;
      cutter.vel.z = (dz / d) * T.lureSpeedWuS;
      if (!this._backupCalled && now - this._luredAt >= T.backupDelayS) {
        this._backupCalled = true;
        if (this.bus) {
          this.bus.emit('jobs13:vanesFavor:backupCalled', { t: now });
          this.bus.emit('toast', { text: 'The cutter is on the horn — backup inbound to the lane.', kind: 'warn', ttl: 3.6 });
        }
      }
    }

    // Towed: a disabled cutter on the rope follows the line.
    const latched = state.combat && state.combat.attachments && state.combat.attachments.byId
      && Object.values(state.combat.attachments.byId).some((att) => att
        && String(att.targetId) === String(cutter.id) && String(att.ownerId) === String(state.playerId));
    if (cutter.data.driveDisabled && latched) {
      const dx = player.pos.x - cutter.pos.x;
      const dz = player.pos.z - cutter.pos.z;
      const d = Math.hypot(dx, dz) || 1;
      cutter.vel.x = (dx / d) * 26;
      cutter.vel.z = (dz / d) * 26;
    }
    cutter.pos.x += cutter.vel.x * dt;
    cutter.pos.z += cutter.vel.z * dt;

    // Delivered across the gate: the cutter hangs off Sker's Chop Line.
    if (sector === T.deliverySector && dist(cutter.pos, T.deliveryPos) <= T.deliveryRadiusWu) {
      this._done = true;
      const method = cutter.data.driveDisabled ? 'towed' : 'lured';
      this._grantMark(state);
      if (this.bus) {
        this.bus.emit(J13_FAVOR_COMPLETED, { method, t: now });
        this.bus.emit('economy:grantCredits', { amount: T.payCr, reason: 'jobs13_vanes_favor', label: "VANE'S FAVOR" });
        this.bus.emit('toast', { text: "Cutter delivered to the Chop Line — Vane's mark is on your hull.", kind: 'good', ttl: 4 });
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
    this._cutterId = null;
    this._lured = false;
    this._luredAt = null;
    this._backupCalled = false;
    this._done = false;
  },
};
