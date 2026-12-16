// PL-66 Red barrels — three volatile barrels sit out each round. Hit one hard enough and it
// goes up; the bang shoves everything near and chains into its sisters.
// Invariants: deterministic (state.simTime / hash32); spawn through helpers.spawnEntity;
// radial shove through queuePhysicsImpulse only.

import { hash32 } from '../../core/rng.js';
import { isDynamicPhysicsBodyEntity, queuePhysicsImpulse } from '../../core/physicsAuthority.js';

export const PL66_DETONATED_EVENT = 'plants:pl66:barrelDetonated';

export const PL66_TUNING = Object.freeze({
  plId: 'pl66',
  barrelsPerRound: 3,
  barrelMass: 8,
  barrelRadius: 7,
  detonateImpactWuS: 18,
  chainRadiusWu: 140,
  blastRadiusWu: 180,
  blastImpulse: 320,
  chainDelayS: 0.12,
  ringRadiusWu: 300,
});

export function barrelSpots(seed, arenaId, wave) {
  const spots = [];
  for (let i = 0; i < PL66_TUNING.barrelsPerRound; i++) {
    const h = hash32(seed || 0, arenaId || '', `pl66-barrel:${wave || 0}:${i}`) >>> 0;
    const ang = (h % 628) / 100;
    const r = 160 + (h % 140);
    spots.push({ x: Math.cos(ang) * r, z: Math.sin(ang) * r });
  }
  return spots;
}

export const pl66RedBarrels = {
  modes: ['swarm'],
  name: 'plants66',

  init(ctx) {
    this.destroy();
    this.state = ctx.state;
    this.bus = ctx.bus || null;
    this.helpers = ctx.helpers || {};
    this._unsubs = [];
    this._armedWave = -1;
    this._pendingChains = []; // { at, barrelId }
    if (!this.bus || typeof this.bus.on !== 'function') return;
    const on = (event, fn) => {
      const off = this.bus.on(event, fn);
      if (typeof off === 'function') this._unsubs.push(off);
    };
    on('physics:impact', (p) => this._onImpact(p));
    on('entity:damaged', (p) => this._onDamaged(p));
    on('run:ended', () => { this._armedWave = -1; this._pendingChains.length = 0; });
  },

  update(dt, state) {
    if (!state || !state.run) return;
    const now = Number.isFinite(state.simTime) ? state.simTime : 0;
    // Arm each fresh active round.
    if (state.run.phase === 'active' && state.run.wave !== this._armedWave
      && typeof this.helpers?.spawnEntity === 'function') {
      this._armedWave = state.run.wave;
      const spots = barrelSpots(state.meta && state.meta.seed, state.run.arenaId, state.run.wave);
      for (const pos of spots) {
        this.helpers.spawnEntity({
          type: 'prop', mass: PL66_TUNING.barrelMass, radius: PL66_TUNING.barrelRadius,
          pos, vel: { x: 0, z: 0 },
          data: { volatileBarrel: true, name: 'Volatile Barrel' },
        });
      }
    }
    // Chain-detonation timer.
    while (this._pendingChains.length && this._pendingChains[0].at <= now) {
      const { barrelId } = this._pendingChains.shift();
      this._detonate(state, barrelId, 'chain');
    }
  },

  destroy() {
    for (const off of this._unsubs || []) if (typeof off === 'function') off();
    this._unsubs = [];
    this._pendingChains = [];
    this.state = null;
    this.bus = null;
  },

  _detonate(state, barrelId, cause) {
    const barrel = state.entities && state.entities.get(barrelId);
    // Entity ids are recycled, so a queued chain fires only while the id still names a barrel.
    if (!barrel || barrel.alive === false || !barrel.pos || barrel.data?.volatileBarrel !== true) return false;
    const now =Number.isFinite(state.simTime) ? state.simTime : 0;
    barrel.alive = false;
    const list = Array.isArray(state.entityList) ? state.entityList : [];
    for (const e of list) {
      if (!e || e.alive === false || e.id === barrelId || !e.pos) continue;
      // Walls and other fixed bodies stay put; shots, effects and loot are not hulls.
      if (e.type === 'projectile' || e.type === 'fx' || e.type === 'pickup' || !isDynamicPhysicsBodyEntity(e)) continue;
      const dx = e.pos.x - barrel.pos.x;
      const dz = e.pos.z - barrel.pos.z;
      const dist = Math.hypot(dx, dz);
      if (dist > PL66_TUNING.blastRadiusWu || dist < 1e-3) continue;
      const scale = 1 - dist / PL66_TUNING.blastRadiusWu;
      queuePhysicsImpulse(e, {
        x: (dx / dist) * PL66_TUNING.blastImpulse * scale,
        z: (dz / dist) * PL66_TUNING.blastImpulse * scale,
      }, { source: 'plants:pl66:blast' });
    }
    // Sisters in chain range cook off a beat later.
    for (const e of list) {
      if (!e || e.alive === false || e.id === barrelId || !e.pos) continue;
      if (!(e.data && e.data.volatileBarrel === true)) continue;
      if (Math.hypot(e.pos.x - barrel.pos.x, e.pos.z - barrel.pos.z) > PL66_TUNING.chainRadiusWu) continue;
      if (!this._pendingChains.some((c) => c.barrelId === e.id)) {
        this._pendingChains.push({ at: now + PL66_TUNING.chainDelayS, barrelId: e.id });
      }
    }
    if (this.bus) {
      this.bus.emit(PL66_DETONATED_EVENT, { barrelId, cause, pos: { x: barrel.pos.x, z: barrel.pos.z }, t: now });
      this.bus.emit('entity:retired', { id: barrelId, cause: 'plants:pl66:detonated', t: now });
      this.bus.emit('audio:cue', { id: 'sfx_explosion_small', position: barrel.pos, gain: 0.9, rate: 1 });
    }
    return true;
  },

  _barrelAt(state, aId, bId) {
    for (const id of [aId, bId]) {
      if (id == null) continue;
      const e = state.entities && state.entities.get(id);
      if (e && e.alive !== false && e.data && e.data.volatileBarrel === true) return e;
    }
    return null;
  },

  _onImpact(p) {
    const s = this.state;
    if (!s || !p) return;
    const aId = p.aId != null ? p.aId : p.entityId;
    const bId = p.bId != null ? p.bId : p.otherId;
    const barrel = this._barrelAt(s, aId, bId);
    if (!barrel) return;
    // The live receipt carries preSolveClosingSpeed; it has no closingSpeed field.
    const closing = Number(p.preSolveClosingSpeed ?? p.closingSpeed ?? p.speed) || 0;
    if (closing < PL66_TUNING.detonateImpactWuS) return;
    this._detonate(s, barrel.id, 'impact');
  },

  _onDamaged(p) {
    const s = this.state;
    if (!s || !p) return;
    const id = p.id != null ? p.id : p.entityId;
    const e = s.entities && s.entities.get(id);
    if (!e || e.alive === false || !e.data || e.data.volatileBarrel !== true) return;
    this._detonate(s, e.id, 'damage');
  },
};
