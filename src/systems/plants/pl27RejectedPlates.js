// PL-27 The rejected plates — a pile of tetherable rejects on the Vesta apron. Feed one to the
// furnace and the next pour runs bigger. Physical, countable, honest.

import { laneEncounter, actor } from '../plantLane.js';
import { sectorLocalToGlobalForSector } from '../../data/sectorCoordinates.js';

export const PL27_MELTED_EVENT = 'plants:pl27:plateMelted';

export const PL27_TUNING = Object.freeze({
  plId: 'pl27',
  pilePos: Object.freeze(sectorLocalToGlobalForSector({ x: 540, z: 620 }, 'sector_vesta_forge')),
  furnacePos: Object.freeze(sectorLocalToGlobalForSector({ x: 760, z: 620 }, 'sector_vesta_forge')),
  furnaceRadiusWu: 110,
  activationRadiusWu: 620,
  plateCount: 3,
});

const PL27_SECTOR = 'sector_vesta_forge';

const T = PL27_TUNING;

export const pl27RejectedPlates = laneEncounter({
  name: 'plants27', site: { sectorId: PL27_SECTOR, anchor: T.pilePos, activationRadiusWu: T.activationRadiusWu },
  receipt: false,
  actors() {
    return {
      plates: Array.from({ length: T.plateCount }, (_, i) => ({
        type: 'debris', mass: 40, radius: 9, collides: true,
        pos: { x: T.pilePos.x + (i % 2) * 20, z: T.pilePos.z + i * 16 },
        vel: { x: 0, z: 0 },
        data: { pl27Plate: true, scanLabel: 'REJECTED PLATE', tetherable: true, nonHostile: true },
      })),
    };
  },
  step(scene, state, player, dt, now) {
    // Any plate into the furnace mouth: flare, bonus, gone.
    for (const ref of [...scene.plates]) {
      const plate = actor(state, ref);
      // The stamp too: a body id can come round again after a sector jump.
      if (!plate || plate.alive === false || !plate.pos || !plate.data?.pl27Plate) continue;
      if (Math.hypot(plate.pos.x - T.furnacePos.x, plate.pos.z - T.furnacePos.z) <= T.furnaceRadiusWu) {
        plate.alive = false;
        scene.plates.splice(scene.plates.indexOf(ref), 1);
        const world = (state.world = state.world && typeof state.world === 'object' ? state.world : {});
        world.pl27NextPourBonus = (Number(world.pl27NextPourBonus) || 0) + 1;
        if (this.bus) {
          this.bus.emit('entity:retired', { id: plate.id, cause: 'plants:pl27:melted', t: now });
          this.bus.emit(PL27_MELTED_EVENT, { plateId: plate.id, pourBonus: world.pl27NextPourBonus, t: now });
          this.bus.emit('presentation:vfxCue', {
            id: 'plants.pl27.furnaceFlare',
            lane: 'plants',
            pos: { x: T.furnacePos.x, z: T.furnacePos.z },
            particles: 16,
            lights: 1,
            magnitude: 1.5,
          });
          this.bus.emit('toast', { text: 'Plate hits the furnace — the next pour runs bigger.', kind: 'good', ttl: 3.4 });
        }
      }
    }
  },
});
