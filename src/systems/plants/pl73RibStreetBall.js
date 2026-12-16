// PL-73 The Rib Street ball — a child's ball bouncing down the street off the plates in Pallas.
// Send it back through the window it came from.

import { sectorLocalToGlobalForSector } from '../../data/sectorCoordinates.js';

export const PL73_RETURNED_EVENT = 'plants:pl73:returned';

export const PL73_TUNING = Object.freeze({
  plId: 'pl73',
  windowPos: Object.freeze(sectorLocalToGlobalForSector({ x: -740, z: -680 }, 'sector_pallas_drift')),
  activationRadiusWu: 560,
  windowRangeWu: 70,
  bounceSpeedWuS: 26,
});

export const pl73RibStreetBall = {
  modes: ['flight'],
  sectors: Object.freeze(['sector_pallas_drift']),
  name: 'plants73',

  init(ctx) {
    this.destroy();
    this.state = ctx.state;
    this.bus = ctx.bus || null;
    this.helpers = ctx.helpers || {};
    this._unsubs = [];
    this._spawned = false;
    this._ballId = null;
    this._returned = false;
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
    if ((state.world && state.world.currentSectorId) !== 'sector_pallas_drift') return;
    const player = state.entities && state.entities.get(state.playerId);
    if (!player || !player.pos) return;
    const now = Number.isFinite(state.simTime) ? state.simTime : 0;
    const T = PL73_TUNING;

    if (!this._spawned) {
      if (Math.hypot(player.pos.x - T.windowPos.x, player.pos.z - T.windowPos.z) > T.activationRadiusWu) return;
      if (typeof this.helpers?.spawnEntity !== 'function') return;
      this._spawned = true;
      const ball = this.helpers.spawnEntity({
        type: 'debris', mass: 2, radius: 3, collides: true,
        pos: { x: T.windowPos.x + 60, z: T.windowPos.z + 40 },
        vel: { x: T.bounceSpeedWuS, z: -T.bounceSpeedWuS * 0.6 },
        data: { pl73Ball: true, tetherable: true, nonHostile: true, scanLabel: "CHILD'S BALL" },
      });
      if (ball && ball.id != null) this._ballId = ball.id;
      return;
    }
    if (this._returned) return;

    const ball = this._ballId != null && state.entities.get(this._ballId);
    if (!ball || ball.alive === false || !ball.pos || !ball.vel) return;
    // Bouncing down the street: the z-velocity flips sign on the plates, deterministic.
    if (Math.abs(ball.vel.z) > 1 && Math.floor(now * 2) % 2 === 0) {
      ball.pos.x += ball.vel.x * dt;
      ball.pos.z += ball.vel.z * dt;
    } else {
      ball.pos.x += ball.vel.x * dt;
      ball.pos.z -= ball.vel.z * dt;
    }

    // Back through the window with a player touch on it.
    const playerTouched = ball.data.playerTouched === true
      || Number(ball.data.thrownByPlayerUntil) > now
      || (ball.data.lastThrowerId != null && String(ball.data.lastThrowerId) === String(state.playerId));
    if (playerTouched
      && Math.hypot(ball.pos.x - T.windowPos.x, ball.pos.z - T.windowPos.z) <= T.windowRangeWu) {
      this._returned = true;
      ball.alive = false;
      if (this.bus) {
        this.bus.emit('entity:retired', { id: ball.id, cause: 'plants:pl73:returned', t: now });
        this.bus.emit(PL73_RETURNED_EVENT, { ballId: ball.id, t: now });
        this.bus.emit('vfx:burst', { pos: { x: T.windowPos.x, z: T.windowPos.z }, kind: 'soft_cheer' });
        this.bus.emit('toast', { text: 'The ball bounces straight back through the Rib Street window.', kind: 'good', ttl: 3.4 });
      }
    }
  },

  _onImpact(p) {
    const s = this.state;
    if (!s || !p || this._ballId == null) return;
    const aId = p.aId != null ? p.aId : p.entityId;
    const bId = p.bId != null ? p.bId : p.otherId;
    if (aId !== this._ballId && bId !== this._ballId) return;
    const otherId = aId === this._ballId ? bId : aId;
    if (String(otherId) !== String(s.playerId)) return;
    const ball = s.entities && s.entities.get(this._ballId);
    if (ball && ball.data) ball.data.playerTouched = true;
  },

  destroy() {
    for (const off of this._unsubs || []) if (typeof off === 'function') off();
    this._unsubs = [];
    this.state = null;
    this.bus = null;
    this._spawned = false;
    this._ballId = null;
    this._returned = false;
  },
};
