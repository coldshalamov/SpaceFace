// PL-11 The Fridge (+ PL-57 + PL-94) — one indestructible household fridge drifts the belt.
// Tow it across a jump and the Static files an update; feed it to Vesta's furnace and for a
// minute everything it hits flies twice as far.
// Invariants: deterministic (state.simTime / hash32); spawn through helpers.spawnEntity;
// impulses through queuePhysicsImpulse; never writes credits/heat.

import { hash32 } from '../../core/rng.js';
import { queuePhysicsImpulse } from '../../core/physicsAuthority.js';
import { sectorLocalToGlobalForSector } from '../../data/sectorCoordinates.js';

export const PL57_FRIDGE_MOVED_EVENT = 'plants:pl57:fridgeMoved';
export const PL94_HOT_FRIDGE_EVENT = 'plants:pl94:hotFridge';

export const PL11_TUNING = Object.freeze({
  plId: 'pl11',
  homeSectorId: 'sector_ceres_belt',
  // The catalog id (SECTOR_BY_ID): the furnace contact check reads the live sector against it.
  furnaceSectorId: 'sector_vesta_forge',
  fridgeMass: 14,
  fridgeRadius: 10,
  throwKick: 1.4,
  hotDurationS: 60,
  hotKnockbackMult: 2,
  spawnDistanceWu: 400,
});

export function fridgeSpawnPos(seed, sectorId) {
  const h = hash32(seed || 0, sectorId || '', 'pl11-fridge') >>> 0;
  const ang = (h % 628) / 100;
  // The ring is authored around the sector's own centre; live positions are galactic-global.
  return sectorLocalToGlobalForSector({
    x: Math.cos(ang) * PL11_TUNING.spawnDistanceWu,
    z: Math.sin(ang) * PL11_TUNING.spawnDistanceWu,
  }, sectorId);
}

// Entity ids are recycled, so a remembered id counts only while it still names the fridge.
const isFridge = (e) => !!(e && e.alive !== false && e.data && e.data.isTheFridge === true);

export const pl11TheFridge = {
  modes: ['flight'],
  name: 'plants11',

  init(ctx) {
    this.destroy();
    this.state = ctx.state;
    this.bus = ctx.bus || null;
    this.helpers = ctx.helpers || {};
    this._unsubs = [];
    this._fridgeId = null;
    this._hotUntil = 0;
    if (!this.bus || typeof this.bus.on !== 'function') return;
    const on = (event, fn) => {
      const off = this.bus.on(event, fn);
      if (typeof off === 'function') this._unsubs.push(off);
    };
    on('sector:enter', (p) => this._onSectorEnter(p));
    on('physics:impact', (p) => this._onImpact(p));
  },

  update(dt, state) {
    if (!state || state.mode !== 'flight') return;
    if (!state.plantsFridge) state.plantsFridge = { sectorId: PL11_TUNING.homeSectorId };
    const sectorId = state.plantsFridge.sectorId || PL11_TUNING.homeSectorId;
    if ((state.world && state.world.currentSectorId) !== sectorId) return;
    let fridge = this._fridge(state);
    if (!fridge) {
      const list = Array.isArray(state.entityList) ? state.entityList : [];
      for (const e of list) {
        if (isFridge(e)) { fridge = e; break; }
      }
    }
    if (!fridge && typeof this.helpers?.spawnEntity === 'function') {
      const pos = fridgeSpawnPos(state.meta && state.meta.seed, sectorId);
      fridge = this.helpers.spawnEntity({
        type: 'prop', mass: PL11_TUNING.fridgeMass, radius: PL11_TUNING.fridgeRadius,
        immortal: true, pos, vel: { x: 0, z: 0 },
        data: { isTheFridge: true, name: 'Household Fridge', throwKick: PL11_TUNING.throwKick },
      });
    }
    this._fridgeId = fridge ? fridge.id : null;
  },

  destroy() {
    for (const off of this._unsubs || []) if (typeof off === 'function') off();
    this._unsubs = [];
    this.state = null;
    this.bus = null;
    this._fridgeId = null;
  },

  _fridge(s) {
    if (this._fridgeId != null && s.entities) {
      const f = s.entities.get(this._fridgeId);
      if (isFridge(f)) return f;
    }
    return null;
  },

  _onSectorEnter(p) {
    const s = this.state;
    if (!s || !this.bus || !s.plantsFridge) return;
    if (s.mode && s.mode !== 'flight') return;
    // The fridge moves with the player only when the player is actually towing it.
    const tether = s.player && s.player.tether;
    const fridge = this._fridge(s);
    if (!fridge || !tether || tether.active !== true || tether.targetId !== fridge.id) return;
    const sectorId = (p && (p.sectorId || (p.sector && p.sector.id))) || (s.world && s.world.currentSectorId) || null;
    if (!sectorId || sectorId === s.plantsFridge.sectorId) return;
    s.plantsFridge.sectorId = sectorId;
    const sectorName = (p && p.sector && p.sector.name) || sectorId;
    this.bus.emit(PL57_FRIDGE_MOVED_EVENT, { sectorId, sectorName, t: Number.isFinite(s.simTime) ? s.simTime : 0 });
  },

  _onImpact(p) {
    const s = this.state;
    if (!s || !this.bus || !p) return;
    const aId = p.aId != null ? p.aId : p.entityId;
    const bId = p.bId != null ? p.bId : p.otherId;
    if (aId == null || bId == null) return;
    const fridge = this._fridge(s);
    if (!fridge || (aId !== fridge.id && bId !== fridge.id)) return;
    const now = Number.isFinite(s.simTime) ? s.simTime : 0;
    const otherId = aId === fridge.id ? bId : aId;
    // Hot Fridge: while hot, every impact answers with twice the shove.
    if (now < this._hotUntil) {
      const other = s.entities && s.entities.get(otherId);
      if (other && other.pos && fridge.pos) {
        const dx = other.pos.x - fridge.pos.x;
        const dz = other.pos.z - fridge.pos.z;
        const len = Math.hypot(dx, dz) || 1;
        queuePhysicsImpulse(other, {
          x: (dx / len) * 200 * PL11_TUNING.hotKnockbackMult,
          z: (dz / len) * 200 * PL11_TUNING.hotKnockbackMult,
        }, { source: 'plants:pl94:hotFridge' });
      }
      this.bus.emit(PL94_HOT_FRIDGE_EVENT, { otherId, t: now });
      return;
    }
    // Furnace contact in Vesta's sector lights the fridge.
    if ((s.world && s.world.currentSectorId) !== PL11_TUNING.furnaceSectorId) return;
    const other = s.entities && s.entities.get(otherId);
    if (!other || !other.data) return;
    // A furnace is a body marked data.roomKind 'furnace' or named one. No Adventure body is
    // either yet: the only furnace solid is built inside survival runs
    // (survivalArena._spawnRoomSolid), where this scene does not run, so PL-94 waits on a
    // Vesta Forge furnace.
    const furnaceish = other.data.roomKind === 'furnace'
      || /furnace/i.test(String(other.data.name || '') + String(other.data.kind || '') + String(other.type || ''));
    if (!furnaceish) return;
    this._hotUntil = now + PL11_TUNING.hotDurationS;
    this.bus.emit(PL94_HOT_FRIDGE_EVENT, { lit: true, untilS: this._hotUntil, t: now });
    this.bus.emit('audio:cue', { id: 'warning', position: other.pos || null, gain: 0.8, rate: 0.9 });
  },
};
