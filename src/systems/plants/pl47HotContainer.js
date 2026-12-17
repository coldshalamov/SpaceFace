// PL-47 The hot container — one glowing box in a Vesta convoy, and every other hull in the
// convoy keeping a wide berth. They know something. Now you know too.

import { isDynamicPhysicsBodyEntity, queuePhysicsImpulse } from '../../core/physicsAuthority.js';
import { sectorLocalToGlobalForSector } from '../../data/sectorCoordinates.js';
import { plantBodiesInRadius, plantOwnsBody } from '../plantEntityViews.js';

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

// The convoy lane is authored sector-local; live positions are galactic-global.
const ANCHOR = Object.freeze(sectorLocalToGlobalForSector(PL47_TUNING.anchor, 'sector_vesta_forge'));
// A new or loaded world has discarded the convoy, so its latches go with it.
const WORLD_REPLACED = Object.freeze(['game:new', 'game:newGame', 'save:loaded']);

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
    this._reset();
    if (!this.bus || typeof this.bus.on !== 'function') return;
    const on = (event, fn) => {
      const off = this.bus.on(event, fn);
      if (typeof off === 'function') this._unsubs.push(off);
    };
    on('physics:impact', (p) => this._onImpact(p));
    on('tether:attached', (p) => {
      const targetId = p && (p.targetId != null ? p.targetId : p.entityId);
      // The live attachment record names the line's owner in actorId, not ownerId.
      const actorId = p && (p.actorId != null ? p.actorId : p.ownerId);
      if (targetId != null && targetId === this._hotId && actorId != null
        && this.state && String(actorId) === String(this.state.playerId) && this._hot(this.state)) this._disturb();
    });
    for (const event of WORLD_REPLACED) on(event, () => this._reset());
  },

  _reset() {
    this._convoy = [];
    this._spawned = false;
    this._hotId = null;
    this._disturbed = false;
  },

  // Entity ids are recycled, so the remembered id counts only while it still names the box.
  _hot(s) {
    const hot = this._hotId != null && s.entities ? s.entities.get(this._hotId) : null;
    return hot && hot.alive !== false && hot.data && hot.data.pl47HotContainer === true ? hot : null;
  },

  update(dt, state) {
    if (!state || state.mode !== 'flight') return;
    if (state.run && state.run.kind === 'survival') return;
    if ((state.world && state.world.currentSectorId) !== 'sector_vesta_forge') return;
    const player = state.entities && state.entities.get(state.playerId);
    if (!player || !player.pos) return;
    const T = PL47_TUNING;

    if (!this._spawned) {
      if (Math.hypot(player.pos.x - ANCHOR.x, player.pos.z - ANCHOR.z) > T.activationRadiusWu) return;
      if (typeof this.helpers?.spawnEntity !== 'function') return;
      this._spawned = true;
      const hot = this.helpers.spawnEntity({
        type: 'debris', mass: 70, radius: 11, collides: true,
        pos: { ...ANCHOR }, vel: { x: T.convoySpeedWuS, z: 0 },
        data: {
          pl47HotContainer: true, heatStress: true, tetherable: true,
          scanLabel: 'HOT CONTAINER', nonHostile: true,
        },
      });
      if (hot?.id != null) {
        this._hotId = hot.id;
        this._convoy.push(hot.id);
      }
      // The rest of the convoy, keeping its berth.
      for (const offset of [-T.berthWu, T.berthWu]) {
        const escort = this.helpers.spawnEntity({
          type: 'ship', team: 0, mass: 95, radius: 12,
          pos: { x: ANCHOR.x, z: ANCHOR.z + offset }, vel: { x: T.convoySpeedWuS, z: 0 },
          data: { pl47ConvoyShip: true, nonHostile: true, scanLabel: 'CONVOY' },
        });
        if (escort?.id != null) this._convoy.push(escort.id);
      }
      return;
    }

    // The three owned bodies are already in insertion order.
    for (const id of this._convoy) {
      const e = state.entities.get(id);
      if (!e?.pos || !e.vel || !e.data || e.alive === false) continue;
      if (e.data.pl47HotContainer !== true && e.data.pl47ConvoyShip !== true) continue;
      e.pos.x += e.vel.x * dt;
      e.pos.z += e.vel.z * dt;
    }
  },

  _onImpact(p) {
    const s = this.state;
    if (!s || !p || !this._hot(s)) return;
    const aId = p.aId != null ? p.aId : p.entityId;
    const bId = p.bId != null ? p.bId : p.otherId;
    if (aId !== this._hotId && bId !== this._hotId) return;
    const otherId = aId === this._hotId ? bId : aId;
    if (String(otherId) !== String(s.playerId)) return;
    // The live receipt carries preSolveClosingSpeed; it has no closingSpeed field.
    const closing = Number(p.preSolveClosingSpeed ?? p.closingSpeed ?? p.speed) || 0;
    if (closing < PL47_TUNING.disturbMinClosingWuS) return;
    this._disturb();
  },

  _disturb() {
    const s = this.state;
    if (!s || this._disturbed) return;
    this._disturbed = true;
    const now = Number.isFinite(s.simTime) ? s.simTime : 0;
    const hot = this._hot(s);
    if (hot && hot.pos) {
      // The vent burst shoves every loose body nearby — including you.
      const bodies = plantBodiesInRadius(s, hot.pos, PL47_TUNING.impulseRangeWu, this._ventScratch ??= []);
      for (let i = 0; i < bodies.length; i++) {
        const e = bodies[i];
        if (!e.pos || e.id === this._hotId || !plantOwnsBody(s, e)) continue;
        // Stations and other fixed bodies stay put; shots, effects and loot are not hulls.
        if (e.type === 'projectile' || e.type === 'fx' || e.type === 'pickup' || !isDynamicPhysicsBodyEntity(e)) continue;
        const dx = e.pos.x - hot.pos.x;
        const dz = e.pos.z - hot.pos.z;
        const d = Math.hypot(dx, dz);
        if (d === 0) continue;
        queuePhysicsImpulse(e, { x: (dx / d) * 90, z: (dz / d) * 90 }, { source: 'plants:pl47:ventBurst' });
      }
      bodies.length = 0;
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
    this._reset();
  },
};
