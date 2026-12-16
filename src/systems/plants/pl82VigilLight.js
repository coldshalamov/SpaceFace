// PL-82 The vigil light — a lamp burning beside the Eunomia Graves, and Little Oda watching.
// Your wash can blow it out. Your Line can bring another flame. Oda notices both.

import { sectorLocalToGlobalForSector } from '../../data/sectorCoordinates.js';

export const PL82_BLOWN_EVENT = 'plants:pl82:blownOut';
export const PL82_RELIT_EVENT = 'plants:pl82:relit';

export const PL82_TUNING = Object.freeze({
  plId: 'pl82',
  vigilPos: Object.freeze(sectorLocalToGlobalForSector({ x: -640, z: -720 }, 'sector_eunomia_gulf')),
  spareOffsetWu: 320,
  activationRadiusWu: 600,
  blowoutRangeWu: 140,
  boostSpeedWuS: 65,
  relightRangeWu: 80,
});

export const pl82VigilLight = {
  modes: ['flight'],
  sectors: Object.freeze(['sector_eunomia_gulf']),
  name: 'plants82',

  init(ctx) {
    this.destroy();
    this.state = ctx.state;
    this.bus = ctx.bus || null;
    this.helpers = ctx.helpers || {};
    this._spawned = false;
    this._vigilId = null;
    this._spareId = null;
    this._blown = false;
    this._relit = false;
  },

  update(dt, state) {
    if (!state || state.mode !== 'flight') return;
    if (state.run && state.run.kind === 'survival') return;
    if ((state.world && state.world.currentSectorId) !== 'sector_eunomia_gulf') return;
    const player = state.entities && state.entities.get(state.playerId);
    if (!player || !player.pos || !player.vel) return;
    const now = Number.isFinite(state.simTime) ? state.simTime : 0;
    const T = PL82_TUNING;

    if (!this._spawned) {
      if (Math.hypot(player.pos.x - T.vigilPos.x, player.pos.z - T.vigilPos.z) > T.activationRadiusWu) return;
      if (typeof this.helpers?.spawnEntity !== 'function') return;
      this._spawned = true;
      const vigil = this.helpers.spawnEntity({
        type: 'prop', mass: 20, radius: 6, collides: false,
        pos: { ...T.vigilPos }, vel: { x: 0, z: 0 },
        data: { pl82Vigil: true, nonHostile: true, scanLabel: 'VIGIL LIGHT', lit: true },
      });
      if (vigil && vigil.id != null) this._vigilId = vigil.id;
      this.helpers.spawnEntity({
        type: 'ship', team: 0, mass: 26, radius: 6,
        pos: { x: T.vigilPos.x + 40, z: T.vigilPos.z + 30 }, vel: { x: 0, z: 0 },
        data: { pl82Oda: true, nonHostile: true, scanLabel: 'LITTLE ODA' },
      });
      const spare = this.helpers.spawnEntity({
        type: 'prop', mass: 20, radius: 6, collides: true,
        pos: { x: T.vigilPos.x + T.spareOffsetWu, z: T.vigilPos.z }, vel: { x: 0, z: 0 },
        data: { pl82SpareLamp: true, tetherable: true, nonHostile: true, scanLabel: 'SPARE LAMP' },
      });
      if (spare && spare.id != null) this._spareId = spare.id;
      return;
    }

    const vigil = this._vigilId != null && state.entities.get(this._vigilId);
    if (!vigil || !vigil.data) return;

    // The wash: boosting close blows it out.
    if (!this._blown && vigil.data.lit === true) {
      const playerSpeed = Math.hypot(player.vel.x || 0, player.vel.z || 0);
      const boosting = playerSpeed >= T.boostSpeedWuS || (state.input && state.input.boost === true);
      if (boosting && Math.hypot(player.pos.x - vigil.pos.x, player.pos.z - vigil.pos.z) <= T.blowoutRangeWu) {
        this._blown = true;
        vigil.data.lit = false;
        if (this.bus) {
          this.bus.emit(PL82_BLOWN_EVENT, { t: now });
          this.bus.emit('toast', { text: 'Your wash blows out a vigil light. Little Oda watches.', kind: 'warn', ttl: 3.8 });
        }
      }
    }

    // The flame brought back.
    if (this._blown && !this._relit && vigil.data.lit === false) {
      const spare = this._spareId != null && state.entities.get(this._spareId);
      if (spare && spare.alive !== false && spare.pos
        && Math.hypot(spare.pos.x - vigil.pos.x, spare.pos.z - vigil.pos.z) <= T.relightRangeWu) {
        this._relit = true;
        vigil.data.lit = true;
        spare.alive = false;
        const world = (state.world = state.world && typeof state.world === 'object' ? state.world : {});
        world.pl82OdaApproved = true;
        if (this.bus) {
          this.bus.emit('entity:retired', { id: spare.id, cause: 'plants:pl82:relight', t: now });
          this.bus.emit(PL82_RELIT_EVENT, { t: now });
          this.bus.emit('toast', { text: 'Vigil light relit. Little Oda gives one quiet nod.', kind: 'good', ttl: 3.8 });
        }
      }
    }
  },

  destroy() {
    this.state = null;
    this.bus = null;
    this._spawned = false;
    this._vigilId = null;
    this._spareId = null;
    this._blown = false;
    this._relit = false;
  },
};
