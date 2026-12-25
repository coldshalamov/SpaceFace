// PL-37 The slipping load — a hauler in Tethys whose back end is coming loose in the turn.
// Hold it through the turn and you get tipped in whatever already fell off.

import { sectorLocalToGlobalForSector } from '../../data/sectorCoordinates.js';
import { keep, kept } from '../plantSupport.js';

export const PL37_HAILED_EVENT = 'plants:pl37:hailed';
export const PL37_HELPED_EVENT = 'plants:pl37:helped';

export const PL37_TUNING = Object.freeze({
  plId: 'pl37',
  anchor: Object.freeze(sectorLocalToGlobalForSector({ x: 960, z: 740 }, 'sector_tethys_junction')),
  activationRadiusWu: 620,
  hailRangeWu: 340,
  holdRangeWu: 120,
  holdRequiredS: 5,
  rewardCr: 750,
});

// The one sector this scene plays in: update()'s opening guard and the runtime's sector
// activation list both read it.
const PL37_SECTOR = 'sector_tethys_junction';

export const pl37SlippingLoad = {
  modes: ['flight'],
  sectors: Object.freeze([PL37_SECTOR]),
  name: 'plants37',

  init(ctx) {
    this.destroy();
    this.state = ctx.state;
    this.bus = ctx.bus || null;
    this.helpers = ctx.helpers || {};
    this._spawned = false;
    this._haulerId = null;
    this._loadId = null;
    this._hailed = false;
    this._holdS = 0;
    this._helped = false;
  },

  update(dt, state) {
    if (!state || state.mode !== 'flight') return;
    if (state.run && state.run.kind === 'survival') return;
    if ((state.world && state.world.currentSectorId) !== PL37_SECTOR) return;
    const player = state.entities && state.entities.get(state.playerId);
    if (!player || !player.pos) return;
    const now = Number.isFinite(state.simTime) ? state.simTime : 0;
    const T = PL37_TUNING;

    if (!this._spawned) {
      if (kept(this)) return;
      if (Math.hypot(player.pos.x - T.anchor.x, player.pos.z - T.anchor.z) > T.activationRadiusWu) return;
      if (typeof this.helpers?.spawnEntity !== 'function') return;
      this._spawned = true;
      const hauler = this.helpers.spawnEntity({
        type: 'ship', team: 0, mass: 120, radius: 14,
        pos: { ...T.anchor }, vel: { x: 26, z: 0 },
        data: { pl37Hauler: true, nonHostile: true, scanLabel: 'SLIPPING HAULER' },
      });
      if (hauler && hauler.id != null) this._haulerId = hauler.id;
      const load = this.helpers.spawnEntity({
        type: 'debris', mass: 90, radius: 12, collides: true,
        pos: { x: T.anchor.x - 30, z: T.anchor.z + 8 }, vel: { x: 24, z: 3 },
        data: { pl37Load: true, tetherable: true, nonHostile: true, scanLabel: 'SLIPPING LOAD' },
      });
      if (load && load.id != null) this._loadId = load.id;
      return;
    }

    const load = this._loadId != null && state.entities.get(this._loadId);
    if (!load || load.alive === false || !load.pos || !load.vel) return;
    // The turn: the load swings wide and slips unless someone holds it.
    load.pos.x += load.vel.x * dt;
    load.pos.z += load.vel.z * dt;

    const dist = Math.hypot(player.pos.x - load.pos.x, player.pos.z - load.pos.z);
    if (!this._hailed && dist <= T.hailRangeWu) {
      this._hailed = true;
      if (this.bus) {
        this.bus.emit(PL37_HAILED_EVENT, { t: now });
        this.bus.emit('toast', { text: 'Hold the back end, would you?', kind: 'info', ttl: 3.4 });
      }
    }

    if (this._helped || !this._hailed) return;
    const latched = state.combat && state.combat.attachments && state.combat.attachments.byId
      && Object.values(state.combat.attachments.byId).some((att) => att
        && String(att.targetId) === String(load.id) && String(att.ownerId) === String(state.playerId));
    const holding = latched || dist <= T.holdRangeWu;
    if (holding) this._holdS += dt;
    else this._holdS = 0;

    if (this._holdS >= T.holdRequiredS) {
      this._helped = keep(this);
      load.data.heldThroughTurn = true;
      if (load.vel) { load.vel.z = 0; }
      if (this.bus) {
        this.bus.emit(PL37_HELPED_EVENT, { loadId: load.id, t: now });
        this.bus.emit('economy:grantCredits', { amount: T.rewardCr, reason: 'pl37_held_load', label: 'HAULER TIP' });
        this.bus.emit('toast', { text: 'Load held through the turn. Hauler tips what fell off.', kind: 'good', ttl: 3.6 });
      }
    }
  },

  destroy() {
    this.state = null;
    this.bus = null;
    this._spawned = false;
    this._haulerId = null;
    this._loadId = null;
    this._hailed = false;
    this._holdS = 0;
    this._helped = false;
  },
};
