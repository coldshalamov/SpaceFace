// PL-66 Red barrels — three volatile barrels sit out each round (the last round's are cleared
// first). Hit one hard enough and it goes up; the bang shoves everything near and chains into its
// sisters.
// Invariants: deterministic (state.simTime / hash32); spawn through helpers.spawnEntity;
// radial shove through queuePhysicsImpulse only.

import * as lifecycle from '../plantLifecycle.js';
import { hash32 } from '../../core/rng.js';
import { isDynamicPhysicsBodyEntity, queuePhysicsImpulse } from '../../core/physicsAuthority.js';
import { activeFoundryHall, swarmArenaCenter } from '../foundryHallRuntime.js';
import { activeSwarmSpaceLevel } from '../swarmSpaceLevelRuntime.js';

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

/**
 * Pure: a spot that would set a barrel down inside blast range of a keep-out point (or on top of
 * another barrel) goes to the rim of the ring and walks round it, an eighth at a time, until it
 * stands clear. All points are relative to the arena centre.
 */
export function clearBarrelSpots(spots, keepOut) {
  const placed = [];
  const clear = (p) => keepOut.every((k) => Math.hypot(p.x - k.x, p.z - k.z) >= PL66_TUNING.blastRadiusWu)
    && placed.every((q) => Math.hypot(p.x - q.x, p.z - q.z) >= PL66_TUNING.barrelRadius * 4);
  for (const spot of spots) {
    const from = Math.atan2(spot.z, spot.x);
    let at = spot;
    for (let turn = 0; turn < 8 && !clear(at); turn++) {
      const ang = from + turn * (Math.PI / 4);
      at = { x: Math.cos(ang) * PL66_TUNING.ringRadiusWu, z: Math.sin(ang) * PL66_TUNING.ringRadiusWu };
    }
    placed.push(at);
  }
  return placed;
}

export const pl66RedBarrels = {
  modes: ['swarm'],
  name: 'plants66',

  init(ctx) {
    lifecycle.beginEncounter(this, ctx, { nullableBus: true });
    this._armedWave = -1;
    this._pendingChains = []; // { at, barrelId }
    this._barrels = []; // the bodies the latest round set out
    if (!this.bus || typeof this.bus.on !== 'function') return;
    const on = lifecycle.listen(this);
    on('physics:impact', (p) => this._onImpact(p));
    on('run:ended', () => { this._armedWave = -1; this._pendingChains.length = 0; });
  },

  update(dt, state) {
    if (!state || !state.run) return;
    const now = Number.isFinite(state.simTime) ? state.simTime : 0;
    // Arm each fresh active round.
    if (state.run.phase === 'active' && state.run.wave !== this._armedWave
      && typeof this.helpers?.spawnEntity === 'function') {
      this._armedWave = state.run.wave;
      this._retireBarrels(state);
      const center = swarmArenaCenter(state);
      // Clear of the pocket the run starts in and of wherever the pilot is as the round opens.
      const start = activeFoundryHall(state)?.start || activeSwarmSpaceLevel(state)?.start || center;
      const pilot = state.entities?.get?.(state.playerId)?.pos;
      const keepOut = [start, pilot].filter((p) => p && Number.isFinite(p.x) && Number.isFinite(p.z))
        .map((p) => ({ x: p.x - center.x, z: p.z - center.z }));
      const spots = clearBarrelSpots(
        barrelSpots(state.meta && state.meta.seed, state.run.arenaId, state.run.wave), keepOut);
      for (const spot of spots) {
        const barrel = this.helpers.spawnEntity({
          type: 'prop', mass: PL66_TUNING.barrelMass, radius: PL66_TUNING.barrelRadius,
          pos: { x: center.x + spot.x, z: center.z + spot.z }, vel: { x: 0, z: 0 },
          data: { volatileBarrel: true, name: 'Volatile Barrel' },
        });
        if (barrel) this._barrels.push(barrel);
      }
    }
    // Chain-detonation timer.
    while (this._pendingChains.length && this._pendingChains[0].at <= now) {
      const { barrelId } = this._pendingChains.shift();
      this._detonate(state, barrelId, 'chain');
    }
  },

  destroy() {
    lifecycle.unsubscribe(this);
    this._pendingChains = [];
    this._barrels = [];
    this.state = null;
    this.bus = null;
  },

  // Last round's barrels come out before this round's go down. Entity ids are recycled, so only
  // the very bodies this plant set out are taken away.
  _retireBarrels(state) {
    for (const barrel of this._barrels) {
      if (state.entities?.get?.(barrel.id) !== barrel || barrel.alive === false) continue;
      if (typeof this.helpers?.removeEntity === 'function') this.helpers.removeEntity(barrel.id);
      else barrel.alive = false;
    }
    this._barrels = [];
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
      // The frame receiving this event can already have retired the actor.
      // Preserve its last published height, heading and size for the burn.
      const pos = { x: barrel.pos.x, z: barrel.pos.z };
      if (Number.isFinite(barrel.pos.y)) pos.y = barrel.pos.y;
      this.bus.emit(PL66_DETONATED_EVENT, { barrelId, cause, pos, rot: barrel.rot, radius: barrel.radius, t: now });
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
};
