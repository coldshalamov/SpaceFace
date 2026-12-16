// PL-100 The seedling — a small pod stencilled 100, drifting at the edge of the Charon
// garden. Tow it home to your yard and something grows on your rock. It is harmless,
// and it is yours. (Pairs with PL-149 Which way it leans.)

import { sectorLocalToGlobalForSector } from '../../data/sectorCoordinates.js';

export const PL100_PLANTED_EVENT = 'plants:pl100:planted';

export const PL100_TUNING = Object.freeze({
  plId: 'pl100',
  anchor: Object.freeze(sectorLocalToGlobalForSector({ x: 960, z: 880 }, 'sector_charon_expanse')),
  homeSector: 'sector_charon_expanse',
  activationRadiusWu: 560,
  handoffRangeWu: 400,
  yardRangeWu: 320,
});

function isPlayerYard(state, e) {
  if (!e || !e.data) return false;
  if (e.data.playerClaim === true || e.data.playerYard === true) return true;
  return e.data.ownerId === state.playerId && (e.data.claim === true || e.data.yard === true);
}

export const pl100TheSeedling = {
  modes: ['flight'],
  name: 'plants100',

  init(ctx) {
    this.destroy();
    this.state = ctx.state;
    this.bus = ctx.bus || null;
    this.helpers = ctx.helpers || {};
    this._spawned = false;
    this._podId = null;
    this._planted = false;
    this._crossed = false;
  },

  update(dt, state) {
    if (!state || state.mode !== 'flight') return;
    if (state.run && state.run.kind === 'survival') return;
    const sectorId = state.world && state.world.currentSectorId;
    const player = state.entities && state.entities.get(state.playerId);
    if (!player || !player.pos) return;
    const now = Number.isFinite(state.simTime) ? state.simTime : 0;
    const T = PL100_TUNING;

    if (!this._spawned) {
      if (sectorId !== T.homeSector) return;
      if (Math.hypot(player.pos.x - T.anchor.x, player.pos.z - T.anchor.z) > T.activationRadiusWu) return;
      if (typeof this.helpers?.spawnEntity !== 'function') return;
      this._spawned = true;
      const pod = this.helpers.spawnEntity({
        type: 'pod', mass: 26, radius: 7, collides: true,
        pos: { x: T.anchor.x, z: T.anchor.z }, vel: { x: 0, z: 0 },
        data: { pl100Seedling: true, tetherable: true, nonHostile: true, scanLabel: '100' },
      });
      if (pod && pod.id != null) this._podId = pod.id;
      return;
    }

    if (this._planted) return;
    const pod = this._podId != null && state.entities.get(this._podId);
    if (!pod || pod.alive === false || !pod.pos) return;

    // The gate handoff: hauled across a sector line while close aboard.
    if (sectorId && sectorId !== T.homeSector) {
      const dist = Math.hypot(pod.pos.x - player.pos.x, pod.pos.z - player.pos.z);
      if (dist <= T.handoffRangeWu) this._crossed = true;
    }
    if (!this._crossed) return;

    // Home: within reach of the yard, however the player keeps it.
    const yardPos = state.world && state.world.playerYardPos;
    let nearYard = false;
    if (yardPos && Number.isFinite(yardPos.x) && Number.isFinite(yardPos.z)) {
      if (Math.hypot(pod.pos.x - yardPos.x, pod.pos.z - yardPos.z) <= T.yardRangeWu) nearYard = true;
    }
    if (!nearYard) {
      const list = state.entityList || [];
      for (const e of list) {
        if (!e || e.alive === false || !e.pos) continue;
        if (!isPlayerYard(state, e)) continue;
        if (Math.hypot(pod.pos.x - e.pos.x, pod.pos.z - e.pos.z) <= T.yardRangeWu) { nearYard = true; break; }
      }
    }
    if (!nearYard) return;

    this._planted = true;
    pod.alive = false;
    const world = (state.world = state.world && typeof state.world === 'object' ? state.world : {});
    world.pl100SeedlingPlanted = true;
    if (this.bus) {
      this.bus.emit('entity:retired', { id: pod.id, cause: 'plants:pl100:planted', t: now });
      this.bus.emit(PL100_PLANTED_EVENT, { sector: sectorId, t: now });
      this.bus.emit('toast', { text: 'Seedling 100 takes root on your rock. Harmless, and yours.', kind: 'good', ttl: 4.5 });
    }
  },

  destroy() {
    this.state = null;
    this.bus = null;
    this._spawned = false;
    this._podId = null;
    this._planted = false;
    this._crossed = false;
  },
};
