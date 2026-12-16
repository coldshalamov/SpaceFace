// PL-24 The leaking container — a loose-doored container drifts down the Tethys track spilling
// small boxes. Follow the trail and pick them up for pocket money, or bump the door shut and the
// hauler flashes thanks.

import { sectorLocalToGlobalForSector } from '../../data/sectorCoordinates.js';

export const PL24_BOX_CLAIMED_EVENT = 'plants:pl24:boxClaimed';
export const PL24_DOOR_SHUT_EVENT = 'plants:pl24:doorShut';

export const PL24_TUNING = Object.freeze({
  plId: 'pl24',
  spawnPos: Object.freeze(sectorLocalToGlobalForSector({ x: -420, z: 380 }, 'sector_tethys_junction')),
  activationRadiusWu: 620,
  driftVel: { x: 22, z: 6 },
  leakIntervalS: 5,
  maxBoxes: 5,
  boxCollectRangeWu: 60,
  boxRewardCr: 140,
  doorShutRewardCr: 450,
  shutMinClosingWuS: 14,
});

// The one sector this scene plays in: update()'s opening guard and the runtime's sector
// activation list both read it.
const PL24_SECTOR = 'sector_tethys_junction';

export const pl24LeakingContainer = {
  modes: ['flight'],
  sectors: Object.freeze([PL24_SECTOR]),
  name: 'plants24',

  init(ctx) {
    this.destroy();
    this.state = ctx.state;
    this.bus = ctx.bus || null;
    this.helpers = ctx.helpers || {};
    this._unsubs = [];
    this._spawned = false;
    this._containerId = null;
    this._boxIds = [];
    this._nextLeakAt = 0;
    this._doorShut = false;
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
    if ((state.world && state.world.currentSectorId) !== PL24_SECTOR) return;
    const player = state.entities && state.entities.get(state.playerId);
    if (!player || !player.pos) return;
    const now = Number.isFinite(state.simTime) ? state.simTime : 0;
    const T = PL24_TUNING;

    if (!this._spawned) {
      if (Math.hypot(player.pos.x - T.spawnPos.x, player.pos.z - T.spawnPos.z) > T.activationRadiusWu) return;
      if (typeof this.helpers?.spawnEntity !== 'function') return;
      this._spawned = true;
      const container = this.helpers.spawnEntity({
        type: 'debris', mass: 160, radius: 16, collides: true,
        pos: { ...T.spawnPos }, vel: { ...T.driftVel },
        data: { pl24Container: true, nonHostile: true, scanLabel: 'LOOSE-DOOR CONTAINER', tetherable: true },
      });
      if (container && container.id != null) this._containerId = container.id;
      this._nextLeakAt = now + T.leakIntervalS;
      return;
    }

    const container = this._containerId != null && state.entities.get(this._containerId);
    if (!container || container.alive === false || !container.pos || !container.vel) return;

    // Drift down the track.
    container.pos.x += container.vel.x * dt;
    container.pos.z += container.vel.z * dt;

    // Leaking, one box at a time, capped.
    if (!this._doorShut && now >= this._nextLeakAt) {
      this._boxIds = this._boxIds.filter((id) => {
        const b = state.entities.get(id);
        return b && b.alive !== false;
      });
      if (this._boxIds.length < T.maxBoxes && typeof this.helpers?.spawnEntity === 'function') {
        const box = this.helpers.spawnEntity({
          type: 'debris', mass: 8, radius: 4, collides: true,
          pos: { x: container.pos.x - 18, z: container.pos.z + 6 },
          vel: { x: container.vel.x * 0.8, z: container.vel.z * 0.8 },
          data: { pl24Box: true, nonHostile: true, scanLabel: 'SPILLED BOX', tetherable: true },
        });
        if (box && box.id != null) this._boxIds.push(box.id);
        this._nextLeakAt = now + T.leakIntervalS;
      } else {
        this._nextLeakAt = now + T.leakIntervalS;
      }
    }

    // Collecting the trail.
    for (const id of [...this._boxIds]) {
      const box = state.entities.get(id);
      if (!box || box.alive === false || !box.pos) continue;
      if (Math.hypot(player.pos.x - box.pos.x, player.pos.z - box.pos.z) <= T.boxCollectRangeWu) {
        box.alive = false;
        if (this.bus) {
          this.bus.emit('entity:retired', { id: box.id, cause: 'plants:pl24:claimed', t: now });
          this.bus.emit(PL24_BOX_CLAIMED_EVENT, { boxId: id, t: now });
          this.bus.emit('economy:grantCredits', { amount: T.boxRewardCr, reason: 'pl24_spilled_box', label: 'SPILLED CARGO' });
        }
      }
    }
  },

  _onImpact(p) {
    const s = this.state;
    if (!s || !p || this._doorShut) return;
    const aId = p.aId != null ? p.aId : p.entityId;
    const bId = p.bId != null ? p.bId : p.otherId;
    if (aId == null || bId == null) return;
    if (this._containerId == null) return;
    if (aId !== this._containerId && bId !== this._containerId) return;
    const otherId = aId === this._containerId ? bId : aId;
    if (String(otherId) !== String(s.playerId)) return;
    const closing = Number(p.preSolveClosingSpeed) || 0; // core/physics.js emitPhysicsImpact
    if (closing < PL24_TUNING.shutMinClosingWuS) return;
    this._doorShut = true;
    const now = Number.isFinite(s.simTime) ? s.simTime : 0;
    const container = s.entities && s.entities.get(this._containerId);
    if (container && container.data) container.data.doorShut = true;
    if (this.bus) {
      this.bus.emit(PL24_DOOR_SHUT_EVENT, { containerId: this._containerId, t: now });
      this.bus.emit('economy:grantCredits', { amount: PL24_TUNING.doorShutRewardCr, reason: 'pl24_door_shut', label: 'HAULER THANKS' });
      this.bus.emit('toast', { text: 'Container door latched shut. Hauler flashes thanks.', kind: 'good', ttl: 3.4 });
    }
  },

  destroy() {
    for (const off of this._unsubs || []) if (typeof off === 'function') off();
    this._unsubs = [];
    this.state = null;
    this.bus = null;
    this._spawned = false;
    this._containerId = null;
    this._boxIds = [];
    this._doorShut = false;
  },
};
