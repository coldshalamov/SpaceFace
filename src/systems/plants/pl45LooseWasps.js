// PL-45 The loose Wasps — somebody left the Pit door open in Tethys and six of them are in the
// lane with the civilians. Static says exactly what everyone is thinking. Clear them and the
// lane pays.

import { laneEncounter, laneSite, actor } from '../plantLane.js';
import { keep } from '../plantSupport.js';
import { cruise } from '../plantMotion.js';

export const PL45_SPILL_EVENT = 'plants:pl45:pitDoorOpen';
export const PL45_CLEARED_EVENT = 'plants:pl45:cleared';

export const PL45_TUNING = Object.freeze({
  waspSpeedWuS: 30,
  trafficSpeedWuS: 18,
  plId: 'pl45',
  ...laneSite('sector_tethys_junction', -1240, -880, 620),
  waspCount: 6,
  rewardCr: 1200,
});

const T = PL45_TUNING;
const outward = (i) => {
  const angle = (i / T.waspCount) * Math.PI * 2;
  return { x: Math.cos(angle), z: Math.sin(angle) };
};
export const pl45LooseWasps = laneEncounter({
  name: 'plants45', site: T,
  actors() {
    return {
      wasps: Array.from({ length: T.waspCount }, (_, i) => {
        const { x, z } = outward(i);
        return {
          type: 'ship', team: 2, mass: 22, radius: 6,
          pos: { x: T.anchor.x + x * 60, z: T.anchor.z + z * 60 },
          vel: { x: x * T.waspSpeedWuS, z: z * T.waspSpeedWuS },
          data: { pl45Wasp: true, waspIndex: i, scanLabel: 'LOOSE WASP', hull: 30, hullMax: 30 },
        };
      }),
      civilians: [120, 210].map(dx => ({
        type: 'ship', team: 0, mass: 80, radius: 11,
        pos: { x: T.anchor.x + dx, z: T.anchor.z + 60 }, vel: { x: T.trafficSpeedWuS, z: 0 },
        data: { pl45Civilian: true, nonHostile: true, scanLabel: 'LANE TRAFFIC' },
      })),
    };
  },

  enter(scene, now) {
    this.bus?.emit(PL45_SPILL_EVENT, { count: T.waspCount, t: now });
    this.bus?.emit('toast', { text: 'Somebody left the Pit door open.', kind: 'warn', ttl: 3.4 });
  },

  step(scene, state, player, dt, now) {
    if (scene.cleared) return;

    let remaining = 0;
    for (let i = 0; i < scene.wasps.length; i++) {
      const wasp = actor(state, scene.wasps[i]);
      if (!wasp || wasp.alive === false) continue;
      remaining++;
      const { x, z } = outward(wasp.data?.waspIndex ?? i);
      cruise(wasp, x * T.waspSpeedWuS, z * T.waspSpeedWuS);
    }
    for (const ref of scene.civilians) {
      const hull = actor(state, ref);
      if (hull && hull.alive !== false) cruise(hull, T.trafficSpeedWuS, 0);
    }
    if (scene.wasps.length >= T.waspCount && remaining === 0) {
      scene.cleared = keep(this);
      if (this.bus) {
        this.bus.emit(PL45_CLEARED_EVENT, { t: now });
        this.bus.emit('economy:grantCredits', { amount: T.rewardCr, reason: 'pl45_lane_cleanup', label: 'LANE CLEANUP' });
        this.bus.emit('toast', { text: 'Lane clear. The Pit owes you for that.', kind: 'good', ttl: 3.4 });
      }
    }
  },
});
