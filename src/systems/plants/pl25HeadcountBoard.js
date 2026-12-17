// PL-25 The headcount board — Ceres counts its barges in and out of the mouth, and the board
// only moves when they really do. Plug the mouth with your hull or a rock and the number hangs
// until it clears.

import { sectorLocalToGlobalForSector } from '../../data/sectorCoordinates.js';
import { plantBodiesInRadius, plantOwnsBody } from '../plantEntityViews.js';

export const PL25_HUNG_EVENT = 'plants:pl25:boardHung';
export const PL25_RESUMED_EVENT = 'plants:pl25:boardResumed';

export const PL25_TUNING = Object.freeze({
  plId: 'pl25',
  mouthPos: Object.freeze(sectorLocalToGlobalForSector({ x: -680, z: 540 }, 'sector_ceres_belt')),
  activationRadiusWu: 640,
  mouthRadiusWu: 90,
  blockHoldS: 4,
  bargeCycleS: 9,
});

// The one sector this scene plays in: update()'s opening guard and the runtime's sector
// activation list both read it.
const PL25_SECTOR = 'sector_ceres_belt';

export const pl25HeadcountBoard = {
  modes: ['flight'],
  sectors: Object.freeze([PL25_SECTOR]),
  name: 'plants25',

  init(ctx) {
    this.destroy();
    this.state = ctx.state;
    this.bus = ctx.bus || null;
    this.helpers = ctx.helpers || {};
    this._blockS = 0;
    this._out = true; // next count direction alternates out/in
  },

  update(dt, state) {
    if (!state || state.mode !== 'flight') return;
    if (state.run && state.run.kind === 'survival') return;
    if ((state.world && state.world.currentSectorId) !== PL25_SECTOR) return;
    const player = state.entities && state.entities.get(state.playerId);
    if (!player || !player.pos) return;
    const now = Number.isFinite(state.simTime) ? state.simTime : 0;
    const T = PL25_TUNING;
    if (Math.hypot(player.pos.x - T.mouthPos.x, player.pos.z - T.mouthPos.z) > T.activationRadiusWu) return;

    const world = (state.world = state.world && typeof state.world === 'object' ? state.world : {});
    if (!world.pl25Headcount || typeof world.pl25Headcount !== 'object') {
      world.pl25Headcount = { out: 0, in: 0, hung: false };
    }
    const board = world.pl25Headcount;

    // Is the mouth plugged? Player parked in it, or any heavy loose body sitting in it.
    let plugged = Math.hypot(player.pos.x - T.mouthPos.x, player.pos.z - T.mouthPos.z) <= T.mouthRadiusWu;
    if (!plugged && state.entities) {
      const bodies = plantBodiesInRadius(state, T.mouthPos, T.mouthRadiusWu, this._mouthScratch ??= []);
      for (let i = 0; i < bodies.length; i++) {
        const e = bodies[i];
        if (!e.pos || !plantOwnsBody(state, e) || e.id === state.playerId) continue;
        if (Number(e.mass) < 40) continue;
        plugged = true;
        break;
      }
      bodies.length = 0;
    }

    if (plugged) {
      this._blockS += dt;
      if (this._blockS >= T.blockHoldS && board.hung !== true) {
        board.hung = true;
        if (this.bus) {
          this.bus.emit(PL25_HUNG_EVENT, { t: now, out: board.out, in: board.in });
          this.bus.emit('toast', { text: 'Ceres mouth blocked — headcount board hangs.', kind: 'info', ttl: 3.2 });
        }
      }
    } else {
      this._blockS = 0;
      if (board.hung === true) {
        board.hung = false;
        if (this.bus) this.bus.emit(PL25_RESUMED_EVENT, { t: now });
      }
    }

    // The count itself: deterministic barge cadence, only while the board is not hung.
    if (board.hung !== true) {
      const cycle = Math.floor(now / T.bargeCycleS);
      if (cycle !== this._lastCycle) {
        this._lastCycle = cycle;
        if (this._out) board.out = (board.out | 0) + 1;
        else board.in = (board.in | 0) + 1;
        this._out = !this._out;
      }
    }
  },

  destroy() {
    this.state = null;
    this.bus = null;
    this._blockS = 0;
    this._out = true;
    this._lastCycle = undefined;
  },
};
