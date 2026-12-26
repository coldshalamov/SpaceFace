// PL-89 Hitchhiker — a pod at the Tethys gate with one lamp held out. Tow it across
// to another town and it pays the only way it can: a rumour, pencilled on your Chart.

import { laneEncounter, actor } from '../plantLane.js';
import { sectorLocalToGlobalForSector } from '../../data/sectorCoordinates.js';

export const PL89_RUMOUR_EVENT = 'plants:pl89:rumourMarked';

export const PL89_TUNING = Object.freeze({
  plId: 'pl89',
  anchor: Object.freeze(sectorLocalToGlobalForSector({ x: -1160, z: -640 }, 'sector_tethys_junction')),
  homeSector: 'sector_tethys_junction',
  activationRadiusWu: 560,
  handoffRangeWu: 400,
  maxPencilMarks: 12,
});

const T = PL89_TUNING;

export const pl89Hitchhiker = laneEncounter({
  name: 'plants89', site: T,
  receipt: false,
  actors() {
    return {
      pod: {
        type: 'pod', mass: 34, radius: 8, collides: true,
        pos: { x: T.anchor.x, z: T.anchor.z }, vel: { x: 0, z: 0 },
        data: { pl89Hitchhiker: true, tetherable: true, nonHostile: true, scanLabel: 'HITCHHIKER POD', lampHeldOut: true },
      },
    };
  },
  step(scene, state, player, dt, now) {
    const sectorId = state.world?.currentSectorId;
    if (scene.paidOut) return;
    const pod = actor(state, scene.pod);
    if (!pod || pod.alive === false || !pod.pos) return;
    // The gate handoff: crossed out of Tethys, still close aboard.
    if (sectorId && sectorId !== T.homeSector) {
      const dist = Math.hypot(pod.pos.x - player.pos.x, pod.pos.z - player.pos.z);
      if (dist <= T.handoffRangeWu) {
        scene.paidOut = true;
        const world = (state.world = state.world && typeof state.world === 'object' ? state.world : {});
        const marks = (world.chartPencilMarks = Array.isArray(world.chartPencilMarks) ? world.chartPencilMarks : []);
        if (marks.length < T.maxPencilMarks) {
          marks.push({ kind: 'rumour', sector: sectorId, t: now });
        }
        pod.data.lampHeldOut = false;
        pod.data.rumourPaid = true;
        if (this.bus) {
          this.bus.emit(PL89_RUMOUR_EVENT, { sector: sectorId, t: now });
          this.bus.emit('toast', { text: 'Hitchhiker pays with a rumour — a pencil mark appears on your Chart.', kind: 'good', ttl: 4.2 });
        }
      }
    }
  },
});
