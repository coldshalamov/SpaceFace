// PL-98 Mirror rock — a polished rock at Haumea. Fly close and your reflection is
// painted differently. Now yours can be too.

import { laneEncounter } from '../plantLane.js';
import { sectorLocalToGlobalForSector } from '../../data/sectorCoordinates.js';

export const PL98_UNLOCK_EVENT = 'plants:pl98:paintUnlocked';

export const PL98_TUNING = Object.freeze({
  plId: 'pl98',
  anchor: Object.freeze(sectorLocalToGlobalForSector({ x: -720, z: 660 }, 'sector_haumea_rift')),
  sector: 'sector_haumea_rift',
  activationRadiusWu: 560,
  reflectRangeWu: 140,
  paintId: 'haumea_mirror',
});

const T = PL98_TUNING;

export const pl98MirrorRock = laneEncounter({
  name: 'plants98', site: T,
  receipt: false,
  actors() {
    return {
      rock: {
        type: 'rock', mass: 400, radius: 26, collides: true,
        pos: { x: T.anchor.x, z: T.anchor.z }, vel: { x: 0, z: 0 },
        data: { pl98MirrorRock: true, nonHostile: true, scanLabel: 'MIRROR ROCK', polished: true },
      },
    };
  },
  step(scene, state, player, dt, now) {
    if (scene.unlocked) return;
    if (Math.hypot(player.pos.x - T.anchor.x, player.pos.z - T.anchor.z) > T.reflectRangeWu) return;
    scene.unlocked = true;
    const playerRec = (state.player = state.player && typeof state.player === 'object' ? state.player : {});
    const paints = (playerRec.unlockedPaints = Array.isArray(playerRec.unlockedPaints) ? playerRec.unlockedPaints : []);
    if (!paints.includes(T.paintId)) paints.push(T.paintId);
    const world = (state.world = state.world && typeof state.world === 'object' ? state.world : {});
    world.pl98MirrorSeen = true;
    if (this.bus) {
      this.bus.emit(PL98_UNLOCK_EVENT, { paint: T.paintId, t: now });
      this.bus.emit('toast', { text: 'Your reflection in the Haumea rock wears different paint — unlocked.', kind: 'good', ttl: 4.5 });
    }
  },
});
