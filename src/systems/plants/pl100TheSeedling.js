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

function nearPlayerClaim(state, pos, rangeWu, sectorId) {
  const bodies = state.claims && state.claims.bodies;
  if (!Array.isArray(bodies)) return false;
  for (const body of bodies) {
    // A claim's coordinates mean nothing outside the sector it was made in.
    if (!body || (body.sectorId && body.sectorId !== sectorId)) continue;
    const x = Number(body.x ?? (body.pos && body.pos.x));
    const z = Number(body.z ?? (body.pos && body.pos.z));
    if (!Number.isFinite(x) || !Number.isFinite(z)) continue;
    if (Math.hypot(pos.x - x, pos.z - z) <= rangeWu) return true;
  }
  return false;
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
    // Ids are recycled: only the stencilled pod itself may take root and be retired.
    if (!pod || pod.alive === false || !pod.pos || pod.data?.pl100Seedling !== true) return;

    // The gate handoff: hauled across a sector line while close aboard.
    if (sectorId && sectorId !== T.homeSector) {
      const dist = Math.hypot(pod.pos.x - player.pos.x, pod.pos.z - player.pos.z);
      if (dist <= T.handoffRangeWu) this._crossed = true;
    }
    if (!this._crossed) return;

    // Home: within reach of a claimed yard body (owned by claims.js in state.claims.bodies).
    if (!nearPlayerClaim(state, pod.pos, T.yardRangeWu, sectorId)) return;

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
