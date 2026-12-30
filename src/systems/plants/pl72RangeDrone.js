// PL-72 The loose range drone — the flag goes red in Dione and one drone slips its rail.
// Catch it and put it back. Sorrel has one word.

import { laneEncounter, laneSite, movingActor, playerAttached, markPlayerImpact } from '../plantLane.js';
import { keep } from '../plantSupport.js';
import { coast, cruise } from '../plantMotion.js';

export const PL72_RETURNED_EVENT = 'plants:pl72:returned';

export const PL72_TUNING = Object.freeze({
  plId: 'pl72',
  ...laneSite('sector_dione_lane', -780, 720, 600),
  driftVel: { x: 14, z: 9 },
  railRangeWu: 85,
  rewardCr: 400,
});

const T = PL72_TUNING;
export const pl72RangeDrone = laneEncounter({
  name: 'plants72', site: T,
  bind: markPlayerImpact('drone'),
  actors() {
    return {
      drone: {
        type: 'debris', mass: 18, radius: 6, collides: true,
        pos: { x: T.anchor.x + 40, z: T.anchor.z + 30 }, vel: { ...T.driftVel },
        data: { pl72Drone: true, tetherable: true, nonHostile: true, scanLabel: 'RANGE DRONE — OFF RAIL' },
      },
    };
  },

  step(scene, state, player, dt, now) {
    if (scene.returned) return;

    const drone = movingActor(state, scene.drone);
    if (!drone) return;
    coast(drone);

    // Back at the rail with player help: latched now, or carried player-touched momentum.
    const nearRail = Math.hypot(drone.pos.x - T.anchor.x, drone.pos.z - T.anchor.z) <= T.railRangeWu;
    if (nearRail && (drone.data.playerTouched === true || playerAttached(state, drone))) {
      scene.returned = keep(this);
      cruise(drone, 0, 0);
      drone.data.scanLabel = 'RANGE DRONE';
      if (this.bus) {
        this.bus.emit(PL72_RETURNED_EVENT, { droneId: drone.id, t: now });
        this.bus.emit('economy:grantCredits', { amount: T.rewardCr, reason: 'pl72_drone_returned', label: 'LT. SORREL' });
        this.bus.emit('toast', { text: "Sorrel: 'Tidy.'", kind: 'good', ttl: 2.8 });
      }
    }
  },
});
