// PL-77 The scar kite — a kite on a long tether flown from Ashfall's scar. Slip under it gentle
// and it is nothing but lovely. Hit it fast and a window goes dark.

import { sectorLocalToGlobalForSector } from '../../data/sectorCoordinates.js';

export const PL77_UNDER_EVENT = 'plants:pl77:flewUnder';
export const PL77_SNAGGED_EVENT = 'plants:pl77:snagged';

export const PL77_TUNING = Object.freeze({
  plId: 'pl77',
  anchorPos: Object.freeze(sectorLocalToGlobalForSector({ x: -660, z: 720 }, 'sector_ashfall_reach')),
  kiteOffset: { x: 0, z: -160 },
  activationRadiusWu: 560,
  midpointRangeWu: 90,
  gentleSpeedWuS: 35,
  boostSpeedWuS: 60,
  darkWindowS: 180,
});

export const pl77ScarKite = {
  modes: ['flight'],
  sectors: Object.freeze(['sector_ashfall_reach']),
  name: 'plants77',

  init(ctx) {
    this.destroy();
    this.state = ctx.state;
    this.bus = ctx.bus || null;
    this.helpers = ctx.helpers || {};
    this._spawned = false;
    this._kiteId = null;
    this._resolved = false;
  },

  update(dt, state) {
    if (!state || state.mode !== 'flight') return;
    if (state.run && state.run.kind === 'survival') return;
    if ((state.world && state.world.currentSectorId) !== 'sector_ashfall_reach') return;
    const player = state.entities && state.entities.get(state.playerId);
    if (!player || !player.pos || !player.vel) return;
    const now = Number.isFinite(state.simTime) ? state.simTime : 0;
    const T = PL77_TUNING;

    if (!this._spawned) {
      if (Math.hypot(player.pos.x - T.anchorPos.x, player.pos.z - T.anchorPos.z) > T.activationRadiusWu) return;
      if (typeof this.helpers?.spawnEntity !== 'function') return;
      this._spawned = true;
      const kite = this.helpers.spawnEntity({
        type: 'prop', mass: 4, radius: 6, collides: true,
        pos: { x: T.anchorPos.x + T.kiteOffset.x, z: T.anchorPos.z + T.kiteOffset.z },
        vel: { x: 0, z: 0 },
        data: { pl77Kite: true, nonHostile: true, scanLabel: 'SCAR KITE', tetherIntact: true },
      });
      if (kite && kite.id != null) this._kiteId = kite.id;
      return;
    }
    if (this._resolved) return;

    const kite = this._kiteId != null && state.entities.get(this._kiteId);
    if (!kite || kite.alive === false || !kite.pos) return;

    const midpoint = {
      x: (T.anchorPos.x + kite.pos.x) / 2,
      z: (T.anchorPos.z + kite.pos.z) / 2,
    };
    const distMid = Math.hypot(player.pos.x - midpoint.x, player.pos.z - midpoint.z);
    const distKite = Math.hypot(player.pos.x - kite.pos.x, player.pos.z - kite.pos.z);
    const playerSpeed = Math.hypot(player.vel.x || 0, player.vel.z || 0);

    if (distMid <= T.midpointRangeWu || distKite <= 50) {
      if (playerSpeed >= T.boostSpeedWuS || distKite <= 26) {
        this._resolved = true;
        kite.data.tetherIntact = false;
        const world = (state.world = state.world && typeof state.world === 'object' ? state.world : {});
        world.pl77DarkWindowUntil = now + T.darkWindowS;
        if (this.bus) {
          this.bus.emit(PL77_SNAGGED_EVENT, { t: now });
          this.bus.emit('toast', { text: 'Kite snagged — a scar window goes dark for a while.', kind: 'warn', ttl: 3.6 });
        }
      } else if (playerSpeed <= T.gentleSpeedWuS && distMid <= T.midpointRangeWu) {
        this._resolved = true;
        if (this.bus) {
          this.bus.emit(PL77_UNDER_EVENT, { t: now });
          this.bus.emit('toast', { text: 'Clean under the scar kite.', kind: 'good', ttl: 3.0 });
        }
      }
    }
  },

  destroy() {
    this.state = null;
    this.bus = null;
    this._spawned = false;
    this._kiteId = null;
    this._resolved = false;
  },
};
