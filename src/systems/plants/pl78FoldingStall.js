// PL-78 The folding stall — a Kepler stall folding shut with a customer's ship still inside.
// Your hull in the doorway buys them the seconds to back out.

import { sectorLocalToGlobalForSector } from '../../data/sectorCoordinates.js';
import { keep, kept } from '../plantSupport.js';

export const PL78_HELD_EVENT = 'plants:pl78:heldOpen';
export const PL78_FOLDED_EVENT = 'plants:pl78:foldedShut';

export const PL78_TUNING = Object.freeze({
  plId: 'pl78',
  anchor: Object.freeze(sectorLocalToGlobalForSector({ x: 720, z: -640 }, 'sector_kepler_scar')),
  activationRadiusWu: 560,
  closingTimeS: 10,
  doorRangeWu: 75,
  holdRequiredS: 4,
  rewardCr: 550,
});

export const pl78FoldingStall = {
  modes: ['flight'],
  sectors: Object.freeze(['sector_kepler_scar']),
  name: 'plants78',

  init(ctx) {
    this.destroy();
    this.state = ctx.state;
    this.bus = ctx.bus || null;
    this.helpers = ctx.helpers || {};
    this._spawned = false;
    this._stallId = null;
    this._customerId = null;
    this._closingAt = Infinity;
    this._holdS = 0;
    this._resolved = false;
  },

  update(dt, state) {
    if (!state || state.mode !== 'flight') return;
    if (state.run && state.run.kind === 'survival') return;
    if ((state.world && state.world.currentSectorId) !== 'sector_kepler_scar') return;
    const player = state.entities && state.entities.get(state.playerId);
    if (!player || !player.pos) return;
    const now = Number.isFinite(state.simTime) ? state.simTime : 0;
    const T = PL78_TUNING;

    if (!this._spawned) {
      if (kept(this)) return;
      if (Math.hypot(player.pos.x - T.anchor.x, player.pos.z - T.anchor.z) > T.activationRadiusWu) return;
      if (typeof this.helpers?.spawnEntity !== 'function') return;
      this._spawned = true;
      const stall = this.helpers.spawnEntity({
        type: 'prop', mass: 300, radius: 22, collides: true,
        pos: { ...T.anchor }, vel: { x: 0, z: 0 },
        data: { pl78Stall: true, nonHostile: true, scanLabel: 'FOLDING STALL' },
      });
      if (stall && stall.id != null) this._stallId = stall.id;
      const customer = this.helpers.spawnEntity({
        type: 'ship', team: 0, mass: 55, radius: 9,
        pos: { x: T.anchor.x - 10, z: T.anchor.z + 8 }, vel: { x: 0, z: 0 },
        data: { pl78Customer: true, nonHostile: true, scanLabel: 'CUSTOMER SHIP' },
      });
      if (customer && customer.id != null) this._customerId = customer.id;
      this._closingAt = now + T.closingTimeS;
      return;
    }
    if (this._resolved) return;

    const stall = this._stallId != null && state.entities.get(this._stallId);
    const customer = this._customerId != null && state.entities.get(this._customerId);
    if (!stall || !customer || customer.alive === false) return;

    const distDoor = Math.hypot(player.pos.x - stall.pos.x, player.pos.z - stall.pos.z);
    const holding = distDoor <= T.doorRangeWu;
    if (holding) this._holdS += dt;
    else this._holdS = 0;

    if (this._holdS >= T.holdRequiredS) {
      this._resolved = keep(this);
      // The customer backs clear while you hold it.
      if (customer.pos) { customer.pos.x -= 120; }
      if (customer.data) customer.data.backedClear = true;
      if (stall.data) stall.data.heldOpen = true;
      if (this.bus) {
        this.bus.emit(PL78_HELD_EVENT, { t: now });
        this.bus.emit('economy:grantCredits', { amount: T.rewardCr, reason: 'pl78_stall_held', label: 'STALLHOLDER' });
        this.bus.emit('toast', { text: 'Customer backs clear. Stallholder waves thanks.', kind: 'good', ttl: 3.4 });
      }
      return;
    }

    if (now >= this._closingAt) {
      this._resolved = true;
      if (stall.data) stall.data.foldedShut = true;
      if (this.bus) this.bus.emit(PL78_FOLDED_EVENT, { t: now });
    }
  },

  destroy() {
    this.state = null;
    this.bus = null;
    this._spawned = false;
    this._stallId = null;
    this._customerId = null;
    this._closingAt = Infinity;
    this._holdS = 0;
    this._resolved = false;
  },
};
