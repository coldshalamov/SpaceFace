// PL-81 The warm buoy — a Sedna chain buoy gone dark because a cold scavenger is perched on it.
// Shoo them off and it lights. Or bring a spare out and let them keep the warmth.

import { sectorLocalToGlobalForSector } from '../../data/sectorCoordinates.js';
import { keep, kept } from '../plantSupport.js';

export const PL81_SHOOED_EVENT = 'plants:pl81:shooed';
export const PL81_SPARE_EVENT = 'plants:pl81:spareTowed';

export const PL81_TUNING = Object.freeze({
  plId: 'pl81',
  buoyPos: Object.freeze(sectorLocalToGlobalForSector({ x: 740, z: -680 }, 'sector_sedna_dark')),
  spareOffsetWu: 340,
  activationRadiusWu: 620,
  shooRangeWu: 95,
  spareGapRangeWu: 110,
  rewardCr: 700,
});

export const pl81WarmBuoy = {
  modes: ['flight'],
  sectors: Object.freeze(['sector_sedna_dark']),
  name: 'plants81',

  init(ctx) {
    this.destroy();
    this.state = ctx.state;
    this.bus = ctx.bus || null;
    this.helpers = ctx.helpers || {};
    this._spawned = false;
    this._buoyId = null;
    this._scavengerId = null;
    this._spareId = null;
    this._resolved = false;
  },

  update(dt, state) {
    if (!state || state.mode !== 'flight') return;
    if (state.run && state.run.kind === 'survival') return;
    if ((state.world && state.world.currentSectorId) !== 'sector_sedna_dark') return;
    const player = state.entities && state.entities.get(state.playerId);
    if (!player || !player.pos) return;
    const now = Number.isFinite(state.simTime) ? state.simTime : 0;
    const T = PL81_TUNING;

    if (!this._spawned) {
      if (kept(this)) return;
      if (Math.hypot(player.pos.x - T.buoyPos.x, player.pos.z - T.buoyPos.z) > T.activationRadiusWu) return;
      if (typeof this.helpers?.spawnEntity !== 'function') return;
      this._spawned = true;
      const buoy = this.helpers.spawnEntity({
        type: 'prop', mass: 90, radius: 10, collides: true,
        pos: { ...T.buoyPos }, vel: { x: 0, z: 0 },
        data: { pl81Buoy: true, nonHostile: true, scanLabel: 'CHAIN BUOY — DARK', lit: false },
      });
      if (buoy && buoy.id != null) this._buoyId = buoy.id;
      const scavenger = this.helpers.spawnEntity({
        type: 'ship', team: 0, mass: 30, radius: 6,
        pos: { x: T.buoyPos.x + 8, z: T.buoyPos.z - 6 }, vel: { x: 0, z: 0 },
        data: { pl81Scavenger: true, nonHostile: true, scanLabel: 'COLD SCAVENGER' },
      });
      if (scavenger && scavenger.id != null) this._scavengerId = scavenger.id;
      const spare = this.helpers.spawnEntity({
        type: 'prop', mass: 90, radius: 10, collides: true,
        pos: { x: T.buoyPos.x + T.spareOffsetWu, z: T.buoyPos.z }, vel: { x: 0, z: 0 },
        data: { pl81SpareBuoy: true, tetherable: true, nonHostile: true, scanLabel: 'SPARE BUOY' },
      });
      if (spare && spare.id != null) this._spareId = spare.id;
      return;
    }
    if (this._resolved) return;

    const buoy = this._buoyId != null && state.entities.get(this._buoyId);
    const scavenger = this._scavengerId != null && state.entities.get(this._scavengerId);
    const spare = this._spareId != null && state.entities.get(this._spareId);
    if (!buoy) return;

    // Shooed: the player comes close enough that the scavenger hops off.
    if (scavenger && scavenger.alive !== false && scavenger.pos && !scavenger.data.shooed) {
      if (Math.hypot(player.pos.x - scavenger.pos.x, player.pos.z - scavenger.pos.z) <= T.shooRangeWu) {
        scavenger.data.shooed = true;
        if (scavenger.vel) { scavenger.vel.x = 40; scavenger.vel.z = 25; }
        this._resolved = true;
        buoy.data.lit = true;
        buoy.data.scanLabel = 'CHAIN BUOY';
        if (this.bus) {
          this.bus.emit(PL81_SHOOED_EVENT, { t: now });
          this.bus.emit('toast', { text: 'Scavenger hops off — the buoy lamp warms back up.', kind: 'good', ttl: 3.4 });
        }
        return;
      }
    }
    if (scavenger && scavenger.pos && scavenger.vel && scavenger.data.shooed) {
      scavenger.pos.x += scavenger.vel.x * dt;
      scavenger.pos.z += scavenger.vel.z * dt;
    }

    // The kind answer: the spare, towed into the gap, scavenger undisturbed.
    if (spare && spare.alive !== false && spare.pos && scavenger && scavenger.data.shooed !== true) {
      const spareNearGap = Math.hypot(spare.pos.x - T.buoyPos.x, spare.pos.z - T.buoyPos.z) <= T.spareGapRangeWu + 40
        && Math.hypot(spare.pos.x - T.buoyPos.x, spare.pos.z - T.buoyPos.z) >= 30;
      if (spareNearGap) {
        // The spare is a stationary mass: if it is in the gap, somebody physically hauled it here.
        {
          this._resolved = keep(this);
          spare.data.lit = true;
          if (this.bus) {
            this.bus.emit(PL81_SPARE_EVENT, { spareId: spare.id, t: now });
            this.bus.emit('economy:grantCredits', { amount: T.rewardCr, reason: 'pl81_spare_buoy', label: 'CHAIN KEEPER' });
            this.bus.emit('toast', { text: 'Spare buoy lit beside the dark one — scavenger keeps the warmth.', kind: 'good', ttl: 3.8 });
          }
        }
      }
    }
  },

  destroy() {
    this.state = null;
    this.bus = null;
    this._spawned = false;
    this._buoyId = null;
    this._scavengerId = null;
    this._spareId = null;
    this._resolved = false;
  },
};
