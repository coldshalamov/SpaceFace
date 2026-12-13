// PL-47 The hot container — one glowing box in a Vesta convoy, and every other hull in the
// convoy keeping a wide berth. They know something. Now you know too.

export const PL47_DISTURBED_EVENT = 'plants:pl47:disturbed';

export const PL47_TUNING = Object.freeze({
  plId: 'pl47',
  anchor: { x: 1120, z: -860 },
  activationRadiusWu: 640,
  berthWu: 180,
  convoySpeedWuS: 20,
  disturbMinClosingWuS: 22,
  impulseRangeWu: 160,
});

export const pl47HotContainer = {
  modes: ['flight'],
  sectors: Object.freeze(['sector_vesta_forge']),
  name: 'plants47',

  init(ctx) {
    this.destroy();
    this.state = ctx.state;
    this.bus = ctx.bus || null;
    this.helpers = ctx.helpers || {};
    this._unsubs = [];
    this._spawned = false;
    this._hotId = null;
    this._disturbed = false;
    if (!this.bus || typeof this.bus.on !== 'function') return;
    const on = (event, fn) => {
      const off = this.bus.on(event, fn);
      if (typeof off === 'function') this._unsubs.push(off);
    };
    on('physics:impact', (p) => this._onImpact(p));
    on('tether:attached', (p) => {
      const targetId = p && (p.targetId != null ? p.targetId : p.entityId);
      if (targetId != null && targetId === this._hotId && p.ownerId != null
        && this.state && String(p.ownerId) === String(this.state.playerId)) this._disturb();
    });
  },

  update(dt, state) {
    if (!state || state.mode !== 'flight') return;
    if (state.run && state.run.kind === 'survival') return;
    if ((state.world && state.world.currentSectorId) !== 'sector_vesta_forge') return;
    const player = state.entities && state.entities.get(state.playerId);
    if (!player || !player.pos) return;
    const T = PL47_TUNING;

    if (!this._spawned) {
      if (Math.hypot(player.pos.x - T.anchor.x, player.pos.z - T.anchor.z) > T.activationRadiusWu) return;
      if (typeof this.helpers?.spawnEntity !== 'function') return;
      this._spawned = true;
      const hot = this.helpers.spawnEntity({
        type: 'debris', mass: 70, radius: 11, collides: true,
        pos: { ...T.anchor }, vel: { x: T.convoySpeedWuS, z: 0 },
        data: {
          pl47HotContainer: true, heatStress: true, tetherable: true,
          scanLabel: 'HOT CONTAINER', nonHostile: true,
        },
      });
      if (hot && hot.id != null) this._hotId = hot.id;
      // The rest of the convoy, keeping its berth.
      for (const offset of [-T.berthWu, T.berthWu]) {
        this.helpers.spawnEntity({
          type: 'ship', team: 0, mass: 95, radius: 12,
          pos: { x: T.anchor.x, z: T.anchor.z + offset }, vel: { x: T.convoySpeedWuS, z: 0 },
          data: { pl47ConvoyShip: true, nonHostile: true, scanLabel: 'CONVOY' },
        });
      }
      return;
    }

    // The convoy passes.
    if (state.entities && typeof state.entities.values === 'function') {
      for (const e of state.entities.values()) {
        if (!e || e.alive === false || !e.pos || !e.vel || !e.data) continue;
        if (e.data.pl47HotContainer === true || e.data.pl47ConvoyShip === true) {
          e.pos.x += e.vel.x * dt;
          e.pos.z += e.vel.z * dt;
        }
      }
    }
  },

  _onImpact(p) {
    const s = this.state;
    if (!s || !p || this._hotId == null) return;
    const aId = p.aId != null ? p.aId : p.entityId;
    const bId = p.bId != null ? p.bId : p.otherId;
    if (aId !== this._hotId && bId !== this._hotId) return;
    const otherId = aId === this._hotId ? bId : aId;
    if (String(otherId) !== String(s.playerId)) return;
    const closing = Number(p.closingSpeed != null ? p.closingSpeed : p.speed) || 0;
    if (closing < PL47_TUNING.disturbMinClosingWuS) return;
    this._disturb();
  },

  _disturb() {
    const s = this.state;
    if (!s || this._disturbed) return;
    this._disturbed = true;
    const now = Number.isFinite(s.simTime) ? s.simTime : 0;
    const hot = this._hotId != null && s.entities ? s.entities.get(this._hotId) : null;
    if (hot && hot.pos && s.entities && typeof this.helpers?.queuePhysicsImpulse === 'function') {
      // The vent burst shoves everything nearby — including you.
      for (const e of s.entities.values()) {
        if (!e || e.alive === false || !e.pos || e.id === this._hotId) continue;
        const dx = e.pos.x - hot.pos.x;
        const dz = e.pos.z - hot.pos.z;
        const d = Math.hypot(dx, dz);
        if (d > PL47_TUNING.impulseRangeWu || d === 0) continue;
        this.helpers.queuePhysicsImpulse(e, { x: (dx / d) * 90, z: (dz / d) * 90 });
      }
    }
    if (this.bus) {
      this.bus.emit(PL47_DISTURBED_EVENT, { containerId: this._hotId, t: now });
      this.bus.emit('vfx:burst', { pos: hot && hot.pos ? { x: hot.pos.x, z: hot.pos.z } : null, kind: 'thermal_flare' });
      this.bus.emit('audio:sfx', { id: 'vent_burst' });
      this.bus.emit('toast', { text: 'Now you know why the convoy kept back.', kind: 'warn', ttl: 3.6 });
    }
  },

  destroy() {
    for (const off of this._unsubs || []) if (typeof off === 'function') off();
    this._unsubs = [];
    this.state = null;
    this.bus = null;
    this._spawned = false;
    this._hotId = null;
    this._disturbed = false;
  },
};
