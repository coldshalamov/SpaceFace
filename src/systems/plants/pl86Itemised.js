// PL-86 Itemised — wreck three parked ships and Tolliver arrives with a clipboard,
// reading the list. You can settle it at a dock, or you can try to lose him.

export const PL86_ARRIVED_EVENT = 'plants:pl86:tolliverArrived';
export const PL86_PAID_EVENT = 'plants:pl86:paid';
export const PL86_LOST_EVENT = 'plants:pl86:lostHim';

export const PL86_TUNING = Object.freeze({
  plId: 'pl86',
  wrecksNeeded: 3,
  fineCredits: 900,
  loseRangeWu: 950,
  followDistanceWu: 120,
});

export const pl86Itemised = {
  modes: ['flight'],
  name: 'plants86',

  init(ctx) {
    this.destroy();
    this.state = ctx.state;
    this.bus = ctx.bus || null;
    this.helpers = ctx.helpers || {};
    this._unsubs = [];
    this._active = false;
    this._tolliverId = null;
    this._resolved = false;
    if (!this.bus || typeof this.bus.on !== 'function') return;
    const on = (event, fn) => {
      const off = this.bus.on(event, fn);
      if (typeof off === 'function') this._unsubs.push(off);
    };
    on('entity:killed', (p) => {
      const state = this.state;
      if (!state || this._resolved) return;
      if (!p || p.killerId !== state.playerId) return;
      const target = p.targetId != null && state.entities && state.entities.get(p.targetId);
      const parked = (target && target.data && target.data.parked === true) || p.parked === true;
      if (!parked) return;
      const world = (state.world = state.world && typeof state.world === 'object' ? state.world : {});
      world.pl86ParkedWrecked = (world.pl86ParkedWrecked | 0) + 1;
    });
    on('dock:docked', (p) => {
      const state = this.state;
      if (!state || !this._active || this._resolved) return;
      if (!p || (p.entityId != null && p.entityId !== state.playerId)) return;
      this._resolved = true;
      this._active = false;
      if (this.bus) {
        this.bus.emit('economy:chargeCredits', { amount: PL86_TUNING.fineCredits, reason: 'plants:pl86:itemised' });
        this.bus.emit(PL86_PAID_EVENT, { amount: PL86_TUNING.fineCredits });
        this.bus.emit('toast', { text: 'Tolliver ticks the last line. Settled.', kind: 'info', ttl: 3.5 });
      }
      const tol = this._tolliverId != null && state.entities && state.entities.get(this._tolliverId);
      if (tol) tol.alive = false;
    });
  },

  update(dt, state) {
    if (!state || state.mode !== 'flight') return;
    if (state.run && state.run.kind === 'survival') return;
    const player = state.entities && state.entities.get(state.playerId);
    if (!player || !player.pos) return;
    const world = state.world || {};
    const T = PL86_TUNING;

    if (!this._active && !this._resolved && (world.pl86ParkedWrecked | 0) >= T.wrecksNeeded) {
      if (typeof this.helpers?.spawnEntity !== 'function') return;
      this._active = true;
      const tol = this.helpers.spawnEntity({
        type: 'ship', team: 0, mass: 60, radius: 9,
        pos: { x: player.pos.x + 180, z: player.pos.z + 120 }, vel: { x: 0, z: 0 },
        data: { pl86Tolliver: true, nonHostile: true, scanLabel: 'TOLLIVER — CLIPBOARD' },
      });
      if (tol && tol.id != null) this._tolliverId = tol.id;
      if (this.bus) {
        this.bus.emit(PL86_ARRIVED_EVENT, { count: world.pl86ParkedWrecked });
        this.bus.emit('toast', { text: 'Tolliver falls in behind you with a clipboard, reading the list.', kind: 'warn', ttl: 4.2 });
      }
      return;
    }

    if (this._active && !this._resolved) {
      const tol = this._tolliverId != null && state.entities.get(this._tolliverId);
      if (!tol || tol.alive === false) { this._active = false; return; }
      // He follows, close enough to read the list out loud.
      const dx = player.pos.x - tol.pos.x;
      const dz = player.pos.z - tol.pos.z;
      const dist = Math.hypot(dx, dz) || 1;
      if (dist > T.followDistanceWu && tol.vel) {
        const pace = Math.min(60, dist - T.followDistanceWu + 20);
        tol.vel.x = (dx / dist) * pace;
        tol.vel.z = (dz / dist) * pace;
      } else if (tol.vel) {
        tol.vel.x = player.vel ? player.vel.x || 0 : 0;
        tol.vel.z = player.vel ? player.vel.z || 0 : 0;
      }
      if (dist > T.loseRangeWu) {
        this._resolved = true;
        this._active = false;
        tol.alive = false;
        if (this.bus) {
          this.bus.emit(PL86_LOST_EVENT, {});
          this.bus.emit('toast', { text: 'The clipboard recedes. Tolliver writes you off — for now.', kind: 'info', ttl: 3.8 });
        }
      }
    }
  },

  destroy() {
    if (this._unsubs) for (const off of this._unsubs) { try { off(); } catch { /* already gone */ } }
    this._unsubs = [];
    this.state = null;
    this.bus = null;
    this._active = false;
    this._tolliverId = null;
    this._resolved = false;
  },
};
