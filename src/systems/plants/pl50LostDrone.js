// PL-50 The lost drone — a small drone in Ceres that decides you are the way home and mirrors
// your every move. Lead it through the gate to Vesta, all the way to its owner's dock, and it
// zips into its bay like it was never lost.

import { sectorLocalToGlobalForSector } from '../../data/sectorCoordinates.js';
import { keep, kept } from '../plantSupport.js';

export const PL50_FOLLOWING_EVENT = 'plants:pl50:following';
export const PL50_HOME_EVENT = 'plants:pl50:returnedHome';

export const PL50_TUNING = Object.freeze({
  plId: 'pl50',
  anchor: Object.freeze(sectorLocalToGlobalForSector({ x: 860, z: -1140 }, 'sector_ceres_belt')),
  activationRadiusWu: 620,
  followRangeWu: 260,
  handoffRangeWu: 400,
  ownerDockPos: Object.freeze(sectorLocalToGlobalForSector({ x: 300, z: -200 }, 'sector_vesta_forge')),
  homeRangeWu: 360,
  followOffsetWu: 55,
  rewardCr: 1400,
});

// The two sectors the drone plays in: update()'s opening guard and the runtime's sector
// activation list both read them.
const PL50_SECTORS = Object.freeze(['sector_ceres_belt', 'sector_vesta_forge']);

export const pl50LostDrone = {
  modes: ['flight'],
  sectors: PL50_SECTORS,
  name: 'plants50',

  init(ctx) {
    this.destroy();
    this.state = ctx.state;
    this.bus = ctx.bus || null;
    this.helpers = ctx.helpers || {};
    this._spawned = false;
    this._droneId = null;
    this._following = false;
    this._home = false;
  },

  update(dt, state) {
    if (!state || state.mode !== 'flight') return;
    if (state.run && state.run.kind === 'survival') return;
    const sectorId = state.world && state.world.currentSectorId;
    if (!PL50_SECTORS.includes(sectorId)) return;
    const player = state.entities && state.entities.get(state.playerId);
    if (!player || !player.pos || !player.vel) return;
    const now = Number.isFinite(state.simTime) ? state.simTime : 0;
    const T = PL50_TUNING;

    if (!this._spawned) {
      if (kept(this)) return;
      if (sectorId !== 'sector_ceres_belt') return;
      if (Math.hypot(player.pos.x - T.anchor.x, player.pos.z - T.anchor.z) > T.activationRadiusWu) return;
      if (typeof this.helpers?.spawnEntity !== 'function') return;
      this._spawned = true;
      const drone = this.helpers.spawnEntity({
        type: 'ship', team: 0, mass: 8, radius: 4,
        pos: { ...T.anchor }, vel: { x: 0, z: 0 },
        data: { pl50LostDrone: true, nonHostile: true, scanLabel: 'LOST DRONE' },
      });
      if (drone && drone.id != null) this._droneId = drone.id;
      return;
    }
    if (this._home) return;

    const drone = this._droneId != null && state.entities.get(this._droneId);
    if (!drone || drone.alive === false || !drone.pos || !drone.vel) return;

    const dist = Math.hypot(player.pos.x - drone.pos.x, player.pos.z - drone.pos.z);

    if (!this._following) {
      if (sectorId === 'sector_ceres_belt' && dist <= T.followRangeWu) {
        this._following = true;
        drone.data.scanLabel = 'LOST DRONE — FOLLOWING';
        if (this.bus) {
          this.bus.emit(PL50_FOLLOWING_EVENT, { droneId: drone.id, t: now });
          this.bus.emit('toast', { text: 'The lost drone falls in behind you.', kind: 'info', ttl: 3.0 });
        }
      }
      return;
    }

    // It mirrors you: your velocity, your heading, one boat-length back.
    if (dist > T.followOffsetWu) {
      const dx = player.pos.x - drone.pos.x;
      const dz = player.pos.z - drone.pos.z;
      const d = dist || 1;
      const speed = Math.max(Math.hypot(player.vel.x || 0, player.vel.z || 0), 60);
      drone.vel.x = (dx / d) * speed;
      drone.vel.z = (dz / d) * speed;
    } else {
      drone.vel.x = player.vel.x || 0;
      drone.vel.z = player.vel.z || 0;
    }
    drone.pos.x += drone.vel.x * dt;
    drone.pos.z += drone.vel.z * dt;

    // The gate handoff: it crosses with you while it is close aboard, like any hauled cargo.
    if (sectorId === 'sector_vesta_forge') {
      // Home is the owner dock in Vesta.
      if (Math.hypot(drone.pos.x - T.ownerDockPos.x, drone.pos.z - T.ownerDockPos.z) <= T.homeRangeWu
        && dist <= T.handoffRangeWu) {
        this._home = keep(this);
        drone.alive = false;
        if (this.bus) {
          this.bus.emit('entity:retired', { id: drone.id, cause: 'plants:pl50:home', t: now });
          this.bus.emit(PL50_HOME_EVENT, { droneId: drone.id, t: now });
          this.bus.emit('economy:grantCredits', { amount: T.rewardCr, reason: 'pl50_drone_home', label: 'DRONE OWNER' });
          this.bus.emit('toast', { text: 'Lost drone zips into its Vesta bay — owner waves thanks.', kind: 'good', ttl: 3.8 });
        }
      }
    }
  },

  destroy() {
    this.state = null;
    this.bus = null;
    this._spawned = false;
    this._droneId = null;
    this._following = false;
    this._home = false;
  },
};
