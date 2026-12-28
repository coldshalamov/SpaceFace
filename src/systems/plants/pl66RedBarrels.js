// PL-66 Red barrels — three volatile barrels sit out each round (the last round's are cleared
// first). Shoot one, or hit it hard enough, and it goes up: the Bomb's own blast (impulseCharges.blastAt),
// in the name of whoever set it off, so it hurts, topples, breaks steel and chains into its sisters.
// Invariants: deterministic (state.simTime / hash32); spawn through helpers.spawnEntity.

import * as lifecycle from '../plantLifecycle.js';
import { hash32 } from '../../core/rng.js';
import { Masks } from '../../core/entity.js';
import { RED_BARREL } from '../../data/redBarrel.js';
import { foundryHallFieldSpot } from '../../data/foundryHall.js';
import { swarmPlacementIsClear } from '../swarmSafety.js';
import { activeFoundryHall, swarmArenaCenter } from '../foundryHallRuntime.js';
import { activeSwarmSpaceLevel } from '../swarmSpaceLevelRuntime.js';

export const PL66_DETONATED_EVENT = 'plants:pl66:barrelDetonated';

export const PL66_TUNING = Object.freeze({
  plId: 'pl66',
  barrelsPerRound: 3,
  barrelMass: RED_BARREL.mass,
  barrelRadius: RED_BARREL.radius,
  detonateImpactWuS: 18,
  detonateDamage: 14,  // this much hurt sets it off
  chainRadiusWu: 140,
  blastRadiusWu: 170,
  fullDamageRadiusWu: 70,
  blastImpulse: 2600,
  blastDamage: 100,
  ownDamageCap: 25,    // what your own barrel can take off you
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
export function clearBarrelSpots(spots, keepOut, floorClear = null) {
  const placed = [];
  const clear = (p) => keepOut.every((k) => Math.hypot(p.x - k.x, p.z - k.z) >= PL66_TUNING.blastRadiusWu)
    && placed.every((q) => Math.hypot(p.x - q.x, p.z - q.z) >= PL66_TUNING.barrelRadius * 4)
    && (!floorClear || floorClear(p));
  for (const spot of spots) {
    const from = Math.atan2(spot.z, spot.x);
    if (clear(spot)) { placed.push(spot); continue; }
    // Try the usual eight spokes first, then their midpoints and an
    // inner ring. Never install a live explosive on a rejected last try.
    for (let turn = 0; turn < 32; turn++) {
      const ang = from + (turn % 8 + (turn & 8 ? 0.5 : 0)) * Math.PI / 4;
      const radius = turn < 16 ? PL66_TUNING.ringRadiusWu : 220;
      const at = { x: Math.cos(ang) * radius, z: Math.sin(ang) * radius };
      if (clear(at)) { placed.push(at); break; }
    }
  }
  return placed;
}

function barrelFloorClear(state, center, hall, point) {
  const x = center.x + point.x, z = center.z + point.z;
  const r = PL66_TUNING.barrelRadius;
  if (hall) {
    if (!foundryHallFieldSpot(hall, x, z, r)) return false;
    // Preserve the whole blast door, including its outer two berths. A
    // collision here can wipe the launch group before the door even opens.
    const door = hall.gateDoor;
    const dx = x - door.pos.x, dz = z - door.pos.z;
    const across = Math.abs(dx * door.along.x + dz * door.along.z);
    const depth = dx * door.normal.x + dz * door.normal.z;
    if (Math.hypot(depth, Math.max(0, across - door.halfWidth)) < PL66_TUNING.blastRadiusWu) return false;
  }
  return swarmPlacementIsClear(state, { x, z }, r, { skipHallPieces: !!hall, useSpaceLevelBoxes: true });
}

export const pl66RedBarrels = {
  modes: ['swarm'],
  name: 'plants66',

  init(ctx) {
    lifecycle.beginEncounter(this, ctx, { nullableBus: true });
    this._armedWave = -1;
    this._pendingChains = []; // { at, barrelId, ownerId }
    this._barrels = []; // the bodies the latest round set out
    this._charges = ctx.registry?.get?.('impulseCharges') || null;
    if (!this.bus || typeof this.bus.on !== 'function') return;
    const on = lifecycle.listen(this);
    on('physics:impact', (p) => this._onImpact(p));
    on('combat:damage', (p) => this._onDamage(p));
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
      const hall = activeFoundryHall(state);
      const start = hall?.start || activeSwarmSpaceLevel(state)?.start || center;
      const pilot = state.entities?.get?.(state.playerId)?.pos;
      const keepOut = [start, pilot].filter((p) => p && Number.isFinite(p.x) && Number.isFinite(p.z))
        .map((p) => ({ x: p.x - center.x, z: p.z - center.z }));
      const spots = clearBarrelSpots(
        barrelSpots(state.meta && state.meta.seed, state.run.arenaId, state.run.wave), keepOut,
        p => barrelFloorClear(state, center, hall, p));
      for (const spot of spots) {
        const barrel = this.helpers.spawnEntity({
          type: 'prop', mass: PL66_TUNING.barrelMass, radius: PL66_TUNING.barrelRadius,
          pos: { x: center.x + spot.x, z: center.z + spot.z }, vel: { x: 0, z: 0 },
          hull: RED_BARREL.hull, hullMax: RED_BARREL.hull, collisionMask: Masks.PROJECTILE,
          data: { volatileBarrel: true, name: 'Volatile Barrel' },
        });
        if (barrel) this._barrels.push(barrel);
      }
    }
    // Chain-detonation timer.
    while (this._pendingChains.length && this._pendingChains[0].at <= now) {
      const { barrelId, ownerId } = this._pendingChains.shift();
      this._detonate(state, barrelId, 'chain', ownerId);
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

  _detonate(state, barrelId, cause, ownerId = null) {
    const barrel = state.entities && state.entities.get(barrelId);
    // Entity ids are recycled, so a queued chain fires only while the id still names a barrel.
    if (!barrel || barrel.alive === false || !barrel.pos || barrel.data?.volatileBarrel !== true) return false;
    const now =Number.isFinite(state.simTime) ? state.simTime : 0;
    barrel.alive = false;
    const list = Array.isArray(state.entityList) ? state.entityList : [];
    // Sisters in chain range cook off a beat later.
    for (const e of list) {
      if (!e || e.alive === false || e.id === barrelId || !e.pos) continue;
      if (!(e.data && e.data.volatileBarrel === true)) continue;
      if (Math.hypot(e.pos.x - barrel.pos.x, e.pos.z - barrel.pos.z) > PL66_TUNING.chainRadiusWu) continue;
      if (!this._pendingChains.some((c) => c.barrelId === e.id)) {
        this._pendingChains.push({ at: now + PL66_TUNING.chainDelayS, barrelId: e.id, ownerId });
      }
    }
    this._charges?.blastAt(state, {
      pos: { x: barrel.pos.x, z: barrel.pos.z }, ownerId, originId: barrelId, weaponId: 'red_barrel',
      radius: PL66_TUNING.blastRadiusWu, fullRadius: PL66_TUNING.fullDamageRadiusWu,
      impulse: PL66_TUNING.blastImpulse, damage: PL66_TUNING.blastDamage, ownDamageCap: PL66_TUNING.ownDamageCap,
    });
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
    // Your barrel if you threw it, or if you or something you threw ran into it.
    const now = Number(s.simTime) || 0;
    const yours = [aId, bId].some((id) => id === s.playerId
      || (Number(s.entities.get(id)?.data?.thrownByPlayerUntil) || 0) > now);
    this._detonate(s, barrel.id, 'impact', yours ? s.playerId : null);
  },

  _onDamage(p) {
    const s = this.state, barrel = s && this._barrelAt(s, p?.targetId, null);
    if (!barrel || RED_BARREL.hull - barrel.hull < PL66_TUNING.detonateDamage) return;
    const now = Number(s.simTime) || 0;
    // A blast sets it off a beat later, as it does its sisters.
    if (this._pendingChains.some((c) => c.barrelId === barrel.id)) return;
    this._pendingChains.push({ at: now + (p.origin?.kind === 'impulse_charge' ? PL66_TUNING.chainDelayS : 0),
      barrelId: barrel.id, ownerId: p.attackerId ?? null });
  },
};
