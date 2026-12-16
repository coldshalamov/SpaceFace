// PL-74 The paint pod — loose from the Io repaint crew, drifting off the Plate. Put it back on
// the Plate and the Plate wears a third colour until the next repaint.

import { sectorLocalToGlobalForSector } from '../../data/sectorCoordinates.js';

export const PL74_STRIPED_EVENT = 'plants:pl74:striped';

export const PL74_TUNING = Object.freeze({
  plId: 'pl74',
  platePos: Object.freeze(sectorLocalToGlobalForSector({ x: 780, z: 740 }, 'sector_io_reach')),
  activationRadiusWu: 560,
  plateRangeWu: 85,
  driftVel: { x: -8, z: 11 },
});

// The one sector this scene plays in: update()'s opening guard and the runtime's sector
// activation list both read it.
const PL74_SECTOR = 'sector_io_reach';

export const pl74PaintPod = {
  modes: ['flight'],
  sectors: Object.freeze([PL74_SECTOR]),
  name: 'plants74',

  init(ctx) {
    this.destroy();
    this.state = ctx.state;
    this.bus = ctx.bus || null;
    this.helpers = ctx.helpers || {};
    this._unsubs = [];
    this._spawned = false;
    this._podId = null;
    this._striped = false;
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
    if ((state.world && state.world.currentSectorId) !== PL74_SECTOR) return;
    const player = state.entities && state.entities.get(state.playerId);
    if (!player || !player.pos) return;
    const now = Number.isFinite(state.simTime) ? state.simTime : 0;
    const T = PL74_TUNING;

    if (!this._spawned) {
      if (Math.hypot(player.pos.x - T.platePos.x, player.pos.z - T.platePos.z) > T.activationRadiusWu) return;
      if (typeof this.helpers?.spawnEntity !== 'function') return;
      this._spawned = true;
      const pod = this.helpers.spawnEntity({
        type: 'debris', mass: 12, radius: 5, collides: true,
        pos: { x: T.platePos.x + 130, z: T.platePos.z + 90 }, vel: { ...T.driftVel },
        data: { pl74PaintPod: true, tetherable: true, nonHostile: true, scanLabel: 'LOOSE PAINT POD' },
      });
      if (pod && pod.id != null) this._podId = pod.id;
      return;
    }
    if (this._striped) return;

    const pod = this._podId != null && state.entities.get(this._podId);
    if (!pod || pod.alive === false || !pod.pos || !pod.vel) return;
    pod.pos.x += pod.vel.x * dt;
    pod.pos.z += pod.vel.z * dt;

    const playerTouched = pod.data.playerTouched === true
      || Number(pod.data.thrownByPlayerUntil) > now
      || (pod.data.lastThrowerId != null && String(pod.data.lastThrowerId) === String(state.playerId));
    if (playerTouched && Math.hypot(pod.pos.x - T.platePos.x, pod.pos.z - T.platePos.z) <= T.plateRangeWu) {
      this._striped = true;
      pod.alive = false;
      const world = (state.world = state.world && typeof state.world === 'object' ? state.world : {});
      world.pl74ThirdColourStripe = true;
      if (this.bus) {
        this.bus.emit('entity:retired', { id: pod.id, cause: 'plants:pl74:striped', t: now });
        this.bus.emit(PL74_STRIPED_EVENT, { podId: pod.id, t: now });
        this.bus.emit('vfx:burst', { pos: { x: T.platePos.x, z: T.platePos.z }, kind: 'paint_splash' });
        this.bus.emit('toast', { text: 'A third-colour stripe splashes across the Plate until next repaint.', kind: 'good', ttl: 3.6 });
      }
    }
  },

  _onImpact(p) {
    const s = this.state;
    if (!s || !p || this._podId == null) return;
    const aId = p.aId != null ? p.aId : p.entityId;
    const bId = p.bId != null ? p.bId : p.otherId;
    if (aId !== this._podId && bId !== this._podId) return;
    const otherId = aId === this._podId ? bId : aId;
    if (String(otherId) !== String(s.playerId)) return;
    const pod = s.entities && s.entities.get(this._podId);
    if (pod && pod.data) pod.data.playerTouched = true;
  },

  destroy() {
    for (const off of this._unsubs || []) if (typeof off === 'function') off();
    this._unsubs = [];
    this.state = null;
    this.bus = null;
    this._spawned = false;
    this._podId = null;
    this._striped = false;
  },
};
