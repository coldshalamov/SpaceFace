// PL-98 Mirror rock — a polished rock at Haumea. Fly close and your reflection is
// painted differently. Now yours can be too.

import { sectorLocalToGlobalForSector } from '../../data/sectorCoordinates.js';

export const PL98_UNLOCK_EVENT = 'plants:pl98:paintUnlocked';

export const PL98_TUNING = Object.freeze({
  plId: 'pl98',
  anchor: Object.freeze(sectorLocalToGlobalForSector({ x: -720, z: 660 }, 'sector_haumea_rift')),
  sector: 'sector_haumea_rift',
  activationRadiusWu: 560,
  reflectRangeWu: 140,
  paintId: 'haumea_mirror',
});

export const pl98MirrorRock = {
  modes: ['flight'],
  sectors: Object.freeze([PL98_TUNING.sector]),
  name: 'plants98',

  init(ctx) {
    this.destroy();
    this.state = ctx.state;
    this.bus = ctx.bus || null;
    this.helpers = ctx.helpers || {};
    this._spawned = false;
    this._unlocked = false;
  },

  update(dt, state) {
    if (!state || state.mode !== 'flight') return;
    if (state.run && state.run.kind === 'survival') return;
    if ((state.world && state.world.currentSectorId) !== PL98_TUNING.sector) return;
    const player = state.entities && state.entities.get(state.playerId);
    if (!player || !player.pos) return;
    const now = Number.isFinite(state.simTime) ? state.simTime : 0;
    const T = PL98_TUNING;

    if (!this._spawned) {
      if (Math.hypot(player.pos.x - T.anchor.x, player.pos.z - T.anchor.z) > T.activationRadiusWu) return;
      if (typeof this.helpers?.spawnEntity !== 'function') return;
      this._spawned = true;
      this.helpers.spawnEntity({
        type: 'rock', mass: 400, radius: 26, collides: true,
        pos: { x: T.anchor.x, z: T.anchor.z }, vel: { x: 0, z: 0 },
        data: { pl98MirrorRock: true, nonHostile: true, scanLabel: 'MIRROR ROCK', polished: true },
      });
      return;
    }

    if (this._unlocked) return;
    if (Math.hypot(player.pos.x - T.anchor.x, player.pos.z - T.anchor.z) > T.reflectRangeWu) return;
    this._unlocked = true;
    const playerRec = (state.player = state.player && typeof state.player === 'object' ? state.player : {});
    const paints = (playerRec.unlockedPaints = Array.isArray(playerRec.unlockedPaints) ? playerRec.unlockedPaints : []);
    if (!paints.includes(T.paintId)) paints.push(T.paintId);
    const world = (state.world = state.world && typeof state.world === 'object' ? state.world : {});
    world.pl98MirrorSeen = true;
    if (this.bus) {
      this.bus.emit(PL98_UNLOCK_EVENT, { paint: T.paintId, t: now });
      this.bus.emit('toast', { text: 'Your reflection in the Haumea rock wears different paint — unlocked.', kind: 'good', ttl: 4.5 });
    }
  },

  destroy() {
    this.state = null;
    this.bus = null;
    this._spawned = false;
    this._unlocked = false;
  },
};
