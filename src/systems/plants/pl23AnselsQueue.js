// PL-23 Ansel's lunch queue — hulls line up polite at the shutter in Tethys. Wait your turn
// slow behind the queue and Ansel patches your hull on the house. Jump it at speed and every
// ship in line honks you out of the lane.

import * as lifecycle from '../plantLifecycle.js';
import { queuePhysicsImpulse } from '../../core/physicsAuthority.js';
import { sectorLocalToGlobalForSector } from '../../data/sectorCoordinates.js';

export const PL23_SERVED_EVENT = 'plants:pl23:served';
export const PL23_HONKED_EVENT = 'plants:pl23:honkedOut';

export const PL23_TUNING = Object.freeze({
  plId: 'pl23',
  shutterPos: { x: 640, z: -520 },
  queueSpacingWu: 55,
  queueCount: 3,
  activationRadiusWu: 520,
  waitRangeWu: 200,
  waitMaxSpeedWuS: 14,
  waitRequiredS: 8,
  jumpMinSpeedWuS: 45,
  patchAmount: 25,
});

// The one sector this scene plays in: update()'s opening guard and the runtime's sector
// activation list both read it.
const PL23_SECTOR = 'sector_tethys_junction';
// The shutter is authored sector-local; live positions are galactic-global.
const SHUTTER = Object.freeze(sectorLocalToGlobalForSector(PL23_TUNING.shutterPos, PL23_SECTOR));
// A new or loaded world has discarded the queue, so its latches go with it.
const WORLD_REPLACED = Object.freeze(['game:new', 'game:newGame', 'save:loaded']);

export const pl23AnselsQueue = {
  modes: ['flight'],
  sectors: Object.freeze([PL23_SECTOR]),
  name: 'plants23',

  init(ctx) {
    this.destroy();
    this.state = ctx.state;
    this.bus = ctx.bus || null;
    this.helpers = ctx.helpers || {};
    this._reset();
    this._unsubs = [];
    for (const event of WORLD_REPLACED) {
      const off = this.bus?.on?.(event, () => this._reset());
      if (typeof off === 'function') this._unsubs.push(off);
    }
  },

  _reset() {
    this._spawned = false;
    this._queueIds = [];
    this._waitS = 0;
    this._served = false;
    this._honked = false;
  },

  update(dt, state) {
    if (!state || state.mode !== 'flight') return;
    if (state.run && state.run.kind === 'survival') return;
    if ((state.world && state.world.currentSectorId) !== PL23_SECTOR) return;
    const player = state.entities && state.entities.get(state.playerId);
    if (!player || !player.pos || !player.vel) return;
    const now = Number.isFinite(state.simTime) ? state.simTime : 0;
    const T = PL23_TUNING;

    if (!this._spawned) {
      if (Math.hypot(player.pos.x - SHUTTER.x, player.pos.z - SHUTTER.z) > T.activationRadiusWu) return;
      if (typeof this.helpers?.spawnEntity !== 'function') return;
      this._spawned = true;
      for (let i = 0; i < T.queueCount; i++) {
        const q = this.helpers.spawnEntity({
          type: 'ship', team: 0, mass: 60, radius: 10,
          pos: { x: SHUTTER.x - 80 - i * T.queueSpacingWu, z: SHUTTER.z },
          vel: { x: 0, z: 0 },
          data: { pl23Queued: true, nonHostile: true, scanLabel: 'LUNCH QUEUE' },
        });
        if (q && q.id != null) this._queueIds.push(q.id);
      }
      return;
    }

    const playerSpeed = Math.hypot(player.vel.x || 0, player.vel.z || 0);
    const backOfQueueX = SHUTTER.x - 80 - (T.queueCount - 1) * T.queueSpacingWu;
    const distBack = Math.hypot(player.pos.x - (backOfQueueX - 50), player.pos.z - SHUTTER.z);

    // Cutting the line at speed: crossing ahead of the queued hulls fast.
    if (!this._honked && !this._served && playerSpeed >= T.jumpMinSpeedWuS
      && player.pos.x > backOfQueueX - 20 && player.pos.x < SHUTTER.x + 60
      && Math.abs(player.pos.z - SHUTTER.z) <= 90) {
      this._honked = true;
      queuePhysicsImpulse(player, { x: -60, z: player.pos.z >= SHUTTER.z ? 40 : -40 }, { source: 'plants:pl23:honkedOut' });
      if (this.bus) {
        this.bus.emit(PL23_HONKED_EVENT, { t: now });
        this.bus.emit('audio:cue', {
          id: 'world.foghorn',
          position: { x: player.pos.x, z: player.pos.z },
          gain: 0.65,
        });
        this.bus.emit('toast', { text: 'Back of the line!', kind: 'warn', ttl: 2.8 });
      }
      return;
    }

    // Waiting your turn, slow, behind the queue.
    if (!this._served && !this._honked) {
      if (distBack <= T.waitRangeWu && playerSpeed <= T.waitMaxSpeedWuS) {
        this._waitS += dt;
      } else {
        this._waitS = Math.max(0, this._waitS - dt * 2);
      }
      if (this._waitS >= T.waitRequiredS) {
        this._served = true;
        const hullMax = Number(player.hullMax) || Number(player.hull) + T.patchAmount;
        const before = Number(player.hull) || 0;
        player.hull = Math.min(hullMax, before + T.patchAmount);
        if (this.bus) {
          this.bus.emit(PL23_SERVED_EVENT, { t: now, patched: player.hull - before });
          this.bus.emit('toast', { text: "Ansel's shutter slides up: hot patch on the house.", kind: 'good', ttl: 3.6 });
        }
      }
    }
  },

  destroy() {
    lifecycle.unsubscribe(this);
    this.state = null;
    this.bus = null;
    this._reset();
  },
};
