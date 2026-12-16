// PL-45 The loose Wasps — somebody left the Pit door open in Tethys and six of them are in the
// lane with the civilians. Static says exactly what everyone is thinking. Clear them and the
// lane pays.

import { sectorLocalToGlobalForSector } from '../../data/sectorCoordinates.js';

export const PL45_SPILL_EVENT = 'plants:pl45:pitDoorOpen';
export const PL45_CLEARED_EVENT = 'plants:pl45:cleared';

export const PL45_TUNING = Object.freeze({
  plId: 'pl45',
  anchor: Object.freeze(sectorLocalToGlobalForSector({ x: -1240, z: -880 }, 'sector_tethys_junction')),
  activationRadiusWu: 620,
  waspCount: 6,
  rewardCr: 1200,
});

export const pl45LooseWasps = {
  modes: ['flight'],
  sectors: Object.freeze(['sector_tethys_junction']),
  name: 'plants45',

  init(ctx) {
    this.destroy();
    this.state = ctx.state;
    this.bus = ctx.bus || null;
    this.helpers = ctx.helpers || {};
    this._unsubs = [];
    this._spawned = false;
    this._waspIds = [];
    this._cleared = false;
    if (!this.bus || typeof this.bus.on !== 'function') return;
    const on = (event, fn) => {
      const off = this.bus.on(event, fn);
      if (typeof off === 'function') this._unsubs.push(off);
    };
  },

  update(dt, state) {
    if (!state || state.mode !== 'flight') return;
    if (state.run && state.run.kind === 'survival') return;
    if ((state.world && state.world.currentSectorId) !== 'sector_tethys_junction') return;
    const player = state.entities && state.entities.get(state.playerId);
    if (!player || !player.pos) return;
    const now = Number.isFinite(state.simTime) ? state.simTime : 0;
    const T = PL45_TUNING;

    if (!this._spawned) {
      if (Math.hypot(player.pos.x - T.anchor.x, player.pos.z - T.anchor.z) > T.activationRadiusWu) return;
      if (typeof this.helpers?.spawnEntity !== 'function') return;
      this._spawned = true;
      for (let i = 0; i < T.waspCount; i++) {
        const angle = (i / T.waspCount) * Math.PI * 2;
        const wasp = this.helpers.spawnEntity({
          type: 'ship', team: 2, mass: 22, radius: 6,
          pos: { x: T.anchor.x + Math.cos(angle) * 60, z: T.anchor.z + Math.sin(angle) * 60 },
          vel: { x: Math.cos(angle) * 30, z: Math.sin(angle) * 30 },
          data: { pl45Wasp: true, scanLabel: 'LOOSE WASP', hull: 30, hullMax: 30 },
        });
        if (wasp && wasp.id != null) this._waspIds.push(wasp.id);
      }
      // Two civilians in the lane the Wasps spilled into.
      for (let i = 0; i < 2; i++) {
        this.helpers.spawnEntity({
          type: 'ship', team: 0, mass: 80, radius: 11,
          pos: { x: T.anchor.x + 120 + i * 90, z: T.anchor.z + 60 }, vel: { x: 18, z: 0 },
          data: { pl45Civilian: true, nonHostile: true, scanLabel: 'LANE TRAFFIC' },
        });
      }
      if (this.bus) {
        this.bus.emit(PL45_SPILL_EVENT, { count: T.waspCount, t: now });
        this.bus.emit('toast', { text: 'Somebody left the Pit door open.', kind: 'warn', ttl: 3.4 });
      }
      return;
    }
    if (this._cleared) return;

    // Wasps scatter down the lane.
    for (const id of this._waspIds) {
      const wasp = state.entities.get(id);
      if (!wasp || wasp.alive === false || !wasp.pos || !wasp.vel) continue;
      wasp.pos.x += wasp.vel.x * dt;
      wasp.pos.z += wasp.vel.z * dt;
    }

    const remaining = this._waspIds.filter((id) => {
      const w = state.entities.get(id);
      return w && w.alive !== false;
    });
    if (this._waspIds.length >= T.waspCount && remaining.length === 0) {
      this._cleared = true;
      if (this.bus) {
        this.bus.emit(PL45_CLEARED_EVENT, { t: now });
        this.bus.emit('economy:grantCredits', { amount: T.rewardCr, reason: 'pl45_lane_cleanup', label: 'LANE CLEANUP' });
        this.bus.emit('toast', { text: 'Lane clear. The Pit owes you for that.', kind: 'good', ttl: 3.4 });
      }
    }
  },

  destroy() {
    for (const off of this._unsubs || []) if (typeof off === 'function') off();
    this._unsubs = [];
    this.state = null;
    this.bus = null;
    this._spawned = false;
    this._waspIds = [];
    this._cleared = false;
  },
};
