// PL-36 The escape pod — a pilot drifts toward a hazard holding something valuable. Tow the pod
// clear, take the thing, or do both. Do nothing and the hazard keeps them.

import { laneEncounter, laneSite, actor, movingActor, playerAttached } from '../plantLane.js';
import { keep, kept } from '../plantSupport.js';
import { sectorLocalToGlobalForSector } from '../../data/sectorCoordinates.js';
import { cruise } from '../plantMotion.js';

export const PL36_RESCUED_EVENT = 'plants:pl36:rescued';
export const PL36_TAKEN_EVENT = 'plants:pl36:thingTaken';
export const PL36_LOST_EVENT = 'plants:pl36:lost';

export const PL36_TUNING = Object.freeze({
  plId: 'pl36',
  ...laneSite('sector_vesta_forge', -1160, -720, 640),
  hazardPos: Object.freeze(sectorLocalToGlobalForSector({ x: -860, z: -720 }, 'sector_vesta_forge')),
  hazardRadiusWu: 70,
  driftSpeedWuS: 18,
  rescueDistanceWu: 240,
  takeRangeWu: 60,
  rescueRewardCr: 900,
  thingRewardCr: 650,
});

const T = PL36_TUNING;
const DRIFT = (() => {
  const dx = T.hazardPos.x - T.anchor.x;
  const dz = T.hazardPos.z - T.anchor.z;
  const d = Math.hypot(dx, dz) || 1;
  return Object.freeze({ x: (dx / d) * T.driftSpeedWuS, z: (dz / d) * T.driftSpeedWuS });
})();
export const pl36EscapePod = laneEncounter({
  name: 'plants36', site: T,
  actors() {
    return {
      pod: {
        type: 'ship', team: 0, mass: 30, radius: 8, pos: { ...T.anchor }, vel: { ...DRIFT },
        data: { pl36Pod: true, tetherable: true, nonHostile: true, scanLabel: 'ESCAPE POD' },
      },
      thing: kept(this, 'plantsPl36Case') ? null : {
        type: 'debris', mass: 10, radius: 4, collides: true,
        pos: { x: T.anchor.x - 22, z: T.anchor.z + 14 }, vel: { ...DRIFT },
        data: { pl36Thing: true, tetherable: true, nonHostile: true, scanLabel: 'SEALED CASE' },
      },
    };
  },

  step(scene, state, player, dt, now) {
    if (scene.resolved) return;

    const pod = movingActor(state, scene.pod);
    if (!pod) return;
    const distHazard = Math.hypot(pod.pos.x - T.hazardPos.x, pod.pos.z - T.hazardPos.z);

    // Take the thing.
    const thing = actor(state, scene.thing);
    if (thing?.data && thing.alive !== false && thing.pos && !thing.data.taken
      && Math.hypot(player.pos.x - thing.pos.x, player.pos.z - thing.pos.z) <= T.takeRangeWu) {
      thing.data.taken = keep(this, 'plantsPl36Case');
      thing.alive = false;
      if (this.bus) {
        this.bus.emit('entity:retired', { id: thing.id, cause: 'plants:pl36:taken', t: now });
        this.bus.emit(PL36_TAKEN_EVENT, { thingId: thing.id, t: now });
        this.bus.emit('economy:grantCredits', { amount: T.thingRewardCr, reason: 'pl36_sealed_case', label: 'SEALED CASE' });
      }
    }

    // Drifting past the hazard does not count as a rescue. A latch does.
    const latched = playerAttached(state, pod);
    if (latched) scene.playerTouched = true;
    // It carries on toward the hazard until the pilot has a line on it.
    if (!scene.playerTouched) cruise(pod, DRIFT.x, DRIFT.z);
    if (!pod.data.rescued && scene.playerTouched && distHazard >= T.rescueDistanceWu) {
      pod.data.rescued = true;
      scene.resolved = keep(this);
      if (this.bus) {
        this.bus.emit(PL36_RESCUED_EVENT, { podId: pod.id, t: now });
        this.bus.emit('economy:grantCredits', { amount: T.rescueRewardCr, reason: 'pl36_pod_rescue', label: 'POD RESCUE' });
        this.bus.emit('toast', { text: 'Pod clear — pilot flashes thanks.', kind: 'good', ttl: 3.4 });
      }
      return;
    }

    // Into the hazard untouched: lost.
    if (distHazard <= T.hazardRadiusWu) {
      scene.resolved = true;
      pod.alive = false;
      if (this.bus) {
        this.bus.emit('entity:retired', { id: pod.id, cause: 'plants:pl36:lost', t: now });
        this.bus.emit(PL36_LOST_EVENT, { podId: pod.id, t: now });
      }
    }
  },
});
