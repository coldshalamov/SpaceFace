// PL-72 The loose range drone — the flag goes red in Dione and one drone slips its rail.
// Catch it and put it back. Sorrel has one word.

import { sectorLocalToGlobalForSector } from '../../data/sectorCoordinates.js';

export const PL72_RETURNED_EVENT = 'plants:pl72:returned';

export const PL72_TUNING = Object.freeze({
  plId: 'pl72',
  anchor: Object.freeze(sectorLocalToGlobalForSector({ x: -780, z: 720 }, 'sector_dione_lane')),
  activationRadiusWu: 600,
  driftVel: { x: 14, z: 9 },
  railRangeWu: 85,
  rewardCr: 400,
});

export const pl72RangeDrone = {
  modes: ['flight'],
  sectors: Object.freeze(['sector_dione_lane']),
  name: 'plants72',

  init(ctx) {
    this.destroy();
    this.state = ctx.state;
    this.bus = ctx.bus || null;
    this.helpers = ctx.helpers || {};
    this._unsubs = [];
    this._spawned = false;
    this._droneId = null;
    this._returned = false;
    if (!this.bus || typeof this.bus.on !== 'function') return;
    const on = (event, fn) => {
      const off = this.bus.on(event, fn);
      if (typeof off === 'function') this._unsubs.push(off);
    };
    on('physics:impact', (p) => this._onImpact(p));
  },

  update(dt, state) {
    if (!state || state.mode !== 'flight') return;
    if (state.run && state.run.kind === 'survival') return;
    if ((state.world && state.world.currentSectorId) !== 'sector_dione_lane') return;
    const player = state.entities && state.entities.get(state.playerId);
    if (!player || !player.pos) return;
    const now = Number.isFinite(state.simTime) ? state.simTime : 0;
    const T = PL72_TUNING;

    if (!this._spawned) {
      if (Math.hypot(player.pos.x - T.anchor.x, player.pos.z - T.anchor.z) > T.activationRadiusWu) return;
      if (typeof this.helpers?.spawnEntity !== 'function') return;
      this._spawned = true;
      const drone = this.helpers.spawnEntity({
        type: 'debris', mass: 18, radius: 6, collides: true,
        pos: { x: T.anchor.x + 40, z: T.anchor.z + 30 }, vel: { ...T.driftVel },
        data: { pl72Drone: true, tetherable: true, nonHostile: true, scanLabel: 'RANGE DRONE — OFF RAIL' },
      });
      if (drone && drone.id != null) this._droneId = drone.id;
      return;
    }
    if (this._returned) return;

    const drone = this._droneId != null && state.entities.get(this._droneId);
    if (!drone || drone.alive === false || !drone.pos || !drone.vel) return;
    drone.pos.x += drone.vel.x * dt;
    drone.pos.z += drone.vel.z * dt;

    // Back at the rail with player help: latched now, or carried player-touched momentum.
    const latched = state.combat && state.combat.attachments && state.combat.attachments.byId
      && Object.values(state.combat.attachments.byId).some((att) => att
        && String(att.targetId) === String(drone.id) && String(att.ownerId) === String(state.playerId));
    const nearRail = Math.hypot(drone.pos.x - T.anchor.x, drone.pos.z - T.anchor.z) <= T.railRangeWu;
    if (nearRail && (latched || drone.data.playerTouched === true)) {
      this._returned = true;
      drone.vel.x = 0; drone.vel.z = 0;
      drone.data.scanLabel = 'RANGE DRONE';
      if (this.bus) {
        this.bus.emit(PL72_RETURNED_EVENT, { droneId: drone.id, t: now });
        this.bus.emit('economy:grantCredits', { amount: T.rewardCr, reason: 'pl72_drone_returned', label: 'LT. SORREL' });
        this.bus.emit('toast', { text: "Sorrel: 'Tidy.'", kind: 'good', ttl: 2.8 });
      }
    }
  },

  _onImpact(p) {
    const s = this.state;
    if (!s || !p || this._droneId == null) return;
    const aId = p.aId != null ? p.aId : p.entityId;
    const bId = p.bId != null ? p.bId : p.otherId;
    if (aId !== this._droneId && bId !== this._droneId) return;
    const otherId = aId === this._droneId ? bId : aId;
    if (String(otherId) !== String(s.playerId)) return;
    const drone = s.entities && s.entities.get(this._droneId);
    if (drone && drone.data) drone.data.playerTouched = true;
  },

  destroy() {
    for (const off of this._unsubs || []) if (typeof off === 'function') off();
    this._unsubs = [];
    this.state = null;
    this.bus = null;
    this._spawned = false;
    this._droneId = null;
    this._returned = false;
  },
};
