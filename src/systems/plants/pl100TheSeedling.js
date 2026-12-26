// PL-100 The seedling — a small pod stencilled 100, drifting at the edge of the Charon
// garden. Tow it home to your yard and something grows on your rock. It is harmless,
// and it is yours. (Pairs with PL-149 Which way it leans.)

import { laneEncounter, actor } from '../plantLane.js';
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

const T = PL100_TUNING;

export const pl100TheSeedling = laneEncounter({
  name: 'plants100', site: T,
  receipt: false,
  actors() {
    return {
      pod: {
        type: 'pod', mass: 26, radius: 7, collides: true,
        pos: { x: T.anchor.x, z: T.anchor.z }, vel: { x: 0, z: 0 },
        data: { pl100Seedling: true, tetherable: true, nonHostile: true, scanLabel: '100' },
      },
    };
  },
  step(scene, state, player, dt, now) {
    const sectorId = state.world?.currentSectorId;
    if (scene.planted) return;
    const pod = actor(state, scene.pod);
    // Ids are recycled: only the stencilled pod itself may take root and be retired.
    if (!pod || pod.alive === false || !pod.pos || pod.data?.pl100Seedling !== true) return;

    // The gate handoff: hauled across a sector line while close aboard.
    if (sectorId && sectorId !== T.homeSector) {
      const dist = Math.hypot(pod.pos.x - player.pos.x, pod.pos.z - player.pos.z);
      if (dist <= T.handoffRangeWu) scene.crossed = true;
    }
    if (!scene.crossed) return;

    // Home: within reach of a claimed yard body (owned by claims.js in state.claims.bodies).
    if (!nearPlayerClaim(state, pod.pos, T.yardRangeWu, sectorId)) return;

    scene.planted = true;
    pod.alive = false;
    const world = (state.world = state.world && typeof state.world === 'object' ? state.world : {});
    world.pl100SeedlingPlanted = true;
    if (this.bus) {
      this.bus.emit('entity:retired', { id: pod.id, cause: 'plants:pl100:planted', t: now });
      this.bus.emit(PL100_PLANTED_EVENT, { sector: sectorId, t: now });
      this.bus.emit('toast', { text: 'Seedling 100 takes root on your rock. Harmless, and yours.', kind: 'good', ttl: 4.5 });
    }
  },
});
