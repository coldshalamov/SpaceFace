// PL-45 The loose Wasps — somebody left the Pit door open in Tethys and six of them are in the
// lane with the civilians. Static says exactly what everyone is thinking. Clear them and the
// lane pays.

import { laneEncounter, laneSite, actor, drift } from '../plantLane.js';
import { keep } from '../plantSupport.js';

export const PL45_SPILL_EVENT = 'plants:pl45:pitDoorOpen';
export const PL45_CLEARED_EVENT = 'plants:pl45:cleared';

export const PL45_TUNING = Object.freeze({
  plId: 'pl45',
  ...laneSite('sector_tethys_junction', -1240, -880, 620),
  waspCount: 6,
  rewardCr: 1200,
});

const T = PL45_TUNING;
export const pl45LooseWasps = laneEncounter({
  name: 'plants45', site: T,
  actors() {
    return {
      wasps: Array.from({ length: T.waspCount }, (_, i) => {
        const angle = (i / T.waspCount) * Math.PI * 2;
        const x = Math.cos(angle), z = Math.sin(angle);
        return {
          type: 'ship', team: 2, mass: 22, radius: 6,
          pos: { x: T.anchor.x + x * 60, z: T.anchor.z + z * 60 },
          vel: { x: x * 30, z: z * 30 },
          data: { pl45Wasp: true, scanLabel: 'LOOSE WASP', hull: 30, hullMax: 30 },
        };
      }),
      civilians: [120, 210].map(dx => ({
        type: 'ship', team: 0, mass: 80, radius: 11,
        pos: { x: T.anchor.x + dx, z: T.anchor.z + 60 }, vel: { x: 18, z: 0 },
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
    for (const ref of scene.wasps) {
      const wasp = actor(state, ref);
      if (!wasp || wasp.alive === false) continue;
      remaining++;
      if (wasp.pos && wasp.vel) drift(wasp, dt);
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
