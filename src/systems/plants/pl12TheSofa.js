// PL-12 The Sofa — at Pallas, a bolted sofa and a standing lamp. Park close and slow for ten
// continuous seconds and the lights dim for a quiet moment.
// Invariants: deterministic (state.simTime / hash32); spawn through helpers.spawnEntity;
// session state on `this` only.

import { hash32 } from '../../core/rng.js';
import { sectorLocalToGlobalForSector } from '../../data/sectorCoordinates.js';

export const PL12_QUIET_EVENT = 'plants:pl12:quietMoment';

export const PL12_TUNING = Object.freeze({
  plId: 'pl12',
  // The catalog id (SECTOR_BY_ID). A short name never matches the live sector, and the scene
  // then returns early on every frame and never spawns.
  sectorId: 'sector_pallas_drift',
  parkRangeWu: 120,
  parkSpeedWuS: 8,
  quietSecondsS: 10,
  cooldownS: 120,
});

export function sofaSpawnPos(seed) {
  const h = hash32(seed || 0, PL12_TUNING.sectorId, 'pl12-sofa') >>> 0;
  const ang = (h % 628) / 100;
  // Authored around the sector's own centre; live positions are galactic-global.
  return sectorLocalToGlobalForSector({ x: Math.cos(ang) * 500, z: Math.sin(ang) * 500 }, PL12_TUNING.sectorId);
}

// Entity ids are recycled, so a remembered id counts only while it still names the sofa.
const isSofa = (e) => !!(e && e.alive !== false && e.data && e.data.isTheSofa === true);

export const pl12TheSofa = {
  modes: ['flight'],
  name: 'plants12',

  init(ctx) {
    this.destroy();
    this.state = ctx.state;
    this.bus = ctx.bus || null;
    this.helpers = ctx.helpers || {};
    this._unsubs = [];
    this._sofaId = null;
    this._parkedSince = null;
    this._lastQuietAt = -Infinity;
  },

  update(dt, state) {
    if (!state || state.mode !== 'flight') return;
    if ((state.world && state.world.currentSectorId) !== PL12_TUNING.sectorId) {
      this._parkedSince = null;
      return;
    }
    let sofa = this._sofaId != null && state.entities ? state.entities.get(this._sofaId) : null;
    if (!isSofa(sofa)) {
      sofa = null;
      const list = Array.isArray(state.entityList) ? state.entityList : [];
      for (const e of list) {
        if (isSofa(e)) { sofa = e; break; }
      }
    }
    if (!sofa && typeof this.helpers?.spawnEntity === 'function') {
      const pos = sofaSpawnPos(state.meta && state.meta.seed);
      sofa = this.helpers.spawnEntity({
        type: 'prop', collides: false, mass: 0, radius: 14, pos, vel: { x: 0, z: 0 },
        data: { isTheSofa: true, name: 'Bolted Sofa', landmark: true },
      });
      if (sofa) {
        this.helpers.spawnEntity({
          type: 'prop', collides: false, mass: 0, radius: 4,
          pos: { x: pos.x + 18, z: pos.z + 6 }, vel: { x: 0, z: 0 },
          data: { isTheSofaLamp: true, name: 'Standing Lamp', landmark: true },
        });
      }
    }
    if (!sofa || !sofa.pos) return;
    this._sofaId = sofa.id;
    const player = state.entities && state.entities.get(state.playerId);
    if (!player || !player.pos) { this._parkedSince = null; return; }
    const now = Number.isFinite(state.simTime) ? state.simTime : 0;
    const dist = Math.hypot(player.pos.x - sofa.pos.x, player.pos.z - sofa.pos.z);
    const speed = Math.hypot(player.vel?.x || 0, player.vel?.z || 0);
    if (dist <= PL12_TUNING.parkRangeWu && speed < PL12_TUNING.parkSpeedWuS) {
      if (this._parkedSince == null) this._parkedSince = now;
      if (now - this._parkedSince >= PL12_TUNING.quietSecondsS
        && now - this._lastQuietAt >= PL12_TUNING.cooldownS) {
        this._lastQuietAt = now;
        this._parkedSince = null;
        if (this.bus) {
          this.bus.emit(PL12_QUIET_EVENT, { sofaId: sofa.id, t: now });
          this.bus.emit('audio:cue', { id: 'confirm', position: sofa.pos, gain: 0.4, rate: 0.7 });
        }
      }
    } else {
      this._parkedSince = null;
    }
  },

  destroy() {
    for (const off of this._unsubs || []) if (typeof off === 'function') off();
    this._unsubs = [];
    this.state = null;
    this.bus = null;
    this._sofaId = null;
    this._parkedSince = null;
  },
};
